using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>
    /// A window over the till: a heading, a body that scrolls when it is long, and buttons at the bottom
    /// (frontend/src/components/Modal.tsx). Its parts are built anew by Draw; a field for text is made once and handed back
    /// with Kit.Reuse, so what is typed and the caret stay.
    /// </summary>
    sealed class Dialog
    {
        /// <summary>The widths of the web till: max-w-sm, md, lg, xl, 2xl, 3xl, 4xl, 5xl.</summary>
        public const double Small = 384, Usual = 448, Large = 512, Extra = 576, Double = 672, Triple = 768, Fourth = 896, Fifth = 1024;

        readonly Shell shell;
        readonly ContentControl holder = new ContentControl { Focusable = false };
        ScrollViewer scroll;
        double offset;

        public string Title;
        public double Width = Usual;
        /// <summary>Takes the whole till instead of its content's size.</summary>
        public bool Fill;
        /// <summary>A flat dark window with square corners, as the forms of the till: receipt-modal.</summary>
        public bool Flat;
        /// <summary>Without the heading line: the body draws its own.</summary>
        public bool Bare;
        /// <summary>A sheet with a line over its buttons.</summary>
        public bool Lined;
        /// <summary>A sheet of the web till: the screen behind it is less dark and fades.</summary>
        public bool Sheet;
        /// <summary>It comes up from the lower edge of the screen, and a finger pulls it down again.</summary>
        public bool Rises;
        /// <summary>Its shadow: «soft», «big», or none. A sheet has a soft one.</summary>
        public string Shadow;
        /// <summary>The colour behind it, when it is its own.</summary>
        public string Shade;
        public Thickness Pad = new Thickness(16, 12, 16, 12);
        /// <summary>Around its buttons, when it is not as usual.</summary>
        public Thickness? FootPad;
        /// <summary>Only the program closes it: a word that is said for a second.</summary>
        public bool Locked;
        /// <summary>The till has another size now.</summary>
        public Action Resized;
        /// <summary>How high it may be, as a part of the screen.</summary>
        public double Most = .92;
        public Func<FrameworkElement> Body, Footer;
        /// <summary>Between the heading and the body, outside of the scrolling.</summary>
        public Func<FrameworkElement> Top;
        /// <summary>In the heading line, before the cross.</summary>
        public Func<FrameworkElement> Beside;
        /// <summary>The body takes care of its own size and scrolling.</summary>
        public bool Fixed;
        /// <summary>Keys of a real keyboard. True — taken.</summary>
        public Func<Key, bool> Keys;
        public Action Closed;
        /// <summary>What the server has answered to the last request sent from here, when the window itself shows it.</summary>
        public string Refusal;
        /// <summary>Something is typed here that would be lost: it asks before it closes.</summary>
        public Func<bool> Changed;
        /// <summary>Waits for the server: it cannot be closed or sent again.</summary>
        public bool Busy { get; private set; }
        /// <summary>Whatever comes from outside (an order that has changed) shows here too.</summary>
        public bool Lives = true;
        public bool IsOpen { get { return shell.IsOpen(this); } }

        public Dialog(Shell shell, string title) { this.shell = shell; Title = title; }

        public FrameworkElement View { get; private set; }
        /// <summary>The window itself, without the shade behind it.</summary>
        public FrameworkElement Card { get; private set; }

        public Dialog Open()
        {
            // The same window once more: what it holds leaves the frame it stood in.
            if (holder.Parent is Border before) before.Child = null;
            offset = 0;
            var box = new Border { Background = Skin.Of(Flat ? "Dark" : Fill ? "EduCard" : "EduCard"), CornerRadius = new CornerRadius(Fill ? 0 : Flat ? 6 : 16), Child = holder };
            if (!Flat && !Fill) { box.BorderBrush = Skin.Of("EduBorder"); box.BorderThickness = Kit.Edge(1); }
            // A hair to the right and down, as the screens: halves are then rounded as a browser does.
            if (Fill) box.Margin = new Thickness(.02, .02, -.02, -.02);
            else { box.Margin = new Thickness(.04, .04, 0, 0); box.HorizontalAlignment = HorizontalAlignment.Center; box.VerticalAlignment = VerticalAlignment.Center; }
            // What is inside does not stick out of the round corners.
            holder.SizeChanged += (sender, e) => holder.Clip = Fill ? null : new RectangleGeometry(new Rect(e.NewSize), Flat ? 6 : 15, Flat ? 6 : 15);
            var shade = new Border { Background = Skin.Of(Shade ?? (Sheet ? "ShadeSheet" : "Shade")) };
            var back = new Grid();
            // A touch beside the field someone types into leaves it, as in a browser.
            box.Focusable = true;
            box.FocusVisualStyle = null;
            box.PreviewMouseLeftButtonDown += (sender, e) => { if (!Fill && !InField(e.OriginalSource as DependencyObject, box)) box.Focus(); };
            // A touch beside the window closes it, as everywhere on the till.
            shade.MouseLeftButtonDown += (sender, e) => Close();
            back.Children.Add(shade);
            var shadow = Shadow ?? (Sheet ? "soft" : null);
            if (shadow != null) back.Children.Add(Kit.Shadow(box, shadow == "big"));
            back.Children.Add(box);
            if (Rises) Rise(box);
            back.SizeChanged += (sender, e) => { if (IsOpen) Resized?.Invoke(); };
            if (!Fill) back.SizeChanged += (sender, e) => { box.MaxHeight = Math.Max(200, Sheet && Most == .92 ? back.ActualHeight - 32 : back.ActualHeight * Most); box.Width = Math.Min(Width, Math.Max(300, back.ActualWidth - 32)); };
            if (Sheet) shade.BeginAnimation(UIElement.OpacityProperty, new System.Windows.Media.Animation.DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(420)));
            View = back;
            Card = box;
            Draw();
            shell.Push(this);
            return this;
        }

        Border handle;

        void Rise(Border box)
        {
            box.VerticalAlignment = VerticalAlignment.Bottom;
            var slide = new TranslateTransform();
            box.RenderTransform = slide;
            RoutedEventHandler shown = null;
            shown = (sender, e) => { box.Loaded -= shown; slide.BeginAnimation(TranslateTransform.YProperty, Glide(box.ActualHeight, 0, 550, new System.Windows.Media.Animation.KeySpline(.16, 1, .3, 1))); };
            box.Loaded += shown;
            handle = new Border { Height = 28, Background = Brushes.Transparent, Cursor = Cursors.Hand, Child = new Border { Width = 34, Height = 4, CornerRadius = new CornerRadius(2), Background = Skin.Of("SwitchOff"), HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center } };
            double from = 0;
            handle.MouseLeftButtonDown += (sender, e) => { from = e.GetPosition(shell).Y; handle.CaptureMouse(); e.Handled = true; };
            handle.MouseMove += (sender, e) =>
            {
                if (!handle.IsMouseCaptured) return;
                var by = e.GetPosition(shell).Y - from;
                slide.BeginAnimation(TranslateTransform.YProperty, null);
                slide.Y = by < 0 ? by * .2 : by;
            };
            handle.MouseLeftButtonUp += (sender, e) =>
            {
                if (!handle.IsMouseCaptured) return;
                handle.ReleaseMouseCapture();
                var gone = !Busy && slide.Y > Math.Min(120, box.ActualHeight * .3);
                var settle = Glide(slide.Y, gone ? box.ActualHeight : 0, 300, new System.Windows.Media.Animation.KeySpline(.2, .8, .2, 1));
                if (gone) settle.Completed += (ended, done) => Close();
                slide.BeginAnimation(TranslateTransform.YProperty, settle);
            };
        }

        static System.Windows.Media.Animation.DoubleAnimationUsingKeyFrames Glide(double from, double to, double milliseconds, System.Windows.Media.Animation.KeySpline way)
        {
            var move = new System.Windows.Media.Animation.DoubleAnimationUsingKeyFrames { Duration = TimeSpan.FromMilliseconds(milliseconds) };
            move.KeyFrames.Add(new System.Windows.Media.Animation.DiscreteDoubleKeyFrame(from, System.Windows.Media.Animation.KeyTime.FromPercent(0)));
            move.KeyFrames.Add(new System.Windows.Media.Animation.SplineDoubleKeyFrame(to, System.Windows.Media.Animation.KeyTime.FromPercent(1), way));
            return move;
        }

        /// <summary>A field for text, or the digits that type into it.</summary>
        static bool InField(DependencyObject at, DependencyObject end)
        {
            for (; at != null && at != end; at = at is Visual ? VisualTreeHelper.GetParent(at) : LogicalTreeHelper.GetParent(at)) if (at is TextBox || at is PasswordBox || at is NumberPad) return true;
            return false;
        }

        public void Draw()
        {
            if (View == null) return;
            var focused = View.IsKeyboardFocusWithin ? System.Windows.Input.Keyboard.FocusedElement as FrameworkElement : null;
            if (scroll != null) offset = scroll.VerticalOffset;
            FrameworkElement body, footer, top, beside;
            Edu.Flat = Flat;
            try
            {
                body = Body();
                footer = Footer == null ? null : Footer();
                top = Top == null ? null : Top();
                beside = Beside == null ? null : Beside();
            }
            finally { Edu.Flat = false; }
            var head = Bare || Title == null ? null : new Border
            {
                Padding = new Thickness(20, 12, 20, 12), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 0, 0, 1),
                Child = Kit.Row(8, "*", Kit.Text(Title, 16, "EduText", true).Lead(1.5), "Auto", beside, "Auto", Cross(Close).Off(Busy || Locked)),
            };
            FrameworkElement content = body;
            scroll = null;
            if (!Fixed)
            {
                scroll = Kit.Scroll(new Border { Padding = Pad, Child = body });
                var kept = offset;
                scroll.Loaded += (sender, e) => { if (kept > 0) ((ScrollViewer)sender).ScrollToVerticalOffset(kept); };
                content = scroll;
            }
            else content = new Border { Padding = Pad, Child = body };
            var below = footer == null ? null : new Border { Padding = FootPad ?? (Bare ? new Thickness(16, Lined ? 12 : 8, 16, 16) : new Thickness(16, 12, 16, 12)), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, Bare && !Lined ? 0 : 1, 0, 0), Child = footer, IsEnabled = !Busy };
            var all = Kit.Column(0, "Auto", Rises ? Kit.Reuse(handle) : null, "Auto", head, "Auto", top, "*", content, "Auto", below);
            TextBlock.SetForeground(all, Skin.Of("EduText"));
            TextBlock.SetFontSize(all, 15);
            if (Busy) body.IsEnabled = false;
            holder.Content = all;
            // The field someone is typing into keeps the caret through the redrawing.
            if (focused == null || !IsOpen) return;
            holder.UpdateLayout();
            if (focused.IsVisible) focused.Focus();
        }

        /// <summary>The cross of a window: 20 across, but a finger hits it from further away.</summary>
        public static Tile Cross(Action close, double size = 20, string ink = "EduLight")
        {
            var icon = Kit.Icon("close", size);
            icon.StrokeStartLineCap = icon.StrokeEndLineCap = PenLineCap.Flat;
            return new Tile(icon, close, Look.Bare).Named(Lang.T("Закрыть")).With(tile =>
            {
                tile.Padding = new Thickness(12);
                tile.Margin = new Thickness(-12);
                tile.MinHeight = 0;
                tile.Inks(ink, "EduSecond");
            });
        }

        public void Close()
        {
            if (Busy || Locked) return;
            if (Changed != null && Changed())
            {
                Sure(shell, "Закрыть форму без сохранения?", Leave);
                return;
            }
            Leave();
        }

        /// <summary>Closes without a question: what was typed is saved.</summary>
        public void Leave()
        {
            if (!shell.Pop(this)) return;
            Closed?.Invoke();
        }

        /// <summary>Asks the server; a refusal is said aloud (or left for the window to show) and leaves the window open.</summary>
        public async void Run(Func<Task> action, bool shows = false)
        {
            if (Busy) return;
            Busy = true;
            Refusal = null;
            Draw();
            try
            {
                await action();
            }
            catch (ServerException error)
            {
                if (shows) Refusal = error.Message;
                else shell.Say(Lang.T(error.Message), Note.Error);
            }
            catch (Exception error)
            {
                Log.Error(Title, error);
                shell.Say(Lang.T("Произошла ошибка. Попробуйте ещё раз."), Note.Error);
            }
            finally
            {
                Busy = false;
                if (IsOpen) Draw();
            }
        }

        /// <summary>«Отмена» and the one button the window is for.</summary>
        public static FrameworkElement Buttons(string no, Action onNo, string yes, Action onYes, Look look = Look.First, bool off = false, bool busy = false)
        {
            return Kit.Row(8, "*", no == null ? null : Edu.Btn(no, onNo, Look.Second).Off(busy), "*", Edu.Btn(yes, onYes, look, true, busy).Off(off || busy));
        }

        /// <summary>A question with two answers.</summary>
        public static Dialog Ask(Shell shell, string title, string text, string yes, Action onYes, Look look = Look.First, string no = "Отмена")
        {
            var dialog = new Dialog(shell, Lang.T(title));
            dialog.Body = () => Edu.Small(text);
            dialog.Footer = () => Buttons(no, dialog.Close, yes, () => { dialog.Close(); onYes(); }, look);
            return dialog.Open();
        }

        /// <summary>A question in one line, as a browser asks it: «ОК» or «Отмена».</summary>
        public static Dialog Sure(Shell shell, string text, Action yes)
        {
            var dialog = new Dialog(shell, null) { Width = Small, Lives = false, Pad = new Thickness(20, 20, 20, 12) };
            dialog.Body = () => Edu.Words(Lang.T(text), 16, 24, "EduText", 600);
            dialog.Footer = () => Buttons("Отмена", dialog.Close, "ОК", () => { dialog.Close(); yes(); });
            dialog.Keys = key => { if (key != Key.Enter) return false; dialog.Close(); yes(); return true; };
            return dialog.Open();
        }

        /// <summary>One of a list: each a large tile, the chosen one blue.</summary>
        public static Dialog Choose<T>(Shell shell, string title, IEnumerable<T> items, Func<T, string> name, Func<T, bool> chosen, Action<T> pick, double width = Usual)
        {
            var dialog = new Dialog(shell, Lang.T(title)) { Width = width };
            dialog.Body = () => TileList(items.Select(item => new Tile(Kit.Text(name(item), 15), () => { dialog.Close(); pick(item); }, chosen(item) ? Look.Accent : Look.Plain).Named(name(item)).Left()));
            return dialog.Open();
        }

        public static StackPanel TileList(IEnumerable<Tile> tiles)
        {
            var list = tiles.ToList();
            for (var index = 0; index < list.Count; index++)
            {
                double top = index == 0 ? Skin.Radius : 0, bottom = index == list.Count - 1 ? Skin.Radius : 0;
                list[index].Corners = new CornerRadius(top, top, bottom, bottom);
            }
            return Kit.Stack(2, list);
        }
    }
}
