using System;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>
    /// A window over the till: a heading, a body that scrolls when it is long, and tiles at the bottom. Its parts are built
    /// anew by Draw; a field for text is made once and handed back with Kit.Reuse, so what is typed and the caret stay.
    /// </summary>
    sealed class Dialog
    {
        readonly Shell shell;
        readonly ContentControl holder = new ContentControl { Focusable = false };
        ScrollViewer scroll;
        double offset;

        public string Title;
        public double Width = 560;
        /// <summary>Takes the whole till instead of its content's size.</summary>
        public bool Fill;
        public Func<FrameworkElement> Body, Footer;
        /// <summary>Between the heading and the body, outside of the scrolling.</summary>
        public Func<FrameworkElement> Top;
        /// <summary>The body takes care of its own size and scrolling.</summary>
        public bool Fixed;
        /// <summary>Keys of a real keyboard. True — taken.</summary>
        public Func<Key, bool> Keys;
        public Action Closed;
        public string Error;
        /// <summary>Waits for the server: it cannot be closed or sent again.</summary>
        public bool Busy { get; private set; }
        /// <summary>Whatever comes from outside (an order that has changed) shows here too.</summary>
        public bool Lives = true;
        public bool IsOpen { get { return shell.IsOpen(this); } }

        public Dialog(Shell shell, string title) { this.shell = shell; Title = title; }

        public FrameworkElement View { get; private set; }

        public Dialog Open()
        {
            var box = new Border
            {
                Background = Skin.Of("Dialog"), CornerRadius = new CornerRadius(8), Child = holder, Margin = new Thickness(Fill ? 0 : 20), ClipToBounds = true,
                HorizontalAlignment = Fill ? HorizontalAlignment.Stretch : HorizontalAlignment.Center, VerticalAlignment = Fill ? VerticalAlignment.Stretch : VerticalAlignment.Center,
            };
            if (Fill) box.CornerRadius = new CornerRadius(0);
            var back = new Grid { Background = Skin.Of("Shade") };
            // A touch beside the window closes it, as everywhere on the till.
            back.MouseLeftButtonDown += (sender, e) => { if (e.OriginalSource == back) Close(); };
            back.Children.Add(box);
            if (!Fill) back.SizeChanged += (sender, e) => { box.MaxHeight = Math.Max(200, back.ActualHeight - 40); box.Width = Math.Min(Width, Math.Max(300, back.ActualWidth - 40)); };
            View = back;
            Draw();
            shell.Push(this);
            return this;
        }

        public void Draw()
        {
            if (View == null) return;
            var focused = System.Windows.Input.Keyboard.FocusedElement as Control;
            if (scroll != null) offset = scroll.VerticalOffset;
            var body = Body();
            var close = new Tile(Kit.Icon("close", 24), Close, Look.Clear).Named(Lang.T("Закрыть")).Off(Busy).With(tile => { tile.Width = Skin.Bar; tile.Padding = new Thickness(0); });
            var title = Kit.Row(8, "*", Kit.Text(Title, 20, null, true).At(6, 0, 0, 0), "Auto", close).At(16, 8, 8, 0);
            FrameworkElement content = body;
            scroll = null;
            if (!Fixed)
            {
                scroll = Kit.Scroll(body.At(20, 6, 20, 16));
                var kept = offset;
                scroll.Loaded += (sender, e) => { if (kept > 0) ((ScrollViewer)sender).ScrollToVerticalOffset(kept); };
                content = scroll;
            }
            else body.Margin = new Thickness(20, 6, 20, 16);
            var error = Error == null ? null : Kit.Wrap(Lang.T(Error), 15, "Error").At(20, 0, 20, 14);
            var footer = Footer == null ? null : Footer();
            if (footer != null) { footer.Margin = new Thickness(20, 0, 20, 20); footer.IsEnabled = !Busy; }
            var top = Top == null ? null : Top();
            if (top != null) top.Margin = new Thickness(20, 6, 20, 6);
            var all = Kit.Column(0, "Auto", title, "Auto", top, "*", content, "Auto", error, "Auto", footer);
            TextBlock.SetForeground(all, Skin.Of("Ink"));
            if (Busy) body.IsEnabled = false;
            holder.Content = all;
            // The field someone is typing into keeps the caret through the redrawing.
            if (focused != null && focused.IsVisible && IsOpen) focused.Focus();
        }

        public void Close()
        {
            if (Busy) return;
            if (!shell.Pop(this)) return;
            Closed?.Invoke();
        }

        /// <summary>Asks the server; a refusal is written in the window and leaves it open.</summary>
        public async void Run(Func<Task> action)
        {
            if (Busy) return;
            Busy = true;
            Error = null;
            Draw();
            try
            {
                await action();
            }
            catch (ServerException error)
            {
                Error = error.Message;
            }
            catch (Exception error)
            {
                Log.Error(Title, error);
                Error = "Произошла ошибка. Попробуйте ещё раз.";
            }
            finally
            {
                Busy = false;
                if (IsOpen) Draw();
            }
        }

        /// <summary>«Отмена» and the one tile the window is for.</summary>
        public static FrameworkElement Buttons(string no, Action onNo, string yes, Action onYes, Look look = Look.Accent, bool off = false, bool busy = false)
        {
            return Kit.Row(Skin.Gap, "*", no == null ? null : new Tile(Lang.T(no), onNo, Look.Dialog).Size(16),
                "*", (busy ? new Tile(Kit.Spinner(22, "White"), null, look).Named(Lang.T(yes)) : new Tile(Lang.T(yes), onYes, look)).Size(16).Off(off || busy));
        }

        /// <summary>A question with two answers.</summary>
        public static Dialog Ask(Shell shell, string title, string text, string yes, Action onYes, Look look = Look.Accent, string no = "Отмена")
        {
            var dialog = new Dialog(shell, Lang.T(title));
            dialog.Body = () => Kit.Wrap(text, 16, "Soft");
            dialog.Footer = () => Buttons(no, dialog.Close, yes, () => { dialog.Close(); onYes(); }, look);
            return dialog.Open();
        }

        /// <summary>One of a list: each a large tile, the chosen one blue.</summary>
        public static Dialog Choose<T>(Shell shell, string title, System.Collections.Generic.IEnumerable<T> items, Func<T, string> name, Func<T, bool> chosen, Action<T> pick, double width = 560)
        {
            var dialog = new Dialog(shell, Lang.T(title)) { Width = width };
            dialog.Body = () => TileList(System.Linq.Enumerable.Select(items, item => new Tile(Kit.Wrap(name(item), 16), () => { dialog.Close(); pick(item); }, chosen(item) ? Look.Accent : Look.Dialog).Left()));
            return dialog.Open();
        }

        public static StackPanel TileList(System.Collections.Generic.IEnumerable<Tile> tiles)
        {
            var list = System.Linq.Enumerable.ToList(tiles);
            for (var index = 0; index < list.Count; index++)
            {
                double top = index == 0 ? Skin.Radius : 0, bottom = index == list.Count - 1 ? Skin.Radius : 0;
                list[index].Corners = new CornerRadius(top, top, bottom, bottom);
                list[index].MinHeight = Math.Max(list[index].MinHeight, 56);
            }
            return Kit.Stack(2, list);
        }
    }
}
