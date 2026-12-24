using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;

namespace EduPos.Till
{
    /// <summary>
    /// What is asked about a dish before it goes to the order: the size, the additions, the weight, the parts of a set, the
    /// packaging (frontend/src/features/waiter: ModifierPicker, pos/PosPick, SetSheets, WeightPickerSheet, PackagingModal).
    /// </summary>
    sealed partial class Terminal
    {
        /// <summary>A tile to pick: a touch adds one. The picked one is blue and, unless it is taken only once, carries − N +.</summary>
        static FrameworkElement PickTile(string name, string note, int count, bool once, bool full, bool off, bool counted, Action<int> change)
        {
            var on = count > 0;
            var text = Kit.Stack(4, Kit.Text(name, 16).Lines(3).Centered().With(Kit.Medium), string.IsNullOrEmpty(note) ? null : Kit.Text(note, 14, on ? "WhiteMeta" : "Muted").Centered());
            var tile = new Tile(text, () => change(once && on ? -1 : 1), on ? Look.Accent : Look.Dialog).Named(name).Off(off || (on && !once && full));
            tile.MinHeight = 76;
            tile.Padding = new Thickness(8, 6, 8, 6);
            if (off) tile.Opacity = .45;
            if (!counted) return tile;
            // The room for the counters is kept: the grid does not jump when a tile is picked.
            var below = on && !once ? Counter(name, count, 0, full, change, true) : null;
            tile.Corners = below == null ? new CornerRadius(Skin.Radius) : new CornerRadius(Skin.Radius, Skin.Radius, 0, 0);
            return Kit.Column(0, "*", tile, "Auto", below).With(cell => cell.Height = 126);
        }

        static Grid Counter(string name, int count, int least, bool full, Action<int> change, bool accent = false)
        {
            var look = accent ? Look.Accent : Look.Dialog;
            var row = Kit.Row(accent ? 1 : 2, "*", new Tile(Kit.Icon("minus", 20), () => change(-1), look).Named(Lang.T("Уменьшить количество") + ": " + name).Off(count <= least),
                accent ? (object)50 : 64, Kit.Label(count.ToString(), accent ? "Accent" : "DialogTile", accent ? "White" : null).With(box => box.CornerRadius = new CornerRadius(0)),
                "*", new Tile(Kit.Icon("plus", 20), () => change(1), look).Named(Lang.T("Увеличить количество") + ": " + name).Off(full));
            foreach (var tile in row.Children.OfType<Tile>()) { tile.Padding = new Thickness(0); tile.MinHeight = 50; }
            ((Tile)row.Children[0]).Corners = accent ? new CornerRadius(0, 0, 0, Skin.Radius) : new CornerRadius(Skin.Radius, 0, 0, Skin.Radius);
            ((Tile)row.Children[row.Children.Count - 1]).Corners = accent ? new CornerRadius(0, 0, Skin.Radius, 0) : new CornerRadius(0, Skin.Radius, Skin.Radius, 0);
            return row;
        }

        static UniformGrid PickGrid(IEnumerable<FrameworkElement> tiles, int columns = 3)
        {
            var grid = new UniformGrid { Columns = columns, Margin = new Thickness(-4) };
            foreach (var tile in tiles) { tile.Margin = new Thickness(4); grid.Children.Add(tile); }
            return grid;
        }

        static FrameworkElement PickFooter(decimal? total, FrameworkElement middle, string yes, bool off, Action cancel, Action confirm)
        {
            return Kit.Row(Skin.Gap, "*", Kit.Row(8, "Auto", Kit.Text(Lang.T("Итого"), 15, "Muted"), "*", Kit.Text(total == null ? "—" : Format.Money(total.Value), 20, null, true)), "Auto", middle,
                130, new Tile(Lang.T("Отменить"), cancel, Look.Red).Size(16), "Auto", new Tile(yes, confirm, Look.Green).Size(16).Off(off).With(tile => tile.MinWidth = 170));
        }

        // ---- sizes ----

        void ChooseSizes(Dish dish)
        {
            var one = replacement != null;
            var counts = dish.Sizes.ToDictionary(size => size.Id, size => 0);
            var dialog = new Dialog(shell, dish.Name) { Width = 680, Lives = false };
            Func<Variant, decimal> price = size => Cart.Discounted(size.Price, dish);
            dialog.Body = () => Kit.Stack(12, Kit.Text(Lang.T(one ? "Выберите размер" : "Выберите размер и количество"), 15, "Muted"), PickGrid(dish.Sizes.Select(size =>
            {
                var left = Cart.Left(dish, size);
                var count = counts[size.Id];
                var note = left == 0 ? Lang.T("Нет в наличии") : left != null && count >= left ? Lang.T("Осталось") + ": " + left : count > 1 ? count + " × " + Format.Money(price(size)) + " = " + Format.Money(price(size) * count) : Format.Money(price(size));
                return PickTile(size.Name, note, count, one, left != null && count >= left, left == 0, !one, by =>
                {
                    if (one) { dialog.Close(); AddDish(dish, size); return; }
                    counts[size.Id] = Math.Max(0, Math.Min(left ?? 999, count + by));
                    dialog.Draw();
                });
            })));
            if (!one)
            {
                dialog.Footer = () =>
                {
                    var portions = counts.Values.Sum();
                    return PickFooter(dish.Sizes.Sum(size => price(size) * counts[size.Id]), null, Lang.T("Добавить") + (portions > 0 ? " · " + portions + " " + Lang.T("шт.") : ""), portions == 0, dialog.Close, () =>
                    {
                        dialog.Close();
                        foreach (var size in dish.Sizes.Where(size => counts[size.Id] > 0)) AddDish(dish, size, null, null, counts[size.Id]);
                    });
                };
            }
            dialog.Open();
        }

        // ---- additions ----

        /// <param name="editing">The line is in the draft already: only its additions change.</param>
        void ChooseModifiers(CartLine line, bool editing, Action<Choices, Variant, int> done)
        {
            var dish = line.Dish;
            var variant = line.Variant;
            var picksVariant = dish.Sizes.Length > 0 && line.OrderItemId == null && line.Set == null && !dish.IsWeighted;
            var portions = !editing && line.Set == null && replacement == null;
            var quantity = 1;
            var selected = new Dictionary<string, int>();
            foreach (var option in line.Choices == null ? new List<Modifier>() : line.Choices.Modifiers) selected[option.OptionId] = option.Quantity;
            var excluded = new HashSet<string>(line.Choices == null ? new string[0] : line.Choices.Excluded.Select(item => item.Id));
            DishModifiers data = null;
            string problem = null;
            var loading = false;
            var asked = 0;
            var dialog = new Dialog(shell, dish.Name + " — " + Lang.T("модификаторы")) { Width = 680, Lives = false };
            Func<ModifierOption, int> count = option => { int now; return selected.TryGetValue(option.Id, out now) ? now : 0; };
            Func<ModifierGroup, int> inGroup = group => group.Options.Sum(count);

            Action load = null;
            load = async () =>
            {
                if (picksVariant && variant == null) return;
                var number = ++asked;
                loading = true;
                problem = null;
                if (dialog.IsOpen) dialog.Draw();
                try
                {
                    var answer = await Modifiers(dish.Id, variant == null ? null : variant.Id, true);
                    if (number != asked) return;
                    data = answer;
                    // What another size does not have is dropped.
                    var known = new HashSet<string>(answer.Groups.SelectMany(group => group.Options).Select(option => option.Id));
                    foreach (var id in selected.Keys.Where(id => !known.Contains(id)).ToList()) selected.Remove(id);
                    excluded.RemoveWhere(id => answer.ExcludableIngredients.All(item => item.Id != id));
                }
                catch (ServerException error) { if (number != asked) return; problem = error.Message; }
                loading = false;
                if (dialog.IsOpen) dialog.Draw();
            };

            Func<Choices> choices = () => new Choices
            {
                Modifiers = data == null ? new List<Modifier>() : data.Groups.SelectMany(group => group.Options).Where(option => count(option) > 0)
                    .Select(option => new Modifier { OptionId = option.Id, Quantity = count(option), Name = option.Name, Price = option.Price, ReplacesIngredientName = option.ReplacesIngredientName }).ToList(),
                Excluded = data == null ? new List<Named>() : data.ExcludableIngredients.Where(item => excluded.Contains(item.Id)).ToList(),
            };
            Func<ModifierOption, IEnumerable<string>, bool> conflicts = (option, skip) => !string.IsNullOrEmpty(option.ReplacesIngredientId) && data.Groups.SelectMany(group => group.Options)
                .Any(other => other.Id != option.Id && !skip.Contains(other.Id) && count(other) > 0 && other.ReplacesIngredientId == option.ReplacesIngredientId);

            dialog.Body = () =>
            {
                var parts = new List<UIElement>();
                if (picksVariant)
                {
                    parts.Add(Kit.Stack(8, Kit.Text(Lang.T("Размер"), 16, null, true), PickGrid(dish.Sizes.Select(size =>
                    {
                        var none = Cart.Left(dish, size) == 0;
                        return PickTile(size.Name, none ? Lang.T("Нет в наличии") : Format.Money(Cart.Discounted(size.Price, dish)), variant != null && variant.Id == size.Id ? 1 : 0, true, false, none, false, by =>
                        {
                            variant = size;
                            quantity = Math.Max(1, Math.Min(quantity, Cart.Left(dish, size) ?? quantity));
                            load();
                        });
                    }))));
                    if (variant == null) parts.Add(Kit.Text(Lang.T("Выберите размер, чтобы настроить добавки."), 15, "Muted"));
                }
                else if (variant != null) parts.Add(Kit.Text(Lang.T("Размер") + ": " + variant.Name, 15, "Soft"));
                if (problem != null) parts.Add(Kit.Stack(10, Kit.Wrap(Lang.T(problem), 15, "Error"), new Tile(Lang.T("Повторить"), load, Look.Dialog).Wide(180).With(tile => tile.HorizontalAlignment = HorizontalAlignment.Left)));
                else if (data == null && loading) parts.Add(Kit.Text(Lang.T("Загружаем добавки…"), 15, "Muted"));
                if (data == null) return Kit.Stack(18, parts);
                foreach (var group in data.Groups.Where(group => group.Options.Length > 0 || group.MinSelections > 0))
                {
                    var here = group;
                    var single = here.Single;
                    var full = here.MaxSelections != null && inGroup(here) >= here.MaxSelections;
                    var hint = single ? Lang.T(here.MinSelections > 0 ? "Выберите один вариант" : "По желанию")
                        : (here.MinSelections > 0 ? Lang.T("Не менее") + " " + here.MinSelections : Lang.T("По желанию")) + (here.MaxSelections == null ? "" : ", " + Lang.T("не более") + " " + here.MaxSelections);
                    var counted = here.Options.Any(option => !single && option.MaxQuantity != 1);
                    parts.Add(Kit.Stack(2, Kit.Text(here.Name, 16, null, true), Kit.Text(hint, 14, "Muted"), here.Options.Length == 0 ? (UIElement)Kit.Text(Lang.T("Нет доступных модификаторов"), 14, "Muted")
                        : PickGrid(here.Options.Select(option =>
                        {
                            var now = count(option);
                            var off = now == 0 && (single ? conflicts(option, here.Options.Select(other => other.Id)) : conflicts(option, new string[0]) || full);
                            return PickTile(string.IsNullOrEmpty(option.ReplacesIngredientName) ? option.Name : option.ReplacesIngredientName + " → " + option.Name, option.Price > 0 ? "+" + Format.Money(option.Price * Math.Max(1, now)) : null,
                                now, single || option.MaxQuantity == 1, full || now >= option.MaxQuantity, off, counted, by =>
                                {
                                    if (!single) selected[option.Id] = Math.Max(0, now + by);
                                    // The only choice of a required group cannot be taken back, just replaced by another.
                                    else if (by < 0 && here.MinSelections > 0) return;
                                    else foreach (var other in here.Options) selected[other.Id] = other.Id == option.Id && by > 0 ? 1 : 0;
                                    dialog.Draw();
                                });
                        })).With(grid => grid.Margin = new Thickness(-4, 6, -4, -4))));
                }
                if (data.ExcludableIngredients.Length > 0)
                {
                    parts.Add(Kit.Stack(8, Kit.Text(Lang.T("Убрать из блюда"), 16, null, true), PickGrid(data.ExcludableIngredients.Select(item =>
                    {
                        var gone = excluded.Contains(item.Id);
                        var name = Kit.Text(item.Name, 16).Lines(2).Centered();
                        if (gone) name.TextDecorations = TextDecorations.Strikethrough;
                        return (FrameworkElement)new Tile(name, () => { if (!excluded.Remove(item.Id)) excluded.Add(item.Id); dialog.Draw(); }, gone ? Look.Red : Look.Dialog).Named(item.Name).With(tile => tile.MinHeight = 60);
                    }))));
                }
                return Kit.Stack(18, parts);
            };
            dialog.Footer = () =>
            {
                var short_ = data == null ? null : data.Groups.FirstOrDefault(group => inGroup(group) < group.MinSelections);
                var valid = data != null && short_ == null && data.Groups.All(group => group.MaxSelections == null || inGroup(group) <= group.MaxSelections);
                var missing = picksVariant && variant == null ? Lang.T("Выберите размер") : short_ != null && !loading ? Lang.T("Выберите") + ": " + short_.Name : null;
                var left = portions && variant != null ? Cart.Left(dish, variant) : null;
                var priced = new CartLine { Dish = dish, Variant = variant, WeightGrams = line.WeightGrams, Set = line.Set, Choices = choices(), Quantity = portions ? quantity : line.Quantity, Recorded = line.Recorded };
                return PickFooter(data == null ? (decimal?)null : priced.Amounts().Final,
                    portions && missing == null ? Counter(Lang.T("Порций"), quantity, 1, left != null && quantity >= left, by => { quantity = Math.Max(1, quantity + by); dialog.Draw(); }).With(row => row.Width = 190) : null,
                    missing ?? Lang.T(editing ? "Сохранить" : "Добавить"), !valid || loading || missing != null || (left != null && quantity > left), dialog.Close, () => { var chosen = choices(); dialog.Close(); done(chosen, variant, quantity); });
            };
            dialog.Open();
            load();
        }

        // ---- a dish sold by weight ----

        void ChooseWeight(Dish dish)
        {
            const int most = 99990;
            var volume = dish.WeightedMeasure == "volume";
            var weight = 500;
            NumberPad pad = null;
            var dialog = new Dialog(shell, dish.Name) { Width = 560, Lives = false };
            Action<string> typed = text => { int now; weight = int.TryParse(text, out now) ? now : 0; dialog.Draw(); };
            Action<int> set = value => { weight = Math.Max(0, Math.Min(most, value)); pad = new NumberPad(weight.ToString(), typed, false, 5); dialog.Draw(); };
            pad = new NumberPad(weight.ToString(), typed, false, 5);
            dialog.Keys = key => { if (key != Key.Enter) return pad.Key(key); if (weight > 0) confirm(); return true; };
            void confirm() { dialog.Close(); AddDish(dish, null, weight); }
            dialog.Body = () => Kit.Stack(12, Kit.Text(Lang.T(volume ? "Объём, мл" : "Вес, г"), 15, "Muted"),
                Kit.Reuse(pad).With(field => field.Height = shell.PadHeight(380, 420)),
                Kit.Joined(new[] { -100, -50, 50, 100, 200 }.SelectMany(step => new object[] { "*", new Tile((step > 0 ? "+" : "−") + Math.Abs(step), () => set(weight + step), Look.Dialog) }).ToArray()),
                Kit.Pair(Lang.T("Стоимость"), Format.Money(new CartLine { Dish = dish, WeightGrams = weight }.Amounts().Final), 18, null, true));
            dialog.Footer = () => Dialog.Buttons("Отменить", dialog.Close, "Добавить", confirm, Look.Green, weight <= 0);
            dialog.Open();
        }

        // ---- sets ----

        void ChooseSet()
        {
            var sets = Menu.Dishes.Where(dish => dish.IsSet).OrderBy(dish => !dish.IsAvailable).ToList();
            var dialog = new Dialog(shell, Lang.T("Сеты")) { Width = 720, Lives = false };
            dialog.Body = () => Kit.Stack(8, sets.Select(set => (UIElement)Kit.Box(Kit.Row(Skin.Gap,
                "*", Kit.Stack(3, Kit.Text(set.Name, 17, null, true).Lines(2), Kit.Text((set.SetComponents ?? new SetPart[0]).Length + " " + Lang.T("блюд") + " · " + (set.IsAvailable ? Format.Money(Cart.Discounted(set.Price, set)) : Lang.T("Недоступно")), 15, "Muted")),
                120, new Tile(Lang.T("Состав"), () => { dialog.Close(); ConfigureSet(set); }).Off(!set.IsAvailable),
                130, new Tile(Lang.T("Добавить"), () => { dialog.Close(); AddSet(set, Cart.Parts(set)); }, Look.Accent).Off(!set.IsAvailable)), "DialogTile", 14).With(box => box.Padding = new Thickness(14, 10, 10, 10))));
            dialog.Open();
        }

        void ConfigureSet(Dish set)
        {
            var parts = Cart.Parts(set);
            var dialog = new Dialog(shell, Lang.T("Настроить сет")) { Width = 720, Lives = false };
            Func<decimal> price = () => new CartLine { Dish = set, Set = parts }.Amounts().Final;
            dialog.Body = () =>
            {
                var usual = Cart.Discounted(set.Price, set);
                var old = usual != price() ? Kit.Text(Format.Money(usual), 15, "Muted").With(text => text.TextDecorations = TextDecorations.Strikethrough) : null;
                return Kit.Stack(12, Kit.Row(10, "*", Kit.Text(set.Name, 18, null, true), "Auto", old, "Auto", Kit.Text(Format.Money(price()), 18, null, true)),
                    Kit.Text(Lang.T("Состав сета") + " (" + parts.Count + ")", 15, "Muted"),
                    Kit.Stack(6, parts.Select(part =>
                    {
                        var changed = part.Action != "default";
                        var name = Kit.Text(part.OriginalName + (part.Quantity > 1 ? " ×" + part.Quantity : ""), 16, changed ? "Muted" : null);
                        if (changed) name.TextDecorations = TextDecorations.Strikethrough;
                        var delta = part.Action == "replaced" && part.FinalPrice != null ? (part.FinalPrice.Value - part.OriginalPrice) * part.Quantity : 0;
                        var now = part.Action == "replaced" ? Kit.Text("→ " + part.FinalName + (delta == 0 ? "" : " · " + (delta > 0 ? "+" : "−") + Format.Money(Math.Abs(delta))), 15, "Link") : null;
                        Func<string, Action, Tile> tile = (label, click) => new Tile(Lang.T(label), click).With(made => made.MinWidth = 110);
                        return (UIElement)Kit.Box(Kit.Row(8, "*", Kit.Stack(2, name, now).With(names => names.VerticalAlignment = VerticalAlignment.Center),
                            "Auto", changed ? tile(part.Action == "removed" ? "Вернуть" : "Отменить", () => { Reset(part); dialog.Draw(); }) : part.Replaceable ? tile("Заменить", () => ReplacePart(part, dialog.Draw)) : null,
                            "Auto", !changed && part.Removable ? tile("Убрать", () => { part.Action = "removed"; dialog.Draw(); }) : null), "DialogTile", 14).With(box => { box.Padding = new Thickness(14, 6, 6, 6); box.MinHeight = 64; });
                    })));
            };
            dialog.Footer = () => Dialog.Buttons("Отменить", dialog.Close, Lang.T("Добавить") + " · " + Format.Money(price()), () => { dialog.Close(); AddSet(set, parts); }, Look.Green, parts.All(part => part.Action == "removed"));
            dialog.Open();
        }

        static void Reset(SetChoice part) { part.Action = "default"; part.FinalDishId = part.FinalVariantId = part.FinalName = null; part.FinalPrice = null; }

        void ReplacePart(SetChoice part, Action done)
        {
            var dialog = new Dialog(shell, Lang.T("Выберите замену")) { Width = 860, Lives = false, Fixed = true };
            var inCategory = "all";
            var pager = new PagedGrid.Pager();
            var search = Kit.Input("", text => dialog.Draw());
            var field = Kit.Hinted(search, Lang.T("Поиск блюда"));
            Action<Dish, Variant> pick = (dish, size) =>
            {
                part.Action = "replaced";
                part.FinalDishId = dish.Id;
                part.FinalVariantId = size == null ? null : size.Id;
                part.FinalName = size == null ? dish.Name : dish.Name + " " + size.Name;
                part.FinalPrice = size == null ? dish.Price : size.Price;
                dialog.Close();
                done();
            };
            dialog.Body = () =>
            {
                var query = search.Text.Trim().ToLowerInvariant();
                var dishes = Dishes(query.Length > 0 || inCategory == "all" ? null : inCategory, query).Where(dish => dish.IsAvailable).ToList();
                var category = Menu.Categories.FirstOrDefault(known => known.Id == inCategory);
                var cells = dishes.Select(dish => (Func<double, double, Tile>)((w, h) => new Tile(Kit.Stack(4, Kit.Text(dish.Name, 15).Lines(2).Centered(), Kit.Text((dish.Sizes.Length > 0 ? Lang.T("от") + " " : "") + Format.Money(Cart.LowestPrice(dish)), 14, "Muted").Centered()), () =>
                {
                    if (dish.Sizes.Length == 0) { pick(dish, null); return; }
                    Dialog.Choose(shell, "Выберите размер", dish.Sizes.Where(size => Cart.Left(dish, size) != 0), size => size.Name + " · " + Format.Money(size.Price), size => false, size => pick(dish, size));
                }, Look.Dialog).Named(dish.Name).Off(SoldOut(dish)))).ToList();
                return Kit.Column(Skin.Gap, "Auto", Kit.Text(Lang.T("вместо") + ": " + part.OriginalName, 15, "Muted"),
                    "Auto", Kit.Row(Skin.Gap, "*", Kit.Reuse(field), 260, new Tile(category == null ? Lang.T("Все блюда") : category.Title, () => Dialog.Choose(shell, "Меню",
                        new[] { new Category { Id = "all", Name = Lang.T("Все блюда") } }.Concat(Menu.Categories.Where(known => Dishes(known.Id, null).Count > 0)), known => known.Title, known => known.Id == inCategory, known => { inCategory = known.Id; dialog.Draw(); }), Look.Dialog)),
                    shell.PadHeight(420, 260), cells.Count == 0 ? (FrameworkElement)Kit.Empty(Lang.T("Ничего не найдено")) : new PagedGrid(cells, 4, 90, pager.For(inCategory + ":" + query)));
            };
            dialog.Open();
        }

        // ---- packaging ----

        sealed class PackagingOption { public string Id { get; set; } public string Name { get; set; } public string Unit { get; set; } }
        sealed class PackagingChoice { public string IngredientId { get; set; } public decimal Quantity { get; set; } }
        sealed class PackagingAnswer { public PackagingOption[] Options { get; set; } public PackagingChoice[] Selected { get; set; } }

        /// <summary>«Упаковать»: which containers and bags the dishes go into; they are written off the stock. Several dishes — into one.</summary>
        void Pack(Order order, List<OrderItem> items)
        {
            if (items.Count == 0) return;
            PackagingAnswer data = null;
            var counts = new Dictionary<string, int>();
            var limit = 10 * items.Count;
            var dialog = new Dialog(shell, Lang.T(items.Count > 1 ? "Упаковать вместе" : "Упаковать")) { Lives = false };
            dialog.Body = () =>
            {
                var total = counts.Values.Sum();
                return Kit.Stack(14, ItemRows(items), Kit.Line(), data == null ? dialog.Busy ? Kit.Spinner(28) : null
                    : data.Options.Length == 0 ? (UIElement)Kit.Wrap(Lang.T("Упаковки не заведены. Добавьте их в админке: Меню → Упаковки. Блюдо будет отмечено упакованным без списания."), 15, "Soft")
                    : Kit.Stack(8, data.Options.Select(option =>
                    {
                        int count;
                        counts.TryGetValue(option.Id, out count);
                        return (UIElement)Kit.Row(12, "*", Kit.Text(option.Name + " · " + option.Unit, 16), 190, Counter(option.Name, count, 0, total >= limit, by => { counts[option.Id] = Math.Max(0, count + by); dialog.Draw(); }));
                    })),
                    total < limit || data == null || data.Options.Length == 0 ? null : Kit.Text(Lang.T("Не больше") + " " + limit + " " + Lang.T(items.Count > 1 ? "упаковок на отмеченные блюда" : "упаковок на блюдо"), 14, total > limit ? "Error" : "Muted"));
            };
            Action load = () => dialog.Run(async () =>
            {
                var answer = await server.Get<PackagingAnswer>("orders/" + order.Id + "/items-packaging?itemIds=" + string.Join(",", items.Select(item => item.Id)));
                answer.Options = answer.Options ?? new PackagingOption[0];
                foreach (var chosen in answer.Selected ?? new PackagingChoice[0]) counts[chosen.IngredientId] = (int)Math.Round(chosen.Quantity);
                data = answer;
            });
            dialog.Footer = () => data == null && !dialog.Busy ? Dialog.Buttons("Отмена", dialog.Close, "Повторить", load) : Dialog.Buttons("Отмена", dialog.Close, "Упаковать", () => dialog.Run(async () =>
            {
                store.Put(await server.Patch<Order>("orders/" + order.Id + "/items-service", new Body().With("itemIds", items.Select(item => item.Id).ToList()).With("packed", true)
                    .With("packaging", data.Options.Where(option => counts.ContainsKey(option.Id) && counts[option.Id] > 0).Select(option => new Body().With("ingredientId", option.Id).With("quantity", counts[option.Id])).ToList())));
                Finish(dialog, ItemsLabel(items) + ": " + Lang.T("упаковано"));
            }), Look.Accent, data == null || counts.Values.Sum() > limit);
            dialog.Open();
            load();
        }

        // ---- a refund, on request ----

        sealed class RefundQuote { public decimal Amount { get; set; } public PaymentPart[] PaymentParts { get; set; } public string Version { get; set; } }

        /// <param name="chosen">null — all that is left of the order.</param>
        internal void AskForRefund(Order order, OrderItem chosen)
        {
            var eligible = order.Items.Where(item => !item.Inactive && item.Quantity > (item.RefundedQuantity ?? 0)).ToList();
            var item = chosen;
            var quantity = 1;
            var requestId = NewKey();
            RefundQuote quote = null;
            string problem = null;
            var asked = 0;
            var dialog = new Dialog(shell, Lang.T("Запросить возврат")) { Width = 600, Lives = false };
            var reason = Kit.Input("", text => dialog.Draw());
            reason.MaxLength = 300;
            var field = Kit.Hinted(reason, Lang.T("Причина возврата"));
            Action load = async () =>
            {
                var number = ++asked;
                quote = null;
                problem = null;
                requestId = NewKey();
                if (dialog.IsOpen) dialog.Draw();
                try
                {
                    var answer = await server.Post<RefundQuote>("order-refunds/orders/" + order.Id + "/quote", new Body().With("itemId", item == null ? null : item.Id).With("quantity", item == null ? null : (object)quantity), true);
                    if (number == asked) quote = answer;
                }
                catch (ServerException error) { if (number == asked) problem = error.Message; }
                if (number == asked && dialog.IsOpen) dialog.Draw();
            };
            dialog.Body = () =>
            {
                var most = item == null ? 0 : item.Quantity - (item.RefundedQuantity ?? 0);
                return Kit.Stack(16, Kit.Stack(8, Kit.Text(Lang.T("Что вернуть"), 14, "Muted"),
                        Kit.Drop(item == null ? Lang.T("Весь остаток заказа") : item.Title, () => Dialog.Choose(shell, "Что вернуть", new OrderItem[] { null }.Concat(eligible),
                            option => option == null ? Lang.T("Весь остаток заказа") : option.Title, option => option == item, option => { item = option; quantity = 1; load(); }), Look.Dialog)),
                    item == null ? null : Kit.Row(12, "*", Kit.Text(Lang.T("Количество для возврата") + " · " + Lang.T("доступно") + " " + most, 15), 190, Counter(Lang.T("Количество для возврата"), quantity, 1, quantity >= most, by => { quantity += by; load(); })),
                    Kit.Reuse(field),
                    problem != null ? Kit.Wrap(Lang.T(problem), 15, "Error") : quote == null ? (UIElement)Kit.Text(Lang.T("Рассчитываем сумму возврата…"), 15, "Muted")
                        : Kit.Stack(6, new UIElement[] { Kit.Pair(Lang.T("К возврату"), Format.Money(quote.Amount), 18, null, true) }.Concat((quote.PaymentParts ?? new PaymentPart[0]).GroupBy(part => part.Method)
                            .Select(same => (UIElement)Kit.Pair(Format.Method(same.Key), Format.Money(same.Sum(part => part.Amount)))))));
            };
            dialog.Footer = () => Dialog.Buttons("Отмена", dialog.Close, "Запросить возврат", () => dialog.Run(async () =>
            {
                await server.Post("order-refunds/orders/" + order.Id + "/request", new Body().With("itemId", item == null ? null : item.Id).With("quantity", item == null ? null : (object)quantity)
                    .With("reason", reason.Text.Trim()).With("requestId", requestId).With("quoteVersion", quote.Version), true);
                Finish(dialog, "Заявка на возврат отправлена");
            }), Look.Accent, quote == null || reason.Text.Trim().Length == 0);
            dialog.Open();
            load();
        }
    }
}
