using System;
using Microsoft.Win32;

namespace EduPos.Print
{
    /// <summary>
    /// Starting together with Windows, the way every program does it: the user sees «EDU POS Печать» in
    /// «Параметры» → «Приложения» → «Автозагрузка» and may switch it off there too.
    /// </summary>
    static class Autostart
    {
        const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        const string ApprovedKey = @"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
        const string Name = "EDU POS Печать";

        public static bool Enabled
        {
            get
            {
                using (var run = Registry.CurrentUser.OpenSubKey(AppPaths.RegistryKey(RunKey)))
                {
                    if (run == null || run.GetValue(Name) == null) return false;
                }
                using (var approved = Registry.CurrentUser.OpenSubKey(AppPaths.RegistryKey(ApprovedKey)))
                {
                    var state = approved == null ? null : approved.GetValue(Name) as byte[];
                    // An odd first byte — switched off in Windows settings or Task Manager.
                    return state == null || state.Length == 0 || (state[0] & 1) == 0;
                }
            }
        }

        public static void Set(bool enabled)
        {
            using (var run = Registry.CurrentUser.CreateSubKey(AppPaths.RegistryKey(RunKey)))
            {
                if (enabled) run.SetValue(Name, "\"" + AppPaths.InstalledExe + "\" " + AppPaths.Arguments("--background"));
                else run.DeleteValue(Name, false);
            }
            using (var approved = Registry.CurrentUser.OpenSubKey(AppPaths.RegistryKey(ApprovedKey), true))
            {
                if (approved != null) approved.DeleteValue(Name, false);
            }
        }
    }
}
