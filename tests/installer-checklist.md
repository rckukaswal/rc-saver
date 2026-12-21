# Installer & Clean-Machine Verification Checklist

## Linux (Chrome / Chromium / Brave)
- [ ] Run `sh installer/linux/install.sh` without root.
- [ ] Confirm `~/.local/share/rc-saver/helper/rc-saver-helper` is executable (`0755`).
- [ ] Confirm `~/.config/google-chrome/NativeMessagingHosts/com.rcsaver.helper.json` contains **only** `chrome-extension://fgkbeanmhpnanjkapbnoglddchghbngf/`.
- [ ] Confirm `~/.mozilla/native-messaging-hosts/com.rcsaver.helper.json` contains **only** `rc-saver@rcsaver.local` under `allowed_extensions`.
- [ ] Load `chrome/` unpacked in `chrome://extensions` and confirm ID equals `fgkbeanmhpnanjkapbnoglddchghbngf`.
- [ ] Load `firefox/manifest.json` in `about:debugging` and confirm Add-on ID equals `rc-saver@rcsaver.local`.
- [ ] Open RC Saver panel: transitions from `Setting up` → `Helper connected` after `yt-dlp`, `ffmpeg`, and `Deno` pass SHA-256 verification.
- [ ] Delete `~/.local/share/rc-saver/tools/` and reopen panel: enters `Setting up` and recovers.
- [ ] Run a real 1080p MP4 download, an MP3 extract, a trimmed clip, Cancel mid-download, and Open folder.
- [ ] Test a second dummy extension with a different ID: connection is refused (`BAD_ORIGIN`).
- [ ] Run `sh installer/linux/uninstall.sh` and confirm panel shows `Helper not found`.

## Windows 10/11 (64-bit, clean VM)
- [ ] Build `rc-saver-helper.exe` and compile `installer/windows/rc-saver.iss` with Inno Setup 6.
- [ ] Confirm SmartScreen note is visible next to install button until installer is code-signed.
- [ ] Run `rc-saver-setup.exe` without admin rights; accept SmartScreen warning once.
- [ ] Verify panel transitions `Waiting for install` → `Setting up` → `Helper connected` without manual reload.
- [ ] Verify `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.rcsaver.helper` points to `com.rcsaver.helper.json` with single allowed origin.
- [ ] Uninstall via **Windows Settings > Apps > RC Saver Helper**; verify files, registry keys, and Apps entry are removed (respecting keep-settings prompt).
