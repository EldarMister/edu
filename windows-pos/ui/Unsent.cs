using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>What the cashier sees of the hours without the internet: a strip above the screen and the list of what waits.</summary>
    sealed partial class Terminal
    {
        /// <summary>A line of words above the screen; it may open something.</summary>
        static FrameworkElement Strip(string text, string back, Action open)
        {
            var words = Edu.Word(text, 14, 20, "White", 500).With(line => { line.HorizontalAlignment = HorizontalAlignment.Center; line.VerticalAlignment = VerticalAlignment.Center; line.TextTrimming = TextTrimming.CharacterEllipsis; });
            if (open == null) return new Border { Background = Skin.Of(back), Height = 36, Child = words };
            return new Tile(words, open, Look.Bare).Named(text).Fill(Skin.Of(back), Skin.Of("White")).With(tile => { tile.MinHeight = 0; tile.Height = 36; tile.Corners = new CornerRadius(0); });
        }

        /// <summary>The strip above the screen; null — all is at the server.</summary>
        FrameworkElement OfflineStrip()
        {
            var offline = app.Offline;
            int waiting = offline.Waiting.Count, refused = offline.Refused.Count;
            Func<string, string, bool, FrameworkElement> strip = (text, back, opens) => Strip(text, back, opens ? UnsentList : (Action)null);
            var count = waiting == 0 ? "" : " · " + Lang.T("ждут отправки") + ": " + waiting;
            if (refused > 0) return strip(Lang.T("Сервер не принял заказов") + ": " + refused + ". " + Lang.T("Нажмите, чтобы разобраться"), "EduHarm", true);
            if (offline.Alone) return strip(Lang.T("Нет интернета. Касса работает, заказы сохраняются на этом компьютере") + count, "ToneOrange", waiting > 0);
            if (offline.Pending) return strip(Lang.T("Отправляем на сервер работу без интернета") + "…" + count, "ToneBlue", waiting > 0);
            return cutOff ? strip(Lang.T("Нет соединения с сервером. Переподключаемся…"), "EduHarm", false) : null;
        }

        /// <summary>«Не отправлено»: what waits for the connection, and what the server has refused and why.</summary>
        void UnsentList()
        {
            var dialog = new Dialog(shell, Lang.T("Заказы без интернета")) { Width = Dialog.Double };
            dialog.Body = () =>
            {
                var refused = app.Offline.Refused;
                var waiting = app.Offline.Waiting;
                if (refused.Count + waiting.Count == 0) return Kit.Empty(Lang.T("Всё отправлено на сервер"));
                return Kit.Stack(10, refused.Concat(waiting).Select(unsent =>
                {
                    var order = unsent.Order;
                    var state = unsent.Refusal != null ? null : Lang.T(app.Offline.Away ? "Отправится, когда появится интернет" : "Отправляется…");
                    var head = Kit.Row(12, "*", Kit.Text(Format.OrderNumber(order.OrderNumber) + " · " + Format.Place(order), 16).With(Kit.Medium), "Auto", Kit.Text(Format.Money(order.FinalAmount), 16, null, true)).Baseline();
                    var facts = Kit.Text(Status.Order(order.Status) + " · " + Format.HourMinute(order.CreatedAt) + (order.Waiter == null ? "" : " · " + order.Waiter.Name), 14, "Muted");
                    return (UIElement)Kit.Box(Kit.Stack(6, head, facts, Kit.Wrap(state ?? Lang.T(unsent.Refusal), 14, state == null ? "Error" : "Soft"),
                        state != null ? null : Kit.Wrap(Lang.T("Не принято") + ": " + Undone(unsent), 14, "Soft"),
                        state != null ? null : Kit.Row(8, "*", new Tile(Lang.T("Убрать"), () => AskToDrop(unsent), Look.Dialog).Off(app.Offline.Sending), "*", new Tile(Lang.T("Отправить снова"), () => app.Offline.Retry(unsent), Look.Accent).Off(app.Offline.Away || app.Offline.Sending)).At(0, 6, 0, 0)), "Panel").With(box => box.Padding = new Thickness(14, 12, 14, 14));
                }).ToArray()).At(0, 8, 0, 8);
            };
            dialog.Footer = () => Edu.Btn("Понятно", dialog.Close, Look.Second, true);
            dialog.Open();
        }

        void AskToDrop(Unsent unsent)
        {
            var order = unsent.Order;
            var unknown = Equals(unsent.Steps[0]["kind"], "create");
            Dialog.Ask(shell, "Убрать заказ?", Format.OrderNumber(order.OrderNumber) + " · " + Format.Place(order) + " · " + Format.Money(order.FinalAmount) + ". "
                + (unknown ? Lang.T("Заказ не попадёт на сервер: его блюд и денег не будет в отчётах.") : Lang.T("Заказ останется таким, каким его знает сервер. Пропадёт") + ": " + Undone(unsent) + "."), "Убрать", () => app.Offline.Drop(unsent), Look.Red);
        }

        /// <summary>«отмена блюда, оплата»: what the server has not heard of.</summary>
        static string Undone(Unsent unsent)
        {
            var names = new Dictionary<string, string> { { "create", "новый заказ" }, { "add", "дозаказ" }, { "served", "подача гостям" }, { "cancel", "отмена заказа" }, { "cancel-item", "отмена блюда" }, { "pay", "оплата" } };
            return string.Join(", ", unsent.Steps.Select(step => Lang.T(names[(string)step["kind"]])).Distinct());
        }
    }
}
