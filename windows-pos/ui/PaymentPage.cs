using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using EduPos.Print;

namespace EduPos.Till
{
    sealed class Offer
    {
        public string Id { get; set; }
        public string Name { get; set; }
        /// <summary>percent or fixed.</summary>
        public string Type { get; set; }
        public decimal Value { get; set; }
        public bool Birthday { get; set; }
        public bool Automatic { get; set; }
        public decimal Amount { get; set; }
        public decimal FinalAmount { get; set; }
        /// <summary>Why this employee may not take payment with it, or null.</summary>
        public string Restricted { get; set; }
    }

    /// <summary>Promotions for the check; Loyalty — the cafe has ordo + connected.</summary>
    sealed class OfferList { public decimal BaseAmount { get; set; } public string Blocked { get; set; } public Offer[] Offers { get; set; } public bool? Loyalty { get; set; } }

    sealed class LoyaltyClient
    {
        public string Id { get; set; }
        public string Name { get; set; }
        public string CardNumber { get; set; }
        public string Group { get; set; }
        /// <summary>bonus or discount.</summary>
        public string Program { get; set; }
        public decimal Percent { get; set; }
        public decimal Balance { get; set; }
        public bool BirthdayToday { get; set; }
        public string Conditions { get { return Group + " · " + Lang.T(Program == "bonus" ? "Бонусы" : "Скидка") + " " + Format.Number(Percent) + "%"; } }
    }

    sealed class LoyaltyEffect { public string Program { get; set; } public decimal Percent { get; set; } public decimal Balance { get; set; } public decimal Discount { get; set; } public decimal Spent { get; set; } public decimal Earned { get; set; } }
    sealed class PriceQuote { public decimal BaseAmount { get; set; } public decimal FinalAmount { get; set; } public decimal PromotionAmount { get; set; } public LoyaltyEffect Loyalty { get; set; } }

    /// <summary>
    /// Taking the money: the keys on the left, what is paid and how on the right
    /// (frontend/src/features/waiter: FullScreenPayment, PaymentModal, CheckoutDiscount, CheckoutClient, SplitBillSheet).
    /// </summary>
    sealed partial class Terminal
    {
        static readonly string[][] Methods = { new[] { "cash", "Наличные" }, new[] { "card", "Карта" }, new[] { "qr", "QR-код" } };

        /// <summary>
        /// The window of the payment. The order in it is the one it was opened with: when it changes meanwhile, the server
        /// says so and nothing is taken.
        /// </summary>
        sealed partial class PaymentPage
        {
            readonly Terminal till;
            readonly string orderId;
            readonly Order order;
            readonly Dialog window;
            readonly Fields fields = new Fields();

            readonly Dictionary<string, string> draft = new Dictionary<string, string> { { "cash", "" }, { "card", "" }, { "qr", "" } };
            string active, problem, pricedAs;
            /// <summary>The first key replaces the sum put there by the till.</summary>
            bool replace = true, busy, paid, sharing;
            bool? print;

            PaymentPage(Terminal till, Order order)
            {
                this.till = till;
                this.order = order;
                orderId = order.Id;
                window = new Dialog(till.shell, Lang.T("Оплата заказа") + " · " + Format.OrderNumber(order.OrderNumber)) { Fill = true, Fixed = true, Pad = new Thickness(0), Body = Build, Resized = till.shell.Invalidate };
                LoadOffers();
            }

            /// <param name="split">amount or equal — straight to the parts of the check, without the payment itself.</param>
            public static void Open(Terminal till, Order order, string split)
            {
                var payment = new PaymentPage(till, order);
                if (split == null) payment.window.Open();
                else payment.ShowParts(split, true);
            }

            // ---- the sums ----

            void Focused(string method)
            {
                active = method;
                replace = true;
                till.shell.Invalidate();
            }

            void Activate(string method)
            {
                if (Entered(method) > 0) return;
                replace = true;
                var tender = Tender;
                if (tender.Remaining > 0) draft[method] = Format.Plain(tender.Remaining);
                // The only way of payment is changed for another until the cashier divides the sum.
                else if (Methods.Count(known => Entered(known[0]) > 0) == 1 && !tender.Over)
                {
                    foreach (var known in Methods) draft[known[0]] = "";
                    draft[method] = Format.Plain(Total);
                }
                till.shell.Invalidate();
            }

            void Put(string method, string value)
            {
                var next = Money.Normalize(value);
                if (next != null)
                {
                    draft[method] = next;
                    replace = false;
                }
                till.shell.Invalidate();
            }

            void PressDigit(string key)
            {
                if (active == null || busy) return;
                var value = draft[active];
                if (key == "clear") Put(active, "");
                else if (key == null) Put(active, value.Length > 0 ? value.Substring(0, value.Length - 1) : "");
                else Put(active, (replace || (value == "0" && key != ".") ? "" : value) + key);
            }

            void Exact()
            {
                if (active == null) return;
                Put(active, Format.Plain(Math.Max(0, Total - Methods.Where(known => known[0] != active).Sum(known => Entered(known[0])))));
                replace = true;
            }

            // ---- the screen ----

            bool QrMissing { get { return QrImage == null && (Entered("qr") > 0 || (Total == 0 && active == "qr")); } }

            bool CanConfirm
            {
                get
                {
                    var tender = Tender;
                    return PriceReady && active != null && Enabled.Contains(active) && Served && !busy && !paid && tender.Remaining == 0 && !tender.Over && !QrMissing;
                }
            }

            List<string> SplitModes()
            {
                var modes = new List<string>();
                if (Served && Total * 100 >= 2 && Enabled.Any(method => method != "qr" || QrImage != null)) { modes.Add("amount"); modes.Add("equal"); }
                if (Served && till.store.CanWork && Money.CanSplitItems(order)) modes.Add("items");
                return modes;
            }

            /// <summary>Between the least and the most, as a part of the height of the window.</summary>
            double High(double least, double part, double most) { return Math.Max(least, Math.Min(most, till.shell.Area.Height * part / 100)); }

            FrameworkElement Build()
            {
                // The sums already put in were for another price.
                var priced = (Chosen == null ? "" : Chosen.Id) + ":" + (client == null ? "" : client.Id) + ":" + Total;
                if (pricedAs != priced)
                {
                    foreach (var known in Methods) draft[known[0]] = "";
                    active = null;
                    pricedAs = priced;
                }
                var room = till.shell.Area;
                var side = room.Width >= 1280 ? 32 : room.Width >= 900 ? 24 : 16;
                var keys = new Border { Child = Pad(room.Width), Padding = new Thickness(side), Background = Skin.Of("EduBack"), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 0, 1, 0) };
                var sums = new Border { Child = Sums(room.Width), MaxWidth = 1024, Padding = new Thickness(room.Width >= 1280 ? 48 : room.Width >= 900 ? 32 : 20, High(16, 3, 40), room.Width >= 1280 ? 48 : room.Width >= 900 ? 32 : 20, High(16, 3, 40)) };
                // The two sides are even parts of the width, whatever is around them.
                Func<UIElement, Grid> part = child => { var grid = new Grid(); grid.Children.Add(child); return grid; };
                return Kit.Scroll(Kit.Row(0, "9*", part(keys), "11*", part(sums)).With(row => { row.MinHeight = Math.Max(576, room.Height - 49); row.SnapsToDevicePixels = true; }));
            }

            FrameworkElement Pad(double width)
            {
                bool large = width >= 1024, huge = width >= 1280;
                var grid = new Spans(6, huge ? 16 : 12) { MaxWidth = 896 };
                Action<int, Tile, bool> key = (span, tile, off) => grid.Add(span, tile.Off(off).Springs().With(made =>
                {
                    made.MinHeight = 52;
                    made.Padding = new Thickness(0);
                    made.Corners = new CornerRadius(12);
                    made.Inks("EduText").Backs("EduCard", "EduCard").Sinks("EduBack").Ring("EduBorder", 1).Fades(.5);
                }));
                Func<string, double, double, int, TextBlock> face = (text, size, line, weight) => Edu.Word(text, size, line, null, weight).Figures().Centered().With(block => { if (text == "⌫") { block.FontFamily = new FontFamily("Segoe UI Symbol"); block.FontWeight = FontWeights.Normal; } });
                if (Enabled.Contains("cash"))
                {
                    var tender = Tender;
                    var due = tender.Cash + tender.Remaining;
                    var quick = Money.QuickCash(due > 0 ? due : Total);
                    double size = huge ? 36 : large ? 30 : 24;
                    for (var index = 0; index < 2; index++)
                    {
                        if (index >= quick.Length)
                        {
                            grid.Add(3, new System.Windows.Shapes.Rectangle { RadiusX = 11.5, RadiusY = 11.5, Stroke = Skin.Of("EduBorder"), StrokeThickness = 1, StrokeDashArray = new DoubleCollection { 3, 3 } });
                            continue;
                        }
                        var sum = quick[index];
                        key(3, new Tile(face(Format.Money(sum), size, size, 600), () => { active = "cash"; Put("cash", Format.Plain(sum)); replace = true; }, Look.Bare).Named(Lang.T("Быстрая сумма наличными") + " " + Format.Money(sum)),
                            busy || due <= 0 || (active != null && active != "cash"));
                    }
                }
                double digit = huge ? 48 : large ? 36 : 30;
                foreach (var symbol in new[] { "7", "8", "9", "4", "5", "6", "1", "2", "3", ".", "0", "⌫" })
                    key(2, new Tile(face(symbol, digit, digit, 500), () => PressDigit(symbol == "⌫" ? null : symbol), Look.Bare).Named(symbol == "⌫" ? Lang.T("Стереть цифру") : symbol), busy || active == null);
                key(4, new Tile(face(Lang.T("Точная сумма"), large ? 24 : 20, large ? 32 : 28, 600), Exact, Look.Bare).Named(Lang.T("Точная сумма")), busy || active == null);
                key(2, new Tile(face("C", large ? 36 : 30, large ? 40 : 36, 500), () => PressDigit("clear"), Look.Bare).Named(Lang.T("Очистить сумму")), busy || active == null);
                return grid;
            }

            /// <summary>One way of payment: its name, the change under «Наличные» and a field for the sum.</summary>
            Tile Method(string method, string name, double width, double high)
            {
                var on = active == method;
                var tender = Tender;
                var change = method == "cash" && !tender.Over && tender.Change > 0 ? Edu.Word(Lang.T("Сдача") + " " + Format.Money(tender.Change), 14, 20, "EduSecond") : null;
                double letters = width >= 1280 ? 20 : 18, side = width >= 900 ? 20 : 12, sum = width >= 1024 ? 30 : 24, line = width >= 1024 ? 36 : 32;
                var box = fields.At(method, draft[method], text => Put(method, text), () =>
                {
                    var made = new TextBox { Tag = "own", TextAlignment = TextAlignment.Right, Background = Brushes.Transparent, Foreground = Skin.Of("EduText"), CaretBrush = Skin.Of("EduText"), SelectionBrush = Skin.Of("Accent"), BorderThickness = Kit.Edge(0),
                        Padding = new Thickness(0), FontWeight = FontWeights.SemiBold, VerticalContentAlignment = VerticalAlignment.Center, Template = Kit.FieldShape(0) };
                    Typography.SetNumeralAlignment(made, FontNumeralAlignment.Tabular);
                    System.Windows.Automation.AutomationProperties.SetName(made, name + " " + Lang.T("сумма"));
                    made.GotKeyboardFocus += (sender, e) => { if (typedInto != method) { typedInto = method; Focused(method); } };
                    made.LostKeyboardFocus += (sender, e) => { if (e.NewFocus is TextBox) typedInto = null; };
                    made.PreviewMouseLeftButtonUp += (sender, e) => Activate(method);
                    made.PreviewKeyDown += (sender, e) => { if (e.Key == Key.Enter) { Activate(method); e.Handled = true; } };
                    return made;
                });
                box.FontSize = sum;
                box.Height = line + 8;
                box.IsEnabled = !busy;
                box.Foreground = Skin.Of("EduText");
                box.Margin = new Thickness(-2, 0, -2, 0);
                var field = new Grid { VerticalAlignment = VerticalAlignment.Center };
                if (draft[method] == "") field.Children.Add(Edu.Word("0", sum, line, "EduLight", 600).Figures().RightSide());
                field.Children.Add(box);
                var som = Edu.Word("с", 14, 20, "EduMuted").With(text => { text.VerticalAlignment = VerticalAlignment.Top; text.Margin = new Thickness(0, width >= 1024 ? 17.5 : 15.5, 0, 0); });
                var inner = new Columns();
                inner.Children.Add(Kit.Row(12, "Auto", Kit.Icon(method == "qr" ? "qr" : method, 0, on ? "EduLink" : "EduMuted"), "*", Kit.Stack(0, Edu.Words(name, letters, 28, "EduText", 500), change).With(stack => stack.VerticalAlignment = VerticalAlignment.Center)));
                inner.Children.Add(Kit.Row(6, "*", field, "Auto", som).With(row => row.VerticalAlignment = VerticalAlignment.Center));
                return new Tile(inner, () => { box.Focus(); Focused(method); Activate(method); }, Look.Bare).Left().Named(name).Off(busy).With(tile =>
                {
                    tile.MinHeight = high;
                    tile.Padding = new Thickness(side + 1, 7, side + 1, 7);
                    tile.Corners = new CornerRadius(12);
                    tile.Cursor = Cursors.IBeam;
                    tile.VerticalContentAlignment = VerticalAlignment.Stretch;
                    if (on) tile.Backs("EduTint", "EduTint").Ring("EduLink", 1);
                    else tile.Backs(null, "EduBack").Ring("EduBorder", 1);
                    if (on) inner.Halo = new Border { BorderBrush = Skin.Of("EduPrimarySoft"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(11), Margin = new Thickness(-side, -6, -side, -6), IsHitTestVisible = false };
                    tile.Fades(1);
                });
            }

            string typedInto;

            /// <summary>The name of the way and the sum: the sum has two fifths of the line, not less than 88.</summary>
            sealed class Columns : Panel
            {
                Border halo;
                /// <summary>A second line around the chosen one, inside of the first.</summary>
                public Border Halo { set { halo = value; Children.Add(value); } }

                double Sum(double width) { return Math.Max(88, width * .4); }

                protected override Size MeasureOverride(Size available)
                {
                    var width = double.IsInfinity(available.Width) ? 400 : available.Width;
                    Children[0].Measure(new Size(Math.Max(0, width - 12 - Sum(width)), double.PositiveInfinity));
                    Children[1].Measure(new Size(Sum(width), double.PositiveInfinity));
                    if (halo != null) halo.Measure(available);
                    return new Size(width, Math.Max(Children[0].DesiredSize.Height, Children[1].DesiredSize.Height));
                }

                protected override Size ArrangeOverride(Size size)
                {
                    var sum = Sum(size.Width);
                    Children[0].Arrange(new Rect(0, 0, Math.Max(0, size.Width - 12 - sum), size.Height));
                    Children[1].Arrange(new Rect(size.Width - sum, 0, sum, size.Height));
                    if (halo != null) halo.Arrange(new Rect(size));
                    return size;
                }
            }

            FrameworkElement Sums(double width)
            {
                var tender = Tender;
                double between = High(12, 2.2, 24), near = High(8, 1.2, 12), high = High(56, 8.5, 80), above = High(8, 1.5, 16);
                var huge = width >= 1280;
                var enabled = Methods.Where(known => Enabled.Contains(known[0])).ToList();
                var showQr = QrImage != null && (active == "qr" || Entered("qr") > 0);
                Func<UIElement, Border> lined = child => new Border { Child = child, BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 1, 0, 0), Padding = new Thickness(0, above, 0, 0) };

                var price = Price();
                var head = Kit.Stack(0, Edu.Word(Format.Place(order), 16, 24, "EduMuted"),
                    Kit.Row(16, "*", Edu.Word(Lang.T("К оплате"), huge ? 24 : 20, huge ? 32 : 28, "EduSecond", 500), "Auto", Edu.Word(Format.Money(Total), huge ? 48 : 36, huge ? 48 : 40, "EduText", 600).Figures()).Baseline().At(0, 4, 0, 0),
                    price == null ? null : price.At(0, 8, 0, 0));
                var options = Kit.Row(16, "Auto", PrintOption(), "*", new Border(), "Auto", showQr ? QrLink() : null).With(row => row.MinHeight = 36);
                var ways = enabled.Count == 0 ? (UIElement)Edu.Small(Lang.T("Нет доступных способов оплаты"), "EduWarning")
                    : Kit.Stack(near, new UIElement[] { Edu.Word(Lang.T("Способ оплаты"), 16, 24, "EduSecond", 500) }.Concat(enabled.Select(known => Method(known[0], Lang.T(known[1]), width, high))));
                var state = lined(Kit.Stack(High(4, 1, 12),
                    tender.Over ? (UIElement)Edu.Words(Lang.T("Сумма превышает итог заказа"), 16, 24, "EduDanger") : Kit.Row(12, "*", Edu.Word(Lang.T("Осталось к оплате"), 16, 24, "EduMuted"), "Auto", Edu.Word(Format.Money(tender.Remaining), 16, 24, "EduText", 500)),
                    till.Rights.Prints || showQr ? options : null, problem == null ? null : Edu.Words(Lang.T(problem), 16, 24, "EduDanger")));

                var modes = SplitModes();
                Func<Tile, Tile> large = tile => tile.Springs().With(made => { made.MinHeight = high; made.Padding = new Thickness(20, 0, 20, 0); made.Corners = new CornerRadius(12); made.FontSize = huge ? 20 : 18; });
                var parts = large(Edu.Btn("Разделить", () => till.ChooseSplit(modes, new[] { "amount", "items", "equal" }, mode => { if (mode == "items") { window.Close(); till.SplitItems(order); } else ShowParts(mode, false); }), Look.Second))
                    .With(tile => tile.Padding = new Thickness(21, 0, 21, 0)).Off(busy || sharing || !PriceReady || modes.Count == 0);
                var accept = large(Edu.Btn("Принять оплату", Confirm, Look.Green, true, busy)).Off(!CanConfirm);
                return Kit.Column(between, "*", Kit.Stack(between, head,
                        Served ? null : new Border { Child = Edu.Small(Lang.T("Нельзя принять оплату: есть неподанные блюда."), "EduWarning"), Background = Skin.Of("EduTintWarn"), CornerRadius = new CornerRadius(12), Padding = new Thickness(12, 8, 12, 8) },
                        ways, QrImage == null && (active == "qr" || Entered("qr") > 0) ? Edu.Small(Lang.T("QR-код не загружен. Добавьте его в настройках или выберите другой способ оплаты."), "EduWarning") : null, state),
                    "Auto", lined(Kit.Row(12, "+", parts, "+", accept)));
            }

            // ---- the receipt on paper and the code for the guest ----

            bool Prints { get { return till.Rights.Prints && (print ?? (till.store.Cafe == null ? null : till.store.Cafe.ReceiptAutoPrint) ?? true); } }

            /// <summary>«Напечатать товарный чек», on by default.</summary>
            Tile PrintOption()
            {
                if (!till.Rights.Prints) return null;
                var on = Prints;
                return Ticked(Lang.T("Напечатать товарный чек"), on, () => { print = !on; till.shell.Invalidate(); }).Off(busy);
            }

            static Tile Ticked(string text, bool on, Action click)
            {
                return new Tile(Kit.Row(8, "Auto", Edu.Tick(on), "*", Edu.Word(text, 14, 20)), click, Look.Bare).Left().Named(text).With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(0, 8, 0, 8); tile.FontWeight = FontWeights.Normal; tile.HorizontalAlignment = HorizontalAlignment.Left; });
            }

            Tile QrLink()
            {
                var word = Edu.Word(Lang.T("Показать QR-код для оплаты"), 14, 20, "EduLink", 500);
                return new Tile(word, ShowQr, Look.Bare).Named(word.Text).With(tile =>
                {
                    tile.MinHeight = 0;
                    tile.Padding = new Thickness(0, 8, 0, 8);
                    tile.MouseEnter += (sender, e) => word.TextDecorations = TextDecorations.Underline;
                    tile.MouseLeave += (sender, e) => word.TextDecorations = null;
                });
            }

            void ShowQr()
            {
                var amount = Entered("qr") > 0 ? Entered("qr") : Total;
                ImageSource picture = null;
                var dialog = new Dialog(till.shell, Lang.T("QR-код для оплаты")) { Lives = false, Pad = new Thickness(24, 20, 24, 24) };
                dialog.Body = () => Kit.Stack(16, amount > 0 ? Edu.Word(Format.Money(amount), 30, 36, "EduText", 600).Figures().Centered() : null, QrPicture(picture, 352, 12, 12), Edu.Btn("Закрыть", dialog.Close, Look.Second));
                dialog.Open();
                LoadQr(image => { picture = image; dialog.Draw(); });
            }

            static Border QrPicture(ImageSource picture, double size, double inside, double radius)
            {
                return new Border { Background = Brushes.White, CornerRadius = new CornerRadius(radius), Padding = new Thickness(inside), Width = size, Height = size, HorizontalAlignment = HorizontalAlignment.Center, Child = picture == null ? null : new Image { Source = picture, Stretch = Stretch.Uniform } };
            }

            ImageSource qrPicture;

            async void LoadQr(Action<ImageSource> done)
            {
                try { qrPicture = qrPicture ?? await Picture(till.server.Address, QrImage); }
                catch (ServerException error) { till.shell.Say(Lang.T(error.Message), Note.Error); return; }
                done(qrPicture);
            }

            OfferList offers;
            string offersProblem, choice;
            bool birthday;
            LoyaltyClient client;
            bool spend = true;
            PriceQuote quote;
            string quoteProblem;
            int quotes;

            // ---- what the guest pays ----

            Offer Chosen { get { return offers == null ? null : offers.Offers.FirstOrDefault(offer => offer.Restricted == null && (choice == null ? offer.Automatic && !offer.Birthday : offer.Id == choice)); } }
            string Blocked { get { return offers == null ? null : offers.BaseAmount != order.FinalAmount ? "Сумма изменилась. Откройте заказ заново." : offers.Blocked; } }
            /// <summary>Without the list (no connection, an older server) the check is paid at its full price: payment never waits for it.</summary>
            bool PriceReady { get { return (offers != null || offersProblem != null) && Blocked == null && (Chosen == null || !Chosen.Birthday || birthday) && (client == null || (quote != null && quoteProblem == null)); } }
            decimal Total { get { return client != null && quote != null ? quote.FinalAmount : Chosen != null ? Chosen.FinalAmount : order.FinalAmount; } }
            bool Served { get { var items = order.Items.Where(item => !item.Inactive).ToList(); return items.Count > 0 && items.All(item => item.Status == "served"); } }

            string[] Enabled { get { return till.store.Cafe == null || till.store.Cafe.PaymentMethods == null ? new[] { "qr", "cash" } : till.store.Cafe.PaymentMethods; } }
            string QrImage { get { return till.store.Cafe == null || string.IsNullOrEmpty(till.store.Cafe.QrImageUrl) ? null : till.store.Cafe.QrImageUrl; } }

            decimal Entered(string method) { return Enabled.Contains(method) ? Money.Parse(draft[method]) : 0; }
            Money.Tender Tender { get { return Money.Totals(Total, Entered("cash"), Entered("card"), Entered("qr")); } }

            async void LoadOffers()
            {
                offers = null;
                offersProblem = null;
                try
                {
                    var answer = await till.server.Get<OfferList>("payments/" + orderId + "/promotions") ?? new OfferList { BaseAmount = order.FinalAmount };
                    answer.Offers = answer.Offers ?? new Offer[0];
                    offers = answer;
                }
                catch (ServerException error) { offersProblem = error.Message; }
                if (client != null) LoadQuote();
                till.shell.Invalidate();
            }

            Body Selection(string clientId, bool all)
            {
                var chosen = Chosen;
                return new Body().With("promotionId", chosen == null ? null : chosen.Id).With("birthdayConfirmed", chosen != null && chosen.Birthday ? (object)birthday : null)
                    .With("clientId", clientId).With("bonuses", all ? null : (object)0);
            }

            Task<PriceQuote> AskQuote(LoyaltyClient of, bool all) { return till.server.Post<PriceQuote>("payments/" + orderId + "/quote", Selection(of.Id, all), true); }

            async void LoadQuote()
            {
                var number = ++quotes;
                quote = null;
                quoteProblem = null;
                if (client == null) return;
                try { var answer = await AskQuote(client, spend); if (number == quotes) quote = answer; }
                catch (ServerException error) { if (number == quotes) quoteProblem = error.Message; }
                till.shell.Invalidate();
            }

            void Repriced()
            {
                problem = null;
                if (client != null) LoadQuote();
                till.shell.Invalidate();
            }

            // ---- the money ----

            async void Confirm()
            {
                if (!CanConfirm) return;
                var tender = Tender;
                var used = Methods.Select(known => known[0]).Where(method => (method == "cash" ? tender.Cash : method == "card" ? tender.Card : tender.Qr) > 0).ToList();
                var body = used.Count > 1 ? new Body().With("method", "mixed").With("cashAmount", tender.Cash).With("qrAmount", tender.Qr).With("cardAmount", tender.Card) : new Body().With("method", used.Count == 1 ? used[0] : active);
                window.Locked = true;
                problem = await Take(body, () => { window.Locked = false; window.Close(); });
                window.Locked = false;
                till.shell.Invalidate();
            }

            /// <summary>
            /// Sent once: a payment is never repeated by itself. When the answer was lost, the order says whether it is paid.
            /// </summary>
            /// <param name="taken">Closes the window the money was taken in: the word about it and the receipt come in its place.</param>
            /// <returns>Why the money was not taken; null — it was.</returns>
            async Task<string> Take(Body body, Action taken)
            {
                if (busy || paid || !PriceReady) return "Оплата уже проводится";
                busy = true;
                problem = null;
                till.shell.Invalidate();
                var total = Total;
                string refusal = null;
                try
                {
                    var chosen = Chosen;
                    body.With("orderId", orderId).With("expectedAmount", total).With("promotionId", chosen == null ? null : chosen.Id).With("birthdayConfirmed", chosen != null && chosen.Birthday ? (object)birthday : null);
                    if (client != null) body.With("clientId", client.Id).With("bonuses", quote.Loyalty == null ? 0 : quote.Loyalty.Spent);
                    try { await till.server.Post("payments", body); }
                    catch (ServerException error)
                    {
                        if (error.Status != 0 || !await PaidAlready()) throw;
                    }
                    paid = true;
                }
                catch (ServerException error) { refusal = error.Message; }
                catch (Exception error) { Log.Error("payment", error); refusal = "Произошла ошибка. Попробуйте ещё раз."; }
                busy = false;
                if (refusal != null)
                {
                    // The balance may have changed at another till: the conditions are worked out again.
                    if (client != null) LoadQuote();
                    return refusal;
                }
                Sounds.Play("payment");
                till.store.Remove(orderId);
                till.store.Refresh(Part.Tables | Part.Cash);
                taken();
                window.Close();
                Done(total);
                return null;
            }

            async Task<bool> PaidAlready()
            {
                try { var now = await till.server.Get<Order>("orders/" + orderId); return now != null && now.Status == "paid"; }
                catch (ServerException) { return false; }
            }

            static async Task<ImageSource> Picture(Uri server, string address)
            {
                byte[] bytes;
                try
                {
                    if (address.StartsWith("data:", StringComparison.Ordinal)) bytes = Convert.FromBase64String(address.Substring(address.IndexOf(',') + 1));
                    else using (var http = new HttpClient { Timeout = TimeSpan.FromSeconds(20) }) bytes = await http.GetByteArrayAsync(address.StartsWith("http", StringComparison.Ordinal) ? new Uri(address) : new Uri(server, "/api" + (address.StartsWith("/", StringComparison.Ordinal) ? "" : "/") + address));
                    return await Task.Run(() =>
                    {
                        var image = new BitmapImage();
                        image.BeginInit();
                        image.CacheOption = BitmapCacheOption.OnLoad;
                        image.StreamSource = new MemoryStream(bytes);
                        image.EndInit();
                        image.Freeze();
                        return image;
                    });
                }
                catch (Exception error)
                {
                    Log.Error("qr", error);
                    throw new ServerException(0, "Не удалось загрузить QR-код");
                }
            }
        }

        // ---- what the payment and the cash shifts share ----

        /// <summary>A line with a square to tick.</summary>
        static Tile Tick(string text, bool on, Action click, Look look = Look.Clear)
        {
            var square = new Border { Width = 26, Height = 26, CornerRadius = new CornerRadius(5), BorderThickness = Kit.Edge(on ? 0 : 2), BorderBrush = Skin.Of("Ring"), Background = Skin.Of(on ? "Accent" : "Panel"), Child = on ? Kit.Icon("check", 18, "White") : null };
            return new Tile(Kit.Row(12, "Auto", square, "*", Kit.Wrap(text, 16)), click, look).Left().Named(text).With(tile => tile.Padding = new Thickness(look == Look.Clear ? 0 : 14, 8, look == Look.Clear ? 0 : 14, 8));
        }

        /// <summary>A sum typed on large keys.</summary>
        void AskAmount(string title, string value, Action<string> done)
        {
            var typed = Money.Normalize(value) ?? "";
            var dialog = new Dialog(shell, title) { Width = 440, Lives = false };
            var pad = new NumberPad(typed.Replace('.', ','), text => typed = Money.Normalize(text) ?? typed, true, 12);
            Action accept = () => { dialog.Close(); done(typed.TrimEnd('.')); };
            dialog.Keys = key => { if (key == Key.Enter) { accept(); return true; } return pad.Key(key); };
            dialog.Body = () => Kit.Reuse(pad).With(grid => grid.Height = shell.PadHeight(420, 260));
            dialog.Footer = () => Dialog.Buttons("Отмена", dialog.Close, "Готово", accept);
            dialog.Open();
        }
    }
}
