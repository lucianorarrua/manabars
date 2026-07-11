using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace ManaBars.App.Rendering;

/// <summary>
/// A static (non-animating) frame of the mana orb, reproducing
/// <c>assets/orb/manabars-orb.svg</c> and the GNOME Cairo port
/// (<c>packages/platforms/gnome/src/ext/orb-draw.js</c>) in WPF drawing. The tray
/// icon and the flyout header orbs both use it: the fill drains with the remaining
/// level and the palette is the presenter's severity color.
///
/// Everything is authored in the SVG's 200×200 design space; callers scale it via a
/// <see cref="DrawingImage"/> (vector, for the flyout) or a
/// <see cref="RenderTargetBitmap"/> (fixed-size, for the tray icon).
/// </summary>
public static class OrbRenderer
{
    private const double View = 200;
    private const double Cx = 100;
    private const double Cy = 100;
    private const double R = 80;

    /// <summary>One severity's orb colors: wave crest/body/floor, halo, drained fill.</summary>
    private sealed record Palette(Color Top, Color Mid, Color Bot, Color Glow, Color Bg);

    private static Color Rgb(double r, double g, double b, double a = 1) =>
        Color.FromArgb(
            (byte)Math.Round(a * 255),
            (byte)Math.Round(r * 255),
            (byte)Math.Round(g * 255),
            (byte)Math.Round(b * 255));

    // Straight from the SVG presets (orb-draw.js PALETTE / design/orb-animation.md).
    private static readonly IReadOnlyDictionary<string, Palette> Palettes =
        new Dictionary<string, Palette>(StringComparer.OrdinalIgnoreCase)
        {
            ["green"] = new(
                Rgb(0.545, 0.941, 0.722),
                Rgb(0.184, 0.749, 0.42),
                Rgb(0.059, 0.478, 0.255),
                Rgb(0.204, 0.82, 0.49, 0.7),
                Rgb(0.051, 0.125, 0.086)),
            ["orange"] = new(
                Rgb(1.0, 0.824, 0.478),
                Rgb(1.0, 0.624, 0.039),
                Rgb(0.659, 0.373, 0.0),
                Rgb(1.0, 0.69, 0.125, 0.6),
                Rgb(0.141, 0.09, 0.024)),
            ["red"] = new(
                Rgb(1.0, 0.541, 0.584),
                Rgb(1.0, 0.231, 0.306),
                Rgb(0.627, 0.071, 0.122),
                Rgb(1.0, 0.353, 0.416, 0.6),
                Rgb(0.141, 0.039, 0.051)),
        };

    // The five bubbles: base x, radius, per-bubble white opacity (mb-b1..b5).
    private static readonly (double X, double Radius, double Opacity)[] Bubbles =
    {
        (80, 3.6, 0.7),
        (118, 2.6, 0.6),
        (96, 3.0, 0.62),
        (128, 2.2, 0.5),
        (66, 2.4, 0.55),
    };

    /// <summary>A frozen vector drawing of the orb for the given remaining % (0–100).</summary>
    public static Drawing BuildDrawing(double fillPct, string severity)
    {
        var p = Palettes.TryGetValue(severity ?? "", out var found) ? found : Palettes["green"];
        var fill = Math.Clamp(fillPct / 100.0, 0, 1);

        var group = new DrawingGroup();
        using (var dc = group.Open())
        {
            // A transparent bounding rect fixes the drawing's bounds to the full
            // 200×200 design box so the glow that spills past the orb never shifts
            // the image's origin when scaled.
            dc.DrawRectangle(Brushes.Transparent, null, new Rect(0, 0, View, View));
            DrawGlow(dc, p);
            DrawEmpty(dc, p);
            DrawLiquid(dc, p, fill);
            DrawRings(dc, p);
            DrawGloss(dc);
        }

        group.Freeze();
        return group;
    }

    /// <summary>A scalable <see cref="DrawingImage"/> for an <c>Image</c> in the flyout.</summary>
    public static ImageSource BuildImageSource(double fillPct, string severity)
    {
        var image = new DrawingImage(BuildDrawing(fillPct, severity));
        image.Freeze();
        return image;
    }

    /// <summary>A fixed-size raster of the orb, for building the system-tray icon.</summary>
    public static BitmapSource RenderToBitmap(double fillPct, string severity, int pixelSize)
    {
        var drawing = BuildDrawing(fillPct, severity);

        var visual = new DrawingVisual();
        using (var dc = visual.RenderOpen())
        {
            dc.PushTransform(new ScaleTransform(pixelSize / View, pixelSize / View));
            dc.DrawDrawing(drawing);
            dc.Pop();
        }

        var rendered = new RenderTargetBitmap(pixelSize, pixelSize, 96, 96, PixelFormats.Pbgra32);
        rendered.Render(visual);
        rendered.Freeze();
        return rendered;
    }

    private static void DrawGlow(DrawingContext dc, Palette p)
    {
        // .mb-glow, static frame: pulse fixed at 0.5. A soft aura around the rim;
        // the opaque empty circle painted on top clips it to the halo outside r=80.
        const double pulse = 0.5;
        var alpha = 0.7 + 0.3 * pulse; // scales the glow color's own alpha
        var radius = R * (1.16 + 0.07 * pulse);

        var inner = R * 0.7;
        var brush = new RadialGradientBrush
        {
            GradientOrigin = new Point(0.5, 0.5),
            Center = new Point(0.5, 0.5),
            RadiusX = 0.5,
            RadiusY = 0.5,
            MappingMode = BrushMappingMode.RelativeToBoundingBox,
        };
        var edge = Fade(p.Glow, alpha);
        // Remap the Cairo r0..r1 gradient (solid inner disk to inner=r0) into the
        // WPF center..edge span so the halo reads the same.
        brush.GradientStops.Add(new GradientStop(edge, 0));
        brush.GradientStops.Add(new GradientStop(edge, inner / radius));
        brush.GradientStops.Add(new GradientStop(Fade(p.Glow, alpha * 0.85), (inner + 0.62 * (radius - inner)) / radius));
        brush.GradientStops.Add(new GradientStop(Fade(p.Glow, 0), 1));
        brush.Freeze();

        dc.DrawEllipse(brush, null, new Point(Cx, Cy), radius, radius);
    }

    private static void DrawEmpty(DrawingContext dc, Palette p)
    {
        dc.DrawEllipse(new SolidColorBrush(p.Bg), null, new Point(Cx, Cy), R, R);
    }

    private static void DrawLiquid(DrawingContext dc, Palette p, double fill)
    {
        dc.PushClip(new EllipseGeometry(new Point(Cx, Cy), R, R));

        // Surface height mirrors the SVG: y = 180 − fill·160. Static bobs.
        var surface = 180 - fill * 160;
        const double backBob = 1.75;
        const double frontBob = 0.0;

        dc.DrawGeometry(SolidBrush(p.Bot, 0.55), null, WaveFill(surface + backBob, 5, 0.05, 0));
        dc.DrawGeometry(SolidBrush(p.Mid, 1.0), null, WaveFill(surface + frontBob, 6, 0.06, 1));
        dc.DrawGeometry(SolidBrush(p.Top, 0.45), null, WaveBand(surface + frontBob, 6, 0.06, 1));

        if (fill > 0.02)
        {
            DrawBubbles(dc, surface);
        }

        dc.Pop();
    }

    /// <summary>A filled sine surface from <paramref name="baseY"/> down to the orb bottom.</summary>
    private static Geometry WaveFill(double baseY, double amp, double freq, double phase)
    {
        var geo = new StreamGeometry();
        using (var ctx = geo.Open())
        {
            ctx.BeginFigure(new Point(Cx - R - 10, View + 10), isFilled: true, isClosed: true);
            var points = new List<Point>();
            for (var x = Cx - R - 10; x <= Cx + R + 10; x += 4)
            {
                points.Add(new Point(x, baseY + amp * Math.Sin(freq * x + phase)));
            }
            points.Add(new Point(Cx + R + 10, View + 10));
            ctx.PolyLineTo(points, isStroked: false, isSmoothJoin: false);
        }

        geo.Freeze();
        return geo;
    }

    /// <summary>A thin crest band riding just above the wave surface.</summary>
    private static Geometry WaveBand(double baseY, double amp, double freq, double phase)
    {
        var geo = new StreamGeometry();
        using (var ctx = geo.Open())
        {
            ctx.BeginFigure(new Point(Cx - R - 10, baseY + 8), isFilled: true, isClosed: true);
            var points = new List<Point>();
            for (var x = Cx - R - 10; x <= Cx + R + 10; x += 4)
            {
                points.Add(new Point(x, baseY + amp * Math.Sin(freq * x + phase)));
            }
            points.Add(new Point(Cx + R + 10, baseY + 8));
            ctx.PolyLineTo(points, isStroked: false, isSmoothJoin: false);
        }

        geo.Freeze();
        return geo;
    }

    private static void DrawBubbles(DrawingContext dc, double surface)
    {
        // Static frame: progress fixed at 0.5 (orb-draw.js animating:false path).
        const double progress = 0.5;
        var y = 180 - progress * 92;
        if (y < surface)
        {
            return;
        }

        var alpha = BubbleAlpha(progress);
        if (alpha <= 0)
        {
            return;
        }

        var scale = 0.6 + 0.4 * progress;
        foreach (var b in Bubbles)
        {
            dc.DrawEllipse(SolidBrush(Colors.White, alpha * b.Opacity), null, new Point(b.X, y), b.Radius * scale, b.Radius * scale);
        }
    }

    private static void DrawRings(DrawingContext dc, Palette p)
    {
        dc.DrawEllipse(null, new Pen(SolidBrush(Colors.White, 0.35), 1.5), new Point(Cx, Cy), R - 1, R - 1);
        dc.DrawEllipse(null, new Pen(SolidBrush(p.Bot, 0.4), 1), new Point(Cx, Cy), R - 1, R - 1);
    }

    private static void DrawGloss(DrawingContext dc)
    {
        // Top-left gloss ellipse: rx27 ry16 rotated −25° at (72,60).
        var upper = new EllipseGeometry(new Point(0, 0), 27, 16)
        {
            Transform = new TransformGroup
            {
                Children =
                {
                    new RotateTransform(-25),
                    new TranslateTransform(72, 60),
                },
            },
        };
        dc.DrawGeometry(SolidBrush(Colors.White, 0.55), null, upper);

        // Faint lower reflection.
        dc.DrawGeometry(SolidBrush(Colors.White, 0.16), null, new EllipseGeometry(new Point(128, 142), 11, 5));
    }

    private static SolidColorBrush SolidBrush(Color color, double alpha)
    {
        var brush = new SolidColorBrush(Color.FromArgb((byte)Math.Round(alpha * 255), color.R, color.G, color.B));
        brush.Freeze();
        return brush;
    }

    private static Color Fade(Color color, double alphaScale) =>
        Color.FromArgb((byte)Math.Round(color.A * alphaScale), color.R, color.G, color.B);

    /// <summary>.mb-bubble opacity envelope: 0 → .85 (15%) → .55 (80%) → 0 (100%).</summary>
    private static double BubbleAlpha(double progress)
    {
        if (progress < 0.15)
        {
            return progress / 0.15 * 0.85;
        }

        if (progress < 0.8)
        {
            return 0.85 - (progress - 0.15) / 0.65 * 0.3;
        }

        return 0.55 * (1 - (progress - 0.8) / 0.2);
    }
}
