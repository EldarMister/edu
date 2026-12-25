using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;

namespace EduPos.Till
{
    /// <summary>
    /// Equal cells in even columns with a hairline between them, as one block. Given a height, the rows share it;
    /// otherwise every row is as high as its tallest cell.
    /// </summary>
    sealed class Cells : Panel
    {
        readonly int columns;
        readonly double gap, least;
        /// <summary>As many columns as fit at this width each; nought — the number given.</summary>
        readonly double narrow;
        readonly bool same;

        /// <param name="narrow">Not less than this wide: the number of columns follows from the width.</param>
        /// <param name="least">The lowest a row can be.</param>
        /// <param name="round">The outer corners of the block.</param>
        public Cells(int columns, IEnumerable<FrameworkElement> cells, double gap = 2, double narrow = 0, double least = 0, bool round = false, bool even = false)
        {
            this.columns = columns;
            this.gap = gap;
            this.narrow = narrow;
            this.least = least;
            same = even;
            foreach (var cell in cells) Children.Add(cell);
            if (round) SizeChanged += (sender, e) => Clip = new System.Windows.Media.RectangleGeometry(new Rect(e.NewSize), Skin.Radius, Skin.Radius);
        }

        int Across(double width) { return narrow > 0 && !double.IsInfinity(width) ? Math.Max(1, (int)Math.Floor((width + gap) / (narrow + gap) + .0001)) : Math.Max(1, columns); }

        double[] Rows(double width, double height, bool measure)
        {
            int across = Across(width), rows = (Children.Count + across - 1) / across;
            var wide = Math.Max(0, (width - gap * (across - 1)) / across);
            var heights = new double[rows];
            for (var index = 0; index < Children.Count; index++)
            {
                if (measure) Children[index].Measure(new Size(wide, double.PositiveInfinity));
                heights[index / across] = Math.Max(heights[index / across], Math.Max(least, Children[index].DesiredSize.Height));
            }
            if (same && rows > 0) heights = heights.Select(row => heights.Max()).ToArray();
            if (!double.IsInfinity(height)) heights = heights.Select(row => Math.Max(0, (height - gap * (rows - 1)) / rows)).ToArray();
            return heights;
        }

        /// <summary>The rows share the height of the block.</summary>
        public bool Fills;

        protected override Size MeasureOverride(Size available)
        {
            var rows = Rows(available.Width, Fills ? available.Height : double.PositiveInfinity, true);
            if (Fills)
            {
                var across = Across(available.Width);
                for (var index = 0; index < Children.Count; index++) Children[index].Measure(new Size(Math.Max(0, (available.Width - gap * (across - 1)) / across), rows[index / across]));
            }
            return new Size(double.IsInfinity(available.Width) ? 0 : available.Width, rows.Sum() + gap * Math.Max(0, rows.Length - 1));
        }

        protected override Size ArrangeOverride(Size size)
        {
            var across = Across(size.Width);
            var wide = Math.Max(0, (size.Width - gap * (across - 1)) / across);
            var rows = Rows(size.Width, Fills ? size.Height : double.PositiveInfinity, false);
            for (var index = 0; index < Children.Count; index++)
                Children[index].Arrange(new Rect(index % across * (wide + gap), rows.Take(index / across).Sum() + gap * (index / across), wide, rows[index / across]));
            return size;
        }
    }

    /// <summary>
    /// Children in one line, sized the way a browser sizes the same line of the web till: fixed, by their content, or a
    /// share of what is left. The places are exact fractions; the tiles snap to whole pixels when they are drawn, so
    /// the gaps of a long row do not add up to a shift.
    /// </summary>
    sealed class Flex : Panel
    {
        struct Cell { public double Share, Size; public bool Grows; }

        readonly bool row;
        readonly double gap;
        readonly List<Cell> cells = new List<Cell>();

        public Flex(double gap, bool row) { this.gap = gap; this.row = row; }

        /// <param name="size">«2*» — a share, «Auto» — by the content, «+» — by the content and an even part of what is left, or a number.</param>
        public void Add(object size, FrameworkElement element)
        {
            var cell = new Cell { Size = double.NaN };
            if (size is string text)
            {
                if (text == "+") { cell.Share = 1; cell.Grows = true; }
                else if (text != "Auto") cell.Share = text == "*" ? 1 : double.Parse(text.TrimEnd('*'), System.Globalization.CultureInfo.InvariantCulture);
            }
            else cell.Size = Convert.ToDouble(size, System.Globalization.CultureInfo.InvariantCulture);
            cells.Add(cell);
            Children.Add(element);
        }

        double Main(Size size) { return row ? size.Width : size.Height; }
        double Cross(Size size) { return row ? size.Height : size.Width; }
        Size Pair(double main, double cross) { return row ? new Size(main, cross) : new Size(cross, main); }

        /// <summary>A share starts from the element's own padding: it cannot be narrower than that.</summary>
        double Base(int index)
        {
            var element = Children[index];
            if (cells[index].Grows) return natural[index];
            var padding = element is Tile tile ? tile.Padding : element is Border border ? border.Padding : new Thickness();
            return row ? padding.Left + padding.Right : padding.Top + padding.Bottom;
        }

        double[] natural = new double[0];

        double Share(double main, Func<int, double> own)
        {
            double left = main - gap * Math.Max(0, Children.Count - 1), shares = 0;
            for (var index = 0; index < Children.Count; index++)
            {
                left -= cells[index].Share > 0 ? Base(index) : own(index);
                shares += cells[index].Share;
            }
            return shares > 0 ? Math.Max(0, left / shares) : 0;
        }

        protected override Size MeasureOverride(Size available)
        {
            double main = Main(available), cross = Cross(available), wide = 0, unit;
            var endless = double.IsInfinity(main);
            natural = new double[Children.Count];
            for (var index = 0; index < Children.Count; index++)
            {
                if (!cells[index].Grows) continue;
                Children[index].Measure(Pair(double.PositiveInfinity, cross));
                natural[index] = Main(Children[index].DesiredSize);
            }
            var left = main - gap * Math.Max(0, Children.Count - 1);
            for (var index = 0; index < Children.Count; index++)
                left -= cells[index].Share > 0 ? Base(index) : double.IsNaN(cells[index].Size) ? 0 : cells[index].Size;
            for (var index = 0; index < Children.Count; index++)
            {
                var cell = cells[index];
                if (cell.Share > 0 && !endless) continue;
                Children[index].Measure(Pair(double.IsNaN(cell.Size) ? Math.Max(0, left) : cell.Size, cross));
                if (cell.Share == 0 && double.IsNaN(cell.Size)) left -= Main(Children[index].DesiredSize);
            }
            if (endless)
            {
                unit = 0;
                for (var index = 0; index < Children.Count; index++)
                    if (cells[index].Share > 0) unit = Math.Max(unit, (Main(Children[index].DesiredSize) - Base(index)) / cells[index].Share);
                for (var index = 0; index < Children.Count; index++)
                    if (cells[index].Share > 0) Children[index].Measure(Pair(Base(index) + unit * cells[index].Share, cross));
            }
            else
            {
                unit = Share(main, Own);
                for (var index = 0; index < Children.Count; index++)
                    if (cells[index].Share > 0) Children[index].Measure(Pair(Base(index) + unit * cells[index].Share, cross));
            }
            var total = gap * Math.Max(0, Children.Count - 1);
            for (var index = 0; index < Children.Count; index++)
            {
                total += cells[index].Share > 0 ? endless ? Base(index) + unit * cells[index].Share : Main(Children[index].DesiredSize) : Own(index);
                wide = Math.Max(wide, Cross(Children[index].DesiredSize));
            }
            return Pair(endless ? total : Math.Min(total, main), wide);
        }

        double Own(int index) { return double.IsNaN(cells[index].Size) ? Main(Children[index].DesiredSize) : cells[index].Size; }

        protected override Size ArrangeOverride(Size size)
        {
            double unit = Share(Main(size), Own), at = 0;
            for (var index = 0; index < Children.Count; index++)
            {
                var child = Children[index];
                var length = cells[index].Share > 0 ? Base(index) + unit * cells[index].Share : Own(index);
                child.Arrange(row ? new Rect(at, 0, length, size.Height) : new Rect(0, at, size.Width, length));
                at += length + gap;
            }
            return size;
        }
    }

    /// <summary>A grid of even columns and even rows where a cell may take several columns (the keypad of the payment).</summary>
    sealed class Spans : Panel
    {
        readonly int columns;
        readonly double gap;
        readonly List<int[]> places = new List<int[]>();
        int rows, filled;

        public Spans(int columns, double gap) { this.columns = columns; this.gap = gap; }

        /// <summary>The next cell; it goes on a new row when this one has no room for it.</summary>
        public void Add(int span, FrameworkElement cell)
        {
            if (rows == 0 || filled + span > columns) { rows++; filled = 0; }
            places.Add(new[] { rows - 1, filled, span });
            filled += span;
            Children.Add(cell);
        }

        double Wide(double width, int span) { var one = (width - gap * (columns - 1)) / columns; return Math.Max(0, one * span + gap * (span - 1)); }

        protected override Size MeasureOverride(Size available)
        {
            double high = 0, width = double.IsInfinity(available.Width) ? 0 : available.Width;
            for (var index = 0; index < Children.Count; index++)
            {
                Children[index].Measure(new Size(Wide(width, places[index][2]), double.PositiveInfinity));
                high = Math.Max(high, Children[index].DesiredSize.Height);
            }
            return new Size(width, high * rows + gap * Math.Max(0, rows - 1));
        }

        protected override Size ArrangeOverride(Size size)
        {
            var high = Math.Max(0, (size.Height - gap * (rows - 1)) / Math.Max(1, rows));
            for (var index = 0; index < Children.Count; index++)
            {
                var place = places[index];
                Children[index].Arrange(new Rect(place[1] == 0 ? 0 : Wide(size.Width, place[1]) + gap, place[0] * (high + gap), Wide(size.Width, place[2]), high));
            }
            return size;
        }
    }
}
