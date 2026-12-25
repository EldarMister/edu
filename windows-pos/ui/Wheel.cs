using System;
using System.IO;
using System.Media;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;

namespace EduPos.Till
{
    /// <summary>
    /// One column of the weight picker, like the wheels of a phone alarm clock: five rows are visible and the middle one is the
    /// value. A finger or the mouse drags it, the mouse wheel and a touch on a row move it, a touch on the chosen row lets the
    /// number be typed. Every row that passes the middle clicks (frontend/src/features/waiter/WeightPickerSheet.tsx).
    /// </summary>
    sealed class Wheel : Grid
    {
        const double Row = 44;

        static readonly DependencyProperty AtProperty = DependencyProperty.Register("At", typeof(double), typeof(Wheel), new PropertyMetadata(0.0, (target, e) => ((Wheel)target).Moved()));
        double At { get { return (double)GetValue(AtProperty); } set { BeginAnimation(AtProperty, null); SetValue(AtProperty, value); } }

        readonly int count, step;
        readonly Action<int> change, typed;
        readonly TextBlock[] rows;
        readonly TranslateTransform shift = new TranslateTransform();
        /// <summary>The row last reported, the one lit in the middle, the one it is rolling to (−1 — nowhere).</summary>
        int shown, lit = -1, heading = -1;
        double from, start, last, speed;
        int lastTime;
        bool held, dragged;
        TextBox field;

        public Wheel(int count, int step, int value, Action<int> change, Action<int> typed)
        {
            this.count = count;
            this.step = step;
            this.change = change;
            this.typed = typed;
            shown = value / step;
            Height = Row * 5;
            ClipToBounds = true;
            Background = Brushes.Transparent;
            Cursor = Cursors.Hand;
            var canvas = new Canvas { RenderTransform = shift };
            rows = new TextBlock[count];
            for (var index = 0; index < count; index++)
            {
                rows[index] = Kit.Text((index * step).ToString(), 24, "EduMuted").Centered();
                rows[index].VerticalAlignment = VerticalAlignment.Center;
                var cell = new Grid { Height = Row, Width = 150, RenderTransformOrigin = new Point(.5, .5), RenderTransform = new ScaleTransform(1, 1) };
                cell.Children.Add(rows[index]);
                Canvas.SetTop(cell, index * Row);
                canvas.Children.Add(cell);
            }
            var fade = new LinearGradientBrush { MappingMode = BrushMappingMode.Absolute, StartPoint = new Point(0, 0), EndPoint = new Point(0, Row * 5) };
            foreach (var stop in new[] { new[] { 0, .18 }, new[] { .36, 1 }, new[] { .64, 1 }, new[] { 1, .18 } }) fade.GradientStops.Add(new GradientStop(Color.FromScRgb((float)stop[1], 0, 0, 0), stop[0]));
            Children.Add(new Border { Child = canvas, OpacityMask = fade, Background = Brushes.Transparent, ClipToBounds = true });
            At = shown * Row;
            Moved();
        }

        int Clamp(int row) { return Math.Max(0, Math.Min(count - 1, row)); }

        void Moved()
        {
            shift.Y = Row * 2 - At;
            var middle = Clamp((int)Math.Round(At / Row));
            if (middle != lit)
            {
                if (lit >= 0) { Light(lit, false); Tick(); }
                Light(middle, true);
                lit = middle;
            }
            if (heading < 0 && middle != shown) { shown = middle; change(middle * step); }
        }

        void Light(int row, bool on)
        {
            rows[row].Ink(on ? "EduText" : "EduMuted").FontWeight = on ? FontWeights.SemiBold : FontWeights.Normal;
            var scale = (ScaleTransform)((Grid)rows[row].Parent).RenderTransform;
            var grow = new DoubleAnimation(on ? 1.3 : 1, TimeSpan.FromMilliseconds(150));
            scale.BeginAnimation(ScaleTransform.ScaleXProperty, grow);
            scale.BeginAnimation(ScaleTransform.ScaleYProperty, grow);
        }

        void Roll(int row)
        {
            row = Clamp(row);
            shown = row;
            if (Math.Abs(At - row * Row) < 1) { heading = -1; At = row * Row; return; }
            heading = row;
            var roll = new DoubleAnimation(row * Row, TimeSpan.FromMilliseconds(Math.Min(600, 260 + Math.Abs(At - row * Row) * .5))) { EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut } };
            roll.Completed += (sender, e) => { if (heading == row && !held) { heading = -1; At = row * Row; } };
            BeginAnimation(AtProperty, roll);
        }

        void Go(int row)
        {
            row = Clamp(row);
            var changed = row != shown;
            Roll(row);
            if (changed) change(row * step);
        }

        /// <summary>A value from outside rolls the wheel to it.</summary>
        public void Show(int value) { if (value / step != shown) Roll(value / step); }

        protected override void OnMouseWheel(MouseWheelEventArgs e) { Go(shown - Math.Sign(e.Delta)); e.Handled = true; }

        protected override void OnMouseLeftButtonDown(MouseButtonEventArgs e)
        {
            if (field != null) return;
            start = last = e.GetPosition(this).Y;
            from = At;
            lastTime = e.Timestamp;
            speed = 0;
            held = CaptureMouse();
            dragged = false;
            e.Handled = true;
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            if (!held) return;
            var y = e.GetPosition(this).Y;
            if (!dragged)
            {
                if (Math.Abs(y - start) < 4) return;
                dragged = true;
                heading = -1;
            }
            if (e.Timestamp > lastTime) { speed = speed * .4 + (last - y) / (e.Timestamp - lastTime) * .6; last = y; lastTime = e.Timestamp; }
            At = Math.Max(0, Math.Min((count - 1) * Row, from + start - y));
        }

        protected override void OnMouseLeftButtonUp(MouseButtonEventArgs e)
        {
            if (!held) return;
            held = false;
            ReleaseMouseCapture();
            e.Handled = true;
            if (dragged)
            {
                // A quick flick rolls on, as under a finger on a phone.
                if (e.Timestamp - lastTime > 60) speed = 0;
                Go((int)Math.Round((At + speed * 260) / Row));
                return;
            }
            var row = (int)Math.Floor((At + e.GetPosition(this).Y - Row * 2) / Row);
            if (row < 0 || row >= count) return;
            if (row != shown) Go(row);
            // Only a wheel at rest is typed into: a second quick touch on a row still rolling in is not a request to type.
            else if (heading < 0) Type();
        }

        void Type()
        {
            field = Edu.Input((shown * step).ToString(), text => { });
            field.Template = Kit.FieldShape(8);
            field.Tag = "digits";
            field.MinHeight = field.Height = Row;
            field.FontSize = 26;
            field.FontWeight = FontWeights.SemiBold;
            field.TextAlignment = TextAlignment.Center;
            field.VerticalAlignment = VerticalAlignment.Center;
            field.Margin = new Thickness(4, 0, 4, 0);
            field.Padding = new Thickness(2, 0, 2, 0);
            Children.Add(field);
            var dropped = false;
            field.PreviewKeyDown += (sender, e) =>
            {
                if (e.Key != Key.Enter && e.Key != Key.Escape) return;
                dropped = e.Key == Key.Escape;
                e.Handled = true;
                Finish(!dropped);
            };
            field.LostKeyboardFocus += (sender, e) => Finish(!dropped);
            field.Focus();
            field.SelectAll();
        }

        void Finish(bool take)
        {
            if (field == null) return;
            var text = field.Text.Trim();
            var gone = field;
            field = null;
            Children.Remove(gone);
            int number;
            if (take && int.TryParse(text, out number) && number >= 0) typed(number);
        }

        // ---- the click ----

        static SoundPlayer click;
        static int clicked;

        /// <summary>A dry wooden click: two tones that die out within a few milliseconds. It is made here, not loaded: it must sound at once.</summary>
        static void Tick()
        {
            // A fast spin passes rows quicker than separate clicks can be told apart.
            var now = Environment.TickCount;
            if (now - clicked < 28) return;
            clicked = now;
            try
            {
                if (click == null)
                {
                    const int rate = 44100;
                    var length = (int)(rate * .016);
                    var stream = new MemoryStream();
                    var writer = new BinaryWriter(stream);
                    writer.Write(new[] { 'R', 'I', 'F', 'F' });
                    writer.Write(36 + length * 2);
                    writer.Write("WAVEfmt ".ToCharArray());
                    writer.Write(16);
                    writer.Write((short)1);
                    writer.Write((short)1);
                    writer.Write(rate);
                    writer.Write(rate * 2);
                    writer.Write((short)2);
                    writer.Write((short)16);
                    writer.Write("data".ToCharArray());
                    writer.Write(length * 2);
                    for (var index = 0; index < length; index++)
                    {
                        var t = index / (double)rate;
                        var tone = Math.Sin(2 * Math.PI * 1500 * t) + .45 * Math.Sin(2 * Math.PI * 3400 * t);
                        writer.Write((short)(tone / 1.45 * Math.Min(1, t / .0006) * Math.Exp(-t * 420) * .3 * short.MaxValue));
                    }
                    stream.Position = 0;
                    click = new SoundPlayer(stream);
                    click.Load();
                }
                click.Play();
            }
            catch (Exception) { /* A till without sound still weighs. */ }
        }
    }
}
