using System.IO;
using System.Windows.Media.Imaging;
using ManaBars.App.Rendering;

namespace ManaBars.App.Dev;

/// <summary>
/// Dev-only (<c>--render-icon &lt;out.ico&gt;</c>): writes a multi-resolution
/// <c>.ico</c> of the mana orb (green, full) for the app/exe/installer icon. Each
/// size is a PNG-compressed frame in the ICO container (Vista+), so the small sizes
/// stay crisp. Run once and commit the result; it is referenced as ApplicationIcon.
/// </summary>
internal static class IconGenerator
{
    private static readonly int[] Sizes = { 16, 24, 32, 48, 64, 128, 256 };

    public static void Write(string outPath)
    {
        var frames = Sizes.Select(EncodePng).ToList();

        Directory.CreateDirectory(Path.GetDirectoryName(outPath)!);
        using var stream = File.Create(outPath);
        using var writer = new BinaryWriter(stream);

        // ICONDIR
        writer.Write((short)0);            // reserved
        writer.Write((short)1);            // type: icon
        writer.Write((short)frames.Count); // image count

        // ICONDIRENTRY table; data follows after all entries.
        var offset = 6 + 16 * frames.Count;
        for (var i = 0; i < frames.Count; i++)
        {
            var size = Sizes[i];
            writer.Write((byte)(size >= 256 ? 0 : size)); // width (0 = 256)
            writer.Write((byte)(size >= 256 ? 0 : size)); // height
            writer.Write((byte)0);   // color count
            writer.Write((byte)0);   // reserved
            writer.Write((short)1);  // color planes
            writer.Write((short)32); // bits per pixel
            writer.Write(frames[i].Length);
            writer.Write(offset);
            offset += frames[i].Length;
        }

        foreach (var png in frames)
        {
            writer.Write(png);
        }
    }

    private static byte[] EncodePng(int size)
    {
        var bitmap = OrbRenderer.RenderToBitmap(100, "green", size);
        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(bitmap));
        using var ms = new MemoryStream();
        encoder.Save(ms);
        return ms.ToArray();
    }
}
