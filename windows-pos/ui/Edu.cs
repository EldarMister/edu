using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using System.Windows.Shapes;

namespace EduPos.Till
{
    /// <summary>
    /// The buttons, fields and rows of the whole product (frontend/src/index.css: .btn-primary, .btn-secondary, .input…): the
    /// windows of the web till are made of them, while its screens are made of flat tiles.
    /// </summary>
    static class Edu
    {
        /// <summary>A window of the till's own look is being built: its buttons are flat tiles 52 high (receipt-modal).</summary>
        public static bool Flat;
        /// <summary>It is a window, not a page of the till with such buttons: its blocks are black and have no line around them.</summary>
        public static bool Window;

        /// <summary>A button at the bottom of a window: btn-lg.</summary>
        public static Tile Btn(string text, Action click, Look look = Look.First, bool bold = false, bool busy = false)
        {
            if (look == Look.Accent) look = Look.First;
            else if (look == Look.Red && !(Flat && Window)) look = Look.Harm;
            else if (look == Look.Dialog || look == Look.Plain) look = Look.Second;
            var name = Lang.T(text);
            var tile = new Tile(busy ? Kit.Spinner() : (object)Kit.Text(name, 0).Lead(1.4).Lines(2).Centered(), click, look).Named(name);
            tile.Padding = new Thickness(20, 0, 20, 0);
            tile.MinHeight = Flat ? Skin.Bar : 48;
            tile.FontSize = Flat ? 16 : 15;
            tile.Corners = new CornerRadius(Flat ? 6 : 12);
            if (bold && !Flat) tile.FontWeight = FontWeights.SemiBold;
            return tile;
        }

        /// <summary>A lower button, as wide as its word: btn-md.</summary>
        public static Tile Mid(string text, Action click, Look look = Look.First, double least = 0)
        {
            return Btn(text, click, look).With(tile => { tile.Content = Word(Lang.T(text), 14, 19.6, null, 500); tile.MinHeight = 40; tile.Height = 40; tile.MinWidth = least; tile.Padding = new Thickness(look == Look.Second ? 16.8 : 16, 0, look == Look.Second ? 16.8 : 16, 0); });
        }

        /// <summary>The name of a field over it, and the field.</summary>
        public static StackPanel Named(string name, UIElement field, double gap = 6, int weight = 400) { return Kit.Stack(gap, Word(Lang.T(name), 14, 20, "EduText", weight), field); }

        /// <summary>A switch that slides (frontend/src/components/Toggle.tsx).</summary>
        public static Tile Switch(string name, bool on, Action<bool> change)
        {
            var knob = new Border { Width = 20, Height = 20, CornerRadius = new CornerRadius(10), Background = Brushes.White, HorizontalAlignment = HorizontalAlignment.Left };
            var slide = new TranslateTransform(on ? 22 : 2, 0);
            knob.RenderTransform = slide;
            Tile tile = null;
            tile = new Tile(knob, () =>
            {
                on = !on;
                slide.BeginAnimation(TranslateTransform.XProperty, new System.Windows.Media.Animation.DoubleAnimation(on ? 22 : 2, TimeSpan.FromMilliseconds(150)));
                tile.Backs(on ? "EduPrimary" : "SwitchOff", null);
                change(on);
            }, Look.Bare).Named(Lang.T(name)).Left();
            tile.Backs(on ? "EduPrimary" : "SwitchOff", null);
            tile.MinHeight = 0;
            tile.Width = 44;
            tile.Height = 24;
            tile.Padding = new Thickness(0);
            tile.Corners = new CornerRadius(12);
            return tile;
        }

        /// <summary>Text of a window: 14 with 20 between the lines.</summary>
        public static TextBlock Small(string text, string ink = "EduSecond", bool bold = false)
        {
            return Kit.Wrap(text, 14, ink).Lead(20 / 14.0).With(block => { if (bold) block.FontWeight = FontWeights.Medium; });
        }

        /// <summary>What a window of the till says in words: 15 with 21 between the lines.</summary>
        public static TextBlock Said(string text, bool bold = false) { return Words(text, 15, 21, "Soft", bold ? 500 : 400); }

        /// <summary>One line of any size: its letters, the height of the line, and how bold it is (400, 500, 600).</summary>
        public static TextBlock Word(string text, double size, double line, string ink = "EduText", int weight = 400)
        {
            return Kit.Text(text, size, ink).Lead(line / size).With(block => block.FontWeight = FontWeight.FromOpenTypeWeight(weight));
        }

        /// <summary>The same as a paragraph.</summary>
        public static TextBlock Words(string text, double size, double line, string ink = "EduText", int weight = 400)
        {
            return Word(text, size, line, ink, weight).With(block => { block.TextWrapping = TextWrapping.Wrap; block.TextTrimming = TextTrimming.None; });
        }

        /// <summary>A button that is only a word: «Повторить», «Снять отметку».</summary>
        public static Tile WordButton(string text, Action click, double size = 14, double line = 20, double side = 4, double above = 8, int weight = 500)
        {
            return new Tile(Word(text, size, line, "EduLink", weight), click, Look.Bare).Named(text).With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(side, above, side, above); tile.VerticalAlignment = VerticalAlignment.Center; });
        }

        /// <summary>
        /// A field that opens a list to choose from (frontend/src/components/Select.tsx).
        /// </summary>
        /// <param name="plain">The list of a browser: with its own small arrow at the edge.</param>
        public static Tile Select(Shell shell, IList<string[]> options, string value, Action<string> change, string hint = "Выберите", bool plain = false, string line = "EduBorder", string over = "EduPrimaryLine", string glow = "EduPrimaryRing", double spread = 2, string active = "EduLink", double height = 44)
        {
            var now = options.FirstOrDefault(option => option[0] == value);
            Tile tile = null;
            UIElement arrow = !plain ? new Grid { Width = 16, Height = 16, VerticalAlignment = VerticalAlignment.Center, Children = { Kit.Icon("open", 16, "EduLight") } } : (UIElement)new Polyline { Points = new PointCollection { new Point(0, 0), new Point(4, 4), new Point(8, 0) }, Stroke = Skin.Of("EduText"), StrokeThickness = 1.6, Margin = new Thickness(0, 19.3 - .8 + ((Flat && Window ? Math.Max(48, height) : height) - 44) / 2 + (Flat && Window && height == 44 ? .8 : 0), 0, 0) };
            tile = new Tile(Kit.Row(8, "*", Kit.Text(now == null ? Lang.T(hint) : now[1], 0, now == null ? "EduLight" : "EduText").With(text => text.VerticalAlignment = VerticalAlignment.Center), "Auto", arrow), () =>
            {
                Action close = null;
                var list = Kit.Stack(0, options.Select(option =>
                {
                    var on = option[0] == value;
                    return (UIElement)new Tile(Kit.Row(8, "*", Words(option[1], 15, 21, on ? "EduLink" : "EduSecond", on ? 500 : 400), "Auto", on ? Kit.Icon("picked", 16, "EduLink", 2.2) : null), () => { close(); change(option[0]); }, Look.Bare).Left().Named(option[1]).With(row =>
                    {
                        row.MinHeight = 0;
                        row.Padding = new Thickness(12, 8, 12, 8);
                        row.Corners = new CornerRadius(8);
                        row.Backs(on ? "EduTint" : null, on ? "EduTint" : "EduBack");
                    });
                }));
                close = shell.Float(tile, new Border { Child = Kit.Scroll(list), Background = Skin.Of("EduCard"), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(12), Padding = new Thickness(4) }, 256, 0, 6, false, () => { if (!plain) { tile.Edges(line, over).Glows(null, 0); Turn(arrow, 0); } });
                if (plain) return;
                tile.Edges(active, active).Glows(glow, spread);
                Turn(arrow, 180);
            }, Look.Bare).Left().Named(now == null ? Lang.T(hint) : now[1]);
            tile.Backs("EduCard", "EduCard").Edges(line, plain ? line : over);
            // In a window of the till a list is as high as its fields.
            var window = Flat && Window;
            tile.MinHeight = window ? Math.Max(48, height) : height;
            tile.FontSize = window ? 16 : 15;
            tile.Padding = plain ? new Thickness(18.8, height > 44 ? 1.6 : 0, 5.3, 0) : new Thickness(15, 0, 15, 0);
            if (plain) tile.VerticalContentAlignment = VerticalAlignment.Stretch;
            tile.Corners = new CornerRadius(window ? 6 : 12);
            tile.FontWeight = FontWeights.Normal;
            return tile;
        }

        static void Turn(UIElement arrow, double angle)
        {
            arrow.RenderTransformOrigin = new Point(.5, .5);
            var turn = arrow.RenderTransform as RotateTransform;
            if (turn == null || turn.IsFrozen) arrow.RenderTransform = turn = new RotateTransform();
            turn.BeginAnimation(RotateTransform.AngleProperty, new System.Windows.Media.Animation.DoubleAnimation(angle, TimeSpan.FromMilliseconds(150)));
        }

        /// <summary>The smallest text: 12 with 16 between the lines.</summary>
        public static TextBlock Tiny(string text, string ink = "EduMuted") { return Kit.Wrap(text, 12, ink).Lead(16 / 12.0); }

        /// <summary>What is chosen from in a window: a table, an employee, a reason. The chosen one is blue.</summary>
        public static Tile Option(string name, object content, bool on, Action click)
        {
            return new Tile(content, click, on ? Look.Accent : Look.Plain).Named(name).With(tile => { tile.MinHeight = 56; tile.FontSize = 16; tile.FontWeight = FontWeights.Medium; tile.Corners = new CornerRadius(6); });
        }

        /// <summary>The circle of a choice, as a browser draws it.</summary>
        public static Grid Radio(bool on, double size = 13)
        {
            var grid = new Grid { Width = size, Height = size, VerticalAlignment = VerticalAlignment.Center };
            // The browser draws it from the top left corner of its place and a little smaller than that.
            Action<double, double, Brush, Brush> ring = (from, across, fill, line) => grid.Children.Add(new Ellipse { Width = across, Height = across, Margin = new Thickness(from, from, 0, 0), HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Top, Fill = fill, Stroke = line, StrokeThickness = 1 });
            var whole = size * 12 / 13;
            if (!on) { ring(0, whole, Skin.Of("RadioBack"), Skin.Of("RadioLine")); return grid; }
            ring(0, whole, Skin.Of("EduPrimary"), null);
            ring(size * .077, whole - size * .154, Skin.Of("White"), null);
            ring(size * .185, whole - size * .37, Skin.Of("EduPrimary"), null);
            return grid;
        }

        /// <summary>A square to tick.</summary>
        public static Grid Tick(bool on, double size = 24)
        {
            var grid = new Grid { Width = size, Height = size, VerticalAlignment = VerticalAlignment.Center };
            grid.Children.Add(new Border { CornerRadius = new CornerRadius(2), Background = Skin.Of(on ? "Accent" : "RadioBack"), BorderBrush = Skin.Of("RadioLine"), BorderThickness = Kit.Edge(on ? 0 : 1) });
            if (on) grid.Children.Add(new Polyline { Points = new PointCollection { new Point(size * .2, size * .5), new Point(size * .4, size * .7), new Point(size * .8, size * .2) }, Stroke = Skin.Of("White"), StrokeThickness = size * .16 });
            return grid;
        }

        static readonly Dictionary<string, ControlTemplate> Shapes = new Dictionary<string, ControlTemplate>();

        /// <summary>A field with a soft glow around it while someone types there.</summary>
        internal static ControlTemplate Shape(double radius, string halo = "EduGlow", double spread = 2)
        {
            var glow = Skin.Of(halo).Color.ToString(CultureInfo.InvariantCulture);
            if (Shapes.TryGetValue(radius + glow, out var shape)) return shape;
            return Shapes[radius + glow] = (ControlTemplate)System.Windows.Markup.XamlReader.Parse(
                "<ControlTemplate xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml' TargetType='Control'><Grid>"
                + "<Border x:Name='Halo' Margin='-" + spread + "' CornerRadius='" + (radius + spread) + "' BorderThickness='" + spread + "' BorderBrush='" + glow + "' Visibility='Collapsed'/>"
                + "<Border Background='{TemplateBinding Background}' BorderBrush='{TemplateBinding BorderBrush}' BorderThickness='{TemplateBinding BorderThickness}' CornerRadius='" + radius + "'>"
                + "<ScrollViewer x:Name='PART_ContentHost' VerticalAlignment='{TemplateBinding VerticalContentAlignment}' Focusable='False'/></Border></Grid>"
                + "<ControlTemplate.Triggers><Trigger Property='IsFocused' Value='True'><Setter TargetName='Halo' Property='Visibility' Value='Visible'/></Trigger></ControlTemplate.Triggers></ControlTemplate>");
        }

        /// <summary>A field of the entry page, for letters or for the password.</summary>
        public static T Page<T>(T box) where T : Control
        {
            Kit.Field(box);
            box.Template = Shape(12);
            box.Background = Skin.Of("PageCard");
            box.Foreground = Skin.Of("PageText");
            box.BorderThickness = Kit.Edge(1);
            box.Padding = new Thickness(12, 0, 12, 0);
            box.MinHeight = 44;
            box.FontSize = 15;
            Lines(box, "PageBorder");
            return box;
        }

        /// <summary>A field of a form.</summary>
        public static TextBox Input(string value, Action<string> change, bool flat = false)
        {
            var box = Kit.Input(value, change);
            box.Template = Shape(flat ? 6 : 12);
            box.Background = Skin.Of("EduCard");
            box.Foreground = Skin.Of("EduText");
            box.BorderThickness = Kit.Edge(1);
            box.Padding = new Thickness(12, 0, 12, 0);
            box.MinHeight = flat ? 48 : 44;
            box.FontSize = flat ? 16 : 15;
            Lines(box);
            return box;
        }

        /// <summary>A field of several lines: it scrolls inside, and its corner pulls it higher.</summary>
        public static Grid Area(TextBox box, double least = 48)
        {
            box.AcceptsReturn = true;
            box.TextWrapping = TextWrapping.Wrap;
            box.VerticalContentAlignment = VerticalAlignment.Top;
            box.VerticalScrollBarVisibility = ScrollBarVisibility.Auto;
            box.Padding = new Thickness(12, 6.8, 12, 6.8);
            box.MinHeight = 0;
            box.Height = least;
            Func<double, double, double, double, string, double, Line> mark = (x1, y1, x2, y2, ink, thick) => new Line { X1 = x1, Y1 = y1, X2 = x2, Y2 = y2, Stroke = (Brush)new BrushConverter().ConvertFromString(ink), StrokeThickness = thick };
            var marks = new Canvas { Width = 0, Height = 0, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Bottom, IsHitTestVisible = false,
                Children = { mark(-10, -3.2, -3.2, -10, "#000000", 1.1), mark(-7.4, -3.2, -3.2, -7.4, "#000000", 1.1), mark(-8.8, -3.2, -3.2, -8.8, "#B4B4B4", 1), mark(-4.9, -3.2, -3.2, -4.9, "#B4B4B4", 1) } };
            var corner = new Border { Width = 15, Height = 15, Background = Brushes.Transparent, Cursor = System.Windows.Input.Cursors.SizeNS, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Bottom };
            var from = 0d;
            corner.MouseLeftButtonDown += (sender, e) => { from = box.Height - e.GetPosition(box).Y; corner.CaptureMouse(); e.Handled = true; };
            corner.MouseMove += (sender, e) => { if (corner.IsMouseCaptured) box.Height = Math.Max(least, from + e.GetPosition(box).Y); };
            corner.MouseLeftButtonUp += (sender, e) => corner.ReleaseMouseCapture();
            return new Grid { Children = { box, marks, corner } };
        }

        /// <summary>The field a window opens with: the caret is there at once.</summary>
        public static void Starts(this Control box)
        {
            RoutedEventHandler first = null;
            first = (sender, e) => { box.Loaded -= first; box.Focus(); };
            box.Loaded += first;
        }

        /// <summary>The line around a field: blue while someone types there.</summary>
        public static void Lines(Control box, string rest = "EduBorder", string typed = "EduLink")
        {
            box.BorderBrush = Skin.Of(rest);
            box.GotFocus += (sender, e) => box.BorderBrush = Skin.Of(typed);
            box.LostFocus += (sender, e) => box.BorderBrush = Skin.Of(rest);
        }

        public static Grid Hinted(TextBox box, string hint) { return Kit.Hinted(box, hint, "EduLight"); }

        /// <summary>A field to search in: a cross clears it, as in a browser.</summary>
        public static Grid Finder(TextBox box, string hint)
        {
            var grid = Hinted(box, hint);
            var cross = new Path { Data = Geometry.Parse("M0,0 L9,9 M9,0 L0,9"), Stroke = Skin.Of("EduText"), StrokeThickness = 2.6, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
            var clear = new Tile(cross, () => { box.Text = ""; box.Focus(); }, Look.Bare).Named(Lang.T("Очистить")).With(tile => { tile.MinHeight = 0; tile.Width = tile.Height = 32; tile.Padding = new Thickness(0); tile.HorizontalAlignment = HorizontalAlignment.Right; tile.VerticalAlignment = VerticalAlignment.Center; tile.Margin = new Thickness(0, 0, 4, 0); });
            Action show = () => clear.Visibility = box.Text.Length > 0 && (box.IsFocused || grid.IsMouseOver) ? Visibility.Visible : Visibility.Hidden;
            box.TextChanged += (sender, e) => show();
            box.GotFocus += (sender, e) => show();
            box.LostFocus += (sender, e) => show();
            grid.MouseEnter += (sender, e) => show();
            grid.MouseLeave += (sender, e) => show();
            show();
            grid.Children.Add(clear);
            return grid;
        }

        /// <summary>A block with a thin line around it.</summary>
        public static Border Card(UIElement child, Thickness padding, string back = null, string line = "EduBorder", double radius = 12)
        {
            if (Window && (radius == 12 || line == "EduBorder")) { radius = 6; if (line != null) { back = "Bg"; line = "Clear"; } }
            // The colour of a web card goes on under its clear line; here a clear line would show the window through.
            if (line == "Clear") { var edge = Kit.Edge(1); padding = new Thickness(padding.Left + edge.Left, padding.Top + edge.Top, padding.Right + edge.Right, padding.Bottom + edge.Bottom); line = null; }
            return new Border { Child = child, Padding = padding, Background = back == null ? Brushes.Transparent : Skin.Of(back), BorderBrush = line == null ? null : Skin.Of(line), BorderThickness = Kit.Edge(line == null ? 0 : 1), CornerRadius = new CornerRadius(radius) };
        }
    }

    /// <summary>The fields of a window that is drawn anew after every change: one for each key, with its caret kept.</summary>
    sealed class Fields
    {
        readonly Dictionary<string, TextBox> boxes = new Dictionary<string, TextBox>();
        readonly Dictionary<string, Action<string>> typed = new Dictionary<string, Action<string>>();
        bool putting;

        /// <param name="value">What must stand in it now: a text that was refused goes back to this.</param>
        public TextBox At(string key, string value, Action<string> change, Func<TextBox> make)
        {
            typed[key] = change;
            if (!boxes.TryGetValue(key, out var box))
            {
                box = boxes[key] = make();
                box.TextChanged += (sender, e) => { if (!putting) typed[key](box.Text); };
            }
            if (box.Text != value)
            {
                putting = true;
                box.Text = value;
                box.CaretIndex = value.Length;
                putting = false;
            }
            var margin = box.Margin;
            Kit.Reuse(box).Margin = margin;
            return box;
        }

        public TextBox Find(string key) { return boxes.TryGetValue(key, out var box) ? box : null; }
    }
}
