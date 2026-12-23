using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Windows.Media.Imaging;

namespace EduPos.Print
{
    /// <summary>
    /// Draws a receipt on a printer or on a picture for the screen, the same way on both. Everything is measured in
    /// 1/96 of an inch; black only, since a thermal printer has no other colour.
    /// </summary>
    sealed class ReceiptLayout : IDisposable
    {
        const string FontName = "Arial";
        const float LineHeight = 1.26f;
        const float Top = 8, Bottom = 18, Side = 4;

        sealed class Row
        {
            public float Height;
            public Action<Graphics, float> Draw;
        }

        readonly List<Row> rows = new List<Row>();
        readonly Dictionary<string, Font> fonts = new Dictionary<string, Font>();
        readonly List<IDisposable> pictures = new List<IDisposable>();
        readonly StringFormat format;
        readonly float width;
        Graphics measure;

        public ReceiptLayout(Graphics graphics, float width, ReceiptDocument document)
        {
            this.width = width - 2 * Side;
            measure = graphics;
            format = new StringFormat(StringFormat.GenericTypographic);
            format.FormatFlags |= StringFormatFlags.MeasureTrailingSpaces | StringFormatFlags.NoWrap;
            foreach (var block in document.Blocks ?? new ReceiptBlock[0]) Add(block);
            measure = null;
        }

        /// <summary>The whole receipt with its margins.</summary>
        public float Height { get { return Top + rows.Sum(row => row.Height) + Bottom; } }

        /// <summary>Makes 1 unit of the drawing 1/96 of an inch whatever the resolution.</summary>
        public static void UsePixels(Graphics graphics)
        {
            graphics.ResetTransform();
            graphics.PageUnit = GraphicsUnit.Pixel;
            graphics.ScaleTransform(graphics.DpiX / 96f, graphics.DpiY / 96f);
        }

        /// <summary>Draws from the given row on; returns the row the next page starts with, or -1 when all is drawn.</summary>
        public int Draw(Graphics graphics, int from, float left, float height)
        {
            var origin = graphics.Transform;
            graphics.TranslateTransform(left + Side, 0);
            var y = Top;
            var next = from;
            try
            {
                for (; next < rows.Count; next++)
                {
                    var row = rows[next];
                    // A row higher than the page is drawn anyway: otherwise the pages would never end.
                    if (next > from && y + row.Height > height) return next;
                    if (row.Draw != null) row.Draw(graphics, y);
                    y += row.Height;
                }
                return -1;
            }
            finally
            {
                graphics.Transform = origin;
                origin.Dispose();
            }
        }

        void Add(ReceiptBlock block)
        {
            var size = block.Size > 0 ? block.Size : 13;
            switch (block.Kind)
            {
                case "text": AddText(block.Text, size, block.Bold, block.Align == "center", block.After); break;
                case "pair": AddPair(block.Left, block.Right, size, block.Bold); break;
                case "line": AddLine(block.Style == "solid"); break;
                case "items": AddItems(block); break;
                case "image": AddImage(block); break;
                case "qr": AddQr(block); break;
            }
        }

        void AddText(string text, float size, bool bold, bool center, float after)
        {
            var font = Font(size, bold);
            foreach (var line in Wrap(text, font, width))
            {
                var value = line;
                var x = center ? (width - Width(value, font)) / 2 : 0;
                rows.Add(new Row { Height = size * LineHeight, Draw = (g, y) => Text(g, value, font, x, y) });
            }
            Space(after);
        }

        void AddPair(string left, string right, float size, bool bold)
        {
            var font = Font(size, bold);
            var line = size * LineHeight;
            // The sum stays whole; a long name on the right may take up to 60% of the line.
            var rightWidth = Math.Min(Width(Clean(right), font), width * 0.6f);
            var rightLines = Wrap(right, font, rightWidth + 0.5f);
            var leftLines = Wrap(left, font, width - rightWidth - 10);
            rows.Add(new Row
            {
                Height = Math.Max(leftLines.Count, rightLines.Count) * line + 5,
                Draw = (g, y) =>
                {
                    for (var i = 0; i < leftLines.Count; i++) Text(g, leftLines[i], font, 0, y + 2.5f + i * line);
                    for (var i = 0; i < rightLines.Count; i++) Text(g, rightLines[i], font, width - Width(rightLines[i], font, g), y + 2.5f + i * line);
                },
            });
        }

        void AddLine(bool solid)
        {
            rows.Add(new Row { Height = solid ? 15 : 17, Draw = (g, y) => Stroke(g, y + (solid ? 7 : 8), solid ? null : new[] { 4f, 3f }) });
        }

        /// <summary>
        /// Name, quantity, price and sum in columns. The numbers take what they need; when too little is left for the name,
        /// as on a 58 mm roll, the name takes its own line and the numbers stand under it.
        /// </summary>
        void AddItems(ReceiptBlock block)
        {
            var items = (block.Rows ?? new object[0]).Select(row => row as ReceiptItem ?? Json.Convert<ReceiptItem>(row)).ToList();
            var head = block.Head != null && block.Head.Length == 4 ? block.Head : new[] { "", "", "", "" };
            Font small = Font(10, true), font = Font(13, false), strong = Font(13, true);
            const float Gap = 7;
            var columns = new float[4];
            for (var i = 1; i < 4; i++)
            {
                var column = i;
                columns[i] = Gap + Math.Max(Width(head[i], small),
                    items.Where(item => !item.Guest && item.Cells != null).Select(item => Width(Cell(item, column), font)).DefaultIfEmpty(0).Max());
            }
            columns[0] = width - columns[1] - columns[2] - columns[3];
            var wide = columns[0] >= width * 0.30f;

            rows.Add(new Row
            {
                Height = 10 * LineHeight + 6,
                Draw = (g, y) =>
                {
                    Text(g, head[0], small, 0, y);
                    if (wide)
                    {
                        Text(g, head[1], small, columns[0] + Gap + (columns[1] - Gap - Width(head[1], small, g)) / 2, y);
                        Text(g, head[2], small, columns[0] + columns[1] + columns[2] - Width(head[2], small, g), y);
                    }
                    Text(g, head[3], small, width - Width(head[3], small, g), y);
                    Stroke(g, y + 10 * LineHeight + 4, null);
                },
            });
            const float line = 13 * LineHeight;
            for (var i = 0; i < items.Count; i++)
            {
                var item = items[i];
                var last = i == items.Count - 1;
                if (item.Guest)
                {
                    rows.Add(new Row
                    {
                        Height = line + 9,
                        Draw = (g, y) =>
                        {
                            Text(g, item.Name, strong, 0, y + 6);
                            Text(g, item.Sum, strong, width - Width(item.Sum, strong, g), y + 6);
                        },
                    });
                    continue;
                }
                if (item.Cells == null) continue;
                var name = Wrap(Cell(item, 0), font, wide ? columns[0] : width);
                var lines = wide ? name.Count : name.Count + 1;
                rows.Add(new Row
                {
                    Height = lines * line + 9,
                    Draw = (g, y) =>
                    {
                        for (var n = 0; n < name.Count; n++) Text(g, name[n], font, 0, y + 4 + n * line);
                        string quantity = Cell(item, 1), price = Cell(item, 2), sum = Cell(item, 3);
                        if (wide)
                        {
                            Text(g, quantity, font, columns[0] + Gap + (columns[1] - Gap - Width(quantity, font, g)) / 2, y + 4);
                            Text(g, price, font, columns[0] + columns[1] + columns[2] - Width(price, font, g), y + 4);
                            Text(g, sum, font, width - Width(sum, font, g), y + 4);
                        }
                        else
                        {
                            Text(g, quantity + " × " + price, font, 0, y + 4 + name.Count * line);
                            Text(g, sum, font, width - Width(sum, font, g), y + 4 + name.Count * line);
                        }
                        if (!last) Stroke(g, y + lines * line + 8, new[] { 1.5f, 3f });
                    },
                });
            }
        }

        void AddImage(ReceiptBlock block)
        {
            Bitmap picture;
            try
            {
                picture = ReadPicture(block.Data);
            }
            catch (Exception error)
            {
                // The receipt matters more than the logo.
                Log.Error("picture", error);
                return;
            }
            pictures.Add(picture);
            float maxWidth = Math.Min(block.MaxWidth > 0 ? block.MaxWidth : width, width), maxHeight = block.MaxHeight > 0 ? block.MaxHeight : 75;
            var scale = Math.Min(1f, Math.Min(maxWidth / picture.Width, maxHeight / picture.Height));
            float w = picture.Width * scale, h = picture.Height * scale;
            rows.Add(new Row
            {
                Height = h + block.After,
                Draw = (g, y) =>
                {
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    g.DrawImage(picture, new RectangleF((width - w) / 2, y, w, h));
                },
            });
        }

        void AddQr(ReceiptBlock block)
        {
            var dots = (block.Rows ?? new object[0]).OfType<string>().ToArray();
            if (dots.Length == 0) return;
            var size = Math.Min(block.Size > 0 ? block.Size : 142, width);
            rows.Add(new Row
            {
                Height = size + 13,
                Draw = (g, y) =>
                {
                    // Every dot of the code takes a whole number of the printer's dots, or a phone may fail to read it.
                    var scale = g.DpiX / 96f;
                    var dot = Math.Max(1f, (float)Math.Floor(size * scale / dots.Length)) / scale;
                    float x = (width - dot * dots.Length) / 2, top = y + 11;
                    for (var row = 0; row < dots.Length; row++)
                    {
                        for (var column = 0; column < dots[row].Length; column++)
                        {
                            if (dots[row][column] != '1') continue;
                            var run = 1;
                            while (column + run < dots[row].Length && dots[row][column + run] == '1') run++;
                            g.FillRectangle(Brushes.Black, x + column * dot, top + row * dot, run * dot, dot);
                            column += run - 1;
                        }
                    }
                },
            });
        }

        void Space(float height)
        {
            if (height > 0) rows.Add(new Row { Height = height });
        }

        void Stroke(Graphics g, float y, float[] dashes)
        {
            using (var pen = new Pen(Color.Black, 1))
            {
                if (dashes != null) pen.DashPattern = dashes;
                g.DrawLine(pen, 0, y, width, y);
            }
        }

        void Text(Graphics g, string text, Font font, float x, float y)
        {
            if (!string.IsNullOrEmpty(text)) g.DrawString(text, font, Brushes.Black, new PointF(x, y), format);
        }

        Font Font(float size, bool bold)
        {
            var key = size + (bold ? "b" : "");
            Font font;
            if (!fonts.TryGetValue(key, out font))
            {
                fonts[key] = font = new Font(FontName, size, bold ? FontStyle.Bold : FontStyle.Regular, GraphicsUnit.World);
            }
            return font;
        }

        float Width(string text, Font font, Graphics g = null)
        {
            return string.IsNullOrEmpty(text) ? 0 : (g ?? measure).MeasureString(text, font, PointF.Empty, format).Width;
        }

        static string Cell(ReceiptItem item, int index) { return index < item.Cells.Length ? Clean(item.Cells[index]) : ""; }

        /// <summary>The narrow no-break space of sums is not in every font.</summary>
        static string Clean(string text) { return (text ?? "").Replace('\u202f', '\u00a0').Replace("\r", ""); }

        /// <summary>Breaks at spaces; a word longer than the line is broken where it ends.</summary>
        List<string> Wrap(string text, Font font, float limit)
        {
            var lines = new List<string>();
            foreach (var paragraph in Clean(text).Split('\n'))
            {
                var line = "";
                foreach (var word in paragraph.Split(' '))
                {
                    var longer = line.Length == 0 ? word : line + " " + word;
                    if (Width(longer, font) <= limit) { line = longer; continue; }
                    if (line.Length > 0) lines.Add(line);
                    line = word;
                    while (line.Length > 1 && Width(line, font) > limit)
                    {
                        var fits = line.Length - 1;
                        while (fits > 1 && Width(line.Substring(0, fits), font) > limit) fits--;
                        // Never between the two halves of an emoji.
                        if (fits > 1 && char.IsHighSurrogate(line[fits - 1])) fits--;
                        lines.Add(line.Substring(0, fits));
                        line = line.Substring(fits);
                    }
                }
                lines.Add(line);
            }
            return lines;
        }

        /// <summary>PNG, JPEG or WebP: Windows decodes what it knows, on white, since paper has no transparency.</summary>
        static Bitmap ReadPicture(string data)
        {
            var comma = data.IndexOf(',');
            using (var source = new MemoryStream(Convert.FromBase64String(data.Substring(comma + 1))))
            using (var png = new MemoryStream())
            {
                var encoder = new PngBitmapEncoder();
                encoder.Frames.Add(BitmapFrame.Create(BitmapDecoder.Create(source, BitmapCreateOptions.IgnoreColorProfile, BitmapCacheOption.OnLoad).Frames[0]));
                encoder.Save(png);
                using (var decoded = new Bitmap(png))
                {
                    var picture = new Bitmap(decoded.Width, decoded.Height);
                    using (var g = Graphics.FromImage(picture))
                    {
                        g.Clear(Color.White);
                        g.DrawImage(decoded, new Rectangle(0, 0, decoded.Width, decoded.Height));
                    }
                    return picture;
                }
            }
        }

        public void Dispose()
        {
            foreach (var font in fonts.Values) font.Dispose();
            foreach (var picture in pictures) picture.Dispose();
            format.Dispose();
        }
    }
}
