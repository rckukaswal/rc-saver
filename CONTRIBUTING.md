# Contributing to RC Saver

Thanks for helping improve RC Saver!

## Development layout
- `chrome/` — MV3 extension for Chrome, Chromium, Brave, and Edge (`fgkbeanmhpnanjkapbnoglddchghbngf`).
- `firefox/` — MV3 extension for Firefox (`rc-saver@rcsaver.local`).
- `helper/` — Shared zero-dependency Go Native Messaging helper.
- `installer/` — Linux (`install.sh`, `uninstall.sh`) and Windows (`rc-saver.iss`) installers.
- `docs/` — Architecture, protocol, security, build, and release documentation.
- `tests/` — Automated end-to-end Native Messaging security tests and clean-machine checklists.

## Keeping Chrome & Firefox in sync
When updating UI, styles, icons, or shared extension behavior, apply changes to **both** `chrome/` and `firefox/`. Only `manifest.json`, browser-specific copy/IDs, and manifest registration logic should differ.

## Security rules for pull requests
- Never add raw CLI flag passthrough from the extension to `yt-dlp` or `ffmpeg`.
- Never execute shell command strings inside `helper/`; always pass argument slices to `exec.CommandContext`.
- Never weaken `ValidateOrigin` or add CLI/environment-variable bypasses.
- Never leak or accept raw filesystem paths across Native Messaging; keep the opaque `folder_id` / `file_id` model.
- Use safe DOM builders (`textContent`) instead of untrusted `innerHTML`.

## Checks to run before opening a PR

```bash
# Go vet + unit/security tests
cd helper && go vet ./... && go test -v ./...

# Build Linux + Windows helper binaries
go build -trimpath -ldflags="-s -w" -o rc-saver-helper .
GOOS=windows GOARCH=amd64 go vet ./...
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o rc-saver-helper.exe .
cd ..

# End-to-end Native Messaging security tests
python3 tests/test-native-messaging.py

# Extension & shell syntax checks
for dir in chrome firefox; do
  python3 -m json.tool "$dir/manifest.json" > /dev/null
  node --check "$dir/service-worker.js"
  node --check "$dir/content/panel.js"
  node --check "$dir/pages/standalone.js"
done
sh -n installer/linux/install.sh
sh -n installer/linux/uninstall.sh
```

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
