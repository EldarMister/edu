using System;
using System.Collections.ObjectModel;
using System.Diagnostics;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;

namespace EduPos.Print.Ui
{
    /// <summary>The window. It may be closed at any time: the station lives in <see cref="Shell"/>.</summary>
    partial class MainWindow
    {
        readonly Shell shell;
        readonly Station station;
        readonly Settings settings;
        readonly ObservableCollection<JobView> rows = new ObservableCollection<JobView>();
        readonly DispatcherTimer minute = new DispatcherTimer { Interval = TimeSpan.FromSeconds(20) };
        StatusAction action;
        bool filling;

        internal MainWindow(Shell shell)
        {
            this.shell = shell;
            station = shell.Station;
            settings = shell.Settings;
            filling = true;
            InitializeComponent();
            Theme.Dress(this);
            JobList.ItemsSource = rows;
            PhoneBox.Text = settings.Phone ?? "+996 ";
            SignInSite.Text = settings.Site == Settings.DefaultSite ? "" : new Uri(settings.Site).Host;
            Choose(PaperList, settings.Paper);
            Choose(LengthList, settings.Length);
            Choose(KitchenPaperList, settings.TicketPaper ?? "");
            FillPrinters();
            StartupSwitch.IsChecked = Autostart.Enabled;
            StartupSwitch.IsEnabled = AppPaths.RunsInstalled;
            AwakeSwitch.IsChecked = settings.KeepAwake;
            NotifySwitch.IsChecked = settings.Notify;
            AboutCard.Description = "Версия " + AppPaths.Version + " · " + new Uri(settings.Site).Host;
            filling = false;
            Action changed = () => Dispatcher.BeginInvoke(new Action(ShowState));
            station.Changed += changed;
            minute.Tick += (sender, e) => ShowState();
            minute.Start();
            Closed += (sender, e) => { station.Changed -= changed; minute.Stop(); };
            Loaded += (sender, e) => FocusSignIn();
            ShowState();
        }

        // ---- the state and the journal ----

        void ShowState()
        {
            var signedIn = station.SignedIn;
            var wasSignIn = SignInPage.Visibility == Visibility.Visible;
            SignInPage.Visibility = Visible(!signedIn);
            Pages.Visibility = Visible(signedIn);
            if (!signedIn)
            {
                if (!wasSignIn) FocusSignIn();
                return;
            }
            var status = station.Status();
            var tone = status.Tone.ToString();
            StateBadge.SetResourceReference(Border.BackgroundProperty, tone + "Back");
            StateIcon.SetResourceReference(TextBlock.ForegroundProperty, tone);
            StateIcon.Text = status.Tone == Tone.Ok ? "\uE73E" : status.Tone == Tone.Busy ? "\uE749" : status.Tone == Tone.Off ? "\uE769" : "\uE7BA";
            SetText(StateTitle, status.Title);
            SetText(StateText, status.Text);
            action = status.Action;
            // Pausing makes sense only while something can be printed.
            var pausable = ((station.Register != null && !string.IsNullOrEmpty(settings.Printer)) || station.KitchenHere.Count > 0) && !settings.Paused;
            StateButton.Visibility = Visible(action != StatusAction.None || pausable);
            StateButton.Content = action == StatusAction.ChoosePrinter ? "Выбрать принтер" : action == StatusAction.Resume ? "Продолжить" : "Пауза";
            StateButton.SetResourceReference(StyleProperty, action == StatusAction.None ? typeof(Button) : (object)"AccentButton");

            CafeText.Text = station.Cafe ?? "EDU POS";
            EmployeeText.Text = settings.EmployeeName;
            RegisterText.Text = station.Register ?? "—";
            PrinterText.Text = string.IsNullOrEmpty(settings.Printer) ? "Не выбран" : settings.Printer;
            PrinterCard.Description = string.IsNullOrEmpty(settings.Printer) ? "Выберите принтер, на котором печатать чеки." : station.PrinterNow.Problem ?? (station.PrinterNow.ToFile ? "Не печатает на бумаге: сохраняет чеки в «Документы» → «EDU POS» → «Чеки»." : "Windows считает его готовым. Проверьте пробной печатью.");
            AccountCard.Header = settings.EmployeeName;
            AccountCard.Description = string.Join(" · ", new[] { settings.Phone, station.Cafe }.Where(part => !string.IsNullOrEmpty(part)));

            ShowKitchen();
            var jobs = station.Jobs();
            JobView.Sync(rows, jobs);
            EmptyJournal.Visibility = Visible(rows.Count == 0);
            var today = jobs.Where(job => job.Time.Date == DateTime.Today).ToList();
            var failed = today.Count(job => job.State == JobState.Failed);
            TodayText.Text = today.Count(job => job.State == JobState.Printed) + (failed > 0 ? " · ошибок: " + failed : "");
        }

        /// <summary>A screen reader announces a text when it is set, so the same one is not set again.</summary>
        static void SetText(TextBlock block, string text)
        {
            if (block.Text != text) block.Text = text;
        }

        static Visibility Visible(bool on) { return on ? Visibility.Visible : Visibility.Collapsed; }

        void OnStateButton(object sender, RoutedEventArgs e)
        {
            if (action == StatusAction.ChoosePrinter) Nav.SelectedIndex = 1;
            else shell.SetPaused(!settings.Paused);
        }

        void OnJobAction(object sender, RoutedEventArgs e)
        {
            var id = (string)((Button)sender).Tag;
            var row = rows.FirstOrDefault(item => item.Id == id);
            if (row == null) return;
            if (row.State == JobState.Waiting) station.Cancel(id);
            else station.Retry(id);
        }

        void OnNavigate(object sender, SelectionChangedEventArgs e)
        {
            if (HomePage == null || PrinterPage == null || SettingsPage == null) return;
            HomePage.Visibility = Visible(Nav.SelectedIndex == 0);
            PrinterPage.Visibility = Visible(Nav.SelectedIndex == 1);
            SettingsPage.Visibility = Visible(Nav.SelectedIndex == 2);
            if (Nav.SelectedIndex == 1) ShowPreview();
            if (Nav.SelectedIndex == 2) StartupSwitch.IsChecked = Autostart.Enabled;
        }

        // ---- signing in ----

        void FocusSignIn()
        {
            if (station.SignedIn) return;
            Dispatcher.BeginInvoke(new Action(() =>
            {
                if (string.IsNullOrEmpty(settings.Phone)) { PhoneBox.Focus(); PhoneBox.CaretIndex = PhoneBox.Text.Length; }
                else PasswordField.Focus();
            }), DispatcherPriority.Input);
        }

        async void OnSignIn(object sender, RoutedEventArgs e)
        {
            var phone = PhoneBox.Text.Trim();
            var password = PasswordField.Password;
            if (phone.Count(char.IsDigit) < 6) { SignInError("Введите телефон"); PhoneBox.Focus(); return; }
            if (password.Length == 0) { SignInError("Введите пароль"); PasswordField.Focus(); return; }
            SignInError(null);
            SignInButton.IsEnabled = false;
            SignInButton.Content = "Входим…";
            try
            {
                await Task.Run(() => station.SignIn(phone, password));
                PasswordField.Clear();
                FillPrinters();
                Nav.SelectedIndex = 0;
            }
            catch (ApiException error)
            {
                SignInError(error.Message);
                if (error.Status == 401) { PasswordField.Clear(); PasswordField.Focus(); }
            }
            catch (Exception error)
            {
                Log.Error("sign in", error);
                SignInError("Не удалось войти. Попробуйте ещё раз");
            }
            finally
            {
                SignInButton.IsEnabled = true;
                SignInButton.Content = "Войти";
            }
        }

        void SignInError(string text)
        {
            SignInProblem.Visibility = Visible(text != null);
            SignInProblemText.Text = text;
        }

        void OnSignOut(object sender, RoutedEventArgs e)
        {
            var answer = MessageBox.Show(this, "Чеки перестанут печататься, пока кто-нибудь не войдёт снова.\n\nВыйти?", AppPaths.AppName,
                MessageBoxButton.YesNo, MessageBoxImage.Question, MessageBoxResult.No);
            if (answer == MessageBoxResult.Yes) station.SignOut();
        }

        // ---- the printer ----

        void FillPrinters()
        {
            var was = filling;
            filling = true;
            var names = Printers.Names();
            if (!string.IsNullOrEmpty(settings.Printer) && !names.Contains(settings.Printer)) names.Insert(0, settings.Printer);
            if (!names.SequenceEqual(PrinterList.Items.Cast<string>()))
            {
                PrinterList.Items.Clear();
                foreach (var name in names) PrinterList.Items.Add(name);
            }
            PrinterList.SelectedItem = settings.Printer;
            filling = was;
        }

        void OnPrintersOpened(object sender, EventArgs e) { FillPrinters(); }

        async void OnPrinterChosen(object sender, SelectionChangedEventArgs e)
        {
            var name = PrinterList.SelectedItem as string;
            if (filling || name == null || name == settings.Printer) return;
            TestText.Visibility = Visibility.Collapsed;
            await Task.Run(() => station.SetPrinter(name));
            ShowPreview();
        }

        // ---- the cooks' tickets ----

        const string NotHere = "Не печатать здесь";
        string kitchenShown;

        /// <summary>One card for every station that waits for paper: which printer stands there.</summary>
        void ShowKitchen()
        {
            var stations = station.TicketStations;
            KitchenPart.Visibility = Visible(stations.Count > 0);
            var key = string.Join("\n", stations.Select(item => item.Id + "|" + item.Name));
            if (key == kitchenShown) return;
            kitchenShown = key;
            KitchenCards.Children.Clear();
            foreach (var item in stations)
            {
                var one = item;
                var list = new ComboBox { Width = 250 };
                System.Windows.Automation.AutomationProperties.SetName(list, "Принтер бегунков: " + one.Name);
                var test = new Button { Content = "Проба", Margin = new Thickness(8, 0, 0, 0) };
                Action fill = () =>
                {
                    var printer = KitchenTickets.PrinterOf(settings, one.Id);
                    var names = Printers.Names();
                    if (printer != null && !names.Contains(printer)) names.Insert(0, printer);
                    names.Insert(0, NotHere);
                    filling = true;
                    list.Items.Clear();
                    foreach (var name in names) list.Items.Add(name);
                    list.SelectedItem = printer ?? NotHere;
                    filling = false;
                    test.IsEnabled = printer != null;
                };
                fill();
                list.DropDownOpened += (sender, e) => fill();
                list.SelectionChanged += (sender, e) =>
                {
                    var name = list.SelectedItem as string;
                    if (filling || name == null) return;
                    station.Tickets.Choose(one.Id, name == NotHere ? null : name);
                    test.IsEnabled = name != NotHere;
                    KitchenTestText.Visibility = Visibility.Collapsed;
                    ShowState();
                };
                test.Click += async (sender, e) =>
                {
                    test.IsEnabled = false;
                    KitchenResult("Печатаем…", "Muted");
                    var printer = KitchenTickets.PrinterOf(settings, one.Id);
                    var problem = await station.Tickets.Deliver(KitchenTickets.Sample(one.Name, DateTime.Now.ToString("dd.MM.yyyy, HH:mm")), printer, System.Threading.CancellationToken.None);
                    KitchenResult(problem == null ? "Принтер принял бегунок. Проверьте, что он вышел на кухне." : problem + ". Проверьте принтер «" + printer + "» и попробуйте ещё раз.", problem == null ? "Ok" : "Error");
                    test.IsEnabled = true;
                };
                var controls = new StackPanel { Orientation = Orientation.Horizontal };
                controls.Children.Add(list);
                controls.Children.Add(test);
                KitchenCards.Children.Add(new SettingCard
                {
                    Icon = "\uED56", Header = one.Name, Content = controls,
                    Description = one.OrderMode == "tickets" ? "Повара работают по бегункам, без планшета." : "Повара видят заказы на планшете и на бумаге.",
                });
            }
        }

        void KitchenResult(string text, string brush)
        {
            KitchenTestText.Text = text;
            KitchenTestText.SetResourceReference(TextBlock.ForegroundProperty, brush);
            KitchenTestText.Visibility = Visibility.Visible;
        }

        void OnKitchenPaperChosen(object sender, SelectionChangedEventArgs e)
        {
            if (filling) return;
            var paper = (string)((ComboBoxItem)KitchenPaperList.SelectedItem).Tag;
            settings.TicketPaper = paper == "" ? null : paper;
            settings.Save();
        }

        void OnPaperChosen(object sender, SelectionChangedEventArgs e)
        {
            if (filling) return;
            settings.Paper = (string)((ComboBoxItem)PaperList.SelectedItem).Tag;
            settings.Save();
            ShowPreview();
        }

        void OnLengthChosen(object sender, SelectionChangedEventArgs e)
        {
            if (filling) return;
            settings.Length = (string)((ComboBoxItem)LengthList.SelectedItem).Tag;
            settings.Save();
        }

        static void Choose(ComboBox list, string tag)
        {
            list.SelectedItem = list.Items.Cast<ComboBoxItem>().FirstOrDefault(item => (string)item.Tag == tag) ?? list.Items[0];
        }

        ReceiptDocument Sample()
        {
            return ReceiptDocument.Test(station.Cafe, station.Register, settings.Printer, DateTime.Now.ToString("dd.MM.yyyy, HH:mm"));
        }

        async void ShowPreview()
        {
            var sample = Sample();
            var printer = settings.Printer;
            var scale = (float)VisualTreeHelper.GetDpi(this).DpiScaleX;
            try
            {
                var source = await Task.Run(() => ReceiptPicture.Source(sample,
                    Math.Min(Printers.PaperWidth(settings), string.IsNullOrEmpty(printer) ? float.MaxValue : Printers.Reach(printer)), scale));
                Preview.Source = source;
            }
            catch (Exception error)
            {
                Log.Error("preview", error);
            }
        }

        async void OnTest(object sender, RoutedEventArgs e)
        {
            if (string.IsNullOrEmpty(settings.Printer)) { TestResult("Сначала выберите принтер.", "Warning"); return; }
            TestButton.IsEnabled = false;
            var sample = Sample();
            try
            {
                TestResult("Печатаем…", "Muted");
                var delivery = await station.Test(sample);
                if (delivery.File != null) TestResult("Этот принтер не печатает на бумаге. Чек сохранён в файл: " + delivery.File, "Warning");
                else if (delivery.Problem != null) TestResult(delivery.Problem + ". Проверьте, что принтер включён и подключён, и попробуйте ещё раз.", "Error");
                else TestResult("Принтер принял чек. Проверьте, что он вышел целиком.", "Ok");
            }
            catch (Exception error)
            {
                Log.Error("test print", error);
                TestResult("Не удалось напечатать: " + error.Message, "Error");
            }
            finally
            {
                TestButton.IsEnabled = true;
            }
        }

        void TestResult(string text, string brush)
        {
            TestText.Text = text;
            TestText.SetResourceReference(TextBlock.ForegroundProperty, brush);
            TestText.Visibility = Visibility.Visible;
        }

        /// <summary>The settings window of the printer's own driver: paper, cutter, darkness.</summary>
        void OnDriver(object sender, RoutedEventArgs e)
        {
            if (string.IsNullOrEmpty(settings.Printer)) { TestResult("Сначала выберите принтер.", "Warning"); return; }
            Open("rundll32.exe", "printui.dll,PrintUIEntry /e /n \"" + settings.Printer + "\"");
        }

        static void Open(string file, string arguments = "")
        {
            try { using (Process.Start(new ProcessStartInfo(file, arguments) { UseShellExecute = true })) { } }
            catch (Exception error) { Log.Error("open " + file, error); }
        }

        // ---- settings ----

        void OnStartup(object sender, RoutedEventArgs e)
        {
            try { Autostart.Set(StartupSwitch.IsChecked == true); }
            catch (Exception error) { Log.Error("autostart", error); }
            StartupSwitch.IsChecked = Autostart.Enabled;
        }

        void OnAwake(object sender, RoutedEventArgs e)
        {
            settings.KeepAwake = AwakeSwitch.IsChecked == true;
            settings.Save();
            shell.KeepAwake();
        }

        void OnNotify(object sender, RoutedEventArgs e)
        {
            settings.Notify = NotifySwitch.IsChecked == true;
            settings.Save();
        }

        async void OnUpdate(object sender, RoutedEventArgs e)
        {
            UpdateButton.IsEnabled = false;
            AboutCard.Description = "Проверяем…";
            var answer = await Task.Run(() => shell.Updater.Check());
            AboutCard.Description = "Версия " + AppPaths.Version + " · " + answer;
            UpdateButton.IsEnabled = true;
        }

        void OnLog(object sender, RoutedEventArgs e) { Open(Log.FilePath); }
    }
}
