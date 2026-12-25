using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;

namespace EduPos.Till
{
    /// <summary>The home screen: every open order as a tile, or the tables of a hall (frontend/src/features/waiter/pos/PosBoard.tsx).</summary>
    sealed partial class Terminal
    {
        static readonly string[][] Sorts = { new[] { "time", "По времени" }, new[] { "table", "По столам" }, new[] { "waiter", "По официантам" } };
        static readonly string[][] Sections = { new[] { "all", "Все заказы" }, new[] { "dine_in", "В зале" }, new[] { "delivery", "Доставка" }, new[] { "pickup", "Самовывоз" } };

        /// <summary>The three screens of the bottom bar.</summary>
        enum Board { Orders, Tables, Archive }

        Board board;
        bool attentionOnly;
        bool boardTables { get { return board == Board.Tables; } }
        string waiterId, sort = "time", section = "all", hallId;
        readonly PagedGrid.Pager boardPager = new PagedGrid.Pager();

        // The search keeps one field for as long as it is open: the caret and the keyboard stay where they are.
        TextBox boardSearch;
        FrameworkElement boardKeys;

        static string TypeOf(Order order) { return order.Source == "delivery" ? "delivery" : order.Source == "pickup" ? "pickup" : "dine_in"; }
        static string TypeLabel(string type) { return Lang.T(Sections.First(known => known[0] == type)[1]); }
        static string PlaceNumber(Order order) { return Orders.Away(order) || order.Table == null ? Format.OrderNumber(order.OrderNumber) : string.IsNullOrEmpty(order.Table.Name) ? Format.Number(order.Table.Number) : order.Table.Name; }

        /// <summary>Whose the order is: its waiter, else where it came from.</summary>
        static string Owner(Order order) { return order.Waiter != null ? order.Waiter.Name : order.OrderSourceNameSnapshot ?? Lang.T(order.Source == "qr" ? "QR-заказ" : "Онлайн-заказ"); }

        string BoardQuery { get { return boardSearch == null ? "" : boardSearch.Text.Trim().ToLowerInvariant(); } }

        bool BoardKey(Key key)
        {
            if (key == Key.Escape && boardSearch != null) { CloseBoardSearch(); return true; }
            return false;
        }

        void OpenBoardSearch()
        {
            boardSearch = Kit.Search("", text => shell.Invalidate());
            boardSearch.MaxLength = 60;
            boardSearch.Tag = "own";
            boardSearch.Loaded += (sender, e) => boardSearch?.Focus();
            var field = boardSearch;
            boardKeys = Keyboard.For(() => field, true);
            shell.Invalidate();
        }

        void CloseBoardSearch() { boardSearch = null; boardKeys = null; shell.Invalidate(); }

        void ShowBoard(Board next) { shell.Fold(); board = next; shell.Invalidate(); }

        /// <summary>The bottom bar of the main screens: the functions, the screens and the lock.</summary>
        Flex Bar()
        {
            Func<Board, string, Border, Tile> screen = (which, label, badge) => new Tile(badge == null ? (object)Lang.T(label) : Kit.Side(8, Kit.Text(Lang.T(label), 0).With(text => text.VerticalAlignment = VerticalAlignment.Center), badge), () => ShowBoard(which), board == which ? Look.Accent : Look.Plain).Named(Lang.T(label));
            return Kit.Row(Skin.Gap, 116, new Tile(Kit.Icon("bars"), Functions).Named(Lang.T("Функции")).Hint(Lang.T("Функции")),
                "*", Kit.Joined("*", screen(Board.Orders, "Заказы", null), "*", screen(Board.Tables, "Столы", null), "*", screen(Board.Archive, "Архив чеков", CountBadge(RefundRequests, Lang.T("Заявки на возврат") + ": " + RefundRequests))),
                116, new Tile(Kit.Icon("lock"), Lock).Named(Lang.T("Заблокировать кассу")).Hint(Lang.T("Заблокировать кассу")).Off(shell.Doing("lock")));
        }

        FrameworkElement BuildBoard(bool gate)
        {
            var query = BoardQuery;
            var hall = store.Halls.FirstOrDefault(known => known.Id == hallId) ?? store.HallOf(SelectedTable) ?? store.Halls.FirstOrDefault();
            var waiters = store.Orders.Where(order => order.Waiter != null).GroupBy(order => order.Waiter.Id).Select(same => same.First().Waiter).OrderBy(waiter => waiter.Name, StringComparer.CurrentCultureIgnoreCase).ToList();
            var waiter = waiters.FirstOrDefault(known => known.Id == waiterId);
            var quick = Rights.CreatesDelivery ? (Action)StartDelivery : null;

            var top = boardSearch != null ? SearchRow(boardSearch, boardTables ? "Номер или название стола" : "Стол, номер заказа или официант", CloseBoardSearch)
                : Kit.Row(Skin.Gap,
                    "2*", boardTables
                        ? Stepper(hall == null ? Lang.T("Залы") : hall.Name, "зал", store.Halls.Length > 1, step => StepHall(hall, step))
                        : Stepper(waiter == null ? Lang.T("Все официанты") : waiter.Name, "официант", waiters.Count > 0, step => StepWaiter(waiters, waiter, step)),
                    "*", !boardTables ? new Tile(Lang.T(Sorts.First(known => known[0] == sort)[1]), () => { sort = Sorts[(Array.FindIndex(Sorts, known => known[0] == sort) + 1) % Sorts.Length][0]; shell.Invalidate(); }).Hint(Lang.T("Сортировка"))
                        : quick != null ? new Tile(Kit.IconText("plus", Lang.T("Быстрый чек"), 20), quick).Off(!store.CanWork) : (FrameworkElement)Kit.Box(null),
                    116, Bell(attentionOnly && !boardTables, () => { attentionOnly = boardTables || !attentionOnly; ShowBoard(Board.Orders); }),
                    116, new Tile(Kit.Icon("search"), OpenBoardSearch).Named(Lang.T("Поиск")));

            FrameworkElement sections = null;
            if (!boardTables && boardSearch == null && !gate)
            {
                var handover = store.CanWork && store.Orders.Any(Orders.AwaitsCourier) ? new Tile(Lang.T("Выдать по коду"), Handover).With(tile => { tile.MinHeight = 44; tile.Dress(Look.Dark); }) : null;
                sections = Kit.Row(Skin.Gap, "*", Kit.Joined(Sections.SelectMany(known =>
                {
                    var count = known[0] == "all" ? store.Orders.Length : store.Orders.Count(order => TypeOf(order) == known[0]);
                    var label = Kit.Side(8, Kit.Text(Lang.T(known[1]), 0), Kit.Text(count.ToString(), 14, section == known[0] ? "WhiteTime" : "Muted").With(text => text.FontWeight = FontWeights.Normal));
                    return new object[] { "*", new Tile(label, () => { section = known[0]; shell.Invalidate(); }, section == known[0] ? Look.Accent : Look.Dark).Named(Lang.T(known[1]) + " " + count).With(tile => tile.MinHeight = 44) };
                }).ToArray()), "Auto", handover);
            }

            FrameworkElement body;
            var plan = hall != null && (hall.UseFloorPlan ?? (store.Cafe != null && store.Cafe.UseFloorPlan)) && query == "" && boardTables;
            if (gate) body = BuildShiftGate();
            else if (plan && hall.Tables != null && hall.Tables.Length > 0) body = new HallMap(this, hall);
            else
            {
                var cells = boardTables ? TableCells(hall, query) : OrderCells(waiter, query, quick);
                var key = boardTables + ":" + (hall == null ? "" : hall.Id) + ":" + section + ":" + (waiter == null ? "" : waiter.Id) + ":" + sort + ":" + attentionOnly + ":" + query;
                body = cells.Count > 0 ? (FrameworkElement)new PagedGrid(cells, 5, boardTables ? 104 : 180, boardPager.For(key), true, true, boardTables)
                    : Kit.Empty(Lang.T(!boardTables ? "Активных заказов нет" : query != "" ? "Ничего не найдено" : "В этом зале пока нет столов"));
            }

            var bottom = boardSearch != null ? Kit.Reuse(boardKeys) : (FrameworkElement)Bar();
            return Kit.Column(Skin.Gap, "Auto", top, "Auto", sections, "Auto", gate ? null : CashNotice(), "*", body, "Auto", bottom);
        }

        internal static FrameworkElement SearchRow(TextBox field, string hint, Action close)
        {
            // The hint is laid over the field once: the field itself moves from drawing to drawing.
            var holder = field.Parent as Grid ?? Kit.Hinted(field, Lang.T(hint));
            return Kit.Row(Skin.Gap, "*", Kit.Reuse(holder), 116, new Tile(Lang.T("Очистить"), () => { field.Text = ""; field.Focus(); }), 116, new Tile(Kit.Icon("close"), close).Named(Lang.T("Закрыть поиск")));
        }

        static Flex Stepper(string text, bool enabled, Action<int> step) { return Stepper(text, "зал", enabled, step); }

        static Flex Stepper(string text, string what, bool enabled, Action<int> step)
        {
            return Kit.Joined(116, new Tile(Kit.Icon("left"), () => step(-1)).Named(Lang.T(what == "зал" ? "Предыдущий зал" : "Предыдущий официант")).Off(!enabled), "*", Kit.Label(text), 116, new Tile(Kit.Icon("right"), () => step(1)).Named(Lang.T(what == "зал" ? "Следующий зал" : "Следующий официант")).Off(!enabled));
        }

        Tile Bell(bool on, Action click) { return new Tile(Kit.IconText("bell", AttentionCount.ToString()), click, on ? Look.Accent : Look.Plain).Named(Lang.T("Требуют внимания") + ": " + AttentionCount); }

        void StepWaiter(List<Named> waiters, Named now, int step)
        {
            var ids = new string[] { null }.Concat(waiters.Select(known => known.Id)).ToList();
            waiterId = ids[(ids.IndexOf(now == null ? null : now.Id) + step + ids.Count) % ids.Count];
            shell.Invalidate();
        }

        void StepHall(Hall now, int step)
        {
            var at = Array.FindIndex(store.Halls, known => now != null && known.Id == now.Id);
            hallId = store.Halls[(at + step + store.Halls.Length) % store.Halls.Length].Id;
            shell.Invalidate();
        }

        FrameworkElement CashNotice()
        {
            var cash = store.Cash;
            if (cash == null || !cash.Enabled) return null;
            if (cash.Current == null) return Kit.Notice(Lang.T("Кассовая смена не открыта"), Rights.CashShifts ? Lang.T("Открыть кассовую смену") : null, () => CashShiftForm(true));
            var foreign = store.ForeignShift(app.State.PinUserId);
            return foreign == null ? null : Kit.Notice(Lang.T("Открыта кассовая смена другого кассира") + (foreign.OpenedByName == null ? "" : ": " + foreign.OpenedByName), Lang.T("Закрыть кассовую смену"), () => CashShiftForm(false));
        }

        // ---- the tiles ----

        List<Func<double, double, Tile>> OrderCells(Named waiter, string query, Action quick)
        {
            var cells = new List<Func<double, double, Tile>>();
            if (query == "")
            {
                if (section == "all" || section == "dine_in") cells.Add((w, h) => NewTile("Новый заказ", () => ShowBoard(Board.Tables)));
                if (quick != null && section != "dine_in") cells.Add((w, h) => NewTile("Быстрый чек", quick));
            }
            var shown = store.Orders.Where(order => (section == "all" || TypeOf(order) == section) && (waiter == null || (order.Waiter != null && order.Waiter.Id == waiter.Id))
                && (!attentionOnly || NeedsAttention(order) || UnclaimedQr(order))
                && (query == "" || new[] { PlaceNumber(order), Format.OrderNumber(order.OrderNumber), order.Waiter == null ? "" : order.Waiter.Name, order.Table == null || order.Table.Hall == null ? "" : order.Table.Hall.Name }
                    .Any(text => text != null && text.ToLowerInvariant().Contains(query))));
            Func<Order, decimal> number = order => order.Table == null ? 0 : order.Table.Number;
            shown = sort == "table" ? shown.OrderBy(TypeOf, StringComparer.Ordinal).ThenBy(number)
                : sort == "waiter" ? shown.OrderBy(order => order.Waiter == null ? "" : order.Waiter.Name, StringComparer.CurrentCultureIgnoreCase).ThenBy(number)
                : shown.OrderByDescending(NeedsAttention).ThenByDescending(order => Format.Time(order.CreatedAt));
            cells.AddRange(shown.Select(order => (Func<double, double, Tile>)((w, h) => OrderTile(order, false, w, h))));
            var last = store.LastClosed;
            if (last != null && last.Items != null && query == "" && !attentionOnly && (section == "all" || TypeOf(last) == section) && (waiter == null || (last.Waiter != null && last.Waiter.Id == waiter.Id)))
                cells.Add((w, h) => OrderTile(last, true, w, h));
            return cells;
        }

        Tile NewTile(string label, Action click)
        {
            return new Tile(Kit.Stack(6, Kit.Icon("plus", 30), Kit.Text(Lang.T(label), 0).Centered()), click, Look.Green).Named(Lang.T(label)).Off(!store.CanWork);
        }

        Tile OrderTile(Order order, bool last, double width, double height)
        {
            var type = TypeOf(order);
            var qr = UnclaimedQr(order);
            var marks = new List<UIElement>();
            if (qr) marks.Add(Kit.Text("QR · " + Lang.T("Взять"), Clamp(12, Math.Min(7 * (width - 24), 7.5 * (height - 20)) / 100, 16), null, true));
            if (order.Status == "waiting_payment" || last) marks.Add(Mark(Kit.Icon("receipt"), last ? "Последний закрытый заказ" : "Ждёт оплаты"));
            if (!last && NeedsAttention(order)) marks.Add(Alert(order.RequiresWaiterDecision ? "Кухня отказала в блюде: решите, убрать его или заменить" : order.Status == "ready" ? "Заказ готов: отнесите гостям" : "Кухня отказала в заказе"));
            if (app.Offline.Keeps(order.Id)) marks.Add(Mark(Kit.Icon("unsent"), "Ещё не отправлен на сервер"));
            if (!string.IsNullOrEmpty(order.Comment)) marks.Add(Mark(Kit.Icon("pencil"), Lang.T("Комментарий") + ": " + order.Comment));
            var hall = type == "dine_in" ? order.Table == null || order.Table.Hall == null ? null : order.Table.Hall.Name : TypeLabel(type);
            var tone = order.RequiresWaiterDecision ? Tone.Red : qr ? Tone.Green : Status.OrderTone(order.Status);
            var tile = new Tile(Card(PlaceNumber(order), Status.Order(order.Status), string.Join(" · ", new[] { Owner(order), hall }.Where(text => !string.IsNullOrEmpty(text))), marks,
                Format.HourMinute(order.CreatedAt), Format.Money(order.FinalAmount), width, height, last || tone == Tone.None, last), () => { if (last) OpenClosed(order); else if (qr) Claim(order); else OpenOrder(order); });
            Paint(tile, last ? Tone.None : tone, last);
            return tile.With(CardShape).Named(Format.OrderNumber(order.OrderNumber) + ", " + Format.Place(order) + ", " + Status.Order(order.Status));
        }

        static void CardShape(Tile tile)
        {
            tile.HorizontalContentAlignment = HorizontalAlignment.Stretch;
            tile.VerticalContentAlignment = VerticalAlignment.Stretch;
            tile.Padding = new Thickness(12, 10, 12, 10);
        }

        static void Paint(Tile tile, Tone tone, bool dim)
        {
            if (dim) tile.Fill(Skin.Of("Dim"), Skin.Of("DimInk"));
            else if (tone != Tone.None) tile.Fill(Skin.Of(tone));
        }

        static FrameworkElement Mark(FrameworkElement icon, string hint) { return new Border { Child = icon, Background = Brushes.Transparent, MinWidth = 24, MinHeight = 24, ToolTip = Kit.Tip(Lang.T(hint)), Cursor = Cursors.Help }; }

        static FrameworkElement Alert(string hint)
        {
            return new Border { Width = 18, Height = 18, CornerRadius = new CornerRadius(9), Background = Skin.Of("White"), Margin = new Thickness(3), ToolTip = Kit.Tip(Lang.T(hint)), Cursor = Cursors.Help, SnapsToDevicePixels = false,
                Child = Kit.Text("!", 13, "Alert", true).Lead(1).With(text => text.HorizontalAlignment = HorizontalAlignment.Center) };
        }

        static double Clamp(double low, double value, double high) { return Math.Max(low, Math.Min(high, value)); }

        /// <summary>
        /// The inside of an order or a table tile: the number and the status large, whose it is and where in one line, the
        /// time and the sum under a rule. The type follows the tile, so a narrow one stays whole and a wide one is filled.
        /// </summary>
        static FrameworkElement Card(string number, string status, string meta, List<UIElement> marks, string time, string sum, double tileWidth, double tileHeight, bool plain, bool dim = false)
        {
            double w = (tileWidth - 24) / 100, h = (tileHeight - 20) / 100, rule = Clamp(3, 3 * h, 8);
            var foot = time == null && sum == null ? null : Kit.Column(0, Kit.Edge(1).Top, new Border { Background = Skin.Of(plain ? "Hairline" : "WhiteLine"), SnapsToDevicePixels = true }, rule, new FrameworkElement(),
                "Auto", Kit.Row(8, "*", Kit.Text(time ?? "", Clamp(12, Math.Min(7.5 * w, 8 * h), 18), dim ? "DimMeta" : plain ? "Meta" : "WhiteTime").With(Kit.Medium),
                    "Auto", Kit.Text(sum ?? "", Clamp(14, Math.Min(9.5 * w, 10 * h), 26), null, true)).Baseline());
            if (foot != null) foot.Margin = new Thickness(0, rule, 0, 0);
            return Kit.Column(0,
                "Auto", Kit.Row(8, "*", Kit.Text(number, Clamp(22, Math.Min(18 * w, 22 * h), 64), null, true).Lead(1.05), "Auto", Kit.Side(6, marks.ToArray()).With(flags => flags.VerticalAlignment = VerticalAlignment.Center)).With(top => top.MinHeight = 18),
                "Auto", Kit.Text(status, Clamp(15, Math.Min(11 * w, 13 * h), 32), null, true).Lead(1.15).Lines(2).With(block => { block.VerticalAlignment = VerticalAlignment.Top; block.Margin = new Thickness(0, Clamp(2, 2 * h, 8), 0, 0); }),
                "*", Kit.Text(meta, Clamp(13, Math.Min(8.5 * w, 9.5 * h), 22), dim ? "DimMeta" : plain ? "Soft" : "WhiteSoft").With(block => { block.VerticalAlignment = VerticalAlignment.Bottom; block.FontWeight = FontWeights.Medium; }),
                "Auto", foot);
        }

        List<Func<double, double, Tile>> TableCells(Hall hall, string query)
        {
            return (hall == null || hall.Tables == null ? new Table[0] : hall.Tables)
                .Where(table => query == "" || (table.Name ?? "").ToLowerInvariant().Contains(query) || Format.Plain(table.Number).Contains(query))
                .Select(table => (Func<double, double, Tile>)((w, h) => TableTile(table, w, h))).ToList();
        }

        Tile TableTile(Table table, double width, double height)
        {
            var status = TableStatus(table, TableViewer);
            var foreign = Foreign(table, TableViewer);
            // Someone else's table shows only that it is taken: no order, no sum, no time.
            var order = foreign ? null : store.AtTable(table.Id);
            var marks = new List<UIElement>();
            if (status == "waiting_payment" && !foreign) marks.Add(Mark(Kit.Icon("receipt"), "Ждёт оплаты"));
            if (status == "ready" && !foreign) marks.Add(Alert("Заказ готов: отнесите гостям"));
            if (order != null && app.Offline.Keeps(order.Id)) marks.Add(Mark(Kit.Icon("unsent"), "Ещё не отправлен на сервер"));
            if (order != null && !string.IsNullOrEmpty(order.Comment)) marks.Add(Mark(Kit.Icon("pencil"), Lang.T("Комментарий") + ": " + order.Comment));
            var meta = table.OccupiedBy != null ? table.OccupiedBy.Name + (order == null ? "" : " · " + Lang.T("Заказ") + " " + Format.OrderNumber(order.OrderNumber)) : table.Seats + " " + Lang.T("мест");
            var tone = Status.TableTone(status);
            var tile = new Tile(Card(string.IsNullOrEmpty(table.Name) ? Format.Number(table.Number) : table.Name, Status.Table(status), meta, marks, order == null ? null : Format.HourMinute(order.CreatedAt),
                order == null ? null : Format.Money(order.FinalAmount), width, height, tone == Tone.None), () => SelectTable(table.Id), status == "free" ? Look.Dark : Look.Plain);
            Paint(tile, tone, false);
            if (table.Id == cart.TableId) Selected(tile, tone != Tone.None);
            return tile.With(CardShape).Named(Format.Table(table) + ", " + Status.Table(status));
        }

        static void Selected(Tile tile, bool coloured) { tile.Ring(coloured ? "White" : "Accent"); }

        // ---- the hall as it is drawn in the office ----

        /// <summary>
        /// The till's own landscape plan of a hall, or the phone's one stretched over the screen (frontend/src/components/FloorPlan.tsx).
        /// </summary>
        sealed class HallMap : Border
        {
            readonly Terminal till;
            readonly Hall hall;
            readonly Action<string> pick;
            readonly Canvas canvas = new Canvas();
            Size drawn;

            /// <param name="pick">In a window: the phone's plan with its square cells, as wide as the window; null — the board.</param>
            public HallMap(Terminal till, Hall hall, Action<string> pick = null)
            {
                this.till = till;
                this.hall = hall;
                this.pick = pick;
                if (pick == null)
                {
                    Background = Skin.Of("Panel");
                    CornerRadius = new CornerRadius(Skin.Radius);
                    Padding = new Thickness(12, 10, 12, 10);
                }
                else
                {
                    double columns, rows;
                    Layout(hall, true, out columns, out rows);
                    canvas.SizeChanged += (sender, e) => canvas.Height = canvas.ActualWidth * rows / columns;
                }
                Child = new Border { Child = canvas, Background = Skin.Of("EduBack"), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(14) };
                ClipToBounds = true;
                canvas.SizeChanged += (sender, e) => { if (e.NewSize != drawn) Draw(e.NewSize); };
            }

            internal static List<PlanTable> Layout(Hall hall, bool phone, out double columns, out double rows)
            {
                var saved = hall.FloorPlan ?? new PlanTable[0];
                var placed = new Dictionary<string, PlanTable>();
                foreach (var table in hall.Tables)
                {
                    var known = saved.FirstOrDefault(item => item.TableId == table.Id);
                    if (known != null) placed[table.Id] = known;
                }
                var slot = 0;
                foreach (var table in hall.Tables.Where(table => !placed.ContainsKey(table.Id)))
                {
                    // A table nobody has placed takes the first free square.
                    double x, y;
                    do { x = 1 + slot % 4 * 6; y = 1 + slot / 4 * 6; slot++; }
                    while (placed.Values.Any(other => x < other.X + other.Width && x + 4 > other.X && y < other.Y + other.Height && y + 4 > other.Y));
                    placed[table.Id] = new PlanTable { TableId = table.Id, X = x, Y = y, Width = 4, Height = 4, Shape = "rectangle" };
                }
                var tables = hall.Tables.Select(table => placed[table.Id]).ToList();
                var phoneRows = Math.Max(6, tables.Max(table => table.Y + table.Height + 1));
                columns = 24;
                rows = phoneRows;
                if (phone || !saved.Any(table => table.Wide != null)) return tables;
                columns = 48;
                rows = 27;
                return tables.Select(table =>
                {
                    if (table.Wide != null) return new PlanTable { TableId = table.TableId, Shape = table.Shape, Label = table.Label, X = table.Wide.X, Y = table.Wide.Y, Width = table.Wide.Width, Height = table.Wide.Height };
                    double width = Clamp(3, Math.Round(table.Width * 2), 48), height = Clamp(3, Math.Round(table.Height * 27 / phoneRows), 27);
                    return new PlanTable { TableId = table.TableId, Shape = table.Shape, Label = table.Label, Width = width, Height = height, X = Math.Min(48 - width, Math.Round(table.X * 2)), Y = Math.Min(27 - height, Math.Round(table.Y * 27 / phoneRows)) };
                }).ToList();
            }

            /// <summary>How much a table grows before it touches its neighbours or the edge: at most by a sixth.</summary>
            static double Grown(PlanTable table, List<PlanTable> tables, double columns, double rows)
            {
                double x = table.X + table.Width / 2, y = table.Y + table.Height / 2;
                var scale = Math.Min(1.16, Math.Min(2 * Math.Min(x, columns - x) / table.Width, 2 * Math.Min(y, rows - y) / table.Height));
                foreach (var other in tables.Where(other => other != table))
                    scale = Math.Min(scale, Math.Max(2 * Math.Abs(x - other.X - other.Width / 2) / (table.Width + other.Width), 2 * Math.Abs(y - other.Y - other.Height / 2) / (table.Height + other.Height)));
                return Math.Max(1, scale);
            }

            void Draw(Size size)
            {
                drawn = size;
                if (size.Width <= 0 || size.Height <= 0) return;
                // The web leaves half a pixel free here.
                if (pick == null) size.Height -= .5;
                canvas.Children.Clear();
                double columns, rows;
                var phone = pick != null;
                var places = Layout(hall, phone, out columns, out rows);
                foreach (var place in places)
                {
                    var table = hall.Tables.First(known => known.Id == place.TableId);
                    double grown = Grown(place, places, columns, rows), width = size.Width * place.Width / columns, height = size.Height * place.Height / rows, share = place.Height / rows;
                    var status = TableStatus(table, till.TableViewer);
                    var tone = Status.TableTone(status);
                    var chosen = table.Id == till.cart.TableId;
                    var name = !string.IsNullOrWhiteSpace(place.Label) ? place.Label.Trim() : !string.IsNullOrEmpty(table.Name) ? table.Name : Format.Number(table.Number);
                    var note = table.OccupiedBy == null ? null : Kit.Text(table.OccupiedBy.Name, phone ? 10 : Clamp(10, Math.Min(1.2 * size.Width / 100, share * .18 * size.Height), 16)).Lead(phone ? 1.4 : 1.2).Centered().With(text => { text.Opacity = .8; text.FontWeight = FontWeights.Normal; });
                    var inside = new Grid();
                    inside.Children.Add(Kit.Stack(2, Kit.Text(name, phone ? Clamp(15, size.Width / 20, 30) : Clamp(15, Math.Min(3 * size.Width / 100, share * .42 * size.Height), 40), null, true).Lead(phone ? 1.4 : 1.15).Centered(), note).With(texts => { texts.VerticalAlignment = VerticalAlignment.Center; texts.Margin = phone ? new Thickness(5, 1, 5, 1) : new Thickness(7, 1, 7, 1); }));
                    var round = place.Shape == "round" || place.Shape == "circle";
                    // On the board the table itself has the colour, in a window a dot has it.
                    if ((tone == Tone.None || phone) && !chosen)
                        inside.Children.Add(Kit.Dot(StageDot(status), phone ? 8 : Clamp(8, size.Width / 100, 14)).With(dot =>
                        {
                            dot.HorizontalAlignment = HorizontalAlignment.Right;
                            dot.VerticalAlignment = VerticalAlignment.Top;
                            // Measured from the inner edge of the border.
                            double high = (height - 1.6) * .15, wide = (width - 1.6) * .15;
                            dot.Margin = new Thickness(0, .8 + (round || phone ? high : Math.Min(high, 14)), .8 + (round || phone ? wide : Math.Min(wide, 14)), 0);
                        }));
                    var tile = new Tile(inside, () => { if (phone) pick(table.Id); else till.SelectTable(table.Id); }, Look.Plain) { MinHeight = 0, Width = width, Height = height, Padding = new Thickness(0), HorizontalContentAlignment = HorizontalAlignment.Stretch, VerticalContentAlignment = VerticalAlignment.Stretch };
                    if (chosen) tile.Fill(Skin.Of("EduPrimary")).Ring("EduLink", 1);
                    else if (tone != Tone.None && !phone) tile.Fill(Skin.Of(tone));
                    else tile.Fill(Skin.Of("EduCard"), Skin.Of(phone && Foreign(table, till.TableViewer) ? "EduDanger" : "EduText"), false).Edges("EduBorder", "EduLink");
                    tile.Corners = new CornerRadius(round ? Math.Min(width, height) / 2 : 10);
                    tile.RenderTransformOrigin = new Point(.5, .5);
                    tile.RenderTransform = new ScaleTransform(grown, grown);
                    // Enlarged letters have no coloured edges.
                    if (grown > 1) TextOptions.SetTextRenderingMode(tile, TextRenderingMode.Grayscale);
                    Canvas.SetLeft(tile, size.Width * place.X / columns);
                    Canvas.SetTop(tile, size.Height * place.Y / rows);
                    canvas.Children.Add(tile.Named(Format.Table(table) + ", " + Status.Table(status)));
                }
            }
        }
    }
}
