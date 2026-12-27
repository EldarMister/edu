using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Media;
using System.Windows.Media.Animation;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>
    /// Whoever may not print waits here for the till that does: it prints at once, or when its cashier says so
    /// (frontend/src/features/waiter/ReceiptPrintSheet.tsx).
    /// </summary>
    sealed partial class Receipts
    {
        void ShowWaiting()
        {
            var bill = asked.Type == "preliminary";
            var title = Lang.T(bill ? "Печать счёта" : "Печать чека");
            waiting = new Dialog(app.Shell, title) { Bare = true, Sheet = true, Lives = false, Pad = new Thickness(16, 0, 16, 16), FootPad = new Thickness(16, 4, 16, 16) };
            waiting.Top = () => Kit.Row(0, "*", Edu.Word(title, 18, 28, "EduText", 600).With(text => { text.VerticalAlignment = VerticalAlignment.Center; text.Margin = new Thickness(0, -.3, 0, 0); }),
                "Auto", Dialog.Cross(waiting.Close, 22).At(-8, -8, -12, -8)).At(16, 16, 16, 4);
            waiting.Body = () => answer == "printed" ? Outcome(true, bill ? "Ваш счёт распечатан" : "Ваш чек распечатан", bill ? "Заберите счёт" : "Заберите чек")
                : answer == "rejected" ? Outcome(false, bill ? "Печать счёта отклонена" : "Печать чека отклонена", "Касса отклонила заявку")
                : Kit.Stack(0, Printer().At(0, 4, 0, 0),
                    Edu.Words(Lang.T(Expected(bill, DateTime.Now - since >= Requests.Late)), 14, 20, "EduSecond").Centered().With(text => { text.MaxWidth = 280; text.Margin = new Thickness(0, 8, 0, 0); }),
                    askedReceipt == null ? null : OrderCard(askedReceipt).At(0, 16, 0, 0));
            waiting.Footer = () => Edu.Btn(answer == "printed" ? "Готово" : "Продолжить работу", waiting.Close, answer == "printed" ? Look.First : Look.Second);
            waiting.Closed = () => { waiting = null; if (answer != null) asked = null; };
            waiting.Open();
            Hurry(waiting);
        }

        /// <summary>What to expect: the till the owner has chosen prints at once, otherwise its cashier does.</summary>
        string Expected(bool bill, bool late)
        {
            var cafe = app.Store.Cafe;
            if (cafe == null || cafe.ReceiptPrintRegister == null) return bill ? "Заявка на кассе. Кассир напечатает счёт" : "Заявка на кассе. Кассир напечатает чек";
            return late ? "Касса пока не напечатала. Заявку видит кассир" : bill ? "Печатаем счёт на кассе" : "Печатаем чек на кассе";
        }

        /// <summary>The other words when the paper takes long.</summary>
        static async void Hurry(Dialog window)
        {
            await Task.Delay(Requests.Late);
            if (window.IsOpen) window.Draw();
        }

        static FrameworkElement Outcome(bool good, string title, string text)
        {
            var mark = new Border { Width = 80, Height = 80, CornerRadius = new CornerRadius(40), Background = Skin.Of(good ? "EduTintGreen" : "EduTintRed"), HorizontalAlignment = HorizontalAlignment.Center, Child = Kit.Icon(good ? "tick" : "close", good ? 42 : 40, good ? "TickGreen" : "CrossRed", 2.5) };
            Kit.Pops(mark);
            return Kit.Stack(0, mark, Edu.Words(Lang.T(title), 20, 28, "EduText", 600).Centered().At(0, 16, 0, 0), Edu.Words(Lang.T(text), 14, 20, "EduMuted").Centered().At(0, 4, 0, 0)).At(0, 16, 0, 16);
        }

        /// <summary>What is being printed, line by line.</summary>
        static Border OrderCard(Receipt receipt)
        {
            Func<string, decimal, string, int, double, Flex> pair = (name, sum, ink, weight, size) => Kit.Row(8, "*", Edu.Word(name, size, 20, ink, weight), "Auto", Edu.Word(Format.Money(sum), size, 20, ink, weight));
            Func<Flex, Border> over = line => new Border { Child = line, BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 1, 0, 0), Padding = new Thickness(0, 8, 0, 0), Margin = new Thickness(0, 8, 0, 0) };
            var place = receipt.Source == "delivery" ? Lang.T("Доставка") : receipt.Source == "pickup" ? Lang.T("Самовывоз") : Lang.T("Стол") + " " + Format.Number(receipt.TableNumber ?? 0);
            return Edu.Card(Kit.Stack(0,
                Kit.Row(8, "*", Edu.Word(Format.OrderNumber(receipt.OrderNumber), 14, 20, "EduText", 500), "Auto", Edu.Word(place, 14, 20, "EduMuted", 500)),
                Kit.Stack(4, (receipt.Items ?? new ReceiptLine[0]).Select(item =>
                {
                    var name = Edu.Word("", 14, 20, "EduSecond");
                    name.Inlines.Clear();
                    name.Inlines.Add(new Run(item.Title + " "));
                    name.Inlines.Add(new Run("×" + Format.Number(item.Quantity, 3)) { Foreground = Skin.Of("EduLight") });
                    return (UIElement)Kit.Row(8, "*", name, "Auto", Edu.Word(Format.Money(item.FinalPrice), 14, 20));
                })).At(0, 8, 0, 0),
                receipt.ServiceChargeAmount > 0 ? over(pair(Lang.T("Обслуживание"), receipt.ServiceChargeAmount.Value, "EduSecond", 400, 14)) : null,
                receipt.DeliveryFee > 0 ? pair(Lang.T("Доставка"), receipt.DeliveryFee.Value, "EduText", 400, 14) : null,
                receipt.PackagingCharges == null ? null : Kit.Stack(0, receipt.PackagingCharges.Select(line => (UIElement)pair(Lang.T("Упаковка") + ": " + line.Name + " × " + Format.Number(line.Quantity, 3), line.Amount, "EduText", 400, 14))),
                receipt.RoundingAmount > 0 ? Kit.Row(8, "*", Edu.Word(Lang.T("Округление"), 14, 20, "EduSecond"), "Auto", Edu.Word("−" + Format.Money(receipt.RoundingAmount.Value), 14, 20, "EduSecond")).At(0, 8, 0, 0) : null,
                over(pair(Lang.T("Итого"), receipt.FinalAmount, "EduText", 600, 15))), new Thickness(12), null, "EduBorder", 6);
        }

        /// <summary>A little printer with a receipt that keeps coming out of it.</summary>
        static Grid Printer()
        {
            var all = new Grid { Width = 112, Height = 104, HorizontalAlignment = HorizontalAlignment.Center, IsHitTestVisible = false };
            Func<double, double, double, double, Border> box = (left, top, width, height) => new Border { Width = width, Height = height, Margin = new Thickness(left, top, 0, 0), HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Top };
            Func<Border, double, Border> shadowed = (border, depth) => { if (Skin.Light) border.Effect = new System.Windows.Media.Effects.DropShadowEffect { Direction = 270, ShadowDepth = depth, BlurRadius = 2, Opacity = .05 }; return border; };

            all.Children.Add(box(32, 0, 48, 12).With(tray => { tray.CornerRadius = new CornerRadius(6, 6, 0, 0); tray.BorderBrush = Skin.Of("SlateLine"); tray.BorderThickness = Kit.Edge(1, 1, 1, 0); tray.Background = Skin.Of("Slate50"); }));

            var lines = Kit.Stack(5, new[] { 1, 2 / 3.0, 5 / 6.0 }.Select(part => (UIElement)new Border { Height = 3, Width = (60 - 16 - 2 * Kit.Edge(1).Left) * part, HorizontalAlignment = HorizontalAlignment.Left, Background = Skin.Of("Slate200"), CornerRadius = new CornerRadius(1.5) }));
            var paper = shadowed(new Border { Child = lines, Width = 60, Margin = new Thickness(26, 42, 0, 0), HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Top, CornerRadius = new CornerRadius(0, 0, 6, 6), BorderBrush = Skin.Of("SlateLine"), BorderThickness = Kit.Edge(1, 0, 1, 1), Background = Skin.Of("EduCard"), Padding = new Thickness(8, 4, 8, 8) }, 1);
            var way = new KeySpline(.4, 0, .2, 1);
            var feed = new TranslateTransform(0, -22);
            paper.RenderTransform = feed;
            var slide = new DoubleAnimationUsingKeyFrames { Duration = TimeSpan.FromSeconds(1.8), RepeatBehavior = RepeatBehavior.Forever };
            slide.KeyFrames.Add(new DiscreteDoubleKeyFrame(-22, KeyTime.FromPercent(0)));
            slide.KeyFrames.Add(new SplineDoubleKeyFrame(14, KeyTime.FromPercent(1), way));
            feed.BeginAnimation(TranslateTransform.YProperty, slide);
            var shows = new DoubleAnimationUsingKeyFrames { Duration = TimeSpan.FromSeconds(1.8), RepeatBehavior = RepeatBehavior.Forever };
            shows.KeyFrames.Add(new DiscreteDoubleKeyFrame(0, KeyTime.FromPercent(0)));
            shows.KeyFrames.Add(new SplineDoubleKeyFrame(1, KeyTime.FromPercent(.2), way));
            paper.BeginAnimation(UIElement.OpacityProperty, shows);
            all.Children.Add(paper);

            var inside = new Grid();
            inside.Children.Add(new Border { Width = 64, Height = 4, CornerRadius = new CornerRadius(2), Background = Skin.Of("Slate300"), HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Bottom, Margin = new Thickness(0, 0, 0, 6) });
            var light = new Border { Width = 6, Height = 6, CornerRadius = new CornerRadius(3), Background = Skin.Of("EduPrimary"), HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(0, 10, 10, 0) };
            var beat = new DoubleAnimationUsingKeyFrames { Duration = TimeSpan.FromSeconds(2), RepeatBehavior = RepeatBehavior.Forever };
            var pulse = new KeySpline(.4, 0, .6, 1);
            beat.KeyFrames.Add(new DiscreteDoubleKeyFrame(1, KeyTime.FromPercent(0)));
            beat.KeyFrames.Add(new SplineDoubleKeyFrame(.5, KeyTime.FromPercent(.5), pulse));
            beat.KeyFrames.Add(new SplineDoubleKeyFrame(1, KeyTime.FromPercent(1), pulse));
            light.BeginAnimation(UIElement.OpacityProperty, beat);
            inside.Children.Add(light);
            all.Children.Add(shadowed(box(8, 12, 96, 40).With(body => { body.CornerRadius = new CornerRadius(6); body.BorderBrush = Skin.Of("SlateLine"); body.BorderThickness = Kit.Edge(1); body.Background = Skin.Of("Slate100"); body.Child = inside; }), 1));
            return all;
        }

        /// <summary>The answer has come: into the open window, or as a word over whatever is on the screen.</summary>
        public void Hear(string name, PrintRequest request)
        {
            if (request == null || asked == null || request.Id != asked.Id || name == "receipt_print_request_approved") return;
            answer = name == "receipt_print_request_printed" ? "printed" : "rejected";
            Sounds.Play(answer == "printed" && waiting != null ? "accept" : "notify");
            if (waiting != null) { waiting.Draw(); return; }
            if (answer == "printed") app.Shell.Say(Lang.T(asked.Type == "preliminary" ? "Счёт" : "Чек") + " " + Format.OrderNumber(asked.OrderNumber) + " " + Lang.T(asked.Type == "preliminary" ? "распечатан. Заберите счёт." : "распечатан. Заберите чек."), Note.Success);
            else app.Shell.Say(Lang.T(asked.Type == "preliminary" ? "Касса отклонила печать счёта" : "Касса отклонила печать чека"), Note.Error);
            asked = null;
        }
    }
}
