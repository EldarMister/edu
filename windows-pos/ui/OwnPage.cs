using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Windows;
using System.Windows.Controls;

namespace EduPos.Till
{
    /// <summary>
    /// «Профиль» of whoever works at the till: the shift, the settings of the register and the day in figures, all on one screen
    /// of tiles (frontend/src/features/waiter/pos/PosProfile.tsx). An employee who only serves keeps the page of Profile.cs.
    /// </summary>
    sealed partial class Terminal
    {
        static readonly string[][] OwnPeriods = { new[] { "day", "Сегодня" }, new[] { "week", "7 дней" }, new[] { "month", "30 дней" } };

        ReportTotals taken;
        bool takenFailed;
        int takenAsked;
        ScrollViewer ownSide, ownMain, ownNotes, ownAsked;

        /// <summary>A cashier's figures are the money taken; anyone else's are the orders served.</summary>
        bool TakesMoney { get { return Rights.SeesAll && Rights.TakesPayment; } }

        void OpenProfile()
        {
            ClosePage();
            cabinetOpen = false;
            profileList = ownSide = ownMain = ownNotes = ownAsked = null;
            if (!Rights.PlainWaiter)
            {
                ReadRequests();
                PickOwnPeriod("day");
            }
            Go(Tab.Profile);
        }

        void PickOwnPeriod(string period)
        {
            cabinetPeriod = period;
            cabinet = null;
            taken = null;
            cabinetFailed = takenFailed = false;
            ReadCabinet();
            ReadTaken();
            shell.Invalidate();
        }

        /// <summary>What the cashier took: the same figures as «Отчёт за период» with this cashier chosen.</summary>
        async void ReadTaken()
        {
            if (!TakesMoney) return;
            var number = ++takenAsked;
            var first = Period.Today.AddDays(cabinetPeriod == "day" ? 0 : cabinetPeriod == "week" ? -6 : -29);
            Func<DateTime, string> at = day => day.AddHours(-6).ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);
            try
            {
                var answer = await server.Get<Report>("terminal/report?from=" + at(first) + "&to=" + at(Period.Today.AddDays(1)) + "&cashierId=" + store.User.Id);
                if (number != takenAsked) return;
                taken = answer.Totals;
                takenFailed = false;
            }
            catch (ServerException) { if (number == takenAsked) takenFailed = taken == null; }
            if (number == takenAsked && tab == Tab.Profile) shell.Invalidate();
        }

        /// <summary>An order has changed: the archive and the day in figures may be behind.</summary>
        public void Stale()
        {
            archive?.Again();
            if (tab == Tab.Profile && !Rights.PlainWaiter) { ReadTaken(); ReadCabinet(); ReadRequests(); }
        }

        static Border Block(string title, params FrameworkElement[] parts)
        {
            return new Border { Background = Skin.Of("Panel"), CornerRadius = new CornerRadius(6), Padding = new Thickness(12), Child = Kit.Stack(10, new UIElement[] { PartName(title) }.Concat(parts)) };
        }

        /// <summary>A few tiles in one block, the chosen one blue.</summary>
        static Flex Choice(IEnumerable<string[]> options, string chosen, Action<string> pick)
        {
            return Kit.Joined(options.SelectMany(option => new object[] { "*", new Tile(Lang.T(option[1]), () => { if (option[0] != chosen) pick(option[0]); }, option[0] == chosen ? Look.Accent : Look.Plain) }).ToArray());
        }

        static Border Figure(string label, string value) { return Figure(label, Edu.Word(value, 21, 26.25, "Ink", 500)); }

        static Border Figure(string label, TextBlock value)
        {
            return new Border { Background = Skin.Of("Dark"), Padding = new Thickness(12, 10, 12, 10), Child = Kit.Stack(4, Edu.Word(Lang.T(label), 13, 16.25, "Muted"), value.Figures().With(text => text.TextTrimming = TextTrimming.CharacterEllipsis)) };
        }

        FrameworkElement BuildOwn()
        {
            if (DateTime.Now - requestsRead > TimeSpan.FromSeconds(15)) ReadRequests();
            elapsed = null;
            var user = store.User;
            var money = TakesMoney;
            var who = Kit.Info(Kit.Text(user.Name, 15).With(Kit.Medium), Kit.Text(Lang.T(user.PositionName ?? (user.Role == "OWNER" ? "Владелец" : "Кассир")) + " · " + user.Phone, 14, "Muted"));
            var top = Kit.Row(Skin.Gap, 116, new Tile(Lang.T("Назад"), () => Go(Tab.Orders)), "*", who,
                "Auto", new Tile(Lang.T("Мои чеки"), () => ShowArchive(Rights.SeesAll ? new Person { Kind = money ? "cashier" : "waiter", Id = user.Id, Name = user.Name } : null)), 116, new Tile(Lang.T("Выйти"), app.SignOut, Look.Red));

            var body = shell.Area.Width - Skin.Gap * 2;
            var side = Kept(ref ownSide, Kit.Stack(Skin.Gap, ShiftBlock(),
                Block("Язык", Choice(new[] { new[] { "ky", "Кыргызча" }, new[] { "ru", "Русский" } }, Lang.Kyrgyz ? "ky" : "ru", picked => Speak(picked == "ky"))),
                Block("Тема", Choice(new[] { new[] { "dark", "Тёмная" }, new[] { "light", "Светлая" } }, app.State.LightTheme ? "light" : "dark", picked => { themeSwitch = null; TurnTheme(); })),
                SoundBlock(), DevicesBlock(), VersionLine()));

            var figures = money ? takenFailed ? null : new[]
                {
                    Figure("Выручка", Sum(taken?.Revenue)), Figure("Чеков", taken == null ? "…" : taken.Checks.ToString()), Figure("Наличные", Sum(taken?.Cash)),
                    Figure("Карта", Sum(taken?.Card)), Figure("QR-код", Sum(taken?.Qr)), Figure("Возвраты", Sum(taken?.Refunded)),
                }
                : cabinet == null && cabinetFailed ? null : new[] { Figure("Выручка", Sum(cabinet?.Stats?.Revenue)), Figure("Завершено", cabinet?.Stats == null ? "…" : cabinet.Stats.Completed.ToString()), Figure("Отменено", cabinet?.Stats == null ? "…" : cabinet.Stats.Cancelled.ToString()) };
            var day = Block(money ? "Принято оплат" : "Мои заказы", Choice(OwnPeriods, cabinetPeriod, PickOwnPeriod),
                figures == null ? Edu.Small(Lang.T("Не удалось загрузить статистику"), "EduDanger") : (FrameworkElement)new Cells(3, figures, 2, 0, 0, true));
            var most = shell.Area.Height * .6;
            var lists = Kit.Row(Skin.Gap, "*", Block("Заявки", AskedList(most)), "*", Block("Уведомления", NotesList(most)));
            var main = Kit.Column(Skin.Gap, "Auto", day, "*", lists);
            var view = Kept(ref ownMain, main);
            // The lists take what is left of the screen, and more when they are longer.
            view.SizeChanged += (sender, e) => main.MinHeight = e.NewSize.Height;
            return Kit.Column(Skin.Gap, "Auto", top, "*", Kit.Row(Skin.Gap, Math.Max(290, Math.Min(400, body * .32)), side, "*", view));
        }

        static string Sum(decimal? value) { return value == null ? "…" : Format.Money(value.Value); }

        Border ShiftBlock()
        {
            if (!Rights.NeedsShift) return null;
            var on = store.CanWork;
            if (!on && store.ShiftRequest != null && store.ShiftRequest.Status == "pending") return Block("Смена", Kit.Notice(Lang.T("Ожидается подтверждение начала смены")));
            var busy = shell.Doing("shift") || !store.ShiftKnown;
            var name = Lang.T(on ? "Завершить смену" : "Начать смену");
            FrameworkElement times = null;
            if (on && store.Shift != null)
            {
                elapsed = Edu.Word(Elapsed(), 21, 26.25, "Ink", 600);
                times = Kit.Joined("*", Figure("Начало", Format.HourMinute(store.Shift.StartedAt)), "*", Figure("Время в смене", elapsed));
            }
            var act = new Tile(busy ? Kit.Spinner() : (object)name, on ? (Action)EndShift : StartShift, on ? Look.Accent : Look.Green).Named(name).Off(busy);
            return Block("Смена", times, act);
        }

        /// <summary>A browser has to be allowed to show messages; the program shows them by itself.</summary>
        Border SoundBlock()
        {
            var voice = Lang.T("Настройки озвучки");
            var settings = new Tile(Kit.Row(8, "Auto", Kit.Icon("speaker", 18), "*", Kit.Wrap(voice, 0).With(Kit.Medium).Centered()), VoiceWindow).Left().Named(voice);
            return Block("Звук и уведомления", Kit.Wrap(Lang.T("Включены. Программа показывает их сама."), 14, "Muted"), Kit.Joined("*", settings, "*", new Tile(Lang.T("Проверить звук"), () => Sounds.Play("notify"))));
        }

        FrameworkElement AskedList(double most)
        {
            if (ownRequests == null) return requestsFailed ? Edu.Small(Lang.T("Не удалось загрузить заявки"), "EduDanger") : (FrameworkElement)Kit.Spinner(20);
            if (ownRequests.Length == 0) return Kit.Text(Lang.T("Заявок пока нет"), 14, "Muted");
            return Rounded(Kept(ref ownAsked, Kit.Stack(2, ownRequests.Select(request =>
            {
                if (!RequestKinds.TryGetValue(request.Kind ?? "", out var kind)) kind = "Заявка";
                if (!RequestStatuses.TryGetValue(request.Status ?? "", out var status)) status = RequestStatuses["pending"];
                var about = string.Join(" · ", new[] { Format.OrderNumber(request.OrderNumber), request.TableNumber == null ? null : Lang.T("Стол") + " " + Format.Number(request.TableNumber.Value), Format.HourMinute(request.CreatedAt), request.ItemName, request.Reason }.Where(text => !string.IsNullOrEmpty(text)));
                return (UIElement)CheckLine(Lang.T(kind), request.Amount == null || request.Amount == 0 ? null : Format.Money(request.Amount.Value), false, () => OpenOrder(request.OrderId), CheckNote("|" + Lang.T(status[0]) + "| · " + about.Replace('|', '/')));
            })))).With(view => view.MaxHeight = most);
        }

        FrameworkElement NotesList(double most)
        {
            var said = shell.Said;
            if (said.Count == 0) return Kit.Text(Lang.T("Уведомлений пока нет"), 14, "Muted");
            return Rounded(Kept(ref ownNotes, Kit.Stack(2, said.Select(note => (UIElement)new Border
            {
                Background = Skin.Of("Dark"), Padding = new Thickness(12, 9, 12, 9),
                Child = Kit.Stack(3, Edu.Words(note.Value, 14, 18.9, "Ink"), Edu.Word(note.Key.ToString("HH:mm"), 13, 17.55, "Muted")),
            })))).With(view => view.MaxHeight = most);
        }
    }
}
