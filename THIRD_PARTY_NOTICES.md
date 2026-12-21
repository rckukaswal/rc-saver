# Third-Party Notices & Credits

RC Saver is made possible by the following open-source projects. **Thank you** to their maintainers and contributors.

## Runtime tools downloaded on the user's computer

RC Saver does **not** bundle or redistribute `yt-dlp`, `FFmpeg`, or `Deno` binaries inside this repository, the Chrome/Firefox extensions, or the online helper installers. On first connection, the local helper downloads them directly from their official upstream releases and verifies each file against the publisher's SHA-256 checksum.

| Project | Purpose in RC Saver | License | Official Link |
|---|---|---|---|
| **yt-dlp** | Media metadata lookup, video/audio extraction, playlist handling | Unlicense (Public Domain) | https://github.com/yt-dlp/yt-dlp |
| **FFmpeg** | Merging video + audio streams, format conversion, clip trimming, local file extraction | LGPL v2.1+ / GPL v2+ (depending on build) | https://ffmpeg.org |
| **BtbN/FFmpeg-Builds** | Automated static FFmpeg builds with published `checksums.sha256` (Windows & Linux) | GPL (static builds) | https://github.com/BtbN/FFmpeg-Builds |
| **Deno** | External JavaScript runtime used by `yt-dlp` for YouTube | MIT License | https://deno.com · https://github.com/denoland/deno |

> **Offline installer note (Phase 6):** If a future offline installer redistributes `yt-dlp`, `FFmpeg` (GPL build), or `Deno` binaries inside the installer archive, that release must bundle the corresponding upstream license texts, source-offer notice (for GPL FFmpeg builds), and copyright notices.

## Build & development tools

| Project | Purpose | License | Official Link |
|---|---|---|---|
| **Go** standard library | Local Native Messaging helper (`helper/`, zero external Go modules) | BSD-3-Clause | https://go.dev |
| **Inno Setup** | Optional Windows installer compiler (`installer/windows/rc-saver.iss`) | Inno Setup License | https://jrsoftware.org/isinfo.php |

## Trademarks & non-affiliation

- RC Saver is an independent open-source project and is **not** affiliated with, sponsored by, or endorsed by **yt-dlp**, **FFmpeg**, **BtbN**, **Deno**, **Google/Chrome**, **Mozilla/Firefox**, **YouTube**, **X**, **Instagram**, **LinkedIn**, **Facebook**, **TikTok**, **WhatsApp**, or any other listed service.
- Platform names and inline brand icons are used solely to identify supported websites.
- All trademarks belong to their respective owners.
