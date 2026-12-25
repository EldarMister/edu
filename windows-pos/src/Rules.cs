using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>Sums, numbers and names the way every screen of EDU POS writes them (frontend/src/lib/format.ts).</summary>
    static class Format
    {
        const string Nbsp = "\u00A0";
        static readonly NumberFormatInfo Russian = new NumberFormatInfo { NumberGroupSeparator = Nbsp, NumberDecimalSeparator = ",", NegativeSign = "-", NumberGroupSizes = new[] { 3 } };

        public static decimal Round(decimal amount) { return Math.Round(amount, 2, MidpointRounding.AwayFromZero); }

        /// <summary>«Округлять итог»: tyiyns are dropped in the guest's favour.</summary>
        public static decimal RoundOrder(decimal amount) { return Math.Floor(Round(amount)); }

        /// <summary>1063 → «1 063 с».</summary>
        public static string Money(decimal value)
        {
            var amount = Round(value);
            return amount.ToString(amount == decimal.Truncate(amount) ? "N0" : "N2", Russian) + " с";
        }

        public static string Number(decimal value, int digits = 2)
        {
            return Math.Round(value, digits, MidpointRounding.AwayFromZero).ToString("#,0." + new string('#', digits), Russian);
        }

        /// <summary>A number for the server and for a field a person types into: «12.5».</summary>
        public static string Plain(decimal value) { return value.ToString("0.##", CultureInfo.InvariantCulture); }

        /// <summary>№000006 → №6.</summary>
        public static string OrderNumber(string value) { return Regex.Replace(value ?? "", @"^(\D*)0+(\d+)$", "$1$2"); }

        /// <summary>The number without its sign, for a big tile.</summary>
        public static string Digits(string orderNumber) { return OrderNumber(orderNumber).TrimStart('№', '#', ' '); }

        public static string Table(Table table)
        {
            if (table == null) return "";
            return string.IsNullOrEmpty(table.Name) ? Lang.T("Стол") + " " + Number(table.Number) : table.Name;
        }

        public static string HallSuffix(Table table) { return table == null || table.Hall == null || string.IsNullOrEmpty(table.Hall.Name) ? "" : " · " + table.Hall.Name; }

        public static string Place(Order order)
        {
            if (order.Source == "pickup") return Lang.T("Самовывоз");
            return order.Source == "delivery" ? Lang.T("Доставка") : Table(order.Table) + HallSuffix(order.Table);
        }

        public static DateTime Time(string iso)
        {
            DateTimeOffset time;
            return DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out time) ? time.LocalDateTime : DateTime.Now;
        }

        public static string HourMinute(string iso) { return Time(iso).ToString("HH:mm", CultureInfo.InvariantCulture); }
        public static string DayMonth(string iso) { return Time(iso).ToString("dd.MM", CultureInfo.InvariantCulture); }
        public static string DayTime(string iso) { return Time(iso).ToString("dd.MM.yyyy HH:mm", CultureInfo.InvariantCulture); }

        /// <summary>«25 мин», «1 ч 05 мин» since the moment.</summary>
        public static string Since(string iso)
        {
            var span = DateTime.Now - Time(iso);
            var minutes = Math.Max(0, (int)span.TotalMinutes);
            return minutes < 60 ? minutes + " " + Lang.T("мин") : minutes / 60 + " " + Lang.T("ч") + " " + (minutes % 60).ToString("00") + " " + Lang.T("мин");
        }

        public static string Method(string method)
        {
            switch (method)
            {
                case "qr": return "QR-код";
                case "cash": return "Наличные";
                case "card": return "Карта";
                case "mixed": return "Смешанная";
                default: return "—";
            }
        }

        public static string MethodShort(string method) { return method == "qr" ? "QR" : Method(method); }

        public static bool Split(Order order) { return (order.Payments ?? new PaymentPart[0]).Any(part => part.Source == "split"); }

        /// <summary>How the order was paid, in one cell: «Смешанная (Наличные 500 с · QR 300 с)».</summary>
        public static string Payment(Order order)
        {
            if (string.IsNullOrEmpty(order.PaymentMethod)) return "—";
            var payments = order.Payments ?? new PaymentPart[0];
            if (Split(order)) return Lang.T("Раздельная оплата") + ": " + string.Join(" / ", payments.Select(part => Money(part.Amount)));
            var label = Lang.T(MethodShort(order.PaymentMethod));
            if (order.PaymentMethod != "mixed") return label;
            var parts = new[] { "cash", "card", "qr" }.Where(method => payments.Any(part => part.Method == method))
                .Select(method => Lang.T(MethodShort(method)) + " " + Money(payments.Where(part => part.Method == method).Sum(part => part.Amount))).ToList();
            return parts.Count > 0 ? label + " (" + string.Join(" · ", parts) + ")" : label;
        }

        /// <summary>The same in one word, where its parts are listed beside it.</summary>
        public static string PaymentName(Order order) { return Lang.T(Split(order) ? "Раздельная оплата" : Method(order.PaymentMethod)); }

        public static string Phone(string phone)
        {
            var digits = Regex.Replace(phone ?? "", @"\D", "");
            return digits.Length == 12 && digits.StartsWith("996", StringComparison.Ordinal)
                ? "+996 " + digits.Substring(3, 3) + " " + digits.Substring(6, 3) + " " + digits.Substring(9) : phone;
        }

        /// <summary>«блюдо, блюда, блюд».</summary>
        public static string Plural(int count, string one, string few, string many)
        {
            int tens = count % 100, units = count % 10;
            return tens > 10 && tens < 20 ? many : units == 1 ? one : units > 1 && units < 5 ? few : many;
        }

        /// <summary>The order's discounts as lines of the check: the menu's own, the promotion, the guest's of ordo +.</summary>
        public static List<KeyValuePair<string, decimal>> Discounts(Order order)
        {
            decimal promotion = order.PromotionAmount ?? 0, client = order.LoyaltyDiscount ?? 0, bonuses = order.LoyaltySpent ?? 0;
            return new List<KeyValuePair<string, decimal>>
            {
                new KeyValuePair<string, decimal>(Lang.T("Скидка"), Round(order.DiscountAmount - promotion - client - bonuses)),
                new KeyValuePair<string, decimal>(string.IsNullOrEmpty(order.PromotionName) ? Lang.T("Скидка") : order.PromotionName, promotion),
                new KeyValuePair<string, decimal>(Lang.T("Скидка клиента"), client),
                new KeyValuePair<string, decimal>(Lang.T("Бонусами"), bonuses),
            }.Where(line => line.Value > 0).ToList();
        }
    }

    enum Tone { None, Green, Red, Orange, Blue, Purple, Pink }

    /// <summary>What stage an order, a dish or a table is at, in words and colours (frontend/src/lib/status.ts).</summary>
    static class Status
    {
        static readonly Dictionary<string, string> Orders = new Dictionary<string, string>
        {
            { "draft", "Черновик" }, { "sent_to_kitchen", "Отправлен на кухню" }, { "accepted_by_kitchen", "Принят кухней" }, { "cooking", "Готовится" },
            { "ready", "Готов" }, { "picked_up", "Забран" }, { "served", "Подан гостям" }, { "waiting_payment", "Ожидает оплаты" }, { "paid", "Оплачен" },
            { "rejected", "Отказан" }, { "partially_rejected", "Частичный отказ" }, { "cancelled", "Отменён" },
        };
        static readonly Dictionary<string, string> Tables = new Dictionary<string, string>
        {
            { "free", "Свободен" }, { "occupied", "Занят" }, { "sent_to_kitchen", "На кухне" }, { "accepted", "Готовится" }, { "cooking", "Готовится" },
            { "ready", "Готов" }, { "served", "Подан" }, { "waiting_payment", "Оплата" }, { "paid", "Оплачен" },
        };
        static readonly Dictionary<string, string> Items = new Dictionary<string, string>
        {
            { "new", "Отправлен" }, { "accepted", "Принят" }, { "cooking", "Готовится" }, { "ready", "Готов" }, { "served", "Подан" }, { "rejected", "Отказ" }, { "cancelled", "Отменён" },
        };

        static string Name(Dictionary<string, string> names, string status) { return status != null && names.TryGetValue(status, out var name) ? Lang.T(name) : status ?? ""; }

        public static string Order(string status) { return Name(Orders, status); }
        public static string Table(string status) { return Name(Tables, status); }
        public static string Item(string status) { return Name(Items, status); }

        /// <summary>Where a dish of an order is, in the words of the waiter's phone.</summary>
        public static string Dish(string status)
        {
            return Lang.T(status == "ready" ? "Готово" : status == "served" ? "Подано" : status == "accepted" || status == "cooking" ? "Готовится" : status == "rejected" ? "Отказано" : status == "cancelled" ? "Отменено" : "Ожидает");
        }

        /// <summary>The same in the facts about one dish: served is ready there.</summary>
        public static string Fact(string status) { return Dish(status == "served" ? "ready" : status); }

        public static Tone OrderTone(string status)
        {
            switch (status)
            {
                case "sent_to_kitchen": case "accepted_by_kitchen": case "cooking": return Tone.Orange;
                case "ready": case "picked_up": return Tone.Blue;
                case "served": return Tone.Purple;
                case "waiting_payment": return Tone.Pink;
                case "draft": case "rejected": case "partially_rejected": return Tone.Red;
                default: return Tone.None;
            }
        }

        public static Tone TableTone(string status)
        {
            switch (status)
            {
                case "occupied": return Tone.Red;
                case "sent_to_kitchen": case "accepted": case "cooking": return Tone.Orange;
                case "ready": return Tone.Blue;
                case "served": return Tone.Purple;
                case "waiting_payment": return Tone.Pink;
                default: return Tone.None;
            }
        }

        public static Tone ItemTone(string status)
        {
            switch (status)
            {
                case "new": case "accepted": case "cooking": return Tone.Orange;
                case "ready": return Tone.Blue;
                case "served": return Tone.Purple;
                case "rejected": return Tone.Red;
                default: return Tone.None;
            }
        }
    }

    struct Verdict
    {
        public bool Allowed;
        public string Reason;
        public static Verdict Yes { get { return new Verdict { Allowed = true, Reason = "" }; } }
        public static Verdict No(string reason) { return new Verdict { Reason = Lang.T(reason) }; }
    }

    /// <summary>What the cafe lets an employee change at each stage of an order (frontend/src/lib/order-permissions.ts). The server checks the same.</summary>
    /// <summary>
    /// The stages at which dishes may be cancelled and changed: the cafe's own, and any of them for whom the position lifts
    /// them (frontend/src/features/waiter/useOrderPolicies.ts; the server does the same).
    /// </summary>
    sealed class Policies
    {
        readonly Dictionary<string, StagePermission> stages;
        readonly bool cancels, edits;

        public Policies(CafeSettings cafe, Rights rights)
        {
            stages = cafe == null ? null : cafe.WaiterOrderPermissions;
            cancels = rights.May("tillCancel");
            edits = rights.May("tillEdit");
        }

        /// <param name="number">Which stage it is, counting from the draft: without the cafe's own settings it is the first four.</param>
        public bool Allow(string stage, int number, bool cancel)
        {
            if (cancel ? cancels : edits) return true;
            if (stages == null) return number < 4;
            return stages.TryGetValue(stage, out var policy) && policy != null && (cancel ? policy.Cancel : policy.Edit);
        }
    }

    static class Stages
    {
        public struct Paper { public bool Any, Servable; }

        /// <summary>
        /// Dishes of the stations that work by paper tickets only: nobody marks them ready, so they are served at once
        /// (ticketDishes in frontend/src/features/kitchen/stations.ts; the server checks the same).
        /// </summary>
        public static Paper Tickets(Order order, PrepStation[] stations)
        {
            var kitchen = order.Status == "sent_to_kitchen" || order.Status == "accepted_by_kitchen" || order.Status == "cooking" || order.Status == "partially_rejected";
            if (!kitchen || order.Items == null) return new Paper();
            var pending = order.Items.Where(item => item.Status == "new" || item.Status == "accepted" || item.Status == "cooking").ToList();
            var dishes = pending.Count(item => stations.Any(station => station.OrderMode == "tickets" && station.Id == item.PrepStation));
            // What is taken away is given out when all of it is ready; at a table dishes are served as they come.
            return new Paper { Any = dishes > 0, Servable = dishes > 0 && (!Orders.Away(order) || dishes == pending.Count) };
        }

        /// <summary>The order has dishes that are printed for the cooks.</summary>
        public static bool Printed(Order order, PrepStation[] stations)
        {
            return order.Items != null && order.Items.Any(item => !item.Inactive && stations.Any(station => (station.OrderMode ?? "screen") != "screen" && station.Id == item.PrepStation));
        }

        static readonly string[][] All =
        {
            new[] { "draft", "Черновик" }, new[] { "sent_to_kitchen", "Отправлен на кухню" }, new[] { "accepted_by_kitchen", "Принят кухней" }, new[] { "cooking", "Готовится" },
            new[] { "ready", "Готов" }, new[] { "picked_up", "Забран" }, new[] { "served", "Подан гостям" }, new[] { "waiting_payment", "Ожидает оплаты" },
        };

        static string Stage(Order order, OrderItem item)
        {
            if (order.Status == "waiting_payment" || order.Status == "draft") return order.Status;
            if ((item.Status == "ready" || item.Status == "served") && order.Status == "picked_up") return "picked_up";
            switch (item.Status)
            {
                case "accepted": return "accepted_by_kitchen";
                case "cooking": case "ready": case "served": return item.Status;
                default: return "sent_to_kitchen";
            }
        }

        public static Verdict Item(Order order, OrderItem item, bool cancel, Policies policies)
        {
            if (order.Status == "paid" || (order.Payments ?? new PaymentPart[0]).Any(part => part.Amount > 0))
                return Verdict.No("Сначала выполните отмену оплаты / возврат через администратора.");
            if (order.Status == "cancelled" || order.Status == "rejected" || item.Inactive) return Verdict.No("Позиция уже завершена.");
            var stage = Stage(order, item);
            var index = Array.FindIndex(All, known => known[0] == stage);
            return policies.Allow(stage, index, cancel) ? Verdict.Yes
                : new Verdict { Reason = Lang.T(cancel ? "Отмена запрещена" : "Редактирование запрещено") + ": " + Lang.T("этап") + " «" + Lang.T(All[index][1]) + "»." };
        }

        public static Verdict Whole(Order order, bool cancel, Policies policies)
        {
            if (!cancel && Orders.Away(order) && (order.Status == "picked_up" || order.Status == "served" || order.Status == "waiting_payment"))
                return Verdict.No("Состав доставки уже передан курьеру");
            var results = order.Items.Where(item => !item.Inactive).Select(item => Item(order, item, cancel, policies)).ToList();
            var allowed = results.Count > 0 && (cancel ? results.All(result => result.Allowed) : results.Any(result => result.Allowed));
            if (allowed) return Verdict.Yes;
            var refusal = results.Where(result => !result.Allowed).ToList();
            return refusal.Count > 0 ? refusal[0] : Verdict.No("Нет действующих позиций.");
        }
    }

    static class Orders
    {
        /// <summary>Delivery or pickup: there is no table behind it.</summary>
        public static bool Away(Order order) { return order.Source == "delivery" || order.Source == "pickup"; }

        /// <summary>From the Atlas application: its composition is fixed and the courier marks the delivery there.</summary>
        public static bool Atlas(Order order) { return order.ExternalOrderId != null && order.ExternalOrderId.StartsWith("atlas:", StringComparison.Ordinal); }

        /// <summary>Paid outside the till; null — the till takes the money.</summary>
        public static string PaidOutside(Order order)
        {
            return order.ExternalPayment == "online" ? Lang.T("Оплачен онлайн") : order.ExternalPayment == "courier" ? Lang.T("Оплата курьеру") : null;
        }

        /// <summary>
        /// Handing over by a code is off until Atlas has its own part (couriers' codes): without it any code is refused, and a
        /// ready order the courier pays for is closed with «Курьер оплатил» (frontend/src/lib/atlas-order.ts).
        /// </summary>
        static readonly bool ByCode = false;

        /// <summary>The courier will take it by the code they tell the cashier.</summary>
        public static bool AwaitsCourier(Order order)
        {
            return ByCode && Atlas(order) && order.Source == "delivery"
                && new[] { "sent_to_kitchen", "accepted_by_kitchen", "cooking", "ready", "partially_rejected" }.Contains(order.Status);
        }

        /// <summary>The courier has taken the order but the money has not been received.</summary>
        public static bool CourierMayPay(Order order)
        {
            return order.ExternalPayment == "courier" && ((!ByCode && order.Status == "ready") || order.Status == "picked_up" || order.Status == "served" || order.Status == "waiting_payment");
        }

        /// <summary>Checks split from one order belong together.</summary>
        public static string Family(Order order) { return order.SplitFromOrderId ?? order.Id; }
    }

    /// <summary>Taking money: the parts of a mixed payment, the change, equal shares (paymentAmounts.ts, splitBillModel.ts).</summary>
    static class Money
    {
        /// <summary>What may stand in a field for a sum: digits and up to two after the point. Null — refused.</summary>
        public static string Normalize(string value)
        {
            var text = (value ?? "").Replace(',', '.');
            if (text.StartsWith(".", StringComparison.Ordinal)) text = "0" + text;
            return Regex.IsMatch(text, @"^\d*(?:\.\d{0,2})?$") && text.Length <= 14 ? text : null;
        }

        public static decimal Parse(string value)
        {
            decimal amount;
            return decimal.TryParse((value ?? "").Replace(',', '.'), NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out amount) ? amount : 0;
        }

        /// <summary>Round sums a guest is likely to give: 1 063 → 1 100 and 1 500.</summary>
        public static decimal[] QuickCash(decimal due)
        {
            if (due <= 0) return new decimal[0];
            decimal step = due < 500 ? 50 : due < 2000 ? 100 : 500, next = due < 500 ? 50 : due < 2000 ? 500 : 1000;
            var first = Math.Ceiling(due / step) * step;
            return new[] { first, (Math.Floor(first / next) + 1) * next };
        }

        public sealed class Tender
        {
            public decimal Cash, Card, Qr, Remaining, Change;
            /// <summary>More than the total by card or QR: nothing to give the change from.</summary>
            public bool Over;
        }

        public static Tender Totals(decimal due, decimal cashReceived, decimal card, decimal qr)
        {
            var cash = Math.Min(cashReceived, Math.Max(0, due - card - qr));
            return new Tender { Cash = cash, Card = card, Qr = qr, Remaining = Math.Max(0, due - card - qr - cash), Change = cashReceived - cash, Over = card + qr > due };
        }

        public static int MaxShares(decimal total) { return (int)Math.Min(10, Math.Round(total * 100)); }

        public static decimal[] Shares(decimal total, int count)
        {
            long cents = (long)Math.Round(total * 100), share = cents / count;
            return Enumerable.Range(0, count).Select(index => (share + (index < cents % count ? 1 : 0)) / 100m).ToArray();
        }

        public static bool ValidShares(decimal total, IList<decimal> amounts)
        {
            return amounts.Count >= 2 && amounts.All(amount => amount >= 0.01m) && amounts.Sum() == total;
        }

        /// <summary>One share has changed: the next unpaid one takes the difference.</summary>
        public static string[] AdjustShare(string[] inputs, int index, string value, bool[] paid, decimal total)
        {
            var next = (string[])inputs.Clone();
            next[index] = value;
            var other = Array.FindIndex(next, index + 1, input => true);
            while (other >= 0 && other < next.Length && paid[other]) other++;
            if (other < 0 || other >= next.Length)
            {
                other = index - 1;
                while (other >= 0 && paid[other]) other--;
            }
            if (other >= 0) next[other] = Format.Plain(Math.Max(0, total - next.Where((input, at) => at != other).Sum(Parse)));
            return next;
        }

        static bool CanSplit(Order order)
        {
            var items = order.Items.Where(item => !item.Inactive).ToList();
            return (order.Status == "served" || order.Status == "waiting_payment") && !order.RequiresWaiterDecision
                && (string.IsNullOrEmpty(order.PaymentStatus) || order.PaymentStatus == "pending") && items.Count > 0 && items.All(item => item.Status == "served");
        }

        public static bool Indivisible(OrderItem item) { return item.Quantity <= 1 || item.WeightGrams > 0; }

        /// <summary>Some dishes may go to a check of their own.</summary>
        public static bool CanSplitItems(Order order)
        {
            var items = order.Items.Where(item => !item.Inactive).ToList();
            return CanSplit(order) && !string.IsNullOrEmpty(order.UpdatedAt) && !Orders.Away(order) && (order.Source != "qr" || order.Waiter != null)
                && (items.Count > 1 || items.Any(item => !Indivisible(item)));
        }

        public static bool CanSplitAmount(Order order) { return CanSplit(order) && MaxShares(order.FinalAmount) >= 2; }
    }
}
