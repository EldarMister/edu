using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;

namespace EduPos.Print
{
    /// <summary>
    /// New versions install themselves between two receipts: nobody at the till has to do it. The file comes from the
    /// site over an encrypted connection and must match the checksum the site gives.
    /// </summary>
    sealed class Updater
    {
        readonly SiteInfo site;
        readonly Func<bool> busy;
        readonly Action<string> restart;
        readonly SemaphoreSlim one = new SemaphoreSlim(1, 1);

        /// <param name="restart">Ends this copy and starts the new one.</param>
        public Updater(SiteInfo site, Func<bool> busy, Action<string> restart)
        {
            this.site = site;
            this.busy = busy;
            this.restart = restart;
        }

        public void Start()
        {
            Task.Run(async () =>
            {
                await Task.Delay(TimeSpan.FromMinutes(1)).ConfigureAwait(false);
                while (true)
                {
                    await Check().ConfigureAwait(false);
                    await Task.Delay(TimeSpan.FromHours(4)).ConfigureAwait(false);
                }
            });
        }

        /// <summary>What to tell whoever pressed «Проверить обновления».</summary>
        public async Task<string> Check()
        {
            await one.WaitAsync().ConfigureAwait(false);
            try
            {
                if (!await site.Refresh().ConfigureAwait(false)) return "Не удалось проверить: нет связи с сайтом";
                if (site.Newest == null || site.File == null || site.Newest <= AppPaths.Version) return "Установлена последняя версия";
                if (!AppPaths.RunsInstalled) return "Вышла версия " + site.Newest;
                var program = await site.Download().ConfigureAwait(false);
                string sum;
                using (var hash = SHA256.Create()) sum = string.Concat(hash.ComputeHash(program).Select(part => part.ToString("x2")));
                if (!string.Equals(sum, site.Sha256, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("the checksum does not match");
                var draft = Path.Combine(AppPaths.Data, "update.exe");
                File.WriteAllBytes(draft, program);
                // A file of another version than promised would be installed again and again.
                Version inside;
                if (!Version.TryParse(FileVersionInfo.GetVersionInfo(draft).FileVersion, out inside) || AppPaths.Normalize(inside) != site.Newest) throw new InvalidDataException("the file is of another version");
                while (busy()) await Task.Delay(1000).ConfigureAwait(false);
                Installer.Replace(draft);
                File.Delete(draft);
                Log.Write("updated " + AppPaths.Version + " to " + site.Newest);
                restart("--updated");
                return "Устанавливаем версию " + site.Newest + "…";
            }
            catch (Exception error)
            {
                Log.Error("update", error);
                return "Не удалось обновить: попробуйте позже";
            }
            finally
            {
                one.Release();
            }
        }

        public static void Launch(string arguments)
        {
            Process.Start(new ProcessStartInfo(AppPaths.CurrentExe, AppPaths.Arguments(arguments)) { UseShellExecute = false });
        }
    }
}
