using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;

namespace EduPos.Print
{
    static class Shortcut
    {
        const string FileName = AppPaths.AppName + ".lnk";

        public static string OnDesktop { get { return Path.Combine(AppPaths.Folder(Environment.SpecialFolder.DesktopDirectory), FileName); } }
        public static string InStartMenu { get { return Path.Combine(AppPaths.Folder(Environment.SpecialFolder.Programs), FileName); } }

        public static void Create(string path)
        {
            var link = (IShellLinkW)new ShellLink();
            link.SetPath(AppPaths.InstalledExe);
            link.SetWorkingDirectory(AppPaths.InstallDir);
            link.SetIconLocation(AppPaths.InstalledExe, 0);
            link.SetDescription("Печать чеков и счетов по заявкам официантов");
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            ((IPersistFile)link).Save(path, true);
        }

        public static void Delete(string path)
        {
            try { File.Delete(path); }
            catch (Exception error) { Log.Error("shortcut", error); }
        }

        [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
        class ShellLink { }

        [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
        interface IShellLinkW
        {
            void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder file, int size, IntPtr data, int flags);
            void GetIDList(out IntPtr list);
            void SetIDList(IntPtr list);
            void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder text, int size);
            void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string text);
            void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder folder, int size);
            void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string folder);
            void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder arguments, int size);
            void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string arguments);
            void GetHotkey(out short key);
            void SetHotkey(short key);
            void GetShowCmd(out int command);
            void SetShowCmd(int command);
            void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder icon, int size, out int index);
            void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string icon, int index);
            void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, int reserved);
            void Resolve(IntPtr window, int flags);
            void SetPath([MarshalAs(UnmanagedType.LPWStr)] string file);
        }
    }
}
