using System.ComponentModel;
using ManaBars.App.Services;
using ManaBars.App.ViewModels;
using Wpf.Ui.Controls;

namespace ManaBars.App.Views;

/// <summary>
/// The Windows-11-style settings window. Edits bind to a <see cref="SettingsViewModel"/>;
/// theme and autostart apply live for instant feedback, and the full config is
/// committed (persisted + applied) when the window closes.
/// </summary>
public partial class SettingsWindow : FluentWindow
{
    private readonly SettingsViewModel _viewModel;

    public SettingsWindow(SettingsViewModel viewModel)
    {
        _viewModel = viewModel;
        InitializeComponent();
        DataContext = viewModel;
        _viewModel.PropertyChanged += OnViewModelPropertyChanged;
    }

    /// <summary>Theme picked in the combo — applied live so the change is visible at once.</summary>
    public event EventHandler<string>? ThemeChangeRequested;

    /// <summary>Autostart toggled — applied live (registry write).</summary>
    public event EventHandler<bool>? AutostartChangeRequested;

    /// <summary>The final config to persist + apply, raised when the window closes.</summary>
    public event EventHandler<AppConfig>? Committed;

    private void OnViewModelPropertyChanged(object? sender, PropertyChangedEventArgs e)
    {
        switch (e.PropertyName)
        {
            case nameof(SettingsViewModel.Theme):
                ThemeChangeRequested?.Invoke(this, _viewModel.Theme);
                break;
            case nameof(SettingsViewModel.Autostart):
                AutostartChangeRequested?.Invoke(this, _viewModel.Autostart);
                break;
        }
    }

    protected override void OnClosing(CancelEventArgs e)
    {
        _viewModel.PropertyChanged -= OnViewModelPropertyChanged;
        Committed?.Invoke(this, _viewModel.BuildConfig());
        base.OnClosing(e);
    }
}
