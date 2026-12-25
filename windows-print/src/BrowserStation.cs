using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Management;
using System.Threading;

namespace EduPos.Print
{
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
