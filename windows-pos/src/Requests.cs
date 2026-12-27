using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>What a device that prints for the waiters asks the server for.</summary>
    sealed class PrintStation
    {
        /// <summary>The till that prints the requests by itself; null — they wait for the cashier.</summary>
        public Register Register { get; set; }
        /// <summary>The till this computer is.</summary>
        public Register Till { get; set; }
        public PrintRequest[] Requests { get; set; }
    }

    /// <summary>
    /// The bills and receipts the waiters ask for from their phones. The till the owner has chosen prints them by itself, also while
    /// it is locked. The rest, and what has not come out, waits for the cashier: a strip above the screen, a sound and the voice
    /// (frontend/src/features/waiter/receiptRequests.ts). All of it runs on the window's thread.
    /// </summary>
    sealed partial class Requests
    {
        /// <summary>Automatic printing usually takes a few seconds: a request older than this has not been printed by itself.</summary>
        public static readonly TimeSpan Late = TimeSpan.FromSeconds(25);
        const int PaperSeconds = 60;

        readonly App app;
        readonly SemaphoreSlim wake = new SemaphoreSlim(0, 1);
        /// <summary>What was sent to the printer by itself: once each, then it is for the cashier.</summary>
        readonly HashSet<string> tried = new HashSet<string>();
        /// <summary>What the server has not been told yet: the request and «printed» or «release».</summary>
        readonly Dictionary<string, string> owed = new Dictionary<string, string>();
        /// <summary>The printers whose trouble has been told.</summary>
        readonly HashSet<string> told = new HashSet<string>();
        /// <summary>The cashier sees these at once.</summary>
        readonly HashSet<string> failed = new HashSet<string>();
        readonly Dictionary<string, DateTime> seen = new Dictionary<string, DateTime>();
        HashSet<string> announced;
        string current;

        public Requests(App app) { this.app = app; Waiting = new List<PrintRequest>(); }

        /// <summary>What the cashier has to print or refuse.</summary>
        public List<PrintRequest> Waiting { get; private set; }
        /// <summary>This till prints the requests by itself.</summary>
        public bool Here { get; private set; }
        /// <summary>A paper is on its way: the program must not close now.</summary>
        public bool Busy { get { return current != null; } }

        /// <summary>Asks the server now.</summary>
        public void Wake()
        {
            try { wake.Release(); }
            catch (SemaphoreFullException) { }
        }

        // ---- printing by itself ----

        public async void Run(CancellationToken stop)
        {
            string problem = null;
            while (!stop.IsCancellationRequested)
            {
                try
                {
                    await Once(stop);
                    problem = null;
                }
                catch (OperationCanceledException) { }
                catch (Exception error)
                {
                    // Without the network the same words would fill the log.
                    if (problem != error.Message) Log.Write("print requests: " + error.Message);
                    problem = error.Message;
                }
                // Events come by themselves: the clock is only for what they miss.
                var live = app.Live.Connected && problem == null;
                try { await wake.WaitAsync(TimeSpan.FromSeconds(Here ? live ? 20 : 4 : live ? 60 : 20), stop); }
                catch (OperationCanceledException) { return; }
            }
        }

        async Task Once(CancellationToken stop)
        {
            var server = app.Clerk;
            if (server == null) { Here = false; return; }
            await Pay();
            PrintStation station;
            try { station = await server.Get<PrintStation>("receipt-prints/station"); }
            catch (ServerException error)
            {
                // The employee who has locked the till may no longer print.
                if (server == app.Duty && (error.Status == 401 || error.Status == 403)) app.Duty.End();
                throw;
            }
            Set(station);
            app.Devices.Follow();
            if (!Here) return;
            foreach (var request in station.Requests ?? new PrintRequest[0])
            {
                if (stop.IsCancellationRequested || app.Clerk == null) return;
                // One asked for anew after it was lost comes with a new time.
                var once = request.Id + request.CreatedAt;
                if (!tried.Contains(once) && !owed.ContainsKey(request.Id)) await Print(request, once, stop);
            }
        }

        public void Set(PrintStation station) { Here = station != null && station.Register != null && station.Till != null && station.Register.Id == station.Till.Id; }

        async Task Print(PrintRequest request, string once, CancellationToken stop)
        {
            var bill = request.Type == "preliminary";
            if (!await app.Receipts.Find(bill))
            {
                if (told.Add("")) app.Shell.Say(Lang.T("Принтер чеков не выбран") + ": " + Lang.T("заявки официантов ждут кассира"), Note.Error, 10);
                Failed(request.Id);
                return;
            }
            told.Remove("");
            var printer = app.Receipts.PrinterOf(bill);
            var trouble = await Task.Run(() => Printers.State(printer).Problem ?? Printers.Unreachable(printer));
            if (trouble != null)
            {
                // It is not taken: it comes out by itself as soon as the printer works, unless the cashier is faster.
                if (told.Add(printer)) app.Devices.Fail(printer, trouble, true);
                Failed(request.Id);
                return;
            }
            told.Remove(printer);
            tried.Add(once);
            current = request.Id;
            Count();
            try
            {
                ReceiptDocument document;
                var ours = false;
                try
                {
                    await app.Clerk.Post("receipt-prints/" + request.Id + "/approve", null, true);
                    ours = true;
                    document = await app.Clerk.Post<ReceiptDocument>("receipt-prints/" + request.Id + "/document", null, true);
                }
                // Somebody else has it: the cashier, or the print program of this same computer.
                catch (ServerException error) when (!ours && error.Status >= 400 && error.Status < 500) { return; }
                catch (Exception error)
                {
                    // Without the network it is given back, in case the server has heard, and tried again; any other refusal is for the cashier.
                    if (error is ServerException refusal && refusal.Status == 0) tried.Remove(once);
                    else Failed(request.Id);
                    owed[request.Id] = "release";
                    throw;
                }
                var problem = await app.Tickets.Deliver(document, printer, stop, false, PaperSeconds);
                if (problem != null)
                {
                    Log.Write("the request is not printed: " + document.Title + ": " + problem);
                    owed[request.Id] = "release";
                    Failed(request.Id);
                    app.Devices.Fail(printer, problem, true);
                }
                else
                {
                    Log.Write("printed for a waiter: " + document.Title);
                    owed[request.Id] = "printed";
                    failed.Remove(request.Id);
                    app.Devices.Worked(printer);
                    app.Shell.Say(Lang.T("Напечатано по заявке") + ": " + About(request), Note.Success, 5);
                    if (!string.IsNullOrEmpty(document.Warning)) app.Shell.Say(document.Warning, Note.Error, 10);
                }
                await Pay();
            }
            finally
            {
                current = null;
                app.Store.Refresh(Part.Requests);
            }
        }

        /// <summary>Tells the server what became of the papers; what does not get through is told with the next question.</summary>
        async Task Pay()
        {
            foreach (var debt in owed.ToList())
            {
                if (app.Clerk == null) return;
                try { await app.Clerk.Post("receipt-prints/" + debt.Key + "/" + debt.Value, null, true); }
                catch (ServerException error)
                {
                    if (error.Status == 0) throw;
                    Log.Write("print requests: " + debt.Value + ": " + error.Message);
                }
                owed.Remove(debt.Key);
            }
        }

        void Failed(string id)
        {
            failed.Add(id);
            app.Store.Refresh(Part.Requests);
            Count();
        }

        // ---- what waits for the cashier ----

        bool known;

        /// <summary>The list has been read.</summary>
        public void Read() { known = true; Count(); }

        public void Tick() { Count(); }

        /// <summary>Someone else is at the till now.</summary>
        public void Forget()
        {
            known = false;
            announced = null;
            seen.Clear();
            Waiting = new List<PrintRequest>();
        }

        /// <summary>All the requests, or, while a till prints them by itself, those it has not printed. A new one is announced.</summary>
        void Count()
        {
            var cafe = app.Store.Cafe;
            if (!known || cafe == null) return;
            var requests = app.Store.PrintRequests.Where(request => request.Source != "order").ToList();
            foreach (var gone in seen.Keys.Where(id => requests.All(request => request.Id != id)).ToList()) { seen.Remove(gone); failed.Remove(gone); }
            foreach (var request in requests) if (!seen.ContainsKey(request.Id)) seen[request.Id] = DateTime.Now;
            var waiting = requests.Where(request => request.Id != current && (cafe.ReceiptPrintRegister == null || failed.Contains(request.Id) || DateTime.Now - seen[request.Id] >= Late)).ToList();
            var fresh = announced == null ? new List<PrintRequest>() : waiting.Where(request => request.Status == "pending" && !announced.Contains(request.Id)).ToList();
            // One being printed is not new when it comes back.
            announced = new HashSet<string>(waiting.Select(request => request.Id).Concat(announced == null || current == null || !announced.Contains(current) ? new string[0] : new[] { current }));
            if (!waiting.Select(request => request.Id).SequenceEqual(Waiting.Select(request => request.Id))) app.Shell.Invalidate();
            Waiting = waiting;
            foreach (var request in fresh)
            {
                app.Shell.Say(string.Join(" · ", new[] { Lang.T(request.Type == "preliminary" ? "Заявка на печать счёта" : "Заявка на печать чека"), Place(request), Format.OrderNumber(request.OrderNumber), request.WaiterName }.Where(part => !string.IsNullOrEmpty(part))), Note.Info, 8);
                app.Voice.Warn(request.Voice?.Text);
            }
        }

        static string Place(PrintRequest request)
        {
            return request.OrderSource == "delivery" ? Lang.T("Доставка") : request.OrderSource == "pickup" ? Lang.T("Самовывоз") : Lang.T("Стол") + " " + Format.Number(request.TableNumber ?? 0);
        }

        /// <summary>«Счёт · Стол 4»: what is asked for and where it is taken.</summary>
        static string Subject(PrintRequest request) { return Lang.T(request.Type == "preliminary" ? "Счёт" : "Чек") + " · " + Place(request); }

        static string About(PrintRequest request) { return string.Join(" · ", new[] { Subject(request), Format.OrderNumber(request.OrderNumber), request.WaiterName }.Where(part => !string.IsNullOrEmpty(part))); }
    }
}
