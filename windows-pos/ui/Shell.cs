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
        readonly StackPanel notes = new StackPanel { Width = 380, Margin = new Thickness(16), HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top };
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
            UseLayoutRounding = true;
            SnapsToDevicePixels = true;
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
            DpiChanged += (sender, e) => { Kit.Scale = e.NewDpi.DpiScaleX; Invalidate(); };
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

        // ---- windows over the screen ----

        public bool IsOpen(Dialog dialog) { return open.Contains(dialog); }
        public bool AnyOpen { get { return open.Count > 0; } }

        public void Push(Dialog dialog)
        {
            open.Add(dialog);
            windows.Children.Add(dialog.View);
            dialog.View.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(110)));
        }

        public bool Pop(Dialog dialog)
        {
            if (!open.Remove(dialog)) return false;
            windows.Children.Remove(dialog.View);
            if (!typingAnywhere) keys.Visibility = Visibility.Collapsed;
            return true;
        }

        bool typingAnywhere { get { var focused = System.Windows.Input.Keyboard.FocusedElement as Control; return (focused is TextBox || focused is PasswordBox) && focused.IsVisible; } }

        public void CloseAll()  
        {
            open.Clear();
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
            keys.Child = Keyboard.For(() => typed, Equals(field.Tag, "digits")).At(Skin.Gap);
            keys.Visibility = Visibility.Visible;
        }

        public void HideKeys() { keys.Visibility = Visibility.Collapsed; }

        void HideUnused() { if (!typingAnywhere) HideKeys(); }

        // ---- messages ----

        public void Say(string text, Note kind = Note.Info, double seconds = 0)
        {
            if (string.IsNullOrEmpty(text)) return;
            var ink = kind == Note.Success ? "Green" : kind == Note.Info ? "Accent" : "Red";
            var body = Kit.Row(0, 5, new Border { Background = Skin.Of(ink), CornerRadius = new CornerRadius(6, 0, 0, 6) }, "*", Kit.Wrap(text, 16).At(14, 12, 14, 12));
            var box = new Border
            {
                Child = body, Background = Skin.Of("Dialog"), CornerRadius = new CornerRadius(6), BorderBrush = Skin.Of("Hairline"), BorderThickness = new Thickness(1), Margin = new Thickness(0, 0, 0, 8), Cursor = Cursors.Hand,
                Effect = new System.Windows.Media.Effects.DropShadowEffect { BlurRadius = 18, ShadowDepth = 3, Opacity = .45, Color = Colors.Black },
            };
            Action remove = () => notes.Children.Remove(box);
            box.MouseLeftButtonUp += (sender, e) => remove();
            while (notes.Children.Count >= 4) notes.Children.RemoveAt(0);
            notes.Children.Add(box);
            box.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(140)));
            var timer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(seconds > 0 ? seconds : kind == Note.Error ? 6 : 4) };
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
