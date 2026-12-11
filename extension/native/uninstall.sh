#!/usr/bin/env bash
# Removes the TurboViewer helper and its browser registrations. Add --all to remove the extension folder too
# (remove TurboViewer in brave://extensions first; your history lives in the browser, export a backup if you want it).
set -euo pipefail
data="${XDG_DATA_HOME:-$HOME/.local/share}/turboviewer"
cfg="${XDG_CONFIG_HOME:-$HOME/.config}"
for b in BraveSoftware/Brave-Browser BraveSoftware/Brave-Browser-Beta BraveSoftware/Brave-Browser-Nightly google-chrome google-chrome-beta chromium microsoft-edge; do
  rm -f "$cfg/$b/NativeMessagingHosts/com.turbonzl.turboviewer.json"
done
rm -f "$data/turboviewer-updater.py"
if [ "${1:-}" = --all ] && [ -f "$data/extension/manifest.json" ]; then
  rm -rf -- "$data/extension"
  rmdir "$data" 2>/dev/null || true
  echo "Removed the helper and $data/extension."
else
  echo "Removed the helper. The extension is still in $data/extension (run with --all to remove it)."
fi
