using System;
using System.Linq;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Shapes;

namespace EduPos.Till
{
    /// <summary>
    /// A day or a time typed part by part, as the date and time fields of a browser: a digit goes to the marked part,
    /// arrows change it and move along, the icon opens a month or the hours.
    /// </summary>
    sealed class StampField : Grid
    {
        readonly Shell shell;
        readonly bool clock;
        readonly Action change;
        readonly int?[] parts;
        readonly TextBlock[] words;
        readonly Border frame, halo;
        readonly DayField days;
        int at = -1;
        string typed = "";

        public StampField(Shell shell, string name, DateTime value, bool clock, Action change)
        {
            this.shell = shell;
            this.clock = clock;
            this.change = change;
            parts = new int?[clock ? 2 : 3];
            words = new TextBlock[parts.Length];
            var line = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            for (var i = 0; i < parts.Length; i++)
            {
                var part = i;
                if (i > 0) line.Children.Add(Edu.Word(clock ? ":" : ".", 16, 22.4));
                words[i] = Edu.Word("", 16, 22.4).With(word => { word.Padding = new Thickness(1, 0, 1, 0); word.MouseLeftButtonDown += (sender, e) => { Mark(part); e.Handled = true; }; });
                line.Children.Add(words[i]);
            }
            var icon = new Tile(new Path { Data = Geometry.Parse(clock ? "F1M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zM12.5 7H11v6l5.25 3.15.750-1.23-4.5-2.67z"
                    : "M20 3h-1V1h-2v2H7V1H5v2H4c-1.1 0-2 .9-2 2v16c0 1.1.900 2 2 2h16c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM20 21H4V8h16v13z"), Fill = Skin.Of("EduText"), Width = 24, Height = 24, LayoutTransform = new ScaleTransform(16 / 24.0, 16 / 24.0) },
                Open, Look.Bare).Named(Lang.T(clock ? "Выбрать время" : "Выбрать дату")).With(tile => { tile.MinHeight = 0; tile.Width = tile.Height = 20; tile.Padding = new Thickness(0); });
            halo = new Border { BorderThickness = new Thickness(2), CornerRadius = new CornerRadius(14), BorderBrush = Skin.Of("EduGlow"), Margin = new Thickness(-2), Visibility = Visibility.Hidden };
            frame = new Border { Child = Kit.Row(0, "*", line, "Auto", icon), Height = 52, Padding = new Thickness(14, 0, 14, 1.6), Background = Skin.Of("EduCard"), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(12) };
            Children.Add(halo);
            Children.Add(frame);
            Focusable = true;
            FocusVisualStyle = null;
            AutomationProperties.SetName(this, name);
            frame.MouseLeftButtonDown += (sender, e) => { Mark(at < 0 ? 0 : at); e.Handled = true; };
            GotKeyboardFocus += (sender, e) => { if (at < 0) at = 0; Paint(); };
            LostKeyboardFocus += (sender, e) => { at = -1; typed = ""; Paint(); };
            if (!clock) days = new DayField(shell, value, day => { if (day == null) Empty(); else Put(day.Value); change(); });
            Put(value);
        }

        void Empty() { for (var i = 0; i < parts.Length; i++) parts[i] = null; Paint(); }

        public void Put(DateTime value)
        {
            parts[0] = clock ? value.Hour : value.Day;
            parts[1] = clock ? value.Minute : value.Month;
            if (!clock) parts[2] = value.Year;
            Paint();
        }

        /// <summary>null — not all of it is there, or there is no such day.</summary>
        public DateTime? Value
        {
            get
            {
                if (parts.Any(part => part == null)) return null;
                if (clock) return DateTime.MinValue.AddHours(parts[0].Value).AddMinutes(parts[1].Value);
                int day = parts[0].Value, month = parts[1].Value, year = parts[2].Value;
                return month < 1 || month > 12 || year < 1 || year > 9999 || day < 1 || day > DateTime.DaysInMonth(year, month) ? (DateTime?)null : new DateTime(year, month, day);
            }
        }

        void Paint()
        {
            var empty = clock ? new[] { "--", "--" } : new[] { "дд", "мм", "гггг" };
            for (var i = 0; i < parts.Length; i++)
            {
                words[i].Text = parts[i] == null ? empty[i] : parts[i].Value.ToString(i == 2 ? "0000" : "00");
                var on = IsKeyboardFocused && i == at;
                words[i].Background = on ? SystemColors.HighlightBrush : null;
                words[i].Foreground = on ? SystemColors.HighlightTextBrush : Skin.Of("EduText");
            }
            frame.BorderBrush = Skin.Of(IsKeyboardFocused ? "EduLink" : "EduBorder");
            halo.Visibility = IsKeyboardFocused ? Visibility.Visible : Visibility.Hidden;
        }

        void Mark(int part)
        {
            at = part;
            typed = "";
            Focus();
            Paint();
        }

        int Least(int part) { return clock ? 0 : 1; }
        int Most(int part) { return clock ? part == 0 ? 23 : 59 : part == 0 ? 31 : part == 1 ? 12 : 9999; }

        void Set(int? value)
        {
            var part = at;
            parts[at] = value;
            Paint();
            change();
            // The window has drawn itself anew: the same part stays marked.
            if (at != part) Mark(part);
        }

        protected override void OnPreviewKeyDown(KeyEventArgs e)
        {
            if (at < 0) return;
            var key = e.Key;
            var now = parts[at];
            if (key == Key.Left || key == Key.Right || key == Key.Tab)
            {
                var next = at + (key == Key.Left || (key == Key.Tab && (System.Windows.Input.Keyboard.Modifiers & ModifierKeys.Shift) != 0) ? -1 : 1);
                if (next < 0 || next >= parts.Length) { if (key != Key.Tab) e.Handled = true; return; }
                Mark(next);
            }
            else if (key == Key.Up || key == Key.Down)
            {
                int least = Least(at), most = Most(at), start = clock ? key == Key.Up ? least : most : at == 2 ? DateTime.Today.Year : key == Key.Up ? least : most;
                typed = "";
                Set(now == null ? start : key == Key.Up ? now == most ? least : now + 1 : now == least ? most : now - 1);
            }
            else if (key == Key.Back || key == Key.Delete) { typed = ""; Set(null); }
            else return;
            e.Handled = true;
        }

        protected override void OnTextInput(TextCompositionEventArgs e)
        {
            if (at < 0 || e.Text.Length != 1 || e.Text[0] < '0' || e.Text[0] > '9') return;
            e.Handled = true;
            typed += e.Text;
            int value = int.Parse(typed), most = Most(at), long_ = at == 2 ? 4 : 2;
            if (value > most) { typed = e.Text; value = int.Parse(typed); }
            Set(value < Least(at) && typed.Length >= long_ ? Least(at) : value);
            // No other digit fits there: the next part is waiting.
            if (typed.Length < long_ && value * 10 <= most) return;
            typed = "";
            if (at < parts.Length - 1) Mark(at + 1);
        }

        void Open()
        {
            if (!clock) { days.Open(this, Value); return; }
            Border list = null;
            Action draw = null;
            var scrolls = new ScrollViewer[2];
            draw = () =>
            {
                Func<int, FrameworkElement> column = part =>
                {
                    var rows = Kit.Stack(2, Enumerable.Range(0, Most(part) + 1).Select(value => (UIElement)new Tile(Edu.Word(value.ToString("00"), 14, 20, null).Figures(), () => { parts[part] = value; Paint(); change(); draw(); }, Look.Bare).Named(value.ToString("00"))
                        .Inks(parts[part] == value ? "White" : "EduText").Backs(parts[part] == value ? "EduPrimary" : null, parts[part] == value ? "EduPrimary" : "EduSelected").With(tile => { tile.MinHeight = 0; tile.Width = 52; tile.Height = 36; tile.Padding = new Thickness(0); tile.Corners = new CornerRadius(8); })));
                    var kept = scrolls[part] == null ? Math.Max(0, (parts[part] ?? 0) * 38 - 95) : scrolls[part].VerticalOffset;
                    var scroll = Kit.Scroll(rows);
                    scroll.Height = 226;
                    scroll.Loaded += (sender, e) => scroll.ScrollToVerticalOffset(kept);
                    return scrolls[part] = scroll;
                };
                list.Child = Kit.Row(4, "Auto", column(0), "Auto", column(1));
            };
            list = new Border { Background = Skin.Of("EduCard"), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(12), Padding = new Thickness(5) };
            draw();
            shell.Float(this, list, double.PositiveInfinity, 119.6, 6);
        }
    }
}
