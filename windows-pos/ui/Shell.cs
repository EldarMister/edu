using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using EduPos.Print;

namespace EduPos.Till
{
    enum Note { Info, Success, Error, Danger }

    /// <summary>
    /// The window of the till: one screen, windows over it, short messages in the corner and the till's own keyboard at the
    /// bottom. The screen is built anew from the state after every change, never under a finger that is still on it.
    /// </summary>
    sealed class Shell : Window
    {
        readonly TillState state;
        readonly Func<FrameworkElement> build;
        readonly Border screen = new Border(), keys = new Border { Visibility = Visibility.Collapsed };
        readonly Grid windows = new Grid();
        readonly StackPanel notes = new StackPanel { MaxWidth = 384, Margin = new Thickness(12), HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top };
        readonly List<Dialog> open = new List<Dialog>();
        readonly HashSet<string> running = new HashSet<string>();
        bool dirty, queued, pressed, touched;

        /// <summary>When someone last touched the till.</summary>
        public DateTime LastTouch { get; private set; }
        /// <summary>Keys of a real keyboard for the screen itself, while no window is over it.</summary>
        public Func<Key, bool> Keys;

        public Shell(TillState state, Func<FrameworkElement> build)
        {
            this.state = state;
            this.build = build;
            LastTouch = DateTime.Now;
            Title = AppPaths.AppName;
            Icon = BitmapFrame.Create(new Uri("pack://application:,,,/assets/app.ico"));
            FontFamily = Skin.Font;
            FontSize = 15;
            TextOptions.SetTextFormattingMode(this, TextFormattingMode.Ideal);
            ToolTipService.SetInitialShowDelay(this, 300);
            // A long touch is still a touch: no ring and no right click in the middle of an order.
            Stylus.SetIsPressAndHoldEnabled(this, false);
            Stylus.SetIsFlicksEnabled(this, false);
            Stylus.SetIsTapFeedbackEnabled(this, false);
            Stylus.SetIsTouchFeedbackEnabled(this, false);
            var root = new Grid();
            root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
            root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            root.Children.Add(screen);
            root.Children.Add(windows);
            root.Children.Add(notes);
            root.Children.Add(keys);
            Grid.SetRow(keys, 1);
            Content = root;
            Dress();
            SourceInitialized += (sender, e) => { Kit.Scale = VisualTreeHelper.GetDpi(this).DpiScaleX; Dress(); Invalidate(); };
            // A picture says the same when it appears: answering it with a new screen, and a new picture, would never end.
            DpiChanged += (sender, e) => { if (Kit.Scale == e.NewDpi.DpiScaleX) return; Kit.Scale = e.NewDpi.DpiScaleX; Invalidate(); };
            Place();

            PreviewMouseDown += (sender, e) => { Touch(); pressed = true; if (e.StylusDevice == null) touched = false; };
            PreviewTouchDown += (sender, e) => { Touch(); touched = true; pressed = true; };
            PreviewMouseUp += (sender, e) => Released();
            PreviewTouchUp += (sender, e) => Released();
            LostMouseCapture += (sender, e) => { if (Mouse.LeftButton == MouseButtonState.Released) Released(); };
            PreviewMouseWheel += (sender, e) => Touch();
            Deactivated += (sender, e) => Released();
            PreviewKeyDown += OnKey;
            GotKeyboardFocus += (sender, e) => { if (touched && (e.NewFocus is TextBox || e.NewFocus is PasswordBox)) ShowKeys((Control)e.NewFocus); };
            LostKeyboardFocus += (sender, e) => { if (keys.Visibility == Visibility.Visible) Dispatcher.BeginInvoke(DispatcherPriority.Background, (Action)HideUnused); };
        }

        void Touch() { LastTouch = DateTime.Now; }

        void Released()
        {
            if (!pressed) return;
            pressed = false;
            if (dirty) Redraw();
        }

        // ---- the window itself ----

        public void Dress()
        {
            Background = screen.Background = Skin.Of("Bg");
            Foreground = Skin.Of("Ink");
            TextBlock.SetForeground(screen, Skin.Of("Ink"));
            keys.Background = Skin.Of("Bg");
            var handle = new System.Windows.Interop.WindowInteropHelper(this).Handle;
            if (handle != IntPtr.Zero) Native.DarkTitle(handle, !Skin.Light);
        }

        /// <summary>The whole screen, over the taskbar; or an ordinary window for whoever has other work on this computer.</summary>
        void Place()
        {
            if (state.Windowed)
            {
                WindowState = WindowState.Normal;
                WindowStyle = WindowStyle.SingleBorderWindow;
                ResizeMode = ResizeMode.CanResize;
                Width = Math.Min(1280, SystemParameters.WorkArea.Width - 40);
                Height = Math.Min(800, SystemParameters.WorkArea.Height - 40);
                MinWidth = 900;
                MinHeight = 600;
                WindowStartupLocation = WindowStartupLocation.CenterScreen;
                Left = SystemParameters.WorkArea.Left + (SystemParameters.WorkArea.Width - Width) / 2;
                Top = SystemParameters.WorkArea.Top + (SystemParameters.WorkArea.Height - Height) / 2;
                return;
            }
            // A maximized window without a frame covers the taskbar only when it was not maximized before that.
            WindowState = WindowState.Normal;
            WindowStyle = WindowStyle.None;
            ResizeMode = ResizeMode.NoResize;
            WindowState = WindowState.Maximized;
        }

        public void TurnWindowed()
        {
            state.Windowed = !state.Windowed;
            state.Save();
            Place();
            Invalidate();
        }

        public void ComeForward()
        {
            Show();
            if (WindowState == WindowState.Minimized) WindowState = state.Windowed ? WindowState.Normal : WindowState.Maximized;
            Activate();
        }

        void OnKey(object sender, KeyEventArgs e)
        {
            Touch();
            var key = e.Key == Key.System ? e.SystemKey : e.Key;
            if (key == Key.F11) { TurnWindowed(); e.Handled = true; return; }
            var dialog = open.LastOrDefault();
            var typing = System.Windows.Input.Keyboard.FocusedElement is TextBox || System.Windows.Input.Keyboard.FocusedElement is PasswordBox;
            if (unfloat != null && key == Key.Escape) { unfloat(); e.Handled = true; return; }
            if (dialog != null)
            {
                if (key == Key.Escape) { dialog.Close(); e.Handled = true; }
                else if (dialog.Keys != null && (!typing || key == Key.Enter) && dialog.Keys(key)) e.Handled = true;
            }
            else if (Keys != null && (!typing || key == Key.Enter || key == Key.Escape) && Keys(key)) e.Handled = true;
        }

        // ---- the screen ----

        /// <summary>Something has changed: the screen is built anew once, when everything that changes has changed.</summary>
        public void Invalidate()
        {
            dirty = true;
            if (queued) return;
            queued = true;
            Dispatcher.BeginInvoke(DispatcherPriority.Render, (Action)(() => { queued = false; if (!pressed) Redraw(); }));
        }

        /// <summary>After what is going on now: a window that waits for the server is closed from inside its own request.</summary>
        public void Later(Action action) { Dispatcher.BeginInvoke(action, DispatcherPriority.Background); }

        void Redraw()
        {
            if (!dirty) return;
            dirty = false;
            try
            {
                var next = build();
                if (screen.Child != next) screen.Child = next;
                foreach (var dialog in open.Where(dialog => dialog.Lives).ToList()) dialog.Draw();
            }
            catch (Exception error)
            {
                Log.Error("screen", error);
                Say(Lang.T("Экран не открылся. Попробуйте ещё раз"), Note.Error);
            }
        }

        /// <summary>The height of a number pad in a window: as given, or less on a low screen, where the rest of the window needs the place.</summary>
        public double PadHeight(double wanted, double others) { return Math.Max(220, Math.Min(wanted, ActualHeight - others)); }

        /// <summary>Over everything, the windows and the keyboard too, until it says it is over: the first seconds of the program.</summary>
        public void Cover()
        {
            var root = (Grid)Content;
            Splash splash = null;
            splash = new Splash(() => root.Children.Remove(splash));
            Grid.SetRowSpan(splash, 2);
            root.Children.Add(splash);
        }

        // ---- windows over the screen ----

        /// <summary>The room that the screen and the windows have.</summary>
        public Size Area { get { return new Size(windows.ActualWidth, windows.ActualHeight); } }

        Action unfloat;

        /// <summary>A list under a field (above it when there is no room below) until something is chosen or touched beside it.</summary>
        /// <returns>Takes it away.</returns>
        /// <param name="width">Its own width: then it stands under the right edge of the field.</param>
        /// <param name="over">It stands over another one, which stays.</param>
        public Action Float(FrameworkElement field, Border list, double most, double width = 0, double gap = 6, bool over = false, Action gone = null)
        {
            var place = Of(field);
            var layer = new Grid();
            list.Width = Math.Min(width > 0 ? width : Math.Max(place.Width, 160), Area.Width - 16);
            list.HorizontalAlignment = HorizontalAlignment.Left;
            list.VerticalAlignment = VerticalAlignment.Top;
            list.Measure(new Size(list.Width, double.PositiveInfinity));
            double below = Area.Height - place.Bottom - 8, above = place.Top - 8, high = Math.Min(most, list.DesiredSize.Height);
            var up = below < high && above > below;
            list.MaxHeight = Math.Max(80, Math.Min(most, width > 0 ? Area.Height - 16 : (up ? above : below) - gap));
            list.Margin = new Thickness(Math.Max(8, Math.Min(width > 0 ? place.Right - width : place.Left, Area.Width - list.Width - 8)), up ? Math.Max(8, place.Top - gap - Math.Min(high, list.MaxHeight) + (width > 0 ? list.BorderThickness.Top + list.BorderThickness.Bottom : 0)) : place.Bottom + gap, 0, 0);
            TextBlock.SetFontSize(list, 15);
            if (width == 0) layer.Children.Add(Kit.Shadow(list));
            layer.Children.Add(list);
            return Lay(layer, field, gone, over);
        }

        /// <summary>Where a field is on the screen.</summary>
        public Rect Of(FrameworkElement field) { return new Rect(field.TranslatePoint(new Point(), windows), new Size(field.ActualWidth, field.ActualHeight)); }

        /// <summary>Something that stands over everything until a touch beside it; what was touched there works at once.</summary>
        /// <param name="field">What has opened it: a touch there only closes it.</param>
        /// <param name="over">It stands over another one: a touch beside it closes this one only.</param>
        /// <returns>Takes it away.</returns>
        public Action Lay(FrameworkElement panel, FrameworkElement field, Action gone = null, bool over = false)
        {
            if (!over) unfloat?.Invoke();
            var before = over ? unfloat : null;
            var at = Of(field);
            var layer = new Grid { Background = over ? Brushes.Transparent : null, Children = { panel } };
            MouseButtonEventHandler outside = null;
            Action away = null;
            away = () =>
            {
                if (unfloat == away) unfloat = before;
                if (!windows.Children.Contains(layer)) return;
                windows.Children.Remove(layer);
                PreviewMouseDown -= outside;
                gone?.Invoke();
            };
            outside = (sender, e) =>
            {
                var touched = e.OriginalSource as DependencyObject;
                while (touched is FrameworkContentElement word) touched = word.Parent;
                if (unfloat != away || (touched is Visual part && part != layer && part.IsDescendantOf(layer))) return;
                // The field may have been drawn anew since: what counts is the place.
                e.Handled = over || (field.IsLoaded ? new Rect(field.RenderSize).Contains(e.GetPosition(field)) : at.Contains(e.GetPosition(windows)));
                away();
            };
            PreviewMouseDown += outside;
            windows.Children.Add(layer);
            return unfloat = away;
        }

        public bool IsOpen(Dialog dialog) { return open.Contains(dialog); }
        public bool AnyOpen { get { return open.Count > 0; } }

        public void Push(Dialog dialog)
        {
            open.Add(dialog);
            windows.Children.Add(dialog.View);
        }

        public bool Pop(Dialog dialog)
        {
            if (!open.Remove(dialog)) return false;
            windows.Children.Remove(dialog.View);
            // The keys of a real keyboard go on reaching the till when the field someone typed into is gone.
            if (System.Windows.Input.Keyboard.FocusedElement as DependencyObject == null || dialog.View.IsKeyboardFocusWithin || !((System.Windows.Input.Keyboard.FocusedElement as UIElement)?.IsVisible ?? true)) Focus();
            if (!typingAnywhere) keys.Visibility = Visibility.Collapsed;
            return true;
        }

        bool typingAnywhere { get { var focused = System.Windows.Input.Keyboard.FocusedElement as Control; return (focused is TextBox || focused is PasswordBox) && focused.IsVisible; } }

        public void CloseAll()  
        {
            open.Clear();
            unfloat = null;
            windows.Children.Clear();
            keys.Visibility = Visibility.Collapsed;
        }

        // ---- the keyboard at the bottom ----

        Control typed;

        /// <summary>For a field touched with a finger, or when asked for. A field with a keyboard of its own has the tag «own».</summary>
        public void ShowKeys(Control field)
        {
            if (field == null || Equals(field.Tag, "own")) return;
            if (keys.Visibility == Visibility.Visible && typed == field) return;
            typed = field;
            keys.Child = Keyboard.For(() => typed, Equals(field.Tag, "digits")).At(Skin.Gap, 0, Skin.Gap, Skin.Gap);
            keys.Visibility = Visibility.Visible;
        }

        public void HideKeys() { keys.Visibility = Visibility.Collapsed; }

        void HideUnused() { if (!typingAnywhere) HideKeys(); }

        // ---- messages ----

        /// <summary>What has been said lately, newest first.</summary>
        public readonly List<KeyValuePair<DateTime, string>> Said = new List<KeyValuePair<DateTime, string>>();

        public void Say(string text, Note kind = Note.Info, double seconds = 0)
        {
            if (string.IsNullOrEmpty(text)) return;
            Said.Insert(0, new KeyValuePair<DateTime, string>(DateTime.Now, text));
            if (Said.Count > 50) Said.RemoveAt(50);
            while (notes.Children.Count >= 4) notes.Children.RemoveAt(0);
            var back = kind == Note.Success ? Color.FromArgb(230, 24, 104, 68) : kind == Note.Info ? Color.FromArgb(230, 48, 50, 55) : Color.FromArgb(230, 153, 39, 52);
            var sign = new Grid { Width = 28, Height = 28, VerticalAlignment = VerticalAlignment.Center };
            sign.Children.Add(new System.Windows.Shapes.Ellipse { Width = 28 * 22 / 24.0, Height = 28 * 22 / 24.0, Fill = Brushes.White });
            sign.Children.Add(Kit.Icon(kind == Note.Success ? "said" : kind == Note.Info ? "info" : kind == Note.Error ? "wrong" : "gone", 28, null, kind == Note.Danger ? 1.7 : 2.6).With(icon => icon.Stroke = new SolidColorBrush(Color.FromRgb(back.R, back.G, back.B))));
            Border box = null;
            Action remove = null;
            var cross = new Tile(Kit.Icon("close", 18, "White", 2.5), () => remove(), Look.Bare).Named(Lang.T("Закрыть уведомление")).With(tile => { tile.Width = tile.Height = 40; tile.MinHeight = 0; tile.Padding = new Thickness(0); tile.Corners = new CornerRadius(12); tile.Backs(null, "WhiteTint"); });
            var words = Kit.Wrap(text, 14, "White", true).Lead(20 / 14.0).At(0, 8, 0, 8);
            words.MaxWidth = 384 - 12 - 28 - 20 - 40 - 4;
            words.Measure(new Size(double.PositiveInfinity, double.PositiveInfinity));
            var wide = words.DesiredSize.Height > 40;
            var slide = new TranslateTransform();
            box = new Border
            {
                Child = Kit.Side(10, sign, words, cross), Background = new SolidColorBrush(back), CornerRadius = new CornerRadius(16), Padding = new Thickness(12, 4, 4, 4), Margin = new Thickness(0, 0, 0, 8), HorizontalAlignment = HorizontalAlignment.Right, RenderTransform = slide,
                Effect = new System.Windows.Media.Effects.DropShadowEffect { BlurRadius = 18, ShadowDepth = 6, Direction = 270, Opacity = .18, Color = Colors.Black },
            };
            // Two lines and more take the whole width, as a browser lays them out.
            if (wide) box.Width = 384;
            var leaving = false;
            // It leaves the way it came: slides back out to the right while the others close the gap.
            remove = () =>
            {
                if (leaving) return;
                leaving = true;
                var away = new DoubleAnimation(box.ActualWidth + 24, TimeSpan.FromMilliseconds(300)) { EasingFunction = new CubicEase { EasingMode = EasingMode.EaseIn } };
                away.Completed += (sender, e) =>
                {
                    var close = new DoubleAnimation(box.ActualHeight, 0, TimeSpan.FromMilliseconds(140));
                    close.Completed += (closed, done) => notes.Children.Remove(box);
                    box.BeginAnimation(HeightProperty, close);
                };
                slide.BeginAnimation(TranslateTransform.XProperty, away);
                box.BeginAnimation(OpacityProperty, new DoubleAnimation(0, TimeSpan.FromMilliseconds(220)));
            };
            notes.Children.Add(box);
            slide.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(408, 0, TimeSpan.FromMilliseconds(460)) { EasingFunction = new BackEase { Amplitude = .18, EasingMode = EasingMode.EaseOut } });
            var timer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(seconds > 0 ? seconds : kind == Note.Error || kind == Note.Danger ? 4 : 2.8) };
            timer.Tick += (sender, e) => { timer.Stop(); remove(); };
            timer.Start();
        }

        /// <summary>Asks the server from the screen: a second touch while it waits does nothing, a refusal is said aloud.</summary>
        public async void Do(string name, Func<Task> action)
        {
            if (!running.Add(name)) return;
            Invalidate();
            try
            {
                await action();
            }
            catch (ServerException error)
            {
                Say(Lang.T(error.Message), Note.Error);
            }
            catch (Exception error)
            {
                Log.Error(name, error);
                Say(Lang.T("Произошла ошибка. Попробуйте ещё раз."), Note.Error);
            }
            finally
            {
                running.Remove(name);
                Invalidate();
            }
        }

        public bool Doing(params string[] names) { return names.Any(running.Contains); }
    }
}
