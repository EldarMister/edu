using System;
using System.Globalization;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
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
            var dialog = new Dialog(shell, Lang.T("Настройки озвучки")) { Width = Dialog.Extra, Lives = false };
            Func<string, FrameworkElement, FrameworkElement> part = (label, tiles) => Kit.Stack(8, PartName(label), tiles);
            Action<Action<VoiceChoice>> patch = change => { var choice = app.Voice.Choice; change(choice); app.Voice.Save(choice); told = null; dialog.Draw(); };
            Func<string, bool, string, string, Action<VoiceChoice, bool>, FrameworkElement> turn = (label, on, yes, no, set) =>
                part(label, Choice(new[] { new[] { "on", yes }, new[] { "off", no } }, on ? "on" : "off", picked => patch(choice => set(choice, picked == "on"))));
            Func<double, string> speed = rate => rate.ToString("0.0", CultureInfo.InvariantCulture) + "x";
            dialog.Body = () =>
            {
                var now = app.Voice.Choice;
                return Kit.Stack(16, part("Голос", Choice(VoiceChoice.Speakers, now.Speaker, picked => patch(choice => choice.Speaker = picked))),
                    part("Скорость озвучки", Choice(VoiceChoice.Rates.Select(rate => new[] { speed(rate), speed(rate) }), speed(now.Rate), picked => patch(choice => choice.Rate = VoiceChoice.Rates.First(rate => speed(rate) == picked)))),
                    Kit.Row(10, "*", turn("Звук уведомлений", !now.Muted, "Включён", "Выключен", (choice, on) => choice.Muted = !on), "*", turn("Голосовая озвучка", !now.Silent, "Включена", "Выключена", (choice, on) => choice.Silent = !on))).At(0, 8, 0, 8);
            };
            dialog.Footer = () => Kit.Stack(8, Edu.Btn(testing ? "Тестируем..." : "Тестировать", async () =>
            {
                testing = true;
                told = null;
                dialog.Draw();
                try { await app.Voice.Test(); told = "Тест озвучки завершён"; }
                catch (Exception error) { Log.Error("voice test", error); told = "Не удалось воспроизвести тест"; }
                testing = false;
                if (dialog.IsOpen) dialog.Draw();
            }).Off(testing), told == null ? null : Edu.Small(Lang.T(told), told.StartsWith("Не", StringComparison.Ordinal) ? "EduDanger" : "EduSuccess").Centered());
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
    }
}
