using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Management;
using System.Threading;
using Microsoft.Win32;

namespace EduPos.Print
{
    /// <summary>
    /// The program installs itself: for the current user, without an administrator password, with a line in
    /// «Установленные приложения» that removes it.
    /// </summary>
    static class Installer
    {
        const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\EduPosPrint";

        public static Version InstalledVersion
        {
            get
            {
                try
                {
                    if (!File.Exists(AppPaths.InstalledExe)) return null;
                    Version version;
                    return Version.TryParse(FileVersionInfo.GetVersionInfo(AppPaths.InstalledExe).FileVersion, out version) ? AppPaths.Normalize(version) : new Version(0, 0, 0);
                }
                catch (Exception)
                {
                    return null;
                }
            }
        }

        public static void Install(bool desktopIcon, bool autostart)
        {
            using (var instance = new Instance())
            {
                if (!instance.AskToQuit()) throw new InvalidOperationException("Программа уже запущена и не закрывается. Перезагрузите компьютер и попробуйте ещё раз");
                Directory.CreateDirectory(AppPaths.InstallDir);
                Replace(AppPaths.CurrentExe);
                var settings = Settings.Load();
                var site = SiteInfo.FromProgramFile(AppPaths.CurrentExe) ?? Settings.DefaultSite;
                if (settings.Site != site)
                {
                    // Another EDU POS: neither the address nor the session of the previous one fits.
                    settings.Site = site;
                    settings.Api = null;
                    settings.Session = null;
                }
                settings.Save();
                Shortcut.Create(Shortcut.InStartMenu);
                if (desktopIcon) Shortcut.Create(Shortcut.OnDesktop);
                Autostart.Set(autostart);
                Register();
                BrowserStation.Remove();
                Log.Write("installed " + AppPaths.Version + " for " + site);
            }
        }

        /// <summary>A running file cannot be overwritten but can be renamed: so the program updates itself.</summary>
        public static void Replace(string source)
        {
            var old = AppPaths.InstalledExe + ".old";
            var draft = AppPaths.InstalledExe + ".new";
            File.Copy(source, draft, true);
            // The copy is ours, not «from the internet»: Windows would ask about it at every start.
            Native.DeleteFile(draft + ":Zone.Identifier");
            if (File.Exists(AppPaths.InstalledExe))
            {
                File.Delete(old);
                File.Move(AppPaths.InstalledExe, old);
            }
            try
            {
                File.Move(draft, AppPaths.InstalledExe);
            }
            catch (Exception)
            {
                if (!File.Exists(AppPaths.InstalledExe) && File.Exists(old)) File.Move(old, AppPaths.InstalledExe);
                throw;
            }
        }

        public static void RemoveOldVersion()
        {
            try { File.Delete(AppPaths.InstalledExe + ".old"); }
            catch (Exception) { /* Still closing: the next start removes it. */ }
        }

        /// <summary>The line in the list of installed programs; an update refreshes the version there.</summary>
        public static void Register()
        {
            using (var key = Registry.CurrentUser.CreateSubKey(AppPaths.RegistryKey(UninstallKey)))
            {
                key.SetValue("DisplayName", AppPaths.AppName);
                key.SetValue("DisplayVersion", AppPaths.Version.ToString());
                key.SetValue("Publisher", "EDU POS");
                key.SetValue("DisplayIcon", AppPaths.InstalledExe + ",0");
                key.SetValue("InstallLocation", AppPaths.InstallDir);
                key.SetValue("UninstallString", "\"" + AppPaths.InstalledExe + "\" " + AppPaths.Arguments("--uninstall"));
                key.SetValue("URLInfoAbout", Settings.DefaultSite);
                key.SetValue("EstimatedSize", (int)(new FileInfo(AppPaths.InstalledExe).Length / 1024), RegistryValueKind.DWord);
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
        }

        public static void Uninstall()
        {
            using (var instance = new Instance())
            {
                instance.AskToQuit();
                Autostart.Set(false);
                Shortcut.Delete(Shortcut.OnDesktop);
                Shortcut.Delete(Shortcut.InStartMenu);
                Registry.CurrentUser.DeleteSubKeyTree(AppPaths.RegistryKey(UninstallKey), false);
                DeleteFolder(AppPaths.Data);
            }
            // The program cannot delete its own running file: a copy in the temporary folder does it.
            var helper = Path.Combine(Path.GetTempPath(), "EduPosPrint-uninstall.exe");
            File.Copy(AppPaths.CurrentExe, helper, true);
            Process.Start(new ProcessStartInfo(helper, AppPaths.Arguments("--cleanup " + Process.GetCurrentProcess().Id)) { UseShellExecute = false });
        }

        /// <summary>Runs from the temporary folder once the uninstaller has ended.</summary>
        public static void Cleanup(int uninstaller)
        {
            try { using (var process = Process.GetProcessById(uninstaller)) process.WaitForExit(15000); }
            catch (ArgumentException) { /* Already gone. */ }
            for (var attempt = 0; attempt < 10 && Directory.Exists(AppPaths.InstallDir); attempt++)
            {
                DeleteFolder(AppPaths.InstallDir);
                Thread.Sleep(500);
            }
        }

        static void DeleteFolder(string folder)
        {
            try { if (Directory.Exists(folder)) Directory.Delete(folder, true); }
            catch (Exception) { /* A file is still open: the caller tries again or leaves it. */ }
        }
    }

    /// <summary>
    /// The previous print station: a hidden browser with a PowerShell program around it. It is removed when this program
    /// is installed, or both would take the requests.
    /// </summary>
    static class BrowserStation
    {
        public static void Remove()
        {
            try
            {
                var root = Path.Combine(AppPaths.Folder(Environment.SpecialFolder.LocalApplicationData), "EduPos");
                string profile = Path.Combine(root, "PrintStation"), program = Path.Combine(root, "PrintStationProgram");
                if (!Directory.Exists(profile) && !Directory.Exists(program)) return;

                EventWaitHandle quit;
                if (EventWaitHandle.TryOpenExisting(@"Local\EduPosPrintStationQuit", out quit))
                {
                    using (quit) quit.Set();
                    Thread.Sleep(3000);
                }
                foreach (var folder in new[] { Environment.SpecialFolder.DesktopDirectory, Environment.SpecialFolder.Startup })
                {
                    Shortcut.Delete(Path.Combine(AppPaths.Folder(folder), "EDU POS - печать чеков.lnk"));
                }
                // Only the browser of the station's own profile: the till's browser stays open.
                using (var search = new ManagementObjectSearcher("SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name = 'chrome.exe' OR Name = 'msedge.exe'"))
                using (var found = search.Get())
                {
                    foreach (var item in found.Cast<ManagementObject>())
                    {
                        var command = item["CommandLine"] as string;
                        if (command == null || command.IndexOf(profile + "\"", StringComparison.OrdinalIgnoreCase) < 0) continue;
                        try { using (var process = Process.GetProcessById(Convert.ToInt32(item["ProcessId"]))) process.Kill(); }
                        catch (Exception) { /* Ended with its parent. */ }
                    }
                }
                Thread.Sleep(500);
                foreach (var folder in new[] { profile, program })
                {
                    if (Directory.Exists(folder)) Directory.Delete(folder, true);
                }
                Log.Write("the browser print station is removed");
            }
            catch (Exception error)
            {
                Log.Error("browser print station", error);
            }
        }
    }
}
