using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Media;

namespace EduPos.Till
{
    /// <summary>
    /// «Профиль» and the cabinet behind it: the shift, the messages, the language, the theme, the voice, what the employee has
    /// earned, their orders and requests (frontend/src/features/waiter: WaiterProfile.tsx, WaiterCabinet.tsx).
    /// </summary>
    sealed partial class Terminal
    {
        sealed class CabinetStats { public int Completed { get; set; } public int Cancelled { get; set; } public decimal Revenue { get; set; } }
        sealed class Cabinet { public CabinetStats Stats { get; set; } public OrderRow[] RecentOrders { get; set; } public string[] ReprintableOrderIds { get; set; } }
        sealed class OwnRequest
        {
            public string Kind { get; set; } public string Status { get; set; } public string OrderId { get; set; } public string OrderNumber { get; set; } public decimal? Amount { get; set; } public string Source { get; set; }
            public decimal? TableNumber { get; set; } public string ItemName { get; set; } public int? Quantity { get; set; } public string Reason { get; set; } public string CreatedAt { get; set; }
        }

        static readonly Dictionary<string, string> RequestKinds = new Dictionary<string, string> { { "receipt", "Печать чека" }, { "preliminary", "Печать счёта" }, { "refund", "Возврат" }, { "cancellation", "Отмена позиции" }, { "status", "Смена статуса" } };
        static readonly Dictionary<string, string[]> RequestStatuses = new Dictionary<string, string[]>
        {
            { "pending", new[] { "Ожидает", "EduTintWarn", "EduWarning" } }, { "approved", new[] { "Одобрена", "EduTintGreen", "EduSuccess" } }, { "printed", new[] { "Напечатан", "EduTintGreen", "EduSuccess" } },
            { "rejected", new[] { "Отклонена", "EduTintRed", "EduDanger" } }, { "closed", new[] { "Закрыта", "EduBack", "EduMuted" } },
        };
        static readonly string[][] CabinetPeriods = { new[] { "day", "За день", "Статистика за день" }, new[] { "week", "За 7 дней", "Статистика за 7 дней" }, new[] { "month", "За месяц", "Статистика за месяц" } };

        bool cabinetOpen, notesHidden, allNotes;
        string cabinetPeriod = "week";
        Cabinet cabinet;
        OwnRequest[] ownRequests;
        bool cabinetFailed, requestsFailed;
        DateTime requestsRead;
        ScrollViewer profileList;
        TextBlock elapsed;
        Tile themeSwitch;

        // ---- from the server ----

        async void ReadCabinet()
        {
            var period = cabinetPeriod;
            try
            {
                var read = await server.Get<Cabinet>("orders/cabinet?period=" + period);
                if (period != cabinetPeriod) return;
                cabinet = read;
                cabinetFailed = false;
            }
            catch (ServerException) { cabinetFailed = true; }
            shell.Invalidate();
        }

        async void ReadRequests()
        {
            requestsRead = DateTime.Now;
            try { ownRequests = await server.Get<OwnRequest[]>("orders/my-requests") ?? new OwnRequest[0]; requestsFailed = false; }
            catch (ServerException) { requestsFailed = true; }
            shell.Invalidate();
        }

        void OpenCabinet()
        {
            cabinetOpen = true;
            profileList = null;
            ReadCabinet();
            ReadRequests();
            shell.Invalidate();
        }

        // ---- the page ----

        /// <summary>A page of the till: «Назад», its name, and a panel that scrolls.</summary>
        FrameworkElement PosPage(string title, Action back, FrameworkElement content, ref ScrollViewer list, params object[] actions)
        {
            var offset = list == null ? 0 : list.VerticalOffset;
            list = Kit.Scroll(content.At(12, 10, 12, 10));
            if (offset > 0) list.Loaded += (sender, e) => ((ScrollViewer)sender).ScrollToVerticalOffset(offset);
            return PosPage(title, back, list, actions);
        }

        FrameworkElement PosPage(string title, Action back, FrameworkElement view, params object[] actions)
        {
            var name = Kit.Box(Kit.Text(Lang.T(title), 15).With(Kit.Medium), "Tile").With(box => { box.Padding = new Thickness(12, 0, 12, 0); box.MinHeight = Skin.Bar; });
            var top = Kit.Row(Skin.Gap, new object[] { 116, new Tile(Lang.T("Назад"), back), "*", name }.Concat(actions).ToArray());
            return Kit.Column(Skin.Gap, "Auto", top, "*", new Border { Background = Skin.Of("Panel"), CornerRadius = new CornerRadius(6), Child = view });
        }

        static Border ProfileCard(UIElement child, double padding = 20) { return new Border { Child = child, Padding = new Thickness(padding), Background = Skin.Of("Dark"), CornerRadius = new CornerRadius(6) }; }

        static TextBlock CardTitle(string text) { return Edu.Word(Lang.T(text), 15, 18.75, "EduText", 600).With(title => title.VerticalAlignment = VerticalAlignment.Center); }

        FrameworkElement BuildProfile()
        {
            if (!Rights.PlainWaiter) return BuildOwn();
            elapsed = null;
            var content = (cabinetOpen ? CabinetView() : ProfileView()).With(stack => { stack.Width = 672; stack.HorizontalAlignment = HorizontalAlignment.Center; });
            return PosPage("Профиль", () => { if (!cabinetOpen) { Go(Tab.Orders); return; } cabinetOpen = false; profileList = null; shell.Invalidate(); }, content, ref profileList);
        }

        StackPanel ProfileView()
        {
            Edu.Flat = true;
            try
            {
                var user = store.User;
                var face = new Border { Width = 48, Height = 48, CornerRadius = new CornerRadius(24), Background = Skin.Of("EduTintMore"), Child = Edu.Word(user.Name.Length > 0 ? user.Name.Substring(0, 1) : "?", 18, 28, "EduLink", 600).With(letter => { letter.HorizontalAlignment = HorizontalAlignment.Center; letter.VerticalAlignment = VerticalAlignment.Center; }) };
                var names = Kit.Stack(0, Edu.Word(user.Name, 17, 21.25, "EduText", 600), Edu.Word(Lang.T(user.PositionName ?? (user.Role == "OWNER" ? "Владелец" : "Официант")) + " · " + user.Phone, 14, 20, "EduMuted")).With(stack => stack.VerticalAlignment = VerticalAlignment.Center);
                var person = new Tile(Kit.Row(12, "Auto", face, "*", names, "Auto", Kit.Icon("after", 20, "EduLight").Butt()), OpenCabinet, Look.Dark).Left().Named(user.Name).With(tile => { tile.Padding = new Thickness(20); tile.Sinks("DarkHover"); });
                return Kit.Stack(16, person, ShiftCard(), NotesCard(), LeaveButton(), VersionLine());
            }
            finally { Edu.Flat = false; }
        }

        Border ShiftCard()
        {
            if (!Rights.NeedsShift) return null;
            var on = store.CanWork;
            if (!on && store.ShiftRequest != null && store.ShiftRequest.Status == "pending") return ProfileCard(Edu.Word(Lang.T("Ожидается подтверждение начала смены"), 15, 18.75));
            var busy = shell.Doing("shift") || !store.ShiftKnown;
            FrameworkElement inside = null;
            if (busy) inside = Kit.Spinner();
            else if (on)
            {
                elapsed = Edu.Word(Elapsed(), 16, 20, "White", 600).Figures();
                inside = Kit.Side(12, Edu.Word(Lang.T("Завершить смену"), 16, 20, "White", 500), elapsed);
            }
            var act = Edu.Btn("Начать смену", on ? (Action)EndShift : StartShift).Off(busy).With(tile => { if (inside != null) tile.Content = inside; if (on) tile.Named(Lang.T("Завершить смену")); });
            return ProfileCard(Kit.Stack(16, CardTitle("Смена"),
                on && store.Shift != null ? Kit.Row(16, "*", Edu.Word(Lang.T("Начало"), 14, 20, "EduMuted"), "Auto", Edu.Word(Format.HourMinute(store.Shift.StartedAt), 14, 20, "EduText", 500)) : null, act));
        }

        /// <summary>How long the shift goes on, to the second.</summary>
        string Elapsed()
        {
            var seconds = store.Shift == null ? 0 : Math.Max(0, (long)(DateTime.Now - Format.Time(store.Shift.StartedAt)).TotalSeconds);
            return (seconds / 3600).ToString("00") + ":" + (seconds / 60 % 60).ToString("00") + ":" + (seconds % 60).ToString("00");
        }

        static Tile Unfold(string text, bool up, Action click)
        {
            var arrow = Kit.Icon("fold", 14, null, 2.5);
            if (!up) arrow.LayoutTransform = new TransformGroup { Children = { arrow.LayoutTransform, new RotateTransform(180) } };
            return new Tile(Kit.Side(4, Edu.Word(Lang.T(text), 14, 20, "EduLink", 500), arrow), click, Look.Bare).Named(Lang.T(text)).Inks("EduLink").With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(0, 12, 0, 12); tile.Margin = new Thickness(0, -12, 0, -12); });
        }

        Border NotesCard()
        {
            var head = Kit.Row(12, "*", CardTitle("Уведомления"), "Auto", Unfold(notesHidden ? "Показать" : "Скрыть", !notesHidden, () => { notesHidden = !notesHidden; shell.Invalidate(); }));
            if (notesHidden) return ProfileCard(head);
            // A browser has to be allowed to show messages; the program shows them by itself.
            var system = new Border
            {
                BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(12), Padding = new Thickness(12), Margin = new Thickness(0, 12, 0, 16),
                Child = Kit.Stack(12, Kit.Stack(4, Edu.Word(Lang.T("Системные уведомления"), 14, 20, "EduText", 500), Edu.Tiny(Lang.T("Включены. Программа показывает их сама."))), Edu.Btn("Проверить звук", () => Sounds.Play("notify"), Look.Second)),
            };
            var said = shell.Said;
            var list = said.Count == 0 ? Edu.Small(Lang.T("Уведомлений пока нет"), "EduMuted") : (FrameworkElement)Kit.Stack(10, said.Take(allNotes ? said.Count : 3).Select(note => (UIElement)Kit.Row(10,
                "Auto", new Border { Width = 6, Height = 6, CornerRadius = new CornerRadius(3), Background = Skin.Of("EduPrimary"), VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(0, 6, 0, 0) },
                "*", Kit.Stack(0, Edu.Small(note.Value), Edu.Tiny(note.Key.ToString("HH:mm"), "EduLight")))));
            var more = said.Count <= 3 ? null : Unfold(allNotes ? "Скрыть лишние уведомления" : "Показать все уведомления", allNotes, () => { allNotes = !allNotes; shell.Invalidate(); }).With(tile => { tile.HorizontalAlignment = HorizontalAlignment.Left; tile.Margin = new Thickness(0, 0, 0, -12); });
            return ProfileCard(Kit.Stack(0, head, system, list, more));
        }

        Tile LeaveButton()
        {
            var flat = Edu.Flat;
            Edu.Flat = true;
            var tile = Edu.Btn("Выйти", app.SignOut, Look.Second);
            Edu.Flat = flat;
            tile.Content = Kit.Side(8, Kit.Icon("leave", 18), Edu.Word(Lang.T("Выйти"), 16, 20, "EduDanger", 500));
            return tile.Inks("EduDanger");
        }

        static readonly string Built = System.IO.File.GetLastWriteTime(System.Reflection.Assembly.GetExecutingAssembly().Location).ToString("dd.MM.yyyy HH:mm");

        static FrameworkElement VersionLine()
        {
            return Edu.Word("v" + EduPos.Print.AppPaths.Version + " · " + Built, 12, 16, "EduLight").Centered().At(0, 4, 0, 0);
        }

        // ---- the cabinet ----

        StackPanel CabinetView()
        {
            if (DateTime.Now - requestsRead > TimeSpan.FromSeconds(15)) ReadRequests();
            var head = Kit.Side(8, new Tile(Kit.Icon("before", 22, "EduSecond"), () => { cabinetOpen = false; profileList = null; shell.Invalidate(); }, Look.Bare).Named(Lang.T("Назад")).Backs(null, "EduBack").With(tile => { tile.Width = tile.Height = 36; tile.MinHeight = 0; tile.Padding = new Thickness(0); tile.Corners = new CornerRadius(8); tile.Margin = new Thickness(-4, 0, 0, 0); }),
                Edu.Word(Lang.T("Личный кабинет"), 18, 28, "EduText", 600).With(title => title.VerticalAlignment = VerticalAlignment.Center));
            Func<string, bool, Tile> language = (name, kyrgyz) =>
            {
                var on = Lang.Kyrgyz == kyrgyz;
                return new Tile(Edu.Word(Lang.T(name), 15, 20, null, 500), () => Speak(kyrgyz), Look.Bare).Named(Lang.T(name)).Backs(on ? "Accent" : null, on ? "Accent" : null).Inks(on ? "White" : "EduSecond", on ? "White" : "EduText")
                    .With(tile => { tile.MinWidth = 120; tile.MinHeight = 44; tile.Padding = new Thickness(12, 6, 12, 6); });
            };
            var languages = new Border { BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(1), CornerRadius = new CornerRadius(8), Padding = new Thickness(2), Child = Kit.Side(0, language("Кыргызча", true), language("Русский", false)) };
            var voice = Edu.Btn("Настройки озвучки", VoiceWindow, Look.Accent).With(tile =>
            {
                tile.MinHeight = Skin.Bar; tile.Corners = new CornerRadius(6); tile.Backs("Accent", "Accent");
                tile.Content = Kit.Side(8, Kit.Icon("speaker", 18), Edu.Word(Lang.T("Настройки озвучки"), 16, 20, "White", 500));
            });
            return Kit.Stack(16, head, ProfileCard(Kit.Row(12, "*", Edu.Word(Lang.T("Язык"), 15, 18.75, "EduText", 500).With(text => text.VerticalAlignment = VerticalAlignment.Center), "Auto", languages), 16),
                ProfileCard(Kit.Row(16, "*", Edu.Word(Lang.T("Тема"), 14, 20, "EduText", 500).With(text => text.VerticalAlignment = VerticalAlignment.Center), "Auto", Kit.Reuse(themeSwitch ?? (themeSwitch = ThemeSwitch()))), 16),
                voice, StatsCard(), RecentCard(), RequestsCard(), LeaveButton());
        }

        void Speak(bool kyrgyz)
        {
            app.State.Language = kyrgyz ? "ky" : "ru";
            app.State.Save();
            Lang.Kyrgyz = kyrgyz;
            shell.Invalidate();
        }

        /// <summary>The till in the other theme.</summary>
        void TurnTheme()
        {
            app.State.LightTheme = !app.State.LightTheme;
            app.State.Save();
            Skin.Light = app.State.LightTheme;
            shell.Dress();
            shell.Invalidate();
        }

        Border StatsCard()
        {
            Func<string, string, string, string, string, UIElement> row = (icon, tint, label, value, ink) => new Border
            {
                BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, icon == "tick" ? 0 : 1, 0, 0), Padding = new Thickness(0, 12, 0, 12),
                Child = Kit.Row(12, "*", Kit.Side(10, new Border { Width = 28, Height = 28, CornerRadius = new CornerRadius(8), Background = Skin.Of("EduBack"), Child = Kit.Icon(icon, 15, tint, 2.2) },
                    Edu.Word(Lang.T(label), 15, 18.75, "EduSecond").With(text => text.VerticalAlignment = VerticalAlignment.Center)), "Auto", Edu.Word(value, 15, 18.75, ink, 600).With(text => text.VerticalAlignment = VerticalAlignment.Center)),
            };
            var stats = cabinet == null || cabinet.Stats == null ? new CabinetStats() : cabinet.Stats;
            var period = CabinetPeriods.First(known => known[0] == cabinetPeriod);
            var choice = Edu.Select(shell, CabinetPeriods.Select(known => new[] { known[0], Lang.T(known[1]) }).ToList(), cabinetPeriod, value => { cabinetPeriod = value; cabinet = null; cabinetFailed = false; ReadCabinet(); shell.Invalidate(); })
                .With(field => { field.MinHeight = field.Height = 40; field.Width = 144; });
            return ProfileCard(Kit.Stack(12, Kit.Row(12, "*", CardTitle(period[2]), "Auto", choice),
                cabinet == null && !cabinetFailed ? Kit.Spinner(20, "EduLink").At(0, 16, 0, 16) : (FrameworkElement)Kit.Stack(0, row("tick", "EduSuccess", "Завершено", stats.Completed.ToString(), "EduText"), row("close", "EduWarning", "Отменено", stats.Cancelled.ToString(), "EduText"),
                    row("growth", "EduLink", "Выручка", Format.Money(stats.Revenue), "EduLink"))));
        }

        static Tile CardLink(string text, Action click) { return Edu.WordButton(Lang.T(text), click, 14, 20, 0, 12).With(tile => tile.Margin = new Thickness(0, -12, 0, -12)); }

        static TextBlock Quiet(string text, string ink = "EduMuted") { return Edu.Small(Lang.T(text), ink).Centered().At(0, 16, 0, 16); }

        Border RecentCard()
        {
            FrameworkElement list;
            var orders = cabinet == null ? null : cabinet.RecentOrders ?? new OrderRow[0];
            if (orders == null && !cabinetFailed) list = Kit.Spinner(20, "EduLink").At(0, 16, 0, 16);
            else if (orders == null || orders.Length == 0) list = Quiet("Заказов пока нет");
            else
            {
                Func<OrderRow, int> age = order => Math.Min(2, Math.Max(0, (int)(DateTime.Today - Format.Time(order.CreatedAt).Date).TotalDays));
                list = Kit.Stack(12, orders.GroupBy(age).OrderBy(day => day.Key).Select(day => (UIElement)Kit.Stack(4, DayName(Lang.T(new[] { "Сегодня", "Вчера", "Ранее" }[day.Key])),
                    Kit.Stack(0, day.Select((order, index) => (UIElement)OrderLine(order, index > 0, () => OpenOrder(order.Id)))))));
            }
            return ProfileCard(Kit.Stack(8, Kit.Row(12, "*", CardTitle("Последние заказы"), "Auto", CardLink("Смотреть все", History)).With(row => row.Height = 20), list));
        }

        static FrameworkElement DayName(string text)
        {
            return Kit.Tracked(text.ToUpper(), 12, "EduLight", .025, 16 / 12.0).With(line => { foreach (TextBlock letter in line.Children) letter.FontWeight = FontWeights.Medium; });
        }

        /// <summary>A small coloured word: what stage an order or a request is at.</summary>
        internal static Border Badge(string text, string back, string ink, bool small = true)
        {
            return new Border
            {
                Background = Skin.Of(back), CornerRadius = new CornerRadius(small ? 6 : 8), Padding = small ? new Thickness(8, 2, 8, 2) : new Thickness(10, 4, 10, 4), VerticalAlignment = VerticalAlignment.Center, HorizontalAlignment = HorizontalAlignment.Left,
                Child = small ? Edu.Word(Lang.T(text), 11, 20, ink, 500) : Edu.Word(Lang.T(text), 12, 16, ink, 500),
            };
        }

        /// <summary>A row of a card that leads further: it is a little wider than the card's text.</summary>
        static Tile CardRow(FrameworkElement content, bool under, Action click)
        {
            var tile = new Tile(content, click, Look.Bare).Left().Backs(null, "EduBack");
            tile.MinHeight = 0;
            tile.Corners = new CornerRadius(8);
            tile.Margin = new Thickness(-4, 0, -4, 0);
            tile.BorderBrush = Skin.Of("EduBorder");
            tile.BorderThickness = Kit.Edge(0, under ? 1 : 0, 0, 0);
            tile.Padding = new Thickness(4, 10 + tile.BorderThickness.Top, 4, 10);
            return tile;
        }

        static Tile OrderLine(OrderRow order, bool under, Action click)
        {
            string label = Status.Order(order.Status), back = "Slate100", ink = "EduMuted";
            if (order.PaymentStatus == "refunded" || order.RefundedAmount > 0) { label = order.PaymentStatus == "refunded" ? "Возвращён" : "Частичный возврат"; back = "EduTintWarn"; ink = "EduWarning"; }
            else if (order.Status == "paid") { back = "EduTintGreen"; ink = "EduSuccess"; }
            else if (order.Status == "cancelled" || order.Status == "rejected") { back = "EduTintRed"; ink = "EduDanger"; }
            Func<string, string, int, TextBlock> word = (text, colour, weight) => Edu.Word(text, 14, 20, colour, weight).With(block => block.VerticalAlignment = VerticalAlignment.Center);
            return CardRow(Kit.Row(8, 56, word(Format.OrderNumber(order.OrderNumber), "EduText", 500), "Auto", word(order.Place, "EduMuted", 400), "Auto", word(Format.HourMinute(order.CreatedAt), "EduLight", 400), "*", new Border(),
                "Auto", word(Format.Money(order.FinalAmount), "EduText", 500), "Auto", Badge(label, back, ink), "Auto", Kit.Icon("after", 14, "EduLight").Butt()), under, click).Named(Format.OrderNumber(order.OrderNumber));
        }

        Border RequestsCard()
        {
            const int preview = 5;
            var many = ownRequests != null && ownRequests.Length > preview;
            return ProfileCard(Kit.Stack(8, many ? (FrameworkElement)Kit.Row(12, "*", CardTitle("Заявки"), "Auto", CardLink("Все заявки", AllRequests)).With(row => row.Height = 20) : CardTitle("Заявки"), RequestList(ownRequests == null ? null : ownRequests.Take(preview))));
        }

        FrameworkElement RequestList(IEnumerable<OwnRequest> requests, Dialog over = null)
        {
            if (requests == null) return requestsFailed ? Quiet("Не удалось загрузить заявки", "EduDanger") : (FrameworkElement)Kit.Spinner(20, "EduLink").At(0, 16, 0, 16);
            var rows = requests.ToList();
            if (rows.Count == 0) return Quiet("Заявок пока нет");
            return Kit.Stack(0, rows.Select((request, index) =>
            {
                if (!RequestKinds.TryGetValue(request.Kind ?? "", out var kind)) kind = "Заявка";
                if (!RequestStatuses.TryGetValue(request.Status ?? "", out var status)) status = RequestStatuses["pending"];
                var place = request.Source == "delivery" ? Lang.T("Доставка") : request.Source == "pickup" ? Lang.T("Самовывоз") : request.TableNumber == null ? null : Lang.T("Стол") + " " + Format.Number(request.TableNumber.Value);
                var what = request.ItemName == null ? null : request.ItemName + (request.Quantity > 1 ? " × " + request.Quantity : "");
                var about = string.Join(" — ", new[] { what, request.Reason }.Where(text => !string.IsNullOrEmpty(text)));
                return (UIElement)CardRow(Kit.Stack(2, Kit.Row(8, "Auto", Edu.Word(Lang.T(kind), 14, 20, "EduText", 500).With(text => text.VerticalAlignment = VerticalAlignment.Center),
                        "Auto", request.Amount == null ? null : Edu.Word(Format.Money(request.Amount.Value), 14, 20, "EduSecond").With(text => text.VerticalAlignment = VerticalAlignment.Center), "*", new Border(), "Auto", Badge(status[0], status[1], status[2])),
                    Edu.Word(string.Join(" · ", new[] { Format.OrderNumber(request.OrderNumber), place, Format.HourMinute(request.CreatedAt) }.Where(text => !string.IsNullOrEmpty(text))), 14, 20, "EduMuted"),
                    about == "" ? null : Edu.Words(about, 14, 20, "EduLight")), index > 0, () => OpenOrder(request.OrderId, over)).Named(Lang.T(kind) + " " + Format.OrderNumber(request.OrderNumber));
            }));
        }

        void AllRequests()
        {
            var dialog = new Dialog(shell, Lang.T("Заявки"));
            dialog.Body = () => RequestList(ownRequests, dialog);
            dialog.Open();
        }

        // ---- every order of the employee ----

        void History()
        {
            List<OrderRow> rows = null;
            string cursor = null;
            bool loading = false, failed = false;
            var dialog = new Dialog(shell, Lang.T("История заказов")) { Lives = false };
            Action load = async () =>
            {
                loading = true;
                failed = false;
                if (dialog.IsOpen) dialog.Draw();
                try
                {
                    var answer = await server.Get<HistoryPage>("orders/history?filter=all&period=all" + (cursor == null ? "" : "&cursor=" + Uri.EscapeDataString(cursor)));
                    rows = (rows ?? new List<OrderRow>()).Concat(answer.Items ?? new OrderRow[0]).ToList();
                    cursor = answer.NextCursor;
                }
                catch (ServerException) { failed = true; }
                loading = false;
                if (dialog.IsOpen) dialog.Draw();
            };
            dialog.Body = () =>
            {
                var parts = new List<UIElement>();
                if (rows == null && loading) parts.Add(Kit.Spinner(20, "EduLink"));
                if (failed) parts.Add(Edu.Small(Lang.T("Не удалось загрузить заказы"), "EduDanger").At(0, 8, 0, 8));
                if (rows != null && rows.Count == 0) parts.Add(Quiet("Заказов пока нет"));
                for (var i = 0; rows != null && i < rows.Count; i++)
                {
                    var order = rows[i];
                    var day = Format.Time(order.CreatedAt).Date;
                    parts.Add(new Border
                    {
                        BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 0, 0, i == rows.Count - 1 && cursor == null ? 0 : 1),
                        Child = Kit.Stack(0, i > 0 && Format.Time(rows[i - 1].CreatedAt).Date == day ? null : DayName(DayText(day)).At(0, 12, 0, 0), OrderLine(order, false, () => OpenOrder(order.Id, dialog))),
                    });
                }
                if (cursor != null || (failed && rows == null)) parts.Add(Edu.Btn(failed ? "Повторить" : "Показать ещё", load, Look.Second).Off(loading).At(0, 12, 0, 0));
                return Kit.Stack(0, parts);
            };
            dialog.Open();
            load();
        }

        static string DayText(DateTime day)
        {
            return day == DateTime.Today ? Lang.T("Сегодня") : day == DateTime.Today.AddDays(-1) ? Lang.T("Вчера") : day.ToString("d MMMM yyyy 'г.'", System.Globalization.CultureInfo.GetCultureInfo("ru-RU"));
        }

        // ---- one order ----

        /// <param name="over">The window it was chosen in: it waits out of sight.</param>
        async void OpenOrder(string id, Dialog over = null)
        {
            if (over != null) over.View.Visibility = Visibility.Hidden;
            Action back = () => { if (over != null) over.View.Visibility = Visibility.Visible; };
            var failed = false;
            var waiting = new Dialog(shell, Lang.T("Заказ")) { Lives = false, Closed = back };
            waiting.Body = () => failed ? (FrameworkElement)Edu.Word(Lang.T("Не удалось загрузить заказ"), 15, 18.75) : Kit.Spinner(20);
            waiting.Open();
            Order order;
            try { order = await server.Get<Order>("orders/" + id); }
            catch (ServerException)
            {
                failed = true;
                if (waiting.IsOpen) waiting.Draw();
                return;
            }
            if (!waiting.IsOpen) return;
            waiting.Closed = null;
            waiting.Leave();
            ShowOrder(order, back);
        }

        void ShowOrder(Order order, Action closed)
        {
            var dialog = new Dialog(shell, Lang.T("Заказ") + " " + Format.OrderNumber(order.OrderNumber)) { Width = Dialog.Double, Lives = false, Closed = closed };
            var refunds = order.Status == "paid" && Rights.Operation("refunds") ? new RefundList(this, order, dialog.Draw) : null;
            var reprintable = order.Status == "paid" && cabinet != null && cabinet.ReprintableOrderIds != null && cabinet.ReprintableOrderIds.Contains(order.Id) && (Rights.Prints || Rights.AsksToPrint);
            var printing = false;
            Action print = async () =>
            {
                printing = true;
                dialog.Draw();
                try { if (Rights.Prints) await app.Receipts.Print(order.Id); else await app.Receipts.Ask(order.Id, false); }
                catch (ServerException error) { shell.Say(Lang.T(error.Message), Note.Error); }
                printing = false;
                if (dialog.IsOpen) dialog.Draw();
            };
            dialog.Body = () => Kit.Stack(16, OrderFacts(order), OrderPayments(order),
                string.IsNullOrEmpty(order.Comment) ? null : Framed("Комментарий", Edu.Small(order.Comment, "EduText"), 2),
                OrderDishes(order), OrderTotals(order),
                !reprintable ? null : Edu.Btn("Повторить печать чека", print, Look.Second).Off(printing).With(tile => { tile.HorizontalAlignment = HorizontalAlignment.Left; tile.Padding = new Thickness(16, 0, 16, 0); tile.Content = Kit.Side(8, Kit.Icon("printer"), Edu.Word(Lang.T("Повторить печать чека"), 16, 20, null, 500)); }),
                refunds == null ? null : refunds.Draw(), FiscalNote(order, dialog));
            dialog.Open();
            if (refunds != null) refunds.Load();
        }

        static Border Framed(string title, FrameworkElement content, double gap)
        {
            return Edu.Card(Kit.Stack(gap, Kit.Tracked(Lang.T(title).ToUpper(), 11, "EduMuted", .025, 1.25).With(line => { foreach (TextBlock letter in line.Children) letter.FontWeight = FontWeights.Medium; }), content), new Thickness(12, 8, 12, 8), "EduBack", "EduBorder", 8);
        }

        static FrameworkElement OrderFacts(Order order, bool wide = false)
        {
            var away = Orders.Away(order);
            Func<string, UIElement> text = value => Edu.Words(value, 14, 20, "EduText", 500);
            var cells = new List<KeyValuePair<string, UIElement>[]>
            {
                new[] { Fact("Статус", OrderBadges(order)), Fact(away ? "Оформил" : "Официант", text(order.Waiter != null ? order.Waiter.Name : Lang.T(away ? "Онлайн-заказ" : "QR menu"))) },
                new[] { Fact("Дата", text(Format.DayTime(order.CreatedAt))), Fact(away ? order.ExternalOrderId != null ? "Внешний заказ" : "Тип заказа" : "Стол", text(away ? order.ExternalOrderId ?? Lang.T(order.Source == "pickup" ? "Самовывоз" : "Доставка") : Format.Table(order.Table) + Format.HallSuffix(order.Table))) },
                new[] { Fact("Сумма", text(Format.Money(order.FinalAmount))), Fact("Оплата", text(Format.PaymentName(order))) },
            };
            // In the table of all orders a value stands beside its name, not under it, and the sum beside the date.
            if (wide) { var sum = cells[2][0]; cells[2][0] = cells[1][1]; cells[1][1] = sum; }
            if (!string.IsNullOrEmpty(order.OrderSourceNameSnapshot)) cells.Add(new[] { Fact("Название источника", text(order.OrderSourceNameSnapshot)) });
            if (order.PaymentMethod == "mixed" && !Format.Split(order))
            {
                var parts = new[] { "cash", "card", "qr" }.Where(method => (order.Payments ?? new PaymentPart[0]).Any(part => part.Method == method))
                    .Select(method => Fact(Format.Method(method), text(Format.Money(order.Payments.Where(part => part.Method == method).Sum(part => part.Amount))))).ToList();
                if (parts.Count > 0) cells.Add(parts.Take(2).ToArray());
                if (parts.Count > 2) cells.Add(parts.Skip(2).ToArray());
            }
            if (away)
            {
                cells.Add(new[] { Fact("Клиент", text(order.DeliveryCustomerName ?? "—")), Fact("Телефон", text(order.DeliveryCustomerPhone ?? "—")) });
                cells.Add(new[] { Fact(order.Source == "pickup" ? "Время самовывоза" : "Адрес доставки", text((order.Source == "pickup" ? order.PickupTime : order.DeliveryAddress) ?? "—")) });
            }
            Func<KeyValuePair<string, UIElement>, bool, Border> cell = (fact, second) => new Border { BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(second ? 1 : 0, 0, 0, 0), Padding = new Thickness(16, 12, 16, 12), Child = wide ? (UIElement)Kit.Row(12, "Auto", Edu.Word(Lang.T(fact.Key), 14, 20, "EduMuted").With(name => name.VerticalAlignment = VerticalAlignment.Center), "*", ((FrameworkElement)fact.Value).With(value => { value.HorizontalAlignment = HorizontalAlignment.Right; value.VerticalAlignment = VerticalAlignment.Center; if (value is TextBlock words) words.TextAlignment = TextAlignment.Right; })) : Kit.Stack(4, Edu.Word(Lang.T(fact.Key), 14, 20, "EduMuted"), fact.Value) };
            return Kit.Stack(8, Edu.Word(Lang.T("Информация"), 14, 20, "EduText", 600), Edu.Card(Kit.Stack(0, cells.Select((pair, index) =>
            {
                var line = Kit.Row(0, "*", cell(pair[0], false), "*", pair.Length > 1 ? cell(pair[1], true) : new Border());
                return (UIElement)new Border { BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 0, 0, index == cells.Count - 1 ? 0 : 1), Child = line };
            })), new Thickness(0), null, "EduBorder", 12));
        }

        static KeyValuePair<string, UIElement> Fact(string label, UIElement value) { return new KeyValuePair<string, UIElement>(label, value); }

        static readonly Dictionary<string, string[]> OrderColours = new Dictionary<string, string[]>
        {
            { "draft", new[] { "Slate100", "EduMuted" } }, { "sent_to_kitchen", new[] { "EduTintWarn", "EduWarning" } }, { "accepted_by_kitchen", new[] { "EduOrange", "EduOrangeInk" } }, { "cooking", new[] { "EduOrange", "EduOrangeInk" } },
            { "ready", new[] { "EduPrimary", "White" } }, { "picked_up", new[] { "EduTintMore", "EduLink" } }, { "served", new[] { "EduTintWarn", "EduWarning" } }, { "waiting_payment", new[] { "EduPurple", "EduPurpleInk" } },
            { "paid", new[] { "EduTintGreen", "EduSuccess" } }, { "rejected", new[] { "EduTintRed", "EduDanger" } }, { "partially_rejected", new[] { "EduTintRed", "EduDanger" } }, { "cancelled", new[] { "Slate100", "EduMuted" } },
        };
        static readonly Dictionary<string, string[]> StationColours = new Dictionary<string, string[]>
        {
            { "new", new[] { "Отправлен", "EduTintWarn", "EduWarning" } }, { "accepted", new[] { "Принят", "EduOrange", "EduOrangeInk" } }, { "cooking", new[] { "Готовится", "EduOrange", "EduOrangeInk" } },
            { "ready", new[] { "Готов", "EduTintMore", "EduLink" } }, { "served", new[] { "Подан", "EduPurple", "EduPurpleInk" } },
        };

        /// <summary>The stage of an order; each station's own when they differ (frontend/src/components/StatusBadge.tsx).</summary>
        internal static FrameworkElement OrderBadges(Order order, bool small = false, Func<string, string, string, Border> make = null)
        {
            if (make == null) make = (text, back, ink) => Badge(text, back, ink, small);
            if (order.PaymentStatus == "refunded" || order.RefundedAmount > 0) return make(order.PaymentStatus == "refunded" ? "Возвращён" : "Частичный возврат", "EduTintWarn", "EduWarning");
            var stations = (order.Items ?? new OrderItem[0]).Where(item => !item.Inactive && !string.IsNullOrEmpty(item.PrepStation) && item.PrepStation != "none").GroupBy(item => item.PrepStation)
                .Select(group => new { Station = group.Key, Stage = new[] { "cooking", "accepted", "new", "ready", "served" }.FirstOrDefault(stage => group.Any(item => item.Status == stage)) }).Where(group => group.Stage != null).ToList();
            if (stations.Select(group => group.Stage).Distinct().Count() > 1) return new WrapPanel().With(panel => stations.ForEach(group =>
                panel.Children.Add(make(Lang.T(group.Station == "kitchen" ? "Кухня" : group.Station == "bar" ? "Бар" : "Станция") + ": " + Lang.T(StationColours[group.Stage][0]), StationColours[group.Stage][1], StationColours[group.Stage][2]).At(0, 0, 4, 0))));
            var label = Status.Order(order.Status);
            if (order.Source == "delivery") label = order.Status == "sent_to_kitchen" || order.Status == "accepted_by_kitchen" || order.Status == "cooking" ? "Готовится" : order.Status == "ready" ? "Готов" : order.Status == "picked_up" ? "В пути" : order.Status == "served" ? "Доставлен" : label;
            if (!OrderColours.TryGetValue(order.Status ?? "", out var colours)) colours = OrderColours["draft"];
            return make(label, colours[0], colours[1]);
        }

        static Border OrderPayments(Order order)
        {
            if (!Format.Split(order)) return null;
            return Framed("Платежи", Kit.Stack(4, order.Payments.Select((part, index) => (UIElement)Kit.Row(8, "*", Edu.Word(Lang.T("Платеж") + " " + (index + 1) + " — " + Lang.T(Format.Method(part.Method)), 14, 20, "EduSecond"), "Auto", Edu.Word(Format.Money(part.Amount), 14, 20, "EduText", 500)))), 6);
        }

        static FrameworkElement OrderDishes(Order order)
        {
            var words = new Dictionary<string, string> { { "new", "Новое" }, { "accepted", "Принято" }, { "cooking", "Готовится" }, { "ready", "Готово" }, { "rejected", "Отказано" }, { "served", "Подано" }, { "cancelled", "Отменено" } };
            var items = order.Items ?? new OrderItem[0];
            return Kit.Stack(8, Kit.Row(8, "*", Edu.Word(Lang.T("Блюда"), 14, 20, "EduText", 600), "Auto", Edu.Word(items.Length + " " + Lang.T("поз."), 12, 16, "EduMuted").With(count => count.VerticalAlignment = VerticalAlignment.Center)),
                Edu.Card(Kit.Stack(0, items.Select((item, index) =>
                {
                    var sum = Edu.Word("", 14, 20, "EduText", 600);
                    sum.Inlines.Clear();
                    sum.Inlines.Add(new Run(Format.Money(item.FinalPrice)));
                    var stage = Edu.Word("· " + Lang.T(words.TryGetValue(item.Status ?? "", out var word) ? word : item.Status), 12, 16, "EduMuted", 500).At(6, 0, 0, 0);
                    return (UIElement)new Border
                    {
                        BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 0, 0, index == items.Length - 1 ? 0 : 1), Padding = new Thickness(16, 10, 16, 10),
                        Child = Kit.Row(8, "*", Kit.Stack(2, Edu.Words(item.Quantity + "× " + item.Title, 14, 20, "EduText", 500),
                                item.RefundedQuantity > 0 ? Edu.Tiny(Lang.T("Возвращено") + " · " + item.RefundedQuantity + " / " + item.Quantity) : null, string.IsNullOrEmpty(item.Comment) ? null : Edu.Tiny(item.Comment, "EduWarning"),
                                string.IsNullOrEmpty(item.RejectReason) ? null : Edu.Tiny(Lang.T(item.Status == "cancelled" ? "Причина" : "Отказ") + ": " + item.RejectReason, "EduDanger")),
                            "Auto", Kit.Side(0, sum, stage).Baseline().With(line => line.VerticalAlignment = VerticalAlignment.Top)),
                    };
                })), new Thickness(0), null, "EduBorder", 12));
        }

        static FrameworkElement OrderTotals(Order order)
        {
            Func<string, string, UIElement> line = (label, value) => Kit.Row(8, "*", Edu.Word(label, 14, 20, "EduSecond"), "Auto", Edu.Word(value, 14, 20, "EduSecond"));
            var lines = new List<UIElement> { line(Lang.T("Итого"), Format.Money(order.TotalAmount)) };
            lines.AddRange(Format.Discounts(order).Select(part => line(part.Key == order.PromotionName ? Lang.T("Акция") + " «" + part.Key + "»" : part.Key, Format.Money(part.Value))));
            if (order.ServiceChargeAmount > 0) lines.Add(line(Lang.T("Обслуживание"), Format.Money(order.ServiceChargeAmount.Value)));
            if (order.DeliveryFee > 0) lines.Add(line(Lang.T("Доставка"), Format.Money(order.DeliveryFee.Value)));
            lines.AddRange((order.PackagingCharges ?? new PackagingCharge[0]).Select(part => line(Lang.T("Упаковка") + ": " + part.Name + " × " + Format.Number(part.Quantity, 3), Format.Money(part.Amount))));
            if (order.RoundingAmount > 0) lines.Add(line(Lang.T("Округление"), "−" + Format.Money(order.RoundingAmount.Value)));
            lines.AddRange((order.Taxes ?? new ReceiptTax[0]).Select(tax => line(Lang.T("В т. ч.") + " " + tax.Name + " (" + Format.Number(tax.Rate) + "%)", Format.Money(tax.Amount))));
            lines.Add(Kit.Row(8, "*", Edu.Word(Lang.T(order.Status == "paid" ? "Оплачено" : "К оплате"), 16, 24, "EduText", 600), "Auto", Edu.Word(Format.Money(order.FinalAmount), 16, 24, "EduText", 600)));
            if (order.RefundedAmount > 0)
            {
                lines.Add(line(Lang.T("Возвращено"), Format.Money(order.RefundedAmount.Value)));
                lines.Add(line(Lang.T("Оплата после возврата"), Format.Money(order.FinalAmount - order.RefundedAmount.Value)));
            }
            return new Border { BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 1, 0, 0), Padding = new Thickness(0, 12, 0, 0), Child = Kit.Stack(6, lines) };
        }

        /// <summary>The fiscal receipt of the order, or why there is none.</summary>
        FrameworkElement FiscalNote(Order order, Dialog dialog)
        {
            var has = !string.IsNullOrEmpty(order.FiscalReceiptNumber);
            if (!has && string.IsNullOrEmpty(order.FiscalError)) return null;
            Func<string, string, string, Border> pill = (text, back, ink) => new Border { Background = Skin.Of(back), CornerRadius = new CornerRadius(10), Padding = new Thickness(10, 2, 10, 2), HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Center, Child = Edu.Word(Lang.T(text), 12, 16, ink, 500) };
            if (has)
            {
                var test = order.FiscalReceiptNumber.StartsWith("MOCK-", StringComparison.Ordinal);
                return Edu.Card(Kit.Stack(4, Kit.Side(8, pill(test ? "Тестовый чек" : "Фискальный чек", "EduTintGreen", "EduSuccess"), Edu.Word("№ " + order.FiscalReceiptNumber, 14, 20, "EduText", 600)),
                    test || string.IsNullOrEmpty(order.FiscalSign) ? null : Edu.Tiny(Lang.T("Фискальный признак") + ": " + order.FiscalSign)), new Thickness(12, 10, 12, 10), "EduFaintGreen", "EduGreenLine", 8);
            }
            // From the table of all orders it can only be read.
            var retry = dialog == null ? null : Edu.Mid(shell.Doing("fiscal") ? "Повтор…" : "Повторить", () => shell.Do("fiscal", async () =>
            {
                var answer = await server.Post<FiscalAnswer>("fiscal/orders/" + order.Id + "/retry");
                shell.Say(answer != null && answer.Success ? Lang.T(answer.Simulated ? "Эмуляция завершена" : "Фискальный чек получен") : answer == null || string.IsNullOrEmpty(answer.Error) ? Lang.T("ККМ вернул ошибку") : answer.Error, answer != null && answer.Success ? Note.Success : Note.Error);
                if (dialog.IsOpen && answer != null && answer.Success) dialog.Leave();
            }), Look.Bare).Off(shell.Doing("fiscal")).With(tile => { tile.Content = Edu.Word(Lang.T("Повторить"), 12, 16, "EduDanger", 500); tile.Backs(null, "EduTintRed").Ring("EduRedLine", 1); tile.MinHeight = 0; tile.Height = double.NaN; tile.Padding = new Thickness(13, 7, 13, 7); tile.Corners = new CornerRadius(8); });
            return Edu.Card(Kit.Stack(6, Kit.Row(8, "*", pill("Ошибка ККМ", "EduTintRed", "EduDanger"), "Auto", retry), Edu.Tiny(order.FiscalError, "EduDanger")), new Thickness(12, 10, 12, 10), "EduFaintRed", "EduRedLine", 8);
        }
    }
}
