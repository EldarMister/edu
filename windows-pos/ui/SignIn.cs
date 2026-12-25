using System;
using System.Diagnostics;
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
    /// The entry to the till: the phone and the password, or — on a till that was locked — the employee's own tile and
    /// their PIN (frontend/src/features/auth: LoginPage.tsx, TerminalLockScreen.tsx).
    /// </summary>
    sealed class SignIn
    {
        const int PinLength = 4;
        readonly App app;
        readonly Shell shell;

        // The phone and the password.
        readonly TextBox phone;
        readonly PasswordBox password;
        /// <summary>The password in letters, while the eye is open.</summary>
        readonly TextBox seen;
        string error;
        bool busy, shows;

        // The PIN.
        PinStaff[] staff;
        PinStaff selected;
        string pin = "", staffProblem;
        bool asked;
        /// <summary>The list came from this computer: the server was silent.</summary>
        bool alone;

        public SignIn(App app)
        {
            this.app = app;
            shell = app.Shell;
            phone = Edu.Page(new TextBox { Text = app.Settings.Phone ?? "", MaxLength = 20, Tag = "digits" });
            password = Edu.Page(new PasswordBox { MaxLength = 128 });
            seen = Edu.Page(new TextBox { MaxLength = 128 });
            password.Padding = seen.Padding = new Thickness(12, 0, 42, 0);
            password.PasswordChanged += (sender, e) => { if (!shows) seen.Text = password.Password; };
            seen.TextChanged += (sender, e) => { if (shows) password.Password = seen.Text; };
            phone.Loaded += (sender, e) => { if (System.Windows.Input.Keyboard.FocusedElement is TextBox || System.Windows.Input.Keyboard.FocusedElement is PasswordBox) return; if (phone.Text.Length > 0) ((Control)(shows ? (Control)seen : password)).Focus(); else phone.Focus(); };
        }

        public FrameworkElement Build(bool locked)
        {
            shell.Keys = locked ? (Func<Key, bool>)PinKey : key => { if (key != Key.Enter) return false; Send(); return true; };
            return locked ? BuildLock() : BuildPassword();
        }

        static Tile Window(Shell shell)
        {
            return new Tile(Kit.Icon("minus", 20), () => shell.WindowState = WindowState.Minimized, Look.Clear).Named(Lang.T("Свернуть")).Hint(Lang.T("Свернуть")).With(tile => { tile.Width = Skin.Bar; tile.Padding = new Thickness(0); tile.Inks("PageLight"); });
        }

        /// <summary>The corner of the entry screens: there is no frame to minimise or close the window with.</summary>
        FrameworkElement Corner()
        {
            if (app.State.Windowed) return new Grid();
            return Kit.Side(0, Window(shell),
                new Tile(Kit.Icon("close", 20), app.AskToQuit, Look.Clear).Named(Lang.T("Закрыть программу")).Hint(Lang.T("Закрыть программу")).With(tile => { tile.Width = Skin.Bar; tile.Padding = new Thickness(0); tile.Inks("PageLight"); }))
                .With(side => { side.HorizontalAlignment = HorizontalAlignment.Right; side.VerticalAlignment = VerticalAlignment.Top; });
        }

        FrameworkElement BuildPassword()
        {
            Kit.Reuse(password);
            Kit.Reuse(seen);
            phone.IsEnabled = !busy;
            var hint = Kit.Text(Lang.T("Введите пароль"), 15, "PageLight").With(text => { text.IsHitTestVisible = false; text.Margin = new Thickness(15, 0, 0, 0); text.VerticalAlignment = VerticalAlignment.Center; });
            hint.SetBinding(UIElement.VisibilityProperty, new System.Windows.Data.Binding("Text.Length") { Source = seen, Converter = new Empty() });
            var secret = new Grid { Height = 44 };
            secret.Children.Add(shows ? (UIElement)seen : password);
            secret.Children.Add(hint);
            secret.Children.Add(new Tile(Kit.Icon(shows ? "eyeoff" : "eye", 18), Peek, Look.Bare).Named(Lang.T(shows ? "Скрыть пароль" : "Показать пароль")).Inks("PageLight", "PageSecond").With(tile => { tile.Width = 44; tile.MinHeight = 0; tile.Padding = new Thickness(0); tile.HorizontalAlignment = HorizontalAlignment.Right; }));

            var form = Kit.Stack(16,
                Labelled("Номер телефона", Kit.Reuse(phone)), Labelled("Пароль", secret),
                error == null ? null : Kit.Wrap(Lang.T(error), 14, "PageDanger").Lead(20 / 14.0),
                Edu.Btn("Войти", Send, Look.First, true, busy).Off(busy),
                app.State.ReadDevice() == null ? null : Edu.Btn("Войти по ПИН-коду", () => app.UsePassword(false), Look.Second).With(tile => { tile.Fill(Skin.Of("PageCard"), Skin.Of("PageText"), false); tile.Ring("PageBorder", 1); }),
                Consent());
            var title = Kit.Text(Lang.T("Вход в систему"), 20, "PageText", true).Lead(1.4).Centered();
            var card = new Border { Child = Kit.Stack(24, title, form), Width = 400, Background = Skin.Of("PageCard"), BorderBrush = Skin.Of("PageBorder"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(16), Padding = new Thickness(32) };
            var page = new StackPanel { VerticalAlignment = VerticalAlignment.Center, HorizontalAlignment = HorizontalAlignment.Center, RenderTransform = new TranslateTransform(0, .25) };
            page.Children.Add(Brand.Word(44));
            page.Children.Add(Kit.Text(Lang.T("Система управления рестораном"), 14, "PageMuted").Lead(20 / 14.0).Centered().At(0, 9, 0, 0));
            page.Children.Add(card.At(0, 32, 0, 0));
            page.Children.Add(Kit.Text(Label, 12, "PageLight").Lead(16 / 12.0).Centered().At(0, 24, 0, 0));
            return Page(page, "PageBack");
        }

        /// <summary>«v1.0.0 · 25.12.2026 15:30»: the version and when this program was made.</summary>
        static readonly string Label = "v" + AppPaths.Version + " · " + System.IO.File.GetLastWriteTime(AppPaths.CurrentExe).ToString("dd.MM.yyyy HH:mm", System.Globalization.CultureInfo.InvariantCulture);

        FrameworkElement Page(FrameworkElement content, string back)
        {
            var grid = new Grid { Background = Skin.Of(back), Margin = new Thickness(0) };
            grid.Children.Add(Kit.Scroll(content).With(scroll => scroll.VerticalContentAlignment = VerticalAlignment.Center));
            grid.Children.Add(Corner());
            return grid;
        }

        static StackPanel Labelled(string name, FrameworkElement field) { return Kit.Stack(6, Kit.Text(Lang.T(name), 14, "PageSecond").Lead(20 / 14.0).With(Kit.Medium), field); }

        /// <summary>«Нажимая «Войти», вы соглашаетесь с политикой конфиденциальности», where the last words open the policy.</summary>
        TextBlock Consent()
        {
            var link = new System.Windows.Documents.Hyperlink(new System.Windows.Documents.Run(Lang.T("политикой конфиденциальности"))) { Foreground = Skin.Of("EduLink"), FontWeight = FontWeights.Medium, TextDecorations = null, Focusable = false, Cursor = Cursors.Hand };
            link.Click += (sender, e) => Browse("/privacy.html");
            link.MouseEnter += (sender, e) => link.TextDecorations = TextDecorations.Underline;
            link.MouseLeave += (sender, e) => link.TextDecorations = null;
            var text = Kit.Wrap("", 12, "PageMuted").Lead(20 / 12.0).Centered();
            text.Inlines.Clear();
            text.Inlines.Add(new System.Windows.Documents.Run(Lang.T("Нажимая «Войти», вы соглашаетесь с") + " "));
            text.Inlines.Add(link);
            return text;
        }

        void Peek()
        {
            var typing = password.IsKeyboardFocused || seen.IsKeyboardFocused;
            shows = !shows;
            seen.Text = password.Password;
            shell.Invalidate();
            if (typing) shell.Later(() => { if (shows) { seen.Focus(); seen.CaretIndex = seen.Text.Length; } else password.Focus(); });
        }

        /// <summary>Seen while there are no letters.</summary>
        sealed class Empty : System.Windows.Data.IValueConverter
        {
            public object Convert(object value, Type target, object parameter, System.Globalization.CultureInfo culture) { return (int)value == 0 ? Visibility.Visible : Visibility.Collapsed; }
            public object ConvertBack(object value, Type target, object parameter, System.Globalization.CultureInfo culture) { throw new NotSupportedException(); }
        }

        void Browse(string page)
        {
            try { Process.Start(new Uri(new Uri(app.Settings.Site), page).ToString()); }
            catch (Exception problem) { Log.Error("browser", problem); }
        }

        async void Send()
        {
            if (busy) return;
            var number = phone.Text.Trim();
            if (number.Length == 0) { error = "Укажите номер телефона"; shell.Invalidate(); return; }
            if (password.Password.Length == 0) { error = "Введите пароль"; shell.Invalidate(); return; }
            await Enter(async () =>
            {
                var answer = await app.Server.Open<LoginAnswer>("auth/login", new Body().With("phone", number).With("password", password.Password));
                // Entered with the password: the rule of own cash shifts is for those who take turns with a PIN.
                app.State.PinUserId = null;
                app.State.Save();
                app.Settings.Phone = number;
                return answer;
            });
        }

        async Task Enter(Func<Task<LoginAnswer>> ask)
        {
            busy = true;
            error = null;
            shell.Invalidate();
            try
            {
                var answer = await ask();
                app.Server.Begin(answer);
                shell.HideKeys();
                await app.Enter(answer.User);
            }
            catch (ServerException refusal)
            {
                error = refusal.Message;
                pin = "";
            }
            catch (Exception problem)
            {
                Log.Error("sign in", problem);
                error = "Произошла ошибка. Попробуйте ещё раз.";
                pin = "";
            }
            busy = false;
            shell.Invalidate();
        }

        // ---- a locked till ----

        async void AskStaff()
        {
            asked = true;
            staffProblem = null;
            var known = app.Offline.Staff();
            try
            {
                if (app.Offline.Away && known.Length > 0) throw new ServerException(0, Offline.NoNetwork);
                staff = await app.Server.Open<PinStaff[]>("auth/terminal/staff", new Body().With("deviceToken", app.State.ReadDevice()), known.Length > 0 ? 6 : 30) ?? new PinStaff[0];
                alone = false;
            }
            catch (ServerException refusal)
            {
                if (refusal.Status == 401)
                {
                    // The till's token ran out or the cafe took every PIN away: only the password is left.
                    app.State.WriteDevice(null);
                    app.UsePassword(true);
                    return;
                }
                alone = refusal.Status == 0 && known.Length > 0;
                if (alone) staff = known;
                else staffProblem = refusal.Message;
            }
            shell.Invalidate();
        }

        /// <summary>The server answers again: it knows everyone who may come in.</summary>
        public void Returned() { if ((alone || staffProblem != null) && selected == null && !busy) AskStaff(); }

        FrameworkElement BuildLock()
        {
            if (!asked) AskStaff();
            var low = shell.ActualHeight <= 560;
            var register = app.State.Register == null ? null : new Border
            {
                BorderBrush = Skin.Of("Ink"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(12), Padding = new Thickness(12, 2, 12, 2), HorizontalAlignment = HorizontalAlignment.Center, Opacity = .8,
                Child = Kit.Text(app.State.Register.Name, 13, null, true).Lead(1.4),
            };
            var head = Kit.Stack(6, Kit.Icon("padlock", 28), register, Kit.Text(Lang.T("Касса заблокирована"), 24, null, true).Lead(1.4).Centered().With(text => text.RenderTransform = new TranslateTransform(0, .4)),
                Kit.Text(Lang.T(selected == null ? "Выберите себя" : "Введите ПИН-код"), 15, "Meta").Lead(1.4).Centered());
            FrameworkElement body;
            if (selected != null) body = BuildPin(low);
            else if (staffProblem != null) body = Kit.Stack(12, Says(staffProblem), Link("Повторить", () => { AskStaff(); shell.Invalidate(); }));
            else if (staff == null) body = Kit.Spinner(20, "Meta");
            else if (staff.Length == 0) body = Says("Ни у кого из сотрудников кассы нет ПИН-кода. Задайте его в карточке сотрудника");
            else
            {
                var fit = Math.Max(1, (int)Math.Floor((Math.Min(940, shell.ActualWidth - 32) + 10) / 230));
                var across = Math.Min(fit, staff.Length);
                body = new Cells(across, staff.Select(employee => (FrameworkElement)new Tile(Kit.Stack(4, Kit.Text(employee.Name, 18).Lead(1.4), string.IsNullOrEmpty(employee.PositionName) ? null : Kit.Text(Lang.T(employee.PositionName), 14, "Meta").Lead(1.4).With(text => text.FontWeight = FontWeights.Normal)),
                    () => { selected = employee; pin = ""; error = null; shell.Invalidate(); }).Named(employee.Name).Left().With(tile => { tile.MinHeight = 88; tile.Padding = new Thickness(16, 12, 16, 12); })), 10)
                    .With(cells => { cells.Width = across * 230 - 10; cells.HorizontalAlignment = HorizontalAlignment.Center; });
            }
            return Page(Kit.Stack(low ? 12 : 20, head, body, Link("Войти по телефону и паролю", () => app.UsePassword(true))).With(stack => { stack.VerticalAlignment = VerticalAlignment.Center; stack.Margin = new Thickness(16, 24, 16, 20); }), "Bg");
        }

        static TextBlock Says(string text) { return Kit.Wrap(Lang.T(text), 15, "Meta").Lead(1.4).Centered(); }

        static Tile Link(string text, Action click)
        {
            return new Tile(Kit.Text(Lang.T(text), 15).Lead(1.4), click, Look.Bare).Named(Lang.T(text)).Inks("LockLink", "LockLinkOver").With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(14, 10, 14, 10); tile.FontWeight = FontWeights.Normal; tile.HorizontalAlignment = HorizontalAlignment.Center; });
        }

        FrameworkElement BuildPin(bool low)
        {
            var dots = Kit.Side(14, Enumerable.Range(0, PinLength).Select(index => (UIElement)new Border
            {
                Width = 16, Height = 16, CornerRadius = new CornerRadius(8), BorderThickness = Kit.Edge(2),
                BorderBrush = Skin.Of(index < pin.Length ? "Accent" : "Ring"), Background = index < pin.Length ? Skin.Of("Accent") : Brushes.Transparent,
            }).ToArray()).With(side => side.HorizontalAlignment = HorizontalAlignment.Center);
            var note = new Border { MinHeight = 22, Child = busy ? Kit.Spinner(20, "LockError") : error == null ? null : Kit.Wrap(Lang.T(error), 15, "LockError").Lead(1.4).Centered() };
            var keys = new System.Collections.Generic.List<FrameworkElement>();
            Action<string, double, Action, bool, string> key = (text, size, press, off, name) => keys.Add(new Tile(Kit.Text(text, size).Lead(1.4), press).Off(off).Named(name ?? text)
                .With(tile => { tile.Width = 88; tile.Height = low ? 54 : 68; tile.Padding = new Thickness(0); tile.ClickMode = ClickMode.Press; tile.Presses("Accent").Fades(.45); }));
            foreach (var digit in "123456789") { var value = digit.ToString(); key(value, 26, () => Press(value), busy, null); }
            key(Lang.T("Назад"), 15, Back, busy, null);
            key("0", 26, () => Press("0"), busy, null);
            key("⌫", 26, Erase, busy || pin.Length == 0, Lang.T("Стереть"));
            // The font a browser takes this sign from.
            ((Tile)keys[keys.Count - 1]).FontFamily = new FontFamily("Segoe UI Symbol");
            return Kit.Stack(14, Kit.Text(selected.Name, 20).Lead(1.4).Centered().With(Kit.Medium), dots, note, new Cells(3, keys, 10).With(pad => { pad.Width = 284; pad.HorizontalAlignment = HorizontalAlignment.Center; }));
        }

        bool PinKey(Key key)
        {
            if (selected == null) return false;
            if (key >= Key.D0 && key <= Key.D9) Press(((int)key - (int)Key.D0).ToString());
            else if (key >= Key.NumPad0 && key <= Key.NumPad9) Press(((int)key - (int)Key.NumPad0).ToString());
            else if (key == Key.Back) Erase();
            else if (key == Key.Escape) Back();
            else return false;
            return true;
        }

        void Back() { selected = null; pin = ""; error = null; shell.Invalidate(); }
        void Erase() { if (!busy && pin.Length > 0) { pin = pin.Substring(0, pin.Length - 1); shell.Invalidate(); } }

        async void Press(string digit)
        {
            if (busy || pin.Length >= PinLength) return;
            pin += digit;
            error = null;
            shell.Invalidate();
            if (pin.Length < PinLength) return;
            var code = pin;
            await Enter(async () =>
            {
                LoginAnswer answer;
                try
                {
                    if (app.Offline.Away && alone) throw new ServerException(0, Offline.NoNetwork);
                    answer = await app.Server.Open<LoginAnswer>("auth/terminal/pin", new Body().With("deviceToken", app.State.ReadDevice()).With("userId", selected.Id).With("pin", code), alone ? 6 : 30);
                    app.Offline.Knew(answer.User, code);
                }
                catch (ServerException refusal)
                {
                    if (refusal.Status != 0 || app.Offline.Staff().All(one => one.Id != selected.Id)) throw;
                    answer = await app.Offline.Unlock(selected.Id, code);
                }
                app.State.PinUserId = answer.User.Id;
                app.State.WriteDevice(answer.DeviceToken ?? app.State.ReadDevice());
                return answer;
            });
        }
    }
}
