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
            Digits = { "1234567890", "-/:;()№%&", ".,?!'\"" }, Symbols = { "[]{}#^*+=", "_\\|~<>$@", ".,?!'\"" }, KyrgyzExtra = { "ң", "ө", "ү" };

        readonly Action<string> type;
        readonly Action erase;
        string[] rows;
        string[] letters = Russian;
        /// <summary>0 — small letters, 1 — the next one is a capital, 2 — capitals until the key is touched again.</summary>
        int shift;

        public Keyboard(Action<string> type, Action erase, bool digits = false)
        {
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
            double height = Math.Max(48, Math.Min(76, SystemParameters.PrimaryScreenHeight * .085));
            Func<object, Action, Look, Tile> key = (content, press, look) => new Tile(content, press, look).Size(22).With(tile => { tile.MinHeight = height; tile.Padding = new Thickness(0); tile.ClickMode = ClickMode.Press; });
            Func<string, Tile> letter = value =>
            {
                var text = alphabetic && shift > 0 ? value.ToUpperInvariant() : value;
                return key(text, () => { type(text); if (shift == 1) { shift = 0; Draw(); } }, Look.Plain);
            };
            Func<string, object[]> line = row => row.SelectMany(symbol => new object[] { "*", letter(symbol.ToString()) }).ToArray();
            var first = line(rows[0]);
            if (rows == Russian && Lang.Kyrgyz) first = first.Concat(KyrgyzExtra.SelectMany(symbol => new object[] { "*", letter(symbol) })).ToArray();
            Children.Add(Kit.Row(6, first));
            Children.Add(Kit.Row(6, line(rows[1])).At(ActualWidth > 0 ? ActualWidth * .04 : 40, 6, ActualWidth > 0 ? ActualWidth * .04 : 40, 0));
            var capital = key(Kit.Icon("shift", 20), () => { shift = (shift + 1) % 3; Draw(); }, shift > 0 ? Look.Accent : Look.Plain).Named(Lang.T("Верхний регистр")).Off(!alphabetic);
            if (shift == 2) { capital.BorderBrush = Skin.Of("Ink"); capital.BorderThickness = new Thickness(0, 0, 0, 5); }
            Children.Add(Kit.Row(6, new object[] { "1.6*", capital }.Concat(line(rows[2]))
                .Concat(new object[] { "1.6*", key(Kit.Icon("back", 24), erase, Look.Plain).Named(Lang.T("Стереть символ")) }).ToArray()).At(0, 6, 0, 0));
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
            display = Kit.Text("", 54).RightSide().With(block => block.FontWeight = FontWeights.Light);
            Children.Add(Kit.Box(display, "Display", 18, 0));
            var keys = new[] { "7", "8", "9", "4", "5", "6", "1", "2", "3", "0", decimals ? "," : "C", null };
            var pad = new System.Windows.Controls.Primitives.UniformGrid { Columns = 3, Margin = new Thickness(-1, 2, -1, -1) };
            foreach (var key in keys)
            {
                pad.Children.Add(new Tile(key == null ? (object)Kit.Icon("back", 30) : Kit.Text(key, 40).With(block => block.FontWeight = FontWeights.Light), () => Press(key), Look.Dark)
                    .Named(key ?? Lang.T("Стереть цифру")).Square().At(1).With(tile => { tile.MinHeight = 0; tile.ClickMode = System.Windows.Controls.ClickMode.Press; }));
            }
            SetRow(pad, 1);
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
