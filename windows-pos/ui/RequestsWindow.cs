using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>«Печать чека»: the waiters' requests, and under them the other bills and receipts the till may print (frontend/src/features/waiter/PrintRequests.tsx).</summary>
    sealed partial class Requests
    {
        bool printing;

        /// <summary>The words above the till while waiters wait for paper; null — nobody does.</summary>
        public string Strip
        {
            get
            {
                if (Waiting.Count == 0) return null;
                return (Waiting.Count == 1 ? Lang.T("Заявка на печать") + ": " + About(Waiting[0]) : Lang.T("Заявки на печать") + ": " + Waiting.Count) + " · " + Lang.T("Нажмите, чтобы напечатать");
            }
        }

        public void Open()
        {
            app.Store.Refresh(Part.Requests);
            var dialog = new Dialog(app.Shell, Lang.T("Печать чека")) { Width = Dialog.Triple };
            dialog.Body = () =>
            {
                var cafe = app.Store.Cafe;
                var register = cafe == null ? null : cafe.ReceiptPrintRegister;
                var rows = app.Store.PrintRequests;
                return Kit.Stack(20,
                    register == null ? null : Edu.Words(Lang.T("Заявки официантов сразу печатает") + " «" + register.Name + "». " + Lang.T("Здесь остаётся то, что не напечаталось."), 14, 20, "EduMuted"),
                    Section("Заявки официантов", rows.Where(row => row.Source != "order").ToList(), "Заявок на печать нет", dialog),
                    cafe == null || cafe.ReceiptPrintRequestsOnly == true ? null : Section("Доступные к печати", rows.Where(row => row.Source == "order").ToList(), "Доступных заказов к печати нет", dialog)).At(0, 4, 0, 4);
            };
            dialog.Open();
        }

        StackPanel Section(string title, List<PrintRequest> rows, string empty, Dialog dialog)
        {
            return Kit.Stack(8, Kit.Text(Lang.T(title), 14, "Muted").Lead(1.4).With(Kit.Medium),
                rows.Count == 0 ? Edu.Word(Lang.T(empty), 14, 20, "EduMuted").Centered().At(0, 16, 0, 16) : (FrameworkElement)new Cells(1, rows.Select(row => Row(row, dialog)), 2, 0, 0, true));
        }

        FrameworkElement Row(PrintRequest row, Dialog dialog)
        {
            var asked = row.Source != "order";
            // What is coming out by itself needs nobody.
            var off = !app.Store.Rights.Prints || printing || row.Id == current;
            Func<string, Look, Action, Tile> button = (label, look, click) => new Tile(Kit.Text(Lang.T(label), 16).With(Kit.Medium), click, look).Named(Lang.T(label) + ": " + Subject(row)).Off(off).With(tile => { tile.Width = 152; tile.MinHeight = 48; });
            var about = Kit.Stack(2, Edu.Words(Subject(row), 17, 23.8, "Ink", 500),
                Edu.Words(string.Join(" · ", new[] { Format.OrderNumber(row.OrderNumber), row.WaiterName, Format.HourMinute(row.CreatedAt) }.Where(part => !string.IsNullOrEmpty(part))), 14, 19.6, "Muted")).With(lines => lines.VerticalAlignment = VerticalAlignment.Center);
            var buttons = Kit.Side(Skin.Gap,
                !asked || row.Status == "approved" ? null : button("Отклонить", Look.Dark, () => Work(dialog, async () =>
                {
                    await app.Server.Post("receipt-prints/" + row.Id + "/reject", null, true);
                    app.Store.Refresh(Part.Requests);
                    app.Shell.Say(Lang.T("Заявка отклонена"), Note.Success);
                })),
                button("Напечатать", asked ? Look.Accent : Look.Dark, () => Work(dialog, () => app.Receipts.PrintRow(row))));
            return new Border
            {
                Background = Skin.Of("Tile"), Padding = new Thickness(14, 8, 8, 8),
                Child = Kit.Row(14, "*", about, "Auto", Edu.Word(Format.Money(row.Amount ?? 0), 17, 23.8, "Ink", 500).Figures().With(sum => sum.VerticalAlignment = VerticalAlignment.Center), "Auto", buttons),
            };
        }

        /// <summary>One at a time; the window may be closed meanwhile, the paper comes out all the same.</summary>
        async void Work(Dialog dialog, Func<Task> action)
        {
            if (printing) return;
            printing = true;
            dialog.Draw();
            try { await action(); }
            catch (ServerException error) { app.Shell.Say(Lang.T(error.Message), Note.Error); }
            catch (Exception error)
            {
                Log.Error("print requests", error);
                app.Shell.Say(Lang.T("Произошла ошибка. Попробуйте ещё раз."), Note.Error);
            }
            finally
            {
                printing = false;
                if (dialog.IsOpen) dialog.Draw();
            }
        }
    }

    sealed partial class Terminal
    {
        /// <summary>The strip above the screen while waiters wait for paper: it opens the list.</summary>
        FrameworkElement RequestsStrip()
        {
            var words = store.CanWork ? app.Requests.Strip : null;
            return words == null ? null : Strip(words, "Accent", app.Requests.Open);
        }
    }
}
