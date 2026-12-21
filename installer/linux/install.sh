#!/usr/bin/env sh
set -eu

HOST_NAME="com.rcsaver.helper"
CHROME_EXT_ID="fgkbeanmhpnanjkapbnoglddchghbngf"
CHROME_ORIGIN="chrome-extension://${CHROME_EXT_ID}/"
FIREFOX_EXT_ID="rc-saver@rcsaver.local"
RELEASES_BASE="https://github.com/rckukaswal/rc-saver/releases/latest/download"

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
REPO_ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)
DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/rc-saver"
HELPER_DIR="$DATA_DIR/helper"
BIN_PATH="$HELPER_DIR/rc-saver-helper"

echo "Installing RC Saver helper for current user (no root needed)..."
mkdir -p "$HELPER_DIR" "$DATA_DIR/tools" "$DATA_DIR/backup"

download_file() {
  URL="$1"
  DEST="$2"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$URL" -o "$DEST"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$DEST" "$URL"
  else
    echo "ERROR: Please install curl or wget to download RC Saver helper." >&2
    exit 1
  fi
}

install_from_release() {
  MACHINE=$(uname -m)
  case "$MACHINE" in
    x86_64|amd64) ARCH="amd64" ;;
    aarch64|arm64) ARCH="arm64" ;;
    *)
      echo "ERROR: Unsupported Linux architecture: $MACHINE" >&2
      exit 1
      ;;
  esac

  ASSET="rc-saver-helper-linux-${ARCH}"
  TMP_DIR=$(mktemp -d)
  trap 'rm -rf "$TMP_DIR"' EXIT

  echo "Downloading ${ASSET} from GitHub Releases..."
  download_file "${RELEASES_BASE}/${ASSET}" "$TMP_DIR/${ASSET}"
  echo "Downloading SHA256SUMS.txt..."
  download_file "${RELEASES_BASE}/SHA256SUMS.txt" "$TMP_DIR/SHA256SUMS.txt"

  EXPECTED=$(grep " ${ASSET}\$" "$TMP_DIR/SHA256SUMS.txt" | awk '{print $1}' | head -n 1 || true)
  if [ -z "$EXPECTED" ]; then
    echo "ERROR: Could not find SHA-256 checksum for ${ASSET}." >&2
    exit 1
  fi

  if command -v sha256sum >/dev/null 2>&1; then
    ACTUAL=$(sha256sum "$TMP_DIR/${ASSET}" | awk '{print $1}')
  elif command -v shasum >/dev/null 2>&1; then
    ACTUAL=$(shasum -a 256 "$TMP_DIR/${ASSET}" | awk '{print $1}')
  else
    echo "ERROR: sha256sum or shasum is required to verify the download." >&2
    exit 1
  fi

  if [ "$EXPECTED" != "$ACTUAL" ]; then
    echo "ERROR: SHA-256 verification failed! Expected ${EXPECTED}, got ${ACTUAL}." >&2
    rm -f "$TMP_DIR/${ASSET}"
    exit 1
  fi

  cp "$TMP_DIR/${ASSET}" "$BIN_PATH"
  echo "SHA-256 checksum verified."
}

if [ -f "$SCRIPT_DIR/rc-saver-helper" ]; then
  echo "Using local binary next to installer..."
  cp "$SCRIPT_DIR/rc-saver-helper" "$BIN_PATH"
elif [ -f "$REPO_ROOT/helper/rc-saver-helper" ]; then
  echo "Using local repository binary..."
  cp "$REPO_ROOT/helper/rc-saver-helper" "$BIN_PATH"
elif [ -f "$REPO_ROOT/helper/go.mod" ] && command -v go >/dev/null 2>&1; then
  echo "Building rc-saver-helper from local source..."
  (cd "$REPO_ROOT/helper" && go build -trimpath -ldflags="-s -w" -o "$BIN_PATH" .)
else
  install_from_release
fi

chmod 0755 "$BIN_PATH"

CHROME_MANIFEST_JSON=$(cat <<EOF
{
  "name": "${HOST_NAME}",
  "description": "RC Saver local helper (locked to Chrome extension ${CHROME_EXT_ID})",
  "path": "${BIN_PATH}",
  "type": "stdio",
  "allowed_origins": [
    "${CHROME_ORIGIN}"
  ]
}
EOF
)

FIREFOX_MANIFEST_JSON=$(cat <<EOF
{
  "name": "${HOST_NAME}",
  "description": "RC Saver local helper (locked to Firefox extension ${FIREFOX_EXT_ID})",
  "path": "${BIN_PATH}",
  "type": "stdio",
  "allowed_extensions": [
    "${FIREFOX_EXT_ID}"
  ]
}
EOF
)

install_manifest() {
  TARGET_DIR="$1"
  CONTENT="$2"
  mkdir -p "$TARGET_DIR"
  printf '%s\n' "$CONTENT" > "$TARGET_DIR/${HOST_NAME}.json"
  chmod 0644 "$TARGET_DIR/${HOST_NAME}.json"
  echo "  Registered: $TARGET_DIR/${HOST_NAME}.json"
}

# Chromium family (allowed_origins)
install_manifest "$HOME/.config/google-chrome/NativeMessagingHosts" "$CHROME_MANIFEST_JSON"
for base in \
  "$HOME/.config/chromium" \
  "$HOME/.config/BraveSoftware/Brave-Browser" \
  "$HOME/.config/microsoft-edge"; do
  if [ -d "$base" ]; then
    install_manifest "$base/NativeMessagingHosts" "$CHROME_MANIFEST_JSON"
  fi
done

# Firefox (allowed_extensions)
install_manifest "$HOME/.mozilla/native-messaging-hosts" "$FIREFOX_MANIFEST_JSON"
for ff_base in \
  "$HOME/snap/firefox/common/.mozilla" \
  "$HOME/.var/app/org.mozilla.firefox/.mozilla"; do
  if [ -d "$ff_base" ]; then
    install_manifest "$ff_base/native-messaging-hosts" "$FIREFOX_MANIFEST_JSON"
  fi
done

echo ""
echo "Done! Installed RC Saver helper to: $BIN_PATH"
echo "Locked exclusively to:"
echo "  Chrome ID  : $CHROME_EXT_ID"
echo "  Firefox ID : $FIREFOX_EXT_ID"
echo ""
echo "Return to your browser — RC Saver connects automatically within 2 seconds."
