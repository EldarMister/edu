using System;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Media;

namespace EduPos.Till
{
    /// <summary>The till's colours, black or light as this computer is set (frontend/src/features/waiter/pos/pos.css).</summary>
    static class Skin
    {
        static readonly Dictionary<string, string[]> Colours = new Dictionary<string, string[]>
        {
            // name: black, light
            { "Bg", new[] { "#000000", "#D3D8DF" } }, { "Tile", new[] { "#333333", "#FFFFFF" } }, { "TileHover", new[] { "#3D3D3D", "#F1F4F8" } },
            { "Dark", new[] { "#1F1F1F", "#ECEFF3" } }, { "DarkHover", new[] { "#2A2A2A", "#E2E6EC" } }, { "Press", new[] { "#474747", "#E0E5EB" } },
            { "Accent", new[] { "#2664D8", "#2664D8" } }, { "AccentOff", new[] { "#173A7A", "#A9C3F0" } }, { "AccentOffInk", new[] { "#9DB8E8", "#FFFFFF" } },
            { "Green", new[] { "#00CF6C", "#00A857" } }, { "GreenDark", new[] { "#0B3D20", "#D3F3E2" } }, { "GreenOff", new[] { "#14502F", "#A8DCC1" } },
            { "GreenOffInk", new[] { "#8FBFA3", "#F2FBF6" } }, { "SaveOff", new[] { "#3F6B52", "#9BCAB2" } }, { "Red", new[] { "#CC1000", "#CC1000" } }, { "RedDark", new[] { "#3D0A0C", "#FDE0DE" } },
            { "Error", new[] { "#FF6B5E", "#C41200" } }, { "Muted", new[] { "#9B9B9B", "#69717D" } }, { "Ink", new[] { "#FFFFFF", "#14171C" } }, { "InkOn", new[] { "#000000", "#FFFFFF" } },
            { "Soft", new[] { "#D6D6D6", "#3A4250" } }, { "Meta", new[] { "#B4B4B4", "#5D6673" } }, { "Off", new[] { "#6C6C6C", "#A9AFB8" } },
            { "Panel", new[] { "#141414", "#F6F7F9" } }, { "Display", new[] { "#1A1A1A", "#F6F7F9" } }, { "LineHover", new[] { "#151515", "#E6EAEF" } }, { "SelectedNote", new[] { "#555555", "#C3C8D0" } },
            { "Hairline", new[] { "#1FFFFFFF", "#1F000000" } }, { "Dim", new[] { "#191919", "#E3E6EA" } }, { "DimInk", new[] { "#6F6F6F", "#99A0AA" } }, { "DimMeta", new[] { "#5C5C5C", "#A9AFB8" } },
            { "Notice", new[] { "#2B240F", "#FFF1CC" } }, { "NoticeInk", new[] { "#FAC668", "#7A5200" } }, { "Link", new[] { "#8AB6FF", "#2664D8" } }, { "Note", new[] { "#A99CF0", "#5B46C9" } },
            { "ItemNew", new[] { "#FAC668", "#9A6A00" } }, { "ItemCooking", new[] { "#FF9F43", "#C25E00" } }, { "ItemServed", new[] { "#B49CF5", "#6B3FC4" } }, { "ItemRejected", new[] { "#FF6B5E", "#CC1000" } },
            { "Dialog", new[] { "#1C1C1C", "#FFFFFF" } }, { "DialogTile", new[] { "#333333", "#ECEFF3" } }, { "DialogTileHover", new[] { "#3D3D3D", "#E2E6EC" } }, { "Ring", new[] { "#6F6F6F", "#8A929D" } },
            // The same in both themes: coloured tiles keep white text.
            { "White", new[] { "#FFFFFF", "#FFFFFF" } }, { "WhiteTime", new[] { "#BFFFFFFF", "#BFFFFFFF" } }, { "WhiteCell", new[] { "#B8FFFFFF", "#B8FFFFFF" } }, { "WhiteSoft", new[] { "#E0FFFFFF", "#E0FFFFFF" } }, { "WhiteMeta", new[] { "#C7FFFFFF", "#C7FFFFFF" } }, { "WhiteTint", new[] { "#26FFFFFF", "#26FFFFFF" } }, { "WhiteLine", new[] { "#47FFFFFF", "#47FFFFFF" } },
            { "Shade", new[] { "#B8000000", "#66000000" } }, { "Count", new[] { "#33000000", "#33000000" } }, { "Alert", new[] { "#C41200", "#C41200" } },
            { "ToneGreen", new[] { "#00791F", "#00791F" } }, { "ToneRed", new[] { "#A31409", "#A31409" } }, { "ToneOrange", new[] { "#A85A00", "#A85A00" } },
            { "ToneBlue", new[] { "#0A4FC4", "#0A4FC4" } }, { "TonePurple", new[] { "#5D2A9C", "#5D2A9C" } }, { "TonePink", new[] { "#A81C66", "#A81C66" } },
            { "DishBlue", new[] { "#003AA5", "#003AA5" } }, { "DishGreen", new[] { "#00791F", "#00791F" } }, { "DishOrange", new[] { "#A85A00", "#A85A00" } },
            { "DishNavy", new[] { "#1D1F66", "#1D1F66" } }, { "DishPlum", new[] { "#4A1158", "#4A1158" } }, { "DishTeal", new[] { "#17473C", "#17473C" } },
            // The theme of the whole product (frontend/src/theme.css): windows, fields and cards.
            { "EduBack", new[] { "#000000", "#F8FAFC" } }, { "EduCard", new[] { "#1C1C1C", "#FFFFFF" } }, { "EduBorder", new[] { "#3E3E3E", "#E2E8F0" } }, { "EduText", new[] { "#FFFFFF", "#0F172A" } },
            { "EduSecond", new[] { "#D6D6D6", "#475569" } }, { "EduMuted", new[] { "#A0A0A0", "#64748B" } }, { "EduLight", new[] { "#808080", "#94A3B8" } }, { "EduPrimary", new[] { "#2664D8", "#005BFF" } },
            { "EduHover", new[] { "#245BC1", "#0049CC" } }, { "EduLink", new[] { "#8AB6FF", "#005BFF" } }, { "EduDanger", new[] { "#FF6262", "#EF4444" } }, { "EduSuccess", new[] { "#00CF6C", "#16A34A" } },
            { "EduHarm", new[] { "#B62740", "#EF4444" } }, { "EduHarmHover", new[] { "#A42339", "#D73D3D" } }, { "CountHover", new[] { "#29000000", "#29000000" } }, { "DayIcon", new[] { "#D6D6D6", "#324A76" } }, { "DayWrong", new[] { "#A95562", "#DC2626" } }, { "DayBorder", new[] { "#3E3E3E", "#E1E8F3" } }, { "DayTitle", new[] { "#FFFFFF", "#172440" } },
            { "DayNav", new[] { "#D6D6D6", "#466087" } }, { "DayNavHover", new[] { "#2B2B2B", "#F0F5FC" } }, { "DayName", new[] { "#A0A0A0", "#6E7E9A" } }, { "DayText", new[] { "#FFFFFF", "#1C2A48" } }, { "DayOther", new[] { "#808080", "#A4B0C2" } },
            { "DayOff", new[] { "#808080", "#B8C2D2" } }, { "DayToday", new[] { "#757575", "#A7C6FF" } }, { "DayLine", new[] { "#3E3E3E", "#EDF1F7" } }, { "SwitchOff", new[] { "#484848", "#CBD5E1" } }, { "EduGlow", new[] { "#268AB6FF", "#26005BFF" } }, { "EduPrimarySoft", new[] { "#4D8AB6FF", "#4D005BFF" } }, { "EduTintRed", new[] { "#1AFF6262", "#1AEF4444" } }, { "EduTintRed4", new[] { "#0AFF6262", "#0AEF4444" } }, { "EduTintRed5", new[] { "#0DFF6262", "#0DEF4444" } }, { "EduLineRed", new[] { "#40FF6262", "#40EF4444" } }, { "EduLineRed60", new[] { "#99FF6262", "#99EF4444" } }, { "EduLineWarn", new[] { "#59FAC668", "#59F59E0B" } }, { "EduTintWarn", new[] { "#1AFAC668", "#1AF59E0B" } }, { "EduPrimaryLine", new[] { "#668AB6FF", "#66005BFF" } }, { "EduTintGreen", new[] { "#1A00CF6C", "#1A16A34A" } }, { "EduTint", new[] { "#0D2664D8", "#0D005BFF" } }, { "EduTintMore", new[] { "#1A2664D8", "#1A005BFF" } },
            { "RadioLine", new[] { "#858585", "#767676" } }, { "RadioBack", new[] { "#3B3B3B", "#FFFFFF" } }, { "Hint", new[] { "#9CA3AF", "#9CA3AF" } }, { "ShadeSlate", new[] { "#B8000000", "#66020617" } }, { "ShadeOver", new[] { "#B8000000", "#66000000" } }, { "Clear", new[] { "#00000000", "#00000000" } }, { "ShadeSheet", new[] { "#66000000", "#66000000" } },
            // The page of the entry stands outside the till: the plain dark theme of the product.
            { "PageBack", new[] { "#101010", "#F8FAFC" } }, { "PageCard", new[] { "#191919", "#FFFFFF" } }, { "PageBorder", new[] { "#373737", "#E2E8F0" } }, { "PageText", new[] { "#F0F0F0", "#0F172A" } },
            { "PageSecond", new[] { "#D3D3D3", "#475569" } }, { "PageMuted", new[] { "#AEAEAE", "#64748B" } }, { "PageLight", new[] { "#999999", "#94A3B8" } }, { "PageDanger", new[] { "#FF8B90", "#EF4444" } },
            { "LockLink", new[] { "#6F9BF0", "#2664D8" } }, { "LockLinkOver", new[] { "#9DBCF6", "#1D4FAE" } }, { "LockError", new[] { "#FF5A4D", "#C41200" } },
            { "EduBack60", new[] { "#99000000", "#99F8FAFC" } }, { "EduBorder70", new[] { "#B33E3E3E", "#B3E2E8F0" } }, { "EduBorder60", new[] { "#993E3E3E", "#99E2E8F0" } }, { "EduBorder50", new[] { "#803E3E3E", "#80E2E8F0" } }, { "RegWipe", new[] { "#8C3E3E3E", "#8CE2E8F0" } },
            { "EduFaint7", new[] { "#122664D8", "#12005BFF" } }, { "EduFaint9", new[] { "#172664D8", "#17005BFF" } }, { "EduFaint13", new[] { "#212664D8", "#21005BFF" } }, { "EduPrimary86", new[] { "#DB2664D8", "#DB005BFF" } }, { "EduPrimaryRing", new[] { "#268AB6FF", "#26005BFF" } },
            // The table of all orders (frontend/src/features/admin/pages/orders-redesign.css).
            { "RegCard", new[] { "#3E3E3E", "#E8EEF7" } }, { "RegSoft", new[] { "#D6D6D6", "#536686" } }, { "RegStrong", new[] { "#FFFFFF", "#162445" } }, { "RegSep", new[] { "#4A4A4A", "#D9E2F0" } }, { "RegField", new[] { "#3E3E3E", "#DCE5F2" } }, { "RegInk", new[] { "#FFFFFF", "#1F3156" } }, { "RegOver", new[] { "#595959", "#B9C9DF" } },
            { "RegOpen", new[] { "#8AB6FF", "#397EFF" } }, { "RegGlow", new[] { "#1C005BFF", "#1C005BFF" } }, { "RegHint", new[] { "#808080", "#93A3BE" } }, { "RegLens", new[] { "#A0A0A0", "#64799E" } }, { "RegTable", new[] { "#3E3E3E", "#E4EBF5" } }, { "RegHead", new[] { "#2B2B2B", "#F8FAFD" } }, { "RegHeadLine", new[] { "#3E3E3E", "#E9EEF5" } },
            { "RegHeadInk", new[] { "#A0A0A0", "#657691" } }, { "RegLine", new[] { "#3E3E3E", "#E8EEF6" } }, { "RegCell", new[] { "#D6D6D6", "#506383" } }, { "RegMain", new[] { "#FFFFFF", "#1A294A" } }, { "RegHover", new[] { "#3A3A3A", "#F7FAFF" } }, { "RegTool", new[] { "#3A3A3A", "#F2F6FF" } }, { "RegToolOn", new[] { "#3A3A3A", "#E8F0FF" } },
            { "RegFilter", new[] { "#8C8AB6FF", "#8C005BFF" } }, { "ColumnInk", new[] { "#DCE9FF", "#0F172A" } }, { "ColumnOn", new[] { "#8AB6FF", "#005BFF" } }, { "ColumnMark", new[] { "#000000", "#FFFFFF" } }, { "ColumnOff", new[] { "#3DA0A0A0", "#3D64748B" } }, { "Bone", new[] { "#13FFFFFF", "#130F172A" } }, { "BoneShine", new[] { "#12FFFFFF", "#120F172A" } },
            { "EduOrange", new[] { "#332819", "#FFEDD5" } }, { "EduOrangeInk", new[] { "#FAC668", "#EA580C" } }, { "EduPurple", new[] { "#2C2340", "#F3E8FF" } }, { "EduPurpleInk", new[] { "#C4ACFF", "#9333EA" } }, { "EduFaintGreen", new[] { "#0D00CF6C", "#0D16A34A" } }, { "EduFaintRed", new[] { "#0DFF6262", "#0DEF4444" } },
            { "EduRedOver", new[] { "#99FF6262", "#99EF4444" } }, { "DotOrange", new[] { "#F97316", "#F97316" } }, { "DotPurple", new[] { "#A855F7", "#A855F7" } }, { "DotPink", new[] { "#EC4899", "#EC4899" } },
            { "EduAmber", new[] { "#332819", "#FEF3C7" } }, { "EduAmberInk", new[] { "#FAC668", "#B45309" } }, { "EduGreenLine", new[] { "#6600CF6C", "#6616A34A" } }, { "EduRedLine", new[] { "#66FF6262", "#66EF4444" } }, { "TickGreen", new[] { "#16A34A", "#16A34A" } }, { "CrossRed", new[] { "#EF4444", "#EF4444" } },
            // The little printer: slate-50, 100, 200 and 300.
            { "Slate50", new[] { "#2B2B2B", "#F8FAFC" } }, { "Slate100", new[] { "#2B2B2B", "#F1F5F9" } }, { "Slate200", new[] { "#373737", "#E2E8F0" } }, { "Slate300", new[] { "#484848", "#CBD5E1" } }, { "SlateLine", new[] { "#3E3E3E", "#E2E8F0" } }, { "SlateRing", new[] { "#3E3E3E", "#CBD5E1" } },
            { "EduWarning", new[] { "#FAC668", "#F59E0B" } }, { "EduRaised", new[] { "#2B2B2B", "#F1F5F9" } }, { "EduInset", new[] { "#141414", "#EDF1F5" } }, { "EduSelected", new[] { "#3A3A3A", "#EDF4FF" } },
        };

        static readonly Dictionary<string, SolidColorBrush> Brushes = new Dictionary<string, SolidColorBrush>();
        static readonly Dictionary<SolidColorBrush, SolidColorBrush> Bright = new Dictionary<SolidColorBrush, SolidColorBrush>();

        /// <summary>The web till draws in Inter too; it travels inside the program.</summary>
        public static readonly FontFamily Font = new FontFamily(new Uri("pack://application:,,,/"), "./assets/fonts/#Inter, Segoe UI");
        public const double Gap = 10, Bar = 52, Radius = 6;

        static bool light;
        public static bool Light
        {
            get { return light; }
            set { light = value; Brushes.Clear(); Bright.Clear(); }
        }

        public static SolidColorBrush Of(string name)
        {
            if (Brushes.TryGetValue(name, out var brush)) return brush;
            brush = new SolidColorBrush((Color)ColorConverter.ConvertFromString(Colours[name][light ? 1 : 0]));
            brush.Freeze();
            return Brushes[name] = brush;
        }

        /// <summary>A coloured tile under the mouse.</summary>
        public static SolidColorBrush Brighter(SolidColorBrush brush)
        {
            if (Bright.TryGetValue(brush, out var bright)) return bright;
            Func<byte, byte> up = part => (byte)Math.Min(255, Math.Round(part * 1.14));
            bright = new SolidColorBrush(Color.FromArgb(brush.Color.A, up(brush.Color.R), up(brush.Color.G), up(brush.Color.B)));
            bright.Freeze();
            return Bright[brush] = bright;
        }

        public static SolidColorBrush Of(Tone tone) { return Of("Tone" + tone); }
    }
}
