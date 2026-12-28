using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Shapes;

namespace EduPos.Till
{
    /// <summary>
    /// What is asked about a dish before it goes to the order: the size, the additions, the weight, the parts of a set, the
    /// packaging (frontend/src/features/waiter: ModifierPicker, pos/PosPick, SetSheets, WeightPickerSheet, PackagingModal).
    /// </summary>
    sealed partial class Terminal
    {
        /// <summary>A tile to pick: a touch adds one. The picked one is blue and, unless it is taken only once, carries − N +.</summary>
        /// <param name="photo">The address of its picture, when it has one.</param>
        FrameworkElement PickTile(string name, UIElement note, int count, bool once, bool full, bool off, bool counted, Action<int> change, string photo = null)
        {
            var on = count > 0;
            var picture = string.IsNullOrEmpty(photo) ? null : Pictures.Rounded(server.Address, photo, 80);
            var tile = new Tile(Kit.Stack(4, picture, Kit.Text(name).Lead(1.2).Lines(3).Centered(), note), () => change(once && on ? -1 : 1), on ? Look.Accent : Look.Dialog).Named(name).Off(off || (on && !once && full)).Square();
            tile.MinHeight = 0;
            tile.Padding = new Thickness(12, 8, 12, 8);
            if (picture != null) tile.HorizontalContentAlignment = HorizontalAlignment.Stretch;
            // A picked one that has run out keeps its white text.
            if (on) tile.Fill(Skin.Of("Accent"), null, false);
            var below = on && !once ? Counter(name, count, 0, full, change) : null;
            return new Border { Background = Skin.Of(on ? "Accent" : "DialogTile"), MinHeight = counted ? 124 : 76, Child = Kit.Column(0, "*", tile, "Auto", below) };
        }

        /// <summary>The small text of a tile to pick.</summary>
        static TextBlock PickNote(string text, bool on = false) { return Kit.Text(text, 14, on ? "WhiteMeta" : "Muted").Lead(1.2).Centered().With(note => note.FontWeight = FontWeights.Normal); }

        /// <summary>− N + in one bar 48 high.</summary>
        /// <param name="alone">Not at the bottom of a picked tile, but a block of its own.</param>
        static FrameworkElement Counter(string name, int count, int least, bool full, Action<int> change, bool alone = false)
        {
            var ink = alone ? "Ink" : "White";
            Func<string, string, bool, int, Tile> step = (sign, label, off, by) => new Tile(Kit.Text(sign, 24, null, true).Lead(1), () => change(by), Look.Bare).Named(Lang.T(label) + ": " + name).Off(off)
                .With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(0); tile.Square().Inks(ink).Backs(null, "CountHover").Fades(.4); });
            var row = Kit.Row(0, "*", step("−", "Уменьшить количество", count <= least, -1), "*", Kit.Text(count.ToString(), 18, ink, true).Centered(), "*", step("+", "Увеличить количество", full, 1));
            return new Border { Height = alone ? Skin.Bar : 48, Background = Skin.Of(alone ? "DialogTile" : "Count"), CornerRadius = new CornerRadius(alone ? 6 : 0), Child = row };
        }

        /// <summary>Tiles of a choice: as many in a row as fit at 170 each, with a hairline between them.</summary>
        static Cells PickGrid(IEnumerable<FrameworkElement> tiles) { return new Cells(0, tiles, 2, 170, 0, true); }

        static FrameworkElement PickFooter(decimal? total, FrameworkElement middle, string yes, bool off, Action cancel, Action confirm)
        {
            Func<Tile, Tile> wide = tile => tile.With(made => made.MinWidth = 150);
            return Kit.Row(Skin.Gap, "*", Kit.Side(6, Kit.Text(Lang.T("Итого"), 16, "Muted"), Kit.Text(total == null ? "—" : Format.Money(total.Value), 18, "Ink", true)), 156, middle,
                "Auto", wide(new Tile(Lang.T("Отменить"), cancel, Look.Red)), "Auto", wide(new Tile(yes, confirm, Look.Green)).Off(off));
        }

        // ---- sizes ----

        void ChooseSizes(Dish dish)
        {
            var one = replacement != null;
            if (one) { ChooseOneSize(dish, size => AddDish(dish, size)); return; }
            var counts = dish.Sizes.ToDictionary(size => size.Id, size => 0);
            var dialog = new Dialog(shell, dish.Name) { Width = Dialog.Double, Lives = false };
            Func<Variant, decimal> price = size => Cart.Discounted(size.Price, dish);
            dialog.Body = () => Kit.Stack(8, Kit.Text(Lang.T("Выберите размер и количество"), 14, "Muted").With(Kit.Medium), PickGrid(dish.Sizes.Select(size =>
            {
                var left = Cart.Left(dish, size);
                var count = counts[size.Id];
                var full = left != null && count >= left;
                UIElement note = PickNote(left == 0 ? Lang.T("Нет в наличии") : full ? Lang.T("Осталось") + ": " + left : Format.Money(price(size)), count > 0);
                if (!full && count > 1) note = Kit.Side(0, PickNote(count + " × " + Format.Money(price(size)) + " = ", true), PickNote(Format.Money(price(size) * count), true).With(sum => sum.FontWeight = FontWeights.SemiBold)).With(line => line.HorizontalAlignment = HorizontalAlignment.Center);
                return PickTile(size.Name, note, count, false, full, left == 0, true, by => { counts[size.Id] = Math.Max(0, Math.Min(left ?? 999, count + by)); dialog.Draw(); });
            }))).At(0, 8, 0, 8);
            dialog.Footer = () =>
            {
                var portions = counts.Values.Sum();
                return PickFooter(dish.Sizes.Sum(size => price(size) * counts[size.Id]), null, Lang.T("Добавить") + (portions > 0 ? " · " + portions + " " + Lang.T("шт.") : ""), portions == 0, dialog.Close, () =>
                {
                    dialog.Close();
                    foreach (var size in dish.Sizes.Where(size => counts[size.Id] > 0)) AddDish(dish, size, null, null, counts[size.Id]);
                });
            };
            dialog.Open();
        }

        /// <summary>One touch on a size takes it: for the replacement of a rejected dish.</summary>
        void ChooseOneSize(Dish dish, Action<Variant> done)
        {
            var dialog = new Dialog(shell, dish.Name) { Width = Dialog.Double, Lives = false };
            dialog.Body = () => Kit.Stack(8, Kit.Text(Lang.T("Выберите размер"), 14, "Muted").With(Kit.Medium), PickGrid(dish.Sizes.Select(size =>
            {
                var none = Cart.Left(dish, size) == 0;
                return PickTile(size.Name, PickNote(none ? Lang.T("Нет в наличии") : Format.Money(Cart.Discounted(size.Price, dish))), 0, true, false, none, false, by => { dialog.Close(); done(size); });
            }))).At(0, 8, 0, 8);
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
            // Until something is changed, a new dish shows what its sets choose at once.
            var untouched = !editing && line.Choices == null;
            foreach (var option in line.Choices == null ? new List<Modifier>() : line.Choices.Modifiers) selected[option.OptionId] = option.Quantity;
            var excluded = new HashSet<string>(line.Choices == null ? new string[0] : line.Choices.Excluded.Select(item => item.Id));
            DishModifiers data = null;
            string problem = null;
            var loading = false;
            var asked = 0;
            var dialog = new Dialog(shell, dish.Name + " — " + Lang.T("модификаторы")) { Width = Dialog.Double, Lives = false };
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
                    if (untouched) { selected.Clear(); foreach (var id in answer.Defaults()) selected[id] = 1; }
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
                Func<string, TextBlock> heading = text => Kit.Text(text, 15, null, true).Lead(1.4);
                if (picksVariant)
                {
                    parts.Add(Kit.Stack(8, heading(Lang.T("Размер")), PickGrid(dish.Sizes.Select(size =>
                    {
                        var none = Cart.Left(dish, size) == 0;
                        var on = variant != null && variant.Id == size.Id;
                        return PickTile(size.Name, PickNote(none ? Lang.T("Нет в наличии") : Format.Money(Cart.Discounted(size.Price, dish)), on), on ? 1 : 0, true, false, none, false, by =>
                        {
                            variant = size;
                            quantity = Math.Max(1, Math.Min(quantity, Cart.Left(dish, size) ?? quantity));
                            load();
                        });
                    }))));
                    if (variant == null) parts.Add(Edu.Small(Lang.T("Выберите размер, чтобы настроить добавки."), "EduMuted"));
                }
                else if (variant != null) parts.Add(Edu.Small(Lang.T("Размер") + ": " + variant.Name));
                if (problem != null) parts.Add(Kit.Stack(8, Kit.Wrap(Lang.T(problem), 15).Lead(1.4), Edu.Btn("Повторить", load, Look.Second).With(tile => { tile.HorizontalAlignment = HorizontalAlignment.Left; tile.MinHeight = 40; tile.FontSize = 14; tile.Padding = new Thickness(16, 0, 16, 0); })));
                else if (data == null && loading) parts.Add(Edu.Small(Lang.T("Загружаем добавки…"), "EduMuted"));
                if (data == null) return Kit.Stack(20, parts);
                foreach (var group in data.Groups.Where(group => group.Options.Length > 0 || group.MinSelections > 0))
                {
                    var here = group;
                    var single = here.Single;
                    var full = here.MaxSelections != null && inGroup(here) >= here.MaxSelections;
                    var hint = single ? Lang.T(here.MinSelections > 0 ? "Выберите один вариант" : "По желанию")
                        : (here.MinSelections > 0 ? Lang.T("Не менее") + " " + here.MinSelections : Lang.T("По желанию")) + (here.MaxSelections == null ? "" : ", " + Lang.T("не более") + " " + here.MaxSelections);
                    var counted = here.Options.Any(option => !single && option.MaxQuantity != 1);
                    parts.Add(Kit.Stack(0, heading(here.Name), Edu.Small(hint, "EduMuted"), here.Options.Length == 0 ? (UIElement)Edu.Small(Lang.T("Нет доступных модификаторов"), "EduMuted").At(0, 8, 0, 0)
                        : PickGrid(here.Options.Select(option =>
                        {
                            var now = count(option);
                            var off = now == 0 && (single ? conflicts(option, here.Options.Select(other => other.Id)) : conflicts(option, new string[0]) || full);
                            return PickTile(string.IsNullOrEmpty(option.ReplacesIngredientName) ? option.Name : option.ReplacesIngredientName + " → " + option.Name, option.Price > 0 ? PickNote("+" + Format.Money(option.Price * Math.Max(1, now)), now > 0) : null,
                                now, single || option.MaxQuantity == 1, full || now >= option.MaxQuantity, off, counted, by =>
                                {
                                    untouched = false;
                                    if (!single) selected[option.Id] = Math.Max(0, now + by);
                                    // The only choice of a required group cannot be taken back, just replaced by another.
                                    else if (by < 0 && here.MinSelections > 0) return;
                                    else foreach (var other in here.Options) selected[other.Id] = other.Id == option.Id && by > 0 ? 1 : 0;
                                    dialog.Draw();
                                }, option.ImageUrl);
                        })).At(0, 8, 0, 0)));
                }
                if (data.ExcludableIngredients.Length > 0)
                {
                    parts.Add(Kit.Stack(8, heading(Lang.T("Убрать из блюда")), PickGrid(data.ExcludableIngredients.Select(item =>
                    {
                        var gone = excluded.Contains(item.Id);
                        var name = Kit.Text(item.Name).Lead(1.2).Lines(3).Centered();
                        if (gone) name.TextDecorations = TextDecorations.Strikethrough;
                        return (FrameworkElement)new Tile(name, () => { if (!excluded.Remove(item.Id)) excluded.Add(item.Id); dialog.Draw(); }, gone ? Look.Red : Look.Dialog).Named(item.Name).Square().With(tile => { tile.MinHeight = 60; tile.Padding = new Thickness(12, 8, 12, 8); });
                    }))));
                }
                return Kit.Stack(20, parts);
            };
            dialog.Footer = () =>
            {
                var short_ = data == null ? null : data.Groups.FirstOrDefault(group => inGroup(group) < group.MinSelections);
                var valid = data != null && short_ == null && data.Groups.All(group => group.MaxSelections == null || inGroup(group) <= group.MaxSelections);
                var missing = picksVariant && variant == null ? Lang.T("Выберите размер") : short_ != null && !loading ? Lang.T("Выберите") + ": " + short_.Name : null;
                var left = portions && variant != null ? Cart.Left(dish, variant) : null;
                var priced = new CartLine { Dish = dish, Variant = variant, WeightGrams = line.WeightGrams, Set = line.Set, Choices = choices(), Quantity = portions ? quantity : line.Quantity, Recorded = line.Recorded };
                return PickFooter(data == null ? (decimal?)null : priced.Amounts().Final,
                    portions && missing == null ? Counter(Lang.T("Порций"), quantity, 1, left != null && quantity >= left, by => { quantity = Math.Max(1, quantity + by); dialog.Draw(); }, true) : null,
                    missing ?? Lang.T(editing ? "Сохранить" : "Добавить"), !valid || loading || missing != null || (left != null && quantity > left), dialog.Close, () => { var chosen = choices(); dialog.Close(); done(chosen, variant, quantity); });
            };
            dialog.Open();
            load();
        }

        // ---- a dish sold by weight ----

        /// <summary>Two wheels — kilograms and grams — with steps under them.</summary>
        void ChooseWeight(Dish dish)
        {
            const int step = 10, large = 1000, mostLarge = 99, most = mostLarge * large + large - step;
            var volume = dish.WeightedMeasure == "volume";
            var weight = 500;
            var dialog = new Dialog(shell, null) { Bare = true, Sheet = true, Shadow = "big", Shade = "ShadeSlate", Lives = false, Pad = new Thickness(20, 20, 20, 16) };
            var price = Kit.Text("", 20, "EduText", true).Lead(1.2);
            Wheel left = null, right = null;
            var steps = new Dictionary<int, Tile>();
            Tile add = null;
            Action show = () =>
            {
                price.Text = Format.Money(new CartLine { Dish = dish, WeightGrams = weight }.Amounts().Final);
                foreach (var pair in steps) pair.Value.IsEnabled = pair.Key < 0 ? weight > 0 : weight < most;
                add.IsEnabled = weight > 0;
            };
            Action<int> set = value =>
            {
                weight = Math.Min(most, Math.Max(0, (int)Math.Round(value / (double)step, MidpointRounding.AwayFromZero) * step));
                left.Show(weight / large);
                right.Show(weight % large);
                show();
            };
            left = new Wheel(mostLarge + 1, 1, weight / large, value => { weight = value * large + weight % large; show(); }, value => set(Math.Min(mostLarge, value) * large + weight % large));
            // A typed thousand or more is the whole weight, as read from the scales: it sets the left wheel too.
            right = new Wheel(large / step, step, weight % large, value => { weight = weight / large * large + value; show(); }, value => set(value >= large ? value : weight / large * large + value));
            foreach (var by in new[] { -100, -50, 50, 100, 200 })
            {
                steps[by] = Edu.Option((by > 0 ? "+" : "−") + Math.Abs(by), Kit.Text((by > 0 ? "+" : "−") + Math.Abs(by), 0), false, () => set(weight + by)).With(tile => { tile.Padding = new Thickness(0); tile.Fades(.35); });
            }
            Edu.Flat = true;
            add = Edu.Btn("Добавить", confirm);
            Edu.Flat = false;
            void confirm() { if (weight <= 0) return; dialog.Close(); AddDish(dish, null, weight); }
            dialog.Keys = key => { if (key != Key.Enter) return false; confirm(); return true; };
            Func<string, Wheel, FrameworkElement> column = (unit, wheel) => Kit.Stack(4, Kit.Text(Lang.T(unit), 14, "EduSecond", true).Lead(20 / 14.0).Centered(), wheel);
            var close = new Tile(Kit.Icon("cross", 23, "Muted"), dialog.Close, Look.Bare).Named(Lang.T("Закрыть")).With(tile => { tile.MinHeight = 0; tile.Width = tile.Height = 44; tile.Padding = new Thickness(0); tile.Corners = new CornerRadius(22); tile.VerticalAlignment = VerticalAlignment.Top; });
            var body = Kit.Stack(0,
                Kit.Row(16, "*", Kit.Stack(4, Kit.Text(Lang.T("Весовой"), 18, "EduText", true), Kit.Text(Lang.T(volume ? "Выберите объём" : "Выберите вес"), 15, "EduMuted").Lead(1.25)), "Auto", close),
                Kit.Row(8, 150, column(volume ? "л" : "кг", left), 150, column(volume ? "мл" : "г", right)).With(row => { row.Margin = new Thickness(0, 12, 0, 0); row.HorizontalAlignment = HorizontalAlignment.Center; }),
                Kit.Row(8, steps.OrderBy(pair => pair.Key).SelectMany(pair => new object[] { "*", pair.Value }).ToArray()).At(0, 12, 0, 0),
                Edu.Card(Kit.Row(12, "*", Kit.Text(Lang.T("Стоимость"), 13, "EduMuted"), "Auto", price), new Thickness(16, 10, 16, 10), "Bg", "Clear", 6).With(card => { card.MinHeight = 62; card.Margin = new Thickness(0, 12, 0, 0); }),
                add.At(0, 16, 0, 0));
            show();
            dialog.Body = () => Kit.Reuse(body);
            dialog.Open();
        }

        // ---- sets ----

        /// <summary>The heading of a sheet: its name, the cross, a line under it.</summary>
        static FrameworkElement SheetHead(Dialog dialog, string title, string under, double gap = 2)
        {
            var cross = new Tile(Kit.Icon("x"), dialog.Close, Look.Bare).Named(Lang.T("Закрыть")).With(tile => { tile.MinHeight = 0; tile.Width = tile.Height = 28; tile.Padding = new Thickness(0); tile.Corners = new CornerRadius(8); tile.Inks("EduMuted").Backs(null, "EduBack"); });
            return Kit.Stack(gap, Kit.Row(12, "*", Kit.Text(title, 18, "EduText", true).Lead(28 / 18.0).Lines(2), "Auto", cross),
                under == null ? null : Kit.Text(under, 15, "Soft").Lead(1.4));
        }

        static Tile SheetButton(string text, Action click, bool off = false)
        {
            return Edu.Btn(text, click).Off(off).With(tile => tile.Padding = new Thickness(12, 0, 12, 0));
        }

        void ChooseSet()
        {
            var sets = Menu.Dishes.Where(dish => dish.IsSet && dish.IsAvailable).ToList();
            var chosen = sets.FirstOrDefault();
            var dialog = new Dialog(shell, null) { Bare = true, Sheet = true, Width = Dialog.Extra, Lives = false, Pad = new Thickness(16, 4, 16, 12), Most = .82 };
            dialog.Top = () => SheetHead(dialog, Lang.T("Сеты"), Lang.T("Выберите сет")).At(16, 16, 16, 8);
            dialog.Body = () => sets.Count == 0 ? (FrameworkElement)Edu.Small(Lang.T("Сетов пока нет"), "EduMuted").Centered().At(0, 32, 0, 32) : Kit.Stack(6, sets.Select(set =>
            {
                var on = set == chosen;
                var circle = new Grid { Width = 20, Height = 20, VerticalAlignment = VerticalAlignment.Center };
                circle.Children.Add(new Ellipse { Stroke = Skin.Of(on ? "White" : "EduLight"), StrokeThickness = 1 });
                if (on) circle.Children.Add(new Ellipse { Width = 10, Height = 10, Fill = Skin.Of("White") });
                var ink = on ? "White" : "EduText";
                var parts = (set.SetComponents ?? new SetPart[0]).Sum(part => part.Quantity);
                var pick = new Tile(Kit.Row(12, "Auto", circle, "*", Kit.Stack(0, Kit.Text(set.Name, 16, ink).Lead(1.4).With(Kit.Medium), Edu.Tiny(parts + " " + Lang.T("блюд"), on ? "White" : "EduMuted")), "Auto", Kit.Text(Format.Money(Cart.Discounted(set.Price, set)), 16, ink).With(Kit.Medium)),
                    () => { chosen = set; dialog.Draw(); }, on ? Look.Accent : Look.Plain).Named(set.Name).Left().With(tile => { tile.MinHeight = 56; tile.Padding = new Thickness(14, 8, 14, 8); tile.Corners = new CornerRadius(6, 0, 0, 6); });
                var look = new Tile(Kit.Icon("eye", 20), () => { dialog.Close(); ConfigureSet(set); }, on ? Look.Accent : Look.Plain).Named(Lang.T("Состав")).With(tile => { tile.Width = on ? 58 : 56; tile.Padding = new Thickness(on ? 2 : 0, 0, 0, 0); tile.Corners = new CornerRadius(0, 6, 6, 0); if (!on) tile.Inks("EduLight", "Link"); });
                return (UIElement)Kit.Row(on ? 0 : 2, "*", pick, "Auto", look);
            }));
            dialog.Footer = () => SheetButton("Добавить", () => { dialog.Close(); AddSet(chosen, Cart.Parts(chosen)); }, chosen == null);
            dialog.Open();
        }

        void ConfigureSet(Dish set)
        {
            var parts = Cart.Parts(set);
            var dialog = new Dialog(shell, null) { Bare = true, Sheet = true, Width = Dialog.Extra, Lives = false, Pad = new Thickness(16, 8, 16, 12), Most = .82 };
            Func<decimal> price = () => new CartLine { Dish = set, Set = parts }.Amounts().Final;
            Func<bool> changed = () => parts.Any(part => part.Action != "default");
            dialog.Top = () =>
            {
                var old = changed() && set.Price != price() ? Kit.Text(Format.Money(set.Price), 13, "EduLight").With(text => text.TextDecorations = TextDecorations.Strikethrough) : null;
                var card = Edu.Card(Kit.Row(12, "*", Kit.Text(set.Name, 15, "EduText", true), "Auto", Kit.Side(6, old, Kit.Text(Format.Money(price()), 15, changed() ? "Link" : "EduText", true))), new Thickness(12, 10, 12, 10), "EduBack", null, 6);
                return Kit.Stack(0, SheetHead(dialog, Lang.T("Настроить сет"), null).At(16, 16, 16, 8), card.At(16, 0, 16, 0), Edu.Said(Lang.T("Состав сета") + " (" + parts.Count + " " + Lang.T("позиций") + ")", true).At(16, 12, 16, 0));
            };
            dialog.Body = () => Kit.Stack(4, parts.Select(part =>
            {
                bool removed = part.Action == "removed", replaced = part.Action == "replaced";
                var name = Kit.Text(part.OriginalName, 16, removed ? "EduLight" : "EduText").Lead(1.4).With(Kit.Medium);
                if (removed) name.TextDecorations = TextDecorations.Strikethrough;
                var delta = replaced && part.FinalPrice != null ? (part.FinalPrice.Value - part.OriginalPrice) * part.Quantity : 0;
                var now = !replaced ? null : Kit.Side(4, Kit.Text("→ " + part.FinalName, 14, "Link").Lead(1.4).With(Kit.Medium),
                    delta == 0 ? null : Kit.Text((delta > 0 ? "+" : "−") + Format.Money(Math.Abs(delta)), 14, delta > 0 ? "EduDanger" : "EduSuccess").Lead(1.4).With(Kit.Medium)).At(0, 2, 0, 0);
                // Tiles side by side, as large as a finger: the dish and what can be done with it.
                var tiles = new List<object> { "*", new Border { Background = Skin.Of("Tile"), Padding = new Thickness(14, 8, 14, 8), MinHeight = 56, Child = Kit.Stack(0, Kit.Side(4, name, part.Quantity > 1 && !removed ? Edu.Tiny("×" + part.Quantity) : null), now).With(names => names.VerticalAlignment = VerticalAlignment.Center) } };
                Action<string, string, Action> does = (label, ink, click) => tiles.AddRange(new object[] { "Auto", new Tile(Kit.Text(Lang.T(label), 16).Lead(1.4).With(Kit.Medium), click).Named(Lang.T(label)).With(tile => { tile.MinHeight = 56; tile.Padding = new Thickness(18, 0, 18, 0); tile.Corners = new CornerRadius(0); tile.Inks(ink); }) });
                if (removed || replaced) does(removed ? "Вернуть" : "Отменить", "Link", () => { Reset(part); dialog.Draw(); });
                else
                {
                    if (part.Removable) does("Убрать", "EduDanger", () => { part.Action = "removed"; dialog.Draw(); });
                    if (part.Replaceable) does("Заменить", "Link", () => ReplacePart(part, dialog.Draw));
                }
                ((Border)tiles[1]).CornerRadius = tiles.Count == 2 ? new CornerRadius(6) : new CornerRadius(6, 0, 0, 6);
                if (tiles.Count > 2) ((Tile)tiles[tiles.Count - 1]).Corners = new CornerRadius(0, 6, 6, 0);
                return (UIElement)Kit.Row(2, tiles.ToArray()).With(row => { if (removed) row.Opacity = .6; });
            }));
            dialog.Footer = () => SheetButton(changed() ? Lang.T("Добавить") + " · " + Format.Money(price()) : "Добавить в заказ", () => { dialog.Close(); AddSet(set, parts); });
            dialog.Open();
        }

        static void Reset(SetChoice part) { part.Action = "default"; part.FinalDishId = part.FinalVariantId = part.FinalName = null; part.FinalPrice = null; }

        /// <summary>
        /// What goes into a set instead of its dish: the menu of the order screen over the whole till, one touch takes a dish
        /// (frontend/src/features/waiter/pos/PosReplaceDish.tsx).
        /// </summary>
        void ReplacePart(SetChoice part, Action done)
        {
            var dialog = new Dialog(shell, null) { Fill = true, Bare = true, Fixed = true, Lives = false, Pad = new Thickness(0) };
            var categories = new PagedGrid.Pager();
            var pages = new PagedGrid.Pager();
            var chosen = "all";
            TextBox search = null;
            FrameworkElement keys = null;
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
            Action back = () => { search = null; dialog.Draw(); };
            Action find = () =>
            {
                search = Kit.Search("", text => dialog.Draw());
                search.MaxLength = 60;
                search.Tag = "own";
                search.Starts();
                var field = search;
                keys = Keyboard.For(() => field);
                dialog.Draw();
            };
            Func<string, string, FrameworkElement> dishes = (inCategory, query) =>
            {
                var found = Dishes(inCategory == "all" ? null : inCategory, query).Where(dish => dish.IsAvailable).ToList();
                if (found.Count == 0) return Kit.Empty(Lang.T(query == null ? "В этой категории пока нет блюд" : "Ничего не найдено"));
                return new PagedGrid(DishCells(found, true, new List<CartLine>(), dish => { if (dish.Sizes.Length > 0) ChooseOneSize(dish, size => pick(dish, size)); else pick(dish, null); }), 5, 92, pages.For(inCategory + ":" + query));
            };
            dialog.Keys = key => { if (key != Key.Escape || search == null) return false; back(); return true; };
            dialog.Body = () =>
            {
                var title = Kit.Info(Kit.Text(Lang.T("Выберите замену")).With(Kit.Medium), Kit.Text(Lang.T("вместо") + ": " + part.OriginalName, 13, "Muted"));
                FrameworkElement all;
                if (search != null)
                {
                    var field = search;
                    var top = Kit.Row(Skin.Gap, 116, new Tile(Lang.T("Назад"), back), 240, title, "*", Kit.Reuse(field.Parent as Grid ?? Kit.Hinted(field, Lang.T("Поиск блюда"))),
                        116, new Tile(Lang.T("Очистить"), () => { field.Text = ""; field.Focus(); }), 116, new Tile(Kit.Icon("close"), back).Named(Lang.T("Закрыть поиск")));
                    all = Kit.Column(Skin.Gap, "Auto", top, "*", dishes("all", field.Text.Trim().ToLowerInvariant()), "Auto", Kit.Reuse(keys));
                }
                else
                {
                    var shown = Menu.Categories.Where(known => Dishes(known.Id, null).Any(dish => dish.IsAvailable)).ToList();
                    var now = shown.FirstOrDefault(known => known.Id == chosen);
                    var cells = new List<Func<double, double, Tile>> { (w, h) => CategoryTile(Lang.T("Все блюда"), now == null, () => { chosen = "all"; dialog.Draw(); }) };
                    foreach (var known in shown) { var one = known; cells.Add((w, h) => CategoryTile(one.Title, now == one, () => { chosen = one.Id; dialog.Draw(); })); }
                    var top = Kit.Row(Skin.Gap, 116, new Tile(Lang.T("Назад"), dialog.Close), "*", title, 116, new Tile(Kit.Icon("search"), find).Named(Lang.T("Поиск блюда")));
                    all = Kit.Column(Skin.Gap, "Auto", top, "*", Kit.Row(Skin.Gap, "24.5*", Kit.Column(2, "Auto", Kit.Head(Lang.T("Меню")), "*", new PagedGrid(cells, 2, 92, categories)),
                        "62.5*", Kit.Column(2, "Auto", Kit.Head(now == null ? Lang.T("Все блюда") : now.Title, true), "*", dishes(now == null ? "all" : now.Id, null))));
                }
                return new Border { Background = Skin.Of("Bg"), Padding = new Thickness(Skin.Gap), Child = all };
            };
            dialog.Open();
        }

        // ---- packaging ----

        sealed class PackagingOption { public string Id { get; set; } public string Name { get; set; } public string Unit { get; set; } }
        sealed class PackagingChoice { public string IngredientId { get; set; } public decimal Quantity { get; set; } }
        sealed class PackagingAnswer { public PackagingOption[] Options { get; set; } public PackagingChoice[] Selected { get; set; } }

        /// <summary>− or a blue + at the end of a line, 52 by 52.</summary>
        static Tile StepTile(string sign, string name, bool off, Action click)
        {
            var more = sign == "+" && !off;
            return new Tile(Kit.Text(sign, 26).With(text => text.FontWeight = FontWeights.Normal), click, more ? Look.Accent : Look.Dark).Named(name).Off(off)
                .With(tile => { tile.Width = tile.Height = 52; tile.Padding = new Thickness(0); if (more) tile.Inks("Link"); });
        }

        /// <summary>«Упаковать»: which containers and bags the dishes go into; they are written off the stock. Several dishes — into one.</summary>
        void Pack(Order order, List<OrderItem> items)
        {
            if (items.Count == 0) return;
            PackagingAnswer data = null;
            var counts = new Dictionary<string, int>();
            var limit = 10 * items.Count;
            var dialog = new Dialog(shell, Lang.T(items.Count > 1 ? "Упаковать вместе" : "Упаковать")) { Lives = false };
            string problem = null;
            dialog.Body = () =>
            {
                var total = counts.Values.Sum();
                Func<PackagingOption, UIElement> line = option =>
                {
                    int count;
                    counts.TryGetValue(option.Id, out count);
                    Func<string, bool, int, Tile> step = (sign, off, by) => StepTile(sign, Lang.T(by > 0 ? "Добавить" : "Убрать") + ": " + option.Name, off, () => { counts[option.Id] = Math.Max(0, count + by); dialog.Draw(); });
                    var number = Kit.Side(3, Kit.Text(count.ToString(), 16, "EduText").With(Kit.Medium), Kit.Text(option.Unit, 12, "EduMuted")).Baseline().With(text => { text.HorizontalAlignment = HorizontalAlignment.Center; text.VerticalAlignment = VerticalAlignment.Center; });
                    var row = Kit.Row(12, "*", Kit.Text(option.Name, 16, "Ink"), "Auto", step("−", count <= 0, -1), 56, number, "Auto", step("+", total >= limit, 1));
                    var box = new Grid { MinHeight = 60 };
                    box.Children.Add(new Border { Background = Skin.Of("Tile"), CornerRadius = new CornerRadius(6), Padding = new Thickness(14, 4, 4, 4), Child = row });
                    if (count > 0) box.Children.Add(new Border { BorderBrush = Skin.Of("Accent"), BorderThickness = new Thickness(2), CornerRadius = new CornerRadius(6), IsHitTestVisible = false });
                    return box;
                };
                return Kit.Stack(12, ItemRows(items, true), data == null ? dialog.Busy ? Kit.Spinner().At(0, 24, 0, 24) : (UIElement)Edu.Small(problem ?? "", "EduDanger")
                    : data.Options.Length == 0 ? Edu.Card(Edu.Small(Lang.T("Упаковки не заведены. Добавьте их в админке: Меню → Упаковки. Блюдо будет отмечено упакованным без списания.")), new Thickness(12), "EduBack", null)
                    : (UIElement)Kit.Stack(8, data.Options.Select(line).Concat(new[] { total < limit ? null : (UIElement)Edu.Tiny(Lang.T("Не больше") + " " + limit + " " + Lang.T(items.Count > 1 ? "упаковок на отмеченные блюда" : "упаковок на блюдо"), total > limit ? "EduDanger" : "EduMuted") })));
            };
            Action load = () => dialog.Run(async () =>
            {
                try
                {
                    var answer = await server.Get<PackagingAnswer>("orders/" + order.Id + "/items-packaging?itemIds=" + string.Join(",", items.Select(item => item.Id)));
                    answer.Options = answer.Options ?? new PackagingOption[0];
                    foreach (var chosen in answer.Selected ?? new PackagingChoice[0]) counts[chosen.IngredientId] = (int)Math.Round(chosen.Quantity);
                    data = answer;
                }
                catch (ServerException error) { problem = Lang.T(error.Message); }
            });
            dialog.Footer = () => Edu.Btn("Упаковать", () => dialog.Run(async () =>
            {
                store.Put(await server.Patch<Order>("orders/" + order.Id + "/items-service", new Body().With("itemIds", items.Select(item => item.Id).ToList()).With("packed", true)
                    .With("packaging", (data == null ? new PackagingOption[0] : data.Options).Where(option => counts.ContainsKey(option.Id) && counts[option.Id] > 0).Select(option => new Body().With("ingredientId", option.Id).With("quantity", counts[option.Id])).ToList())));
                Finish(dialog, ItemsLabel(items) + ": " + Lang.T("упаковано"));
            }), Look.First, true, dialog.Busy && data != null).Off(dialog.Busy || counts.Values.Sum() > limit);
            dialog.Open();
            load();
        }
    }
}
