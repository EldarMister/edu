using System;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;

namespace EduPos.Till
{
    /// <summary>
    /// What changes the price at the payment: a promotion and the guest of ordo +
    /// (frontend/src/features/waiter: CheckoutDiscount, CheckoutClient).
    /// </summary>
    sealed partial class Terminal
    {
        sealed partial class PaymentPage
        {
            /// <summary>Under the sum; also over the parts of a divided check.</summary>
            FrameworkElement Price()
            {
                var client = Blocked == null && offers != null && offers.Loyalty == true ? ClientLine() : null;
                return Kit.Stack(12, DiscountLine(), client).With(stack => stack.IsEnabled = !busy);
            }

            /// <summary>Nothing is chosen: a row that opens the list.</summary>
            static Tile Unchosen(string icon, string label, string none, Action open)
            {
                return new Tile(Kit.Row(12, "Auto", Kit.Icon(icon, 18, "EduMuted", 1.92), "*", Edu.Word(label, 15, 20, "EduText", 600), "Auto", Edu.Word(none, 14, 20, "EduMuted"), "Auto", Kit.Icon("next", 14, "EduMuted", 2.4)), open, Look.Bare).Left().Named(label).With(tile =>
                {
                    tile.MinHeight = 56;
                    tile.Padding = new Thickness(17, 0, 17, 0);
                    tile.Corners = new CornerRadius(Edu.Flat ? 6 : 12);
                    tile.Backs(null, "EduBack").Ring("EduBorder", 1);
                });
            }

            /// <summary>What is chosen, in the middle, with a cross that takes it off.</summary>
            static FrameworkElement Pill(string icon, string name, string effect, string label, string remove, Action open, Action drop)
            {
                var inside = Kit.Row(8, "Auto", Kit.Icon(icon, 18, "EduLink", 1.92), "Auto", Edu.Words(name, 14, 20, "EduText", 500), "Auto", string.IsNullOrEmpty(effect) ? null : Edu.Word("· " + effect, 14, 20, "EduText", 600).Figures());
                var choose = new Tile(inside, open, Look.Bare).Named(label + ": " + name).Hint(label).With(tile => { tile.MinHeight = 40; tile.Padding = new Thickness(0); });
                var cross = new Tile(Kit.Icon("drop", 14, null, 2.55), drop, Look.Bare).Named(remove).Hint(remove).Inks("EduMuted", "EduText").With(tile => { tile.MinHeight = 0; tile.Width = tile.Height = 40; tile.Padding = new Thickness(0); });
                return new Border
                {
                    Child = Kit.Row(4, "Auto", choose, "Auto", cross), Padding = new Thickness(12, 0, 0, 0), Background = Skin.Of("EduTintMore"), BorderBrush = Skin.Of("EduPrimaryLine"), BorderThickness = Kit.Edge(1),
                    CornerRadius = new CornerRadius(21), HorizontalAlignment = HorizontalAlignment.Center,
                };
            }

            // ---- «Скидки и акции» ----

            FrameworkElement DiscountLine()
            {
                var alone = till.app.Desk.ByItself(order);
                if (offersMissed && !alone && !busy && !paid && !sharing)
                {
                    offersMissed = false;
                    till.shell.Later(LoadOffers);
                }
                if (offersProblem != null && alone) return Edu.Words(Lang.T("Без интернета оплата по полной цене: акции и бонусы не считаются"), 14, 20, "EduMuted").At(0, 10, 0, 10);
                if (offersProblem != null) return Kit.Row(0, "Auto", Edu.Words(Lang.T("Скидки не загрузились") + ": " + Lang.T(offersProblem) + " ", 14, 20, "EduMuted"), "Auto", Edu.WordButton(Lang.T("Повторить"), LoadOffers));
                if (offers == null) return Edu.Word(Lang.T("Проверяем скидки…"), 14, 20, "EduMuted").At(0, 10, 0, 10);
                if (Blocked != null) return Edu.Words(Lang.T(Blocked), 14, 20, "EduDanger", 500);
                if (offers.Offers.Length == 0) return null;
                var chosen = Chosen;
                var label = Lang.T("Скидки и акции");
                return chosen == null ? Unchosen("percent", label, Lang.T("Не выбрана"), ChooseDiscount)
                    : Pill("percent", chosen.Name, "−" + Format.Money(chosen.Amount), label, Lang.T("Убрать скидку"), ChooseDiscount, () => { choice = ""; birthday = false; Repriced(); });
            }

            /// <summary>A line of a list to choose from: a name, a few words under it and a sum on the right.</summary>
            static Tile Option(string name, string about, string amount, bool on, bool off, Action click)
            {
                return new Tile(Kit.Row(16, "*", Kit.Stack(2, Edu.Words(name, 17, 23.8, null, 500), about == null ? null : Edu.Words(about, 14, 19.6, off ? "Off" : on ? "WhiteMeta" : "Muted")).With(stack => stack.VerticalAlignment = VerticalAlignment.Center),
                    "Auto", amount == null ? null : Edu.Word(amount, 18, 25.2, off ? "Off" : on ? "White" : "Green", 500).Figures()), click, on ? Look.Accent : Look.Plain).Left().Named(name).Off(off).With(tile =>
                {
                    tile.MinHeight = 68;
                    tile.Padding = new Thickness(16, 8, 16, 8);
                });
            }

            /// <summary>The lines of the sum in a black block; the last word of a pair is its colour.</summary>
            static Border Totals(params FrameworkElement[] lines)
            {
                return new Border { Child = Kit.Stack(8, lines), Background = Skin.Of("Bg"), CornerRadius = new CornerRadius(6), Padding = new Thickness(16, 14, 16, 14) };
            }

            static Flex Sum(string name, string value, string ink = "Ink") { return Kit.Row(12, "*", Edu.Word(Lang.T(name), 16, 22.4, "Muted"), "Auto", Edu.Word(value, 16, 22.4, ink).Figures()).Baseline(); }
            static Flex Whole(decimal value) { return Kit.Row(12, "*", Edu.Word(Lang.T("Итого"), 16, 22.4, "Ink", 500), "Auto", Edu.Word(Format.Money(value), 28, 39.2, "Ink", 500).Figures()).Baseline(); }

            void ChooseDiscount()
            {
                var now = Chosen == null ? "" : Chosen.Id;
                var confirmed = Chosen != null && birthday;
                var dialog = new Dialog(till.shell, Lang.T("Скидки и акции")) { Width = Dialog.Extra, Lives = false };
                Func<Offer> chosen = () => offers.Offers.FirstOrDefault(offer => offer.Id == now && offer.Restricted == null);
                dialog.Body = () =>
                {
                    var offer = chosen();
                    var marked = offer == null ? "" : offer.Id;
                    Func<string, string, string, string, bool, Tile> option = (id, name, about, amount, off) => Option(name, about, amount, marked == id, off, () => { if (marked == id) return; now = id; confirmed = false; dialog.Draw(); });
                    var list = Dialog.TileList(new[] { option("", Lang.T("Без скидки"), null, null, false) }.Concat(offers.Offers.Select(known => option(known.Id, known.Name, known.Restricted != null ? Lang.T(known.Restricted)
                        : string.Join(" · ", new[] { known.Type == "percent" ? Lang.T("Скидка") + " " + Format.Number(known.Value) + "%" : Lang.T("Скидка"), known.Birthday ? Lang.T("Для именинников") : null }.Where(text => text != null)),
                        "−" + Format.Money(known.Amount), known.Restricted != null))));
                    var confirm = offer == null || !offer.Birthday ? null : new Tile(Kit.Row(12, "Auto", Edu.Tick(confirmed), "*", Edu.Words(Lang.T("Подтверждаю, что сегодня день рождения гостя"), 16, 22.4, null, 500)), () => { confirmed = !confirmed; dialog.Draw(); }).Left()
                        .Named(Lang.T("Подтверждаю, что сегодня день рождения гостя")).At(0, 10, 0, 0).With(tile => { tile.MinHeight = 60; tile.Padding = new Thickness(16, 0, 16, 0); if (confirmed) tile.Ring("Accent"); });
                    return Kit.Stack(0, Edu.Words(Lang.T("Доступные акции для заказа") + " " + Format.OrderNumber(order.OrderNumber), 15, 20.25, "Soft"), list.At(0, 12, 0, 0), confirm,
                        Totals(Sum("Сумма заказа", Format.Money(offers.BaseAmount)), Sum("Скидка", offer == null ? Format.Money(0) : "−" + Format.Money(offer.Amount), "Green"), Whole(offer == null ? offers.BaseAmount : offer.FinalAmount)).At(0, 14, 0, 0));
                };
                dialog.Footer = () => Dialog.Buttons("Отмена", dialog.Close, chosen() == null ? "Применить" : "Применить скидку", () =>
                {
                    dialog.Close();
                    choice = chosen() == null ? "" : now;
                    birthday = confirmed;
                    Repriced();
                }, Look.First, chosen() != null && chosen().Birthday && !confirmed);
                dialog.Open();
            }

            // ---- the guest of ordo + ----

            FrameworkElement ClientLine()
            {
                var label = Lang.T("Клиент ordo +");
                if (client == null) return Unchosen("person", label, Lang.T("Не выбран"), ChooseClient);
                string effect = null;
                if (quote != null && quote.Loyalty != null)
                {
                    var loyalty = quote.Loyalty;
                    effect = loyalty.Program == "discount" ? loyalty.Discount > 0 ? "−" + Format.Money(loyalty.Discount) : null
                        : string.Join(" · ", new[] { loyalty.Spent > 0 ? "−" + Format.Money(loyalty.Spent) : null, loyalty.Earned > 0 ? "+" + Format.Money(loyalty.Earned) : null }.Where(text => text != null));
                }
                return Kit.Stack(4, Pill("person", client.Name, effect, label, Lang.T("Убрать клиента"), ChooseClient, () => { client = null; Repriced(); }),
                    quoteProblem == null ? null : Kit.Row(0, "Auto", Edu.Words(Lang.T(quoteProblem) + " ", 14, 20, "EduDanger"), "Auto", Edu.WordButton(Lang.T("Повторить"), LoadQuote)).With(row => row.HorizontalAlignment = HorizontalAlignment.Center));
            }

            /// <summary>First the guest, then what the visit gives them: spend the bonuses that the check allows, or none.</summary>
            void ChooseClient()
            {
                var picked = client;
                LoyaltyClient[] found = null;
                PriceQuote all = null, none = null;
                string refusal = null, asked = "";
                int searches = 0, asks = 0;
                var finding = false;
                var dialog = new Dialog(till.shell, Lang.T("Клиент ordo +")) { Width = Dialog.Extra, Lives = false };
                TextBox field = null;
                Action<LoyaltyClient, bool> apply = (who, spending) => { dialog.Close(); client = who; spend = spending; Repriced(); };

                Action<LoyaltyClient> pick = async who =>
                {
                    var number = ++asks;
                    picked = who;
                    all = none = null;
                    refusal = null;
                    dialog.Draw();
                    try
                    {
                        var first = await AskQuote(who, true);
                        var second = first.Loyalty != null && first.Loyalty.Spent > 0 ? await AskQuote(who, false) : null;
                        if (number != asks) return;
                        all = first;
                        none = second;
                    }
                    catch (ServerException error) { if (number == asks) refusal = error.Message; }
                    if (dialog.IsOpen && number == asks) dialog.Draw();
                };

                Action<string> search = async text =>
                {
                    var number = ++searches;
                    refusal = null;
                    till.shell.Later(dialog.Draw);
                    await Task.Delay(250);
                    if (number != searches || !dialog.IsOpen) return;
                    asked = text.Trim();
                    if (asked.Length < 2) { found = null; dialog.Draw(); return; }
                    try
                    {
                        var answer = await till.server.Get<LoyaltyClient[]>("loyalty-till/clients?q=" + Uri.EscapeDataString(asked)) ?? new LoyaltyClient[0];
                        if (number != searches) return;
                        found = answer;
                    }
                    catch (ServerException error) { if (number != searches) return; refusal = error.Message; }
                    if (dialog.IsOpen && picked == null) dialog.Draw();
                };

                Action<string> identify = async code =>
                {
                    if (finding) return;
                    finding = true;
                    refusal = null;
                    dialog.Draw();
                    LoyaltyClient known = null;
                    try { known = await till.server.Post<LoyaltyClient>("loyalty-till/identify", new Body().With("code", code), true); }
                    catch (ServerException error) { refusal = error.Message; }
                    finding = false;
                    if (!dialog.IsOpen) return;
                    if (known != null) pick(known);
                    else dialog.Draw();
                };

                // A scanner types the card and presses Enter.
                Action submit = () =>
                {
                    if (finding || field.Text.Trim().Length < 2) return;
                    var code = new string(field.Text.Where(symbol => !char.IsWhiteSpace(symbol) && symbol != '-').ToArray());
                    var digits = code.Length > 0 && code.All(char.IsDigit);
                    if (digits && code.Length == 8) identify(code);
                    else if (found != null && found.Length == 1 && asked == field.Text.Trim()) pick(found[0]);
                    else if (digits && code.Length >= 4 && (found == null || found.Length == 0)) identify(code);
                };
                Edu.Flat = true;
                field = Edu.Input("", search, true);
                Edu.Flat = false;
                field.Padding = new Thickness(12, 0, 12, 0);
                var holder = Edu.Finder(field, Lang.T("Номер карты или имя")).With(grid => { grid.Height = 48; grid.VerticalAlignment = VerticalAlignment.Top; });
                dialog.Keys = key => { if (key != Key.Enter || picked != null) return false; submit(); return true; };

                dialog.Body = () =>
                {
                    if (picked == null)
                    {
                        var find = Edu.Btn("Найти", submit, Look.First, false, finding).Off(finding || field.Text.Trim().Length < 2).With(tile => tile.Padding = new Thickness(24, 0, 24, 0));
                        return Kit.Stack(12, Kit.Row(8, "*", Kit.Reuse(holder), "Auto", find), refusal == null ? null : Edu.Small(Lang.T(refusal), "EduDanger"),
                            found != null && found.Length > 0 ? (UIElement)Dialog.TileList(found.Select(known => Option(known.Name, known.Conditions, known.Program == "bonus" ? Format.Money(known.Balance) : null, false, false, () => pick(known))))
                                : Edu.Small(Lang.T(found != null ? "Никого не нашли. Если у гостя есть ordo +, введите номер под его QR-кодом." : "Попросите гостя открыть карту в ordo + и отсканируйте QR-код или введите номер под ним."), "EduMuted"));
                    }
                    var other = Edu.WordButton(Lang.T("Другой клиент"), () => { asks++; picked = null; refusal = null; dialog.Draw(); }, 17, 23.8, 8, 0).With(tile => tile.MinHeight = 44);
                    var card = new Border
                    {
                        Child = Kit.Row(12, "*", Kit.Stack(2, Edu.Words(picked.Name, 17, 23.8), Edu.Words(picked.Conditions + (picked.BirthdayToday ? " · " + Lang.T("Сегодня день рождения") : ""), 14, 19.6, "Muted")).With(stack => stack.VerticalAlignment = VerticalAlignment.Center), "Auto", other),
                        Background = Skin.Of("Bg"), CornerRadius = new CornerRadius(6), Padding = new Thickness(16, 14, 16, 14),
                    };
                    if (refusal != null) return Kit.Stack(0, card, Kit.Row(0, "Auto", Edu.Small(Lang.T(refusal) + " ", "EduDanger"), "Auto", Edu.WordButton(Lang.T("Повторить"), () => pick(picked))));
                    if (all == null) return Kit.Stack(0, card, new Border { MinHeight = 96, Child = Kit.Spinner() });
                    var loyalty = all.Loyalty ?? new LoyaltyEffect();
                    var choose = none != null;
                    return Kit.Stack(0, card, Totals(Sum("Сумма заказа", Format.Money(all.BaseAmount)),
                        all.PromotionAmount > 0 ? Sum("Акция", "−" + Format.Money(all.PromotionAmount), "Green") : null, loyalty.Discount > 0 ? Sum("Скидка клиента", "−" + Format.Money(loyalty.Discount), "Green") : null,
                        loyalty.Program == "bonus" ? Sum("Бонусов у клиента", Format.Money(Math.Max(0, loyalty.Balance))) : null,
                        choose ? Sum("Можно списать на этот чек", Format.Money(loyalty.Spent)) : Whole(all.FinalAmount),
                        !choose && loyalty.Program == "bonus" ? Sum("Начислим бонусов", "+" + Format.Money(loyalty.Earned)) : null).At(0, 14, 0, 0));
                };
                dialog.Footer = () =>
                {
                    if (picked == null || all == null || all.Loyalty == null) return null;
                    if (none == null) return Edu.Btn("Применить", () => apply(picked, true));
                    Func<string, decimal, bool, Look, Tile> answer = (label, total, spending, look) => Edu.Btn(label, () => apply(picked, spending), look).With(tile =>
                    {
                        tile.Content = Kit.Stack(2, Edu.Word(label, 16, 24, null, 500).Figures().Centered(), Edu.Word(Lang.T("К оплате") + " " + Format.Money(total), 13, 24, null).Figures().Centered().With(text => text.Opacity = .8));
                        tile.MinHeight = 64;
                        tile.Padding = new Thickness(8);
                    });
                    return Kit.Row(8, "*", answer(Lang.T("Не списывать"), none.FinalAmount, false, Look.Second), "*", answer(Lang.T("Списать") + " " + Format.Money(all.Loyalty.Spent), all.FinalAmount, true, Look.First));
                };
                dialog.Open();
                if (picked != null) pick(picked);
                else field.Focus();
            }
        }
    }
}
