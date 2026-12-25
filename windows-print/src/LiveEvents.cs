using System;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace EduPos.Print
{
    /// <summary>
    /// The live events of the server: a waiter's request comes the moment it is sent. It speaks just enough of the
    /// Socket.IO protocol to sign in, answer pings and read events. Without it the program asks the server more often.
    /// </summary>
    sealed class LiveEvents
    {
        readonly Api api;
        volatile CancellationTokenSource session;

        public event Action<PrintRequest> Requested;
        public event Action SettingsChanged;
        /// <summary>There is something new for the cooks.</summary>
        public event Action TicketsChanged;
        /// <summary>The connection has opened: what came while it was closed has to be asked for.</summary>
        public event Action Opened;
        /// <summary>The connection is lost: the next question to the server must not wait its usual half a minute.</summary>
        public event Action Closed;

        public bool Connected { get; private set; }

        public LiveEvents(Api api) { this.api = api; }

        /// <summary>Another employee has signed in, or nobody: the connection opens anew in their name.</summary>
        public void Reset()
        {
            var open = session;
            if (open == null) return;
            try { open.Cancel(); }
            catch (ObjectDisposedException) { }
        }

        public async Task Run(CancellationToken stop)
        {
            var pause = 1;
            while (!stop.IsCancellationRequested)
            {
                if (api.SignedIn && api.Server != null)
                {
                    try
                    {
                        await Session(stop, () => pause = 1).ConfigureAwait(false);
                    }
                    catch (Exception error)
                    {
                        if (stop.IsCancellationRequested) return;
                        if (pause == 1) Log.Error("live events", error);
                    }
                    if (Connected)
                    {
                        Connected = false;
                        Raise(Closed);
                    }
                }
                try
                {
                    await Task.Delay(TimeSpan.FromSeconds(pause), stop).ConfigureAwait(false);
                }
                catch (OperationCanceledException)
                {
                    return;
                }
                pause = Math.Min(pause * 2, 15);
            }
        }

        async Task Session(CancellationToken stop, Action onOpen)
        {
            var token = await api.FreshToken().ConfigureAwait(false);
            var address = new UriBuilder(api.Server)
            {
                Scheme = api.Server.Scheme == Uri.UriSchemeHttps ? "wss" : "ws",
                Path = "/socket.io/",
                Query = "EIO=4&transport=websocket",
            };
            using (var socket = new ClientWebSocket())
            using (var silence = CancellationTokenSource.CreateLinkedTokenSource(stop))
            {
                // The server pings every 25 seconds: a minute without a word means the connection is dead.
                session = silence;
                silence.CancelAfter(TimeSpan.FromSeconds(60));
                await socket.ConnectAsync(address.Uri, silence.Token).ConfigureAwait(false);
                var buffer = new byte[16 * 1024];
                var text = new StringBuilder();
                var decoder = Encoding.UTF8.GetDecoder();
                var chars = new char[buffer.Length + 4];
                while (socket.State == WebSocketState.Open)
                {
                    var part = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), silence.Token).ConfigureAwait(false);
                    silence.CancelAfter(TimeSpan.FromSeconds(60));
                    if (part.MessageType == WebSocketMessageType.Close) return;
                    text.Append(chars, 0, decoder.GetChars(buffer, 0, part.Count, chars, 0, part.EndOfMessage));
                    if (!part.EndOfMessage) continue;
                    var message = text.ToString();
                    text.Clear();
                    if (message.StartsWith("0", StringComparison.Ordinal))
                    {
                        // The transport is open: the employee signs in with their token.
                        await Say(socket, "40" + Json.Write(new { token, workspace = api.Workspace }), silence.Token).ConfigureAwait(false);
                    }
                    else if (message == "2")
                    {
                        await Say(socket, "3", silence.Token).ConfigureAwait(false);
                    }
                    else if (message.StartsWith("40", StringComparison.Ordinal))
                    {
                        Connected = true;
                        onOpen();
                        Raise(Opened);
                    }
                    else if (message.StartsWith("41", StringComparison.Ordinal) || message.StartsWith("44", StringComparison.Ordinal))
                    {
                        return;
                    }
                    else if (message.StartsWith("42", StringComparison.Ordinal))
                    {
                        Read(message);
                    }
                }
            }
        }

        static Task Say(ClientWebSocket socket, string text, CancellationToken stop)
        {
            return socket.SendAsync(new ArraySegment<byte>(Encoding.UTF8.GetBytes(text)), WebSocketMessageType.Text, true, stop);
        }

        /// <summary>42["event",{…}]; a number may stand before the list.</summary>
        void Read(string message)
        {
            try
            {
                var start = message.IndexOf('[');
                if (start < 0) return;
                var parts = Json.Read(message.Substring(start)) as object[];
                if (parts == null || parts.Length == 0) return;
                var name = parts[0] as string;
                if (name == "receipt_print_request_created" && parts.Length > 1)
                {
                    var request = Json.Convert<PrintRequest>(parts[1]);
                    var handler = Requested;
                    if (request != null && request.Id != null && handler != null) handler(request);
                }
                else if (name == "settings:updated")
                {
                    Raise(SettingsChanged);
                }
                else if (name == "kitchen:tickets_changed")
                {
                    Raise(TicketsChanged);
                }
            }
            catch (Exception error)
            {
                Log.Error("live event", error);
            }
        }

        static void Raise(Action handler)
        {
            if (handler != null) handler();
        }
    }
}
