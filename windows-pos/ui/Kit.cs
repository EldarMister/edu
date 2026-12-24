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
    enum Look { Plain, Dark, Accent, Green, Red, Save, Dialog, Clear, Toned }

    /// <summary>The one button of the till: a flat tile that changes its shade under the mouse and under a finger.</summary>
    sealed class Tile : ButtonBase
    {
        static readonly ControlTemplate Shape = (ControlTemplate)XamlReader.Parse(
            "<ControlTemplate xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' TargetType='ButtonBase'>"
            + "<Border x:Name='Back' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml' Background='{TemplateBinding Background}' BorderBrush='{TemplateBinding BorderBrush}' BorderThickness='{TemplateBinding BorderThickness}' SnapsToDevicePixels='True'>"
            + "<ContentPresenter Margin='{TemplateBinding Padding}' HorizontalAlignment='{TemplateBinding HorizontalContentAlignment}' VerticalAlignment='{TemplateBinding VerticalContentAlignment}' RecognizesAccessKey='False'/></Border></ControlTemplate>");

        SolidColorBrush rest, hover, press, off, ink, offInk;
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
        void ShowCorners() { if (GetTemplateChild("Back") is Border back) back.CornerRadius = corners; }

        public Tile Dress(Look look)
        {
            offInk = Skin.Of("Off");
            ink = Skin.Of("Ink");
            press = Skin.Of("Press");
            switch (look)
            {
                case Look.Dark: rest = Skin.Of("Dark"); hover = Skin.Of("DarkHover"); break;
                case Look.Accent: rest = hover = Skin.Of("Accent"); press = Skin.Brighter(rest); ink = Skin.Of("White"); off = Skin.Of("AccentOff"); offInk = Skin.Of("AccentOffInk"); break;
                case Look.Green: rest = hover = Skin.Of("Green"); press = Skin.Of("GreenOff"); ink = Skin.Of("White"); off = Skin.Of("GreenOff"); offInk = Skin.Of("GreenOffInk"); break;
                case Look.Red: rest = hover = Skin.Of("Red"); press = Skin.Brighter(rest); ink = Skin.Of("White"); off = Skin.Of("RedDark"); offInk = Skin.Of("Muted"); break;
                case Look.Save: rest = Skin.Of("Tile"); hover = Skin.Of("TileHover"); ink = Skin.Of("Green"); offInk = Skin.Of("SaveOff"); break;
                case Look.Dialog: rest = Skin.Of("DialogTile"); hover = Skin.Of("DialogTileHover"); break;
                case Look.Clear: rest = Brushes.Transparent; hover = Skin.Of("LineHover"); break;
                default: rest = Skin.Of("Tile"); hover = Skin.Of("TileHover"); break;
            }
            Paint();
            return this;
        }

        /// <summary>Filled with the colour of a status or a category: white text in both themes.</summary>
        public Tile Fill(SolidColorBrush colour, SolidColorBrush text = null)
        {
            rest = colour;
            hover = press = Skin.Brighter(colour);
            ink = text ?? Skin.Of("White");
            offInk = ink;
            Paint();
            return this;
        }

        protected override void OnPropertyChanged(DependencyPropertyChangedEventArgs e)
        {
            base.OnPropertyChanged(e);
            if (rest != null && (e.Property == IsMouseOverProperty || e.Property == IsPressedProperty || e.Property == IsEnabledProperty)) Paint();
        }

        void Paint()
        {
            Background = !IsEnabled ? off ?? rest : IsPressed ? press : IsMouseOver ? hover : rest;
            Foreground = IsEnabled ? ink : offInk;
        }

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
            var block = new TextBlock { Text = text, TextTrimming = TextTrimming.CharacterEllipsis, VerticalAlignment = VerticalAlignment.Center };
            if (size > 0) block.FontSize = size;
            if (ink != null) block.Foreground = Skin.Of(ink);
            if (bold) block.FontWeight = FontWeights.SemiBold;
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

        /// <summary>At most this many lines, with «…» at the end of the last one.</summary>
        public static TextBlock Lines(this TextBlock block, int count)
        {
            block.TextWrapping = count > 1 ? TextWrapping.Wrap : TextWrapping.NoWrap;
            if (count < 2) return block;
            RoutedEventHandler limit = (sender, e) =>
            {
                var size = block.FontSize;
                block.LineHeight = Math.Round(size * 1.22);
                block.LineStackingStrategy = LineStackingStrategy.BlockLineHeight;
                block.MaxHeight = block.LineHeight * count;
            };
            block.Loaded += limit;
            return block;
        }

        public static TextBlock Centered(this TextBlock block) { block.TextAlignment = TextAlignment.Center; return block; }
        public static TextBlock RightSide(this TextBlock block) { block.TextAlignment = TextAlignment.Right; block.HorizontalAlignment = HorizontalAlignment.Right; return block; }
        public static TextBlock Ink(this TextBlock block, string ink) { block.Foreground = Skin.Of(ink); return block; }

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

        /// <summary>A length for Row and Column: «2*» — a share, «Auto», or pixels.</summary>
        static GridLength Length(object size)
        {
            if (size is string text) return text == "Auto" ? GridLength.Auto : new GridLength(text == "*" ? 1 : double.Parse(text.TrimEnd('*'), CultureInfo.InvariantCulture), GridUnitType.Star);
            return new GridLength(Convert.ToDouble(size, CultureInfo.InvariantCulture));
        }

        /// <summary>Cells side by side: size, element, size, element… Null elements and their gaps are left out.</summary>
        public static Grid Row(double gap, params object[] cells) { return Cells(gap, cells, true); }

        /// <summary>Cells one under another: size, element…</summary>
        public static Grid Column(double gap, params object[] cells) { return Cells(gap, cells, false); }

        /// <summary>How many pixels of this screen are in one unit: 1.25 at 125 %.</summary>
        public static double Scale = 1;
        /// <summary>In whole pixels: a dozen gaps rounded up would push the last tile of a row over the edge.</summary>
        static double Whole(double size) { return size <= 0 ? size : Math.Max(1, Math.Floor(size * Scale + .01)) / Scale; }

        static Grid Cells(double gap, object[] cells, bool row)
        {
            gap = Whole(gap);
            var grid = new Grid();
            for (int index = 0, place = 0; index < cells.Length; index += 2)
            {
                var element = (FrameworkElement)cells[index + 1];
                if (element == null) continue;
                if (row) grid.ColumnDefinitions.Add(new ColumnDefinition { Width = Length(cells[index]) });
                else grid.RowDefinitions.Add(new RowDefinition { Height = Length(cells[index]) });
                // The gap is a cell of its own: a share of the space is then the same whatever the gaps.
                if (row) Grid.SetColumn(element, place);
                else Grid.SetRow(element, place);
                grid.Children.Add(element);
                place++;
                if (gap <= 0 || !cells.Skip(index + 2).Where((cell, at) => at % 2 == 1).Any(cell => cell != null)) continue;
                if (row) grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(gap) });
                else grid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(gap) });
                place++;
            }
            return grid;
        }

        /// <summary>Tiles side by side with a hairline between them, as one rounded block.</summary>
        public static Grid Joined(params object[] cells)
        {
            var grid = Row(2, cells);
            RoundEnds(grid);
            return grid;
        }

        static void RoundEnds(Grid grid)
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

        /// <summary>A tile that opens a list to choose from: what is chosen now, and an arrow.</summary>
        public static Tile Drop(string text, Action open, Look look = Look.Plain)
        {
            return new Tile(Row(6, "*", Text(text, 15).Lines(2), "Auto", Icon("down", 16)), open, look).Named(text).Left();
        }

        /// <summary>A tile that is only a label.</summary>
        public static Border Label(string text, string back = "Tile", string ink = null) { return Box(Text(text, 15, ink).Centered().With(Medium), back).With(box => box.MinHeight = Skin.Bar); }

        public static void Medium(TextBlock block) { block.FontWeight = FontWeights.Medium; }

        /// <summary>A heading over a list or a grid of tiles.</summary>
        public static Border Head(string text, bool dark = false)
        {
            return Box(Text(text).Centered().With(Medium), dark ? "Dark" : "Tile").With(box => { box.MinHeight = Skin.Bar; box.CornerRadius = new CornerRadius(Skin.Radius, Skin.Radius, 0, 0); });
        }

        public static Border Line(string brush = "Hairline") { return new Border { Height = 1, Background = Skin.Of(brush) }; }

        /// <summary>A yellow line that says what stands in the way, with what to do about it.</summary>
        public static Border Notice(string text, string action = null, Action click = null)
        {
            var link = action == null ? null : Link(action, click, "Ink");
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
            var scroll = new ScrollViewer { Content = content, VerticalScrollBarVisibility = ScrollBarVisibility.Hidden, PanningMode = PanningMode.VerticalOnly, Focusable = false, CanContentScroll = false };
            // The page must not follow the finger past the end of a list: Windows shifts the whole window then.
            scroll.ManipulationBoundaryFeedback += (sender, e) => e.Handled = true;
            return scroll;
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
            { "receipt", "!F0 M6 2h9l4 4v15a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm8 1.5V7h3.5Z" },
            { "trash", "M4.5 6.5h15M9.5 6.5V4.8c0-.4.3-.8.8-.8h3.4c.5 0 .8.4.8.8v1.7M6.5 6.5l.9 12.6c.1.8.7 1.4 1.5 1.4h6.2c.8 0 1.4-.6 1.5-1.4l.9-12.6" },
            { "guest", "M5 8a4 4 0 1 0 8 0a4 4 0 1 0-8 0M2 21a7 7 0 0 1 14 0M19 8v6m-3-3h6" },
            { "pencil", "!m4 16.5 9.8-9.8 3.5 3.5L7.5 20H4Zm11.2-11.2 1.6-1.6a1.5 1.5 0 0 1 2.1 0l1.4 1.4a1.5 1.5 0 0 1 0 2.1l-1.6 1.6Z" },
            { "check", "m5 12.5 4.5 4.5L19 7.5" }, { "clock", "M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 7v5l3.5 2" }, { "gift", "M4 11h16v9H4ZM3 7.5h18V11H3ZM12 7.5V20M12 7.5C9 7.5 7 6.500 7 5s3.500-2 5 2.500C13.500 3 17 3.500 17 5s-2 2.500-5 2.500" },
            { "padlock", "M4 13a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2ZM8 11V7a4 4 0 0 1 8 0v4" },
        };

        /// <summary>A drawing in the colour of the text around it; «!» at the start of its path — filled, not outlined.</summary>
        public static Path Icon(string name, double size = 22, string ink = null)
        {
            var path = Paths[name];
            var filled = path[0] == '!';
            if (!Drawings.TryGetValue(name, out var drawing))
            {
                drawing = Geometry.Parse(filled ? path.Substring(1) : path);
                drawing.Freeze();
                Drawings[name] = drawing;
            }
            var icon = new Path { Data = drawing, Width = 24, Height = 24, LayoutTransform = new ScaleTransform(size / 24, size / 24), VerticalAlignment = VerticalAlignment.Center, HorizontalAlignment = HorizontalAlignment.Center };
            if (!filled)
            {
                icon.StrokeThickness = 2;
                icon.StrokeStartLineCap = icon.StrokeEndLineCap = PenLineCap.Round;
                icon.StrokeLineJoin = PenLineJoin.Round;
            }
            var property = filled ? Shape.FillProperty : Shape.StrokeProperty;
            if (ink != null) icon.SetValue(property, Skin.Of(ink));
            else icon.SetBinding(property, new Binding { RelativeSource = new RelativeSource(RelativeSourceMode.Self), Path = new PropertyPath(TextElement.ForegroundProperty) });
            return icon;
        }

        public static StackPanel IconText(string icon, string text, double size = 20)
        {
            return Side(8, Icon(icon, size), Text(text, 0)).With(panel => panel.HorizontalAlignment = HorizontalAlignment.Center);
        }

        public static Ellipse Dot(string brush, double size = 7) { return new Ellipse { Width = size, Height = size, Fill = Skin.Of(brush), VerticalAlignment = VerticalAlignment.Center }; }

        /// <summary>The waiting circle.</summary>
        public static FrameworkElement Spinner(double size = 22, string ink = null)
        {
            var arc = new Path { Data = Geometry.Parse("M12 3a9 9 0 1 1-9 9"), Width = 24, Height = 24, StrokeThickness = 2.4, StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round, RenderTransformOrigin = new Point(.5, .5) };
            arc.Stroke = Skin.Of(ink ?? "Muted");
            var turn = new RotateTransform();
            arc.RenderTransform = turn;
            arc.Loaded += (sender, e) => turn.BeginAnimation(RotateTransform.AngleProperty,
                new System.Windows.Media.Animation.DoubleAnimation(0, 360, TimeSpan.FromSeconds(.9)) { RepeatBehavior = System.Windows.Media.Animation.RepeatBehavior.Forever });
            arc.Unloaded += (sender, e) => turn.BeginAnimation(RotateTransform.AngleProperty, null);
            return new Viewbox { Child = arc, Width = size, Height = size, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
        }

        // ---- fields ----

        static readonly ControlTemplate FieldShape = (ControlTemplate)XamlReader.Parse(
            "<ControlTemplate xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' TargetType='Control'>"
            + "<Border Background='{TemplateBinding Background}' BorderBrush='{TemplateBinding BorderBrush}' BorderThickness='{TemplateBinding BorderThickness}' CornerRadius='6'>"
            + "<ScrollViewer x:Name='PART_ContentHost' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml' Margin='{TemplateBinding Padding}' VerticalAlignment='{TemplateBinding VerticalContentAlignment}' Focusable='False'/></Border></ControlTemplate>");

        public static T Field<T>(T field) where T : Control
        {
            field.Template = FieldShape;
            field.Background = Skin.Of("Panel");
            field.Foreground = Skin.Of("Ink");
            field.BorderBrush = Skin.Of("Ring");
            field.BorderThickness = new Thickness(1.5);
            field.Padding = new Thickness(12, 0, 12, 0);
            field.MinHeight = Skin.Bar;
            field.FontSize = 17;
            field.VerticalContentAlignment = VerticalAlignment.Center;
            field.GotKeyboardFocus += (sender, e) => field.BorderBrush = Skin.Of("Green");
            field.LostKeyboardFocus += (sender, e) => field.BorderBrush = Skin.Of("Ring");
            if (field is TextBoxBase box) { box.CaretBrush = Skin.Of("Ink"); box.SelectionBrush = Skin.Of("Accent"); }
            if (field is PasswordBox password) { password.CaretBrush = Skin.Of("Ink"); password.SelectionBrush = Skin.Of("Accent"); }
            return field;
        }

        public static TextBox Input(string value, Action<string> change)
        {
            var box = Field(new TextBox { Text = value ?? "" });
            box.TextChanged += (sender, e) => change(box.Text);
            return box;
        }

        /// <summary>The field with a grey hint while it is empty.</summary>
        public static Grid Hinted(TextBox box, string hint)
        {
            var text = Text(hint, box.FontSize, "Muted").With(block => { block.IsHitTestVisible = false; block.Margin = new Thickness(box.Padding.Left * 2 + 3.5, box.AcceptsReturn ? 12 : 0, 12, 0); block.VerticalAlignment = box.AcceptsReturn ? VerticalAlignment.Top : VerticalAlignment.Center; });
            Action show = () => text.Visibility = box.Text.Length == 0 ? Visibility.Visible : Visibility.Collapsed;
            box.TextChanged += (sender, e) => show();
            show();
            var grid = new Grid();
            grid.Children.Add(box);
            grid.Children.Add(text);
            return grid;
        }

        /// <summary>A line «name — value» of a bill or a report.</summary>
        public static Grid Pair(string name, string value, double size = 15, string ink = null, bool bold = false)
        {
            return Row(12, "*", Wrap(name, size, ink ?? "Soft", bold), "Auto", Text(value, size, ink, bold).RightSide());
        }
    }

    /// <summary>
    /// A grid of tiles that never scrolls: it shows as many rows as fit and pages the rest with arrow tiles, as the till
    /// does for orders, categories and dishes (frontend/src/features/waiter/pos/PosParts.tsx).
    /// </summary>
    sealed class PagedGrid : Grid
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
            return base.ArrangeOverride(size);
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
            base.MeasureOverride(available);
            return new Size(0, 0);
        }

        Size drawn, offered;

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
            RowDefinitions.Clear();
            ColumnDefinitions.Clear();
            if (size.Height < 10 || size.Width < 10) return;
            double gap = free ? Skin.Gap : 2;
            int columns = maxColumns, rows = Math.Max(1, (int)Math.Floor((size.Height + gap) / (minRow + gap)));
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
            }
            var pages = Pages(cells.Count, rows * columns, pairedArrows);
            var current = pager.Page = Math.Min(pager.Page, pages.Count - 1);
            // The gap is shared by the neighbours' margins: the outer edges stay even with the rest of the screen.
            double half = gap / 2, width = (size.Width - gap * (columns - 1)) / columns, height = (size.Height - gap * (rows - 1)) / rows;
            // The outer cells carry one margin instead of two: without this their tiles come out larger.
            Func<int, int, double, GridLength> cell = (index, count, side) => new GridLength(side + (index == 0 ? 0 : half) + (index == count - 1 ? 0 : half), GridUnitType.Star);
            for (var column = 0; column < columns; column++) ColumnDefinitions.Add(new ColumnDefinition { Width = cell(column, columns, width) });
            for (var row = 0; row < rows; row++) RowDefinitions.Add(new RowDefinition { Height = cell(row, rows, height) });
            Action<Tile, int> put = (tile, place) =>
            {
                int row = place / columns, column = place % columns;
                tile.MinHeight = 0;
                tile.Margin = new Thickness(column == 0 ? 0 : half, row == 0 ? 0 : half, column == columns - 1 ? 0 : half, row == rows - 1 ? 0 : half);
                tile.Corners = free ? new CornerRadius(Skin.Radius) : new CornerRadius(0, 0, row == rows - 1 && column == columns - 1 ? Skin.Radius : 0, row == rows - 1 && column == 0 ? Skin.Radius : 0);
                SetRow(tile, row);
                SetColumn(tile, column);
                Children.Add(tile);
            };
            for (var index = pages[current][0]; index < pages[current][1]; index++) put(cells[index](width, height), index - pages[current][0]);
            if (pages.Count < 2) return;
            bool up = pairedArrows || current > 0, down = pairedArrows || current < pages.Count - 1;
            Action<int> turn = step => { pager.Page = current + step; Draw(size); };
            if (up) put(new Tile(Kit.Icon("up", 26), () => turn(-1), Look.Dark).Named(Lang.T("Предыдущая страница")).Off(current == 0), rows * columns - (down ? 2 : 1));
            if (down) put(new Tile(Kit.Icon("down", 26), () => turn(1)).Named(Lang.T("Следующая страница")).Off(current == pages.Count - 1), rows * columns - 1);
        }
    }
}
