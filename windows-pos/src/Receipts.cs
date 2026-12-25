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
    sealed class Receipts
    {
        readonly App app;
        readonly SemaphoreSlim one = new SemaphoreSlim(1, 1);
        static int jobs;

        public Receipts(App app) { this.app = app; }

        public Task<Receipt> Read(string orderId, bool print = false, string requestId = null)
        {
            return app.Server.Get<Receipt>("payments/" + orderId + "/receipt" + (print ? "?print=true" + (requestId == null ? "" : "&requestId=" + requestId) : ""));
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
            var dialog = new Dialog(app.Shell, Lang.T("Принтер чеков")) { Width = Dialog.Extra, Flat = true, Lives = false, Closed = closed };
            Action<Action> change = turn => { turn(); app.Settings.Save(); dialog.Draw(); };
            dialog.Body = () =>
            {
                if (names == null) return Kit.Spinner(30).At(20);
                if (names.Count == 0) return Kit.Empty(Lang.T("В Windows нет ни одного принтера. Подключите его и установите драйвер, потом откройте это окно снова."));
                var papers = new[] { new[] { "80", "80 мм" }, new[] { "58", "58 мм" } };
                var paper = app.Settings.Paper == "58" ? "58" : "80";
                return Kit.Stack(18,
                    Dialog.TileList(names.Select(name => new Tile(Kit.Wrap(name, 16), () => change(() => app.Settings.Printer = name), name == app.Settings.Printer ? Look.Accent : Look.Dialog).Left())),
                    Kit.Stack(8, Kit.Text(Lang.T("Ширина ленты"), 14, "Muted"), Kit.Joined(papers.SelectMany(option => new object[] { "*", new Tile(Lang.T(option[1]), () => change(() => app.Settings.Paper = option[0]), option[0] == paper ? Look.Accent : Look.Dialog) }).ToArray())),
                    Kit.Stack(8, Kit.Text(Lang.T("Если после чека выходит пустая лента"), 14, "Muted"),
                        new Tile(Kit.Row(12, "*", Kit.Text(Lang.T("Лист по длине чека"), 16), "Auto", app.Settings.Length == "content" ? Kit.Icon("check", 22, "Green") : null),
                            () => change(() => app.Settings.Length = app.Settings.Length == "content" ? "driver" : "content"), Look.Dialog).Left()));
            };
            dialog.Footer = () => Dialog.Buttons("Пробный чек", () => dialog.Run(() => Send(ReceiptDocument.Test(app.Store.Cafe == null ? "EDU POS" : app.Store.Cafe.CafeName,
                app.State.Register == null ? null : app.State.Register.Name, app.Settings.Printer, DateTime.Now.ToString("dd.MM.yyyy HH:mm")))), "Готово", dialog.Close, Look.Accent);
            dialog.Open();
            var found = await Task.Run(() => Printers.Names());
            names = found;
            if (dialog.IsOpen) dialog.Draw();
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

        void ShowWaiting()
        {
            var bill = asked.Type == "preliminary";
            waiting = new Dialog(app.Shell, Lang.T(bill ? "Печать счёта" : "Печать чека")) { Width = 460 };
            waiting.Body = () => answer == "printed" ? Outcome("check", "Green", bill ? "Ваш счёт распечатан" : "Ваш чек распечатан", bill ? "Заберите счёт" : "Заберите чек")
                : answer == "rejected" ? Outcome("close", "Error", bill ? "Печать счёта отклонена" : "Печать чека отклонена", "Администратором")
                : Kit.Stack(16, Kit.Spinner(36), Kit.Wrap(Lang.T(bill ? "Ожидаем подтверждение печати счёта администратором" : "Ожидаем подтверждение печати чека"), 15, "Soft").Centered(),
                    askedReceipt == null ? null : Picture(askedReceipt, bill));
            waiting.Footer = () => new Tile(Lang.T(answer == "printed" ? "Готово" : "Продолжить работу"), waiting.Close, answer == "printed" ? Look.Accent : Look.Dialog).Size(16);
            waiting.Closed = () => { waiting = null; if (answer != null) asked = null; };
            waiting.Open();
        }

        static FrameworkElement Outcome(string icon, string ink, string title, string text)
        {
            return Kit.Stack(10, Kit.Icon(icon, 64, ink), Kit.Text(Lang.T(title), 22, null, true).Centered(), Kit.Text(Lang.T(text), 15, "Muted").Centered()).At(10, 16, 10, 16);
        }

        public void Hear(string name, PrintRequest request)
        {
            if (request == null || asked == null || request.Id != asked.Id || name == "receipt_print_request_approved") return;
            answer = name == "receipt_print_request_printed" ? "printed" : "rejected";
            Sounds.Play("notify");
            if (waiting != null) { waiting.Draw(); return; }
            var bill = asked.Type == "preliminary";
            if (answer == "printed") app.Shell.Say(Lang.T(bill ? "Счёт" : "Чек") + " " + Format.OrderNumber(asked.OrderNumber) + " " + Lang.T(bill ? "распечатан. Заберите счёт." : "распечатан. Заберите чек."), Note.Success, 8);
            else app.Shell.Say(Lang.T("Печать чека отклонена администратором"), Note.Error, 8);
            asked = null;
        }

        /// <summary>The receipt on the screen, drawn by the same code as on paper.</summary>
        public static FrameworkElement Picture(Receipt receipt, bool preliminary = false)
        {
            const float width = 300;
            var scale = 2f;
            var picture = new Image { Source = EduPos.Print.Ui.ReceiptPicture.Source(ReceiptComposer.Build(receipt, preliminary), width - 24, scale), Width = width - 24, Stretch = System.Windows.Media.Stretch.Uniform };
            return new Border { Background = System.Windows.Media.Brushes.White, CornerRadius = new CornerRadius(6), Padding = new Thickness(12, 14, 12, 14), Width = width, HorizontalAlignment = HorizontalAlignment.Center, Child = picture };
        }

        // ---- the requests of the waiters ----

        public void Queue()
        {
            app.Store.Refresh(Part.Requests);
            var dialog = new Dialog(app.Shell, Lang.T("Печать чеков")) { Width = 980 };
            dialog.Body = () =>
            {
                var auto = app.Store.Cafe == null ? null : app.Store.Cafe.ReceiptPrintRegister;
                var asked = app.Store.PrintRequests.Where(item => item.Source != "order").ToList();
                var paid = app.Store.PrintRequests.Where(item => item.Source == "order").ToList();
                return Kit.Stack(18,
                    auto == null ? null : Kit.Notice(Lang.T("Автопечать включена: заявки официантов сами печатает станция печати кассы") + " «" + auto.Name + "». " + Lang.T("Здесь заявка остаётся, только если станция не запущена или не смогла её напечатать.")),
                    Section("Запрошенные на печать", asked, "Запросов на печать нет", dialog),
                    app.Store.Cafe != null && app.Store.Cafe.ReceiptPrintRequestsOnly == true ? null : Section("Доступные к печати", paid, "Доступных заказов к печати нет", dialog));
            };
            dialog.Open();
        }

        FrameworkElement Section(string title, List<PrintRequest> rows, string empty, Dialog dialog)
        {
            if (rows.Count == 0) return Kit.Stack(0, Kit.Text(Lang.T(title), 16, null, true), Kit.Text(Lang.T(empty), 15, "Muted").At(0, 10, 0, 4));
            return Kit.Stack(8, Kit.Text(Lang.T(title), 16, null, true), Kit.Stack(6, rows.Select(row =>
            {
                var bill = row.Type == "preliminary";
                var waits = row.Source != "order" && row.Status != "approved";
                var place = row.OrderSource == "delivery" ? Lang.T("Доставка") : row.OrderSource == "pickup" ? Lang.T("Самовывоз") : Lang.T("Стол") + " " + Format.Number(row.TableNumber ?? 0);
                return (UIElement)Kit.Box(Kit.Row(14, 110, Kit.Text(Format.OrderNumber(row.OrderNumber), 17, null, true), 60, Kit.Text(Lang.T(bill ? "Счёт" : "Чек"), 15, bill ? "NoticeInk" : "Link"),
                    "*", Kit.Text(place + " · " + row.WaiterName, 15), "Auto", Kit.Text(Format.HourMinute(row.CreatedAt), 14, "Muted"), "Auto", Kit.Text(Format.Money(row.Amount ?? 0), 16, null, true),
                    "Auto", waits ? new Tile(Lang.T("Отклонить"), () => dialog.Run(async () => { await app.Server.Post("receipt-prints/" + row.Id + "/reject", null, true); app.Store.Refresh(Part.Requests); app.Shell.Say(Lang.T("Заявка отклонена")); }), Look.Clear).Size(15) : null,
                    "Auto", new Tile(Lang.T(waits ? "Принять и напечатать" : "Напечатать"), () => dialog.Run(() => PrintRow(row)), Look.Accent).Size(15)), "DialogTile", 14).With(box => box.Padding = new Thickness(14, 8, 8, 8));
            })));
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
