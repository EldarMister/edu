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
            if (!await HasPrinter()) throw new ServerException(0, Lang.T("Принтер чеков не выбран"));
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
            await Send(ReceiptComposer.Build(receipt, preliminary, fiscal));
        }

        /// <summary>Paper that is not a receipt: the cashier's report.</summary>
        public async Task Paper(ReceiptDocument document)
        {
            if (!await HasPrinter()) throw new ServerException(0, Lang.T("Принтер чеков не выбран"));
            await Send(document);
        }

        /// <summary>Hands the document to the printer and watches it leave: «нет бумаги» is said at once, not found out by the guest.</summary>
        public async Task Send(ReceiptDocument document)
        {
            await one.WaitAsync();
            try
            {
                var printer = app.Settings.Printer;
                var state = await Task.Run(() => Printers.State(printer));
                if (state.Problem != null) throw new ServerException(0, state.Problem + ". " + Lang.T("Проверьте принтер") + " «" + printer + "»");
                var job = "EDU POS " + document.Title + " " + DateTime.Now.ToString("HHmmss") + "-" + Interlocked.Increment(ref jobs);
                string file;
                try { file = await Task.Run(() => Printers.Print(document, app.Settings, job)); }
                catch (Exception error)
                {
                    Log.Error("print", error);
                    throw new ServerException(0, Lang.T("Не напечатано") + ": " + error.Message);
                }
                Log.Write("printed: " + document.Title);
                if (file != null) { app.Shell.Say(Lang.T("Чек сохранён в файл") + ": " + file, Note.Info, 8); return; }
                for (var wait = 0; wait < 24; wait++)
                {
                    await Task.Delay(500);
                    string problem = null;
                    var progress = await Task.Run(() => Printers.Progress(printer, job, out problem));
                    if (progress == JobProgress.Gone) return;
                    if (progress == JobProgress.Cancelled) throw new ServerException(0, Lang.T("Документ убрали из очереди принтера"));
                    // A moment of «busy» between two receipts is not a trouble yet.
                    if (progress != JobProgress.Trouble || wait < 6) continue;
                    await Task.Run(() => Printers.Cancel(printer, job));
                    throw new ServerException(0, (problem ?? Lang.T("Принтер не ответил")) + ". " + Lang.T("Проверьте принтер") + " «" + printer + "»");
                }
            }
            finally
            {
                one.Release();
            }
        }

        // ---- the printer of this till ----

        async Task<bool> HasPrinter()
        {
            if (!string.IsNullOrEmpty(app.Settings.Printer)) return true;
            var guess = await Task.Run(() => Printers.GuessReceipt());
            if (!string.IsNullOrEmpty(guess))
            {
                app.Settings.Printer = guess;
                app.Settings.Save();
                app.Shell.Say(Lang.T("Чеки печатает") + " «" + guess + "». " + Lang.T("Другой принтер выбирают в «Функции»"), Note.Info, 8);
                return true;
            }
            var chosen = new TaskCompletionSource<bool>();
            ChoosePrinter(() => chosen.TrySetResult(!string.IsNullOrEmpty(app.Settings.Printer)));
            return await chosen.Task;
        }

        public async void ChoosePrinter(Action closed = null)
        {
            List<string> names = null;
            var kitchen = app.Store.Stations.Where(station => station.Prints).ToList();
            var dialog = new Dialog(app.Shell, Lang.T(kitchen.Count > 0 ? "Принтеры" : "Принтер чеков")) { Width = Dialog.Extra, Lives = false, Closed = closed };
            Action<Action> change = turn => { turn(); app.Settings.Save(); dialog.Draw(); };
            dialog.Body = () =>
            {
                if (names == null) return Kit.Spinner(30).At(20);
                if (names.Count == 0) return Kit.Empty(Lang.T("В Windows нет ни одного принтера. Подключите его и установите драйвер, потом откройте это окно снова."));
                var papers = new[] { new[] { "80", "80 мм" }, new[] { "58", "58 мм" } };
                var paper = app.Settings.Paper == "58" ? "58" : "80";
                return Kit.Stack(18,
                    kitchen.Count == 0 ? null : Kit.Text(Lang.T("Чеки и счета"), 14, "Muted").At(0, 0, 0, -10),
                    Dialog.TileList(names.Select(name => new Tile(Kit.Wrap(name, 16), () => change(() => app.Settings.Printer = name), name == app.Settings.Printer ? Look.Accent : Look.Dialog).Left())),
                    Kit.Stack(8, Kit.Text(Lang.T("Ширина ленты"), 14, "Muted"), Kit.Joined(papers.SelectMany(option => new object[] { "*", new Tile(Lang.T(option[1]), () => change(() => app.Settings.Paper = option[0]), option[0] == paper ? Look.Accent : Look.Dialog) }).ToArray())),
                    Kit.Stack(8, Kit.Text(Lang.T("Если после чека выходит пустая лента"), 14, "Muted"),
                        new Tile(Kit.Row(12, "*", Kit.Text(Lang.T("Лист по длине чека"), 16), "Auto", app.Settings.Length == "content" ? Kit.Icon("check", 22, "Green") : null),
                            () => change(() => app.Settings.Length = app.Settings.Length == "content" ? "driver" : "content"), Look.Dialog).Left()),
                    kitchen.Count == 0 ? null : Kit.Stack(8, Kit.Text(Lang.T("Бегунки на кухню"), 14, "Muted"), Dialog.TileList(kitchen.Select(station =>
                    {
                        var printer = KitchenTickets.PrinterOf(app.Settings, station.Id);
                        return new Tile(Kit.Row(12, "*", Kit.Text(station.Name, 16), "Auto", Kit.Text(printer ?? Lang.T("Не печатать здесь"), 14, printer == null ? "Muted" : "Green")),
                            () => ChooseKitchenPrinter(station, names, dialog), Look.Dialog).Named(station.Name).Left();
                    }))));
            };
            dialog.Footer = () => Dialog.Buttons("Пробный чек", () => dialog.Run(() => Send(ReceiptDocument.Test(app.Store.Cafe == null ? "EDU POS" : app.Store.Cafe.CafeName,
                app.State.Register == null ? null : app.State.Register.Name, app.Settings.Printer, DateTime.Now.ToString("dd.MM.yyyy HH:mm")))), "Готово", dialog.Close, Look.Accent);
            dialog.Open();
            var found = await Task.Run(() => Printers.Names());
            names = found;
            if (dialog.IsOpen) dialog.Draw();
        }

        /// <summary>The printer that stands at the cook's: its tickets come out by themselves.</summary>
        void ChooseKitchenPrinter(PrepStation station, List<string> names, Dialog owner)
        {
            var dialog = new Dialog(app.Shell, Lang.T("Бегунки") + ": " + station.Name) { Width = Dialog.Extra, Lives = false, Closed = () => { if (owner.IsOpen) owner.Draw(); } };
            dialog.Body = () =>
            {
                var printer = KitchenTickets.PrinterOf(app.Settings, station.Id);
                Action<string> choose = name => { app.Tickets.Choose(station.Id, name); dialog.Draw(); };
                var paper = (app.Settings.TicketPaper ?? app.Settings.Paper) == "58" ? "58" : "80";
                Action<string> roll = width => { app.Settings.TicketPaper = width; app.Settings.Save(); dialog.Draw(); };
                return Kit.Stack(18,
                    Dialog.TileList(new[] { new Tile(Kit.Text(Lang.T("Не печатать здесь"), 16), () => choose(null), printer == null ? Look.Accent : Look.Dialog).Left() }
                        .Concat(names.Select(name => new Tile(Kit.Wrap(name, 16), () => choose(name), name == printer ? Look.Accent : Look.Dialog).Left()))),
                    printer == null ? null : Kit.Stack(8, Kit.Text(Lang.T("Ширина ленты"), 14, "Muted"), Kit.Joined("*", new Tile(Lang.T("80 мм"), () => roll("80"), paper == "80" ? Look.Accent : Look.Dialog), "*", new Tile(Lang.T("58 мм"), () => roll("58"), paper == "58" ? Look.Accent : Look.Dialog))));
            };
            dialog.Footer = () =>
            {
                var printer = KitchenTickets.PrinterOf(app.Settings, station.Id);
                return Dialog.Buttons(printer == null ? null : "Пробный бегунок", () => dialog.Run(async () =>
                {
                    var problem = await app.Tickets.Deliver(KitchenTickets.Sample(station.Name, DateTime.Now.ToString("dd.MM.yyyy HH:mm")), printer, CancellationToken.None);
                    if (problem != null) throw new ServerException(0, Lang.T(problem) + ". " + Lang.T("Проверьте принтер") + " «" + printer + "»");
                }), "Готово", dialog.Close, Look.Accent);
            };
            dialog.Open();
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
            app.Shell.Say("«" + alone.Name + "»: " + Lang.T("бегунки никто не печатает. Выберите принтер: «Функции» → «Программа» → «Принтеры»"), Note.Error, 15);
        }

        // ---- asking someone else to print ----

        PrintRequest asked;
        Receipt askedReceipt;
        Dialog waiting;
        string answer;

        /// <summary>For an employee who may not print: the request goes to the one who may.</summary>
        public async Task Ask(string orderId, bool preliminary, Receipt receipt = null)
        {
            var request = await app.Server.Post<PrintRequest>("receipt-prints", new Body().With("orderId", orderId).With("type", preliminary ? "preliminary" : "receipt"), true);
            asked = request;
            askedReceipt = receipt ?? await Read(orderId);
            answer = null;
            ShowWaiting();
        }

        async Task PrintRow(PrintRequest row)
        {
            var request = row.Source != "order";
            if (request && row.Status != "approved") await app.Server.Post("receipt-prints/" + row.Id + "/approve", null, true);
            try
            {
                await Print(row.OrderId, row.Type == "preliminary", false, request ? row.Id : null);
                if (request) await app.Server.Post("receipt-prints/" + row.Id + "/printed", null, true);
            }
            finally
            {
                app.Store.Refresh(Part.Requests);
            }
            app.Shell.Say(Lang.T(row.Type == "preliminary" ? "Счёт" : "Чек") + " " + Format.OrderNumber(row.OrderNumber) + " " + Lang.T("распечатан"), Note.Success);
        }
    }
}
