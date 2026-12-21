<p align="center">
  <img src="chrome/icons/icon-128.png" width="84" height="84" alt="RC Saver logo">
</p>

<h1 align="center">RC Saver</h1>

<p align="center">
  Chrome &amp; Firefox extension to save videos and audio from supported sites using a secure local Go helper powered by <strong>yt-dlp</strong>, <strong>FFmpeg</strong>, and <strong>Deno</strong>.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-dc2c27.svg"></a>
  <img alt="Manifest V3" src="https://img.shields.io/badge/extension-Manifest%20V3-blue.svg">
  <img alt="Go 1.26+" src="https://img.shields.io/badge/helper-Go%201.26%2B-00ADD8.svg">
  <img alt="OS: Linux & Windows" src="https://img.shields.io/badge/platform-Linux%20%7C%20Windows-444.svg">
</p>

---

## How it works

Browser extensions cannot run `yt-dlp` or `FFmpeg` directly or write files to arbitrary folders. RC Saver uses **Native Messaging** — Chrome or Firefox launches a small local Go helper on demand over `stdin`/`stdout` JSON.

```text
Website tab (Shadow DOM panel UI)
   ↕
Extension background (chrome/ or firefox/)
   ↕  Native Messaging (stdin/stdout length-prefixed JSON — NO open port)
Local Go helper (rc-saver-helper)
   ├── yt-dlp   (video & audio downloads, metadata, playlists)
   ├── FFmpeg   (merging, conversion, trimming, local file extraction)
   └── Deno     (JavaScript runtime required for YouTube)
```

No background HTTP server and no open network port are ever created.

---

## Features

- **Separate ready-to-load extensions:** `chrome/` (Chrome, Chromium, Brave, Edge) and `firefox/` (Firefox 121+) sharing one single local helper.
- **Smart link detection:** auto-detects the active tab URL, offers a clipboard link banner, supports manual paste, and opens a local file picker for offline extraction/trimming.
- **Supported sources:** YouTube (videos, Shorts, playlists), X (Twitter), Instagram, LinkedIn, Facebook, TikTok, WhatsApp Web status (`blob:` capture), direct video/audio links, and 1000+ sites supported by `yt-dlp` (with built-in searchable list). DRM-protected streams are not supported.
- **Formats & quality:**
  - Video: `MP4`, `MKV`, `WebM` (`Best`, `2160p/4K`, `1080p`, `720p`, `480p`, `360p`)
  - Audio only: `MP3`, `M4A`, `Opus`, `WAV` (`Best`, `320`, `192`, `128 kbps`)
- **Trimming & playlists:** draggable/keyboard/typed `MM:SS.cs` trim handles, page video timestamp sync (`Set start` / `Set end`), fast stream copy vs. accurate re-encode toggle, and Playlist List/Grid views with sequential queue downloads.
- **Live download controls:** stage text, percentage, speed, ETA, file size, `Cancel`, `Open folder`, and persistent Download history.
- **Optional login-only support:** opt-in *Use my browser login* checkbox sends cookies strictly for that single download to a `0600` temp file that is deleted immediately after use.
- **Built-in Settings & Help:** Updates (version check, backup + Roll back, `auto-update yt-dlp`), Appearance (`System`/`Light`/`Dark`, `Left`/`Right`/`Popup`), Repair tools, Fresh install, Uninstall helper, comprehensive 11-section English Help guide, and About screen.
- **One-click helper install:** clicking **Install helper** inside the panel downloads `rc-saver-install.sh` (Linux) or `rc-saver-setup.exe` (Windows) directly from [GitHub Releases](https://github.com/rckukaswal/rc-saver/releases/latest).

---

## Security highlights

- **Locked exclusively to RC Saver:** Chrome ID `fgkbeanmhpnanjkapbnoglddchghbngf` (`allowed_origins`) and Firefox ID `rc-saver@rcsaver.local` (`allowed_extensions`). The Go helper verifies the calling origin in constant time on startup and exits with `BAD_ORIGIN` on any mismatch.
- **Zero open ports:** pure `stdin`/`stdout` Native Messaging with a 1 MiB frame guard.
- **Strict command whitelist & no shell:** fixed-field JSON only, `--ignore-config`, `--` before every validated `http`/`https` URL, never `--exec`.
- **Opaque IDs:** `choose_folder` and `choose_file` return opaque `folder_id`/`file_id` tokens rather than accepting raw filesystem paths from the browser.
- **Checksum-verified tools:** `yt-dlp`, `FFmpeg`, and `Deno` are verified with SHA-256 against official publisher checksum files before use; mismatches are deleted.
- **Redacted logs:** `rc-saver.log` strips URLs (`[redacted-url]`) automatically.

See [docs/security.md](docs/security.md) and [SECURITY.md](SECURITY.md) for full details.

---

## Quick start

### 1. Load the extension
- **Chrome / Edge / Brave / Chromium:** open `chrome://extensions` → enable **Developer mode** → **Load unpacked** → select **`chrome/`**.
- **Firefox (temporary test):** open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → select **`firefox/manifest.json`**. *(For permanent personal use: Firefox Developer Edition/Nightly or Mozilla AMO unlisted signing.)*

### 2. Install the local helper (no admin/root required)
- **From inside the panel (recommended once released):** click **Install helper** to download `rc-saver-install.sh` (Linux) or `rc-saver-setup.exe` (Windows) from GitHub Releases and run it once. The panel auto-connects within 2 seconds.
  - Linux: `sh ~/Downloads/rc-saver-install.sh`
  - Windows: open `rc-saver-setup.exe` *(Windows SmartScreen may show an "unknown publisher" notice until the installer is code-signed — choose **More info** → **Run anyway**)*.
- **From this repository (local/offline):**
  ```bash
  sh installer/linux/install.sh
  ```
  See [docs/build.md](docs/build.md) for building Go binaries and compiling the Windows Inno Setup installer.

---

## Project layout

```text
rc-saver/
├── chrome/                # MV3 extension for Chrome, Edge, Brave, Chromium
├── firefox/               # MV3 extension for Firefox 121+
├── helper/                # Shared zero-dependency Go Native Messaging helper
├── installer/
│   ├── linux/             # Standalone install.sh & uninstall.sh
│   └── windows/           # Inno Setup script (rc-saver.iss)
├── .github/workflows/     # CI tests & automated multi-OS GitHub Release builds
├── docs/                  # build.md, protocol.md, security.md, release-checklist.md
└── tests/                 # Native Messaging security test suite & checklists
```

---

## Documentation

- [Build & Run Guide](docs/build.md)
- [Native Messaging Protocol (v1)](docs/protocol.md)
- [Security Architecture](docs/security.md)
- [Release & Publishing Checklist](docs/release-checklist.md)
- [Installer Verification Checklist](tests/installer-checklist.md)
- [Roadmap](ROADMAP.md)
- [Changelog](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md)
- [Security Policy](SECURITY.md)
- [Third-Party Notices & Credits](THIRD_PARTY_NOTICES.md)

---

## Credits & third-party tools

A big thank you to the open-source projects that power RC Saver's downloads and media processing (fetched directly from their official releases on the user's computer, not bundled in this repository):

- **[yt-dlp](https://github.com/yt-dlp/yt-dlp)** (*Unlicense*) — video/audio downloading, metadata, and playlists.
- **[FFmpeg](https://ffmpeg.org)** (*LGPL/GPL*) & **[BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds)** — merging, converting, trimming, and local file extraction.
- **[Deno](https://deno.com)** (*MIT License*) — JavaScript runtime used by `yt-dlp` for YouTube.
- **[Go](https://go.dev)** (*BSD-3-Clause*) & **[Inno Setup](https://jrsoftware.org/isinfo.php)** — helper binary and Windows installer packaging.

Full attribution and licensing details: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

*RC Saver is not affiliated with or endorsed by yt-dlp, FFmpeg, BtbN, Deno, Google, Mozilla, or any supported website.*

---

## Fair use & license

Download only videos and audio you own or have permission to save, and respect each website's terms of service.

RC Saver's own source code is released under the **[MIT License](LICENSE)** (`Copyright (c) 2026 rckukaswal`).
