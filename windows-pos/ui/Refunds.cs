using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;

namespace EduPos.Till
{
    /// <summary>
    /// Refunds: what has been asked and given back of an order, and the window that asks for another
    /// (frontend/src/features/refunds: OrderRefunds.tsx, RefundDialogs.tsx, as an employee of the till sees them).
    /// </summary>
    sealed partial class Terminal
    {
        sealed class RefundQuote { public decimal Amount { get; set; } public string Version { get; set; } public PaymentPart[] PaymentParts { get; set; } }
        sealed class RefundLine { public string Name { get; set; } public int Quantity { get; set; } }
        sealed class Refund
        {
            public string Status { get; set; } public decimal Amount { get; set; } public string ItemId { get; set; } public RefundLine[] Items { get; set; } public string Reason { get; set; }
            public string DecidedByName { get; set; } public string DecidedAt { get; set; } public string FiscalRefundReference { get; set; }
        }

        /// <summary>The day of the cafe, whatever the clock of the computer is set to.</summary>
        static DateTime CafeDay(string iso)
        {
            return DateTimeOffset.TryParse(iso, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal, out var time) ? time.ToOffset(TimeSpan.FromHours(6)).Date : DateTime.MinValue;
        }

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
                // An employee asks for a refund on the day of the check; later the office does it.
                var today = CafeDay(order.ClosedAt ?? order.CreatedAt) == CafeDay(DateTime.UtcNow.ToString("o"));
                var ask = refunds != null && today && order.PaymentStatus != "refunded" && order.PaymentStatus != "cancelled" && refunds.All(refund => refund.Status != "pending");
                var parts = new List<UIElement>
                {
                    Kit.Row(8, "*", Edu.Word(Lang.T("Возвраты"), 15, 18.75, "EduText", 600).With(text => text.VerticalAlignment = VerticalAlignment.Center), "Auto", !ask ? null : Edu.Flat ? Edu.Btn("Оформить заявку на возврат", Ask, Look.Second).With(tile => tile.Padding = new Thickness(16, 0, 16, 0)) : Edu.Mid("Оформить заявку на возврат", Ask, Look.Second)),
                };
                if (problem != null) parts.Add(Kit.Side(8, Edu.Small(Lang.T(problem), "EduDanger").With(text => text.VerticalAlignment = VerticalAlignment.Center), Edu.Mid("Повторить", Load, Look.Second)));
                else if (refunds == null) parts.Add(Kit.Spinner(16).With(spinner => spinner.HorizontalAlignment = HorizontalAlignment.Left));
                foreach (var refund in refunds ?? new Refund[0])
                {
                    var name = refund.Status == "approved" ? "Возврат оформлен" : refund.Status == "rejected" ? "Заявка на возврат отклонена" : "Ожидает подтверждения";
                    var line = refund.ItemId == null || refund.Items == null || refund.Items.Length == 0 ? "" : " · " + refund.Items[0].Quantity + " × " + refund.Items[0].Name;
                    parts.Add(new Border
                    {
                        BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 1, 0, 0), Padding = new Thickness(0, 8, 0, 0),
                        Child = Kit.Stack(0, Kit.Row(8, "*", Edu.Word(Lang.T(name), 14, 20, refund.Status == "pending" ? "EduWarning" : "EduText", 500), "Auto", Edu.Word(Format.Money(refund.Amount), 14, 20, "EduText", 500)),
                            Edu.Small(Lang.T(refund.ItemId != null ? "Возврат позиции" : "Возврат остатка заказа") + line, "EduMuted"), Edu.Small(refund.Reason, "EduText"),
                            string.IsNullOrEmpty(refund.DecidedByName) ? null : Edu.Small(refund.DecidedByName + (refund.DecidedAt == null ? "" : " · " + Format.HourMinute(refund.DecidedAt)), "EduMuted"),
                            string.IsNullOrEmpty(refund.FiscalRefundReference) ? null : Edu.Small(Lang.T("Номер чека возврата ККМ") + " · " + refund.FiscalRefundReference, "EduMuted")),
                    });
                }
                return Edu.Card(Kit.Stack(8, parts), new Thickness(12), null, "EduBorder", 12);
            }

            void Ask() { till.AskForRefund(order, null, Load); }
        }

        /// <param name="chosen">null — all that is left of the order.</param>
        internal void AskForRefund(Order order, OrderItem chosen, Action done = null)
        {
            var eligible = order.Items.Where(item => !item.Inactive && item.Quantity > (item.RefundedQuantity ?? 0)).ToList();
            var item = chosen;
            var requestId = NewKey();
            RefundQuote quote = null;
            string problem = null;
            var asked = 0;
            var dialog = new Dialog(shell, Lang.T("Запросить возврат")) { Width = Dialog.Large, Flat = true, Lives = false };
            Func<int> most = () => item == null ? 0 : item.Quantity - (item.RefundedQuantity ?? 0);
            Action load = null;
            var count = Edu.Input("1", text => load(), true);
            var reason = Edu.Input("", text => dialog.Draw(), true).With(box => { box.AcceptsReturn = true; box.TextWrapping = TextWrapping.Wrap; box.MaxLength = 300; box.MinHeight = 80; box.VerticalContentAlignment = VerticalAlignment.Top; box.Padding = new Thickness(12, 8, 12, 8); });
            Func<int?> quantity = () => { int number; return item == null ? 1 : int.TryParse(count.Text.Trim(), out number) && number >= 1 && number <= most() ? number : (int?)null; };
            Func<Body> selection = () => new Body().With("itemId", item == null ? null : item.Id).With("quantity", item == null ? null : (object)quantity());
            load = async () =>
            {
                var number = ++asked;
                quote = null;
                problem = null;
                requestId = NewKey();
                dialog.Refusal = null;
                if (dialog.IsOpen) dialog.Draw();
                if (quantity() == null) return;
                try
                {
                    var answer = await server.Post<RefundQuote>("order-refunds/orders/" + order.Id + "/quote", selection(), true);
                    if (number == asked) quote = answer;
                }
                catch (ServerException error) { if (number == asked) problem = error.Message; }
                if (number == asked && dialog.IsOpen) dialog.Draw();
            };
            dialog.Body = () =>
            {
                var options = new[] { new[] { "", Lang.T("Весь остаток заказа") } }.Concat(eligible.Select(known => new[] { known.Id, known.Title })).ToList();
                var fields = Kit.Stack(12, Edu.Named("Что вернуть", Edu.Select(shell, options, item == null ? "" : item.Id, id => { item = eligible.FirstOrDefault(known => known.Id == id); if (count.Text == "1") load(); else count.Text = "1"; })),
                    item == null ? null : Kit.Stack(6, Edu.Word(Lang.T("Количество для возврата"), 14, 20), Kit.Reuse(count), Edu.Word(Lang.T("Доступно для возврата") + " · " + most(), 14, 20, "EduMuted")),
                    Edu.Named("Причина возврата", Kit.Reuse(reason)));
                Func<string, string, string, int, UIElement> line = (label, value, ink, weight) => Kit.Row(8, "*", Edu.Word(label, 14, 20, ink, weight), "Auto", Edu.Word(value, 14, 20, ink, weight));
                return Kit.Stack(16, fields, quantity() == null ? null : problem != null ? Edu.Small(Lang.T(problem), "EduDanger") : quote == null ? Edu.Small(Lang.T("Рассчитываем сумму возврата…"), "EduMuted")
                        : (UIElement)Edu.Card(Kit.Stack(8, new[] { line(Lang.T("К возврату"), Format.Money(quote.Amount), "EduText", 600) }.Concat((quote.PaymentParts ?? new PaymentPart[0]).GroupBy(part => part.Method)
                            .Select(same => line(Lang.T(Format.Method(same.Key)), Format.Money(same.Sum(part => part.Amount)), "EduSecond", 400)))), new Thickness(12, 8, 12, 8), "EduBack", "EduBorder", 6),
                    dialog.Refusal == null ? null : Edu.Small(Lang.T(dialog.Refusal), "EduDanger"));
            };
            dialog.Footer = () => Kit.Side(8, Edu.Btn("Отмена", dialog.Close, Look.Second).Off(dialog.Busy).With(tile => tile.Padding = new Thickness(16, 0, 16, 0)), Edu.Btn(dialog.Busy ? "Сохраняем…" : "Запросить возврат", () => dialog.Run(async () =>
            {
                await server.Post("order-refunds/orders/" + order.Id + "/request", selection().With("reason", reason.Text.Trim()).With("requestId", requestId).With("quoteVersion", quote.Version), true);
                Finish(dialog, "Заявка на возврат отправлена");
                done?.Invoke();
            }, true)).Off(quote == null || reason.Text.Trim().Length == 0 || dialog.Busy).With(tile => tile.Padding = new Thickness(16, 0, 16, 0))).With(row => row.HorizontalAlignment = HorizontalAlignment.Right);
            dialog.Open();
            load();
        }
    }
}
