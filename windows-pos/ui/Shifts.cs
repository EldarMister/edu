using System;
using System.Collections.Generic;
using System.Device.Location;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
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

        FrameworkElement BuildShiftGate()
        {
            var waits = store.ShiftRequest != null && store.ShiftRequest.Status == "pending";
            var refused = store.ShiftRequest != null && store.ShiftRequest.Status == "rejected";
            var starting = shell.Doing("shift");
            return Kit.Stack(14, Kit.Icon("clock", 54, "Muted"), Kit.Text(Lang.T(waits ? "Ожидается подтверждение" : "Смена не начата"), 24, null, true).Centered(),
                Kit.Wrap(Lang.T(waits ? "Запрос отправлен ответственному за смены." : refused ? "Запрос отклонён. Можно отправить его снова." : "Начните смену, чтобы принимать заказы."), 16, refused ? "Error" : "Muted").Centered(),
                waits ? Kit.Spinner(28) : (starting ? new Tile(Kit.Spinner(22, "White"), null, Look.Green) : new Tile(Lang.T("Начать смену"), StartShift, Look.Green)).Size(18).Off(starting).With(tile => { tile.Width = 280; tile.MinHeight = 64; tile.Margin = new Thickness(0, 10, 0, 0); }))
                .With(stack => { stack.VerticalAlignment = VerticalAlignment.Center; stack.HorizontalAlignment = HorizontalAlignment.Center; stack.MaxWidth = 520; });
        }

        void StartShift()
        {
            shell.Do("shift", async () =>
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
                if (shift != null && shift.Status == "active") { store.SetShift(shift); shell.Say(Lang.T("Смена начата"), Note.Success); }
                store.Refresh(Part.Shift | Part.Tables | Part.Cash);
            });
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
            Dialog.Ask(shell, "Закончить смену?", Lang.T("Новые заказы можно будет принимать только после начала следующей смены."), "Закончить смену", () => shell.Do("shift", async () =>
            {
                var shift = await server.Post<WorkShift>("waiter/shifts/end", null, true);
                store.SetShift(null);
                store.Refresh(Part.Shift | Part.Tables | Part.Cash);
                if (shift != null) ShowShift(shift);
            }), Look.Red);
        }

        void ShowShift(WorkShift shift)
        {
            var stats = shift.Stats ?? new ShiftStats();
            var worked = shift.EndedAt == null ? TimeSpan.Zero : Format.Time(shift.EndedAt) - Format.Time(shift.StartedAt);
            var minutes = Math.Max(0, (int)worked.TotalMinutes);
            var dialog = new Dialog(shell, Lang.T("Смена завершена")) { Width = 480, Lives = false };
            dialog.Body = () => Kit.Stack(12, Kit.Icon("check", 56, "Green"), Kit.Text(Lang.T("Спасибо за работу!"), 18, "Soft").Centered(),
                Kit.Stack(9, Kit.Pair(Lang.T("Начало смены"), Format.DayTime(shift.StartedAt)), Kit.Pair(Lang.T("Конец смены"), shift.EndedAt == null ? "—" : Format.DayTime(shift.EndedAt)),
                    Kit.Pair(Lang.T("Отработано"), (minutes >= 60 ? minutes / 60 + " " + Lang.T("ч") + " " : "") + minutes % 60 + " " + Lang.T("мин")), Kit.Pair(Lang.T("Закрыто заказов"), stats.OrdersCount.ToString()),
                    Kit.Pair(Lang.T("Сумма"), Format.Money(stats.TotalAmount), 17, null, true), stats.Earnings == null ? null : Kit.Pair(Lang.T("Заработок за смену"), Format.Money(stats.Earnings.Value), 17, null, true)));
            dialog.Footer = () => new Tile(Lang.T("Готово"), dialog.Close, Look.Accent).Size(16);
            dialog.Open();
        }

        // ---- the cash shift of the till ----

        /// <summary>Once after the entry: the till with cash shifts begins with counting the drawer.</summary>
        void AskForCashShift(bool gate)
        {
            if (askedForShift || gate || !store.CanWork || !Rights.CashShifts || store.Cash == null || shell.AnyOpen) return;
            askedForShift = true;
            if (store.Cash.Enabled && store.Cash.Current == null) shell.Later(() => { if (!closed) CashShiftForm(true); });
        }

        /// <param name="then">What the shift is opened for: the payment that waited for it.</param>
        void CashShiftForm(bool open, Action then = null)
        {
            var cash = store.Cash;
            var current = cash == null ? null : cash.Current;
            if (!Rights.CashShifts || cash == null || (!open && current == null)) return;
            var sum = "";
            var employees = false;
            var dialog = new Dialog(shell, Lang.T(open ? "Открытие кассовой смены" : "Закрытие кассовой смены") + (cash.RegisterName == null ? "" : " · " + cash.RegisterName)) { Width = 820, Lives = false };
            var pad = new NumberPad("", text => { sum = text.TrimEnd(','); dialog.Draw(); }, true, 12) { Blank = "—" };
            var comment = Kit.Input("", text => { });
            comment.MaxLength = 500;
            var field = Kit.Hinted(comment, Lang.T("Комментарий"));
            Action submit = () => dialog.Run(async () =>
            {
                var amount = Money.Parse(sum);
                try
                {
                    if (open) await server.Post("cash-shifts/open", new Body().With("amount", amount));
                    else await server.Post("cash-shifts/close", new Body().With("amount", amount).With("shiftId", current.Id).With("expectedAmount", current.ExpectedAmount)
                        .With("closingComment", comment.Text.Trim().Length == 0 ? null : comment.Text.Trim()).With("closeEmployeeShifts", employees && Rights.ClosesShifts ? (object)true : null));
                }
                finally { store.Refresh(Part.Cash | (employees ? Part.Shift : 0)); }
                Finish(dialog, open ? "Кассовая смена открыта" : "Кассовая смена закрыта");
                if (then != null) shell.Later(then);
            });
            dialog.Keys = key => { if (key != Key.Enter) return pad.Key(key); if (sum != "") submit(); return true; };
            dialog.Body = () => Kit.Row(20, "*", Kit.Reuse(pad).With(grid => grid.Height = shell.PadHeight(400, 260)), "*", Kit.Stack(16, Kit.Text(Lang.T(open ? "Остаток в кассе" : "Остаток наличных после инкассации"), 18, null, true).Lines(2),
                open ? null : Kit.Pair(Lang.T("По расчёту в кассе"), Format.Money(current.ExpectedAmount), 17, null, true),
                open || sum == "" || Money.Parse(sum) == current.ExpectedAmount ? null : Kit.Pair(Lang.T(Money.Parse(sum) > current.ExpectedAmount ? "Больше расчёта на" : "Меньше расчёта на"), Format.Money(Math.Abs(Money.Parse(sum) - current.ExpectedAmount)), 15, "NoticeInk"),
                Kit.Wrap(Lang.T(open ? "Пересчитайте наличные в ящике. Если размена нет, введите 0." : "Если забираете выручку, сначала проведите инкассацию. При закрытии укажите сумму, которую оставили в ящике."), 15, "Muted"),
                open ? null : Kit.Reuse(field), open || !Rights.ClosesShifts ? null : Tick(Lang.T("Закрыть смены сотрудников"), employees, () => { employees = !employees; dialog.Draw(); })));
            dialog.Footer = () => Dialog.Buttons(open ? "Позже" : "Отмена", dialog.Close, open ? "Открыть смену" : "Закрыть смену", submit, open ? Look.Green : Look.Red, sum == "");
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
            var sum = "";
            CashCategory[] categories = null;
            CashCategory category = null;
            DateTime? day = null;
            var requestKey = NewKey();
            var dialog = new Dialog(shell, Lang.T("Создать транзакцию")) { Width = 820, Lives = false };
            var pad = new NumberPad("", text => { sum = text.TrimEnd(','); dialog.Draw(); }, true, 12) { Blank = "—" };
            var note = Kit.Input("", text => { });
            note.MaxLength = 500;
            var field = Kit.Hinted(note, Lang.T("Комментарий"));
            Func<IEnumerable<CashCategory>> fitting = () =>
            {
                var all = (categories ?? new CashCategory[0]).Where(known => known.Kind == kind || known.Kind == "both").ToList();
                return all.Where(known => known.ParentId == null || all.All(parent => parent.Id != known.ParentId)).OrderBy(known => known.Name).SelectMany(parent => new[] { parent }.Concat(all.Where(known => known.ParentId == parent.Id).OrderBy(known => known.Name)));
            };
            Action submit = () => dialog.Run(async () =>
            {
                await server.Post("cash-shifts/" + shift.Id + "/operations", new Dictionary<string, object>
                {
                    { "kind", kind }, { "amount", Money.Parse(sum) }, { "dealDate", kind == "collection" || day == null ? null : day.Value.ToString("yyyy-MM-dd") }, { "note", note.Text.Trim() }, { "requestKey", requestKey },
                }.Concat(kind == "collection" || category == null ? new Dictionary<string, object>() : new Dictionary<string, object> { { "categoryId", category.Id } }).ToDictionary(pair => pair.Key, pair => pair.Value), true);
                store.Refresh(Part.Cash);
                Finish(dialog, "Транзакция создана");
            });
            dialog.Keys = key => { if (key != Key.Enter) return pad.Key(key); if (Money.Parse(sum) > 0) submit(); return true; };
            dialog.Top = () => Kit.Joined(kinds.SelectMany(known => new object[] { "*", new Tile(Lang.T(known[1]), () => { kind = known[0]; category = null; dialog.Draw(); }, kind == known[0] ? Look.Accent : Look.Dialog) }).ToArray());
            dialog.Body = () => Kit.Row(20, "*", Kit.Reuse(pad).With(grid => grid.Height = shell.PadHeight(380, 335)), "*", Kit.Stack(16, Kit.Pair(Lang.T("В кассе по расчёту"), Format.Money(shift.ExpectedAmount), 16),
                kind == "collection" ? (UIElement)Kit.Wrap(Lang.T("Наличные будут переведены из кассы на") + " " + (string.IsNullOrEmpty(shift.CollectionAccountName) ? Lang.T("счёт инкассации") : Lang.T("счёт") + " «" + shift.CollectionAccountName + "»") + ".", 15, "Soft")
                    : Kit.Stack(8, Kit.Text(Lang.T("Категория"), 14, "Muted"), Kit.Drop(category == null ? Lang.T("Кассовые смены") : category.Name, () => Dialog.Choose(shell, "Категория", new CashCategory[] { null }.Concat(fitting()),
                        known => known == null ? Lang.T("Кассовые смены") : (known.ParentId == null ? "" : "—  ") + known.Name, known => known == category || (known != null && category != null && known.Id == category.Id), known => { category = known; dialog.Draw(); }), Look.Dialog)),
                kind == "collection" ? null : day == null ? (UIElement)Tick(Lang.T("Дата сделки другая"), false, () => PickDay("Дата сделки", DateTime.Today, value => { day = value; dialog.Draw(); }))
                    : Kit.Joined("*", new Tile(Lang.T("Дата сделки") + ": " + day.Value.ToString("dd.MM.yyyy"), () => PickDay("Дата сделки", day.Value, value => { day = value; dialog.Draw(); }), Look.Dialog), 56, new Tile(Kit.Icon("close", 18), () => { day = null; dialog.Draw(); }, Look.Dialog).Named(Lang.T("Убрать"))),
                Kit.Reuse(field)));
            dialog.Footer = () => Dialog.Buttons("Отмена", dialog.Close, "Создать", submit, Look.Accent, Money.Parse(sum) <= 0);
            dialog.Open();
            Action load = async () =>
            {
                try { categories = await server.Get<CashCategory[]>("cash-shifts/operation-categories"); }
                catch (ServerException error) { shell.Say(Lang.T(error.Message), Note.Error); }
            };
            load();
        }

        // ---- the employee's own page ----

        sealed class CabinetStats { public int Completed { get; set; } public int Cancelled { get; set; } public decimal Revenue { get; set; } }
        sealed class Cabinet { public CabinetStats Stats { get; set; } public OrderRow[] RecentOrders { get; set; } }
        sealed class OwnRequest
        {
            public string Kind { get; set; } public string Status { get; set; } public string OrderId { get; set; } public string OrderNumber { get; set; } public decimal? Amount { get; set; }
            public string ItemName { get; set; } public int? Quantity { get; set; } public string Reason { get; set; } public string CreatedAt { get; set; }
        }

        static readonly Dictionary<string, string> RequestKinds = new Dictionary<string, string> { { "receipt", "Печать чека" }, { "preliminary", "Печать счёта" }, { "refund", "Возврат" }, { "cancellation", "Отмена позиции" }, { "status", "Смена статуса" } };
        static readonly Dictionary<string, string> RequestStatuses = new Dictionary<string, string> { { "pending", "Ожидает" }, { "approved", "Одобрена" }, { "printed", "Напечатан" }, { "rejected", "Отклонена" }, { "closed", "Закрыта" } };

        string cabinetPeriod = "week";
        Cabinet cabinet;
        OwnRequest[] ownRequests;
        string cabinetProblem;
        DateTime cabinetRead;
        ScrollViewer cabinetList;

        async void ReadCabinet()
        {
            cabinetRead = DateTime.Now;
            var period = cabinetPeriod;
            try
            {
                var read = await server.Get<Cabinet>("orders/cabinet?period=" + period);
                var asked = await server.Get<OwnRequest[]>("orders/my-requests") ?? new OwnRequest[0];
                if (period != cabinetPeriod) return;
                cabinet = read;
                ownRequests = asked;
                cabinetProblem = null;
            }
            catch (ServerException error) { cabinetProblem = error.Message; }
            shell.Invalidate();
        }

        FrameworkElement BuildProfile()
        {
            if (DateTime.Now - cabinetRead > TimeSpan.FromSeconds(30)) ReadCabinet();
            var user = store.User;
            var top = Kit.Row(Skin.Gap, 116, new Tile(Lang.T("Назад"), () => Go(Tab.Orders)), "*", Kit.Label(Lang.T("Профиль")));
            var person = Kit.Box(Kit.Row(16, "Auto", new Border { Width = 64, Height = 64, CornerRadius = new CornerRadius(32), Background = Skin.Of("Accent"), Child = Kit.Text(user.Name.Length > 0 ? user.Name.Substring(0, 1) : "?", 28, "White", true).With(text => text.HorizontalAlignment = HorizontalAlignment.Center) },
                "*", Kit.Stack(3, Kit.Text(user.Name, 21, null, true), Kit.Text(Lang.T(user.PositionName ?? (user.Role == "OWNER" ? "Владелец" : "Официант")) + " · " + Format.Phone(user.Phone), 15, "Muted")).With(stack => stack.VerticalAlignment = VerticalAlignment.Center)), "Tile", 18)
                .With(box => box.Padding = new Thickness(18, 16, 18, 16));
            UIElement shift = null;
            if (Rights.NeedsShift)
            {
                var busy = shell.Doing("shift");
                shift = Kit.Box(store.CanWork ? Kit.Row(12, "*", Kit.Stack(3, Kit.Text(Lang.T("Смена начата") + " " + Format.DayTime(store.Shift.StartedAt), 16), Kit.Text(Format.Since(store.Shift.StartedAt), 22, null, true)), 200, new Tile(Lang.T("Закончить смену"), EndShift, Look.Red).Off(busy))
                    : store.ShiftRequest != null && store.ShiftRequest.Status == "pending" ? (UIElement)Kit.Text(Lang.T("Ожидается подтверждение начала смены"), 16)
                    : Kit.Row(12, "*", Kit.Text(Lang.T("Смена не начата"), 17), 200, new Tile(Lang.T("Начать смену"), StartShift, Look.Green).Off(busy)), "Tile", 18).With(box => box.Padding = new Thickness(18, 14, 14, 14));
            }
            var notes = Kit.Box(Kit.Stack(10, Kit.Row(12, "*", Kit.Text(Lang.T("Уведомления"), 17, null, true), "Auto", Kit.Link(Lang.T("Проверить звук"), () => Sounds.Play("notify"))),
                app.Heard.Count == 0 ? Kit.Text(Lang.T("Уведомлений пока нет"), 15, "Muted") : (UIElement)Kit.Stack(8, app.Heard.Take(6).Select(note => (UIElement)Kit.Row(12, "*", Kit.Wrap(note.Value, 15), "Auto", Kit.Text(note.Key.ToString("HH:mm"), 14, "Muted"))))), "Tile", 18)
                .With(box => box.Padding = new Thickness(18, 14, 18, 16));
            var left = Kit.Scroll(Kit.Stack(Skin.Gap, person, shift, notes, new Tile(Lang.T("Выйти"), AskToLeave).Size(16), Kit.Text("EDU POS " + Lang.T("Касса") + " " + AppPaths.Version, 13, "Muted").Centered().At(0, 6, 0, 0)));

            var periods = new[] { new[] { "day", "За день" }, new[] { "week", "За 7 дней" }, new[] { "month", "За месяц" } };
            var parts = new List<UIElement>
            {
                Kit.Joined(periods.SelectMany(known => new object[] { "*", new Tile(Lang.T(known[1]), () => { cabinetPeriod = known[0]; cabinet = null; ReadCabinet(); shell.Invalidate(); }, cabinetPeriod == known[0] ? Look.Accent : Look.Plain) }).ToArray()),
            };
            if (cabinetProblem != null) parts.Add(Kit.Notice(Lang.T(cabinetProblem), Lang.T("Повторить"), ReadCabinet));
            if (cabinet == null) { if (cabinetProblem == null) parts.Add(Kit.Spinner(32).At(30)); }
            else
            {
                Func<string, string, UIElement> figure = (label, value) => Kit.Box(Kit.Stack(4, Kit.Text(Lang.T(label), 14, "Muted"), Kit.Text(value, 24, null, true)), "Tile", 16).With(box => box.Padding = new Thickness(16, 12, 16, 12));
                var stats = cabinet.Stats ?? new CabinetStats();
                parts.Add(Kit.Row(Skin.Gap, "*", figure("Завершено", stats.Completed.ToString()), "*", figure("Отменено", stats.Cancelled.ToString()), "1.4*", figure("Выручка", Format.Money(stats.Revenue))));
                parts.Add(Kit.Row(8, "*", Kit.Text(Lang.T("Последние заказы"), 17, null, true), "Auto", Kit.Link(Lang.T("Смотреть все"), () => Show(new OrdersPage(this, false, null)))).At(2, 8, 2, 0));
                parts.Add(cabinet.RecentOrders == null || cabinet.RecentOrders.Length == 0 ? (UIElement)Kit.Text(Lang.T("Заказов пока нет"), 15, "Muted") : Dialog.TileList(cabinet.RecentOrders.Select(order =>
                    new Tile(Kit.Row(14, 76, Kit.Text(Format.OrderNumber(order.OrderNumber), 16, null, true), "*", Kit.Text(order.Place, 15, "Soft"), "Auto", Kit.Text(Format.DayMonth(order.CreatedAt) + " " + Format.HourMinute(order.CreatedAt), 14, "Muted"),
                        "Auto", Kit.Text(order.State, 14, "Muted"), 110, Kit.Text(Format.Money(order.FinalAmount), 16, null, true).RightSide()), () => Show(new OrdersPage(this, false, order.Id))).Left().Named(Format.OrderNumber(order.OrderNumber)))));
                parts.Add(Kit.Text(Lang.T("Заявки"), 17, null, true).At(2, 8, 2, 0));
                parts.Add(ownRequests == null || ownRequests.Length == 0 ? (UIElement)Kit.Text(Lang.T("Заявок пока нет"), 15, "Muted") : Kit.Stack(2, ownRequests.Take(20).Select(request =>
                {
                    string kind, status;
                    RequestKinds.TryGetValue(request.Kind ?? "", out kind);
                    RequestStatuses.TryGetValue(request.Status ?? "", out status);
                    var about = string.Join(" — ", new[] { request.ItemName == null ? null : request.ItemName + (request.Quantity > 1 ? " × " + request.Quantity : ""), request.Reason }.Where(text => !string.IsNullOrEmpty(text)));
                    return (UIElement)new Tile(Kit.Row(14, "*", Kit.Stack(2, Kit.Text(Lang.T(kind ?? "Заявка") + " · " + Format.OrderNumber(request.OrderNumber) + " · " + Format.HourMinute(request.CreatedAt), 15), about == "" ? null : Kit.Text(about, 14, "Muted")),
                        "Auto", request.Amount == null ? null : Kit.Text(Format.Money(request.Amount.Value), 15), "Auto", Kit.Text(Lang.T(status ?? request.Status), 14, request.Status == "rejected" ? "Error" : request.Status == "pending" ? "NoticeInk" : "Green")),
                        () => Show(new OrdersPage(this, false, request.OrderId))).Left().Square().With(tile => tile.Padding = new Thickness(14, 8, 14, 8));
                })));
            }
            var offset = cabinetList == null ? 0 : cabinetList.VerticalOffset;
            cabinetList = Kit.Scroll(Kit.Stack(Skin.Gap, parts));
            cabinetList.Loaded += (sender, e) => ((ScrollViewer)sender).ScrollToVerticalOffset(offset);
            return Kit.Column(Skin.Gap, "Auto", top, "*", Kit.Row(Skin.Gap, "2*", left, "3*", cabinetList));
        }
    }
}
