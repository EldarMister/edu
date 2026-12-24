using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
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
                var info = Kit.Box(Kit.Stack(2, Kit.Text(title, 15).With(Kit.Medium), facts.Count == 0 ? null : Kit.Text(string.Join("    ", facts), 14, "Muted")).With(stack => stack.VerticalAlignment = VerticalAlignment.Center));
                var note = problem != null ? Kit.Notice(Lang.T(problem)) : Kit.Box(Kit.Wrap(Hint, 15, "Soft"), "Dark").With(box => { box.MinHeight = 40; box.Padding = new Thickness(12, 8, 12, 8); });
                var act = busy ? new Tile(Kit.Spinner(22, "White"), null, Look.Green).Named(Lang.T(action)) : new Tile(Lang.T(action), Run, Look.Green);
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
            readonly string excluded;
            readonly int columns;
            readonly Func<Table, bool> unavailable;
            readonly Action<Table> pick;
            readonly PagedGrid.Pager pager = new PagedGrid.Pager();
            string hallId;

            public TablePicker(Terminal till, string excluded, int columns, Func<Table, bool> unavailable, Action<Table> pick)
            {
                this.till = till;
                this.excluded = excluded;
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
                if (halls.Count == 0) return Kit.Empty(Lang.T("Нет доступных столов для переноса"));
                var at = Math.Max(0, halls.FindIndex(known => known.Id == hallId));
                var cells = others(halls[at]).Select(table => (Func<double, double, Tile>)((w, h) => TileOf(table, chosen, busy, w, h))).ToList();
                return Kit.Column(Skin.Gap, "Auto", Stepper(halls[at].Name, halls.Count > 1, step => { hallId = halls[(at + step + halls.Count) % halls.Count].Id; till.shell.Invalidate(); }),
                    "*", new PagedGrid(cells, columns, 96, pager.For(halls[at].Id), true, true, true));
            }

            Tile TileOf(Table table, string chosen, bool busy, double width, double height)
            {
                var foreign = Foreign(table, till.TableViewer);
                var status = TableStatus(table, till.TableViewer);
                var order = foreign ? null : till.store.AtTable(table.Id);
                var tone = Status.TableTone(status);
                var on = table.Id == chosen;
                var tile = new Tile(Card(string.IsNullOrEmpty(table.Name) ? Format.Number(table.Number) : table.Name, table.OccupiedBy != null ? table.OccupiedBy.Name : Lang.T("Свободен"),
                    (status == "free" ? "" : Status.Table(status) + " • ") + table.Seats + " " + Lang.T(Format.Plural(table.Seats, "место", "места", "мест")), new List<UIElement>(), order == null ? null : Format.HourMinute(order.CreatedAt), order == null ? null : Format.Money(order.FinalAmount),
                    width, height, tone == Tone.None && !on), () => pick(table), on ? Look.Accent : status == "free" ? Look.Dark : Look.Plain);
                if (!on) Paint(tile, tone, false);
                var off = foreign || unavailable(table);
                if (off) tile.Opacity = .45;
                return tile.With(CardShape).Named(Format.Table(table) + ", " + Status.Table(status)).Off(busy || off);
            }
        }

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
                tables = new TablePicker(till, excluded, 5, table => table.Status != only, table => { chosen = table; Changed(); });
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
                if (waiters == null) return Kit.Spinner(34);
                if (waiters.Length == 0) return Kit.Empty(Lang.T("Нет доступных официантов для передачи"));
                return new PagedGrid(waiters.Select(waiter => (Func<double, double, Tile>)((w, h) =>
                    new Tile(Kit.Text(waiter.Name, 20).Lines(2).Centered(), () => { chosen = waiter; Changed(); }, chosen == waiter ? Look.Accent : Look.Plain).Named(waiter.Name).Off(busy))).ToList(), 4, 140, pager.For("waiters"), true, true);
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
                tables = new TablePicker(till, order.Table.Id, 4, table => false, table => { target = table.Id; Changed(); });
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
                var head = Kit.Joined("*", Kit.Label(Lang.T("Блюда для переноса")), 150, new Tile(Lang.T("Весь заказ"), () =>
                {
                    var all = All;
                    selected.Clear();
                    if (!all) foreach (var item in items) selected[item.Id] = item.Quantity;
                    focus = null;
                    Changed();
                }, All ? Look.Accent : Look.Plain).Off(busy));
                var list = Kit.Scroll(Kit.Stack(2, items.Select(item =>
                {
                    int chosen;
                    var on = selected.TryGetValue(item.Id, out chosen);
                    return (UIElement)new Tile(Kit.Row(12, "*", Kit.Text(item.Title, 16).Lines(2), "Auto", Kit.Text(on && chosen != item.Quantity ? chosen + "/" + item.Quantity : item.Quantity.ToString(), 16),
                        "Auto", Kit.Text(Format.Money(item.FinalPrice), 16)), () => Touch(item), on ? Look.Accent : Look.Plain).Left().Square().Named(item.Title).Off(busy).With(tile => tile.MinHeight = 56);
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
