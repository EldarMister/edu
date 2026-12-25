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
    enum Part { Orders = 1, Halls = 2, Shift = 4, Menu = 8, Cafe = 16, Sources = 32, Cash = 64, Requests = 128, Stations = 256, All = 511, Tables = Orders | Halls | Shift }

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
        public CafeSettings Cafe { get; private set; }
        public Named[] Sources { get; private set; }
        public PrepStation[] Stations { get; private set; }
        public WorkShift Shift { get; private set; }
        public bool ShiftKnown { get; private set; }
        public ShiftRequest ShiftRequest { get; private set; }
        public CashShiftState Cash { get; private set; }
        public PrintRequest[] PrintRequests { get; private set; }
        /// <summary>The last question to the server went unanswered.</summary>
        public bool Offline { get; private set; }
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
        }

        public Rights Rights { get { return new Rights(User, Cafe); } }
        public bool Ready { get { return User != null && Loaded("halls") && Loaded("orders") && Cafe != null && (!Rights.NeedsShift || ShiftKnown) && MenuFor(null, null).Loaded; } }
        bool Loaded(string name) { return texts.ContainsKey(name); }

        public void Begin(User user)
        {
            Forget();
            User = user;
            Refresh(Part.All);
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
            Orders = new Order[0];
            Sources = new Named[0];
            Stations = new PrepStation[0];
            PrintRequests = new PrintRequest[0];
            LastClosed = null;
            Shift = null;
            ShiftKnown = false;
            ShiftRequest = null;
            Cash = null;
            Problem = null;
        }

        public void Refresh(Part parts)
        {
            if (User == null) return;
            if (parts.HasFlag(Part.Cafe)) Load<CafeSettings>("settings", "settings", value => Cafe = value ?? Cafe);
            if (parts.HasFlag(Part.Orders))
            {
                Load<Order[]>("orders", "orders/active", value => Orders = value ?? new Order[0]);
                if (User.Role == "WAITER") Load<Order>("last", "orders/last-closed", value => LastClosed = value);
            }
            if (parts.HasFlag(Part.Halls)) Load<Hall[]>("halls", "halls", value => Halls = value ?? new Hall[0]);
            if (parts.HasFlag(Part.Shift) && Rights.NeedsShift)
            {
                Load<WorkShift>("shift", "waiter/shifts/current", value => { Shift = value; ShiftKnown = true; });
                if (ShiftKnown && Shift == null) Load<ShiftRequest>("shift-request", "staff/shifts/start-request", value => ShiftRequest = value);
            }
            if (parts.HasFlag(Part.Sources)) Load<Named[]>("sources", "order-sources/pos", value => Sources = value ?? new Named[0]);
            if (parts.HasFlag(Part.Stations)) Load<PrepStation[]>("stations", "prep-stations", value => { Stations = value ?? new PrepStation[0]; StationsChanged?.Invoke(); });
            if (parts.HasFlag(Part.Cash) && Rights.CashShifts) Load<CashShiftState>("cash", "cash-shifts", value => Cash = value);
            if (parts.HasFlag(Part.Requests) && Rights.PrintsQueue)
                Load<PrintRequest[]>("requests", "receipt-prints", value => { PrintRequests = value ?? new PrintRequest[0]; RequestsChanged?.Invoke(); });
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

        public void Answered(bool answered, string problem)
        {
            var before = Offline;
            Offline = !answered;
            Problem = problem;
            if (before != Offline || (!answered && !Ready)) Changed?.Invoke();
        }

        // ---- changes known before the server is asked again ----

        static readonly string[] Open = { "draft", "sent_to_kitchen", "accepted_by_kitchen", "cooking", "ready", "picked_up", "served", "waiting_payment", "rejected", "partially_rejected" };

        /// <summary>An order as an event or an answer brought it: it shows at once.</summary>
        public void Put(Order order)
        {
            if (order == null || order.Id == null) return;
            texts.Remove("orders");
            // «Ready» counts loaded parts by their texts: an empty one is still loaded.
            texts["orders"] = null;
            if (Open.Contains(order.Status)) Orders = Orders.Any(known => known.Id == order.Id) ? Orders.Select(known => known.Id == order.Id ? order : known).ToArray() : new[] { order }.Concat(Orders).ToArray();
            else Orders = Orders.Where(known => known.Id != order.Id).ToArray();
            if (LastClosed != null && LastClosed.Id == order.Id) { LastClosed = order; texts["last"] = null; }
            Changed?.Invoke();
        }

        public void Remove(string orderId)
        {
            texts["orders"] = null;
            Orders = Orders.Where(known => known.Id != orderId).ToArray();
            Changed?.Invoke();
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

        public bool CanWork { get { return !Rights.NeedsShift || (Shift != null && Shift.Status == "active"); } }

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
            if (User == null) return;
            seconds += 5;
            if (Rights.NeedsShift && Shift == null && seconds % 10 == 0) Refresh(Part.Shift);
            if (seconds % 15 == 0) Refresh(Part.Cash);
            if (seconds % 30 == 0) Refresh(Part.Cafe | Part.Requests);
            // Without the live connection the till asks by itself.
            if (!live && seconds % 10 == 0) Refresh(Part.Tables | Part.Requests);
            else if (seconds % 120 == 0) Refresh(Part.Tables);
        }
    }

    /// <summary>An answer as it came: the store compares it with the last one before reading it.</summary>
    sealed class RawText { public string Value; }
}
