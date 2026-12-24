using System;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Threading.Tasks;

namespace EduPos.Print
{
    /// <summary>
    /// What the site says about the program: where the server is and which version is the newest. The program itself knows
    /// only the site's address: the default one, or the one the page wrote at the end of the downloaded file, so a program
    /// from the test stand prints for the test stand.
    /// </summary>
    sealed class SiteInfo
    {
        /// <summary>frontend/src/features/print-station/program.ts writes the same mark.</summary>
        const string Mark = "\nEDUPOS-PRINT-SITE:";

        sealed class Answer
        {
            public string Api { get; set; }
            public string Version { get; set; }
            public string File { get; set; }
            public string Sha256 { get; set; }
            /// <summary>The cash desk's own version and file (windows-pos/).</summary>
            public Answer Till { get; set; }
        }

        readonly Settings settings;
        readonly HttpClient http = new HttpClient { Timeout = TimeSpan.FromSeconds(20) };

        public Version Newest { get; private set; }
        public Uri File { get; private set; }
        public string Sha256 { get; private set; }

        public SiteInfo(Settings settings)
        {
            this.settings = settings;
            http.DefaultRequestHeaders.UserAgent.ParseAdd(AppPaths.UserAgent);
        }

        /// <summary>Quiet when the site does not answer: the last known server address stays.</summary>
        public async Task<bool> Refresh()
        {
            try
            {
                var site = new Uri(settings.Site);
                var text = await http.GetStringAsync(new Uri(site, "/downloads/print-station.json?t=" + DateTime.UtcNow.Ticks)).ConfigureAwait(false);
                var answer = Json.Read<Answer>(text);
                var program = AppPaths.SiteSection == null ? answer : answer.Till ?? new Answer();
                var api = Checked(answer.Api);
                if (api != null && api != settings.Api)
                {
                    settings.Api = api;
                    settings.Save();
                }
                Version version;
                Newest = Version.TryParse(program.Version ?? "", out version) ? AppPaths.Normalize(version) : null;
                File = program.File == null ? null : new Uri(site, program.File);
                Sha256 = program.Sha256;
                return true;
            }
            catch (Exception error)
            {
                Log.Error("site", error);
                return false;
            }
        }

        public Task<byte[]> Download()
        {
            return http.GetByteArrayAsync(new Uri(File, File.AbsolutePath + "?v=" + Newest));
        }

        /// <summary>Only an encrypted address; a plain one is for a server on this very computer.</summary>
        static string Checked(string address)
        {
            Uri uri;
            if (!Uri.TryCreate(address, UriKind.Absolute, out uri)) return null;
            if (uri.Scheme != Uri.UriSchemeHttps && !(uri.Scheme == Uri.UriSchemeHttp && uri.IsLoopback)) return null;
            return uri.GetLeftPart(UriPartial.Authority);
        }

        /// <summary>The site written at the end of the program's file; null — the usual one.</summary>
        public static string FromProgramFile(string path)
        {
            try
            {
                using (var file = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
                {
                    var tail = new byte[Math.Min(512, file.Length)];
                    file.Seek(-tail.Length, SeekOrigin.End);
                    var read = file.Read(tail, 0, tail.Length);
                    var text = Encoding.UTF8.GetString(tail, 0, read);
                    var at = text.LastIndexOf(Mark, StringComparison.Ordinal);
                    return at < 0 ? null : Checked(text.Substring(at + Mark.Length).Trim());
                }
            }
            catch (Exception error)
            {
                Log.Error("program file", error);
                return null;
            }
        }
    }
}
