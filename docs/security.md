# RC Saver Security Model

RC Saver is designed so **only the official RC Saver Chrome extension** can launch or communicate with the local helper, and **only safe, fixed-field commands** can run.

## 1. Exclusive extension lock
- **Chrome/Chromium-family (`chrome/`)**: `chrome/manifest.json` includes a fixed 2048-bit RSA public `key`, locking the ID to `fgkbeanmhpnanjkapbnoglddchghbngf`. Host manifests list only `chrome-extension://fgkbeanmhpnanjkapbnoglddchghbngf/` in `allowed_origins`.
- **Firefox (`firefox/`)**: `firefox/manifest.json` locks the add-on ID to `rc-saver@rcsaver.local` via `browser_specific_settings.gecko.id`. Host manifests list only `rc-saver@rcsaver.local` in `allowed_extensions`.
- At startup, `helper/main.go` validates the calling browser arguments using constant-time comparison (`crypto/subtle.ConstantTimeCompare`):
  - Chrome: `argv[1]` must exactly equal `chrome-extension://fgkbeanmhpnanjkapbnoglddchghbngf/`.
  - Firefox: `argv[1]` basename must be `com.rcsaver.helper.json` and `argv[2]` must exactly equal `rc-saver@rcsaver.local`.
  - Any missing or mismatched origin receives `BAD_ORIGIN` and exits immediately with status `1`. There is no CLI flag or environment variable bypass.

## 2. Zero network attack surface
- Communication uses Chrome Native Messaging over `stdin`/`stdout` only.
- No localhost HTTP server, WebSocket, or open port is ever created, so websites and other local processes cannot reach the helper.

## 3. Command whitelist & zero raw flags
- Any command not in `AllowedCommands` (`helper/security.go`) is rejected with `UNKNOWN_COMMAND`.
- The extension never sends raw `yt-dlp` or `ffmpeg` CLI arguments.
- Helper constructs command slices directly with `exec.CommandContext` — never through a shell.
- `yt-dlp` always runs with `--ignore-config` and `--` before the validated URL; `--exec` is never used.

## 4. Strict input validation
- **URLs**: must parse as `http://` or `https://`, non-empty host, cannot start with `-`, no CR/LF/null bytes, max 4096 chars.
- **Formats & qualities**: exact allowlists (`mp4`, `mkv`, `webm`, `mp3`, `m4a`, `opus`, `wav`; matching resolution/bitrate enums).
- **Trim times**: finite numbers, `start >= 0`, `end > start`.
- **Folders & local files**: opaque IDs matching `^[a-zA-Z0-9_-]{1,32}$` only. Raw filesystem paths are never accepted from (or exposed to) the extension.
- **Playlist ranges**: validated strictly against `^[0-9]+(-[0-9]+)?(,[0-9]+(-[0-9]+)?)*$`.

## 5. Checksum-verified tools & safe extraction
- `yt-dlp`, `ffmpeg`, and `deno` are downloaded from official releases and checked against published SHA-256 checksum files before use. Checksum mismatches immediately delete the file.
- Zip extraction validates against Zip Slip (`..` traversal). Tar extraction inspects every entry before unpacking with `--no-same-owner`.
- Updates swap atomically with backup and self-test (`--version` / `-version`); failed self-tests automatically restore the previous version.

## 6. Ephemeral cookies & redacted logs
- Browser cookies are read **only** when the user explicitly checks *Use my browser login*.
- Control-character/CRLF injection is rejected before writing to a `0600` temp file (`os.CreateTemp`), which is deleted in `defer` when the request completes.
- Support logs (`rc-saver.log`) strip URLs (`[redacted-url]`) before writing.

## 7. XSS-safe extension UI
- The panel renders inside a closed-style isolated `Shadow DOM` (mode `open` for DevTools, CSS fully scoped) and uses `textContent` / safe DOM builders for all untrusted titles, channels, filenames, and error text.
