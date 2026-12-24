using System;
using System.Collections.Generic;
using System.Linq;

namespace EduPos.Till
{
    /// <summary>A part of a set as the guest took it: kept, removed or replaced.</summary>
    sealed class SetChoice
    {
        public string ComponentId, OriginalDishId, OriginalVariantId, OriginalName;
        public decimal OriginalPrice;
        public int Quantity;
        public bool Removable, Replaceable;
        /// <summary>default, removed or replaced.</summary>
        public string Action = "default";
        public string FinalDishId, FinalVariantId, FinalName;
        public decimal? FinalPrice;

        public SetChoice Copy() { return (SetChoice)MemberwiseClone(); }
    }

    sealed class Choices
    {
        public List<Modifier> Modifiers = new List<Modifier>();
        public List<Named> Excluded = new List<Named>();
    }

    /// <summary>What a dish of an order being edited was sold for: its portions keep that price.</summary>
    sealed class RecordedPrice { public int Quantity; public decimal FinalAmount, DiscountAmount; public string Configuration; }

    sealed class CartLine
    {
        public Dish Dish;
        public Variant Variant;
        public decimal? WeightGrams;
        public int Quantity = 1;
        public string Comment;
        public bool Takeaway;
        public int? Guest;
        public Choices Choices;
        /// <summary>A set never joins another one: each has its own composition.</summary>
        public List<SetChoice> Set;
        public string LineId;
        // A dish of the order being edited.
        public string OrderItemId;
        public bool EditAllowed = true, CancelAllowed = true, RepeatUnavailable;
        public string Restriction;
        public RecordedPrice Recorded;

        public string Configuration { get { return Cart.Key(Dish.Id, Variant == null ? null : Variant.Id, WeightGrams, Choices); } }
        public string Key { get { return LineId ?? Configuration + (Guest > 0 ? ":g" + Guest : ""); } }

        public string Name
        {
            get
            {
                if (Set != null) return Dish.Name;
                if (Variant != null) return Dish.Name + " · " + Variant.Name;
                return WeightGrams > 0 ? Dish.Name + " · " + Cart.Weight(Dish, WeightGrams.Value) : Dish.Name;
            }
        }

        public bool CanGrow { get { return EditAllowed && (!RepeatUnavailable || Quantity < (Recorded == null ? 0 : Recorded.Quantity)); } }
        public bool CanShrink { get { return EditAllowed && CancelAllowed; } }

        /// <summary>The price of a portion before and after the dish's own discount.</summary>
        public void Unit(out decimal total, out decimal final)
        {
            var extra = Choices == null ? 0 : Choices.Modifiers.Sum(option => option.Price * option.Quantity);
            var price = Dish.IsWeighted && WeightGrams > 0
                ? Dish.Price * WeightGrams.Value / (Dish.WeightedPriceBase > 0 ? Dish.WeightedPriceBase.Value : 100) : Variant != null ? Variant.Price : Dish.Price;
            total = price + extra;
            final = Cart.Discounted(total, Dish);
            if (Set == null) return;
            var delta = Set.Sum(part => part.Action == "removed" ? -part.OriginalPrice * part.Quantity
                : part.Action == "replaced" && part.FinalPrice != null ? (part.FinalPrice.Value - part.OriginalPrice) * part.Quantity : 0);
            total = Math.Max(0, Format.Round(total + delta));
            final = Math.Max(0, Format.Round(final + delta));
        }

        public Sums Amounts()
        {
            decimal unitTotal, unitFinal;
            Unit(out unitTotal, out unitFinal);
            var kept = Recorded != null && Recorded.Configuration == Configuration ? Math.Min(Quantity, Recorded.Quantity) : 0;
            decimal total = Format.Round(unitTotal * (Quantity - kept)), final = Format.Round(unitFinal * (Quantity - kept)), discount = Math.Max(0, Format.Round(total - final));
            if (kept == 0) return new Sums { Total = total, Discount = discount, Final = final };
            discount += Format.Round(Recorded.DiscountAmount * kept / Recorded.Quantity);
            final += Format.Round(Recorded.FinalAmount * kept / Recorded.Quantity);
            return new Sums { Total = Format.Round(final + discount), Discount = discount, Final = final };
        }

        /// <summary>«с сыром ×2, без лука» and the changes of a set.</summary>
        public string Details
        {
            get
            {
                var parts = new List<string>();
                if (Choices != null)
                {
                    parts.AddRange(Choices.Modifiers.Select(option => option.Name + (option.Quantity > 1 ? " ×" + option.Quantity : "")));
                    parts.AddRange(Choices.Excluded.Select(item => Lang.T("без") + " " + item.Name));
                }
                if (Set != null)
                {
                    parts.AddRange(Set.Where(part => part.Action != "default").Select(part => part.Action == "removed"
                        ? Lang.T("без") + " " + part.OriginalName : part.OriginalName + " → " + part.FinalName));
                }
                return string.Join(", ", parts);
            }
        }

        public object ToItem()
        {
            return new Body().With("id", OrderItemId).With("dishId", Dish.Id).With("variantId", Variant == null ? null : Variant.Id).With("weightGrams", WeightGrams)
                .With("modifierSelections", Choices == null ? null : Choices.Modifiers.Select(option => new Body().With("optionId", option.OptionId).With("quantity", option.Quantity)).ToList())
                .With("excludedIngredientIds", Choices == null ? null : Choices.Excluded.Select(item => item.Id).ToList())
                .With("quantity", Quantity).With("comment", string.IsNullOrWhiteSpace(Comment) ? null : Comment.Trim()).With("takeaway", Takeaway ? (object)true : null).With("guestNumber", Guest)
                .With("setComponents", Set == null ? null : Set.Select(part => new Body().With("originalDishId", part.OriginalDishId).With("originalVariantId", part.OriginalVariantId)
                    .With("finalDishId", part.Action == "replaced" ? part.FinalDishId : null).With("finalVariantId", part.Action == "replaced" ? part.FinalVariantId : null).With("action", part.Action)).ToList());
        }
    }

    struct Sums { public decimal Total, Discount, Final; }

    sealed class CartTotals { public decimal Total, Discount, Final, Rounding; public int Count; }

    /// <summary>What is being filled in for one table or one delivery and has not been sent yet.</summary>
    sealed class Draft
    {
        public List<CartLine> Lines = new List<CartLine>();
        public string Comment = "", SourceId;
        /// <summary>The guest the menu adds to; null — the last one.</summary>
        public int? Guest;
        /// <summary>Guests added by hand who have no dishes yet.</summary>
        public List<int> Guests = new List<int>();

        public bool Empty { get { return Lines.Count == 0 && Comment.Length == 0 && SourceId == null; } }
    }

    /// <summary>The drafts of the till: each table keeps its own until it is sent (frontend/src/features/waiter/cart.ts).</summary>
    sealed class Cart
    {
        readonly Dictionary<string, Draft> drafts = new Dictionary<string, Draft>();
        static int lineNumber;

        /// <summary>The table, or null when it is a delivery or nothing at all.</summary>
        public string TableId { get; private set; }
        public bool Delivery { get; private set; }
        /// <summary>The delivery already sent, whose menu is open for additions.</summary>
        public string DeliveryOrderId { get; private set; }
        /// <summary>The order whose dishes are in the draft for editing.</summary>
        public string EditingOrderId { get; private set; }
        public bool GuestMode { get; set; }

        public event Action Changed;

        public Draft Draft { get { return HasTarget && drafts.TryGetValue(Target, out var draft) ? draft : Nothing; } }
        static readonly Draft Nothing = new Draft();

        public bool HasTarget { get { return TableId != null || Delivery; } }
        string Target { get { return TableTarget(TableId, DeliveryOrderId); } }
        static string TableTarget(string table, string order) { return table != null ? "table:" + table : "delivery:" + order; }

        void Notify() { Changed?.Invoke(); }

        Draft Own()
        {
            if (!HasTarget) return new Draft();
            if (!drafts.TryGetValue(Target, out var draft)) drafts[Target] = draft = new Draft();
            return draft;
        }

        void Change(Action<Draft> change)
        {
            if (!HasTarget) return;
            change(Own());
            Notify();
        }

        public void SelectTable(string id) { TableId = id; Delivery = false; DeliveryOrderId = null; Notify(); }
        public void SelectDelivery(string orderId = null) { TableId = null; Delivery = true; DeliveryOrderId = orderId; Notify(); }
        public void Deselect() { TableId = null; Delivery = false; DeliveryOrderId = null; Notify(); }
        public void EndEditing() { EditingOrderId = null; }

        /// <summary>Tables whose dishes have been picked but not sent.</summary>
        public bool HasDraft(string table) { return drafts.TryGetValue(TableTarget(table, null), out var draft) && draft.Lines.Count > 0; }

        /// <summary>Something anywhere has been picked and not sent.</summary>
        public bool HasDrafts { get { return drafts.Values.Any(draft => draft.Lines.Count > 0); } }

        /// <summary>Another table is picked in the menu: the dishes go there with it.</summary>
        public void MoveTo(string table)
        {
            if (TableId == null || TableId == table) return;
            var draft = Own();
            drafts.Remove(Target);
            drafts[TableTarget(table, null)] = draft;
            SelectTable(table);
        }

        /// <summary>A new order turns from a table into a delivery or back. False — a draft is already there.</summary>
        public bool MoveNew(string table)
        {
            string from = HasTarget ? Target : null, to = TableTarget(table, null);
            if (from == to) return true;
            Draft current = null, there;
            if (from != null) drafts.TryGetValue(from, out current);
            var has = current != null && !current.Empty;
            drafts.TryGetValue(to, out there);
            if (has && there != null && there.Lines.Count > 0) return false;
            if (from != null) drafts.Remove(from);
            if (has) drafts[to] = current;
            if (table == null) SelectDelivery();
            else SelectTable(table);
            return true;
        }

        public void SetSource(string id) { Change(draft => { if (draft.Lines.Count == 0) draft.SourceId = id; }); }
        public void SetComment(string text) { Change(draft => draft.Comment = text); }

        public void Add(Dish dish, Variant variant, decimal? weight, Choices choices, int quantity = 1)
        {
            Change(draft =>
            {
                var line = new CartLine { Dish = dish, Variant = variant, WeightGrams = weight, Choices = choices, Quantity = quantity, Guest = NewGuest(draft) };
                var same = draft.Lines.FirstOrDefault(known => known.Key == line.Key);
                if (same != null) same.Quantity += quantity;
                else draft.Lines.Add(line);
            });
        }

        int? NewGuest(Draft draft) { return GuestMode && TableId != null ? draft.Guest ?? 1 : (int?)null; }

        public void AddSet(Dish dish, List<SetChoice> parts, Choices choices)
        {
            Change(draft => draft.Lines.Add(new CartLine { Dish = dish, Set = parts, Choices = choices, LineId = "set-" + ++lineNumber, Guest = NewGuest(draft) }));
        }

        public void Edit(string orderId, List<CartLine> lines, string comment, string sourceId)
        {
            drafts[Target] = new Draft { Lines = lines, Comment = comment ?? "", SourceId = sourceId };
            EditingOrderId = orderId;
            Notify();
        }

        /// <summary>Dishes of an edit that has ended never go again as additions.</summary>
        public void DropSent() { Change(draft => draft.Lines.RemoveAll(line => line.OrderItemId != null)); }

        public CartLine Find(string key) { return Draft.Lines.FirstOrDefault(line => line.Key == key); }

        /// <summary>Zero takes the line away.</summary>
        public void SetQuantity(string key, int quantity)
        {
            Change(draft =>
            {
                var line = draft.Lines.FirstOrDefault(known => known.Key == key);
                if (line == null || quantity == line.Quantity) return;
                var allowed = quantity > line.Quantity ? line.EditAllowed && (!line.RepeatUnavailable || quantity <= (line.Recorded == null ? 0 : line.Recorded.Quantity)) : line.CanShrink;
                if (!allowed) return;
                if (quantity <= 0) draft.Lines.Remove(line);
                else line.Quantity = quantity;
            });
        }

        public void SetChoices(string key, Choices choices, Variant variant)
        {
            Change(draft =>
            {
                var line = draft.Lines.FirstOrDefault(known => known.Key == key);
                if (line == null || !line.CanShrink) return;
                line.LineId = line.LineId ?? "configured-" + ++lineNumber;
                line.Choices = choices;
                if (line.OrderItemId == null && variant != null) line.Variant = variant;
                line.RepeatUnavailable = false;
            });
        }

        public void SetLineComment(string key, string comment) { Line(key, line => line.Comment = comment); }
        public void SetTakeaway(string key, bool takeaway) { Line(key, line => line.Takeaway = takeaway); }
        public void SetAllTakeaway(bool takeaway) { Change(draft => { foreach (var line in draft.Lines.Where(line => line.EditAllowed)) line.Takeaway = takeaway; }); }

        void Line(string key, Action<CartLine> change)
        {
            Change(draft =>
            {
                var line = draft.Lines.FirstOrDefault(known => known.Key == key);
                if (line != null && line.EditAllowed) change(line);
            });
        }

        public void SetGuest(int guest) { Change(draft => { draft.Guest = guest; if (!draft.Guests.Contains(guest)) draft.Guests.Add(guest); }); }

        /// <summary>A new guest takes the dishes that come next; the guests on the screen stay there, with dishes or without.</summary>
        public void AddGuest(IList<int> shown)
        {
            Change(draft =>
            {
                var guest = shown.Max() + 1;
                draft.Guests = draft.Guests.Union(shown).Union(new[] { guest }).ToList();
                draft.Guest = guest;
            });
        }

        public void RemoveGuest(int guest)
        {
            Change(draft =>
            {
                draft.Lines.RemoveAll(line => (line.Guest ?? 1) == guest && line.CanShrink);
                draft.Guests.Remove(guest);
                if (draft.Guest == guest) draft.Guest = null;
            });
        }

        /// <summary>The guests of the table: those with dishes sent or picked and those just added; «Гость 1» at the least.</summary>
        public List<int> GuestsAt(IEnumerable<OrderItem> sent)
        {
            var draft = Draft;
            var numbers = sent.Select(item => item.GuestNumber ?? 1).Concat(draft.Lines.Select(line => line.Guest ?? 1)).Concat(draft.Guests).Distinct().OrderBy(number => number).ToList();
            if (numbers.Count == 0) numbers.Add(1);
            return numbers;
        }

        public int CurrentGuest(List<int> guests) { return Draft.Guest != null && guests.Contains(Draft.Guest.Value) ? Draft.Guest.Value : guests[guests.Count - 1]; }

        public void Clear()
        {
            if (HasTarget) drafts.Remove(Target);
            Notify();
        }

        /// <summary>Another employee takes the till: the previous one's drafts leave with them.</summary>
        public void Forget()
        {
            drafts.Clear();
            EditingOrderId = null;
            Deselect();
        }

        public static decimal Discounted(decimal price, Dish dish)
        {
            if (dish.DiscountType == "percent") return Math.Max(0, price - price * dish.DiscountValue / 100);
            return dish.DiscountType == "fixed" ? Math.Max(0, price - dish.DiscountValue) : price;
        }

        /// <summary>«от» this price on the menu's tile.</summary>
        public static decimal LowestPrice(Dish dish)
        {
            return dish.Sizes.Length > 0 ? dish.Sizes.Min(size => Discounted(size.Price, dish)) : Discounted(dish.Price, dish);
        }

        public static string Weight(Dish dish, decimal amount)
        {
            var volume = dish.WeightedMeasure == "volume";
            return amount < 1000 ? Format.Number(amount) + " " + (volume ? "мл" : "г") : Format.Number(amount / 1000) + " " + (volume ? "л" : "кг");
        }

        /// <summary>Portions of the size left; null — it is not counted.</summary>
        public static int? Left(Dish dish, Variant variant)
        {
            return dish.TrackInventory && variant.Stock != null ? (int?)Math.Max(0, (int)Math.Floor(variant.Stock.Value)) : null;
        }

        public static string Key(string dishId, string variantId, decimal? weight, Choices choices)
        {
            var selected = choices == null ? "" : string.Join(",", choices.Modifiers.Select(option => option.OptionId + ":" + option.Quantity).OrderBy(text => text, StringComparer.Ordinal));
            var excluded = choices == null ? "" : string.Join(",", choices.Excluded.Select(item => item.Id).OrderBy(text => text, StringComparer.Ordinal));
            return dishId + ":" + (variantId ?? "base") + ":" + (weight == null ? "fixed" : Format.Plain(weight.Value)) + ":" + selected + ":" + excluded;
        }

        public static CartTotals Totals(IEnumerable<CartLine> lines, bool round)
        {
            var totals = new CartTotals();
            foreach (var line in lines)
            {
                var sums = line.Amounts();
                totals.Total += sums.Total;
                totals.Discount += sums.Discount;
                totals.Final += sums.Final;
                totals.Count += line.Quantity;
            }
            if (round)
            {
                var rounded = Format.RoundOrder(totals.Final);
                totals.Rounding = totals.Final - rounded;
                totals.Final = rounded;
            }
            return totals;
        }

        /// <summary>The set as the menu makes it, before the guest changes anything.</summary>
        public static List<SetChoice> Parts(Dish dish)
        {
            return (dish.SetComponents ?? new SetPart[0]).Select(part => new SetChoice
            {
                ComponentId = part.Id, OriginalDishId = part.Dish.Id, OriginalVariantId = part.DishVariant == null ? null : part.DishVariant.Id,
                OriginalName = part.DishVariant == null ? part.Dish.Name : part.Dish.Name + " " + part.DishVariant.Name,
                OriginalPrice = part.DishVariant == null ? part.Dish.Price : part.DishVariant.Price, Quantity = part.Quantity, Removable = part.Removable, Replaceable = part.Replaceable,
            }).ToList();
        }

        /// <summary>An order's dish back as a line of the draft, for editing. Null — the dish has left the menu.</summary>
        public static CartLine FromItem(Order order, OrderItem item, IDictionary<string, Dish> dishes, DishModifiers configuration, CafeSettings settings)
        {
            if (item.DishId == null || !dishes.TryGetValue(item.DishId, out var dish)) return null;
            Verdict edit = Stages.Item(order, item, false, settings), cancel = Stages.Item(order, item, true, settings);
            var saved = item.ModifierSelections ?? new Modifier[0];
            var excludedIds = item.ExcludedIngredientIds ?? new string[0];
            var excludedNames = item.ExcludedIngredientNames ?? new string[0];
            var choices = saved.Length == 0 && excludedIds.Length == 0 ? null : new Choices
            {
                Modifiers = saved.Select(option => new Modifier { OptionId = option.OptionId, Quantity = option.Quantity, Name = option.Name, Price = option.Price, ReplacesIngredientName = option.ReplacesIngredientName }).ToList(),
                Excluded = excludedIds.Select((id, index) => new Named { Id = id, Name = index < excludedNames.Length ? excludedNames[index] : "" }).ToList(),
            };
            var line = new CartLine
            {
                Dish = dish, Quantity = item.Quantity, Comment = item.Comment, Takeaway = item.Takeaway, Guest = item.GuestNumber, Choices = choices, OrderItemId = item.Id, LineId = "edit-" + item.Id,
                WeightGrams = item.WeightGrams, Variant = item.DishVariantId == null ? null : dish.Sizes.FirstOrDefault(size => size.Id == item.DishVariantId),
                EditAllowed = edit.Allowed, CancelAllowed = cancel.Allowed, Restriction = !edit.Allowed ? edit.Reason : !cancel.Allowed ? cancel.Reason : null,
            };
            line.Recorded = item.Quantity <= 0 ? null : new RecordedPrice
            {
                Quantity = item.Quantity, FinalAmount = item.FinalPrice, DiscountAmount = item.DiscountAmount, Configuration = Key(item.DishId, item.DishVariantId, item.WeightGrams, choices),
            };
            if (configuration != null)
            {
                var options = (configuration.Groups ?? new ModifierGroup[0]).SelectMany(group => group.Options).GroupBy(option => option.Id).ToDictionary(same => same.Key, same => same.First());
                Func<ModifierOption, int> count = option => saved.Where(chosen => chosen.OptionId == option.Id).Sum(chosen => chosen.Quantity);
                line.RepeatUnavailable = saved.Any(option => !options.ContainsKey(option.OptionId))
                    || excludedIds.Any(id => !(configuration.ExcludableIngredients ?? new Named[0]).Any(known => known.Id == id))
                    || (configuration.Groups ?? new ModifierGroup[0]).Any(group =>
                    {
                        var chosen = group.Options.Sum(count);
                        return chosen < group.MinSelections || chosen > (group.MaxSelections ?? int.MaxValue) || group.Options.Any(option => count(option) > option.MaxQuantity);
                    });
                if (choices != null)
                {
                    foreach (var option in choices.Modifiers) if (options.TryGetValue(option.OptionId, out var now)) option.Price = now.Price;
                }
            }
            if (!dish.IsSet || item.SetComponents == null || item.SetComponents.Length == 0) return line;
            line.Variant = null;
            line.Set = item.SetComponents.Select(part =>
            {
                var original = (dish.SetComponents ?? new SetPart[0]).FirstOrDefault(known => known.Dish.Id == part.OriginalDishId
                    && (known.DishVariant == null ? "" : known.DishVariant.Name) == (part.OriginalVariantNameSnapshot ?? ""));
                Dish final = null;
                if (part.FinalDishId != null) dishes.TryGetValue(part.FinalDishId, out final);
                var variant = final == null || part.FinalVariantId == null ? null : final.Sizes.FirstOrDefault(size => size.Id == part.FinalVariantId);
                return new SetChoice
                {
                    ComponentId = original == null ? part.Id : original.Id, OriginalDishId = part.OriginalDishId, OriginalVariantId = original == null || original.DishVariant == null ? null : original.DishVariant.Id,
                    OriginalName = (part.OriginalNameSnapshot + " " + part.OriginalVariantNameSnapshot).Trim(),
                    OriginalPrice = original == null ? 0 : original.DishVariant != null ? original.DishVariant.Price : original.Dish.Price,
                    Quantity = part.Quantity, Removable = original == null || original.Removable, Replaceable = original == null || original.Replaceable, Action = part.Action ?? "default",
                    FinalDishId = part.FinalDishId, FinalVariantId = part.FinalVariantId,
                    FinalName = part.FinalNameSnapshot == null ? null : (part.FinalNameSnapshot + " " + part.FinalVariantNameSnapshot).Trim(),
                    FinalPrice = variant != null ? variant.Price : final == null ? (decimal?)null : final.Price,
                };
            }).ToList();
            return line;
        }
    }
}
