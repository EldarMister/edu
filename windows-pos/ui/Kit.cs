using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Automation.Peers;
using System.Windows.Automation.Provider;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Data;
using System.Windows.Documents;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Shapes;

namespace EduPos.Till
{
    enum Look { Plain, Dark, Accent, Green, Red, Save, Dialog, Clear, Toned, First, Second, Harm, Ghost, Bare }

    /// <summary>The one button of the till: a flat tile that changes its shade under the mouse and under a finger.</summary>
    sealed class Tile : ButtonBase
    {
        static readonly ControlTemplate Shape = (ControlTemplate)XamlReader.Parse(
            "<ControlTemplate xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' TargetType='ButtonBase'>"
            + "<Grid xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml'><Border x:Name='Halo' IsHitTestVisible='False' Visibility='Collapsed'/><Border x:Name='Back' Background='{TemplateBinding Background}' SnapsToDevicePixels='True'>"
            + "<ContentPresenter Margin='{TemplateBinding Padding}' HorizontalAlignment='{TemplateBinding HorizontalContentAlignment}' VerticalAlignment='{TemplateBinding VerticalContentAlignment}' RecognizesAccessKey='False'/></Border>"
            // An outline lies over the tile and moves nothing in it.
            + "<Border x:Name='Ring' BorderBrush='{TemplateBinding BorderBrush}' BorderThickness='{TemplateBinding BorderThickness}' SnapsToDevicePixels='True' IsHitTestVisible='False'/></Grid></ControlTemplate>");

        SolidColorBrush rest, hover, press, off, ink, offInk, hoverInk, pressInk, line, hoverLine;
        /// <summary>How much of it is left when it is off: the buttons of the product fade instead of changing their colour.</summary>
        double fade;
        CornerRadius corners = new CornerRadius(Skin.Radius);

        public Tile(object content = null, Action click = null, Look look = Look.Plain)
        {
            Template = Shape;
            Focusable = false;
            Cursor = Cursors.Hand;
            MinHeight = Skin.Bar;
            Padding = new Thickness(12, 0, 12, 0);
            HorizontalContentAlignment = HorizontalAlignment.Center;
            VerticalContentAlignment = VerticalAlignment.Center;
            FontWeight = FontWeights.Medium;
            Content = content is string text ? Kit.Text(text, 0).Lines(3).Centered() : content;
            if (content is string label) System.Windows.Automation.AutomationProperties.SetName(this, label);
            Dress(look);
            if (click != null) Click += (sender, e) => click();
        }

        public CornerRadius Corners { get { return corners; } set { corners = value; ShowCorners(); } }

        public override void OnApplyTemplate() { base.OnApplyTemplate(); ShowCorners(); }
        void ShowCorners()
        {
            if (GetTemplateChild("Back") is Border back) back.CornerRadius = corners;
            if (GetTemplateChild("Ring") is Border ring) ring.CornerRadius = corners;
            if (!(GetTemplateChild("Halo") is Border halo)) return;
            halo.Visibility = glow == null ? Visibility.Collapsed : Visibility.Visible;
            halo.Margin = new Thickness(-spread);
            halo.BorderThickness = new Thickness(spread);
            halo.CornerRadius = new CornerRadius(corners.TopLeft + spread);
            halo.BorderBrush = glow;
        }

        SolidColorBrush glow;
        double spread;
        /// <summary>A soft ring around it: its list is open.</summary>
        public Tile Glows(string brush, double width) { glow = brush == null ? null : Skin.Of(brush); spread = width; ShowCorners(); return this; }

        public Tile Dress(Look look)
        {
            offInk = Skin.Of("Off");
            hoverInk = null;
            fade = 0;
            ink = Skin.Of("Ink");
            press = Skin.Of("Press");
            switch (look)
            {
                case Look.Dark: rest = Skin.Of("Dark"); hover = Skin.Of("DarkHover"); break;
                case Look.Accent: rest = hover = press = Skin.Of("Accent"); ink = Skin.Of("White"); off = Skin.Of("AccentOff"); offInk = Skin.Of("AccentOffInk"); break;
                case Look.Green: rest = hover = press = Skin.Of("Green"); ink = Skin.Of("White"); off = Skin.Of("GreenOff"); offInk = Skin.Of("GreenOffInk"); break;
                case Look.Red: rest = hover = press = Skin.Of("Red"); ink = Skin.Of("White"); break;
                case Look.Save: rest = Skin.Of("Tile"); hover = Skin.Of("TileHover"); ink = Skin.Of("Green"); offInk = Skin.Of("SaveOff"); break;
                case Look.Dialog: rest = Skin.Of("DialogTile"); hover = Skin.Of("DialogTileHover"); break;
                case Look.Clear: rest = Brushes.Transparent; hover = press = Skin.Of("LineHover"); break;
                case Look.First: rest = Skin.Of(Edu.Flat ? "Accent" : "EduPrimary"); hover = press = Edu.Flat ? rest : Skin.Of("EduHover"); offInk = ink = Skin.Of("White"); fade = Edu.Flat ? .55 : .5; break;
                case Look.Second:
                    rest = Skin.Of(Edu.Flat ? "Tile" : "EduCard"); hover = press = Skin.Of(Edu.Flat ? "TileHover" : "EduBack"); offInk = ink = Skin.Of("EduText"); fade = .5;
                    if (!Edu.Flat) Ring("EduBorder", 1);
                    break;
                case Look.Harm: rest = Skin.Of("EduHarm"); hover = press = Skin.Of("EduHarmHover"); offInk = ink = Skin.Of("White"); fade = .5; break;
                case Look.Ghost: rest = Brushes.Transparent; hover = press = Skin.Of("EduBack"); offInk = ink = Skin.Of("EduSecond"); fade = .5; break;
                case Look.Bare: rest = hover = press = Brushes.Transparent; offInk = ink = Skin.Of("EduText"); fade = .5; break;
                default: rest = Skin.Of("Tile"); hover = Skin.Of("TileHover"); break;
            }
            Paint();
            return this;
        }

        /// <summary>Filled with the colour of a status or a category: white text in both themes.</summary>
        public Tile Fill(SolidColorBrush colour, SolidColorBrush text = null, bool brighter = true)
        {
            rest = colour;
            hover = press = brighter ? Skin.Brighter(colour) : colour;
            ink = text ?? Skin.Of("White");
            offInk = ink;
            Paint();
            return this;
        }

        /// <summary>The colour of its text, and under the mouse.</summary>
        public Tile Inks(string usual, string under = null)
        {
            ink = offInk = Skin.Of(usual);
            hoverInk = under == null ? null : Skin.Of(under);
            Paint();
            return this;
        }

        /// <summary>Its background, and under the mouse.</summary>
        public Tile Backs(string usual, string under)
        {
            rest = usual == null ? Brushes.Transparent : Skin.Of(usual);
            hover = press = under == null ? rest : Skin.Of(under);
            Paint();
            return this;
        }

        /// <summary>Its background under a finger, with white text on it.</summary>
        public Tile Presses(string brush) { press = Skin.Of(brush); pressInk = Skin.Of("White"); return this; }

        /// <summary>Its background under a finger; the text stays as it is.</summary>
        public Tile Sinks(string brush) { press = Skin.Of(brush); return this; }

        /// <summary>A key of the payment: it gives way under a finger for a moment (payment-button).</summary>
        public Tile Springs()
        {
            var size = new ScaleTransform(1, 1);
            RenderTransformOrigin = new Point(.5, .5);
            RenderTransform = size;
            Click += (sender, e) =>
            {
                var move = new System.Windows.Media.Animation.DoubleAnimationUsingKeyFrames { Duration = TimeSpan.FromMilliseconds(160) };
                var ease = new System.Windows.Media.Animation.KeySpline(0, 0, .58, 1);
                move.KeyFrames.Add(new System.Windows.Media.Animation.SplineDoubleKeyFrame(.96, System.Windows.Media.Animation.KeyTime.FromPercent(.3), ease));
                move.KeyFrames.Add(new System.Windows.Media.Animation.SplineDoubleKeyFrame(1, System.Windows.Media.Animation.KeyTime.FromPercent(1), ease));
                size.BeginAnimation(ScaleTransform.ScaleXProperty, move);
                size.BeginAnimation(ScaleTransform.ScaleYProperty, move);
            };
            return this;
        }

        /// <summary>Fades to this part when it is off.</summary>
        public Tile Fades(double part) { off = null; fade = part; offInk = ink; Paint(); return this; }

        protected override void OnPropertyChanged(DependencyPropertyChangedEventArgs e)
        {
            base.OnPropertyChanged(e);
            if (rest != null && (e.Property == IsMouseOverProperty || e.Property == IsPressedProperty || e.Property == IsEnabledProperty)) Paint();
        }

        void Paint()
        {
            Background = !IsEnabled ? off ?? rest : IsPressed ? press : IsMouseOver ? hover : rest;
            Foreground = !IsEnabled ? offInk : IsPressed && pressInk != null ? pressInk : IsMouseOver && hoverInk != null ? hoverInk : ink;
            if (fade > 0) Opacity = IsEnabled ? 1 : fade;
            if (hoverLine != null) BorderBrush = IsMouseOver && IsEnabled ? hoverLine : line;
        }

        /// <summary>The line around it, and under the mouse.</summary>
        public Tile Edges(string usual, string under) { line = usual == null ? Brushes.Transparent : Skin.Of(usual); hoverLine = Skin.Of(under); BorderThickness = Kit.Edge(1); Paint(); return this; }

        /// <summary>Screen readers see a tile as a button.</summary>
        protected override AutomationPeer OnCreateAutomationPeer() { return new Peer(this); }

        sealed class Peer : ButtonBaseAutomationPeer, IInvokeProvider
        {
            public Peer(Tile tile) : base(tile) { }
            protected override string GetClassNameCore() { return "Button"; }
            protected override AutomationControlType GetAutomationControlTypeCore() { return AutomationControlType.Button; }
            public override object GetPattern(PatternInterface pattern) { return pattern == PatternInterface.Invoke ? this : base.GetPattern(pattern); }

            public void Invoke()
            {
                if (!IsEnabled()) throw new ElementNotEnabledException();
                Owner.Dispatcher.BeginInvoke((Action)(() => ((Tile)Owner).OnClick()));
            }
        }

        public Tile With(Action<Tile> change) { change(this); return this; }
        public Tile Off(bool disabled) { IsEnabled = !disabled; return this; }
        public Tile Wide(double width) { Width = width; return this; }
        /// <summary>An outline inside the tile.</summary>
        public Tile Ring(string brush, double thickness = 2) { BorderBrush = Skin.Of(brush); BorderThickness = new Thickness(thickness); return this; }
        public Tile Named(string name) { System.Windows.Automation.AutomationProperties.SetName(this, name); return this; }
        public Tile Hint(string text) { ToolTip = Kit.Tip(text); return this; }
        public Tile Left() { HorizontalContentAlignment = HorizontalAlignment.Stretch; return this; }
        public Tile Square() { Corners = new CornerRadius(0); return this; }
        public Tile Size(double size) { FontSize = size; return this; }
    }

    /// <summary>Small builders: the screens read like the pages they come from.</summary>
    static class Kit
    {
        // ---- text ----

        /// <param name="size">0 — as the tile around it.</param>
        public static TextBlock Text(string text, double size = 15, string ink = null, bool bold = false)
        {
            var block = new TextBlock { Text = text, TextTrimming = TextTrimming.CharacterEllipsis, VerticalAlignment = VerticalAlignment.Center, LineStackingStrategy = LineStackingStrategy.BlockLineHeight };
            if (size > 0) block.FontSize = size;
            block.SetValue(LeadingProperty, 1.25);
            if (ink != null) block.Foreground = Skin.Of(ink);
            if (bold) block.FontWeight = FontWeights.SemiBold;
            // The web till has no arrow in its font: the arrow of Windows stands there.
            if (text != null && text.IndexOf('→') >= 0)
            {
                block.Inlines.Clear();
                foreach (var part in System.Text.RegularExpressions.Regex.Split(text, "(→)")) block.Inlines.Add(part == "→" ? new Run(part) { FontFamily = new FontFamily("Segoe UI") } : new Run(part));
            }
            return block;
        }

        /// <summary>A paragraph that takes as many lines as it needs.</summary>
        public static TextBlock Wrap(string text, double size = 15, string ink = null, bool bold = false)
        {
            var block = Text(text, size, ink, bold);
            block.TextWrapping = TextWrapping.Wrap;
            block.TextTrimming = TextTrimming.None;
            return block;
        }

        // The height of a line as a part of the size of its letters. WPF knows only pixels, so it follows the size.
        static readonly DependencyProperty LeadingProperty = DependencyProperty.RegisterAttached("Leading", typeof(double), typeof(Kit), new PropertyMetadata(0.0, (target, e) => Lead((TextBlock)target)));
        static readonly DependencyProperty MostLinesProperty = DependencyProperty.RegisterAttached("MostLines", typeof(int), typeof(Kit), new PropertyMetadata(0, (target, e) => Lead((TextBlock)target)));
        static readonly DependencyProperty SizeProperty = DependencyProperty.RegisterAttached("Size", typeof(double), typeof(Kit), new PropertyMetadata(0.0, (target, e) => Lead((TextBlock)target)));

        /// <summary>How many pixels of this screen are in one unit: 1.25 at 125 %.</summary>
        public static double Scale = 1;

        /// <summary>A border as a browser draws it: never thicker than asked for, in whole pixels of the screen.</summary>
        public static Thickness Edge(double all) { return Edge(all, all, all, all); }

        public static Thickness Edge(double left, double top, double right, double bottom)
        {
            Func<double, double> whole = value => value <= 0 ? 0 : Math.Max(1, Math.Floor(value * Scale)) / Scale;
            return new Thickness(whole(left), whole(top), whole(right), whole(bottom));
        }

        static double Whole(double value) { return Math.Round(value, MidpointRounding.AwayFromZero); }

        /// <summary>From the top of a line to the foot of its letters, as a browser counts it: in whole pixels of the screen.</summary>
        static double Foot(double size, double height)
        {
            double above = Whole(size * .96875 * Scale), below = Whole(size * .24148 * Scale);
            return (Math.Floor((height * Scale - above - below) / 2) + above) / Scale;
        }

        static void Lead(TextBlock block)
        {
            var leading = (double)block.GetValue(LeadingProperty);
            if (leading <= 0) return;
            if (BindingOperations.GetBindingBase(block, SizeProperty) == null) { block.SetBinding(SizeProperty, new Binding("FontSize") { RelativeSource = new RelativeSource(RelativeSourceMode.Self) }); return; }
            double size = block.FontSize, height = size * leading;
            var most = (int)block.GetValue(MostLinesProperty);
            block.LineHeight = height;
            block.MaxHeight = most > 1 ? height * most + .01 : double.PositiveInfinity;
            // WPF spreads the spare height of a line in proportion to the letters; a browser puts half of it above and half
            // below them, and counts the letters in whole pixels.
            block.RenderTransform = new TranslateTransform(0, Foot(size, height) - height * .80047);
        }

        /// <summary>The height of a line: 1.25 of the letters unless said otherwise.</summary>
        public static TextBlock Lead(this TextBlock block, double leading) { block.SetValue(LeadingProperty, leading); return block; }

        /// <summary>At most this many lines, with «…» at the end of the last one.</summary>
        public static TextBlock Lines(this TextBlock block, int count)
        {
            block.TextWrapping = count > 1 ? TextWrapping.Wrap : TextWrapping.NoWrap;
            block.SetValue(MostLinesProperty, count);
            return block;
        }

        /// <summary>Capitals set a little apart, as the headings of the guests.</summary>
        public static StackPanel Spaced(string text, double size, string ink = null) { return Tracked(text.ToUpperInvariant(), size, ink, .02); }

        /// <summary>One line of bold letters set apart, or closer together, by this part of their size.</summary>
        public static StackPanel Tracked(string text, double size, string ink, double step, double leading = 1.25)
        {
            return Side(0, text.Select(letter => (UIElement)Text(letter == ' ' ? "\u00A0" : letter.ToString(), size, ink, true).Lead(leading).At(0, 0, size * step, 0)).ToArray()).With(line => { line.VerticalAlignment = VerticalAlignment.Center; AutomationProperties.SetName(line, text); });
        }

        public static TextBlock Centered(this TextBlock block) { block.TextAlignment = TextAlignment.Center; return block; }
        public static TextBlock RightSide(this TextBlock block) { block.TextAlignment = TextAlignment.Right; block.HorizontalAlignment = HorizontalAlignment.Right; return block; }
        public static TextBlock Ink(this TextBlock block, string ink) { block.Foreground = Skin.Of(ink); return block; }

        /// <summary>Digits of one width: a sum that changes does not dance.</summary>
        public static TextBlock Figures(this TextBlock block)
        {
            Typography.SetNumeralAlignment(block, FontNumeralAlignment.Tabular);
            // A browser gives the hyphen the width of a digit too; WPF leaves it narrow.
            if (block.Text.IndexOf('-') >= 0 && block.Text.IndexOf('→') < 0) block.Text = block.Text.Replace("-", "\u200A-\u200A");
            return block;
        }

        public static ToolTip Tip(string text)
        {
            return new ToolTip
            {
                Content = Wrap(text, 14, "White").With(block => block.MaxWidth = 320), Background = new SolidColorBrush(Color.FromRgb(20, 20, 20)), BorderBrush = Skin.Of("Muted"),
                Padding = new Thickness(10, 7, 10, 7), HasDropShadow = false,
            };
        }

        // ---- layout ----

        /// <summary>Takes an element out of where it stands, to stand in the new drawing of the same window.</summary>
        public static T Reuse<T>(T element) where T : FrameworkElement
        {
            var parent = element.Parent ?? VisualTreeHelper.GetParent(element);
            if (parent is Panel panel) panel.Children.Remove(element);
            else if (parent is Decorator decorator) decorator.Child = null;
            else if (parent is ContentControl control) control.Content = null;
            // Stack adds its gap to the margin: kept from the last drawing, it would grow with every one.
            element.Margin = new Thickness();
            return element;
        }

        public static T With<T>(this T element, Action<T> change) where T : FrameworkElement { change(element); return element; }
        public static T At<T>(this T element, double left, double top, double right, double bottom) where T : FrameworkElement { element.Margin = new Thickness(left, top, right, bottom); return element; }
        public static T At<T>(this T element, double all) where T : FrameworkElement { element.Margin = new Thickness(all); return element; }

        /// <summary>One under another with an even gap; nulls are skipped.</summary>
        public static StackPanel Stack(double gap, params UIElement[] children) { return Stack(gap, (IEnumerable<UIElement>)children); }

        public static StackPanel Stack(double gap, IEnumerable<UIElement> children, Orientation way = Orientation.Vertical)
        {
            var panel = new StackPanel { Orientation = way };
            foreach (FrameworkElement child in children.Where(child => child != null))
            {
                if (panel.Children.Count > 0)
                {
                    var margin = child.Margin;
                    if (way == Orientation.Vertical) margin.Top += gap;
                    else margin.Left += gap;
                    child.Margin = margin;
                }
                panel.Children.Add(child);
            }
            return panel;
        }

        public static StackPanel Side(double gap, params UIElement[] children) { return Stack(gap, children, Orientation.Horizontal); }

        /// <summary>Cells side by side: size, element, size, element… A size is «2*» — a share, «Auto», or pixels. Null elements and their gaps are left out.</summary>
        public static Flex Row(double gap, params object[] cells) { return Cells(gap, cells, true); }

        /// <summary>Cells one under another: size, element…</summary>
        public static Flex Column(double gap, params object[] cells) { return Cells(gap, cells, false); }

        static Flex Cells(double gap, object[] cells, bool row)
        {
            var line = new Flex(gap, row);
            for (var index = 0; index < cells.Length; index += 2)
                if (cells[index + 1] != null) line.Add(cells[index], (FrameworkElement)cells[index + 1]);
            return line;
        }

        /// <summary>Tiles side by side with a hairline between them, as one rounded block.</summary>
        public static Flex Joined(params object[] cells)
        {
            var grid = Row(2, cells);
            RoundEnds(grid);
            return grid;
        }

        static void RoundEnds(Flex grid)
        {
            for (var index = 0; index < grid.Children.Count; index++)
            {
                double left = index == 0 ? Skin.Radius : 0, right = index == grid.Children.Count - 1 ? Skin.Radius : 0;
                var corners = new CornerRadius(left, right, right, left);
                if (grid.Children[index] is Tile tile) tile.Corners = corners;
                else if (grid.Children[index] is Border border) border.CornerRadius = corners;
            }
        }

        public static Border Box(UIElement child, string back = "Tile", double padding = 12, double radius = Skin.Radius)
        {
            return new Border { Child = child, Background = Skin.Of(back), CornerRadius = new CornerRadius(radius), Padding = new Thickness(padding, 0, padding, 0) };
        }

        /// <summary>What the screen shows: a title and short facts under it.</summary>
        public static Border Info(FrameworkElement title, FrameworkElement facts)
        {
            return Box(Stack(2, title, facts)).With(box => { box.MinHeight = Skin.Bar; ((FrameworkElement)box.Child).VerticalAlignment = VerticalAlignment.Center; });
        }

        /// <summary>A tile that opens a list to choose from: what is chosen now, and an arrow.</summary>
        public static Tile Drop(string text, Action open, Look look = Look.Plain)
        {
            return new Tile(Row(6, "*", Text(text, 15).Lines(2), "Auto", Icon("down", 16)), open, look).Named(text).Left();
        }

        /// <summary>A tile that is only a label.</summary>
        public static Border Label(string text, string back = "Tile", string ink = null) { return Box(Text(text, 15, ink).Centered().With(Medium), back).With(box => box.MinHeight = Skin.Bar); }

        /// <summary>Texts of different sizes on one line of writing.</summary>
        public static T Baseline<T>(this T line) where T : Panel
        {
            Func<TextBlock, double> depth = text =>
            {
                return Foot(text.FontSize, text.FontSize * (double)text.GetValue(LeadingProperty));
            };
            var most = line.Children.OfType<TextBlock>().Max(depth);
            foreach (var text in line.Children.OfType<TextBlock>())
            {
                text.VerticalAlignment = VerticalAlignment.Top;
                text.Margin = new Thickness(text.Margin.Left, most - depth(text), text.Margin.Right, 0);
            }
            return line;
        }

        public static void Medium(TextBlock block) { block.FontWeight = FontWeights.Medium; }

        /// <summary>A heading over a list or a grid of tiles.</summary>
        public static Border Head(string text, bool dark = false)
        {
            return Box(Text(text).Centered().With(Medium), dark ? "Dark" : "Tile").With(box => { box.MinHeight = Skin.Bar; box.CornerRadius = new CornerRadius(Skin.Radius, Skin.Radius, 0, 0); });
        }

        public static Border Line(string brush = "Hairline") { return new Border { Height = Edge(1).Top, Background = Skin.Of(brush) }; }

        /// <summary>A yellow line that says what stands in the way, with what to do about it.</summary>
        public static Border Notice(string text, string action = null, Action click = null)
        {
            var link = action == null ? null : Link(action, click, "Ink").With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(8); tile.Margin = new Thickness(-8); tile.VerticalAlignment = VerticalAlignment.Center; });
            return Box(Row(12, "*", Wrap(text, 14, "NoticeInk"), "Auto", link), "Notice").With(box => { box.MinHeight = 40; box.Padding = new Thickness(12, 6, 12, 6); });
        }

        public static Tile Link(string text, Action click, string ink = "Link")
        {
            return new Tile(Text(text, 14, ink).With(block => { block.TextDecorations = TextDecorations.Underline; block.FontWeight = FontWeights.Medium; }), click, Look.Clear)
                .Named(text).With(tile => { tile.MinHeight = 32; tile.Padding = new Thickness(6, 0, 6, 0); });
        }

        public static TextBlock Empty(string text)
        {
            return Wrap(text, 15, "Muted").Centered().With(block => { block.Margin = new Thickness(24); block.VerticalAlignment = VerticalAlignment.Center; block.HorizontalAlignment = HorizontalAlignment.Center; });
        }

        /// <summary>A list that a finger or the wheel scrolls; its thin bar shows only while there is somewhere to go.</summary>
        public static ScrollViewer Scroll(UIElement content)
        {
            var scroll = new Roll { Content = content, VerticalScrollBarVisibility = ScrollBarVisibility.Hidden, PanningMode = PanningMode.VerticalOnly, Focusable = false, CanContentScroll = false };
            // The page must not follow the finger past the end of a list: Windows shifts the whole window then.
            scroll.ManipulationBoundaryFeedback += (sender, e) => e.Handled = true;
            return scroll;
        }

        static readonly DependencyProperty OffsetProperty = DependencyProperty.RegisterAttached("Offset", typeof(double), typeof(Kit), new PropertyMetadata(0.0, (target, e) => ((ScrollViewer)target).ScrollToVerticalOffset((double)e.NewValue)));

        /// <summary>A click of the mouse wheel moves it as far as in a browser, and as smoothly; at its end the list around it goes on.</summary>
        sealed class Roll : ScrollViewer
        {
            double goal;
            int last;

            protected override void OnMouseWheel(System.Windows.Input.MouseWheelEventArgs e)
            {
                if (e.Handled) return;
                var going = unchecked(Environment.TickCount - last) < 200;
                var from = going ? goal : VerticalOffset;
                var to = Math.Max(0, Math.Min(ScrollableHeight, from - e.Delta / 1.2));
                if (to == from && !going) return;
                goal = to;
                last = Environment.TickCount;
                Glide(this, to - VerticalOffset);
                e.Handled = true;
            }
        }

        /// <summary>Moves a list smoothly by so much.</summary>
        public static void Glide(ScrollViewer list, double by)
        {
            var from = list.VerticalOffset;
            var to = Math.Max(0, Math.Min(list.ScrollableHeight, from + by));
            var move = new System.Windows.Media.Animation.DoubleAnimation(from, to, TimeSpan.FromMilliseconds(280)) { EasingFunction = new System.Windows.Media.Animation.CubicEase { EasingMode = System.Windows.Media.Animation.EasingMode.EaseInOut }, FillBehavior = System.Windows.Media.Animation.FillBehavior.Stop };
            move.Completed += (sender, e) => list.ScrollToVerticalOffset(to);
            list.BeginAnimation(OffsetProperty, move);
        }

        // ---- marks and pictures ----

        static readonly Dictionary<string, Geometry> Drawings = new Dictionary<string, Geometry>();
        static readonly Dictionary<string, string> Paths = new Dictionary<string, string>
        {
            { "up", "m5 15 7-7 7 7" }, { "down", "m5 9 7 7 7-7" }, { "left", "m15 5-7 7 7 7" }, { "right", "m9 5 7 7-7 7" },
            { "search", "M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0M20 20l-3.5-3.5" },
            { "bell", "!M12 2a6 6 0 0 0-6 6v4.6L4.2 16a1 1 0 0 0 .9 1.5h13.8a1 1 0 0 0 .9-1.5L18 12.6V8a6 6 0 0 0-6-6Zm-2.5 17a2.5 2.5 0 0 0 5 0Z" },
            { "bars", "M4 6h16M4 12h16M4 18h16" },
            { "lock", "!F0 M7 10V7a5 5 0 0 1 10 0v3h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Zm2.5 0h5V7a2.5 2.5 0 0 0-5 0Z" },
            { "plus", "M12 5v14M5 12h14" }, { "minus", "M5 12h14" }, { "close", "M6 6l12 12M18 6 6 18" }, { "back", "M21 12H5m0 0 5-5m-5 5 5 5" }, { "shift", "M12 4 4 12h4v7h8v-7h4Z" },
            { "said", "m7 12 3.5 3.5L17 9" }, { "info", "M12 11v6M12 7h.01" }, { "warning", "m21.7 18.6-8.5-15a1.4 1.4 0 0 0-2.4 0l-8.5 15A1.4 1.4 0 0 0 3.5 21h17a1.4 1.4 0 0 0 1.2-2.4ZM12 9v4M12 17h.01" }, { "wrong", "M12 7v6M12 17h.01" }, { "gone", "M7.2 8.6h9.6M10.2 8.6V7h3.6v1.6M8.6 8.6l.6 8.4h5.6l.6-8.4M11 11.2v3.6M13 11.2v3.6" },
            { "unsent", "M10.9 5.3A7 7 0 0 1 15.7 10h1.8a4.5 4.5 0 0 1 4.2 6M18.8 18.8A4.5 4.5 0 0 1 17.5 19H9A7 7 0 0 1 5.8 5.8M2 2l20 20" },
            { "receipt", "!F0 M6 2h9l4 4v15a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm8 1.5V7h3.5Z" },
            { "trash", "M4.5 6.5h15M9.5 6.5V4.8c0-.4.3-.8.8-.8h3.4c.5 0 .8.4.8.8v1.7M6.5 6.5l.9 12.6c.1.8.7 1.4 1.5 1.4h6.2c.8 0 1.4-.6 1.5-1.4l.9-12.6" },
            { "guest", "M5 8a4 4 0 1 0 8 0a4 4 0 1 0-8 0M2 21a7 7 0 0 1 14 0M19 8v6m-3-3h6" },
            { "pencil", "!m4 16.5 9.8-9.8 3.5 3.5L7.5 20H4Zm11.2-11.2 1.6-1.6a1.5 1.5 0 0 1 2.1 0l1.4 1.4a1.5 1.5 0 0 1 0 2.1l-1.6 1.6Z" },
            { "cross", "M5 5l14 14M19 5 5 19" }, { "eye", "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7ZM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0" }, { "eyeoff", "M9.9 4.24A9.1 9.1 0 0 1 12 4c6.5 0 10 7 10 7a13.2 13.2 0 0 1 -1.67 2.4M6.6 6.6A13.3 13.3 0 0 0 2 11s3.5 7 10 7a9 9 0 0 0 4.2 -1M1 1l22 22" }, { "previous", "m15 18-6-6 6-6" }, { "find", "M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0M20 20l-3-3" },
            // The outlined icons of the office: 20 across, thinner lines.
            { "x", "~M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0ZM15 9l-6 6M9 9l6 6" },
            { "orders", "~M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2ZM8 8h8M8 12h8M8 16h5" },
            { "journal", "~M4 5a2 2 0 0 1 2 -2h11a1 1 0 0 1 1 1v15a1 1 0 0 1 -1 1H6a2 2 0 0 1 -2 -2ZM4 5a2 2 0 0 0 2 2h12M8 11h7M8 15h5" },
            { "accept", "~M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M8 12l3 3 5-6" },
            { "printer", "~M6 9V2h12v7M6 18H4a2 2 0 0 1 -2 -2v-5a2 2 0 0 1 2 -2h16a2 2 0 0 1 2 2v5a2 2 0 0 1 -2 2h-2M7 14h10a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-10a1 1 0 0 1 -1 -1v-6a1 1 0 0 1 1 -1Z" },
            { "stats", "~M3 3v18h18M7 14l3-3 3 3 5-6" },
            { "cash", "~M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2v-8a2 2 0 0 1 2 -2ZM9.5 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0ZM6 12h.01M18 12h.01" },
            { "time", "~M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0ZM12 7v5l3 2" },
            { "settings", "~M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0ZM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1 -2.83 2.83l-.06-.06a1.65 1.65 0 0 0 -1.82 -.33 1.65 1.65 0 0 0 -1 1.51V21a2 2 0 0 1 -4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0 -1.82 .33l-.06.06a2 2 0 1 1 -2.83 -2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0 -1.51 -1H3a2 2 0 0 1 0 -4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0 -.33 -1.82l-.06-.06a2 2 0 1 1 2.83 -2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1 -1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82 -.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9c.2.62.78 1.05 1.43 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0 -1.51 1Z" },
            { "warehouse", "~M3 21V8l9-5 9 5v13M3 21h18M9 13h6a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-6a1 1 0 0 1 -1 -1v-6a1 1 0 0 1 1 -1ZM8 17h8" },
            { "menu", "~M4 6h16M4 12h16M4 18h10" },
            { "tables", "~M4.5 3h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1 -1.5 1.5h-4a1.5 1.5 0 0 1 -1.5 -1.5v-4a1.5 1.5 0 0 1 1.5 -1.5ZM15.5 3h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1 -1.5 1.5h-4a1.5 1.5 0 0 1 -1.5 -1.5v-4a1.5 1.5 0 0 1 1.5 -1.5ZM4.5 14h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1 -1.5 1.5h-4a1.5 1.5 0 0 1 -1.5 -1.5v-4a1.5 1.5 0 0 1 1.5 -1.5ZM15.5 14h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1 -1.5 1.5h-4a1.5 1.5 0 0 1 -1.5 -1.5v-4a1.5 1.5 0 0 1 1.5 -1.5Z" },
            { "staff", "~M5.5 8a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0ZM2 21c0-3.5 3.5-5.5 7-5.5s7 2 7 5.5M17 8a3 3 0 0 1 0 6M22 21c0-2.5-1.5-4.2-3.5-5" },
            { "columns", "M3.5 4h17A1.5 1.5 0 0 1 22 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18.5v-13A1.5 1.5 0 0 1 3.5 4ZM2 9h20M9 4v16M16 4v16" }, { "sliders", "M3 6h18M3 12h18M3 18h18M8 3v6M16 9v6M10 15v6" }, { "chosen", "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12l3 3 5-6" }, { "wipe", "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM15 9l-6 6M9 9l6 6" }, { "reset", "M7 8a7 7 0 1 1-1.5 8M7 4v4h4" }, { "lens", "M17.6 10.8a6.8 6.8 0 1 1-13.6 0 6.8 6.8 0 0 1 13.6 0ZM16 16l4.5 4.5" }, { "lines", "M4 6h16M4 12h16M4 18h16" },
            { "leave", "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" }, { "speaker", "M11 5 6 9H3v6h3l5 4V5ZM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" }, { "fold", "m18 15-6-6-6 6" }, { "growth", "M3 17l6-6 4 4 7-7M17 8h4v4" },
            { "logout", "~M9 21H5a2 2 0 0 1 -2 -2V5a2 2 0 0 1 2 -2h4M16 17l5-5-5-5M21 12H9" },
            { "cart", "~M7.6 20a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0 -2.8 0ZM16.6 20a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0 -2.8 0ZM2 3h2.5l2.2 12.2a1.5 1.5 0 0 0 1.5 1.3h8.4a1.5 1.5 0 0 0 1.5 -1.2L21 7H5.2" },
            { "money", "~M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2ZM9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z" },
            { "done", "~M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0ZM8 12l3 3 5-6" },
            { "check", "m5 12.5 4.5 4.5L19 7.5" }, { "clock", "M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 7v5l3.5 2" }, { "gift", "M4 11h16v9H4ZM3 7.5h18V11H3ZM12 7.5V20M12 7.5C9 7.5 7 6.500 7 5s3.500-2 5 2.500C13.500 3 17 3.500 17 5s-2 2.500-5 2.500" },
            { "percent", "M6.6 17.4 17.4 6.6M5.64 7.8a2.16 2.16 0 1 0 4.32 0a2.16 2.16 0 1 0 -4.32 0M14.04 16.2a2.16 2.16 0 1 0 4.32 0a2.16 2.16 0 1 0 -4.32 0" },
            { "person", "M8.1 8.1a3.9 3.9 0 1 0 7.8 0a3.9 3.9 0 1 0 -7.8 0M4.5 19.8c.96-3.6 3.84-5.4 7.5-5.4s6.54 1.8 7.5 5.4" },
            { "calendar", "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4M17 3v4M3 10h18" }, { "before", "m15 18-6-6 6-6" }, { "after", "m9 6 6 6-6 6" }, { "next", "m9 4.5 7.5 7.5-7.5 7.5" }, { "drop", "m6 6 12 12M18 6 6 18" }, { "tick", "M20 6 9 17l-5-5" }, { "open", "m6 9 6 6 6-6" }, { "picked", "m5 12 5 5 9-9" },
            { "card", "~M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2ZM2 10h20" },
            { "qr", "~M4 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1ZM15 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1ZM4 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1ZM14 14h3v3M21 14v.01M14 21h3M21 17v4" },
            { "padlock", "M4 13a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2ZM8 11V7a4 4 0 0 1 8 0v4" },
        };

        /// <summary>The size each drawing has on the web till; the others are 22.</summary>
        static readonly Dictionary<string, double> Sizes = new Dictionary<string, double>
        {
            { "up", 26 }, { "down", 26 }, { "left", 26 }, { "right", 26 }, { "search", 24 }, { "bell", 20 }, { "bars", 24 }, { "plus", 24 }, { "close", 26 }, { "back", 30 }, { "shift", 20 },
            { "receipt", 16 }, { "trash", 19 }, { "pencil", 15 },
        };

        /// <summary>A drawing in the colour of the text around it; «!» at the start of its path — filled, not outlined.</summary>
        /// <param name="size">0 — as on the web till.</param>
        public static Path Icon(string name, double size = 0, string ink = null, double stroke = 0)
        {
            var path = Paths[name];
            if (size == 0 && !Sizes.TryGetValue(name, out size)) size = path[0] == '~' ? 20 : 22;
            var filled = path[0] == '!';
            var thin = path[0] == '~';
            if (!Drawings.TryGetValue(name, out var drawing))
            {
                drawing = Geometry.Parse(filled || thin ? path.Substring(1) : path);
                drawing.Freeze();
                Drawings[name] = drawing;
            }
            var icon = new Path { Data = drawing, Width = 24, Height = 24, LayoutTransform = new ScaleTransform(size / 24, size / 24), VerticalAlignment = VerticalAlignment.Center, HorizontalAlignment = HorizontalAlignment.Center };
            if (!filled)
            {
                icon.StrokeThickness = stroke > 0 ? stroke : name == "trash" ? 1.7 : thin ? 1.8 : 2;
                icon.StrokeStartLineCap = icon.StrokeEndLineCap = PenLineCap.Round;
                icon.StrokeLineJoin = PenLineJoin.Round;
            }
            var property = filled ? Shape.FillProperty : Shape.StrokeProperty;
            if (ink != null) icon.SetValue(property, Skin.Of(ink));
            else icon.SetBinding(property, new Binding { RelativeSource = new RelativeSource(RelativeSourceMode.Self), Path = new PropertyPath(TextElement.ForegroundProperty) });
            return icon;
        }

        /// <summary>A line drawn without round ends.</summary>
        public static Path Butt(this Path icon) { icon.StrokeStartLineCap = icon.StrokeEndLineCap = PenLineCap.Flat; icon.StrokeLineJoin = PenLineJoin.Miter; return icon; }

        public static StackPanel IconText(string icon, string text, double size = 20)
        {
            return Side(8, Icon(icon, size), Text(text, 0)).With(panel => panel.HorizontalAlignment = HorizontalAlignment.Center);
        }

        /// <summary>A mark jumps out when it appears (check-pop of the web till).</summary>
        public static void Pops(FrameworkElement mark)
        {
            var ease = new System.Windows.Media.Animation.KeySpline(.16, 1, .3, 1);
            Func<double[], System.Windows.Media.Animation.DoubleAnimationUsingKeyFrames> frames = values =>
            {
                var move = new System.Windows.Media.Animation.DoubleAnimationUsingKeyFrames { Duration = TimeSpan.FromSeconds(.45), BeginTime = TimeSpan.FromSeconds(.12) };
                move.KeyFrames.Add(new System.Windows.Media.Animation.DiscreteDoubleKeyFrame(values[0], System.Windows.Media.Animation.KeyTime.FromPercent(0)));
                move.KeyFrames.Add(new System.Windows.Media.Animation.SplineDoubleKeyFrame(values[1], System.Windows.Media.Animation.KeyTime.FromPercent(.6), ease));
                move.KeyFrames.Add(new System.Windows.Media.Animation.SplineDoubleKeyFrame(values[2], System.Windows.Media.Animation.KeyTime.FromPercent(1), ease));
                return move;
            };
            var jump = new ScaleTransform(.4, .4);
            mark.RenderTransformOrigin = new Point(.5, .5);
            mark.RenderTransform = jump;
            mark.Opacity = 0;
            jump.BeginAnimation(ScaleTransform.ScaleXProperty, frames(new[] { .4, 1.12, 1 }));
            jump.BeginAnimation(ScaleTransform.ScaleYProperty, frames(new[] { .4, 1.12, 1 }));
            mark.BeginAnimation(UIElement.OpacityProperty, frames(new[] { 0, 1.0, 1 }));
        }

        /// <summary>The shadow of a window or a list, laid under it (--edu-shadow-soft, or shadow-2xl of the scales). It is a box of its own: a shadow of the window itself would blur its letters.</summary>
        public static Border Shadow(Border card, bool big = false)
        {
            double blur = big ? 50 : Skin.Light ? 16 : 32, down = big ? 25 : Skin.Light ? 4 : 10, inside = big ? 12 : 1;
            var under = new Border { Background = Brushes.Black, CornerRadius = card.CornerRadius, IsHitTestVisible = false, HorizontalAlignment = card.HorizontalAlignment, VerticalAlignment = card.VerticalAlignment };
            under.Effect = new System.Windows.Media.Effects.DropShadowEffect { Color = Skin.Light && !big ? Color.FromRgb(15, 23, 42) : Colors.Black, Opacity = big ? .25 : Skin.Light ? .08 : .7, BlurRadius = blur, ShadowDepth = down, Direction = 270, RenderingBias = System.Windows.Media.Effects.RenderingBias.Quality };
            card.SizeChanged += (sender, e) =>
            {
                under.Width = Math.Max(0, e.NewSize.Width - 2 * inside);
                under.Height = Math.Max(0, e.NewSize.Height - 2 * inside);
                under.Margin = new Thickness(card.Margin.Left + (card.HorizontalAlignment == HorizontalAlignment.Left ? inside : 0), card.Margin.Top + (card.VerticalAlignment == VerticalAlignment.Top ? inside : 0), card.Margin.Right, card.Margin.Bottom);
            };
            return under;
        }

        public static Ellipse Dot(string brush, double size = 7) { return new Ellipse { Width = size, Height = size, Fill = Skin.Of(brush), VerticalAlignment = VerticalAlignment.Center }; }

        /// <summary>The waiting circle: a ring without its upper quarter.</summary>
        public static FrameworkElement Spinner(double size = 20, string ink = null)
        {
            double radius = size / 2 - 1, middle = size / 2, side = radius * Math.Sqrt(.5);
            var figure = new PathFigure { StartPoint = new Point(middle + side, middle - side), IsClosed = false };
            figure.Segments.Add(new ArcSegment(new Point(middle - side, middle - side), new Size(radius, radius), 0, true, SweepDirection.Clockwise, true));
            var arc = new Path { Data = new PathGeometry(new[] { figure }), Width = size, Height = size, StrokeThickness = 2, RenderTransformOrigin = new Point(.5, .5), HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
            if (ink != null) arc.Stroke = Skin.Of(ink);
            else arc.SetBinding(Shape.StrokeProperty, new Binding { RelativeSource = new RelativeSource(RelativeSourceMode.Self), Path = new PropertyPath(TextElement.ForegroundProperty) });
            var turn = new RotateTransform();
            arc.RenderTransform = turn;
            arc.Loaded += (sender, e) => turn.BeginAnimation(RotateTransform.AngleProperty,
                new System.Windows.Media.Animation.DoubleAnimation(0, 360, TimeSpan.FromSeconds(1)) { RepeatBehavior = System.Windows.Media.Animation.RepeatBehavior.Forever });
            arc.Unloaded += (sender, e) => turn.BeginAnimation(RotateTransform.AngleProperty, null);
            return arc;
        }

        // ---- fields ----

        static readonly Dictionary<double, ControlTemplate> FieldShapes = new Dictionary<double, ControlTemplate>();

        /// <summary>A field with corners as round as that. Its text stands 2 further than its padding: WPF keeps the room for the caret.</summary>
        public static ControlTemplate FieldShape(double radius)
        {
            if (FieldShapes.TryGetValue(radius, out var shape)) return shape;
            return FieldShapes[radius] = (ControlTemplate)XamlReader.Parse(
            "<ControlTemplate xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' TargetType='Control'>"
            + "<Border Background='{TemplateBinding Background}' BorderBrush='{TemplateBinding BorderBrush}' BorderThickness='{TemplateBinding BorderThickness}' CornerRadius='" + radius.ToString(CultureInfo.InvariantCulture) + "'>"
            + "<ScrollViewer x:Name='PART_ContentHost' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml' VerticalAlignment='{TemplateBinding VerticalContentAlignment}' Focusable='False'/></Border></ControlTemplate>");
        }

        public static T Field<T>(T field) where T : Control
        {
            field.Template = FieldShape(6);
            field.Background = Skin.Of("Panel");
            field.Foreground = Skin.Of("Ink");
            field.BorderBrush = Skin.Of("Ring");
            field.BorderThickness = new Thickness(1.5);
            field.Padding = new Thickness(10, 0, 10, 0);
            field.MinHeight = Skin.Bar;
            field.FontSize = 17;
            field.VerticalContentAlignment = VerticalAlignment.Center;
            field.GotFocus += (sender, e) => field.BorderBrush = Skin.Of("Green");
            field.LostFocus += (sender, e) => field.BorderBrush = Skin.Of("Ring");
            if (field is TextBoxBase box) { box.CaretBrush = Skin.Of("Ink"); box.SelectionBrush = Skin.Of("Accent"); }
            if (field is PasswordBox password) { password.CaretBrush = Skin.Of("Ink"); password.SelectionBrush = Skin.Of("Accent"); }
            return field;
        }

        /// <summary>The field at the top of a screen: the dish, the table, the words of a comment.</summary>
        public static TextBox Search(string value, Action<string> change)
        {
            var box = Input(value, change);
            box.BorderThickness = Kit.Edge(2);
            box.Padding = new Thickness(12, 0, 12, 0);
            box.FontSize = 15;
            box.BorderBrush = Skin.Of("Green");
            box.LostFocus += (sender, e) => box.BorderBrush = Skin.Of("Green");
            return box;
        }

        public static TextBox Input(string value, Action<string> change)
        {
            var box = Field(new TextBox { Text = value ?? "" });
            box.TextChanged += (sender, e) => change(box.Text);
            return box;
        }

        /// <summary>The field with a grey hint while it is empty.</summary>
        public static Grid Hinted(TextBox box, string hint, string ink = "Hint")
        {
            var text = Text(hint, box.FontSize, ink).With(block => { block.IsHitTestVisible = false; block.Margin = new Thickness(box.BorderThickness.Left + box.Padding.Left + 2, box.AcceptsReturn ? 12 : 0, 12, 0); block.VerticalAlignment = box.AcceptsReturn ? VerticalAlignment.Top : VerticalAlignment.Center; });
            Action show = () => text.Visibility = box.Text.Length == 0 ? Visibility.Visible : Visibility.Collapsed;
            box.TextChanged += (sender, e) => show();
            show();
            var grid = new Grid();
            grid.Children.Add(box);
            grid.Children.Add(text);
            return grid;
        }

        /// <summary>A line «name — value» of a bill or a report.</summary>
        public static Flex Pair(string name, string value, double size = 15, string ink = null, bool bold = false)
        {
            return Row(12, "*", Wrap(name, size, ink ?? "Soft", bold), "Auto", Text(value, size, ink, bold).RightSide());
        }
    }

    /// <summary>
    /// A grid of tiles that never scrolls: it shows as many rows as fit and pages the rest with arrow tiles, as the till
    /// does for orders, categories and dishes (frontend/src/features/waiter/pos/PosParts.tsx).
    /// </summary>
    sealed class PagedGrid : Panel
    {
        readonly IList<Func<double, double, Tile>> cells;
        readonly int maxColumns;
        readonly double minRow;
        readonly bool pairedArrows, free, fit;
        readonly Pager pager;

        /// <summary>Which page the grid is on: the screen keeps it, so a change elsewhere does not turn the page back.</summary>
        public sealed class Pager
        {
            public int Page;
            /// <summary>How much larger than usual the tiles are when they fill the screen: their text grows with them.</summary>
            public double Scale = 1;
            object key;
            public Pager For(object now)
            {
                if (!Equals(key, now)) { key = now; Page = 0; }
                return this;
            }
        }

        /// <param name="cells">Each makes its tile for the width and height it gets.</param>
        /// <param name="fit">When everything fits one page, fewer and larger tiles fill the screen.</param>
        public PagedGrid(IList<Func<double, double, Tile>> cells, int columns, double minRow, Pager pager, bool pairedArrows = false, bool free = false, bool fit = false)
        {
            this.cells = cells;
            this.pager = pager;
            this.minRow = minRow;
            this.pairedArrows = pairedArrows;
            this.free = free;
            this.fit = fit;
            maxColumns = columns;
            ClipToBounds = true;
        }

        protected override Size ArrangeOverride(Size size)
        {
            if (size != drawn) Draw(size);
            foreach (Tile tile in Children) tile.Arrange(places[tile]);
            return size;
        }

        protected override Size MeasureOverride(Size available)
        {
            // It takes the space it is given: the number of rows follows from it.
            // The space given at last may be less than the one offered here (a window on a low screen): the same offer again
            // changes nothing, or the two would redraw each other without end.
            if (available != offered && !double.IsInfinity(available.Height) && !double.IsInfinity(available.Width))
            {
                offered = available;
                if (available != drawn) Draw(available);
            }
            foreach (Tile tile in Children) tile.Measure(places[tile].Size);
            return new Size(0, 0);
        }

        Size drawn, offered;
        readonly Dictionary<Tile, Rect> places = new Dictionary<Tile, Rect>();

        static List<int[]> Pages(int count, int capacity, bool paired)
        {
            var pages = new List<int[]>();
            if (count <= capacity) { pages.Add(new[] { 0, count }); return pages; }
            for (var start = 0; start < count;)
            {
                var up = paired || pages.Count > 0 ? 1 : 0;
                var last = !paired && count - start <= capacity - up;
                var size = Math.Max(1, capacity - up - (last ? 0 : 1));
                pages.Add(new[] { start, Math.Min(count, start + size) });
                start += size;
            }
            return pages;
        }

        void Draw(Size size)
        {
            drawn = size;
            Children.Clear();
            places.Clear();
            if (size.Height < 10 || size.Width < 10) return;
            double gap = free ? Skin.Gap : 2;
            int columns = maxColumns, rows = Math.Max(1, (int)Math.Floor((size.Height + gap) / (minRow + gap)));
            pager.Scale = 1;
            if (fit && cells.Count > 0 && cells.Count <= rows * columns)
            {
                // The largest tile that still looks like a tile; a hall with one table must not turn it into the whole screen.
                double best = 0;
                int mostRows = rows, mostColumns = columns;
                for (var c = Math.Min(3, mostColumns); c <= mostColumns; c++)
                {
                    var r = Math.Max(Math.Min(2, mostRows), (int)Math.Ceiling(cells.Count / (double)c));
                    if (r > mostRows) continue;
                    var side = Math.Min((size.Width - gap * (c - 1)) / c / 1.5, (size.Height - gap * (r - 1)) / r);
                    if (side > best) { best = side; columns = c; rows = r; }
                }
                pager.Scale = Math.Min(2.4, Math.Max(1, best / minRow));
            }
            var pages = Pages(cells.Count, rows * columns, pairedArrows);
            var current = pager.Page = Math.Min(pager.Page, pages.Count - 1);
            double width = (size.Width - gap * (columns - 1)) / columns, height = (size.Height - gap * (rows - 1)) / rows;
            Action<Tile, int> put = (tile, place) =>
            {
                int row = place / columns, column = place % columns;
                tile.MinHeight = 0;
                tile.Corners = free ? new CornerRadius(Skin.Radius) : new CornerRadius(0, 0, row == rows - 1 && column == columns - 1 ? Skin.Radius : 0, row == rows - 1 && column == 0 ? Skin.Radius : 0);
                places[tile] = new Rect(column * (width + gap), row * (height + gap), width, height);
                Children.Add(tile);
                tile.Measure(new Size(width, height));
            };
            for (var index = pages[current][0]; index < pages[current][1]; index++) put(cells[index](width, height), index - pages[current][0]);
            if (pages.Count < 2) return;
            bool up = pairedArrows || current > 0, down = pairedArrows || current < pages.Count - 1;
            Action<int> turn = step => { pager.Page = current + step; Draw(size); };
            if (up) put(new Tile(Kit.Icon("up"), () => turn(-1), Look.Dark).Named(Lang.T("Предыдущая страница")).Off(current == 0), rows * columns - (down ? 2 : 1));
            if (down) put(new Tile(Kit.Icon("down"), () => turn(1)).Named(Lang.T("Следующая страница")).Off(current == pages.Count - 1), rows * columns - 1);
        }
    }
}
