using System;
using System.Diagnostics;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>
    /// The entry to the till: the phone and the password, or — on a till that was locked — the employee's own tile and
    /// their PIN (frontend/src/features/auth/TerminalLockScreen.tsx).
    /// </summary>
    sealed class SignIn
    {
        const int PinLength = 4;
        readonly App app;
        readonly Shell shell;

        // The phone and the password.
        readonly TextBox phone;
        readonly Grid phoneField;
        readonly PasswordBox password;
        string error;
        bool busy;

        // The PIN.
        PinStaff[] staff;
        PinStaff selected;
        string pin = "", staffProblem;
        bool asked;

        public SignIn(App app)
        {
            this.app = app;
            shell = app.Shell;
            phone = Kit.Input(app.Settings.Phone, text => { });
            phone.MaxLength = 20;
            phone.Tag = "digits";
            phoneField = Kit.Hinted(phone, "+996 700 123 456");
            password = Kit.Field(new PasswordBox { MaxLength = 128 });
            phone.Loaded += (sender, e) => { if (phone.Text.Length > 0) password.Focus(); else phone.Focus(); };
        }

        public FrameworkElement Build(bool locked)
        {
            shell.Keys = locked ? (Func<Key, bool>)PinKey : key => { if (key != Key.Enter) return false; Send(); return true; };
            return locked ? BuildLock() : BuildPassword();
        }

        static Tile Window(Shell shell)
        {
            return new Tile(Kit.Icon("minus", 20), () => shell.WindowState = WindowState.Minimized, Look.Clear).Named(Lang.T("Свернуть")).Hint(Lang.T("Свернуть")).With(tile => { tile.Width = Skin.Bar; tile.Padding = new Thickness(0); });
        }

        /// <summary>The corner of the entry screens: there is no frame to minimise or close the window with.</summary>
        FrameworkElement Corner()
        {
            if (app.State.Windowed) return new Grid();
            return Kit.Side(4, Window(shell),
                new Tile(Kit.Icon("close", 22), app.AskToQuit, Look.Clear).Named(Lang.T("Закрыть программу")).Hint(Lang.T("Закрыть программу")).With(tile => { tile.Width = Skin.Bar; tile.Padding = new Thickness(0); }))
                .With(side => { side.HorizontalAlignment = HorizontalAlignment.Right; side.VerticalAlignment = VerticalAlignment.Top; side.Margin = new Thickness(8); });
        }

        FrameworkElement BuildPassword()
        {
            Kit.Reuse(password);
            phone.IsEnabled = password.IsEnabled = !busy;
            var logo = new Image { Source = new BitmapImage(new Uri("pack://application:,,,/assets/mark.png")), Width = 72, Height = 72 };
            RenderOptions.SetBitmapScalingMode(logo, BitmapScalingMode.HighQuality);
            var card = Kit.Stack(14,
                Kit.Text(Lang.T("Вход в кассу"), 22, null, true).Centered(),
                Kit.Stack(6, Kit.Text(Lang.T("Номер телефона"), 14, "Muted"), Kit.Reuse(phoneField)),
                Kit.Stack(6, Kit.Text(Lang.T("Пароль"), 14, "Muted"), password),
                error == null ? null : Kit.Wrap(Lang.T(error), 15, "Error"),
                (busy ? new Tile(Kit.Spinner(22, "White"), null, Look.Green) : new Tile(Lang.T("Войти"), Send, Look.Green)).Size(18).Off(busy).With(tile => tile.MinHeight = 58),
                app.State.ReadDevice() == null ? null : new Tile(Lang.T("Войти по ПИН-коду"), () => app.UsePassword(false)).Size(16),
                Kit.Stack(0, Kit.Link(Lang.T("Клавиатура на экране"), () => shell.ShowKeys(password.IsKeyboardFocused || phone.Text.Length > 0 ? (Control)password : phone)),
                    Kit.Link(Lang.T("Политика конфиденциальности"), () => Browse("/privacy.html"))).With(line => line.HorizontalAlignment = HorizontalAlignment.Center));
            var box = Kit.Box(card, "Dark", 28, 8).With(border => { border.Width = 420; border.Padding = new Thickness(28, 26, 28, 18); });
            var page = Kit.Stack(22, logo, box, Kit.Text(AppPaths.AppName + " " + AppPaths.Version, 13, "Muted").Centered()).With(stack => { stack.VerticalAlignment = VerticalAlignment.Center; stack.HorizontalAlignment = HorizontalAlignment.Center; });
            var grid = new Grid();
            grid.Children.Add(Kit.Scroll(new Grid { Children = { page }, MinHeight = 0 }).With(scroll => scroll.VerticalContentAlignment = VerticalAlignment.Center));
            grid.Children.Add(Corner());
            return grid;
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
            try
            {
                staff = await app.Server.Open<PinStaff[]>("auth/terminal/staff", new Body().With("deviceToken", app.State.ReadDevice())) ?? new PinStaff[0];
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
                staffProblem = refusal.Message;
            }
            shell.Invalidate();
        }

        FrameworkElement BuildLock()
        {
            if (!asked) AskStaff();
            var register = app.State.Register == null ? null : new Border
            {
                BorderBrush = Skin.Of("Muted"), BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(14), Padding = new Thickness(12, 3, 12, 3), HorizontalAlignment = HorizontalAlignment.Center,
                Child = Kit.Text(app.State.Register.Name, 13, null, true),
            };
            var head = Kit.Stack(8, Kit.Icon("padlock", 30), register, Kit.Text(Lang.T("Касса заблокирована"), 24, null, true).Centered(),
                Kit.Text(Lang.T(selected == null ? "Выберите себя" : "Введите ПИН-код"), 15, "Meta").Centered());
            FrameworkElement body;
            if (selected != null) body = BuildPin();
            else if (staffProblem != null) body = Kit.Stack(12, Kit.Wrap(Lang.T(staffProblem), 16, "Meta").Centered(), Kit.Link(Lang.T("Повторить"), () => { AskStaff(); shell.Invalidate(); }).With(link => link.HorizontalAlignment = HorizontalAlignment.Center));
            else if (staff == null) body = Kit.Spinner(32);
            else if (staff.Length == 0) body = Kit.Wrap(Lang.T("Ни у кого из сотрудников кассы нет ПИН-кода. Задайте его в карточке сотрудника"), 16, "Meta").Centered().With(text => text.MaxWidth = 460);
            else
            {
                var tiles = new WrapPanel { HorizontalAlignment = HorizontalAlignment.Center, MaxWidth = 940 };
                foreach (var employee in staff)
                {
                    tiles.Children.Add(new Tile(Kit.Stack(4, Kit.Text(employee.Name, 18), string.IsNullOrEmpty(employee.PositionName) ? null : Kit.Text(Lang.T(employee.PositionName), 14, "Meta")),
                        () => { selected = employee; pin = ""; error = null; shell.Invalidate(); }).Named(employee.Name).Left().At(5).With(tile => { tile.Width = 215; tile.MinHeight = 88; tile.Padding = new Thickness(16, 10, 16, 10); }));
                }
                body = tiles;
            }
            var page = Kit.Stack(22, head, body, Kit.Link(Lang.T("Войти по телефону и паролю"), () => app.UsePassword(true)).With(link => link.HorizontalAlignment = HorizontalAlignment.Center))
                .With(stack => { stack.VerticalAlignment = VerticalAlignment.Center; stack.Margin = new Thickness(16); });
            var grid = new Grid();
            grid.Children.Add(Kit.Scroll(page).With(scroll => scroll.VerticalContentAlignment = VerticalAlignment.Center));
            grid.Children.Add(Corner());
            return grid;
        }

        FrameworkElement BuildPin()
        {
            var dots = Kit.Side(14, Enumerable.Range(0, PinLength).Select(index => (UIElement)new Border
            {
                Width = 16, Height = 16, CornerRadius = new CornerRadius(8), BorderThickness = new Thickness(2),
                BorderBrush = Skin.Of(index < pin.Length ? "Accent" : "Ring"), Background = index < pin.Length ? Skin.Of("Accent") : Brushes.Transparent,
            }).ToArray()).With(side => side.HorizontalAlignment = HorizontalAlignment.Center);
            var note = new Border { MinHeight = 24, Child = busy ? Kit.Spinner(20) : error == null ? null : Kit.Wrap(Lang.T(error), 15, "Error").Centered() };
            var pad = new System.Windows.Controls.Primitives.UniformGrid { Columns = 3, HorizontalAlignment = HorizontalAlignment.Center };
            Action<object, Action, bool, string> key = (content, press, off, name) => pad.Children.Add(new Tile(content, press).Size(26).Off(off).At(5)
                .With(tile => { tile.Width = 88; tile.Height = 68; tile.Padding = new Thickness(0); tile.ClickMode = ClickMode.Press; if (name != null) tile.Named(name); }));
            foreach (var digit in "123456789") { var value = digit.ToString(); key(value, () => Press(value), busy, null); }
            key(Kit.Text(Lang.T("Назад"), 15), Back, busy, Lang.T("Назад"));
            key("0", () => Press("0"), busy, null);
            key(Kit.Icon("back", 26), Erase, busy || pin.Length == 0, Lang.T("Стереть"));
            return Kit.Stack(14, Kit.Text(selected.Name, 20).Centered(), dots, note, pad);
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
                var answer = await app.Server.Open<LoginAnswer>("auth/terminal/pin", new Body().With("deviceToken", app.State.ReadDevice()).With("userId", selected.Id).With("pin", code));
                app.State.PinUserId = answer.User.Id;
                app.State.WriteDevice(answer.DeviceToken ?? app.State.ReadDevice());
                return answer;
            });
        }
    }
}
