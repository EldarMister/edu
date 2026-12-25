using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>What a printer is for: receipts, bills before payment, or the cooks' tickets of a station.</summary>
    sealed class PrinterUse
    {
        /// <summary>«чеков», «счетов» or «бегунков»: the printer of what it is.</summary>
        public string Of;
        /// <summary>In the list of devices.</summary>
        public string Name;
        /// <summary>For tickets only.</summary>
        public PrepStation Station;
        /// <summary>null — not chosen.</summary>
        public string Printer;
    }

    sealed class Device
    {
        public string Name;
        public PrinterState State;
        /// <summary>It prints on paper by itself.</summary>
        public bool Real { get { return !State.ToFile && !State.Fax; } }
    }

    /// <summary>
    /// The printers of this computer (Windows is asked, not the server). The chosen ones are watched all the time: when one is
    /// switched off, out of paper or broken, the cashier hears of it, and a strip stays above the screen until it is well again.
    /// </summary>
    sealed partial class Devices
    {
        /// <summary>A paper that did not come out is spoken of this long, though Windows sees nothing wrong with the printer.</summary>
        static readonly TimeSpan Lasts = TimeSpan.FromMinutes(1);
        /// <summary>The same is not said twice in a row.</summary>
        static readonly TimeSpan Quiet = TimeSpan.FromSeconds(10);

        sealed class Trouble
        {
            public string Text;
            /// <summary>How many times in a row Windows has said so: a blink of the cable is not a trouble yet.</summary>
            public int Times;
            public bool Told, Seen;
            public DateTime Failed, Said;
        }

        readonly App app;
        readonly Dictionary<string, Trouble> troubles = new Dictionary<string, Trouble>();
        bool reading;
        string drawn;

        public Devices(App app) { this.app = app; All = new List<Device>(); }

        /// <summary>What is known now: the chosen printers, and every printer while the list of devices is open.</summary>
        public List<Device> All { get; private set; }

        public List<PrinterUse> Uses
        {
            get
            {
                var settings = app.Settings;
                var uses = new List<PrinterUse>
                {
                    new PrinterUse { Of = "чеков", Name = Lang.T("Чеки"), Printer = Known(settings.Printer) },
                    new PrinterUse { Of = "счетов", Name = Lang.T("Счета"), Printer = Known(settings.BillPrinter) ?? Known(settings.Printer) },
                };
                uses.AddRange(app.Store.Stations.Where(station => station.Prints).Select(station =>
                    new PrinterUse { Of = "бегунков", Name = Lang.T("Бегунки") + ": " + station.Name, Station = station, Printer = KitchenTickets.PrinterOf(settings, station.Id) }));
                return uses;
            }
        }

        static string Known(string printer) { return string.IsNullOrEmpty(printer) ? null : printer; }

        /// <summary>Whoever comes to the till next hears of a trouble anew.</summary>
        public void Forget() { troubles.Clear(); drawn = null; window = null; }

        public void Tick(int seconds) { if (seconds % 3 == 0) Ask(); }

        /// <summary>Asks Windows. A printer of the network may take its time to answer: the till does not wait for it.</summary>
        async void Ask()
        {
            if (reading) return;
            reading = true;
            try
            {
                var used = Uses.Select(use => use.Printer).Where(name => name != null).Distinct().ToList();
                var whole = window != null;
                var found = await Task.Run(() => (whole ? Printers.Names() : new List<string>()).Union(used).Select(Read).ToList());
                All = found.OrderBy(device => device.State.Fax ? 2 : device.State.ToFile ? 1 : 0).ThenBy(device => device.Name, StringComparer.CurrentCultureIgnoreCase).ToList();
                if (whole) listed = true;
                foreach (var name in troubles.Keys.Where(name => !used.Contains(name)).ToList()) troubles.Remove(name);
                foreach (var device in All.Where(device => used.Contains(device.Name))) Judge(device);
                Redraw();
            }
            catch (Exception error) { Log.Error("printers", error); }
            finally { reading = false; }
        }

        static Device Read(string name)
        {
            var state = Printers.State(name);
            if (state.Problem == null) state.Problem = Printers.Unreachable(name);
            return new Device { Name = name, State = state };
        }

        void Judge(Device device)
        {
            var problem = device.State.Problem;
            troubles.TryGetValue(device.Name, out var trouble);
            if (problem == null)
            {
                if (trouble == null) return;
                trouble.Times = 0;
                if (!trouble.Seen && DateTime.Now - trouble.Failed < Lasts) return;
                troubles.Remove(device.Name);
                if (trouble.Seen && trouble.Told) app.Shell.Say(Lang.T("Принтер снова готов") + ": «" + device.Name + "»", Note.Success, 5);
                return;
            }
            if (trouble == null) troubles[device.Name] = trouble = new Trouble();
            trouble.Text = problem;
            if (++trouble.Times < 2) return;
            trouble.Seen = true;
            if (trouble.Told) return;
            trouble.Told = true;
            Tell(device.Name, trouble, true);
        }

        /// <summary>A paper has not come out.</summary>
        /// <param name="shows">Nobody else shows it: tickets print by themselves.</param>
        public void Fail(string printer, string problem, bool shows = false)
        {
            if (string.IsNullOrEmpty(printer)) return;
            if (!troubles.TryGetValue(printer, out var trouble)) troubles[printer] = trouble = new Trouble();
            var known = trouble.Told;
            trouble.Text = problem;
            trouble.Failed = DateTime.Now;
            trouble.Told = true;
            Tell(printer, trouble, shows && !known);
            Redraw();
        }

        /// <summary>A paper has come out: whatever was wrong is over.</summary>
        public void Worked(string printer)
        {
            if (printer != null && troubles.Remove(printer)) Redraw();
        }

        void Tell(string printer, Trouble trouble, bool shows)
        {
            var uses = Uses.Where(use => use.Printer == printer).ToList();
            var tickets = uses.Where(use => use.Station != null).ToList();
            if (shows) app.Shell.Say(Words(printer, trouble.Text) + (tickets.Count == 0 ? "" : ". " + Lang.T("Бегунки выйдут сами, как только он заработает")), Note.Error, 10);
            if (DateTime.Now - trouble.Said < Quiet) return;
            trouble.Said = DateTime.Now;
            // A Russian voice stumbles over the English word.
            app.Voice.Warn("Внимание! " + Named(uses, trouble.Text).Replace(" в Windows", "").Replace(" Windows", "") + "." + (tickets.Count == 0 ? "" : " " + string.Join(", ", tickets.Select(use => use.Station.Name)) + "."));
        }

        /// <summary>The strip above the screen; null — every chosen printer is well.</summary>
        public string Strip
        {
            get
            {
                var told = troubles.Where(pair => pair.Value.Told).ToList();
                return told.Count == 0 ? null : string.Join(" · ", told.Select(pair => Words(pair.Key, pair.Value.Text)));
            }
        }

        /// <summary>What is wrong with this printer; null — nothing.</summary>
        string ProblemOf(string printer)
        {
            if (printer != null && troubles.TryGetValue(printer, out var trouble) && trouble.Told) return trouble.Text;
            return All.Where(device => device.Name == printer).Select(device => device.State.Problem).FirstOrDefault();
        }

        /// <summary>The words for the screen: which printer it is, what is wrong with it, and its name in Windows.</summary>
        string Words(string printer, string problem)
        {
            var uses = Uses.Where(use => use.Printer == printer).ToList();
            var stations = uses.Where(use => use.Station != null).Select(use => use.Station.Name).ToList();
            // The endings are Russian: the other language names the printer first.
            var text = Lang.Kyrgyz ? Lang.T(Owners.FirstOrDefault(name => name == "Принтер " + Whose(uses)) ?? "Принтер") + ": " + Lang.T(problem) : Named(uses, problem);
            return text + (stations.Count == 0 ? "" : " (" + string.Join(", ", stations) + ")") + " · «" + printer + "»";
        }

        static readonly string[] Owners = { "Принтер чеков", "Принтер счетов", "Принтер бегунков", "Принтер чеков и бегунков", "Принтер счетов и бегунков" };

        static string Whose(List<PrinterUse> uses)
        {
            var kinds = uses.Select(use => use.Of).Distinct().ToList();
            // A bill before payment is a receipt too.
            if (kinds.Contains("чеков")) kinds.Remove("счетов");
            return string.Join(" и ", kinds);
        }

        static readonly Regex Printer = new Regex(@"\bпринтер[а-я]*", RegexOptions.IgnoreCase);

        /// <summary>«В принтере закончилась бумага» of the printer of receipts is «В принтере чеков закончилась бумага».</summary>
        static string Named(List<PrinterUse> uses, string problem)
        {
            var whose = Whose(uses);
            if (whose == "") return problem;
            return Printer.IsMatch(problem) ? Printer.Replace(problem, word => word.Value + " " + whose, 1) : "Принтер " + whose + ": " + problem;
        }

        /// <summary>The screen is drawn anew only when something on it has changed.</summary>
        void Redraw()
        {
            var now = Strip + "|" + string.Join("|", All.Select(device => device.Name + device.State.Problem + device.State.Waiting));
            if (now == drawn) return;
            drawn = now;
            app.Shell.Invalidate();
            if (window != null && window.IsOpen && !window.Busy) window.Draw();
        }
    }
}
