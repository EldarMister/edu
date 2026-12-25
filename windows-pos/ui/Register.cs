using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Shapes;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>
    /// «Все заказы»: the table of every order of the cafe with its totals, filters and columns
    /// (frontend/src/features/admin: pages/OrdersPage.tsx in the terminal's scope, components/OrdersFilters.tsx, components/OrdersTable.tsx).
    /// </summary>
    sealed partial class Terminal
    {
        sealed class OrderPart { public Order[] Items { get; set; } public int Page { get; set; } public int Pages { get; set; } }
        sealed class OrderSums { public int Total { get; set; } public int Paid { get; set; } public int Unpaid { get; set; } public int Cancelled { get; set; } public decimal Revenue { get; set; } public decimal? TenderRevenue { get; set; } }

        /// <summary>What is chosen in «Фильтры» stays when the page is left and opened again.</summary>
        sealed class OrderFilters
        {
            public List<string> States = new List<string>(), Types = new List<string>(), Payments = new List<string>(), Sources = new List<string>(), Comments = new List<string>();
            public readonly Period Period = new Period();
        }

        readonly OrderFilters orderFilters = new OrderFilters();

        sealed class OrdersPage : IPage
        {
            static readonly string[][] States = { new[] { "paid", "Оплачен" }, new[] { "active", "Не оплачен" }, new[] { "cancelled", "Отменён" } };
            static readonly string[][] Types = { new[] { "dine_in", "В зале" }, new[] { "delivery", "Доставка" }, new[] { "pickup", "Самовывоз" } };
            static readonly string[][] Payments = { new[] { "cash", "Наличные" }, new[] { "qr", "QR" }, new[] { "mixed", "Смешанная" }, new[] { "card", "Карта" } };
            static readonly string[][] Comments = { new[] { "with", "С комментарием" }, new[] { "without", "Без комментария" } };
            static readonly string[][] Sorts = { new[] { "default", "По умолчанию" }, new[] { "date_desc", "Дата: новые → старые" }, new[] { "date_asc", "Дата: старые → новые" }, new[] { "amount_desc", "Сумма: больше → меньше" }, new[] { "amount_asc", "Сумма: меньше → больше" } };

            sealed class Column { public string Key, Label; public double Width; public bool Usual = true; }
            static readonly Column[] Columns =
            {
                new Column { Key = "number", Label = "№ заказа", Width = 92 }, new Column { Key = "sourceName", Label = "Название источника", Width = 180, Usual = false }, new Column { Key = "date", Label = "Дата и время", Width = 156 },
                new Column { Key = "openedAt", Label = "Дата открытия", Width = 156, Usual = false }, new Column { Key = "table", Label = "Стол", Width = 122 }, new Column { Key = "waiter", Label = "Официант", Width = 128 }, new Column { Key = "amount", Label = "Сумма", Width = 104 },
                new Column { Key = "status", Label = "Статус заказа", Width = 198 }, new Column { Key = "payment", Label = "Способ оплаты", Width = 164 }, new Column { Key = "comment", Label = "Комментарий", Width = 220, Usual = false },
            };

            /// <summary>One list of orders: what the server answered to one choice of filters.</summary>
            sealed class Listing { public List<Order> Rows; public int Page, Pages; public string Problem, Print; public bool Asking, More; public DateTime Read; public OrderSums Sums; public bool SumsFailed; }

            readonly Terminal till;
            readonly OrderFilters chosen;
            readonly Dictionary<string, Listing> known = new Dictionary<string, Listing>();
            readonly ScrollViewer view;
            readonly Border content = new Border { HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Top };
            readonly TextBox field;
            readonly TranslateTransform held = new TranslateTransform(), stuck = new TranslateTransform();
            List<string> columns, order, waiters = new List<string>();
            Named[] staff = new Named[0];
            string[] sources = new string[0];
            string sort = "default", search = "", opened;
            Popover panel;
            FrameworkElement table, head;
            string drawn;
            Order[] seen;
            bool entered;

            public OrdersPage(Terminal till)
            {
                this.till = till;
                chosen = till.orderFilters;
                var kept = till.app.State.OrderColumns;
                columns = kept == null ? Usual : new[] { "number" }.Concat(kept.Split(',').Where(key => key != "number" && Columns.Any(column => column.Key == key)).Distinct()).ToList();
                order = columns.Concat(Columns.Select(column => column.Key)).Distinct().ToList();
                view = Kit.Scroll(content);
                view.HorizontalScrollBarVisibility = ScrollBarVisibility.Hidden;
                view.PanningMode = PanningMode.Both;
                view.SizeChanged += (sender, e) => Fit();
                view.ScrollChanged += (sender, e) => Follow();
                view.PreviewMouseWheel += (sender, e) => { if (System.Windows.Input.Keyboard.Modifiers != ModifierKeys.Shift) return; view.ScrollToHorizontalOffset(view.HorizontalOffset - e.Delta); e.Handled = true; };
                field = Kit.Input("", text => { search = text; Load(); till.shell.Invalidate(); });
                field.Template = Edu.Shape(8, "RegGlow", 3);
                field.Height = 36;
                field.MinHeight = 0;
                field.FontSize = 14;
                field.BorderThickness = Kit.Edge(1);
                Load();
                Lists();
            }

            static List<string> Usual { get { return Columns.Where(column => column.Usual).Select(column => column.Key).ToList(); } }

            // ---- from the server ----

            bool ByClose { get { return chosen.States.Count == 1 && chosen.States[0] == "paid"; } }

            string Filters
            {
                get
                {
                    var query = new List<string>();
                    Action<string, string> add = (name, value) => { if (!string.IsNullOrEmpty(value)) query.Add(name + "=" + Uri.EscapeDataString(value)); };
                    add("tab", string.Join(",", chosen.States));
                    add("search", search);
                    add("orderType", string.Join(",", chosen.Types));
                    add("sourceName", string.Join(",", chosen.Sources));
                    if (chosen.Period.First != null) { add("dateFrom", chosen.Period.First.Value.ToString("yyyy-MM-dd")); add("dateTo", chosen.Period.Last.Value.ToString("yyyy-MM-dd")); }
                    add("dateField", ByClose ? "closed" : null);
                    add("paymentMethod", string.Join(",", chosen.Payments));
                    add("comments", string.Join(",", chosen.Comments));
                    add("waiterId", string.Join(",", waiters));
                    return string.Join("&", query);
                }
            }

            string Query { get { return Filters + (sort == "default" ? "" : "&sort=" + sort.Split('_')[0] + "&sortDirection=" + sort.Split('_')[1]); } }

            Listing Now { get { var query = Query; if (!known.TryGetValue(query, out var list)) known[query] = list = new Listing(); return list; } }

            async void Lists()
            {
                try
                {
                    staff = await till.server.Get<Named[]>("terminal/orders/waiters") ?? new Named[0];
                    sources = await till.server.Get<string[]>("terminal/orders/source-names") ?? new string[0];
                }
                catch (ServerException) { }
                Redraw();
            }

            /// <summary>Asks again for everything the list already shows.</summary>
            void Load()
            {
                var list = Now;
                if (list.Asking) return;
                list.Asking = true;
                list.Read = DateTime.Now;
                Rows(list, Query);
                Sums(list, Filters);
            }

            async void Rows(Listing list, string query)
            {
                try
                {
                    var rows = new List<Order>();
                    OrderPart part;
                    var page = 0;
                    do
                    {
                        part = await till.server.Get<OrderPart>("terminal/orders?" + query + "&page=" + ++page + "&pageSize=30");
                        rows.AddRange(part.Items ?? new Order[0]);
                    }
                    while (page < list.Page && page < part.Pages);
                    var print = Json.Write(rows) + part.Pages;
                    var changed = list.Problem != null || print != list.Print;
                    list.Problem = null;
                    list.Print = print;
                    list.Page = page;
                    list.Pages = part.Pages;
                    if (changed || list.Rows == null) { list.Rows = rows; Redraw(list); }
                }
                catch (ServerException error) { list.Problem = Lang.T(error.Message); Redraw(list); }
                list.Asking = false;
            }

            async void Sums(Listing list, string query)
            {
                try
                {
                    var sums = await till.server.Get<OrderSums>("terminal/orders/summary?" + query);
                    var same = list.Sums != null && Json.Write(list.Sums) == Json.Write(sums);
                    list.Sums = sums;
                    if (!same) Redraw(list);
                }
                catch (ServerException) { if (list.Sums != null || list.SumsFailed) return; list.SumsFailed = true; Redraw(list); }
            }

            async void More(Listing list, string query)
            {
                list.More = true;
                Redraw(list);
                try
                {
                    var part = await till.server.Get<OrderPart>("terminal/orders?" + query + "&page=" + (list.Page + 1) + "&pageSize=30");
                    // New orders push the list down between two parts of it: the same order must not come twice.
                    var ids = new HashSet<string>(list.Rows.Select(row => row.Id));
                    list.Rows = list.Rows.Concat((part.Items ?? new Order[0]).Where(row => ids.Add(row.Id))).ToList();
                    list.Page++;
                    list.Pages = part.Pages;
                    list.Print = null;
                }
                catch (ServerException error) { list.Problem = Lang.T(error.Message); }
                list.More = false;
                Redraw(list);
            }

            bool Shown { get { return till.page == this && !till.closed; } }
            void Redraw(Listing list = null) { if (Shown && (list == null || list == Now)) till.shell.Invalidate(); }

            /// <summary>Every second.</summary>
            public void Beat() { if (DateTime.Now - Now.Read > TimeSpan.FromSeconds(10)) Load(); }

            /// <summary>Another choice: its list, and the panel the choice was made in.</summary>
            void Turn()
            {
                Load();
                till.shell.Invalidate();
                panel?.Draw();
            }

            // ---- the page ----

            public bool Press(Key key)
            {
                if (key != Key.Escape) return false;
                till.ClosePage();
                return true;
            }

            public FrameworkElement Build()
            {
                if (seen != till.store.Orders) { if (seen != null) till.shell.Later(() => { if (Shown) Load(); }); seen = till.store.Orders; }
                var list = Now;
                var top = Kit.Stack(0, ColumnButton(), Controls(list));
                var card = new Border { BorderBrush = Skin.Of("RegTable"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(16), Background = Skin.Of("EduCard"), Child = Table(list) };
                content.Child = Kit.Stack(0, top, card).At(24);
                Panel.SetZIndex(card, 0);
                Fit();
                if (!entered) { entered = true; view.Loaded += (sender, e) => Follow(); }
                view.Dispatcher.BeginInvoke(new Action(Follow), System.Windows.Threading.DispatcherPriority.Loaded);
                return till.PosPage("Все заказы", till.ClosePage, Kit.Reuse(view).At(12, 10, 12, 10));
            }

            double Least { get { return Now.Rows != null && Now.Rows.Count > 0 && Now.Problem == null ? columns.Sum(key => Columns.First(column => column.Key == key).Width) + 48 : 0; } }

            /// <summary>The table is not narrower than its columns need: then the page moves sideways too, and what stands over the table stays.</summary>
            void Fit()
            {
                if (view.ActualWidth <= 0) return;
                content.Width = Math.Max(view.ActualWidth, Least);
                if (controls == null) return;
                controls.HorizontalAlignment = content.Width > view.ActualWidth ? HorizontalAlignment.Left : HorizontalAlignment.Stretch;
                controls.Width = content.Width > view.ActualWidth ? Math.Max(0, view.ActualWidth - 48) : double.NaN;
            }

            void Follow()
            {
                if (!view.IsLoaded) return;
                held.X = view.HorizontalOffset;
                if (table == null || head == null || !table.IsDescendantOf(content)) return;
                double at = table.TranslatePoint(new Point(), content).Y, end = at + table.ActualHeight;
                stuck.Y = Math.Max(0, Math.Min(view.VerticalOffset - at, table.ActualHeight - head.ActualHeight));
                var list = Now;
                if (list.Rows != null && list.Page < list.Pages && !list.More && !list.Asking && list.Problem == null && end < view.VerticalOffset + view.ViewportHeight + 200) More(list, Query);
            }

            // ---- over the table ----

            FrameworkElement controls;

            Tile ColumnButton()
            {
                var up = opened == "columns";
                var mark = new Polygon { Points = up ? new PointCollection { new Point(0, 3), new Point(6, 3), new Point(3, 0) } : new PointCollection { new Point(0, 0), new Point(6, 0), new Point(3, 3) }, Fill = Skin.Of("EduLink"), VerticalAlignment = VerticalAlignment.Center };
                Tile tile = null;
                tile = new Tile(Kit.Side(4, Kit.Icon("columns", 20, "EduLink", 1.8), mark), () =>
                {
                    Open("columns", new Popover(till.shell, tile, "Отображать столбцы", false, ColumnList, () => () => { columns = Usual; order = columns.Concat(Columns.Select(column => column.Key)).Distinct().ToList(); Keep(); }, Gone));
                }, Look.Bare).Named(Lang.T("Столбцы")).Hint(Lang.T("Столбцы")).Backs(up ? "RegToolOn" : null, up ? "RegToolOn" : "RegTool");
                tile.MinHeight = 0;
                tile.Height = 36;
                tile.Padding = new Thickness(8, 0, 7, 0);
                tile.Corners = new CornerRadius(8);
                tile.HorizontalAlignment = HorizontalAlignment.Left;
                return tile;
            }

            void Open(string name, Popover next) { opened = name; panel = next; till.shell.Invalidate(); }
            void Gone() { opened = null; panel = null; Redraw(); }

            FrameworkElement Controls(Listing list)
            {
                var tender = chosen.Payments.Count > 0 && !chosen.Payments.Contains("mixed");
                var sums = list.Sums;
                Func<string, string, UIElement> sum = (label, value) => Kit.Side(7.2, Edu.Word(Lang.T(label) + ":", 15, 18.75, "RegSoft"),
                    value != null ? (UIElement)Edu.Word(value, 15, 18.75, "RegStrong", 600) : list.SumsFailed ? Edu.Word("—", 15, 18.75, "RegStrong", 600) : Bone(32, 12)).At(0, 3.5, 15, 3.5);
                Func<UIElement> rule = () => new Border { Width = 1, Height = 18, Background = Skin.Of("RegSep"), SnapsToDevicePixels = true, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 3.5, 15, 3.5) };
                var parts = new List<UIElement>
                {
                    sum("Всего заказов", sums == null ? null : sums.Total.ToString()), rule(), sum("Оплачено", sums == null ? null : sums.Paid.ToString()), rule(), sum("Не оплачено", sums == null ? null : sums.Unpaid.ToString()), rule(),
                    sum("Отменено", sums == null ? null : sums.Cancelled.ToString()), rule(), sum(tender ? "Выручка по чекам" : "Выручка", sums == null ? null : Format.Money(sums.Revenue)),
                };
                if (tender) { parts.Add(rule()); parts.Add(sum(chosen.Payments.Count > 1 ? "По выбранным способам оплаты" : "По выбранному способу оплаты", sums == null ? null : sums.TenderRevenue == null ? "—" : Format.Money(sums.TenderRevenue.Value))); }
                var line = new WrapPanel { Margin = new Thickness(0, -3.5, -15, -3.5), VerticalAlignment = VerticalAlignment.Center, UseLayoutRounding = false };
                parts.ForEach(part => line.Children.Add(part));
                var summary = Edu.Card(line, new Thickness(19, 12, 19, 12), "EduCard", "RegCard", 15).With(box => box.MinHeight = 56);
                if (!entered)
                {
                    var move = new TranslateTransform();
                    summary.RenderTransform = move;
                    var way = new KeySpline(.2, .7, .4, 1);
                    Func<double, double, DoubleAnimationUsingKeyFrames> run = (from, to) => new DoubleAnimationUsingKeyFrames { KeyFrames = { new DiscreteDoubleKeyFrame(from, KeyTime.FromTimeSpan(TimeSpan.Zero)), new SplineDoubleKeyFrame(to, KeyTime.FromTimeSpan(TimeSpan.FromMilliseconds(170)), way) } };
                    summary.BeginAnimation(UIElement.OpacityProperty, run(.6, 1));
                    move.BeginAnimation(TranslateTransform.YProperty, run(4, 0));
                }

                var groups = Groups();
                var active = groups.Count(group => group.Value.Count > 0);
                Tile filter = null;
                filter = new Tile(Kit.Icon("sliders", 20, "EduText", 1.8), () => Open("filters", new Popover(till.shell, filter, "Фильтры", true, FilterList, () => Groups().All(group => group.Value.Count == 0) ? (Action)null : () => { foreach (var group in Groups()) group.Value.Clear(); Turn(); }, Gone)), Look.Bare)
                    .Named(Lang.T("Фильтры") + (active > 0 ? ": " + active : "")).Hint(Lang.T("Фильтры")).Backs(opened == "filters" ? "EduFaint9" : "EduCard", "EduFaint9").Edges(opened == "filters" ? "RegFilter" : "EduBorder", "RegFilter");
                filter.MinHeight = 0;
                filter.Width = filter.Height = 36;
                filter.Padding = new Thickness(0);
                filter.Corners = new CornerRadius(8);
                var first = new Grid { Children = { filter } };
                if (active > 0) first.Children.Add(new Border { MinWidth = 18, Height = 18, CornerRadius = new CornerRadius(9), Background = Skin.Of("EduPrimary"), Padding = new Thickness(4, 0, 4, 0), HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(0, -5.2, -5.2, 0), IsHitTestVisible = false, Child = Edu.Word(active.ToString(), 11, 11, "White", 600).Centered().With(text => text.VerticalAlignment = VerticalAlignment.Center) });

                Func<Tile, string, Tile> toolbar = (tile, name) => { tile.Backs("EduCard", "EduCard").Edges(opened == name ? "RegOpen" : "RegField", opened == name ? "RegOpen" : "RegOver").Inks("RegInk"); if (opened == name) tile.Glows("RegGlow", 3); return tile; };
                var period = toolbar(chosen.Period.Button(14, 600, anchor => { Open("period", null); chosen.Period.Open(till.shell, anchor, false, Turn, Gone); }, 17.5), "period");

                var names = staff.Where(person => waiters.Contains(person.Id)).Select(person => person.Name).ToList();
                var who = names.Count == 0 ? Lang.T("Все официанты") : names.Count == 1 ? names[0] : Lang.T("Официанты") + ": " + names.Count;
                Tile people = null;
                people = toolbar(new Tile(Kit.Row(8, "*", Edu.Word(who, 14, 17.5, null, 600), "Auto", Period.Caret()), () => Open("waiters", new Popover(till.shell, people, "Официанты", true,
                    () => Popover.Choices(null, "Все официанты", staff.Select(person => new[] { person.Id, person.Name }).ToList(), waiters, next => { waiters = next; Turn(); }), () => waiters.Count == 0 ? (Action)null : () => { waiters = new List<string>(); Turn(); }, Gone)), Look.Bare).Left().Named(Lang.T("Официант") + ": " + who), "waiters");
                people.MinHeight = 0;
                people.Width = 188;
                people.Height = 36;
                people.Padding = new Thickness(12.8, 0, 10.8, 0);
                people.Corners = new CornerRadius(8);

                var by = Edu.Select(till.shell, Sorts.Select(option => new[] { option[0], Lang.T(option[1]) }).ToList(), sort, next => { sort = next; Turn(); }, "Выберите", false, "RegField", "RegOver", "RegGlow", 3, "RegOpen").Named(Lang.T("Сортировка"));
                by.MinHeight = 0;
                by.Width = 256;
                by.Height = 36;
                by.FontSize = 14;
                by.FontWeight = FontWeights.SemiBold;
                by.Corners = new CornerRadius(8);
                by.Padding = new Thickness(14.8, 0, 14.8, 0);

                controls = Kit.Stack(0, summary, Kit.Row(10, "Auto", first, "Auto", period, "Auto", people, "Auto", by, "*", Finder()).At(0, 14, 0, 17));
                controls.RenderTransform = held;
                Panel.SetZIndex(controls, 1);
                return controls;
            }

            Grid Finder()
            {
                field.Background = Skin.Of("EduCard");
                field.Foreground = Skin.Of("RegInk");
                field.Padding = new Thickness(36, 0, field.Text.Length > 0 ? 34 : 10, 0);
                Action line = () => field.BorderBrush = Skin.Of(field.IsFocused ? "RegOpen" : field.IsMouseOver ? "RegOver" : "RegField");
                line();
                var box = Kit.Hinted(Kit.Reuse(field), Lang.T("Номер чека, блюдо или сотрудник"), "RegHint");
                field.MouseEnter += (sender, e) => line();
                field.MouseLeave += (sender, e) => line();
                field.GotFocus += (sender, e) => line();
                field.LostFocus += (sender, e) => line();
                box.Children.Add(Kit.Icon("lens", 18, "RegLens", 1.8).With(icon => { icon.HorizontalAlignment = HorizontalAlignment.Left; icon.Margin = new Thickness(12, 0, 0, 0); icon.IsHitTestVisible = false; }));
                if (field.Text.Length > 0) box.Children.Add(new Tile(Kit.Icon("wipe", 16, "EduMuted", 1.8), () => { field.Text = ""; field.Focus(); }, Look.Bare).Named(Lang.T("Очистить поиск")).Backs(null, "RegWipe").With(tile => { tile.MinHeight = 0; tile.Width = tile.Height = 26; tile.Padding = new Thickness(0); tile.Corners = new CornerRadius(6); tile.HorizontalAlignment = HorizontalAlignment.Right; tile.VerticalAlignment = VerticalAlignment.Center; tile.Margin = new Thickness(0, 0, 8, 0); }));
                box.MaxWidth = 310;
                box.HorizontalAlignment = HorizontalAlignment.Stretch;
                return new Grid { Children = { box.With(inner => inner.Loaded += (sender, e) => { }) } }.With(outer => outer.SizeChanged += (sender, e) => box.Margin = new Thickness(Math.Max(0, outer.ActualWidth - 310), 0, 0, 0));
            }

            Dictionary<string, List<string>> Groups() { return new Dictionary<string, List<string>> { { "status", chosen.States }, { "type", chosen.Types }, { "payment", chosen.Payments }, { "source", chosen.Sources }, { "comments", chosen.Comments } }; }

            FrameworkElement FilterList()
            {
                Func<string, string, IEnumerable<string[]>, List<string>, Action<List<string>>, StackPanel> group = (label, all, options, values, change) => Popover.Choices(label, all, options.ToList(), values, change);
                Func<string[][], IEnumerable<string[]>> said = options => options.Select(option => new[] { option[0], Lang.T(option[1]) });
                var parts = new[]
                {
                    group("Статус заказа", "Все статусы", said(States), chosen.States, next => { chosen.States = next; Turn(); }), group("Тип заказа", "Все типы заказов", said(Types), chosen.Types, next => { chosen.Types = next; Turn(); }),
                    group("Способ оплаты", "Все способы оплаты", said(Payments), chosen.Payments, next => { chosen.Payments = next; Turn(); }), group("Название источника", "Все источники", sources.Select(name => new[] { name, name }), chosen.Sources, next => { chosen.Sources = next; Turn(); }),
                    group("Комментарии к чекам", "Все чеки", said(Comments), chosen.Comments, next => { chosen.Comments = next; Turn(); }),
                };
                return Kit.Stack(0, parts.Select((part, index) => index == 0 ? (UIElement)part : new Border { BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 1, 0, 0), Margin = new Thickness(0, 4, 0, 0), Padding = new Thickness(0, 4, 0, 0), Child = part }));
            }

            // ---- which columns ----

            void Keep()
            {
                var usual = columns.SequenceEqual(Usual);
                till.app.State.OrderColumns = usual ? null : string.Join(",", columns);
                till.app.State.Save();
                till.shell.Invalidate();
                panel?.Draw();
            }

            string Label(string key) { return Lang.T(key == "date" && ByClose ? "Дата закрытия" : Columns.First(column => column.Key == key).Label); }

            FrameworkElement ColumnList()
            {
                var rows = new StackPanel();
                Border over = null;
                Func<Point, Border> under = point => rows.Children.Cast<Border>().FirstOrDefault(row => new Rect(row.TranslatePoint(new Point(), rows), row.RenderSize).Contains(point));
                foreach (var key in order)
                {
                    bool on = columns.Contains(key), fixedOne = key == "number";
                    var mark = new Polyline { Points = new PointCollection { new Point(2.1, -4.5), new Point(2.1, 4.1), new Point(-2.5, 4.1) }, Stroke = Skin.Of(fixedOne ? "EduMuted" : "ColumnMark"), StrokeThickness = .8, RenderTransform = new TransformGroup { Children = { new RotateTransform(45), new TranslateTransform(8.2, 7.2) } } };
                    var box = new Border { Width = 18, Height = 18, CornerRadius = new CornerRadius(5), Background = Skin.Of(!on ? "EduBack" : fixedOne ? "ColumnOff" : "ColumnOn"), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(on && !fixedOne ? 0 : 1), VerticalAlignment = VerticalAlignment.Center, Child = !on ? null : new Canvas { Margin = new Thickness(fixedOne ? 0 : .8), Children = { mark } } };
                    var check = new Tile(Kit.Row(9, "Auto", box, "*", Edu.Words(Label(key), 14, 18.9, "ColumnInk").With(word => word.VerticalAlignment = VerticalAlignment.Center)), () =>
                    {
                        columns = order.Where(other => other == key ? !on : columns.Contains(other)).ToList();
                        Keep();
                    }, Look.Bare).Left().Named(Label(key)).With(tile => { tile.MinHeight = 37; tile.Padding = new Thickness(2, 4, 2, 4); tile.Corners = new CornerRadius(6); });
                    if (fixedOne) { check.IsHitTestVisible = false; }
                    var grip = !on || fixedOne ? null : new Border { Width = 18, Background = Brushes.Transparent, Cursor = Cursors.Hand, Opacity = 0, ToolTip = Kit.Tip(Lang.T("Перетащить столбец")), Child = Edu.Word("⠿", 15, 21, "EduMuted").Centered().With(word => word.VerticalAlignment = VerticalAlignment.Center) };
                    var line = new Border { CornerRadius = new CornerRadius(6), Background = Brushes.Transparent, Tag = key, Child = Kit.Row(0, "*", check, "Auto", grip) };
                    line.MouseEnter += (sender, e) => { if (over == null) line.Background = Skin.Of("EduFaint7"); if (grip != null) grip.Opacity = 1; };
                    line.MouseLeave += (sender, e) => { if (over != line) line.Background = Brushes.Transparent; if (grip != null) grip.Opacity = 0; };
                    if (grip != null)
                    {
                        grip.MouseLeftButtonDown += (sender, e) => { grip.CaptureMouse(); e.Handled = true; };
                        grip.MouseMove += (sender, e) =>
                        {
                            if (!grip.IsMouseCaptured) return;
                            var target = under(e.GetPosition(rows));
                            if (target != null && ((string)target.Tag == "number" || !columns.Contains((string)target.Tag))) target = null;
                            if (over == target) return;
                            if (over != null) over.Background = Brushes.Transparent;
                            over = target;
                            if (over != null) over.Background = Skin.Of("EduFaint13");
                        };
                        grip.MouseLeftButtonUp += (sender, e) =>
                        {
                            if (!grip.IsMouseCaptured) return;
                            grip.ReleaseMouseCapture();
                            var target = over == null ? null : (string)over.Tag;
                            over = null;
                            if (target == null || target == key) { panel?.Draw(); return; }
                            var place = order.IndexOf(target);
                            order.Remove(key);
                            order.Insert(place, key);
                            columns = order.Where(columns.Contains).ToList();
                            Keep();
                        };
                    }
                    rows.Children.Add(line);
                }
                return rows;
            }

            // ---- the table ----

            FrameworkElement Table(Listing list)
            {
                if (list.Problem != null) { table = null; return Kit.Stack(4, Edu.Word(Lang.T("Не удалось загрузить заказы"), 15, 21, "EduDanger", 500).Centered(), Edu.Words(list.Problem, 14, 20, "EduMuted").With(text => text.TextAlignment = TextAlignment.Center)).At(16, 48, 16, 48); }
                if (list.Rows == null) { table = null; return Pending(); }
                if (list.Rows.Count == 0) { table = null; return Edu.Word(Lang.T("Заказы не найдены"), 15, 21, "EduMuted").Centered().At(0, 48, 0, 48); }
                // A long table is not built again for nothing: only when something in it has changed.
                var print = list.Print + list.Page + string.Join(",", columns) + ByClose + Skin.Light + Lang.Kyrgyz + list.Rows.Count;
                if (table == null || drawn != print)
                {
                    drawn = print;
                    var rows = Kit.Stack(0, list.Rows.Select((row, index) => (UIElement)Row(row, index == list.Rows.Count - 1)));
                    head = new Border { Background = Skin.Of("RegHead"), CornerRadius = new CornerRadius(15, 15, 0, 0), BorderBrush = Skin.Of("RegHeadLine"), BorderThickness = Kit.Edge(0, 0, 0, 1), Height = 45.2, Margin = new Thickness(0, 0, 0, .8), RenderTransform = stuck, Child = Line(key => Edu.Word(Label(key), 12, 15, "RegHeadInk", 600).With(word => { word.TextAlignment = key == "amount" ? TextAlignment.Right : TextAlignment.Center; word.RenderTransform = new TranslateTransform(0, -1.4); })) };
                    Panel.SetZIndex(head, 10);
                    table = Kit.Stack(0, head, rows);
                }
                else Kit.Reuse(table);
                return Kit.Stack(0, table, list.More ? Kit.Spinner(20, "EduLink").At(0, 12, 0, 12) : null, list.Page >= list.Pages ? Edu.Word(Lang.T("Все заказы загружены"), 12, 16, "EduLight").Centered().At(0, 12, 0, 12) : null);
            }

            /// <summary>The cells of a row: the columns share its width as they share the table's.</summary>
            Grid Line(Func<string, FrameworkElement> cell)
            {
                var line = new Grid();
                for (var i = 0; i < columns.Count; i++)
                {
                    line.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(Columns.First(column => column.Key == columns[i]).Width, GridUnitType.Star) });
                    var part = cell(columns[i]);
                    part.VerticalAlignment = VerticalAlignment.Center;
                    part.Margin = new Thickness(i == 0 ? 19 : columns[i] == "status" ? 16 : 12, 0, i == columns.Count - 1 ? 13 : 12, 0);
                    Grid.SetColumn(part, i);
                    line.Children.Add(part);
                }
                return line;
            }

            static string At(string iso) { return string.IsNullOrEmpty(iso) ? "—" : Format.Time(iso).ToString("dd.MM.yyyy, HH:mm", CultureInfo.InvariantCulture); }

            Tile Row(Order row, bool last)
            {
                Func<string, TextBlock> plain = text => Edu.Words(text, 14, 18.9, "RegCell"), one = text => Edu.Word(text, 14, 18.9, "RegCell");
                Func<string, FrameworkElement> cell = key =>
                {
                    switch (key)
                    {
                        case "number":
                            var number = Edu.Word(Format.OrderNumber(row.OrderNumber), 14, 18.9, "RegMain", 600).With(word => word.HorizontalAlignment = HorizontalAlignment.Left);
                            number.MouseEnter += (sender, e) => { number.Foreground = Skin.Of("EduLink"); number.TextDecorations = TextDecorations.Underline; };
                            number.MouseLeave += (sender, e) => { number.Foreground = Skin.Of("RegMain"); number.TextDecorations = null; };
                            return number;
                        case "date": return one(At(ByClose ? row.ClosedAt : row.CreatedAt));
                        case "openedAt": return one(At(row.CreatedAt));
                        case "sourceName": return plain(row.OrderSourceNameSnapshot ?? Lang.T(row.Source == "qr" ? "QR-меню" : row.Source == "pickup" ? "Самовывоз" : row.Source == "delivery" ? "Доставка" : "В заведении"));
                        case "table": return !Orders.Away(row) ? (FrameworkElement)plain(Format.Place(row)) : new Border { Background = Skin.Of("EduTintMore"), CornerRadius = new CornerRadius(10), Padding = new Thickness(8, 2, 8, 2), HorizontalAlignment = HorizontalAlignment.Left, Child = Edu.Word(Lang.T(row.Source == "pickup" ? "Самовывоз" : "Доставка"), 12, 16, "EduLink", 600) };
                        case "waiter": return plain(row.Waiter != null ? row.Waiter.Name : row.Source == "delivery" ? Lang.T("Онлайн-заказ") : "QR menu");
                        case "amount": return Edu.Words(Format.Money(row.FinalAmount), 14, 18.9, "RegMain", 600).With(word => word.TextAlignment = TextAlignment.Right);
                        case "status": return OrderBadges(row, true, (text, back, ink) => new Border { Background = Skin.Of(back), CornerRadius = new CornerRadius(7), Padding = new Thickness(9, 5, 9, 5), HorizontalAlignment = HorizontalAlignment.Left, Child = Edu.Word(Lang.T(text), 11, 14.85, ink, 600) });
                        case "payment": return plain(Format.Payment(row));
                        default: return string.IsNullOrEmpty(row.Comment) ? one("—") : one(row.Comment).With(word => word.ToolTip = Kit.Tip(row.Comment));
                    }
                };
                return new Tile(new Border { MinHeight = 56, BorderBrush = Skin.Of("RegLine"), BorderThickness = Kit.Edge(0, 0, 0, last ? 0 : 1), Padding = new Thickness(0, 8, 0, 8), Child = Line(cell) }, () => OpenRow(row), Look.Bare).Left().Square().Named(Format.OrderNumber(row.OrderNumber)).Backs(null, "RegHover")
                    .With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(0); });
            }

            /// <summary>The window of the order: at once with what the table knows, then with everything the server tells.</summary>
            async void OpenRow(Order row)
            {
                var shown = row;
                var dialog = new Dialog(till.shell, Lang.T("Заказ") + " " + Format.OrderNumber(row.OrderNumber)) { Width = Dialog.Double, Lives = false };
                dialog.Body = () => Kit.Stack(16, OrderFacts(shown, true), OrderPayments(shown), string.IsNullOrEmpty(shown.Comment) ? null : Framed("Комментарий", Edu.Small(shown.Comment, "EduText"), 2), OrderDishes(shown), OrderTotals(shown), till.FiscalNote(shown, null));
                dialog.Open();
                try { shown = await till.server.Get<Order>("terminal/orders/" + row.Id); }
                catch (ServerException) { return; }
                if (dialog.IsOpen) dialog.Draw();
            }

            // ---- while it loads ----

            /// <summary>A grey bar with a light that runs over it.</summary>
            static Border Bone(double width, double height)
            {
                var light = new Border { Width = double.IsNaN(width) ? 208 : width, HorizontalAlignment = HorizontalAlignment.Left };
                var shine = Skin.Of("BoneShine").Color;
                var none = Color.FromArgb(0, shine.R, shine.G, shine.B);
                light.Background = new LinearGradientBrush(new GradientStopCollection { new GradientStop(none, 0), new GradientStop(shine, .5), new GradientStop(none, 1) }, 0);
                var move = new TranslateTransform(-light.Width, 0);
                light.RenderTransform = move;
                move.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(-light.Width, light.Width, TimeSpan.FromSeconds(1.5)) { RepeatBehavior = RepeatBehavior.Forever, EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut } });
                return new Border { Width = width, Height = height, CornerRadius = new CornerRadius(Math.Min(6, height / 2)), Background = Skin.Of("Bone"), ClipToBounds = true, HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Center, Child = light };
            }

            static FrameworkElement Pending()
            {
                double[] parts = { .8, .6, 2 / 3.0, 5 / 6.0, .5 };
                Func<double, double, double, FrameworkElement> bar = (part, most, high) =>
                {
                    var cell = new Grid();
                    cell.SizeChanged += (sender, e) => { cell.Children.Clear(); cell.Children.Add(Bone(Math.Min(most, e.NewSize.Width * part), high)); };
                    cell.Height = high;
                    cell.VerticalAlignment = VerticalAlignment.Center;
                    return cell;
                };
                Func<FrameworkElement, FrameworkElement, FrameworkElement, FrameworkElement, Flex> line = (a, b, c, d) => Kit.Row(24, "2*", a, "*", b, "*", c, "*", d).At(20, 0, 20, 0);
                var rows = new List<UIElement> { new Border { Background = Skin.Of("EduBack60"), BorderBrush = Skin.Of("EduBorder70"), BorderThickness = Kit.Edge(0, 0, 0, 1), Padding = new Thickness(0, 16, 0, 16), CornerRadius = new CornerRadius(11, 11, 0, 0), Child = line(bar(.75, 160, 12), bar(.75, 96, 12), bar(.5, 96, 12), bar(2 / 3.0, 96, 12)) } };
                rows.AddRange(parts.Select((part, index) => (UIElement)new Border { Height = 48, BorderBrush = Skin.Of("EduBorder50"), BorderThickness = Kit.Edge(0, index == 0 ? 0 : 1, 0, 0), Child = line(bar(part, 208, 14), bar(.75, 112, 12), bar(.5, 96, 12), bar(part, 80, 12)) }));
                return new Border { BorderBrush = Skin.Of("EduBorder70"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(12), Background = Skin.Of("EduCard"), Child = Kit.Stack(0, rows) };
            }
        }
    }
}
