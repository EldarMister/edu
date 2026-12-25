using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Threading;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>What the employee may do at the till (frontend/src/lib/workspaces.ts, workspacePermissions for the terminal).</summary>
    sealed class Rights
    {
        static readonly string[] CashierActions = { "viewAllOrders", "printReceipts", "createDeliveryOrders", "financeCashShifts" };
        readonly User user;
        readonly CafeSettings cafe;

        public Rights(User user, CafeSettings cafe) { this.user = user; this.cafe = cafe; }

        public bool Owner { get { return user != null && user.Role == "OWNER"; } }

        public bool Section(string name) { return Owner || (user != null && user.Permissions != null && user.Permissions.Sections != null && user.Permissions.Sections.TryGetValue(name, out var allowed) && allowed); }
        public bool May(string action) { return Action(action); }

        bool Action(string name)
        {
            if (Owner) return true;
            return user != null && user.Permissions != null && user.Permissions.Actions != null && user.Permissions.Actions.TryGetValue(name, out var allowed) && allowed;
        }

        /// <summary>The owner may switch off some operations for themselves.</summary>
        public bool Operation(string name)
        {
            return !Owner || user.Permissions == null || user.Permissions.OwnerOperations == null || !user.Permissions.OwnerOperations.TryGetValue(name, out var allowed) || allowed;
        }

        /// <summary>Only serves: no right of a cashier.</summary>
        public bool PlainWaiter { get { return user != null && user.Role == "WAITER" && !CashierActions.Any(Action); } }

        public bool SeesAll { get { return Action("viewAllOrders"); } }
        public bool CreatesDelivery { get { return Action("createDeliveryOrders"); } }
        /// <summary>«Кто принимает оплату»: while the till takes payment, a waiter only serves.</summary>
        public bool TakesPayment { get { return Action("acceptOrderPayments") && (!PlainWaiter || cafe == null || cafe.PaymentTaker != "register"); } }
        public bool Prints { get { return Action("printReceipts"); } }
        /// <summary>The bill of a paid order: also for whoever sees every order, as a request to the administrator.</summary>
        public bool PrintsPaidBill { get { return Prints || SeesAll; } }
        /// <summary>«request» — a refund is asked for, «manage» — the till gives it back itself, null — neither.</summary>
        public string Refunds { get { return !Operation("refunds") ? null : Action("tillRefunds") ? "manage" : "request"; } }
        public bool PrintsQueue { get { return Prints && Operation("printRequests"); } }
        public bool AsksToPrint { get { return Action("requestReceiptPrints") && Operation("printRequests"); } }
        public bool CashShifts { get { return Action("financeCashShifts"); } }
        public bool ClosesShifts { get { return Action("closeShift"); } }
        public bool CancelsOrders { get { return Operation("cancelOrders"); } }
        public bool NeedsShift { get { return user != null && (user.Permissions == null || user.Permissions.WorkShiftRequired != false); } }
        public Dictionary<string, string> Office { get { return !Owner && user != null && user.Permissions != null && user.Permissions.Office != null && (user.Access == null || !user.Access.Admin) ? user.Permissions.Office : new Dictionary<string, string>(); } }
        public bool Admin { get { return Owner || (user != null && user.Access != null && user.Access.Admin); } }
    }

    [Flags]
    enum Part { Orders = 1, Halls = 2, Shift = 4, Menu = 8, Cafe = 16, Sources = 32, Cash = 64, Requests = 128, Stations = 256, Refunds = 512, All = 1023, Tables = Orders | Halls | Shift }

    sealed class Menu { public Category[] Categories = new Category[0]; public Dish[] Dishes = new Dish[0]; public bool Loaded; }

    /// <summary>
    /// Everything the till shows, as the server told it last. It asks again when an event says something has changed and,
    /// where events may be missed, by the clock. Lives on the window's thread.
    /// </summary>
    sealed class Store
    {
        readonly Server server;
        readonly Dispatcher ui;
        readonly Dictionary<string, string> texts = new Dictionary<string, string>();
        readonly HashSet<string> running = new HashSet<string>(), again = new HashSet<string>();
        readonly Dictionary<string, Menu> menus = new Dictionary<string, Menu>();
        int generation;

        public User User { get; private set; }
        public Hall[] Halls { get; private set; }
        public Order[] Orders { get; private set; }
        public Order LastClosed { get; private set; }
        /// <summary>The work that is not at the server yet, and its last answers for the hours without it.</summary>
        public Offline Own { private get; set; }
        /// <summary>As the server has them; what the till has done since lies over them.</summary>
        Order[] told = new Order[0];
        Order toldLast;
        CashShiftState cash;
        public CafeSettings Cafe { get; private set; }
        public Named[] Sources { get; private set; }
        public PrepStation[] Stations { get; private set; }
        public WorkShift Shift { get; private set; }
        public bool ShiftKnown { get; private set; }
        public ShiftRequest ShiftRequest { get; private set; }
        public CashShiftState Cash
        {
            get
            {
                var here = cash == null || cash.Current != null ? null : Own.OpenedHere;
                return here == null ? cash : new CashShiftState { Enabled = cash.Enabled, RequireClosedOrders = cash.RequireClosedOrders, Current = here, Register = cash.Register, Registers = cash.Registers };
            }
        }
        public PrintRequest[] PrintRequests { get; private set; }
        /// <summary>Requests of the waiters this till may answer.</summary>
        public Refund[] RefundQueue { get; private set; }
        /// <summary>The last question to the server went unanswered.</summary>
        bool silent;
        /// <summary>Why the till has nothing to show yet.</summary>
        public string Problem { get; private set; }

        public event Action Changed;
        /// <summary>Print requests of the waiters have been read again.</summary>
        public event Action RequestsChanged;
        public event Action StationsChanged;

        public Store(Server server, Dispatcher ui)
        {
            this.server = server;
            this.ui = ui;
            Halls = new Hall[0];
            Orders = new Order[0];
            Sources = new Named[0];
            Stations = new PrepStation[0];
            PrintRequests = new PrintRequest[0];
            RefundQueue = new Refund[0];
        }

        public Policies Policies { get { return new Policies(Cafe, Rights); } }
        public Rights Rights { get { return new Rights(User, Cafe); } }
        public bool Ready { get { return User != null && Loaded("halls") && Loaded("orders") && Cafe != null && (!Rights.NeedsShift || ShiftKnown) && MenuFor(null, null).Loaded; } }
        bool Loaded(string name) { return texts.ContainsKey(name); }

        public void Begin(User user)
        {
            Forget();
            User = user;
            Refresh(Part.All);
        }

        /// <summary>The same employee with other rights: what they no longer see goes, the rest is asked for again.</summary>
        public void Renew(User user)
        {
            User = user;
            if (!Rights.CashShifts) cash = null;
            if (!Rights.PrintsQueue) PrintRequests = new PrintRequest[0];
            if (Rights.Refunds != "manage") RefundQueue = new Refund[0];
            foreach (var name in new[] { "cash", "requests", "refunds" }) texts.Remove(name);
            Refresh(Part.All);
            Changed?.Invoke();
        }

        public void Forget()
        {
            generation++;
            texts.Clear();
            running.Clear();
            again.Clear();
            menus.Clear();
            User = null;
            Halls = new Hall[0];
            Orders = told = new Order[0];
            Sources = new Named[0];
            Stations = new PrepStation[0];
            PrintRequests = new PrintRequest[0];
            RefundQueue = new Refund[0];
            LastClosed = toldLast = null;
            taken.Clear();
            Shift = null;
            ShiftKnown = false;
            ShiftRequest = null;
            cash = null;
            Problem = null;
        }

        public void Refresh(Part parts)
        {
            if (User == null) return;
            if (parts.HasFlag(Part.Cafe)) Load<CafeSettings>("settings", "settings", value => Cafe = value ?? Cafe);
            if (parts.HasFlag(Part.Orders))
            {
                Load<Order[]>("orders", "orders/active", value => { told = value ?? new Order[0]; Relay(); });
                if (User.Role == "WAITER") Load<Order>("last", "orders/last-closed", value => { toldLast = value; Relay(); });
            }
            if (parts.HasFlag(Part.Halls)) Load<Hall[]>("halls", "halls", value => { Halls = value ?? new Hall[0]; taken.Clear(); Relay(); });
            if (parts.HasFlag(Part.Shift) && Rights.NeedsShift)
            {
                Load<WorkShift>("shift", "waiter/shifts/current", value => { Shift = value; ShiftKnown = true; });
                if (ShiftKnown && Shift == null) Load<ShiftRequest>("shift-request", "staff/shifts/start-request", value => ShiftRequest = value);
            }
            if (parts.HasFlag(Part.Sources)) Load<Named[]>("sources", "order-sources/pos", value => Sources = value ?? new Named[0]);
            if (parts.HasFlag(Part.Stations)) Load<PrepStation[]>("stations", "prep-stations", value => { Stations = value ?? new PrepStation[0]; StationsChanged?.Invoke(); });
            if (parts.HasFlag(Part.Cash) && Rights.CashShifts) Load<CashShiftState>("cash", "cash-shifts", value => cash = value);
            if (parts.HasFlag(Part.Requests) && Rights.PrintsQueue)
                Load<PrintRequest[]>("requests", "receipt-prints", value => { PrintRequests = value ?? new PrintRequest[0]; RequestsChanged?.Invoke(); });
            if (parts.HasFlag(Part.Refunds) && Rights.Refunds == "manage") Load<Refund[]>("refunds", "order-refunds/pending", value => RefundQueue = value ?? new Refund[0]);
            if (!parts.HasFlag(Part.Menu)) return;
            MenuFor(null, null);
            foreach (var key in menus.Keys.ToList()) LoadMenu(key);
        }

        /// <summary>The menu with the prices of the order's source. Asked for once, then kept fresh with the rest.</summary>
        public Menu MenuFor(string source, string order)
        {
            var key = source == null ? "" : source + "|" + order;
            if (menus.TryGetValue(key, out var menu)) return menu;
            // Menus of sources are kept only while someone looks at them: they are as large as the menu itself.
            if (menus.Count > 4) foreach (var old in menus.Keys.Where(name => name != "").ToList()) menus.Remove(old);
            menus[key] = menu = new Menu();
            LoadMenu(key);
            return menu;
        }

        void LoadMenu(string key)
        {
            var parts = key.Split('|');
            var query = key == "" ? "" : "?orderSourceId=" + Uri.EscapeDataString(parts[0]) + (parts[1] == "" ? "" : "&orderId=" + Uri.EscapeDataString(parts[1]));
            Load<Category[]>("categories" + key, "categories" + query, value => Set(key, menu => menu.Categories = value ?? new Category[0]));
            Load<Dish[]>("dishes" + key, "dishes" + query, value => Set(key, menu => { menu.Dishes = value ?? new Dish[0]; menu.Loaded = true; }));
        }

        void Set(string key, Action<Menu> change) { if (menus.TryGetValue(key, out var menu)) change(menu); }

        /// <summary>One question of a kind at a time; whoever asks meanwhile gets the next answer.</summary>
        async void Load<T>(string name, string path, Action<T> set) where T : class
        {
            if (Own.Alone) { if (!Loaded(name)) Recall(name, set); return; }
            if (!running.Add(name)) { again.Add(name); return; }
            var mine = generation;
            try
            {
                var text = await server.Get<RawText>(path);
                if (mine != generation) return;
                Answered(true, null);
                // The same answer as last time changes nothing on the screen.
                if (texts.TryGetValue(name, out var known) && known == text.Value) return;
                var value = text.Value == "" ? null : await Task.Run(() => Json.Read<T>(text.Value));
                if (mine != generation) return;
                texts[name] = text.Value;
                if (Lasting(name)) Own.Remember(name, text.Value);
                set(value);
                Changed?.Invoke();
            }
            catch (ServerException error)
            {
                if (mine != generation) return;
                if (error.Status == 0) Answered(false, error.Message);
                else if (!Ready) { Problem = error.Message; Changed?.Invoke(); }
                Log.Write(path + ": " + error.Status + " " + error.Message);
            }
            catch (Exception error)
            {
                Log.Error(path, error);
                if (mine == generation && !Ready) { Problem = Lang.T("Сервер ответил непонятно. Обновите программу"); Changed?.Invoke(); }
            }
            finally
            {
                if (mine == generation)
                {
                    running.Remove(name);
                    if (again.Remove(name)) Load(name, path, set);
                }
            }
        }

        /// <summary>Worth keeping for the hours without the server: not requests of others, and not the menu of one order.</summary>
        static bool Lasting(string name) { return name != "requests" && name != "refunds" && name != "shift-request" && (!name.Contains("|") || name.EndsWith("|", StringComparison.Ordinal)); }

        /// <summary>The server is silent: its last answer will do. The menu of a source nobody has opened yet is the usual one.</summary>
        async void Recall<T>(string name, Action<T> set) where T : class
        {
            var mine = generation;
            var menu = name.IndexOf('|');
            var names = menu < 0 ? new[] { name } : new[] { name.Substring(0, menu + 1), name.StartsWith("dishes", StringComparison.Ordinal) ? "dishes" : "categories" };
            var text = names.Select(Own.Recall).FirstOrDefault(known => !string.IsNullOrEmpty(known)) ?? "";
            try
            {
                var value = text == "" ? null : await Task.Run(() => Json.Read<T>(text));
                if (mine != generation || Loaded(name)) return;
                texts[name] = text;
                set(value);
                Changed?.Invoke();
            }
            catch (Exception error) { Log.Error("recall " + name, error); }
        }

        /// <summary>The server has gone: what has not been read yet is taken from the disk.</summary>
        public void Keep()
        {
            Refresh(Part.All);
            Answered(true, null);
        }

        void Answered(bool answered, string problem)
        {
            var before = silent;
            silent = !answered;
            Problem = problem;
            if (before != silent || (!answered && !Ready)) Changed?.Invoke();
        }

        // ---- changes known before the server is asked again ----

        static readonly string[] Open = { "draft", "sent_to_kitchen", "accepted_by_kitchen", "cooking", "ready", "picked_up", "served", "waiting_payment", "rejected", "partially_rejected" };

        /// <summary>An order as an event or an answer brought it: it shows at once.</summary>
        public void Put(Order order)
        {
            if (order == null || order.Id == null) return;
            // The till is ahead of the server with this one: until it is sent only its own version counts.
            if (Own.Keeps(order.Id)) { Relay(); return; }
            // «Ready» counts loaded parts by their texts: an empty one is still loaded.
            texts["orders"] = null;
            if (Open.Contains(order.Status)) told = told.Any(known => known.Id == order.Id) ? told.Select(known => known.Id == order.Id ? order : known).ToArray() : new[] { order }.Concat(told).ToArray();
            else told = told.Where(known => known.Id != order.Id).ToArray();
            if (toldLast != null && toldLast.Id == order.Id) { toldLast = order; texts["last"] = null; }
            Relay();
        }

        public void Remove(string orderId)
        {
            texts["orders"] = null;
            told = told.Where(known => known.Id != orderId).ToArray();
            Relay();
        }

        sealed class Taken { public Table Table; public string Status; public Named By; }
        /// <summary>Tables shown otherwise than the server said, and what it said.</summary>
        readonly List<Taken> taken = new List<Taken>();

        /// <summary>Lays the till's own work over what the server has told: its orders, and the tables they are at.</summary>
        public void Relay()
        {
            var own = Own.Orders.ToList();
            Func<Order, bool> here = order => own.Any(mine => mine.Id == order.Id);
            Orders = own.Where(order => told.All(known => known.Id != order.Id)).OrderByDescending(order => Format.Time(order.CreatedAt))
                .Concat(told.Select(known => own.FirstOrDefault(mine => mine.Id == known.Id) ?? known)).Where(order => !here(order) || Open.Contains(order.Status)).ToArray();
            var paid = User == null || User.Role != "WAITER" ? null : own.Where(order => order.Status == "paid" && order.Waiter != null && order.Waiter.Id == User.Id).OrderByDescending(order => Format.Time(order.ClosedAt)).FirstOrDefault();
            LastClosed = paid != null && (toldLast == null || Format.Time(paid.ClosedAt) > Format.Time(toldLast.ClosedAt)) ? paid : toldLast;
            foreach (var known in taken) { known.Table.Status = known.Status; known.Table.OccupiedBy = known.By; }
            taken.Clear();
            foreach (var id in own.Where(order => !Till.Orders.Away(order)).Select(order => order.Table.Id).Distinct())
            {
                var table = FindTable(id);
                if (table == null) continue;
                taken.Add(new Taken { Table = table, Status = table.Status, By = table.OccupiedBy });
                var last = AtTable(id);
                table.Status = last == null ? "free" : TableStatus(last.Status);
                table.OccupiedBy = last == null ? null : last.Waiter;
            }
            Changed?.Invoke();
        }

        /// <summary>tableStatusForOrderStatus of the server.</summary>
        static string TableStatus(string order)
        {
            return order == "accepted_by_kitchen" ? "accepted" : order == "cooking" || order == "served" || order == "waiting_payment" ? order : order == "ready" ? order : order == "picked_up" ? "served" : "sent_to_kitchen";
        }

        /// <summary>Where the dish is made: its own station, or that of its category.</summary>
        public string StationOf(Dish dish)
        {
            if (!string.IsNullOrEmpty(dish.PrepStation)) return dish.PrepStation;
            var category = menus.Values.SelectMany(menu => menu.Categories).FirstOrDefault(known => known.Id == dish.CategoryId);
            return category == null || string.IsNullOrEmpty(category.PrepStation) ? "kitchen" : category.PrepStation;
        }

        public void SetShift(WorkShift shift)
        {
            texts["shift"] = null;
            Shift = shift;
            ShiftKnown = true;
            Changed?.Invoke();
        }

        public Order Find(string id) { return id == null ? null : Orders.FirstOrDefault(order => order.Id == id) ?? (LastClosed != null && LastClosed.Id == id ? LastClosed : null); }

        /// <summary>The newest open order of the table: the server gives them newest first.</summary>
        public Order AtTable(string table) { return table == null ? null : Orders.FirstOrDefault(order => !Till.Orders.Away(order) && order.Table != null && order.Table.Id == table); }

        public Table FindTable(string id) { return id == null ? null : Halls.SelectMany(hall => hall.Tables ?? new Table[0]).FirstOrDefault(table => table.Id == id); }
        public Hall HallOf(Table table) { return table == null ? null : Halls.FirstOrDefault(hall => hall.Id == table.HallId); }

        /// <summary>A shift cannot be started without the server; the orders cannot wait for it.</summary>
        public bool CanWork { get { return Own.Alone || !Rights.NeedsShift || (Shift != null && Shift.Status == "active"); } }

        /// <summary>
        /// A cash shift another cashier opened, when this one came with a PIN and can open their own: they do not take
        /// money into the shift of the one who left.
        /// </summary>
        public CashShift ForeignShift(string pinUser)
        {
            var open = Cash != null && Cash.Enabled ? Cash.Current : null;
            return open != null && User != null && pinUser == User.Id && Rights.CashShifts && open.OpenedById != User.Id ? open : null;
        }

        // ---- by the clock ----

        int seconds;

        /// <summary>Every five seconds: only what has no event of its own or may miss it.</summary>
        public void Tick(bool live)
        {
            if (User == null || Own.Alone) return;
            seconds += 5;
            if (Rights.NeedsShift && Shift == null && seconds % 10 == 0) Refresh(Part.Shift);
            if (seconds % 15 == 0) Refresh(Part.Cash);
            if (seconds % 30 == 0) Refresh(Part.Cafe | Part.Requests | Part.Refunds);
            // Without the live connection the till asks by itself.
            if (!live && seconds % 10 == 0) Refresh(Part.Tables | Part.Requests);
            else if (seconds % 120 == 0) Refresh(Part.Tables);
        }
    }

    /// <summary>An answer as it came: the store compares it with the last one before reading it.</summary>
    sealed class RawText { public string Value; }
}
