using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using EduPos.Print;

namespace EduPos.Till
{
    sealed class ServerException : Exception
    {
        /// <summary>The answer's HTTP status; 0 — the server did not answer.</summary>
        public int Status { get; private set; }
        /// <summary>The server's own name of the refusal, when it has one.</summary>
        public string Code { get; private set; }

        public ServerException(int status, string message, string code = null, Exception inner = null) : base(message, inner) { Status = status; Code = code; }
    }

    /// <summary>The body of a request: values that are null are left out, as a browser leaves out undefined.</summary>
    sealed class Body : Dictionary<string, object>
    {
        public Body With(string name, object value)
        {
            if (value != null) this[name] = value;
            return this;
        }
    }

    /// <summary>The server of EDU POS as the employee at the till: the cashier terminal's workspace and this till's cash register.</summary>
    sealed class Server
    {
        readonly Settings settings;
        readonly TillState state;
        volatile HttpClient http = Client();
        /// <summary>Waits longer than the rest: the speech service sleeps at night.</summary>
        readonly HttpClient speech = new HttpClient { Timeout = Timeout.InfiniteTimeSpan };
        readonly SemaphoreSlim renewing = new SemaphoreSlim(1, 1);
        readonly Action<string> keep;
        volatile string accessToken;
        volatile string refreshToken;

        /// <summary>The server no longer takes the session: someone has to sign in again.</summary>
        public event Action SessionEnded;
        /// <summary>A request went unanswered. Comes from any thread.</summary>
        public event Action Silent;
        /// <summary>Why a request is not worth sending now; null — it is. Asked from any thread.</summary>
        public volatile Func<string, string> Refuses;

        /// <param name="session">What was kept of the last session.</param>
        /// <param name="keep">Keeps it for the next start; null — there is none.</param>
        public Server(Settings settings, TillState state, string session, Action<string> keep)
        {
            this.settings = settings;
            this.state = state;
            this.keep = keep;
            refreshToken = session;
        }

        static HttpClient Client()
        {
            // Two at a time by default: one slow answer would hold up the rest.
            ServicePointManager.DefaultConnectionLimit = 16;
            // Otherwise the body of every request waits until the server has agreed to take it: a way there and back for nothing.
            ServicePointManager.Expect100Continue = false;
            var client = new HttpClient(new HttpClientHandler { AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate, UseCookies = false }) { Timeout = TimeSpan.FromSeconds(30) };
            client.DefaultRequestHeaders.UserAgent.ParseAdd(AppPaths.UserAgent);
            return client;
        }

        /// <summary>The network has changed: connections of the old one would hang until their time is out.</summary>
        public void Reconnect()
        {
            var old = http;
            http = Client();
            old.CancelPendingRequests();
        }

        public bool SignedIn { get { return refreshToken != null; } }

        public Uri Address { get { return string.IsNullOrEmpty(settings.Api) ? null : new Uri(settings.Api); } }

        public void Begin(LoginAnswer answer)
        {
            accessToken = answer.AccessToken;
            refreshToken = answer.RefreshToken;
            keep(answer.RefreshToken);
        }

        /// <summary>Goes on in the name of the same employee.</summary>
        public void Continue(Server other)
        {
            accessToken = other.accessToken;
            refreshToken = other.refreshToken;
            keep(refreshToken);
        }

        public void End()
        {
            accessToken = null;
            refreshToken = null;
            keep(null);
        }

        public Task<T> Get<T>(string path) { return Ask<T>(HttpMethod.Get, path, null, true, 1); }

        /// <param name="retry">Sends again when the connection breaks: only for what the server recognises as the same request.</param>
        public Task<T> Post<T>(string path, object body = null, bool retry = false) { return Ask<T>(HttpMethod.Post, path, body, true, retry ? 2 : 0); }

        public Task Post(string path, object body = null, bool retry = false) { return Ask<object>(HttpMethod.Post, path, body, true, retry ? 2 : 0); }

        /// <summary>For what the till can go on without: asked once, and not for long.</summary>
        public Task<T> Soon<T>(string path, int seconds = 8) { return Ask<T>(HttpMethod.Get, path, null, true, 0, TimeSpan.FromSeconds(seconds)); }

        /// <summary>For what the till can do by itself when the server is silent: the guest does not wait for half a minute.</summary>
        public Task<T> Quick<T>(string path, object body = null, int seconds = 8) { return Ask<T>(HttpMethod.Post, path, body, true, 0, TimeSpan.FromSeconds(seconds)); }

        public Task<T> Patch<T>(string path, object body) { return Ask<T>(new HttpMethod("PATCH"), path, body, true, 2); }

        /// <summary>Before anyone has signed in: the password, the PIN and the list of cashiers.</summary>
        public Task<T> Open<T>(string path, object body, int seconds = 30) { return Ask<T>(HttpMethod.Post, path, body, false, 0, TimeSpan.FromSeconds(seconds)); }

        /// <summary>The server's clock when the server itself answers, and not the sign-in page of a public network; else null.</summary>
        public async Task<DateTime?> Reach()
        {
            if (Address == null) return null;
            try
            {
                using (var stop = new CancellationTokenSource(TimeSpan.FromSeconds(5)))
                using (var answer = await http.GetAsync(new Uri(Address, "/api/health"), stop.Token).ConfigureAwait(false))
                {
                    var said = answer.IsSuccessStatusCode ? Json.Read(await answer.Content.ReadAsStringAsync().ConfigureAwait(false)) as Dictionary<string, object> : null;
                    object database = null, time = null;
                    if (said == null || !said.TryGetValue("database", out database) || !Equals(database, "ok") || !said.TryGetValue("time", out time)) return null;
                    return DateTimeOffset.Parse((string)time, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal).UtcDateTime;
                }
            }
            catch (Exception) { return null; }
        }

        async Task<T> Ask<T>(HttpMethod method, string path, object body, bool signed, int retries, TimeSpan? limit = null)
        {
            var reason = signed ? Refuses?.Invoke(path) : null;
            if (reason != null) throw new ServerException(0, reason);
            for (var attempt = 0; ; attempt++)
            {
                try
                {
                    var text = await Send(method, path, body, signed, limit).ConfigureAwait(false);
                    if (typeof(T) == typeof(RawText)) return (T)(object)new RawText { Value = text == "null" || text == "\"\"" ? "" : text };
                    // «Nothing» comes as an empty answer.
                    return string.IsNullOrWhiteSpace(text) || text == "null" || text == "\"\"" ? default(T) : await Task.Run(() => Json.Read<T>(text)).ConfigureAwait(false);
                }
                catch (ServerException error)
                {
                    if (error.Status != 0) throw;
                    if (attempt >= retries) { if (signed) Silent?.Invoke(); throw; }
                }
                await Task.Delay(1000 << attempt).ConfigureAwait(false);
            }
        }

        async Task<string> Send(HttpMethod method, string path, object body, bool signed, TimeSpan? limit)
        {
            var token = signed ? accessToken ?? await Renew(null, limit).ConfigureAwait(false) : null;
            try
            {
                return await SendOnce(method, path, body, token, limit).ConfigureAwait(false);
            }
            catch (ServerException error)
            {
                if (!signed || error.Status != 401) throw;
            }
            return await SendOnce(method, path, body, await Renew(token, limit).ConfigureAwait(false), limit).ConfigureAwait(false);
        }

        async Task<string> SendOnce(HttpMethod method, string path, object body, string token, TimeSpan? limit = null)
        {
            var server = Address;
            if (server == null) throw new ServerException(0, "Нет соединения с сервером");
            using (var message = new HttpRequestMessage(method, new Uri(server, "/api/" + path)))
            {
                if (token != null)
                {
                    message.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                    message.Headers.Add("X-EDU-Workspace", "terminal");
                    // The till this computer is set to takes its payments and keeps its cash shift.
                    if (state.Register != null) message.Headers.Add("X-EDU-Register", state.Register.Id);
                }
                if (body != null) message.Content = new StringContent(Json.Write(body), Encoding.UTF8, "application/json");
                try
                {
                    using (var stop = limit == null ? new CancellationTokenSource() : new CancellationTokenSource(limit.Value))
                    using (var answer = await http.SendAsync(message, stop.Token).ConfigureAwait(false))
                    {
                        var text = await answer.Content.ReadAsStringAsync().ConfigureAwait(false);
                        if (answer.IsSuccessStatusCode) return text;
                        // The gate before the server answers for it while it restarts.
                        if ((int)answer.StatusCode >= 502 && (int)answer.StatusCode <= 504 && !text.TrimStart().StartsWith("{", StringComparison.Ordinal)) throw new ServerException(0, "Нет соединения с сервером");
                        throw Refusal((int)answer.StatusCode, text);
                    }
                }
                catch (HttpRequestException error)
                {
                    throw new ServerException(0, "Нет соединения с сервером", null, error);
                }
                catch (OperationCanceledException error)
                {
                    throw new ServerException(0, "Сервер не ответил вовремя", null, error);
                }
            }
        }

        /// <summary>A phrase said aloud, as a sound file. The speech service may have to wake up first.</summary>
        public async Task<byte[]> Speech(string text, string speaker)
        {
            var token = await FreshToken().ConfigureAwait(true);
            using (var stop = new CancellationTokenSource(TimeSpan.FromSeconds(45)))
            using (var message = new HttpRequestMessage(HttpMethod.Post, new Uri(Address, "/api/tts/synthesize")))
            {
                message.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                message.Headers.Add("X-EDU-Workspace", "terminal");
                message.Content = new StringContent(Json.Write(new Body().With("text", text).With("speaker", speaker).With("preferredModel", "v5_2_ru").With("fallbackModel", "v4_ru")), Encoding.UTF8, "application/json");
                using (var answer = await speech.SendAsync(message, stop.Token))
                {
                    if (!answer.IsSuccessStatusCode) throw Refusal((int)answer.StatusCode, await answer.Content.ReadAsStringAsync());
                    return await answer.Content.ReadAsByteArrayAsync();
                }
            }
        }

        /// <summary>A token good for at least two more minutes: the live connection is checked only when it opens.</summary>
        public async Task<string> FreshToken()
        {
            var token = accessToken;
            return token != null && ExpiresIn(token) > TimeSpan.FromMinutes(2) ? token : await Renew(token).ConfigureAwait(false);
        }

        /// <summary>One renewal at a time: whoever waited takes the token the first one brought.</summary>
        async Task<string> Renew(string stale, TimeSpan? limit = null)
        {
            await renewing.WaitAsync().ConfigureAwait(false);
            try
            {
                var current = accessToken;
                if (current != null && current != stale) return current;
                var session = refreshToken;
                if (session == null) throw new ServerException(401, "Войдите в кассу");
                LoginAnswer answer;
                try
                {
                    answer = Json.Read<LoginAnswer>(await SendOnce(HttpMethod.Post, "auth/refresh", new Body().With("refreshToken", session), null, limit).ConfigureAwait(false));
                }
                catch (ServerException error)
                {
                    if (error.Status == 401 && refreshToken == session)
                    {
                        Log.Write("the session has ended: " + error.Message);
                        End();
                        SessionEnded?.Invoke();
                    }
                    throw;
                }
                if (refreshToken != session) throw new ServerException(401, "Войдите в кассу");
                Begin(answer);
                return answer.AccessToken;
            }
            finally
            {
                renewing.Release();
            }
        }

        static TimeSpan ExpiresIn(string token)
        {
            var until = Claim(token, "exp");
            return until == null ? TimeSpan.Zero : new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddSeconds(Convert.ToDouble(until, CultureInfo.InvariantCulture)) - DateTime.UtcNow;
        }

        /// <summary>What a token says about its owner; only the server can tell whether it is genuine.</summary>
        public static object Claim(string token, string name)
        {
            try
            {
                var part = token.Split('.')[1].Replace('-', '+').Replace('_', '/');
                part = part.PadRight(part.Length + (4 - part.Length % 4) % 4, '=');
                var claims = (Dictionary<string, object>)Json.Read(Encoding.UTF8.GetString(Convert.FromBase64String(part)));
                return claims.TryGetValue(name, out var value) ? value : null;
            }
            catch (Exception)
            {
                return null;
            }
        }

        /// <summary>The server explains errors in Russian: one text or a list of them.</summary>
        static ServerException Refusal(int status, string text)
        {
            string message = null, code = null;
            try
            {
                if (Json.Read(text) is Dictionary<string, object> answer)
                {
                    answer.TryGetValue("message", out var told);
                    message = (told is object[] list ? list.FirstOrDefault() : told) as string;
                    answer.TryGetValue("code", out var name);
                    code = name as string;
                }
            }
            catch (Exception)
            {
                // Not JSON: a proxy's page.
            }
            return new ServerException(status, message ?? "Произошла ошибка. Попробуйте ещё раз.", code);
        }
    }

    /// <summary>What belongs to this till's computer and outlives a session: the lock, the chosen register, the look.</summary>
    sealed class TillState
    {
        /// <summary>The token of a locked till, encrypted for this Windows user: with it the program shows the PIN screen of its cafe.</summary>
        public string Device { get; set; }
        /// <summary>The session of whoever has locked the till, encrypted the same way: the papers for the waiters and the cooks come out in their name.</summary>
        public string Duty { get; set; }
        /// <summary>Who opened the till with a PIN. Cashiers who take turns each keep a cash shift of their own.</summary>
        public string PinUserId { get; set; }
        public Register Register { get; set; }
        public int AutoLockMinutes { get; set; }
        public bool LightTheme { get; set; }
        /// <summary>ru or ky.</summary>
        public string Language { get; set; }
        /// <summary>The voice and the sounds, for each employee.</summary>
        public Dictionary<string, VoiceChoice> Voices { get; set; }
        /// <summary>The columns of «Все заказы», when they are not the usual ones.</summary>
        public string OrderColumns { get; set; }
        /// <summary>In a window instead of the whole screen.</summary>
        public bool Windowed { get; set; }

        static string FilePath { get { return System.IO.Path.Combine(AppPaths.Data, "till.json"); } }

        public static TillState Load()
        {
            try
            {
                if (System.IO.File.Exists(FilePath)) return Json.Read<TillState>(System.IO.File.ReadAllText(FilePath, Encoding.UTF8)) ?? new TillState();
            }
            catch (Exception error)
            {
                Log.Error("till.json", error);
            }
            return new TillState();
        }

        public void Save()
        {
            try { SafeFile.Write(FilePath, Json.Write(this)); }
            catch (Exception error) { Log.Error("till.json", error); }
        }

        static string Open(string secret)
        {
            if (string.IsNullOrEmpty(secret)) return null;
            try
            {
                return Encoding.UTF8.GetString(System.Security.Cryptography.ProtectedData.Unprotect(Convert.FromBase64String(secret), null,
                    System.Security.Cryptography.DataProtectionScope.CurrentUser));
            }
            catch (Exception error)
            {
                Log.Error("till.json", error);
                return null;
            }
        }

        static string Close(string token)
        {
            return token == null ? null : Convert.ToBase64String(System.Security.Cryptography.ProtectedData.Protect(Encoding.UTF8.GetBytes(token), null,
                System.Security.Cryptography.DataProtectionScope.CurrentUser));
        }

        public string ReadDevice() { return Open(Device); }

        public string ReadDuty() { return Open(Duty); }

        public void WriteDuty(string token)
        {
            if (token == null && Duty == null) return;
            Duty = Close(token);
            Save();
        }

        public void WriteDevice(string token)
        {
            Device = Close(token);
            if (token == null) PinUserId = null;
            Save();
        }
    }
}
