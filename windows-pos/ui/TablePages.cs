using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;

namespace EduPos.Till
{
    /// <summary>
    /// Moving a table, passing it to another waiter, moving dishes to another table: each on a screen of its own, made like
    /// the board (frontend/src/features/waiter/pos/PosTableScreens.tsx and PosMoveItems.tsx).
    /// </summary>
    sealed partial class Terminal
    {
        /// <summary>«Назад» and what it is about above, a line of advice or the refusal, the choice, «Отмена» and the action below.</summary>
        abstract class ActionPage : IPage
        {
            protected readonly Terminal till;
            readonly string title, action;
            readonly List<string> facts;
            protected bool busy;
            protected string problem;

            protected ActionPage(Terminal till, string title, IEnumerable<string> facts, string action)
            {
                this.till = till;
                this.title = title;
                this.action = action;
                this.facts = facts.ToList();
            }

            protected abstract string Hint { get; }
            protected abstract bool Ready { get; }
            protected abstract FrameworkElement Content();
            protected abstract Task Act();

            public FrameworkElement Build()
            {
                var info = Kit.Info(Kit.Text(title, 15).With(Kit.Medium), Kit.Row(14, facts.SelectMany(fact => new object[] { "Auto", Kit.Text(fact, 14, "Muted") }).ToArray()));
                var note = Kit.Notice(Lang.T(problem ?? Hint));
                if (problem == null) { note.Background = Skin.Of("Tile"); note.Child = Kit.Wrap(Hint, 14, "Muted").With(text => text.VerticalAlignment = VerticalAlignment.Center); }
                var act = busy ? new Tile(Kit.Spinner(), null, Look.Green).Named(Lang.T(action)) : new Tile(Lang.T(action), Run, Look.Green);
                return Kit.Column(Skin.Gap, "Auto", Kit.Row(Skin.Gap, 116, new Tile(Lang.T("Назад"), till.ClosePage).Off(busy), "*", info), "Auto", note, "*", Content(),
                    "Auto", Kit.Row(Skin.Gap, "*", new Tile(Lang.T("Отмена"), till.ClosePage, Look.Red).Off(busy), "*", act.Off(busy || !Ready)));
            }

            public bool Press(Key key)
            {
                if (key == Key.Escape && !busy) { till.ClosePage(); return true; }
                if (key == Key.Enter && !busy && Ready) { Run(); return true; }
                return false;
            }

            protected void Changed() { problem = null; till.shell.Invalidate(); }

            async void Run()
            {
                if (busy) return;
                busy = true;
                Changed();
                try { await Act(); }
                catch (ServerException error) { problem = error.Message; }
                catch (Exception error) { EduPos.Print.Log.Error(title, error); problem = "Произошла ошибка. Попробуйте ещё раз."; }
                busy = false;
                till.shell.Invalidate();
            }
        }

        /// <summary>The tables of a hall as tiles; arrows turn the halls.</summary>
        sealed class TablePicker
        {
            readonly Terminal till;
            readonly string excluded, viewer;
            readonly int columns;
            readonly Func<Table, bool> unavailable;
            readonly Action<Table> pick;
            readonly PagedGrid.Pager pager = new PagedGrid.Pager();
            string hallId;

            /// <param name="viewer">Whose tables are open to choose; null — everyone's.</param>
            public TablePicker(Terminal till, string excluded, string viewer, int columns, Func<Table, bool> unavailable, Action<Table> pick)
            {
                this.till = till;
                this.excluded = excluded;
                this.viewer = viewer;
                this.columns = columns;
                this.unavailable = unavailable;
                this.pick = pick;
                var from = till.store.Halls.FirstOrDefault(hall => (hall.Tables ?? new Table[0]).Any(table => table.Id == excluded));
                hallId = from == null ? null : from.Id;
            }

            public FrameworkElement Build(string chosen, bool busy)
            {
                Func<Hall, List<Table>> others = known => (known.Tables ?? new Table[0]).Where(table => table.Id != excluded).ToList();
                var halls = till.store.Halls.Where(known => others(known).Count > 0).ToList();
                if (halls.Count == 0) return Kit.Column(Skin.Gap, "Auto", Stepper(Lang.T("Залы"), false, step => { }), "*", Kit.Empty(Lang.T("Нет доступных столов для переноса")));
                var at = Math.Max(0, halls.FindIndex(known => known.Id == hallId));
                var cells = others(halls[at]).Select(table => (Func<double, double, Tile>)((w, h) => TileOf(table, chosen, busy, w, h))).ToList();
                return Kit.Column(Skin.Gap, "Auto", Stepper(halls[at].Name, halls.Count > 1, step => { hallId = halls[(at + step + halls.Count) % halls.Count].Id; till.shell.Invalidate(); }),
                    "*", new PagedGrid(cells, columns, 96, pager.For(halls[at].Id), false, true, true));
            }

            Tile TileOf(Table table, string chosen, bool busy, double width, double height)
            {
                var foreign = Foreign(table, viewer);
                var status = TableStatus(table, viewer);
                var order = foreign ? null : till.store.AtTable(table.Id);
                var tone = Status.TableTone(status);
                var on = table.Id == chosen;
                var white = tone != Tone.None || on;
                var tile = ChoiceTile(Kit.Row(8, "*", Kit.Text(string.IsNullOrEmpty(table.Name) ? Format.Number(table.Number) : table.Name, 26 * pager.Scale).Lead(1.1).With(Kit.Medium),
                    "Auto", order == null ? null : Kit.Text(Format.Money(order.FinalAmount), 14 * Math.Min(pager.Scale, 1.8)).With(Kit.Medium)).Baseline(),
                    white, pager.Scale, () => pick(table), on ? Look.Accent : status == "free" ? Look.Dark : Look.Plain,
                    table.OccupiedBy != null ? table.OccupiedBy.Name : Lang.T("Свободен"), Status.Table(status) + " • " + table.Seats + " " + Lang.T("мест"));
                Paint(tile, tone, false);
                if (on) tile.Ring(tone == Tone.None ? "Accent" : "White");
                return tile.Named(Format.Table(table) + ", " + Status.Table(status)).Off(busy || foreign || unavailable(table)).With(Pale);
            }
        }

        // ---- «Выбор стола» ----

        /// <summary>The dot of a table: at what stage it is.</summary>
        static string StageDot(string status)
        {
            return status == "free" ? "EduSuccess" : status == "occupied" ? "EduDanger" : status == "ready" ? "EduPrimary" : status == "served" ? "DotPurple" : status == "waiting_payment" ? "DotPink" : status == "paid" ? "EduLight" : "DotOrange";
        }

        /// <summary>
        /// The table a draft without a table goes to: every hall in rows, or its plan where one is drawn
        /// (frontend/src/features/waiter/TableActions.tsx and TablesGrid.tsx).
        /// </summary>
        void PickTable()
        {
            Func<Hall, bool> drawn = hall => hall.UseFloorPlan ?? (store.Cafe != null && store.Cafe.UseFloorPlan);
            var map = store.Halls.Any(drawn);
            var dialog = new Dialog(shell, Lang.T("Выбор стола")) { Width = map ? Dialog.Double : Dialog.Usual };
            Action<string> pick = id => { if (ReturnDraftTo(id)) dialog.Close(); };
            var viewer = store.User.Role == "WAITER" ? store.User.Id : null;
            Func<Table, string> name = table => string.IsNullOrEmpty(table.Name) ? Format.Number(table.Number) : table.Name;
            string hallId = null;
            // What the web till has measured last: the squares of the next hall start from it.
            double inner = Dialog.Double - 33.6, seen = 420;

            Func<Table, UIElement> small = table =>
            {
                var inside = new Grid();
                inside.Children.Add(Kit.Text(name(table), 15).Lead(1.4).Centered().At(4, 0, 4, 0));
                inside.Children.Add(Kit.Dot(StageDot(TableStatus(table, viewer)), 10).With(dot => { dot.HorizontalAlignment = HorizontalAlignment.Right; dot.VerticalAlignment = VerticalAlignment.Top; dot.Margin = new Thickness(0, 8.8, 8, 0); }));
                return new Tile(inside, () => pick(table.Id), Look.Bare) { Height = 60, Padding = new Thickness(0), HorizontalContentAlignment = HorizontalAlignment.Stretch, VerticalContentAlignment = VerticalAlignment.Stretch, Corners = new CornerRadius(12) }
                    .Fill(Skin.Of("EduCard"), Skin.Of("EduText"), false).Edges("EduBorder", "EduPrimaryLine").Named(Format.Table(table) + ", " + Status.Table(TableStatus(table, viewer))).Hint(Format.Table(table));
            };
            Func<Hall, UIElement> rows = hall => Kit.Stack(6, Edu.Word(hall.Name, 12, 16, "EduMuted", 500), Tiles(hall.Tables.Select(small), 5, 8));

            Func<Hall, UIElement> squares = hall =>
            {
                int columns;
                var side = SquareSide(hall.Tables.Length, inner, ref seen, out columns);
                var big = side >= 150;
                var grid = Tiles(hall.Tables.Select(table =>
                {
                    var foreign = Foreign(table, TableViewer);
                    var inside = new Grid();
                    inside.Children.Add(Kit.Stack(2, string.IsNullOrEmpty(table.Name) ? Kit.Text(Format.Number(table.Number), Math.Max(18, Math.Min(54, Math.Round(side / 5)))).Lead(1.4).Centered() : Kit.Wrap(table.Name, 16).Lead(1.25).Centered().At(8, 0, 8, 0),
                        table.OccupiedBy == null ? null : Kit.Text(table.OccupiedBy.Name, 10).Lead(1.25).Centered().At(6, 0, 6, 0).With(text => { text.FontWeight = FontWeights.Normal; text.Opacity = .8; })).With(texts => texts.VerticalAlignment = VerticalAlignment.Center));
                    inside.Children.Add(Kit.Dot(StageDot(TableStatus(table, TableViewer)), big ? 16 : 10).With(dot => { dot.HorizontalAlignment = HorizontalAlignment.Right; dot.VerticalAlignment = VerticalAlignment.Top; dot.Margin = new Thickness(0, big ? 16 : 8, big ? 16 : 8, 0); }));
                    return (UIElement)new Tile(inside, () => pick(table.Id), Look.Bare) { Height = side, Padding = new Thickness(0), HorizontalContentAlignment = HorizontalAlignment.Stretch, VerticalContentAlignment = VerticalAlignment.Stretch, Corners = new CornerRadius(18) }
                        .Fill(Skin.Of(foreign ? "EduFaintRed" : "EduCard"), Skin.Of(foreign ? "EduDanger" : "EduText"), false).Edges(foreign ? "EduRedLine" : "EduBorder", foreign ? "EduRedOver" : "EduPrimaryLine")
                        .Named(Format.Table(table) + ", " + Status.Table(TableStatus(table, TableViewer))).Hint(Format.Table(table) + (table.OccupiedBy == null ? "" : " · " + table.OccupiedBy.Name));
                }), columns, 12);
                grid.Width = side * columns + 12 * (columns - 1);
                return grid;
            };

            var pill = new HallTabs();
            dialog.Body = () =>
            {
                if (!map) return Kit.Stack(12, store.Halls.Where(hall => hall.Tables != null && hall.Tables.Length > 0).Select(rows));
                var chosen = store.Halls.FirstOrDefault(hall => hall.Id == hallId) ?? store.Halls[0];
                var tables = chosen.Tables ?? new Table[0];
                if (drawn(chosen) && tables.Length > 0) { double columns, rows; HallMap.Layout(chosen, true, out columns, out rows); seen = Math.Floor((inner - 1.6) * rows / columns + 1.6); }
                var legend = Kit.Side(12, new[] { "free", "occupied", "accepted", "ready", "waiting_payment" }.Select(status => (UIElement)Kit.Side(6, Kit.Dot(StageDot(status), 8), Kit.Text(Status.Table(status), 11, "EduMuted").Lead(1.4))).ToArray());
                return Kit.Stack(0, store.Halls.Length < 2 ? null : pill.Build(store.Halls, chosen.Id, id => { hallId = id; dialog.Draw(); }).At(0, 0, 0, 16),
                    !drawn(chosen) ? squares(chosen) : tables.Length == 0 ? Edu.Word(Lang.T("В этом зале пока нет столов"), 14, 20, "EduMuted").At(12, 12, 12, 12) : new HallMap(this, chosen, pick),
                    new Border { BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 1, 0, 0), Padding = new Thickness(0, 8, 0, 0), Margin = new Thickness(0, 12, 0, 0), Child = legend });
            };
            dialog.Open();
        }

        /// <summary>So many in a row, all of one width.</summary>
        static Grid Tiles(IEnumerable<UIElement> tiles, int columns, double gap)
        {
            var list = tiles.ToList();
            var grid = new Grid();
            for (var at = 0; at < columns; at++) grid.ColumnDefinitions.Add(new ColumnDefinition());
            for (var at = 0; at < list.Count; at += columns) grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            for (var at = 0; at < list.Count; at++)
            {
                var tile = (FrameworkElement)list[at];
                int column = at % columns, row = at / columns;
                // Every column gives up the same part of its gaps, so the tiles stay equal.
                tile.Margin = new Thickness(gap * column / columns, row == 0 ? 0 : gap, gap - gap * (column + 1) / columns, 0);
                Grid.SetColumn(tile, column);
                Grid.SetRow(tile, row);
                grid.Children.Add(tile);
            }
            return grid;
        }

        /// <summary>The side of a table in a hall without a plan: it fits the window until there are too many.</summary>
        static double SquareSide(int count, double width, ref double height, out int columns)
        {
            columns = Math.Min(Math.Max(1, count), count <= 6 || count == 8 ? 2 : 3);
            int fit = Math.Max(1, (int)Math.Ceiling(Math.Min(count, 9) / (double)columns)), rows = Math.Max(1, (int)Math.Ceiling(count / (double)columns));
            double side = 0;
            // The window grows with what is in it, and the tables with the window.
            for (var turn = 0; turn < 12; turn++)
            {
                var next = Math.Min(count <= 2 ? 420.0 : 240, Math.Min(Math.Max(0, Math.Floor((Math.Floor(width) - 12 * (columns - 1)) / columns)), Math.Max(64, Math.Floor((height - 12 * (fit - 1)) / fit))));
                if (next == side) break;
                side = next;
                height = Math.Floor(side * rows + 12 * (rows - 1));
            }
            return side;
        }

        /// <summary>The halls as buttons in a row; the blue one slides to the chosen (frontend/src/components/SlidingTabs.tsx).</summary>
        sealed class HallTabs
        {
            double left = -1, width;

            public FrameworkElement Build(IEnumerable<Hall> halls, string chosen, Action<string> choose)
            {
                var pill = new Border { Background = Skin.Of("EduPrimary"), CornerRadius = new CornerRadius(8), HorizontalAlignment = HorizontalAlignment.Left };
                var row = Kit.Side(8, halls.Select(hall => (UIElement)new Tile(Kit.Text(hall.Name, 14).Lead(20 / 14.0), () => choose(hall.Id), Look.Bare) { MinHeight = 0, Padding = new Thickness(14.8, 8.8, 14.8, 8.8), Corners = new CornerRadius(8), Tag = hall.Id }
                    .With(tile => { if (hall.Id == chosen) tile.Inks("White").Edges(null, "EduPrimary"); else tile.Inks("EduSecond").Backs(null, "EduBack").Edges("EduBorder", "EduBorder"); }).Named(hall.Name)).ToArray());
                row.HorizontalAlignment = HorizontalAlignment.Left;
                var box = new Grid();
                box.Children.Add(pill);
                box.Children.Add(row);
                row.Loaded += (sender, e) =>
                {
                    var tile = row.Children.OfType<Tile>().First(known => (string)known.Tag == chosen);
                    var to = tile.TranslatePoint(new Point(0, 0), row).X;
                    var shift = new System.Windows.Media.TranslateTransform(to, 0);
                    pill.RenderTransform = shift;
                    pill.Width = tile.ActualWidth;
                    if (left >= 0 && left != to)
                    {
                        var ease = new System.Windows.Media.Animation.BackEase { Amplitude = .12, EasingMode = System.Windows.Media.Animation.EasingMode.EaseOut };
                        shift.BeginAnimation(System.Windows.Media.TranslateTransform.XProperty, new System.Windows.Media.Animation.DoubleAnimation(left, to, TimeSpan.FromMilliseconds(320)) { EasingFunction = ease });
                        pill.BeginAnimation(FrameworkElement.WidthProperty, new System.Windows.Media.Animation.DoubleAnimation(width, tile.ActualWidth, TimeSpan.FromMilliseconds(220)));
                    }
                    left = to;
                    width = tile.ActualWidth;
                };
                return new ScrollViewer { Content = box, HorizontalScrollBarVisibility = ScrollBarVisibility.Hidden, VerticalScrollBarVisibility = ScrollBarVisibility.Disabled, PanningMode = PanningMode.HorizontalOnly, Focusable = false };
            }
        }

        /// <summary>A table or a waiter to choose: large on top what it is, small lines under it.</summary>
        static Tile ChoiceTile(FrameworkElement top, bool white, double scale, Action click, Look look, params string[] lines)
        {
            return new Tile(Kit.Stack(2 * scale, new UIElement[] { top }.Concat(lines.Select(line => Kit.Text(line, 14 * Math.Min(scale, 1.6), white ? "WhiteMeta" : "Meta").With(text => text.FontWeight = FontWeights.Normal))).ToArray()), click, look).With(tile =>
            {
                tile.HorizontalContentAlignment = HorizontalAlignment.Stretch;
                tile.VerticalContentAlignment = VerticalAlignment.Top;
                tile.Padding = new Thickness(10 * scale, 8 * scale, 10 * scale, 8 * scale);
            });
        }

        /// <summary>One that cannot be chosen is pale.</summary>
        static void Pale(Tile tile) { if (!tile.IsEnabled) tile.Opacity = .45; }

        sealed class TablePage : ActionPage
        {
            readonly string hint;
            readonly Func<Table, Task> done;
            readonly TablePicker tables;
            Table chosen;

            /// <param name="only">The only status a table may have to be chosen.</param>
            public TablePage(Terminal till, string title, IEnumerable<string> facts, string hint, string action, string excluded, string only, Func<Table, Task> done) : base(till, title, facts, action)
            {
                this.hint = hint;
                this.done = done;
                tables = new TablePicker(till, excluded, till.TableViewer, 5, table => table.Status != only, table => { chosen = table; Changed(); });
            }

            protected override string Hint { get { return chosen == null ? hint : Lang.T("Заказ переедет на стол") + " " + (string.IsNullOrEmpty(chosen.Name) ? Format.Number(chosen.Number) : chosen.Name) + "."; } }
            protected override bool Ready { get { return chosen != null; } }
            protected override FrameworkElement Content() { return tables.Build(chosen == null ? null : chosen.Id, busy); }
            protected override Task Act() { return done(chosen); }
        }

        sealed class WaiterPage : ActionPage
        {
            readonly string excluded;
            readonly Func<Named, Task> done;
            readonly PagedGrid.Pager pager = new PagedGrid.Pager();
            Named[] waiters;
            Named chosen;

            public WaiterPage(Terminal till, IEnumerable<string> facts, string excluded, Func<Named, Task> done) : base(till, Lang.T("Передать стол"), facts, "Передать")
            {
                this.excluded = excluded;
                this.done = done;
                Load();
            }

            async void Load()
            {
                try { waiters = (await till.server.Get<Named[]>("tables/available-waiters") ?? new Named[0]).Where(waiter => waiter.Id != excluded).ToArray(); }
                catch (ServerException error) { waiters = new Named[0]; problem = error.Message; }
                till.shell.Invalidate();
            }

            protected override string Hint { get { return chosen == null ? Lang.T("Выберите официанта, которому нужно передать стол") : Lang.T("Стол перейдёт официанту") + " " + chosen.Name; } }
            protected override bool Ready { get { return chosen != null; } }
            protected override Task Act() { return done(chosen); }

            protected override FrameworkElement Content()
            {
                if (waiters == null) return Kit.Spinner();
                if (waiters.Length == 0) return Kit.Empty(Lang.T("Нет доступных официантов для передачи"));
                return new PagedGrid(waiters.Select(waiter => (Func<double, double, Tile>)((w, h) =>
                    ChoiceTile(Kit.Text(waiter.Name, 26).Lead(1.1).With(Kit.Medium), chosen == waiter, 1, () => { chosen = waiter; Changed(); }, chosen == waiter ? Look.Accent : Look.Dark, Lang.T("Официант")).Named(waiter.Name).Off(busy).With(Pale))).ToList(), 4, 140, pager.For("waiters"), false, true);
            }
        }

        sealed class MoveResult { public Order SourceOrder { get; set; } public Order TargetOrder { get; set; } }

        /// <summary>The dishes on the left (a touch marks one, arrows say how many), the tables on the right.</summary>
        sealed class MoveItemsPage : ActionPage
        {
            readonly Order order;
            readonly List<OrderItem> items;
            readonly Dictionary<string, int> selected = new Dictionary<string, int>();
            readonly Action<Order, Order> done;
            readonly TablePicker tables;
            string focus, target, sentKey, sentFor;

            public MoveItemsPage(Terminal till, Order order, IEnumerable<string> chosen, Action<Order, Order> done)
                : base(till, Lang.T("Перенести на другой стол"), till.TableFacts(order.Table, order), "Перенести")
            {
                this.order = order;
                this.done = done;
                items = order.Items.Where(item => !item.Inactive).ToList();
                foreach (var item in items.Where(item => chosen.Contains(item.Id))) { selected[item.Id] = item.Quantity; focus = focus ?? item.Id; }
                // Dishes go only to one's own or a free table, also for a cashier who sees all the orders.
                tables = new TablePicker(till, order.Table.Id, till.store.User.Role == "WAITER" ? till.store.User.Id : null, 4, table => false, table => { target = table.Id; Changed(); });
            }

            bool All { get { return items.Count > 0 && items.All(item => selected.ContainsKey(item.Id) && selected[item.Id] == item.Quantity); } }

            protected override string Hint
            {
                get
                {
                    var table = till.store.FindTable(target);
                    if (table == null) return Lang.T(All ? "Выбран весь заказ. Выберите стол справа." : "Отметьте блюда слева и выберите стол справа.");
                    var free = table.Status == "free";
                    return Lang.T(All ? free ? "Весь заказ переедет на этот стол." : "Все блюда добавятся в заказ этого стола, а этот заказ закроется."
                        : free ? "Стол свободен: на нём откроется новый заказ." : "Блюда добавятся в заказ этого стола.");
                }
            }

            protected override bool Ready { get { return target != null && selected.Count > 0; } }

            protected override FrameworkElement Content()
            {
                var focused = items.FirstOrDefault(item => item.Id == focus && selected.ContainsKey(item.Id) && !Money.Indivisible(item));
                var head = Kit.Joined("*", Kit.Label(Lang.T("Блюда для переноса")), 118, new Tile(Kit.Text(Lang.T("Весь заказ"), 0).Lead(1.15).Lines(3).Centered(), () =>
                {
                    var all = All;
                    selected.Clear();
                    if (!all) foreach (var item in items) selected[item.Id] = item.Quantity;
                    focus = null;
                    Changed();
                }, All ? Look.Accent : Look.Plain).Named(Lang.T("Весь заказ")).Off(busy).With(tile => tile.Padding = new Thickness(8, 0, 8, 0)));
                var list = Kit.Scroll(Kit.Stack(2, items.Select(item =>
                {
                    int chosen;
                    var on = selected.TryGetValue(item.Id, out chosen);
                    var tile = new Tile(LineCells(Kit.Text(item.Title, 0), on && chosen != item.Quantity ? chosen + "/" + item.Quantity : item.Quantity.ToString(), Format.Money(item.FinalPrice)), () => Touch(item), Look.Clear)
                        .Named(item.Title).With(LineShape).Off(busy);
                    tile.FontWeight = FontWeights.Normal;
                    if (on) tile.Fill(Skin.Of("Ink"), Skin.Of("InkOn"), false);
                    else tile.Inks("Ink");
                    return (UIElement)tile;
                })));
                var amount = focused == null ? null : Kit.Joined(116, new Tile(Kit.Icon("left"), () => { selected[focused.Id]--; Changed(); }).Named(Lang.T("Меньше")).Off(busy || selected[focused.Id] <= 1),
                    "*", Kit.Label(Lang.T("Количество") + ": " + selected[focused.Id] + " / " + focused.Quantity), 116, new Tile(Kit.Icon("right"), () => { selected[focused.Id]++; Changed(); }).Named(Lang.T("Больше")).Off(busy || selected[focused.Id] >= focused.Quantity));
                return Kit.Row(Skin.Gap, "37*", Kit.Column(Skin.Gap, "Auto", head, "*", list, "Auto", amount), "62.5*", tables.Build(target, busy));
            }

            void Touch(OrderItem item)
            {
                if (!selected.ContainsKey(item.Id)) { selected[item.Id] = item.Quantity; focus = item.Id; }
                // A second touch on several portions first lets their number be chosen.
                else if (focus != item.Id && !Money.Indivisible(item)) focus = item.Id;
                else { selected.Remove(item.Id); focus = null; }
                Changed();
            }

            protected override async Task Act()
            {
                var what = target + "|" + string.Join(",", items.Where(item => selected.ContainsKey(item.Id)).Select(item => item.Id + ":" + selected[item.Id]));
                // The same move sent again after a break goes under the same key: the dishes are not moved twice.
                if (sentFor != what) { sentFor = what; sentKey = NewKey(); }
                var result = await till.server.Post<MoveResult>("orders/" + order.Id + "/move-items", new Body().With("targetTableId", target)
                    .With("items", items.Where(item => selected.ContainsKey(item.Id)).Select(item => new Body().With("itemId", item.Id).With("quantity", selected[item.Id])).ToList()).With("idempotencyKey", sentKey), true);
                till.page = null;
                done(result.SourceOrder, result.TargetOrder);
            }
        }
    }
}
