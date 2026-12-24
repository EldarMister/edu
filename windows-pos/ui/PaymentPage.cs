using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using EduPos.Print;

namespace EduPos.Till
{
    sealed class Offer
    {
        public string Id { get; set; }
        public string Name { get; set; }
        /// <summary>percent or fixed.</summary>
        public string Type { get; set; }
        public decimal Value { get; set; }
        public bool Birthday { get; set; }
        public bool Automatic { get; set; }
        public decimal Amount { get; set; }
        public decimal FinalAmount { get; set; }
        /// <summary>Why this employee may not take payment with it, or null.</summary>
        public string Restricted { get; set; }
    }

    /// <summary>Promotions for the check; Loyalty — the cafe has ordo + connected.</summary>
    sealed class OfferList { public decimal BaseAmount { get; set; } public string Blocked { get; set; } public Offer[] Offers { get; set; } public bool? Loyalty { get; set; } }

    sealed class LoyaltyClient
    {
        public string Id { get; set; }
        public string Name { get; set; }
        public string CardNumber { get; set; }
        public string Group { get; set; }
        /// <summary>bonus or discount.</summary>
        public string Program { get; set; }
        public decimal Percent { get; set; }
        public decimal Balance { get; set; }
        public bool BirthdayToday { get; set; }
        public string Conditions { get { return Group + " · " + Lang.T(Program == "bonus" ? "Бонусы" : "Скидка") + " " + Format.Number(Percent) + "%"; } }
    }

    sealed class LoyaltyEffect { public string Program { get; set; } public decimal Percent { get; set; } public decimal Balance { get; set; } public decimal Discount { get; set; } public decimal Spent { get; set; } public decimal Earned { get; set; } }
    sealed class PriceQuote { public decimal BaseAmount { get; set; } public decimal FinalAmount { get; set; } public decimal PromotionAmount { get; set; } public LoyaltyEffect Loyalty { get; set; } }

    /// <summary>
    /// Taking the money: the keys on the left, what is paid and how on the right
    /// (frontend/src/features/waiter: FullScreenPayment, PaymentModal, CheckoutDiscount, CheckoutClient, SplitBillSheet).
    /// </summary>
    sealed partial class Terminal
    {
        static readonly string[][] Methods = { new[] { "cash", "Наличные" }, new[] { "card", "Карта" }, new[] { "qr", "QR-код" } };

        sealed class PaymentPage : IPage
        {
            readonly Terminal till;
            readonly string orderId;
            Order order;
            string split;

            OfferList offers;
            string offersFor, offersProblem, choice;
            bool birthday;
            LoyaltyClient client;
            bool spend = true;
            PriceQuote quote;
            string quoteProblem;
            int quotes;

            readonly Dictionary<string, string> draft = new Dictionary<string, string> { { "cash", "" }, { "card", "" }, { "qr", "" } };
            string active, problem, pricedAs;
            /// <summary>The first key replaces the sum put there by the till.</summary>
            bool replace = true, busy, paid;
            bool? print;

            public PaymentPage(Terminal till, Order order, string split)
            {
                this.till = till;
                this.order = order;
                this.split = split;
                orderId = order.Id;
                LoadOffers();
            }

            // ---- what the guest pays ----

            Offer Chosen { get { return offers == null ? null : offers.Offers.FirstOrDefault(offer => offer.Restricted == null && (choice == null ? offer.Automatic && !offer.Birthday : offer.Id == choice)); } }
            string Blocked { get { return offers == null ? null : offers.BaseAmount != order.FinalAmount ? "Сумма изменилась. Откройте заказ заново." : offers.Blocked; } }
            /// <summary>Without the list (no connection, an older server) the check is paid at its full price: payment never waits for it.</summary>
            bool PriceReady { get { return (offers != null || offersProblem != null) && Blocked == null && (Chosen == null || !Chosen.Birthday || birthday) && (client == null || (quote != null && quoteProblem == null)); } }
            decimal Total { get { return client != null && quote != null ? quote.FinalAmount : Chosen != null ? Chosen.FinalAmount : order.FinalAmount; } }
            bool Served { get { var items = order.Items.Where(item => !item.Inactive).ToList(); return items.Count > 0 && items.All(item => item.Status == "served"); } }

            string[] Enabled { get { return till.store.Cafe == null || till.store.Cafe.PaymentMethods == null ? new[] { "qr", "cash" } : till.store.Cafe.PaymentMethods; } }
            string QrImage { get { return till.store.Cafe == null || string.IsNullOrEmpty(till.store.Cafe.QrImageUrl) ? null : till.store.Cafe.QrImageUrl; } }

            decimal Entered(string method) { return Enabled.Contains(method) ? Money.Parse(draft[method]) : 0; }
            Money.Tender Tender { get { return Money.Totals(Total, Entered("cash"), Entered("card"), Entered("qr")); } }

            async void LoadOffers()
            {
                offersFor = order.UpdatedAt;
                offers = null;
                offersProblem = null;
                try
                {
                    var answer = await till.server.Get<OfferList>("payments/" + orderId + "/promotions") ?? new OfferList { BaseAmount = order.FinalAmount };
                    answer.Offers = answer.Offers ?? new Offer[0];
                    offers = answer;
                }
                catch (ServerException error) { offersProblem = error.Message; }
                if (client != null) LoadQuote();
                till.shell.Invalidate();
            }

            Body Selection(string clientId, bool all)
            {
                var chosen = Chosen;
                return new Body().With("promotionId", chosen == null ? null : chosen.Id).With("birthdayConfirmed", chosen != null && chosen.Birthday ? (object)birthday : null)
                    .With("clientId", clientId).With("bonuses", all ? null : (object)0);
            }

            Task<PriceQuote> AskQuote(LoyaltyClient of, bool all) { return till.server.Post<PriceQuote>("payments/" + orderId + "/quote", Selection(of.Id, all), true); }

            async void LoadQuote()
            {
                var number = ++quotes;
                quote = null;
                quoteProblem = null;
                if (client == null) return;
                try { var answer = await AskQuote(client, spend); if (number == quotes) quote = answer; }
                catch (ServerException error) { if (number == quotes) quoteProblem = error.Message; }
                till.shell.Invalidate();
            }

            void Repriced()
            {
                problem = null;
                if (client != null) LoadQuote();
                till.shell.Invalidate();
            }

            // ---- the sums ----

            void Activate(string method)
            {
                active = method;
                replace = true;
                if (Entered(method) == 0)
                {
                    var tender = Tender;
                    if (tender.Remaining > 0) draft[method] = Format.Plain(tender.Remaining);
                    // The only way of payment is changed for another until the cashier divides the sum.
                    else if (Methods.Count(known => Entered(known[0]) > 0) == 1 && !tender.Over)
                    {
                        foreach (var known in Methods) draft[known[0]] = "";
                        draft[method] = Format.Plain(Total);
                    }
                }
                till.shell.Invalidate();
            }

            void Put(string method, string value)
            {
                var next = Money.Normalize(value);
                if (next == null) return;
                draft[method] = next;
                replace = false;
                till.shell.Invalidate();
            }

            void PressDigit(string key)
            {
                if (active == null || busy) return;
                var value = draft[active];
                if (key == "clear") Put(active, "");
                else if (key == null) Put(active, value.Length > 0 ? value.Substring(0, value.Length - 1) : "");
                else Put(active, (replace || (value == "0" && key != ".") ? "" : value) + key);
            }

            void Exact()
            {
                if (active == null) return;
                Put(active, Format.Plain(Math.Max(0, Total - Methods.Where(known => known[0] != active).Sum(known => Entered(known[0])))));
                replace = true;
            }

            public bool Press(Key key)
            {
                if (busy) return false;
                if (key == Key.Escape) { till.ClosePage(); return true; }
                if (key == Key.Enter) { if (CanConfirm) Confirm(); return true; }
                if (key >= Key.D0 && key <= Key.D9) PressDigit(((int)key - (int)Key.D0).ToString());
                else if (key >= Key.NumPad0 && key <= Key.NumPad9) PressDigit(((int)key - (int)Key.NumPad0).ToString());
                else if (key == Key.Back) PressDigit(null);
                else if (key == Key.OemComma || key == Key.OemPeriod || key == Key.Decimal) PressDigit(".");
                else return false;
                return true;
            }

            // ---- the screen ----

            bool QrMissing { get { return QrImage == null && (Entered("qr") > 0 || (Total == 0 && active == "qr")); } }

            bool CanConfirm
            {
                get
                {
                    var tender = Tender;
                    return PriceReady && active != null && Enabled.Contains(active) && Served && !busy && !paid && tender.Remaining == 0 && !tender.Over && !QrMissing;
                }
            }

            List<string> SplitModes()
            {
                var modes = new List<string>();
                if (Served && Total * 100 >= 2 && Enabled.Any(method => method != "qr" || QrImage != null)) { modes.Add("amount"); modes.Add("equal"); }
                if (Served && Money.CanSplitItems(order)) modes.Add("items");
                return modes;
            }

            public FrameworkElement Build()
            {
                var now = till.store.Find(orderId);
                if (now != null && !paid && !busy)
                {
                    order = now;
                    if (offersFor != order.UpdatedAt) LoadOffers();
                }
                // The sums already put in were for another price.
                var priced = (Chosen == null ? "" : Chosen.Id) + ":" + (client == null ? "" : client.Id) + ":" + Total;
                if (pricedAs != priced)
                {
                    if (pricedAs != null) foreach (var known in Methods) draft[known[0]] = "";
                    pricedAs = priced;
                    if (active != null && PriceReady) Activate(active);
                }
                if (split != null && PriceReady)
                {
                    var mode = split;
                    split = null;
                    if (SplitModes().Contains(mode)) till.shell.Later(() => ShowParts(mode));
                }

                var info = Kit.Box(Kit.Stack(2, Kit.Text(Lang.T("Оплата заказа") + " · " + Format.OrderNumber(order.OrderNumber), 15).With(Kit.Medium),
                    Kit.Text(Format.Place(order) + (order.Waiter == null ? "" : "    " + order.Waiter.Name), 14, "Muted")).With(stack => stack.VerticalAlignment = VerticalAlignment.Center));
                return Kit.Column(Skin.Gap, "Auto", Kit.Row(Skin.Gap, 116, new Tile(Lang.T("Назад"), till.ClosePage).Off(busy), "*", info), "*", Kit.Row(Skin.Gap, "9*", Pad(), "11*", Sums()));
            }

            FrameworkElement Pad()
            {
                Func<object, Action, Look, Tile> key = (content, click, look) => new Tile(content, click, look).Size(30).With(tile => { tile.MinHeight = 44; tile.ClickMode = ClickMode.Press; });
                Func<string, Tile> digit = symbol => key(symbol, () => PressDigit(symbol), Look.Plain).Off(busy || active == null);
                var rows = new List<object>();
                if (Enabled.Contains("cash"))
                {
                    var tender = Tender;
                    var due = tender.Cash + tender.Remaining;
                    var quick = Money.QuickCash(due > 0 ? due : Total);
                    if (quick.Length > 0)
                    {
                        rows.Add("*");
                        rows.Add(Kit.Row(Skin.Gap, quick.SelectMany(sum => new object[] { "*", key(Format.Money(sum), () => { active = "cash"; Put("cash", Format.Plain(sum)); replace = true; }, Look.Dark).Size(22).Off(busy || due <= 0 || (active != null && active != "cash")) }).ToArray()));
                    }
                }
                foreach (var row in new[] { "789", "456", "123" }) { rows.Add("*"); rows.Add(Kit.Row(Skin.Gap, row.SelectMany(symbol => new object[] { "*", digit(symbol.ToString()) }).ToArray())); }
                rows.Add("*");
                rows.Add(Kit.Row(Skin.Gap, "*", digit("."), "*", digit("0"), "*", key(Kit.Icon("back", 28), () => PressDigit(null), Look.Plain).Named(Lang.T("Стереть цифру")).Off(busy || active == null)));
                rows.Add("*");
                rows.Add(Kit.Row(Skin.Gap, "2*", key(Lang.T("Точная сумма"), Exact, Look.Plain).Size(19).Off(busy || active == null), "*", key("C", () => PressDigit("clear"), Look.Plain).Named(Lang.T("Очистить")).Off(busy || active == null)));
                return Kit.Column(Skin.Gap, rows.ToArray());
            }

            FrameworkElement Sums()
            {
                var tender = Tender;
                var enabled = Methods.Where(known => Enabled.Contains(known[0])).ToList();
                var rows = enabled.Select(known =>
                {
                    var method = known[0];
                    var on = active == method;
                    var change = method == "cash" && !tender.Over && tender.Change > 0 ? Kit.Text(Lang.T("Сдача") + " " + Format.Money(tender.Change), 15, on ? "WhiteSoft" : "Green") : null;
                    return (UIElement)new Tile(Kit.Row(12, "*", Kit.Stack(2, Kit.Text(Lang.T(known[1]), 19), change).With(stack => stack.VerticalAlignment = VerticalAlignment.Center),
                        "Auto", Kit.Text(draft[method] == "" ? "0" : draft[method].Replace('.', ','), 28, draft[method] == "" ? on ? "WhiteMeta" : "Muted" : null, true).RightSide(), "Auto", Kit.Text("с", 15, on ? "WhiteMeta" : "Muted")),
                        () => Activate(method), on ? Look.Accent : Look.Plain).Left().Named(Lang.T(known[1])).Off(busy).With(tile => { tile.MinHeight = 68; tile.Padding = new Thickness(18, 6, 18, 6); });
                }).ToList();

                var prints = till.Rights.Prints;
                var ticked = Prints;
                var showQr = QrImage != null && (active == "qr" || Entered("qr") > 0);
                var above = Kit.Stack(12,
                    Kit.Row(12, "*", Kit.Text(Lang.T("К оплате"), 20, "Soft"), "Auto", Kit.Text(Format.Money(Total), 42, null, true)),
                    DiscountRow(), Blocked != null ? null : ClientRow(),
                    Served ? null : Kit.Notice(Lang.T("Нельзя принять оплату: есть неподанные блюда.")),
                    enabled.Count == 0 ? (UIElement)Kit.Notice(Lang.T("Нет доступных способов оплаты")) : Kit.Stack(8, rows),
                    QrImage == null && (active == "qr" || Entered("qr") > 0) ? Kit.Notice(Lang.T("QR-код не загружен. Добавьте его в настройках или выберите другой способ оплаты.")) : null,
                    tender.Over ? (UIElement)Kit.Text(Lang.T("Сумма превышает итог заказа"), 16, "Error") : Kit.Pair(Lang.T("Осталось к оплате"), Format.Money(tender.Remaining), 17),
                    !prints && !showQr ? null : Kit.Row(12, "*", !prints ? Kit.Box(null, "Panel") : (FrameworkElement)Tick(Lang.T("Напечатать товарный чек"), ticked, () => { print = !ticked; till.shell.Invalidate(); }).Off(busy),
                        "Auto", showQr ? Kit.Link(Lang.T("Показать QR-код для оплаты"), ShowQr) : null),
                    problem == null ? null : Kit.Wrap(Lang.T(problem), 16, "Error"));
                var accept = busy ? new Tile(Kit.Spinner(24, "White"), null, Look.Green).Named(Lang.T("Принять оплату")) : new Tile(Lang.T("Принять оплату"), Confirm, Look.Green);
                var modes = SplitModes();
                var below = Kit.Row(Skin.Gap, "*", new Tile(Lang.T("Разделить"), () => till.ChooseSplit(order, modes, mode => { if (mode == "items") till.SplitItems(order); else ShowParts(mode); })).Size(18).Off(busy || !PriceReady || modes.Count == 0).With(tile => tile.MinHeight = 68),
                    "1.6*", accept.Size(20).Off(!CanConfirm).With(tile => tile.MinHeight = 68));
                return Kit.Column(Skin.Gap, "*", Kit.Box(Kit.Scroll(above.At(0, 12, 0, 12)), "Panel", 18), "Auto", below);
            }

            bool Prints { get { return till.Rights.Prints && (print ?? (till.store.Cafe == null ? null : till.store.Cafe.ReceiptAutoPrint) ?? true); } }

            // ---- «Скидки и акции» ----

            /// <summary>What is chosen, with a cross that takes it off; or a row that opens the choice.</summary>
            FrameworkElement ChoiceRow(string label, string chosen, string effect, Action open, Action drop)
            {
                if (chosen == null) return new Tile(Kit.Row(12, "*", Kit.Text(label, 16), "Auto", Kit.Text(Lang.T("Не выбрано"), 15, "Muted"), "Auto", Kit.Icon("right", 16, "Muted")), open).Left().Named(label).Off(busy);
                return Kit.Joined("*", new Tile(Kit.Row(12, "*", Kit.Text(chosen, 16), "Auto", effect == null ? null : Kit.Text(effect, 16, "Green", true)), open).Left().Named(label + ": " + chosen).Off(busy),
                    56, new Tile(Kit.Icon("close", 18), drop).Named(Lang.T("Убрать") + ": " + label).Off(busy).With(tile => tile.Padding = new Thickness(0)));
            }

            FrameworkElement DiscountRow()
            {
                if (offersProblem != null) return Kit.Row(8, "*", Kit.Wrap(Lang.T("Скидки не загрузились") + ": " + Lang.T(offersProblem), 14, "Muted"), "Auto", Kit.Link(Lang.T("Повторить"), LoadOffers));
                if (offers == null) return Kit.Text(Lang.T("Проверяем скидки…"), 15, "Muted").At(0, 14, 0, 14);
                if (Blocked != null) return Kit.Notice(Lang.T(Blocked));
                if (offers.Offers.Length == 0) return null;
                var chosen = Chosen;
                return ChoiceRow(Lang.T("Скидки и акции"), chosen == null ? null : chosen.Name, chosen == null ? null : "−" + Format.Money(chosen.Amount), ChooseDiscount, () => { choice = ""; birthday = false; Repriced(); });
            }

            void ChooseDiscount()
            {
                var now = Chosen == null ? "" : Chosen.Id;
                var confirmed = Chosen != null && birthday;
                var dialog = new Dialog(till.shell, Lang.T("Скидки и акции")) { Width = 600, Lives = false };
                Func<Offer> chosen = () => offers.Offers.FirstOrDefault(offer => offer.Id == now && offer.Restricted == null);
                dialog.Body = () =>
                {
                    var offer = chosen();
                    Func<string, string, string, string, bool, Tile> option = (id, name, about, amount, off) => new Tile(Kit.Row(12, "*", Kit.Stack(2, Kit.Text(name, 16).Lines(2), about == null ? null : Kit.Text(about, 14, now == id ? "WhiteMeta" : "Muted").Lines(2)),
                        "Auto", amount == null ? null : Kit.Text(amount, 16, null, true)), () => { if (now == id) return; now = id; confirmed = false; dialog.Draw(); }, now == id ? Look.Accent : Look.Dialog).Left().Named(name).Off(off).With(tile => tile.Padding = new Thickness(14, 8, 14, 8));
                    return Kit.Stack(14, Kit.Text(Lang.T("Доступные акции для заказа") + " " + Format.OrderNumber(order.OrderNumber), 15, "Muted"),
                        Dialog.TileList(new[] { option("", Lang.T("Без скидки"), null, null, false) }.Concat(offers.Offers.Select(known => option(known.Id, known.Name, known.Restricted != null ? Lang.T(known.Restricted)
                            : string.Join(" · ", new[] { known.Type == "percent" ? Lang.T("Скидка") + " " + Format.Number(known.Value) + "%" : Lang.T("Скидка"), known.Birthday ? Lang.T("Для именинников") : null }.Where(text => text != null)), "−" + Format.Money(known.Amount), known.Restricted != null)))),
                        offer == null || !offer.Birthday ? null : Tick(Lang.T("Подтверждаю, что сегодня день рождения гостя"), confirmed, () => { confirmed = !confirmed; dialog.Draw(); }, Look.Dialog),
                        Kit.Stack(6, Kit.Pair(Lang.T("Сумма заказа"), Format.Money(offers.BaseAmount)), Kit.Pair(Lang.T("Скидка"), offer == null ? Format.Money(0) : "−" + Format.Money(offer.Amount)),
                            Kit.Pair(Lang.T("Итого"), Format.Money(offer == null ? offers.BaseAmount : offer.FinalAmount), 20, null, true)));
                };
                dialog.Footer = () => Dialog.Buttons("Отмена", dialog.Close, chosen() == null ? "Применить" : "Применить скидку", () =>
                {
                    dialog.Close();
                    choice = chosen() == null ? "" : now;
                    birthday = confirmed;
                    Repriced();
                }, Look.Accent, chosen() != null && chosen().Birthday && !confirmed);
                dialog.Open();
            }

            // ---- the guest of ordo + ----

            FrameworkElement ClientRow()
            {
                if (offers == null || offers.Loyalty != true) return null;
                string effect = null;
                if (client != null && quote != null && quote.Loyalty != null)
                {
                    var loyalty = quote.Loyalty;
                    effect = string.Join(" · ", loyalty.Program == "discount" ? new[] { loyalty.Discount > 0 ? "−" + Format.Money(loyalty.Discount) : null }.Where(text => text != null)
                        : new[] { loyalty.Spent > 0 ? "−" + Format.Money(loyalty.Spent) : null, loyalty.Earned > 0 ? "+" + Format.Money(loyalty.Earned) : null }.Where(text => text != null));
                }
                var row = ChoiceRow(Lang.T("Клиент ordo +"), client == null ? null : client.Name, effect, ChooseClient, () => { client = null; Repriced(); });
                return quoteProblem == null ? row : Kit.Stack(4, row, Kit.Row(8, "*", Kit.Wrap(Lang.T(quoteProblem), 14, "Error"), "Auto", Kit.Link(Lang.T("Повторить"), LoadQuote)));
            }

            /// <summary>First the guest, then what the visit gives them: spend the bonuses that the check allows, or none.</summary>
            void ChooseClient()
            {
                var picked = client;
                LoyaltyClient[] found = null;
                PriceQuote all = null, none = null;
                string refusal = null;
                int searches = 0, asks = 0;
                var finding = false;
                var dialog = new Dialog(till.shell, Lang.T("Клиент ordo +")) { Width = 600, Lives = false };
                TextBox field = null;
                Action<LoyaltyClient, bool> apply = (who, all_) => { dialog.Close(); client = who; spend = all_; Repriced(); };

                Action<LoyaltyClient> pick = null;
                pick = async who =>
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
                    await Task.Delay(250);
                    if (number != searches || !dialog.IsOpen) return;
                    var query = text.Trim();
                    if (query.Length < 2) { found = null; dialog.Draw(); return; }
                    try
                    {
                        var answer = await till.server.Get<LoyaltyClient[]>("loyalty-till/clients?q=" + Uri.EscapeDataString(query)) ?? new LoyaltyClient[0];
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
                    searches++;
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
                    var code = new string(field.Text.Where(symbol => !char.IsWhiteSpace(symbol) && symbol != '-').ToArray());
                    var digits = code.Length > 0 && code.All(char.IsDigit);
                    if (digits && code.Length == 8) identify(code);
                    else if (found != null && found.Length == 1) pick(found[0]);
                    else if (digits && code.Length >= 4 && (found == null || found.Length == 0)) identify(code);
                };
                field = Kit.Input("", search);
                var holder = Kit.Hinted(field, Lang.T("Номер карты или имя"));
                dialog.Keys = key => { if (key != Key.Enter) return false; if (picked == null) submit(); return true; };

                dialog.Body = () =>
                {
                    if (picked == null)
                    {
                        return Kit.Stack(14, Kit.Row(Skin.Gap, "*", Kit.Reuse(holder), 130, (finding ? new Tile(Kit.Spinner(22, "White"), null, Look.Accent) : new Tile(Lang.T("Найти"), submit, Look.Accent)).Off(finding || field.Text.Trim().Length < 2)),
                            refusal == null ? null : Kit.Wrap(Lang.T(refusal), 15, "Error"),
                            found != null && found.Length > 0 ? (UIElement)Dialog.TileList(found.Select(known => new Tile(Kit.Row(12, "*", Kit.Stack(2, Kit.Text(known.Name, 16).Lines(2), Kit.Text(known.Conditions, 14, "Muted")),
                                    "Auto", known.Program == "bonus" ? Kit.Text(Format.Money(known.Balance), 16, null, true) : null), () => pick(known), Look.Dialog).Left().Named(known.Name).With(tile => tile.Padding = new Thickness(14, 8, 14, 8))))
                                : Kit.Wrap(Lang.T(found != null ? "Никого не нашли. Если у гостя есть ordo +, введите номер под его QR-кодом." : "Попросите гостя открыть карту в ordo + и отсканируйте QR-код или введите номер под ним."), 15, "Muted"));
                    }
                    var card = Kit.Box(Kit.Row(12, "*", Kit.Stack(2, Kit.Text(picked.Name, 17, null, true), Kit.Text(picked.Conditions + (picked.BirthdayToday ? " · " + Lang.T("Сегодня день рождения") : ""), 14, "Muted")),
                        "Auto", Kit.Link(Lang.T("Другой клиент"), () => { asks++; picked = null; refusal = null; dialog.Draw(); })), "DialogTile", 14).With(box => { box.MinHeight = 64; });
                    if (refusal != null) return Kit.Stack(14, card, Kit.Row(8, "*", Kit.Wrap(Lang.T(refusal), 15, "Error"), "Auto", Kit.Link(Lang.T("Повторить"), () => pick(picked))));
                    if (all == null) return Kit.Stack(14, card, Kit.Spinner(30).At(20));
                    var loyalty = all.Loyalty ?? new LoyaltyEffect();
                    var choose = none != null;
                    return Kit.Stack(14, card, Kit.Stack(7, Kit.Pair(Lang.T("Сумма заказа"), Format.Money(all.BaseAmount)),
                        all.PromotionAmount > 0 ? Kit.Pair(Lang.T("Акция"), "−" + Format.Money(all.PromotionAmount)) : null, loyalty.Discount > 0 ? Kit.Pair(Lang.T("Скидка клиента"), "−" + Format.Money(loyalty.Discount)) : null,
                        loyalty.Program == "bonus" ? Kit.Pair(Lang.T("Бонусов у клиента"), Format.Money(Math.Max(0, loyalty.Balance))) : null,
                        choose ? Kit.Pair(Lang.T("Можно списать на этот чек"), Format.Money(loyalty.Spent)) : Kit.Pair(Lang.T("Итого"), Format.Money(all.FinalAmount), 20, null, true),
                        !choose && loyalty.Program == "bonus" ? Kit.Pair(Lang.T("Начислим бонусов"), "+" + Format.Money(loyalty.Earned)) : null));
                };
                dialog.Footer = () =>
                {
                    if (picked == null || all == null) return null;
                    if (none == null) return new Tile(Lang.T("Применить"), () => apply(picked, true), Look.Accent).Size(16);
                    Func<string, decimal, bool, Look, Tile> answer = (label, total, all_, look) => new Tile(Kit.Stack(2, Kit.Text(label, 16).Centered(), Kit.Text(Lang.T("К оплате") + " " + Format.Money(total), 14).Centered().With(text => text.Opacity = .8)), () => apply(picked, all_), look)
                        .Named(label).With(tile => tile.MinHeight = 64);
                    return Kit.Row(Skin.Gap, "*", answer(Lang.T("Не списывать"), none.FinalAmount, false, Look.Dialog), "*", answer(Lang.T("Списать") + " " + Format.Money(all.Loyalty.Spent), all.FinalAmount, true, Look.Accent));
                };
                dialog.Open();
                if (picked != null) pick(picked);
                else field.Focus();
            }

            // ---- the money ----

            async void Confirm()
            {
                if (!CanConfirm) return;
                var tender = Tender;
                var used = Methods.Select(known => known[0]).Where(method => (method == "cash" ? tender.Cash : method == "card" ? tender.Card : tender.Qr) > 0).ToList();
                var body = used.Count > 1 ? new Body().With("method", "mixed").With("cashAmount", tender.Cash).With("qrAmount", tender.Qr).With("cardAmount", tender.Card) : new Body().With("method", used.Count == 1 ? used[0] : active);
                problem = await Take(body);
                till.shell.Invalidate();
            }

            /// <summary>
            /// Sent once: a payment is never repeated by itself. When the answer was lost, the order says whether it is paid.
            /// </summary>
            /// <returns>Why the money was not taken; null — it was, and the receipt has opened.</returns>
            async Task<string> Take(Body body)
            {
                if (busy || paid || !PriceReady) return "Оплата уже проводится";
                busy = true;
                problem = null;
                till.shell.Invalidate();
                decimal total = Total, change = body.ContainsKey("splitPayments") ? 0 : Tender.Change;
                string refusal = null;
                try
                {
                    var chosen = Chosen;
                    body.With("orderId", orderId).With("expectedAmount", total).With("promotionId", chosen == null ? null : chosen.Id).With("birthdayConfirmed", chosen != null && chosen.Birthday ? (object)birthday : null);
                    if (client != null) body.With("clientId", client.Id).With("bonuses", quote.Loyalty == null ? 0 : quote.Loyalty.Spent);
                    try { await till.server.Post("payments", body); }
                    catch (ServerException error)
                    {
                        if (error.Status != 0 || !await PaidAlready()) throw;
                    }
                    paid = true;
                }
                catch (ServerException error) { refusal = error.Message; }
                catch (Exception error) { Log.Error("payment", error); refusal = "Произошла ошибка. Попробуйте ещё раз."; }
                busy = false;
                if (refusal != null)
                {
                    // The balance may have changed at another till: the conditions are worked out again.
                    if (client != null) LoadQuote();
                    return refusal;
                }
                Sounds.Play("payment");
                till.store.Remove(orderId);
                till.store.Refresh(Part.Tables | Part.Cash);
                Done(total, change);
                return null;
            }

            async Task<bool> PaidAlready()
            {
                try { var now = await till.server.Get<Order>("orders/" + orderId); return now != null && now.Status == "paid"; }
                catch (ServerException) { return false; }
            }

            /// <summary>«Оплата принята»: the receipt on the screen while the paper one comes out.</summary>
            void Done(decimal total, decimal change)
            {
                Receipt receipt = null;
                var retry = false;
                var dialog = new Dialog(till.shell, Lang.T("Оплата принята")) { Width = 460, Lives = false, Closed = () => till.Paid(order) };
                dialog.Body = () => receipt != null ? Kit.Stack(14, change > 0 ? Kit.Row(12, "*", Kit.Text(Lang.T("Сдача"), 20, "Soft"), "Auto", Kit.Text(Format.Money(change), 30, "Green", true)) : null, Receipts.Picture(receipt)) : Kit.Stack(12, Kit.Icon("check", 64, "Green"), Kit.Text(Format.Money(total), 30, null, true).Centered(),
                    dialog.Busy ? Kit.Spinner(26) : (UIElement)Kit.Wrap(Lang.T("Не удалось загрузить чек. Оплата уже сохранена."), 15, "Soft").Centered()).At(0, 14, 0, 14);
                // The paper comes out by itself: the cashier need not wait for it to go on.
                Action paper = async () =>
                {
                    try { await till.app.Receipts.Print(orderId, false, true); }
                    catch (ServerException error)
                    {
                        retry = true;
                        if (dialog.IsOpen) { dialog.Error = error.Message; dialog.Draw(); }
                        else till.shell.Say(Lang.T("Чек") + " " + Format.OrderNumber(order.OrderNumber) + ": " + Lang.T(error.Message), Note.Error, 10);
                    }
                };
                Action load = () => dialog.Run(async () => receipt = await till.app.Receipts.Read(orderId));
                dialog.Footer = () =>
                {
                    var close = new Tile(Lang.T("Готово"), dialog.Close, Look.Dialog).Size(16);
                    if (receipt == null) return Kit.Row(Skin.Gap, "*", close, "*", new Tile(Lang.T("Загрузить чек повторно"), load, Look.Accent).Size(16));
                    if (!till.Rights.Prints && !till.Rights.AsksToPrint) return close;
                    return Kit.Row(Skin.Gap, "*", close, "*", new Tile(Lang.T(retry ? "Напечатать товарный чек" : "Печать чека"), () => dialog.Run(async () =>
                    {
                        if (till.Rights.Prints) await till.app.Receipts.Print(orderId, false, retry);
                        else await till.app.Receipts.Ask(orderId, false, receipt);
                        till.shell.Later(dialog.Close);
                    }), Look.Accent).Size(16));
                };
                dialog.Open();
                load();
                if (Prints) paper();
            }

            void ShowQr()
            {
                var amount = Entered("qr") > 0 ? Entered("qr") : Total;
                ImageSource picture = null;
                var dialog = new Dialog(till.shell, Lang.T("QR-код для оплаты")) { Width = 460, Lives = false };
                dialog.Body = () => Kit.Stack(14, Kit.Text(Format.Money(amount), 32, null, true).Centered(), picture == null ? (UIElement)Kit.Spinner(34).At(30)
                    : new Border { Background = Brushes.White, CornerRadius = new CornerRadius(8), Padding = new Thickness(14), HorizontalAlignment = HorizontalAlignment.Center, Child = new Image { Source = picture, Width = 330, Height = 330, Stretch = Stretch.Uniform } });
                dialog.Footer = () => new Tile(Lang.T("Закрыть"), dialog.Close, Look.Dialog).Size(16);
                dialog.Open();
                dialog.Run(async () => picture = await Picture(till.server.Address, QrImage));
            }

            static async Task<ImageSource> Picture(Uri server, string address)
            {
                byte[] bytes;
                try
                {
                    if (address.StartsWith("data:", StringComparison.Ordinal)) bytes = Convert.FromBase64String(address.Substring(address.IndexOf(',') + 1));
                    else using (var http = new HttpClient { Timeout = TimeSpan.FromSeconds(20) }) bytes = await http.GetByteArrayAsync(address.StartsWith("http", StringComparison.Ordinal) ? new Uri(address) : new Uri(server, "/api" + (address.StartsWith("/", StringComparison.Ordinal) ? "" : "/") + address));
                    return await Task.Run(() =>
                    {
                        var image = new BitmapImage();
                        image.BeginInit();
                        image.CacheOption = BitmapCacheOption.OnLoad;
                        image.StreamSource = new MemoryStream(bytes);
                        image.EndInit();
                        image.Freeze();
                        return image;
                    });
                }
                catch (Exception error)
                {
                    Log.Error("qr", error);
                    throw new ServerException(0, "Не удалось загрузить QR-код");
                }
            }

            // ---- one check paid in parts ----

            sealed class Share
            {
                public string Method;
                public readonly Dictionary<string, string> Tenders = new Dictionary<string, string> { { "cash", "" }, { "card", "" }, { "qr", "" } };
                public bool Paid;
            }

            /// <param name="mode">amount — the sums are written in, equal — the check is divided evenly.</param>
            void ShowParts(string mode)
            {
                var total = Total;
                var tenders = Methods.Where(known => Enabled.Contains(known[0]) && (known[0] != "qr" || QrImage != null)).ToList();
                if (tenders.Count == 0) return;
                var options = tenders.Concat(tenders.Count > 1 ? new[] { new[] { "mixed", "Смешанная" } } : new string[0][]).ToList();
                var usual = tenders[0][0];
                var most = Money.MaxShares(total);
                List<Share> parts = null;
                string[] sums = null;
                Action<int> divide = count => { parts = Enumerable.Range(0, count).Select(index => new Share { Method = usual }).ToList(); sums = Money.Shares(total, count).Select(Format.Plain).ToArray(); };
                divide(2);
                var dialog = new Dialog(till.shell, Lang.T("Разделение счёта")) { Width = 760, Lives = false };
                Func<int, decimal> amount = index => Money.Parse(sums[index]);
                Func<bool> valid = () => Money.ValidShares(total, sums.Select(Money.Parse).ToList());
                Func<Share, IEnumerable<Body>> pieces = part => tenders.Where(known => Money.Parse(part.Tenders[known[0]]) > 0).Select(known => new Body().With("method", known[0]).With("amount", Money.Parse(part.Tenders[known[0]])));
                Func<int, bool> payable = index => !parts[index].Paid && valid() && amount(index) > 0
                    && (parts[index].Method != "mixed" || (pieces(parts[index]).Count() >= 2 && tenders.Sum(known => Money.Parse(parts[index].Tenders[known[0]])) == amount(index)));

                Action<int> pay = index =>
                {
                    parts[index].Paid = true;
                    if (parts.Any(part => !part.Paid)) { dialog.Draw(); return; }
                    var list = new List<Body>();
                    for (var at = 0; at < parts.Count; at++)
                    {
                        if (parts[at].Method == "mixed") list.AddRange(pieces(parts[at]));
                        else list.Add(new Body().With("method", parts[at].Method).With("amount", amount(at)));
                    }
                    var same = list.All(piece => Equals(piece["method"], list[0]["method"]));
                    if (Total != total) { dialog.Close(); return; }
                    dialog.Run(async () =>
                    {
                        var refusal = await Take(new Body().With("method", same ? list[0]["method"] : "mixed").With("splitPayments", list));
                        // Refused: the last mark is taken off, the rest stay as the guests have paid.
                        if (refusal != null) { parts[index].Paid = false; throw new ServerException(400, refusal); }
                        till.shell.Later(dialog.Close);
                    });
                };

                dialog.Top = () => Kit.Row(12, "*", Kit.Stack(2, Kit.Text(Lang.T("Заказ закроется после оплаты всех частей."), 14, "Muted"), Kit.Text(Format.Money(total), 24, null, true)),
                    200, Counter(Lang.T(mode == "equal" ? "Количество гостей" : "Количество платежей"), parts.Count, 2, parts.Count >= most || parts.Any(part => part.Paid), by => { divide(parts.Count + by); dialog.Draw(); }).With(row => { if (parts.Any(part => part.Paid)) row.IsEnabled = false; }));
                dialog.Body = () => Kit.Stack(10, parts.Select((part, index) =>
                {
                    var name = Lang.T(mode == "equal" ? "Гость" : "Платёж") + " " + (index + 1);
                    if (part.Paid)
                    {
                        return (UIElement)Kit.Box(Kit.Row(12, "Auto", Kit.Icon("check", 22, "Green"), "*", Kit.Text(name + " · " + Lang.T("Оплачен") + " · " + Lang.T(options.First(known => known[0] == part.Method)[1]), 16),
                            "Auto", Kit.Text(Format.Money(amount(index)), 17, null, true), "Auto", Kit.Link(Lang.T("Снять отметку"), () => { part.Paid = false; dialog.Error = null; dialog.Draw(); })), "DialogTile", 14).With(box => box.MinHeight = 60);
                    }
                    var sum = mode == "equal" ? (FrameworkElement)Kit.Text(Format.Money(amount(index)), 18, null, true) : new Tile(Kit.Side(8, Kit.Text(Format.Money(amount(index)), 18, null, true), Kit.Icon("pencil", 16, "Muted")), () =>
                        till.AskAmount(name, sums[index], value => { sums = Money.AdjustShare(sums, index, value, parts.Select(known => known.Paid).ToArray(), total); dialog.Draw(); }), Look.Plain).Named(Lang.T("Сумма платежа"));
                    var ways = Kit.Joined(options.SelectMany(known => new object[] { "*", new Tile(Lang.T(known[1]), () => { part.Method = known[0]; dialog.Draw(); }, part.Method == known[0] ? Look.Accent : Look.Dark) }).ToArray());
                    var mixed = part.Method != "mixed" ? null : Kit.Row(8, tenders.SelectMany(known => new object[] { "*", new Tile(Kit.Row(8, "*", Kit.Text(Lang.T(known[1]), 14, "Muted"), "Auto", Kit.Text(Format.Money(Money.Parse(part.Tenders[known[0]])), 16, null, true)), () =>
                        till.AskAmount(name + " · " + Lang.T(known[1]), part.Tenders[known[0]], value =>
                        {
                            part.Tenders[known[0]] = value;
                            // Of two ways the other one takes the rest.
                            var other = tenders.Count == 2 ? tenders.First(way => way[0] != known[0])[0] : null;
                            if (other != null) part.Tenders[other] = Format.Plain(Math.Max(0, amount(index) - Money.Parse(value)));
                            dialog.Draw();
                        }), Look.Plain).Left().Named(Lang.T(known[1])) }).ToArray());
                    return Kit.Box(Kit.Stack(10, Kit.Row(12, "*", Kit.Text(name, 17), "Auto", sum), ways, mixed,
                        new Tile(Lang.T("Оплатить") + " · " + Format.Money(amount(index)), () => pay(index), Look.Green).Off(!payable(index))), "DialogTile", 14).With(box => box.Padding = new Thickness(14, 12, 14, 14));
                }).Concat(new UIElement[] { valid() ? null : Kit.Wrap(Lang.T("Укажите положительные суммы всех платежей. Вместе они должны составлять сумму заказа."), 15, "Error") }));
                dialog.Footer = () => Kit.Pair(Lang.T("Осталось к оплате"), Format.Money(Math.Max(0, total - parts.Select((part, index) => part.Paid ? amount(index) : 0).Sum())), 19, null, true);
                dialog.Open();
            }
        }

        // ---- what the payment and the cash shifts share ----

        /// <summary>A line with a square to tick.</summary>
        static Tile Tick(string text, bool on, Action click, Look look = Look.Clear)
        {
            var square = new Border { Width = 26, Height = 26, CornerRadius = new CornerRadius(5), BorderThickness = new Thickness(on ? 0 : 2), BorderBrush = Skin.Of("Ring"), Background = Skin.Of(on ? "Accent" : "Panel"), Child = on ? Kit.Icon("check", 18, "White") : null };
            return new Tile(Kit.Row(12, "Auto", square, "*", Kit.Wrap(text, 16)), click, look).Left().Named(text).With(tile => tile.Padding = new Thickness(look == Look.Clear ? 0 : 14, 8, look == Look.Clear ? 0 : 14, 8));
        }

        /// <summary>A sum typed on large keys.</summary>
        void AskAmount(string title, string value, Action<string> done)
        {
            var typed = Money.Normalize(value) ?? "";
            var dialog = new Dialog(shell, title) { Width = 440, Lives = false };
            var pad = new NumberPad(typed.Replace('.', ','), text => typed = Money.Normalize(text) ?? typed, true, 12);
            Action accept = () => { dialog.Close(); done(typed.TrimEnd('.')); };
            dialog.Keys = key => { if (key == Key.Enter) { accept(); return true; } return pad.Key(key); };
            dialog.Body = () => Kit.Reuse(pad).With(grid => grid.Height = shell.PadHeight(420, 260));
            dialog.Footer = () => Dialog.Buttons("Отмена", dialog.Close, "Готово", accept);
            dialog.Open();
        }

        // ---- dividing the check ----

        void ChooseSplit(Order order)
        {
            var modes = new List<string>();
            if (Money.CanSplitAmount(order)) { modes.Add("amount"); modes.Add("equal"); }
            if (Money.CanSplitItems(order)) modes.Add("items");
            ChooseSplit(order, modes, mode => { if (mode == "items") SplitItems(order); else Pay(order, mode); });
        }

        void ChooseSplit(Order order, List<string> modes, Action<string> done)
        {
            var dialog = new Dialog(shell, Lang.T("Разделить счёт")) { Width = 680 };
            Func<string, string, object[]> tile = (mode, label) => new object[] { "*", new Tile(Lang.T(label), () => { dialog.Close(); done(mode); }, Look.Dialog).Size(18).Off(!modes.Contains(mode)).With(made => made.Height = 132) };
            dialog.Body = () => Kit.Row(Skin.Gap, tile("items", "По позициям").Concat(tile("amount", "По сумме")).Concat(tile("equal", "Поровну")).ToArray());
            dialog.Open();
        }

        sealed class SplitResult { public Order SourceOrder { get; set; } public Order NewOrder { get; set; } }

        /// <summary>«Разделить по позициям»: the marked dishes go to a check of their own (frontend/src/features/waiter/SplitOrderModal.tsx).</summary>
        sealed class SplitPage : ActionPage
        {
            readonly Order order;
            readonly List<OrderItem> items;
            readonly Dictionary<string, int> selected = new Dictionary<string, int>();
            readonly Action<Order, Order> done;
            string sentKey, sentFor;

            public SplitPage(Terminal till, Order order, Action<Order, Order> done) : base(till, Lang.T("Разделить по позициям"), new[] { Lang.T("Заказ") + " " + Format.OrderNumber(order.OrderNumber), Format.Place(order) }, "Создать отдельный чек")
            {
                this.order = order;
                this.done = done;
                items = order.Items.Where(item => !item.Inactive).ToList();
            }

            bool All { get { return items.All(item => selected.ContainsKey(item.Id) && selected[item.Id] == item.Quantity); } }
            protected override string Hint { get { return Lang.T(All ? "Оставьте хотя бы одну позицию в исходном чеке." : "Отметьте позиции и количество для нового чека."); } }
            protected override bool Ready { get { return selected.Count > 0 && !All; } }

            /// <summary>The sum of the marked portions; service and rounding are worked out by the server.</summary>
            decimal Sum(bool marked) { return items.Sum(item => { int some; selected.TryGetValue(item.Id, out some); return item.FinalPrice * (marked ? some : item.Quantity - some) / item.Quantity; }); }

            protected override FrameworkElement Content()
            {
                var list = Kit.Scroll(Kit.Stack(2, items.Select(item =>
                {
                    int count;
                    var on = selected.TryGetValue(item.Id, out count);
                    var tile = new Tile(Kit.Row(14, "*", Kit.Text(item.Title, 17).Lines(2), "Auto", Kit.Text("×" + item.Quantity + " · " + Format.Money(item.FinalPrice), 16)), () =>
                    {
                        if (!selected.Remove(item.Id)) selected[item.Id] = item.Quantity;
                        Changed();
                    }, on ? Look.Accent : Look.Plain).Left().Square().Named(item.Title).Off(busy).With(made => made.MinHeight = 60);
                    var amount = !on || Money.Indivisible(item) ? null : Counter(Lang.T("Количество") + " · " + item.Title, count, 1, count >= item.Quantity, by => { selected[item.Id] = count + by; Changed(); });
                    return (UIElement)Kit.Row(2, "*", tile, 190, amount);
                })));
                var total = Kit.Row(Skin.Gap, "*", Kit.Box(Kit.Pair(Lang.T("Останется в чеке"), Format.Money(Sum(false)), 17)).With(box => box.MinHeight = Skin.Bar), "*", Kit.Box(Kit.Pair(Lang.T("В новый чек"), Format.Money(Sum(true)), 17, null, true)).With(box => box.MinHeight = Skin.Bar));
                return Kit.Column(Skin.Gap, "*", list, "Auto", total);
            }

            protected override async Task Act()
            {
                var lines = items.Where(item => selected.ContainsKey(item.Id)).ToList();
                var what = string.Join(",", lines.Select(item => item.Id + ":" + selected[item.Id]));
                if (sentFor != what) { sentFor = what; sentKey = NewKey(); }
                var result = await till.server.Post<SplitResult>("orders/" + order.Id + "/split", new Body().With("items", lines.Select(item => new Body().With("itemId", item.Id).With("quantity", selected[item.Id])).ToList())
                    .With("expectedUpdatedAt", order.UpdatedAt).With("idempotencyKey", sentKey), true);
                till.page = null;
                done(result.SourceOrder, result.NewOrder);
            }
        }
    }
}
