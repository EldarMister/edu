using System;
using System.Runtime.InteropServices;

namespace EduPos.Print
{
    static class Native
    {
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "DeleteFileW", SetLastError = true)]
        public static extern bool DeleteFile(string path);

        [DllImport("kernel32.dll")]
        static extern uint SetThreadExecutionState(uint flags);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        static extern int RegisterApplicationRestart(string arguments, int flags);

        [DllImport("user32.dll")]
        static extern bool AllowSetForegroundWindow(int process);

        [DllImport("user32.dll")]
        public static extern bool DestroyIcon(IntPtr icon);

        [DllImport("dwmapi.dll")]
        static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

        [StructLayout(LayoutKind.Sequential)]
        struct Margins { public int Left, Right, Top, Bottom; }

        [DllImport("dwmapi.dll")]
        static extern int DwmExtendFrameIntoClientArea(IntPtr window, ref Margins margins);

        /// <summary>The computer does not fall asleep by itself while the station prints; the screen still may go dark.</summary>
        public static void KeepAwake(bool on) { SetThreadExecutionState(0x80000000u | (on ? 1u : 0u)); }

        /// <summary>Windows starts the program again after a crash or a restart for updates.</summary>
        public static void RestartAfterCrash() { RegisterApplicationRestart(AppPaths.Arguments("--background"), 0); }

        /// <summary>The copy already running may bring its window to the front.</summary>
        public static void LetOthersComeForward() { AllowSetForegroundWindow(-1); }

        public static void DarkTitle(IntPtr window, bool dark)
        {
            var value = dark ? 1 : 0;
            DwmSetWindowAttribute(window, 20, ref value, sizeof(int));
        }

        /// <summary>The material of Windows 11 windows; earlier versions do not have it.</summary>
        public static bool Mica(IntPtr window)
        {
            if (Environment.OSVersion.Version.Build < 22621) return false;
            var all = new Margins { Left = -1, Right = -1, Top = -1, Bottom = -1 };
            var mica = 2;
            return DwmExtendFrameIntoClientArea(window, ref all) == 0 && DwmSetWindowAttribute(window, 38, ref mica, sizeof(int)) == 0;
        }
    }
}
