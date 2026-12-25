using System;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>What the downloaded file shows: one step, then the installed till opens.</summary>
    sealed class SetupWindow : Window
    {
        readonly Version installed = Installer.InstalledVersion;
        bool startup = true, desktop = true, working;
        string problem;

        public SetupWindow()
        {
            if (installed != null)
            {
                startup = Autostart.Enabled;
                desktop = System.IO.File.Exists(Shortcut.OnDesktop);
            }
            Title = "Установка " + AppPaths.AppName;
            Icon = BitmapFrame.Create(new Uri("pack://application:,,,/assets/app.ico"));
            Width = 540;
            SizeToContent = SizeToContent.Height;
            ResizeMode = ResizeMode.CanMinimize;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            FontFamily = Skin.Font;
            FontSize = 15;
            UseLayoutRounding = true;
            Background = Skin.Of("Dialog");
            Foreground = Skin.Of("Ink");
            SourceInitialized += (sender, e) => Native.DarkTitle(new System.Windows.Interop.WindowInteropHelper(this).Handle, true);
            Closing += (sender, e) => e.Cancel = working;
            Closed += (sender, e) => Application.Current.Shutdown();
            Draw();
        }

        void Draw()
        {
            var logo = new Image { Source = new BitmapImage(new Uri("pack://application:,,,/assets/mark.png")), Width = 56, Height = 56 };
            RenderOptions.SetBitmapScalingMode(logo, BitmapScalingMode.HighQuality);
            var version = "Версия " + AppPaths.Version + (installed == null ? "" : " · установлена " + installed);
            Func<string, bool, Action, Tile> option = (text, on, turn) => new Tile(Kit.Row(12, 24, on ? Kit.Icon("check", 22, "Green") : (FrameworkElement)new Border(), "*", Kit.Text(text, 16)), () => { turn(); Draw(); }, Look.Dialog).Left();
            var body = working
                ? Kit.Stack(14, Kit.Text("Устанавливаем…", 16), Kit.Spinner(30))
                : Kit.Stack(14, Kit.Wrap("Касса откроется на весь экран и будет обновляться сама. Пароль администратора не нужен.", 16, "Soft"),
                    Dialog.TileList(new[] { option("Запускать вместе с Windows", startup, () => startup = !startup), option("Добавить значок на рабочий стол", desktop, () => desktop = !desktop) }),
                    problem == null ? null : Kit.Wrap(problem, 15, "Error"),
                    Dialog.Buttons("Отмена", Close, installed == null ? "Установить" : installed < AppPaths.Version ? "Обновить" : "Установить заново", Install, Look.Green));
            Content = Kit.Stack(24, Kit.Side(16, logo, Kit.Stack(2, Kit.Text(AppPaths.AppName, 24, null, true), Kit.Text(version, 14, "Muted"))), body).At(30);
        }

        async void Install()
        {
            working = true;
            problem = null;
            Draw();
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
                working = false;
                problem = "Не удалось установить. " + error.Message;
                Draw();
            }
        }
    }
}
