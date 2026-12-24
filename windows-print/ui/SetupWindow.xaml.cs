using System;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Windows;

namespace EduPos.Print.Ui
{
    /// <summary>What the downloaded file shows: one step, then the installed program opens.</summary>
    partial class SetupWindow
    {
        bool working;

        public SetupWindow()
        {
            InitializeComponent();
            Theme.Dress(this);
            var installed = Installer.InstalledVersion;
            VersionText.Text = "Версия " + AppPaths.Version;
            if (installed != null)
            {
                InstallButton.Content = installed < AppPaths.Version ? "Обновить" : "Установить заново";
                VersionText.Text += " · установлена " + installed;
                Startup.IsChecked = Autostart.Enabled;
                Desktop.IsChecked = System.IO.File.Exists(Shortcut.OnDesktop);
            }
            Closing += (sender, closing) => closing.Cancel = working;
            Closed += (sender, e) => Application.Current.Shutdown();
        }

        void OnCancel(object sender, RoutedEventArgs e) { Close(); }

        async void OnInstall(object sender, RoutedEventArgs e)
        {
            bool desktop = Desktop.IsChecked == true, startup = Startup.IsChecked == true;
            Show(true, null);
            try
            {
                await Task.Run(() => Installer.Install(desktop, startup));
                Process.Start(new ProcessStartInfo(AppPaths.InstalledExe, AppPaths.Arguments("")) { UseShellExecute = false });
                working = false;
                Close();
            }
            catch (Exception error)
            {
                Log.Error("install", error);
                Show(false, "Не удалось установить. " + error.Message);
            }
        }

        void Show(bool busy, string problem)
        {
            working = busy;
            Progress.Visibility = busy ? Visibility.Visible : Visibility.Collapsed;
            Choice.Visibility = busy ? Visibility.Collapsed : Visibility.Visible;
            Buttons.Visibility = busy ? Visibility.Collapsed : Visibility.Visible;
            Problem.Visibility = problem == null ? Visibility.Collapsed : Visibility.Visible;
            ProblemText.Text = problem;
        }
    }
}
