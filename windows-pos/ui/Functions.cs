using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;

namespace EduPos.Till
{
    /// <summary>
    /// «Функции»: everything that is not an order (frontend/src/features/waiter/TerminalFunctions.tsx), the auto-lock and
    /// handing an Atlas order to its courier by the code (AtlasHandoverDialog.tsx).
    /// </summary>
    sealed partial class Terminal
    {
        static readonly int[] LockMinutes = { 0, 1, 3, 5, 10, 30 };
        static readonly string[][] Offices =
        {
            new[] { "cashShifts", "Кассовые смены", "section=finance&view=cashShifts", "cash" }, new[] { "transactions", "Транзакции", "section=finance&view=transactions", "money" },
            new[] { "supplies", "Поставки", "section=warehouse&view=supplies", "warehouse" }, new[] { "warehouse", "Склад целиком", "section=warehouse&view=balances", "warehouse" },
            new[] { "menu", "Меню", "section=menu&view=goods", "menu" }, new[] { "tables", "Столы и залы", "section=tables", "tables" }, new[] { "staff", "Сотрудники", "section=staff&view=employees", "staff" },
            new[] { "shifts", "Смены сотрудников", "section=staff&view=shifts", "time" }, new[] { "statistics", "Статистика", "section=stats&view=overview", "stats" }, new[] { "journal", "Журнал действий", "section=audit", "journal" },
        };

        static string LockLabel(int minutes) { return minutes == 0 ? Lang.T("выключена") : minutes + " " + Lang.T("мин"); }

        static Tile FunctionTile(string icon, string label, Action click, bool off)
        {
            return new Tile(Kit.Stack(8, Kit.Icon(icon), Kit.Text(Lang.T(label), 15).Lines(3).Centered()), click).Named(Lang.T(label)).Square().Off(off).With(tile => tile.MinHeight = 92);
        }

        void Functions()
        {
            var rights = Rights;
            var dialog = new Dialog(shell, Lang.T("Функции")) { Width = Dialog.Triple };
            Func<string, string, Action, bool, Tile> item = (icon, label, click, off) => FunctionTile(icon, label, () => { dialog.Close(); click(); }, off);
            Func<string, string, string, Tile> page = (icon, label, address) => item(icon, label, () => OpenSite(address), false).Hint(Lang.T("Откроется в браузере"));

            dialog.Body = () =>
            {
                var groups = new List<UIElement>();
                Action<string, IEnumerable<Tile>> group = (title, tiles) =>
                {
                    var list = tiles.Where(tile => tile != null).ToList();
                    if (list.Count > 0) groups.Add(Kit.Stack(8, Kit.Text(title, 14, "Muted").With(Kit.Medium), PickGrid(list)));
                };
                group(Lang.T("Чеки"), new[]
                {
                    rights.SeesAll ? item("orders", "Все заказы", () => Show(new OrdersPage(this, true, null)), false) : null,
                    item("journal", "Архив заказов", () => Show(new OrdersPage(this, false, null)), false),
                    rights.PrintsQueue ? item("printer", "Печать чека", app.Receipts.Queue, !store.CanWork) : null,
                });

                var cash = store.Cash;
                var managed = rights.CashShifts && cash != null && cash.Enabled;
                var name = cash == null ? null : cash.RegisterName;
                group(Lang.T("Касса") + (name == null ? "" : " · " + name), new[]
                {
                    rights.SeesAll && rights.TakesPayment ? item("stats", "Отчёт за период", () => Show(new ReportPage(this)), false) : null,
                    managed ? item("cash", cash.Current == null ? "Открыть кассовую смену" : "Закрыть кассовую смену", () => CashShiftForm(cash.Current == null), false) : null,
                    managed && cash.Current != null ? item("cash", "Операция с наличными", CashOperation, false) : null,
                    item("time", "Автоблокировка: " + LockLabel(app.State.AutoLockMinutes), AutoLock, false),
                    item("settings", app.State.LightTheme ? "Тема: светлая" : "Тема: тёмная", () => { app.State.LightTheme = !app.State.LightTheme; app.State.Save(); Skin.Light = app.State.LightTheme; shell.Dress(); shell.Invalidate(); }, false),
                });
                // With several tills the computer picks the one it stands at: its sales and its cash shift go there from now on.
                if (cash != null && cash.Registers != null && cash.Registers.Length > 1)
                {
                    group(Lang.T("Эта касса"), cash.Registers.Select(register => item("cash", (cash.Register != null && cash.Register.Id == register.Id ? "✓ " : "") + register.Name, () =>
                    {
                        app.State.Register = register;
                        app.State.Save();
                        store.Refresh(Part.All);
                    }, false)));
                }

                if (rights.Admin && (rights.Owner || rights.Section("warehouse")))
                {
                    var root = (rights.Owner ? "/owner" : "/admin") + "?section=warehouse&view=";
                    group(Lang.T("Склад"), new[]
                    {
                        rights.May("warehouseCosts") && rights.May("warehouseReceive") ? page("warehouse", "Поставки", root + "supplies") : null,
                        rights.May("warehouseCount") ? page("warehouse", "Инвентаризации", root + "inventory") : null,
                    });
                }
                var office = rights.Office;
                group(Lang.T("Бэк-офис"), Offices.Where(known => office.ContainsKey(known[0])).Select(known => page(known[3], known[1], "/office?" + known[2])));

                group(Lang.T("Рабочее место"), new[]
                {
                    rights.CreatesDelivery ? item("cart", "Новая доставка", StartDelivery, !store.CanWork) : null,
                    item("staff", "Профиль", () => { ClosePage(); Go(Tab.Profile); }, false),
                    item("logout", "Выйти", app.SignOut, false),
                    item("menu", "Программа", ProgramMenu, false),
                });
                return Kit.Stack(16, groups).At(0, 8, 0, 8);
            };
            dialog.Open();
        }

        /// <summary>What a browser has of its own: the printer, the size of the window, the cross.</summary>
        void ProgramMenu()
        {
            var dialog = new Dialog(shell, Lang.T("Программа")) { Width = Dialog.Triple };
            Func<string, string, Action, Tile> item = (icon, name, act) => FunctionTile(icon, name, () => { dialog.Close(); act(); }, false);
            dialog.Body = () => PickGrid(new[]
            {
                item("printer", "Принтер чеков", () => app.Receipts.ChoosePrinter()),
                item("tables", app.State.Windowed ? "На весь экран" : "Показать в окне", shell.TurnWindowed),
                item("menu", "Свернуть", () => shell.WindowState = WindowState.Minimized),
                item("x", "Закрыть программу", app.AskToQuit),
            }).At(0, 8, 0, 8);
            dialog.Open();
        }

        void AskToLeave()
        {
            Dialog.Ask(shell, "Выйти из кассы?", Lang.T("Касса закроется до следующего входа. Рабочая и кассовая смены останутся открытыми. Блюда, которые ещё не отправлены, пропадут."), "Выйти", app.SignOut, Look.Red);
        }

        /// <summary>The parts of the office stay on the site: they open in the usual browser, with its own sign-in.</summary>
        void OpenSite(string path)
        {
            try { Process.Start(new ProcessStartInfo(new Uri(new Uri(app.Settings.Site), path).AbsoluteUri) { UseShellExecute = true }); }
            catch (Exception error)
            {
                EduPos.Print.Log.Error("browser", error);
                shell.Say(Lang.T("Не удалось открыть браузер"), Note.Error);
            }
        }

        void AutoLock()
        {
            var dialog = new Dialog(shell, Lang.T("Автоблокировка кассы")) { Width = Dialog.Double, Flat = true };
            dialog.Body = () => Kit.Stack(12, Kit.Wrap(Lang.T("Касса сама уйдёт на экран блокировки, если её не трогать выбранное время. Нужен ПИН-код хотя бы у одного сотрудника."), 15, "Soft").Lead(1.35),
                new Cells(3, LockMinutes.Select(minutes =>
                {
                    var on = app.State.AutoLockMinutes == minutes;
                    var text = minutes == 0 ? (UIElement)Kit.Text(Lang.T("Выключена"), 18).Centered()
                        : Kit.Stack(4, Kit.Text(minutes.ToString(), 36).Lead(1).Centered().With(number => number.FontWeight = FontWeights.Normal), Kit.Text(Lang.T("мин"), 14, on ? "WhiteMeta" : "Muted").Centered());
                    return (FrameworkElement)new Tile(text, () => { app.State.AutoLockMinutes = minutes; app.State.Save(); dialog.Draw(); }, on ? Look.Accent : Look.Plain).Named(LockLabel(minutes)).Square().With(tile => tile.MinHeight = 108);
                }), 2, 0, 0, true));
            dialog.Footer = () => new Tile(Lang.T("Закрыть"), dialog.Close);
            dialog.Open();
        }

        // ---- an Atlas order for its courier ----

        sealed class HandoverKitchen { public string OrderNumber { get; set; } }
        sealed class HandoverOrder { public string Number { get; set; } public string PaymentMethod { get; set; } public HandoverKitchen Kitchen { get; set; } }
        sealed class HandoverAnswer { public HandoverOrder Order { get; set; } public string TillOrderId { get; set; } public decimal? Cash { get; set; } public string PaymentError { get; set; } }

        void Handover()
        {
            const int length = 4;
            var code = "";
            string problem = null;
            HandoverAnswer answer = null;
            var dialog = new Dialog(shell, Lang.T("Выдать по коду")) { Width = Dialog.Small, Lives = false };
            // Sent once: the money of the courier goes into the drawer with it.
            Action submit = () => dialog.Run(async () =>
            {
                try
                {
                    answer = await server.Post<HandoverAnswer>("orders/atlas-handover", new Body().With("code", code));
                    dialog.Title = Lang.T("Заказ выдан курьеру");
                    if (answer.Cash != null) Sounds.Play("payment");
                    store.Refresh(Part.Tables | Part.Cash);
                }
                catch (ServerException error) { problem = Lang.T(error.Message); code = ""; }
            });
            Action<string> press = symbol =>
            {
                problem = null;
                code = symbol == "clear" ? "" : symbol == "back" ? code.Length > 0 ? code.Substring(0, code.Length - 1) : "" : code.Length < length ? code + symbol : code;
                dialog.Draw();
            };
            dialog.Keys = key =>
            {
                if (answer != null || dialog.Busy) return false;
                if (key >= Key.D0 && key <= Key.D9) press(((int)key - (int)Key.D0).ToString());
                else if (key >= Key.NumPad0 && key <= Key.NumPad9) press(((int)key - (int)Key.NumPad0).ToString());
                else if (key == Key.Back) press("back");
                else if (key == Key.Enter) { if (code.Length == length) submit(); }
                else return false;
                return true;
            };
            dialog.Body = () =>
            {
                if (answer != null)
                {
                    var order = answer.Order ?? new HandoverOrder();
                    return Kit.Stack(12, Kit.Text(Lang.T("Заказ") + " " + (order.Kitchen != null && order.Kitchen.OrderNumber != null ? order.Kitchen.OrderNumber : order.Number), 18, "EduText", true).Lead(28 / 18.0).Centered(),
                        answer.Cash != null ? Kit.Side(4, Kit.Text(Lang.T("Курьер оплатил") + ":", 15, "EduSecond").Lead(1.4), Kit.Text(Format.Money(answer.Cash.Value), 15, "EduSuccess", true).Lead(1.4), Kit.Text(Lang.T("наличными"), 15, "EduSecond").Lead(1.4)).With(line => line.HorizontalAlignment = HorizontalAlignment.Center)
                            : answer.PaymentError == null ? Kit.Wrap(Lang.T(order.PaymentMethod == "ONLINE" ? "Оплачен онлайн" : "Курьер Atlas везёт заказ"), 15, "EduSecond").Lead(1.4).Centered() : null,
                        answer.PaymentError == null ? null : Edu.Card(Edu.Small(Lang.T("Деньги не приняты") + ": " + answer.PaymentError + ". " + Lang.T("Примите их кнопкой «Курьер оплатил» в заказе."), "EduWarning").Centered(), new Thickness(12, 8, 12, 8), "EduTintWarn", null));
                }
                var boxes = Kit.Stack(12, Enumerable.Range(0, length).Select(index => (UIElement)new Border
                {
                    Width = 56, Height = 56, CornerRadius = new CornerRadius(12), BorderThickness = new Thickness(2), BorderBrush = Skin.Of(index == code.Length ? "EduLink" : "EduBorder"),
                    Child = Kit.Text(index < code.Length ? code[index].ToString() : "", 24, "EduText", true).Centered(),
                }), Orientation.Horizontal).With(row => row.HorizontalAlignment = HorizontalAlignment.Center);
                Func<string, string, string, FrameworkElement> key = (text, symbol, name) => new Tile(Kit.Text(text, 20).Lead(1.4), () => press(symbol), Look.Bare).Named(name).Ring("EduBorder", 1)
                    .With(tile => { tile.Height = 56; tile.Padding = new Thickness(0); tile.Corners = new CornerRadius(12); });
                var keys = "123456789".Select(digit => key(digit.ToString(), digit.ToString(), digit.ToString())).Concat(new[] { key(Lang.T("Сброс"), "clear", Lang.T("Очистить")), key("0", "0", "0"), key("⌫", "back", Lang.T("Стереть")) });
                return Kit.Stack(16, Edu.Small(Lang.T("Курьер Atlas называет код выдачи из своего приложения")).Centered(), boxes, problem == null ? null : Edu.Small(problem, "EduDanger").Centered(), new Cells(3, keys, 8));
            };
            dialog.Footer = () => answer != null ? Edu.Btn("Готово", dialog.Close, Look.First, true) : Edu.Btn("Выдать заказ", submit, Look.First, true, dialog.Busy).Off(dialog.Busy || code.Length < length);
            dialog.Open();
        }

        // ---- days and hours ----

        static readonly string[] MonthNames = { "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь" };

        /// <summary>A month as tiles: a touch takes the day.</summary>
        void PickDay(string title, DateTime day, Action<DateTime> done)
        {
            var month = new DateTime(day.Year, day.Month, 1);
            var dialog = new Dialog(shell, Lang.T(title)) { Width = 520, Lives = false };
            dialog.Body = () =>
            {
                var first = month.AddDays(-(((int)month.DayOfWeek + 6) % 7));
                var grid = new UniformGrid { Columns = 7, Margin = new Thickness(-2) };
                foreach (var name in new[] { "Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс" }) grid.Children.Add(Kit.Text(Lang.T(name), 14, "Muted").Centered().At(2, 4, 2, 4));
                for (var index = 0; index < 42; index++)
                {
                    var date = first.AddDays(index);
                    var tile = new Tile(date.Day.ToString(), () => { dialog.Close(); done(date); }, date == day.Date ? Look.Accent : date == DateTime.Today ? Look.Plain : Look.Dialog).Size(17).At(2).With(made => { made.MinHeight = 48; made.Padding = new Thickness(0); });
                    if (date.Month != month.Month) tile.Opacity = .45;
                    grid.Children.Add(tile);
                }
                return Kit.Stack(10, Stepper(Lang.T(MonthNames[month.Month - 1]) + " " + month.Year, true, step => { month = month.AddMonths(step); dialog.Draw(); }), grid);
            };
            dialog.Open();
        }

        void PickTime(string title, TimeSpan now, Action<TimeSpan> done)
        {
            var hour = now.Hours;
            var minute = now.Minutes;
            var dialog = new Dialog(shell, Lang.T(title)) { Width = 640, Lives = false };
            dialog.Body = () => Kit.Stack(12, Kit.Text(Lang.T("Часы"), 14, "Muted"), new Cells(8, Enumerable.Range(0, 24).Select(value => (FrameworkElement)new Tile(value.ToString("00"), () => { hour = value; dialog.Draw(); }, value == hour ? Look.Accent : Look.Dialog).Size(17)), 2, 0, 0, true),
                Kit.Text(Lang.T("Минуты"), 14, "Muted"), new Cells(8, new[] { 0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 59 }.Select(value => (FrameworkElement)new Tile(value.ToString("00"), () => { minute = value; dialog.Draw(); }, value == minute ? Look.Accent : Look.Dialog).Size(17)), 2, 0, 0, true));
            dialog.Footer = () => Dialog.Buttons("Отмена", dialog.Close, Lang.T("Готово") + " · " + hour.ToString("00") + ":" + minute.ToString("00"), () => { dialog.Close(); done(new TimeSpan(hour, minute, 0)); });
            dialog.Open();
        }
    }
}
