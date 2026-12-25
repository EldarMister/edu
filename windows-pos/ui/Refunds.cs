using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;

namespace EduPos.Till
{
    /// <summary>
    /// «Возврат» on the till: what has been asked and given back of a check, the window that asks for another or gives the money
    /// back at once, and the requests of the waiters for whoever may answer them
    /// (frontend/src/features/refunds: TillRefund.tsx, TillRefundQueue.tsx, useRefundForm.ts, OrderRefunds.tsx).
    /// </summary>
    sealed partial class Terminal
    {
        static readonly string[] RefundReasons = { "Гость отказался", "Ошибка в заказе", "Гостю не понравилось", "Другое" };

        /// <summary>The day of the cafe, whatever the clock of the computer is set to.</summary>
        static DateTime CafeDay(string iso) { return ByCafe(iso).Date; }

        static string RefundState(string status) { return Lang.T(status == "approved" ? "Возврат оформлен" : status == "rejected" ? "Заявка на возврат отклонена" : "Ожидает подтверждения"); }

        /// <summary>How many requests wait for this till; null where the position does not answer them.</summary>
        int? RefundRequests { get { return Rights.Refunds == "manage" ? store.RefundQueue.Length : (int?)null; } }

        /// <summary>What may still be given back; a request of a waiter is only for the check of the day.</summary>
        bool Refundable(Order order, Refund[] history)
        {
            return history != null && history.All(refund => refund.Status != "pending") && order.PaymentStatus != "refunded" && order.PaymentStatus != "cancelled"
                && (Rights.Refunds == "manage" || CafeDay(order.ClosedAt ?? order.CreatedAt) == Period.Today);
        }

        // ---- the parts of the windows ----

        /// <summary>The heading of a part of a window.</summary>
        static TextBlock PartName(string text) { return Kit.Text(Lang.T(text), 14, "Muted").With(Kit.Medium); }

        /// <summary>A quiet text under something.</summary>
        static TextBlock RefundNote(string text, string ink = "Muted") { return Edu.Words(text, 14, 18.9, ink); }

        static Tile RefundButton(string text, Action click, Look look = Look.Plain) { return new Tile(Kit.Text(Lang.T(text), 17).With(Kit.Medium), click, look).Named(Lang.T(text)).With(tile => tile.MinHeight = 56); }

        /// <summary>The way back on the left, what the window is for on the right and wider.</summary>
        static FrameworkElement RefundActions(params Tile[] tiles)
        {
            var known = tiles.Where(tile => tile != null).ToList();
            return Kit.Row(Skin.Gap, known.SelectMany((tile, index) => new object[] { index > 0 && index == known.Count - 1 ? "1.6*" : "*", tile }).ToArray());
        }

        /// <summary>What stands in the way of the button under it.</summary>
        static TextBlock RefundMissing(string text, bool refusal) { return text == null ? null : Edu.Words(Lang.T(text), 15, 18.75, refusal ? "EduDanger" : "Soft").Centered().At(0, 0, 0, 10); }

        /// <summary>One refund: its name and its sum, notes under them.</summary>
        static FrameworkElement RefundCard(string name, string ink, decimal amount, IEnumerable<string> notes, Action click = null)
        {
            var lines = Kit.Stack(3, new UIElement[] { Kit.Row(12, "*", Edu.Word(name, 17, 21.25, ink, 500), "Auto", Edu.Word(Format.Money(amount), 17, 21.25, "Ink", 500).Figures()) }
                .Concat(notes.Where(note => !string.IsNullOrEmpty(note)).Select(note => (UIElement)RefundNote(note))));
            if (click == null) return new Border { Background = Skin.Of("Tile"), Padding = new Thickness(14, 12, 14, 12), Child = lines };
            return new Tile(lines, click).Left().Named(name).With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(14, 12, 14, 12); tile.Corners = new CornerRadius(0); });
        }

        static FrameworkElement RefundCards(IEnumerable<FrameworkElement> cards) { return new Cells(1, cards, 2, 0, 0, true); }

        static string RefundSubject(Refund refund) { return refund.ItemId != null && refund.Items != null && refund.Items.Length > 0 ? refund.Items[0].Quantity + " × " + refund.Items[0].Name : Lang.T("Возврат остатка заказа"); }

        /// <summary>The money of a refund by the way it was paid, and all of it.</summary>
        static Border RefundAmount(RefundQuote refund)
        {
            var lines = new List<UIElement>();
            if (refund != null) lines.AddRange((refund.PaymentParts ?? new PaymentPart[0]).GroupBy(part => part.Method).Select(same =>
                (UIElement)Kit.Row(12, "*", Edu.Word(Lang.T(Format.Method(same.Key)), 16, 20, "Muted"), "Auto", Edu.Word(Format.Money(same.Sum(part => part.Amount)), 16, 20, "Ink").Figures()).Baseline()));
            lines.Add(Kit.Row(12, "*", Edu.Word(Lang.T("К возврату"), 16, 20, "Ink", 500), "Auto", Edu.Word(refund == null ? "…" : Format.Money(refund.Amount), 28, 35, "Ink", 500).Figures()).Baseline());
            return new Border { Child = Kit.Stack(8, lines), Background = Skin.Of("Bg"), CornerRadius = new CornerRadius(6), Padding = new Thickness(16, 14, 16, 14) };
        }

        /// <summary>What is confirmed with the money: it was handed over, and what goes back to the stock.</summary>
        sealed class RefundApproval
        {
            public bool Returned, Goods, Ingredients;
            readonly TextBox receipt;
            readonly Action redraw;

            public RefundApproval(Action redraw)
            {
                this.redraw = redraw;
                receipt = Edu.Input("", text => redraw(), true).With(box => box.MaxLength = 120);
            }

            /// <summary>The number of the check of the return, as the cash register has printed it.</summary>
            public string Receipt { get { return receipt.Text.Trim(); } }

            public void Clear()
            {
                Returned = Goods = Ingredients = false;
                receipt.Text = "";
            }

            public bool Allows(RefundQuote refund) { return refund != null && (Parts(refund) == 0 || Returned) && (!refund.RequireFiscalReference || Receipt != ""); }

            static int Parts(RefundQuote refund) { return refund.PaymentParts == null ? 0 : refund.PaymentParts.Length; }

            public Body Fields
            {
                get
                {
                    var fields = new Body().With("fundsReturned", Returned).With("restockGoods", Goods).With("restockIngredients", Ingredients);
                    return Receipt == "" ? fields : fields.With("fiscalRefundReference", Receipt);
                }
            }

            Tile Check(bool on, string label, string note, bool off, Action turn)
            {
                var words = Kit.Stack(0, Edu.Words(Lang.T(label), 16, 20, "Ink", 500), note == null ? null : RefundNote(Lang.T(note)).With(text => text.FontWeight = FontWeights.Normal)).With(stack => stack.VerticalAlignment = VerticalAlignment.Center);
                return new Tile(Kit.Row(12, "Auto", Edu.Tick(on), "*", words), () => { turn(); redraw(); }).Left().Named(Lang.T(label)).Fades(1).Off(off)
                    .With(tile => { tile.MinHeight = 60; tile.Padding = new Thickness(16, 10, 16, 10); if (on) tile.Ring("Accent"); });
            }

            public FrameworkElement Draw(RefundQuote refund, bool off)
            {
                var goods = refund.Items != null && refund.Items.Length > 0;
                return Kit.Stack(2, Parts(refund) == 0 ? null : Check(Returned, "Деньги возвращены гостю указанными способами", null, off, () => Returned = !Returned),
                    !refund.RequireFiscalReference ? null : Kit.Stack(6, PartName("Номер чека возврата ККМ"), Kit.Reuse(receipt), RefundNote(Lang.T("Проведите фискальный возврат на ККМ и укажите номер полученного чека."))),
                    !goods ? null : Check(Goods, "Вернуть на склад пригодные к продаже товары", null, off, () => Goods = !Goods),
                    !goods ? null : Check(Ingredients, "Вернуть на склад и ингредиенты блюд", "Если блюдо не готовили или его не съели.", off, () => Ingredients = !Ingredients));
            }
        }

        // ---- «Возврат» of a check ----

        /// <summary>The form at once, or what was already returned and asked for.</summary>
        void OpenRefunds(Order order)
        {
            var mode = Rights.Refunds;
            if (mode == null) return;
            Refund[] history = null;
            string problem = null;
            var dialog = new Dialog(shell, Lang.T("Возврат") + " · " + Format.OrderNumber(order.OrderNumber)) { Width = Dialog.Double, Lives = false };
            Action load = null;
            load = async () =>
            {
                problem = null;
                if (dialog.IsOpen) dialog.Draw();
                try { history = await server.Get<Refund[]>("order-refunds/orders/" + order.Id) ?? new Refund[0]; }
                catch (ServerException error) { problem = error.Message; }
                if (!dialog.IsOpen) return;
                if (history != null && history.Length == 0 && Refundable(order, history)) { dialog.Leave(); AskForRefund(order, null); }
                else dialog.Draw();
            };
            dialog.Body = () =>
            {
                if (problem != null) return Kit.Stack(8, Edu.Words(Lang.T(problem), 15, 18.75, "EduDanger"), new Tile(Lang.T("Повторить"), load).With(tile => tile.HorizontalAlignment = HorizontalAlignment.Left));
                if (history == null) return Kit.Spinner(24).At(0, 24, 0, 24);
                return RefundCards(history.Select(refund => RefundCard(RefundState(refund.Status), refund.Status == "approved" ? "Green" : refund.Status == "rejected" ? "Muted" : "Ink", refund.Amount, new[]
                {
                    RefundSubject(refund), refund.Reason,
                    refund.RequestedByName + " · " + Format.HourMinute(refund.CreatedAt) + (string.IsNullOrEmpty(refund.DecidedByName) || refund.DecidedAt == null || refund.DecidedByName == refund.RequestedByName ? "" : " → " + refund.DecidedByName + " · " + Format.HourMinute(refund.DecidedAt)),
                    string.IsNullOrEmpty(refund.FiscalRefundReference) ? null : Lang.T("Номер чека возврата ККМ") + " · " + refund.FiscalRefundReference,
                })));
            };
            dialog.Footer = () =>
            {
                var pending = history == null ? null : history.FirstOrDefault(refund => refund.Status == "pending");
                return RefundActions(RefundButton("Закрыть", dialog.Close),
                    Refundable(order, history) ? RefundButton(mode == "manage" ? "Оформить ещё возврат" : "Запросить ещё возврат", () => { dialog.Leave(); AskForRefund(order, null); }, Look.Accent)
                        : pending != null && mode == "manage" ? RefundButton("Рассмотреть заявку", () => { dialog.Leave(); ReviewRefund(pending, () => { dialog.Open(); load(); }, null); }, Look.Accent) : null);
            };
            dialog.Open();
            load();
        }

        /// <summary>What is returned, why and for how much, as tiles.</summary>
        /// <param name="chosen">null — all that is left of the order.</param>
        internal void AskForRefund(Order order, OrderItem chosen, Action done = null)
        {
            var manage = Rights.Refunds == "manage";
            var eligible = order.Items.Where(item => !item.Inactive && item.Quantity > (item.RefundedQuantity ?? 0)).ToList();
            var item = chosen;
            var count = 1;
            string requestId = NewKey(), choice = null, problem = null;
            RefundQuote quote = null;
            var loading = false;
            var asked = 0;
            // A selection asked about before shows its sum at once.
            var known = new Dictionary<string, RefundQuote>();
            var dialog = new Dialog(shell, Lang.T(manage ? "Оформить возврат" : "Запросить возврат") + " · " + Format.OrderNumber(order.OrderNumber)) { Width = Dialog.Double, Lives = false };
            var approval = new RefundApproval(() => { if (dialog.IsOpen) dialog.Draw(); });
            var reason = Edu.Input("", text => { if (dialog.IsOpen) dialog.Draw(); }, true).With(box => box.MaxLength = 300);
            var other = Edu.Hinted(reason, Lang.T("Укажите причину"));
            Func<string> why = () => choice == null ? "" : choice == "Другое" ? reason.Text.Trim() : choice;
            Func<Body> selection = () => new Body().With("itemId", item == null ? null : item.Id).With("quantity", item == null ? null : (object)count);
            Action load = null;
            load = async () =>
            {
                var number = ++asked;
                var key = item == null ? "" : item.Id + ":" + count;
                known.TryGetValue(key, out quote);
                problem = null;
                loading = true;
                requestId = NewKey();
                dialog.Refusal = null;
                approval.Clear();
                if (dialog.IsOpen) dialog.Draw();
                try
                {
                    var answer = await server.Post<RefundQuote>("order-refunds/orders/" + order.Id + "/quote", selection(), true);
                    if (number == asked)
                    {
                        // What was confirmed for one sum does not stand for another.
                        if (quote != null && quote.Version != answer.Version) approval.Clear();
                        quote = known[key] = answer;
                    }
                }
                catch (ServerException error) { if (number == asked) problem = error.Message; }
                if (number != asked) return;
                loading = false;
                if (dialog.IsOpen) dialog.Draw();
            };
            Action<OrderItem, int> pick = (what, many) => { item = what; count = many; load(); };
            Func<string, bool, Action, Tile> tile = (label, on, click) => new Tile(Kit.Wrap(label, 15).With(Kit.Medium).Centered(), click, on ? Look.Accent : Look.Plain).Named(label).Square().With(made => made.MinHeight = 60);
            dialog.Body = () =>
            {
                var parts = new List<UIElement> { PartName("Что вернуть") };
                parts.Add(PickGrid(new[] { tile(Lang.T("Весь остаток заказа"), item == null, () => { if (item != null) pick(null, 1); }) }.Concat(eligible.Select(dish =>
                {
                    var left = dish.Quantity - (dish.RefundedQuantity ?? 0);
                    return tile(dish.Title + (left > 1 ? " × " + left : ""), item != null && item.Id == dish.Id, () => { if (item == null || item.Id != dish.Id) pick(dish, 1); });
                }))).At(0, 10, 0, 0));
                var most = item == null ? 0 : item.Quantity - (item.RefundedQuantity ?? 0);
                if (most > 1) parts.Add(Kit.Row(12, "*", Edu.Word(Lang.T("Количество для возврата"), 16, 20, "Ink").With(text => text.VerticalAlignment = VerticalAlignment.Center), 220, RefundCount(count, most, by => pick(item, count + by))).At(0, 10, 0, 0));
                parts.Add(PartName("Причина возврата").At(0, 18, 0, 0));
                parts.Add(new Cells(0, RefundReasons.Select(text => (FrameworkElement)tile(Lang.T(text), choice == text, () =>
                {
                    if (choice == text) return;
                    choice = text;
                    dialog.Draw();
                    if (text == "Другое") reason.Focus();
                })), 2, 140, 0, true).At(0, 10, 0, 0));
                if (choice == "Другое") parts.Add(Kit.Reuse(other).At(0, 10, 0, 0));
                parts.Add(problem != null ? Edu.Words(Lang.T(problem), 15, 18.75, "EduDanger").At(0, 10, 0, 0) : (UIElement)RefundAmount(quote).At(0, 18, 0, 0));
                if (manage && quote != null && problem == null) parts.Add(approval.Draw(quote, loading).At(0, 10, 0, 0));
                if (!manage) parts.Add(RefundNote(Lang.T("Деньги возвращают гостю после подтверждения администратора.")).At(0, 10, 0, 0));
                return Kit.Stack(0, parts).At(0, 4, 0, 4);
            };
            dialog.Footer = () =>
            {
                var ready = why() != "" && quote != null && problem == null && !loading && !dialog.Busy && (!manage || approval.Allows(quote));
                var missing = quote == null || problem != null ? null : why() == "" ? choice == "Другое" ? "Укажите причину" : "Выберите причину возврата"
                    : manage && !ready && !loading && !dialog.Busy ? quote.RequireFiscalReference && approval.Receipt == "" ? "Укажите номер чека возврата ККМ" : "Отметьте, что деньги возвращены гостю" : null;
                // While it cannot be sent the button is a plain tile: a pale blue one would look ready.
                var send = RefundButton(dialog.Busy ? "Сохраняем…" : manage ? "Вернуть деньги" : "Отправить заявку", () => dialog.Run(async () =>
                {
                    var body = selection().With("reason", why()).With("requestId", requestId).With("quoteVersion", quote.Version);
                    if (manage) body = body.With("approval", approval.Fields);
                    await server.Post("order-refunds/orders/" + order.Id + (manage ? "/complete" : "/request"), body, true);
                    Refunded(manage);
                    Finish(dialog, manage ? "Возврат оформлен" : "Заявка на возврат отправлена");
                    done?.Invoke();
                }, true), manage ? Look.Green : ready ? Look.Accent : Look.Plain).Off(!ready);
                return Kit.Stack(0, dialog.Refusal != null ? RefundMissing(dialog.Refusal, true) : RefundMissing(missing, false), RefundActions(RefundButton("Отмена", dialog.Close).Off(dialog.Busy), send));
            };
            dialog.Open();
            load();
        }

        /// <summary>− 1 / 3 + in one bar.</summary>
        static Border RefundCount(int count, int most, Action<int> change)
        {
            Func<string, string, bool, int, Tile> step = (sign, label, off, by) => new Tile(Kit.Text(sign, 24, null, true).Lead(1), () => change(by), Look.Bare).Named(Lang.T(label)).Off(off)
                .With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(0); tile.Square().Inks("Ink").Backs(null, "CountHover").Fades(.4); });
            var row = Kit.Row(0, "*", step("−", "Меньше", count <= 1, -1), "*", Kit.Text(count + " / " + most, 18, "Ink", true).Figures().Centered(), "*", step("+", "Больше", count >= most, 1));
            return new Border { Height = 48, Background = Skin.Of("Tile"), CornerRadius = new CornerRadius(6), Child = row };
        }

        /// <summary>The till's answer to a request.</summary>
        /// <param name="back">«Назад».</param>
        /// <param name="done">It has been answered; null — nothing more to do.</param>
        /// <param name="gone">Another till has answered it while it was open here; null — it is not from the queue.</param>
        void ReviewRefund(Refund refund, Action back, Action done, Action gone = null)
        {
            var dialog = new Dialog(shell, Lang.T("Заявка на возврат") + " · " + Format.OrderNumber(refund.OrderNumber)) { Width = Dialog.Double };
            var approval = new RefundApproval(() => { if (dialog.IsOpen) dialog.Draw(); });
            var answered = false;
            dialog.Closed = () => { if (!answered) back?.Invoke(); };
            Action<bool> decide = approve => dialog.Run(async () =>
            {
                await server.Post("order-refunds/" + refund.Id + (approve ? "/approve" : "/reject"), approve ? approval.Fields : new Body(), true);
                answered = true;
                Refunded(approve);
                Finish(dialog, approve ? "Возврат оформлен" : "Заявка на возврат отклонена");
                done?.Invoke();
            }, true);
            dialog.Body = () =>
            {
                if (gone != null && !dialog.Busy && !answered && store.RefundQueue.All(known => known.Id != refund.Id))
                {
                    answered = true;
                    shell.Later(() => { if (dialog.IsOpen) { dialog.Leave(); gone(); } });
                }
                return Kit.Stack(0, RefundCards(new[] { RefundCard(RefundSubject(refund), "Ink", refund.Amount, new[] { refund.Reason, refund.RequestedByName + " · " + Format.HourMinute(refund.CreatedAt) }) }),
                    RefundAmount(refund).At(0, 18, 0, 0), approval.Draw(refund, false).At(0, 10, 0, 0)).At(0, 4, 0, 4);
            };
            dialog.Footer = () => Kit.Stack(0, dialog.Refusal == null ? null : RefundMissing(dialog.Refusal, true), RefundActions(RefundButton("Назад", dialog.Close).Off(dialog.Busy), RefundButton("Отклонить", () => decide(false), Look.Red).Off(dialog.Busy),
                RefundButton("Вернуть деньги", () => decide(true), Look.Green).Off(dialog.Busy || !approval.Allows(refund))));
            dialog.Open();
        }

        /// <summary>Money has been given back, or a request sent or answered: what depends on it is read again.</summary>
        void Refunded(bool money)
        {
            store.Refresh(Part.Refunds | Part.Tables | (money ? Part.Cash : 0));
            Stale();
        }

        // ---- «Заявки на возврат» ----

        /// <summary>What the waiters asked for and nobody has answered, the oldest first.</summary>
        void OpenRefundQueue()
        {
            var dialog = new Dialog(shell, Lang.T("Заявки на возврат")) { Width = Dialog.Double };
            Action<Refund> open = refund =>
            {
                dialog.Leave();
                Action again = () => { if (store.RefundQueue.Length > 0) dialog.Open(); };
                ReviewRefund(refund, () => dialog.Open(), () => { if (store.RefundQueue.Any(known => known.Id != refund.Id)) dialog.Open(); }, () => { shell.Say(Lang.T("Заявку уже рассмотрели")); dialog.Open(); });
            };
            dialog.Body = () =>
            {
                var requests = store.RefundQueue;
                if (requests.Length == 0) return Edu.Word(Lang.T("Ожидающих заявок на возврат нет"), 15, 18.75, "EduMuted").Centered().At(0, 24, 0, 24);
                return RefundCards(requests.Select(refund =>
                {
                    var place = refund.Source == "delivery" ? Lang.T("Доставка") : refund.Source == "pickup" ? Lang.T("Самовывоз") : Lang.T("Стол") + " " + Format.Number(refund.TableNumber ?? 0);
                    var dishes = string.Join(", ", (refund.Items ?? new RefundLine[0]).Select(line => line.Quantity > 1 ? line.Name + " × " + line.Quantity : line.Name));
                    var today = Format.Time(refund.CreatedAt).Date == DateTime.Today;
                    return RefundCard(Format.OrderNumber(refund.OrderNumber) + " · " + place, "Ink", refund.Amount, new[]
                    {
                        dishes == "" ? Lang.T("Возврат остатка заказа") : dishes, refund.Reason, refund.RequestedByName + " · " + (today ? "" : Format.Time(refund.CreatedAt).ToString("dd.MM") + ", ") + Format.HourMinute(refund.CreatedAt),
                    }, () => open(refund));
                }));
            };
            dialog.Footer = () => RefundActions(RefundButton("Закрыть", dialog.Close));
            dialog.Open();
            store.Refresh(Part.Refunds);
        }

        // ---- the refunds inside the window of an order ----

        /// <summary>«Возвраты» of one paid order.</summary>
        sealed class RefundList
        {
            readonly Terminal till;
            readonly Order order;
            readonly Action redraw;
            Refund[] refunds;
            string problem;

            public RefundList(Terminal till, Order order, Action redraw) { this.till = till; this.order = order; this.redraw = redraw; }

            public async void Load()
            {
                problem = null;
                try { refunds = await till.server.Get<Refund[]>("order-refunds/orders/" + order.Id) ?? new Refund[0]; }
                catch (ServerException error) { problem = error.Message; }
                redraw();
            }

            public FrameworkElement Draw()
            {
                var manage = till.Rights.Refunds == "manage";
                var pending = refunds == null || !manage ? null : refunds.FirstOrDefault(refund => refund.Status == "pending");
                Func<Tile, Tile> wide = made => made.With(tile => tile.Padding = new Thickness(16, 0, 16, 0));
                var act = till.Refundable(order, refunds) ? wide(Edu.Btn(manage ? "Оформить возврат" : "Оформить заявку на возврат", () => till.AskForRefund(order, null, Load), Look.Second))
                    : pending != null ? wide(Edu.Btn("Рассмотреть заявку", () => till.ReviewRefund(pending, null, Load))) : null;
                var name = Edu.Word(Lang.T("Возвраты"), 15, 18.75, "EduText", 600).With(text => text.VerticalAlignment = VerticalAlignment.Center);
                var parts = new List<UIElement> { act == null ? name : (UIElement)Kit.Row(8, "Auto", name, "*", act) };
                if (problem != null) parts.Add(Kit.Side(8, Edu.Small(Lang.T(problem), "EduDanger").With(text => text.VerticalAlignment = VerticalAlignment.Center), Edu.Mid("Повторить", Load, Look.Second)));
                else if (refunds == null) parts.Add(Kit.Spinner(16).With(spinner => spinner.HorizontalAlignment = HorizontalAlignment.Left));
                foreach (var refund in refunds ?? new Refund[0])
                {
                    var line = refund.ItemId == null || refund.Items == null || refund.Items.Length == 0 ? "" : " · " + refund.Items[0].Quantity + " × " + refund.Items[0].Name;
                    parts.Add(new Border
                    {
                        BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 1, 0, 0), Padding = new Thickness(0, 8, 0, 0),
                        Child = Kit.Stack(0, Kit.Row(8, "*", Edu.Word(RefundState(refund.Status), 14, 20, refund.Status == "pending" ? "EduWarning" : "EduText", 500), "Auto", Edu.Word(Format.Money(refund.Amount), 14, 20, "EduText", 500)),
                            Edu.Small(Lang.T(refund.ItemId != null ? "Возврат позиции" : "Возврат остатка заказа") + line, "EduMuted"), Edu.Small(refund.Reason, "EduText"),
                            string.IsNullOrEmpty(refund.DecidedByName) ? null : Edu.Small(refund.DecidedByName + (refund.DecidedAt == null ? "" : " · " + Format.HourMinute(refund.DecidedAt)), "EduMuted"),
                            string.IsNullOrEmpty(refund.FiscalRefundReference) ? null : Edu.Small(Lang.T("Номер чека возврата ККМ") + " · " + refund.FiscalRefundReference, "EduMuted")),
                    });
                }
                return Edu.Card(Kit.Stack(8, parts), new Thickness(12));
            }
        }
    }
}
