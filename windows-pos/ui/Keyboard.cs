using System;
using System.Linq;
using System.Windows;
using System.Windows.Controls;

namespace EduPos.Till
{
    /// <summary>The till's own keyboard: a cash desk with a touch screen often has no other. Russian first.</summary>
    sealed class Keyboard : StackPanel
    {
        static readonly string[] Russian = { "йцукенгшщзхъ", "фывапролджэ", "ячсмитьбю" }, English = { "qwertyuiop", "asdfghjkl", "zxcvbnm" },
            Digits = { "1234567890", "-/:;()№%&", ".,?!'\"" }, Symbols = { "[]{}#^*+=", "_\\|~<>$@", ".,?!'\"" };

        readonly Action<string> type;
        readonly Action erase;
        string[] rows;
        string[] letters = Russian;
        /// <summary>0 — small letters, 1 — the next one is a capital, 2 — capitals until the key is touched again.</summary>
        int shift;

        Flex second;
        /// <summary>The height of the window: the keys give their height back on a low one.</summary>
        readonly Func<double> high;

        void Inset(double width) { second.Margin = new Thickness(width * .04, 6, width * .04, 0); }

        public Keyboard(Action<string> type, Action erase, bool digits = false, Func<double> high = null)
        {
            this.high = high ?? (() => Application.Current.MainWindow == null || Application.Current.MainWindow.ActualHeight <= 0 ? SystemParameters.PrimaryScreenHeight : ((FrameworkElement)Application.Current.MainWindow.Content).ActualHeight);
            SizeChanged += (sender, e) => Inset(e.NewSize.Width);
            this.type = type;
            this.erase = erase;
            rows = digits ? Digits : letters;
            Draw();
        }

        /// <summary>Types into the field that has the focus, or into this one.</summary>
        public static Keyboard For(Func<Control> field, bool digits = false)
        {
            return new Keyboard(text => Put(field(), text), () => Put(field(), null), digits);
        }

        /// <param name="text">null erases one character.</param>
        public static void Put(Control field, string text)
        {
            if (field is TextBox box)
            {
                int start = box.SelectionStart, length = box.SelectionLength;
                if (text == null && length == 0)
                {
                    if (start == 0) return;
                    start--;
                    length = 1;
                }
                if (text != null && box.MaxLength > 0 && box.Text.Length - length + text.Length > box.MaxLength) return;
                box.Text = box.Text.Remove(start, length).Insert(start, text ?? "");
                box.SelectionStart = Math.Min(box.Text.Length, start + (text ?? "").Length);
                box.Focus();
            }
            else if (field is PasswordBox password)
            {
                password.Password = text == null ? password.Password.Length > 0 ? password.Password.Substring(0, password.Password.Length - 1) : "" : password.Password + text;
                password.Focus();
            }
        }

        void Draw()
        {
            Children.Clear();
            var alphabetic = rows == Russian || rows == English;
            double height = Math.Max(48, Math.Min(76, high() * .085));
            Func<object, Action, Look, Tile> key = (content, press, look) => new Tile(content, press, look).Size(22).With(tile => { tile.MinHeight = height; tile.Padding = new Thickness(0); tile.ClickMode = ClickMode.Press; });
            Func<string, Tile> letter = value =>
            {
                var text = alphabetic && shift > 0 ? value.ToUpperInvariant() : value;
                return key(text, () => { type(text); if (shift == 1) { shift = 0; Draw(); } }, Look.Plain);
            };
            Func<string, object[]> line = row => row.SelectMany(symbol => new object[] { "*", letter(symbol.ToString()) }).ToArray();
            var first = line(rows[0]);
            Children.Add(Kit.Row(6, first));
            second = Kit.Row(6, line(rows[1]));
            Inset(ActualWidth);
            Children.Add(second);
            var capital = key(Kit.Icon("shift", 20), () => { shift = (shift + 1) % 3; Draw(); }, shift > 0 ? Look.Accent : Look.Plain).Named(Lang.T("Верхний регистр")).Off(!alphabetic);
            if (shift == 2) capital.Named(Lang.T("Заглавные буквы закреплены")).Ring("Ink", 0).BorderThickness = new Thickness(0, 0, 0, 5);
            Children.Add(Kit.Row(6, new object[] { "1.6*", capital }.Concat(line(rows[2]))
                .Concat(new object[] { "1.6*", key(Kit.Icon("back", 24, null, 0), erase, Look.Plain).Named(Lang.T("Стереть символ")) }).ToArray()).At(0, 6, 0, 0));
            Children.Add(Kit.Row(6,
                "1.6*", key(rows == Digits ? "АБВ" : "123", () => Turn(rows == Digits ? letters : Digits), Look.Plain),
                "*", key(alphabetic ? letters == Russian ? "EN" : "RU" : letters == Russian ? "RU" : "EN", () => { if (alphabetic) letters = letters == Russian ? English : Russian; Turn(letters); }, Look.Plain),
                "*", key("#@!", () => Turn(rows == Symbols ? letters : Symbols), Look.Plain),
                "7*", key(Lang.T("Пробел"), () => type(" "), Look.Plain),
                "*", key(",", () => type(","), Look.Plain),
                "*", key(".", () => type("."), Look.Plain)).At(0, 6, 0, 0));
        }

        void Turn(string[] next) { rows = next; Draw(); }
    }

    /// <summary>A number with large keys under it: portions, weight, a sum.</summary>
    sealed class NumberPad : Grid
    {
        readonly TextBlock display;
        readonly Action<string> change;
        readonly bool decimals;
        readonly int maxLength;
        string value;
        string blank = "0";
        /// <summary>What stands there before anything is typed: «—» where nought is an answer too.</summary>
        public string Blank { set { blank = value; Show(); } }
        // The number shown at first is the current one: the first key replaces it, as on a cash register.
        bool untouched = true;

        public NumberPad(string value, Action<string> change, bool decimals = false, int maxLength = 4)
        {
            this.value = value;
            this.change = change;
            this.decimals = decimals;
            this.maxLength = maxLength;
            RowDefinitions.Add(new RowDefinition { Height = new GridLength(1.2, GridUnitType.Star) });
            RowDefinitions.Add(new RowDefinition { Height = new GridLength(4, GridUnitType.Star) });
            display = Kit.Text("", 54).RightSide();
            RowDefinitions.Insert(1, new RowDefinition { Height = new GridLength(2) });
            Children.Add(Kit.Box(display, "Display", 18, 0));
            var keys = new[] { "7", "8", "9", "4", "5", "6", "1", "2", "3", "0", decimals ? "," : "C", null };
            var pad = new Cells(3, keys.Select((key, index) => (FrameworkElement)new Tile(key == null ? (object)Kit.Icon("back") : Kit.Text(key, 44).With(block => block.FontWeight = FontWeights.Normal), () => Press(key), Look.Dark)
                .Named(key == null ? Lang.T("Стереть цифру") : key == "C" ? Lang.T("Стереть всё") : key == "," ? Lang.T("Запятая") : key)
                .With(tile => { tile.MinHeight = 0; tile.Corners = new CornerRadius(0, 0, index == 11 ? Skin.Radius : 0, index == 9 ? Skin.Radius : 0); tile.ClickMode = ClickMode.Press; }))) { Fills = true };
            SetRow(pad, 2);
            Children.Add(pad);
            Show();
        }

        public void Press(string key)
        {
            var current = untouched && key != null ? "" : value;
            untouched = false;
            if (key == null) value = current.Length > 0 ? current.Substring(0, current.Length - 1) : "";
            else if (key == "C") value = "";
            else
            {
                if (key == "," ? !decimals || current.Contains(",") : current.Replace(",", "").Length >= maxLength || (current.Contains(",") && current.Length - current.IndexOf(',') > 2)) return;
                value = current == "0" && key != "," ? key : (current.Length > 0 ? current : key == "," ? "0" : "") + key;
            }
            Show();
            change(value);
        }

        void Show() { display.Text = value.Length > 0 ? value : blank; }

        /// <summary>The keys of a real keyboard work too. True — it was one of the pad's.</summary>
        public bool Key(System.Windows.Input.Key key)
        {
            if (key >= System.Windows.Input.Key.D0 && key <= System.Windows.Input.Key.D9) Press(((int)key - (int)System.Windows.Input.Key.D0).ToString());
            else if (key >= System.Windows.Input.Key.NumPad0 && key <= System.Windows.Input.Key.NumPad9) Press(((int)key - (int)System.Windows.Input.Key.NumPad0).ToString());
            else if (key == System.Windows.Input.Key.Back) Press(null);
            else if (key == System.Windows.Input.Key.OemComma || key == System.Windows.Input.Key.OemPeriod || key == System.Windows.Input.Key.Decimal) Press(",");
            else return false;
            return true;
        }
    }
}
