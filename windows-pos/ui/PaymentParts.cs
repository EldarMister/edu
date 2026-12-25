using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Media;
using System.Windows.Media.Animation;

namespace EduPos.Till
{
    /// <summary>
    /// One check paid in parts, a check made of some dishes of another, and the receipt after the payment
    /// (frontend/src/features/waiter: SplitBillSheet, SplitBillMenu, SplitOrderModal, PaymentModal).
    /// </summary>
    sealed partial class Terminal
    {
        sealed partial class PaymentPage
        {
            sealed class Share
            {
                public string Method;
                public readonly Dictionary<string, string> Tenders = new Dictionary<string, string> { { "cash", "" }, { "card", "" }, { "qr", "" } };
                public bool Paid, ShowsQr;
            }

            /// <param name="mode">amount — the sums are written in, equal — the check is divided evenly.</param>
            /// <param name="alone">Opened from the order: the payment itself is not behind it.</param>
            void ShowParts(string mode, bool alone)
            {
                List<Share> parts = null;
                string[] sums = null;
                string sharedAs = null, refusal = null;
                Fields inputs = null;
                ImageSource picture = null;
                var dialog = new Dialog(till.shell, Lang.T("Разделение счёта")) { Width = Dialog.Extra, Flat = true, Shade = "ShadeSheet", FootPad = new Thickness(20, 12, 20, 12), Closed = () => { sharing = false; till.shell.Invalidate(); } };
                sharing = true;

                // Always cash, card and code in the order of the web till; a code only when the cafe has given its picture.
                Func<List<string[]>> tenders = () => new[] { new[] { "qr", "QR-код" }, new[] { "cash", "Наличные" }, new[] { "card", "Карта" } }.Where(known => Enabled.Contains(known[0]) && (known[0] != "qr" || QrImage != null)).ToList();
                Func<string, bool> allowed = method => method == "mixed" ? tenders().Count >= 2 : tenders().Any(known => known[0] == method);
                Func<string> usual = () => { var known = tenders(); return known.Any(way => way[0] == "cash") ? "cash" : known.Count > 0 ? known[0][0] : "qr"; };
                Action<int> divide = count =>
                {
                    parts = Enumerable.Range(0, count).Select(index => new Share { Method = usual() }).ToList();
                    sums = Money.Shares(Total, count).Select(Format.Plain).ToArray();
                    inputs = new Fields();
                };
                Func<int, decimal> amount = index => Money.Parse(sums[index]);
                Func<bool> valid = () => Money.ValidShares(Total, sums.Select(Money.Parse).ToList());
                Func<Share, List<Body>> pieces = part => tenders().Where(known => Money.Parse(part.Tenders[known[0]]) > 0).Select(known => new Body().With("method", known[0]).With("amount", Money.Parse(part.Tenders[known[0]]))).ToList();
                Func<bool> lost = () => parts.Any(part => part.Paid && (!allowed(part.Method) || (part.Method == "mixed" && part.Tenders.Any(sum => !allowed(sum.Key) && Money.Parse(sum.Value) > 0))));
                Func<int, bool> payable = index => !parts[index].Paid && !lost() && allowed(parts[index].Method) && valid() && amount(index) > 0
                    && (parts[index].Method != "mixed" || (pieces(parts[index]).Count >= 2 && tenders().Sum(known => Money.Parse(parts[index].Tenders[known[0]])) == amount(index)));
                Action redraw = () => till.shell.Invalidate();

                Action<int> pay = async index =>
                {
                    if (busy || !payable(index)) return;
                    refusal = null;
                    parts[index].Paid = true;
                    redraw();
                    if (parts.Any(part => !part.Paid)) return;
                    var list = new List<Body>();
                    for (var at = 0; at < parts.Count; at++)
                    {
                        if (parts[at].Method == "mixed") list.AddRange(pieces(parts[at]));
                        else list.Add(new Body().With("method", parts[at].Method).With("amount", amount(at)));
                    }
                    var same = list.All(piece => Equals(piece["method"], list[0]["method"]));
                    dialog.Locked = true;
                    refusal = await Take(new Body().With("method", same ? list[0]["method"] : "mixed").With("splitPayments", list), () => { dialog.Locked = false; dialog.Close(); });
                    dialog.Locked = false;
                    // Refused: the last mark is taken off, the rest stay as the guests have paid.
                    if (refusal != null) parts[index].Paid = false;
                    redraw();
                };

                Func<Share, int, FrameworkElement> draw = (part, index) =>
                {
                    var off = busy || !PriceReady;
                    if (!part.Paid && !allowed(part.Method)) { part.Method = usual(); foreach (var known in Methods) part.Tenders[known[0]] = ""; }
                    var name = Lang.T(mode == "equal" ? "Гость" : "Платёж") + " " + (index + 1);
                    var ways = tenders();
                    var options = ways.Concat(ways.Count > 1 ? new[] { new[] { "mixed", "Смешанная" } } : new string[0][]).Select(known => new[] { known[0], Lang.T(known[1]) }).ToList();
                    FrameworkElement sum = Edu.Word(Format.Money(amount(index)), 15, 21, "EduText", 600);
                    if (!part.Paid && mode != "equal")
                    {
                        var field = inputs.At("sum" + index, sums[index], value =>
                        {
                            var clean = Money.Normalize(value);
                            if (clean != null) sums = Money.AdjustShare(sums, index, clean, parts.Select(known => known.Paid).ToArray(), Total);
                            redraw();
                        }, () => SumField(8, 44, true));
                        field.IsEnabled = !off;
                        sum = Kit.Row(4, 112, field, "Auto", Edu.Word("с", 15, 21, "EduText", 600));
                    }
                    var head = Kit.Row(0, "*", Edu.Word(name, 15, 21, "EduText", 500), "Auto", sum);
                    if (part.Paid)
                    {
                        var undo = new Tile(Edu.Word(Lang.T("Снять отметку"), 14, 20, "EduLink", 500), () => { part.Paid = false; refusal = null; redraw(); }, Look.Bare).Named(Lang.T("Снять отметку")).Off(off).With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(0, 4, 0, 4); });
                        var done = Kit.Row(6, "Auto", Kit.Icon("tick", 16, "EduSuccess", 2.5), "*", Edu.Word(Lang.T("Оплачен") + " · " + Lang.T(Format.Method(part.Method)), 14, 20, "EduSuccess", 500), "Auto", undo);
                        return new Border { Child = Kit.Stack(6, head, done), Background = Skin.Of("Tile"), CornerRadius = new CornerRadius(6), Padding = new Thickness(10), BorderBrush = Skin.Of("Green"), BorderThickness = new Thickness(2) };
                    }
                    var select = Edu.Select(till.shell, options, part.Method, value => { part.Method = value; redraw(); }).Off(off || options.Count == 0).With(tile =>
                    {
                        tile.Backs("Dark", "Dark").Ring("Dark", 0);
                        tile.Corners = new CornerRadius(6);
                        tile.MinHeight = 52;
                        tile.FontSize = 16;
                        tile.FontWeight = FontWeights.Medium;
                        tile.Padding = new Thickness(14, 0, 14, 0);
                    });
                    var now = busy && index == parts.FindIndex(known => !known.Paid);
                    var button = Edu.Btn(Lang.T("Оплатить") + " · " + Format.Money(amount(index)), () => pay(index), Look.First, false, now).Off(!payable(index) || off).With(tile => tile.Padding = new Thickness(16, 0, 16, 0));
                    var mixed = part.Method != "mixed" ? null : new Cells(2, ways.Select(known =>
                    {
                        var field = inputs.At("tender" + index + known[0], part.Tenders[known[0]], value =>
                        {
                            var clean = Money.Normalize(value);
                            if (clean != null)
                            {
                                part.Tenders[known[0]] = clean;
                                // Of two ways the other one takes the rest.
                                var other = ways.Count == 2 ? ways.First(way => way[0] != known[0])[0] : null;
                                if (other != null) part.Tenders[other] = clean == "" ? "" : Format.Plain(Math.Max(0, amount(index) - Money.Parse(clean)));
                            }
                            redraw();
                        }, () => SumField(14, 48, false));
                        field.IsEnabled = !off;
                        var place = new Grid();
                        place.Children.Add(field);
                        if (part.Tenders[known[0]] == "") place.Children.Add(Edu.Word("0", 16, 22.4, "EduLight").RightSide().With(hint => { hint.IsHitTestVisible = false; hint.Margin = new Thickness(0, 0, 15, 0); }));
                        return (FrameworkElement)Kit.Stack(4, Edu.Tiny(Lang.T(known[1])), place);
                    }), 8);
                    FrameworkElement code = null;
                    if (QrImage != null && (part.Method == "qr" || (part.Method == "mixed" && Money.Parse(part.Tenders["qr"]) > 0)))
                    {
                        var arrow = new System.Windows.Shapes.Polygon { Points = part.ShowsQr ? new PointCollection { new Point(0, 2), new Point(9, 2), new Point(4.5, 8) } : new PointCollection { new Point(1.5, 0), new Point(7.5, 4.5), new Point(1.5, 9) }, Fill = Skin.Of("EduLink"), Width = 9, Height = 9, VerticalAlignment = VerticalAlignment.Center };
                        var title = new Tile(Kit.Side(5, arrow, Edu.Word(Lang.T("Показать QR-код для оплаты"), 14, 20, "EduLink", 500)), () =>
                        {
                            part.ShowsQr = !part.ShowsQr;
                            if (part.ShowsQr && picture == null) LoadQr(image => { picture = image; redraw(); });
                            redraw();
                        }, Look.Bare).Left().Named(Lang.T("Показать QR-код для оплаты")).With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(0); });
                        code = Edu.Card(Kit.Stack(12, title, part.ShowsQr ? QrPicture(picture, 192, 8, 6) : null), new Thickness(12, 8, 12, 8), null, "EduBorder", 8).At(0, 4, 0, 0);
                    }
                    return new Border { Child = Kit.Stack(8, head, Kit.Row(8, 187.2, select, "*", button), mixed, code), Background = Skin.Of("Tile"), CornerRadius = new CornerRadius(6), Padding = new Thickness(12) };
                };

                dialog.Body = () =>
                {
                    // A changed discount changes every share: nothing is paid until all of them are.
                    var price = (Chosen == null ? "" : Chosen.Id) + ":" + (client == null ? "" : client.Id) + ":" + Total;
                    if (sharedAs != price) { sharedAs = price; divide(2); }
                    var marked = parts.Any(part => part.Paid);
                    Func<string, int, bool, Tile> step = (sign, by, off) => new Tile(Kit.Text(sign, 26, null, true).Lead(1), () => { divide(parts.Count + by); redraw(); }).Named(Lang.T(by < 0 ? "Уменьшить количество" : "Увеличить количество")).Off(off || marked).With(tile => { tile.Width = 52; tile.Padding = new Thickness(0); tile.Backs("Tile", "Tile"); });
                    var counter = Kit.Row(12, "Auto", step("−", -1, parts.Count <= 2), 20, Edu.Word(parts.Count.ToString(), 18, 28, "EduText", 600).Centered(), "Auto", step("+", 1, parts.Count >= Money.MaxShares(Total)));
                    Func<string, FrameworkElement> wrong = text => Edu.Small(Lang.T(text), "EduDanger").At(0, 0, 0, 8);
                    return Kit.Stack(0, refusal == null ? null : wrong(refusal), lost() ? wrong("Способ оплаты отмеченного платежа отключён") : null, tenders().Count == 0 ? wrong("Нет доступных способов оплаты") : null,
                        Edu.Small(Lang.T("Заказ закроется после оплаты всех частей."), "EduMuted"), Price().At(0, 12, 0, 12), PrintOption(),
                        Kit.Row(0, "*", Kit.Stack(0, Edu.Word(Lang.T("Сумма к оплате"), 14, 20, "EduMuted"), Edu.Word(Format.Money(Total), 20, 28, "EduText", 600)).With(stack => stack.VerticalAlignment = VerticalAlignment.Center), "Auto", counter).At(0, 0, 0, 12),
                        Kit.Stack(10, parts.Select((part, index) => (UIElement)draw(part, index))),
                        valid() ? null : Edu.Small(Lang.T("Укажите положительные суммы всех платежей. Вместе они должны составлять сумму заказа."), "EduDanger").At(0, 8, 0, 0));
                };
                dialog.Footer = () =>
                {
                    var left = Math.Max(0, Format.Round(Total - parts.Select((part, index) => part.Paid ? amount(index) : 0).Sum()));
                    return Kit.Row(0, "*", Edu.Word(Lang.T("Осталось к оплате"), 14, 20, "EduMuted"), "Auto", busy || !PriceReady ? Kit.Spinner(20).With(circle => circle.Margin = new Thickness(0, 4, 0, 4)) : Edu.Word(Format.Money(left), 18, 28, left <= 0 ? "EduSuccess" : "EduText", 600));
                };
                dialog.Open();
                redraw();
            }

            /// <summary>A field for a sum: its digits stand on the right.</summary>
            static TextBox SumField(double side, double height, bool bold)
            {
                return Edu.Input("", text => { }, true).With(box =>
                {
                    box.Tag = "digits";
                    box.TextAlignment = TextAlignment.Right;
                    box.Padding = new Thickness(side - 2, 0, side - 2, 0);
                    box.MinHeight = box.Height = height;
                    if (bold) box.FontWeight = FontWeights.SemiBold;
                });
            }

            // ---- «Оплата принята» ----

            /// <summary>A word for a second and a third, then the receipt on the screen while the paper one comes out.</summary>
            async void Done(decimal total)
            {
                Receipt receipt = null;
                string refusal = null;
                bool again = false, printing = false, loading = true;
                var card = new Dialog(till.shell, null) { Flat = true, Bare = true, Width = 300, Lives = false, Locked = true, Pad = new Thickness(24, 32, 24, 32) };
                var mark = new Grid { Width = 64, Height = 64, RenderTransformOrigin = new Point(.5, .5), HorizontalAlignment = HorizontalAlignment.Center };
                mark.Children.Add(new System.Windows.Shapes.Ellipse { Fill = Skin.Of("EduTintGreen") });
                mark.Children.Add(Kit.Icon("tick", 34, null, 2.5).With(icon => icon.Stroke = new SolidColorBrush(Color.FromRgb(0x16, 0xA3, 0x4A))));
                card.Body = () => Kit.Stack(0, Kit.Reuse(mark), Edu.Word(Lang.T("Оплата принята"), 18, 28, "EduText", 600).Centered().At(0, 16, 0, 0), Edu.Small(Lang.T("Платёж успешно подтверждён"), "EduMuted").Centered().At(0, 4, 0, 0),
                    Edu.Word(Format.Money(total), 24, 32, "EduText", 600).Centered().At(0, 12, 0, 0), Kit.Side(8, Kit.Spinner(20, "EduLight"), Edu.Tiny(Lang.T("Переходим к чеку…"), "EduLight")).At(0, 20, 0, 0).With(line => line.HorizontalAlignment = HorizontalAlignment.Center));
                card.Open();
                Pop(card.Card, mark);
                till.shell.Say(Lang.T("Оплата принята"), Note.Success);

                Dialog dialog = null;
                Action draw = () => { if (dialog != null && dialog.IsOpen) dialog.Draw(); };
                Func<Task> load = async () =>
                {
                    loading = true;
                    refusal = null;
                    draw();
                    try { receipt = await till.app.Receipts.Read(orderId); }
                    catch (ServerException error) { refusal = error.Message; }
                    loading = false;
                    draw();
                };
                // The paper comes out by itself: the cashier need not wait for it to go on.
                Func<Task> paper = async () =>
                {
                    printing = true;
                    draw();
                    try { await till.app.Receipts.Print(orderId, false, true); }
                    catch (ServerException error)
                    {
                        again = true;
                        refusal = error.Message;
                        if (dialog != null && !dialog.IsOpen) till.shell.Say(Lang.T("Чек") + " " + Format.OrderNumber(order.OrderNumber) + ": " + Lang.T(error.Message), Note.Error, 10);
                    }
                    printing = false;
                    draw();
                };
                var shown = Task.Delay(1300);
                await load();
                if (Prints) { var going = paper(); }
                if (receipt != null) await shown;
                card.Locked = false;
                card.Close();

                dialog = new Dialog(till.shell, Lang.T("Оплата принята")) { Flat = true, Lives = false, Closed = () => till.Paid(order) };
                dialog.Body = () => receipt != null ? (FrameworkElement)ReceiptCard(receipt, refusal)
                    : Kit.Stack(8, Edu.Small(Lang.T("Не удалось загрузить чек. Оплата уже сохранена.")), refusal == null ? null : Edu.Small(Lang.T(refusal), "EduDanger"));
                dialog.Footer = () =>
                {
                    var close = Edu.Btn("Готово", dialog.Close, Look.Second);
                    if (receipt == null) return Kit.Row(8, "*", close, "*", Edu.Btn("Загрузить чек повторно", async () => await load(), Look.First, false, loading).Off(loading));
                    if (!till.Rights.Prints && !till.Rights.AsksToPrint) return close;
                    var label = Lang.T(again ? "Напечатать товарный чек" : "Печать чека");
                    var paperButton = Edu.Btn(label, async () =>
                    {
                        printing = true;
                        refusal = null;
                        draw();
                        try
                        {
                            if (till.Rights.Prints) await till.app.Receipts.Print(orderId, false, again);
                            else await till.app.Receipts.Ask(orderId, false, receipt);
                            printing = false;
                            dialog.Close();
                        }
                        catch (ServerException error) { printing = false; refusal = error.Message; draw(); }
                    }, Look.First, false, printing).Off(printing);
                    if (!printing) paperButton.Content = Kit.IconText("printer", label);
                    return Kit.Row(8, "*", close, "*", paperButton);
                };
                dialog.Open();
            }

            /// <summary>The card comes up a little, then its mark jumps out.</summary>
            static void Pop(FrameworkElement card, FrameworkElement mark)
            {
                var ease = new KeySpline(.16, 1, .3, 1);
                Func<double, double[], double[], double, DoubleAnimationUsingKeyFrames> frames = (seconds, values, times, wait) =>
                {
                    var move = new DoubleAnimationUsingKeyFrames { Duration = TimeSpan.FromSeconds(seconds), BeginTime = TimeSpan.FromSeconds(wait) };
                    for (var index = 0; index < values.Length; index++)
                        move.KeyFrames.Add(index == 0 ? (DoubleKeyFrame)new DiscreteDoubleKeyFrame(values[0], KeyTime.FromPercent(0)) : new SplineDoubleKeyFrame(values[index], KeyTime.FromPercent(times[index]), ease));
                    return move;
                };
                var size = new ScaleTransform(.94, .94);
                var lift = new TranslateTransform(0, 8);
                card.RenderTransformOrigin = new Point(.5, .5);
                card.RenderTransform = new TransformGroup { Children = { size, lift } };
                size.BeginAnimation(ScaleTransform.ScaleXProperty, frames(.28, new[] { .94, 1 }, new[] { 0, 1.0 }, 0));
                size.BeginAnimation(ScaleTransform.ScaleYProperty, frames(.28, new[] { .94, 1 }, new[] { 0, 1.0 }, 0));
                lift.BeginAnimation(TranslateTransform.YProperty, frames(.28, new[] { 8.0, 0 }, new[] { 0, 1.0 }, 0));
                card.BeginAnimation(UIElement.OpacityProperty, frames(.28, new[] { 0, 1.0 }, new[] { 0, 1.0 }, 0));
                var jump = new ScaleTransform(.4, .4);
                mark.RenderTransform = jump;
                mark.Opacity = 0;
                jump.BeginAnimation(ScaleTransform.ScaleXProperty, frames(.45, new[] { .4, 1.12, 1 }, new[] { 0, .6, 1 }, .12));
                jump.BeginAnimation(ScaleTransform.ScaleYProperty, frames(.45, new[] { .4, 1.12, 1 }, new[] { 0, .6, 1 }, .12));
                mark.BeginAnimation(UIElement.OpacityProperty, frames(.45, new[] { 0, 1.0, 1 }, new[] { 0, .6, 1 }, .12));
            }

            /// <summary>The receipt on the screen: the same lines as on paper, in the cafe's language for receipts.</summary>
            static Border ReceiptCard(Receipt r, string refusal)
            {
                Func<string, string> t = text => Lang.In(r.ReceiptLanguage == "ky", text);
                var lines = Kit.Stack(0);
                Action<UIElement> add = line => lines.Children.Add(line);
                Func<string, string, string, double, double, int, Flex> pair = (left, right, ink, size, line, weight) => Kit.Row(8, "*", Edu.Words(left, size, line, ink, weight), "Auto", Edu.Word(right, size, line, ink, weight).With(text => text.VerticalAlignment = VerticalAlignment.Top));
                Func<string, string, string, Flex> usual = (left, right, ink) => pair(left, right, ink, 14, 20, 400);
                Func<double, IEnumerable<UIElement>, Border> block = (gap, rows) => new Border { Child = Kit.Stack(gap, rows), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 1, 0, 0), Padding = new Thickness(0, 8, 0, 0), Margin = new Thickness(0, 8, 0, 0) };
                Action<string, double, double, string, int> centered = (text, size, line, ink, weight) => { if (!string.IsNullOrWhiteSpace(text)) add(Edu.Words(text.Trim(), size, line, ink, weight).Centered()); };

                if (r.ReceiptPrintCafeName != false) centered(r.CafeName, 16, 24, "EduText", 600);
                if (r.ReceiptPrintAddress != false) centered(r.Address, 12, 16, "EduMuted", 400);
                if (r.ReceiptPrintPhone != false) centered(string.Join(" · ", new[] { r.Phone, r.Phone2 }.Where(phone => !string.IsNullOrWhiteSpace(phone)).Select(phone => Format.Phone(phone.Trim()))), 12, 16, "EduMuted", 400);
                add(Edu.Tiny(Format.OrderNumber(r.OrderNumber) + " · " + (r.Source == "delivery" || r.Source == "pickup" ? t(r.Source == "pickup" ? "Самовывоз" : "Доставка") : t("Стол") + " " + Format.Plain(r.TableNumber ?? 0))).Centered().At(0, 0, 0, 12));
                add(Kit.Stack(4, r.Items.Select(item =>
                {
                    var name = Edu.Words("", 14, 20, "EduSecond");
                    name.Inlines.Clear();
                    name.Inlines.Add(new Run(item.Title + " "));
                    name.Inlines.Add(new Run("×" + Format.Plain(item.Quantity)) { Foreground = Skin.Of("EduLight") });
                    return (UIElement)Kit.Row(0, "*", name, "Auto", Edu.Word(Format.Money(item.FinalPrice), 14, 20).With(text => text.VerticalAlignment = VerticalAlignment.Top));
                })));
                if (r.DiscountAmount > 0) add(block(4, new UIElement[] { usual(t("Сумма"), Format.Money(r.TotalAmount), "EduSecond") }.Concat(ReceiptComposer.Discounts(r, t).Select(known => usual(known.Key, "−" + Format.Money(known.Value), "EduSecond")))));
                if (r.ServiceChargeAmount > 0) add(block(0, new UIElement[] { usual(t("Обслуживание"), Format.Money(r.ServiceChargeAmount.Value), "EduSecond") }));
                if (r.DeliveryFee > 0) add(usual(t("Доставка"), Format.Money(r.DeliveryFee.Value), "EduText"));
                foreach (var charge in r.PackagingCharges ?? new PackagingCharge[0]) add(usual(t("Упаковка") + ": " + charge.Name + " × " + Format.Plain(charge.Quantity), Format.Money(charge.Amount), "EduText"));
                if (r.RoundingAmount > 0) add(usual(t("Округление"), "−" + Format.Money(r.RoundingAmount.Value), "EduSecond").At(0, 8, 0, 0));
                add(block(0, new UIElement[] { pair(t("Итого"), Format.Money(r.FinalAmount), "EduText", 16, 24, 600) }).At(0, 12, 0, 0));
                var taxes = r.Taxes ?? new ReceiptTax[0];
                foreach (var tax in taxes) add(pair(t("В т. ч.") + " " + tax.Name + " (" + Format.Number(tax.Rate) + "%)", Format.Money(tax.Amount), "EduMuted", 12, 16, 400).At(0, 6, 0, 0));
                if (r.ReceiptPrintTaxTotals == true) foreach (var tax in taxes) add(usual(t("Продажи по налогу") + " · " + tax.Name + " (" + Format.Number(tax.Rate) + "%)", Format.Money(tax.SalesAmount), "EduText").At(0, 6, 0, 0));
                if (r.ReceiptPrintComment == true && !string.IsNullOrEmpty(r.Comment)) add(Edu.Words(t("Комментарий") + ": " + r.Comment, 14, 20).At(0, 8, 0, 0));
                if (refusal != null) add(Edu.Small(Lang.T(refusal), "EduDanger").At(0, 8, 0, 0));

                var payments = r.Payments ?? new PaymentPart[0];
                if (payments.Any(part => part.Source == "split"))
                    add(block(4, new UIElement[] { pair(t("Раздельная оплата"), Format.Money(r.FinalAmount), "EduText", 14, 20, 500) }.Concat(payments.Select((part, index) => usual(t("Платёж") + " " + (index + 1) + " — " + t(Format.Method(part.Method)), Format.Money(part.Amount), "EduSecond")))));
                else
                {
                    if (payments.Length == 0 && r.PaymentMethod != null) payments = new[] { new PaymentPart { Method = r.PaymentMethod, Amount = r.FinalAmount } };
                    if (payments.Length > 0) add(block(4, new UIElement[] { Edu.Word(t("Оплата"), 14, 20, "EduText", 500) }.Concat(payments.Select(part => usual(t(Format.Method(part.Method)), Format.Money(part.Amount), "EduSecond")))));
                }
                if (r.Loyalty != null) add(block(4, new UIElement[] { usual(t("Клиент"), r.Loyalty.Client ?? "", "EduSecond"), r.Loyalty.Earned > 0 ? usual(t("Начислено бонусов"), "+" + Format.Money(r.Loyalty.Earned), "EduSecond") : null }));
                var thanks = ReceiptComposer.Farewell(r, t);
                if (!string.IsNullOrEmpty(thanks)) add(block(0, new UIElement[] { Edu.Words(thanks, 14, 20).Centered() }).At(0, 12, 0, 0));
                return Edu.Card(lines, new Thickness(16), null, "EduBorder", 6);
            }
        }

        // ---- dividing the check ----

        void ChooseSplit(Order order)
        {
            var modes = new List<string>();
            if (Money.CanSplitAmount(order)) { modes.Add("amount"); modes.Add("equal"); }
            if (Money.CanSplitItems(order)) modes.Add("items");
            ChooseSplit(modes, new[] { "items", "amount", "equal" }, mode => { if (mode == "items") SplitItems(order); else Pay(order, mode); });
        }

        /// <param name="modes">What can be done with this check; the others are off.</param>
        void ChooseSplit(ICollection<string> modes, string[] row, Action<string> done)
        {
            var names = new Dictionary<string, string> { { "items", "По позициям" }, { "amount", "По сумме" }, { "equal", "Поровну" } };
            var dialog = new Dialog(shell, Lang.T("Разделить счёт")) { Width = Dialog.Double, Flat = true, Lives = false };
            dialog.Body = () => Kit.Row(Skin.Gap, row.SelectMany(mode => new object[] { "*", new Tile(Kit.Text(Lang.T(names[mode]), 19).Lead(1.2).Lines(3).Centered(), () => { dialog.Close(); done(mode); })
                .Named(Lang.T(names[mode])).Off(!modes.Contains(mode)).With(tile => tile.MinHeight = 132) }).ToArray());
            dialog.Open();
        }

        sealed class SplitResult { public Order SourceOrder { get; set; } public Order NewOrder { get; set; } }

        /// <summary>«Разделить по позициям»: the marked dishes go to a check of their own.</summary>
        void SplitItems(Order order)
        {
            var items = order.Items.Where(item => !item.Inactive).ToList();
            var selected = new Dictionary<string, string>();
            var fields = new Fields();
            string sentKey = null, sentFor = null;
            viewingId = order.Id;
            Func<OrderItem, int> count = item => selected.TryGetValue(item.Id, out var text) && int.TryParse(text, out var number) ? number : 0;
            Func<bool> all = () => items.All(item => count(item) == item.Quantity);
            Func<bool> ready = () => selected.Count > 0 && !all() && items.Where(item => selected.ContainsKey(item.Id)).All(item => count(item) >= 1 && count(item) <= item.Quantity && (!Money.Indivisible(item) || count(item) == item.Quantity));
            var dialog = new Dialog(shell, Lang.T("Разделить по позициям")) { Width = Dialog.Extra, Flat = true, Lives = false };
            Action<string, string> change = (id, value) => { if (value == null) selected.Remove(id); else selected[id] = value; dialog.Refusal = null; shell.Later(dialog.Draw); };

            Func<OrderItem, int, FrameworkElement> draw = (item, index) =>
            {
                var on = selected.ContainsKey(item.Id);
                var words = Kit.Stack(0, Edu.Words(item.Title, 16, 22.4, "Ink", 500), Edu.Word("×" + item.Quantity + " · " + Format.Money(item.FinalPrice), 14, 21, "EduMuted")).With(stack => stack.VerticalAlignment = VerticalAlignment.Center);
                var label = new Tile(Kit.Row(12, "Auto", Edu.Tick(on), "*", words), () => change(item.Id, on ? null : item.Quantity.ToString()), Look.Bare).Left().Named(item.Title).With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(0); });
                FrameworkElement amount = null;
                if (on && !Money.Indivisible(item))
                {
                    var field = fields.At(item.Id, selected[item.Id], text => change(item.Id, text), () => Edu.Input("", text => { }, true).With(box => { box.Tag = "digits"; box.Width = 72; box.Padding = new Thickness(6, 0, 6, 0); System.Windows.Automation.AutomationProperties.SetName(box, Lang.T("Количество") + " · " + item.Title); }));
                    amount = Kit.Row(8, "Auto", Edu.Word(Lang.T("Перенести"), 14, 20, "EduSecond"), "Auto", field);
                }
                double top = index == 0 ? 6 : 0, bottom = index == items.Count - 1 ? 6 : 0;
                return new Border
                {
                    SnapsToDevicePixels = true, Child = Kit.Row(16, "*", label, "Auto", amount), Background = Skin.Of("Tile"), MinHeight = 64, CornerRadius = new CornerRadius(top, top, bottom, bottom),
                    BorderBrush = Skin.Of("Accent"), BorderThickness = new Thickness(on ? 2 : 0), Padding = on ? new Thickness(12, 6, 12, 6) : new Thickness(14, 8, 14, 8),
                };
            };
            dialog.Body = () => Kit.Stack(12, Edu.Small(Format.OrderNumber(order.OrderNumber) + ". " + Lang.T("Отметьте позиции и количество для нового чека.")), Kit.Stack(2, items.Select((item, index) => (UIElement)draw(item, index))),
                all() ? Edu.Small(Lang.T("Оставьте хотя бы одну позицию в исходном чеке."), "EduWarning") : null, dialog.Refusal == null ? null : Edu.Small(Lang.T(dialog.Refusal), "EduDanger"));
            dialog.Footer = () => Dialog.Buttons("Отмена", dialog.Close, "Создать отдельный чек", () => dialog.Run(async () =>
            {
                var lines = items.Where(item => selected.ContainsKey(item.Id)).ToList();
                var what = string.Join(",", lines.Select(item => item.Id + ":" + count(item)));
                if (sentFor != what) { sentFor = what; sentKey = NewKey(); }
                var result = await server.Post<SplitResult>("orders/" + order.Id + "/split", new Body().With("items", lines.Select(item => new Body().With("itemId", item.Id).With("quantity", count(item))).ToList())
                    .With("expectedUpdatedAt", order.UpdatedAt).With("idempotencyKey", sentKey), true);
                store.Put(result.SourceOrder);
                store.Put(result.NewOrder);
                store.Refresh(Part.Tables);
                shell.Later(dialog.Close);
                OpenOrder(result.SourceOrder);
                shell.Say(Lang.T("Создан чек") + " " + Format.OrderNumber(result.NewOrder.OrderNumber), Note.Success);
            }, true), Look.First, !ready(), dialog.Busy);
            dialog.Open();
        }
    }
}
