using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>
    /// The cooks' ticket the till writes by itself while the server is silent, the same as the server's
    /// (backend/src/kitchen/kitchen-ticket-document.ts): change them together.
    /// </summary>
    static class KitchenPaper
    {
        static readonly Dictionary<string, string> Kyrgyz = new Dictionary<string, string>
        {
            { "ПОВТОР", "КАЙТАЛОО" }, { "ДОЗАКАЗ", "КОШУМЧА ЗАКАЗ" }, { "ОТМЕНА", "ЖОККО ЧЫГАРУУ" }, { "Комментарий к заказу", "Заказга комментарий" }, { "С собой", "Алып кетүүгө" },
            { "Без", "Кошпогула:" }, { "Стол", "Үстөл" }, { "Доставка", "Жеткирүү" }, { "Самовывоз", "Өзү алып кетүү" },
        };

        /// <param name="more">The cook already has a ticket of this order.</param>
        public static ReceiptDocument Build(string station, Order order, List<OrderItem> added, List<OrderItem> removed, bool more, bool repeat, bool kyrgyz)
        {
            Func<string, string> t = text => kyrgyz && Kyrgyz.TryGetValue(text, out var word) ? word : text;
            var blocks = new List<ReceiptBlock>();
            Action<string, float, bool, float> centered = (text, size, bold, after) => blocks.Add(new ReceiptBlock { Kind = "text", Text = text, Size = size, Align = "center", Bold = bold, After = after });
            Action<string> line = style => blocks.Add(new ReceiptBlock { Kind = "line", Style = style });
            Action<string> part = title => { line("solid"); centered(t(title), 21, true, 5); };
            Action<List<OrderItem>, string> list = (items, sign) =>
            {
                foreach (var item in items)
                {
                    var details = Details(item, order, t);
                    blocks.Add(new ReceiptBlock { Kind = "text", Text = sign + item.Quantity + " × " + item.Title, Size = 19, Bold = true, After = details == "" ? 7 : 0 });
                    if (details != "") blocks.Add(new ReceiptBlock { Kind = "text", Text = details, Size = 16, After = 7 });
                }
            };
            var number = Format.OrderNumber(order.OrderNumber);
            if (repeat) centered(t("ПОВТОР"), 21, true, 3);
            centered(station, 14, true, 2);
            centered(number, 32, true, 0);
            centered(Place(order, t), 21, true, 3);
            centered(string.Join(" · ", new[] { DateTime.Now.ToString("dd.MM.yyyy, HH:mm"), order.Waiter == null ? null : order.Waiter.Name.Trim() }.Where(text => !string.IsNullOrEmpty(text))), 12, false, 0);
            if (added.Count > 0)
            {
                if (more) part("ДОЗАКАЗ");
                else line("dash");
                list(added, "");
            }
            if (removed.Count > 0) { part("ОТМЕНА"); list(removed, "−"); }
            var comment = (order.Comment ?? "").Trim();
            if (comment != "" && comment != "Заказ из QR-меню" && added.Count > 0)
            {
                line("dash");
                blocks.Add(new ReceiptBlock { Kind = "text", Text = t("Комментарий к заказу") + ": " + comment, Size = 16, Bold = true });
            }
            return new ReceiptDocument { Title = station + " " + number, Blocks = blocks.ToArray() };
        }

        static string Place(Order order, Func<string, string> t)
        {
            if (Orders.Away(order)) return t(order.Source == "pickup" ? "Самовывоз" : "Доставка");
            return t("Стол") + " " + Format.Plain(order.Table.Number) + (order.Table.Hall == null || string.IsNullOrWhiteSpace(order.Table.Hall.Name) ? "" : " · " + order.Table.Hall.Name.Trim());
        }

        static string Details(OrderItem item, Order order, Func<string, string> t)
        {
            var lines = new List<string>();
            foreach (var part in (item.SetComponents ?? new OrderSetPart[0]).Where(part => part.Action != "removed"))
            {
                var final = part.FinalNameSnapshot != null;
                string name = final ? part.FinalNameSnapshot : part.OriginalNameSnapshot, size = final ? part.FinalVariantNameSnapshot : part.OriginalVariantNameSnapshot;
                lines.Add("– " + name + (string.IsNullOrEmpty(size) ? "" : " · " + size) + (part.Quantity > 1 ? " ×" + part.Quantity : ""));
            }
            lines.AddRange((item.ModifierSelections ?? new Modifier[0]).Select(option => string.IsNullOrEmpty(option.ReplacesIngredientName)
                ? "+ " + option.Name + (option.Quantity > 1 ? " ×" + option.Quantity : "") : option.ReplacesIngredientName + " → " + option.Name));
            lines.AddRange((item.ExcludedIngredientNames ?? new string[0]).Select(name => t("Без") + " " + name));
            if (item.Takeaway && !Orders.Away(order)) lines.Add(t("С собой"));
            var comment = (order.Source == "qr" ? Regex.Replace(item.Comment ?? "", @"^\s*Гость\s+\d+\s*(·\s*|$)", "") : item.Comment ?? "").Trim();
            if (comment != "") lines.Add("« " + comment + " »");
            return string.Join("\n", lines);
        }
    }
}
