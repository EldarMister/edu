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
    /// <summary>«Устройства»: what is printed where, and every printer of this computer with its state.</summary>
    sealed partial class Devices
    {
        const string AsReceipts = "";

        Dialog window;
        /// <summary>Windows has told all its printers.</summary>
        bool listed;

        public void Open(Action closed = null)
        {
            if (window != null) { window.Closed += closed; return; }
            listed = false;
            window = new Dialog(app.Shell, Lang.T("Устройства")) { Width = Dialog.Triple, Lives = false, Closed = () => window = null };
            window.Closed += closed;
            window.Body = () => !listed ? (FrameworkElement)Kit.Spinner(30).At(20)
                : All.Count == 0 ? Kit.Empty(Lang.T("В Windows нет ни одного принтера. Подключите его и установите драйвер: он появится здесь сам."))
                : Kit.Stack(18, Part("Что на каком принтере печатать", Kit.Stack(8, Uses.Select(Row).Concat(new[] { Waiters() }))), Part("Все принтеры", Kit.Stack(8, All.Select(Card)))).At(0, 4, 0, 4);
            window.Footer = () => Edu.Btn("Готово", window.Close, Look.First, true);
            window.Open();
            Ask();
        }

        static StackPanel Part(string title, FrameworkElement content) { return Kit.Stack(8, Kit.Text(Lang.T(title), 14, "Muted").With(Kit.Medium), content); }

        void Change(Action turn)
        {
            turn();
            app.Settings.Save();
            window?.Draw();
            app.Shell.Invalidate();
            Ask();
        }

        // ---- what is printed where ----

        UIElement Row(PrinterUse use)
        {
            var bill = use.Of == "счетов";
            var follows = bill && string.IsNullOrEmpty(app.Settings.BillPrinter);
            var none = use.Station != null ? "Не печатать здесь" : "Не выбран";
            var problem = follows || use.Printer == null ? null : ProblemOf(use.Printer);
            var label = follows ? Lang.T("Там же, где чеки") : use.Printer ?? Lang.T(none);
            Tile tile = null;
            tile = new Tile(Kit.Row(10, "Auto", follows || use.Printer == null ? null : Kit.Dot(problem == null ? "Green" : "Error", 9),
                "*", Kit.Text(label, 16, use.Printer == null ? use.Station == null ? "Error" : "Muted" : null).With(Middle), "Auto", Kit.Icon("down", 18)), () => Pick(tile, use, follows)).Left().Named(use.Name + ": " + label);
            return Kit.Row(12, 220, Kit.Text(use.Name, 16).Lines(2).With(Middle), "*", tile);
        }

        static void Middle(TextBlock text) { text.VerticalAlignment = VerticalAlignment.Center; }

        /// <summary>The printers in a list under the field.</summary>
        void Pick(Tile field, PrinterUse use, bool follows)
        {
            Action close = null;
            Func<string, string, string, bool, UIElement> choice = (label, printer, dot, on) => Choice(label, dot, on, () => { close(); Change(() => Choose(use, printer)); });
            var rows = new List<UIElement>();
            if (use.Of == "счетов") rows.Add(choice(Lang.T("Там же, где чеки"), AsReceipts, null, follows));
            if (use.Station != null) rows.Add(choice(Lang.T("Не печатать здесь"), null, null, use.Printer == null));
            rows.AddRange(All.Where(device => !device.State.Fax).Select(device => choice(device.Name, device.Name, device.State.Problem == null ? "Green" : "Error", !follows && device.Name == use.Printer)));
            close = app.Shell.Float(field, List(rows), 420);
        }

        static Border List(IEnumerable<UIElement> rows)
        {
            return new Border
            {
                Child = Kit.Scroll(Kit.Stack(0, rows)), Padding = new Thickness(6), CornerRadius = new CornerRadius(10),
                Background = Skin.Of("EduCard"), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(1),
            };
        }

        static Tile Choice(string label, string dot, bool on, Action click)
        {
            var row = new Tile(Kit.Row(10, "Auto", dot == null ? null : Kit.Dot(on ? "White" : dot, 9), "*", Edu.Words(label, 16, 22, null, on ? 500 : 400).With(Middle), "Auto", on ? Kit.Icon("picked", 18, null, 2.2) : null),
                click, Look.Bare).Left().Named(label).Inks(on ? "White" : "EduText").Backs(on ? "Accent" : null, on ? "Accent" : "TileHover");
            row.MinHeight = 46;
            row.Padding = new Thickness(12, 8, 12, 8);
            row.Corners = new CornerRadius(6);
            return row;
        }

        // ---- what the waiters ask for ----

        /// <summary>Whether the bills and receipts the waiters ask for come out at once. One till does it for the cafe; the owner chooses which.</summary>
        UIElement Waiters()
        {
            var cafe = app.Store.Cafe;
            if (cafe == null || !app.Store.Rights.PrintsQueue) return null;
            var register = cafe.ReceiptPrintRegister;
            var here = register != null && app.Requests.Here;
            var label = shown = WaitersNow();
            Tile tile = null;
            Action pick = () =>
            {
                Action close = null;
                Func<string, bool, bool, UIElement> choice = (name, on, enabled) => Choice(Lang.T(name), null, on, () => { close(); if (!on) window.Run(() => Automatic(enabled)); });
                close = app.Shell.Float(tile, List(new[] { choice("Печатать сразу здесь", here, true), choice("Заявкой кассиру", register == null, false) }), 420);
            };
            var owner = app.Store.Rights.Owner;
            tile = new Tile(Kit.Row(10, "*", Kit.Text(label, 16).With(Middle), "Auto", owner ? Kit.Icon("down", 18) : null), owner ? pick : () => app.Shell.Say(Lang.T("Это меняет владелец: здесь или в админке, «Настройки» → «Чек и ККМ»"), Note.Info, 6))
                .Left().Named(Lang.T("Заявки официантов") + ": " + label);
            return Kit.Row(12, 220, Kit.Text(Lang.T("Заявки официантов"), 16).Lines(2).With(Middle), "*", tile);
        }

        /// <summary>What the row of the waiters' requests says in the open window.</summary>
        string shown;

        string WaitersNow()
        {
            var register = app.Store.Cafe.ReceiptPrintRegister;
            return register == null ? Lang.T("Заявкой кассиру") : app.Requests.Here ? Lang.T("Печатать сразу здесь") : Lang.T("Сразу печатает") + " «" + register.Name + "»";
        }

        /// <summary>The owner has changed it from another place.</summary>
        public void Follow() { if (window != null && listed && shown != null && app.Store.Cafe != null && shown != WaitersNow()) window.Draw(); }

        async Task Automatic(bool enabled)
        {
            var station = await app.Server.Post<PrintStation>("receipt-prints/station", new Body().With("enabled", enabled));
            app.Requests.Set(station);
            // The server's own words about the cafe come a moment later.
            app.Store.Cafe.ReceiptPrintRegister = station.Register;
            app.Store.Refresh(EduPos.Till.Part.Cafe);
        }

        void Choose(PrinterUse use, string printer)
        {
            if (use.Station != null) app.Tickets.Choose(use.Station.Id, printer);
            else if (use.Of == "счетов") app.Settings.BillPrinter = printer == AsReceipts ? null : printer;
            else app.Settings.Printer = printer;
        }

        // ---- every printer ----

        UIElement Card(Device device)
        {
            var uses = Uses.Where(use => use.Printer == device.Name).ToList();
            var problem = ProblemOf(device.Name);
            var state = problem != null ? Lang.T(problem) : Lang.T(device.State.Fax ? "Факс: чеки не печатает" : device.State.ToFile ? "Сохраняет в файл, а не на бумагу" : "Готов");
            if (device.State.Waiting > 0) state += " · " + Lang.T("в очереди") + ": " + device.State.Waiting;
            var ink = problem != null ? "Error" : device.Real ? "Green" : "Muted";
            var name = Kit.Row(10, "Auto", Kit.Dot(ink, 10), "*", Kit.Stack(3, Kit.Text(device.Name, 16).With(Kit.Medium), Kit.Wrap(state, 14, ink),
                uses.Count == 0 ? null : Kit.Wrap(Lang.T("Печатает") + ": " + string.Join(", ", uses.Select(use => use.Name)), 14, "Muted")).With(lines => lines.VerticalAlignment = VerticalAlignment.Center),
                "Auto", problem == null || device.State.Waiting == 0 ? null : new Tile(Lang.T("Очистить очередь"), () => AskToClear(device), Look.Dialog).Named(Lang.T("Очистить очередь") + ": " + device.Name).With(tile => tile.VerticalAlignment = VerticalAlignment.Center),
                "Auto", device.State.Fax || !device.State.Exists ? null : new Tile(Lang.T("Пробная печать"), () => window.Run(() => Try(device, uses)), Look.Dialog).Named(Lang.T("Пробная печать") + ": " + device.Name).With(tile => tile.VerticalAlignment = VerticalAlignment.Center));
            return Kit.Box(Kit.Stack(10, name, uses.Count == 0 ? null : Paper(device.Name, uses.All(use => use.Station != null))), "Panel").With(box => { box.Padding = new Thickness(14, 12, 12, 12); });
        }

        void AskToClear(Device device)
        {
            Dialog.Ask(app.Shell, "Очистить очередь принтера?", Lang.T("Документы, которые ждут этого принтера, не напечатаются, в том числе из других программ") + ": «" + device.Name + "» · " + device.State.Waiting, "Очистить", () => window?.Run(async () =>
            {
                await Task.Run(() => Printers.Clear(device.Name));
                await Task.Delay(700);
                Ask();
            }), Look.Harm);
        }

        /// <summary>The roll of the printer, and what to do when an empty one follows the receipt.</summary>
        Flex Paper(string printer, bool tickets)
        {
            var now = app.Settings.For(printer, tickets);
            var narrow = now.Paper == "58";
            var fits = now.Length == "content";
            Action<Action<Roll>> set = turn => Change(() =>
            {
                var rolls = app.Settings.Rolls == null ? new Dictionary<string, Roll>() : new Dictionary<string, Roll>(app.Settings.Rolls);
                var own = new Roll { Paper = now.Paper, Length = now.Length };
                turn(own);
                rolls[printer] = own;
                app.Settings.Rolls = rolls;
            });
            Func<string, string, bool, Tile> width = (label, paper, on) => new Tile(Lang.T(label), () => { if (!on) set(own => own.Paper = paper); }, on ? Look.Accent : Look.Dialog).Named(Lang.T(label) + ": " + printer);
            var length = new Tile(Kit.Row(8, "*", Kit.Text(Lang.T("Лист по длине чека"), 15).With(Middle), "Auto", fits ? Kit.Icon("check", 20, "Green") : null), () => set(own => own.Length = fits ? "driver" : "content"), Look.Dialog)
                .Left().Named(Lang.T("Лист по длине чека") + ": " + printer).Hint(Lang.T("Если после чека выходит пустая лента"));
            return Kit.Row(10, "*", Kit.Joined("*", width("80 мм", "80", !narrow), "*", width("58 мм", "58", narrow)), "*", length);
        }

        /// <summary>A slip in the letters of what this printer prints.</summary>
        async Task Try(Device device, List<PrinterUse> uses)
        {
            var time = DateTime.Now.ToString("dd.MM.yyyy HH:mm");
            var kitchen = uses.FirstOrDefault(use => use.Station != null);
            if (kitchen == null || uses.Count > 1 && uses.Any(use => use.Station == null))
            {
                await app.Receipts.Send(ReceiptDocument.Test(app.Store.Cafe == null ? "EDU POS" : app.Store.Cafe.CafeName, app.State.Register == null ? null : app.State.Register.Name, device.Name, time), device.Name);
            }
            else
            {
                var problem = await app.Tickets.Deliver(KitchenTickets.Sample(kitchen.Station.Name, time), device.Name, CancellationToken.None);
                if (problem != null) { Fail(device.Name, problem); throw new ServerException(0, Lang.T(problem) + ". " + Lang.T("Проверьте принтер") + " «" + device.Name + "»"); }
                Worked(device.Name);
            }
            // Where the file is has been said already.
            if (!device.State.ToFile) app.Shell.Say(Lang.T("Отправлено на принтер") + " «" + device.Name + "»", Note.Success);
        }

        // ---- in the profile ----

        /// <summary>What is printed where, in a few lines: the whole is in the window.</summary>
        public UIElement[] Lines()
        {
            return Uses.Where(use => use.Of != "счетов" || !string.IsNullOrEmpty(app.Settings.BillPrinter)).Select(use =>
            {
                var problem = use.Printer == null ? null : ProblemOf(use.Printer);
                var ink = use.Printer == null ? use.Station == null ? "Error" : "Muted" : problem != null ? "Error" : "Green";
                return (UIElement)Kit.Row(8, "Auto", Kit.Dot(ink, 8).With(dot => dot.Margin = new Thickness(0, 5, 0, 0)).With(dot => dot.VerticalAlignment = VerticalAlignment.Top), "*", Kit.Stack(1, Kit.Text(use.Name, 14),
                    Kit.Wrap(use.Printer == null ? Lang.T(use.Station == null ? "Принтер не выбран" : "Не печатать здесь") : problem != null ? Lang.T(problem) : use.Printer, 13, problem != null ? "Error" : "Muted")));
            }).ToArray();
        }
    }

    sealed partial class Terminal
    {
        /// <summary>The strip above the screen while a chosen printer is not well: it opens the list of devices.</summary>
        FrameworkElement PrinterStrip()
        {
            var words = app.Devices.Strip;
            return words == null ? null : Strip(words + ". " + Lang.T("Нажмите, чтобы посмотреть"), "EduHarm", () => app.Devices.Open());
        }

        Border DevicesBlock()
        {
            return Block("Устройства", Kit.Stack(8, app.Devices.Lines()), new Tile(Kit.Row(8, "Auto", Kit.Icon("printer", 18), "*", Kit.Text(Lang.T("Выбрать принтеры"), 0).With(Kit.Medium).Centered().With(text => text.VerticalAlignment = VerticalAlignment.Center)),
                () => app.Devices.Open()).Left().Named(Lang.T("Устройства")));
        }
    }
}
