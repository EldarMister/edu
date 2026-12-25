using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Windows;

namespace EduPos.Till
{
    /// <summary>Russian, or Kyrgyz when this till is switched to it. The words are the site's own (export-words.mjs).</summary>
    static class Lang
    {
        static Dictionary<string, string> words;

        public static bool Kyrgyz { get; set; }

        public static string T(string russian)
        {
            return In(Kyrgyz, russian);
        }

        /// <summary>In the language asked for, whatever the till speaks: the receipts have one of their own.</summary>
        public static string In(bool kyrgyz, string russian)
        {
            if (!kyrgyz || string.IsNullOrEmpty(russian)) return russian;
            if (words == null) words = Read();
            return words.TryGetValue(russian, out var word) ? word : russian;
        }

        static Dictionary<string, string> Read()
        {
            var read = new Dictionary<string, string>();
            using (var reader = new StreamReader(Application.GetResourceStream(new Uri("assets/ky.txt", UriKind.Relative)).Stream, Encoding.UTF8))
            {
                for (string line; (line = reader.ReadLine()) != null;)
                {
                    var tab = line.IndexOf('\t');
                    if (tab > 0) read[line.Substring(0, tab)] = line.Substring(tab + 1);
                }
            }
            return read;
        }
    }
}
