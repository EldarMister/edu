using System;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;

namespace EduPos.Till
{
    /// <summary>
    /// Opening and closing the cash shift over the whole till, laid out as the payment: the keys on the left, the counted cash
    /// on the right (frontend/src/features/waiter/CashShiftScreen.tsx).
    /// </summary>
    sealed partial class Terminal
    {
        /// <param name="then">What the shift is opened for: the payment that waited for it.</param>
        void CashShiftForm(bool open, Action then = null)
        {
            var cash = store.Cash;
            var current = cash == null ? null : cash.Current;
            if (!Rights.CashShifts || cash == null || (!open && current == null)) return;
            if (then == null) askedForShift = true;
            new CashShiftPage(this, open ? null : current, cash.RegisterName, then).Open();
        }

        sealed class CashShiftPage
        {
            readonly Terminal till;
            readonly CashShift current;
            readonly Action then;
            readonly Dialog window;
            readonly Fields fields = new Fields();
            readonly TextBox comment;
            readonly Tile staff;
            string amount = "";
            bool employees;

            bool Closing { get { return current != null; } }

            public CashShiftPage(Terminal till, CashShift current, string register, Action then)
            {
                this.till = till;
                this.current = current;
                this.then = then;
                window = new Dialog(till.shell, Lang.T(Closing ? "Закрытие кассовой смены" : "Открытие кассовой смены") + (register == null ? "" : " · " + register))
                    { Fill = true, Fixed = true, Lives = false, Pad = new Thickness(0), Body = Build, Resized = till.shell.Invalidate };
                window.Changed = () => amount != "" || comment.Text != "" || employees;
                window.Keys = key => { if (key != Key.Enter) return false; Submit(); return true; };
                comment = Edu.Input("", text => { });
                comment.MaxLength = 500;
                comment.FontWeight = FontWeights.Medium;
                comment.FontSize = 18;
                comment.Height = 56;
                staff = Edu.Switch("Закрыть смены сотрудников", false, on => employees = on);
            }

            public void Open() { window.Open(); }

            void Put(string value)
            {
                amount = Money.Normalize(value) ?? amount;
                window.Draw();
            }

            void Press(string key)
            {
                if (key == "clear") Put("");
                else if (key == null) Put(amount.Length > 0 ? amount.Substring(0, amount.Length - 1) : "");
                else Put((amount == "0" && key != "." ? "" : amount) + key);
            }

            void Submit()
            {
                var counted = Typed(amount);
                if (counted == null) return;
                window.Run(async () =>
                {
                    try
                    {
                        if (!Closing) await till.server.Post("cash-shifts/open", new Body().With("amount", counted));
                        else await till.server.Post("cash-shifts/close", new Body().With("amount", counted).With("shiftId", current.Id).With("expectedAmount", current.ExpectedAmount)
                            .With("closingComment", comment.Text.Trim().Length == 0 ? null : comment.Text.Trim()).With("closeEmployeeShifts", employees && till.Rights.ClosesShifts ? (object)true : null));
                    }
                    finally { till.store.Refresh(Part.Cash | (employees ? Part.Shift : 0)); }
                    window.Changed = null;
                    till.Finish(window, Closing ? "Кассовая смена закрыта" : "Кассовая смена открыта");
                    if (then != null) till.shell.Later(then);
                }, true);
            }

            FrameworkElement Build()
            {
                var room = till.shell.Area;
                Func<double, double, double, double> high = (least, part, most) => Math.Max(least, Math.Min(most, room.Height * part / 100));
                double side = room.Width >= 1280 ? 48 : room.Width >= 900 ? 32 : 20, above = high(16, 3, 40);
                // The wide key: nothing in the drawer when the shift opens, as much as expected when it closes.
                var keys = MoneyPad.Build(room.Width, window.Busy, Press, Closing ? "По расчёту" : "Размена нет", () => Put(Format.Plain(Math.Max(0, Closing ? current.ExpectedAmount : 0))));
                return MoneyPad.Beside(room, keys, Sums(room.Width, high), 512, new Thickness(side, above, side, above));
            }

            FrameworkElement Sums(double width, Func<double, double, double, double> high)
            {
                bool huge = width >= 1280, large = width >= 1024;
                double inside = width >= 900 ? 20 : 12, between = high(12, 2.2, 24), tall = high(56, 8.5, 80);
                var box = fields.At("amount", amount, Put, () => MoneyPad.Field(Lang.T(Closing ? "Осталось в ящике" : "Остаток в кассе")).With(made => ((TextBox)made).Starts()));
                box.IsEnabled = !window.Busy;
                var row = new NameAndSum(
                    Kit.Row(12, "Auto", Kit.Icon("cash", 0, "EduLink"), "*", Edu.Words(Lang.T(Closing ? "Осталось в ящике" : "Остаток в кассе"), huge ? 20 : 18, 28, "EduText", 500)),
                    MoneyPad.Sum(box, large ? 36 : 30, large ? 40 : 36), .5, 112);
                row.Halo = new Border { BorderBrush = Skin.Of("EduPrimarySoft"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(11), Margin = new Thickness(-inside, -6, -inside, -6), IsHitTestVisible = false };
                var counted = new Tile(row, () => box.Focus(), Look.Bare).Left().Named(Lang.T(Closing ? "Осталось в ящике" : "Остаток в кассе")).With(tile =>
                {
                    tile.MinHeight = high(64, 10, 96);
                    tile.Padding = new Thickness(inside + 1, 7, inside + 1, 7);
                    tile.Corners = new CornerRadius(12);
                    tile.Cursor = Cursors.IBeam;
                    tile.VerticalContentAlignment = VerticalAlignment.Stretch;
                    tile.Backs("EduTint", "EduTint").Ring("EduLink", 1);
                });
                double title = huge ? 24 : 20, line = huge ? 32 : 28;
                var parts = new List<UIElement>
                {
                    Closing ? Kit.Row(16, "*", Edu.Word(Lang.T("По расчёту в кассе"), title, line, "EduSecond", 500), "Auto", Edu.Word(Format.Money(current.ExpectedAmount), huge ? 48 : 36, huge ? 48 : 40, "EduText", 600).Figures()).Baseline()
                        : (UIElement)Edu.Words(Lang.T("Пересчитайте наличные в ящике"), title, line, "EduSecond", 500),
                    counted,
                };
                if (Closing)
                {
                    var known = Typed(amount);
                    var gap = known == null ? (decimal?)null : Math.Round(known.Value - current.ExpectedAmount, 2);
                    parts.Add(Kit.Row(12, "*", Edu.Word(Lang.T(gap == null || gap == 0 ? "Разница" : gap < 0 ? "Недостача" : "Излишек"), 18, 28, "EduMuted"),
                        "Auto", Edu.Word(gap == null ? "—" : Format.Money(Math.Abs(gap.Value)), 24, 32, gap == null ? "EduLight" : gap == 0 ? "EduSuccess" : gap < 0 ? "EduDanger" : "EduWarning", 600).Figures()).Baseline().With(made => made.MinHeight = 32));
                    parts.Add(Kit.Stack(8, Edu.Word(Lang.T("Комментарий"), 16, 24, "EduSecond", 500), Kit.Reuse(comment)));
                    if (till.Rights.ClosesShifts) parts.Add(new Border { MinHeight = 56, CornerRadius = new CornerRadius(12), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(1), Padding = new Thickness(inside, 0, inside, 0),
                        Child = Kit.Row(12, "*", Edu.Words(Lang.T("Закрыть смены сотрудников"), 18, 28).With(text => text.VerticalAlignment = VerticalAlignment.Center), "Auto", Kit.Reuse(staff).With(made => made.VerticalAlignment = VerticalAlignment.Center)) });
                    parts.Add(Edu.Words(Lang.T("Если забираете выручку, сначала проведите инкассацию. При закрытии укажите сумму, которую оставили в ящике."), 16, 24, "EduMuted"));
                }
                else parts.Add(Edu.Words(Lang.T("Если размена нет, введите 0."), 16, 24, "EduMuted"));
                if (window.Refusal != null) parts.Add(Edu.Words(Lang.T(window.Refusal), 16, 24, "EduDanger"));
                Func<Tile, Tile> button = tile => tile.Springs().With(made => { made.MinHeight = tall; made.Padding = new Thickness(20, 0, 20, 0); made.Corners = new CornerRadius(12); made.FontSize = huge ? 20 : 18; });
                var no = button(Edu.Btn("Отмена", window.Close, Look.Second)).With(tile => tile.Padding = new Thickness(21, 0, 21, 0)).Off(window.Busy);
                var yes = button(Edu.Btn(Closing ? "Закрыть смену" : "Открыть смену", Submit, Look.Green, true, window.Busy)).Off(Typed(amount) == null || window.Busy);
                return Kit.Column(between, "*", Kit.Stack(between, parts), "Auto", new Border { BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 1, 0, 0), Padding = new Thickness(0, high(8, 1.5, 16), 0, 0), Child = Kit.Row(12, "+", no, "+", yes) });
            }
        }
    }
}
