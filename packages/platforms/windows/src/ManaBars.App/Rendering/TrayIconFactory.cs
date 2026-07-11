using System.Runtime.InteropServices;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace ManaBars.App.Rendering;

/// <summary>
/// Turns a rendered orb bitmap into a <see cref="System.Drawing.Icon"/> for the
/// tray. H.NotifyIcon's <c>IconSource</c> only accepts URI-backed images, so the
/// dynamically drawn orb is handed to the tray via its <c>Icon</c> property instead.
/// The transient GDI icon handle is destroyed here after cloning into a managed,
/// handle-independent <see cref="System.Drawing.Icon"/>, so nothing leaks.
/// </summary>
public static class TrayIconFactory
{
    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool DestroyIcon(IntPtr handle);

    public static System.Drawing.Icon Create(double fillPct, string severity, int pixelSize)
    {
        var bitmap = OrbRenderer.RenderToBitmap(fillPct, severity, pixelSize);

        var stride = bitmap.PixelWidth * 4;
        var pixels = new byte[stride * bitmap.PixelHeight];
        var bgra = new FormatConvertedBitmap(bitmap, PixelFormats.Bgra32, null, 0);
        bgra.CopyPixels(pixels, stride, 0);

        using var gdi = new System.Drawing.Bitmap(
            bitmap.PixelWidth,
            bitmap.PixelHeight,
            System.Drawing.Imaging.PixelFormat.Format32bppArgb);
        var data = gdi.LockBits(
            new System.Drawing.Rectangle(0, 0, gdi.Width, gdi.Height),
            System.Drawing.Imaging.ImageLockMode.WriteOnly,
            System.Drawing.Imaging.PixelFormat.Format32bppArgb);
        Marshal.Copy(pixels, 0, data.Scan0, pixels.Length);
        gdi.UnlockBits(data);

        var handle = gdi.GetHicon();
        try
        {
            // Clone into a managed icon that owns its own data, then release the
            // GDI handle immediately — the clone survives independently.
            using var fromHandle = System.Drawing.Icon.FromHandle(handle);
            return (System.Drawing.Icon)fromHandle.Clone();
        }
        finally
        {
            DestroyIcon(handle);
        }
    }
}
