using System;
using System.IO;
using System.Linq;
using System.Windows;
using EduPos.Print;

namespace EduPos.Till
{
    static class Program
    {
        static readonly DateTime Started = DateTime.UtcNow;

        /// <summary>
        /// Without arguments: installs itself, or opens the installed till.
        /// --updated     the new version takes over from the old one that is closing;
        /// --uninstall   from the list of installed programs;
        /// --portable папка  for the developers: runs from where it is, or installs into that folder with --setup.
        /// --background, which Windows starts it with, changes nothing: a till is always on the screen.
        /// </summary>
        [STAThread]
        static int Main(string[] arguments)
        {
            Func<string, bool> has = name => arguments.Contains(name, StringComparer.OrdinalIgnoreCase);
            Func<string, string> after = name =>
            {
                var index = Array.FindIndex(arguments, item => string.Equals(item, name, StringComparison.OrdinalIgnoreCase));
                return index >= 0 && index + 1 < arguments.Length ? arguments[index + 1] : null;
            };
            if (after("--portable") != null) AppPaths.Portable = Path.GetFullPath(after("--portable"));
            AppDomain.CurrentDomain.UnhandledException += (sender, crash) => OnCrash(crash.ExceptionObject as Exception);
            // The till has a keyboard of its own: the one of Windows would come up over it.
            AppContext.SetSwitch("Switch.System.Windows.Input.Stylus.DisableImplicitTouchKeyboardInvocation", true);

            if (has("--cleanup"))
            {
                int process;
                int.TryParse(after("--cleanup"), out process);
                Installer.Cleanup(process);
                return 0;
            }

            var windows = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
            // The edges of every box stand on whole pixels, as a browser draws them.
            var whole = new Style(typeof(System.Windows.Controls.Border));
            whole.Setters.Add(new Setter(UIElement.SnapsToDevicePixelsProperty, true));
            windows.Resources.Add(typeof(System.Windows.Controls.Border), whole);
            windows.DispatcherUnhandledException += (sender, error) =>
            {
                // A fault in one screen must not close the till in the middle of an order.
                Log.Error("window", error.Exception);
                error.Handled = true;
            };

            if (has("--uninstall")) return Uninstall();
            if (!AppPaths.RunsInstalled && (!AppPaths.IsPortable || has("--setup")))
            {
                new SetupWindow().Show();
                return windows.Run();
            }

            using (var instance = new Instance())
            {
                if (!instance.Acquire(has("--updated") ? TimeSpan.FromSeconds(30) : TimeSpan.Zero))
                {
                    Native.LetOthersComeForward();
                    instance.AskToShow();
                    return 0;
                }
                if (AppPaths.RunsInstalled)
                {
                    Installer.RemoveOldVersion();
                    if (has("--updated")) Installer.Register();
                    Native.RestartAfterCrash();
                }
                Log.Write("started " + AppPaths.Version);
                var app = new App(windows, instance);
                // Not before the window thread runs: only then what follows an answer of the server comes back to it.
                windows.Startup += (sender, e) => app.Start();
                windows.Run();
                Log.Write("stopped");
            }
            return 0;
        }

        static int Uninstall()
        {
            var answer = MessageBox.Show("Касса закроется и удалится с этого компьютера. Заказы и смены останутся на сервере.\n\nУдалить программу?",
                AppPaths.AppName, MessageBoxButton.YesNo, MessageBoxImage.Question, MessageBoxResult.No);
            if (answer != MessageBoxResult.Yes) return 1;
            var unsent = Offline.OnlyHere();
            if (unsent > 0 && MessageBox.Show("Ещё не отправлены на сервер заказы, принятые без интернета: " + unsent + ".\n\nОткройте кассу с интернетом и дождитесь отправки. Если удалить программу сейчас, эти заказы и оплаты пропадут навсегда.\n\nВсё равно удалить?",
                AppPaths.AppName, MessageBoxButton.YesNo, MessageBoxImage.Warning, MessageBoxResult.No) != MessageBoxResult.Yes) return 1;
            Installer.Uninstall();
            MessageBox.Show("Программа удалена.", AppPaths.AppName, MessageBoxButton.OK, MessageBoxImage.Information);
            return 0;
        }

        /// <summary>Starts again by itself; a program that crashes right at the start is left alone.</summary>
        static void OnCrash(Exception error)
        {
            if (error != null) Log.Write("crash: " + error);
            if (AppPaths.RunsInstalled && DateTime.UtcNow - Started > TimeSpan.FromMinutes(1))
            {
                try { Updater.Launch("--updated"); }
                catch (Exception) { /* The shortcut is still there. */ }
                Environment.Exit(1);
            }
        }
    }
}
