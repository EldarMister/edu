using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Cryptography;
using System.Threading.Tasks;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>An employee this till knows: enough to let them in without the internet and to tell the server later whose work it was.</summary>
    sealed class Colleague
    {
        public string Id { get; set; }
        public User User { get; set; }
        public string CafeId { get; set; }
        /// <summary>The server's word that the work done with it is this employee's; it opens nothing by itself.</summary>
        public string Pass { get; set; }
        /// <summary>The session they left at the lock: with it their work goes on when the internet is back.</summary>
        public string Session { get; set; }
        public string Pin { get; set; }
        public string Salt { get; set; }
        public int Misses { get; set; }
        public string BlockedUntil { get; set; }
        /// <summary>When the server let them in last.</summary>
        public string Seen { get; set; }
    }

    /// <summary>GET /till-offline/supplies: what the till needs besides what is on its screens.</summary>
    sealed class Supplies
    {
        public string CafeId { get; set; }
        public string Pass { get; set; }
        /// <summary>The head and the foot of a receipt.</summary>
        public Receipt Receipt { get; set; }
        /// <summary>The additions of every dish, by «dish|size».</summary>
        public Dictionary<string, DishModifiers> Modifiers { get; set; }
    }

    /// <summary>An order with what the till has done to it and not told to the server yet.</summary>
    sealed class Unsent
    {
        public Order Order { get; set; }
        public List<Dictionary<string, object>> Steps { get; set; }
        /// <summary>Why the server has not taken the next step: a person has to decide.</summary>
        public string Refusal { get; set; }
        /// <summary>Kitchen tickets of the last steps are still at the printer: the server must hear which came out.</summary>
        internal int Printing;
    }

    sealed class Outbox
    {
        public string CafeId { get; set; }
        public List<Unsent> Orders { get; set; }
        public List<Dictionary<string, object>> CashShifts { get; set; }
        /// <summary>The till's own count of orders, from one every day.</summary>
        public string Day { get; set; }
        public int Count { get; set; }
        /// <summary>How far the clock of this computer is behind the server's, in seconds.</summary>
        public double ClockShift { get; set; }

        public Outbox() { Orders = new List<Unsent>(); CashShifts = new List<Dictionary<string, object>>(); }
    }

    /// <summary>
    /// The till without the internet. It keeps on disk what its screens need, takes orders and money by itself (Desk.cs) and
    /// brings them to the server, in turn and each step once, when the connection is back. Lives on the window's thread.
    /// </summary>
    sealed class Offline
    {
        public const string NoNetwork = "Нет интернета: это можно будет сделать, когда он появится";
        const string NotSent = "Заказ ещё не дошёл до сервера: подождите немного";
        const string Letters = "АБВГДЕЖИКЛМНПРСТУФХЦЧШЭЮЯ";
        const int PinTries = 5;
        static readonly TimeSpan PinPause = TimeSpan.FromMinutes(5), Trusted = TimeSpan.FromDays(7);

        readonly App app;
        /// <summary>Answers of the server that are not on the disk yet.</summary>
        readonly Dictionary<string, string> fresh = new Dictionary<string, string>();
        Colleague who;
        Supplies supplies;
        Outbox outbox = new Outbox();
        volatile string[] kept = new string[0];
        volatile bool away;
        bool probing, sending, supplying;
        int age;

        public Offline(App app) { this.app = app; }

        /// <summary>The server does not answer.</summary>
        public bool Away { get { return away; } }
        /// <summary>The till has everything to work without the server.</summary>
        public bool Able { get { return who != null && who.Pass != null && supplies != null; } }
        /// <summary>It works so now.</summary>
        public bool Alone { get { return away && Able; } }
        public bool Sending { get { return sending; } }
        public Supplies Supplies { get { return supplies; } }
        public User User { get { return who == null ? null : who.User; } }

        public List<Unsent> Waiting { get { return outbox.Orders.Where(unsent => unsent.Refusal == null).ToList(); } }
        public List<Unsent> Refused { get { return outbox.Orders.Where(unsent => unsent.Refusal != null).ToList(); } }
        /// <summary>Something here is not at the server yet.</summary>
        public bool Pending { get { return outbox.Orders.Count > 0 || outbox.CashShifts.Count > 0; } }

        /// <summary>Orders that are only on this computer, of every cafe that worked on it: they would go together with the program.</summary>
        public static int OnlyHere()
        {
            return Vault.Names("outbox-").Select(Vault.Read<Outbox>).Where(kept => kept != null).Sum(kept => Math.Max(kept.Orders.Count, Math.Min(1, kept.CashShifts.Count)));
        }

        /// <summary>Asked from any thread before a request.</summary>
        public string Refuses(string path)
        {
            if (path.StartsWith("till-offline/", StringComparison.Ordinal)) return null;
            if (away) return NoNetwork;
            return kept.Any(path.Contains) ? NotSent : null;
        }

        // ---- who is at the till ----

        static string FileOf(string id) { return "employee-" + id; }

        public void Begin(User user)
        {
            who = Vault.Read<Colleague>(FileOf(user.Id)) ?? new Colleague { Id = user.Id };
            who.User = user;
            if (!away) { who.Seen = Moment(DateTime.UtcNow); who.Misses = 0; }
            Vault.Write(FileOf(who.Id), who);
            Take(Vault.Read<Supplies>(Answer("supplies")));
            age = 0;
            if (!away) Supply();
        }

        /// <summary>The same employee with other rights.</summary>
        public void Renew(User user)
        {
            if (who == null) return;
            who.User = user;
            Vault.Write(FileOf(who.Id), who);
        }

        /// <summary>The employee has left; what is not sent waits for whoever comes next.</summary>
        public void End()
        {
            Flush();
            who = null;
            supplies = null;
            outbox = new Outbox();
            Count();
        }

        void Take(Supplies told)
        {
            supplies = told;
            if (told != null && outbox.CafeId != told.CafeId) outbox = Vault.Read<Outbox>("outbox-" + told.CafeId) ?? new Outbox { CafeId = told.CafeId };
            Count();
        }

        /// <summary>The program has started and the server is silent: the employee whose session this is goes on working.</summary>
        public User Resume()
        {
            var id = Server.Claim(app.Settings.ReadSession(), "sub") as string;
            var known = id == null ? null : Vault.Read<Colleague>(FileOf(id));
            if (known == null || known.Pass == null || known.User == null || !Trust(known)) return null;
            away = true;
            return known.User;
        }

        static bool Trust(Colleague known) { return known.Seen != null && DateTime.UtcNow - Parsed(known.Seen) < Trusted; }

        // ---- the lock ----

        static string Hash(string pin, string salt)
        {
            using (var slow = new Rfc2898DeriveBytes(pin, Convert.FromBase64String(salt), 100000)) return Convert.ToBase64String(slow.GetBytes(32));
        }

        /// <summary>The server has let the employee in with this PIN: it will do without the server too.</summary>
        public async void Knew(User user, string pin)
        {
            var salt = new byte[16];
            using (var random = RandomNumberGenerator.Create()) random.GetBytes(salt);
            var text = Convert.ToBase64String(salt);
            var hash = await Task.Run(() => Hash(pin, text));
            var known = who != null && who.Id == user.Id ? who : Vault.Read<Colleague>(FileOf(user.Id)) ?? new Colleague { Id = user.Id, User = user };
            known.Pin = hash;
            known.Salt = text;
            Vault.Write(FileOf(known.Id), known);
        }

        /// <summary>The till is being locked: the session is kept for the same PIN.</summary>
        public void Locking()
        {
            if (who == null) return;
            who.Session = app.Settings.ReadSession();
            Vault.Write(FileOf(who.Id), who);
        }

        /// <summary>A plain exit leaves nothing to come back with.</summary>
        public void Leaving()
        {
            if (who == null) return;
            who.Session = who.Pin = null;
            Vault.Write(FileOf(who.Id), who);
        }

        IEnumerable<Colleague> Known()
        {
            var cafe = Server.Claim(app.State.ReadDevice(), "cafeId") as string;
            return Vault.Names("employee-").Select(Vault.Read<Colleague>).Where(known => known != null && known.Pin != null && known.Pass != null && known.User != null && known.CafeId == cafe && Trust(known));
        }

        /// <summary>Those who can open the locked till without the server.</summary>
        public PinStaff[] Staff()
        {
            return Known().Where(known => known.Session != null).Select(known => new PinStaff { Id = known.Id, Name = known.User.Name, PositionName = known.User.PositionName }).OrderBy(known => known.Name).ToArray();
        }

        /// <summary>Whoever is at the till can come back after the lock.</summary>
        public bool CanLock { get { return app.State.ReadDevice() != null && who != null && who.Pin != null; } }

        public async Task<LoginAnswer> Unlock(string id, string pin)
        {
            var known = Known().FirstOrDefault(one => one.Id == id && one.Session != null);
            if (known == null) throw new ServerException(403, "Без интернета войти могут только те, кто уже открывал эту кассу своим ПИН-кодом");
            if (known.BlockedUntil != null && Parsed(known.BlockedUntil) > DateTime.UtcNow) throw new ServerException(403, "Слишком много неверных попыток. Подождите пять минут");
            var right = await Task.Run(() => Hash(pin, known.Salt)) == known.Pin;
            known.Misses = right ? 0 : known.Misses + 1;
            known.BlockedUntil = known.Misses >= PinTries ? Moment(DateTime.UtcNow + PinPause) : null;
            if (known.BlockedUntil != null) known.Misses = 0;
            Vault.Write(FileOf(known.Id), known);
            if (!right) throw new ServerException(401, "Неверный ПИН-код");
            away = true;
            return new LoginAnswer { User = known.User, RefreshToken = known.Session };
        }

        // ---- what the screens are made of ----

        string Answer(string name) { return "answer-" + who.Id + "-" + name; }

        /// <summary>The server's answer as it came: it is on the disk within a quarter of a minute.</summary>
        public void Remember(string name, string text) { if (who != null) fresh[name] = text; }

        public string Recall(string name) { string text; return who == null ? null : fresh.TryGetValue(name, out text) ? text : Vault.ReadText(Answer(name)); }

        void Flush()
        {
            if (who == null || fresh.Count == 0) return;
            var id = who.Id;
            var texts = fresh.ToList();
            fresh.Clear();
            Task.Run(() => { foreach (var pair in texts) Vault.WriteText("answer-" + id + "-" + pair.Key, pair.Value); });
        }

        /// <summary>The menu has changed: its additions and the prices of the sources are asked for again a little later.</summary>
        public void Stale() { age = Math.Max(age, SuppliesLast - 10); }

        const int SuppliesLast = 30 * 60;

        async void Supply()
        {
            if (supplying || who == null) return;
            supplying = true;
            age = 0;
            var mine = who;
            try
            {
                var text = (await app.Server.Get<RawText>("till-offline/supplies")).Value;
                var told = await Task.Run(() => Json.Read<Supplies>(text));
                if (mine != who) return;
                Remember("supplies", text);
                Take(told);
                who.Pass = told.Pass;
                who.CafeId = told.CafeId;
                who.Seen = Moment(DateTime.UtcNow);
                Vault.Write(FileOf(who.Id), who);
                Drain();
                // Prices of the sources: their menus open here only when somebody takes such an order.
                foreach (var source in app.Store.Sources.ToList())
                {
                    foreach (var part in new[] { "categories", "dishes" })
                    {
                        var menu = await app.Server.Get<RawText>(part + "?orderSourceId=" + Uri.EscapeDataString(source.Id));
                        if (mine != who) return;
                        Remember(part + source.Id + "|", menu.Value);
                    }
                }
            }
            catch (ServerException error)
            {
                // An older server knows nothing of it: the till works as it did, with the connection only.
                Log.Write("offline supplies: " + error.Status + " " + error.Message);
                age = SuppliesLast - 60;
            }
            catch (Exception error) { Log.Error("offline supplies", error); }
            finally { supplying = false; }
        }

        // ---- the connection ----

        /// <summary>A request went unanswered or the live connection broke: is it the whole server?</summary>
        public void Doubt() { if (away || Able) Probe(); }

        async void Probe()
        {
            if (probing) return;
            probing = true;
            try
            {
                var time = await app.Server.Reach();
                if (time != null)
                {
                    outbox.ClockShift = (time.Value - DateTime.UtcNow).TotalSeconds;
                    if (away) Back();
                }
                else if (Able) Lost();
            }
            finally { probing = false; }
        }

        public void Lost()
        {
            if (away) return;
            away = true;
            Log.Write("the server is away: the till works by itself");
            app.Server.Reconnect();
            app.Store.Keep();
            Flush();
            app.Shell.Invalidate();
        }

        void Back()
        {
            away = false;
            Log.Write("the server is back; not sent: " + outbox.Orders.Count);
            app.Server.Reconnect();
            if (!app.Live.Connected) app.Live.Reset();
            Supply();
            app.Store.Refresh(Part.All);
            app.Returned();
            app.Shell.Invalidate();
            Drain();
        }

        /// <summary>Every second.</summary>
        public void Tick(int seconds)
        {
            if (seconds % 15 == 0) Flush();
            if (away) { if (seconds % 5 == 0) Probe(); return; }
            if (who == null) return;
            if (++age >= SuppliesLast) Supply();
            if (seconds % 5 == 0) Drain();
            // The live connection is the first to notice; requests of the till may come only a minute later.
            if (seconds % 10 == 0 && !app.Live.Connected) Doubt();
        }

        // ---- the work that waits for the server ----

        public DateTime Now { get { return DateTime.UtcNow.AddSeconds(outbox.ClockShift); } }
        public static string Moment(DateTime time) { return time.ToString("yyyy-MM-ddTHH:mm:ss.fffZ", CultureInfo.InvariantCulture); }
        static DateTime Parsed(string moment) { return DateTime.Parse(moment, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal); }

        /// <summary>«№А5»: the letter of this register and a count of its own, so that two tills never give out the same.</summary>
        public string NextNumber()
        {
            var register = app.State.Register ?? (app.Store.Cash == null ? null : app.Store.Cash.Register);
            var day = DateTime.Now.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            if (outbox.Day != day) { outbox.Day = day; outbox.Count = 0; }
            return "№" + Letters[register == null || register.Number < 1 ? 0 : (register.Number - 1) % Letters.Length] + ++outbox.Count;
        }

        /// <summary>One step of the work, in the name of whoever is at the till.</summary>
        public Dictionary<string, object> Step(string kind)
        {
            return new Dictionary<string, object> { { "id", Guid.NewGuid().ToString() }, { "kind", kind }, { "at", Moment(Now) }, { "pass", who.Pass } };
        }

        public Unsent Find(string id) { return outbox.Orders.FirstOrDefault(unsent => unsent.Order.Id == id); }
        public bool Keeps(string id) { return Find(id) != null; }
        public IEnumerable<Order> Orders { get { return outbox.Orders.Select(unsent => unsent.Order); } }

        /// <summary>The order as it is now, and what was done to make it so.</summary>
        public Unsent Hold(Order order, Dictionary<string, object> step)
        {
            var unsent = Find(order.Id);
            if (unsent == null) outbox.Orders.Add(unsent = new Unsent { Steps = new List<Dictionary<string, object>>() });
            unsent.Order = order;
            unsent.Steps.Add(step);
            Save();
            app.Store.Relay();
            return unsent;
        }

        /// <summary>The shift is opened here; the server writes it down with the same time and sum.</summary>
        public void OpenCashShift(decimal amount)
        {
            outbox.CashShifts.Add(new Dictionary<string, object> { { "at", Moment(Now) }, { "pass", who.Pass }, { "amount", amount } });
            Save();
        }

        /// <summary>The till's own shift, until the server knows of it.</summary>
        public CashShift OpenedHere
        {
            get
            {
                return outbox.CashShifts.Count == 0 || who == null ? null
                    : new CashShift { Id = "here", ExpectedAmount = Convert.ToDecimal(outbox.CashShifts[0]["amount"], CultureInfo.InvariantCulture), OpenedById = who.Id, OpenedByName = who.User.Name };
            }
        }

        public void Save()
        {
            Count();
            // Nothing may be lost: it is on the disk before the cashier goes on.
            if (outbox.CafeId != null && !Vault.Write("outbox-" + outbox.CafeId, outbox)) app.Shell.Say(Lang.T("Не удалось сохранить заказ на диск этого компьютера. Освободите место и не закрывайте программу"), Note.Error, 15);
        }

        void Count()
        {
            kept = outbox.Orders.Select(unsent => unsent.Order.Id).ToArray();
            app.Shell.Invalidate();
        }

        sealed class Refusal { public int Status { get; set; } public string Message { get; set; } }
        sealed class Taken { public int Done { get; set; } public Refusal Refusal { get; set; } public Order Order { get; set; } }

        public void Nudge() { if (!away) Drain(); }

        /// <summary>Brings the work to the server. What it refuses waits for a person, the rest goes on.</summary>
        async void Drain()
        {
            if (sending || away || !Able || !app.Server.SignedIn || (outbox.CashShifts.Count == 0 && !outbox.Orders.Any(Sendable))) return;
            sending = true;
            var mine = outbox;
            var sent = 0;
            app.Shell.Invalidate();
            try
            {
                while (mine.CashShifts.Count > 0) await SendCashShift(mine);
                foreach (var unsent in mine.Orders.Where(Sendable).ToList())
                {
                    if (mine != outbox) return;
                    if (await Send(mine, unsent)) sent++;
                }
            }
            catch (ServerException error) { Log.Write("offline orders are not sent: " + error.Status + " " + error.Message); }
            catch (Exception error) { Log.Error("offline orders", error); }
            finally
            {
                sending = false;
                app.Store.Relay();
                app.Shell.Invalidate();
            }
            if (sent == 0) return;
            app.Store.Refresh(Part.Tables | Part.Cash);
            app.Shell.Say(Lang.T("Заказы, оформленные без интернета, отправлены на сервер") + ": " + sent, Note.Success, 6);
        }

        static bool Sendable(Unsent unsent) { return unsent.Refusal == null && unsent.Printing == 0; }

        async Task SendCashShift(Outbox from)
        {
            try { await app.Server.Post("till-offline/cash-shift", from.CashShifts[0]); }
            catch (ServerException error)
            {
                if (error.Status == 0 || error.Status == 401 || error.Status >= 500) throw;
                app.Shell.Say(Lang.T("Кассовая смена, открытая без интернета, не записана") + ": " + Lang.T(error.Message) + ". " + Lang.T("Откройте её снова"), Note.Error, 15);
            }
            from.CashShifts.RemoveAt(0);
            Save();
            app.Store.Refresh(Part.Cash);
        }

        async Task<bool> Send(Outbox from, Unsent unsent)
        {
            Order order = null;
            while (unsent.Steps.Count > 0)
            {
                // The cashier may go on with this order while the server answers: those steps go in the next letter.
                if (!Sendable(unsent)) return false;
                var steps = unsent.Steps.ToList();
                Taken taken;
                try { taken = await app.Server.Post<Taken>("till-offline/orders", new Body().With("orderId", unsent.Order.Id).With("operations", steps)); }
                catch (ServerException error)
                {
                    if (error.Status == 0 || error.Status == 401 || error.Status >= 500) throw;
                    taken = new Taken { Refusal = new Refusal { Message = error.Message } };
                }
                unsent.Steps.RemoveRange(0, Math.Min(taken.Done, steps.Count));
                if (taken.Refusal != null || taken.Done < steps.Count) unsent.Refusal = taken.Refusal == null ? "Произошла ошибка. Попробуйте ещё раз." : taken.Refusal.Message;
                order = taken.Order ?? order;
                if (from == outbox) Save();
                if (unsent.Refusal == null) continue;
                Log.Write("offline order " + unsent.Order.OrderNumber + " is refused: " + unsent.Refusal);
                app.Shell.Say(Lang.T("Заказ") + " " + Format.OrderNumber(unsent.Order.OrderNumber) + " " + Lang.T("не принят сервером") + ": " + Lang.T(unsent.Refusal), Note.Error, 12);
                return false;
            }
            Release(from, unsent, order);
            return true;
        }

        /// <summary>From now on the order is the server's.</summary>
        void Release(Outbox from, Unsent unsent, Order order)
        {
            from.Orders.Remove(unsent);
            if (from == outbox) Save();
            Log.Write("offline order " + unsent.Order.OrderNumber + " is at the server" + (order == null ? "" : " as " + order.OrderNumber));
            if (order != null) app.Store.Put(order);
            app.Store.Relay();
        }

        /// <summary>Once more, after the reason has been put right: all of the refused, or one.</summary>
        public void Retry(Unsent one = null)
        {
            foreach (var unsent in outbox.Orders.Where(unsent => one == null || unsent == one)) unsent.Refusal = null;
            Save();
            Nudge();
        }

        /// <summary>What the server has not taken is given up; the order stays as it is there.</summary>
        public void Drop(Unsent unsent)
        {
            Log.Write("offline order " + unsent.Order.OrderNumber + " is given up by " + (who == null ? "" : who.User.Name) + ": " + Json.Write(unsent.Steps.Select(step => step["kind"])) + " " + unsent.Refusal);
            Release(outbox, unsent, null);
            app.Store.Refresh(Part.Tables | Part.Cash);
        }
    }
}
