using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;

namespace EduPos.Till
{
    /// <summary>An order in a list: what the archive, the profile and the list of all orders have in common.</summary>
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
    /// «История заказов» of the employee and «Все заказы» of the cafe: the list on the left, the chosen check on the right
    /// (frontend/src/features: waiter/WaiterOrderArchive.tsx, admin/pages/OrdersPage.tsx in the terminal's scope).
    /// </summary>
    sealed partial class Terminal
    {
        sealed class HistoryPage { public OrderRow[] Items { get; set; } public string NextCursor { get; set; } }
        sealed class RegisterPage { public OrderRow[] Items { get; set; } public int Page { get; set; } public int Pages { get; set; } }
        sealed class RegisterSummary { public int Total { get; set; } public int Paid { get; set; } public int Unpaid { get; set; } public int Cancelled { get; set; } public decimal Revenue { get; set; } }

        sealed class OrdersPage : IPage
        {
            static readonly string[][] Kinds = { new[] { "all", "Все заказы" }, new[] { "cash", "Наличные" }, new[] { "card", "Карта" }, new[] { "qr", "QR-код" }, new[] { "refunds", "Возвраты" } };
            static readonly string[][] States = { new[] { "all", "Все заказы" }, new[] { "paid", "Оплачен" }, new[] { "active", "Не оплачен" }, new[] { "cancelled", "Отменён" } };
            static readonly string[][] Payments = { new[] { "", "Любая оплата" }, new[] { "cash", "Наличные" }, new[] { "card", "Карта" }, new[] { "qr", "QR-код" }, new[] { "mixed", "Смешанная" } };
            static readonly string[][] Types = { new[] { "", "Любой тип" }, new[] { "dine_in", "В заведении" }, new[] { "delivery", "Доставка" }, new[] { "pickup", "Самовывоз" } };
            static readonly string[][] Periods = { new[] { "today", "Сегодня" }, new[] { "yesterday", "Вчера" }, new[] { "week", "7 дней" }, new[] { "month", "30 дней" }, new[] { "all", "За всё время" }, new[] { "custom", "Свой период" } };

            readonly Terminal till;
            /// <summary>Every order of the cafe, not only those this employee may see in the archive.</summary>
            readonly bool all;
            string kind = "all", payment = "", type = "", period = "today", search = "";
            DateTime from = DateTime.Today, to = DateTime.Today;
            Named waiter;
            Named[] waiters;

            List<OrderRow> rows;
            RegisterSummary summary;
            string cursor, problem;
            int asked, searches;
            bool loading;
            DateTime read;

            string selected, detailProblem;
            Order detail;
            readonly TextBox field;
            readonly Grid holder;
            ScrollViewer list, check;

            public OrdersPage(Terminal till, bool all, string selected)
            {
                this.till = till;
                this.all = all;
                this.selected = selected;
                // A check opened from the profile may be of any day.
                if (selected != null) period = "all";
                field = Kit.Input("", async text =>
                {
                    var number = ++searches;
                    await Task.Delay(350);
                    if (number != searches || search == text.Trim()) return;
                    search = text.Trim();
                    Load(false);
                });
                holder = Kit.Hinted(field, Lang.T("Номер заказа"));
                Load(false);
                if (selected != null) LoadDetail();
                if (all) LoadWaiters();
            }

            // ---- from the server ----

            string Query()
            {
                var query = new List<string>();
                Action<string, string> add = (name, value) => { if (!string.IsNullOrEmpty(value)) query.Add(name + "=" + Uri.EscapeDataString(value)); };
                var today = DateTime.Today;
                DateTime first = from, last = to;
                if (period == "today") first = last = today;
                else if (period == "yesterday") first = last = today.AddDays(-1);
                else if (period == "week") { first = today.AddDays(-6); last = today; }
                else if (period == "month") { first = today.AddDays(-29); last = today; }
                if (!all) { add("filter", kind); add("period", period == "all" ? "all" : "custom"); }
                else
                {
                    if (kind != "all") add("tab", kind);
                    add("search", search);
                    add("paymentMethod", payment);
                    add("orderType", type);
                    add("waiterId", waiter == null ? null : waiter.Id);
                }
                if (period != "all") { add("dateFrom", first.ToString("yyyy-MM-dd")); add("dateTo", last.ToString("yyyy-MM-dd")); }
                return string.Join("&", query);
            }

            /// <param name="more">The next part of the same list.</param>
            async void Load(bool more)
            {
                var number = ++asked;
                var query = Query();
                loading = true;
                problem = null;
                if (!more) read = DateTime.Now;
                till.shell.Invalidate();
                try
                {
                    var known = more ? rows : new List<OrderRow>();
                    if (all)
                    {
                        var page = more ? int.Parse(cursor) : 1;
                        var asks = till.server.Get<RegisterPage>("terminal/orders?" + query + "&page=" + page + "&pageSize=30");
                        var sums = more ? Task.FromResult(summary) : till.server.Get<RegisterSummary>("terminal/orders/summary?" + query);
                        var answer = await asks;
                        var total = await sums;
                        if (number != asked) return;
                        summary = total;
                        cursor = answer.Page < answer.Pages ? (answer.Page + 1).ToString() : null;
                        rows = Joined(known, answer.Items);
                    }
                    else
                    {
                        var answer = await till.server.Get<HistoryPage>("orders/history?" + query + (more ? "&cursor=" + Uri.EscapeDataString(cursor) : ""));
                        if (number != asked) return;
                        cursor = answer.NextCursor;
                        rows = Joined(known, answer.Items);
                    }
                    if (selected == null && rows.Count > 0) { selected = rows[0].Id; LoadDetail(); }
                }
                catch (ServerException error) { if (number == asked) problem = error.Message; }
                if (number != asked) return;
                loading = false;
                till.shell.Invalidate();
            }

            /// <summary>New orders push the list down between two parts of it: the same order must not come twice.</summary>
            static List<OrderRow> Joined(List<OrderRow> known, OrderRow[] fresh)
            {
                var ids = new HashSet<string>(known.Select(row => row.Id));
                return known.Concat((fresh ?? new OrderRow[0]).Where(row => ids.Add(row.Id))).ToList();
            }

            async void LoadDetail()
            {
                var id = selected;
                detailProblem = null;
                if (detail != null && detail.Id != id) detail = null;
                till.shell.Invalidate();
                try
                {
                    var order = await till.server.Get<Order>((all ? "terminal/orders/" : "orders/") + id);
                    if (id == selected) detail = order;
                }
                catch (ServerException error) { if (id == selected) detailProblem = error.Message; }
                till.shell.Invalidate();
            }

            async void LoadWaiters()
            {
                try { waiters = await till.server.Get<Named[]>("terminal/orders/waiters"); till.shell.Invalidate(); }
                catch (ServerException) { }
            }

            // ---- the screen ----

            public bool Press(Key key)
            {
                if (key != Key.Escape) return false;
                till.ClosePage();
                return true;
            }

            void Turn(Action change)
            {
                change();
                selected = null;
                detail = null;
                rows = null;
                list = null;
                Load(false);
            }

            static string Name(string[][] names, string value) { return Lang.T(names.First(known => known[0] == value)[1]); }

            Tile Filter(string label, string[][] options, string now, Action<string> pick, bool on)
            {
                return Kit.Drop(label, () => Dialog.Choose(till.shell, "Показать", options, known => Lang.T(known[1]), known => known[0] == now, known => pick(known[0])), on ? Look.Accent : Look.Plain);
            }

            void PickPeriod(string value)
            {
                if (value != "custom") { Turn(() => period = value); return; }
                till.PickDay("Начиная с", from, first => till.shell.Later(() => till.PickDay("Заканчивая", first > to ? first : to, last => Turn(() => { period = "custom"; from = first < last ? first : last; to = first < last ? last : first; }))));
            }

            public FrameworkElement Build()
            {
                // The list grows by itself while its beginning is on the screen.
                if (!loading && problem == null && rows != null && rows.Count <= 30 && DateTime.Now - read > TimeSpan.FromSeconds(15)) Load(false);
                var span = period == "custom" ? from.ToString("dd.MM.yyyy") + (from == to ? "" : " — " + to.ToString("dd.MM.yyyy")) : Name(Periods, period);
                var filters = new List<object>
                {
                    "*", Filter(span, Periods, period, PickPeriod, period != "today"),
                    "*", Filter(Name(all ? States : Kinds, kind), all ? States : Kinds, kind, value => Turn(() => kind = value), kind != "all"),
                };
                if (all)
                {
                    filters.AddRange(new object[]
                    {
                        "*", Filter(Name(Payments, payment), Payments, payment, value => Turn(() => payment = value), payment != ""),
                        "*", Filter(Name(Types, type), Types, type, value => Turn(() => type = value), type != ""),
                        "*", Kit.Drop(waiter == null ? Lang.T("Все официанты") : waiter.Name, () => Dialog.Choose(till.shell, "Официант", new Named[] { null }.Concat(waiters ?? new Named[0]),
                            known => known == null ? Lang.T("Все официанты") : known.Name, known => known == waiter, known => Turn(() => waiter = known)), waiter == null ? Look.Plain : Look.Accent),
                        "*", Kit.Reuse(holder),
                    });
                }
                var top = Kit.Row(Skin.Gap, 116, new Tile(Lang.T("Назад"), till.ClosePage), all ? 150 : 220, Kit.Label(Lang.T(all ? "Все заказы" : "История заказов")), "*", Kit.Row(Skin.Gap, filters.ToArray()));
                UIElement sums = !all || summary == null ? null : Kit.Box(Kit.Stack(26, new[]
                {
                    Lang.T("Всего заказов") + ": " + summary.Total, Lang.T("Оплачено") + ": " + summary.Paid, Lang.T("Не оплачено") + ": " + summary.Unpaid, Lang.T("Отменено") + ": " + summary.Cancelled, Lang.T("Выручка") + ": " + Format.Money(summary.Revenue),
                }.Select(text => (UIElement)Kit.Text(text, 15, "Soft")), Orientation.Horizontal), "Dark").With(box => { box.MinHeight = 40; box.Padding = new Thickness(14, 8, 14, 8); });
                return Kit.Column(Skin.Gap, "Auto", top, "Auto", sums, "*", Kit.Row(Skin.Gap, "3*", List(), "5*", Detail()));
            }

            FrameworkElement List()
            {
                if (rows == null) return problem != null ? (FrameworkElement)Kit.Notice(Lang.T(problem), Lang.T("Повторить"), () => Load(false)).With(box => box.VerticalAlignment = VerticalAlignment.Top) : Kit.Spinner(34);
                if (rows.Count == 0) return Kit.Empty(Lang.T("За выбранный период заказов нет"));
                var parts = rows.Select(row =>
                {
                    var on = row.Id == selected;
                    var meta = on ? "WhiteMeta" : "Muted";
                    var about = row.Dishes.Length > 0 && !all ? row.Dishes : row.Place + (row.Waiter == null ? "" : " · " + row.Waiter.Name);
                    return (UIElement)new Tile(Kit.Stack(3, Kit.Row(8, "*", Kit.Text(Format.OrderNumber(row.OrderNumber), 17, null, true), "Auto", Kit.Text(Format.Money(row.FinalAmount), 17, null, true)),
                        Kit.Text(about + (string.IsNullOrEmpty(row.OrderSourceNameSnapshot) ? "" : " · " + row.OrderSourceNameSnapshot), 15, on ? "WhiteSoft" : "Soft"), Kit.Text(Format.DayTime(row.ClosedAt ?? row.CreatedAt) + " · " + row.State, 14, meta)),
                        () => { selected = row.Id; check = null; LoadDetail(); }, on ? Look.Accent : Look.Plain).Left().Square().Named(Format.OrderNumber(row.OrderNumber)).With(tile => tile.Padding = new Thickness(14, 9, 14, 9));
                }).ToList();
                if (problem != null) parts.Add(Kit.Notice(Lang.T(problem), Lang.T("Повторить"), () => Load(cursor != null)));
                else if (cursor != null) parts.Add((loading ? new Tile(Kit.Spinner(20)) : new Tile(Lang.T("Показать ещё"), () => Load(true))).Off(loading));
                return Kept(ref list, Kit.Stack(2, parts));
            }

            /// <summary>A list that is built anew stays where it was turned to.</summary>
            static ScrollViewer Kept(ref ScrollViewer view, UIElement content)
            {
                var offset = view == null ? 0 : view.VerticalOffset;
                view = Kit.Scroll(content);
                if (offset > 0) view.Loaded += (sender, e) => ((ScrollViewer)sender).ScrollToVerticalOffset(offset);
                return view;
            }

            FrameworkElement Detail()
            {
                if (selected == null) return Kit.Empty(rows == null || rows.Count == 0 ? "" : Lang.T("Здесь откроется выбранный заказ"));
                if (detail == null) return detailProblem != null ? (FrameworkElement)Kit.Notice(Lang.T(detailProblem), Lang.T("Повторить"), LoadDetail).With(box => box.VerticalAlignment = VerticalAlignment.Top) : Kit.Spinner(34);
                var order = detail;
                var paid = order.Status == "paid";
                var refunded = order.RefundedAmount ?? 0;
                var cashiers = (order.Payments ?? new PaymentPart[0]).Where(part => part.Cashier != null).Select(part => part.Cashier.Name).Distinct().ToList();
                var facts = new List<UIElement>
                {
                    cashiers.Count > 0 ? Kit.Pair(Lang.T("Кассир"), string.Join(", ", cashiers)) : null, order.Waiter == null ? null : Kit.Pair(Lang.T("Официант"), order.Waiter.Name),
                    Kit.Pair(Lang.T("Открыт"), Format.DayTime(order.CreatedAt)), order.ClosedAt == null ? null : Kit.Pair(Lang.T("Закрыт"), Format.DayTime(order.ClosedAt)),
                    string.IsNullOrEmpty(order.OrderSourceNameSnapshot) ? null : Kit.Pair(Lang.T("Источник заказа"), order.OrderSourceNameSnapshot),
                };
                var items = order.Items.Where(item => !paid || !item.Inactive).Select(item => (UIElement)Kit.Stack(8, Kit.Row(10, "*", Kit.Stack(2, Kit.Wrap(item.Title, 16),
                        item.Inactive ? Kit.Text(Lang.T(item.Status == "cancelled" ? "Отменено" : "Отказано"), 14, "Muted") : null, string.IsNullOrEmpty(item.Comment) ? null : Kit.Wrap(item.Comment, 14, "Muted"),
                        string.IsNullOrEmpty(item.RejectReason) ? null : Kit.Wrap(item.RejectReason, 14, "Error"), item.RefundedQuantity > 0 ? Kit.Text(Lang.T("Возвращено") + " · " + item.RefundedQuantity + " / " + item.Quantity, 14, "NoticeInk") : null),
                    60, Kit.Text(item.Quantity.ToString(), 16).RightSide(), 110, Kit.Text(Format.Money(item.PriceSnapshot), 16).RightSide(), 120, Kit.Text(Format.Money(item.FinalPrice), 16).RightSide()).With(row => row.Opacity = item.Inactive ? .55 : 1), Kit.Line()));
                var head = Kit.Stack(8, Kit.Row(10, "*", Kit.Text(Lang.T("Наименование"), 14, "Muted"), 60, Kit.Text(Lang.T("Кол-во"), 14, "Muted").RightSide(), 110, Kit.Text(Lang.T("Цена"), 14, "Muted").RightSide(), 120, Kit.Text(Lang.T("Итого"), 14, "Muted").RightSide()), Kit.Line());
                var totals = new List<UIElement> { Kit.Pair(Lang.T("Итого"), Format.Money(order.TotalAmount)) };
                totals.AddRange(Format.Discounts(order).Select(line => (UIElement)Kit.Pair(line.Key, "−" + Format.Money(line.Value))));
                if (order.ServiceChargeAmount > 0) totals.Add(Kit.Pair(Lang.T("Обслуживание"), Format.Money(order.ServiceChargeAmount.Value)));
                if (order.DeliveryFee > 0) totals.Add(Kit.Pair(Lang.T("Доставка"), Format.Money(order.DeliveryFee.Value)));
                totals.AddRange((order.PackagingCharges ?? new PackagingCharge[0]).Select(line => (UIElement)Kit.Pair(Lang.T("Упаковка") + ": " + line.Name + " × " + Format.Number(line.Quantity), Format.Money(line.Amount))));
                if (order.RoundingAmount > 0) totals.Add(Kit.Pair(Lang.T("Округление"), "−" + Format.Money(order.RoundingAmount.Value)));
                totals.AddRange((order.Taxes ?? new ReceiptTax[0]).Select(tax => (UIElement)Kit.Pair(Lang.T("В т. ч.") + " " + tax.Name + " (" + Format.Number(tax.Rate) + "%)", Format.Money(tax.Amount), 14, "Muted")));
                totals.Add(Kit.Pair(Lang.T(paid ? "Оплачено" : "К оплате"), Format.Money(order.FinalAmount), 21, null, true));
                if (refunded > 0) { totals.Add(Kit.Pair(Lang.T("Возвращено"), Format.Money(refunded), 15, "NoticeInk")); totals.Add(Kit.Pair(Lang.T("Оплата после возврата"), Format.Money(order.FinalAmount - refunded))); }
                var payments = !paid ? new PaymentPart[0] : order.Payments != null && order.Payments.Length > 0 ? order.Payments : order.PaymentMethod == null ? new PaymentPart[0] : new[] { new PaymentPart { Method = order.PaymentMethod, Amount = order.FinalAmount } };

                var content = Kit.Stack(16, Kit.Stack(3, Kit.Text(Lang.T(paid ? "Чек" : "Заказ") + " " + Format.OrderNumber(order.OrderNumber), 26, null, true), Kit.Text(Format.Place(order) + " · " + Status.Order(order.Status), 15, "Muted")),
                    Kit.Box(Kit.Stack(7, facts), "Panel", 16).With(box => box.Padding = new Thickness(16, 12, 16, 12)), string.IsNullOrEmpty(order.Comment) ? null : Kit.Wrap(Lang.T("Комментарий") + " · " + order.Comment, 15, "Soft"),
                    Kit.Stack(8, new UIElement[] { head }.Concat(items)), Kit.Stack(8, totals),
                    payments.Length == 0 ? null : Kit.Stack(8, new UIElement[] { Kit.Line(), Kit.Text(Lang.T("Оплата"), 16, null, true) }.Concat(payments.Select(part => (UIElement)Kit.Pair(Lang.T(Format.Method(part.Method)), Format.Money(part.Amount))))));

                var rights = till.Rights;
                var actions = new List<object>();
                if (paid && (rights.Prints || rights.AsksToPrint)) { actions.Add("*"); actions.Add((till.shell.Doing("print") ? new Tile(Kit.Spinner(20)) : new Tile(Lang.T("Печать чека"), () => till.PrintOrder(order, false))).Off(till.shell.Doing("print"))); }
                if (paid && rights.Operation("refunds") && order.PaymentStatus != "refunded")
                {
                    // An employee asks for a refund on the day of the check; later the office does it.
                    var today = Day(order.ClosedAt ?? order.CreatedAt) == Day(DateTime.UtcNow.ToString("o"));
                    actions.Add("*");
                    actions.Add(new Tile(Lang.T("Возврат"), () => till.AskForRefund(order, null)).Off(!today).Hint(today ? null : Lang.T("Возврат можно запросить только в день оплаты")));
                }
                var view = Kit.Box(Kept(ref check, content.At(0, 18, 8, 18)), "Tile", 20);
                return actions.Count == 0 ? (FrameworkElement)view : Kit.Column(Skin.Gap, "*", view, "Auto", Kit.Row(Skin.Gap, actions.ToArray()));
            }

            /// <summary>The day of the cafe, whatever the clock of the computer is set to.</summary>
            static DateTime Day(string iso)
            {
                DateTimeOffset time;
                return DateTimeOffset.TryParse(iso, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal, out time) ? time.ToOffset(TimeSpan.FromHours(6)).Date : DateTime.MinValue;
            }
        }
    }
}
