using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Animation;
using ManaBars.App.Rendering;

namespace ManaBars.App.Controls;

/// <summary>
/// An animated mana orb (the flyout header orb). It redraws each frame from
/// <see cref="OrbRenderer"/>, advancing the SVG/GNOME animation phase, but only
/// while it is actually visible — so an idle (closed) flyout costs nothing. Honors
/// the system "animations off" setting, falling back to a static frame.
/// </summary>
public sealed class ManaOrb : FrameworkElement
{
    public static readonly DependencyProperty FillPctProperty = DependencyProperty.Register(
        nameof(FillPct), typeof(double), typeof(ManaOrb),
        new FrameworkPropertyMetadata(0.0, FrameworkPropertyMetadataOptions.AffectsRender));

    public static readonly DependencyProperty SeverityProperty = DependencyProperty.Register(
        nameof(Severity), typeof(string), typeof(ManaOrb),
        new FrameworkPropertyMetadata("green", FrameworkPropertyMetadataOptions.AffectsRender));

    private TimeSpan _start;
    private bool _started;
    private double _elapsed;
    private bool _hooked;

    public ManaOrb()
    {
        IsVisibleChanged += (_, _) => UpdateAnimationHook();
        Unloaded += (_, _) => Unhook();
    }

    public double FillPct
    {
        get => (double)GetValue(FillPctProperty);
        set => SetValue(FillPctProperty, value);
    }

    public string Severity
    {
        get => (string)GetValue(SeverityProperty);
        set => SetValue(SeverityProperty, value);
    }

    private static bool AnimationsEnabled => SystemParameters.ClientAreaAnimation;

    protected override void OnRender(DrawingContext drawingContext)
    {
        var size = Math.Min(ActualWidth, ActualHeight);
        if (size <= 0)
        {
            return;
        }

        var drawing = OrbRenderer.BuildDrawing(FillPct, Severity, _elapsed, _hooked);
        drawingContext.PushTransform(new ScaleTransform(size / 200.0, size / 200.0));
        drawingContext.DrawDrawing(drawing);
        drawingContext.Pop();
    }

    private void UpdateAnimationHook()
    {
        if (IsVisible && AnimationsEnabled)
        {
            Hook();
        }
        else
        {
            Unhook();
        }
    }

    private void Hook()
    {
        if (_hooked)
        {
            return;
        }

        _hooked = true;
        _started = false;
        CompositionTarget.Rendering += OnFrame;
    }

    private void Unhook()
    {
        if (!_hooked)
        {
            return;
        }

        _hooked = false;
        CompositionTarget.Rendering -= OnFrame;
        InvalidateVisual(); // settle on the resting frame
    }

    private void OnFrame(object? sender, EventArgs e)
    {
        if (e is not RenderingEventArgs rendering)
        {
            return;
        }

        if (!_started)
        {
            _start = rendering.RenderingTime;
            _started = true;
        }

        _elapsed = (rendering.RenderingTime - _start).TotalSeconds;
        InvalidateVisual();
    }
}
