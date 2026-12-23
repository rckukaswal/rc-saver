# Changelog

All notable changes to RC Saver will be documented in this file.

## [1.3.1] - 2026-12-23

### Added
- **Overlay (PiP) support in `Edit Full Video`:** added **`Overlay`** as a 4th placement option inside **`Trim & place`** (`Before | Replace | After | Overlay`) with **`Position`** (`Top-L`, `Top-R`, `Bot-L`, `Bot-R`, `Center`), **`Size` (`15%–60%`)**, and **`Opacity` (`20%–100%`)**, composited offline by `FFmpeg` (`scale` + `colorchannelmixer` + `overlay`).

### Changed
- **Polished `Trim & fade` & `Trim & place` popups:** 1-line truncated filename with top-right **`×`** close button (removed duplicate bottom `Close` button), crisp red `12px` slider thumbs with live track fill, and clean bottom action row (`Reset` / `Done`).

## [1.3.0] - 2026-12-23

### Added
- **Inline Converter mode dropdown (`Cut Clips` / `Edit Full Video`):** placed right before `Video` inside the Converter editor bar so `Video | Audio` tabs stay completely hidden in `Cut Clips` mode (zero extra height or clutter).
- **`Edit Full Video` offline FFmpeg engine (`helper/edit_video.go`):** mark non-overlapping parts on the timeline with color-coded bars (`green` = music, `blue` = inserted video/image, `amber` = removed part) and export a single edited video offline via opaque `file_id` references (original stays safe).
- **`Video` tab:** **`Remove part`** (clearer name for Cut out), **`Speed` (`0.5× / 1× / 1.5× / 2×`)**, and **`+ Insert clip / image`** with **`Trim & place`** popup (`Before part` / `Replace part` / `After part`, `Start / End` or `Duration` for images, `Volume`, `Speed`; resolution & FPS auto-matched via `ffprobe`).
- **`Audio` tab:** `Original` volume slider + mute toggle, **`+ Choose music` / `+ Add more music`** tracks, track `⋮` menu (`Trim & fade`, `Rename`, `Delete`), and **`Trim & fade`** popup (`Need XX.X s` lock, waveform preview, `Volume`, `Fade in`, `Fade out`, `Enter at`, `Speed`, `Repeat if song is shorter`, `Reset`, `Done`).

### Security
- Added `ValidateEditParts` (`helper/edit_video_test.go`) enforcing non-overlapping bounds, strict `file_id` format checks, bounded volumes (`0–150%`), speeds (`0.5–2.0×`), fades (`0–10s`), and auto-cleaned temp dirs (`rc-saver-edit-*`). Zero open network ports.

## [1.2.1] - 2026-12-22

### Changed
- **Dedicated `Converter` tab (`✂`):** added a dedicated Converter view right next to Downloads in the top header (`Home · Downloads · Converter · Settings · Close`) with full `400 × 550 px` space for previewing, dragging & dropping, choosing any local file from disk (`choose_file`), trimming, and converting without cramped popups.
- **Smart `[→]` / `[←]` time capture:** removed the separate `Start from player` / `End from player` buttons that could pull timestamps from an external player even while previewing a video inside RC Saver. Now `[→]` / `[←]` read RC Saver's own player time when a video is loaded, and automatically fall back to Linux MPRIS OS player time only when no video is loaded inside RC Saver.
- **Simplified Downloads `Convert…` sheet:** removed the embedded player and trim controls from Downloads conversion — `Convert…` now opens a fast, compact full-file format converter (`Type`, `Format`, `Quality`, `Convert`). Home download-screen Trim remains unchanged.
- **Cleaner `⋮` file menu:** removed the top 4-icon strip (`Copy link` and `Remove from list` stay on hover icons / multi-select / missing-file cleanup) and moved `Rename` and `Show in folder` into the vertical list with clear text labels. `Modify clip…` opens the original full file directly inside the new `Converter` tab with saved trim pre-filled.

## [1.2.0] - 2026-12-22

### Added
- **Linux MPRIS OS player time sync (`player_time`):** added `Start from player` and `End from player` buttons inside `Trim & Convert…` on Linux to pull exact playback timestamps from running media players (VLC, MPV, Celluloid, Totem, SMPlayer, Haruna) over read-only session D-Bus (`/usr/bin/dbus-send`, zero network ports). Windows cleanly returns `supported: false`.
- **Drag & Drop local preview:** drag and drop any saved video/audio file directly onto the `Trim & Convert…` player box (works in both Firefox and Chrome) for instant offline playback and trimming without creating temp preview copies.
- **One-time folder linking (Chrome / Edge / Brave standalone page):** strictly guarded to `STANDALONE` extension origin (`chrome-extension://`) via the File System Access API (`showDirectoryPicker`), saving the `FileSystemDirectoryHandle` in IndexedDB for instant zero-copy offline preview of matching files.
- **Non-destructive `Modify clip…`:** saved trimmed/converted clips now persist `{ parent_file, parent_folder_id, trim_start, trim_end, convert_mode }` in history so reopening them via `Modify clip…` targets the original full file with previous `Start` / `End`, mode, format, and quality pre-filled (falling back to the clip itself if the original file is missing).

### Security
- Added `player_time` to `AllowedCommands` with fixed `/usr/bin/dbus-send` arguments, `1.5s` per-call timeout, no shell execution, no URL/title logging, and zero open network ports.

## [1.1.5] - 2026-12-22

### Fixed
- **`youtu.be` login cookie lookup:** when `Use my browser login` is enabled on a `youtu.be` short link or `youtube-nocookie.com` URL, RC Saver now also reads `youtube.com` session cookies (instead of only `youtu.be`, which has no login cookies).
- **Netscape cookie formatting:** ensured `include_sub = TRUE` entries always carry a leading `.` domain prefix inside `WriteTempCookies`.
- **Login toggle persistence & `Retry with login`:** persisted `rc_use_cookies` preference, honored it on `Retry` / `Retry all`, and added a clear `Retry with login` button when YouTube asks to confirm sign-in.

## [1.1.4] - 2026-12-22

### Fixed
- **YouTube `preview_stream` HTTP `403 Forbidden`:** resolved YouTube preview URLs via `--extractor-args "youtube:player_client=android_vr"` (verified returning `HTTP 206 Partial Content`), with automatic fallback to default client for non-YouTube or edge cases. Also attached `configureKillProcessGroup` to `preview_stream`.
- **`Change file` button contrast & crisp slider thumbs:** fixed `.rc-pop button.rc-pl-swap` specificity so the dark translucent pill stays readable over bright videos, and styled sleek seek/volume slider thumbs for both Firefox and Chrome.

## [1.1.3] - 2026-12-22

### Fixed
- **Instant Pause / Cancel (no more stuck `"Pausing..."`):** added cross-platform process-group/tree termination (`Setpgid` + `SIGKILL` to `-pgid` on Linux, `taskkill /F /T /PID` on Windows, `WaitDelay: 1.5s`) so cancelling/pausing PyInstaller `yt-dlp` and child `ffmpeg` processes stops downloading immediately while preserving `.part` files. Also ignores delayed progress events once `pauseRequested` is set.
- **`Trim & Convert…` preview reliability:** keeps `Load local file` and `Open in player` visible until `loadedmetadata` actually fires, adds `onerror` + `8s` timeout feedback, and adds a corner `Change file` button after loading a video (so you are never stuck with a black `0:00 / 0:00` box).
- **Accurate batch `Total %`:** auto-resets completed session counters when starting a new download after the previous batch finishes (saved items remain intact in Downloads history).

### Changed
- Removed the duplicate `History` button from the top header — Downloads (`↓`) now serves as the single unified view (`Home · Downloads · Settings · Close`).
- Clarified the `Split convert` tooltip explaining how it frees download slots during conversion.

## [1.1.2] - 2026-12-22

### Changed
- **Unified Downloads Queue (no tabs):** replaced the 5-tab bar with the same clean **Search + collapsible Filter** bar used in History (`Status`: `All status`, `Pending`, `Downloading`, `Converting`, `Waiting`, `Paused`, `Completed`, `Failed`, `Missing`; `Type`; `Sort`; `Reset`), plus clickable status counts inside the `Total` summary card. Saves vertical height inside `400 × 610 px`.
- **Clean, repeat-free status labels:** status chips use full plain words (`Downloading`, `Converting`, `Pending`, `Paused`, `Failed`), and card meta lines show pure metrics without repeating the chip word or confusing `1/2` tags (e.g., `Video · 66% · 19.2 Mbps · 33.0 / 50.0 MB · ETA 00:07`, `42% · 3.2x · 01:12 / 02:50`).
- **Consistent speed & size units:** standardized speed to **`Mbps`** (`Kbps` below `1 Mbps`) and file sizes to decimal **`MB` / `GB`** (removed `MiB` / `KiB` mismatch) across both the Go helper and extension UI.

## [1.1.1] - 2026-12-22

### Fixed
- **Live progress stuck at `2%` (`Preparing...`):** `--print after_move:...` in `yt-dlp` implicitly enables `--quiet`, which suppressed progress and post-processor lines. Added `--no-quiet`, `--progress`, `postprocess` progress template (`RCSAVER_PP|`), and `ffmpeg -stats` so live download %, speed, ETA, and convert % update smoothly in real time.
- **Invisible `Save` button in Light mode (`Trim & Convert…`):** fixed CSS specificity where `.rc-pop button { background: transparent }` overrode `button.pri`. Primary (`Save`, `Download`), secondary (`Close`), and danger (`Delete`) buttons are now crisp in both Light and Dark themes.
- **In-panel `Trim & Convert…` video preview (zero open ports):** auto-loads `preview_stream` when a source URL exists, and adds a `Load local file` picker (`URL.createObjectURL`) so offline/exact saved files play and trim smoothly inside RC Saver without opening any localhost port.

### Added
- **2-step live progress:** clear `1/2 DL XX%` (blue) → `2/2 CV XX%` (amber) step chips with separate `dl_percent` / `cv_percent` tracking.
- **Floating top toast + optional desktop notification:** replaces the static green completion banner with a zero-layout-shift floating top toast (`4.5s` auto-dismiss) plus optional browser notifications (`Settings > Appearance`).
- **5-tab Downloads Queue (`All | Active | Wait | Done | Fail`):** `All` displays the current session queue grouped by Active, Waiting, Failed, and Completed.
- **Missing local file detection (`check_files`):** flags entries removed/moved outside RC Saver with a `Missing` badge, adapts the `⋮` menu (`Open folder`, `Download again…`, `Remove missing entry`), and adds a one-click `Clean missing` bar (with 6s `Undo`).
- **Multi-format badges & smart filename tags:** shows crisp `[MP4]` / `[MP3]` pills right beside Done/History titles (plus `Trimmed` / `Converted` / quality details), and adds clean disk tags (`[720p]`, `[320k]`, `[clip MMmSSs-MMmSSs]`) when non-default quality or trimming is selected.

## [1.1.0] - 2026-12-22

### Added
- **Fixed-Size Extension Frame (`400 × 610 px`):** consistent size across all views (`Main`, `Queue`, `History`, `Settings`, and `standalone`) with a single-line compact header (`Home`, `Downloads` badge, `History`, `Settings`, `Close`) so nothing wraps or shifts size.
- **Pause / Resume & Split Convert Pipeline:** real `.part`-preserving Pause/Resume (`yt-dlp --continue` + `--http-chunk-size 10M`), `Pause all` / `Resume all`, inline circular pause/resume/cancel buttons right beside each item's bar, color-coded phases (`Downloading` blue, `Converting` amber, `Paused` gray), `Parallel: 1x–6x`, `Split convert: ON/OFF` (frees download slots immediately when conversion begins), and live combined `Total: X.X MB/s` in a unified summary card that auto-hides when done.
- **4-Tab Queue (`Active | Queued | Done | Failed`):** adds `Move to top` for queued items and `Retry all` for failed items.
- **Unified Clean Done / History View:** 2-line file rows (no redundant green bars or repeated folder paths), pinned footer showing the folder path once (with 6s `Undo` after `Remove from list`), live Search, collapsible `Type` / `Date` / `Sort` / `Reset` filter bar, multi-select bulk `Copy links` / `Remove from list`, and hover/focus actions (`Show in folder`, `Copy link`, `⋮` menu).
- **Rich Local File Actions (`show_file`, `open_file`, `rename_file`, `delete_file`, `convert_file`):** all protected by `ResolveSafeChild` (no traversal, separators, symlinks, or overwrites). Includes `Play`, `Rename`, `Trim & Convert…` (`Video`, `Audio`, `Video (no audio)`, 8 video + 9 audio formats, `m:ss.mmm` trim, on-demand stream or OS player preview), `Download again…`, `Open source page`, and confirmed permanent `Delete file`.
- **Player Volume Control:** added Mute/Volume icon and horizontal volume slider inside the video player bar.
- Expanded `MAX_HISTORY` from `100` to `1000`.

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
