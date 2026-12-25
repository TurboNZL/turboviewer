#!/usr/bin/env bash
# Installs TurboViewer like a normal program, for Brave, Chrome, Chromium and Edge on Linux:
#   ~/.local/share/turboviewer/extension               the extension (load this folder once with "Load unpacked")
#   ~/.local/share/turboviewer/turboviewer-updater.py  the helper the extension's "Update now" button asks to install updates
#   <browser config>/NativeMessagingHosts/com.turbonzl.turboviewer.json   tells the browser where the helper is
# Run it from an unzipped release:  bash native/install.sh
# The browser starts the helper and stops it when it closes; while it runs it keeps the history and answers your linked phone on the home network.
set -euo pipefail
src="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
data="${XDG_DATA_HOME:-$HOME/.local/share}/turboviewer"
ext="$data/extension"
helper="$data/turboviewer-updater.py"
host=com.turbonzl.turboviewer

command -v python3 >/dev/null || { echo "python3 is needed (sudo apt install python3)." >&2; exit 1; }
grep -q '"name": "TurboViewer"' "$src/manifest.json" 2>/dev/null || { echo "Run this from an unzipped TurboViewer release (native/install.sh)." >&2; exit 1; }

mkdir -p "$ext"
if [ "$(cd "$src" && pwd -P)" != "$(cd "$ext" && pwd -P)" ]; then
  cp -a "$src/." "$ext/"   # copies over the old files; nothing is deleted
fi
install -m 755 "$src/native/turboviewer-updater.py" "$helper"
id="$(python3 -I "$helper" --python --id "$ext")"
# since helper 7: the program that comes with the release, when it runs on this computer; the script above is the fallback
if [ -f "$src/native/turboviewer-helper" ]; then
  install -m 755 "$src/native/turboviewer-helper" "$data/.turboviewer-helper.new"
  if "$data/.turboviewer-helper.new" --status >/dev/null 2>&1; then mv -f "$data/.turboviewer-helper.new" "$data/turboviewer-helper"; helper="$data/turboviewer-helper"; else rm -f "$data/.turboviewer-helper.new"; fi
fi

manifest="{
  \"name\": \"$host\",
  \"description\": \"TurboViewer updater\",
  \"path\": \"$helper\",
  \"type\": \"stdio\",
  \"allowed_origins\": [\"chrome-extension://$id/\"]
}"
cfg="${XDG_CONFIG_HOME:-$HOME/.config}"
written=()
for b in BraveSoftware/Brave-Browser BraveSoftware/Brave-Browser-Beta BraveSoftware/Brave-Browser-Nightly google-chrome google-chrome-beta chromium microsoft-edge; do
  # Brave always; the others only when that browser has been used on this account
  if [ "$b" = BraveSoftware/Brave-Browser ] || [ -d "$cfg/$b" ]; then
    mkdir -p "$cfg/$b/NativeMessagingHosts"
    printf '%s\n' "$manifest" > "$cfg/$b/NativeMessagingHosts/$host.json"
    written+=("$b")
  fi
done

echo "TurboViewer $(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$ext/manifest.json") is in $ext"
echo "Helper registered for: ${written[*]}"
echo "Extension ID: $id"
echo
echo "If you haven't loaded this folder yet:"
echo "  1. If your history is in an older copy, press 'Export backup' in its Data tab first."
echo "  2. Open brave://extensions, turn on Developer mode, press 'Load unpacked' and choose:"
echo "       $ext"
echo "     (it's a hidden folder: press Ctrl+H in the folder picker to show it)"
echo "  3. Remove the old TurboViewer copy from brave://extensions, then restore the backup in the new one."
echo "After that, updates come from the 'Update now' button in the extension."
