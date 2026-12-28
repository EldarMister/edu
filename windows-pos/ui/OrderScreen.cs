using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;

namespace EduPos.Till
{
    /// <summary>
    /// The order screen: the order on the left, categories and dishes as tiles on the right; for an order already sent —
    /// what can be done with it (frontend/src/features/waiter/pos/PosOrder.tsx and OrderPanel.tsx).
    /// </summary>
    sealed partial class Terminal
    {
        enum Side { Menu, Details, Line }

        sealed class OrderAction { public string Key, Label; public Action Click; public bool Off, Active; }

        static readonly string[] DishTones = { "DishBlue", "DishGreen", "DishOrange", "DishNavy", "DishPlum", "DishTeal" };

        Side chosenSide;
        /// <summary>The dishes of the sent order picked in the list: the tiles on the right act on them.</summary>
        readonly List<string> picked = new List<string>();
        string screenKey, category, lineKey, portions;
        NumberPad linePad;
        /// <summary>search, comment or line-comment: the field over the whole screen, with the keyboard.</summary>
        string entry;
        TextBox entryField;
        FrameworkElement entryKeys;
        readonly PagedGrid.Pager categoryPager = new PagedGrid.Pager(), dishPager = new PagedGrid.Pager();
        ScrollViewer orderList;
        double listOffset;
        int listLines;

        void StartOrderScreen()
        {
            chosenSide = Side.Menu;
            picked.Clear();
            entry = null;
            entryField = null;
            entryKeys = null;
            category = "all";
            lineKey = null;
            linePad = null;
            listOffset = 0;
            listLines = 0;
        }

        bool OrderKey(Key key)
        {
            if (entry != null)
            {
                if (key == Key.Escape) { CloseEntry(); return true; }
                if (key == Key.Enter && entry != "search") { SaveComment(); return true; }
                return false;
            }
            if (chosenSide != Side.Line || linePad == null) return false;
            if (key == Key.Escape) { CloseLine(); return true; }
            if (key == Key.Enter) { ApplyPortions(); return true; }
            return linePad.Key(key);
        }

        FrameworkElement BuildOrder()
        {
            var order = Shown;
            var nowKey = order != null ? order.Id : cart.Delivery ? "delivery" : cart.TableId;
            if (nowKey != screenKey) { screenKey = nowKey; StartOrderScreen(); }
            var viewing = Viewing;
            var active = Active;
            var editing = Editing;
            var isClosed = order != null && !Open(order);
            // An order looked at that is not the one the draft belongs to (the last closed one) is only to act on.
            var own = viewing == null || (active != null && viewing.Id == active.Id);
            var menu = CanUseMenu && !SourceConflict && own && !isClosed;
            var dineIn = order != null ? !Orders.Away(order) : !cart.Delivery;
            var showOrder = order != null && !(editing && own);
            var details = showOrder && replacement == null;
            var lines = own ? cart.Draft.Lines : new List<CartLine>();
            var line = lineKey == null ? null : lines.FirstOrDefault(known => known.Key == lineKey);
            var side = chosenSide == Side.Line ? line != null ? Side.Line : Side.Menu : chosenSide == Side.Details ? details ? Side.Details : Side.Menu : menu || !details ? Side.Menu : Side.Details;
            var actions = Actions(order, own, isClosed, menu, dineIn);

            var table = order != null ? order.Table : SelectedTable;
            var hall = order != null ? order.Table == null || order.Table.Hall == null ? null : order.Table.Hall.Name : store.HallOf(SelectedTable) == null ? null : store.HallOf(SelectedTable).Name;
            var type = TypeLabel(order != null ? TypeOf(order) : cart.Delivery ? "delivery" : "dine_in");
            var sourceId = cart.Draft.SourceId;
            var source = MenuOrder != null ? MenuOrder.OrderSourceNameSnapshot : store.Sources.Where(known => known.Id == sourceId).Select(known => known.Name).FirstOrDefault();
            var facts = new[] { dineIn && table != null ? Lang.T("Стол") + ": " + (string.IsNullOrEmpty(table.Name) ? Format.Number(table.Number) : table.Name) : type, dineIn ? hall : null,
                order != null ? order.Waiter == null ? null : order.Waiter.Name : store.User.Name, order == null ? null : Status.Order(order.Status), source }.Where(fact => !string.IsNullOrEmpty(fact));
            var title = editing && own ? Lang.T("Редактировать заказ") : order != null ? Lang.T("Заказ") + " " + Format.OrderNumber(order.OrderNumber) : Lang.T("Новый заказ");
            var info = Kit.Info(Kit.Row(12, "*", Kit.Text(title).With(Kit.Medium), "Auto", order == null ? null : Kit.Text(Format.HourMinute(order.CreatedAt), 14, "Muted")).Baseline(),
                Kit.Row(14, facts.SelectMany(fact => new object[] { "Auto", Kit.Text(fact, 14, "Muted") }).ToArray()));
            orderTitle = title;
            var switches = Rights.CreatesDelivery && active == null && !editing && viewing == null && store.CanWork && !shell.Doing("submit");
            var top = Kit.Row(Skin.Gap, 116, new Tile(Lang.T(editing && own ? "Отмена" : "Назад"), LeaveOrder), "*", info, 190, new Tile(type, SwitchType).Off(!switches),
                116, Bell(false, () => { LeaveOrder(); attentionOnly = true; ShowBoard(Board.Orders); }), 116, new Tile(Kit.Icon("search"), () => OpenEntry("search", "")).Named(Lang.T("Поиск блюда")).Off(!menu));

            var notice = replacement != null ? Kit.Notice(Lang.T("Выберите блюдо на замену") + ": " + replacement.Item.Title, Lang.T("Отмена"), () => { replacement = null; shell.Invalidate(); })
                : SourceConflict && own ? Kit.Notice(Lang.T("У черновика и открытого заказа разные источники."), Lang.T("Очистить черновик"), cart.Clear) : null;

            if (entry != null) return BuildEntry();

            var left = OrderColumn(order, showOrder, lines, side, details, menu, own, dineIn, editing && own);
            var right = side == Side.Details ? NeedsDecision(order) ? Decision(order) : Details(order, actions) : MenuSide(side, line, menu, dineIn, lines, actions);
            return Kit.Column(Skin.Gap, "Auto", top, "Auto", notice, "*", Kit.Row(Skin.Gap, "37*", left, "62.5*", right));
        }

        // ---- what can be done ----

        List<OrderAction> Actions(Order order, bool own, bool isClosed, bool menu, bool dineIn)
        {
            var actions = new List<OrderAction>();
            Action<string, string, Action, bool, bool> add = (key, label, click, off, on) => actions.Add(new OrderAction { Key = key, Label = label, Click = click, Off = off, Active = on });
            var editing = Editing && own;
            var busy = shell.Doing("print");
            var prints = Rights.Prints || Rights.AsksToPrint;
            var lines = cart.Draft.Lines;
            if (editing) add("cancel-edit", "Отменить изменения", () => { cart.Clear(); cart.EndEditing(); StartOrderScreen(); shell.Invalidate(); }, false, false);
            if (order != null && !editing && !isClosed && own)
            {
                if (Printable.Contains(order.Status) && !order.RequiresWaiterDecision && !UnclaimedQr(order) && prints) add("precheck", "Счёт", () => PrintOrder(order, true), busy, false);
                if (!Orders.Atlas(order)) add("edit", "Изменить заказ", () => StartEdit(order), shell.Doing("edit"), false);
                if (Stages.Printed(order, app.Desk.Cooks(order))) add("tickets", "Повторить бегунок", () => RepeatTickets(order), shell.Doing("tickets"), false);
            }
            if (order != null && order.Status == "paid" && !editing && prints)
            {
                if (Rights.PrintsPaidBill) add("print-bill", "Печать счёта", () => PrintOrder(order, true), busy, false);
                add("print-receipt", "Печать чека", () => PrintOrder(order, false), busy, false);
            }
            if (menu && MenuOrder == null && (store.Sources.Length > 0 || cart.Draft.SourceId != null)) add("source", "Источник заказа", ChooseSource, lines.Count > 0 || shell.Doing("submit"), false);
            if (menu && dineIn && lines.Count > 0)
            {
                var all = lines.All(line => line.Takeaway);
                add("takeaway", "Всё с собой", () => cart.SetAllTakeaway(!all), false, all);
            }
            if (SelectedTable != null && own && !editing)
            {
                add("move", "Пересадить", MoveTable, false, false);
                add("transfer", "Передать стол", TransferTable, false, false);
                add("close", "Закрыть стол", CloseTable, false, false);
            }
            if (order != null && !editing && !isClosed && own) add("cancel", "Отменить заказ", () => AskToCancel(order), cancelling != null && cancelling.Order.Id == order.Id, false);
            if (lines.Count > 0 && !editing && own) add("clear", "Очистить черновик", cart.Clear, lines.Any(line => !line.EditAllowed || !line.CancelAllowed), false);
            return actions;
        }

        void ChooseSource()
        {
            var none = new Named { Name = Lang.T("Без источника") };
            Dialog.Choose(shell, "Источник заказа", new[] { none }.Concat(store.Sources), source => source.Name, source => source.Id == cart.Draft.SourceId, source => cart.SetSource(source.Id));
        }

        // ---- the order, on the left ----

        FrameworkElement OrderColumn(Order order, bool showOrder, List<CartLine> lines, Side side, bool details, bool menu, bool own, bool dineIn, bool editing)
        {
            var checks = RelatedChecks(order);
            var at = order == null ? -1 : checks.FindIndex(check => check.Id == order.Id);
            Action<int> step = way => OpenOrder(checks[(at + way + checks.Count) % checks.Count]);
            var many = checks.Count > 1 && at >= 0;
            var head = many ? Stepper(Lang.T("Чек") + " " + (at + 1) + " " + Lang.T("из") + " " + checks.Count, true, step) : (FrameworkElement)Kit.Label(Lang.T(order != null ? "Весь заказ" : "Новый заказ"));

            var round = order != null ? order.RoundOrderTotal : store.Cafe != null && store.Cafe.RoundOrderTotal;
            var draft = Cart.Totals(lines, RoundsDraft);
            var amount = order == null ? 0 : order.FinalAmount;
            var total = !showOrder ? draft.Final : lines.Count == 0 ? amount : round ? Format.RoundOrder(amount + (order.RoundingAmount ?? 0) + draft.Final) : amount + draft.Final;

            var rows = new List<UIElement>();
            var guests = cart.GuestMode && dineIn;
            if (showOrder)
            {
                rows.Add(new Tile(LineCells(Kit.Text(Lang.T("Заказ") + " " + Format.OrderNumber(order.OrderNumber), 0), order.Items.Where(item => !item.Inactive).Sum(item => item.Quantity).ToString(), Format.Money(order.FinalAmount)),
                    () => { picked.Clear(); ShowSide(Side.Details); }).Named(Lang.T("Заказ") + " " + Format.OrderNumber(order.OrderNumber)).With(LineShape).Fades(1).Off(!details));
            }
            if (guests) GuestRows(rows, showOrder ? order.Items : new OrderItem[0], lines, side, details, menu);
            else
            {
                if (showOrder)
                {
                    foreach (var item in order.Items) SentLine(rows, item, side, details);
                    if (!string.IsNullOrEmpty(order.Comment)) rows.Add(SubLine(Lang.T("Комментарий") + ": " + order.Comment));
                }
                if (lines.Count > 0 || !showOrder)
                {
                    rows.Add(new Border { Background = Skin.Of("GreenDark"), Padding = new Thickness(10, 6, 10, 6), MinHeight = Skin.Bar,
                        Child = LineCells(Kit.Text(Lang.T(editing ? "Изменение заказа" : showOrder ? "Новые позиции" : "Новый заказ"), 0).With(Kit.Medium), draft.Count.ToString(), Format.Money(draft.Final)) });
                }
                foreach (var line in lines) PickedLine(rows, line, side, dineIn);
            }
            if (!showOrder && cart.Draft.Comment.Length > 0) rows.Add(SubLine(Lang.T("Комментарий") + ": " + cart.Draft.Comment));
            var bare = !guests && lines.Count == 0 && !showOrder;

            var list = Kit.Scroll(bare ? (UIElement)Kit.Column(2, "Auto", Kit.Stack(2, rows), "*", Kit.Empty(Lang.T(menu ? "Выберите блюда из меню" : "Заказ пуст"))) : Kit.Stack(2, rows));
            // Nothing to scroll: the words stand in the middle of what is left.
            if (bare) list.VerticalScrollBarVisibility = ScrollBarVisibility.Disabled;
            // The list stays where it was; a dish just added lands at its end and is brought into sight.
            var added = lines.Count > listLines;
            listLines = lines.Count;
            var offset = listOffset;
            list.Loaded += (sender, e) => { if (added) list.ScrollToEnd(); else list.ScrollToVerticalOffset(offset); };
            list.ScrollChanged += (sender, e) => { if (list == orderList && list.IsLoaded) listOffset = list.VerticalOffset; };
            orderList = list;

            var second = showOrder ? new Tile(Lang.T(side == Side.Details ? "Меню" : "Действия"), () => { picked.Clear(); ShowSide(side == Side.Details ? Side.Menu : Side.Details); }).Off(!details || !menu)
                : new Tile(cart.Draft.Comment.Length > 0 ? Kit.IconText("pencil", Lang.T("Комментарий"), 0) : (object)Lang.T("Комментарий"), () => OpenEntry("comment", cart.Draft.Comment)).Named(Lang.T("Комментарий")).Off(!menu);
            var scroll = Kit.Row(Skin.Gap, "2*", Kit.Joined("*", new Tile(Kit.Icon("up"), () => Kit.Glide(list, -(list.ViewportHeight - 52))).Named(Lang.T("Прокрутить вверх")),
                "*", new Tile(Kit.Icon("down"), () => Kit.Glide(list, list.ViewportHeight - 52)).Named(Lang.T("Прокрутить вниз"))), "*", second);
            return Kit.Column(Skin.Gap, "Auto", head, "*", list, "Auto", scroll, "Auto", PayTile(order, showOrder, own, lines, total));
        }

        FrameworkElement PayTile(Order order, bool showOrder, bool own, List<CartLine> lines, decimal total)
        {
            Func<string, bool, FrameworkElement> cells = (label, sum) => Kit.Row(8, "*", Kit.Text(Lang.T(label), 18).With(Kit.Medium), "Auto", sum ? Kit.Text(Format.Money(total), 18).With(Kit.Medium) : null);
            Func<string, bool, Action, Look, Tile> tile = (label, sum, click, look) => new Tile(cells(label, sum), click, look).Named(Lang.T(label)).Left().With(made => made.Padding = new Thickness(14, 0, 14, 0));
            if (showOrder && store.CanWork && Orders.AwaitsCourier(order))
            {
                // Green with a sum only when the courier hands the money over; an order paid online is just given out.
                var pays = order.ExternalPayment == "courier";
                return tile("Выдать по коду", pays, Handover, pays ? Look.Green : Look.Accent);
            }
            if (showOrder && own && Rights.TakesPayment && Orders.CourierMayPay(order)) return tile("Курьер оплатил", true, () => Step(order, "atlas-courier-paid", "Оплата принята"), Look.Green).Off(shell.Doing("step"));
            var outside = order == null || !showOrder || order.Status == "cancelled" || order.Status == "rejected" ? null : Orders.PaidOutside(order);
            if (showOrder && outside == null && own && Rights.TakesPayment && lines.Count == 0 && (order.Status == "waiting_payment" || (order.Status == "served" && order.Items.All(item => item.Status == "served" || item.Inactive))))
                return tile("Оплата", true, () => Pay(order), Look.Green).Off(shell.Doing("pay"));
            // Not a button: what the order comes to, or how it is paid elsewhere.
            var box = Kit.Box(cells(outside ?? "Итого", true), outside != null ? "Dark" : "Green", 14).With(made => made.MinHeight = Skin.Bar);
            TextBlock.SetForeground(box, Skin.Of(outside != null ? "Green" : "White"));
            if (outside != null) { box.BorderBrush = Skin.Of("Green"); box.BorderThickness = Kit.Edge(2); box.Padding = new Thickness(12, 0, 12, 0); }
            return box;
        }

        void ShowSide(Side side) { chosenSide = side; shell.Invalidate(); }

        static Flex LineCells(FrameworkElement name, string count, string sum)
        {
            return Kit.Row(0, "*", name, 44, Kit.Text(count, 0).Centered(), 92, Kit.Text(sum, 0).RightSide());
        }

        static void LineShape(Tile tile)
        {
            tile.Left().Square();
            tile.Padding = new Thickness(10, 6, 10, 6);
        }

        static FrameworkElement SubLine(string text)
        {
            return new Border { MinHeight = 26, Padding = new Thickness(22, 2, 146, 2), Child = new Border { Padding = new Thickness(10, 0, 0, 0), BorderBrush = Skin.Of("Ink"), BorderThickness = Kit.Edge(1, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center, Child = Kit.Text(text, 13, "Muted") } };
        }

        static string ItemInk(string status)
        {
            return status == "new" ? "ItemNew" : status == "accepted" || status == "cooking" ? "ItemCooking" : status == "ready" ? "Green" : status == "served" ? "ItemServed" : status == "rejected" ? "ItemRejected" : "Muted";
        }

        /// <summary>A dish already sent: picked here to act on it, with where it is now under its name.</summary>
        void SentLine(List<UIElement> rows, OrderItem item, Side side, bool details)
        {
            var on = side == Side.Details && picked.Contains(item.Id);
            var name = Kit.Text(item.Title, 0, item.Inactive ? "Muted" : null);
            if (item.Inactive) name.TextDecorations = TextDecorations.Strikethrough;
            // On a picked line the text turns grey and only the dot keeps the colour of the status.
            var status = Kit.Side(6, Kit.Dot(ItemInk(item.Status)), Kit.Text(Status.Dish(item.Status), 13, on ? "SelectedNote" : ItemInk(item.Status)));
            var tile = new Tile(LineCells(Kit.Stack(2, name, status), item.Quantity.ToString(), Format.Money(item.FinalPrice)), () =>
            {
                if (side != Side.Details) { picked.Clear(); picked.Add(item.Id); }
                else if (!picked.Remove(item.Id)) picked.Add(item.Id);
                ShowSide(Side.Details);
            }, Look.Clear).Named(item.Title + ", " + Status.Dish(item.Status)).With(LineShape).Off(!details);
            tile.FontWeight = FontWeights.Normal;
            if (on) tile.Fill(Skin.Of("Ink"), Skin.Of("InkOn"));
            else if (!details) tile.Fill(Brushes.Transparent, Skin.Of("Ink"));
            rows.Add(tile);
            Extras(rows, item.ModifierSelections, item.ExcludedIngredientNames, item.Takeaway, item.Comment);
        }

        /// <summary>What belongs to a dish stands close under it: without the gap between the lines.</summary>
        static void Extras(List<UIElement> rows, IEnumerable<Modifier> modifiers, IEnumerable<string> excluded, bool takeaway, string comment)
        {
            foreach (var option in modifiers ?? new Modifier[0]) rows.Add(SubLine(string.IsNullOrEmpty(option.ReplacesIngredientName) ? "+ " + option.Name + " ×" + option.Quantity : option.ReplacesIngredientName + " → " + option.Name).At(0, -2, 0, 0));
            foreach (var name in excluded ?? new string[0]) rows.Add(SubLine(Lang.T("Без") + " " + name).At(0, -2, 0, 0));
            if (takeaway) rows.Add(SubLine(Lang.T("С собой")).At(0, -2, 0, 0));
            if (!string.IsNullOrEmpty(comment)) rows.Add(SubLine(comment).At(0, -2, 0, 0));
        }

        /// <summary>A dish picked but not sent yet: a touch opens its tiles, «−» and «+» stand beside the quantity.</summary>
        void PickedLine(List<UIElement> rows, CartLine line, Side side, bool dineIn)
        {
            var key = line.Key;
            var on = side == Side.Line && key == lineKey;
            Func<string, bool, int, Tile> step = (sign, can, by) => new Tile(Kit.Text(sign, 20, null, true).Lead(1), () => { var now = cart.Find(key); if (now != null) cart.SetQuantity(key, now.Quantity + by); })
                .Named(Lang.T(by < 0 ? "Убрать порцию" : "Добавить порцию") + ": " + line.Name).Off(!can).With(tile => { tile.Padding = new Thickness(0); tile.MinHeight = 34; tile.Width = tile.Height = 34; });
            Tile less = step("−", line.CanShrink, -1), more = step("+", line.CanGrow, 1);
            var quantity = Kit.Side(6, less, Kit.Text(line.Quantity.ToString(), 15).Centered().With(text => { text.MinWidth = 20; text.FontWeight = FontWeights.Normal; }), more)
                .With(steps => { steps.HorizontalAlignment = HorizontalAlignment.Center; steps.VerticalAlignment = VerticalAlignment.Center; });
            var count = new Border { MinWidth = 44, Child = quantity };
            var row = new Tile(Kit.Row(0, "*", Kit.Text(line.Name, 0), "Auto", count, 92, Kit.Text(Format.Money(line.Amounts().Final), 0).RightSide()), () => OpenLine(line), Look.Clear).Named(line.Name).With(LineShape);
            row.FontWeight = FontWeights.Normal;
            if (on) row.Dress(Look.Clear).Fill(Skin.Of("Ink"), Skin.Of("InkOn"));
            // «−» and «+» show on the open line and under the mouse.
            Action<bool> show = steps =>
            {
                less.Visibility = more.Visibility = steps ? Visibility.Visible : Visibility.Collapsed;
                // A hidden «−» leaves its gap behind.
                ((FrameworkElement)quantity.Children[1]).Margin = new Thickness(steps ? 6 : 0, 0, 0, 0);
            };
            show(on);
            if (!on) { row.MouseEnter += (sender, e) => { if (e.StylusDevice == null) show(true); }; row.MouseLeave += (sender, e) => show(false); }
            rows.Add(row);
            if (line.Set != null && line.Set.Any(part => part.Action != "default")) rows.Add(SubLine(Lang.T("Состав изменён")).At(0, -2, 0, 0));
            Extras(rows, line.Choices == null ? null : line.Choices.Modifiers, line.Choices == null ? null : line.Choices.Excluded.Select(item => item.Name), line.Takeaway && dineIn, line.Comment);
            if (!string.IsNullOrEmpty(line.Restriction)) rows.Add(SubLine(line.Restriction).At(0, -2, 0, 0));
        }

        // ---- the guests of the table, each with their own dishes ----

        void GuestRows(List<UIElement> rows, OrderItem[] sent, List<CartLine> lines, Side side, bool details, bool menu)
        {
            var list = cart.GuestsAt(sent);
            var current = cart.CurrentGuest(list);
            foreach (var number in list)
            {
                var guest = number;
                var theirs = sent.Where(item => (item.GuestNumber ?? 1) == guest).ToList();
                var mine = lines.Where(line => (line.Guest ?? 1) == guest).ToList();
                var sum = theirs.Where(item => !item.Inactive).Sum(item => item.FinalPrice) + mine.Sum(line => line.Amounts().Final);
                var on = guest == current;
                var look = on ? Look.Accent : Look.Plain;
                var name = new Tile(Kit.Row(12, "*", Kit.Spaced(Lang.T("Гость") + " " + guest, 15), "Auto", Kit.Text(Format.Money(sum), 0).With(Kit.Medium)), () => cart.SetGuest(guest), look).Named(Lang.T("Гость") + " " + guest).With(LineShape)
                    .With(tile => { tile.MinHeight = 48; tile.Padding = new Thickness(10, 0, 10, 0); });
                if (!menu) name.IsHitTestVisible = false;
                // A guest whose dishes are at the kitchen stays until those are cancelled.
                var bin = !menu || list.Count < 2 || theirs.Any(item => !item.Inactive) ? null : new Tile(Kit.Icon("trash").With(icon => icon.Opacity = .85), () => RemoveGuest(guest, theirs, details), look).Named(Lang.T("Удалить гостя") + " " + guest).Hint(Lang.T("Удалить гостя")).Square().With(tile => { tile.Padding = new Thickness(0); tile.MinHeight = 48; });
                name.Corners = new CornerRadius(Skin.Radius, bin == null ? Skin.Radius : 0, 0, 0);
                if (bin != null) bin.Corners = new CornerRadius(0, Skin.Radius, 0, 0);
                var inside = new List<UIElement> { Kit.Row(0, "*", name, 48, bin) };
                foreach (var item in theirs) SentLine(inside, item, side, details);
                foreach (var line in mine) PickedLine(inside, line, side, true);
                if (theirs.Count == 0 && mine.Count == 0) inside.Add(Kit.Text(Lang.T(on && menu ? "Выберите блюда из меню" : "Пока без блюд"), 14, "Muted").At(10, 12, 10, 12));
                rows.Add(new Border { Child = Kit.Stack(2, inside), BorderThickness = Kit.Edge(2), CornerRadius = new CornerRadius(8), BorderBrush = on ? Skin.Of("Accent") : Brushes.Transparent });
            }
            if (menu) rows.Add(new Tile(Kit.Side(10, Kit.Icon("guest", 22, "Link"), Kit.Spaced(Lang.T("Добавить гостя"), 15, "Link")), () => cart.AddGuest(list), Look.Clear).Named(Lang.T("Добавить гостя")).Left().With(tile => tile.Padding = new Thickness(10, 0, 10, 0)));
        }

        void RemoveGuest(int guest, List<OrderItem> theirs, bool details)
        {
            var sent = theirs.Where(item => !item.Inactive).ToList();
            var dialog = new Dialog(shell, Lang.T("Удаление гостя")) { Lives = false };
            Func<Tile, Tile> large = tile => tile.Size(18).With(made => made.MinHeight = 60);
            dialog.Body = () => Kit.Stack(0, Kit.Wrap(sent.Count > 0
                    ? Lang.T("У гостя") + " " + guest + " " + Lang.T("есть отправленные блюда. Сначала отмените их в действиях с заказом — потом гостя можно будет удалить.")
                    : Lang.T("Уверены, что хотите удалить гостя") + " " + guest + " " + Lang.T("вместе с блюдами, которые он заказал?"), 17, "EduText").Lead(1.4).At(0, 4, 0, 18),
                Kit.Stack(10, sent.Count > 0
                        ? large(new Tile(Lang.T("Выбрать блюда гостя"), () => { dialog.Close(); picked.Clear(); foreach (var item in sent) picked.Add(item.Id); ShowSide(Side.Details); }, Look.Accent)).Off(!details)
                        : large(new Tile(Lang.T("Удалить"), () => { dialog.Close(); cart.RemoveGuest(guest); }, Look.Red)),
                    large(new Tile(Lang.T("Отменить"), dialog.Close).Inks("Link").Backs(null, null).Ring("Accent"))));
            dialog.Open();
        }

        // ---- the menu, on the right ----

        FrameworkElement MenuSide(Side side, CartLine line, bool enabled, bool dineIn, List<CartLine> lines, List<OrderAction> actions)
        {
            var menu = Menu;
            FrameworkElement left, right, bottom = null;
            if (side == Side.Line)
            {
                left = Kit.Column(2, "Auto", Kit.Head(line.Name), "*", LineTiles(line, dineIn));
                right = Kit.Column(2, "Auto", Kit.Head(Lang.T("Кол-во порций"), true), "*", Kit.Reuse(linePad));
                bottom = Kit.Row(Skin.Gap, "*", new Tile(Lang.T("Отмена"), CloseLine, Look.Red), "*", new Tile(Lang.T("Готово"), ApplyPortions, Look.Green));
            }
            else
            {
                var setCategories = new HashSet<string>(menu.Dishes.Where(dish => dish.IsSet).Select(dish => dish.CategoryId));
                var chosen = menu.Categories.FirstOrDefault(known => known.Id == category);
                var cells = new List<Func<double, double, Tile>> { (w, h) => CategoryTile(Lang.T("Все блюда"), category == "all", () => PickCategory("all")) };
                foreach (var known in menu.Categories)
                {
                    var one = known;
                    var set = setCategories.Contains(one.Id);
                    cells.Add((w, h) => CategoryTile(one.Title, category == one.Id, () => { if (set) ChooseSet(); else PickCategory(one.Id); }).Off(set && !enabled));
                }
                left = Kit.Column(2, "Auto", Kit.Head(Lang.T("Меню")), "*", new PagedGrid(cells, 2, 92, categoryPager));
                var dishes = Dishes(category == "all" ? null : category, null);
                right = Kit.Column(2, "Auto", Kit.Head(chosen == null ? Lang.T("Все блюда") : chosen.Title, true), "*",
                    !menu.Loaded ? Kit.Spinner(34) : dishes.Count > 0 ? new PagedGrid(DishCells(dishes, enabled, lines), 3, 92, dishPager.For(category)) : (FrameworkElement)Kit.Empty(Lang.T("В этой категории пока нет блюд")));
                if (actions.Count > 0 || enabled)
                {
                    var few = actions.Count > 2 ? actions.Take(1) : actions;
                    var cellsBelow = few.SelectMany(action => new object[] { 118, ActionTile(action) }).ToList();
                    if (actions.Count > 2) cellsBelow.AddRange(new object[] { 118, new Tile(Lang.T("Ещё"), () => MoreActions(actions.Skip(1).ToList())) });
                    var saving = shell.Doing("submit");
                    cellsBelow.AddRange(new object[] { "*", !enabled ? Kit.Box(null) : (FrameworkElement)new Tile(saving ? Kit.Spinner() : (object)SaveLabel, Submit, Look.Save).Named(SaveLabel).Off(lines.Count == 0 || saving) });
                    bottom = Kit.Row(Skin.Gap, cellsBelow.ToArray());
                }
            }
            return Kit.Column(Skin.Gap, "*", Kit.Row(Skin.Gap, "24.5*", left, "37*", right), "Auto", bottom);
        }

        /// <summary>A narrow tile beside the large one.</summary>
        static Tile ActionTile(OrderAction action)
        {
            return new Tile(Kit.Text(Lang.T(action.Label), 0).Lead(1.15).Lines(3).Centered(), action.Click, action.Active ? Look.Accent : Look.Plain).Named(Lang.T(action.Label)).Off(action.Off).With(tile => tile.Padding = new Thickness(8, 0, 8, 0));
        }

        void MoreActions(List<OrderAction> actions)
        {
            var dialog = new Dialog(shell, Lang.T("Действия с заказом")) { Lives = false };
            dialog.Body = () => Dialog.TileList(actions.Select(action => new Tile(Kit.Text(Lang.T(action.Label), 15), () => { dialog.Close(); action.Click(); }, action.Active ? Look.Accent : Look.Plain).Named(Lang.T(action.Label)).Left().Off(action.Off)));
            dialog.Open();
        }

        void PickCategory(string id) { category = id; shell.Invalidate(); }

        static Tile CategoryTile(string name, bool on, Action click)
        {
            return new Tile(Kit.Text(name, 15).Lead(1.2).Lines(3).Centered(), click, on ? Look.Accent : Look.Plain).Named(name).With(tile => tile.Padding = new Thickness(8, 6, 8, 6));
        }

        /// <summary>The dishes of a category with those inside it; what can be sold goes first.</summary>
        List<Dish> Dishes(string inCategory, string query)
        {
            var menu = Menu;
            var scope = inCategory == null ? null : new HashSet<string>(menu.Categories.Where(known => known.Id == inCategory || (known.AncestorIds != null && known.AncestorIds.Contains(inCategory))).Select(known => known.Id));
            return menu.Dishes.Where(dish => !dish.IsSet && (scope == null || scope.Contains(dish.CategoryId)) && (string.IsNullOrEmpty(query) || dish.Name.ToLowerInvariant().Contains(query)))
                .OrderBy(dish => !dish.IsAvailable).ToList();
        }

        static bool SoldOut(Dish dish)
        {
            return dish.TrackInventory && (dish.Sizes.Length > 0 ? dish.Sizes.All(size => size.Stock <= 0) : dish.Stock <= 0);
        }

        /// <param name="pick">What a touch does; usually the dish goes into the order.</param>
        List<Func<double, double, Tile>> DishCells(List<Dish> dishes, bool enabled, List<CartLine> lines, Action<Dish> pick = null)
        {
            var categories = Menu.Categories;
            return dishes.Select(dish => (Func<double, double, Tile>)((w, h) =>
            {
                var soldOut = SoldOut(dish);
                var count = lines.Where(line => line.Dish.Id == dish.Id).Sum(line => line.Quantity);
                var price = Format.Money(Cart.LowestPrice(dish));
                var off = !enabled || !dish.IsAvailable || soldOut;
                var note = !dish.IsAvailable ? Lang.T("Недоступно") : soldOut ? Lang.T("Нет в наличии") : dish.Sizes.Length > 0 ? Lang.T("от") + " " + price : price;
                var text = Kit.Stack(4, Kit.Text(dish.Name, 15).Lead(1.2).Lines(3).Centered().With(Kit.Medium), Kit.Text(note, 14, "WhiteCell").Lead(1.2).Centered().With(small => small.FontWeight = FontWeights.Normal)).With(stack => stack.VerticalAlignment = VerticalAlignment.Center);
                var inside = new Grid();
                inside.Children.Add(text.At(8, 6, 8, 6));
                if (count > 0)
                {
                    // The corner says how many are in the order.
                    inside.Children.Add(new System.Windows.Shapes.Polygon { Points = new PointCollection { new Point(0, 0), new Point(26, 0), new Point(26, 26) }, Fill = Skin.Of("Ink"), HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top });
                    inside.Children.Add(Kit.Text(count.ToString(), 11, "InkOn", true).Lead(14 / 11.0).With(mark => { mark.HorizontalAlignment = HorizontalAlignment.Right; mark.VerticalAlignment = VerticalAlignment.Top; mark.Margin = new Thickness(0, 0, 2, 0); }));
                }
                var at = Array.FindIndex(categories, known => known.Id == dish.CategoryId);
                var tile = new Tile(inside, () => (pick ?? PickDish)(dish)).Fill(Skin.Of(DishTones[Math.Max(0, at) % DishTones.Length])).Named(dish.Name + ", " + note).Off(off);
                tile.HorizontalContentAlignment = HorizontalAlignment.Stretch;
                tile.VerticalContentAlignment = VerticalAlignment.Stretch;
                tile.Padding = new Thickness(0);
                if (off) tile.Opacity = .45;
                return tile;
            })).ToList();
        }

        void PickDish(Dish dish)
        {
            if (dish.IsWeighted) ChooseWeight(dish);
            else if (dish.Sizes.Length > 0 && !dish.Configurable) ChooseSizes(dish);
            else AddDish(dish);
        }

        // ---- one line of the draft ----

        void OpenLine(CartLine line)
        {
            lineKey = line.Key;
            portions = line.Quantity.ToString();
            linePad = new NumberPad(portions, value => portions = value, false, 3);
            ShowSide(Side.Line);
        }

        void CloseLine() { lineKey = null; linePad = null; ShowSide(Side.Menu); }

        void ApplyPortions()
        {
            int count;
            if (lineKey != null) cart.SetQuantity(lineKey, int.TryParse(portions, out count) ? count : 0);
            CloseLine();
        }

        FrameworkElement LineTiles(CartLine line, bool dineIn)
        {
            var key = line.Key;
            var locked = !line.EditAllowed || !line.CancelAllowed;
            var tiles = new List<FrameworkElement> { new Tile(Lang.T("Кол-во"), null, Look.Accent), new Tile(Lang.T("Удалить"), () => { cart.SetQuantity(key, 0); CloseLine(); }, Look.Red).Off(locked) };
            if (dineIn) tiles.Add(new Tile(Lang.T("С собой"), () => cart.SetTakeaway(key, !line.Takeaway), line.Takeaway ? Look.Accent : Look.Plain).Off(!line.EditAllowed));
            tiles.Add(new Tile(Lang.T("Комментарий"), () => OpenEntry("line-comment", line.Comment ?? ""), string.IsNullOrEmpty(line.Comment) ? Look.Plain : Look.Accent).Off(!line.EditAllowed));
            if (line.Dish.Configurable || line.Choices != null) tiles.Add(new Tile(Lang.T("Добавки и состав"), () => ChooseModifiers(line, true, (choices, variant, count) => { cart.SetChoices(key, choices, variant); RenameLine(line); })).Off(locked));
            return TileBlock(tiles, 2, 8);
        }

        /// <summary>New additions change what the line is known by: its tiles stay open.</summary>
        void RenameLine(CartLine line) { if (lineKey != null && cart.Draft.Lines.Contains(line)) lineKey = line.Key; shell.Invalidate(); }

        /// <summary>Tiles in even rows over the whole height, filled up with empty ones to at least so many.</summary>
        static FrameworkElement TileBlock(List<FrameworkElement> tiles, int columns, int least)
        {
            while (tiles.Count < least || tiles.Count % columns != 0) tiles.Add(new Border { Background = Skin.Of("Tile") });
            var rows = tiles.Count / columns;
            for (var index = 0; index < tiles.Count; index++)
            {
                // The block has round corners at the bottom only: a heading stands over it.
                var corners = new CornerRadius(0, 0, index == tiles.Count - 1 ? Skin.Radius : 0, index == columns * (rows - 1) ? Skin.Radius : 0);
                if (tiles[index] is Tile button) { button.Corners = corners; button.MinHeight = 0; }
                else ((Border)tiles[index]).CornerRadius = corners;
            }
            return new Cells(columns, tiles) { Fills = true };
        }

        // ---- the search and the comments ----

        void OpenEntry(string kind, string text)
        {
            entry = kind;
            entryField = Kit.Search(text, value => shell.Invalidate());
            entryField.MaxLength = kind == "search" ? 60 : 300;
            entryField.Tag = "own";
            entryField.Loaded += (sender, e) => { var box = (TextBox)sender; box.Focus(); };
            entryField.CaretIndex = text.Length;
            var field = entryField;
            entryKeys = Keyboard.For(() => field);
            shell.Invalidate();
        }

        void CloseEntry() { entry = null; entryField = null; entryKeys = null; shell.Invalidate(); }

        void SaveComment()
        {
            var text = entryField.Text.Trim();
            if (entry == "line-comment") { if (lineKey != null) cart.SetLineComment(lineKey, text); }
            else cart.SetComment(text);
            CloseEntry();
        }

        FrameworkElement BuildEntry()
        {
            var searching = entry == "search";
            var ofLine = entry == "line-comment";
            var line = lineKey == null ? null : cart.Find(lineKey);
            var title = searching ? orderTitle : ofLine && line != null ? line.Name : Lang.T("Комментарий к заказу");
            var hint = searching ? "Поиск блюда" : ofLine ? "Например: без лука, поострее" : "Например: без лука, гость торопится";
            var holder = entryField.Parent as Grid ?? Kit.Hinted(entryField, Lang.T(hint));
            var field = entryField;
            var top = Kit.Row(Skin.Gap, 116, new Tile(Lang.T("Назад"), CloseEntry), 240, Kit.Info(Kit.Text(title).With(Kit.Medium), null), "*", Kit.Reuse(holder), 116, new Tile(Lang.T("Очистить"), () => { field.Text = ""; field.Focus(); }),
                116, searching ? new Tile(Kit.Icon("close"), CloseEntry).Named(Lang.T("Закрыть поиск")) : new Tile(Lang.T("Готово"), SaveComment, Look.Green));
            FrameworkElement body;
            if (searching)
            {
                var query = entryField.Text.Trim().ToLowerInvariant();
                var found = Dishes(null, query);
                body = found.Count == 0 ? (FrameworkElement)Kit.Empty(Lang.T("Ничего не найдено")) : new PagedGrid(DishCells(found, true, cart.Draft.Lines), 5, 92, dishPager.For("search:" + query));
            }
            else body = Kit.Box(Kit.Empty(entryField.Text.Length > 0 ? entryField.Text : Lang.T(ofLine ? "Комментарий увидят на кухне или в баре рядом с этим блюдом." : "Комментарий увидят кухня и бар вместе с заказом.")), "Panel");
            return Kit.Column(Skin.Gap, "Auto", top, "*", body, "Auto", Kit.Reuse(entryKeys));
        }

        // ---- a sent order: what can be done with it and with its dishes ----

        sealed class ItemRequest { public string ItemId { get; set; } public string Kind { get; set; } }

        string orderTitle = "";

        ItemRequest[] requests = new ItemRequest[0];
        string requestsKey;

        /// <summary>Which dishes the administrator has been asked about: for them the tiles are switched off.</summary>
        async void ReadPending(string orderId)
        {
            try
            {
                var answer = await server.Get<ItemRequest[]>("orders/" + orderId + "/item-cancellation-requests") ?? new ItemRequest[0];
                if (requestsKey == null || !requestsKey.StartsWith(orderId + ":", StringComparison.Ordinal)) return;
                var same = answer.Length == requests.Length && answer.All(row => requests.Any(known => known.ItemId == row.ItemId && known.Kind == row.Kind));
                requests = answer;
                if (!same) shell.Invalidate();
            }
            catch (ServerException) { }
        }

        string Requested(OrderItem item) { var row = requests.FirstOrDefault(known => known.ItemId == item.Id); return row == null ? null : row.Kind == "status" ? "status" : "cancel"; }

        FrameworkElement Details(Order order, List<OrderAction> actions)
        {
            var key = order.Id + ":" + order.UpdatedAt;
            if (requestsKey != key)
            {
                if (requestsKey == null || !requestsKey.StartsWith(order.Id + ":", StringComparison.Ordinal)) requests = new ItemRequest[0];
                requestsKey = key;
                ReadPending(order.Id);
            }
            var paid = order.Status == "paid";
            var away = Orders.Away(order);
            var qr = UnclaimedQr(order);
            var atlas = Orders.Atlas(order);
            var busy = shell.Doing("step", "claim");
            var correctable = order.Status != "paid" && order.Status != "cancelled" && order.Status != "rejected";
            var actionable = order.Items.Where(item => (correctable || paid) && !qr && !item.Inactive).ToList();
            picked.RemoveAll(id => order.Items.All(item => item.Id != id));
            var shown = order.Items.Where(item => picked.Contains(item.Id)).ToList();
            var chosen = shown.Where(actionable.Contains).ToList();
            var single = shown.Count == 1 ? shown[0] : null;
            var tiles = new List<FrameworkElement>();
            Action<string, Action, Look, bool> add = (label, click, look, off) => tiles.Add(new Tile(Kit.Text(Lang.T(label), 18).Lead(1.2).Lines(4).Centered(), click, look).Named(Lang.T(label)).Off(off || busy).With(tile => tile.Padding = new Thickness(16, 0, 16, 0)));
            if (shown.Count > 0)
            {
                bool allAway = chosen.Count > 0 && chosen.All(item => item.Takeaway), allPacked = chosen.Count > 0 && chosen.All(item => item.Packed);
                // In a delivery every dish is «с собой» already: there is nothing to switch.
                if (!away) add("С собой", () => { if (paid) AskForStatus(order, chosen); else SetTakeaway(order, chosen.Where(item => item.Takeaway == allAway).ToList(), !allAway); }, allAway ? Look.Accent : Look.Plain, chosen.Count == 0);
                if (store.Cafe.HasPackaging != false) add(allPacked ? "Упаковано" : "Упаковать", () => Pack(order, chosen.Where(item => !item.Packed).ToList()), Look.Plain, chosen.Count == 0 || allPacked);
                if (paid) add("Возврат", () => AskForRefund(order, chosen.Count == 1 ? chosen[0] : null), Look.Plain, chosen.Count != 1 && chosen.Count != actionable.Count);
                else if (!atlas) add(chosen.Count > 1 ? "Отменить блюда" : "Отменить блюдо", () => AskToCancelItems(order, chosen), Look.Red, chosen.Count == 0 || chosen.Any(item => Requested(item) == "cancel"));
                if (correctable && !away && !qr) add("Перенести на стол", () => MoveItems(order, chosen), Look.Plain, chosen.Count == 0);
                add("Выбрать все блюда", () => { picked.Clear(); picked.AddRange(actionable.Select(item => item.Id)); shell.Invalidate(); }, Look.Plain, chosen.Count == actionable.Count);
                add("Снять выбор", () => { picked.Clear(); shell.Invalidate(); }, Look.Plain, false);
            }
            else
            {
                foreach (var action in actions.Where(action => action.Key != "precheck")) add(action.Label, action.Click, action.Key == "cancel" ? Look.Red : action.Active ? Look.Accent : Look.Plain, action.Off);
                if (Rights.TakesPayment && store.CanWork && (Money.CanSplitItems(order) || Money.CanSplitAmount(order))) add("Разделить счёт", () => ChooseSplit(order), Look.Plain, false);
            }

            var facts = new List<string>();
            if (single != null)
            {
                facts.Add(Status.Fact(single.Status));
                var asked = Requested(single);
                if (asked != null) facts.Add(Lang.T(asked == "status" ? "Смена статуса запрошена" : "Отмена запрошена"));
                if (single.Packed) facts.Add(Lang.T("Упаковано"));
                foreach (var part in single.SetComponents ?? new OrderSetPart[0])
                {
                    var original = (part.OriginalNameSnapshot + " " + part.OriginalVariantNameSnapshot).Trim();
                    var final = part.Action == "replaced" && part.FinalNameSnapshot != null ? " → " + (part.FinalNameSnapshot + " " + part.FinalVariantNameSnapshot).Trim() : part.Action == "removed" ? " — " + Lang.T("убрано") : "";
                    facts.Add(original + final + (part.Quantity > 1 ? " ×" + part.Quantity : "") + (part.Action == "removed" ? "" : " · " + Status.Fact(part.Status)));
                }
                facts.Add(single.Comment);
                if (single.Inactive && !string.IsNullOrEmpty(single.RejectReason)) facts.Add(Lang.T(single.Status == "rejected" ? "Отказ" : "Причина") + ": " + single.RejectReason);
            }
            else if (shown.Count == 0)
            {
                if (app.Offline.Keeps(order.Id)) facts.Add(Lang.T("Заказ сохранён на этом компьютере и ещё не отправлен на сервер."));
                if (qr) facts.Add(Lang.T("Этот QR-заказ видят все официанты. Нажмите «Взять заказ», чтобы закрепить его за собой."));
                if (away) facts.Add(string.Join(" · ", new[] { string.IsNullOrEmpty(order.DeliveryAddress) ? order.PickupTime : order.DeliveryAddress, order.DeliveryCustomerName, order.DeliveryCustomerPhone }.Where(text => !string.IsNullOrEmpty(text))));
                if (order.DeliveryFee > 0) facts.Add(Lang.T("Доставка") + ": " + Format.Money(order.DeliveryFee.Value));
                foreach (var pack in order.PackagingCharges ?? new PackagingCharge[0]) facts.Add(Lang.T("Упаковка") + ": " + pack.Name + " × " + Format.Number(pack.Quantity) + " · " + Format.Money(pack.Amount));
                if (paid) facts.Add(Lang.T("Заказ оплачен. Выберите блюда слева, чтобы упаковать их, отправить заявку на смену статуса или возврат."));
                else if (actionable.Count > 0) facts.Add(Lang.T(atlas ? "Выберите блюда слева, чтобы упаковать их. Состав заказа Atlas меняют в Atlas, отменить можно весь заказ." : away ? "Выберите блюда слева, чтобы упаковать или отменить их."
                    : "Выберите блюда слева, чтобы упаковать их, отменить или отметить «С собой»."));
            }
            var said = facts.Where(fact => !string.IsNullOrEmpty(fact)).Select(fact => (UIElement)Kit.Wrap(fact, 14, "Soft")).ToList();
            var head = single != null ? single.Title + " ×" + single.Quantity + " · " + Format.Money(single.FinalPrice)
                : shown.Count > 0 ? Lang.T("Выбрано блюд") + ": " + shown.Count + " · " + Format.Money(shown.Sum(item => item.FinalPrice)) : Lang.T("Действия с заказом");
            var bill = actions.FirstOrDefault(action => action.Key == "precheck");
            var block = Kit.Column(2, "Auto", Kit.Head(head), "Auto", said.Count == 0 ? null : Kit.Box(Kit.Scroll(Kit.Stack(2, said)), "Dark", 14, 0).With(box => { box.Padding = new Thickness(14, 8, 14, 8); box.MaxHeight = Math.Max(120, shell.ActualHeight * .22); }), "*", TileBlock(tiles, 3, 6));
            return Kit.Column(Skin.Gap, "*", block, "Auto", Kit.Row(Skin.Gap, 118, bill == null ? null : ActionTile(bill), "*", NextStep(order, busy)));
        }

        /// <summary>The cook has lost the paper, or it did not come out: the whole order is printed for him again.</summary>
        void RepeatTickets(Order order)
        {
            shell.Do("tickets", async () =>
            {
                await app.Desk.RepeatTickets(order);
                shell.Say(Lang.T("Бегунок отправлен на печать"), Note.Success);
            });
        }

        // ---- the next step of the order ----

        string coolOrder;
        DateTime coolUntil;

        /// <summary>After a step the tile counts five seconds down: a second touch must not make the next one too.</summary>
        void CoolDown()
        {
            if (coolOrder == null) return;
            if (DateTime.Now >= coolUntil) coolOrder = null;
            shell.Invalidate();
        }

        FrameworkElement NextStep(Order order, bool busy)
        {
            Func<string, Action, FrameworkElement> act = (label, click) =>
            {
                var cooling = coolOrder == order.Id && DateTime.Now < coolUntil;
                return new Tile(cooling ? Math.Ceiling((coolUntil - DateTime.Now).TotalSeconds).ToString("0") : busy ? Kit.Spinner() : (object)Lang.T(label),
                    () => { coolOrder = order.Id; coolUntil = DateTime.Now.AddSeconds(5); click(); }, Look.Accent).Off(busy || cooling);
            };
            Func<string, FrameworkElement> state = text => Kit.Label(Lang.T(text));
            var status = order.Status;
            bool delivery = order.Source == "delivery", pickup = order.Source == "pickup";
            Func<FrameworkElement> handOut = () =>
            {
                var courier = delivery && !app.Desk.ByItself(order) && (!string.IsNullOrEmpty(order.ExternalOrderId) || !string.IsNullOrEmpty(order.DeliveryAddress));
                return act(courier ? "Передать курьеру" : delivery || pickup ? "Выдать заказ" : "Вынес гостям", () => Step(order, courier ? "picked-up" : "served"));
            };
            if (UnclaimedQr(order)) return new Tile(busy ? Kit.Spinner() : (object)Lang.T("Взять заказ"), () => Claim(order), Look.Accent).Off(busy);
            if (Orders.Atlas(order) && pickup && status == "ready") return act("Выдан клиенту", () => Step(order, "atlas-complete"));
            if (Orders.Atlas(order) && delivery && new[] { "ready", "picked_up", "served", "waiting_payment" }.Contains(status))
                return state(status == "ready" ? "Ждёт курьера Atlas" : status == "picked_up" ? "Курьер Atlas везёт заказ" : order.ExternalPayment == "courier" ? "Ждёт оплаты от курьера" : "Закроется, когда курьер отметит доставку");
            // The stations with paper tickets only mark nothing ready: their dishes are served without waiting for the kitchen.
            var tickets = Stages.Tickets(order, app.Desk.Cooks(order));
            if (tickets.Any && Orders.Atlas(order)) return act("Заказ готов", () => Step(order, "tickets-ready"));
            if (tickets.Servable && !Orders.Atlas(order)) return handOut();
            var ready = order.Items.Any(item => item.PrepStation != "none" && item.Status == "ready");
            if (!delivery && !pickup && ready && !new[] { "paid", "cancelled", "rejected", "waiting_payment", "picked_up", "served", "ready" }.Contains(status)) return act("Забрал с кухни", () => Step(order, "picked-up"));
            if (status == "ready") return handOut();
            if (status == "sent_to_kitchen" || status == "accepted_by_kitchen" || status == "cooking" || status == "partially_rejected") return Kit.Label(Status.Order(status) + " - " + Lang.T("ожидаем кухню"));
            if (status == "picked_up") return act(delivery ? "Отметить доставленным" : "Вынес гостям", () => Step(order, "served"));
            if (status == "served") return state(order.Items.Any(item => !item.Inactive) && order.Items.All(item => item.Inactive || item.Status == "served") ? "Подан гостям" : "Есть неподанные блюда");
            return state(status == "waiting_payment" ? "Ожидает оплаты" : status == "rejected" ? "Кухня отказала в заказе" : Status.Order(status));
        }

        // ---- the kitchen has refused some of the dishes ----

        static bool NeedsDecision(Order order) { return order.Status == "partially_rejected" && order.RequiresWaiterDecision; }

        /// <summary>The panel instead of the actions of an order (PartialRejectionPanel in frontend/src/features/waiter/OrderPanel.tsx).</summary>
        FrameworkElement Decision(Order order)
        {
            var busy = shell.Doing("step", "replace");
            var active = order.Items.Where(item => !item.Inactive).ToList();
            var refused = order.Items.Where(item => item.Status == "rejected" && (string.IsNullOrEmpty(item.RejectionDecision) || item.RejectionDecision == "pending")).ToList();
            Func<string, UIElement> heading = text => Edu.Word(Lang.T(text), 15, 18.75, "EduText", 600);
            Func<string, double, double, string, int, FrameworkElement> right = (text, size, line, ink, weight) => Edu.Word(text, size, line, ink, weight).With(block => { block.HorizontalAlignment = HorizontalAlignment.Right; block.VerticalAlignment = VerticalAlignment.Center; });
            Func<UIElement, string, string, UIElement> card = (child, back, line) => Edu.Card(child, new Thickness(12, 8, 12, 8), back, line, 8);
            Func<string, string, string, string, Action, Tile> small = (text, ink, line, under, click) => new Tile(Edu.Word(Lang.T(text), 13, 16.25, null, 600), click, Look.Bare).Named(Lang.T(text)).Inks(ink).Backs(null, under).Edges(line, line).Fades(.5).Off(busy)
                .With(tile => { tile.MinHeight = 0; tile.Height = 32; tile.Padding = new Thickness(14.8, 0, 14.8, 0); tile.Corners = new CornerRadius(8); });
            var head = new Border
            {
                Padding = new Thickness(4, 2, 4, 6), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 0, 0, 1),
                Child = Kit.Row(8, "*", Kit.Side(8, Edu.Word(Lang.T("Заказ") + " " + Format.OrderNumber(order.OrderNumber), 20, 25, "EduText", 600), Edu.Word(Format.Place(order), 14, 17.5, "EduMuted").With(text => text.Margin = new Thickness(0, 4.8, 0, 0))),
                    "Auto", new Border { Background = Skin.Of("EduTintRed5"), BorderBrush = Skin.Of("EduLineRed"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(8), Padding = new Thickness(10, 4, 10, 4), VerticalAlignment = VerticalAlignment.Center, Child = Edu.Word(Lang.T("Отказ кухни"), 12, 15, "EduDanger", 500) }),
            };
            var warning = new Border
            {
                Background = Skin.Of("EduTintWarn"), BorderBrush = Skin.Of("EduLineWarn"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(8), Padding = new Thickness(12, 8, 12, 8),
                Child = Kit.Row(10, "Auto", Kit.Icon("warning", 22, "EduWarning", 2), "*", Edu.Words(Lang.T("Кухня отказала часть заказа. Решите по каждой отказанной позиции."), 13, 20, "EduWarning").With(text => text.VerticalAlignment = VerticalAlignment.Center)),
            };
            var body = Kit.Stack(12,
                Kit.Stack(8, heading("1. Активные блюда"), active.Count == 0 ? null : Kit.Stack(8, active.Select(item => card(Kit.Row(12, "*", Edu.Word(item.Title, 15, 18.75, "EduText", 500).With(text => text.VerticalAlignment = VerticalAlignment.Center),
                    36, right("×" + item.Quantity, 13, 16.25, "EduMuted", 400), 72, right(Format.Money(item.FinalPrice), 16, 20, "EduText", 600)), "EduCard", "EduBorder")))),
                Kit.Stack(8, heading("2. Требуют решения"), refused.Count == 0 ? null : Kit.Stack(8, refused.Select(item => card(Kit.Stack(8,
                    Kit.Row(12, "*", Edu.Word(item.Title, 14, 17.5, "EduMuted", 500).With(text => { text.TextDecorations = TextDecorations.Strikethrough; text.VerticalAlignment = VerticalAlignment.Center; }),
                        32, right("×" + item.Quantity, 13, 16.25, "EduText", 600), 64, right(Format.Money(item.FinalPrice), 15, 18.75, "EduText", 600), "Auto", right(Lang.T("Отказано"), 12, 15, "EduDanger", 500)),
                    Kit.Side(8, small("Заменить", "Link", "EduLink", "EduTint", () => StartReplacing(order, item)), small("Убрать", "EduDanger", "EduLineRed60", "EduTintRed5", () => RemoveRejected(order, item)))), "EduTintRed4", "EduLineRed")))),
                new Border { Padding = new Thickness(0, 12, 0, 12), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 1, 0, 1), Child = Kit.Row(0, "*", Edu.Word(Lang.T("Итого"), 15, 18.75, "EduText", 500).With(text => text.VerticalAlignment = VerticalAlignment.Center), "Auto", Edu.Word(Format.Money(active.Sum(item => item.FinalPrice)), 22, 27.5, "EduText", 600)) },
                Kit.Stack(8, heading("3. Решение"), warning,
                    new Tile(busy ? (UIElement)Kit.Spinner() : Edu.Word(Lang.T("Продолжить без отказанных блюд"), 15, 18.75, null, 600), () => Step(order, "resolve-partial-rejection", "Заказ продолжен без отказанного блюда"), Look.Bare).Named(Lang.T("Продолжить без отказанных блюд")).Inks("White").Backs("EduPrimary", "EduHover").Off(busy)
                        .With(tile => { tile.MinHeight = 0; tile.Height = 44; tile.Corners = new CornerRadius(12); }),
                    new Tile(Edu.Word(Lang.T("Отменить весь заказ"), 14, 17.5, null, 500), () => CancelAfterRefusal(order), Look.Bare).Named(Lang.T("Отменить весь заказ")).Inks("EduDanger").Backs(null, "EduTintRed5").Fades(.5).Off(busy)
                        .With(tile => { tile.MinHeight = 0; tile.Height = 36; tile.Corners = new CornerRadius(12); })));
            return new Border { Background = Skin.Of("Panel"), CornerRadius = new CornerRadius(Skin.Radius),
                Child = new Border { Background = Skin.Of("EduCard"), Margin = new Thickness(12, 10, 12, 10), Child = Kit.Column(0, "Auto", head, "*", Kit.Scroll(body.At(4, 10, 4, 10))) } };
        }

        // ---- cancelling and marking dishes ----

        void AskToCancelItems(Order order, List<OrderItem> items)
        {
            if (items.Count == 0) return;
            var lines = CancelLine.Of(items);
            if (!Rights.Operation("cancelItems") || (!Rights.Owner && items.Any(item => !Stages.Item(order, item, true, store.Policies).Allowed))) { CallAdministrator(order, lines); return; }
            var many = items.Any(item => item.Quantity > 1);
            Reasons(items.Count > 1 ? "Отменить блюда" : "Действие с блюдом", () => items.Count > 1 ? "Отменить блюда" : lines[0].Part ? lines[0].Say("Отменить {count} из {total}") : "Отменить блюдо",
                reason => CancelItems(order, lines, reason), redraw => (many ? Portions(lines, redraw) : ItemRows(items)).At(0, 0, 0, 12), false);
        }

        /// <summary>«Сколько отменить?»: − N + at each dish there are several of.</summary>
        static FrameworkElement Portions(List<CancelLine> lines, Action redraw)
        {
            var all = Edu.WordButton(Lang.T("Все"), () => { foreach (var line in lines) line.Quantity = line.Item.Quantity; redraw(); }, 14, 20, 8).Off(lines.All(line => !line.Part)).With(tile => tile.Margin = new Thickness(0, -8, -8, -8));
            return Kit.Stack(8, Kit.Row(12, "*", Edu.Said(Lang.T("Сколько отменить?"), true).With(text => text.VerticalAlignment = VerticalAlignment.Center), "Auto", all), Kit.Stack(8, lines.Select(line =>
            {
                var item = line.Item;
                Action<int> change = by => { line.Quantity += by; redraw(); };
                var name = Kit.Stack(0, Kit.Text(item.Title, 15, "EduText").Lead(1.4).With(Kit.Medium), Kit.Text("×" + item.Quantity + " · " + Format.Money(item.FinalPrice), 14, "EduMuted").Lead(20 / 14.0)).With(stack => stack.VerticalAlignment = VerticalAlignment.Center);
                return (UIElement)new Border { MinHeight = 60, Background = Skin.Of("Tile"), CornerRadius = new CornerRadius(6), Padding = new Thickness(14, 4, 4, 4), Child = item.Quantity == 1 ? (UIElement)name
                    : Kit.Row(12, "*", name, "Auto", StepTile("−", Lang.T("Меньше") + ": " + item.Title, line.Quantity <= 1, () => change(-1)),
                        28, Kit.Text(line.Quantity.ToString(), 17, "EduText", true).Centered().With(count => count.VerticalAlignment = VerticalAlignment.Center), "Auto", StepTile("+", Lang.T("Больше") + ": " + item.Title, !line.Part, () => change(1))) };
            }).ToArray()));
        }

        /// <summary>The dishes a window is about.</summary>
        /// <param name="flat">In a flat window of the till: a black block instead of a card.</param>
        static FrameworkElement ItemRows(IEnumerable<OrderItem> items, bool flat = false)
        {
            var rows = Kit.Stack(4, items.Select(item => (UIElement)Kit.Row(12, "*", Kit.Text(item.Title, 15, "EduText").Lead(flat ? 20 / 15.0 : 1.25).With(Kit.Medium).With(name => { if (!flat) name.VerticalAlignment = VerticalAlignment.Top; }), "Auto", Kit.Text("×" + item.Quantity + " · " + Format.Money(item.FinalPrice), flat ? 15 : 14, "EduMuted").Lead(flat ? 20 / 15.0 : 20 / 14.0))));
            if (flat) return Edu.Card(rows, new Thickness(12, 10, 12, 10), "Bg", null, 6);
            var list = Kit.Scroll(rows);
            list.MaxHeight = 192;
            return Edu.Card(list, new Thickness(12, 8, 12, 8), "EduBack");
        }

        /// <summary>A paid order: the administrator confirms «с собой», the sum of the receipt does not change.</summary>
        void AskForStatus(Order order, List<OrderItem> items)
        {
            var dialog = new Dialog(shell, Lang.T("Заявка на смену статуса")) { Width = Dialog.Small, Lives = false };
            dialog.Body = () => Kit.Stack(12, ItemRows(items), Kit.Row(8, new[] { false, true }.SelectMany(takeaway =>
            {
                var changed = items.Where(item => item.Takeaway != takeaway).ToList();
                var now = changed.Count == 0;
                return new object[] { "*", Edu.Btn(takeaway ? "С собой" : "В заведении", () =>
                {
                    if (now) { dialog.Close(); return; }
                    dialog.Run(async () =>
                    {
                        await server.Post("orders/" + order.Id + "/item-status-requests", new Body().With("itemIds", changed.Select(item => item.Id).ToList()).With("takeaway", takeaway), true);
                        ReadPending(order.Id);
                        Finish(dialog, ItemsLabel(changed) + ": " + Lang.T("заявка на смену статуса отправлена"));
                    });
                }, Look.Second).With(tile => { if (now) tile.Ring("EduLink", 1).Inks("Link").Backs("EduTint", "EduTint"); else tile.Inks("EduSecond").Backs(null, null); }) };
            }).ToArray()), Edu.Small(Lang.T("Заказ оплачен: администратор подтвердит смену статуса. Сумма чека не изменится."), "EduMuted"));
            dialog.Open();
        }
    }
}
