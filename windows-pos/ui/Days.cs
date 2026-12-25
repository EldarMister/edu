using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Effects;

namespace EduPos.Till
{
    /// <summary>A field for a day: typed as 25.12.2026 or taken from a month that opens under it (frontend/src/components/DatePicker.tsx).</summary>
    sealed class DayField : StackPanel
    {
        const string Look = "dd.MM.yyyy";
        static readonly string[] Months = { "январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь" };
        static readonly string[] Weekdays = { "пн", "вт", "ср", "чт", "пт", "сб", "вс" };

        readonly Shell shell;
        readonly Action<DateTime?> change;
        readonly DateTime? min, max;
        readonly bool required;
        readonly TextBox box;
        readonly Border frame;
        readonly TextBlock problem = Kit.Wrap("", 12, "EduDanger").Lead(1.5);
        Border calendar;
        DateTime month;
        bool touched, putting;

        public DateTime? Value { get; private set; }
        /// <summary>What is typed is a day that may be taken.</summary>
        public bool Valid { get { return Wrong() == null; } }

        public DayField(Shell shell, DateTime? value, Action<DateTime?> change, bool required = false, DateTime? min = null, DateTime? max = null, double width = 160, double height = 44)
        {
            this.shell = shell;
            this.change = change;
            this.required = required;
            this.min = min;
            this.max = max;
            Value = value;
            Width = width;
            HorizontalAlignment = HorizontalAlignment.Left;
            box = new TextBox { Text = Shown(value), Background = Brushes.Transparent, BorderThickness = new Thickness(0), Padding = new Thickness(0), Foreground = Skin.Of("EduText"), CaretBrush = Skin.Of("EduText"), SelectionBrush = Skin.Of("Accent"), FontSize = height > 44 ? 16 : 15, VerticalContentAlignment = VerticalAlignment.Center };
            var hinted = Kit.Hinted(box, Lang.T("ДД.ММ.ГГГГ"), "EduLight");
            hinted.Margin = new Thickness(12, 0, 0, 0);
            var icon = new Tile(Kit.Icon("calendar", 17, "DayIcon", 1.8), () => { if (calendar == null) Open(); }, Till.Look.Bare).Named(Lang.T("Выбрать дату")).With(tile => { tile.Width = 37; tile.MinHeight = 0; tile.Padding = new Thickness(0); });
            frame = new Border { Child = Kit.Row(0, "*", hinted, "Auto", icon), Height = height, Background = Skin.Of("EduCard"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(height > 44 ? 6 : 12) };
            box.GotFocus += (sender, e) => Paint();
            box.LostFocus += (sender, e) => { touched = true; Paint(); };
            box.PreviewMouseLeftButtonUp += (sender, e) => { if (calendar == null) Open(); };
            box.TextChanged += (sender, e) => Typed();
            Children.Add(frame);
            problem.Margin = new Thickness(0, 4, 0, 0);
            Children.Add(problem);
            Paint();
        }

        static string Shown(DateTime? value) { return value == null ? "" : value.Value.ToString(Look, CultureInfo.InvariantCulture); }

        string Wrong()
        {
            var text = box.Text;
            if (text == "") return required ? Lang.T("Укажите дату") : null;
            if (!DateTime.TryParseExact(text, Look, CultureInfo.InvariantCulture, DateTimeStyles.None, out var day)) return Lang.T("Введите дату в формате ДД.ММ.ГГГГ");
            return min != null && day < min ? Lang.T("Дата не раньше") + " " + Shown(min) : max != null && day > max ? Lang.T("Дата не позже") + " " + Shown(max) : null;
        }

        void Typed()
        {
            if (putting) return;
            if (box.Text == "") Take(null);
            else if (Valid)
            {
                var day = DateTime.ParseExact(box.Text, Look, CultureInfo.InvariantCulture);
                month = new DateTime(day.Year, day.Month, 1);
                Take(day);
                if (calendar != null) Fill();
            }
            else change(Value);
            Paint();
        }

        void Take(DateTime? day)
        {
            Value = day;
            touched = false;
            change(day);
        }

        void Paint()
        {
            var wrong = touched || box.Text.Length >= 10 ? Wrong() : null;
            problem.Text = wrong ?? "";
            problem.Visibility = wrong == null ? Visibility.Collapsed : Visibility.Visible;
            frame.BorderBrush = Skin.Of(wrong != null ? "DayWrong" : box.IsFocused || calendar != null ? "EduLink" : "EduBorder");
        }

        /// <summary>The month alone, under another field.</summary>
        public void Open(FrameworkElement under, DateTime? value)
        {
            Value = value;
            if (calendar == null) Open(under);
        }

        void Open() { if (IsEnabled) Open(frame); }

        void Open(FrameworkElement under)
        {
            var day = Value ?? min ?? max ?? DateTime.Today;
            month = new DateTime(day.Year, day.Month, 1);
            calendar = new Border { Background = Skin.Of("EduCard"), BorderBrush = Skin.Of("DayBorder"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(13), Padding = new Thickness(16, 15, 16, 11) };
            Fill();
            Action close = null;
            close = shell.Float(under, calendar, double.PositiveInfinity, 316, 7);
            calendar.Unloaded += (sender, e) => { calendar = null; Paint(); };
            shut = close;
            Paint();
        }

        Action shut;

        bool Allowed(DateTime day) { return (min == null || day >= min) && (max == null || day <= max); }

        void Choose(DateTime? day)
        {
            putting = true;
            box.Text = Shown(day);
            putting = false;
            shut();
            Take(day);
            Paint();
        }

        void Fill()
        {
            Func<string, string, int, Tile> arrow = (icon, name, step) => new Tile(Kit.Icon(icon, 17, null, 2), () => { month = month.AddMonths(step); Fill(); }, Till.Look.Bare).Named(Lang.T(name)).Inks("DayNav").Backs(null, "DayNavHover")
                .With(tile => { tile.MinHeight = 0; tile.Width = tile.Height = 28; tile.Padding = new Thickness(0); tile.Corners = new CornerRadius(7); });
            Func<string, DateTime?, Tile> word = (text, day) => new Tile(Edu.Word(Lang.T(text), 13, 18.2, null, 600), () => Choose(day), Till.Look.Bare).Named(Lang.T(text)).Inks("EduLink").With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(2, 5, 2, 5); });
            var before = ((int)month.DayOfWeek + 6) % 7;
            var count = (before + DateTime.DaysInMonth(month.Year, month.Month) + 6) / 7 * 7;
            var cells = Weekdays.Select(name => (FrameworkElement)new Border { Height = 27, Child = Edu.Word(Lang.T(name), 11, 15.4, "DayName").Centered() }).Concat(Enumerable.Range(0, count).Select(index =>
            {
                var day = month.AddDays(index - before);
                bool chosen = Value == day, able = Allowed(day);
                var face = new Grid();
                // The shade of the chosen day lies under it: over the digits it would blur them.
                if (chosen) face.Children.Add(new Border { Background = Skin.Of("EduPrimary"), CornerRadius = new CornerRadius(7), Effect = new DropShadowEffect { BlurRadius = 8, ShadowDepth = 3, Direction = 270, Opacity = .2, Color = Skin.Of("EduPrimary").Color } });
                face.Children.Add(Edu.Word(day.Day.ToString(), 14, 19.6, null).Centered().With(text => text.VerticalAlignment = VerticalAlignment.Center));
                var tile = new Tile(face, () => Choose(day), Till.Look.Bare).Named(Shown(day)).Off(!able).Inks(chosen ? "White" : !able ? "DayOff" : day.Month != month.Month ? "DayOther" : "DayText").Fades(1);
                if (!chosen && able) tile.Backs(null, "EduSelected");
                if (!chosen && able && day == DateTime.Today) tile.Ring("DayToday", 1);
                tile.MinHeight = 0;
                tile.Height = 34;
                tile.Padding = new Thickness(0);
                tile.HorizontalContentAlignment = HorizontalAlignment.Stretch;
                tile.VerticalContentAlignment = VerticalAlignment.Stretch;
                tile.Corners = new CornerRadius(7);
                return (FrameworkElement)tile;
            }));
            var foot = new Border { BorderBrush = Skin.Of("DayLine"), BorderThickness = Kit.Edge(0, 1, 0, 0), Padding = new Thickness(0, 8, 0, 0), Child = Kit.Row(0, "Auto", word("Очистить", null), "*", null, "*", new Border(), "Auto", word("Сегодня", DateTime.Today).Off(!Allowed(DateTime.Today))) };
            calendar.Child = Kit.Stack(0, Kit.Row(0, "*", Edu.Word(Lang.T(Months[month.Month - 1]) + " " + month.Year + " г.", 14, 19.6, "DayTitle", 600), "Auto", Kit.Row(3, "Auto", arrow("before", "Предыдущий месяц", -1), "Auto", arrow("after", "Следующий месяц", 1))),
                new Cells(7, cells, 2).At(0, 14, 0, 10), foot);
        }
    }
}
