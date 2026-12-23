using System;
using System.Drawing;
using System.Drawing.Text;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media.Imaging;

namespace EduPos.Print.Ui
{
    /// <summary>The receipt on the screen, drawn by the same code as on paper.</summary>
    static class ReceiptPicture
    {
        /// <param name="width">In 1/96 of an inch.</param>
        /// <param name="scale">Dots of the screen in 1/96 of an inch.</param>
        public static Bitmap Draw(ReceiptDocument receipt, float width, float scale)
        {
            using (var probe = new Bitmap(1, 1))
            {
                probe.SetResolution(96 * scale, 96 * scale);
                using (var graphics = Graphics.FromImage(probe))
                {
                    Prepare(graphics);
                    using (var layout = new ReceiptLayout(graphics, width, receipt))
                    {
                        var picture = new Bitmap((int)Math.Ceiling(width * scale), (int)Math.Ceiling(layout.Height * scale));
                        picture.SetResolution(96 * scale, 96 * scale);
                        using (var page = Graphics.FromImage(picture))
                        {
                            page.Clear(Color.White);
                            Prepare(page);
                            layout.Draw(page, 0, 0, float.MaxValue);
                        }
                        return picture;
                    }
                }
            }
        }

        static void Prepare(Graphics graphics)
        {
            ReceiptLayout.UsePixels(graphics);
            graphics.TextRenderingHint = TextRenderingHint.AntiAlias;
        }

        public static BitmapSource Source(ReceiptDocument receipt, float width, float scale)
        {
            using (var picture = Draw(receipt, width, scale))
            {
                var data = picture.LockBits(new Rectangle(0, 0, picture.Width, picture.Height), System.Drawing.Imaging.ImageLockMode.ReadOnly, System.Drawing.Imaging.PixelFormat.Format32bppPArgb);
                try
                {
                    var source = BitmapSource.Create(picture.Width, picture.Height, 96 * scale, 96 * scale, System.Windows.Media.PixelFormats.Pbgra32, null, data.Scan0, data.Stride * picture.Height, data.Stride);
                    source.Freeze();
                    return source;
                }
                finally
                {
                    picture.UnlockBits(data);
                }
            }
        }
    }
}
