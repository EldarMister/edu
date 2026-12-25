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
                steps[by] = new Tile(Kit.Text((by > 0 ? "+" : "−") + Math.Abs(by), 17, null, true), () => set(weight + by), Look.Second).With(tile =>
                {
                    tile.MinHeight = 52;
                    tile.Padding = new Thickness(0);
                    tile.Corners = new CornerRadius(12);
                    tile.Inks("Link").Backs("EduCard", null).Fades(.35);
                });
            }
            add = Edu.Btn("Добавить", confirm, Look.First, true).With(tile => { tile.MinHeight = 56; tile.FontSize = 18; });
            void confirm() { if (weight <= 0) return; dialog.Close(); AddDish(dish, null, weight); }
            dialog.Keys = key => { if (key != Key.Enter) return false; confirm(); return true; };
            Func<string, Wheel, FrameworkElement> column = (unit, wheel) => Kit.Stack(4, Kit.Text(Lang.T(unit), 14, "EduSecond", true).Lead(20 / 14.0).Centered(), wheel);
            var close = new Tile(Kit.Icon("cross", 23, "EduSecond"), dialog.Close, Look.Bare).Named(Lang.T("Закрыть")).With(tile => { tile.MinHeight = 0; tile.Width = tile.Height = 44; tile.Padding = new Thickness(0); tile.Corners = new CornerRadius(22); tile.VerticalAlignment = VerticalAlignment.Top; tile.Backs("EduRaised", null); });
            var body = Kit.Stack(0,
                Kit.Row(16, "*", Kit.Stack(8, Kit.Text(Lang.T("Весовой"), 24, "EduText", true), Kit.Text(Lang.T(volume ? "Выберите объём" : "Выберите вес"), 16, "EduMuted")), "Auto", close),
                Kit.Row(8, 150, column(volume ? "л" : "кг", left), 150, column(volume ? "мл" : "г", right)).With(row => { row.Margin = new Thickness(0, 12, 0, 0); row.HorizontalAlignment = HorizontalAlignment.Center; }),
                Kit.Row(8, steps.OrderBy(pair => pair.Key).SelectMany(pair => new object[] { "*", pair.Value }).ToArray()).At(0, 12, 0, 0),
                Edu.Card(Kit.Row(12, "*", Kit.Text(Lang.T("Стоимость"), 13, "EduMuted"), "Auto", price), new Thickness(16, 10, 16, 10), "EduCard").With(card => { card.MinHeight = 62; card.Margin = new Thickness(0, 12, 0, 0); }),
                add.At(0, 16, 0, 0));
            show();
            dialog.Body = () => Kit.Reuse(body);
            dialog.Open();
        }

        // ---- sets ----

        /// <summary>The heading of a sheet: its name, the cross, a line under it.</summary>
        static FrameworkElement SheetHead(Dialog dialog, string title, string under, double size = 18, double hint = 14, double gap = 2)
        {
            var cross = new Tile(Kit.Icon("x"), dialog.Close, Look.Bare).Named(Lang.T("Закрыть")).With(tile => { tile.MinHeight = 0; tile.Width = tile.Height = 28; tile.Padding = new Thickness(0); tile.Corners = new CornerRadius(8); tile.Inks("EduMuted").Backs(null, "EduBack"); });
            return Kit.Stack(gap, Kit.Row(12, "*", Kit.Text(title, size, "EduText", true).Lead(28 / size).Lines(2), "Auto", cross),
                under == null ? null : Kit.Text(under, hint, hint > 14 ? "EduSecond" : "EduMuted").Lead(hint > 14 ? 1.25 : 20 / 14.0).With(text => { if (hint > 14) text.FontWeight = FontWeights.Medium; }));
        }

        static Tile SheetButton(string text, Action click, bool off = false)
        {
            return Edu.Btn(text, click, Look.First, true).Off(off).With(tile => { tile.Corners = new CornerRadius(8); tile.Padding = new Thickness(12, 0, 12, 0); });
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
                circle.Children.Add(new Ellipse { Stroke = Skin.Of(on ? "EduLink" : "EduLight"), StrokeThickness = 1 });
                if (on) circle.Children.Add(new Ellipse { Width = 10, Height = 10, Fill = Skin.Of("EduPrimary") });
                var parts = (set.SetComponents ?? new SetPart[0]).Sum(part => part.Quantity);
                var pick = new Tile(Kit.Row(12, "Auto", circle, "*", Kit.Stack(0, Kit.Text(set.Name, 15, "EduText").With(Kit.Medium), Edu.Tiny(parts + " " + Lang.T("блюд"))), "Auto", Kit.Text(Format.Money(Cart.Discounted(set.Price, set)), 15, "EduText", true)),
                    () => { chosen = set; dialog.Draw(); }, Look.Bare).Named(set.Name).Left().With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(12, 10, 0, 10); });
                var look = new Tile(Kit.Icon("eye", 20), () => { dialog.Close(); ConfigureSet(set); }, Look.Bare).Named(Lang.T("Состав")).With(tile => { tile.MinHeight = 0; tile.Width = tile.Height = 32; tile.Padding = new Thickness(0); tile.Corners = new CornerRadius(8); tile.VerticalAlignment = VerticalAlignment.Center; tile.Margin = new Thickness(0, 0, 12, 0); tile.Inks("EduLight", "Link").Backs(null, "EduBack"); });
                return (UIElement)Edu.Card(Kit.Row(12, "*", pick, "Auto", look), new Thickness(0), on ? "EduTint" : "EduCard", on ? "EduLink" : "EduBorder");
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
                var card = Edu.Card(Kit.Row(12, "*", Kit.Text(set.Name, 15, "EduText", true), "Auto", Kit.Side(6, old, Kit.Text(Format.Money(price()), 15, changed() ? "Link" : "EduText", true))), new Thickness(12, 10, 12, 10), "EduBack", null);
                return Kit.Stack(0, SheetHead(dialog, Lang.T("Настроить сет"), null).At(16, 16, 16, 8), card.At(16, 0, 16, 0), Edu.Small(Lang.T("Состав сета") + " (" + parts.Count + " " + Lang.T("позиций") + ")", "EduSecond", true).At(16, 12, 16, 0));
            };
            dialog.Body = () => Kit.Stack(4, parts.Select(part =>
            {
                bool removed = part.Action == "removed", replaced = part.Action == "replaced";
                var name = Kit.Text(part.OriginalName, 14.5, removed ? "EduLight" : "EduText");
                if (removed) name.TextDecorations = TextDecorations.Strikethrough;
                var delta = replaced && part.FinalPrice != null ? (part.FinalPrice.Value - part.OriginalPrice) * part.Quantity : 0;
                var now = !replaced ? null : Kit.Side(4, Edu.Card(Kit.Text("→ " + part.FinalName, 12, "Link").With(Kit.Medium), new Thickness(6, 2, 6, 2), "EduTintMore", null, 6),
                    delta == 0 ? null : Kit.Text((delta > 0 ? "+" : "−") + Format.Money(Math.Abs(delta)), 12, delta > 0 ? "EduDanger" : "EduSuccess").With(Kit.Medium)).At(0, 2, 0, 0);
                Func<string, string, Action, Tile> link = (label, ink, click) => new Tile(Kit.Text(Lang.T(label), 13).With(Kit.Medium), click, Look.Bare).Named(Lang.T(label)).With(tile => { tile.MinHeight = 0; tile.Padding = new Thickness(8, 4, 8, 4); tile.Corners = new CornerRadius(8); tile.VerticalAlignment = VerticalAlignment.Center; tile.Inks(ink).Backs(null, "EduTint"); });
                var row = Kit.Row(8, "*", Kit.Stack(0, Kit.Side(4, name, part.Quantity > 1 && !removed ? Edu.Tiny("×" + part.Quantity) : null), now).With(names => names.VerticalAlignment = VerticalAlignment.Center),
                    "Auto", removed || replaced ? link(removed ? "Вернуть" : "Отменить", "Link", () => { Reset(part); dialog.Draw(); }) : null,
                    "Auto", !removed && !replaced && part.Removable ? link("Убрать", "EduDanger", () => { part.Action = "removed"; dialog.Draw(); }) : null,
                    "Auto", !removed && !replaced && part.Replaceable ? link("Заменить", "Link", () => ReplacePart(part, dialog.Draw)) : null);
                return (UIElement)Edu.Card(row, new Thickness(10, 8, 10, 8), removed ? "EduBack" : replaced ? "EduTint" : "EduCard", replaced ? "EduPrimarySoft" : "EduBorder").With(card => { if (removed) card.Opacity = .6; });
            }));
            dialog.Footer = () => SheetButton(changed() ? Lang.T("Добавить") + " · " + Format.Money(price()) : "Добавить в заказ", () => { dialog.Close(); AddSet(set, parts); });
            dialog.Open();
        }

        static void Reset(SetChoice part) { part.Action = "default"; part.FinalDishId = part.FinalVariantId = part.FinalName = null; part.FinalPrice = null; }

        /// <summary>The whole menu to choose what stands in the set instead.</summary>
        void ReplacePart(SetChoice part, Action done)
        {
            var dialog = new Dialog(shell, null) { Fill = true, Bare = true, Lives = false, Pad = new Thickness(16, 4, 16, 16) };
            var inCategory = "all";
            var search = Edu.Input("", text => dialog.Draw());
            search.Padding = new Thickness(34, 0, 38, 0);
            var field = Edu.Hinted(search, Lang.T("Поиск блюда"));
            field.Children.Add(Kit.Icon("find", 17, "EduLight").With(icon => { icon.HorizontalAlignment = HorizontalAlignment.Left; icon.Margin = new Thickness(12, 0, 0, 0); icon.IsHitTestVisible = false; }));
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
            dialog.Top = () =>
            {
                var back = new Tile(Kit.Icon("previous", 22), dialog.Close, Look.Bare).Named(Lang.T("Назад")).With(tile => { tile.MinHeight = 0; tile.Width = tile.Height = 36; tile.Padding = new Thickness(0); tile.Corners = new CornerRadius(12); tile.Inks("EduSecond").Backs(null, "EduBack"); });
                var head = new Border { Padding = new Thickness(16, 12, 16, 12), BorderBrush = Skin.Of("EduBorder"), BorderThickness = Kit.Edge(0, 0, 0, 1), Child = Kit.Row(12, "Auto", back, "*", Kit.Stack(0, Kit.Text(Lang.T("Выберите замену"), 15, "EduText", true), Edu.Tiny(Lang.T("вместо") + ": " + part.OriginalName))) };
                var chips = new[] { new Category { Id = "all", Name = Lang.T("Все") } }.Concat(Menu.Categories.Where(known => Dishes(known.Id, null).Count > 0)).Select(known =>
                {
                    var on = known.Id == inCategory;
                    return (UIElement)new Tile(Kit.Text(known.Title, 14).Lead(20 / 14.0), () => { inCategory = known.Id; dialog.Draw(); }, on ? Look.First : Look.Second).Named(known.Title).With(tile => { tile.MinHeight = 0; tile.Padding = on ? new Thickness(12, 6, 12, 6) : new Thickness(13, 7, 13, 7); tile.Corners = new CornerRadius(8); if (!on) tile.Inks("EduSecond"); });
                });
                var line = Kit.Scroll(Kit.Stack(8, chips, Orientation.Horizontal));
                line.HorizontalScrollBarVisibility = ScrollBarVisibility.Hidden;
                line.VerticalScrollBarVisibility = ScrollBarVisibility.Disabled;
                line.PanningMode = PanningMode.HorizontalOnly;
                return Kit.Stack(0, head, Kit.Reuse(field).At(16, 12, 16, 8), line.At(16, 0, 16, 8));
            };
            dialog.Body = () =>
            {
                var query = search.Text.Trim().ToLowerInvariant();
                var dishes = Dishes(inCategory == "all" ? null : inCategory, query).Where(dish => dish.IsAvailable).ToList();
                if (dishes.Count == 0) return Edu.Small(Lang.T("Ничего не найдено"), "EduMuted").Centered().At(0, 48, 0, 48);
                return new Cells(2, dishes.Select(dish =>
                {
                    var none = SoldOut(dish);
                    var sizes = dish.Sizes.Length > 0;
                    var now = sizes ? Cart.LowestPrice(dish) : Cart.Discounted(dish.Price, dish);
                    var old = !sizes && now != dish.Price ? Kit.Text(Format.Money(dish.Price), 12, "EduLight").At(6, 0, 0, 0).With(text => { text.TextDecorations = TextDecorations.Strikethrough; text.FontWeight = FontWeights.Normal; }) : null;
                    var mark = !none ? null : Edu.Card(Kit.Text(Lang.T("Нет в наличии"), 11, "EduDanger").With(Kit.Medium), new Thickness(6, 2, 6, 2), "EduTintRed", null, 6).With(card => { card.VerticalAlignment = VerticalAlignment.Top; card.HorizontalAlignment = HorizontalAlignment.Right; });
                    var text_ = Kit.Column(0, "Auto", Kit.Stack(2, Kit.Text(dish.Name, 15, "EduText").Lead(1.375).Lines(2).With(Kit.Medium), sizes ? Edu.Tiny(string.Join(" / ", dish.Sizes.Select(size => size.Name))).Lines(1) : null).With(names => { if (none) names.Margin = new Thickness(0, 0, 80, 0); }),
                        "*", Kit.Side(0, Kit.Text((sizes ? Lang.T("от") + " " : "") + Format.Money(now), 15, "EduText", true), old).With(sum => sum.VerticalAlignment = VerticalAlignment.Bottom));
                    var inside = new Grid();
                    inside.Children.Add(text_);
                    if (mark != null) inside.Children.Add(mark);
                    return (FrameworkElement)new Tile(inside, () => { if (sizes) ChooseSizeSheet(dish, Lang.T("Заменить"), size => pick(dish, size)); else pick(dish, null); }, Look.Second).Named(dish.Name).Left().Off(none)
                        .With(tile => { tile.Height = 100; tile.Padding = new Thickness(13, 9, 13, 9); tile.Corners = new CornerRadius(12); tile.VerticalContentAlignment = VerticalAlignment.Stretch; tile.Backs("EduCard", null); });
                }), 10).At(0, 0, 0, 16);
            };
            dialog.Open();
            search.Focus();
        }

        /// <summary>One size of a dish from a list: for a part of a set.</summary>
        void ChooseSizeSheet(Dish dish, string yes, Action<Variant> done)
        {
            Variant chosen = null;
            var dialog = new Dialog(shell, null) { Bare = true, Sheet = true, Lined = true, Lives = false, Pad = new Thickness(16, 4, 16, 12), Most = .88 };
            dialog.Top = () => SheetHead(dialog, dish.Name, Lang.T("Выберите размер"), 20, 15, 8).At(16, 16, 16, 8);
            dialog.Body = () => Kit.Stack(8, dish.Sizes.Select(size =>
            {
                var on = size == chosen;
                var none = Cart.Left(dish, size) == 0;
                var tick = !on ? null : new Border { Width = 24, Height = 24, CornerRadius = new CornerRadius(12), Background = Skin.Of("EduPrimary"), Child = Kit.Icon("check", 14, "White", 3) };
                return (UIElement)new Tile(Kit.Row(12, "*", Kit.Stack(2, Kit.Text(size.Name, 16, "EduText").With(Kit.Medium), none ? Kit.Text(Lang.T("Нет в наличии"), 13, "EduDanger").With(Kit.Medium) : null), "Auto", Kit.Text(Format.Money(Cart.Discounted(size.Price, dish)), 16, "EduText", true), "Auto", tick),
                    () => { chosen = size; dialog.Draw(); }, Look.Second).Named(size.Name).Left().Ring(on ? "EduLink" : "EduBorder", 1).Off(none).With(tile => { tile.MinHeight = 68; tile.Padding = new Thickness(15, 7, 15, 7); tile.Corners = new CornerRadius(12); tile.Backs(on ? "EduTint" : "EduCard", null); });
            }));
            dialog.Footer = () => SheetButton(yes, () => { dialog.Close(); done(chosen); }, chosen == null);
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
            var dialog = new Dialog(shell, Lang.T(items.Count > 1 ? "Упаковать вместе" : "Упаковать")) { Flat = true, Lives = false };
            string problem = null;
            dialog.Body = () =>
            {
                var total = counts.Values.Sum();
                Func<PackagingOption, UIElement> line = option =>
                {
                    int count;
                    counts.TryGetValue(option.Id, out count);
                    Func<string, bool, int, Tile> step = (sign, off, by) => new Tile(Kit.Text(sign, 26).With(text => text.FontWeight = FontWeights.Normal), () => { counts[option.Id] = Math.Max(0, count + by); dialog.Draw(); }, by > 0 && !off ? Look.Accent : Look.Dark).Named(Lang.T(by > 0 ? "Добавить" : "Убрать") + ": " + option.Name).Off(off).With(tile => { tile.Width = tile.Height = 52; tile.Padding = new Thickness(0); if (by > 0 && !off) tile.Inks("Link"); });
                    var number = Kit.Side(3, Kit.Text(count.ToString(), 15, "EduText").With(Kit.Medium), Kit.Text(option.Unit, 12, "EduMuted")).Baseline().With(text => { text.HorizontalAlignment = HorizontalAlignment.Center; text.VerticalAlignment = VerticalAlignment.Center; });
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
