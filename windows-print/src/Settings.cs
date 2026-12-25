using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;

namespace EduPos.Print
{
    /// <summary>What the program remembers on this computer.</summary>
    sealed class Settings
    {
        public const string DefaultSite = "https://edu-pos.com";

        /// <summary>The site the program was downloaded from: it tells where the server is and gives new versions.</summary>
        public string Site { get; set; }
        /// <summary>The server's address as the site told it last time.</summary>
        public string Api { get; set; }
        public string Phone { get; set; }
        public string EmployeeName { get; set; }
        /// <summary>The part of EDU POS the employee works in: their rights to print depend on it.</summary>
        public string Workspace { get; set; }
        /// <summary>The session, encrypted for this Windows user.</summary>
        public string Session { get; set; }
        public string Printer { get; set; }
        /// <summary>«auto» — as the printer's driver says, «80» or «58» millimetres.</summary>
        public string Paper { get; set; }
        /// <summary>«driver» — the sheet of the driver, «content» — a sheet as long as the receipt.</summary>
        public string Length { get; set; }
        /// <summary>The cooks' tickets: the station and the printer that prints for it on this computer.</summary>
        public Dictionary<string, string> TicketPrinters { get; set; }
        /// <summary>The roll of the kitchen printers; null — as that of the receipts.</summary>
        public string TicketPaper { get; set; }
        /// <summary>The till: the printer of the bills before payment; null — that of the receipts.</summary>
        public string BillPrinter { get; set; }
        /// <summary>The till: the roll and the sheet of a printer, when they are chosen for it alone.</summary>
        public Dictionary<string, Roll> Rolls { get; set; }
        public bool Paused { get; set; }
        public bool KeepAwake { get; set; }
        public bool Notify { get; set; }
        /// <summary>The first closing of the window has already said that printing goes on.</summary>
        public bool TrayHintShown { get; set; }

        public Settings()
        {
            Site = DefaultSite;
            Paper = "auto";
            Length = "driver";
            KeepAwake = true;
            Notify = true;
        }

        /// <summary>The settings for printing on this printer.</summary>
        public Settings For(string printer, bool ticket)
        {
            Roll own = null;
            if (Rolls != null && printer != null) Rolls.TryGetValue(printer, out own);
            return new Settings
            {
                Printer = printer,
                Paper = (own == null ? null : own.Paper) ?? (ticket ? TicketPaper : null) ?? Paper,
                Length = (own == null ? null : own.Length) ?? (printer == Printer ? Length : "driver"),
            };
        }

        static string FilePath { get { return Path.Combine(AppPaths.Data, "settings.json"); } }

        public static Settings Load()
        {
            try
            {
                if (File.Exists(FilePath)) return Json.Read<Settings>(File.ReadAllText(FilePath, Encoding.UTF8)) ?? new Settings();
            }
            catch (Exception error)
            {
                Log.Error("settings.json", error);
            }
            return new Settings();
        }

        public void Save()
        {
            try
            {
                SafeFile.Write(FilePath, Json.Write(this));
            }
            catch (Exception error)
            {
                Log.Error("settings.json", error);
            }
        }

        public string ReadSession()
        {
            if (string.IsNullOrEmpty(Session)) return null;
            try
            {
                return Encoding.UTF8.GetString(ProtectedData.Unprotect(System.Convert.FromBase64String(Session), null, DataProtectionScope.CurrentUser));
            }
            catch (Exception error)
            {
                Log.Error("session", error);
                return null;
            }
        }

        public void WriteSession(string token)
        {
            Session = token == null ? null
                : System.Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(token), null, DataProtectionScope.CurrentUser));
            Save();
        }
    }

    /// <summary>What one printer prints on, in the words of <see cref="Settings.Paper"/> and <see cref="Settings.Length"/>.</summary>
    sealed class Roll
    {
        public string Paper { get; set; }
        public string Length { get; set; }
    }

    static class SafeFile
    {
        /// <summary>A power cut in the middle of writing leaves the previous file, not half of a new one.</summary>
        public static void Write(string path, string text)
        {
            // One at a time; a file held for a moment by another program (an antivirus) is tried again.
            lock (Gate)
            {
                for (var attempt = 1; ; attempt++)
                {
                    try { Put(path, text); return; }
                    catch (IOException) when (attempt < 5) { System.Threading.Thread.Sleep(40 * attempt); }
                }
            }
        }

        static readonly object Gate = new object();

        static void Put(string path, string text)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            var draft = path + ".new";
            using (var stream = new FileStream(draft, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                var bytes = new UTF8Encoding(false).GetBytes(text);
                stream.Write(bytes, 0, bytes.Length);
                stream.Flush(true);
            }
            if (File.Exists(path)) File.Replace(draft, path, null);
            else File.Move(draft, path);
        }
    }
}
