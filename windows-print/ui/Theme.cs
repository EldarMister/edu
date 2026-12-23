using System;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using Microsoft.Win32;

namespace EduPos.Print.Ui
{
    /// <summary>The colours of Windows 11 windows, light or dark as Windows is set, changing with it at once.</summary>
    static class Theme
    {
        static readonly Dictionary<string, string[]> Colors = new Dictionary<string, string[]>
        {
            // name, light, dark
            { "Window", new[] { "#F3F3F3", "#202020" } },
            { "Card", new[] { "#B3FFFFFF", "#0DFFFFFF" } },
            { "CardBorder", new[] { "#0F000000", "#19000000" } },
            { "Solid", new[] { "#FBFBFB", "#2C2C2C" } },
            { "Divider", new[] { "#14000000", "#15FFFFFF" } },
            { "Text", new[] { "#E4000000", "#FFFFFF" } },
            { "Muted", new[] { "#9E000000", "#C5FFFFFF" } },
            { "Accent", new[] { "#0067C0", "#4CC2FF" } },
            { "AccentHover", new[] { "#1975C5", "#47B1E8" } },
            { "AccentPressed", new[] { "#3183CA", "#42A1D2" } },
            { "OnAccent", new[] { "#FFFFFF", "#000000" } },
            { "Control", new[] { "#B3FFFFFF", "#0FFFFFFF" } },
            { "ControlHover", new[] { "#80F9F9F9", "#15FFFFFF" } },
            { "ControlPressed", new[] { "#4DF9F9F9", "#08FFFFFF" } },
            { "ControlBorder", new[] { "#1F000000", "#18FFFFFF" } },
            { "InputBorder", new[] { "#73000000", "#8BFFFFFF" } },
            { "Subtle", new[] { "#0A000000", "#0FFFFFFF" } },
            { "Disabled", new[] { "#5C000000", "#5DFFFFFF" } },
            { "Scroll", new[] { "#72000000", "#8BFFFFFF" } },
            { "Ok", new[] { "#0F7B0F", "#6CCB5F" } },
            { "OkBack", new[] { "#DFF6DD", "#393D1B" } },
            { "Warning", new[] { "#9D5D00", "#FCE100" } },
            { "WarningBack", new[] { "#FFF4CE", "#433519" } },
            { "Error", new[] { "#C42B1C", "#FF99A4" } },
            { "ErrorBack", new[] { "#FDE7E9", "#442726" } },
            { "Busy", new[] { "#0067C0", "#4CC2FF" } },
            { "BusyBack", new[] { "#D9EBF9", "#1B3A4B" } },
            { "Off", new[] { "#5D5D5D", "#C5C5C5" } },
            { "OffBack", new[] { "#E9E9E9", "#3A3A3A" } },
        };

        public static bool Dark { get; private set; }
        public static event Action Changed;

        public static void Attach(Application app)
        {
            app.Resources.MergedDictionaries.Add(new ResourceDictionary { Source = new Uri("pack://application:,,,/ui/Styles.xaml") });
            Apply(app);
            SystemEvents.UserPreferenceChanged += (sender, change) => app.Dispatcher.BeginInvoke(new Action(() =>
            {
                if (IsDark() == Dark) return;
                Apply(app);
                var changed = Changed;
                if (changed != null) changed();
            }));
        }

        static void Apply(Application app)
        {
            Dark = IsDark();
            foreach (var color in Colors)
            {
                var brush = new SolidColorBrush((Color)ColorConverter.ConvertFromString(color.Value[Dark ? 1 : 0]));
                brush.Freeze();
                app.Resources[color.Key] = brush;
            }
        }

        static bool IsDark()
        {
            // For the developers: the other theme without changing the one of Windows.
            var asked = AppPaths.IsPortable ? Environment.GetEnvironmentVariable("EDUPOS_PRINT_THEME") : null;
            if (asked != null) return asked == "dark";
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))
                {
                    return key != null && 0.Equals(key.GetValue("AppsUseLightTheme"));
                }
            }
            catch (Exception)
            {
                return false;
            }
        }

        /// <summary>The title bar follows the theme; Windows 11 also gives the window its material.</summary>
        public static void Dress(Window window)
        {
            window.SourceInitialized += (sender, e) =>
            {
                var handle = new WindowInteropHelper(window).Handle;
                Native.DarkTitle(handle, Dark);
                Action follow = () => Native.DarkTitle(handle, Dark);
                Changed += follow;
                window.Closed += (closed, args) => Changed -= follow;
                if (!Native.Mica(handle)) return;
                window.Background = Brushes.Transparent;
                HwndSource.FromHwnd(handle).CompositionTarget.BackgroundColor = System.Windows.Media.Colors.Transparent;
            };
        }
    }
}
