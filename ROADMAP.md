# RC Saver Roadmap

All original phases and release/publishing items are preserved in full.

## Phase 1: Extension & Go helper skeleton
- [x] Consistent **RC Saver** branding across extension, helper, installers, and docs
- [x] Custom red RC Saver icon (`rc-saver.svg` + `16`, `48`, `128 px` PNGs)
- [x] Separate browser extension folders: `chrome/` (Chrome/Edge/Brave/Chromium) and `firefox/` (Firefox MV3)
- [x] Fixed MV3 Chrome RSA public `key` (`fgkbeanmhpnanjkapbnoglddchghbngf`) and Firefox `gecko.id` (`rc-saver@rcsaver.local`)
- [x] Shadow DOM panel UI + standalone fallback page for restricted browser tabs (in both `chrome/` and `firefox/`)
- [x] Go helper with Native Messaging framing, `ping`, `info`, `download`, `cancel`, `list_jobs`, `choose_folder`, `choose_file`, `open_folder`
- [ ] Live end-to-end verification with real YouTube / Instagram / local file downloads

## Phase 2: Security hardening
- [x] Single allowed origin in host manifests + constant-time origin verification in helper
- [x] Strict command whitelist (`UNKNOWN_COMMAND`)
- [x] URL validation (`http`/`https`, no leading `-`, `--` separator, `--ignore-config`, no `--exec`)
- [x] Opaque `folder_id` / `file_id` model (no raw paths accepted or leaked)
- [x] Oversized frame protection, CRLF-safe ephemeral `0600` cookie file, URL-redacted logs
- [x] Automated Go unit tests (`helper/security_test.go`) & Python Native Messaging tests (`tests/test-native-messaging.py`)
- [ ] Manual negative test with a second unpacked extension of a different ID in Chrome

## Phase 3: UI states & flows
- [x] `Not found`, `Waiting for install` (2s polling), `Setting up`, `Helper update needed`, `Connected`
- [x] Settings sub-pages (`Updates`, `Appearance`, `Repair and uninstall`, `Help`, `About`) with Back, Home, and version footer
- [x] Comprehensive built-in English Help guide
- [x] Distinct format option values, Cancel button, progress details (stage, speed, ETA, size), Open folder, Close (`×`) button, Download history, working Roll back handler, `chrome.storage.local`
- [ ] Interactive browser testing across all screens in light and dark themes

## Phase 4: Tool manager (inside helper)
- [x] OS/arch-aware download of `yt-dlp`, `ffmpeg`, and `Deno` from official releases
- [x] SHA-256 verification against publisher checksum files (delete on mismatch)
- [x] Atomic swap with backup, self-test (`--version` / `-version`), auto-restore on failure, `rollback_tool`
- [x] Repair tools & daily update check + `auto_update_ytdlp` toggle
- [ ] Verify live first-run download, corrupt-file repair, and mid-download network drop recovery

## Phase 5: Installer & uninstaller
- [x] Linux per-user scripts (`installer/linux/install.sh`, `installer/linux/uninstall.sh`)
- [x] Windows Inno Setup script (`installer/windows/rc-saver.iss`, `PrivilegesRequired=lowest`, Chrome/Edge/Brave keys)
- [ ] Compile and test `rc-saver-setup.exe` on a clean Windows 10/11 VM
- [ ] Test Linux `.sh` installer on a fresh Chrome profile

## Phase 6: Release & publishing polish
- [x] WhatsApp Web `blob:` status capture in tab context
- [x] Cookie export path (`Use my browser login`) with temp file cleanup
- [x] SmartScreen "unknown publisher" warning note kept in UI & docs
- [x] URL-redacted support log (`rc-saver.log`)
- [x] Release checklist (`docs/release-checklist.md`)
- [ ] Check name availability and site terms before publishing
- [ ] Code-sign Windows helper & installer (OV/EV certificate or Azure Trusted Signing)
- [ ] VirusTotal scan of helper binary and installer before every release
- [ ] Optional offline installer bundling `yt-dlp`, `ffmpeg`, and `Deno` (~150 MB)
- [ ] Optional Hindi language toggle (later, if desired; UI stays proper English)
