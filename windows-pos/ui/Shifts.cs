using System;
using System.Collections.Generic;
using System.Device.Location;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Input;
using System.Windows.Media;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>
    /// The work shift of the employee, the cash shift of the till and the employee's own page (frontend/src/features:
    /// settings/CashShiftControls.tsx, admin/pages/finance/CashOperationDialog.tsx, waiter/WaiterProfile.tsx, WaiterCabinet.tsx).
    /// </summary>
    sealed partial class Terminal
    {
        // ---- the work shift ----

        ShiftGate shiftGate;

        FrameworkElement BuildShiftGate()
        {
            if (shiftGate == null) shiftGate = new ShiftGate(BeginShift, shell.Invalidate);
            return Kit.Reuse(shiftGate).Set(store.ShiftRequest == null ? null : store.ShiftRequest.Status);
        }

        void StartShift()
        {
            shell.Do("shift", async () => shell.Say(Lang.T(await AskShift() ? "Смена начата" : "Запрос на начало смены отправлен"), Note.Success));
        }

        /// <summary>For the gate, which shows by itself how it goes: true — the shift has begun.</summary>
        async Task<bool> BeginShift()
        {
            try { return await AskShift(); }
            catch (ServerException error) { shell.Say(Lang.T(error.Message), Note.Error); }
            catch (Exception error)
            {
                Log.Error("shift", error);
                shell.Say(Lang.T("Произошла ошибка. Попробуйте ещё раз."), Note.Error);
            }
            return false;
        }

        /// <summary>True — the shift has begun; false — a senior has to confirm it first.</summary>
        async Task<bool> AskShift()
        {
            const string path = "waiter/shifts/start?awaitApproval=true";
            WorkShift shift;
            try { shift = await server.Post<WorkShift>(path, null, true); }
            catch (ServerException error)
            {
                // The cafe lets shifts start only in its own place: the server asks where this computer is.
                if (error.Code != "WORK_SHIFT_LOCATION_REQUIRED") throw;
                var here = await Location();
                shift = await server.Post<WorkShift>(path, new Body().With("latitude", here.Latitude).With("longitude", here.Longitude), true);
            }
            var active = shift != null && shift.Status == "active";
            if (active) store.SetShift(shift);
            store.Refresh(Part.Shift | Part.Tables | Part.Cash);
            return active;
        }

        static async Task<GeoCoordinate> Location()
        {
            using (var watcher = new GeoCoordinateWatcher(GeoPositionAccuracy.High))
            {
                var found = new TaskCompletionSource<GeoCoordinate>();
                watcher.PositionChanged += (sender, e) => { if (!e.Position.Location.IsUnknown) found.TrySetResult(e.Position.Location); };
                watcher.StatusChanged += (sender, e) => { if (e.Status == GeoPositionStatus.Disabled) found.TrySetResult(null); };
                watcher.Start(false);
                var first = await Task.WhenAny(found.Task, Task.Delay(15000));
                if (first == found.Task && found.Task.Result != null) return found.Task.Result;
                throw new ServerException(400, first == found.Task ? "Смену можно начать только в заведении. Включите определение местоположения в параметрах Windows и попробуйте снова."
                    : "Не удалось определить местоположение. Проверьте, что геолокация включена, и попробуйте снова.");
            }
        }

        void EndShift()
        {
            shell.Do("shift", async () =>
            {
                var shift = await server.Post<WorkShift>("waiter/shifts/end", null, true);
                store.SetShift(null);
                store.Refresh(Part.Shift | Part.Tables | Part.Cash);
                if (shift != null) ShowShift(shift);
            });
        }

        void ShowShift(WorkShift shift)
        {
            var stats = shift.Stats ?? new ShiftStats();
            var worked = shift.EndedAt == null ? TimeSpan.Zero : Format.Time(shift.EndedAt) - Format.Time(shift.StartedAt);
            var minutes = Math.Max(0, (int)worked.TotalMinutes);
            var rows = new List<string[]>
            {
                new[] { "Начало смены", Format.Time(shift.StartedAt).ToString("dd.MM.yyyy HH:mm") }, new[] { "Конец смены", shift.EndedAt == null ? "—" : Format.Time(shift.EndedAt).ToString("dd.MM.yyyy HH:mm") },
                new[] { "Отработано", shift.EndedAt == null ? "—" : (minutes >= 60 ? minutes / 60 + " " + Lang.T("ч") + " " : "") + minutes % 60 + " " + Lang.T("мин") },
                new[] { "Закрыто заказов", stats.OrdersCount.ToString() }, new[] { "Сумма", Format.Money(stats.TotalAmount) },
            };
            if (stats.Earnings != null) rows.Add(new[] { "Заработок за смену", Format.Money(stats.Earnings.Value) });
            var dialog = new Dialog(shell, Lang.T("Смена завершена")) { Lives = false };
            dialog.Body = () => Kit.Stack(0, new Border { Width = 64, Height = 64, CornerRadius = new CornerRadius(32), Background = Skin.Of("EduTintGreen"), Child = Kit.Icon("tick", 32, null, 2.5).With(icon => icon.Stroke = new SolidColorBrush(Color.FromRgb(0x16, 0xA3, 0x4A))) },
                Edu.Word(Lang.T("Спасибо за работу!"), 14, 20, "EduMuted").Centered().At(0, 12, 0, 16),
                Edu.Card(Kit.Stack(0, rows.Select((row, index) => (UIElement)new Border { BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, index == 0 ? 0 : 1, 0, 0), Padding = new Thickness(16, 12, 16, 12), Child = Kit.Row(16, "*", Edu.Word(Lang.T(row[0]), 14, 20, "EduMuted"), "Auto", Edu.Word(row[1], 14, 20, "EduText", 500)) })), new Thickness(0)));
            dialog.Footer = () => Edu.Btn("Готово", dialog.Close, Look.First, true);
            dialog.Open();
        }

        // ---- the cash shift of the till ----

        /// <summary>Once after the entry: the till with cash shifts begins with counting the drawer.</summary>
        void AskForCashShift(bool gate)
        {
            if (askedForShift || gate || !store.CanWork || !Rights.CashShifts || store.Cash == null || !store.Cash.Enabled || store.Cash.Current != null || shell.AnyOpen) return;
            askedForShift = true;
            shell.Later(() => { if (!closed) CashShiftForm(true); });
        }

        /// <summary>A sum someone types into a form: 1500 or 1500,50. Nothing — it is not one.</summary>
        static decimal? Typed(string text)
        {
            var sum = System.Text.RegularExpressions.Regex.Match(text.Trim(), @"^\d{1,10}(?:[,.]\d{1,2})?$");
            return sum.Success ? decimal.Parse(sum.Value.Replace(',', '.'), CultureInfo.InvariantCulture) : (decimal?)null;
        }

        /// <param name="then">What the shift is opened for: the payment that waited for it.</param>
        void CashShiftForm(bool open, Action then = null)
        {
            var cash = store.Cash;
            var current = cash == null ? null : cash.Current;
            if (!Rights.CashShifts || cash == null || (!open && current == null)) return;
            if (then == null) askedForShift = true;
            var employees = false;
            var dialog = new Dialog(shell, Lang.T(open ? "Открытие кассовой смены" : "Закрытие кассовой смены") + (cash.RegisterName == null ? "" : " · " + cash.RegisterName)) { Lives = false };
            var amount = Edu.Input("", text => dialog.Draw()).With(box => { box.MinHeight = 56; box.FontSize = 18; });
            var comment = Edu.Input("", text => { });
            comment.MaxLength = 500;
            amount.FontWeight = comment.FontWeight = FontWeights.Medium;
            var sum = Edu.Hinted(amount, "0,00");
            amount.Starts();
            var staff = open || !Rights.ClosesShifts ? null : Edu.Switch("Закрыть смены сотрудников", false, on => employees = on);
            Action submit = () => { if (Typed(amount.Text) != null) dialog.Run(async () =>
            {
                try
                {
                    if (open) await server.Post("cash-shifts/open", new Body().With("amount", Typed(amount.Text)));
                    else await server.Post("cash-shifts/close", new Body().With("amount", Typed(amount.Text)).With("shiftId", current.Id).With("expectedAmount", current.ExpectedAmount)
                        .With("closingComment", comment.Text.Trim().Length == 0 ? null : comment.Text.Trim()).With("closeEmployeeShifts", employees && Rights.ClosesShifts ? (object)true : null));
                }
                finally { store.Refresh(Part.Cash | (employees ? Part.Shift : 0)); }
                dialog.Changed = null;
                Finish(dialog, open ? "Кассовая смена открыта" : "Кассовая смена закрыта");
                if (then != null) shell.Later(then);
            }, true); };
            Func<string, Border> note = text => new Border { Child = Edu.Small(Lang.T(text)), Background = Skin.Of("EduBack"), CornerRadius = new CornerRadius(8), Padding = new Thickness(12, 8, 12, 8) };
            dialog.Changed = () => amount.Text != "" || comment.Text != "" || employees;
            dialog.Keys = key => { if (key != Key.Enter) return false; submit(); return true; };
            dialog.Pad = new Thickness(16, 20, 16, 20);
            dialog.Body = () => Kit.Stack(16, open ? note("Пересчитайте наличные в ящике. Если размена нет, введите 0.") : null,
                Edu.Named(open ? "Остаток в кассе" : "Остаток наличных после инкассации", Kit.Reuse(sum), 8, 500),
                open ? null : Edu.Small(Lang.T("По расчёту в кассе") + " ").With(line => line.Inlines.Add(new Run(Format.Money(current.ExpectedAmount)) { Foreground = Skin.Of("EduText"), FontWeight = FontWeights.SemiBold })),
                open ? null : Edu.Named("Комментарий", Kit.Reuse(comment), 8, 500),
                open ? null : note("Если забираете выручку, сначала проведите инкассацию. При закрытии укажите сумму, которую оставили в ящике."),
                dialog.Refusal == null ? null : Edu.Small(Lang.T(dialog.Refusal), "EduDanger"));
            dialog.Footer = () => Kit.Stack(12, Kit.Row(12, "Auto", Edu.Mid("Отмена", dialog.Close, Look.Second), "*", new Border(), "Auto", Edu.Mid(open ? "Открыть" : "Закончить", submit, Look.First, 112).Off(Typed(amount.Text) == null || dialog.Busy)),
                staff == null ? null : Kit.Side(8, Edu.Word(Lang.T("Закрыть смены сотрудников"), 14, 20).With(text => text.VerticalAlignment = VerticalAlignment.Center), Kit.Reuse(staff)));
            dialog.Open();
        }

        sealed class CashCategory { public string Id { get; set; } public string Name { get; set; } public string Kind { get; set; } public string ParentId { get; set; } }

        /// <summary>«Создать транзакцию»: money put into the drawer, taken from it, or handed over.</summary>
        void CashOperation()
        {
            var shift = store.Cash == null ? null : store.Cash.Current;
            if (shift == null) return;
            var kinds = new[] { new[] { "expense", "Расход" }, new[] { "income", "Внесение" }, new[] { "collection", "Инкассация" } };
            var kind = "expense";
            var category = "";
            var separate = false;
            CashCategory[] categories = null;
            string problem = null;
            var requestKey = NewKey();
            var dialog = new Dialog(shell, Lang.T("Создать транзакцию")) { Lives = false };
            var amount = Edu.Input("", text => dialog.Draw());
            amount.MaxLength = 17;
            amount.Starts();
            var note = Edu.Input("", text => { });
            note.MaxLength = 500;
            var sum = Edu.Hinted(amount, "0,00");
            var day = new DayField(shell, DateTime.Today, value => dialog.Draw(), true);
            Func<bool> dated = () => separate && kind != "collection";
            Func<bool> ready = () => Typed(amount.Text) > 0 && (!dated() || day.Valid);
            // «Продукты / Овощи»: a category with all it belongs to.
            Func<CashCategory, string> full = known =>
            {
                var names = new List<string> { known.Name };
                var seen = new HashSet<string> { known.Id };
                for (var parent = categories.FirstOrDefault(other => other.Id == known.ParentId); parent != null && seen.Add(parent.Id); parent = categories.FirstOrDefault(other => other.Id == parent.ParentId)) names.Insert(0, parent.Name);
                return string.Join(" / ", names);
            };
            Action submit = () => { if (ready()) dialog.Run(async () =>
            {
                await server.Post("cash-shifts/" + shift.Id + "/operations", new Dictionary<string, object>
                {
                    { "kind", kind }, { "amount", Typed(amount.Text) }, { "dealDate", dated() ? day.Value.Value.ToString("yyyy-MM-dd") : null }, { "note", note.Text }, { "requestKey", requestKey },
                }.Concat(kind == "collection" || category == "" ? new Dictionary<string, object>() : new Dictionary<string, object> { { "categoryId", category } }).ToDictionary(pair => pair.Key, pair => pair.Value), true);
                store.Refresh(Part.Cash);
                shell.Later(dialog.Leave);
            }, true); };
            dialog.Changed = () => kind != "expense" || amount.Text != "" || category != "" || note.Text != "" || dated();
            dialog.Keys = key => { if (key != Key.Enter) return false; submit(); return true; };
            dialog.Body = () =>
            {
                var options = new[] { new[] { "", Lang.T("Кассовые смены") } }.Concat((categories ?? new CashCategory[0]).Where(known => known.Kind == kind || known.Kind == "both").Select(known => new[] { known.Id, full(known) }).OrderBy(known => known[1], StringComparer.Create(CultureInfo.GetCultureInfo("ru-RU"), true))).ToList();
                var refusal = dialog.Refusal ?? problem;
                var box = new Tile(Kit.Side(8, Edu.Tick(separate, 13), Edu.Word(Lang.T("Дата сделки другая"), 14, 20)), () => { separate = !separate; dialog.Draw(); }, Look.Bare).Left().Named(Lang.T("Дата сделки другая")).With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(0); tile.HorizontalAlignment = HorizontalAlignment.Left; });
                return Kit.Stack(16, Edu.Card(Kit.Row(0, kinds.SelectMany(known => new object[] { "*", new Tile(Edu.Word(Lang.T(known[1]), 14, 20, null), () => { kind = known[0]; category = ""; dialog.Draw(); }, Look.Bare).Named(Lang.T(known[1])).Inks(kind == known[0] ? "EduLink" : "EduSecond").Backs(kind == known[0] ? "EduTintMore" : null, null)
                        .With(tile => { tile.MinHeight = 40; tile.Padding = new Thickness(8, 10, 8, 10); }) }).ToArray()), new Thickness(0), null, "EduBorder", 6),
                    Edu.Named("Сумма", Kit.Reuse(sum)),
                    kind == "collection" ? (UIElement)Edu.Small("Наличные будут переведены из кассы на " + (string.IsNullOrEmpty(shift.CollectionAccountName) ? "счёт инкассации" : "счёт «" + shift.CollectionAccountName + "»") + ".", "EduMuted")
                        : Edu.Named("Категория", Edu.Select(shell, options, category, id => { category = id; dialog.Draw(); }, "Категория", true)),
                    kind == "collection" ? null : Kit.Stack(8, box, separate ? Kit.Reuse(day).With(field => field.HorizontalAlignment = HorizontalAlignment.Left) : null),
                    Edu.Named("Комментарий", Kit.Reuse(note)), refusal == null ? null : Edu.Small(Lang.T(refusal), "EduDanger"));
            };
            dialog.Footer = () => Kit.Side(8, Edu.Mid("Создать", submit).Off(!ready() || dialog.Busy), Edu.Mid("Отмена", dialog.Close, Look.Second));
            dialog.Open();
            Action load = async () =>
            {
                try { categories = await server.Get<CashCategory[]>("cash-shifts/operation-categories"); }
                catch (ServerException error) { problem = error.Message; }
                if (dialog.IsOpen) dialog.Draw();
            };
            load();
        }
    }
}
