# Release & Publishing Checklist (Phase 6)

Keep all items below in sync before distributing any public or shared build:

- [ ] **Version bump**: update `version` in `chrome/manifest.json` & `firefox/manifest.json`, `APP_VERSION` in `chrome/content/panel.js` & `firefox/content/panel.js`, `HelperVersion` in `helper/config.go`, and `AppVersion` in `installer/windows/rc-saver.iss`.
- [ ] **Protocol check**: bump `ProtocolVersion` (`helper/config.go`) and `REQUIRED_PROTOCOL` (`chrome/service-worker.js`, `firefox/service-worker.js`) if message formats change incompatibly.
- [ ] **Extension ID verification**: confirm Chrome ID `fgkbeanmhpnanjkapbnoglddchghbngf` and Firefox ID `rc-saver@rcsaver.local` match across `chrome/`, `firefox/`, `helper/config.go`, `installer/linux/install.sh`, and `installer/windows/rc-saver.iss`.
- [ ] **Firefox signing (if distributing publicly/permanently)**: package `firefox/` as `.xpi` and sign via Mozilla AMO (listed or unlisted).
- [ ] **Name availability & site terms check**: verify "RC Saver" name/trademark availability and target site terms before publishing anywhere publicly.
- [ ] **Tests passing**: run `go test -v ./...` in `helper/` and `python3 tests/test-native-messaging.py`.
- [ ] **Cross-compile binaries**: build Linux (`amd64`) and Windows (`amd64`) helpers with `-trimpath -ldflags="-s -w"`.
- [ ] **Code signing (Windows)**: sign `rc-saver-helper.exe` and `rc-saver-setup.exe` with an OV/EV certificate or Azure Trusted Signing (uncomment `SignTool` in `installer/windows/rc-saver.iss`). Until signed, keep the SmartScreen "unknown publisher" note visible in the panel UI.
- [ ] **Antivirus / VirusTotal scan**: scan both `rc-saver-helper.exe` and `rc-saver-setup.exe` on VirusTotal before every release; document results.
- [ ] **Published checksums**: generate `SHA256SUMS.txt` for all release binaries and installers.
- [ ] **Clean install test**: test fresh install, auto-connect, tool setup, download, update/rollback, and full uninstall on both a clean Windows VM and a fresh Linux Chrome profile.
- [ ] **Changelog**: update [CHANGELOG.md](../CHANGELOG.md) with user-facing changes, fixes, and minimum protocol version.
- [ ] **Automated release**: push tag (`git tag vX.Y.Z && git push origin vX.Y.Z`) to trigger `.github/workflows/release.yml`, which builds Linux (`amd64`/`arm64`), Windows (`amd64` + `rc-saver-setup.exe`), `rc-saver-install.sh`, `rc-saver-chrome.zip`, `rc-saver-firefox.zip`, and `SHA256SUMS.txt`.
- [ ] **Optional offline installer**: if bundling `yt-dlp`, `FFmpeg` (GPL build), and `Deno` (~150 MB), include their upstream license texts and source-offer notice as documented in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
