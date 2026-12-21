# Building & Running RC Saver

## 1. Prerequisites
- Go 1.26+ (for building the helper; Linux can cross-compile the Windows `.exe` directly)
- Google Chrome (Chromium, Brave, and Edge also supported via manifest registration)
- Optional on Linux for native dialogs: `zenity` or `kdialog`
- Optional on Windows for packaging `.exe` setup: Inno Setup 6 (`iscc`)

## 2. Build the helper

```bash
cd helper
go test -v ./...

# Linux binary
go build -trimpath -ldflags="-s -w" -o rc-saver-helper .

# Windows binary (cross-compiled from Linux or built natively on Windows)
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o rc-saver-helper.exe .
```

## 3. Install the helper (per user, no admin/root required)

### One-click standalone installer (Linux, via GitHub Releases)
```bash
sh ~/Downloads/rc-saver-install.sh
```
Downloads the matching `amd64`/`arm64` binary from [GitHub Releases](https://github.com/rckukaswal/rc-saver/releases/latest), verifies its SHA-256 checksum against `SHA256SUMS.txt`, and registers Chrome, Chromium, Brave, Edge, and Firefox.

### Local repo installer (Linux)
```bash
sh installer/linux/install.sh
```
To remove:
```bash
sh installer/linux/uninstall.sh --keep-settings   # keep settings
sh installer/linux/uninstall.sh                   # remove everything
```

### Windows
Automated builds compile `rc-saver-setup.exe` in `.github/workflows/release.yml`. To compile manually on Windows (Inno Setup 6):
```bat
iscc installer\windows\rc-saver.iss
```
Run `installer\windows\Output\rc-saver-setup.exe` once. Windows may show an "unknown publisher" SmartScreen warning until code-signed — choose **More info** → **Run anyway**.

## 4. Load the extension

### Google Chrome / Edge / Brave / Chromium (`chrome/`)
1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the **`chrome/`** folder.
4. Confirm the Extension ID is **`fgkbeanmhpnanjkapbnoglddchghbngf`** (locked by `key` in `chrome/manifest.json`).
5. Click the RC Saver toolbar icon (or press `Alt+Shift+R`) on any video page.

### Firefox (`firefox/`)
1. **Temporary (instant test)**: open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on...** → select **`firefox/manifest.json`**.
2. **Permanent personal use**: use Firefox Developer Edition / Nightly (`xpinstall.signatures.required = false`), or sign `firefox/` as an *unlisted* `.xpi` on Mozilla Add-ons.
3. Confirm the Add-on ID is **`rc-saver@rcsaver.local`**.
4. Click the RC Saver toolbar icon (or press `Alt+Shift+R`) on any video page.

On first connection (from either browser), the helper downloads and SHA-256 verifies `yt-dlp`, `ffmpeg`, and `Deno` automatically.

## 5. Automated CI & releases
- `.github/workflows/ci.yml` runs Go tests, cross-compiles, Native Messaging security tests, and JS/JSON/shell checks on every push/PR to `main`.
- `.github/workflows/release.yml` publishes Linux, Windows, Inno Setup installer, standalone `.sh`, extension zips, and `SHA256SUMS.txt` whenever a `v*` tag is pushed.

See [../THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) for credits and upstream licenses of `yt-dlp`, `FFmpeg`, `Deno`, Go, and Inno Setup.
