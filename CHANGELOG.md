# Changelog

All notable changes to RC Saver will be documented in this file.

## [1.0.3] - 2026-12-21

### Added
- **Parallel Downloads & Live Queue Manager:** download up to `1–4` videos simultaneously (`default: 3`) with `--concurrent-fragments 4` per video to maximize internet speed without hitting rate limits. Includes live header count badge, overall progress summary (`done/total · active · waiting · failed`), per-video progress bars, speed/size/ETA, `Cancel`, `Retry`, `Cancel all`, `Clear done`, and `Add to queue` support.

### Fixed
- **History page crash:** fixed `el()` not flattening mapped arrays (`state.history.map(...)`), which threw a `TypeError` whenever history had 1+ saved items.
- **Accurate progress stats:** added `--no-color`, exact byte-based percentage calculation (`downloaded_bytes / total_bytes`), and `Video 1/2` → `Audio 2/2` stream tracking so progress never silently zeros out on ANSI codes or jumps confusingly.

## [1.0.2] - 2026-12-21

### Fixed
- Streamed live `ffmpeg` stderr progress (splitting on `\r` and `\n`) during trimmed clip downloads (`--download-sections`) so percentage, speed, and elapsed/total time update in real time.
- Added fallback parsing for plain `[download] XX.X%` lines and immediate `Preparing...` / `Trimming...` stage feedback.
- Added left-click pointer-capture dragging on the video seek bar (`#sw`) for smooth scrubbing forward and backward.
- Prevented the `Open folder` button from wrapping onto two lines.

## [1.0.1] - 2026-12-21

### Fixed
- Replaced YouTube iframe embedding (which caused `Error 152-4` / `Error 153` on extension pages and music videos) with a new `preview_stream` helper command that streams a progressive `video/mp4` preview directly into a native `<video>` player inside the panel (zero ads, zero open ports, smooth Trim `Preview clip` and `Set start` / `Set end`).
- Fixed SPA navigation auto-detection (YouTube/IG/X/LinkedIn/FB), YouTube Radio Mix (`list=RD...`) defaulting to current video, and added a `Detected on this page` chooser list + refresh (`↻`) button.
- Fixed Trim handle drag capture, edge-clamped `MM:SS.cs` timestamps, and wider `Save to` dropdown.

## [1.0.0] - 2026-12-21

### Added
- Separate ready-to-load Manifest V3 extension folders: `chrome/` (Chrome, Chromium, Brave, Edge) and `firefox/` (Firefox 121+).
- Custom RC Saver brand icon (`rc-saver.svg` + `16`, `48`, `128 px` PNGs) matching the crimson UI theme.
- Zero-dependency Go Native Messaging helper (`helper/`) with Linux (`amd64`/`arm64`) and Windows (`amd64`) support.
- Exclusive browser lock verified in constant time inside the helper:
  - Chrome ID: `fgkbeanmhpnanjkapbnoglddchghbngf` (`allowed_origins`)
  - Firefox ID: `rc-saver@rcsaver.local` (`allowed_extensions`)
- Strict command whitelist, URL validation (`http`/`https`, no leading `-`, `--` separator, `--ignore-config`, no `--exec`), opaque `folder_id`/`file_id` references, ephemeral `0600` cookies, and URL-redacted logs.
- Checksum-verified (SHA-256) tool manager for `yt-dlp`, `FFmpeg`, and `Deno` with atomic updates, backup, self-test, auto-rollback, and `Repair tools`.
- Shadow DOM panel UI (System/Light/Dark theme, Left/Right/Popup dock, standalone fallback page for restricted browser tabs) with:
  - Tab auto-detection, clipboard link banner, manual paste, and local video file picker (audio extract & trim).
  - Distinct Video (`MP4`, `MKV`, `WebM`) and Audio (`MP3`, `M4A`, `Opus`, `WAV`) formats and qualities.
  - Trim handles (`MM:SS.cs` input, drag, keyboard arrows, page video sync, fast copy vs. accurate re-encode).
  - Playlist List/Grid view with sequential queue downloads.
  - WhatsApp Web status (`blob:`) capture inside the active tab.
  - Live progress (stage, %, speed, ETA, size), Cancel, Open folder, Download history, and comprehensive built-in English Help guide.
- 1-click GitHub Releases installer downloads from inside the panel (`rc-saver-install.sh` for Linux, `rc-saver-setup.exe` for Windows).
- Standalone Linux installer/uninstaller (`installer/linux/`) and Windows Inno Setup script (`installer/windows/rc-saver.iss`).
- Automated Go unit/security tests, Python Native Messaging security tests, and GitHub Actions CI & Release workflows.
- Complete open-source documentation (`README.md`, `ROADMAP.md`, `THIRD_PARTY_NOTICES.md`, `CONTRIBUTING.md`, `SECURITY.md`, `LICENSE`, `docs/*`).
