using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>
    /// What the till keeps for the hours without the internet: files only this Windows user can read. There are guests'
    /// orders in them and the right to work in somebody's name.
    /// </summary>
    static class Vault
    {
        static string Folder { get { return Path.Combine(AppPaths.Data, "offline"); } }

        static string PathOf(string name) { return Path.Combine(Folder, Regex.Replace(name, "[^A-Za-z0-9-]", "_") + ".dat"); }

        public static string ReadText(string name)
        {
            try
            {
                var path = PathOf(name);
                return File.Exists(path) ? Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(File.ReadAllText(path)), null, DataProtectionScope.CurrentUser)) : null;
            }
            catch (Exception error)
            {
                Log.Error("offline " + name, error);
                return null;
            }
        }

        public static T Read<T>(string name) where T : class
        {
            var text = ReadText(name);
            if (string.IsNullOrEmpty(text)) return null;
            try { return Json.Read<T>(text); }
            catch (Exception error) { Log.Error("offline " + name, error); return null; }
        }

        /// <summary>False — the disk has not taken it.</summary>
        public static bool WriteText(string name, string text)
        {
            try
            {
                SafeFile.Write(PathOf(name), Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(text), null, DataProtectionScope.CurrentUser)));
                return true;
            }
            catch (Exception error)
            {
                Log.Error("offline " + name, error);
                return false;
            }
        }

        public static bool Write(string name, object value) { return WriteText(name, Json.Write(value)); }

        /// <summary>The names of the files that begin so.</summary>
        public static List<string> Names(string start)
        {
            try { return Directory.Exists(Folder) ? Directory.GetFiles(Folder, start + "*.dat").Select(Path.GetFileNameWithoutExtension).ToList() : new List<string>(); }
            catch (Exception error) { Log.Error("offline", error); return new List<string>(); }
        }

        public static void Delete(string name)
        {
            try { File.Delete(PathOf(name)); }
            catch (Exception error) { Log.Error("offline " + name, error); }
        }
    }
}
