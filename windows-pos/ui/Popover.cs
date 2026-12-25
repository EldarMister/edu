using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Effects;
using System.Windows.Shapes;

namespace EduPos.Till
{
    /// <summary>A panel with a point at the button that opened it: its heading, a list, «Сбросить» (frontend/src/features/admin/components/ColumnPopover.tsx).</summary>
    sealed class Popover
    {
        const double Wide = 270, Space = 10;
        readonly Shell shell;
        readonly Func<FrameworkElement> list;
        readonly Func<Action> reset;
        readonly Border card;
        readonly string title;
        ScrollViewer scroll;
        readonly Action close;

        /// <param name="start">Under the left edge of the button, not the right one.</param>
        /// <param name="reset">What «Сбросить» does; null — there is nothing to reset now.</param>
        public Popover(Shell shell, FrameworkElement anchor, string title, bool start, Func<FrameworkElement> list, Func<Action> reset, Action gone)
        {
            this.shell = shell;
            this.title = title;
            this.list = list;
            this.reset = reset;
            Rect at = shell.Of(anchor);
            double width = Math.Min(Wide, shell.Area.Width - 2 * Space), left = Math.Max(Space, Math.Min(start ? at.Left : at.Right - width, shell.Area.Width - width - Space));
            double below = shell.Area.Height - at.Bottom - 2 * Space, above = at.Top - 2 * Space;
            var up = below < 320 && above > below;
            card = new Border { Background = Skin.Of("EduCard"), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(10), Padding = new Thickness(12, 0, 12, 0) };
            card.Width = width;
            card.MaxHeight = Math.Max(0, up ? above : below);
            card.HorizontalAlignment = HorizontalAlignment.Left;
            card.VerticalAlignment = up ? VerticalAlignment.Bottom : VerticalAlignment.Top;
            card.Margin = new Thickness(left, up ? 0 : at.Bottom + Space, 0, up ? shell.Area.Height - at.Top + Space : 0);
            TextBlock.SetFontSize(card, 15);
            TextBlock.SetForeground(card, Skin.Of("EduText"));

            // The point: a square turned on its corner, half of it over the edge.
            double half = 5 * Math.Sqrt(2), line = Kit.Edge(1).Top;
            var middle = new Point(left + Math.Min(width - 16, Math.Max(16, at.Left + at.Width / 2 - left)) + line, up ? at.Top - Space + 1 - line : at.Bottom + Space - 1 + line);
            Func<double, double, Point> corner = (x, y) => new Point(middle.X + x, middle.Y + (up ? -y : y));
            var body = new Polygon { Points = new PointCollection { corner(-half, 0), corner(0, -half), corner(half, 0), corner(0, half) }, Fill = Skin.Of("EduCard"), IsHitTestVisible = false };
            var edge = new Polyline { Points = new PointCollection { corner(-half + line / 2, 0), corner(0, -half + line / 2), corner(half - line / 2, 0) }, Stroke = Skin.Of("EduBorder"), StrokeThickness = line, IsHitTestVisible = false };
            var layer = new Grid();
            layer.Children.Add(Kit.Shadow(card));
            layer.Children.Add(card);
            layer.Children.Add(body);
            layer.Children.Add(edge);
            Draw();
            close = shell.Lay(layer, anchor, gone);
        }

        public void Close() { close(); }

        public void Draw()
        {
            var offset = scroll == null ? 0 : scroll.VerticalOffset;
            scroll = Kit.Scroll(new Border { Padding = new Thickness(0, 5, 0, 5), Child = list() });
            if (offset > 0) scroll.Loaded += (sender, e) => ((ScrollViewer)sender).ScrollToVerticalOffset(offset);
            var head = new Border { Child = Edu.Word(Lang.T(title), 15, 21, "EduText", 600), Padding = new Thickness(1, 13, 1, 12), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 0, 0, 1) };
            var act = reset();
            var foot = act == null ? null : new Border
            {
                Padding = new Thickness(0, 7, 0, 7), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 1, 0, 0),
                Child = new Tile(Kit.Side(7, Kit.Icon("reset", 17, null, 1.8), Edu.Word(Lang.T("Сбросить"), 14, 19.6, null, 600)), act, Look.Bare).Named(Lang.T("Сбросить")).Inks("EduLink").Backs(null, "EduFaint9")
                    .With(tile => { tile.MinHeight = 36; tile.Padding = new Thickness(10, 0, 10, 0); tile.Corners = new CornerRadius(6); tile.HorizontalAlignment = HorizontalAlignment.Center; }),
            };
            card.Child = Kit.Column(0, "Auto", head, "*", scroll, "Auto", foot);
        }

        /// <summary>«Все …» first, then the values; any number of them may be ticked, and ticking every one is the same as none.</summary>
        public static StackPanel Choices(string label, string all, IList<string[]> options, IList<string> chosen, Action<List<string>> change)
        {
            Func<string, bool, Action, UIElement> option = (text, on, click) => new Tile(Kit.Row(8, "*", Edu.Words(text, 14, 19.6, on ? "EduLink" : "EduText", on ? 600 : 400).With(word => word.VerticalAlignment = VerticalAlignment.Center), "Auto", on ? Kit.Icon("chosen", 16, "EduLink", 1.8) : null), click, Look.Bare)
                .Left().Named(text).Backs(null, "EduFaint7").With(tile => { tile.MinHeight = 36; tile.Padding = new Thickness(8, 6, 8, 6); tile.Corners = new CornerRadius(6); });
            Action<string> toggle = value =>
            {
                var next = options.Select(known => known[0]).Where(known => known == value ? !chosen.Contains(known) : chosen.Contains(known)).ToList();
                change(next.Count == options.Count ? new List<string>() : next);
            };
            return Kit.Stack(0, new[] { label == null ? null : Edu.Word(Lang.T(label), 12, 16.8, "EduMuted", 600).At(1, 8, 1, 4), option(Lang.T(all), chosen.Count == 0, () => { if (chosen.Count > 0) change(new List<string>()); }) }
                .Concat(options.Select(known => option(known[1], chosen.Contains(known[0]), () => toggle(known[0])))));
        }
    }

    /// <summary>
    /// The days a list is about: one of the usual periods, or two days of the calendar
    /// (frontend/src/features/admin/pages/warehouse: warehouse-period.ts, ReportPeriodFilter.tsx).
    /// </summary>
    sealed class Period
    {
        static readonly CultureInfo Russian = CultureInfo.GetCultureInfo("ru-RU");
        static readonly string[][] Usual = { new[] { "today", "Сегодня" }, new[] { "yesterday", "Вчера" }, new[] { "week", "Последние 7 дней" }, new[] { "month", "Последние 30 дней" }, new[] { "currentMonth", "" }, new[] { "lastMonth", "" }, new[] { "all", "За всё время" } };

        public string Kind = "all";
        DateTime from, to;

        /// <summary>The day of the cafe, whatever the clock of the computer is set to.</summary>
        public static DateTime Today { get { return DateTime.UtcNow.AddHours(6).Date; } }

        public DateTime? First
        {
            get
            {
                var month = new DateTime(Today.Year, Today.Month, 1);
                switch (Kind)
                {
                    case "all": return null;
                    case "custom": return from;
                    case "yesterday": return Today.AddDays(-1);
                    case "week": return Today.AddDays(-6);
                    case "month": return Today.AddDays(-29);
                    case "currentMonth": return month;
                    case "lastMonth": return month.AddMonths(-1);
                    default: return Today;
                }
            }
        }

        public DateTime? Last { get { return Kind == "all" ? (DateTime?)null : Kind == "custom" ? to : Kind == "yesterday" ? Today.AddDays(-1) : Kind == "lastMonth" ? new DateTime(Today.Year, Today.Month, 1).AddDays(-1) : Today; } }

        public void Between(DateTime first, DateTime last) { Kind = "custom"; from = first < last ? first : last; to = first < last ? last : first; }

        /// <summary>«25 декабря», «1 декабря — 25 декабря», with the years when they are not this one.</summary>
        public string Caption
        {
            get
            {
                if (First == null) return "За всё время";
                DateTime first = First.Value, last = Last.Value;
                Func<DateTime, bool, string> say = (day, year) => day.ToString(year ? "d MMMM yyyy 'г.'" : "d MMMM", Russian);
                var end = say(last, first.Year != last.Year || last.Year != Today.Year);
                return first == last ? end : say(first, first.Year != last.Year) + " — " + end;
            }
        }

        static string Low(DateTime day) { return day.ToString("MMMM", Russian).ToLower(Russian); }
        static string MonthName(DateTime day) { var name = day.ToString("MMMM", Russian); return char.ToUpper(name[0], Russian) + name.Substring(1); }

        /// <summary>A small arrow down, as the edges of an empty box draw it.</summary>
        internal static Grid Caret(double size = 4) { return new Grid { Width = size * 2, Height = size * 2, Children = { new Polygon { Points = new PointCollection { new Point(0, 2), new Point(size * 2, 2), new Point(size, size + 2) } } .With(mark => mark.SetBinding(Shape.FillProperty, new System.Windows.Data.Binding { RelativeSource = new System.Windows.Data.RelativeSource(System.Windows.Data.RelativeSourceMode.Self), Path = new PropertyPath(System.Windows.Documents.TextElement.ForegroundProperty) })) } }; }

        /// <summary>The button that names the period.</summary>
        public Tile Button(double side, int weight, Action<Tile> open, double line = 19.6)
        {
            Tile tile = null;
            tile = new Tile(Kit.Side(8, Edu.Word(Caption, 14, line, null, weight), Caret()), () => open(tile), Look.Bare).Named(Lang.T("Период") + ": " + Caption).Backs("EduCard", "EduRaised").Ring("EduBorder", Kit.Edge(1).Top);
            foreach (FrameworkElement part in ((StackPanel)tile.Content).Children) part.VerticalAlignment = VerticalAlignment.Center;
            tile.MinHeight = 0;
            tile.Height = 36;
            tile.Padding = new Thickness(side + .8, 0, side + .8, 0);
            tile.Corners = new CornerRadius(8);
            return tile;
        }

        /// <summary>The calendar with the usual periods beside it.</summary>
        /// <param name="days30">With «Последние 30 дней» among them.</param>
        public void Open(Shell shell, FrameworkElement anchor, bool days30, Action changed, Action gone) { new Chooser(this, shell, anchor, days30, changed, gone); }

        sealed class Chooser
        {
            static readonly string[] Weekdays = { "пн", "вт", "ср", "чт", "пт", "сб", "вс" };

            readonly Period period;
            readonly Shell shell;
            readonly Action changed, close;
            readonly Border calendar = new Border();
            readonly List<KeyValuePair<DateTime, Border>> days = new List<KeyValuePair<DateTime, Border>>();
            readonly Dictionary<DateTime, string> shown = new Dictionary<DateTime, string>();
            readonly List<Tile> usual = new List<Tile>();
            readonly List<string> kinds;
            readonly Border pill = new Border { CornerRadius = new CornerRadius(6), Background = Skin.Of("EduSelected"), HorizontalAlignment = HorizontalAlignment.Stretch, VerticalAlignment = VerticalAlignment.Top, Visibility = Visibility.Hidden };
            readonly Grid column = new Grid();
            DateTime month;
            DateTime? start, hover, pressed;
            bool hadStart, moved;
            TextBlock hint;
            FrameworkElement grid;

            public Chooser(Period period, Shell shell, FrameworkElement anchor, bool days30, Action changed, Action gone)
            {
                this.period = period;
                this.shell = shell;
                this.changed = changed;
                var end = period.Last != null && period.Last <= Today ? period.Last.Value : Today;
                month = new DateTime(end.Year, end.Month, 1);
                var rows = Usual.Where(known => days30 || known[0] != "month").ToList();
                kinds = rows.Select(known => known[0]).ToList();
                foreach (var known in rows)
                {
                    var kind = known[0];
                    var text = kind == "currentMonth" ? MonthName(Today) : kind == "lastMonth" ? MonthName(new DateTime(Today.Year, Today.Month, 1).AddMonths(-1)) : known[1];
                    usual.Add(new Tile(Edu.Words(text, 14, 19.6, null), () => Take(kind), Look.Bare).Left().Named(text).With(tile => { tile.MinHeight = 34; tile.Padding = new Thickness(8, 6, 8, 6); tile.Corners = new CornerRadius(6); }));
                }
                column.Children.Add(pill);
                column.Children.Add(Kit.Stack(4, usual));
                var side = new Border { Child = column, BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(1, 0, 0, 0), Padding = new Thickness(10, 0, 0, 0) };
                var card = new Border { Background = Skin.Of("EduCard"), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(8), Padding = new Thickness(12), Child = Kit.Row(12, "*", calendar, 144, side) };
                TextBlock.SetFontSize(card, 14);
                TextBlock.SetForeground(card, Skin.Of("EduText"));
                Fill();
                Marks();

                var at = shell.Of(anchor);
                card.Width = Math.Min(480, shell.Area.Width - 16);
                card.MaxHeight = shell.Area.Height - 16;
                card.Measure(new Size(card.Width, double.PositiveInfinity));
                var high = Math.Min(card.DesiredSize.Height, card.MaxHeight);
                var top = at.Bottom + 6 + high <= shell.Area.Height - 8 ? at.Bottom + 6 : Math.Max(8, at.Top - high - 6);
                card.HorizontalAlignment = HorizontalAlignment.Left;
                card.VerticalAlignment = VerticalAlignment.Top;
                card.Margin = new Thickness(Math.Max(8, Math.Min(at.Left, shell.Area.Width - card.Width - 8)), top, 0, 0);
                var under = new Border { Background = Skin.Of("EduCard"), CornerRadius = card.CornerRadius, Width = card.Width - 2, Margin = new Thickness(card.Margin.Left + 1, top + 1, 0, 0), HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Top, IsHitTestVisible = false, Effect = new DropShadowEffect { Color = Color.FromRgb(15, 23, 42), Opacity = .14, BlurRadius = 28, ShadowDepth = 8, Direction = 270 } };
                card.SizeChanged += (sender, e) => under.Height = Math.Max(0, card.ActualHeight - 2);
                var layer = new Grid { Children = { under, card } };
                var small = new ScaleTransform();
                var down = new TranslateTransform();
                card.RenderTransform = new TransformGroup { Children = { small, down } };
                var way = new KeySpline(.2, .8, .3, 1);
                small.BeginAnimation(ScaleTransform.ScaleXProperty, Move(160, way, 0, .98, 1, 1));
                small.BeginAnimation(ScaleTransform.ScaleYProperty, Move(160, way, 0, .98, 1, 1));
                down.BeginAnimation(TranslateTransform.YProperty, Move(160, way, 0, -4, 1, 0));
                layer.BeginAnimation(UIElement.OpacityProperty, Move(160, way, 0, 0, 1, 1));
                card.Loaded += (sender, e) => Slide(null);
                close = shell.Lay(layer, anchor, gone);
            }

            static DoubleAnimationUsingKeyFrames Move(double milliseconds, KeySpline way, params double[] frames)
            {
                var move = new DoubleAnimationUsingKeyFrames { Duration = TimeSpan.FromMilliseconds(milliseconds) };
                for (var i = 0; i < frames.Length; i += 2) move.KeyFrames.Add(new SplineDoubleKeyFrame(frames[i + 1], KeyTime.FromPercent(frames[i]), way));
                return move;
            }

            // ---- the usual periods ----

            async void Take(string kind)
            {
                var from = kinds.IndexOf(start == null ? period.Kind : "");
                start = hover = null;
                period.Kind = kind;
                Marks();
                Slide(from < 0 ? (int?)null : from);
                Paint();
                changed();
                // Long enough to see the mark arrive before the panel closes.
                await System.Threading.Tasks.Task.Delay(260);
                close();
            }

            void Marks()
            {
                for (var i = 0; i < usual.Count; i++)
                {
                    var on = start == null && kinds[i] == period.Kind;
                    usual[i].Inks(on ? "EduLink" : "EduText").Backs(null, on ? null : "EduRaised");
                }
                if (start != null || !kinds.Contains(period.Kind)) pill.Visibility = Visibility.Hidden;
            }

            /// <summary>The mark under the chosen one springs there from another.</summary>
            void Slide(int? from)
            {
                var index = kinds.IndexOf(period.Kind);
                if (start != null || index < 0) return;
                var to = usual[index];
                var place = to.TranslatePoint(new Point(), column).Y;
                pill.Height = to.ActualHeight;
                pill.Visibility = Visibility.Visible;
                var move = new TranslateTransform(0, place);
                pill.RenderTransform = move;
                if (from == null) return;
                var way = usual[from.Value].TranslatePoint(new Point(), column).Y - place;
                var frames = new DoubleAnimationUsingKeyFrames();
                double quick = Math.Sqrt(330), damp = 27 / 2.0, wave = Math.Sqrt(quick * quick - damp * damp);
                for (var step = 0; step <= 40; step++)
                {
                    var time = step / 60.0;
                    frames.KeyFrames.Add(new LinearDoubleKeyFrame(step == 40 ? place : place + way * Math.Exp(-damp * time) * (Math.Cos(wave * time) + damp / wave * Math.Sin(wave * time)), KeyTime.FromTimeSpan(TimeSpan.FromSeconds(time))));
                }
                move.BeginAnimation(TranslateTransform.YProperty, frames);
            }

            // ---- the calendar ----

            Tile Arrow(string text, string name, int step, bool off)
            {
                return new Tile(Edu.Word(text, 22, 32), () => { month = month.AddMonths(step); Fill(); }, Look.Bare).Named(name).Backs(null, "EduRaised").Fades(.36).Off(off).With(tile => { tile.MinHeight = 0; tile.Width = tile.Height = 32; tile.Padding = new Thickness(0); tile.Corners = new CornerRadius(4); });
            }

            /// <summary>The list of a browser: the word and a small arrow at the edge.</summary>
            Tile Pick(string now, string name, IEnumerable<KeyValuePair<string, Action>> options)
            {
                Tile tile = null;
                var arrow = new Polyline { Points = new PointCollection { new Point(0, 0), new Point(4, 4), new Point(8, 0) }, Stroke = Skin.Of("EduText"), StrokeThickness = 1.6, VerticalAlignment = VerticalAlignment.Center };
                tile = new Tile(Kit.Row(4, "*", Edu.Word(now, 14, 18.4, "EduText", 600), "Auto", arrow), () =>
                {
                    Action shut = null;
                    var list = Kit.Stack(0, options.Select(option => (UIElement)new Tile(Edu.Word(option.Key, 14, 19.6, null, option.Key == now ? 600 : 400), () => { shut(); option.Value(); }, Look.Bare).Left().Named(option.Key).Off(option.Value == null).Inks(option.Key == now ? "EduLink" : "EduText")
                        .Backs(option.Key == now ? "EduTint" : null, option.Key == now ? "EduTint" : "EduBack").With(row => { row.MinHeight = 0; row.Padding = new Thickness(10, 5, 10, 5); row.Corners = new CornerRadius(6); })));
                    shut = shell.Float(tile, new Border { Child = Kit.Scroll(list), Background = Skin.Of("EduCard"), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(8), Padding = new Thickness(4) }, 256, 0, 4, true);
                }, Look.Bare).Left().Named(name).Backs("EduCard", "EduCard").With(row => { row.MinHeight = 0; row.Height = 22.4; row.Padding = new Thickness(6, 0, 4.7, 0); row.Corners = new CornerRadius(4); });
                return tile;
            }

            void Fill()
            {
                var now = new DateTime(Today.Year, Today.Month, 1);
                var months = Enumerable.Range(0, 12).Select(index => new DateTime(month.Year, index + 1, 1));
                var years = Enumerable.Range(0, Today.Year - Math.Min(2012, month.Year) + 1).Select(back => Today.Year - back).Reverse();
                var top = Kit.Row(4, 32, Arrow("‹", "Предыдущий месяц", -1, false), "*", Pick(Low(month), "Месяц", months.Select(day => new KeyValuePair<string, Action>(Low(day), day > now ? (Action)null : () => { month = day; Fill(); }))),
                    60, Pick(month.Year.ToString(), "Год", years.Select(year => new KeyValuePair<string, Action>(year.ToString(), () => { month = new DateTime(year, month.Month, 1); if (month > now) month = now; Fill(); }))), 32, Arrow("›", "Следующий месяц", 1, month >= now));
                foreach (UIElement part in top.Children) ((FrameworkElement)part).VerticalAlignment = VerticalAlignment.Center;
                top.Height = 36;

                days.Clear();
                shown.Clear();
                var before = ((int)month.DayOfWeek + 6) % 7;
                var cells = Weekdays.Select(name => (FrameworkElement)Edu.Word(name, 12, 16.8, "EduMuted").Centered().At(0, 4, 0, 4)).Concat(Enumerable.Range(0, 42).Select(index =>
                {
                    var day = month.AddDays(index - before);
                    if (day.Month != month.Month) return (FrameworkElement)new Border { Height = 8 };
                    var cell = new Border { Height = 34, Background = Brushes.Transparent, Cursor = day > Today ? null : Cursors.Hand, Opacity = day > Today ? .36 : 1 };
                    System.Windows.Automation.AutomationProperties.SetName(cell, day.ToString("d MMMM yyyy 'г.'", Russian));
                    days.Add(new KeyValuePair<DateTime, Border>(day, cell));
                    return cell;
                })).ToList();
                grid = new Border { Background = Brushes.Transparent, Child = new Cells(7, cells, 1) };
                grid.MouseLeftButtonDown += (sender, e) => { Press(At(e.GetPosition(grid))); e.Handled = true; };
                grid.MouseMove += (sender, e) => Over(At(e.GetPosition(grid)));
                grid.MouseLeftButtonUp += (sender, e) => Release(At(e.GetPosition(grid)));
                grid.MouseLeave += (sender, e) => { if (pressed == null && hover != null) { hover = null; Paint(); } };
                hint = Edu.Word("", 12, 16.8, "EduMuted").At(0, 8, 0, 0);
                calendar.Child = Kit.Stack(0, top.At(0, 0, 0, 5), grid, hint);
                Paint();
            }

            DateTime? At(Point point)
            {
                foreach (var known in days)
                {
                    var corner = known.Value.TranslatePoint(new Point(), grid);
                    if (new Rect(corner, known.Value.RenderSize).Contains(point)) return known.Key > Today ? (DateTime?)null : known.Key;
                }
                return null;
            }

            void Press(DateTime? day)
            {
                if (day == null) return;
                grid.CaptureMouse();
                pressed = day;
                hadStart = start != null;
                moved = false;
                if (hadStart) hover = day;
                else { start = day; hover = null; }
                Marks();
                Paint();
            }

            void Over(DateTime? day)
            {
                if (day == null || (pressed == null && start == null) || hover == day) return;
                if (pressed != null && day != pressed) moved = true;
                hover = day;
                Paint();
            }

            /// <summary>The second touch ends the period; a drag ends it on the day it has reached. One touch only marks the beginning.</summary>
            void Release(DateTime? day)
            {
                if (pressed == null) return;
                var from = hadStart ? start.Value : pressed.Value;
                grid.ReleaseMouseCapture();
                pressed = null;
                var last = day ?? (moved ? hover : null);
                if (last == null || !(hadStart || moved || last != from)) return;
                period.Between(from, last.Value);
                changed();
                close();
            }

            void Paint()
            {
                hint.Text = start != null ? "Выберите конец периода" : "Выберите начало и конец или протяните по датам";
                var first = start == null ? period.First : hover != null && hover < start ? hover : start;
                var last = start == null ? period.Last : hover != null && hover > start ? hover : start;
                foreach (var known in days)
                {
                    var day = known.Key;
                    var look = day == first || day == last ? "edge" : first != null && last != null && day > first && day < last ? "in" : "";
                    if (shown.TryGetValue(day, out var old) && old == look) continue;
                    shown[day] = look;
                    var face = new Grid { RenderTransformOrigin = new Point(.5, .5) };
                    if (look == "edge") face.Children.Add(new Border { CornerRadius = new CornerRadius(7), Background = Skin.Of("EduPrimary"), Effect = new DropShadowEffect { Color = Skin.Of("EduPrimary").Color, Opacity = .35, BlurRadius = 8, ShadowDepth = 2, Direction = 270 } });
                    var under = new Border { CornerRadius = new CornerRadius(look == "" ? 4 : 0), Background = look == "in" ? Skin.Of("EduPrimary86") : Brushes.Transparent };
                    if (look != "edge") face.Children.Add(under);
                    if (look == "" && day <= Today) { face.MouseEnter += (sender, e) => under.Background = Skin.Of("EduRaised"); face.MouseLeave += (sender, e) => under.Background = Brushes.Transparent; }
                    face.Children.Add(Edu.Word(day.Day.ToString(), 14, 19.6, look == "" ? "EduText" : "White", day == Today ? 600 : 500).Figures().Centered().With(text => text.VerticalAlignment = VerticalAlignment.Center));
                    known.Value.Child = face;
                    Panel.SetZIndex(known.Value, look == "edge" ? 1 : 0);
                    if (look == "" || !known.Value.IsLoaded) continue;
                    var size = new ScaleTransform();
                    face.RenderTransform = size;
                    foreach (var side in new[] { ScaleTransform.ScaleXProperty, ScaleTransform.ScaleYProperty })
                        size.BeginAnimation(side, look == "edge" ? Move(320, new KeySpline(.3, 1.5, .5, 1), 0, .72, .6, 1.1, 1, 1) : Move(220, new KeySpline(.2, .8, .3, 1), 0, .9, 1, 1));
                }
            }
        }
    }
}
