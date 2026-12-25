using System;
using System.Collections.Generic;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace EduPos.Print
{
    sealed class ApiException : Exception
    {
        /// <summary>The answer's HTTP status; 0 — the server did not answer.</summary>
        public int Status { get; private set; }

        public ApiException(int status, string message, Exception inner = null) : base(message, inner) { Status = status; }

        /// <summary>The same request may well succeed a little later.</summary>
        public bool Temporary { get { return Status == 0 || Status == 408 || Status == 429 || Status >= 500; } }
    }

    // What the server answers. Names are those of the server; the reader ignores the case.
    sealed class Access { public bool Admin { get; set; } public bool Terminal { get; set; } }
    sealed class Employee { public string Id { get; set; } public string Name { get; set; } public Access Access { get; set; } }
    sealed class LoginAnswer { public string AccessToken { get; set; } public string RefreshToken { get; set; } public Employee User { get; set; } }
    sealed class Register { public string Id { get; set; } public string Name { get; set; } }

    sealed class PrintRequest
    {
        public string Id { get; set; }
        public string Source { get; set; }
        public string OrderNumber { get; set; }
        public string OrderSource { get; set; }
        public decimal TableNumber { get; set; }
        public string Type { get; set; }
        public string WaiterName { get; set; }
        public string Amount { get; set; }
        public string Status { get; set; }
    }

    sealed class StationAnswer
    {
        public string CafeName { get; set; }
        public Employee Employee { get; set; }
        public Register Register { get; set; }
        public PrintRequest[] Requests { get; set; }
    }

    /// <summary>The server of EDU POS, as the employee signed in to the program.</summary>
    sealed class Api
    {
        readonly Settings settings;
        readonly HttpClient http;
        readonly SemaphoreSlim renewing = new SemaphoreSlim(1, 1);
        volatile string accessToken;
        volatile string refreshToken;

        /// <summary>The server no longer takes the session: someone has to sign in again.</summary>
        public event Action SessionEnded;

        public Api(Settings settings)
        {
            this.settings = settings;
            refreshToken = settings.ReadSession();
            http = new HttpClient(new HttpClientHandler { AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate, UseCookies = false })
            {
                Timeout = TimeSpan.FromSeconds(25),
            };
            http.DefaultRequestHeaders.UserAgent.ParseAdd(AppPaths.UserAgent);
        }

        public bool SignedIn { get { return refreshToken != null; } }

        public string Workspace { get { return settings.Workspace ?? "terminal"; } }

        public Uri Server { get { return string.IsNullOrEmpty(settings.Api) ? null : new Uri(settings.Api); } }

        public async Task<Employee> Login(string phone, string password)
        {
            if (Server == null) throw new ApiException(0, "Нет связи с сервером. Проверьте интернет");
            var answer = Json.Read<LoginAnswer>(await Send(HttpMethod.Post, "auth/login",
                new Dictionary<string, object> { { "phone", phone }, { "password", password } }, false).ConfigureAwait(false));
            if (answer == null || answer.User == null || answer.RefreshToken == null) throw new ApiException(500, "Сервер ответил непонятно. Попробуйте ещё раз");
            settings.Phone = phone;
            settings.EmployeeName = answer.User.Name;
            // Whoever has the administration panel prints with its rights, the till's cashier with those of the till.
            settings.Workspace = answer.User.Access != null && answer.User.Access.Admin ? "admin" : "terminal";
            accessToken = answer.AccessToken;
            refreshToken = answer.RefreshToken;
            settings.WriteSession(answer.RefreshToken);
            return answer.User;
        }

        public void Logout()
        {
            accessToken = null;
            refreshToken = null;
            settings.WriteSession(null);
        }

        public async Task<StationAnswer> Station()
        {
            return Json.Read<StationAnswer>(await Send(HttpMethod.Get, "receipt-prints/station", null, true).ConfigureAwait(false));
        }

        /// <summary>The kitchen, the bar and the other stations of the cafe: some of them wait for paper tickets.</summary>
        public async Task<PrepStation[]> Stations()
        {
            return Json.Read<PrepStation[]>(await Send(HttpMethod.Get, "prep-stations", null, true).ConfigureAwait(false));
        }

        public async Task<KitchenTicket[]> TakeTickets(string[] stations)
        {
            return Json.Read<KitchenTicket[]>(await Send(HttpMethod.Post, "kitchen-tickets/take", new Dictionary<string, object> { { "stations", stations } }, true).ConfigureAwait(false));
        }

        public Task TicketPrinted(string ticketId) { return Send(HttpMethod.Post, "kitchen-tickets/" + ticketId + "/printed", null, true); }

        public Task Approve(string requestId) { return Send(HttpMethod.Post, "receipt-prints/" + requestId + "/approve", null, true); }

        public Task Printed(string requestId) { return Send(HttpMethod.Post, "receipt-prints/" + requestId + "/printed", null, true); }

        public async Task<ReceiptDocument> Document(string requestId)
        {
            return Json.Read<ReceiptDocument>(await Send(HttpMethod.Post, "receipt-prints/" + requestId + "/document", null, true).ConfigureAwait(false));
        }

        /// <summary>A token good for at least two more minutes: the live connection is checked only when it opens.</summary>
        public async Task<string> FreshToken()
        {
            var token = accessToken;
            return token != null && ExpiresIn(token) > TimeSpan.FromMinutes(2) ? token : await Renew(token).ConfigureAwait(false);
        }

        async Task<string> Send(HttpMethod method, string path, object body, bool signed)
        {
            var token = signed ? accessToken ?? await Renew(null).ConfigureAwait(false) : null;
            try
            {
                return await SendOnce(method, path, body, token).ConfigureAwait(false);
            }
            catch (ApiException error)
            {
                if (!signed || error.Status != 401) throw;
            }
            return await SendOnce(method, path, body, await Renew(token).ConfigureAwait(false)).ConfigureAwait(false);
        }

        async Task<string> SendOnce(HttpMethod method, string path, object body, string token)
        {
            var server = Server;
            if (server == null) throw new ApiException(0, "Нет связи с сервером");
            using (var message = new HttpRequestMessage(method, new Uri(server, "/api/" + path)))
            {
                if (token != null)
                {
                    message.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                    message.Headers.Add("X-EDU-Workspace", Workspace);
                }
                if (body != null) message.Content = new StringContent(Json.Write(body), Encoding.UTF8, "application/json");
                try
                {
                    using (var answer = await http.SendAsync(message).ConfigureAwait(false))
                    {
                        var text = await answer.Content.ReadAsStringAsync().ConfigureAwait(false);
                        if (answer.IsSuccessStatusCode) return text;
                        throw new ApiException((int)answer.StatusCode, Message(text) ?? "Сервер ответил ошибкой " + (int)answer.StatusCode);
                    }
                }
                catch (HttpRequestException error)
                {
                    throw new ApiException(0, "Нет связи с сервером", error);
                }
                catch (OperationCanceledException error)
                {
                    throw new ApiException(0, "Сервер не ответил вовремя", error);
                }
            }
        }

        /// <summary>One renewal at a time: whoever waited takes the token the first one brought.</summary>
        async Task<string> Renew(string stale)
        {
            await renewing.WaitAsync().ConfigureAwait(false);
            try
            {
                var current = accessToken;
                if (current != null && current != stale) return current;
                var session = refreshToken;
                if (session == null) throw new ApiException(401, "Войдите в программу");
                LoginAnswer answer;
                try
                {
                    answer = Json.Read<LoginAnswer>(await SendOnce(HttpMethod.Post, "auth/refresh",
                        new Dictionary<string, object> { { "refreshToken", session } }, null).ConfigureAwait(false));
                }
                catch (ApiException error)
                {
                    if (error.Status == 401 && refreshToken == session)
                    {
                        Log.Write("the session has ended: " + error.Message);
                        Logout();
                        var ended = SessionEnded;
                        if (ended != null) ended();
                    }
                    throw;
                }
                if (refreshToken != session) throw new ApiException(401, "Войдите в программу");
                accessToken = answer.AccessToken;
                refreshToken = answer.RefreshToken;
                settings.WriteSession(answer.RefreshToken);
                return answer.AccessToken;
            }
            finally
            {
                renewing.Release();
            }
        }

        static TimeSpan ExpiresIn(string token)
        {
            try
            {
                var part = token.Split('.')[1].Replace('-', '+').Replace('_', '/');
                part = part.PadRight(part.Length + (4 - part.Length % 4) % 4, '=');
                var claims = (Dictionary<string, object>)Json.Read(Encoding.UTF8.GetString(Convert.FromBase64String(part)));
                var end = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddSeconds(Convert.ToDouble(claims["exp"]));
                return end - DateTime.UtcNow;
            }
            catch (Exception)
            {
                return TimeSpan.Zero;
            }
        }

        /// <summary>The server explains errors in Russian: one text or a list of them.</summary>
        static string Message(string text)
        {
            try
            {
                var answer = Json.Read(text) as Dictionary<string, object>;
                object message;
                if (answer == null || !answer.TryGetValue("message", out message)) return null;
                var list = message as object[];
                return (list != null && list.Length > 0 ? list[0] : message) as string;
            }
            catch (Exception)
            {
                return null;
            }
        }
    }
}
