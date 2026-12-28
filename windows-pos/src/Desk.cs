using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>
    /// What is done to an order at the till. The server does it while it answers. When it is silent the till does the same
    /// by itself, writes it down for the server (Offline.cs) and prints the cooks' ticket: the screens see no difference.
    /// </summary>
    sealed class Desk
    {
        static readonly string[] InWork = { "new", "accepted", "cooking" };
        readonly App app;

        public Desk(App app) { this.app = app; }

        Offline Offline { get { return app.Offline; } }
        Store Store { get { return app.Store; } }

        /// <summary>Asks the server; when it does not answer, or this order waits here to be sent, the till does it itself.</summary>
        async Task<T> Do<T>(string orderId, Func<Task<T>> there, Func<T> here)
        {
            if (!Offline.Alone && (orderId == null || !Offline.Keeps(orderId)))
            {
                try { return await there(); }
                catch (ServerException error)
                {
                    // The answer may have been lost on its way: the server knows the step by its key and does not repeat it.
                    if (error.Status != 0 || !Offline.Able) throw;
                }
            }
            return here();
        }

        static ServerException No(string reason) { return new ServerException(0, reason); }

        /// <summary>The stations as they are now for this order: without the server nobody marks its dishes ready.</summary>
        public PrepStation[] Cooks(Order order)
        {
            if (!ByItself(order)) return Store.Stations;
            return Store.Stations.Select(station => new PrepStation { Id = station.Id, Name = station.Name, IsActive = station.IsActive, OrderMode = "tickets" }).ToArray();
        }

        /// <summary>The till looks after this order without the server.</summary>
        public bool ByItself(Order order) { return Offline.Alone || Offline.Keeps(order.Id); }

        // ---- the dishes ----

        static Order Copy(Order order) { return Json.Read<Order>(Json.Write(order)); }

        OrderItem Sold(CartLine line, string id, bool away)
        {
            decimal unit, final;
            line.Unit(out unit, out final);
            var sums = line.Amounts();
            var weighted = line.Dish.IsWeighted;
            var station = Store.StationOf(line.Dish);
            var choices = line.Choices ?? new Choices();
            return new OrderItem
            {
                Id = id, DishId = line.Dish.Id, DishNameSnapshot = line.Dish.Name, DishVariantId = weighted || line.Variant == null ? null : line.Variant.Id,
                DishVariantNameSnapshot = weighted ? Cart.Weight(line.Dish, line.WeightGrams ?? 0) : line.Variant == null ? null : line.Variant.Name, WeightGrams = weighted ? line.WeightGrams : null,
                PriceSnapshot = Format.Round(unit), Quantity = line.Quantity, DiscountAmount = sums.Discount, FinalPrice = sums.Final, Status = station == "none" ? "ready" : "new", PrepStation = station,
                Comment = string.IsNullOrWhiteSpace(line.Comment) ? null : line.Comment.Trim(), Takeaway = away || line.Takeaway, GuestNumber = line.Guest,
                ModifierSelections = choices.Modifiers.ToArray(), ExcludedIngredientIds = choices.Excluded.Select(item => item.Id).ToArray(), ExcludedIngredientNames = choices.Excluded.Select(item => item.Name).ToArray(),
                SetComponents = line.Set == null ? null : line.Set.Select(part => new OrderSetPart
                {
                    Id = part.ComponentId, Action = part.Action, Status = part.Action == "removed" ? "cancelled" : station == "none" ? "ready" : "new", OriginalDishId = part.OriginalDishId, OriginalNameSnapshot = part.OriginalName,
                    FinalDishId = part.Action == "replaced" ? part.FinalDishId : null, FinalVariantId = part.Action == "replaced" ? part.FinalVariantId : null, FinalNameSnapshot = part.Action == "replaced" ? part.FinalName : null, Quantity = part.Quantity,
                }).ToArray(),
            };
        }

        /// <summary>The line for the server: what was sold, with the price and the words the guest saw.</summary>
        static Body Told(CartLine line, string id)
        {
            decimal unit, final;
            line.Unit(out unit, out final);
            var choices = line.Choices ?? new Choices();
            return line.ToItem().With("id", id).With("unit", unit).With("unitFinal", final)
                .With("soldModifiers", choices.Modifiers.Select(option => new Body().With("optionId", option.OptionId).With("quantity", option.Quantity).With("name", option.Name).With("price", option.Price)).ToList())
                .With("excludedNames", choices.Excluded.Select(item => item.Name).ToList());
        }

        /// <summary>The sums and the stage by the dishes, as the server counts them (recalcOrder, aggregateOrderStatus).</summary>
        static Order Recount(Order order)
        {
            var active = order.Items.Where(item => !item.Inactive).ToList();
            order.DiscountAmount = Format.Round(active.Sum(item => item.DiscountAmount));
            var final = Format.Round(active.Sum(item => item.FinalPrice));
            order.TotalAmount = Format.Round(final + order.DiscountAmount);
            var payable = order.RoundOrderTotal ? Format.RoundOrder(final) : final;
            order.RoundingAmount = final - payable;
            order.FinalAmount = payable + (active.Count > 0 ? order.DeliveryFee ?? 0 : 0) + (order.PackagingFee ?? 0);
            order.Status = active.Count == 0 ? "cancelled" : active.All(item => item.Status == "served") ? "served" : active.All(item => item.Status == "served" || item.Status == "ready") ? "ready"
                : active.Any(item => item.Status == "cooking") ? "cooking" : active.Any(item => item.Status == "accepted") ? "accepted_by_kitchen" : "sent_to_kitchen";
            return order;
        }

        static void Check(Order order)
        {
            if (Orders.Atlas(order)) throw No("Заказы Atlas без интернета не меняются");
            if (order.RequiresWaiterDecision) throw No("Кухня отказала часть заказа: решите это, когда появится интернет");
            if (order.Status == "paid" || order.Status == "cancelled") throw No("Заказ уже закрыт");
        }

        /// <summary>The cafe lets the staff cancel up to a certain stage: the server would refuse it later, when it is too late.</summary>
        void Allowed(Verdict verdict) { if (!Store.Rights.Owner && !verdict.Allowed) throw No(verdict.Reason); }

        // ---- the steps ----

        /// <param name="key">The id of the order to be, and the server's protection against making it twice.</param>
        public Task<Order> Create(List<CartLine> lines, Draft draft, Table table, string key)
        {
            var away = table == null;
            var ids = lines.Select(line => Guid.NewGuid().ToString()).ToList();
            var comment = draft.Comment.Trim().Length > 0 ? draft.Comment.Trim() : null;
            return Do(null, () => Post(away ? "orders/delivery" : "orders", new Body().With("type", away ? "delivery" : null).With("tableId", away ? null : table.Id).With("orderSourceId", draft.SourceId)
                .With("comment", comment).With("idempotencyKey", key), lines, ids), () =>
            {
                var hall = Store.HallOf(table);
                var source = Store.Sources.FirstOrDefault(known => known.Id == draft.SourceId);
                var order = Recount(new Order
                {
                    Id = key, OrderNumber = Offline.NextNumber(), Source = away ? "delivery" : "pos", CreatedAt = Offline.Moment(Offline.Now), PaymentStatus = "unpaid", Comment = comment,
                    Table = away ? new Table { Id = "" } : new Table { Id = table.Id, Number = table.Number, Name = table.Name, Seats = table.Seats, HallId = table.HallId, Hall = hall == null ? null : new Named { Id = hall.Id, Name = hall.Name } },
                    Waiter = new Named { Id = Store.User.Id, Name = Store.User.Name }, OrderSourceId = draft.SourceId, OrderSourceNameSnapshot = source == null ? null : source.Name,
                    RoundOrderTotal = Store.Cafe != null && Store.Cafe.RoundOrderTotal, Items = lines.Select((line, at) => Sold(line, ids[at], away)).ToArray(), Payments = new PaymentPart[0],
                });
                var step = Offline.Step("create");
                if (away) step["delivery"] = true;
                else step["tableId"] = table.Id;
                if (draft.SourceId != null) step["orderSourceId"] = draft.SourceId;
                if (comment != null) step["comment"] = comment;
                step["number"] = order.OrderNumber;
                step["roundOrderTotal"] = order.RoundOrderTotal;
                step["items"] = lines.Select((line, at) => Told(line, ids[at])).ToList();
                Tell(Offline.Hold(order, step), step, order.Items, new OrderItem[0], false);
                return order;
            });
        }

        public Task<Order> Add(Order to, List<CartLine> lines, string key)
        {
            var ids = lines.Select(line => Guid.NewGuid().ToString()).ToList();
            return Do(to.Id, () => Post("orders/" + to.Id + "/items", new Body().With("idempotencyKey", key), lines, ids), () =>
            {
                Check(to);
                var order = Copy(to);
                var added = lines.Select((line, at) => Sold(line, ids[at], Orders.Away(to))).ToArray();
                order.Items = order.Items.Concat(added).ToArray();
                Recount(order);
                var step = Offline.Step("add");
                step["key"] = key;
                step["items"] = lines.Select((line, at) => Told(line, ids[at])).ToList();
                Tell(Offline.Hold(order, step), step, added, new OrderItem[0], true);
                return order;
            });
        }

        /// <summary>The ids of the dishes are the till's own: should the answer be lost, it goes on with the same dishes.</summary>
        Task<Order> Post(string path, Body body, List<CartLine> lines, List<string> ids)
        {
            var own = Offline.Able;
            var items = lines.Select((line, at) => own ? line.ToItem().With("id", ids[at]) : line.ToItem()).ToList();
            body.With("ownIds", own ? (object)true : null).With("items", items);
            return own ? app.Server.Quick<Order>(path, body) : app.Server.Post<Order>(path, body, true);
        }

        Task<Order> Step(string path, Body body) { return Offline.Able ? app.Server.Quick<Order>(path, body) : app.Server.Post<Order>(path, body, true); }

        public Task<Order> Serve(Order what)
        {
            return Do(what.Id, () => Step("orders/" + what.Id + "/served", null), () =>
            {
                Check(what);
                var order = Copy(what);
                foreach (var item in order.Items.Where(item => !item.Inactive)) item.Status = "served";
                Offline.Hold(Recount(order), Offline.Step("served"));
                return order;
            });
        }

        /// <summary>«Ждёт оплаты» is only a sign for others: without the server there is nobody to show it to.</summary>
        public Task<Order> ToPayment(Order what) { return Do(what.Id, () => Step("orders/" + what.Id + "/to-payment", null), () => { Check(what); return what; }); }

        public Task<Order> Cancel(Order what, string reason)
        {
            return Do(what.Id, () => Step("orders/" + what.Id + "/cancel", new Body().With("reason", reason)), () =>
            {
                Check(what);
                Allowed(Stages.Whole(what, true, Store.Policies));
                var order = Copy(what);
                return Cancelled(order, order.Items.Where(item => !item.Inactive).ToArray(), "cancel", reason);
            });
        }

        public Task<Order> CancelItem(Order what, CancelLine line, string reason)
        {
            return Do(what.Id, () => Step("orders/" + what.Id + "/items/" + line.Item.Id + "/cancel", line.Told(reason)), () =>
            {
                Check(what);
                // The order may have changed since the window was opened: dishes are cancelled one after another.
                var order = Copy(Store.Find(what.Id) ?? what);
                var item = order.Items.FirstOrDefault(known => known.Id == line.Item.Id && !known.Inactive);
                if (item == null) throw No("Блюдо уже отменено");
                Allowed(Stages.Item(order, item, true, Store.Policies));
                if (item.Quantity != line.Item.Quantity) throw No("Количество блюда изменилось. Обновите заказ и повторите отмену");
                return line.Part ? Reduced(order, item, line.Quantity, reason) : Cancelled(order, new[] { item }, "cancel-item", reason);
            });
        }

        /// <summary>A part of the portions: the dish stays with fewer of them, the cancelled ones become a line of their own.</summary>
        Order Reduced(Order order, OrderItem item, int quantity, string reason)
        {
            var step = Offline.Step("cancel-item");
            step["reason"] = reason;
            step["itemId"] = item.Id;
            step["quantity"] = quantity;
            step["expectedQuantity"] = item.Quantity;
            var cooks = InWork.Contains(item.Status);
            var all = item.Quantity;
            Func<int, OrderItem> portions = count =>
            {
                var part = Json.Read<OrderItem>(Json.Write(item));
                part.Quantity = count;
                part.DiscountAmount = Format.Round(item.DiscountAmount * count / all);
                part.FinalPrice = Format.Round(item.FinalPrice * count / all);
                return part;
            };
            var gone = portions(quantity);
            gone.Status = "cancelled";
            gone.RejectReason = reason;
            // The cook's ticket and the server speak of the dish itself.
            var told = Json.Read<OrderItem>(Json.Write(gone));
            gone.Id = Guid.NewGuid().ToString();
            var left = portions(all - quantity);
            order.Items = order.Items.Select(known => known == item ? left : known).Concat(new[] { gone }).ToArray();
            Recount(order);
            Tell(Offline.Hold(order, step), step, new OrderItem[0], cooks ? new[] { told } : new OrderItem[0], true, cooks ? null : new[] { item.Id });
            return order;
        }

        Order Cancelled(Order order, OrderItem[] items, string kind, string reason)
        {
            var cooked = items.Where(item => InWork.Contains(item.Status)).ToArray();
            foreach (var item in items) item.Status = "cancelled";
            Recount(order);
            var step = Offline.Step(kind);
            step["reason"] = reason;
            if (kind == "cancel-item") step["itemId"] = items[0].Id;
            Tell(Offline.Hold(order, step), step, new OrderItem[0], cooked, true, items.Except(cooked).Select(item => item.Id));
            return order;
        }

        // ---- the money ----

        /// <param name="plain">Without a promotion and a client of ordo +: only the server can work those out.</param>
        public async Task Pay(Order what, Body body, bool plain)
        {
            if (!ByItself(what))
            {
                try { await app.Server.Quick<object>("payments", body, 15); return; }
                catch (ServerException error)
                {
                    if (error.Status != 0) throw;
                    // The answer may have been lost, not the payment.
                    var paid = await Paid(what.Id);
                    if (paid == true) return;
                    if (paid == false || !Offline.Able) throw;
                }
            }
            if (!plain) throw No("Скидка по акции и бонусы без интернета не считаются. Уберите их, чтобы принять оплату");
            Check(what);
            if (what.FinalAmount > 0 && Store.Cash != null && Store.Cash.Enabled && Store.Cash.Current == null) throw No("Откройте кассовую смену, чтобы принять оплату");
            var order = Copy(what);
            var step = Offline.Step("pay");
            foreach (var name in new[] { "method", "cashAmount", "qrAmount", "cardAmount", "splitPayments", "expectedAmount" }) if (body.ContainsKey(name)) step[name] = body[name];
            var parts = new List<PaymentPart>();
            Action<object, object, string> part = (method, amount, source) => { var sum = Convert.ToDecimal(amount); if (sum > 0) parts.Add(new PaymentPart { Method = (string)method, Amount = sum, Source = source }); };
            if (body.ContainsKey("splitPayments")) foreach (var share in (IEnumerable<Body>)body["splitPayments"]) part(share["method"], share["amount"], "split");
            else if ((string)body["method"] == "mixed") foreach (var method in new[] { "cash", "card", "qr" }) { if (body.ContainsKey(method + "Amount")) part(method, body[method + "Amount"], "single"); }
            else part(body["method"], what.FinalAmount, "single");
            order.Payments = parts.ToArray();
            order.PaymentMethod = (string)body["method"];
            order.PaymentStatus = "paid";
            order.Status = "paid";
            order.ClosedAt = Offline.Moment(Offline.Now);
            Offline.Hold(order, step);
        }

        /// <summary>Null — the server does not answer.</summary>
        async Task<bool?> Paid(string orderId)
        {
            try { var now = await app.Server.Get<Order>("orders/" + orderId); return now != null && now.Status == "paid"; }
            catch (ServerException) { return null; }
        }

        public async Task OpenCashShift(decimal amount)
        {
            await Do(null, async () => { await app.Server.Quick<object>("cash-shifts/open", new Body().With("amount", amount)); return true; }, () => { Offline.OpenCashShift(amount); return true; });
            // Orders whose money had no shift to go into.
            Offline.Retry();
        }

        /// <summary>The receipt of an order the server cannot be asked about; null — it can.</summary>
        /// <param name="silent">It has been asked and has not answered.</param>
        public Receipt Receipt(string orderId, bool silent = false)
        {
            var unsent = Offline.Find(orderId);
            var order = unsent != null ? unsent.Order : (Offline.Alone || silent) && Offline.Able ? Store.Find(orderId) : null;
            if (order == null || Offline.Supplies == null) return null;
            var receipt = Json.Read<Receipt>(Json.Write(Offline.Supplies.Receipt ?? new Receipt()));
            var comment = (order.Comment ?? "").Trim();
            receipt.Comment = receipt.ReceiptPrintComment == false || comment == "" || comment == "Заказ из QR-меню" ? null : comment;
            receipt.OrderNumber = order.OrderNumber;
            receipt.TableNumber = order.Table == null ? (decimal?)null : order.Table.Number;
            receipt.Source = order.Source;
            receipt.Waiter = order.Waiter != null ? order.Waiter.Name : order.Source == "delivery" ? "Онлайн-заказ" : "QR-меню";
            receipt.Date = order.ClosedAt ?? order.CreatedAt;
            receipt.Items = order.Items.Where(item => !item.Inactive).Select(item => new ReceiptLine
            {
                DishNameSnapshot = item.DishNameSnapshot, DishVariantNameSnapshot = item.DishVariantNameSnapshot, Quantity = item.Quantity, PriceSnapshot = item.PriceSnapshot, FinalPrice = item.FinalPrice, GuestNumber = item.GuestNumber,
                Modifiers = (item.ModifierSelections ?? new Modifier[0]).Where(option => option.Price > 0).Select(option => new ReceiptExtra { Name = option.Name, Quantity = option.Quantity, Amount = option.Price * option.Quantity }).ToArray(),
            }).ToArray();
            receipt.TotalAmount = order.TotalAmount;
            receipt.DiscountAmount = order.DiscountAmount;
            receipt.DeliveryFee = order.DeliveryFee;
            receipt.PackagingCharges = order.PackagingCharges;
            receipt.RoundingAmount = order.RoundingAmount;
            receipt.FinalAmount = order.FinalAmount;
            receipt.PaymentMethod = order.PaymentMethod;
            receipt.Payments = order.Payments;
            return receipt;
        }

        public DishModifiers Modifiers(string dish, string variant)
        {
            if (Offline.Supplies == null || Offline.Supplies.Modifiers == null) return new DishModifiers();
            DishModifiers known;
            return Offline.Supplies.Modifiers.TryGetValue(dish + "|" + variant, out known) || Offline.Supplies.Modifiers.TryGetValue(dish + "|", out known) ? known : new DishModifiers();
        }

        // ---- the cooks' tickets ----

        /// <summary>Which dishes are on paper now, and what went wrong with the rest.</summary>
        sealed class Papers { public readonly List<string> Told = new List<string>(); public string Problem; }

        public async Task RepeatTickets(Order order)
        {
            if (!ByItself(order)) { await app.Server.Post("kitchen-tickets/orders/" + order.Id + "/repeat"); return; }
            var papers = await Print(order, order.Items.Where(item => !item.Inactive && item.PrepStation != "none").ToList(), new List<OrderItem>(), false, true);
            if (papers.Problem != null) throw No(papers.Problem);
        }

        /// <summary>The ticket goes to the cook, and the server hears which dishes it was about.</summary>
        async void Tell(Unsent unsent, Dictionary<string, object> step, OrderItem[] added, OrderItem[] removed, bool more, IEnumerable<string> known = null)
        {
            // The order waits here until the paper has come out: its kitchen must not get the same from the server.
            unsent.Printing++;
            var told = (known ?? new string[0]).ToList();
            string problem;
            try
            {
                var papers = await Print(unsent.Order, added.Where(item => item.PrepStation != "none").ToList(), removed.Where(item => item.PrepStation != "none").ToList(), more, false);
                told.AddRange(papers.Told);
                problem = papers.Problem;
            }
            catch (Exception error) { Log.Error("kitchen ticket", error); problem = error.Message; }
            unsent.Printing--;
            if (told.Count > 0) step["told"] = told;
            Offline.Save();
            Offline.Nudge();
            if (problem == null) return;
            Sounds.Play("notify");
            app.Shell.Say(Lang.T("Кухня не получила заказ") + " " + Format.OrderNumber(unsent.Order.OrderNumber) + ". " + Lang.T(problem) + ". " + Lang.T("Передайте заказ повару сами или нажмите «Повторить бегунок»"), Note.Error, 15);
        }

        /// <summary>
        /// Each station gets a ticket of its own at its printer. A station without a printer on this computer — a tablet, or a
        /// printer of another computer — hears nothing now: its ticket comes out where the receipts do, and is carried over.
        /// </summary>
        async Task<Papers> Print(Order order, List<OrderItem> added, List<OrderItem> removed, bool more, bool repeat)
        {
            var papers = new Papers();
            var carried = new List<string>();
            foreach (var items in added.Concat(removed).GroupBy(item => item.PrepStation ?? "kitchen").ToList())
            {
                var station = Store.Stations.FirstOrDefault(known => known.Id == items.Key);
                var name = station == null ? Lang.T("Кухня") : station.Name;
                var own = KitchenTickets.PrinterOf(app.Settings, items.Key);
                var printer = own ?? app.Settings.Printer;
                if (string.IsNullOrEmpty(printer)) { papers.Problem = "Принтер не выбран: «Функции» → «Устройства»"; continue; }
                var document = KitchenPaper.Build(name, order, items.Where(added.Contains).ToList(), items.Where(removed.Contains).ToList(), more, repeat,
                    Offline.Supplies.Receipt != null && Offline.Supplies.Receipt.ReceiptLanguage == "ky");
                var problem = await app.Tickets.Deliver(document, printer, CancellationToken.None);
                if (problem != null) { app.Devices.Fail(printer, problem); papers.Problem = Lang.T(problem) + ": «" + printer + "»"; continue; }
                app.Devices.Worked(printer);
                Log.Write("kitchen ticket " + order.OrderNumber + " without the server: " + document.Title);
                papers.Told.AddRange(items.Select(item => item.Id));
                if (own == null) carried.Add(name);
            }
            if (carried.Count > 0) app.Shell.Say(Lang.T("Бегунок вышел на принтере чеков. Передайте его") + ": " + string.Join(", ", carried), Note.Info, 10);
            return papers;
        }
    }
}
