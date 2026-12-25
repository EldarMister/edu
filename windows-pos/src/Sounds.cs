using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Windows.Media;
using EduPos.Print;

namespace EduPos.Till
{
    /// <summary>The same sounds as in the browser: a message from the kitchen and a payment taken.</summary>
    static class Sounds
    {
        static readonly Dictionary<string, MediaPlayer> Players = new Dictionary<string, MediaPlayer>();

        public static void Play(string name)
        {
            try
            {
                if (!Players.TryGetValue(name, out var player))
                {
                    // Windows plays only a file, so the sound is put beside the settings once.
                    var file = Path.Combine(AppPaths.Data, name + ".mp3");
                    if (!File.Exists(file))
                    {
                        Directory.CreateDirectory(AppPaths.Data);
                        using (var source = Assembly.GetExecutingAssembly().GetManifestResourceStream(name + ".mp3"))
                        using (var target = File.Create(file)) source.CopyTo(target);
                    }
                    Players[name] = player = new MediaPlayer();
                    player.Open(new Uri(file));
                }
                player.Position = TimeSpan.Zero;
                player.Play();
            }
            catch (Exception error)
            {
                Log.Error("sound", error);
            }
        }
    }
}
