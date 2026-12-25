using System;
using System.IO;
using System.Reflection;

namespace EduPos.Print
{
    static class AppPaths
    {
        public const string AppName = "EDU POS Печать";
        public const string ExeName = "EduPosPrint.exe";
        public const string Description = "Печать чеков и счетов по заявкам официантов";
        /// <summary>The name in the registry, of the mutex and of the uninstaller's temporary copy.</summary>
        public const string Id = "EduPosPrint";
        /// <summary>The program's part of what the site says about its Windows programs; null — the file itself.</summary>
        public static readonly string SiteSection = null;

        public static void AfterInstall() { BrowserStation.Remove(); }

        /// <summary>
        /// Set by «--portable папка», for the developers: everything the program keeps, installs and writes to the
        /// registry stays apart from the real one of this computer.
        /// </summary>
        public static string Portable;

        public static bool IsPortable { get { return Portable != null; } }

        public static string Data
        {
            get
            {
                return Path.Combine(Folder(Environment.SpecialFolder.LocalApplicationData), "EduPos", "Print");
            }
        }

        public static string Folder(Environment.SpecialFolder folder)
        {
            return IsPortable ? Path.Combine(Portable, folder.ToString()) : Environment.GetFolderPath(folder);
        }

        /// <summary>A key of the current user.</summary>
        public static string RegistryKey(string key) { return IsPortable ? @"Software\EduPosPrintPortable\" + key : key; }

        /// <summary>What to start another copy of the program with.</summary>
        public static string Arguments(string arguments)
        {
            return IsPortable ? "--portable \"" + Portable + "\" " + arguments : arguments;
        }

        /// <summary>Installed for the current user, where Windows keeps such programs: no administrator password.</summary>
        public static string InstallDir
        {
            get
            {
                return Path.Combine(Folder(Environment.SpecialFolder.LocalApplicationData), "Programs", "EDU POS Print");
            }
        }

        public static string InstalledExe { get { return Path.Combine(InstallDir, ExeName); } }

        public static string CurrentExe { get { return Assembly.GetExecutingAssembly().Location; } }

        public static bool RunsInstalled
        {
            get
            {
                return string.Equals(Path.GetFullPath(CurrentExe), Path.GetFullPath(InstalledExe), StringComparison.OrdinalIgnoreCase);
            }
        }

        public static Version Version { get { return Normalize(Assembly.GetExecutingAssembly().GetName().Version); } }

        /// <summary>«1.0» and «1.0.0.0» are the same version.</summary>
        public static Version Normalize(Version version)
        {
            return new Version(version.Major, version.Minor, Math.Max(version.Build, 0));
        }

        public static string UserAgent { get { return "EDU-POS-Print/" + Version; } }
    }
}
