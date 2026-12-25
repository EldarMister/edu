using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Shapes;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>«Настройки озвучки» (frontend/src/features/kitchen/KitchenVoiceSettings.tsx) and the switch of the theme.</summary>
    sealed partial class Terminal
    {
        void VoiceWindow()
        {
            var testing = false;
            string told = null;
            var dialog = new Dialog(shell, Lang.T("Настройки озвучки")) { Width = Dialog.Extra, Flat = true, Rises = true, Lives = false };
            Action<Action<VoiceChoice>> patch = change => { var choice = app.Voice.Choice; change(choice); app.Voice.Save(choice); told = null; dialog.Draw(); };
            SpeedSlider slider = null;
            Func<FrameworkElement, Border> section = content => new Border { Child = content, Margin = new Thickness(0, 16, 0, 0), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 1, 0, 0), Padding = new Thickness(0, 16, 0, 0) };
            var sound = Edu.Switch("Звук уведомлений", !app.Voice.Choice.Muted, on => { var choice = app.Voice.Choice; choice.Muted = !on; app.Voice.Save(choice); });
            var voice = Edu.Switch("Голосовая озвучка", !app.Voice.Choice.Silent, on => { var choice = app.Voice.Choice; choice.Silent = !on; app.Voice.Save(choice); });
            Func<string, Tile, FrameworkElement> setting = (label, turn) => Kit.Row(16, "*", Edu.Word(Lang.T(label), 15, 18.75, "EduText", 500).With(text => text.VerticalAlignment = VerticalAlignment.Center), "Auto", Kit.Reuse(turn)).With(row => { row.Height = 24; row.Margin = new Thickness(0, 8, 0, 8); });
            dialog.Body = () =>
            {
                var choice = app.Voice.Choice;
                if (slider == null) slider = new SpeedSlider(choice.Rate, rate => { var now = app.Voice.Choice; now.Rate = rate; app.Voice.Save(now); if (told != null) { told = null; dialog.Draw(); } });
                var speakers = VoiceChoice.Speakers.Select(speaker =>
                {
                    var on = choice.Speaker == speaker[0];
                    var circle = new Grid { Width = 20, Height = 20 };
                    circle.Children.Add(new Border { CornerRadius = new CornerRadius(10), BorderBrush = Skin.Of(on ? "EduLink" : "SlateLine"), BorderThickness = Kit.Edge(2) });
                    if (on) circle.Children.Add(new Border { Width = 10, Height = 10, CornerRadius = new CornerRadius(5), Background = Skin.Of("EduPrimary") });
                    return (FrameworkElement)new Tile(Kit.Side(6, circle, Edu.Word(speaker[1], 15, 18.75, on ? "EduLink" : "EduSecond", 500).With(text => text.VerticalAlignment = VerticalAlignment.Center)), () => patch(now => now.Speaker = speaker[0]), Look.Bare).Left().Named(speaker[1])
                        .Backs(on ? "EduTintMore" : null, on ? "EduTintMore" : "EduBack").With(tile => { tile.MinHeight = 0; tile.Height = 36; tile.Padding = new Thickness(4, 0, 4, 0); tile.Corners = new CornerRadius(8); });
                }).ToList();
                return Kit.Stack(0, section(Kit.Stack(12, Edu.Word(Lang.T("Голос"), 15, 18.75, "EduText", 600), new Cells(3, speakers, 6))),
                    section(Kit.Stack(0, setting("Звук уведомлений", sound), setting("Голосовая озвучка", voice))),
                    section(Kit.Stack(12, Edu.Word(Lang.T("Скорость озвучки"), 15, 18.75, "EduText", 600), Kit.Reuse(slider).At(10, 0, 10, 0))));
            };
            dialog.Footer = () => Kit.Stack(8, new Tile(Edu.Word(Lang.T(testing ? "Тестируем..." : "Тестировать"), 14, 20, "White", 600), async () =>
            {
                testing = true;
                told = null;
                dialog.Draw();
                try { await app.Voice.Test(); told = "Тест озвучки завершён"; }
                catch (Exception error) { Log.Error("voice test", error); told = "Не удалось воспроизвести тест"; }
                testing = false;
                if (dialog.IsOpen) dialog.Draw();
            }, Look.Bare).Named(Lang.T("Тестировать")).Backs("EduPrimary", "EduHover").Fades(.6).Off(testing).With(tile => { tile.MinHeight = 0; tile.Height = 40; tile.Padding = new Thickness(12, 0, 12, 0); tile.Corners = new CornerRadius(8); }),
                told == null ? null : Edu.Tiny(Lang.T(told), told.StartsWith("Не", StringComparison.Ordinal) ? "EduDanger" : "EduSuccess").Centered());
            dialog.Open();
        }

        /// <summary>
        /// The sky with the moon or the sun: the dark theme or the light one. Adapted from https://uiverse.io/JustCode14/red-dingo-61
        /// (MIT License, Copyright (c) 2026 JustCode14), as on the site.
        /// </summary>
        Tile ThemeSwitch()
        {
            const double em = 17;
            var dark = !Skin.Light;
            var sky = new Canvas { Width = 4 * em, Height = 2.2 * em, Background = new SolidColorBrush() };
            sky.Clip = new RectangleGeometry(new Rect(0, 0, 4 * em, 2.2 * em), 1.1 * em, 1.1 * em);
            Action<FrameworkElement, double, double> put = (element, left, top) => { Canvas.SetLeft(element, left); Canvas.SetTop(element, top); sky.Children.Add(element); };
            var stars = new[] { new Point(2.5, .5), new Point(2.2, 1.2), new Point(3, .9) }.Select(at => { var star = new Ellipse { Width = 5, Height = 5, Fill = Brushes.White }; put(star, at.X * em, at.Y * em); return star; }).ToList();
            var cloud = new Path { Fill = Brushes.White, Data = Geometry.Parse("m391.84 540.91c-.421-.329-.949-.524-1.523-.524-1.351 0-2.451 1.084-2.485 2.435-1.395.526-2.388 1.88-2.388 3.466 0 1.874 1.385 3.423 3.182 3.667v.034h12.73v-.006c1.775-.104 3.182-1.584 3.182-3.395 0-1.747-1.309-3.186-2.994-3.379.007-.106.011-.214.011-.322 0-2.707-2.271-4.901-5.072-4.901-2.073 0-3.856 1.202-4.643 2.925") };
            var scale = 3.5 * em / 16;
            cloud.RenderTransform = new MatrixTransform(.77976 * scale, 0, 0, .78395 * scale, -299.99 * scale, -418.63 * scale);
            put(cloud, -1.1 * em, (2.2 + 1.4 - 3.5) * em);
            // The moon is a disc with another one cut out of it; for the sun the cut shrinks to nothing.
            const double radius = .6 * em;
            var cut = new EllipseGeometry(new Point(radius + 8, radius - 4), radius, radius);
            var light = new SolidColorBrush();
            var slide = new TranslateTransform();
            put(new Path { Fill = light, Data = new CombinedGeometry(GeometryCombineMode.Exclude, new EllipseGeometry(new Point(radius, radius), radius, radius), cut), RenderTransform = slide }, .5 * em, 1.1 * em - radius);

            Action<bool> show = moving =>
            {
                var time = TimeSpan.FromMilliseconds(moving ? 400 : 0);
                var way = new KeySpline(.81, -.04, .38, 1.5);
                var ease = new KeySpline(.25, .1, .25, 1);
                Func<double, KeySpline, DoubleAnimationUsingKeyFrames> to = (value, spline) => new DoubleAnimationUsingKeyFrames { Duration = time, KeyFrames = { new SplineDoubleKeyFrame(value, KeyTime.FromTimeSpan(time), spline) } };
                Func<string, KeySpline, ColorAnimationUsingKeyFrames> colour = (value, spline) => new ColorAnimationUsingKeyFrames { Duration = time, KeyFrames = { new SplineColorKeyFrame((Color)ColorConverter.ConvertFromString(value), KeyTime.FromTimeSpan(time), spline) } };
                sky.Background.BeginAnimation(SolidColorBrush.ColorProperty, colour(dark ? "#2A2A2A" : "#00A6FF", ease));
                foreach (var star in stars) star.BeginAnimation(UIElement.OpacityProperty, to(dark ? 1 : 0, ease));
                cloud.BeginAnimation(UIElement.OpacityProperty, to(dark ? 0 : 1, ease));
                slide.BeginAnimation(TranslateTransform.XProperty, to(dark ? 0 : 1.8 * em, way));
                light.BeginAnimation(SolidColorBrush.ColorProperty, colour(dark ? "#FFFFFF" : "#FFCF48", ease));
                cut.BeginAnimation(EllipseGeometry.RadiusXProperty, to(dark ? radius : 0, ease));
                cut.BeginAnimation(EllipseGeometry.RadiusYProperty, to(dark ? radius : 0, ease));
                var middle = new Point(radius + (dark ? 8 : 15), radius - 4);
                cut.BeginAnimation(EllipseGeometry.CenterProperty, new PointAnimationUsingKeyFrames { Duration = time, KeyFrames = { new SplinePointKeyFrame(middle, KeyTime.FromTimeSpan(time), ease) } });
            };
            show(false);
            return new Tile(sky, () => { dark = !dark; show(true); TurnTheme(); }, Look.Bare).Named(Lang.T("Тема")).With(tile => { tile.MinHeight = 0; tile.Width = 68; tile.Height = 44; tile.Padding = new Thickness(0); });
        }

        /// <summary>How fast the voice speaks: a knob that stops at each speed.</summary>
        sealed class SpeedSlider : Canvas
        {
            readonly double[] rates = VoiceChoice.Rates;
            readonly Action<double> change;
            readonly Border line, filled;
            readonly Grid knob;
            readonly Border bubble, halo;
            readonly TextBlock amount;
            readonly ScaleTransform squash = new ScaleTransform(1, 1), held = new ScaleTransform(1, 1), pop = new ScaleTransform(.75, .75);
            readonly TranslateTransform push = new TranslateTransform();
            readonly List<Border> dots = new List<Border>();
            readonly List<Tile> names = new List<Tile>();
            int index;
            bool dragging;

            public SpeedSlider(double rate, Action<double> change)
            {
                this.change = change;
                index = Math.Max(0, Array.FindIndex(rates, known => Math.Abs(known - rate) < .001));
                Height = 52;
                Func<double, double, string, double, Border> bar = (top, height, back, radius) => new Border { Height = height, Background = Skin.Of(back), CornerRadius = new CornerRadius(radius), IsHitTestVisible = false }.With(box => { SetTop(box, top); Children.Add(box); });
                var touch = new Border { Height = 28, Background = Brushes.Transparent, Cursor = Cursors.Hand };
                Children.Add(touch);
                line = bar(11, 6, "EduBack", 3);
                filled = bar(11, 6, "EduPrimary", 3);
                foreach (var known in rates) dots.Add(bar(10, 8, "EduPrimary", 4).With(dot => { dot.Width = 8; dot.RenderTransformOrigin = new Point(.5, .5); dot.RenderTransform = new ScaleTransform(1, 1); }));
                knob = new Grid { Width = 20, Height = 20, IsHitTestVisible = false, RenderTransformOrigin = new Point(.5, .5), RenderTransform = new TransformGroup { Children = { held, squash, push } } };
                halo = new Border { Margin = new Thickness(-5.4), CornerRadius = new CornerRadius(16), Background = Skin.Of("EduPrimary"), Opacity = 0 };
                knob.Children.Add(halo);
                knob.Children.Add(new Border { CornerRadius = new CornerRadius(10), Background = Skin.Of("EduCard"), BorderBrush = Skin.Of("EduLink"), BorderThickness = Kit.Edge(2) });
                SetTop(knob, 4);
                amount = Edu.Word("", 11, 13.75, "White", 600);
                bubble = new Border { Child = amount, Background = Skin.Of("EduPrimary"), CornerRadius = new CornerRadius(9), Padding = new Thickness(8, 2, 8, 2), Opacity = 0, IsHitTestVisible = false, RenderTransformOrigin = new Point(.5, .5), RenderTransform = pop };
                SetTop(bubble, 4 - 10 - 17.75);
                Children.Add(bubble);
                Children.Add(knob);
                for (var i = 0; i < rates.Length; i++)
                {
                    var stop = i;
                    names.Add(new Tile(Edu.Word("", 12, 16, null, 600), () => Pick(stop), Look.Bare).Named(Label(i)).With(tile => { ((TextBlock)tile.Content).Text = Label(stop); tile.MinHeight = 0; tile.Padding = new Thickness(0); tile.RenderTransformOrigin = new Point(.5, .5); SetTop(tile, 36); }));
                    Children.Add(names[i]);
                }
                touch.MouseLeftButtonDown += (sender, e) => { touch.CaptureMouse(); Hold(true); At(e.GetPosition(this).X); e.Handled = true; };
                touch.MouseMove += (sender, e) => { if (dragging) At(e.GetPosition(this).X); };
                touch.MouseLeftButtonUp += (sender, e) => touch.ReleaseMouseCapture();
                touch.LostMouseCapture += (sender, e) => Hold(false);
                SizeChanged += (sender, e) => { touch.Width = line.Width = ActualWidth; Show(false, index); };
            }

            string Label(int i) { return rates[i].ToString("0.0", CultureInfo.InvariantCulture) + "x"; }

            double Of(int i) { return ActualWidth * i / (rates.Length - 1); }

            void At(double x) { Pick((int)Math.Round(Math.Min(1, Math.Max(0, x / ActualWidth)) * (rates.Length - 1), MidpointRounding.AwayFromZero)); }

            void Pick(int next)
            {
                if (next == index) return;
                var from = index;
                index = next;
                Show(true, from);
                change(rates[index]);
            }

            static DoubleAnimationUsingKeyFrames Move(double milliseconds, KeySpline way, params double[] frames)
            {
                var move = new DoubleAnimationUsingKeyFrames { Duration = TimeSpan.FromMilliseconds(milliseconds) };
                for (var i = 0; i < frames.Length; i += 2) move.KeyFrames.Add(new SplineDoubleKeyFrame(frames[i + 1], KeyTime.FromPercent(frames[i]), way));
                return move;
            }

            void Show(bool moving, int from)
            {
                if (ActualWidth <= 0) return;
                var time = moving ? 300 : 0;
                var spring = new KeySpline(.34, 1.56, .64, 1);
                filled.BeginAnimation(WidthProperty, Move(time, spring, 1, Of(index)));
                knob.BeginAnimation(LeftProperty, Move(time, spring, 1, Of(index) - 10));
                if (double.IsNaN(GetLeft(knob))) SetLeft(knob, Of(index) - 10);
                if (double.IsNaN(filled.Width)) filled.Width = Of(index);
                amount.Text = Label(index);
                bubble.Measure(new Size(double.PositiveInfinity, double.PositiveInfinity));
                SetLeft(bubble, Of(index) - bubble.DesiredSize.Width / 2);
                for (var i = 0; i < rates.Length; i++)
                {
                    SetLeft(dots[i], Of(i) - 4);
                    dots[i].Background = Skin.Of(i <= index ? "EduPrimary" : "SwitchOff");
                    names[i].Inks(i == index ? "EduLink" : "EduMuted", i == index ? "EduLink" : "EduSecond");
                    names[i].RenderTransform = new ScaleTransform(i == index ? 1.15 : 1, i == index ? 1.15 : 1);
                    names[i].Measure(new Size(double.PositiveInfinity, double.PositiveInfinity));
                    SetLeft(names[i], Of(i) - names[i].DesiredSize.Width / 2);
                }
                if (!moving) return;
                // At each new stop the knob is squashed along its way and bounces, and the stops it has passed flash.
                var side = index > from ? 1 : -1;
                var way = new KeySpline(.3, .7, .4, 1);
                push.BeginAnimation(TranslateTransform.XProperty, Move(460, way, 0, -6 * side, .45, 2 * side, .75, 0, 1, 0));
                squash.BeginAnimation(ScaleTransform.ScaleXProperty, Move(460, way, 0, 1.35, .45, .9, .75, 1.05, 1, 1));
                squash.BeginAnimation(ScaleTransform.ScaleYProperty, Move(460, way, 0, .78, .45, 1.14, .75, .97, 1, 1));
                for (var i = Math.Min(from, index); i <= Math.Max(from, index); i++)
                {
                    var flash = Move(380, new KeySpline(0, 0, .58, 1), 0, 1, .4, 2.1, 1, 1);
                    flash.BeginTime = TimeSpan.FromMilliseconds(Math.Abs(i - from) * 45);
                    dots[i].RenderTransform.BeginAnimation(ScaleTransform.ScaleXProperty, flash);
                    dots[i].RenderTransform.BeginAnimation(ScaleTransform.ScaleYProperty, flash);
                }
            }

            /// <summary>The knob grows while it is held, and says its speed.</summary>
            void Hold(bool on)
            {
                dragging = on;
                var way = new KeySpline(.4, 0, .2, 1);
                foreach (var side in new[] { ScaleTransform.ScaleXProperty, ScaleTransform.ScaleYProperty })
                {
                    held.BeginAnimation(side, Move(200, way, 1, on ? 1.3 : 1));
                    pop.BeginAnimation(side, Move(200, way, 1, on ? 1 : .75));
                }
                halo.BeginAnimation(OpacityProperty, Move(200, way, 1, on ? .18 : 0));
                bubble.BeginAnimation(OpacityProperty, Move(200, way, 1, on ? 1 : 0));
            }
        }
    }
}
