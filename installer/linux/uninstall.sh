#!/usr/bin/env sh
set -eu

HOST_NAME="com.rcsaver.helper"
DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/rc-saver"
KEEP_SETTINGS=0

for arg in "$@"; do
  case "$arg" in
    --keep-settings) KEEP_SETTINGS=1 ;;
    *)
      echo "Usage: $0 [--keep-settings]" >&2
      exit 1
      ;;
  esac
done

echo "Removing RC Saver Native Messaging registrations (Chrome & Firefox)..."
for dir in \
  "$HOME/.config/google-chrome/NativeMessagingHosts" \
  "$HOME/.config/chromium/NativeMessagingHosts" \
  "$HOME/.config/BraveSoftware/Brave-Browser/NativeMessagingHosts" \
  "$HOME/.config/microsoft-edge/NativeMessagingHosts" \
  "$HOME/.mozilla/native-messaging-hosts" \
  "$HOME/snap/firefox/common/.mozilla/native-messaging-hosts" \
  "$HOME/.var/app/org.mozilla.firefox/.mozilla/native-messaging-hosts"; do
  rm -f "$dir/${HOST_NAME}.json"
done

if [ "$KEEP_SETTINGS" -eq 1 ]; then
  rm -rf "$DATA_DIR/helper" "$DATA_DIR/tools" "$DATA_DIR/backup" "$DATA_DIR/rc-saver-helper"
  echo "Removed helper and tools. Settings preserved in $DATA_DIR"
else
  rm -rf "$DATA_DIR"
  echo "Removed RC Saver helper, tools, and settings from $DATA_DIR"
fi
