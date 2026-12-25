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

    /// <summary>Words and sums that the screen of the report and its paper share (frontend/src/features/waiter/reportData.ts).</summary>
    static class ReportWords
    {
        static readonly string[] Months = { "января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря" };

        static string Day(DateTime day) { return day.Day + " " + Months[day.Month - 1] + " " + day.Year; }
        /// <summary>«20 декабря 2026 00:00».</summary>
        public static string Stamp(DateTime time) { return Day(time) + " " + time.ToString("HH:mm", CultureInfo.InvariantCulture); }
        /// <summary>«Отчёт за 20 декабря 2026», or a span of days; the end of the range is not part of it.</summary>
        public static string Title(ReportRange range)
        {
            string first = Day(Format.Time(range.From)), last = Day(Format.Time(range.To).AddMilliseconds(-1));
            return Lang.T("Отчёт за") + " " + first + (first == last ? "" : " — " + last);
        }

        public static string Kind(string kind) { return Lang.T(kind == "dine_in" ? "В зале" : kind == "delivery" ? "Доставка" : kind == "pickup" ? "Самовывоз" : kind ?? ""); }

        /// <summary>The name of a preparation station as the cafe named it; dishes sent to no station are one row.</summary>
        public static string Station(string station, Named[] stations)
        {
            if (station == "none") return Lang.T("Без цеха");
            var known = (stations ?? new Named[0]).FirstOrDefault(named => named.Id == station);
            return Lang.T(known != null ? known.Name : station == "kitchen" ? "Кухня" : station == "bar" ? "Бар" : station);
        }

        public static KeyValuePair<string, decimal>[] Payments(ReportTotals totals)
        {
            var paid = new List<KeyValuePair<string, decimal>> { new KeyValuePair<string, decimal>("Наличные", totals.Cash), new KeyValuePair<string, decimal>("Карта", totals.Card), new KeyValuePair<string, decimal>("QR", totals.Qr) };
            if (totals.Other != 0) paid.Add(new KeyValuePair<string, decimal>("Другое", totals.Other));
            return paid.ToArray();
        }

        /// <summary>The open orders in two groups, or all of them as one when the server does not split them.</summary>
        public static KeyValuePair<string, ReportOpen>[] Groups(ReportOpen open)
        {
            return open.Working != null && open.Awaiting != null ? new[] { new KeyValuePair<string, ReportOpen>("В работе", open.Working), new KeyValuePair<string, ReportOpen>("Ждут оплату", open.Awaiting) }
                : new[] { new KeyValuePair<string, ReportOpen>("Открыты", open) };
        }

        public static bool Served(Report report) { return report.Totals.Service > 0 || report.Waiters.Any(row => row.Service > 0); }
        public static decimal TakenOff(ReportStation[] stations) { return stations.Sum(row => row.Discount ?? 0); }
        /// <summary>Before and after discounts only when the server knows the first and there was something to take off.</summary>
        public static bool Discounted(ReportStation[] stations) { return stations.All(row => row.Gross != null) && TakenOff(stations) > 0; }
        /// <summary>The time of an event; with the date too when the period is longer than one day.</summary>
        public static string Moment(string at, ReportRange range) { return (Format.Time(range.To) - Format.Time(range.From) > TimeSpan.FromDays(1) ? Format.DayMonth(at) + " " : "") + Format.HourMinute(at); }
        /// <summary>Where a cancelled dish was: the table, or delivery and pickup by name.</summary>
        public static string Place(ReportCancel row) { return row.Table != null ? Format.Table(row.Table) : Kind(row.Kind); }

        /// <summary>For the roll of the receipt printer (frontend/src/features/waiter/printReport.ts).</summary>
        public static ReceiptDocument Paper(Report report, Named[] stations, string cafe, string cashier, bool products, string printedBy)
        {
            Func<string, string> t = Lang.T;
            Func<decimal, string> money = Format.Money;
            var totals = report.Totals;
            var blocks = new List<ReceiptBlock>();
            Action<string, float, bool, float> text = (words, size, bold, after) => blocks.Add(new ReceiptBlock { Kind = "text", Text = words, Size = size, Bold = bold, After = after });
            Action<string, string, float, bool> pair = (left, right, size, bold) => blocks.Add(new ReceiptBlock { Kind = "pair", Left = left, Right = right, Size = size, Bold = bold });
            Action<string> head = title => { blocks.Add(new ReceiptBlock { Kind = "line", Style = "dash" }); if (title != null) text(t(title), 13, true, 4); };
            Action<string[], IEnumerable<string[]>> table = (names, rows) => blocks.Add(new ReceiptBlock { Kind = "items", Head = names.Select(t).ToArray(), Rows = rows.Select(cells => (object)new ReceiptItem { Cells = cells }).ToArray() });

            text(Title(report.Range), 21, true, 9);
            if (!string.IsNullOrEmpty(cafe)) pair(t("Заведение"), cafe, 12, false);
            pair(t("Кассир"), cashier, 12, false);
            pair(t("Начиная с"), Stamp(Format.Time(report.Range.From)), 12, false);
            pair(t("Заканчивая"), Stamp(Format.Time(report.Range.To).AddMinutes(-1)), 12, false);
            if (products && report.Products != null && report.Products.Length > 0)
            {
                blocks.Add(new ReceiptBlock { Kind = "text", Text = " ", Size = 6 });
                table(new[] { "Наименование", "Кол-во", "Цена", "Итого" }, report.Products.Select(row => new[] { row.Name, Format.Number(row.Quantity), money(row.Price), money(row.Amount) }));
            }

            head(null);
            pair(t("Кол-во заказов"), totals.Checks.ToString(), 13, true);
            pair(t("Итого"), money(totals.Gross), 13, true);
            pair("\u00A0\u00A0\u00A0" + t("Скидки"), money(totals.Discount), 13, true);
            if (totals.Refunded > 0) pair("\u00A0\u00A0\u00A0" + t("Возвраты"), money(totals.Refunded), 13, true);
            pair(t("С учётом скидок"), money(totals.Revenue), 16, true);

            head("Оплаты");
            foreach (var paid in Payments(totals)) pair(t(paid.Key), money(paid.Value), 13, false);
            if (totals.Checks > 0) pair(t("Средний чек"), money(totals.Average), 13, false);
            if (totals.Service > 0) pair(t("Обслуживание"), money(totals.Service), 13, false);
            if (totals.DeliveryFee > 0) pair(t("Доставка"), money(totals.DeliveryFee), 13, false);
            foreach (var row in report.Promotions ?? new ReportPromotion[0]) pair(t("Акция") + " «" + row.Name + "» · " + row.Checks, "−" + money(row.Amount), 13, false);

            head("Сейчас открыто");
            var open = report.Open ?? new ReportOpen();
            if (open.Orders == 0) text(t("Открытых заказов нет"), 11, false, 0);
            else
            {
                foreach (var group in Groups(open))
                {
                    text(t(group.Key).ToUpperInvariant(), 12, true, 2);
                    if (group.Value.Orders == 0) { text(t("Нет"), 11, false, 5); continue; }
                    foreach (var row in group.Value.Waiters ?? new ReportWaiter[0]) pair(t(row.Name) + " · " + row.Orders, money(row.Amount), 13, false);
                    pair(t("Сумма") + " · " + group.Value.Orders, money(group.Value.Amount), 13, true);
                }
                pair(t("Всего открыто") + " · " + open.Orders, money(open.Amount), 16, true);
            }

            head("По официантам");
            if (report.Waiters.Length == 0) text(t("За период нет закрытых чеков"), 11, false, 0);
            else
            {
                // A waiter's service stands beside the name: a fifth column does not fit on the tape.
                var served = Served(report);
                Func<string, decimal, string> name = (words, service) => !served ? words : words + " (" + t("Обсл.") + ": " + money(service) + ")";
                table(new[] { "Официант", "Чеков", "Сумма", "ЗП" }, report.Waiters.Select(row => new[] { name(t(row.Name), row.Service ?? 0), row.Checks.ToString(), money(row.Amount), money(row.Salary) })
                    .Concat(new[] { new[] { name(t("Итого"), totals.Service), totals.Checks.ToString(), money(totals.Revenue), money(totals.Salary) } }));
            }

            head("По типам заказов");
            foreach (var row in report.Kinds ?? new ReportKind[0]) pair(Kind(row.Kind) + " · " + row.Checks, money(row.Amount), 13, false);
            pair(t("Итого") + " · " + totals.Checks, money(totals.Revenue), 16, true);

            var shops = report.Stations ?? new ReportStation[0];
            if (shops.Length > 0)
            {
                head("По цехам");
                decimal amount = shops.Sum(row => row.Amount), discount = TakenOff(shops);
                if (Discounted(shops))
                {
                    table(new[] { "Цех", "Сумма", "Скидка", "Итого" }, shops.Select(row => new[] { Station(row.Station, stations), money(row.Gross ?? row.Amount), row.Discount > 0 ? "−" + money(row.Discount.Value) : "—", money(row.Amount) }));
                    pair(t("Сумма по цехам"), money(amount + discount), 13, false);
                    pair(t("Скидка"), "−" + money(discount), 13, false);
                }
                else foreach (var row in shops) pair(Station(row.Station, stations), money(row.Amount), 13, false);
                pair(t("Итого"), money(amount), 16, true);
            }

            if (report.Cancellations != null)
            {
                head("Отмены");
                var rows = report.Cancellations.Rows ?? new ReportCancel[0];
                if (rows.Length == 0) text(t("За период отмен нет"), 11, false, 0);
                foreach (var row in rows)
                {
                    pair(row.Name + " −" + Format.Number(row.Quantity), money(row.Amount), 13, false);
                    text(string.Join(" · ", new[] { Moment(row.At, report.Range), Format.OrderNumber(row.OrderNumber), Place(row), t(row.Waiter) }), 11, false, 0);
                    if (!string.IsNullOrEmpty(row.By) && row.By != row.Waiter) text(t("Отменил") + ": " + row.By, 11, false, 0);
                    if (!string.IsNullOrEmpty(row.Reason)) text(t("Причина") + ": " + row.Reason, 11, false, 0);
                    blocks.Add(new ReceiptBlock { Kind = "text", Text = " ", Size = 4 });
                }
                if (rows.Length > 0) pair(t("Итого") + " · " + Format.Number(report.Cancellations.Quantity) + " " + t("шт"), money(report.Cancellations.Amount), 16, true);
            }

            blocks.Add(new ReceiptBlock { Kind = "line", Style = "dash" });
            blocks.Add(new ReceiptBlock { Kind = "text", Text = t("Напечатан") + ": " + DateTime.Now.ToString("dd.MM.yyyy, HH:mm") + (string.IsNullOrEmpty(printedBy) ? "" : " · " + printedBy), Size = 12, Align = "center" });
            return new ReceiptDocument { Title = Title(report.Range), Blocks = blocks.ToArray() };
        }
    }

    /// <summary>A table whose columns are as wide as a browser makes them: a part of the table, or by what is in them, with the rest shared in proportion.</summary>
    sealed class Sheet : Panel
    {
        /// <summary>The words of a row stand here; null — the cell before goes on over this column.</summary>
        sealed class Line { public FrameworkElement[] Cells; public Thickness Pad; public Border Rule; public double Top, Height; }

        const double Side = 12, Half = .4;
        /// <summary>Part of the table for each column: 0 — by its content, less than 0 — no wider than its content.</summary>
        readonly double[] shares;
        readonly bool[] rightward;
        readonly List<Line> lines = new List<Line>();
        double[] widths;

        /// <summary>Whose words stand in the middle.</summary>
        public int Middle = -1;

        public Sheet(double[] shares, params int[] left) { this.shares = shares; rightward = shares.Select((share, index) => !left.Contains(index)).ToArray(); }

        public Sheet Row(string ruled, Thickness pad, params FrameworkElement[] cells)
        {
            var line = new Line { Cells = cells, Pad = pad };
            foreach (var cell in cells) if (cell != null) Children.Add(cell);
            if (ruled != null) Children.Add(line.Rule = new Border { Height = Kit.Edge(1).Top, Background = Skin.Of(ruled), SnapsToDevicePixels = true });
            lines.Add(line);
            return this;
        }

        static bool Wraps(FrameworkElement cell) { return cell is TextBlock text ? text.TextWrapping == TextWrapping.Wrap : cell is Panel panel && panel.Children.OfType<TextBlock>().Any(text_ => text_.TextWrapping == TextWrapping.Wrap); }

        double[] Columns(double whole)
        {
            var count = shares.Length;
            double[] most = new double[count], least = new double[count];
            foreach (var line in lines)
            {
                for (var i = 0; i < count; i++)
                {
                    // A cell over several columns takes what they have.
                    if (i >= line.Cells.Length || line.Cells[i] == null || (i + 1 < line.Cells.Length && line.Cells[i + 1] == null)) continue;
                    line.Cells[i].Measure(new Size(double.PositiveInfinity, double.PositiveInfinity));
                    var wide = line.Cells[i].DesiredSize.Width + (i > 0 ? Side : 0);
                    most[i] = Math.Max(most[i], wide);
                    least[i] = Math.Max(least[i], Wraps(line.Cells[i]) ? Math.Min(wide, 90) : wide);
                }
            }
            var given = new double[count];
            for (var i = 0; i < count; i++) given[i] = shares[i] > 0 ? whole * shares[i] : shares[i] < 0 ? most[i] : 0;
            var free = whole - given.Sum();
            var open = Enumerable.Range(0, count).Where(i => shares[i] == 0).ToArray();
            double all = open.Sum(i => most[i]), narrow = open.Sum(i => least[i]);
            foreach (var i in open) given[i] = all <= 0 ? free / open.Length : all <= free || all <= narrow ? free * most[i] / all : least[i] + (most[i] - least[i]) * Math.Max(0, free - narrow) / (all - narrow);
            return given;
        }

        double Span(Line line, int column)
        {
            var wide = widths[column] - (column > 0 ? Side : 0);
            for (var next = column + 1; next < line.Cells.Length && line.Cells[next] == null; next++) wide += widths[next];
            return Math.Max(0, wide);
        }

        protected override Size MeasureOverride(Size available)
        {
            widths = Columns(available.Width);
            var y = 0.0;
            for (var index = 0; index < lines.Count; index++)
            {
                var line = lines[index];
                var high = 0.0;
                for (var i = 0; i < line.Cells.Length; i++)
                {
                    if (line.Cells[i] == null) continue;
                    line.Cells[i].Measure(new Size(Span(line, i), double.PositiveInfinity));
                    high = Math.Max(high, line.Cells[i].DesiredSize.Height);
                }
                line.Rule?.Measure(new Size(available.Width, 1));
                line.Top = y + (index > 0 && lines[index - 1].Rule != null ? Half : 0);
                line.Height = line.Pad.Top + high + line.Pad.Bottom;
                y = line.Top + line.Height + (line.Rule != null ? Half : 0);
            }
            return new Size(available.Width, y + (lines.Count > 0 && lines[lines.Count - 1].Rule != null ? Half : 0));
        }

        protected override Size ArrangeOverride(Size final)
        {
            foreach (var line in lines)
            {
                var x = 0.0;
                for (var i = 0; i < line.Cells.Length; i++)
                {
                    var cell = line.Cells[i];
                    if (cell != null)
                    {
                        double span = Span(line, i), wide = Math.Min(span, cell.DesiredSize.Width), from = x + (i > 0 ? Side : 0);
                        cell.Arrange(rightward[i] ? new Rect(from + (span - wide) / (i == Middle ? 2 : 1), line.Top + line.Pad.Top, wide, cell.DesiredSize.Height) : new Rect(from, line.Top + line.Pad.Top, span, cell.DesiredSize.Height));
                    }
                    x += widths[i];
                }
                line.Rule?.Arrange(new Rect(0, line.Top + line.Height, final.Width, line.Rule.DesiredSize.Height));
            }
            return final;
        }
    }

    sealed partial class Terminal
    {
        /// <summary>The cashier's report: first the period, the cashier and whether to list the dishes, then the report itself (frontend/src/features/waiter/TerminalReport.tsx).</summary>
        void SalesReport()
        {
            Named[] cashiers = null, stations = null;
            var cashier = "";
            bool products = true, busy = false;
            Report report = null;
            string problem = null, shownFor = null;
            var asked = 0;
            Dialog form = null, paper = null;
            Action changed = null;
            StampField fromDay = new StampField(shell, Lang.T("Дата начала"), DateTime.Today, false, () => changed()), toDay = new StampField(shell, Lang.T("Дата окончания"), DateTime.Today, false, () => changed());
            StampField fromTime = new StampField(shell, Lang.T("Время начала"), DateTime.MinValue, true, () => changed()), toTime = new StampField(shell, Lang.T("Время окончания"), DateTime.MinValue.AddHours(23).AddMinutes(59), true, () => changed());
            Func<StampField, StampField, DateTime?> moment = (day, time) => day.Value == null ? null : day.Value + (time.Value ?? DateTime.MinValue).TimeOfDay;
            Func<DateTime, string> iso = time => Uri.EscapeDataString(time.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ", CultureInfo.InvariantCulture));
            // «Заканчивая 23:59» takes in the whole last minute.
            Func<string> range = () =>
            {
                DateTime? from = moment(fromDay, fromTime), to = moment(toDay, toTime)?.AddMinutes(1);
                return from == null || to == null || from >= to ? null : "from=" + iso(from.Value) + "&to=" + iso(to.Value);
            };
            Func<string> chosen = () => cashiers?.FirstOrDefault(known => known.Id == cashier)?.Name;

            Action loadCashiers = async () =>
            {
                var number = ++asked;
                var period = range();
                if (period == null) return;
                try
                {
                    var answer = await server.Get<Named[]>("terminal/report/cashiers?" + period);
                    if (number == asked) cashiers = answer;
                }
                catch (ServerException) { }
                if (form.IsOpen) form.Draw();
            };
            string kept = null;
            changed = () =>
            {
                var period = range();
                if (period != kept) { kept = period; cashiers = null; loadCashiers(); }
                form.Draw();
            };

            Func<string, string, FrameworkElement> bar = (back, title) =>
            {
                var grid = new Grid { MinHeight = 52 };
                foreach (var width in new[] { new GridLength(1, GridUnitType.Star), GridLength.Auto, new GridLength(1, GridUnitType.Star) }) grid.ColumnDefinitions.Add(new ColumnDefinition { Width = width });
                Action<UIElement, int> put = (element, column) => { Grid.SetColumn(element, column); grid.Children.Add(element); };
                if (back != null)
                {
                    put(new Tile(Kit.Side(4, Flat(Kit.Icon("before", 18, null, 2.4)), Edu.Word(Lang.T(back), 15, 21, null, 600)), () => { paper.Leave(); form.Open(); }, Look.Bare).Named(Lang.T(back)).Inks("EduLink")
                        .With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(4, 6, 4, 6); tile.HorizontalAlignment = HorizontalAlignment.Left; tile.VerticalAlignment = VerticalAlignment.Center; }), 0);
                }
                put(Edu.Word(Lang.T(title), 18, 25.2, "EduText", 500).With(text => text.VerticalAlignment = VerticalAlignment.Center), 1);
                put(new Tile(Flat(Kit.Icon("close", 22)), () => (back == null ? form : paper).Close(), Look.Bare).Named(Lang.T("Закрыть")).Inks("EduMuted", "EduText")
                    .With(tile => { tile.MinHeight = 0; tile.Width = tile.Height = 34; tile.Padding = new Thickness(0); tile.HorizontalAlignment = HorizontalAlignment.Right; tile.VerticalAlignment = VerticalAlignment.Center; }), 2);
                return new Border { Padding = new Thickness(16, 0, 16, 0), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 0, 0, 1), Child = grid };
            };
            Func<string, string, UIElement> note = (words, ink) => Edu.Words(words, 15, 21, ink).Centered().At(12, 28, 12, 28);

            Action load = async () =>
            {
                var period = range();
                var wanted = period + "&cashierId=" + cashier;
                if (wanted != shownFor) report = null;
                shownFor = wanted;
                problem = null;
                busy = true;
                if (paper.IsOpen) paper.Draw();
                try
                {
                    // Names of the cafe's own stations; without them the report still says «Кухня» and «Бар».
                    if (stations == null) try { stations = await server.Get<Named[]>("prep-stations"); } catch (ServerException) { }
                    var answer = await server.Get<Report>("terminal/report?" + period + (cashier == "" ? "" : "&cashierId=" + cashier));
                    if (shownFor == wanted) report = answer;
                }
                catch (ServerException error) { if (shownFor == wanted) problem = error.Message; }
                if (shownFor != wanted) return;
                busy = false;
                if (paper.IsOpen) paper.Draw();
            };

            form = new Dialog(shell, null) { Width = Dialog.Double, Bare = true, Lined = true, Lives = false, Pad = new Thickness(24, 22, 24, 18), FootPad = new Thickness(16, 12, 16, 12) };
            form.Top = () => bar(null, "Отчёт по продажам");
            form.Body = () =>
            {
                var today = DateTime.Today;
                Func<string, int, int, UIElement> preset = (label, first, last) =>
                {
                    var on = fromDay.Value == today.AddDays(first) && toDay.Value == today.AddDays(last) && fromTime.Value == DateTime.MinValue && toTime.Value == DateTime.MinValue.AddHours(23).AddMinutes(59);
                    return Edu.Btn(label, () => { fromDay.Put(today.AddDays(first)); toDay.Put(today.AddDays(last)); fromTime.Put(DateTime.MinValue); toTime.Put(DateTime.MinValue.AddHours(23).AddMinutes(59)); changed(); }, on ? Look.First : Look.Second);
                };
                Func<string, FrameworkElement, UIElement> field = (label, element) =>
                {
                    var grid = new Grid();
                    grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(2, GridUnitType.Star), MinWidth = 140 });
                    grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(12) });
                    grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(3, GridUnitType.Star) });
                    grid.Children.Add(Edu.Word(Lang.T(label), 16, 22.4, "EduMuted").With(text => text.VerticalAlignment = VerticalAlignment.Center));
                    Grid.SetColumn(element, 2);
                    grid.Children.Add(element);
                    return grid;
                };
                var options = new List<string[]> { new[] { "", Lang.T("Все кассиры") } };
                if (cashier != "" && chosen() == null) options.Add(new[] { cashier, Lang.T("Выбранный кассир") });
                options.AddRange((cashiers ?? new Named[0]).Select(known => new[] { known.Id, known.Name }));
                return Kit.Stack(12, Kit.Row(6, "*", preset("Сегодня", 0, 0), "*", preset("Вчера", -1, -1), "*", preset("7 дней", -6, 0)).At(0, 0, 0, 4),
                    field("Начиная с", Kit.Row(8, "*", Kit.Reuse(fromDay), 120, Kit.Reuse(fromTime))), field("Заканчивая", Kit.Row(8, "*", Kit.Reuse(toDay), 120, Kit.Reuse(toTime))),
                    field("Кассир", Edu.Select(shell, options, cashier, id => { cashier = id; form.Draw(); }, "Кассир", true, height: 52).With(tile => tile.FontSize = 16)),
                    field("Продажи по товарам", Edu.Switch(Lang.T("Продажи по товарам"), products, on => products = on).With(tile => tile.HorizontalAlignment = HorizontalAlignment.Left)),
                    range() != null ? null : note(Lang.T("Начало периода должно быть раньше конца"), "EduDanger"));
            };
            form.Footer = () => Edu.Btn("Составить отчёт", () => { form.Leave(); paper.Open(); load(); }, Look.First, true).Off(range() == null).With(tile => { tile.Padding = new Thickness(32, 0, 32, 1.6); tile.HorizontalAlignment = HorizontalAlignment.Left; });

            paper = new Dialog(shell, null) { Width = Dialog.Fourth, Bare = true, Lives = false, Pad = new Thickness(24, 18, 24, 16) };
            paper.Top = () => bar("Отчёт по продажам", "Отчёт");
            paper.Body = () => problem != null ? (FrameworkElement)note(Lang.T(problem), "EduDanger") : report == null ? (FrameworkElement)note(Lang.T("Загрузка…"), "EduMuted")
                : ReportView(report, stations, cashier == "" ? Lang.T("Все кассиры") : chosen() ?? Lang.T("Выбранный кассир"), products).With(view => view.Opacity = busy ? .55 : 1);
            kept = range();
            form.Open();
            loadCashiers();
        }

        /// <summary>Lines of a drawing that end square, not round.</summary>
        static System.Windows.Shapes.Path Flat(System.Windows.Shapes.Path icon)
        {
            icon.StrokeStartLineCap = icon.StrokeEndLineCap = System.Windows.Media.PenLineCap.Flat;
            icon.StrokeLineJoin = System.Windows.Media.PenLineJoin.Miter;
            return icon;
        }

        FrameworkElement ReportView(Report report, Named[] stations, string cashier, bool products)
        {
            Func<string, string> t = Lang.T;
            Func<decimal, string> money = Format.Money;
            var totals = report.Totals;
            Func<string, double, double, string, int, TextBlock> word = (text, size, line, ink, weight) => Edu.Word(text, size, line, ink, weight).Figures();

            // A figure with a thin line to its value; the bottom line of the report is larger.
            Func<string, string, bool, bool, bool, double, FrameworkElement> leader = (label, value, strong, total, indent, size) =>
            {
                double line = total ? 25.2 : size * 1.4, high = total ? 53.4 : line + 14;
                var grid = new Grid { Height = high, Margin = new Thickness(indent ? 24 : 0, 0, 0, 0) };
                foreach (var width in new[] { GridLength.Auto, new GridLength(1, GridUnitType.Star), GridLength.Auto }) grid.ColumnDefinitions.Add(new ColumnDefinition { Width = width });
                Action<FrameworkElement, int, double> put = (element, column, top) => { element.VerticalAlignment = VerticalAlignment.Top; element.Margin = new Thickness(column == 1 ? 10 : 0, top, column == 1 ? 10 : 0, 0); Grid.SetColumn(element, column); grid.Children.Add(element); };
                put(word(label, total ? 18 : size, line, strong || total ? "EduText" : "EduSecond", 400).With(text => text.MaxWidth = 640), 0, total ? 18 : 7);
                put(new Border { Height = Kit.Edge(1).Top, Background = Skin.Of("EduBorder"), SnapsToDevicePixels = true, MinWidth = 24 }, 1, total ? 31.4 : size > 16 ? 21.2 : 18);
                put(word(value, total ? 26 : size, total ? 36.4 : line, "EduText", 600), 2, total ? 10 : 7);
                return grid;
            };
            Func<string, UIElement> title = text => { var line = Kit.Tracked(text.ToUpperInvariant(), 13, "EduMuted", .02, 1.4); foreach (TextBlock letter in line.Children) letter.Figures(); line.HorizontalAlignment = HorizontalAlignment.Left; return line; };
            Func<string, IEnumerable<UIElement>, UIElement> section = (name, rows) => Kit.Stack(0, new[] { title(name) }.Concat(new UIElement[] { new Border { Height = 4 } }).Concat(rows).ToArray());
            Func<string, UIElement> empty = text => word(text, 14, 19.6, "EduMuted", 400).At(0, 8, 0, 8);
            Thickness headPad = new Thickness(0, 0, 0, 6), pad = new Thickness(0, 7, 0, 7);
            Action<Sheet, string[]> head = (sheet, names) => sheet.Row("EduBorder", headPad, names.Select(name => (FrameworkElement)word(t(name), 12, 16.8, "EduMuted", 500)).ToArray());
            Action<Sheet, string[], bool> row_ = (sheet, cells, foot) => sheet.Row(foot ? null : "EduBorder60", pad, cells.Select((cell, index) => (FrameworkElement)word(cell, 15, 21, index == 0 ? "EduSecond" : "EduText", foot ? 600 : 400)).ToArray());

            var facts = new Grid { HorizontalAlignment = HorizontalAlignment.Left };
            foreach (var width in new[] { GridLength.Auto, new GridLength(40), GridLength.Auto }) facts.ColumnDefinitions.Add(new ColumnDefinition { Width = width });
            Action<string, string> fact = (name, value) =>
            {
                var index = facts.RowDefinitions.Count;
                facts.RowDefinitions.Add(new RowDefinition { Height = new GridLength(index == 0 ? 21 : 27) });
                TextBlock left = word(name, 15, 21, "EduText", 600), right = word(value, 15, 21, "EduSecond", 400);
                left.VerticalAlignment = right.VerticalAlignment = VerticalAlignment.Bottom;
                Grid.SetRow(left, index); Grid.SetRow(right, index); Grid.SetColumn(right, 2);
                facts.Children.Add(left); facts.Children.Add(right);
            };
            var cafe = store.Cafe == null ? null : store.Cafe.CafeName;
            if (!string.IsNullOrEmpty(cafe)) fact(t("Заведение"), cafe);
            fact(t("Кассир"), cashier);
            fact(t("Начиная с"), ReportWords.Stamp(Format.Time(report.Range.From)));
            fact(t("Заканчивая"), ReportWords.Stamp(Format.Time(report.Range.To).AddMinutes(-1)));
            var print = Edu.Btn("Распечатать", () => shell.Do("report", () => app.Receipts.Paper(ReportWords.Paper(report, stations, cafe, cashier, products, store.User.Name))), Look.First, true)
                .With(tile => { tile.Padding = new Thickness(28, 0, 28, 0); tile.Margin = new Thickness(0, 52, 0, 0); tile.VerticalAlignment = VerticalAlignment.Top; });
            var parts = new List<UIElement> { Kit.Row(16, "*", Kit.Stack(14, Edu.Words(ReportWords.Title(report.Range), 24, 33.6, "EduText", 500).Figures(), facts), "Auto", print) };

            if (products)
            {
                if (report.Products != null && report.Products.Length > 0)
                {
                    var sheet = new Sheet(new double[4], 0) { Middle = 1 };
                    head(sheet, new[] { "Наименование", "Кол-во", "Цена", "Итого" });
                    foreach (var row in report.Products) sheet.Row("EduBorder60", pad, Edu.Words(row.Name, 15, 21).Figures(), word(Format.Number(row.Quantity), 15, 21, "EduText", 400), word(money(row.Price), 15, 21, "EduText", 400), word(money(row.Amount), 15, 21, "EduText", 400));
                    parts.Add(sheet);
                }
                else parts.Add(empty(t(report.Products != null ? "За период нет продаж" : "Сервер пока не отдаёт продажи по товарам")));
            }

            var summary = new List<UIElement> { leader(t("Кол-во заказов"), totals.Checks.ToString(), false, false, false, 18), leader(t("Итого"), money(totals.Gross), true, false, false, 18), leader(t("Скидки"), money(totals.Discount), false, false, true, 18) };
            if (totals.Refunded > 0) summary.Add(leader(t("Возвраты"), money(totals.Refunded), false, false, true, 18));
            summary.Add(leader(t("С учётом скидок"), money(totals.Revenue), false, true, false, 18));
            parts.Add(Kit.Stack(0, summary).At(0, 4, 0, 0));

            var paid = ReportWords.Payments(totals).Select(known => leader(t(known.Key), money(known.Value), false, false, false, 16)).ToList();
            if (totals.Checks > 0) paid.Add(leader(t("Средний чек"), money(totals.Average), false, false, false, 16));
            if (totals.Service > 0) paid.Add(leader(t("Обслуживание"), money(totals.Service), false, false, false, 16));
            if (totals.DeliveryFee > 0) paid.Add(leader(t("Доставка"), money(totals.DeliveryFee), false, false, false, 16));
            foreach (var row in report.Promotions ?? new ReportPromotion[0]) paid.Add(leader(t("Акция") + " «" + row.Name + "» · " + row.Checks, "−" + money(row.Amount), false, false, false, 16));
            parts.Add(section(t("Оплаты"), paid.ToArray()));

            if (report.Waiters.Length == 0) parts.Add(section(t("По официантам"), new[] { empty(t("За период нет закрытых чеков")) }));
            else
            {
                var served = ReportWords.Served(report);
                Func<string, int, decimal, decimal, decimal, string[]> cells = (name, checks, amount, service, salary) => served ? new[] { name, checks.ToString(), money(amount), money(service), money(salary) } : new[] { name, checks.ToString(), money(amount), money(salary) };
                var sheet = new Sheet(new[] { .46 }.Concat(new double[served ? 4 : 3]).ToArray(), 0);
                head(sheet, served ? new[] { "Официант", "Чеков", "Сумма", "Обсл.", "ЗП" } : new[] { "Официант", "Чеков", "Сумма", "ЗП" });
                foreach (var row in report.Waiters) row_(sheet, cells(t(row.Name), row.Checks, row.Amount, row.Service ?? 0, row.Salary), false);
                row_(sheet, cells(t("Итого"), totals.Checks, totals.Revenue, totals.Service, totals.Salary), true);
                parts.Add(section(t("По официантам"), new UIElement[] { sheet }));
            }

            parts.Add(section(t("По типам заказов"), (report.Kinds ?? new ReportKind[0]).Select(row => leader(ReportWords.Kind(row.Kind) + " · " + row.Checks, money(row.Amount), false, false, false, 16)).ToArray()));

            var shops = report.Stations ?? new ReportStation[0];
            if (shops.Length > 0)
            {
                decimal amount = shops.Sum(row => row.Amount), discount = ReportWords.TakenOff(shops);
                if (ReportWords.Discounted(shops))
                {
                    var sheet = new Sheet(new[] { .46, 0, 0, 0 }, 0);
                    head(sheet, new[] { "Цех", "Сумма", "Скидка", "Итого" });
                    foreach (var row in shops) row_(sheet, new[] { ReportWords.Station(row.Station, stations), money(row.Gross ?? row.Amount), row.Discount > 0 ? "−" + money(row.Discount.Value) : "—", money(row.Amount) }, false);
                    row_(sheet, new[] { t("Итого"), money(amount + discount), "−" + money(discount), money(amount) }, true);
                    parts.Add(section(t("По цехам"), new UIElement[] { sheet }));
                }
                else parts.Add(section(t("По цехам"), shops.Select(row => leader(ReportWords.Station(row.Station, stations), money(row.Amount), false, false, false, 16)).Concat(new[] { leader(t("Итого"), money(amount), true, false, false, 16) }).ToArray()));
            }

            var open = report.Open ?? new ReportOpen();
            if (open.Orders == 0) parts.Add(section(t("Сейчас открыто"), new[] { empty(t("Открытых заказов нет")) }));
            else
            {
                var groups = new List<UIElement>();
                foreach (var group in ReportWords.Groups(open))
                {
                    var dot = group.Key == "В работе" ? "EduPrimary" : group.Key == "Ждут оплату" ? "EduSuccess" : "EduMuted";
                    // The first stands 8 under the heading of the section, which leaves 4 itself.
                    groups.Add(Kit.Side(8, new Border { Width = 8, Height = 8, CornerRadius = new CornerRadius(4), Background = Skin.Of(dot), VerticalAlignment = VerticalAlignment.Center }, word(t(group.Key), 14, 19.6, "EduText", 600)).At(0, groups.Count == 0 ? 4 : 8, 0, 0));
                    if (group.Value.Orders == 0) { groups.Add(empty(t("Нет"))); continue; }
                    foreach (var row in group.Value.Waiters ?? new ReportWaiter[0]) groups.Add(leader(t(row.Name) + " · " + row.Orders, money(row.Amount), false, false, true, 16));
                    groups.Add(leader(t("Сумма") + " · " + group.Value.Orders, money(group.Value.Amount), true, false, false, 16));
                }
                groups.Add(leader(t("Всего открыто") + " · " + open.Orders, money(open.Amount), false, true, false, 16).At(0, 6, 0, 0));
                parts.Add(section(t("Сейчас открыто"), groups.ToArray()));
            }

            if (report.Cancellations != null)
            {
                var rows = report.Cancellations.Rows ?? new ReportCancel[0];
                if (rows.Length == 0) parts.Add(section(t("Отмены"), new[] { empty(t("За период отмен нет")) }));
                else
                {
                    var sheet = new Sheet(new[] { -1, 0, 0, .34, 0, 0 }, 0, 1, 2, 3);
                    head(sheet, new[] { "Время", "Чек", "Официант", "Блюдо", "Кол-во", "Сумма" });
                    Func<string, string, FrameworkElement> two = (text, small) => Kit.Stack(2, Edu.Words(text, 15, 21).Figures(), string.IsNullOrEmpty(small) ? null : Edu.Words(small, 13, 18.2, "EduMuted").Figures());
                    foreach (var row in rows)
                    {
                        sheet.Row("EduBorder60", pad, word(ReportWords.Moment(row.At, report.Range), 15, 21, "EduSecond", 400), two(Format.OrderNumber(row.OrderNumber), ReportWords.Place(row)), two(t(row.Waiter), string.IsNullOrEmpty(row.By) || row.By == row.Waiter ? null : t("Отменил") + ": " + row.By),
                            two(row.Name, row.Reason), word("−" + Format.Number(row.Quantity), 15, 21, "EduText", 400), word(money(row.Amount), 15, 21, "EduText", 400));
                    }
                    sheet.Row(null, pad, word(t("Итого"), 15, 21, "EduSecond", 600), null, null, null, word("−" + Format.Number(report.Cancellations.Quantity), 15, 21, "EduText", 600), word(money(report.Cancellations.Amount), 15, 21, "EduText", 600));
                    parts.Add(section(t("Отмены") + " · " + Format.Number(report.Cancellations.Quantity) + " " + t("шт") + " · " + money(report.Cancellations.Amount), new UIElement[] { sheet }));
                }
            }
            parts.Add(word(t("Составлен") + ": " + ReportWords.Stamp(DateTime.Now), 13, 18.2, "EduMuted", 400).RightSide());
            return Kit.Stack(18, parts);
        }
    }
}
