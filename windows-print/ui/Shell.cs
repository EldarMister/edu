using System;
using System.Drawing;
using System.Windows;
using System.Windows.Threading;
using Forms = System.Windows.Forms;

namespace EduPos.Print.Ui
{
    /// <summary>
    /// The program while it runs: the station, the icon next to the clock and, when asked for, the window. Closing the
    /// window leaves the station printing; only «Выход» in the icon's menu ends it.
    /// </summary>
    sealed class Shell : IDisposable
    {
        readonly Application app;
        readonly SiteInfo site;
        readonly Forms.NotifyIcon tray;
        readonly Forms.MenuItem pauseItem;
        readonly DispatcherTimer clock;
        MainWindow window;
        Icon icon;
        string shownTone;

        public Settings Settings { get; private set; }
        public Station Station { get; private set; }
        public Updater Updater { get; private set; }

        public Shell(Application app, Instance instance)
        {
            this.app = app;
            Settings = Settings.Load();
            if (!AppPaths.RunsInstalled) Settings.Site = SiteInfo.FromProgramFile(AppPaths.CurrentExe) ?? Settings.Site;
            site = new SiteInfo(Settings);
            Station = new Station(Settings, new Api(Settings), site);
            Updater = new Updater(site, () => Station.Busy, arguments => OnUi(() => { Updater.Launch(arguments + (window == null ? " --background" : "")); Quit(); }));

            // The menu of Windows itself, not one drawn by the program.
            pauseItem = new Forms.MenuItem("", (sender, e) => SetPaused(!Settings.Paused));
            tray = new Forms.NotifyIcon
            {
                ContextMenu = new Forms.ContextMenu(new[]
                {
                    new Forms.MenuItem("Открыть", (sender, e) => ShowWindow()) { DefaultItem = true },
                    pauseItem,
                    new Forms.MenuItem("-"),
                    new Forms.MenuItem("Выход", (sender, e) => AskToQuit()),
                }),
            };
            tray.MouseClick += (sender, e) => { if (e.Button == Forms.MouseButtons.Left) ShowWindow(); };
            tray.BalloonTipClicked += (sender, e) => ShowWindow();

            Station.Changed += () => OnUi(ShowState);
            Station.Notice += (title, text) => OnUi(() => tray.ShowBalloonTip(10000, title, text, Forms.ToolTipIcon.Warning));
            clock = new DispatcherTimer(TimeSpan.FromSeconds(5), DispatcherPriority.Background, (sender, e) => ShowState(), app.Dispatcher);
            instance.Listen(() => OnUi(ShowWindow), () => OnUi(Quit));
            app.SessionEnding += (sender, e) => Quit();

            ShowState();
            tray.Visible = true;
            KeepAwake();
            Station.Start();
            Updater.Start();
            Station.Poll();
        }

        /// <summary>Started with Windows but unable to print until someone comes.</summary>
        public bool NeedsAttention { get { return !Station.SignedIn; } }

        void OnUi(Action action) { app.Dispatcher.BeginInvoke(action); }

        public void ShowWindow()
        {
            if (window == null)
            {
                window = new MainWindow(this);
                window.Closed += (sender, e) => { window = null; HintOnce(); };
            }
            window.Show();
            if (window.WindowState == WindowState.Minimized) window.WindowState = WindowState.Normal;
            window.Activate();
        }

        /// <summary>The first time the window is closed the program says where it went.</summary>
        void HintOnce()
        {
            if (Settings.TrayHintShown || app.Dispatcher.HasShutdownStarted) return;
            Settings.TrayHintShown = true;
            Settings.Save();
            tray.ShowBalloonTip(8000, "Программа работает в фоне", "Чеки продолжают печататься. Открыть окно — значок EDU POS у часов.", Forms.ToolTipIcon.Info);
        }

        public void SetPaused(bool paused)
        {
            Station.SetPaused(paused);
            KeepAwake();
        }

        public void KeepAwake() { Native.KeepAwake(Settings.KeepAwake && !Settings.Paused); }

        void ShowState()
        {
            var status = Station.Status();
            var text = AppPaths.AppName + "\n" + status.Title;
            // Windows takes at most 63 characters here.
            tray.Text = text.Length > 63 ? text.Substring(0, 62) + "…" : text;
            pauseItem.Text = Settings.Paused ? "Продолжить печать" : "Приостановить печать";
            pauseItem.Enabled = Station.SignedIn;
            var tone = status.Tone.ToString();
            if (tone == shownTone) return;
            shownTone = tone;
            var before = icon;
            tray.Icon = icon = DrawIcon(status.Tone);
            if (before != null) { Native.DestroyIcon(before.Handle); before.Dispose(); }
        }

        /// <summary>The program's icon with a dot when it needs a look: red — it does not print, yellow — not set up, grey — paused.</summary>
        static Icon DrawIcon(Tone tone)
        {
            var size = Forms.SystemInformation.SmallIconSize.Width;
            using (var stream = Application.GetResourceStream(new Uri("pack://application:,,,/assets/app.ico")).Stream)
            using (var source = new Icon(stream, size, size))
            using (var picture = new Bitmap(size, size))
            {
                using (var g = Graphics.FromImage(picture))
                {
                    g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
                    g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                    using (var mark = source.ToBitmap()) g.DrawImage(mark, 0, 0, size, size);
                    if (tone != Tone.Ok && tone != Tone.Busy)
                    {
                        var dot = size * 0.5f;
                        var color = tone == Tone.Error ? Color.FromArgb(232, 17, 35) : tone == Tone.Warning ? Color.FromArgb(255, 185, 0) : Color.FromArgb(160, 160, 160);
                        using (var brush = new SolidBrush(color)) g.FillEllipse(brush, size - dot, size - dot, dot - 0.5f, dot - 0.5f);
                    }
                }
                return Icon.FromHandle(picture.GetHicon());
            }
        }

        void AskToQuit()
        {
            const string text = "Чеки и счета по заявкам официантов перестанут печататься на этом компьютере, пока вы не откроете программу снова.\n\nЗакрыть программу?";
            var answer = window != null ? MessageBox.Show(window, text, AppPaths.AppName, MessageBoxButton.YesNo, MessageBoxImage.Warning, MessageBoxResult.No)
                : MessageBox.Show(text, AppPaths.AppName, MessageBoxButton.YesNo, MessageBoxImage.Warning, MessageBoxResult.No);
            if (answer == MessageBoxResult.Yes) Quit();
        }

        void Quit()
        {
            Station.Stop();
            tray.Visible = false;
            app.Shutdown();
        }

        public void Dispose()
        {
            clock.Stop();
            tray.Dispose();
        }
    }
}
