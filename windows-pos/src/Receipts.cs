using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>
    /// Printing: straight to the receipt printer, without the windows of a browser. Whoever may not print asks for it, and
    /// this window waits for the answer of the one who may.
    /// </summary>
    sealed partial class Receipts
    {
        readonly App app;
        readonly SemaphoreSlim one = new SemaphoreSlim(1, 1);
        static int jobs;

        public Receipts(App app) { this.app = app; }

        public async Task<Receipt> Read(string orderId, bool print = false, string requestId = null)
        {
            var here = app.Desk.Receipt(orderId);
            if (here != null) return here;
            try { return await app.Server.Get<Receipt>("payments/" + orderId + "/receipt" + (print ? "?print=true" + (requestId == null ? "" : "&requestId=" + requestId) : "")); }
            catch (ServerException error)
            {
                if (error.Status != 0 || (here = app.Desk.Receipt(orderId, true)) == null) throw;
                return here;
            }
        }

        /// <summary>
        /// Prints the check of the order, or its bill before payment. The fiscal register is asked when the cafe has one;
        /// without its answer an ordinary receipt comes out and the till says why.
        /// </summary>
        public async Task Print(string orderId, bool preliminary = false, bool nonFiscal = false, string requestId = null)
        {
            if (!await HasPrinter(preliminary)) throw new ServerException(0, Lang.T("Принтер чеков не выбран"));
            var receipt = await Read(orderId, true, requestId);
            FiscalAnswer fiscal = null;
            if (!preliminary && !nonFiscal && app.Store.Cafe != null && app.Store.Cafe.FiscalEnabled)
            {
                try
                {
                    fiscal = await app.Server.Post<FiscalAnswer>("fiscal/orders/" + orderId + "/print" + (requestId == null ? "" : "?requestId=" + requestId));
                    if (fiscal != null && !fiscal.Success && !string.IsNullOrEmpty(fiscal.Error)) app.Shell.Say(Lang.T("ККМ вернула ошибку") + ": " + fiscal.Error, Note.Error, 10);
                }
                catch (ServerException error)
                {
                    if (error.Status == 401 || error.Status == 403) throw;
                    app.Shell.Say(Lang.T("ККМ недоступна") + ": " + error.Message, Note.Error, 10);
                }
            }
            await Send(ReceiptComposer.Build(receipt, preliminary, fiscal), PrinterOf(preliminary));
        }

        /// <summary>Paper that is not a receipt: the cashier's report.</summary>
        public async Task Paper(ReceiptDocument document)
        {
            if (!await HasPrinter(false)) throw new ServerException(0, Lang.T("Принтер чеков не выбран"));
            await Send(document, PrinterOf(false));
        }

        /// <summary>Hands the document to the printer and watches it leave: «нет бумаги» is said at once, not found out by the guest.</summary>
        public async Task Send(ReceiptDocument document, string printer)
        {
            // Said aloud and on the strip too, not only where the button was pressed.
            Func<string, ServerException> fail = problem =>
            {
                app.Devices.Fail(printer, problem);
                return new ServerException(0, Lang.T(problem) + ". " + Lang.T("Проверьте принтер") + " «" + printer + "»");
            };
            await one.WaitAsync();
            try
            {
                var trouble = await Task.Run(() => Printers.State(printer).Problem ?? Printers.Unreachable(printer));
                if (trouble != null) throw fail(trouble);
                var job = "EDU POS " + document.Title + " " + DateTime.Now.ToString("HHmmss") + "-" + Interlocked.Increment(ref jobs);
                string file;
                var sheet = app.Settings.For(printer, false);
                try { file = await Task.Run(() => Printers.Print(document, sheet, job)); }
                catch (Exception error)
                {
                    Log.Error("print", error);
                    app.Devices.Fail(printer, "Принтер не принял документ");
                    throw new ServerException(0, Lang.T("Не напечатано") + ": " + error.Message);
                }
                Log.Write("printed: " + document.Title);
                if (file != null) { app.Shell.Say(Lang.T("Чек сохранён в файл") + ": " + file, Note.Info, 8); return; }
                for (var wait = 0; wait < 24; wait++)
                {
                    await Task.Delay(500);
                    string problem = null;
                    var progress = await Task.Run(() => Printers.Progress(printer, job, out problem));
                    if (progress == JobProgress.Gone) { app.Devices.Worked(printer); return; }
                    if (progress == JobProgress.Cancelled) throw new ServerException(0, Lang.T("Документ убрали из очереди принтера"));
                    // A moment of «busy» between two receipts is not a trouble yet.
                    if (progress != JobProgress.Trouble || wait < 6) continue;
                    await Task.Run(() => Printers.Cancel(printer, job));
                    throw fail(problem ?? "Принтер не отвечает");
                }
                Follow(printer, job, document.Title);
            }
            finally
            {
                one.Release();
            }
        }

        /// <summary>
        /// The button does not wait for a slow printer, but the paper is looked after to the end: a printer of the network may say
        /// only half a minute later that it is not there, and what is stuck in its queue holds back everything after it.
        /// </summary>
        async void Follow(string printer, string job, string title)
        {
            try
            {
                for (var until = DateTime.UtcNow.AddMinutes(2); ; )
                {
                    await Task.Delay(1000);
                    string problem = null;
                    var progress = await Task.Run(() => Printers.Progress(printer, job, out problem));
                    if (progress == JobProgress.Gone) { app.Devices.Worked(printer); return; }
                    if (progress == JobProgress.Cancelled) return;
                    if (progress == JobProgress.Printing && DateTime.UtcNow < until) continue;
                    await Task.Run(() => Printers.Cancel(printer, job));
                    Log.Write("not printed: " + title + ": " + problem);
                    app.Shell.Say(Lang.T("Не напечатано") + ": " + title, Note.Error, 10);
                    app.Devices.Fail(printer, problem ?? "Принтер не отвечает");
                    return;
                }
            }
            catch (Exception error) { Log.Error("print", error); }
        }

        // ---- the printer of this till ----

        /// <summary>The bills before payment may have a printer of their own.</summary>
        public string PrinterOf(bool bill) { return bill && !string.IsNullOrEmpty(app.Settings.BillPrinter) ? app.Settings.BillPrinter : app.Settings.Printer; }

        /// <summary>The printer that is chosen, or the only one that looks like a printer of receipts.</summary>
        public async Task<bool> Find(bool bill)
        {
            if (!string.IsNullOrEmpty(PrinterOf(bill))) return true;
            var guess = await Task.Run(() => Printers.GuessReceipt());
            if (string.IsNullOrEmpty(guess)) return false;
            app.Settings.Printer = guess;
            app.Settings.Save();
            app.Shell.Say(Lang.T("Чеки печатает") + " «" + guess + "». " + Lang.T("Другой принтер выбирают в «Функции» → «Устройства»"), Note.Info, 8);
            return true;
        }

        async Task<bool> HasPrinter(bool bill)
        {
            if (await Find(bill)) return true;
            var chosen = new TaskCompletionSource<bool>();
            app.Devices.Open(() => chosen.TrySetResult(!string.IsNullOrEmpty(PrinterOf(bill))));
            return await chosen.Task;
        }

        bool reminded;

        /// <summary>The kitchen waits for paper, and no computer prints it: said once, when the till opens.</summary>
        public void RemindOfKitchen()
        {
            if (reminded || !app.Store.Rights.PrintsQueue) return;
            var alone = app.Store.Stations.FirstOrDefault(station => station.Prints && KitchenTickets.PrinterOf(app.Settings, station.Id) == null
                && (string.IsNullOrEmpty(station.TicketsAskedAt) || DateTime.UtcNow - DateTime.Parse(station.TicketsAskedAt, null, System.Globalization.DateTimeStyles.AdjustToUniversal) > TimeSpan.FromMinutes(3)));
            if (alone == null) return;
            reminded = true;
            app.Shell.Say("«" + alone.Name + "»: " + Lang.T("бегунки никто не печатает. Выберите принтер: «Функции» → «Устройства»"), Note.Error, 15);
        }

        // ---- asking someone else to print ----

        PrintRequest asked;
        Receipt askedReceipt;
        Dialog waiting;
        string answer;
        DateTime since;

        /// <summary>For an employee who may not print: the request goes to the one who may.</summary>
        public async Task Ask(string orderId, bool preliminary, Receipt receipt = null)
        {
            var request = await app.Server.Post<PrintRequest>("receipt-prints", new Body().With("orderId", orderId).With("type", preliminary ? "preliminary" : "receipt"), true);
            asked = request;
            askedReceipt = receipt ?? await Read(orderId);
            answer = null;
            since = DateTime.Now;
            ShowWaiting();
        }

        /// <summary>A request of a waiter by the cashier's hand, or a paper nobody has asked for.</summary>
        public async Task PrintRow(PrintRequest row)
        {
            var request = row.Source != "order";
            if (request && row.Status != "approved") await app.Server.Post("receipt-prints/" + row.Id + "/approve", null, true);
            try
            {
                await Print(row.OrderId, row.Type == "preliminary", false, request ? row.Id : null);
                if (request) await app.Server.Post("receipt-prints/" + row.Id + "/printed", null, true);
            }
            catch (Exception)
            {
                if (request) await GiveBack(row.Id);
                throw;
            }
            finally
            {
                app.Store.Refresh(Part.Requests);
            }
            app.Shell.Say(Lang.T(row.Type == "preliminary" ? "Счёт" : "Чек") + " " + Format.OrderNumber(row.OrderNumber) + " " + Lang.T("распечатан"), Note.Success);
        }

        /// <summary>The paper has not come out: the request waits again.</summary>
        async Task GiveBack(string id)
        {
            try { await app.Server.Post("receipt-prints/" + id + "/release", null, true); }
            catch (ServerException error) { Log.Write("release: " + error.Message); }
        }
    }
}
