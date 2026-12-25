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
            grid.Children.Add(new Border { CornerRadius = new CornerRadius(size / 9), Background = Skin.Of(on ? "Accent" : "RadioBack"), BorderBrush = Skin.Of(on ? "Accent" : "RadioLine"), BorderThickness = new Thickness(1) });
            if (on) grid.Children.Add(Kit.Icon("check", size * .72, "White", 3));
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
            box.BorderThickness = new Thickness(1);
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
            box.BorderThickness = new Thickness(1);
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
            return new Border { Child = child, Padding = padding, Background = back == null ? Brushes.Transparent : Skin.Of(back), BorderBrush = line == null ? null : Skin.Of(line), BorderThickness = new Thickness(line == null ? 0 : 1), CornerRadius = new CornerRadius(radius) };
        }
    }
}
