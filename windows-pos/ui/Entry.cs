using System;
using System.Diagnostics;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Shapes;

namespace EduPos.Till
{
    /// <summary>The name of the product, drawn from the same outlines as on the web (frontend/public/brand).</summary>
    static class Brand
    {
        // The «e» stands on a field of 213 × 220, «dupos» — on the field of the whole word, 1288 × 338, at 223 from its left edge.
        const string E = "M90.5 217.471 C25.4 205.394 -13.681 142.252 5.723 80.5 C24.78 19.849 91.716 -13.565 151.5 7.729 C172.319 15.144 190.99 31.942 201.265 52.5 C207.737 65.45 212.986 86.5 212.996 99.552 L213 104.604 L201.25 107.275 C194.787 108.744 172.85 113.807 152.5 118.527 C132.15 123.246 104.77 129.526 91.656 132.481 C78.541 135.437 67.553 138.114 67.238 138.429 C65.004 140.662 78.693 154.999 87.516 159.666 C112.916 173.103 146.448 166.659 168.276 144.147 L175.478 136.721 L178.564 138.61 C180.262 139.65 188.254 144.497 196.325 149.382 C204.396 154.268 211 158.794 211 159.441 C211 161.283 204.571 171.498 199.031 178.462 C184.567 196.639 163.928 209.807 140.894 215.555 C127.592 218.874 103.088 219.806 90.5 217.471 Z M80.333 94.59 C90.875 92.164 106.925 88.513 116 86.475 C137.69 81.606 151.033 78.3 151.702 77.631 C152.776 76.557 146.927 68.106 142.266 63.996 C120.063 44.422 83.746 51.203 67.54 77.948 C62.922 85.57 58.483 99 60.583 99 C60.903 99 69.79 97.015 80.333 94.59 Z";
        const string Dupos = "M454.665 259.75 C454.3 217.262 454.001 157.188 454.001 126.25 L454 70 L482 70 L510 70 L510 78 C510 82.4 510.271 86 510.603 86 C510.935 86 513.343 84.088 515.955 81.75 C522.59 75.811 532.101 70.418 541.5 67.265 C552.736 63.496 579.038 63.234 591.289 66.768 C665.708 88.238 688.398 189.055 631.514 245.5 C601.634 275.15 553.795 280.789 521.346 258.488 L513.5 253.095 L513.239 295.048 L512.978 337 L484.154 337 L455.329 337 L454.665 259.75 Z M571.875 215.116 C612.157 202.579 617.544 143.031 580.233 122.723 C543.684 102.831 501.318 136.949 510.102 179.201 C515.809 206.651 544.841 223.53 571.875 215.116 Z M769.5 275.3 C714.202 270.277 673.091 225.903 673.016 171.157 C672.917 100.056 740.487 47.35 809.207 64.925 C846.01 74.338 873.858 102.138 884.233 139.825 C887.362 151.191 887.403 179.803 884.308 192 C871.028 244.323 821.787 280.05 769.5 275.3 Z M786 218.971 C826.197 212.703 843.949 160.76 815.575 132.435 C792.174 109.075 753.336 113.868 736.238 142.226 C713.006 180.76 742.209 225.8 786 218.971 Z M963 275.397 C940.842 272.726 926.229 268.187 911.09 259.272 C903.315 254.694 900.554 252.595 892.732 245.321 L887.965 240.887 L902.154 219.947 L916.343 199.008 L919.421 201.518 C925.154 206.192 936.472 213.704 942 216.503 C970.844 231.11 1005 227.878 1005 210.542 C1005 201.27 999.05 197.933 971.71 191.875 C944.126 185.762 930.103 180.457 918.249 171.648 C891.838 152.022 891.023 110.589 916.554 85.5 C947.53 55.062 1012.21 53.327 1051.947 81.869 C1055.492 84.416 1058.777 86.765 1059.246 87.09 C1059.716 87.414 1056.411 93.489 1051.903 100.59 C1047.395 107.69 1041.274 117.432 1038.3 122.237 L1032.895 130.975 L1025.697 126.103 C1010.225 115.63 998.335 111.634 982.5 111.586 C962.988 111.528 951.234 121.994 959.62 131.96 C963.275 136.304 966.009 137.236 990.706 142.555 C1025.462 150.04 1037.975 155.157 1049.418 166.562 C1074.97 192.031 1066.223 242.149 1032.79 261.833 C1015.413 272.064 984.764 278.021 963 275.397 Z M88.472 273.044 C53.798 269.093 23.36 245.35 10.214 212 C-13.263 152.443 19.019 83.997 78.711 66.767 C91.024 63.213 115.206 63.546 127 67.432 C137.939 71.037 143.264 73.766 151.46 79.97 C155.115 82.736 158.307 85 158.553 85 C158.799 85 159 66.1 159 43 L159 1 L188 1 L217 1 L217 134 L217 267 L188.5 267 L160 267 L160 257.978 L160 248.956 L153.308 254.476 C135.964 268.782 111.8 275.702 88.472 273.044 Z M125 215.086 C158.772 201.642 169.225 158.175 144.774 132.858 C114.961 101.989 64.775 119.899 57.957 163.839 C54.396 186.793 69.395 210.118 91.892 216.609 C99.15 218.704 118.103 217.832 125 215.086 Z M321.431 273 C267.015 267.345 235.771 228.904 238.529 171 C238.726 166.875 238.912 142.238 238.943 116.25 L239 69 L268 69 L297 69 L297.015 125.75 C297.027 172.857 297.286 183.59 298.541 188.913 C301.431 201.172 307.421 209.028 318.214 214.715 C325.458 218.531 344.502 218.835 352.259 215.258 C362.443 210.562 370.363 200.171 372.884 188.201 C373.63 184.658 374 164.03 374 125.951 L374 69 L403.5 69 L433 69 L432.983 125.75 C432.959 203.046 431.597 212.531 417.311 234.863 C399.81 262.222 362.092 277.225 321.431 273 Z";

        public const double Width = 1288, Height = 338, Top = 58, Left = 223;
        public static readonly Geometry Mark = Outline(E), Rest = Outline(Dupos);
        public static readonly SolidColorBrush Blue = Colour("#198CFE");

        static Geometry Outline(string path) { var geometry = Geometry.Parse("F0 " + path); geometry.Freeze(); return geometry; }
        public static SolidColorBrush Colour(string value) { var brush = new SolidColorBrush((Color)ColorConverter.ConvertFromString(value)); brush.Freeze(); return brush; }

        static Path Draw(Geometry outline, Brush ink, double unit, double left, double top) { return new Path { Data = outline, Fill = ink, RenderTransform = new MatrixTransform(unit, 0, 0, unit, left * unit, top * unit) }; }

        /// <summary>The whole word, that high.</summary>
        public static Canvas Word(double height)
        {
            var unit = height / Height;
            var canvas = new Canvas { Width = Width * unit, Height = height, HorizontalAlignment = HorizontalAlignment.Center };
            canvas.Children.Add(Draw(Mark, Blue, unit, 0, Top));
            canvas.Children.Add(Draw(Rest, Colour(Skin.Light ? "#101114" : "#F6F7FB"), unit, Left, 0));
            return canvas;
        }

        /// <summary>The «e» in the middle of a square with this side.</summary>
        public static Canvas Sign(double side)
        {
            var unit = side / 220;
            var canvas = new Canvas { Width = side, Height = side, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
            canvas.Children.Add(Draw(Mark, Blue, unit, 3.5, 0));
            return canvas;
        }

        /// <summary>Letters set a little apart: the browser's letter-spacing.</summary>
        public static StackPanel Apart(string text, double size, Brush ink, double step)
        {
            return Kit.Side(0, text.Select(letter => (UIElement)Kit.Text(letter == ' ' ? "\u00A0" : letter.ToString(), size).With(block => { block.Foreground = ink; block.Margin = new Thickness(0, 0, size * step, 0); })).ToArray());
        }
    }

    /// <summary>
    /// The first two seconds of the program (frontend/src/features/splash/edu-splash.js): the blue «e» appears, moves to its place
    /// in the word, «dupos» opens from left to right, then the two lines below. Always dark, whatever the theme.
    /// </summary>
    sealed class Splash : Canvas
    {
        const double Whole = 2000, Step = 50, Most = 4000;
        // The bounds of the «e», and where the «d» begins on the field of the word.
        const double MarkX = .74, MarkY = 1.29, MarkWidth = 212.26, MarkHeight = 217.48, RestLeft = 225.51;

        readonly Action gone;
        readonly Path mark = new Path { Data = Brand.Mark, Fill = Brand.Blue }, rest = new Path { Data = Brand.Rest, Fill = Brand.Colour("#F6F7FB") };
        readonly MatrixTransform markAt = new MatrixTransform(), restAt = new MatrixTransform();
        readonly RectangleGeometry open = new RectangleGeometry();
        readonly Stopwatch watch = new Stopwatch();
        StackPanel caption, footer;
        double time, before, captionSize, footerSize;
        bool over;

        public Splash(Action gone)
        {
            this.gone = gone;
            Background = Brand.Colour("#090A0C");
            ClipToBounds = true;
            mark.RenderTransform = markAt;
            rest.RenderTransform = restAt;
            rest.Clip = open;
            Children.Add(rest);
            Children.Add(mark);
            System.Windows.Automation.AutomationProperties.SetName(this, "edupos");
            Loaded += (sender, e) => CompositionTarget.Rendering += Tick;
            Unloaded += (sender, e) => CompositionTarget.Rendering -= Tick;
            SizeChanged += (sender, e) => Draw();
        }

        void Tick(object sender, EventArgs e)
        {
            if (over) return;
            if (!watch.IsRunning) watch.Start();
            // One slow frame moves the picture by 50 ms at most: while the till is loading, the «e» must not jump into the word.
            var now = watch.Elapsed.TotalMilliseconds;
            time = Math.Min(Whole, time + Math.Min(Step, now - before));
            before = now;
            if (time < Whole && now < Most) { Draw(); return; }
            over = true;
            gone();
        }

        static double Part(double at, double from, double to) { return Math.Max(0, Math.Min(1, (at - from) / (to - from))); }
        static double Smooth(double x) { return x * x * (3 - 2 * x); }
        static double Mix(double from, double to, double x) { return from + (to - from) * x; }

        void Draw()
        {
            double width = ActualWidth, height = ActualHeight;
            if (width <= 0 || height <= 0) return;
            var still = !SystemParameters.ClientAreaAnimation;
            var at = still ? Whole : time;
            double across = Math.Min(Math.Min(width, .75 * height), 560), word = .67 * across, unit = word / Brand.Width, middle = .46 * height;
            double left = (width - word) / 2, top = middle - Brand.Height * unit / 2;
            var x = Part(at, 300, 800);
            var move = x < .5 ? 4 * x * x * x : 1 - Math.Pow(-2 * x + 2, 3) / 2;
            var size = Mix(.235 * across, MarkWidth * unit, move) / MarkWidth;
            double centerX = Mix(width / 2, left + (MarkX + MarkWidth / 2) * unit, move), centerY = Mix(middle + .065 * across, top + (Brand.Top + MarkY + MarkHeight / 2) * unit, move);
            markAt.Matrix = new Matrix(size, 0, 0, size, centerX - (MarkX + MarkWidth / 2) * size, centerY - (MarkY + MarkHeight / 2) * size);
            mark.Opacity = Part(at, 0, 125);
            restAt.Matrix = new Matrix(unit, 0, 0, unit, left + Brand.Left * unit, top);
            open.Rect = new Rect(0, 0, Math.Max(0, Mix(RestLeft, Brand.Width, Smooth(Part(at, 690, 1190))) - Brand.Left), Brand.Height);

            Line(ref caption, ref captionSize, "Касса и учёт", Math.Max(12, .044 * across), "#BCC2D0");
            Line(ref footer, ref footerSize, "Сделано в Кыргызстане", Math.Max(10, .032 * across), "#949BAB");
            var shown = 1 - Math.Pow(1 - Part(at, 1190, 1460), 3);
            Place(caption, width, middle + .156 * across + .02 * across * (1 - shown), shown);
            Place(footer, width, Math.Min(.946 * height, height - 18), Smooth(Part(at, 1390, 1640)));
        }

        void Line(ref StackPanel line, ref double drawn, string text, double size, string ink)
        {
            if (line != null && drawn == size) return;
            if (line != null) Children.Remove(line);
            drawn = size;
            line = Brand.Apart(text, size, Brand.Colour(ink), .01);
            System.Windows.Documents.TextElement.SetFontFamily(line, new FontFamily("Segoe UI"));
            Children.Add(line);
        }

        static void Place(FrameworkElement line, double width, double middle, double opacity)
        {
            line.Measure(new Size(double.PositiveInfinity, double.PositiveInfinity));
            SetLeft(line, (width - line.DesiredSize.Width) / 2);
            SetTop(line, middle - line.DesiredSize.Height / 2);
            line.Opacity = opacity;
        }
    }

    /// <summary>
    /// «Смена не начата» (frontend/src/features/waiter/ShiftRequiredScreen.tsx): the «e» with waves going out from it; a ring that
    /// fills while the shift starts; a tick, and the till opens. One and the same through all the drawings of the screen: its
    /// movements must not begin anew.
    /// </summary>
    sealed class ShiftGate : Border
    {
        const int LeastLoading = 1450, HoldDone = 680, FadeOut = 260;
        static readonly Color Blue = Color.FromRgb(0, 91, 255);

        readonly Func<Task<bool>> start;
        readonly Action changed;
        readonly Grid stage = new Grid { Width = 280, Height = 280 }, waves = new Grid(), ring = new Grid { Width = 188, Height = 188, Opacity = 0 };
        readonly Path arc;
        readonly Border sign;
        readonly TextBlock title = Kit.Text("", 22, "EduText", true).Centered(), subtitle = Kit.Wrap("", 15, "EduMuted").Lead(1.6).Centered();
        readonly Border foot = new Border { MinHeight = 72, MaxWidth = 384, Padding = new Thickness(16, 0, 16, 24) };
        int phase;
        string request;

        /// <summary>The shift is being started: the gate stays until its last movement ends.</summary>
        public bool Busy { get; private set; }

        public ShiftGate(Func<Task<bool>> start, Action changed)
        {
            this.start = start;
            this.changed = changed;
            Background = Skin.Of("EduCard");
            CornerRadius = new CornerRadius(Skin.Radius);

            var wave = Glow(140, 6, new[] { 0.0, 0 }, new[] { .62, 0 }, new[] { .8, .14 }, new[] { .93, .05 }, new[] { 1.0, 0 });
            waves.Children.Add(Wave(wave, 0));
            waves.Children.Add(Wave(wave, 1600));
            var glow = Disc(Glow(100.8, 16, new[] { 0, .18 }, new[] { .58, .08 }, new[] { 1.0, 0 }), 100.8 + 48);
            Animate(glow, ScaleOf(glow), 3000, true, new KeySpline(.42, 0, .58, 1), new[] { 0, .88 }, new[] { .5, 1.08 }, new[] { 1, .88 });
            Animate(glow, null, 3000, true, new KeySpline(.42, 0, .58, 1), new[] { 0, .65 }, new[] { .5, 1 }, new[] { 1, .65 });
            waves.Children.Add(glow);

            ring.Children.Add(new Ellipse { Stroke = new SolidColorBrush(Color.FromArgb(31, Blue.R, Blue.G, Blue.B)), StrokeThickness = 4 });
            var round = new PathFigure { StartPoint = new Point(94, 2), IsClosed = false };
            round.Segments.Add(new ArcSegment(new Point(94, 186), new Size(92, 92), 0, false, SweepDirection.Clockwise, true));
            round.Segments.Add(new ArcSegment(new Point(94, 2), new Size(92, 92), 0, false, SweepDirection.Clockwise, true));
            var around = 2 * Math.PI * 92 / 4;
            arc = new Path { Data = new PathGeometry(new[] { round }), Stroke = new SolidColorBrush(Blue), StrokeThickness = 4, StrokeDashCap = PenLineCap.Round, StrokeDashArray = new DoubleCollection { around, around * 2 }, StrokeDashOffset = around, Visibility = Visibility.Hidden };
            ring.Children.Add(arc);

            var white = Skin.Of("EduCard").Color;
            sign = new Border { Width = 172, Height = 172, CornerRadius = new CornerRadius(86), Background = new SolidColorBrush(Color.FromArgb(140, white.R, white.G, white.B)), Child = Brand.Sign(54) };
            var pop = new KeySpline(.16, 1, .3, 1);
            Animate(sign, ScaleOf(sign), 280, false, pop, new[] { 0, .94 }, new[] { 1.0, 1 });
            Animate(sign, null, 280, false, pop, new[] { 0.0, 0 }, new[] { 1.0, 1 });
            stage.Children.Add(waves);
            stage.Children.Add(ring);
            stage.Children.Add(sign);

            var middle = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(32, 0, 32, 0) };
            middle.Children.Add(stage);
            title.Margin = new Thickness(0, 32, 0, 0);
            middle.Children.Add(title);
            subtitle.Margin = new Thickness(0, 8, 0, 0);
            middle.Children.Add(subtitle);
            Child = Kit.Column(0, "*", middle, "Auto", foot);
            Show();
        }

        /// <summary>What has become of the request to start the shift, where a senior confirms it.</summary>
        public ShiftGate Set(string request)
        {
            if (this.request != request) { this.request = request; Show(); }
            return this;
        }

        void Show()
        {
            var waiting = phase == 0 && request == "pending";
            title.Text = Lang.T(waiting ? "Ожидается подтверждение" : phase == 0 ? "Смена не начата" : phase == 1 ? "Проверяем данные…" : "Смена начата");
            subtitle.Text = Lang.T(waiting ? "Запрос отправлен ответственному за смены." : phase == 1 ? "Это займёт несколько секунд" : phase == 2 ? "" : request == "rejected" ? "Запрос отклонён. Можно отправить его снова." : "Начните смену, чтобы принимать заказы.");
            subtitle.Visibility = subtitle.Text == "" ? Visibility.Collapsed : Visibility.Visible;
            foot.Child = phase == 0 && !waiting ? Edu.Btn("Начать смену", Start, Look.First, true).With(button => button.VerticalAlignment = VerticalAlignment.Top) : null;
            waves.Visibility = sign.Visibility = phase == 2 ? Visibility.Collapsed : Visibility.Visible;
            ring.BeginAnimation(OpacityProperty, new DoubleAnimation(phase == 1 ? 1 : 0, TimeSpan.FromMilliseconds(200)));
        }

        async void Start()
        {
            if (phase != 0) return;
            Busy = true;
            phase = 1;
            Show();
            arc.Visibility = Visibility.Visible;
            var fill = new DoubleAnimationUsingKeyFrames { Duration = TimeSpan.FromMilliseconds(980) };
            fill.KeyFrames.Add(new DiscreteDoubleKeyFrame(2 * Math.PI * 92 / 4, KeyTime.FromPercent(0)));
            fill.KeyFrames.Add(new SplineDoubleKeyFrame(0, KeyTime.FromPercent(1), new KeySpline(.33, 1, .68, 1)));
            arc.BeginAnimation(Shape.StrokeDashOffsetProperty, fill);
            var watch = Stopwatch.StartNew();
            var started = await start();
            if (started)
            {
                await Task.Delay((int)Math.Max(0, LeastLoading - watch.ElapsedMilliseconds));
                phase = 2;
                arc.Visibility = Visibility.Hidden;
                Show();
                var tick = new Grid { Width = 96, Height = 96, Opacity = 0 };
                tick.Children.Add(new Ellipse { Fill = Skin.Of("EduPrimary") });
                tick.Children.Add(new Path { Data = Geometry.Parse("M6 12.5 10 16.5 18 8"), Width = 24, Height = 24, LayoutTransform = new ScaleTransform(34 / 24.0, 34 / 24.0), Stroke = Brushes.White, StrokeThickness = 2.6,
                    StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round, StrokeLineJoin = PenLineJoin.Round, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center });
                var pop = new KeySpline(.16, 1, .3, 1);
                Animate(tick, ScaleOf(tick), 450, false, pop, 120, new[] { 0, .4 }, new[] { .6, 1.12 }, new[] { 1.0, 1 });
                Animate(tick, null, 450, false, pop, 120, new[] { 0.0, 0 }, new[] { .6, 1 }, new[] { 1.0, 1 });
                stage.Children.Add(tick);
                await Task.Delay(HoldDone);
                BeginAnimation(OpacityProperty, new DoubleAnimation(0, TimeSpan.FromMilliseconds(FadeOut)));
                await Task.Delay(FadeOut);
            }
            else
            {
                phase = 0;
                arc.Visibility = Visibility.Hidden;
                Show();
            }
            Busy = false;
            changed();
        }

        // ---- the light ----

        static UIElement Wave(Brush brush, int delay)
        {
            var disc = Disc(brush, 140 + 18);
            disc.Opacity = 0;
            var outward = new KeySpline(0, 0, .58, 1);
            Animate(disc, ScaleOf(disc), 3200, true, outward, delay, new[] { 0, .6 }, new[] { 1, 1.18 });
            Animate(disc, null, 3200, true, outward, delay, new[] { 0.0, 0 }, new[] { .22, .55 }, new[] { 1.0, 0 });
            return disc;
        }

        static Ellipse Disc(Brush brush, double radius)
        {
            return new Ellipse { Width = radius * 2, Height = radius * 2, Margin = new Thickness(-60), Fill = brush, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
        }

        static ScaleTransform ScaleOf(UIElement element)
        {
            var scale = new ScaleTransform(1, 1);
            element.RenderTransform = scale;
            element.RenderTransformOrigin = new Point(.5, .5);
            return scale;
        }

        static void Animate(UIElement element, ScaleTransform scale, double length, bool always, KeySpline way, params double[][] frames) { Animate(element, scale, length, always, way, 0, frames); }

        /// <summary>Its size (scale) or its opacity (no scale) through these moments: share of the time, value.</summary>
        static void Animate(UIElement element, ScaleTransform scale, double length, bool always, KeySpline way, int delay, params double[][] frames)
        {
            var animation = new DoubleAnimationUsingKeyFrames { Duration = TimeSpan.FromMilliseconds(length), BeginTime = TimeSpan.FromMilliseconds(delay) };
            if (always) animation.RepeatBehavior = RepeatBehavior.Forever;
            foreach (var frame in frames)
                animation.KeyFrames.Add(frame[0] == 0 ? (DoubleKeyFrame)new DiscreteDoubleKeyFrame(frame[1], KeyTime.FromPercent(0)) : new SplineDoubleKeyFrame(frame[1], KeyTime.FromPercent(frame[0]), way));
            Timeline.SetDesiredFrameRate(animation, 60);
            if (scale == null) { element.BeginAnimation(OpacityProperty, animation); return; }
            scale.BeginAnimation(ScaleTransform.ScaleXProperty, animation);
            scale.BeginAnimation(ScaleTransform.ScaleYProperty, animation);
        }

        /// <summary>A round gradient of the blue as the browser shows it after its blur: worked out once here, as a live blur would load a weak computer.</summary>
        /// <param name="stops">Share of the radius, opacity.</param>
        static Brush Glow(double radius, double blur, params double[][] stops)
        {
            Func<double, double> light = at =>
            {
                var share = at / radius;
                if (share >= 1) return 0;
                var next = Array.FindIndex(stops, stop => stop[0] > share);
                double[] low = stops[next - 1], high = stops[next];
                return low[1] + (high[1] - low[1]) * (share - low[0]) / (high[0] - low[0]);
            };
            double edge = radius + blur * 3, step = blur / 4;
            var brush = new RadialGradientBrush { MappingMode = BrushMappingMode.RelativeToBoundingBox };
            const int parts = 60;
            for (var part = 0; part <= parts; part++)
            {
                double at = edge * part / parts, sum = 0, weight = 0;
                for (var x = -3 * blur; x <= 3 * blur; x += step)
                    for (var y = -3 * blur; y <= 3 * blur; y += step)
                    {
                        var share = Math.Exp(-(x * x + y * y) / (2 * blur * blur));
                        sum += share * light(Math.Sqrt((at + x) * (at + x) + y * y));
                        weight += share;
                    }
                brush.GradientStops.Add(new GradientStop(Color.FromArgb((byte)Math.Round(255 * sum / weight), Blue.R, Blue.G, Blue.B), (double)part / parts));
            }
            brush.Freeze();
            return brush;
        }
    }
}
