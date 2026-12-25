using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>A paid addition to one portion: the price of the dish is made of them.</summary>
    sealed class ReceiptExtra
    {
        public string Name { get; set; }
        public int Quantity { get; set; }
        public decimal Amount { get; set; }
        public string Line { get { return "+ " + Name + (Quantity > 1 ? "\u00A0×" + Quantity : "") + " " + Format.Money(Amount); } }
    }

    sealed class ReceiptLine
    {
        public string DishNameSnapshot { get; set; }
        public string DishVariantNameSnapshot { get; set; }
        public decimal Quantity { get; set; }
        public decimal PriceSnapshot { get; set; }
        public decimal FinalPrice { get; set; }
        public int? GuestNumber { get; set; }
        public ReceiptExtra[] Modifiers { get; set; }
        public IEnumerable<string> Extras { get { return (Modifiers ?? new ReceiptExtra[0]).Select(extra => extra.Line); } }
        public string Title { get { return string.IsNullOrEmpty(DishVariantNameSnapshot) ? DishNameSnapshot : DishNameSnapshot + " · " + DishVariantNameSnapshot; } }
    }

    sealed class ReceiptTax { public string Name { get; set; } public decimal Rate { get; set; } public decimal Amount { get; set; } public decimal SalesAmount { get; set; } }
    sealed class PackagingCharge { public string Name { get; set; } public decimal Quantity { get; set; } public decimal Amount { get; set; } }
    sealed class ReceiptGuest { public string Client { get; set; } public decimal Earned { get; set; } }

    /// <summary>GET /payments/:order/receipt.</summary>
    sealed class Receipt
    {
        public string ReceiptLanguage { get; set; }
        public bool? ReceiptPrintCafeName { get; set; }
        public bool? ReceiptPrintAddress { get; set; }
        public bool? ReceiptPrintPhone { get; set; }
        public bool? ReceiptPrintComment { get; set; }
        public bool? ReceiptPrintTaxTotals { get; set; }
        public string Comment { get; set; }
        public ReceiptTax[] Taxes { get; set; }
        public string ReceiptLogoData { get; set; }
        public string CafeName { get; set; }
        public string Address { get; set; }
        public string Phone { get; set; }
        public string Phone2 { get; set; }
        public string Instagram { get; set; }
        public string Website { get; set; }
        public string OrderNumber { get; set; }
        public decimal? TableNumber { get; set; }
        public string Source { get; set; }
        public string Waiter { get; set; }
        public string Date { get; set; }
        public ReceiptLine[] Items { get; set; }
        public decimal TotalAmount { get; set; }
        public decimal DiscountAmount { get; set; }
        public string PromotionName { get; set; }
        public decimal? PromotionAmount { get; set; }
        public decimal? LoyaltyDiscount { get; set; }
        public decimal? LoyaltySpent { get; set; }
        public ReceiptGuest Loyalty { get; set; }
        public decimal? ServiceChargeAmount { get; set; }
        public decimal? DeliveryFee { get; set; }
        public PackagingCharge[] PackagingCharges { get; set; }
        public decimal? RoundingAmount { get; set; }
        public decimal FinalAmount { get; set; }
        public string PaymentMethod { get; set; }
        public PaymentPart[] Payments { get; set; }
        public string Thanks { get; set; }
    }

    /// <summary>What the fiscal register answered.</summary>
    sealed class FiscalAnswer
    {
        public bool Success { get; set; }
        public bool Simulated { get; set; }
        public string FiscalReceiptNumber { get; set; }
        public string FiscalSign { get; set; }
        public string QrCode { get; set; }
        public string Error { get; set; }
    }

    /// <summary>
    /// The receipt for paper, the same as the browser's till prints (frontend/src/features/waiter/printReceipt.ts) and the
    /// server makes for the print program (backend/src/receipt-prints/receipt-document.ts): change them together.
    /// </summary>
    static class ReceiptComposer
    {
        const string Thanks = "Спасибо за покупку!";
        const string Nbsp = "\u00A0";

        /// <summary>The receipt has a language of its own, whatever the till speaks.</summary>
        static readonly Dictionary<string, string> Kyrgyz = new Dictionary<string, string>
        {
            { "Счёт", "Эсеп" }, { "Тестовый чек", "Сыноо чеги" }, { "Фискальный чек", "Фискалдык чек" }, { "Товарный чек", "Товардык чек" }, { "Самовывоз", "Өзү алып кетүү" },
            { "Доставка", "Жеткирүү" }, { "Стол", "Үстөл" }, { "Онлайн-заказ", "Онлайн заказ" }, { "Наименование", "Аталышы" }, { "Кол-во", "Саны" }, { "Цена", "Баасы" },
            { "Скидка", "Арзандатуу" }, { "Скидка клиента", "Кардардын арзандатуусу" }, { "Бонусами", "Бонус менен" }, { "Обслуживание", "Тейлөө" }, { "Упаковка", "Таңгак" },
            { "Округление", "Тегеректөө" }, { "Итого", "Жыйынтык" }, { "Продажи по налогу", "Салык боюнча сатуу суммасы" }, { "В т. ч.", "Анын ичинде" }, { "Оплата", "Төлөм" },
            { "Наличные", "Нак акча" }, { "Смешанная", "Аралаш" }, { "Клиент", "Кардар" }, { "Начислено бонусов", "Кошулган бонус" }, { "Тестовый чек №", "Сыноо чеги №" },
            { "Фискальный чек №", "Фискалдык чек №" }, { "ФП", "Фискалдык белги" }, { "Счёт. Не является фискальным документом.", "Эсеп. Фискалдык документ болуп саналбайт." },
            { "Гость", "Конок" }, { Thanks, "Сатып алганыңыз үчүн рахмат!" },
        };

        public static ReceiptDocument Build(Receipt r, bool preliminary = false, FiscalAnswer issued = null)
        {
            var fiscal = !preliminary && issued != null && issued.Success ? issued : null;
            Func<string, string> t = text => r.ReceiptLanguage == "ky" && Kyrgyz.TryGetValue(text, out var word) ? word : text;
            var blocks = new List<ReceiptBlock>();
            Action<string, float, bool, float> centered = (text, size, bold, after) =>
            {
                if (!string.IsNullOrWhiteSpace(text)) blocks.Add(new ReceiptBlock { Kind = "text", Text = text.Trim(), Size = size, Align = "center", Bold = bold, After = after });
            };
            Action<string, string, float, bool> pair = (left, right, size, bold) => blocks.Add(new ReceiptBlock { Kind = "pair", Left = left, Right = right, Size = size, Bold = bold });
            Action<string> line = style => blocks.Add(new ReceiptBlock { Kind = "line", Style = style });

            var kind = t(preliminary ? "Счёт" : fiscal == null ? "Товарный чек" : fiscal.Simulated ? "Тестовый чек" : "Фискальный чек");
            var number = Format.OrderNumber(r.OrderNumber);
            // The tax service requires the venue's details on a fiscal receipt whatever the settings say.
            var required = fiscal != null && !fiscal.Simulated;

            if (!string.IsNullOrEmpty(r.ReceiptLogoData)) blocks.Add(new ReceiptBlock { Kind = "image", Data = r.ReceiptLogoData, MaxWidth = 170, MaxHeight = 75, After = 7 });
            if (required || r.ReceiptPrintCafeName != false) centered(r.CafeName, 21, true, 5);
            centered(kind, 15, true, 5);
            if (required || r.ReceiptPrintAddress != false) centered(r.Address, 12, false, 0);
            if (required || r.ReceiptPrintPhone != false) centered(string.Join(" · ", new[] { r.Phone, r.Phone2 }.Select(Phone).Where(phone => phone.Length > 0)), 12, false, 0);
            if (!string.IsNullOrEmpty(r.Instagram)) centered("Instagram: " + r.Instagram, 12, false, 0);
            if (!string.IsNullOrEmpty(r.Website)) centered(t("Сайт") + ": " + r.Website, 12, false, 0);
            centered(Clock(r.Date), 12, false, 0);
            line("dash");
            var away = r.Source == "delivery" || r.Source == "pickup";
            var place = away ? t(r.Source == "pickup" ? "Самовывоз" : "Доставка") : t("Стол") + " " + Format.Plain(r.TableNumber ?? 0).Replace('.', ',');
            centered(number + " · " + place + " · " + (r.Source == "delivery" && r.Waiter == "Онлайн-заказ" ? t(r.Waiter) : r.Waiter), 13, false, 0);
            line("dash");
            blocks.Add(new ReceiptBlock { Kind = "items", Head = new[] { t("Наименование"), t("Кол-во"), t("Цена"), t("Сумма") }, Rows = Items(r, t) });
            line("solid");

            if (r.DiscountAmount > 0) pair(t("Сумма"), Format.Money(r.TotalAmount), 13, false);
            foreach (var discount in Discounts(r, t)) pair(discount.Key, "−" + Format.Money(discount.Value), 13, false);
            if (r.ServiceChargeAmount > 0) pair(t("Обслуживание"), Format.Money(r.ServiceChargeAmount.Value), 13, false);
            if (r.DeliveryFee > 0) pair(t("Доставка"), Format.Money(r.DeliveryFee.Value), 13, false);
            foreach (var charge in r.PackagingCharges ?? new PackagingCharge[0]) pair(t("Упаковка") + ": " + charge.Name + Nbsp + "×" + Nbsp + Format.Plain(charge.Quantity), Format.Money(charge.Amount), 13, false);
            if (r.RoundingAmount > 0) pair(t("Округление"), "−" + Format.Money(r.RoundingAmount.Value), 13, false);
            pair(t("Итого"), Format.Money(r.FinalAmount), 20, true);
            var taxes = r.Taxes ?? new ReceiptTax[0];
            if (!preliminary && fiscal == null)
            {
                if (r.ReceiptPrintTaxTotals == true) foreach (var tax in taxes) pair(t("Продажи по налогу") + " · " + tax.Name + " (" + Format.Number(tax.Rate) + "%)", Format.Money(tax.SalesAmount), 13, false);
                foreach (var tax in taxes) pair(t("В т. ч.") + " " + tax.Name + " (" + Format.Number(tax.Rate) + "%)", Format.Money(tax.Amount), 13, false);
            }
            line("solid");

            if (!preliminary)
            {
                var payments = r.Payments != null && r.Payments.Length > 0 ? r.Payments
                    : r.PaymentMethod == null ? new PaymentPart[0] : new[] { new PaymentPart { Method = r.PaymentMethod, Amount = r.FinalAmount } };
                if (payments.Length > 0)
                {
                    blocks.Add(new ReceiptBlock { Kind = "text", Text = t("Оплата"), Size = 12 });
                    foreach (var payment in payments) pair(t(Format.Method(payment.Method)), Format.Money(payment.Amount), 11, false);
                }
                else pair(t("Оплата"), "—", 11, false);
                if (r.Loyalty != null)
                {
                    pair(t("Клиент"), r.Loyalty.Client ?? "", 13, false);
                    if (r.Loyalty.Earned > 0) pair(t("Начислено бонусов"), "+" + Format.Money(r.Loyalty.Earned), 13, false);
                }
            }
            if (fiscal != null)
            {
                line("dash");
                if (!string.IsNullOrEmpty(fiscal.FiscalReceiptNumber)) pair(t(fiscal.Simulated ? "Тестовый чек №" : "Фискальный чек №"), fiscal.FiscalReceiptNumber, 13, false);
                if (!string.IsNullOrEmpty(fiscal.FiscalSign)) pair(t("ФП"), fiscal.FiscalSign, 13, false);
                if (!fiscal.Simulated && !string.IsNullOrEmpty(fiscal.QrCode))
                {
                    // The register gives either a ready picture or the link to draw.
                    if (fiscal.QrCode.StartsWith("data:image", StringComparison.Ordinal)) blocks.Add(new ReceiptBlock { Kind = "image", Data = fiscal.QrCode, MaxWidth = 142, MaxHeight = 142, After = 2 });
                    else
                    {
                        var rows = Qr.Rows(fiscal.QrCode);
                        if (rows != null) blocks.Add(new ReceiptBlock { Kind = "qr", Size = 142, Rows = rows });
                    }
                }
            }
            if (!preliminary && fiscal == null && r.ReceiptPrintComment == true && !string.IsNullOrWhiteSpace(r.Comment))
                blocks.Add(new ReceiptBlock { Kind = "text", Text = t("Комментарий") + ": " + r.Comment.Trim(), Size = 13 });
            line("dash");
            centered(preliminary ? t("Счёт. Не является фискальным документом.") : Farewell(r, t), 13, false, 0);
            return new ReceiptDocument { Title = kind + " " + number, Blocks = blocks.ToArray() };
        }

        /// <summary>With the guest system every guest's dishes stand under the guest and the sum they pay.</summary>
        static object[] Items(Receipt r, Func<string, string> t)
        {
            Func<ReceiptLine, object> row = item => new ReceiptItem { Cells = new[] { string.Join("\n", new[] { item.Title }.Concat(item.Extras)), Format.Plain(item.Quantity), Format.Money(item.PriceSnapshot), Format.Money(item.FinalPrice) } };
            var guests = r.Items.Select(item => item.GuestNumber ?? 1).Distinct().OrderBy(guest => guest).ToList();
            if (guests.Count < 2 || !r.Items.Any(item => item.GuestNumber > 0)) return r.Items.Select(row).ToArray();
            return guests.SelectMany(guest =>
            {
                var own = r.Items.Where(item => (item.GuestNumber ?? 1) == guest).ToList();
                return new object[] { new ReceiptItem { Guest = true, Name = t("Гость") + " " + guest, Sum = Format.Money(own.Sum(item => item.FinalPrice)) } }.Concat(own.Select(row));
            }).ToArray();
        }

        /// <summary>The last words of a receipt: the cafe's own, or the usual ones in the language of the receipt.</summary>
        public static string Farewell(Receipt r, Func<string, string> t) { return r.Thanks == Thanks ? t(Thanks) : r.Thanks; }

        public static IEnumerable<KeyValuePair<string, decimal>> Discounts(Receipt r, Func<string, string> t)
        {
            decimal promotion = r.PromotionAmount ?? 0, client = r.LoyaltyDiscount ?? 0, bonuses = r.LoyaltySpent ?? 0;
            return new[]
            {
                new KeyValuePair<string, decimal>(t("Скидка"), Format.Round(r.DiscountAmount - promotion - client - bonuses)),
                new KeyValuePair<string, decimal>(string.IsNullOrEmpty(r.PromotionName) ? t("Скидка") : r.PromotionName, promotion),
                new KeyValuePair<string, decimal>(t("Скидка клиента"), client),
                new KeyValuePair<string, decimal>(t("Бонусами"), bonuses),
            }.Where(discount => discount.Value > 0);
        }

        static string Phone(string phone)
        {
            var text = (phone ?? "").Trim();
            var digits = Regex.Replace(text, @"\D", "");
            return digits.Length == 12 && digits.StartsWith("996", StringComparison.Ordinal)
                ? "+996" + Nbsp + digits.Substring(3, 3) + Nbsp + digits.Substring(6, 3) + Nbsp + digits.Substring(9) : text;
        }

        /// <summary>The cafe's time, not that of the computer: its clock may stand in another zone.</summary>
        static string Clock(string iso)
        {
            DateTimeOffset time;
            if (!DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out time)) time = DateTimeOffset.Now;
            return time.ToOffset(TimeSpan.FromHours(6)).ToString("dd.MM.yyyy, HH:mm", CultureInfo.InvariantCulture);
        }
    }

    /// <summary>
    /// The square code of a fiscal receipt: ISO/IEC 18004, bytes in UTF-8, correction level M, as the browser's till
    /// draws it. The rows are strings of 0 and 1 without the white border.
    /// </summary>
    static class Qr
    {
        static readonly int[] Correction = { 0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28 };
        static readonly int[] Blocks = { 0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49 };

        /// <summary>Null — the text is too long for a code.</summary>
        /// <param name="mask">-1 — the one that is easiest to read.</param>
        public static string[] Rows(string text, int mask = -1)
        {
            var data = System.Text.Encoding.UTF8.GetBytes(text);
            var version = Enumerable.Range(1, 40).FirstOrDefault(number => 4 + (number < 10 ? 8 : 16) + data.Length * 8 <= Capacity(number) * 8);
            if (version == 0) return null;
            var words = Interleave(Pack(data, version), version);
            var size = version * 4 + 17;
            bool[,] dark = new bool[size, size], taken = new bool[size, size];
            Frame(dark, taken, version, size);
            Fill(dark, taken, words, size);
            if (mask < 0) mask = Enumerable.Range(0, 8).OrderBy(number => Penalty(Masked(dark, taken, number, size), size)).First();
            var result = Masked(dark, taken, mask, size);
            return Enumerable.Range(0, size).Select(y => string.Concat(Enumerable.Range(0, size).Select(x => result[y, x] ? '1' : '0'))).ToArray();
        }

        static int RawWords(int version)
        {
            var modules = (16 * version + 128) * version + 64;
            if (version >= 2)
            {
                var marks = version / 7 + 2;
                modules -= (25 * marks - 10) * marks - 55;
                if (version >= 7) modules -= 36;
            }
            return modules / 8;
        }

        static int Capacity(int version) { return RawWords(version) - Correction[version] * Blocks[version]; }

        static byte[] Pack(byte[] data, int version)
        {
            var bits = new List<bool>();
            Action<int, int> put = (value, count) => { for (var bit = count - 1; bit >= 0; bit--) bits.Add((value >> bit & 1) != 0); };
            put(4, 4);
            put(data.Length, version < 10 ? 8 : 16);
            foreach (var part in data) put(part, 8);
            var capacity = Capacity(version) * 8;
            put(0, Math.Min(4, capacity - bits.Count));
            put(0, (8 - bits.Count % 8) % 8);
            for (var filler = 0xEC; bits.Count < capacity; filler ^= 0xEC ^ 0x11) put(filler, 8);
            var words = new byte[bits.Count / 8];
            for (var index = 0; index < bits.Count; index++) if (bits[index]) words[index / 8] |= (byte)(128 >> index % 8);
            return words;
        }

        static int Multiply(int left, int right)
        {
            var result = 0;
            for (var bit = 7; bit >= 0; bit--) result = (result << 1) ^ ((result >> 7) * 0x11D) ^ ((right >> bit & 1) * left);
            return result;
        }

        static byte[] Remainder(byte[] block, int degree)
        {
            var divisor = new int[degree];
            divisor[degree - 1] = 1;
            for (int step = 0, root = 1; step < degree; step++, root = Multiply(root, 2))
                for (var index = 0; index < degree; index++) divisor[index] = Multiply(divisor[index], root) ^ (index + 1 < degree ? divisor[index + 1] : 0);
            var result = new int[degree];
            foreach (var part in block)
            {
                var factor = part ^ result[0];
                Array.Copy(result, 1, result, 0, degree - 1);
                result[degree - 1] = 0;
                for (var index = 0; index < degree; index++) result[index] ^= Multiply(divisor[index], factor);
            }
            return result.Select(value => (byte)value).ToArray();
        }

        static byte[] Interleave(byte[] data, int version)
        {
            int count = Blocks[version], degree = Correction[version], raw = RawWords(version), shortBlocks = count - raw % count, shortLength = raw / count - degree;
            var parts = new List<byte[]>();
            for (int index = 0, start = 0; index < count; index++)
            {
                var length = shortLength + (index < shortBlocks ? 0 : 1);
                parts.Add(data.Skip(start).Take(length).ToArray());
                start += length;
            }
            var checks = parts.Select(part => Remainder(part, degree)).ToList();
            var result = new List<byte>();
            for (var index = 0; index <= shortLength; index++) result.AddRange(parts.Where(part => index < part.Length).Select(part => part[index]));
            for (var index = 0; index < degree; index++) result.AddRange(checks.Select(check => check[index]));
            return result.ToArray();
        }

        static void Frame(bool[,] dark, bool[,] taken, int version, int size)
        {
            Action<int, int, bool> set = (x, y, on) => { dark[y, x] = on; taken[y, x] = true; };
            for (var index = 0; index < size; index++) { set(6, index, index % 2 == 0); set(index, 6, index % 2 == 0); }
            foreach (var corner in new[] { new[] { 3, 3 }, new[] { size - 4, 3 }, new[] { 3, size - 4 } })
            {
                for (var dy = -4; dy <= 4; dy++)
                    for (var dx = -4; dx <= 4; dx++)
                    {
                        int far = Math.Max(Math.Abs(dx), Math.Abs(dy)), x = corner[0] + dx, y = corner[1] + dy;
                        if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, far != 2 && far != 4);
                    }
            }
            if (version >= 2)
            {
                int marks = version / 7 + 2, step = version == 32 ? 26 : (version * 4 + marks * 2 + 1) / (marks * 2 - 2) * 2;
                var places = new[] { 6 }.Concat(Enumerable.Range(0, marks - 1).Select(index => size - 7 - index * step).Reverse()).ToArray();
                for (var row = 0; row < marks; row++)
                    for (var column = 0; column < marks; column++)
                    {
                        if ((row == 0 && column == 0) || (row == 0 && column == marks - 1) || (row == marks - 1 && column == 0)) continue;
                        for (var dy = -2; dy <= 2; dy++)
                            for (var dx = -2; dx <= 2; dx++) set(places[column] + dx, places[row] + dy, Math.Max(Math.Abs(dx), Math.Abs(dy)) != 1);
                    }
            }
            Format(dark, taken, 0, size);
            if (version < 7) return;
            var rest = version;
            for (var index = 0; index < 12; index++) rest = (rest << 1) ^ ((rest >> 11) * 0x1F25);
            var bits = version << 12 | rest;
            for (var index = 0; index < 18; index++)
            {
                var on = (bits >> index & 1) != 0;
                int near = index / 3, far = size - 11 + index % 3;
                set(far, near, on);
                set(near, far, on);
            }
        }

        static void Format(bool[,] dark, bool[,] taken, int mask, int size)
        {
            Action<int, int, bool> set = (x, y, on) => { dark[y, x] = on; if (taken != null) taken[y, x] = true; };
            // The correction level M is 0 in these bits.
            var rest = mask;
            for (var index = 0; index < 10; index++) rest = (rest << 1) ^ ((rest >> 9) * 0x537);
            var bits = (mask << 10 | rest) ^ 0x5412;
            Func<int, bool> bit = index => (bits >> index & 1) != 0;
            for (var index = 0; index <= 5; index++) set(8, index, bit(index));
            set(8, 7, bit(6));
            set(8, 8, bit(7));
            set(7, 8, bit(8));
            for (var index = 9; index < 15; index++) set(14 - index, 8, bit(index));
            for (var index = 0; index < 8; index++) set(size - 1 - index, 8, bit(index));
            for (var index = 8; index < 15; index++) set(8, size - 15 + index, bit(index));
            set(8, size - 8, true);
        }

        static void Fill(bool[,] dark, bool[,] taken, byte[] words, int size)
        {
            var index = 0;
            for (var right = size - 1; right >= 1; right -= 2)
            {
                if (right == 6) right = 5;
                for (var step = 0; step < size; step++)
                    for (var side = 0; side < 2; side++)
                    {
                        int x = right - side, y = (right + 1 & 2) == 0 ? size - 1 - step : step;
                        if (taken[y, x] || index >= words.Length * 8) continue;
                        dark[y, x] = (words[index / 8] >> (7 - index % 8) & 1) != 0;
                        index++;
                    }
            }
        }

        static bool Turns(int mask, int x, int y)
        {
            switch (mask)
            {
                case 0: return (x + y) % 2 == 0;
                case 1: return y % 2 == 0;
                case 2: return x % 3 == 0;
                case 3: return (x + y) % 3 == 0;
                case 4: return (x / 3 + y / 2) % 2 == 0;
                case 5: return x * y % 2 + x * y % 3 == 0;
                case 6: return (x * y % 2 + x * y % 3) % 2 == 0;
                default: return ((x + y) % 2 + x * y % 3) % 2 == 0;
            }
        }

        static bool[,] Masked(bool[,] dark, bool[,] taken, int mask, int size)
        {
            var result = (bool[,])dark.Clone();
            for (var y = 0; y < size; y++) for (var x = 0; x < size; x++) if (!taken[y, x]) result[y, x] ^= Turns(mask, x, y);
            Format(result, null, mask, size);
            return result;
        }

        /// <summary>Long stripes, solid squares, look-alikes of the corners and an uneven shade are hard to read.</summary>
        static int Penalty(bool[,] dark, int size)
        {
            int penalty = 0, black = 0;
            for (var way = 0; way < 2; way++)
            {
                for (var line = 0; line < size; line++)
                {
                    var text = new char[size];
                    for (var index = 0; index < size; index++) text[index] = (way == 0 ? dark[line, index] : dark[index, line]) ? '1' : '0';
                    var row = new string(text);
                    foreach (Match run in Regex.Matches(row, "0{5,}|1{5,}")) penalty += run.Length - 2;
                    for (var at = 0; at + 11 <= size; at++) if (string.CompareOrdinal(row, at, "10111010000", 0, 11) == 0 || string.CompareOrdinal(row, at, "00001011101", 0, 11) == 0) penalty += 40;
                }
            }
            for (var y = 0; y < size; y++)
                for (var x = 0; x < size; x++)
                {
                    if (dark[y, x]) black++;
                    if (y + 1 < size && x + 1 < size && dark[y, x] == dark[y, x + 1] && dark[y, x] == dark[y + 1, x] && dark[y, x] == dark[y + 1, x + 1]) penalty += 3;
                }
            return penalty + Math.Abs(black * 20 - size * size * 10) / (size * size) * 10;
        }
    }
}
