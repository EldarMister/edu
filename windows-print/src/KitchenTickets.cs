using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

namespace EduPos.Print
{
    /// <summary>Where the dishes of an order go: the kitchen, the bar or a station the owner has added.</summary>
    sealed class PrepStation
    {
        public string Id { get; set; }
        public string Name { get; set; }
        public bool IsActive { get; set; }
        /// <summary>«screen» — the cook's tablet, «both» — the tablet and paper, «tickets» — paper only.</summary>
        public string OrderMode { get; set; }
        /// <summary>When a program last asked for the tickets of this station.</summary>
        public string TicketsAskedAt { get; set; }

        public bool Prints { get { return IsActive && (OrderMode == "both" || OrderMode == "tickets"); } }
    }

    /// <summary>A paper for the cook, composed by the server.</summary>
    sealed class KitchenTicket
    {
        public string Id { get; set; }
        public string Station { get; set; }
        public string OrderNumber { get; set; }
        public ReceiptDocument Document { get; set; }
    }

    /// <summary>
    /// Prints the cooks' tickets of the stations that have a printer on this computer. The server gives a ticket out until
    /// it hears that the paper has come out, so nothing is lost with the printer off or the program closed; a ticket given
    /// out for the second time says «ПОВТОР». The till and the print program share this file.
    /// </summary>
    sealed class KitchenTickets
    {
        static readonly TimeSpan PollLive = TimeSpan.FromSeconds(20), PollAlone = TimeSpan.FromSeconds(4);
        static readonly TimeSpan Patience = TimeSpan.FromSeconds(20);

        readonly Settings settings;
        readonly Func<string[], Task<KitchenTicket[]>> take;
        readonly Func<string, Task> report;
        readonly Func<bool> ready, live;
        readonly SemaphoreSlim wake = new SemaphoreSlim(0, 1);
        readonly HashSet<string> printed = new HashSet<string>();
        readonly List<string> unsaid = new List<string>();
        /// <summary>What is wrong with a printer, and whether the staff has been told.</summary>
        readonly Dictionary<string, Failure> troubles = new Dictionary<string, Failure>();

        sealed class Failure { public string Text; public int Times; public bool Told; }

        /// <summary>A trouble the staff has to see: a title and a text. Comes from any thread.</summary>
        public event Action<string, string> Notice;
        /// <summary>The paper of this ticket has come out.</summary>
        public event Action<KitchenTicket> Printed;

        /// <param name="ready">Somebody is signed in and printing is not paused.</param>
        /// <param name="live">Events come by themselves: the clock is only for what they miss.</param>
        public KitchenTickets(Settings settings, Func<string[], Task<KitchenTicket[]>> take, Func<string, Task> report, Func<bool> ready, Func<bool> live)
        {
            this.settings = settings;
            this.take = take;
            this.report = report;
            this.ready = ready;
            this.live = live;
        }

        /// <summary>Asks the server now: an order has changed or another printer is chosen.</summary>
        public void Wake()
        {
            try { wake.Release(); }
            catch (SemaphoreFullException) { }
        }

        /// <summary>The printer of the station on this computer; null — its tickets are not printed here.</summary>
        public static string PrinterOf(Settings settings, string station)
        {
            string printer;
            return settings.TicketPrinters != null && settings.TicketPrinters.TryGetValue(station, out printer) && !string.IsNullOrEmpty(printer) ? printer : null;
        }

        public void Choose(string station, string printer)
        {
            var chosen = settings.TicketPrinters == null ? new Dictionary<string, string>() : new Dictionary<string, string>(settings.TicketPrinters);
            if (string.IsNullOrEmpty(printer)) chosen.Remove(station);
            else chosen[station] = printer;
            settings.TicketPrinters = chosen;
            lock (troubles) foreach (var name in troubles.Keys.Where(name => !chosen.ContainsValue(name)).ToList()) troubles.Remove(name);
            settings.Save();
            Wake();
        }

        /// <summary>A printer that does not print the tickets now; null — all is well.</summary>
        public string Trouble { get { lock (troubles) return troubles.Where(pair => pair.Value.Told).Select(pair => pair.Value.Text + ": «" + pair.Key + "»").FirstOrDefault(); } }

        public async Task Run(CancellationToken stop)
        {
            string failed = null;
            while (!stop.IsCancellationRequested)
            {
                try
                {
                    if (ready()) await Once(stop).ConfigureAwait(false);
                    failed = null;
                }
                catch (OperationCanceledException) { if (stop.IsCancellationRequested) return; }
                catch (Exception error)
                {
                    // Without the network the same words would fill the log every four seconds.
                    if (failed != error.Message) Log.Write("kitchen tickets: " + error.Message);
                    failed = error.Message;
                }
                try { await wake.WaitAsync(live() && failed == null ? PollLive : PollAlone, stop).ConfigureAwait(false); }
                catch (OperationCanceledException) { return; }
            }
        }

        async Task Once(CancellationToken stop)
        {
            await Report().ConfigureAwait(false);
            var chosen = settings.TicketPrinters;
            if (chosen == null || chosen.Count == 0) return;
            // What a printer that is off would print waits on the server: another computer may take it.
            var open = new List<string>();
            foreach (var printer in chosen.Values.Distinct().ToList())
            {
                var state = Printers.State(printer);
                if (state.Exists && !state.Holds) open.AddRange(chosen.Where(pair => pair.Value == printer).Select(pair => pair.Key));
                Tell(printer, state.Problem, 2);
            }
            if (open.Count == 0) return;
            var failed = new HashSet<string>();
            foreach (var ticket in await take(open.ToArray()).ConfigureAwait(false) ?? new KitchenTicket[0])
            {
                string printer;
                if (ticket.Document == null || ticket.Station == null || !chosen.TryGetValue(ticket.Station, out printer)) continue;
                if (printed.Contains(ticket.Id)) { unsaid.Add(ticket.Id); continue; }
                // The rest of a printer that has just failed comes again in a minute.
                if (failed.Contains(printer)) continue;
                var problem = await Deliver(ticket.Document, printer, stop).ConfigureAwait(false);
                if (problem != null)
                {
                    Log.Write("kitchen ticket " + ticket.OrderNumber + " is not printed: " + problem);
                    failed.Add(printer);
                    Tell(printer, problem, 1);
                    continue;
                }
                Log.Write("kitchen ticket " + ticket.OrderNumber + ": " + ticket.Document.Title);
                printed.Add(ticket.Id);
                unsaid.Add(ticket.Id);
                var handler = Printed;
                if (handler != null) handler(ticket);
                await Report().ConfigureAwait(false);
            }
            await Report().ConfigureAwait(false);
        }

        /// <summary>What did not get through is told with the next question.</summary>
        async Task Report()
        {
            foreach (var id in unsaid.Distinct().ToList())
            {
                await report(id).ConfigureAwait(false);
                unsaid.RemoveAll(known => known == id);
            }
        }

        /// <summary>A blink of the cable is not a trouble yet: it is told when it has lasted.</summary>
        void Tell(string printer, string problem, int after)
        {
            lock (troubles)
            {
                Failure trouble;
                if (problem == null) { troubles.Remove(printer); return; }
                if (!troubles.TryGetValue(printer, out trouble)) troubles[printer] = trouble = new Failure();
                trouble.Text = problem;
                if (++trouble.Times < after || trouble.Told) return;
                trouble.Told = true;
            }
            var handler = Notice;
            if (handler != null) handler(problem, "Бегунки на кухню не печатаются. Проверьте принтер «" + printer + "»: они выйдут сами, как только он заработает.");
        }

        /// <summary>The settings of the receipt printer with another printer in them.</summary>
        Settings For(string printer)
        {
            return new Settings { Printer = printer, Paper = settings.TicketPaper ?? settings.Paper, Length = printer == settings.Printer ? settings.Length : "driver" };
        }

        /// <summary>Hands the paper to Windows and follows it out of the printer's queue; returns what went wrong, null — nothing.</summary>
        public async Task<string> Deliver(ReceiptDocument document, string printer, CancellationToken stop)
        {
            var name = "EDU POS · " + document.Title + " · " + Guid.NewGuid().ToString("N").Substring(0, 8);
            var paper = For(printer);
            var handing = Task.Run(() => Printers.Print(document, paper, name));
            await Task.WhenAny(handing, Task.Delay(Patience, stop)).ConfigureAwait(false);
            stop.ThrowIfCancellationRequested();
            if (!handing.IsCompleted) return "Принтер не отвечает";
            string file;
            try { file = await handing.ConfigureAwait(false); }
            catch (Exception error) { return error.Message; }
            if (file != null) return null;
            for (var sent = DateTime.UtcNow; ; await Task.Delay(300, stop).ConfigureAwait(false))
            {
                string problem;
                var progress = Printers.Progress(printer, name, out problem);
                if (progress == JobProgress.Gone) return null;
                if (progress == JobProgress.Cancelled) return "Документ убрали из очереди принтера";
                if (DateTime.UtcNow - sent < Patience) continue;
                // It must not come out later by surprise: the server gives this ticket out again.
                Printers.Cancel(printer, name);
                return problem ?? "Принтер не отвечает";
            }
        }

        /// <summary>A slip for the kitchen printer, in the letters of a real ticket.</summary>
        public static ReceiptDocument Sample(string station, string time)
        {
            Func<string, float, bool, string, float, ReceiptBlock> text = (value, size, bold, align, after) => new ReceiptBlock { Kind = "text", Text = value, Size = size, Bold = bold, Align = align, After = after };
            return new ReceiptDocument
            {
                Title = "Пробный бегунок",
                Blocks = new[]
                {
                    text(station, 14, true, "center", 2), text("№0", 32, true, "center", 0), text("Пробный бегунок", 21, true, "center", 3), text(time, 12, false, "center", 0),
                    new ReceiptBlock { Kind = "line", Style = "dash" },
                    text("2 × Лагман", 19, true, null, 0), text("Без лука", 16, false, null, 7), text("1 × Плов", 19, true, null, 7),
                },
            };
        }
    }
}
