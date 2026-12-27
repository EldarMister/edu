using System;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>
    /// The live events of the server: orders, tables, the menu and print requests change on the till the moment they change
    /// anywhere. It speaks just enough of the Socket.IO protocol to sign in, answer pings and read events.
    /// </summary>
    sealed class Live
    {
        readonly Func<Server> who;
        volatile CancellationTokenSource session;

        /// <summary>The event's name and its data, on a background thread.</summary>
        public event Action<string, object> Received;
        /// <summary>The connection has opened: what came while it was closed has to be asked for.</summary>
        public event Action Opened;
        public event Action Closed;

        public bool Connected { get; private set; }

        /// <summary>Since when there is no connection; null while there is one or nobody is signed in.</summary>
        public DateTime? Lost { get { var ticks = Interlocked.Read(ref lost); return ticks == 0 ? (DateTime?)null : new DateTime(ticks); } private set { Interlocked.Exchange(ref lost, value == null ? 0 : value.Value.Ticks); } }
        long lost;

        /// <param name="who">In whose name it is open; null — nobody's.</param>
        public Live(Func<Server> who) { this.who = who; }

        /// <summary>Another employee has signed in, or nobody: the connection opens anew in their name.</summary>
        public void Reset()
        {
            try { session?.Cancel(); }
            catch (ObjectDisposedException) { }
        }

        public async Task Run(CancellationToken stop)
        {
            var pause = 1;
            while (!stop.IsCancellationRequested)
            {
                var server = who();
                if (server == null || server.Address == null) Lost = null;
                else
                {
                    Lost = Lost ?? DateTime.Now;
                    try
                    {
                        await Session(server, stop, () => pause = 1).ConfigureAwait(false);
                    }
                    catch (Exception error)
                    {
                        if (stop.IsCancellationRequested) return;
                        // Cancelled — by Reset, for the next employee, or after a minute of silence: the next session follows.
                        if (pause == 1 && !(error is OperationCanceledException)) Log.Error("live events", error);
                    }
                    if (Connected)
                    {
                        Connected = false;
                        Lost = DateTime.Now;
                        Closed?.Invoke();
                    }
                }
                try { await Task.Delay(TimeSpan.FromSeconds(pause), stop).ConfigureAwait(false); }
                catch (OperationCanceledException) { return; }
                pause = server != null && server.SignedIn ? Math.Min(pause * 2, 5) : 1;
            }
        }

        async Task Session(Server server, CancellationToken stop, Action onOpen)
        {
            var token = await server.FreshToken().ConfigureAwait(false);
            var address = new UriBuilder(server.Address)
            {
                Scheme = server.Address.Scheme == Uri.UriSchemeHttps ? "wss" : "ws",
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
                    // The transport is open: the employee signs in with their token.
                    if (message.StartsWith("0", StringComparison.Ordinal)) await Say(socket, "40" + Json.Write(new { token, workspace = "terminal" }), silence.Token).ConfigureAwait(false);
                    else if (message == "2") await Say(socket, "3", silence.Token).ConfigureAwait(false);
                    else if (message.StartsWith("40", StringComparison.Ordinal))
                    {
                        Connected = true;
                        Lost = null;
                        onOpen();
                        Opened?.Invoke();
                    }
                    else if (message.StartsWith("41", StringComparison.Ordinal) || message.StartsWith("44", StringComparison.Ordinal)) return;
                    else if (message.StartsWith("42", StringComparison.Ordinal)) Read(message);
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
                if (start < 0 || !(Json.Read(message.Substring(start)) is object[] parts) || parts.Length == 0 || !(parts[0] is string name)) return;
                Received?.Invoke(name, parts.Length > 1 ? parts[1] : null);
            }
            catch (Exception error)
            {
                Log.Error("live event", error);
            }
        }
    }
}
