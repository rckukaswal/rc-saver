; RC Saver Helper Installer (Windows, per-user, no admin rights required)
; Registers both Chrome-family (allowed_origins) and Firefox (allowed_extensions).
; Compile on Windows with Inno Setup 6: iscc installer\windows\rc-saver.iss
; Build helper binary first from repo root:
;   cd helper && GOOS=windows GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o rc-saver-helper.exe .

#define AppName "RC Saver Helper"
#define AppVersion "1.1.5"
#define AppPublisher "RC Saver"
#define HostName "com.rcsaver.helper"
#define ChromeExtensionID "fgkbeanmhpnanjkapbnoglddchghbngf"
#define AllowedOrigin "chrome-extension://fgkbeanmhpnanjkapbnoglddchghbngf/"
#define FirefoxExtensionID "rc-saver@rcsaver.local"

[Setup]
AppId={{8C2A9B4F-7D1E-4A31-9E12-6F0B4C5D2A77}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={localappdata}\RC-Saver\helper
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=rc-saver-setup
Compression=lzma2
SolidCompression=yes
UninstallDisplayName={#AppName}
UninstallDisplayIcon={app}\rc-saver-helper.exe
; Uncomment when code signing certificate is ready (Phase 6):
; SignTool=signtool sign /tr http://timestamp.digicert.com /td sha256 /fd sha256 /a $f

[Files]
Source: "..\..\helper\rc-saver-helper.exe"; DestDir: "{app}"; Flags: ignoreversion

[Registry]
; Google Chrome, Edge, and Brave Native Messaging registrations (locked to one origin)
Root: HKCU; Subkey: "Software\Google\Chrome\NativeMessagingHosts\{#HostName}"; ValueType: string; ValueName: ""; ValueData: "{app}\{#HostName}.json"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Microsoft\Edge\NativeMessagingHosts\{#HostName}"; ValueType: string; ValueName: ""; ValueData: "{app}\{#HostName}.json"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\{#HostName}"; ValueType: string; ValueName: ""; ValueData: "{app}\{#HostName}.json"; Flags: uninsdeletekey
; Firefox Native Messaging registration (uses separate manifest with allowed_extensions)
Root: HKCU; Subkey: "Software\Mozilla\NativeMessagingHosts\{#HostName}"; ValueType: string; ValueName: ""; ValueData: "{app}\firefox\{#HostName}.json"; Flags: uninsdeletekey

[Code]
function EscapeJsonPath(const S: String): String;
begin
  Result := S;
  StringChangeEx(Result, '\', '\\', True);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ChromeManifestPath: String;
  FirefoxManifestPath: String;
  ExePathEscaped: String;
  ChromeJson: String;
  FirefoxJson: String;
begin
  if CurStep = ssPostInstall then
  begin
    ExePathEscaped := EscapeJsonPath(ExpandConstant('{app}\rc-saver-helper.exe'));
    ChromeManifestPath := ExpandConstant('{app}\{#HostName}.json');
    FirefoxManifestPath := ExpandConstant('{app}\firefox\{#HostName}.json');

    ForceDirectories(ExpandConstant('{app}\firefox'));
    ForceDirectories(ExpandConstant('{localappdata}\RC-Saver\tools'));
    ForceDirectories(ExpandConstant('{localappdata}\RC-Saver\backup'));

    ChromeJson :=
      '{' + #13#10 +
      '  "name": "{#HostName}",' + #13#10 +
      '  "description": "RC Saver local helper (locked to Chrome extension {#ChromeExtensionID})",' + #13#10 +
      '  "path": "' + ExePathEscaped + '",' + #13#10 +
      '  "type": "stdio",' + #13#10 +
      '  "allowed_origins": [' + #13#10 +
      '    "{#AllowedOrigin}"' + #13#10 +
      '  ]' + #13#10 +
      '}' + #13#10;
    SaveStringToFile(ChromeManifestPath, ChromeJson, False);

    FirefoxJson :=
      '{' + #13#10 +
      '  "name": "{#HostName}",' + #13#10 +
      '  "description": "RC Saver local helper (locked to Firefox extension {#FirefoxExtensionID})",' + #13#10 +
      '  "path": "' + ExePathEscaped + '",' + #13#10 +
      '  "type": "stdio",' + #13#10 +
      '  "allowed_extensions": [' + #13#10 +
      '    "{#FirefoxExtensionID}"' + #13#10 +
      '  ]' + #13#10 +
      '}' + #13#10;
    SaveStringToFile(FirefoxManifestPath, FirefoxJson, False);
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  KeepSettings: Integer;
begin
  if CurUninstallStep = usUninstall then
  begin
    DeleteFile(ExpandConstant('{app}\{#HostName}.json'));
    DeleteFile(ExpandConstant('{app}\firefox\{#HostName}.json'));
    RemoveDir(ExpandConstant('{app}\firefox'));
    DelTree(ExpandConstant('{localappdata}\RC-Saver\tools'), True, True, True);
    DelTree(ExpandConstant('{localappdata}\RC-Saver\backup'), True, True, True);
    KeepSettings := MsgBox('Keep your RC Saver settings and logs?', mbConfirmation, MB_YESNO);
    if KeepSettings = IDNO then
    begin
      DelTree(ExpandConstant('{localappdata}\RC-Saver'), True, True, True);
    end;
  end;
end;
