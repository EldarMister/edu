using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Media;
using System.Windows.Shapes;

namespace EduPos.Till
{
    /// <summary>An order in a list: what the archive and the profile have in common.</summary>
    sealed class OrderRow
    {
        public string Id { get; set; }
        public string OrderNumber { get; set; }
        public string Status { get; set; }
        public string PaymentStatus { get; set; }
        public decimal FinalAmount { get; set; }
        public decimal? RefundedAmount { get; set; }
        public string Source { get; set; }
        public string OrderSourceNameSnapshot { get; set; }
        public decimal? TableNumber { get; set; }
        public Table Table { get; set; }
        public Named Waiter { get; set; }
        public string CreatedAt { get; set; }
        public string ClosedAt { get; set; }
        public OrderItem[] Items { get; set; }

        public string Place { get { return Source == "pickup" ? Lang.T("Самовывоз") : Source == "delivery" ? Lang.T("Доставка") : Table != null ? Format.Table(Table) : Lang.T("Стол") + " " + Format.Number(TableNumber ?? 0); } }
        public string Dishes { get { return string.Join(", ", (Items ?? new OrderItem[0]).Select(item => item.Title)); } }
    }

    /// <summary>
    /// «Архив чеков», the third screen of the till: the closed checks of the cafe on the left, the open one on the right
    /// (frontend/src/features/waiter: pos/PosArchive.tsx, OrderArchiveParts.tsx).
    /// </summary>
    sealed partial class Terminal
    {
        sealed class HistoryPage { public OrderRow[] Items { get; set; } public string NextCursor { get; set; } }

        /// <summary>Whose checks the archive shows: those a waiter served, or those a cashier took the money for.</summary>
        sealed class Person { public string Kind, Id, Name; }

        Archive archive;
        /// <summary>Kept while the till is open: the archive itself starts anew every time.</summary>
        Person archivePerson;

        void ShowArchive(Person person)
        {
            archivePerson = person;
            archive = null;
            page = null;
            board = Board.Archive;
            Go(Tab.Orders);
        }

        static readonly CultureInfo Russian = CultureInfo.GetCultureInfo("ru-RU");
        static string Exact(decimal value, bool som = true) { return value.ToString("#,##0.00", Russian).Replace(' ', '\u00A0') + (som ? " с" : ""); }

        static DateTime ByCafe(string iso)
        {
            return DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var time) ? time.ToOffset(TimeSpan.FromHours(6)).DateTime : DateTime.MinValue;
        }

        /// <summary>«25 декабря 2026 г. в 23:44» by the clock of the cafe, in Kyrgyz — «2026-ж., 25-декабрь 23:44».</summary>
        static string LongTime(string iso)
        {
            // The Kyrgyz till writes the date the same way: Chrome on Windows has no Kyrgyz calendar and falls back to the Russian one.
            return ByCafe(iso).ToString("d MMMM yyyy 'г. в' HH:mm", Russian);
        }

        /// <summary>A name and an amount with dots between them.</summary>
        static FrameworkElement Leader(string label, string value, bool strong = false)
        {
            double size = strong ? 20 : 15, line = strong ? 28 : 20;
            var dots = new Line { X2 = 1, Stretch = Stretch.Fill, Stroke = Skin.Of("EduBorder"), StrokeThickness = Kit.Edge(1).Top, StrokeDashArray = new DoubleCollection { 1, 1 }, SnapsToDevicePixels = true, VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(0, strong ? 20 : 14.4, 0, 0) };
            RenderOptions.SetEdgeMode(dots, EdgeMode.Aliased);
            return Kit.Row(8, "Auto", Edu.Word(label, size, line, "Ink", strong ? 600 : 400), "*", dots, "Auto", Edu.Word(value, size, line, "Ink", strong ? 600 : 400).Figures());
        }

        /// <summary>How many things wait behind a tile; nothing is drawn for none.</summary>
        static Border CountBadge(int? count, string name = null)
        {
            if (count == null || count == 0) return null;
            return new Border
            {
                MinWidth = 22, Height = 22, Padding = new Thickness(6, 0, 6, 0), CornerRadius = new CornerRadius(11), Background = Skin.Of("Red"), VerticalAlignment = VerticalAlignment.Center, ToolTip = name == null ? null : Kit.Tip(name),
                Child = Kit.Text(count.ToString(), 14, "White", true).Lead(1).Figures().With(text => { text.HorizontalAlignment = HorizontalAlignment.Center; text.VerticalAlignment = VerticalAlignment.Center; }),
            };
        }

        /// <summary>A line of a list of checks: the title and the sum, notes under them.</summary>
        static Tile CheckLine(string title, string sum, bool on, Action click, params FrameworkElement[] notes)
        {
            var head = Kit.Row(12, "*", Kit.Text(title, 0).With(Kit.Medium), "Auto", Kit.Text(sum ?? "", 0).With(Kit.Medium).Figures());
            var lines = Kit.Stack(3, new UIElement[] { head }.Concat(notes)).With(stack => stack.VerticalAlignment = VerticalAlignment.Center);
            return new Tile(lines, click, Look.Bare).Left().Square().Named(title).Backs(on ? "Ink" : "Dark", on ? "Ink" : "DarkHover").Inks(on ? "InkOn" : "Ink", on ? "InkOn" : "Ink")
                .With(tile => { tile.MinHeight = 64; tile.Padding = new Thickness(12, 9, 12, 9); });
        }

        /// <summary>The small grey text of such a line; what is between two marks «|» stands out.</summary>
        static TextBlock CheckNote(string text, bool on = false)
        {
            var note = Kit.Text("", 13, on ? "SelectedNote" : "Muted").With(block => block.FontWeight = FontWeights.Normal);
            var parts = text.Split('|');
            for (var index = 0; index < parts.Length; index++)
                note.Inlines.Add(index % 2 == 0 ? new Run(parts[index]) : new Run(parts[index]) { FontWeight = FontWeights.Medium, Foreground = Skin.Of(on ? "SelectedNote" : "Soft") });
            return note;
        }

        /// <summary>A list with rounded corners that scrolls inside them.</summary>
        static ScrollViewer Rounded(ScrollViewer view)
        {
            view.SizeChanged += (sender, e) => view.Clip = new RectangleGeometry(new Rect(e.NewSize), Skin.Radius, Skin.Radius);
            return view;
        }

        /// <summary>A list that is built anew stays where it was turned to.</summary>
        static ScrollViewer Kept(ref ScrollViewer view, UIElement content)
        {
            var offset = view == null ? 0 : view.VerticalOffset;
            view = Kit.Scroll(content);
            if (offset > 0) view.Loaded += (sender, e) => ((ScrollViewer)sender).ScrollToVerticalOffset(offset);
            return view;
        }

        sealed class Archive
        {
            sealed class Page { public OrderRow[] Items { get; set; } public int? NextSkip { get; set; } }
            sealed class Employees { public Named[] Waiters { get; set; } public Named[] Cashiers { get; set; } }

            static readonly string[][] Kinds = { new[] { "all", "Все чеки" }, new[] { "cash", "Наличные" }, new[] { "card", "Карта" }, new[] { "qr", "QR-код" }, new[] { "refunds", "Возвраты" } };

            readonly Terminal till;
            readonly Period period = new Period { Kind = "today" };
            /// <summary>The checks that were opened: one looked at before shows at once.</summary>
            readonly Dictionary<string, Order> read = new Dictionary<string, Order>();
            string kind = "all", selected, failedDetail;
            List<OrderRow> rows;
            int? next;
            int pages;
            bool loading, failed, choosing, picking, again;
            int asked;
            ScrollViewer list, paper;

            public Archive(Terminal till) { this.till = till; Load(false); }

            bool Shown { get { return till.archive == this; } }
            void Redraw() { if (Shown) till.shell.Invalidate(); }

            // ---- from the server ----

            string Query(int skip)
            {
                var person = till.archivePerson;
                return "order-archive?filter=" + kind + Dates("&") + (person == null ? "" : "&" + person.Kind + "Id=" + person.Id) + "&skip=" + skip;
            }

            string Dates(string first) { return period.First == null ? "" : first + "dateFrom=" + period.First.Value.ToString("yyyy-MM-dd") + "&dateTo=" + period.Last.Value.ToString("yyyy-MM-dd"); }

            /// <summary>A check closed between two parts of the list moves the rest down by one: the same check must not come twice.</summary>
            static List<OrderRow> Once(IEnumerable<OrderRow> orders)
            {
                var ids = new HashSet<string>();
                return orders.Where(order => ids.Add(order.Id)).ToList();
            }

            /// <param name="more">The next part of the same list.</param>
            async void Load(bool more)
            {
                var number = ++asked;
                loading = true;
                failed = false;
                Redraw();
                try
                {
                    var answer = await till.server.Get<Page>(Query(more && next != null ? next.Value : 0));
                    if (number != asked) return;
                    rows = Once((more ? rows : new List<OrderRow>()).Concat(answer.Items ?? new OrderRow[0]));
                    next = answer.NextSkip;
                    pages = more ? pages + 1 : 1;
                }
                catch (ServerException) { if (number == asked) failed = true; }
                if (number != asked) return;
                loading = false;
                // The first check opens by itself and stays open: the next payment must not replace it under the hand.
                if (selected == null && rows != null && rows.Count > 0) Open(rows[0].Id);
                Redraw();
                if (again) { again = false; Again(); }
            }

            /// <summary>The same parts of the list and the open check once more, without a word.</summary>
            public async void Again()
            {
                if (loading) { again = true; return; }
                var number = ++asked;
                loading = true;
                try
                {
                    var fresh = new List<OrderRow>();
                    int? from = 0;
                    var count = 0;
                    while (from != null && count < Math.Max(1, pages))
                    {
                        var answer = await till.server.Get<Page>(Query(from.Value));
                        if (number != asked) return;
                        fresh.AddRange(answer.Items ?? new OrderRow[0]);
                        from = answer.NextSkip;
                        count++;
                    }
                    rows = Once(fresh);
                    next = from;
                    pages = count;
                    failed = false;
                    if (selected == null && rows.Count > 0) selected = rows[0].Id;
                }
                catch (ServerException) { if (number == asked && rows == null) failed = true; }
                if (number != asked) return;
                loading = false;
                Redraw();
                if (selected != null) ReadDetail(selected);
                if (again) { again = false; Again(); }
            }

            void Open(string id)
            {
                if (selected != id) paper = null;
                selected = id;
                ReadDetail(id);
                Redraw();
            }

            async void ReadDetail(string id)
            {
                if (failedDetail == id) failedDetail = null;
                try { read[id] = await till.server.Get<Order>("orders/" + id); }
                catch (ServerException) { if (!read.ContainsKey(id)) failedDetail = id; }
                if (selected == id) Redraw();
            }

            /// <summary>Another list: its first check is opened.</summary>
            void Turn()
            {
                selected = null;
                rows = null;
                next = null;
                list = paper = null;
                Load(false);
            }

            // ---- the screen ----

            public FrameworkElement Build()
            {
                var rights = till.Rights;
                var person = till.archivePerson;
                var fresh = new Tile(Kit.IconText("plus", Lang.T("Новый заказ"), 20), () => till.ShowBoard(Board.Tables), Look.Green).Named(Lang.T("Новый заказ")).Off(!till.store.CanWork);
                var whose = person == null ? Lang.T("Все сотрудники") : Lang.T(person.Kind == "waiter" ? "Официант" : "Кассир") + ": " + person.Name;
                Tile whom = null;
                FrameworkElement who = rights.SeesAll ? whom = new Tile(Kit.Side(8, Kit.Text(whose, 0).With(text => text.VerticalAlignment = VerticalAlignment.Center), Kit.Icon("down", 18)), () => ChoosePerson(whom)).Named(whose) : (FrameworkElement)Kit.Label(Lang.T("Мои чеки"));
                if (picking) whom.Backs("TileHover", "TileHover");
                Tile when = null;
                var caption = period.Kind == "today" ? Lang.T("Сегодня") : period.Kind == "all" ? Lang.T("За всё время") : period.Caption;
                when = new Tile(Kit.Side(8, Kit.Text(caption, 0).With(text => text.VerticalAlignment = VerticalAlignment.Center), Period.Caret().With(caret => caret.VerticalAlignment = VerticalAlignment.Center)), () =>
                {
                    choosing = true;
                    period.Open(till.shell, when, true, Turn, () => { choosing = false; Redraw(); });
                    Redraw();
                }).Named(Lang.T("Период") + ": " + caption);
                if (choosing) when.Backs("TileHover", "TileHover");

                var kinds = Kit.Joined(Kinds.SelectMany(known => new object[] { "*", new Tile(Lang.T(known[1]), () => { if (kind == known[0]) return; kind = known[0]; Turn(); }, kind == known[0] ? Look.Accent : Look.Dark).With(tile => tile.MinHeight = 44) }).ToArray());
                var waiting = till.RefundRequests;
                var queue = waiting == null ? null : new Tile(Kit.Side(8, Kit.Text(Lang.T("Заявки на возврат"), 0).With(text => text.VerticalAlignment = VerticalAlignment.Center), CountBadge(waiting)), till.OpenRefundQueue, Look.Dark).Named(Lang.T("Заявки на возврат")).With(tile => tile.MinHeight = 44);

                var body = till.shell.Area.Width - Skin.Gap * 2;
                var sheet = new Border { Background = Skin.Of("Panel"), CornerRadius = new CornerRadius(Skin.Radius) };
                if (selected == null) sheet.Child = Kit.Empty(Lang.T("Здесь откроется выбранный чек")).At(22, 18, 22, 72);
                else sheet.Child = Kept(ref paper, Receipt().At(22, 18, 22, 72));
                return Kit.Column(Skin.Gap, "Auto", Kit.Row(Skin.Gap, "Auto", fresh, "*", who, "*", when), "Auto", Kit.Row(Skin.Gap, "*", kinds, "Auto", queue),
                    "*", Kit.Row(Skin.Gap, Math.Max(270, Math.Min(420, body * .3)), Rounded(Kept(ref list, List())), "*", sheet), "Auto", till.Bar());
            }

            FrameworkElement List()
            {
                var lines = new List<UIElement>();
                foreach (var order in rows ?? new List<OrderRow>()) lines.Add(Line(order, order.Id == selected));
                if (rows == null && !failed) lines.Add(Kit.Spinner(20, "Link").At(20));
                if (rows != null && rows.Count == 0 && !failed) lines.Add(Edu.Small(Lang.T("За выбранный период чеков нет"), "EduMuted").Centered().At(16, 32, 16, 32));
                if (failed) lines.Add(Edu.Small(Lang.T("Не удалось загрузить чеки"), "EduDanger").At(16, 8, 16, 8));
                if (next != null || failed) lines.Add(new Tile(Lang.T(failed ? "Повторить" : "Показать ещё"), () => Load(rows != null && next != null), Look.Dark).Square().Off(loading));
                return Kit.Stack(2, lines);
            }

            static string Number(string number)
            {
                var text = Format.OrderNumber(number);
                return text.Length > 0 && char.IsDigit(text[0]) ? "№ " + text : text;
            }

            Tile Line(OrderRow order, bool on)
            {
                var oneDay = period.First != null && period.First == period.Last;
                var at = ByCafe(order.ClosedAt ?? order.CreatedAt).ToString(oneDay ? "HH:mm" : "dd.MM, HH:mm", CultureInfo.InvariantCulture);
                var who = order.Waiter != null ? order.Waiter.Name : order.OrderSourceNameSnapshot ?? Lang.T(order.Source == "qr" ? "QR-заказ" : "Онлайн-заказ");
                // A paid check needs no word: only what differs from it is named.
                var state = order.PaymentStatus == "refunded" ? Lang.T("Возвращён") : order.RefundedAmount > 0 ? Lang.T("Частичный возврат") : order.Status == "paid" ? null : Status.Order(order.Status);
                var dishes = order.Dishes;
                return CheckLine(Number(order.OrderNumber) + ", " + order.Place, Exact(order.FinalAmount), on, () => Open(order.Id),
                    dishes == "" ? null : CheckNote(dishes.Replace('|', '/'), on), CheckNote(at + " · " + who.Replace('|', '/') + (state == null ? "" : "| · " + state + "|"), on));
            }

            // ---- whose checks ----

            /// <summary>The list under its tile, as wide as the names need and in the middle of it (frontend: pos/PosPeople.tsx).</summary>
            void ChoosePerson(Tile tile)
            {
                var shell = till.shell;
                var at = shell.Of(tile);
                Employees people = null;
                bool known = false, open = true;
                Action close = null;
                double width = Math.Min(380, shell.Area.Width - 16), top = at.Bottom + 6;
                var card = new Border
                {
                    Width = width, MaxHeight = Math.Max(0, shell.Area.Height - top - 8), Padding = new Thickness(6), CornerRadius = new CornerRadius(10),
                    Background = Skin.Of("EduCard"), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(1),
                    HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Top,
                    Margin = new Thickness(Math.Max(8, Math.Min(at.Left + (at.Width - width) / 2, shell.Area.Width - width - 8)), top, 0, 0),
                };
                Func<string, string, TextBlock> word = (label, ink) => Edu.Words(label, 14, 20, ink, 500).At(12, 12, 12, 6);
                Func<string, Person, UIElement> choice = (label, value) =>
                {
                    var now = till.archivePerson;
                    var on = value == null ? now == null : now != null && now.Kind == value.Kind && now.Id == value.Id;
                    var row = new Tile(Kit.Row(10, "*", Edu.Words(label, 16, 22, null, on ? 500 : 400).With(text => text.VerticalAlignment = VerticalAlignment.Center), "Auto", on ? Kit.Icon("picked", 18, null, 2.2) : null),
                        () => { close(); till.archivePerson = value; Turn(); }, Look.Bare).Left().Named(label).Inks(on ? "White" : "EduText").Backs(on ? "Accent" : null, on ? "Accent" : "TileHover");
                    row.MinHeight = 46;
                    row.Padding = new Thickness(12, 8, 12, 8);
                    row.Corners = new CornerRadius(6);
                    if (on) row.Loaded += (sender, e) => row.BringIntoView();
                    return row;
                };
                Action fill = () =>
                {
                    var parts = new List<UIElement> { choice(Lang.T("Все сотрудники"), null) };
                    Action<string, string, Named[]> group = (kindOf, label, list) =>
                    {
                        if (list == null || list.Length == 0) return;
                        parts.Add(word(Lang.T(label), "Muted"));
                        parts.AddRange(list.Select(one => choice(one.Name, new Person { Kind = kindOf, Id = one.Id, Name = one.Name })));
                    };
                    if (!known) parts.Add(Kit.Spinner(20, "Link").At(12));
                    else if (people == null) parts.Add(word(Lang.T("Не удалось загрузить сотрудников"), "EduDanger"));
                    else
                    {
                        group("waiter", "Официанты: кто обслуживал", people.Waiters);
                        group("cashier", "Кассиры: кто принял оплату", people.Cashiers);
                        if (parts.Count == 1) parts.Add(word(Lang.T("В чеках за этот период сотрудников нет"), "Muted"));
                    }
                    card.Child = Kit.Scroll(Kit.Stack(0, parts));
                };
                fill();
                picking = true;
                close = shell.Lay(new Grid { Children = { Kit.Shadow(card), card } }, tile, () => { open = picking = false; Redraw(); });
                Redraw();
                ReadPeople(answer => { people = answer; known = true; if (open) fill(); });
            }

            async void ReadPeople(Action<Employees> done)
            {
                Employees answer = null;
                try { answer = await till.server.Get<Employees>("order-archive/employees" + Dates("?")); }
                catch (ServerException) { }
                done(answer);
            }

            // ---- the open check ----

            FrameworkElement Receipt()
            {
                if (!read.TryGetValue(selected, out var order))
                {
                    if (failedDetail != selected) return Kit.Spinner(20, "Link").At(24);
                    return Kit.Stack(8, Edu.Small(Lang.T("Не удалось загрузить заказ"), "EduDanger"), new Tile(Lang.T("Повторить"), () => { ReadDetail(selected); Redraw(); }).With(tile => { tile.MinWidth = 132; }));
                }
                var paid = order.Status == "paid";
                var rights = till.Rights;
                var refunded = order.RefundedAmount ?? 0;
                // A request is only for today's check, but a return already made there can still be looked at.
                var mode = rights.Refunds;
                var refundable = mode == "manage" || refunded > 0 || CafeDay(order.ClosedAt ?? order.CreatedAt) == Period.Today;
                var busy = till.shell.Doing("print");
                Func<Tile, Tile> act = tile => tile.With(made => made.MinWidth = 132);
                var acts = !paid ? null : Kit.Side(8, !rights.Prints && !rights.AsksToPrint ? null : act(new Tile(Lang.T("Печать чека"), () => till.PrintOrder(order, false), Look.Green).Off(busy)),
                    !rights.PrintsPaidBill || (!rights.Prints && !rights.AsksToPrint) ? null : act(new Tile(Lang.T("Печать счёта"), () => till.PrintOrder(order, true)).Off(busy)),
                    mode == null ? null : act(new Tile(Lang.T("Возврат"), () => till.OpenRefunds(order)).Off(!refundable))).With(line => line.VerticalAlignment = VerticalAlignment.Top);
                var name = Kit.Stack(4, Edu.Word(Lang.T(paid ? "Чек" : "Заказ") + " " + Number(order.OrderNumber), 26, 32, "Ink", 500), paid ? null : Edu.Word(Status.Order(order.Status), 14, 20, "EduDanger")).With(stack => stack.VerticalAlignment = VerticalAlignment.Top);
                var head = Kit.Stack(12, Kit.Row(12, "*", name, "Auto", acts), !paid || refundable || mode == null ? null : Edu.Small(Lang.T("Возврат можно запросить только по заказам за сегодня"), "EduMuted"));

                var payments = order.Payments != null && order.Payments.Length > 0 ? order.Payments : order.PaymentMethod != null && paid ? new[] { new PaymentPart { Method = order.PaymentMethod, Amount = order.FinalAmount } } : new PaymentPart[0];
                Func<UIElement, Border> under = content => new Border { Child = content, Padding = new Thickness(0, 16, 0, 16), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 1, 0, 0) };
                return Kit.Stack(0, head, Facts(order).At(0, 16, 0, 16), Dishes(order, paid), under(Kit.Stack(8, Totals(order, paid, refunded))),
                    payments.Length == 0 ? null : under(Kit.Stack(8, new UIElement[] { Edu.Word(Lang.T("Оплата"), 15, 18.75, "Ink", 600) }.Concat(payments.Select(part => (UIElement)Leader(Lang.T(Format.Method(part.Method)), Exact(part.Amount)))))));
            }

            /// <summary>Two facts in a row while there is room for them.</summary>
            FrameworkElement Facts(Order order)
            {
                var cashiers = string.Join(", ", (order.Payments ?? new PaymentPart[0]).Where(part => part.Cashier != null && !string.IsNullOrEmpty(part.Cashier.Name)).Select(part => part.Cashier.Name).Distinct());
                var facts = new[]
                {
                    order.Waiter == null ? null : new[] { "Официант", order.Waiter.Name }, cashiers == "" ? null : new[] { "Кассир", cashiers }, new[] { "Открыт", LongTime(order.CreatedAt) }, order.ClosedAt == null ? null : new[] { "Закрыт", LongTime(order.ClosedAt) },
                    new[] { Orders.Away(order) ? "Тип заказа" : "Стол", Format.Place(order) }, string.IsNullOrEmpty(order.OrderSourceNameSnapshot) ? null : new[] { "Источник заказа", order.OrderSourceNameSnapshot }, string.IsNullOrEmpty(order.Comment) ? null : new[] { "Комментарий", order.Comment },
                }.Where(fact => fact != null).ToList();
                var body = till.shell.Area.Width - Skin.Gap * 2;
                var pairs = body - Math.Max(270, Math.Min(420, body * .3)) - Skin.Gap - 44 >= 620 ? 2 : 1;
                var grid = new Grid();
                for (var pair = 0; pair < pairs; pair++)
                {
                    grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
                    grid.ColumnDefinitions.Add(new ColumnDefinition());
                }
                for (var index = 0; index < facts.Count; index++)
                {
                    int row = index / pairs, column = index % pairs * 2;
                    if (column == 0) grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
                    var name = Edu.Word(Lang.T(facts[index][0]), 15, 20, "EduMuted").At(column == 0 ? 0 : 24, row == 0 ? 0 : 8, 0, 0);
                    var value = Edu.Words(facts[index][1], 15, 20, "Ink").At(24, row == 0 ? 0 : 8, 0, 0);
                    Grid.SetRow(name, row); Grid.SetColumn(name, column);
                    Grid.SetRow(value, row); Grid.SetColumn(value, column + 1);
                    grid.Children.Add(name);
                    grid.Children.Add(value);
                }
                return new Border { Child = grid, Background = Skin.Of("Dark"), CornerRadius = new CornerRadius(6), Padding = new Thickness(14, 12, 14, 12) };
            }

            static List<UIElement> Totals(Order order, bool paid, decimal refunded)
            {
                var total = new List<UIElement> { Leader(Lang.T("Итого"), Exact(order.TotalAmount)) };
                total.AddRange(Format.Discounts(order).Select(line => (UIElement)Leader(line.Key, Exact(-line.Value))));
                if (order.ServiceChargeAmount > 0) total.Add(Leader(Lang.T("Обслуживание"), Exact(order.ServiceChargeAmount.Value)));
                if (order.DeliveryFee > 0) total.Add(Leader(Lang.T("Доставка"), Exact(order.DeliveryFee.Value)));
                total.AddRange((order.PackagingCharges ?? new PackagingCharge[0]).Select(line => (UIElement)Leader(Lang.T("Упаковка") + ": " + line.Name + " × " + Format.Number(line.Quantity, 3), Exact(line.Amount))));
                if ((order.RoundingAmount ?? 0) != 0) total.Add(Leader(Lang.T("Округление"), Exact(-order.RoundingAmount.Value)));
                total.AddRange((order.Taxes ?? new ReceiptTax[0]).Select(tax => (UIElement)Leader(Lang.T("В т. ч.") + " " + tax.Name + " (" + Format.Number(tax.Rate) + "%)", Exact(tax.Amount))));
                total.Add(Leader(Lang.T(paid ? "Оплачено" : "К оплате"), Exact(order.FinalAmount), true));
                if (refunded > 0) { total.Add(Leader(Lang.T("Возвращено"), Exact(refunded))); total.Add(Leader(Lang.T("Оплата после возврата"), Exact(order.FinalAmount - refunded))); }
                return total;
            }

            static FrameworkElement Dishes(Order order, bool paid)
            {
                Func<UIElement, UIElement, UIElement, UIElement, FrameworkElement> line = (name, count, price, sum) => Kit.Row(0, "46*", name, "18*", count, "18*", price, "18*", sum);
                Func<string, bool, TextBlock> head = (text, right) => Edu.Word(Lang.T(text), 15, 20, "Soft", 600).With(word => word.TextAlignment = right ? TextAlignment.Right : TextAlignment.Left).At(1, 1, 1, 8);
                Func<string, TextBlock> number = text => Edu.Word(text, 15, 20, "Ink").Figures().With(word => { word.TextAlignment = TextAlignment.Right; word.VerticalAlignment = VerticalAlignment.Center; }).At(1, 12, 1, 12);
                var parts = new List<UIElement> { line(head("Наименование", false), head("Кол-во", true), head("Цена", true), head("Итого", true)) };
                foreach (var item in order.Items.Where(item => !paid || !item.Inactive))
                {
                    parts.Add(new Border { Height = Kit.Edge(1).Top, Background = Skin.Of("EduBorder") });
                    parts.Add(line(Kit.Stack(0, Edu.Words(item.Title, 15, 20, "Ink"), item.Inactive ? Edu.Tiny(Lang.T(item.Status == "cancelled" ? "Отменено" : "Отказано")) : null, string.IsNullOrEmpty(item.Comment) ? null : Edu.Tiny(item.Comment),
                            string.IsNullOrEmpty(item.RejectReason) ? null : Edu.Tiny(item.RejectReason, "EduDanger"), item.RefundedQuantity > 0 ? Edu.Tiny(Lang.T("Возвращено") + " · " + item.RefundedQuantity + " / " + item.Quantity) : null).At(1, 12, 8, 12),
                        number(item.Quantity.ToString()), number(Exact(item.PriceSnapshot, false)), number(Exact(item.FinalPrice, false))));
                }
                return Kit.Stack(0, parts);
            }
        }
    }
}
