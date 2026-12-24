using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Windows;

namespace EduPos.Print
{
    static class Program
    {
        static readonly DateTime Started = DateTime.UtcNow;

        /// <summary>
        /// Without arguments: installs itself, or opens the window of the installed program.
        /// --background  started with Windows: only the icon next to the clock;
        /// --updated     the new version takes over from the old one that is closing;
        /// --uninstall   from the list of installed programs;
        /// --portable папка  for the developers: runs from where it is, or installs into that folder with --setup.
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

            if (has("--cleanup"))
            {
                int process;
                int.TryParse(after("--cleanup"), out process);
                Installer.Cleanup(process);
                return 0;
            }

            var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
            app.DispatcherUnhandledException += (sender, error) =>
            {
                // A fault in the window must not stop the printing behind it.
                Log.Error("window", error.Exception);
                error.Handled = true;
            };
            Ui.Theme.Attach(app);

            if (has("--uninstall")) return Uninstall();
            if (!AppPaths.RunsInstalled && (!AppPaths.IsPortable || has("--setup"))) return app.Run(new Ui.SetupWindow { Tag = "main" });

            using (var instance = new Instance())
            {
                var background = has("--background");
                if (!instance.Acquire(has("--updated") ? TimeSpan.FromSeconds(30) : TimeSpan.Zero))
                {
                    if (background) return 0;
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
                Log.Write("started " + AppPaths.Version + (background ? " in the background" : ""));
                using (var shell = new Ui.Shell(app, instance))
                {
                    if (!background || shell.NeedsAttention) shell.ShowWindow();
                    app.Run();
                }
                Log.Write("stopped");
            }
            return 0;
        }

        static int Uninstall()
        {
            var answer = MessageBox.Show(
                "Чеки и счета по заявкам официантов перестанут печататься на этом компьютере.\n\nУдалить программу?",
                AppPaths.AppName, MessageBoxButton.YesNo, MessageBoxImage.Question, MessageBoxResult.No);
            if (answer != MessageBoxResult.Yes) return 1;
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
                try { Updater.Launch("--background --updated"); }
                catch (Exception) { /* Windows starts it with the next sign-in. */ }
                Environment.Exit(1);
            }
        }
    }
}
