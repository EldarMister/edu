using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Media;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>What an employee has chosen for the messages of this till (frontend/src/services/kitchenVoiceSettings.ts).</summary>
    sealed class VoiceChoice
    {
        public string Speaker { get; set; }
        public double Rate { get; set; }
        public bool Muted { get; set; }
        public bool Silent { get; set; }

        public static readonly string[][] Speakers = { new[] { "baya", "Baya" }, new[] { "kseniya", "Ksenia" }, new[] { "xenia", "Xenia" }, new[] { "eugene", "Eugene" }, new[] { "aidar", "Aidar" } };
        public static readonly double[] Rates = { .8, .9, 1, 1.1, 1.2, 1.5 };

        public VoiceChoice() { Speaker = "baya"; Rate = 1; }
    }

    /// <summary>
    /// The voice that names a ready dish and its table to the waiter whose order it is (frontend/src/services/waiterVoice.ts,
    /// features/waiter/useWaiterRealtime.ts). The phrases go one after another; without the speech service there is silence.
    /// </summary>
    sealed class Voice
    {
        /// <summary>A phrase matters only at once: what waited longer than this is not said any more.</summary>
        static readonly TimeSpan Old = TimeSpan.FromSeconds(30);

        static readonly string[] Tests =
        {
            "Стол шесть, терраса. Заказ номер двадцать четыре готов. Заберите на кухне два лагмана и салат из свежих овощей.",
            "Стол три, основной зал. Для заказа номер двенадцать готов шашлык с картофелем. Остальные блюда ещё готовятся.",
            "Стол восемь, терраса. Бар приготовил чайник зелёного чая, два лимонада и один капучино. Заберите напитки.",
            "Стол пять, основной зал. Кухня не сможет приготовить куриный суп для заказа номер семнадцать. Уточните у гостей, чем заменить блюдо.",
            "Стол два, кабина. В заказе номер тридцать один отменены два чизкейка и порция мороженого. Остальные позиции остаются в заказе.",
            "Стол четыре, терраса. Счёт по заказу номер двадцать распечатан. Заберите его у администратора и отнесите гостям.",
        };

        readonly App app;
        readonly Queue<KeyValuePair<DateTime, string>> waiting = new Queue<KeyValuePair<DateTime, string>>();
        readonly Dictionary<string, string> said = new Dictionary<string, string>();
        readonly MediaPlayer player = new MediaPlayer();
        TaskCompletionSource<bool> playing;
        bool pumping;
        int test;

        public Voice(App app)
        {
            this.app = app;
            player.MediaEnded += (sender, e) => playing?.TrySetResult(true);
            player.MediaFailed += (sender, e) => playing?.TrySetException(e.ErrorException);
        }

        public VoiceChoice Choice
        {
            get
            {
                var user = app.Store.User;
                var voices = app.State.Voices;
                return user != null && voices != null && voices.TryGetValue(user.Id, out var known) ? known : new VoiceChoice();
            }
        }

        public void Save(VoiceChoice choice)
        {
            if (app.Store.User == null) return;
            if (app.State.Voices == null) app.State.Voices = new Dictionary<string, VoiceChoice>();
            app.State.Voices[app.Store.User.Id] = choice;
            app.State.Save();
            if (choice.Silent) Stop();
        }

        public void Stop()
        {
            waiting.Clear();
            player.Stop();
            playing?.TrySetResult(false);
        }

        /// <summary>Someone else is at the till now.</summary>
        public void Forget() { Stop(); said.Clear(); }

        /// <summary>One phrase after another each time the button is pressed.</summary>
        public async Task Test()
        {
            waiting.Clear();
            await Play(Tests[test], Choice);
            test = (test + 1) % Tests.Length;
        }

        /// <summary>An order has changed: its waiter hears what is ready or refused, and hears it once.</summary>
        public void Tell(Order order)
        {
            var user = app.Store.User;
            if (user == null || order == null || order.Waiter == null || order.Waiter.Id != user.Id) return;
            var text = Text(order);
            if (text == null) return;
            var key = order.Status + ":" + text;
            if (said.TryGetValue(order.Id, out var last) && last == key) return;
            said[order.Id] = key;
            if (Choice.Silent) return;
            waiting.Enqueue(new KeyValuePair<DateTime, string>(DateTime.Now, text.Trim()));
            Pump();
        }

        async void Pump()
        {
            if (pumping) return;
            pumping = true;
            try
            {
                while (waiting.Count > 0)
                {
                    var next = waiting.Dequeue();
                    if (DateTime.Now - next.Key > Old || Choice.Silent) continue;
                    try { await Play(next.Value, Choice); }
                    catch (Exception error) { Log.Error("voice", error); }
                }
            }
            finally { pumping = false; }
        }

        async Task Play(string text, VoiceChoice choice)
        {
            var who = app.Store.User;
            var sound = await app.Server.Speech(text, choice.Speaker);
            if (who != app.Store.User) return;
            // Windows plays only a file.
            var file = Path.Combine(AppPaths.Data, "voice.wav");
            player.Close();
            File.WriteAllBytes(file, sound);
            var done = playing = new TaskCompletionSource<bool>();
            player.Open(new Uri(file));
            player.SpeedRatio = choice.Rate;
            player.Play();
            await Task.WhenAny(done.Task, Task.Delay(TimeSpan.FromMinutes(1)));
            player.Close();
            if (done.Task.IsFaulted) throw done.Task.Exception.InnerException;
        }

        // ---- what to say ----

        static readonly string[] Units = { "ноль", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять", "десять", "одиннадцать", "двенадцать", "тринадцать", "четырнадцать", "пятнадцать", "шестнадцать", "семнадцать", "восемнадцать", "девятнадцать" };
        static readonly string[] Tens = { "", "", "двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто" };
        static readonly string[] Hundreds = { "", "сто", "двести", "триста", "четыреста", "пятьсот", "шестьсот", "семьсот", "восемьсот", "девятьсот" };

        static string Words(decimal number)
        {
            if (number < 0 || number >= 1000 || number != Math.Floor(number)) return Format.Plain(number);
            var value = (int)number;
            if (value == 0) return Units[0];
            int rest = value % 100;
            return string.Join(" ", new[] { Hundreds[value / 100], rest < 20 ? null : Tens[rest / 10], rest == 0 ? null : rest < 20 ? Units[rest] : rest % 10 == 0 ? null : Units[rest % 10] }.Where(part => !string.IsNullOrEmpty(part)));
        }

        static string Place(Order order)
        {
            if (Orders.Away(order)) return order.Source == "pickup" ? "Самовывоз." : "Доставка.";
            var hall = order.Table == null || order.Table.Hall == null ? null : (order.Table.Hall.Name ?? "").Trim();
            var table = order.Table == null ? "Стол не указан." : "Стол номер " + Words(order.Table.Number) + ".";
            return string.IsNullOrEmpty(hall) ? table : "Зал " + hall + ". " + table;
        }

        static string Named(string name, string variant) { return string.IsNullOrEmpty(variant) ? name : name + " " + variant; }

        static string Part(OrderSetPart part) { return part.Action == "replaced" && !string.IsNullOrEmpty(part.FinalNameSnapshot) ? Named(part.FinalNameSnapshot, part.FinalVariantNameSnapshot) : part.OriginalNameSnapshot; }

        static string Dishes(Order order, string status)
        {
            var names = new List<string>();
            foreach (var item in order.Items ?? new OrderItem[0])
            {
                if (item.Status == status && (status == "rejected" || item.PrepStation != "none")) names.Add(Named(item.DishNameSnapshot, item.DishVariantNameSnapshot));
                names.AddRange((item.SetComponents ?? new OrderSetPart[0]).Where(part => part.Status == status).Select(Part));
            }
            return string.Join(", ", names.Select(name => (name ?? "").Trim()).Where(name => name != "").Distinct());
        }

        static string Text(Order order)
        {
            if (order.Voice != null && order.Voice.SuppressWaiter) return null;
            if (order.Voice != null && !string.IsNullOrEmpty(order.Voice.WaiterText)) return order.Voice.WaiterText;
            Func<string, string> with = status => { var names = Dishes(order, status); return names == "" ? "" : ": " + names; };
            switch (order.Status)
            {
                case "accepted_by_kitchen": case "cooking": case "ready":
                    var ready = Dishes(order, "ready");
                    return ready == "" ? null : "Готово: " + ready + ". " + Place(order) + " Заберите.";
                case "cancelled": return "Заказ отменён" + with("cancelled") + ". " + Place(order);
                case "rejected": return "Кухня отказала" + with("rejected") + ". " + Place(order);
                case "partially_rejected": return "Кухня отказала блюдо" + with("rejected") + ". " + Place(order);
                default: return null;
            }
        }
    }
}
