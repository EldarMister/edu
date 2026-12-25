using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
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
        public string State { get { return PaymentStatus == "refunded" ? Lang.T("Возвращён") : RefundedAmount > 0 ? Lang.T("Частичный возврат") : EduPos.Till.Status.Order(Status); } }
        public string Dishes { get { return string.Join(", ", (Items ?? new OrderItem[0]).Select(item => item.Title)); } }
    }

    /// <summary>
    /// «История заказов», a window over the whole till: the orders of the employee on the left, the chosen check on the right
    /// (frontend/src/features/waiter/WaiterOrderArchive.tsx).
    /// </summary>
    sealed partial class Terminal
    {
        sealed class HistoryPage { public OrderRow[] Items { get; set; } public string NextCursor { get; set; } }

        Dialog archive;

        /// <summary>The archive gives way to a page of the till.</summary>
        void LeaveArchive() { if (archive != null && archive.IsOpen) archive.Leave(); }

        void Archive()
        {
            archive = new Dialog(shell, Lang.T("История заказов")) { Fill = true, Fixed = true, Pad = new Thickness(0) };
            var orders = new ArchiveList(this, archive);
            archive.Beside = () => Edu.Mid("Функции", Functions, Look.Second).With(tile => { tile.Content = Kit.Icon("lines", 20); tile.Padding = new Thickness(10.8, 0, 10.8, 0); }).Hint(Lang.T("Функции"));
            archive.Body = orders.Build;
            archive.Open();
            orders.Load(false);
        }

        /// <summary>A name and an amount with dots between them.</summary>
        static FrameworkElement ReceiptLine(string label, string value, bool strong = false)
        {
            double size = strong ? 18 : 14, line = strong ? 28 : 20, thin = Kit.Edge(1).Top;
            var dots = new Line { X2 = 1, Stretch = Stretch.Fill, Stroke = Skin.Of("EduBorder"), StrokeThickness = thin, StrokeDashArray = new DoubleCollection { 1, 1 }, SnapsToDevicePixels = true, VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(0, strong ? 20 : 14.4, 0, 0) };
            RenderOptions.SetEdgeMode(dots, EdgeMode.Aliased);
            return Kit.Row(8, "Auto", Edu.Word(label, size, line, "EduText", strong ? 600 : 400), "*", dots, "Auto", Edu.Word(value, size, line, "EduText", strong ? 600 : 400).Figures());
        }

        static readonly CultureInfo Russian = CultureInfo.GetCultureInfo("ru-RU");
        static string Exact(decimal value, bool som = true) { return value.ToString("#,##0.00", Russian).Replace(' ', '\u00A0') + (som ? " с" : ""); }

        static readonly string[] ShortMonths = { "янв.", "февр.", "мар.", "апр.", "мая", "июн.", "июл.", "авг.", "сент.", "окт.", "нояб.", "дек." };
        /// <summary>«25 дек. 2026 г., 19:46», by the clock of the cafe.</summary>
        static string LongTime(string iso)
        {
            if (!DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var time)) return "—";
            var at = time.ToOffset(TimeSpan.FromHours(6));
            return at.Day + " " + ShortMonths[at.Month - 1] + " " + at.Year + " г., " + at.ToString("HH:mm", CultureInfo.InvariantCulture);
        }

        sealed class ArchiveList
        {
            static readonly string[][] Kinds = { new[] { "all", "Все заказы" }, new[] { "cash", "Наличные" }, new[] { "card", "Карта" }, new[] { "qr", "QR-код" }, new[] { "refunds", "Возвраты" } };

            readonly Terminal till;
            readonly Dialog dialog;
            readonly Period period = new Period { Kind = "today" };
            string kind = "all", cursor, selected, shown;
            List<OrderRow> rows;
            Order detail;
            bool loading, failed, detailFailed, choosing;
            int asked;
            DateTime read;
            ScrollViewer list, check;

            public ArchiveList(Terminal till, Dialog dialog) { this.till = till; this.dialog = dialog; }

            void Redraw() { if (dialog.IsOpen) dialog.Draw(); }

            /// <param name="more">The next part of the same list.</param>
            public async void Load(bool more)
            {
                var number = ++asked;
                loading = true;
                failed = false;
                if (!more) read = DateTime.Now;
                Redraw();
                var query = "filter=" + kind + (period.First == null ? "&period=all" : "&period=custom&dateFrom=" + period.First.Value.ToString("yyyy-MM-dd") + "&dateTo=" + period.Last.Value.ToString("yyyy-MM-dd"));
                try
                {
                    var answer = await till.server.Get<HistoryPage>("orders/history?" + query + (more ? "&cursor=" + Uri.EscapeDataString(cursor) : ""));
                    if (number != asked) return;
                    // New orders push the list down between two parts of it: the same order must not come twice.
                    var known = more ? rows : new List<OrderRow>();
                    var ids = new HashSet<string>(known.Select(row => row.Id));
                    rows = known.Concat((answer.Items ?? new OrderRow[0]).Where(row => ids.Add(row.Id))).ToList();
                    cursor = answer.NextCursor;
                    LoadDetail(false);
                }
                catch (ServerException) { if (number == asked) failed = true; }
                if (number != asked) return;
                loading = false;
                Redraw();
            }

            OrderRow Chosen { get { return rows == null ? null : rows.FirstOrDefault(row => row.Id == selected) ?? rows.FirstOrDefault(); } }

            async void LoadDetail(bool again)
            {
                var row = Chosen;
                if (row == null) { shown = null; detail = null; return; }
                if (row.Id == shown && !again && detail != null && detail.Status == row.Status && detail.FinalAmount == row.FinalAmount && (detail.RefundedAmount ?? 0) == (row.RefundedAmount ?? 0)) return;
                if (row.Id != shown) { detail = null; check = null; }
                shown = row.Id;
                detailFailed = false;
                try
                {
                    var order = await till.server.Get<Order>("orders/" + row.Id);
                    if (shown == row.Id) detail = order;
                }
                catch (ServerException) { if (shown == row.Id) detailFailed = true; }
                Redraw();
            }

            /// <summary>Another list: its first order is chosen.</summary>
            void Turn()
            {
                selected = shown = null;
                detail = null;
                rows = null;
                list = null;
                cursor = null;
                Load(false);
            }

            public FrameworkElement Build()
            {
                if (!loading && !failed && rows != null && rows.Count <= 30 && DateTime.Now - read > TimeSpan.FromSeconds(15)) till.shell.Later(() => { if (dialog.IsOpen && !loading) Load(false); });
                var kinds = Kit.Side(4, Kinds.Select(known =>
                {
                    var on = kind == known[0];
                    return (UIElement)new Tile(Edu.Word(Lang.T(known[1]), 14, 20, null, 500), () => { kind = known[0]; Turn(); }, Look.Bare).Named(Lang.T(known[1])).Backs(on ? "EduTintMore" : null, on ? "EduTintMore" : "EduBack").Inks(on ? "EduText" : "EduSecond", "EduText")
                        .With(tile => { tile.MinHeight = 40; tile.Padding = new Thickness(12, 0, 12, 0); tile.Corners = new CornerRadius(8); });
                }).ToArray());
                var when = period.Button(10, 400, anchor => { choosing = true; period.Open(till.shell, anchor, true, Turn, () => { choosing = false; Redraw(); }); Redraw(); });
                if (choosing) when.Backs("EduRaised", "EduRaised");
                var top = new Border
                {
                    Padding = new Thickness(20, 12, 20, 12), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 0, 0, 1),
                    Child = Kit.Row(8, "Auto", kinds, "*", new Border(), "Auto", when, "Auto", Edu.Mid("Новый заказ", () => { till.LeaveArchive(); till.NewFromArchive(); }).Off(!till.store.CanWork)),
                };
                var width = Math.Max(240, till.shell.Area.Width * .24);
                return Kit.Column(0, "Auto", top, "*", Kit.Row(0, width, new Border { Background = Skin.Of("EduBack"), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 0, 1, 0), Child = List() }, "*", Kept(ref check, Detail())));
            }

            /// <summary>A list that is built anew stays where it was turned to.</summary>
            static ScrollViewer Kept(ref ScrollViewer view, UIElement content)
            {
                var offset = view == null ? 0 : view.VerticalOffset;
                view = Kit.Scroll(content);
                if (offset > 0) view.Loaded += (sender, e) => ((ScrollViewer)sender).ScrollToVerticalOffset(offset);
                return view;
            }

            FrameworkElement List()
            {
                var parts = new List<UIElement>();
                if (rows == null && !failed) parts.Add(Kit.Spinner(20, "EduLink").At(20));
                if (rows != null && rows.Count == 0 && !failed) parts.Add(Edu.Small(Lang.T("За выбранный период заказов нет"), "EduMuted").Centered().At(16, 32, 16, 32));
                var chosen = Chosen;
                if (rows != null && rows.Count > 0) parts.Add(Kit.Stack(4, rows.Select(row => (UIElement)Row(row, row == chosen))).At(8));
                if (failed) parts.Add(Edu.Small(Lang.T("Не удалось загрузить заказы"), "EduDanger").At(16, 8, 16, 8));
                if (cursor != null || failed) parts.Add(Edu.Mid(failed ? "Повторить" : "Показать ещё", () => Load(rows != null && cursor != null), Look.Second).Off(loading).At(12));
                return Kept(ref list, Kit.Stack(0, parts));
            }

            Tile Row(OrderRow row, bool on)
            {
                var about = (row.Dishes.Length > 0 ? row.Dishes : row.Source == "delivery" ? Lang.T("Доставка") : row.Place) + (string.IsNullOrEmpty(row.OrderSourceNameSnapshot) ? "" : " · " + row.OrderSourceNameSnapshot);
                return new Tile(Kit.Stack(4, Kit.Row(8, "*", Edu.Word(Format.OrderNumber(row.OrderNumber), 14, 20, "EduText", 600), "Auto", Edu.Word(Exact(row.FinalAmount), 14, 20, "EduText", 600).Figures()),
                    Edu.Word(about, 14, 20, "EduSecond"), Edu.Word(LongTime(row.ClosedAt ?? row.CreatedAt) + " · " + row.State, 12, 16, "EduMuted")), () => { selected = row.Id; LoadDetail(false); Redraw(); }, Look.Bare).Left().Named(Format.OrderNumber(row.OrderNumber))
                    .Backs(on ? "EduCard" : null, "EduCard").Edges(on ? "EduPrimarySoft" : null, on ? "EduPrimarySoft" : "EduBorder").With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(12.8); tile.Corners = new CornerRadius(12); });
            }

            FrameworkElement Detail()
            {
                if (Chosen == null) return rows == null && !failed ? null : Edu.Small(Lang.T("Здесь откроется выбранный заказ"), "EduMuted").Centered().At(16, 40, 16, 40).With(text => text.VerticalAlignment = VerticalAlignment.Top);
                if (detail == null && !detailFailed) return Kit.Spinner(20, "EduLink").At(56, 48, 56, 48);
                if (detail == null) return Kit.Stack(8, Edu.Small(Lang.T("Не удалось загрузить заказ"), "EduDanger"), Edu.Mid("Повторить", () => { LoadDetail(true); Redraw(); }, Look.Second).With(tile => tile.HorizontalAlignment = HorizontalAlignment.Left)).At(32, 24, 32, 24);
                var order = detail;
                var paid = order.Status == "paid";
                var rights = till.Rights;
                var acts = !paid ? null : Kit.Side(8, !rights.Prints && !rights.AsksToPrint ? null : Edu.Mid("Печать чека", () => till.PrintOrder(order, false)).Off(till.shell.Doing("print")),
                    !rights.Operation("refunds") ? null : Edu.Mid("Возврат", () => Refunds(order), Look.Second)).With(line => line.VerticalAlignment = VerticalAlignment.Top);
                var name = Kit.Stack(4, Edu.Word(Lang.T(paid ? "Чек" : "Заказ") + " " + Format.OrderNumber(order.OrderNumber), 24, 32, "EduText", 600), Edu.Word(Format.Place(order), 14, 20, "EduMuted"),
                    string.IsNullOrEmpty(order.OrderSourceNameSnapshot) ? null : Edu.Word(Lang.T("Источник заказа") + " · " + order.OrderSourceNameSnapshot, 14, 20, "EduMuted"));

                var cashiers = string.Join(", ", (order.Payments ?? new PaymentPart[0]).Where(part => part.Cashier != null).Select(part => part.Cashier.Name).Distinct());
                var facts = new[]
                {
                    cashiers != "" ? new[] { "Кассир", cashiers } : order.Waiter == null ? null : new[] { "Официант", order.Waiter.Name }, new[] { "Открыт", LongTime(order.CreatedAt) }, order.ClosedAt == null ? null : new[] { "Закрыт", LongTime(order.ClosedAt) },
                }.Where(fact => fact != null).ToList();
                var about = Edu.Card(Kit.Row(24, "Auto", Kit.Stack(8, facts.Select(fact => (UIElement)Edu.Word(Lang.T(fact[0]), 14, 20, "EduMuted"))), "*", Kit.Stack(8, facts.Select(fact => (UIElement)Edu.Word(fact[1], 14, 20)))), new Thickness(16, 12, 16, 12), "EduBack");

                var total = new List<UIElement> { ReceiptLine(Lang.T("Итого"), Exact(order.TotalAmount)) };
                total.AddRange(Format.Discounts(order).Select(line => (UIElement)ReceiptLine(line.Key, Exact(-line.Value))));
                if (order.ServiceChargeAmount > 0) total.Add(ReceiptLine(Lang.T("Обслуживание"), Exact(order.ServiceChargeAmount.Value)));
                if (order.DeliveryFee > 0) total.Add(ReceiptLine(Lang.T("Доставка"), Exact(order.DeliveryFee.Value)));
                total.AddRange((order.PackagingCharges ?? new PackagingCharge[0]).Select(line => (UIElement)ReceiptLine(Lang.T("Упаковка") + ": " + line.Name + " × " + Format.Number(line.Quantity, 3), Exact(line.Amount))));
                if ((order.RoundingAmount ?? 0) != 0) total.Add(ReceiptLine(Lang.T("Округление"), Exact(-order.RoundingAmount.Value)));
                total.AddRange((order.Taxes ?? new ReceiptTax[0]).Select(tax => (UIElement)ReceiptLine(Lang.T("В т. ч.") + " " + tax.Name + " (" + Format.Number(tax.Rate) + "%)", Exact(tax.Amount))));
                total.Add(ReceiptLine(Lang.T(paid ? "Оплачено" : "К оплате"), Exact(order.FinalAmount), true));
                if (order.RefundedAmount > 0) { total.Add(ReceiptLine(Lang.T("Возвращено"), Exact(order.RefundedAmount.Value))); total.Add(ReceiptLine(Lang.T("Оплата после возврата"), Exact(order.FinalAmount - order.RefundedAmount.Value))); }
                var payments = order.Payments != null && order.Payments.Length > 0 ? order.Payments : order.PaymentMethod != null && paid ? new[] { new PaymentPart { Method = order.PaymentMethod, Amount = order.FinalAmount } } : new PaymentPart[0];
                Func<UIElement, Border> under = content => new Border { Child = content, Padding = new Thickness(0, 16, 0, 16), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 1, 0, 0) };

                return Kit.Stack(0, Kit.Row(12, "*", name, "Auto", acts), about.At(0, 20, 0, 20),
                    string.IsNullOrEmpty(order.Comment) ? null : Edu.Small(Lang.T("Комментарий") + " · " + order.Comment, "EduText").At(0, 0, 0, 16), Dishes(order, paid), under(Kit.Stack(8, total)),
                    payments.Length == 0 ? null : under(Kit.Stack(8, new UIElement[] { Edu.Word(Lang.T("Оплата"), 15, 21, "EduText", 600) }.Concat(payments.Select(part => (UIElement)ReceiptLine(Lang.T(Format.Method(part.Method)), Exact(part.Amount))))))).At(32, 24, 32, 24);
            }

            static FrameworkElement Dishes(Order order, bool paid)
            {
                Func<UIElement, UIElement, UIElement, UIElement, FrameworkElement> line = (name, count, price, sum) => Kit.Row(0, "46*", name, "18*", count, "18*", price, "18*", sum);
                Func<string, bool, TextBlock> head = (text, right) => Edu.Word(Lang.T(text), 14, 20, "EduSecond", 600).With(word => word.TextAlignment = right ? TextAlignment.Right : TextAlignment.Left).At(1, 1, 1, 8);
                Func<string, TextBlock> number = text => Edu.Word(text, 14, 20).Figures().With(word => { word.TextAlignment = TextAlignment.Right; word.VerticalAlignment = VerticalAlignment.Center; }).At(1, 12, 1, 12);
                var parts = new List<UIElement> { line(head("Наименование", false), head("Кол-во", true), head("Цена", true), head("Итого", true)) };
                foreach (var item in order.Items.Where(item => !paid || !item.Inactive))
                {
                    parts.Add(new Border { Height = Kit.Edge(1).Top, Background = Skin.Of("EduBorder") });
                    parts.Add(line(Kit.Stack(0, Edu.Words(item.Title, 14, 20), item.Inactive ? Edu.Tiny(Lang.T(item.Status == "cancelled" ? "Отменено" : "Отказано")) : null, string.IsNullOrEmpty(item.Comment) ? null : Edu.Tiny(item.Comment),
                            string.IsNullOrEmpty(item.RejectReason) ? null : Edu.Tiny(item.RejectReason, "EduDanger"), item.RefundedQuantity > 0 ? Edu.Tiny(Lang.T("Возвращено") + " · " + item.RefundedQuantity + " / " + item.Quantity) : null).At(1, 12, 8, 12),
                        number(item.Quantity.ToString()), number(Exact(item.PriceSnapshot, false)), number(Exact(item.FinalPrice, false))));
                }
                return Kit.Stack(0, parts);
            }

            void Refunds(Order order)
            {
                var window = new Dialog(till.shell, Lang.T("Возврат")) { Lives = false, Closed = () => { LoadDetail(true); Load(false); } };
                var refunds = new RefundList(till, order, () => { if (window.IsOpen) window.Draw(); });
                window.Body = refunds.Draw;
                window.Open();
                refunds.Load();
            }
        }

        /// <summary>«Новый заказ» of the archive: the tables, with nothing chosen.</summary>
        void NewFromArchive()
        {
            cart.EndEditing();
            checkId = null;
            cart.Deselect();
            ClosePage();
            Go(Tab.Orders);
        }
    }
}
