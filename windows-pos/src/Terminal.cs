using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>A screen that stands in place of the till's own until it is closed: moving a table, a report, the archive.</summary>
    interface IPage
    {
        FrameworkElement Build();
        bool Press(Key key);
    }

    /// <summary>
    /// The till of a signed-in employee: which order is on the screen and what happens to it. The flow is that of the
    /// terminal on a wide screen (frontend/src/features/waiter/WaiterApp.tsx); the screens are in ui/.
    /// </summary>
    sealed partial class Terminal
    {
        const int UndoSeconds = 6;
        static readonly string[] Printable = { "sent_to_kitchen", "accepted_by_kitchen", "cooking", "ready", "picked_up", "partially_rejected", "served", "waiting_payment" };

        enum Tab { Orders, Order, Profile }

        sealed class Cancelling { public Order Order; public string Reason; public DateTime Deadline; }
        TextBlock undoLeft;
        bool cutOff;
        sealed class Replacement { public Order Order; public OrderItem Item; }

        readonly App app;
        readonly Shell shell;
        readonly Store store;
        readonly Cart cart;
        readonly Server server;

        Tab tab = Tab.Orders;
        /// <summary>The order opened from the board; the draft of its table goes with it.</summary>
        string viewingId, checkId;
        Replacement replacement;
        Cancelling cancelling;
        IPage page;
        string returnTable;
        string newKey = NewKey(), deliveryKey = NewKey(), addKey = NewKey();
        bool closed, askedForShift;

        public Terminal(App app)
        {
            this.app = app;
            shell = app.Shell;
            store = app.Store;
            cart = app.Cart;
            server = app.Server;
            StartOrderScreen();
        }

        static string NewKey() { return Guid.NewGuid().ToString(); }

        Rights Rights { get { return store.Rights; } }

        public void Close()
        {
            closed = true;
            // Whoever leaves the till has decided: the order is cancelled though the seconds have not run out.
            if (cancelling != null) { var last = cancelling; cancelling = null; Commit(last); }
        }

        /// <summary>Every second.</summary>
        public void Tick(int seconds)
        {
            Listen();
            CoolDown();
            (page as OrdersPage)?.Beat();
            if (elapsed != null) elapsed.Text = Elapsed();
            if (seconds % 60 == 0) shell.Invalidate();
        }

        /// <summary>The strip above the screen: the live connection has been away for longer than a moment.</summary>
        public void Listen()
        {
            var away = app.Live.Lost != null && DateTime.Now - app.Live.Lost > TimeSpan.FromSeconds(20);
            if (away == cutOff) return;
            cutOff = away;
            shell.Invalidate();
        }

        // ---- which order is on the screen ----

        Order AtTable { get { var chosen = store.Find(checkId); return chosen != null && !Orders.Away(chosen) && chosen.Table.Id == cart.TableId && Open(chosen) ? chosen : store.AtTable(cart.TableId); } }

        static bool Open(Order order) { return order.Status != "paid" && order.Status != "cancelled"; }

        /// <summary>The sent order the draft belongs to.</summary>
        Order Active { get { return cart.TableId != null ? AtTable : cart.DeliveryOrderId != null ? store.Orders.FirstOrDefault(order => order.Id == cart.DeliveryOrderId) : null; } }
        Order Viewing { get { return store.Find(viewingId); } }
        Order Shown { get { return Viewing ?? Active; } }
        Table SelectedTable { get { return store.FindTable(cart.TableId); } }
        bool NewDelivery { get { return cart.Delivery && cart.DeliveryOrderId == null; } }
        bool Editing { get { return cart.EditingOrderId != null && Active != null && Active.Id == cart.EditingOrderId; } }
        Order MenuOrder { get { return replacement != null ? replacement.Order : Active; } }
        string MenuSource { get { return MenuOrder != null ? MenuOrder.OrderSourceId : cart.Draft.SourceId; } }
        Menu Menu { get { return store.MenuFor(MenuSource, MenuSource == null || MenuOrder == null ? null : MenuOrder.Id); } }
        bool SourceConflict { get { var active = Active; return active != null && cart.Draft.Lines.Count > 0 && cart.Draft.SourceId != active.OrderSourceId; } }
        /// <summary>An Atlas order keeps what the client ordered and paid there: nothing is added to it here.</summary>
        bool CanUseMenu { get { var active = Active; return (SelectedTable != null || (NewDelivery ? Rights.CreatesDelivery : cart.Delivery && active != null)) && !(active != null && Orders.Atlas(active)); } }

        /// <summary>A waiter without the right to see every order: tables of others show only as taken.</summary>
        string TableViewer { get { return store.User == null || Rights.SeesAll || store.User.Role != "WAITER" ? null : store.User.Id; } }

        static bool Foreign(Table table, string viewer) { return viewer != null && table.Status != "free" && table.OccupiedBy != null && table.OccupiedBy.Id != viewer; }
        static string TableStatus(Table table, string viewer) { return Foreign(table, viewer) ? "occupied" : table.Status; }

        static bool NeedsAttention(Order order) { return order.RequiresWaiterDecision || order.Status == "ready" || order.Status == "rejected"; }
        static bool UnclaimedQr(Order order) { return order.Source == "qr" && order.Waiter == null; }
        int AttentionCount { get { return store.Orders.Count(NeedsAttention); } }

        List<Order> RelatedChecks(Order order)
        {
            if (order == null || order.Status == "paid" || Orders.Away(order)) return new List<Order>();
            return store.Orders.Where(known => Orders.Family(known) == Orders.Family(order)).ToList();
        }

        /// <summary>Drafts that no longer match the orders are put right before the screen is drawn.</summary>
        void Settle()
        {
            var active = Active;
            var draft = cart.Draft;
            if (active != null && draft.Lines.Count == 0 && draft.SourceId != active.OrderSourceId) cart.SetSource(active.OrderSourceId);
            // Dishes of an order belong to its open edit only: when that has ended they are never sent as additions.
            if (!Editing && (cart.EditingOrderId == null || active != null) && draft.Lines.Any(line => line.OrderItemId != null)) cart.DropSent();
            cart.GuestMode = store.Cafe != null && store.Cafe.GuestSystem;
            if (tab == Tab.Order && Shown == null && !CanUseMenu) { tab = Tab.Orders; viewingId = null; }
        }

        // ---- going from screen to screen ----

        public FrameworkElement Build()
        {
            if (!store.Ready) return app.Waiting(store.Problem == null ? null : Lang.T(store.Problem));
            Settle();
            shell.Keys = PressKey;
            var gate = (Rights.NeedsShift && !store.CanWork || shiftGate != null && shiftGate.Busy) && tab != Tab.Profile;
            if (!gate) shiftGate = null;
            var own = page != null && !gate || tab == Tab.Profile || tab == Tab.Order && !gate;
            // The archive starts anew every time it is opened; without a shift the checks can still be looked at.
            if (own || board != Board.Archive) archive = null;
            else if (archive == null) archive = new Archive(this);
            var screen = page != null && !gate ? page.Build() : tab == Tab.Profile ? BuildProfile() : tab == Tab.Order && !gate ? BuildOrder() : archive != null ? archive.Build() : BuildBoard(gate);
            AskForCashShift(gate);
            return Frame(screen);
        }

        bool PressKey(Key key)
        {
            if (page != null) return page.Press(key);
            return tab == Tab.Order ? OrderKey(key) : tab == Tab.Orders && archive == null && BoardKey(key);
        }

        /// <summary>The screen with what hangs over it: no connection above, the order being cancelled below.</summary>
        FrameworkElement Frame(FrameworkElement screen)
        {
            var layers = new Grid();
            layers.Children.Add(Kit.Column(0, "Auto", OfflineStrip(), "Auto", PrinterStrip(), "Auto", RequestsStrip(), "*", screen.At(Skin.Gap + .02, Skin.Gap + .02, Skin.Gap - .02, Skin.Gap - .02)));
            if (cancelling == null) return layers;
            var icon = new Image { Source = new System.Windows.Media.Imaging.BitmapImage(new Uri("pack://application:,,,/assets/undo.png")), Width = 48, Height = 48 };
            System.Windows.Media.RenderOptions.SetBitmapScalingMode(icon, System.Windows.Media.BitmapScalingMode.HighQuality);
            undoLeft = Edu.Word(Left(), 13, 18.2, "EduDanger", 600);
            var card = new Border
            {
                Width = 672, Height = 77.6, Background = Skin.Of("EduCard"), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(16),
                HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Bottom, Margin = new Thickness(.02, 0, 0, 24), Padding = new Thickness(20, 0, 20, 0),
                Child = Kit.Row(0, "Auto", icon.At(0, 0, 14, 0),
                    "*", Kit.Stack(0, Edu.Word(Format.OrderNumber(cancelling.Order.OrderNumber) + " · " + Format.Place(cancelling.Order) + " — " + Lang.T("отмена заказа"), 15, 21, "EduText", 600).With(text => text.TextTrimming = TextTrimming.CharacterEllipsis),
                        Kit.Row(0, "Auto", Edu.Word(Lang.T("Отменится через") + " ", 13, 18.2, "EduMuted"), "Auto", undoLeft)).With(lines => lines.VerticalAlignment = VerticalAlignment.Center),
                    "Auto", new Tile(Edu.Word(Lang.T("Вернуть"), 14, 20, null, 600), () => { cancelling = null; shell.Say(Lang.T("Отмена заказа отменена")); shell.Invalidate(); }, Look.Bare).Named(Lang.T("Вернуть")).Ring("EduLink", 1).Inks("EduLink").Backs("EduCard", "EduTint")
                        .With(tile => { tile.MinHeight = 0; tile.Height = 37.6; tile.Padding = new Thickness(20.8, 0, 20.8, 0); tile.Corners = new CornerRadius(12); tile.VerticalAlignment = VerticalAlignment.Center; }).At(14, 0, 0, 0)),
            };
            layers.Children.Add(Kit.Shadow(card));
            layers.Children.Add(card);
            return layers;
        }

        string Left() { return Math.Max(0, (int)Math.Ceiling((cancelling.Deadline - DateTime.Now).TotalSeconds)).ToString("00") + " " + Lang.T("сек"); }

        /// <summary>While an order waits to be cancelled: the seconds go, then the server hears of it.</summary>
        void CountDown()
        {
            var clock = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromMilliseconds(200) };
            var mine = cancelling;
            clock.Tick += (sender, e) =>
            {
                if (cancelling != mine) { clock.Stop(); return; }
                if (undoLeft != null && undoLeft.Text != Left()) undoLeft.Text = Left();
                if (DateTime.Now < mine.Deadline) return;
                clock.Stop();
                cancelling = null;
                Commit(mine);
                shell.Invalidate();
            };
            clock.Start();
        }

        // The order screen starts anew after a page, as in the web till: a page takes its place.
        void Show(IPage next) { shell.Fold(); page = next; StartOrderScreen(); shell.Invalidate(); }
        void ClosePage() { shell.Fold(); page = null; shell.Invalidate(); }

        void Go(Tab next)
        {
            shell.Fold();
            viewingId = null;
            tab = next;
            shell.Invalidate();
        }

        string TakenByOther(string tableId)
        {
            var table = store.FindTable(tableId);
            var owner = table == null ? null : table.OccupiedBy;
            return owner != null && owner.Id != store.User.Id && !Rights.SeesAll ? owner.Name : null;
        }

        void SelectTable(string id)
        {
            var other = TakenByOther(id);
            if (other != null) { shell.Say(Lang.T("Этот стол занят другим официантом") + ": " + other, Note.Error); return; }
            viewingId = null;
            cart.EndEditing();
            cart.SelectTable(id);
            OpenOrderScreen();
        }

        void StartDelivery()
        {
            if (!Rights.CreatesDelivery || !store.CanWork) return;
            viewingId = null;
            cart.EndEditing();
            replacement = null;
            cart.SelectDelivery();
            OpenOrderScreen();
        }

        /// <summary>The draft of the order goes with it: its table's, or that of the delivery.</summary>
        void SelectCart(Order order)
        {
            checkId = order.Id;
            if (Orders.Away(order)) cart.SelectDelivery(order.Id);
            else cart.SelectTable(order.Table.Id);
        }

        void OpenOrder(Order order)
        {
            viewingId = order.Id;
            SelectCart(order);
            OpenOrderScreen();
        }

        /// <summary>A paid order: to look at and to act on its dishes; the draft stays as it is.</summary>
        void OpenClosed(Order order)
        {
            viewingId = order.Id;
            OpenOrderScreen();
        }

        void OpenOrderScreen()
        {
            page = null;
            tab = Tab.Order;
            StartOrderScreen();
            shell.Invalidate();
        }

        /// <summary>An unsaved edit is dropped; a draft of a new order stays with its table.</summary>
        void LeaveOrder()
        {
            if (Editing)
            {
                cart.Clear();
                cart.EndEditing();
            }
            replacement = null;
            Go(Tab.Orders);
        }

        bool ReturnDraftTo(string table)
        {
            if (store.AtTable(table) == null && TakenByOther(table) == null && cart.MoveNew(table))
            {
                viewingId = checkId = null;
                OpenOrderScreen();
                return true;
            }
            shell.Say(Lang.T("Выберите свободный стол без другого черновика"), Note.Error);
            return false;
        }

        void SwitchType()
        {
            if (!Rights.CreatesDelivery || !store.CanWork || Editing || Active != null || shell.Doing("submit")) return;
            if (cart.Delivery)
            {
                if (returnTable != null && store.FindTable(returnTable) != null && ReturnDraftTo(returnTable)) return;
                PickTable();
                return;
            }
            var from = cart.TableId;
            if (!cart.MoveNew(null)) { shell.Say(Lang.T("Сначала оформите текущий заказ вне зала"), Note.Error); return; }
            returnTable = from ?? returnTable;
            viewingId = null;
            OpenOrderScreen();
        }

        // ---- the draft ----

        bool RoundsDraft { get { var active = Active; return active != null ? Editing && active.RoundOrderTotal : store.Cafe != null && store.Cafe.RoundOrderTotal; } }

        void AddDish(Dish dish, Variant variant = null, decimal? weight = null, Choices choices = null, int quantity = 1)
        {
            if (dish.Configurable && choices == null) { ChooseModifiers(new CartLine { Dish = dish, Variant = variant, WeightGrams = weight }, false, (picked, size, count) => AddDish(dish, size, weight, picked, count)); return; }
            if (replacement != null) { Replace(new CartLine { Dish = dish, Variant = variant, WeightGrams = weight, Choices = choices }); return; }
            PickGuest();
            cart.Add(dish, variant, weight, choices, quantity);
        }

        void AddSet(Dish set, List<SetChoice> parts, Choices choices = null)
        {
            if (set.Configurable && choices == null) { ChooseModifiers(new CartLine { Dish = set, Set = parts }, false, (picked, size, count) => AddSet(set, parts, picked)); return; }
            if (replacement != null) { Replace(new CartLine { Dish = set, Set = parts, Choices = choices, LineId = "set-replacement" }); return; }
            PickGuest();
            cart.AddSet(set, parts, choices);
        }

        /// <summary>The menu adds to the guest shown as current: it is written down when a dish is added.</summary>
        void PickGuest()
        {
            if (!cart.GuestMode || cart.TableId == null) return;
            var guest = cart.CurrentGuest(cart.GuestsAt(SentItems));
            if (cart.Draft.Guest != guest) cart.SetGuest(guest);
        }

        IEnumerable<OrderItem> SentItems { get { var order = Shown; return order == null || Editing ? new OrderItem[0] : order.Items; } }

        void Stations(out bool kitchen, out bool bar)
        {
            var categories = Menu.Categories.ToDictionary(category => category.Id, category => category.PrepStation);
            kitchen = bar = false;
            foreach (var line in cart.Draft.Lines)
            {
                string station = line.Dish.PrepStation, own;
                if (string.IsNullOrEmpty(station)) station = line.Dish.CategoryId != null && categories.TryGetValue(line.Dish.CategoryId, out own) && own != null ? own : "kitchen";
                if (station == "kitchen") kitchen = true;
                else if (station != "none") bar = true;
            }
        }

        string SaveLabel
        {
            get
            {
                if (Editing) return Lang.T("Сохранить изменения");
                if (Active != null) return Lang.T("Добавить к заказу");
                if (NewDelivery) return Lang.T("Отправить заказ");
                bool kitchen, bar;
                Stations(out kitchen, out bar);
                return Lang.T(cart.Draft.Lines.Count > 0 && !kitchen && !bar ? "Добавить в заказ" : kitchen ? "Отправить на кухню" : "Отправить в бар");
            }
        }

        void Submit()
        {
            if (!store.CanWork) { shell.Say(Lang.T("Сначала начните смену в профиле."), Note.Error); return; }
            if (SourceConflict) { shell.Say(Lang.T("Очистите черновик, чтобы добавить позиции в открытый заказ."), Note.Error); return; }
            if (Editing) { SaveEdit(); return; }
            var lines = cart.Draft.Lines.Where(line => line.OrderItemId == null).ToList();
            if (!CanUseMenu || lines.Count == 0) return;
            bool kitchen, bar;
            Stations(out kitchen, out bar);
            var nothingToPrepare = !kitchen && !bar;
            var active = Active;
            var delivery = NewDelivery;
            var table = cart.TableId;
            var draft = cart.Draft;
            shell.Do("submit", async () =>
            {
                if (active != null)
                {
                    var updated = await app.Desk.Add(active, lines, addKey);
                    addKey = NewKey();
                    Sent(draft, lines);
                    store.Put(updated);
                    shell.Say(Lang.T(nothingToPrepare ? "Позиции добавлены в заказ" : "Заказ отправлен на кухню"));
                }
                else
                {
                    var created = await app.Desk.Create(lines, draft, delivery ? null : store.FindTable(table), delivery ? deliveryKey : newKey);
                    if (delivery) deliveryKey = NewKey();
                    else newKey = NewKey();
                    Sent(draft, lines);
                    store.Put(created);
                    shell.Say(Lang.T(delivery || nothingToPrepare ? "Заказ создан" : "Заказ отправлен на кухню"), Note.Success);
                    if (delivery) cart.Deselect();
                    board = Board.Orders;
                    Go(Tab.Orders);
                }
                store.Refresh(Part.Tables);
            });
        }

        /// <summary>The dishes are at the server; whatever was picked while it answered stays in the draft.</summary>
        void Sent(Draft draft, List<CartLine> lines)
        {
            if (cart.Draft != draft) { draft.Lines.RemoveAll(lines.Contains); return; }
            if (draft.Lines.All(lines.Contains)) cart.Clear();
            else { draft.Lines.RemoveAll(lines.Contains); shell.Invalidate(); }
        }

        // ---- editing a sent order ----

        void StartEdit(Order order)
        {
            var allowed = Stages.Whole(order, false, store.Policies);
            if (!allowed.Allowed) { shell.Say(allowed.Reason, Note.Error); return; }
            shell.Do("edit", async () =>
            {
                var query = "dishes" + (order.OrderSourceId == null ? "" : "?orderSourceId=" + order.OrderSourceId + "&orderId=" + order.Id);
                var dishes = (await server.Get<Dish[]>(query) ?? new Dish[0]).GroupBy(dish => dish.Id).ToDictionary(same => same.Key, same => same.First());
                var configurations = new Dictionary<string, DishModifiers>();
                var items = order.Items.Where(item => !item.Inactive).ToList();
                foreach (var item in items)
                {
                    Dish dish;
                    if (item.DishId == null || !dishes.TryGetValue(item.DishId, out dish)) continue;
                    var chosen = (item.ModifierSelections != null && item.ModifierSelections.Length > 0) || (item.ExcludedIngredientIds != null && item.ExcludedIngredientIds.Length > 0);
                    var key = item.DishId + "|" + item.DishVariantId;
                    if ((dish.Configurable || chosen) && !configurations.ContainsKey(key)) configurations[key] = await Modifiers(item.DishId, item.DishVariantId, true);
                }
                var lines = items.Select(item => { DishModifiers known; configurations.TryGetValue(item.DishId + "|" + item.DishVariantId, out known); return Cart.FromItem(order, item, dishes, known, store.Policies); }).ToList();
                if (lines.Any(line => line == null))
                {
                    shell.Say(Lang.T("В заказе есть удалённое из меню блюдо. Используйте отмену отдельной позиции или обратитесь к администратору."), Note.Error);
                    return;
                }
                if (closed) return;
                viewingId = null;
                SelectCart(order);
                cart.Edit(order.Id, lines, order.Comment, order.OrderSourceId);
                OpenOrderScreen();
                shell.Say(Lang.T("Редактирование") + " " + Format.OrderNumber(order.OrderNumber));
            });
        }

        void SaveEdit()
        {
            var order = Active;
            var draft = cart.Draft;
            if (order == null || draft.Lines.Count == 0) return;
            shell.Do("submit", async () =>
            {
                var updated = await server.Patch<Order>("orders/" + order.Id, new Body().With("reason", "Изменение состава заказа").With("comment", (draft.Comment ?? "").Trim())
                    .With("items", draft.Lines.Select(line => line.ToItem()).ToList()));
                cart.Clear();
                cart.EndEditing();
                store.Put(updated);
                store.Refresh(Part.Tables);
                Go(Tab.Orders);
                shell.Say(Lang.T("Изменения сохранены"), Note.Success);
            });
        }

        // ---- cancelling ----

        bool MayCancel(Order order) { return Rights.CancelsOrders && (Rights.Owner || Stages.Whole(order, true, store.Policies).Allowed); }

        void AskToCancel(Order order)
        {
            if (!MayCancel(order)) { CallAdministrator(order, null); return; }
            Reasons("Отменить заказ?", () => "Отменить заказ", reason =>
            {
                // An earlier cancellation that is still counting down goes at once.
                if (cancelling != null) { var earlier = cancelling; cancelling = null; Commit(earlier); }
                cancelling = new Cancelling { Order = order, Reason = reason, Deadline = DateTime.Now.AddSeconds(UndoSeconds) };
                CountDown();
                Go(Tab.Orders);
            }, redraw => Kit.Stack(4, Edu.Said(Format.OrderNumber(order.OrderNumber) + " · " + Format.Place(order)), Edu.Said(Lang.T("Заказ ещё не принят кухней, поэтому он будет отменён сразу."))).At(0, 0, 0, 16), true);
        }

        /// <summary>Why it is cancelled: one of three answers, or the employee's own words.</summary>
        /// <param name="above">What is cancelled; it may be chosen there, then the window is drawn anew.</param>
        void Reasons(string title, Func<string> yes, Action<string> done, Func<Action, FrameworkElement> above, bool order, Look look = Look.Red)
        {
            var reasons = new[] { "Клиент передумал", "Ошибка официанта", "Другое" };
            var chosen = reasons[0];
            var dialog = new Dialog(shell, Lang.T(title)) { Lives = false };
            var other = Edu.Input("", value => { }, true);
            other.MaxLength = 160;
            var field = Edu.Hinted(other, Lang.T("Укажите причину"));
            dialog.Body = () => Kit.Stack(0, above(dialog.Draw), Edu.Said(Lang.T(order ? "Причина" : "Причина отмены"), true),
                Dialog.TileList(reasons.Select(reason => Edu.Option(Lang.T(reason), Kit.Text(Lang.T(reason), 0).Lead(1.4), reason == chosen, () => { chosen = reason; dialog.Draw(); if (order && reason == "Другое") { other.Focus(); shell.ShowKeys(other); } }).Left().With(tile => tile.Padding = new Thickness(12, 10, 12, 10)))).At(0, 8, 0, 0),
                chosen == "Другое" ? Kit.Reuse(field).At(0, 8, 0, 0) : null);
            Action confirm = () => { var reason = chosen == "Другое" && other.Text.Trim().Length > 0 ? other.Text.Trim() : chosen; dialog.Close(); done(reason); };
            dialog.Footer = () => order ? Dialog.Buttons("Назад", dialog.Close, yes(), confirm, look) : Edu.Btn(yes(), confirm, look, true);
            dialog.Open();
        }

        async void Commit(Cancelling what)
        {
            try
            {
                var updated = await app.Desk.Cancel(what.Order, what.Reason);
                store.Put(updated);
                shell.Say(Lang.T("Заказ отменён"), Note.Danger);
            }
            catch (ServerException error) { Refused(what.Order, error); }
            catch (Exception error) { Log.Error("cancel", error); shell.Say(Lang.T("Произошла ошибка. Попробуйте ещё раз."), Note.Error); }
            store.Refresh(Part.Tables);
        }

        void Refused(Order order, ServerException error)
        {
            if (error.Status == 403 && !closed) CallAdministrator(order, null);
            else shell.Say(Lang.T(error.Message), Note.Error);
        }

        /// <summary>The employee may not do it: the administrator is called, or gets a request for these dishes.</summary>
        void CallAdministrator(Order order, List<CancelLine> lines)
        {
            var dialog = new Dialog(shell, null) { Width = Dialog.Large, Lives = false };
            string problem = null;
            var reason = Edu.Input("", value => dialog.Draw(), true);
            reason.MaxLength = 160;
            dialog.Body = () =>
            {
                var picture = new Image { Source = new System.Windows.Media.Imaging.BitmapImage(new Uri("pack://application:,,,/assets/call-administrator.png")), Width = 330, HorizontalAlignment = HorizontalAlignment.Center };
                System.Windows.Media.RenderOptions.SetBitmapScalingMode(picture, System.Windows.Media.BitmapScalingMode.HighQuality);
                Func<Tile, Tile> large = tile => tile.With(made => { made.FontSize = 16; made.FontWeight = FontWeights.SemiBold; });
                return Kit.Stack(0, picture, Kit.Tracked(Lang.T("Недостаточно прав"), 32, "EduText", -.025, 1.4).With(line => line.HorizontalAlignment = HorizontalAlignment.Center).At(0, 8, 0, 0),
                    Kit.Wrap(lines != null ? Lang.T("Отмену блюда подтверждает администратор") + " · " + string.Join(", ", lines.Select(line => line.Item.Title))
                        : Lang.T("У вас недостаточно прав для отмены заказа. Пожалуйста, позовите администратора."), 18, "EduSecond").Lead(28 / 18.0).Centered().With(text => { text.MaxWidth = 384; text.Margin = new Thickness(0, 12, 0, 0); }),
                    lines == null ? null : Kit.Stack(12, lines.Any(line => line.Item.Quantity > 1) ? Portions(lines, dialog.Draw) : null, Kit.Stack(4, Edu.Small(Lang.T("Причина отмены")), Kit.Reuse(reason)), problem == null ? null : Edu.Small(problem, "EduDanger"),
                        Edu.Btn("Отправить заявку на отмену", () => dialog.Run(async () =>
                        {
                            problem = null;
                            try
                            {
                                foreach (var line in lines.ToList())
                                {
                                    await server.Post("orders/" + order.Id + "/items/" + line.Item.Id + "/cancellation-request", line.Told(reason.Text.Trim()), true);
                                    lines.Remove(line);
                                }
                                ReadPending(order.Id);
                                Finish(dialog, "Заявка на отмену отправлена");
                            }
                            catch (ServerException error) { problem = Lang.T(error.Message); }
                        })).Off(reason.Text.Trim().Length < 2)).At(0, 28, 0, 0),
                    large(Edu.Btn("Позвать администратора", () => dialog.Run(async () => { await server.Post("orders/" + order.Id + "/call-administrator", null, true); Finish(dialog, "Администратор вызван"); }), lines == null ? Look.First : Look.Second)).At(0, lines == null ? 28 : 12, 0, 0),
                    large(Edu.Btn("Понятно", dialog.Close, Look.Second)).With(tile => { tile.Ring("EduLink", 1).Inks("Link").Backs("EduCard", "EduTint"); tile.Margin = new Thickness(0, 12, 0, 0); })).At(32, 20, 32, 20);
            };
            dialog.Open();
        }

        /// <summary>Closes the window from inside its own request: it is still «busy» at that moment.</summary>
        void Finish(Dialog dialog, string message)
        {
            shell.Say(Lang.T(message), Note.Success);
            shell.Later(dialog.Close);
        }

        // ---- the order as the guests get it ----

        void Claim(Order order)
        {
            if (!store.CanWork) { shell.Say(Lang.T("Сначала начните смену в профиле."), Note.Error); return; }
            shell.Do("claim", async () =>
            {
                var updated = await server.Post<Order>("orders/" + order.Id + "/claim-qr", null, true);
                store.Put(updated);
                store.Refresh(Part.Tables);
                OpenOrder(updated);
                shell.Say(Lang.T("QR-заказ взят") + " · " + Format.Table(updated.Table), Note.Success);
            });
        }

        /// <summary>A step of the order: picked up, served, to payment… The answer is the order after it.</summary>
        void Step(Order order, string step, string message = null)
        {
            shell.Do("step", async () =>
            {
                var updated = step == "served" ? await app.Desk.Serve(order) : await server.Post<Order>("orders/" + order.Id + "/" + step, null, true);
                if (updated != null && updated.Id != null && updated.Items != null) store.Put(updated);
                store.Refresh(Part.Tables);
                if (message != null) shell.Say(Lang.T(message), Note.Success);
            });
        }

        void StartReplacing(Order order, OrderItem item)
        {
            replacement = new Replacement { Order = order, Item = item };
            viewingId = null;
            SelectCart(order);
            OpenOrderScreen();
            shell.Say(Lang.T("Выберите блюдо на замену") + ": " + item.Title, Note.Info);
        }

        void Replace(CartLine line)
        {
            var target = replacement;
            shell.Do("replace", async () =>
            {
                var updated = await server.Post<Order>("orders/" + target.Order.Id + "/rejected-items/" + target.Item.Id + "/replace", new Body().With("item", line.ToItem()), true);
                replacement = null;
                store.Put(updated);
                store.Refresh(Part.Tables);
                OpenOrder(updated);
                shell.Say(target.Item.Title + " " + Lang.T("заменено"), Note.Success);
            });
        }

        void RemoveRejected(Order order, OrderItem item)
        {
            shell.Do("step", async () =>
            {
                var updated = await server.Post<Order>("orders/" + order.Id + "/rejected-items/" + item.Id + "/remove", null, true);
                store.Put(updated);
                store.Refresh(Part.Tables);
                OpenOrder(updated);
                shell.Say(item.Title + " " + Lang.T("убрано из заказа"), Note.Success);
            });
        }

        void CancelAfterRefusal(Order order)
        {
            if (!MayCancel(order)) { CallAdministrator(order, null); return; }
            shell.Do("step", async () =>
            {
                try
                {
                    store.Put(await server.Post<Order>("orders/" + order.Id + "/cancel", new Body().With("reason", "Клиент отменил заказ после частичного отказа кухни"), true));
                }
                catch (ServerException error) { Refused(order, error); return; }
                cart.Clear();
                store.Refresh(Part.Tables);
                Go(Tab.Orders);
                shell.Say(Lang.T("Заказ отменён"), Note.Danger);
            });
        }

        void CancelItems(Order order, List<CancelLine> lines, string reason)
        {
            shell.Do("step", async () =>
            {
                Order updated = null;
                var done = new List<CancelLine>();
                foreach (var line in lines)
                {
                    try
                    {
                        updated = await app.Desk.CancelItem(order, line, reason);
                        done.Add(line);
                    }
                    catch (ServerException error)
                    {
                        if (error.Status == 403) CallAdministrator(order, lines.Skip(done.Count).ToList());
                        else shell.Say(Lang.T(error.Message), Note.Error);
                        break;
                    }
                }
                if (updated == null) return;
                store.Put(updated);
                store.Refresh(Part.Tables);
                picked.Clear();
                shell.Say(done.Count == 1 ? done[0].Part ? done[0].Item.Title + ": " + done[0].Say("отменено {count} из {total}") : done[0].Item.Title + " " + Lang.T("отменено") : Lang.T("Отменено блюд") + ": " + done.Count, Note.Danger);
            });
        }

        static string ItemsLabel(IList<OrderItem> items) { return items.Count == 1 ? items[0].Title : Lang.T("Блюд") + ": " + items.Count; }

        void SetTakeaway(Order order, List<OrderItem> items, bool takeaway)
        {
            if (items.Count == 0) return;
            shell.Do("step", async () =>
            {
                store.Put(await server.Patch<Order>("orders/" + order.Id + "/items-service", new Body().With("itemIds", items.Select(item => item.Id).ToList()).With("takeaway", takeaway)));
                shell.Say(ItemsLabel(items) + ": " + Lang.T(takeaway ? "с собой" : "в заведении"), Note.Success);
            });
        }

        // ---- the table ----

        void CloseTable()
        {
            var table = SelectedTable;
            if (table == null) return;
            if (Active != null)
            {
                var refusal = new Dialog(shell, Lang.T("Закрыть стол?"));
                refusal.Body = () => Edu.Said(Lang.T("У этого стола есть активный заказ. Завершите или оплатите заказ перед закрытием стола."));
                refusal.Footer = () => Edu.Btn("Понятно", refusal.Close, Look.Second);
                refusal.Open();
                return;
            }
            Dialog.Ask(shell, "Закрыть стол?", Lang.T("Вы действительно хотите закрыть стол") + " " + TableMark(table) + "?", "Закрыть стол", () => shell.Do("table", async () =>
            {
                await server.Post("tables/" + table.Id + "/close", null, true);
                store.Refresh(Part.Tables);
                cart.Deselect();
                Go(Tab.Orders);
                shell.Say(Lang.T("Стол успешно закрыт"), Note.Success);
            }));
        }

        static string TableMark(Table table) { return string.IsNullOrEmpty(table.Name) ? "№" + Format.Number(table.Number) : "«" + table.Name + "»"; }

        IEnumerable<string> TableFacts(Table table, Order order)
        {
            if (order != null) yield return Lang.T("Заказ") + " " + Format.OrderNumber(order.OrderNumber);
            yield return Lang.T("Стол") + ": " + (string.IsNullOrEmpty(table.Name) ? Format.Number(table.Number) : table.Name);
            var hall = store.HallOf(table);
            if (hall != null) yield return hall.Name;
        }

        void MoveTable()
        {
            var table = SelectedTable;
            if (table == null) return;
            Show(new TablePage(this, Lang.T("Перенести стол"), TableFacts(table, Active), Lang.T("Выберите свободный стол: заказ переедет на него целиком."), "Перенести", table.Id, "free", async target =>
            {
                var updated = await server.Post<Order>("tables/" + table.Id + "/move", new Body().With("targetTableId", target.Id), true);
                store.Refresh(Part.Tables);
                cart.SelectTable(target.Id);
                viewingId = null;
                ClosePage();
                shell.Say(Lang.T("Заказ перенесён на стол") + " " + TableMark(updated == null || updated.Table == null ? target : updated.Table), Note.Success);
            }));
        }

        void TransferTable()
        {
            var table = SelectedTable;
            if (table == null) return;
            var order = Shown;
            var facts = TableFacts(table, Active).ToList();
            if (order != null && order.Waiter != null) facts.Add(order.Waiter.Name);
            Show(new WaiterPage(this, facts, order != null && order.Waiter != null ? order.Waiter.Id : store.User.Id, async waiter =>
            {
                await server.Post("tables/" + table.Id + "/transfer", new Body().With("waiterId", waiter.Id), true);
                store.Refresh(Part.Tables);
                ClosePage();
                shell.Say(Lang.T("Стол передан официанту") + " " + waiter.Name, Note.Success);
                // A waiter who sees only their own tables has nothing more to do at this one.
                if (TableViewer != null) { cart.Deselect(); Go(Tab.Orders); }
            }));
        }

        void MoveItems(Order order, List<OrderItem> items)
        {
            Show(new MoveItemsPage(this, order, items.Select(item => item.Id), (source, target) =>
            {
                store.Put(source);
                store.Put(target);
                store.Refresh(Part.Tables);
                // The whole order has left the table: the table it is at now opens.
                var whole = source.Id == target.Id || source.Status == "cancelled";
                if (whole) { cart.SelectTable(target.Table.Id); viewingId = null; }
                OpenOrderScreen();
                shell.Say(Lang.T(whole ? "Заказ перенесён на стол" : "Блюда перенесены на стол") + " " + TableMark(target.Table), Note.Success);
            }));
        }

        // ---- the money and the paper ----

        void Pay(Order order, string split = null)
        {
            if (!Rights.TakesPayment) return;
            var foreign = store.ForeignShift(app.State.PinUserId);
            if (foreign != null)
            {
                Dialog.Ask(shell, "Чужая кассовая смена", Lang.T("Сейчас открыта кассовая смена другого кассира") + (foreign.OpenedByName == null ? "" : ": " + foreign.OpenedByName) + ". "
                    + Lang.T("Закройте её и откройте свою, чтобы принимать оплату."), "Закрыть кассовую смену", () => CashShiftForm(false));
                return;
            }
            if (order.Status == "waiting_payment") { OpenPayment(order, split); return; }
            shell.Do("pay", async () =>
            {
                var updated = await app.Desk.ToPayment(order);
                store.Put(updated);
                store.Refresh(Part.Halls);
                if (!closed) OpenPayment(updated, split);
            });
        }

        void OpenPayment(Order order, string split)
        {
            // Money goes into an open cash shift only: the drawer is counted first.
            if (Rights.CashShifts && order.FinalAmount > 0 && store.Cash != null && store.Cash.Enabled && store.Cash.Current == null) CashShiftForm(true, () => OpenPayment(order, split));
            else PaymentPage.Open(this, order, split);
        }

        /// <summary>Paid: the next check of the same table, or the board.</summary>
        void Paid(Order order)
        {
            page = null;
            var next = store.Orders.FirstOrDefault(known => known.Id != order.Id && Orders.Family(known) == Orders.Family(order));
            board = Board.Orders;
            if (next != null) OpenOrder(next);
            else Go(Tab.Orders);
        }

        void PrintOrder(Order order, bool bill)
        {
            if (Rights.Prints) shell.Do("print", () => app.Receipts.Print(order.Id, bill));
            else if (Rights.AsksToPrint) shell.Do("print", () => app.Receipts.Ask(order.Id, bill));
        }

        // ---- the lock ----

        void Lock()
        {
            shell.Do("lock", async () =>
            {
                try { await app.Lock(true); }
                catch (ServerException error)
                {
                    if (app.Offline.Alone) throw new ServerException(0, error.Message);
                    // Without the network the till cannot be locked, but it can be left.
                    AskToLeave();
                }
            });
        }

        // ---- additions of dishes, as the server gives them ----

        readonly Dictionary<string, DishModifiers> modifiers = new Dictionary<string, DishModifiers>();

        public void ForgetModifiers() { modifiers.Clear(); }

        internal async Task<DishModifiers> Modifiers(string dish, string variant, bool fresh = false)
        {
            var key = dish + "|" + variant;
            DishModifiers known;
            if (!fresh && modifiers.TryGetValue(key, out known)) return known;
            DishModifiers answer;
            var kept = app.Offline.Alone;
            if (kept) answer = app.Desk.Modifiers(dish, variant);
            else
            {
                var path = "dishes/" + dish + "/modifiers" + (variant == null ? "" : "?variantId=" + variant);
                try { answer = await (app.Offline.Able ? server.Soon<DishModifiers>(path) : server.Get<DishModifiers>(path)) ?? new DishModifiers(); }
                catch (ServerException error)
                {
                    if (error.Status != 0 || !app.Offline.Able) throw;
                    answer = app.Desk.Modifiers(dish, variant);
                    kept = true;
                }
            }
            answer.Groups = answer.Groups ?? new ModifierGroup[0];
            answer.ExcludableIngredients = answer.ExcludableIngredients ?? new Named[0];
            foreach (var group in answer.Groups) group.Options = group.Options ?? new ModifierOption[0];
            // What was kept for the hours without the server gives way to its answer.
            return kept ? answer : modifiers[key] = answer;
        }
    }
}
