# RC Saver Native Messaging Protocol (v1)

Host name: `com.rcsaver.helper`  
Transport: Chrome Native Messaging (`stdin` / `stdout`, 4-byte little-endian length prefix + UTF-8 JSON).  
Network ports opened: **none**.

Limits:
- Maximum incoming message size: `1 MiB` (helper rejects oversized frames with `BAD_ARGS` and closes the stream).
- Safe outgoing message ceiling: `900 KiB` (well below Chrome's `1 MiB` hard limit).

## Message shapes

Request:
```json
{ "id": "r_1", "cmd": "download", "args": { "url": "https://...", "format": "mp4", "quality": "1080p", "folder_id": "downloads", "subtitles": false, "thumbnail": false, "trim": { "start": 10.5, "end": 45.0, "accurate": false } } }
```

Streaming event:
```json
{ "id": "r_1", "event": "progress", "data": { "id": "r_1", "stage": "downloading", "phase": "download", "percent": 42.3, "dl_percent": 42.3, "cv_percent": 0, "speed": "4.2MiB/s", "speed_bps": 4404019, "eta": "00:12", "size": "52.1MiB" } }
{ "id": "r_2", "event": "tool_progress", "data": { "tool": "ffmpeg", "state": "verifying", "percent": 100, "message": "Verifying SHA-256 checksum" } }
{ "id": "auto-ytdlp", "event": "tool_updated", "data": { "tool": "yt-dlp", "version": "...", "previous_version": "..." } }
```

Final reply:
```json
{ "id": "r_1", "ok": true, "data": { "file": "clip [id].mp4", "folder_id": "downloads", "folder_label": "Downloads/", "size_bytes": 18432000 } }
{ "id": "r_1", "ok": false, "error": { "code": "TOOL_FAILED", "message": "..." } }
```

## Whitelisted commands

| Command | Purpose |
|---|---|
| `ping` | Returns app info, `helper_version`, `protocol_version`, `extension_id`, OS/arch, `tools_ready`, defaults |
| `tools_status` | Versions, backup availability, and optional remote update check (`check_remote: true`) |
| `setup_tools` | Downloads and SHA-256 verifies missing tools (`yt-dlp`, `ffmpeg`, `deno`) |
| `repair_tools` | Force re-downloads and re-verifies all three tools |
| `update_ytdlp` | Updates `yt-dlp` atomically with backup and self-test rollback |
| `update_tools` | Installs/updates a specific tool (`yt-dlp`, `ffmpeg`, `deno`) |
| `rollback_tool` | Swaps back the previous backed-up version of a tool |
| `list_folders` | Returns registered opaque `{ id, label }` folder entries |
| `choose_folder` | Opens OS native folder picker; returns opaque `folder_id` + label |
| `choose_file` | Opens OS native file picker; returns opaque `file_id` + basename |
| `open_folder` | Opens a registered `folder_id` in the OS file manager |
| `show_file` | Reveals and selects a saved file inside a registered `folder_id` (D-Bus `ShowItems` on Linux, `explorer /select` on Windows) |
| `open_file` | Opens a saved file inside a registered `folder_id` using the OS default media player |
| `rename_file` | Safely renames a file inside a registered `folder_id` (refuses traversal, symlinks, and overwriting existing files) |
| `delete_file` | Permanently deletes a regular file inside a registered `folder_id` (refuses directories and symlinks) |
| `convert_file` | Offline `ffmpeg` trim/convert/extract on a saved file (`va`, `a`, `v` modes; 8 video + 9 audio formats; streams progress) |
| `check_files` | Batch existence check (`os.Lstat` inside `ResolveSafeChild`) for up to 500 saved items; returns `{ missing: [...] }` |
| `player_time` | Linux-only read-only MPRIS query via `/usr/bin/dbus-send` (`{ file }` hint); returns `{ supported, found, player, position, duration, message }` (Windows returns `supported: false`) |
| `info` | Fetches video/playlist metadata via `yt-dlp --dump-single-json --flat-playlist` |
| `preview_stream` | Resolves a direct progressive `http(s)` preview stream URL for native in-panel `<video>` playback |
| `download` | Downloads media or processes a local `file_id` with streaming progress (`--continue`, `--http-chunk-size 10M`, optional `fragments`) |
| `cancel` | Cancels a running job by `job_id` |
| `list_jobs` | Returns snapshots of active running jobs |
| `get_settings` | Reads helper settings (`auto_update_ytdlp`, `default_folder_id`) |
| `set_settings` | Updates helper settings |
| `uninstall` | Removes host registrations, tools, backups, and helper (`keep_settings` option) |

## Error codes

`UNKNOWN_COMMAND`, `BAD_ARGS`, `BAD_ORIGIN`, `TOOLS_MISSING`, `TOOL_FAILED`, `NETWORK`, `CANCELLED`, `FOLDER_DENIED`, `FILE_DENIED`, `NOT_FOUND`, `INTERNAL`.
