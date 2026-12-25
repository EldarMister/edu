using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;

namespace EduPos.Till
{
    /// <summary>
    /// The large keys of the till's money screens: the payment and the counting of the drawer
    /// (frontend/src/features/waiter/PaymentKeypad.tsx). Two quick sums on top, digits, then one wide key and «C».
    /// </summary>
    static class MoneyPad
    {
        /// <param name="press">A digit or a point, «clear», or null for the last digit away.</param>
        /// <param name="quick">Sums of cash to take at once; null — the screen has no such row.</param>
        public static FrameworkElement Build(double width, bool off, Action<string> press, string exact, Action onExact, IList<decimal> quick = null, bool quickOff = false, Action<decimal> onQuick = null)
        {
            bool large = width >= 1024, huge = width >= 1280;
            var grid = new Spans(6, huge ? 16 : 12) { MaxWidth = 896 };
            Action<int, Tile, bool> key = (span, tile, disabled) => grid.Add(span, tile.Off(disabled).Springs().With(made =>
            {
                made.MinHeight = 52;
                made.Padding = new Thickness(0);
                made.Corners = new CornerRadius(12);
                made.Inks("EduText").Backs("EduCard", "EduCard").Sinks("EduBack").Ring("EduBorder", 1).Fades(.5);
            }));
            Func<string, double, double, int, TextBlock> face = (text, size, line, weight) => Edu.Word(text, size, line, null, weight).Figures().Centered().With(block => { if (text == "⌫") { block.FontFamily = new FontFamily("Segoe UI Symbol"); block.FontWeight = FontWeights.Normal; } });
            if (quick != null)
            {
                double size = huge ? 36 : large ? 30 : 24;
                for (var index = 0; index < 2; index++)
                {
                    if (index >= quick.Count)
                    {
                        grid.Add(3, new System.Windows.Shapes.Rectangle { RadiusX = 11.5, RadiusY = 11.5, Stroke = Skin.Of("EduBorder"), StrokeThickness = 1, StrokeDashArray = new DoubleCollection { 3, 3 } });
                        continue;
                    }
                    var sum = quick[index];
                    key(3, new Tile(face(Format.Money(sum), size, size, 600), () => onQuick(sum), Look.Bare).Named(Lang.T("Быстрая сумма наличными") + " " + Format.Money(sum)), quickOff);
                }
            }
            double digit = huge ? 48 : large ? 36 : 30;
            foreach (var symbol in new[] { "7", "8", "9", "4", "5", "6", "1", "2", "3", ".", "0", "⌫" })
                key(2, new Tile(face(symbol, digit, digit, 500), () => press(symbol == "⌫" ? null : symbol), Look.Bare).Named(symbol == "⌫" ? Lang.T("Стереть цифру") : symbol), off);
            key(4, new Tile(face(Lang.T(exact), large ? 24 : 20, large ? 32 : 28, 600), onExact, Look.Bare).Named(Lang.T(exact)), off);
            key(2, new Tile(face("C", large ? 36 : 30, large ? 40 : 36, 500), () => press("clear"), Look.Bare).Named(Lang.T("Очистить сумму")), off);
            return grid;
        }

        /// <summary>The keys on the left, the sums on the right: even parts of the width, whatever is in them.</summary>
        public static FrameworkElement Beside(Size room, FrameworkElement keys, FrameworkElement sums, double least, Thickness pad)
        {
            var side = room.Width >= 1280 ? 32 : room.Width >= 900 ? 24 : 16;
            var left = new Border { Child = keys, Padding = new Thickness(side), Background = Skin.Of("EduBack"), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 0, 1, 0) };
            var right = new Border { Child = sums, MaxWidth = 1024, Padding = pad };
            Func<UIElement, Grid> part = child => { var grid = new Grid(); grid.Children.Add(child); return grid; };
            return Kit.Scroll(Kit.Row(0, "9*", part(left), "11*", part(right)).With(row => { row.MinHeight = Math.Max(least, room.Height - 49); row.SnapsToDevicePixels = true; }));
        }

        /// <summary>A field for a sum: no line of its own, large figures at the right.</summary>
        public static TextBox Field(string name)
        {
            var made = new TextBox { Tag = "own", TextAlignment = TextAlignment.Right, Background = Brushes.Transparent, Foreground = Skin.Of("EduText"), CaretBrush = Skin.Of("EduText"), SelectionBrush = Skin.Of("Accent"), BorderThickness = Kit.Edge(0),
                Padding = new Thickness(0), FontWeight = FontWeights.SemiBold, VerticalContentAlignment = VerticalAlignment.Center, Template = Kit.FieldShape(0) };
            System.Windows.Documents.Typography.SetNumeralAlignment(made, FontNumeralAlignment.Tabular);
            System.Windows.Automation.AutomationProperties.SetName(made, name);
            return made;
        }

        /// <summary>The field with its «0» while it is empty, and «с» after it on the line of the figures.</summary>
        public static FrameworkElement Sum(TextBox box, double size, double line)
        {
            box.FontSize = size;
            box.Height = line + 8;
            box.Foreground = Skin.Of("EduText");
            box.Margin = new Thickness(-2, 0, -2, 0);
            var field = new Grid { VerticalAlignment = VerticalAlignment.Center };
            if (box.Text == "") field.Children.Add(Edu.Word("0", size, line, "EduLight", 600).Figures().RightSide());
            field.Children.Add(Kit.Reuse(box));
            var som = Edu.Word("с", 14, 20, "EduMuted").With(text => { text.VerticalAlignment = VerticalAlignment.Top; text.Margin = new Thickness(0, size >= 36 ? 21.5 : size >= 30 ? 17.5 : 15.5, 0, 0); });
            return Kit.Row(6, "*", field, "Auto", som).With(row => row.VerticalAlignment = VerticalAlignment.Center);
        }
    }

    /// <summary>The name of a sum and the sum itself: the sum has a part of the line, but not less than it needs.</summary>
    sealed class NameAndSum : Panel
    {
        readonly double part, least;
        Border halo;
        public NameAndSum(UIElement name, UIElement sum, double part, double least) { this.part = part; this.least = least; Children.Add(name); Children.Add(sum); }
        /// <summary>A second line around the chosen one, inside of the first.</summary>
        public Border Halo { set { halo = value; Children.Add(value); } }

        double Sum(double width) { return Math.Max(least, width * part); }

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
}
