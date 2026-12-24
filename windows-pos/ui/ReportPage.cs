using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using EduPos.Print;

namespace EduPos.Till
{
    sealed class ReportTotals
    {
        public decimal Revenue { get; set; } public int Checks { get; set; } public decimal Cash { get; set; } public decimal Card { get; set; } public decimal Qr { get; set; } public decimal Other { get; set; }
        public decimal Discount { get; set; } public decimal Service { get; set; } public decimal Refunded { get; set; } public decimal DeliveryFee { get; set; } public decimal Salary { get; set; }
        /// <summary>Before discounts and returns.</summary>
        public decimal Gross { get { return Revenue + Discount + Refunded; } }
        public decimal Average { get { return Checks == 0 ? 0 : Revenue / Checks; } }
    }

    sealed class ReportRange { public string From { get; set; } public string To { get; set; } }
    sealed class ReportWaiter { public string Name { get; set; } public int Checks { get; set; } public int Orders { get; set; } public decimal Amount { get; set; } public decimal? Service { get; set; } public decimal Salary { get; set; } }
    sealed class ReportKind { public string Kind { get; set; } public int Checks { get; set; } public decimal Amount { get; set; } }
    sealed class ReportStation { public string Station { get; set; } public decimal Amount { get; set; } public decimal? Gross { get; set; } public decimal? Discount { get; set; } }
    sealed class ReportProduct { public string Name { get; set; } public decimal Quantity { get; set; } public decimal Price { get; set; } public decimal Amount { get; set; } }
    sealed class ReportPromotion { public string Name { get; set; } public int Checks { get; set; } public decimal Amount { get; set; } }
    sealed class ReportOpen { public int Orders { get; set; } public decimal Amount { get; set; } public ReportWaiter[] Waiters { get; set; } public ReportOpen Working { get; set; } public ReportOpen Awaiting { get; set; } }
    sealed class ReportCancel
    {
        public string At { get; set; } public string OrderNumber { get; set; } public string Kind { get; set; } public Table Table { get; set; } public string Waiter { get; set; } public string By { get; set; }
        public string Name { get; set; } public decimal Quantity { get; set; } public decimal Amount { get; set; } public string Reason { get; set; }
    }
    sealed class ReportCancels { public decimal Quantity { get; set; } public decimal Amount { get; set; } public ReportCancel[] Rows { get; set; } }

    /// <summary>GET /terminal/report: the money of a period.</summary>
    sealed class Report
    {
        public ReportRange Range { get; set; }
        public ReportTotals Totals { get; set; }
        public ReportWaiter[] Waiters { get; set; }
        public ReportKind[] Kinds { get; set; }
        public ReportStation[] Stations { get; set; }
        public ReportProduct[] Products { get; set; }
        public ReportPromotion[] Promotions { get; set; }
        public ReportOpen Open { get; set; }
        public ReportCancels Cancellations { get; set; }
    }

    /// <summary>
    /// The cashier's report as sections of figures and tables: the screen and the paper show the same ones
    /// (frontend/src/features/waiter: reportData.ts, TerminalReport.tsx, printReport.ts).
    /// </summary>
    sealed class ReportText
    {
        public sealed class Figure { public string Name; public string Value; public bool Strong; public bool Indent; }
        public sealed class Section
        {
            public string Title;
            public readonly List<Figure> Figures = new List<Figure>();
            /// <summary>Four columns, as on a receipt.</summary>
            public string[] Head;
            public readonly List<string[]> Rows = new List<string[]>();
            /// <summary>Small words under a row of the table.</summary>
            public readonly List<string> Notes = new List<string>();
            public string[] Foot;
            public string Empty;
            public Section Add(string name, string value, bool strong = false, bool indent = false) { Figures.Add(new Figure { Name = name, Value = value, Strong = strong, Indent = indent }); return this; }
        }

        static readonly string[] Months = { "января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря" };
        static readonly Dictionary<string, string> KindNames = new Dictionary<string, string> { { "dine_in", "В заведении" }, { "delivery", "Доставка" }, { "pickup", "Самовывоз" } };

        public string Title;
        public readonly List<KeyValuePair<string, string>> Facts = new List<KeyValuePair<string, string>>();
        public readonly List<Section> Sections = new List<Section>();

        static string Day(DateTime day) { return day.Day + " " + Months[day.Month - 1] + " " + day.Year; }
        public static string Stamp(DateTime time) { return Day(time) + " " + time.ToString("HH:mm", CultureInfo.InvariantCulture); }
        static string Kind(string kind) { return Lang.T(kind != null && KindNames.TryGetValue(kind, out var name) ? name : kind ?? ""); }

        public ReportText(Report report, string cafe, string cashier, bool products, Named[] stations)
        {
            Func<string, string> t = Lang.T;
            var totals = report.Totals;
            DateTime from = Format.Time(report.Range.From), to = Format.Time(report.Range.To);
            string first = Day(from), last = Day(to.AddMilliseconds(-1));
            Title = t("Отчёт за") + " " + first + (first == last ? "" : " — " + last);
            if (!string.IsNullOrEmpty(cafe)) Facts.Add(new KeyValuePair<string, string>(t("Заведение"), cafe));
            Facts.Add(new KeyValuePair<string, string>(t("Кассир"), cashier));
            Facts.Add(new KeyValuePair<string, string>(t("Начиная с"), Stamp(from)));
            Facts.Add(new KeyValuePair<string, string>(t("Заканчивая"), Stamp(to.AddMinutes(-1))));

            if (products)
            {
                var sold = New("Продажи по товарам", "Наименование", "Кол-во", "Цена", "Итого");
                foreach (var row in report.Products ?? new ReportProduct[0]) Row(sold, null, row.Name, Format.Number(row.Quantity), Format.Money(row.Price), Format.Money(row.Amount));
                if (sold.Rows.Count == 0) sold.Empty = t("За период нет продаж");
            }

            var summary = New(null).Add(t("Кол-во заказов"), totals.Checks.ToString()).Add(t("Итого"), Format.Money(totals.Gross)).Add(t("Скидки"), Format.Money(totals.Discount), false, true);
            if (totals.Refunded > 0) summary.Add(t("Возвраты"), Format.Money(totals.Refunded), false, true);
            summary.Add(t("С учётом скидок"), Format.Money(totals.Revenue), true);

            var paid = New("Оплаты").Add(t("Наличные"), Format.Money(totals.Cash)).Add(t("Карта"), Format.Money(totals.Card)).Add("QR", Format.Money(totals.Qr));
            if (totals.Other != 0) paid.Add(t("Другое"), Format.Money(totals.Other));
            if (totals.Checks > 0) paid.Add(t("Средний чек"), Format.Money(totals.Average));
            if (totals.Service > 0) paid.Add(t("Обслуживание"), Format.Money(totals.Service));
            if (totals.DeliveryFee > 0) paid.Add(t("Доставка"), Format.Money(totals.DeliveryFee));
            foreach (var row in report.Promotions ?? new ReportPromotion[0]) paid.Add(t("Акция") + " «" + row.Name + "» · " + row.Checks, "−" + Format.Money(row.Amount));

            var open = report.Open ?? new ReportOpen();
            var now = New("Сейчас открыто");
            if (open.Orders == 0) now.Empty = t("Открытых заказов нет");
            else
            {
                var groups = open.Working != null && open.Awaiting != null ? new[] { new KeyValuePair<string, ReportOpen>("В работе", open.Working), new KeyValuePair<string, ReportOpen>("Ждут оплату", open.Awaiting) } : new[] { new KeyValuePair<string, ReportOpen>("Открыты", open) };
                foreach (var group in groups)
                {
                    now.Add(t(group.Key) + " · " + group.Value.Orders, Format.Money(group.Value.Amount));
                    foreach (var row in group.Value.Waiters ?? new ReportWaiter[0]) now.Add(t(row.Name) + " · " + row.Orders, Format.Money(row.Amount), false, true);
                }
                now.Add(t("Всего открыто") + " · " + open.Orders, Format.Money(open.Amount), true);
            }

            var service = totals.Service > 0 || report.Waiters.Any(row => row.Service > 0);
            var staff = New("По официантам", "Официант", "Чеков", "Сумма", "ЗП");
            foreach (var row in report.Waiters) Row(staff, service ? t("Обсл.") + ": " + Format.Money(row.Service ?? 0) : null, t(row.Name), row.Checks.ToString(), Format.Money(row.Amount), Format.Money(row.Salary));
            if (staff.Rows.Count == 0) staff.Empty = t("За период нет закрытых чеков");
            else staff.Foot = new[] { t("Итого"), totals.Checks.ToString(), Format.Money(totals.Revenue), Format.Money(totals.Salary) };

            var kinds = New("По типам заказов");
            foreach (var row in report.Kinds ?? new ReportKind[0]) kinds.Add(Kind(row.Kind) + " · " + row.Checks, Format.Money(row.Amount));
            kinds.Add(t("Итого") + " · " + totals.Checks, Format.Money(totals.Revenue), true);

            if (report.Stations != null && report.Stations.Length > 0)
            {
                Func<ReportStation, string> name = row =>
                {
                    if (row.Station == "none") return t("Без цеха");
                    var known = (stations ?? new Named[0]).FirstOrDefault(station => station.Id == row.Station);
                    return t(known != null ? known.Name : row.Station == "kitchen" ? "Кухня" : row.Station == "bar" ? "Бар" : row.Station);
                };
                decimal discount = report.Stations.Sum(row => row.Discount ?? 0), amount = report.Stations.Sum(row => row.Amount);
                if (discount > 0 && report.Stations.All(row => row.Gross != null))
                {
                    var table = New("По цехам", "Цех", "Сумма", "Скидка", "Итого");
                    foreach (var row in report.Stations) Row(table, null, name(row), Format.Money(row.Gross.Value), row.Discount > 0 ? "−" + Format.Money(row.Discount.Value) : "—", Format.Money(row.Amount));
                    table.Foot = new[] { t("Итого"), Format.Money(amount + discount), "−" + Format.Money(discount), Format.Money(amount) };
                }
                else
                {
                    var figures = New("По цехам");
                    foreach (var row in report.Stations) figures.Add(name(row), Format.Money(row.Amount));
                    figures.Add(t("Итого"), Format.Money(amount), true);
                }
            }

            if (report.Cancellations != null)
            {
                var dropped = New("Отмены", "Блюдо", "Кол-во", "Чек", "Сумма");
                var several = to - from > TimeSpan.FromDays(1);
                foreach (var row in report.Cancellations.Rows ?? new ReportCancel[0])
                {
                    Row(dropped, string.Join(" · ", new[]
                    {
                        (several ? Format.DayMonth(row.At) + " " : "") + Format.HourMinute(row.At), row.Table != null ? Format.Table(row.Table) : Kind(row.Kind), t(row.Waiter),
                        string.IsNullOrEmpty(row.By) || row.By == row.Waiter ? null : t("Отменил") + ": " + row.By, string.IsNullOrEmpty(row.Reason) ? null : t("Причина") + ": " + row.Reason,
                    }.Where(text => !string.IsNullOrEmpty(text))), row.Name, "−" + Format.Number(row.Quantity), Format.OrderNumber(row.OrderNumber), Format.Money(row.Amount));
                }
                if (dropped.Rows.Count == 0) dropped.Empty = t("За период отмен нет");
                else dropped.Foot = new[] { t("Итого"), "−" + Format.Number(report.Cancellations.Quantity), "", Format.Money(report.Cancellations.Amount) };
            }
        }

        Section New(string title, params string[] head)
        {
            var section = new Section { Title = title == null ? null : Lang.T(title), Head = head.Length == 0 ? null : head.Select(Lang.T).ToArray() };
            Sections.Add(section);
            return section;
        }

        static void Row(Section section, string note, params string[] cells) { section.Rows.Add(cells); section.Notes.Add(note); }

        /// <summary>For the roll of the receipt printer.</summary>
        public ReceiptDocument Paper(string printedBy)
        {
            var blocks = new List<ReceiptBlock> { new ReceiptBlock { Kind = "text", Text = Title, Size = 19, Bold = true, After = 6 } };
            blocks.AddRange(Facts.Select(fact => new ReceiptBlock { Kind = "pair", Left = fact.Key, Right = fact.Value, Size = 12 }));
            foreach (var section in Sections)
            {
                blocks.Add(new ReceiptBlock { Kind = "line", Style = "dash" });
                if (section.Title != null) blocks.Add(new ReceiptBlock { Kind = "text", Text = section.Title, Size = 14, Bold = true, After = 3 });
                if (section.Empty != null) { blocks.Add(new ReceiptBlock { Kind = "text", Text = section.Empty, Size = 12 }); continue; }
                if (section.Head != null)
                {
                    // The words under a row are part of its name, and the total is the last row: the table has four columns whatever is in it.
                    var rows = section.Rows.Select((row, index) => section.Notes[index] == null ? row : new[] { row[0] + " (" + section.Notes[index] + ")" }.Concat(row.Skip(1)).ToArray());
                    if (section.Foot != null) rows = rows.Concat(new[] { new[] { section.Foot[0].ToUpper() }.Concat(section.Foot.Skip(1)).ToArray() });
                    blocks.Add(new ReceiptBlock { Kind = "items", Head = section.Head, Rows = rows.Select(cells => (object)new ReceiptItem { Cells = cells }).ToArray() });
                }
                blocks.AddRange(section.Figures.Select(figure => new ReceiptBlock { Kind = "pair", Left = (figure.Indent ? "– " : "") + figure.Name, Right = figure.Value, Size = figure.Strong ? 16 : 13, Bold = figure.Strong }));
            }
            blocks.Add(new ReceiptBlock { Kind = "line", Style = "dash" });
            blocks.Add(new ReceiptBlock { Kind = "text", Text = Lang.T("Напечатан") + ": " + DateTime.Now.ToString("dd.MM.yyyy, HH:mm") + (string.IsNullOrEmpty(printedBy) ? "" : " · " + printedBy), Size = 12, Align = "center" });
            return new ReceiptDocument { Title = Title, Blocks = blocks.ToArray() };
        }
    }

    sealed partial class Terminal
    {
        /// <summary>«Отчёт по продажам»: first the period, the cashier and whether to list the dishes, then the report itself.</summary>
        sealed class ReportPage : IPage
        {
            static readonly TimeSpan LastMinute = new TimeSpan(23, 59, 0);
            readonly Terminal till;
            DateTime from = DateTime.Today, to = DateTime.Today.Add(LastMinute);
            Named cashier;
            Named[] cashiers, stations;
            bool products = true, shown, busy;
            Report report;
            string problem;
            int asked;
            FrameworkElement drawn;
            object drawnFor;

            public ReportPage(Terminal till) { this.till = till; LoadCashiers(); }

            bool Valid { get { return from < to.AddMinutes(1); } }
            /// <summary>«Заканчивая 23:59» takes in the whole last minute.</summary>
            string Range { get { return "from=" + Uri.EscapeDataString(Iso(from)) + "&to=" + Uri.EscapeDataString(Iso(to.AddMinutes(1))); } }
            static string Iso(DateTime time) { return time.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ", CultureInfo.InvariantCulture); }

            async void LoadCashiers()
            {
                if (!Valid) return;
                var number = ++asked;
                try
                {
                    var answer = await till.server.Get<Named[]>("terminal/report/cashiers?" + Range);
                    if (number == asked) cashiers = answer;
                }
                catch (ServerException) { }
                till.shell.Invalidate();
            }

            async void Load()
            {
                shown = true;
                busy = true;
                problem = null;
                report = null;
                till.shell.Invalidate();
                try
                {
                    // Names of the cafe's own stations; without them the report still says «Кухня» and «Бар».
                    if (stations == null) try { stations = await till.server.Get<Named[]>("prep-stations"); } catch (ServerException) { }
                    report = await till.server.Get<Report>("terminal/report?" + Range + (cashier == null ? "" : "&cashierId=" + cashier.Id));
                }
                catch (ServerException error) { problem = error.Message; }
                busy = false;
                till.shell.Invalidate();
            }

            void Back() { if (shown) { shown = false; till.shell.Invalidate(); } else till.ClosePage(); }

            public bool Press(Key key)
            {
                if (key == Key.Escape) { Back(); return true; }
                if (key == Key.Enter && !shown && Valid) { Load(); return true; }
                return false;
            }

            ReportText Text() { return new ReportText(report, till.store.Cafe == null ? null : till.store.Cafe.CafeName, cashier == null ? Lang.T("Все кассиры") : cashier.Name, products, stations); }

            public FrameworkElement Build()
            {
                var printing = till.shell.Doing("report");
                var print = !shown || report == null ? null : (printing ? new Tile(Kit.Spinner(22, "White"), null, Look.Accent) : new Tile(Lang.T("Распечатать"), () => till.shell.Do("report", () => till.app.Receipts.Paper(Text().Paper(till.store.User.Name))), Look.Accent)).Off(printing);
                var top = Kit.Row(Skin.Gap, 116, new Tile(Lang.T("Назад"), Back), "*", Kit.Label(Lang.T(shown ? "Отчёт" : "Отчёт по продажам")), 220, print);
                return Kit.Column(Skin.Gap, "Auto", top, "*", shown ? Body() : Form());
            }

            void Move(DateTime first, DateTime last) { from = first; to = last; LoadCashiers(); till.shell.Invalidate(); }

            FrameworkElement Form()
            {
                var today = DateTime.Today;
                Func<string, int, int, object[]> preset = (label, first, last) =>
                {
                    DateTime start = today.AddDays(first), end = today.AddDays(last).Add(LastMinute);
                    return new object[] { "*", new Tile(Lang.T(label), () => Move(start, end), from == start && to == end ? Look.Accent : Look.Plain) };
                };
                Func<string, DateTime, Action<DateTime>, UIElement> moment = (label, value, set) => Kit.Stack(8, Kit.Text(Lang.T(label), 14, "Muted"), Kit.Row(Skin.Gap,
                    "2*", new Tile(value.ToString("dd.MM.yyyy"), () => till.PickDay(label, value, day => set(day.Date + value.TimeOfDay))).Named(Lang.T(label) + ": " + value.ToString("dd.MM.yyyy")).Size(17),
                    "*", new Tile(value.ToString("HH:mm"), () => till.PickTime(label, value.TimeOfDay, time => set(value.Date + time))).Size(17)));
                var form = Kit.Stack(20, Kit.Row(Skin.Gap, preset("Сегодня", 0, 0).Concat(preset("Вчера", -1, -1)).Concat(preset("7 дней", -6, 0)).ToArray()),
                    moment("Начиная с", from, value => Move(value, to)), moment("Заканчивая", to, value => Move(from, value)),
                    Kit.Stack(8, Kit.Text(Lang.T("Кассир"), 14, "Muted"), Kit.Drop(cashier == null ? Lang.T("Все кассиры") : cashier.Name, () => Dialog.Choose(till.shell, "Кассир", new Named[] { null }.Concat(cashiers ?? new Named[0]),
                        known => known == null ? Lang.T("Все кассиры") : known.Name, known => (known == null ? null : known.Id) == (cashier == null ? null : cashier.Id), known => { cashier = known; till.shell.Invalidate(); }))),
                    Tick(Lang.T("Продажи по товарам"), products, () => { products = !products; till.shell.Invalidate(); }), Valid ? null : Kit.Notice(Lang.T("Начало периода должно быть раньше конца")),
                    new Tile(Lang.T("Составить отчёт"), Load, Look.Green).Size(18).Off(!Valid).With(tile => tile.MinHeight = 64));
                return Kit.Scroll(form.With(stack => { stack.MaxWidth = 720; stack.Margin = new Thickness(0, 20, 0, 20); }));
            }

            FrameworkElement Body()
            {
                if (busy) return Kit.Spinner(40);
                if (report == null) return Kit.Notice(Lang.T(problem ?? "Не удалось загрузить отчёт"), Lang.T("Повторить"), Load).With(box => box.VerticalAlignment = VerticalAlignment.Top);
                // A month of dishes is a long table: it is drawn once, not with every change in the hall.
                var state = Tuple.Create(report, products, Skin.Light, Lang.Kyrgyz);
                if (drawn == null || !state.Equals(drawnFor)) { drawnFor = state; drawn = Kit.Scroll(Draw(Text())); }
                return Kit.Reuse(drawn);
            }

            static FrameworkElement Draw(ReportText text)
            {
                var parts = new List<UIElement> { Kit.Stack(10, Kit.Wrap(text.Title, 26, null, true), Kit.Stack(5, text.Facts.Select(fact => (UIElement)Kit.Row(14, 130, Kit.Text(fact.Key, 15, "Muted"), "*", Kit.Text(fact.Value, 15))))) };
                foreach (var section in text.Sections)
                {
                    var rows = new List<UIElement>();
                    if (section.Title != null) rows.Add(Kit.Text(section.Title, 19, null, true).At(0, 8, 0, 4));
                    if (section.Empty != null) rows.Add(Kit.Text(section.Empty, 15, "Muted"));
                    else
                    {
                        if (section.Head != null)
                        {
                            Func<string[], string, bool, string, UIElement> line = (cells, ink, bold, note) => Kit.Stack(7, Kit.Row(14, "*", Kit.Stack(2, Kit.Wrap(cells[0], ink == null ? 16 : 14, ink, bold), note == null ? null : Kit.Wrap(note, 14, "Muted")),
                                130, Kit.Text(cells[1], ink == null ? 16 : 14, ink, bold).RightSide(), 130, Kit.Text(cells[2], ink == null ? 16 : 14, ink, bold).RightSide(), 140, Kit.Text(cells[3], ink == null ? 16 : 14, ink, bold).RightSide()), Kit.Line());
                            rows.Add(line(section.Head, "Muted", false, null));
                            rows.AddRange(section.Rows.Select((row, index) => line(row, null, false, section.Notes[index])));
                            if (section.Foot != null) rows.Add(line(section.Foot, null, true, null));
                        }
                        rows.AddRange(section.Figures.Select(figure => (UIElement)Kit.Pair(figure.Name, figure.Value, figure.Strong ? 20 : 16, null, figure.Strong).At(figure.Indent ? 22 : 0, 0, 0, 0)));
                    }
                    parts.Add(Kit.Stack(7, rows));
                }
                parts.Add(Kit.Text(Lang.T("Составлен") + ": " + ReportText.Stamp(DateTime.Now), 14, "Muted"));
                return Kit.Box(Kit.Stack(20, parts), "Tile", 26).With(box => { box.MaxWidth = 960; box.Padding = new Thickness(28, 24, 28, 28); });
            }
        }
    }
}
