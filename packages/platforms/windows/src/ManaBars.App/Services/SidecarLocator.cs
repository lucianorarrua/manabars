using System.IO;

namespace ManaBars.App.Services;

/// <summary>
/// Finds the bundled sidecar executable. In a shipped build it sits under
/// <c>sidecar\manabars-sidecar.exe</c> next to the app (the csproj copies it
/// there). For a dev run straight from the repo it may not have been bundled yet,
/// so we also probe the sidecar package's <c>dist</c> output.
/// </summary>
public static class SidecarLocator
{
    private const string ExecutableName = "manabars-sidecar.exe";

    public static string? Locate()
    {
        var baseDir = AppContext.BaseDirectory;

        var bundled = Path.Combine(baseDir, "sidecar", ExecutableName);
        if (File.Exists(bundled))
        {
            return bundled;
        }

        // Dev fallback: walk up looking for packages/sidecar/dist/<exe>.
        var dir = new DirectoryInfo(baseDir);
        while (dir is not null)
        {
            var candidate = Path.Combine(dir.FullName, "packages", "sidecar", "dist", ExecutableName);
            if (File.Exists(candidate))
            {
                return candidate;
            }

            dir = dir.Parent;
        }

        return null;
    }
}
