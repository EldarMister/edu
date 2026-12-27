using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Threading;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>The program while it runs: who is at the till, what the server says, and which screen to show for it.</summary>
    sealed class App
    {
        readonly Application windows;
        readonly CancellationTokenSource stop = new CancellationTokenSource();
        readonly DispatcherTimer clock;
        readonly SiteInfo site;
        SignIn signIn;
        Terminal terminal;
        /// <summary>The PIN screen was left for the phone and the password.</summary>
        bool byPassword;
        bool opening, quitting;
        string problem;

        public Settings Settings { get; private set; }
        public TillState State { get; private set; }
        public Server Server { get; private set; }
        /// <summary>The same server in the name of whoever has locked the till: only for the papers of the waiters and the cooks.</summary>
        public Server Duty { get; private set; }
        public Live Live { get; private set; }
        public Store Store { get; private set; }
        public Offline Offline { get; private set; }
        public Desk Desk { get; private set; }
        public Cart Cart { get; private set; }
        public Shell Shell { get; private set; }
        public Receipts Receipts { get; private set; }
        public Devices Devices { get; private set; }
        public KitchenTickets Tickets { get; private set; }
        public Requests Requests { get; private set; }
        public Updater Updater { get; private set; }
        public Voice Voice { get; private set; }

        public App(Application windows, Instance instance)
        {
            this.windows = windows;
            Settings = Settings.Load();
            if (!AppPaths.RunsInstalled) Settings.Site = SiteInfo.FromProgramFile(AppPaths.CurrentExe) ?? Settings.Site;
            State = TillState.Load();
            Skin.Light = State.LightTheme;
            Lang.Kyrgyz = State.Language == "ky";
            site = new SiteInfo(Settings);
            Server = new Server(Settings, State, Settings.ReadSession(), Settings.WriteSession);
            Duty = new Server(Settings, State, State.ReadDuty(), State.WriteDuty);
            Cart = new Cart();
            Store = new Store(Server, windows.Dispatcher);
            Store.Own = Offline = new Offline(this);
            Desk = new Desk(this);
            Server.Refuses = Offline.Refuses;
            Server.Silent += () => OnUi(Offline.Doubt);
            System.Net.NetworkInformation.NetworkChange.NetworkAvailabilityChanged += (sender, e) => OnUi(Offline.Doubt);
            Shell = new Shell(State, Screen);
            Receipts = new Receipts(this);
            Voice = new Voice(this);
            Live = new Live(() => Server.SignedIn ? Server : Duty.SignedIn ? Duty : null);
            Tickets = new KitchenTickets(Settings, stations => (clerk ?? Server).Post<KitchenTicket[]>("kitchen-tickets/take", new Body().With("stations", stations)),
                id => (clerk ?? Server).Post("kitchen-tickets/" + id + "/printed", null, true), () => clerk != null, () => Live.Connected);
            Devices = new Devices(this);
            Requests = new Requests(this);
            Store.RequestsChanged += Requests.Read;
            Tickets.Notice += (printer, problem) => OnUi(() => Devices.Fail(printer, problem, true));
            Store.Changed += Shell.Invalidate;
            Store.Changed += Devices.Follow;
            Store.StationsChanged += Receipts.RemindOfKitchen;
            Cart.Changed += Shell.Invalidate;
            Live.Received += (name, data) => OnUi(() => Hear(name, data));
            // What came while the connection was closed has to be asked for.
            Live.Opened += () => OnUi(() => { terminal?.Listen(); terminal?.Stale(); Store.Refresh(Part.All); Tickets.Wake(); Requests.Wake(); });
            Live.Closed += () => OnUi(() => { Offline.Doubt(); Shell.Invalidate(); });
            Server.SessionEnded += () => OnUi(() => { if (terminal != null || opening) Leave(Lang.T("Сессия закончилась: войдите ещё раз")); });
            Updater = new Updater(site, () => Working, arguments => OnUi(() => { Quit(); instance.Release(); Updater.Launch(arguments); }));
            instance.Listen(() => OnUi(Shell.ComeForward), () => OnUi(Quit));
            Shell.Closing += (sender, e) => { if (!quitting && !e.Cancel) { e.Cancel = true; AskToQuit(); } };
            windows.SessionEnding += (sender, e) => Quit();
            clock = new DispatcherTimer(TimeSpan.FromSeconds(1), DispatcherPriority.Background, (sender, e) => Tick(), windows.Dispatcher);
            var background = Task.Run(() => Live.Run(stop.Token));
            var kitchen = Task.Run(() => Tickets.Run(stop.Token));
            Updater.Start();
        }

        void OnUi(Action action) { windows.Dispatcher.BeginInvoke(action); }

        /// <summary>A new version waits until nobody is at the till: a draft on the screen would be lost.</summary>
        volatile bool working;
        bool Working { get { return working; } }

        volatile Server clerk;
        /// <summary>In whose name the papers for the waiters and the cooks are printed: whoever is at the till or has locked it; null — nobody may.</summary>
        public Server Clerk { get { return clerk; } }

        void Appoint()
        {
            var now = Server.SignedIn ? terminal != null && Store.User != null && Store.Rights.PrintsQueue && !Offline.Away ? Server : null : Duty.SignedIn ? Duty : null;
            if (now == clerk) return;
            clerk = now;
            Tickets.Wake();
            Requests.Wake();
        }

        public async void Start()
        {
            Shell.Cover();
            Shell.Show();
            Shell.Activate();
            Shell.Invalidate();
            Requests.Run(stop.Token);
            if (Server.Address == null || Server.SignedIn) opening = Server.SignedIn;
            // The site knows where the server is; the last known address will do when the site is silent.
            if (Server.Address == null) await site.Refresh();
            else { var later = site.Refresh(); }
            if (Server.SignedIn) await Enter(null);
            Shell.Invalidate();
        }

        /// <summary>Opens the till for whoever has signed in, or whose session is still alive after a restart.</summary>
        public async Task Enter(User user)
        {
            opening = true;
            problem = null;
            Shell.Invalidate();
            // Without the internet the till opens for the same employee at once.
            if (user == null && await Server.Reach() == null) user = Offline.Resume();
            while (user == null && Server.SignedIn && !quitting)
            {
                try
                {
                    user = await Server.Get<User>("auth/me");
                }
                catch (ServerException error)
                {
                    if (!Server.SignedIn) return;
                    if (error.Status == 0 && (user = Offline.Resume()) != null) break;
                    problem = error.Message;
                    Shell.Invalidate();
                    await Task.Delay(3000);
                }
            }
            if (user == null || quitting) return;
            if (user.Access != null && !user.Access.Terminal)
            {
                Leave(Lang.T("У сотрудника нет доступа к кассе. Его даёт владелец в карточке сотрудника"));
                return;
            }
            opening = false;
            byPassword = false;
            signIn = null;
            problem = null;
            Settings.EmployeeName = user.Name;
            Settings.Save();
            Live.Reset();
            Offline.Begin(user);
            Store.Begin(user);
            terminal = new Terminal(this);
            Appoint();
            Shell.Invalidate();
            // Whoever had locked the till is off duty, once their last paper is out.
            while (Requests.Busy) await Task.Delay(300);
            if (Server.SignedIn) Duty.End();
        }

        /// <summary>Back to the entry: the PIN screen when this till is locked, else the phone and the password.</summary>
        public void Leave(string why = null)
        {
            Server.End();
            Offline.End();
            Live.Reset();
            terminal?.Close();
            terminal = null;
            opening = false;
            signIn = null;
            Store.Forget();
            Shell.Said.Clear();
            Voice.Forget();
            Devices.Forget();
            Requests.Forget();
            Cart.EndEditing();
            Cart.Deselect();
            Shell.CloseAll();
            Shell.Keys = null;
            Shell.Invalidate();
            if (why != null) Shell.Say(why, Note.Error);
        }

        /// <summary>The plain exit: the next entry is by phone and password. The drafts stay on the till.</summary>
        public void SignOut()
        {
            if (Offline.Alone) { Shell.Say(Lang.T("Без интернета войти заново не получится. Вместо выхода заблокируйте кассу"), Note.Error, 8); return; }
            Offline.Leaving();
            State.WriteDevice(null);
            Cart.EndEditing();
            Cart.Deselect();
            Leave();
        }

        /// <summary>
        /// The lock: the employee leaves the till and the PIN screen takes its place. The auto-lock (always = false) leaves
        /// the till open when no cashier has a PIN, as there would be nobody to let back in.
        /// </summary>
        public async Task<bool> Lock(bool always)
        {
            if (Offline.Alone)
            {
                if (!Offline.CanLock) throw new ServerException(0, "Без интернета кассу может заблокировать только тот, кто открыл её ПИН-кодом");
            }
            else
            {
                var answer = await Server.Post<LockAnswer>("auth/terminal/lock");
                if (!always && (answer.Staff == null || answer.Staff.Length == 0)) return false;
                State.WriteDevice(answer.DeviceToken);
            }
            Offline.Locking();
            // The waiters and the cooks go on getting their papers.
            if (Store.Rights.PrintsQueue) Duty.Continue(Server);
            Leave();
            Appoint();
            return true;
        }

        FrameworkElement Screen()
        {
            if (terminal != null) return terminal.Build();
            if (opening) return Waiting(problem == null ? null : Lang.T(problem));
            if (signIn == null) signIn = new SignIn(this);
            return signIn.Build(State.ReadDevice() != null && !byPassword);
        }

        /// <summary>The server answers again: the lock may show everyone it lets in, the kitchen printers may have work.</summary>
        public void Returned()
        {
            if (signIn != null) signIn.Returned();
            if (terminal != null) terminal.ForgetModifiers();
            Tickets.Wake();
        }

        public void UsePassword(bool password) { byPassword = password; signIn = null; Shell.Invalidate(); }

        public FrameworkElement Waiting(string text)
        {
            var spinner = Kit.Spinner(40);
            var exit = text == null ? null : new Tile(Lang.T("Выйти"), SignOut).With(tile => tile.HorizontalAlignment = HorizontalAlignment.Center);
            return Kit.Stack(18, spinner, text == null ? null : Kit.Wrap(text, 16, "Muted").Centered(), exit).With(stack => { stack.VerticalAlignment = VerticalAlignment.Center; stack.MaxWidth = 480; });
        }

        // ---- by the clock and by events ----

        int seconds;
        bool locking, renewing;

        void Tick()
        {
            seconds++;
            var idle = DateTime.Now - Shell.LastTouch;
            working = Requests.Busy || terminal != null && (idle < TimeSpan.FromMinutes(5) || Shell.AnyOpen || Cart.HasDrafts);
            terminal?.Tick(seconds);
            Offline.Tick(seconds);
            Appoint();
            Watch();
            if (terminal != null) { Devices.Tick(seconds); Requests.Tick(); }
            if (seconds % 5 == 0) Store.Tick(Live.Connected);
            if (seconds % 30 == 0) RenewRights();
            if (terminal == null || State.AutoLockMinutes <= 0 || idle < TimeSpan.FromMinutes(State.AutoLockMinutes) || locking) return;
            LockQuietly();
        }

        bool awake;

        /// <summary>A computer that prints for the others must not fall asleep; its screen may.</summary>
        void Watch()
        {
            var now = clerk != null && (Requests.Here || Settings.TicketPrinters != null && Settings.TicketPrinters.Count > 0);
            if (now != awake) Native.KeepAwake(awake = now);
        }

        /// <summary>The owner may have changed what this employee may do: the open till follows without signing in again.</summary>
        async void RenewRights()
        {
            var user = Store.User;
            if (terminal == null || user == null || Offline.Away || renewing) return;
            renewing = true;
            try
            {
                var fresh = await Server.Get<User>("auth/me");
                if (terminal == null || Store.User != user || fresh == null || fresh.Id != user.Id) return;
                if (fresh.Access != null && !fresh.Access.Terminal) { Leave(Lang.T("У сотрудника нет доступа к кассе. Его даёт владелец в карточке сотрудника")); return; }
                if (Json.Write(fresh) == Json.Write(user)) return;
                Offline.Renew(fresh);
                Store.Renew(fresh);
                // The server sends events by the rights the connection was opened with.
                Live.Reset();
            }
            catch (ServerException) { }
            catch (Exception error) { Log.Error("rights", error); }
            finally { renewing = false; }
        }

        /// <summary>Silent: without the network or without anyone to let back in the till stays open.</summary>
        async void LockQuietly()
        {
            locking = true;
            try { await Lock(false); }
            catch (ServerException) { }
            catch (Exception error) { Log.Error("auto-lock", error); }
            await Task.Delay(TimeSpan.FromSeconds(30));
            locking = false;
        }

        void Hear(string name, object data)
        {
            if (name == "settings:updated" || name == "kitchen:tickets_changed") Tickets.Wake();
            if (name == "settings:updated" || name == "receipt_print_request_created") Requests.Wake();
            if (terminal == null) return;
            switch (name)
            {
                case "notification:new":
                    if (!(data is Dictionary<string, object> note)) break;
                    var text = Text(note, "message");
                    var number = Text(note, "orderNumber");
                    if (!string.IsNullOrEmpty(number) && text != null) text = text.Replace(number, Format.OrderNumber(number));
                    var type = Text(note, "type");
                    Shell.Say(text, type == "success" ? Note.Success : type == "error" || type == "danger" ? Note.Danger : Note.Info, 6);
                    if (!Voice.Choice.Muted) Sounds.Play("notify");
                    break;
                case "order:status_changed":
                    HearOrder(data);
                    Store.Refresh(Part.Tables);
                    terminal.Stale();
                    break;
                case "order:refund_queue": case "order:refund_updated":
                    HearRefund(name == "order:refund_queue", data as Dictionary<string, object>);
                    break;
                case "waiter:order_ready": case "waiter:order_rejected":
                    Store.Refresh(Part.Tables);
                    Voice.Tell(Read<Order>(data));
                    break;
                case "table:status_changed": case "tables:updated":
                    Store.Refresh(Part.Tables);
                    break;
                case "waiter:shift_started": case "waiter:shift_ended": case "staff:shift_request_updated":
                    Store.Refresh(Part.Shift);
                    break;
                case "menu:updated":
                    terminal.ForgetModifiers();
                    Offline.Stale();
                    Store.Refresh(Part.Menu | Part.Sources);
                    break;
                case "settings:updated":
                    Store.Refresh(Part.Cafe | Part.Sources | Part.Cash | Part.Stations);
                    Offline.Stale();
                    break;
                case "receipt_print_request_created": case "receipt_print_request_approved": case "receipt_print_request_printed": case "receipt_print_request_rejected":
                    Store.Refresh(Part.Requests);
                    if (name != "receipt_print_request_created") Receipts.Hear(name, Read<PrintRequest>(data));
                    break;
            }
        }

        /// <summary>A waiter asks for a refund (only the tills that may answer hear of it), or one has been answered.</summary>
        void HearRefund(bool queue, Dictionary<string, object> refund)
        {
            Store.Refresh(Part.Refunds | Part.Tables | Part.Cash);
            terminal.Stale();
            if (refund == null) return;
            var status = Text(refund, "status");
            var number = Format.OrderNumber(Text(refund, "orderNumber"));
            if (queue && status == "pending")
            {
                var source = Text(refund, "source");
                var table = refund.TryGetValue("tableNumber", out var value) && value != null ? Lang.T("Стол") + " " + Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture) : null;
                var place = source == "delivery" ? Lang.T("Доставка") : source == "pickup" ? Lang.T("Самовывоз") : table;
                Shell.Say(string.Join(" · ", new[] { Lang.T("Новая заявка на возврат"), place, number, Text(refund, "requestedByName") }.Where(part => !string.IsNullOrEmpty(part))), Note.Info, 8);
            }
            else if (!queue && status != "pending") Shell.Say(Lang.T(status == "approved" ? "Возврат оформлен" : "Заявка на возврат отклонена") + " · " + number, Note.Info, 6);
        }

        static string Text(Dictionary<string, object> values, string name) { return values.TryGetValue(name, out var value) ? value as string : null; }

        static T Read<T>(object data) where T : class
        {
            try { return data == null ? null : Json.Convert<T>(data); }
            catch (Exception error) { Log.Error("event", error); return null; }
        }

        /// <summary>The order comes with the event: it shows before the server is asked again.</summary>
        void HearOrder(object data)
        {
            var order = Read<Order>(data);
            if (order == null || order.Items == null) return;
            var foreign = order.Source == "qr" && order.Waiter != null && Store.User != null && order.Waiter.Id != Store.User.Id && !Store.Rights.SeesAll;
            if (foreign) Store.Remove(order.Id);
            else { Store.Put(order); Voice.Tell(order); }
        }

        // ---- the end ----

        Dialog leaving;

        public void AskToQuit()
        {
            if (terminal == null) { Quit(); return; }
            if (leaving != null && leaving.IsOpen) return;
            leaving = Dialog.Ask(Shell, "Закрыть программу?", Lang.T("Рабочая и кассовая смены останутся открытыми. Блюда, которые ещё не отправлены, пропадут."), "Закрыть", Quit, Look.Red);
        }

        public void Quit()
        {
            if (quitting) return;
            quitting = true;
            stop.Cancel();
            windows.Shutdown();
        }
    }
}
