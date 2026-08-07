; Inno Setup script for the ManaBars Windows installer.
;
; Packages the self-contained `dotnet publish` output (the WPF app, the bundled
; sidecar and the provider logos) into a single ManaBars-Setup-<version>.exe.
;
; Deliberately a **per-user** install: it lands in %LOCALAPPDATA%\Programs\ManaBars,
; needs no administrator rights and therefore raises no UAC prompt — which matters
; because the binary is unsigned (see docs/adr/0008-release-artifacts.md).
;
; The installer does NOT touch autostart: the app owns that setting itself
; (Settings → autostart, per-user Run key), and two writers of the same key would
; fight. Settings live in %APPDATA%\ManaBars and survive uninstall.
;
; Compile (the release workflow does this):
;   ISCC.exe /DAppVersion=0.2.1 /DSourceDir=<published folder> ManaBars.iss

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef SourceDir
  #define SourceDir "..\..\..\..\..\dist-app"
#endif

#define AppName "ManaBars"
#define AppPublisher "lucianorarrua"
#define AppUrl "https://github.com/lucianorarrua/manabars"
#define AppExeName "ManaBars.App.exe"

[Setup]
; Never change AppId — it is how Windows recognises an upgrade of an existing install.
AppId={{EF3EC731-1669-40D7-B03C-4F218121CB6C}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#AppPublisher}
AppPublisherURL={#AppUrl}
AppSupportURL={#AppUrl}/issues
AppUpdatesURL={#AppUrl}/releases
VersionInfoVersion={#AppVersion}

PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
DisableDirPage=auto
UninstallDisplayIcon={app}\{#AppExeName}
UninstallDisplayName={#AppName}

OutputDir=Output
OutputBaseFilename=ManaBars-Setup-{#AppVersion}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\{#AppExeName}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExeName}"; Tasks: desktopicon

[Run]
; The app has no window of its own — it starts straight into the system tray.
Filename: "{app}\{#AppExeName}"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent

[InstallDelete]
; A previous version may have shipped a different set of bundled files (logos,
; sidecar); clear them so an upgrade never leaves orphans behind.
Type: filesandordirs; Name: "{app}\logos"
Type: filesandordirs; Name: "{app}\sidecar"
