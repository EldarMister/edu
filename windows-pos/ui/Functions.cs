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
            new[] { "cashShifts", "Кассовые смены", "section=finance&view=cashShifts" }, new[] { "transactions", "Транзакции", "section=finance&view=transactions" },
            new[] { "supplies", "Поставки", "section=warehouse&view=supplies" }, new[] { "warehouse", "Склад целиком", "section=warehouse&view=balances" },
            new[] { "menu", "Меню", "section=menu&view=goods" }, new[] { "tables", "Столы и залы", "section=tables" }, new[] { "staff", "Сотрудники", "section=staff&view=employees" },
            new[] { "shifts", "Смены сотрудников", "section=staff&view=shifts" }, new[] { "statistics", "Статистика", "section=stats&view=overview" }, new[] { "journal", "Журнал действий", "section=audit" },
        };

        static string LockLabel(int minutes) { return minutes == 0 ? Lang.T("Выключена") : minutes + " " + Lang.T("мин"); }

        void Functions()
        {
            var rights = Rights;
            var dialog = new Dialog(shell, Lang.T("Функции")) { Width = 860 };
            Func<string, Action, bool, Tile> item = (label, click, off) => new Tile(Lang.T(label), () => { dialog.Close(); click(); }, Look.Dialog).Size(16).Off(off).With(tile => tile.MinHeight = 64);
            // A switch changes in place: the window stays open.
            Func<string, Action, Tile> turn = (label, click) => new Tile(label, () => { click(); if (dialog.IsOpen) dialog.Draw(); }, Look.Dialog).Size(16).With(tile => tile.MinHeight = 64);
            Func<string, string, Tile> page = (label, address) => item(label, () => OpenSite(address), false).Hint(Lang.T("Откроется в браузере"));

            dialog.Body = () =>
            {
                var groups = new List<UIElement>();
                Action<string, IEnumerable<Tile>> group = (title, tiles) =>
                {
                    var list = tiles.Where(tile => tile != null).ToList();
                    if (list.Count > 0) groups.Add(Kit.Stack(8, Kit.Text(title, 15, "Muted"), PickGrid(list)));
                };
                group(Lang.T("Чеки"), new[]
                {
                    rights.SeesAll ? item("Все заказы", () => Show(new OrdersPage(this, true, null)), false) : null,
                    item("Архив заказов", () => Show(new OrdersPage(this, false, null)), false),
                    rights.PrintsQueue ? item("Печать чека", app.Receipts.Queue, !store.CanWork) : null,
                });

                var cash = store.Cash;
                var managed = rights.CashShifts && cash != null && cash.Enabled;
                var name = cash == null ? null : cash.RegisterName;
                group(Lang.T("Касса") + (name == null ? "" : " · " + name), new[]
                {
                    rights.SeesAll && rights.TakesPayment ? item("Отчёт за период", () => Show(new ReportPage(this)), false) : null,
                    managed ? item(cash.Current == null ? "Открыть кассовую смену" : "Закрыть кассовую смену", () => CashShiftForm(cash.Current == null), false) : null,
                    managed && cash.Current != null ? item("Операция с наличными", CashOperation, false) : null,
                    item("Принтер чеков", () => app.Receipts.ChoosePrinter(), false),
                });
                // With several tills the computer picks the one it stands at: its sales and its cash shift go there from now on.
                if (cash != null && cash.Registers != null && cash.Registers.Length > 1)
                {
                    group(Lang.T("Эта касса"), cash.Registers.Select(register =>
                    {
                        var mine = cash.Register != null && cash.Register.Id == register.Id;
                        return item(register.Name, () =>
                        {
                            app.State.Register = register;
                            app.State.Save();
                            store.Refresh(Part.All);
                            shell.Say(Lang.T("Эта касса") + ": " + register.Name, Note.Success);
                        }, false).Dress(mine ? Look.Accent : Look.Dialog);
                    }));
                }

                if (rights.Admin && (rights.Owner || rights.Section("warehouse")))
                {
                    var root = (rights.Owner ? "/owner" : "/admin") + "?section=warehouse&view=";
                    group(Lang.T("Склад"), new[]
                    {
                        rights.May("warehouseCosts") && rights.May("warehouseReceive") ? page("Поставки", root + "supplies") : null,
                        rights.May("warehouseCount") ? page("Инвентаризации", root + "inventory") : null,
                    });
                }
                var office = rights.Office;
                group(Lang.T("Бэк-офис"), Offices.Where(known => office.ContainsKey(known[0])).Select(known => page(known[1], "/office?" + known[2])));

                group(Lang.T("Этот компьютер"), new[]
                {
                    turn(Lang.T("Автоблокировка") + ": " + LockLabel(app.State.AutoLockMinutes), AutoLock),
                    turn(Lang.T(app.State.LightTheme ? "Тема: светлая" : "Тема: тёмная"), () => { app.State.LightTheme = !app.State.LightTheme; app.State.Save(); Skin.Light = app.State.LightTheme; dialog.Close(); shell.Dress(); shell.Invalidate(); Functions(); }),
                    turn(Lang.Kyrgyz ? "Тил: кыргызча" : "Язык: русский", () => { Lang.Kyrgyz = !Lang.Kyrgyz; app.State.Language = Lang.Kyrgyz ? "ky" : "ru"; app.State.Save(); dialog.Title = Lang.T("Функции"); shell.Invalidate(); }),
                    turn(Lang.T(app.State.Windowed ? "На весь экран" : "Показать в окне"), shell.TurnWindowed),
                    item("Свернуть", () => shell.WindowState = WindowState.Minimized, false),
                });
                group(Lang.T("Рабочее место"), new[]
                {
                    rights.CreatesDelivery ? item("Новая доставка", StartDelivery, !store.CanWork) : null,
                    item("Профиль", () => { ClosePage(); Go(Tab.Profile); }, false),
                    item("Выйти", AskToLeave, false),
                    item("Закрыть программу", app.AskToQuit, false),
                });
                return Kit.Stack(18, groups);
            };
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
            var dialog = new Dialog(shell, Lang.T("Автоблокировка кассы"));
            dialog.Body = () => Kit.Stack(16, Kit.Wrap(Lang.T("Касса сама уйдёт на экран блокировки, если её не трогать выбранное время. Нужен ПИН-код хотя бы у одного сотрудника."), 15, "Soft"),
                PickGrid(LockMinutes.Select(minutes => (FrameworkElement)new Tile(LockLabel(minutes), () => { app.State.AutoLockMinutes = minutes; app.State.Save(); dialog.Close(); shell.Invalidate(); }, app.State.AutoLockMinutes == minutes ? Look.Accent : Look.Dialog).Size(18).With(tile => tile.Height = 100))));
            dialog.Footer = () => new Tile(Lang.T("Закрыть"), dialog.Close, Look.Dialog).Size(16);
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
            HandoverAnswer answer = null;
            var dialog = new Dialog(shell, Lang.T("Выдать по коду")) { Width = 440, Lives = false };
            // Sent once: the money of the courier goes into the drawer with it.
            Action submit = () => dialog.Run(async () =>
            {
                var sent = code;
                code = "";
                answer = await server.Post<HandoverAnswer>("orders/atlas-handover", new Body().With("code", sent));
                dialog.Title = Lang.T("Заказ выдан курьеру");
                if (answer.Cash != null) Sounds.Play("payment");
                store.Refresh(Part.Tables | Part.Cash);
            });
            Action<string> press = symbol =>
            {
                dialog.Error = null;
                code = symbol == "clear" ? "" : symbol == null ? code.Length > 0 ? code.Substring(0, code.Length - 1) : "" : code.Length < length ? code + symbol : code;
                dialog.Draw();
            };
            dialog.Keys = key =>
            {
                if (answer != null || dialog.Busy) return false;
                if (key >= Key.D0 && key <= Key.D9) press(((int)key - (int)Key.D0).ToString());
                else if (key >= Key.NumPad0 && key <= Key.NumPad9) press(((int)key - (int)Key.NumPad0).ToString());
                else if (key == Key.Back) press(null);
                else if (key == Key.Enter) { if (code.Length == length) submit(); }
                else return false;
                return true;
            };
            dialog.Body = () =>
            {
                if (answer != null)
                {
                    var order = answer.Order ?? new HandoverOrder();
                    return Kit.Stack(12, Kit.Icon("check", 60, "Green"), Kit.Text(Lang.T("Заказ") + " " + Format.OrderNumber(order.Kitchen != null && order.Kitchen.OrderNumber != null ? order.Kitchen.OrderNumber : order.Number), 20, null, true).Centered(),
                        answer.PaymentError != null ? (UIElement)Kit.Notice(Lang.T("Деньги не приняты") + ": " + answer.PaymentError + ". " + Lang.T("Примите их кнопкой «Курьер оплатил» в заказе."))
                            : Kit.Wrap(answer.Cash != null ? Lang.T("Курьер оплатил") + ": " + Format.Money(answer.Cash.Value) + " " + Lang.T("наличными") : Lang.T(order.PaymentMethod == "ONLINE" ? "Оплачен онлайн" : "Курьер Atlas везёт заказ"), 17, "Soft").Centered()).At(0, 10, 0, 10);
                }
                var boxes = Kit.Stack(12, Enumerable.Range(0, length).Select(index => (UIElement)new Border
                {
                    Width = 60, Height = 64, CornerRadius = new CornerRadius(8), BorderThickness = new Thickness(2), BorderBrush = Skin.Of(index == code.Length ? "Accent" : "Ring"), Background = Skin.Of("Panel"),
                    Child = Kit.Text(index < code.Length ? code[index].ToString() : "", 30, null, true).With(text => text.HorizontalAlignment = HorizontalAlignment.Center),
                }), Orientation.Horizontal).With(row => row.HorizontalAlignment = HorizontalAlignment.Center);
                Func<object, string, string, Tile> key = (content, symbol, name) => new Tile(content, () => press(symbol), Look.Dialog).Size(24).With(tile => { tile.MinHeight = 60; tile.ClickMode = ClickMode.Press; if (name != null) tile.Named(name); });
                var keys = "123456789".Select(digit => key(digit.ToString(), digit.ToString(), null)).Concat(new[] { key(Kit.Text(Lang.T("Сброс"), 16), "clear", Lang.T("Сброс")), key("0", "0", null), key(Kit.Icon("back", 24), null, Lang.T("Стереть")) });
                return Kit.Stack(16, Kit.Wrap(Lang.T("Курьер Atlas называет код выдачи из своего приложения"), 15, "Soft").Centered(), boxes, PickGrid(keys));
            };
            dialog.Footer = () => answer != null ? new Tile(Lang.T("Готово"), dialog.Close, Look.Accent).Size(16)
                : (dialog.Busy ? new Tile(Kit.Spinner(22, "White"), null, Look.Green) : new Tile(Lang.T("Выдать заказ"), submit, Look.Green)).Size(17).Off(dialog.Busy || code.Length < length);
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
            dialog.Body = () => Kit.Stack(12, Kit.Text(Lang.T("Часы"), 14, "Muted"), PickGrid(Enumerable.Range(0, 24).Select(value => (FrameworkElement)new Tile(value.ToString("00"), () => { hour = value; dialog.Draw(); }, value == hour ? Look.Accent : Look.Dialog).Size(17)), 8),
                Kit.Text(Lang.T("Минуты"), 14, "Muted"), PickGrid(new[] { 0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 59 }.Select(value => (FrameworkElement)new Tile(value.ToString("00"), () => { minute = value; dialog.Draw(); }, value == minute ? Look.Accent : Look.Dialog).Size(17)), 8));
            dialog.Footer = () => Dialog.Buttons("Отмена", dialog.Close, Lang.T("Готово") + " · " + hour.ToString("00") + ":" + minute.ToString("00"), () => { dialog.Close(); done(new TimeSpan(hour, minute, 0)); });
            dialog.Open();
        }
    }
}
