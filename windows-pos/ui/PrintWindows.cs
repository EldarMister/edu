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
    /// The windows of printing: a waiter waits here for the one who may print (frontend/src/features/waiter/ReceiptPrintSheet.tsx),
    /// and the one who may answers the waiters (frontend/src/features/admin/pages/ReceiptPrintsPage.tsx).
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
                : answer == "rejected" ? Outcome(false, bill ? "Печать счёта отклонена" : "Печать чека отклонена", "Администратором")
                : Kit.Stack(0, Printer().At(0, 4, 0, 0),
                    Edu.Words(Lang.T(bill ? "Ожидаем подтверждение печати счёта администратором" : "Ожидаем подтверждение печати чека"), 14, 20, "EduSecond").Centered().With(text => { text.MaxWidth = 280; text.Margin = new Thickness(0, 8, 0, 0); }),
                    askedReceipt == null ? null : OrderCard(askedReceipt).At(0, 16, 0, 0));
            waiting.Footer = () =>
            {
                Edu.Flat = true;
                return Edu.Btn(answer == "printed" ? "Готово" : "Продолжить работу", waiting.Close, answer == "printed" ? Look.First : Look.Second);
            };
            waiting.Closed = () => { waiting = null; if (answer != null) asked = null; };
            waiting.Open();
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
            else app.Shell.Say(Lang.T("Печать чека отклонена администратором"), Note.Error);
            asked = null;
        }

        // ---- the requests of the waiters ----

        bool printing;

        public void Queue()
        {
            app.Store.Refresh(Part.Requests);
            var dialog = new Dialog(app.Shell, Lang.T("Печать чека")) { Width = Dialog.Fifth, Most = .9 };
            dialog.Body = () =>
            {
                var cafe = app.Store.Cafe;
                var auto = cafe == null ? null : cafe.ReceiptPrintRegister;
                return Kit.Stack(16,
                    auto == null ? null : Edu.Card(Edu.Small(Lang.T("Автопечать включена: заявки официантов сами печатает станция печати кассы") + " «" + auto.Name + "». " + Lang.T("Здесь заявка остаётся, только если станция не запущена или не смогла её напечатать.")), new Thickness(16, 12, 16, 12), "EduCard"),
                    Section("Запрошенные на печать", app.Store.PrintRequests.Where(item => item.Source != "order").ToList(), "Запросов на печать нет", dialog),
                    cafe == null || cafe.ReceiptPrintRequestsOnly == true ? null : Section("Доступные к печати", app.Store.PrintRequests.Where(item => item.Source == "order").ToList(), "Доступных заказов к печати нет", dialog));
            };
            dialog.Open();
        }

        Border Section(string title, List<PrintRequest> rows, string empty, Dialog dialog)
        {
            var list = Kit.Stack(0, new Border { Padding = new Thickness(16, 12, 16, 12), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 0, 0, 1), Child = Edu.Word(Lang.T(title), 14, 20, "EduText", 600) });
            if (rows.Count == 0) list.Children.Add(Edu.Words(Lang.T(empty), 14, 20, "EduMuted").Centered().At(16, 40, 16, 40));
            else
            {
                Func<string, FrameworkElement> head = name => Kit.Tracked(Lang.T(name).ToUpper(), 12, "EduMuted", .025, 16 / 12.0).With(line => line.HorizontalAlignment = name == "Действия" ? HorizontalAlignment.Right : HorizontalAlignment.Left);
                list.Children.Add(new Border { Background = Skin.Of("EduBack"), Child = Cells(12, head("№ заказа"), head("Тип"), head("Стол"), head("Официант"), head("Сумма"), head("Время"), head("Действия")) });
                foreach (var row in rows)
                {
                    list.Children.Add(Kit.Line("EduBorder"));
                    list.Children.Add(RowOf(row, dialog));
                }
            }
            // The rows do not stick out of the round corners.
            list.SizeChanged += (sender, e) => list.Clip = new RectangleGeometry(new Rect(e.NewSize), 11, 11);
            return Edu.Card(list, new Thickness(0), "EduCard");
        }

        static Flex Cells(double above, params FrameworkElement[] cells)
        {
            var widths = new[] { "14*", "14*", "10*", "18*", "14*", "14*", "16*" };
            // In a grid of its own the padding of a cell does not add to its share.
            return Kit.Row(0, cells.SelectMany((cell, index) => new object[] { widths[index], new Grid { Children = { new Border { Child = cell, Padding = new Thickness(16, above, 16, above) } } } }).ToArray());
        }

        Flex RowOf(PrintRequest row, Dialog dialog)
        {
            var bill = row.Type == "preliminary";
            var waits = row.Source != "order" && row.Status != "approved";
            var off = !app.Store.Rights.Prints || printing;
            Func<string, double, string, int, TextBlock> word = (text, size, ink, weight) => Edu.Word(text, size, 20, ink, weight).With(block => block.VerticalAlignment = VerticalAlignment.Center);
            Func<System.Windows.Shapes.Path, string, string, string, string, Action, Tile> button = (icon, name, line, ink, under, click) => new Tile(icon, click, Look.Bare).Named(Lang.T(name)).Hint(Lang.T(name)).Ring(line, 1).Backs(null, under).Inks(ink).Fades(.5).With(tile =>
            {
                tile.MinHeight = 0;
                tile.Width = tile.Height = 36;
                tile.Padding = new Thickness(0);
                tile.Corners = new CornerRadius(8);
            }).Off(off);
            var badge = new Border { Background = Skin.Of(bill ? "EduAmber" : "EduTintMore"), CornerRadius = new CornerRadius(10), Padding = new Thickness(10, 2, 10, 2), HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Center, Child = Edu.Word(Lang.T(bill ? "Счёт" : "Чек"), 12, 16, bill ? "EduAmberInk" : "EduLink", 500) };
            var buttons = Kit.Side(8, button(Kit.Icon(waits ? "accept" : "printer", 20), waits ? "Принять" : "Печать", "EduGreenLine", "EduSuccess", "EduTintGreen", () => Work(dialog, () => PrintRow(row))),
                !waits ? null : button(Kit.Icon("close", 18, null, 2.2), "Отклонить", "EduRedLine", "EduDanger", "EduTintRed", () => Work(dialog, async () =>
                {
                    await app.Server.Post("receipt-prints/" + row.Id + "/reject", null, true);
                    app.Store.Refresh(Part.Requests);
                    app.Shell.Say(Lang.T("Заявка отклонена"), Note.Success);
                }))).With(side => side.HorizontalAlignment = HorizontalAlignment.Right);
            return Cells(12, word(Format.OrderNumber(row.OrderNumber), 14, "EduText", 500), badge, word(row.OrderSource == "delivery" ? Lang.T("Доставка") : row.TableNumber == null ? "" : Format.Number(row.TableNumber.Value), 14, "EduSecond", 400),
                word(row.WaiterName, 14, "EduSecond", 400), word(Format.Money(row.Amount ?? 0), 14, "EduText", 500), word(Format.HourMinute(row.CreatedAt), 14, "EduMuted", 400), buttons);
        }

        /// <summary>One request at a time; the window may be closed meanwhile, the paper comes out all the same.</summary>
        async void Work(Dialog dialog, Func<Task> action)
        {
            if (printing) return;
            printing = true;
            dialog.Draw();
            try { await action(); }
            catch (ServerException error) { app.Shell.Say(Lang.T(error.Message), Note.Error); }
            catch (Exception error)
            {
                Log.Error("print queue", error);
                app.Shell.Say(Lang.T("Произошла ошибка. Попробуйте ещё раз."), Note.Error);
            }
            finally
            {
                printing = false;
                if (dialog.IsOpen) dialog.Draw();
            }
        }
    }
}
