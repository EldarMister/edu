using System;
using System.IO;
using System.Text;

namespace EduPos.Print
{
    /// <summary>The program's own log, for the support: what was printed and what failed. Never passwords or tokens.</summary>
    static class Log
    {
        const long Limit = 1024 * 1024;
        static readonly object Gate = new object();

        public static string FilePath { get { return Path.Combine(AppPaths.Data, "log.txt"); } }

        public static void Write(string text)
        {
            try
            {
                lock (Gate)
                {
                    Directory.CreateDirectory(AppPaths.Data);
                    var file = new FileInfo(FilePath);
                    if (file.Exists && file.Length > Limit)
                    {
                        var old = FilePath + ".old";
                        File.Delete(old);
                        file.MoveTo(old);
                    }
                    File.AppendAllText(FilePath, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + text + Environment.NewLine, Encoding.UTF8);
                }
            }
            catch (Exception)
            {
                // Printing goes on without the log.
            }
        }

        public static void Error(string what, Exception error)
        {
            Write(what + ": " + error.GetType().Name + ": " + error.Message);
        }
    }
}
