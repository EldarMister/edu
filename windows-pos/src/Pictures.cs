using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Http;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>Pictures of the café: a photo of an addition, the QR code of a payment. Each is read once.</summary>
    static class Pictures
    {
        static readonly Dictionary<string, Task<ImageSource>> Known = new Dictionary<string, Task<ImageSource>>();

        /// <param name="address">A «data:» picture, a full address, or a path of the server.</param>
        public static Task<ImageSource> Get(Uri server, string address)
        {
            if (Known.TryGetValue(address, out var known) && !known.IsFaulted) return known;
            return Known[address] = Read(server, address);
        }

        static async Task<ImageSource> Read(Uri server, string address)
        {
            byte[] bytes;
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

        /// <summary>A photo as wide as its place and as high as that, cut to fill it. Empty until it is read.</summary>
        public static Border Rounded(Uri server, string address, double height, double radius = 4)
        {
            var box = new Border { Height = height, CornerRadius = new CornerRadius(radius), HorizontalAlignment = HorizontalAlignment.Stretch };
            Fill(box, server, address);
            return box;
        }

        static async void Fill(Border box, Uri server, string address)
        {
            try { box.Background = new ImageBrush(await Get(server, address)) { Stretch = Stretch.UniformToFill }; }
            catch (Exception error) { Log.Error("picture", error); }
        }
    }
}
