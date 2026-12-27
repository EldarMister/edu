using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

namespace EduPos.Print
{
    enum Tone { Ok, Busy, Warning, Error, Off }

    enum StatusAction { None, ChoosePrinter, Resume }

    /// <summary>What the station is doing now, for the window and the icon next to the clock.</summary>
    sealed class StationStatus
    {
        public Tone Tone;
        public string Title;
        public string Text;
        public StatusAction Action;
    }

    /// <summary>
    /// The print station itself, without a window: takes waiters' requests from the server and prints them one by one.
    /// A request is taken only when the printer can print, so with the printer off it waits at the till, as without the
    /// program. The server gives a request to whoever takes it first, so two stations never print it twice.
    /// </summary>
    sealed class Station
    {
        static readonly TimeSpan PollLive = TimeSpan.FromSeconds(30), PollAlone = TimeSpan.FromSeconds(5);
        /// <summary>A document that stands in the printer's queue longer than this is taken out: nobody needs it by then.</summary>
        static readonly TimeSpan PrinterPatience = TimeSpan.FromMinutes(10);
        /// <summary>A receipt leaves the queue of a working printer in a second or two.</summary>
        static readonly TimeSpan AnswerTime = TimeSpan.FromSeconds(15), TestPatience = TimeSpan.FromSeconds(20);
        static readonly TimeSpan OfflineGrace = TimeSpan.FromSeconds(12);
        const string NoAnswer = "Принтер не отвечает";
        const string Interrupted = "Печать прервалась: программа или компьютер выключились. Проверьте, вышел ли документ";

        readonly Settings settings;
        readonly Api api;
        readonly LiveEvents live;
        readonly SiteInfo site;
        readonly KitchenTickets tickets;
        volatile PrepStation[] stations = new PrepStation[0];
        readonly object gate = new object();
        readonly List<Job> jobs;
        readonly Queue<Job> queue = new Queue<Job>();
        readonly HashSet<string> known = new HashSet<string>();
        readonly SemaphoreSlim work = new SemaphoreSlim(0), wake = new SemaphoreSlim(0, 1);
        readonly CancellationTokenSource stop = new CancellationTokenSource();

        PrinterState printer = new PrinterState();
        string cafe, register, denied;
        bool answered, printing, troubled, silent;
        DateTime? offlineSince;

        /// <summary>Something to show has changed. Comes from any thread.</summary>
        public event Action Changed;
        /// <summary>Something the staff has to see even with the window closed: a title and a text.</summary>
        public event Action<string, string> Notice;

        public Station(Settings settings, Api api, SiteInfo site)
        {
            this.settings = settings;
            this.api = api;
            this.site = site;
            live = new LiveEvents(api);
            live.Requested += request => { if (Ready) Enqueue(request); };
            live.SettingsChanged += Poll;
            tickets = new KitchenTickets(settings, api.TakeTickets, api.TicketPrinted, () => api.SignedIn && denied == null && !settings.Paused, () => live.Connected);
            tickets.Notice += (printer, problem) => { Tell(problem, "Бегунки на кухню не печатаются. Проверьте принтер «" + printer + "»: они выйдут сами, как только он заработает."); Raise(); };
            tickets.Printed += Remember;
            live.TicketsChanged += tickets.Wake;
            live.Opened += Poll;
            live.Closed += Poll;
            api.SessionEnded += () =>
            {
                live.Reset();
                Tell("Печать чеков остановлена", "Войдите в EDU POS Печать ещё раз: сессия закончилась.");
                Raise();
            };
            // What was never taken still waits on the server and comes with the first poll.
            jobs = Journal.Load().Where(job => job.Taken || job.State == JobState.Failed || job.State == JobState.Printed).ToList();
            foreach (var job in jobs)
            {
                known.Add(job.Id);
                if (job.State == JobState.Printed || job.State == JobState.Failed) continue;
                job.State = JobState.Failed;
                job.Note = Interrupted;
            }
        }

        public void Start()
        {
            Run(() => live.Run(stop.Token));
            Run(PollLoop);
            Run(WorkLoop);
            Run(PrinterLoop);
            Run(() => tickets.Run(stop.Token));
        }

        void Run(Func<Task> loop)
        {
            Task.Run(async () =>
            {
                while (!stop.IsCancellationRequested)
                {
                    try
                    {
                        await loop().ConfigureAwait(false);
                    }
                    catch (OperationCanceledException)
                    {
                        return;
                    }
                    catch (Exception error)
                    {
                        // One bad answer must not end printing for the day.
                        Log.Error("station", error);
                        await Task.Delay(2000).ConfigureAwait(false);
                    }
                }
            });
        }

        public void Stop() { stop.Cancel(); }

        // ---- for the window ----

        public string Cafe { get { return cafe; } }
        public string Register { get { return register; } }
        public PrinterState PrinterNow { get { return printer; } }
        public KitchenTickets Tickets { get { return tickets; } }
        /// <summary>The stations whose cooks work by paper tickets.</summary>
        public List<PrepStation> TicketStations { get { return stations.Where(station => station.Prints).ToList(); } }
        /// <summary>Those of them that print on this computer.</summary>
        public List<PrepStation> KitchenHere { get { return TicketStations.Where(station => KitchenTickets.PrinterOf(settings, station.Id) != null).ToList(); } }
        public bool SignedIn { get { return api.SignedIn; } }

        public bool Busy
        {
            get { lock (gate) return printing || queue.Count > 0; }
        }

        /// <summary>Copies, newest first: the window reads them without the lock.</summary>
        public List<Job> Jobs()
        {
            lock (gate) return jobs.Select(Copy).ToList();
        }

        static Job Copy(Job job)
        {
            return new Job
            {
                Id = job.Id, Title = job.Title, Place = job.Place, Waiter = job.Waiter, Amount = job.Amount, At = job.At, State = job.State,
                Note = job.Note, Taken = job.Taken, Reported = job.Reported,
            };
        }

        public StationStatus Status()
        {
            if (!api.SignedIn) return new StationStatus { Tone = Tone.Error, Title = "Нужен вход", Text = "Войдите, чтобы чеки печатались на этом компьютере." };
            var offline = offlineSince;
            if (offline != null && DateTime.UtcNow - offline > OfflineGrace)
                return new StationStatus { Tone = Tone.Error, Title = "Нет связи с сервером", Text = "Программа переподключается сама. Заявки, которые придут за это время, напечатаются после восстановления связи." };
            if (denied != null) return new StationStatus { Tone = Tone.Error, Title = "Эта учётная запись не печатает чеки", Text = denied };
            if (!answered) return new StationStatus { Tone = Tone.Busy, Title = "Подключаемся…", Text = "Получаем настройки заведения." };
            var kitchen = KitchenHere;
            if (kitchen.Count > 0 && settings.Paused)
                return new StationStatus { Tone = Tone.Off, Title = "Печать на паузе", Text = "Бегунки и заявки официантов ждут. Бегунки, которым больше трёх часов, уже не напечатаются.", Action = StatusAction.Resume };
            var trouble = kitchen.Count > 0 ? tickets.Trouble : null;
            if (trouble != null)
                return new StationStatus { Tone = Tone.Error, Title = "Бегунки не печатаются", Text = trouble + ". Проверьте принтер на кухне: бегунки выйдут сами, как только он заработает.", Action = StatusAction.ChoosePrinter };
            if (register == null && kitchen.Count > 0)
                return new StationStatus { Tone = Tone.Ok, Title = "Бегунки печатаются", Text = string.Join(", ", kitchen.Select(station => station.Name)) + ": бегунки выходят сами. Чеки официантов печатают на кассе: автопечать выключена." };
            var silentKitchen = register == null && string.IsNullOrEmpty(settings.Printer) ? TicketStations.FirstOrDefault() : null;
            if (silentKitchen != null)
                return new StationStatus { Tone = Tone.Warning, Title = "Выберите принтер на кухне", Text = "«" + silentKitchen.Name + "» работает по бегункам. Укажите, на каком принтере их печатать.", Action = StatusAction.ChoosePrinter };
            if (register == null)
                return new StationStatus { Tone = Tone.Warning, Title = "Автопечать выключена", Text = "Владелец включает её в EDU POS: «Настройки» → «Чек и ККМ» → «Автопечать заявок официантов». Пока заявки ждут на кассе." };
            if (string.IsNullOrEmpty(settings.Printer))
                return new StationStatus { Tone = Tone.Warning, Title = "Выберите принтер чеков", Text = "Укажите, на каком принтере печатать чеки и счета.", Action = StatusAction.ChoosePrinter };
            if (settings.Paused)
                return new StationStatus { Tone = Tone.Off, Title = "Печать на паузе", Text = "Новые заявки официантов ждут на кассе в разделе «Печать чека».", Action = StatusAction.Resume };
            if (!printer.Exists)
                return new StationStatus { Tone = Tone.Error, Title = "Принтер не найден", Text = "Принтера «" + settings.Printer + "» больше нет в Windows. Подключите его или выберите другой.", Action = StatusAction.ChoosePrinter };
            if (printer.Problem != null)
                return new StationStatus { Tone = Tone.Error, Title = printer.Problem, Text = "Проверьте принтер «" + settings.Printer + "». Печать продолжится сама." };
            if (silent)
                return new StationStatus { Tone = Tone.Error, Title = NoAnswer, Text = "Чек не выходит из очереди Windows. Проверьте, что принтер «" + settings.Printer + "» включён и подключён, и сделайте пробную печать.", Action = StatusAction.ChoosePrinter };
            if (printer.ToFile)
                return new StationStatus { Tone = Tone.Warning, Title = "Чеки сохраняются в файлы", Text = "«" + settings.Printer + "» не печатает на бумаге. Выберите принтер чеков.", Action = StatusAction.ChoosePrinter };
            if (Busy) return new StationStatus { Tone = Tone.Busy, Title = "Печатаем…", Text = "Документ отправлен на принтер." };
            return new StationStatus { Tone = Tone.Ok, Title = "Готово к печати", Text = "Чеки и счета печатаются сами, как только официант нажмёт печать." };
        }

        /// <summary>Asks the server now: after signing in, a changed setting or a printer that came back.</summary>
        public void Poll()
        {
            try { wake.Release(); }
            catch (SemaphoreFullException) { }
        }

        public async Task SignIn(string phone, string password)
        {
            await site.Refresh().ConfigureAwait(false);
            await api.Login(phone, password).ConfigureAwait(false);
            Forget();
            if (string.IsNullOrEmpty(settings.Printer)) SetPrinter(Printers.GuessReceipt());
            live.Reset();
            Poll();
            Raise();
        }

        public void SignOut()
        {
            api.Logout();
            live.Reset();
            Forget();
            Raise();
        }

        void Forget()
        {
            cafe = register = denied = null;
            stations = new PrepStation[0];
            answered = false;
            offlineSince = null;
        }

        public void SetPaused(bool paused)
        {
            settings.Paused = paused;
            settings.Save();
            tickets.Wake();
            Log.Write(paused ? "paused" : "resumed");
            Poll();
            Raise();
        }

        public void SetPrinter(string name)
        {
            if (name != settings.Printer) silent = false;
            settings.Printer = name;
            settings.Save();
            printer = Printers.State(name);
            Poll();
            Raise();
        }

        /// <summary>Prints a failed document again; one that was never taken is taken first.</summary>
        public void Retry(string id)
        {
            lock (gate)
            {
                var job = jobs.FirstOrDefault(item => item.Id == id);
                if (job == null || job.State != JobState.Failed) return;
                Set(job, JobState.Queued, null);
                queue.Enqueue(job);
            }
            work.Release();
            Raise();
        }

        /// <summary>Takes the document that waits for the printer out of its queue.</summary>
        public void Cancel(string id)
        {
            lock (gate)
            {
                var job = jobs.FirstOrDefault(item => item.Id == id);
                if (job != null && job.State == JobState.Waiting) job.CancelAsked = true;
            }
        }

        // ---- requests ----

        bool Ready
        {
            get
            {
                return api.SignedIn && denied == null && register != null && !settings.Paused
                    && !string.IsNullOrEmpty(settings.Printer) && printer.Exists && !printer.Holds;
            }
        }

        async Task PollLoop()
        {
            while (true)
            {
                if (api.SignedIn) await PollOnce().ConfigureAwait(false);
                await wake.WaitAsync(live.Connected ? PollLive : PollAlone, stop.Token).ConfigureAwait(false);
            }
        }

        async Task PollOnce()
        {
            try
            {
                if (api.Server == null) await site.Refresh().ConfigureAwait(false);
                var answer = await api.Station().ConfigureAwait(false);
                if (!api.SignedIn) return;
                offlineSince = null;
                denied = null;
                cafe = answer.CafeName;
                register = answer.Register == null ? null : answer.Register.Name;
                answered = true;
                stations = await api.Stations().ConfigureAwait(false) ?? new PrepStation[0];
                await ReportPrinted().ConfigureAwait(false);
                if (Ready) foreach (var request in answer.Requests ?? new PrintRequest[0]) Enqueue(request);
            }
            catch (ApiException error)
            {
                if (error.Status == 401) { }
                else if (error.Status == 403) { offlineSince = null; denied = error.Message; }
                else if (error.Temporary)
                {
                    if (offlineSince == null) { offlineSince = DateTime.UtcNow; Log.Write("offline: " + error.Message); }
                    // The server may have moved: the site knows its new address.
                    else if (DateTime.UtcNow - offlineSince > TimeSpan.FromMinutes(1)) await site.Refresh().ConfigureAwait(false);
                }
                else Log.Error("poll", error);
            }
            Raise();
        }

        /// <summary>A ticket that has come out stands in the journal next to the receipts.</summary>
        void Remember(KitchenTicket ticket)
        {
            var station = stations.FirstOrDefault(known => known.Id == ticket.Station);
            lock (gate)
            {
                jobs.Insert(0, new Job
                {
                    Id = ticket.Id, Title = "Бегунок " + ticket.OrderNumber, Place = station == null ? "Кухня" : station.Name, At = DateTime.UtcNow.ToString("o"),
                    State = JobState.Printed, Taken = true, Reported = true,
                });
                Journal.Trim(jobs);
                Journal.Save(jobs);
            }
            Raise();
        }

        void Enqueue(PrintRequest request)
        {
            if (request.Id == null || (request.Source ?? "request") != "request" || (request.Status ?? "pending") != "pending") return;
            lock (gate)
            {
                if (!known.Add(request.Id)) return;
                var job = Job.From(request);
                jobs.Insert(0, job);
                Journal.Trim(jobs);
                queue.Enqueue(job);
            }
            work.Release();
            Raise();
        }

        async Task WorkLoop()
        {
            while (true)
            {
                await work.WaitAsync(stop.Token).ConfigureAwait(false);
                Job job;
                lock (gate)
                {
                    if (queue.Count == 0) continue;
                    job = queue.Dequeue();
                    printing = true;
                }
                try
                {
                    await Handle(job).ConfigureAwait(false);
                }
                catch (OperationCanceledException)
                {
                    throw;
                }
                catch (HandledException) { }
                catch (Exception error)
                {
                    Log.Error("print " + job.Title, error);
                    Fail(job, error is ApiException ? error.Message : "Не удалось напечатать: " + error.Message);
                }
                finally
                {
                    lock (gate) printing = false;
                    Raise();
                }
            }
        }

        async Task Handle(Job job)
        {
            if (!job.Taken && !await Take(job).ConfigureAwait(false)) return;
            Update(job, JobState.Printing, null);
            var document = await Persist(() => api.Document(job.Id)).ConfigureAwait(false);
            if (document == null || document.Blocks == null) throw new InvalidOperationException("сервер не прислал чек");
            var delivery = await Print(job, document).ConfigureAwait(false);
            Update(job, JobState.Printed, document.Warning ?? (delivery.File == null ? null : "Сохранён в файл, на бумагу не напечатан"));
            Log.Write((delivery.File == null ? "printed " : "saved to a file ") + job.Title + (document.Warning == null ? "" : " — " + document.Warning));
            if (document.Warning != null) Tell(job.Title + " напечатан", document.Warning);
            await ReportPrinted().ConfigureAwait(false);
        }

        /// <summary>
        /// The server gives the request to this computer, or says it is already someone else's: then it leaves the journal.
        /// When the answer is lost on the way, the request may already be ours: the document tells, only its taker gets it.
        /// </summary>
        async Task<bool> Take(Job job)
        {
            var lost = false;
            while (true)
            {
                if (!Ready) { Drop(job, true); return false; }
                try
                {
                    await api.Approve(job.Id).ConfigureAwait(false);
                    break;
                }
                catch (ApiException error)
                {
                    if (error.Status == 400 || error.Status == 404)
                    {
                        if (lost && await IsOurs(job).ConfigureAwait(false)) break;
                        Drop(job, false);
                        return false;
                    }
                    if (error.Status == 401) { Drop(job, true); return false; }
                    if (!error.Temporary) throw;
                    lost = true;
                }
                await Task.Delay(3000, stop.Token).ConfigureAwait(false);
            }
            lock (gate) job.Taken = true;
            return true;
        }

        async Task<bool> IsOurs(Job job)
        {
            try
            {
                await Persist(() => api.Document(job.Id)).ConfigureAwait(false);
                return true;
            }
            catch (ApiException)
            {
                return false;
            }
        }

        /// <summary>Repeats a request through a short loss of the connection.</summary>
        async Task<T> Persist<T>(Func<Task<T>> ask)
        {
            for (var attempt = 1; ; attempt++)
            {
                try
                {
                    return await ask().ConfigureAwait(false);
                }
                catch (ApiException error)
                {
                    if (!error.Temporary || attempt == 20) throw;
                }
                await Task.Delay(3000, stop.Token).ConfigureAwait(false);
            }
        }

        async Task<Delivery> Print(Job job, ReceiptDocument document)
        {
            var told = false;
            var delivery = await Deliver(document, job.Title, PrinterPatience, () => job.CancelAsked, (problem, waited) =>
            {
                if (problem == null)
                {
                    if (job.State == JobState.Waiting) Update(job, JobState.Printing, null);
                    return;
                }
                if (job.State != JobState.Waiting || job.Note != problem) Update(job, JobState.Waiting, problem);
                if (told || waited < TimeSpan.FromSeconds(8)) return;
                told = true;
                Tell(problem, job.Title + " ждёт принтер. Напечатается сам, как только принтер будет готов.");
            }).ConfigureAwait(false);
            if (delivery.Problem == null) return delivery;
            var asked = job.CancelAsked;
            Log.Write("cancelled " + job.Title + ": " + delivery.Problem);
            Fail(job, asked ? "Печать отменена" : delivery.Problem == NoAnswer ? NoAnswer + ". Проверьте, вышел ли чек" : delivery.Problem, !asked);
            throw new HandledException();
        }

        /// <summary>What to tell whoever pressed «Пробная печать»: the sheet either comes out now or never.</summary>
        public Task<Delivery> Test(ReceiptDocument sample)
        {
            return Task.Run(() => Deliver(sample, "Пробная печать", TestPatience, () => false, (problem, waited) => { }));
        }

        /// <summary>
        /// Hands the document to Windows and follows it until it leaves the printer's queue: only then it is printed.
        /// Windows calls many printers ready until they fail to take a document, so a document that just stands there
        /// means the printer does not answer. What was not printed is taken out and does not come out later by surprise.
        /// </summary>
        async Task<Delivery> Deliver(ReceiptDocument document, string title, TimeSpan patience, Func<bool> cancelled, Action<string, TimeSpan> waiting)
        {
            var name = "EDU POS · " + title + " · " + Guid.NewGuid().ToString("N").Substring(0, 8);
            var target = settings.Printer;
            var sent = DateTime.UtcNow;
            // A driver may hang on its own window or a dead cable: the station goes on without it.
            var handing = Task.Run(() => Printers.Print(document, settings, name));
            await Task.WhenAny(handing, Task.Delay(AnswerTime, stop.Token)).ConfigureAwait(false);
            while (true)
            {
                string problem = null;
                var progress = JobProgress.Printing;
                if (handing.IsCompleted)
                {
                    var file = await handing.ConfigureAwait(false);
                    if (file != null) return new Delivery { File = file };
                    progress = Printers.Progress(target, name, out problem);
                }
                if (progress == JobProgress.Gone) { Silent(target, false); return new Delivery(); }
                if (progress == JobProgress.Cancelled) return new Delivery { Problem = "Документ убрали из очереди принтера" };
                var waited = DateTime.UtcNow - sent;
                if (progress == JobProgress.Printing && waited > AnswerTime)
                {
                    problem = NoAnswer;
                    Silent(target, true);
                }
                waiting(problem, waited);
                if (problem != null && (cancelled() || waited > patience))
                {
                    Printers.Cancel(target, name);
                    return new Delivery { Problem = problem };
                }
                await Task.Delay(400, stop.Token).ConfigureAwait(false);
            }
        }

        /// <summary>Whether the chosen printer left the last document without an answer.</summary>
        void Silent(string name, bool now)
        {
            if (name != settings.Printer || silent == now) return;
            silent = now;
            Log.Write(now ? "printer: does not answer" : "printer: answers again");
            Raise();
        }

        /// <summary>The job has already been marked and explained.</summary>
        sealed class HandledException : Exception { }

        /// <summary>Tells the server what is printed, so the waiter knows; what did not get through is told with the next poll.</summary>
        async Task ReportPrinted()
        {
            List<Job> unsaid;
            lock (gate) unsaid = jobs.Where(job => job.State == JobState.Printed && !job.Reported).ToList();
            foreach (var job in unsaid)
            {
                try
                {
                    await api.Printed(job.Id).ConfigureAwait(false);
                }
                catch (ApiException error)
                {
                    if (error.Temporary || error.Status == 401) return;
                    // The request has expired: there is nobody to tell.
                    Log.Write("not reported " + job.Title + ": " + error.Message);
                }
                lock (gate)
                {
                    job.Reported = true;
                    Journal.Save(jobs);
                }
            }
        }

        /// <summary>The request is not ours. Left for later, it comes again with the next poll.</summary>
        void Drop(Job job, bool later)
        {
            lock (gate)
            {
                jobs.Remove(job);
                if (later) known.Remove(job.Id);
                Journal.Save(jobs);
            }
        }

        void Fail(Job job, string note, bool tell = true)
        {
            Update(job, JobState.Failed, note);
            if (tell) Tell(job.Title + " не напечатан", note);
        }

        void Update(Job job, JobState state, string note)
        {
            lock (gate) Set(job, state, note);
            Raise();
        }

        void Set(Job job, JobState state, string note)
        {
            job.State = state;
            job.Note = note;
            job.CancelAsked = false;
            job.At = DateTime.UtcNow.ToString("o");
            Journal.Save(jobs);
        }

        // ---- the printer ----

        async Task PrinterLoop()
        {
            while (true)
            {
                var name = settings.Printer;
                if (!string.IsNullOrEmpty(name))
                {
                    var now = Printers.State(name);
                    var before = printer;
                    if (name == settings.Printer)
                    {
                        printer = now;
                        if (now.Exists != before.Exists || now.Holds != before.Holds || now.Problem != before.Problem)
                        {
                            Log.Write("printer: " + (now.Problem ?? "ready"));
                            Poll();
                            Raise();
                        }
                        await TellTrouble(now).ConfigureAwait(false);
                    }
                }
                await Task.Delay(3000, stop.Token).ConfigureAwait(false);
            }
        }

        /// <summary>A printer switched off is announced once; a blink of the cable is not.</summary>
        async Task TellTrouble(PrinterState state)
        {
            if (state.Problem == null) { troubled = false; return; }
            if (troubled || !api.SignedIn || register == null || settings.Paused) return;
            await Task.Delay(5000, stop.Token).ConfigureAwait(false);
            var again = Printers.State(settings.Printer);
            if (again.Problem == null) return;
            troubled = true;
            Tell(again.Problem, "Чеки не печатаются. Проверьте принтер «" + settings.Printer + "».");
        }

        void Tell(string title, string text)
        {
            var handler = Notice;
            if (settings.Notify && handler != null) handler(title, text);
        }

        void Raise()
        {
            var handler = Changed;
            if (handler != null) handler();
        }
    }
}
