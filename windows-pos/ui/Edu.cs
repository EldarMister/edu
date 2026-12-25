using System;
using System.Collections.Generic;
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

        /// <summary>A button at the bottom of a window: btn-lg.</summary>
        public static Tile Btn(string text, Action click, Look look = Look.First, bool bold = false, bool busy = false)
        {
            if (look == Look.Accent) look = Look.First;
            else if (look == Look.Red) look = Look.Harm;
            else if (look == Look.Dialog || look == Look.Plain) look = Look.Second;
            var name = Lang.T(text);
            var tile = new Tile(busy ? Kit.Spinner() : (object)Kit.Text(name, 0).Lines(2).Centered(), click, look).Named(name);
            tile.Padding = new Thickness(20, 0, 20, 0);
            tile.MinHeight = Flat ? Skin.Bar : 48;
            tile.FontSize = Flat ? 16 : 15;
            tile.Corners = new CornerRadius(Flat ? 6 : 12);
            if (bold && !Flat) tile.FontWeight = FontWeights.SemiBold;
            return tile;
        }

        /// <summary>Text of a window: 14 with 20 between the lines.</summary>
        public static TextBlock Small(string text, string ink = "EduSecond", bool bold = false)
        {
            return Kit.Wrap(text, 14, ink).Lead(20 / 14.0).With(block => { if (bold) block.FontWeight = FontWeights.Medium; });
        }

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
        public static Tile Select(Shell shell, IList<string[]> options, string value, Action<string> change, string hint = "Выберите")
        {
            var now = options.FirstOrDefault(option => option[0] == value);
            Tile tile = null;
            tile = new Tile(Kit.Row(8, "*", Kit.Text(now == null ? Lang.T(hint) : now[1], 0, now == null ? "EduLight" : "EduText"), "Auto", Kit.Icon("open", 16, "EduLight")), () =>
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
                close = shell.Float(tile, new Border { Child = Kit.Scroll(list), Background = Skin.Of("EduCard"), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(12), Padding = new Thickness(4) }, 256);
            }, Look.Bare).Left().Named(now == null ? Lang.T(hint) : now[1]);
            tile.Backs("EduCard", "EduCard").Ring("EduBorder", 1);
            tile.MinHeight = 44;
            tile.FontSize = 15;
            tile.Padding = new Thickness(15, 0, 15, 0);
            tile.Corners = new CornerRadius(12);
            tile.FontWeight = FontWeights.Normal;
            return tile;
        }

        /// <summary>The smallest text: 12 with 16 between the lines.</summary>
        public static TextBlock Tiny(string text, string ink = "EduMuted") { return Kit.Wrap(text, 12, ink).Lead(16 / 12.0); }

        /// <summary>One of several answers, with a circle before it.</summary>
        public static Tile Choice(string text, bool on, Action click)
        {
            return new Tile(Kit.Row(10, "Auto", Radio(on), "*", Kit.Text(text, 15).Lead(1.4)), click, Look.Bare).Named(text).Left().Ring(on ? "EduLink" : "EduBorder", 1).With(tile =>
            {
                tile.MinHeight = 0;
                tile.Padding = new Thickness(13, 11, 13, 11);
                tile.Corners = new CornerRadius(12);
                tile.FontWeight = FontWeights.Normal;
                tile.Fill(on ? Skin.Of("EduTint") : Brushes.Transparent, Skin.Of(on ? "EduText" : "EduSecond"), false);
            });
        }

        /// <summary>The circle of a choice, as a browser draws it.</summary>
        public static Grid Radio(bool on, double size = 13)
        {
            var grid = new Grid { Width = size, Height = size, VerticalAlignment = VerticalAlignment.Center };
            grid.Children.Add(new Ellipse { Stroke = Skin.Of(on ? "EduPrimary" : "RadioLine"), StrokeThickness = on ? 2 : 1, Fill = Skin.Of("RadioBack") });
            if (on) grid.Children.Add(new Ellipse { Width = size * .54, Height = size * .54, Fill = Skin.Of("EduPrimary") });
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

        /// <summary>A field with a soft blue ring around it while someone types there.</summary>
        static readonly ControlTemplate Shape = (ControlTemplate)System.Windows.Markup.XamlReader.Parse(
            "<ControlTemplate xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' TargetType='Control'><Grid xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml'>"
            + "<Border x:Name='Halo' Margin='-2' CornerRadius='14' BorderThickness='2' Visibility='Hidden' IsHitTestVisible='False'><Border.BorderBrush><SolidColorBrush Color='#8AB6FF' Opacity='.15'/></Border.BorderBrush></Border>"
            + "<Border Background='{TemplateBinding Background}' BorderBrush='{TemplateBinding BorderBrush}' BorderThickness='{TemplateBinding BorderThickness}' CornerRadius='12'>"
            + "<ScrollViewer x:Name='PART_ContentHost' VerticalAlignment='{TemplateBinding VerticalContentAlignment}' Focusable='False'/></Border></Grid>"
            + "<ControlTemplate.Triggers><Trigger Property='IsKeyboardFocused' Value='True'><Setter TargetName='Halo' Property='Visibility' Value='Visible'/></Trigger></ControlTemplate.Triggers></ControlTemplate>");

        /// <summary>A field of the entry page, for letters or for the password.</summary>
        public static T Page<T>(T box) where T : Control
        {
            Kit.Field(box);
            box.Template = Shape;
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
            box.Template = flat ? Kit.FieldShape(6) : Shape;
            box.Background = Skin.Of("EduCard");
            box.Foreground = Skin.Of("EduText");
            box.BorderThickness = Kit.Edge(1);
            box.Padding = new Thickness(12, 0, 12, 0);
            box.MinHeight = flat ? 48 : 44;
            box.FontSize = flat ? 16 : 15;
            Lines(box);
            return box;
        }

        /// <summary>The line around a field: blue while someone types there.</summary>
        public static void Lines(Control box, string rest = "EduBorder", string typed = "EduLink")
        {
            box.BorderBrush = Skin.Of(rest);
            box.GotKeyboardFocus += (sender, e) => box.BorderBrush = Skin.Of(typed);
            box.LostKeyboardFocus += (sender, e) => box.BorderBrush = Skin.Of(rest);
        }

        public static Grid Hinted(TextBox box, string hint) { return Kit.Hinted(box, hint, "EduLight"); }

        /// <summary>A block with a thin line around it.</summary>
        public static Border Card(UIElement child, Thickness padding, string back = null, string line = "EduBorder", double radius = 12)
        {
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
