#!/usr/bin/env bash
# TurboViewer test for Linux: puts it in ~/TurboViewer-test, beside the TurboViewer you have. That one, its history and its updates are not touched.
#   install or update:  bash install-test.sh        take it away again:  bash install-test.sh remove
set -euo pipefail
root="$HOME/TurboViewer-test"; data="$root/turboviewer"; ext="$data/extension"; host=com.turbonzl.turboviewer_test
file="https://github.com/TurboNZL/turboui/releases/download/@TAG@/turboviewer-test-linux.tar.gz"
cfg="${XDG_CONFIG_HOME:-$HOME/.config}"

if [ "${1:-}" = remove ]; then
  find "$cfg" -maxdepth 5 -path "*/NativeMessagingHosts/$host.json" -delete 2>/dev/null || true
  [ -f "$data/turboviewer-helper" ] && rm -rf "$root"
  echo "Removed. Also press Remove on 'TurboViewer test' in your browser's extensions page, and switch your usual TurboViewer back on."; exit 0
fi
[ "$(uname -m)" = x86_64 ] || { echo "This test is for 64-bit Intel and AMD computers." >&2; exit 1; }
for c in curl tar; do command -v $c >/dev/null || { echo "$c is needed; install it and run this again." >&2; exit 1; }; done

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
if [ -n "${TV_TEST_FILE:-}" ]; then cp "$TV_TEST_FILE" "$tmp/t.tgz"; else curl -fsSL "$file" -o "$tmp/t.tgz"; fi
mkdir "$tmp/new"; tar -xzf "$tmp/t.tgz" -C "$tmp/new"; chmod +x "$tmp/new/native/turboviewer-helper"
XDG_DATA_HOME="$tmp/try" "$tmp/new/native/turboviewer-helper" --status >/dev/null || { echo "The helper does not run on this computer." >&2; exit 1; }
mkdir -p "$data" && chmod 700 "$root"
rm -rf "$ext" && mv "$tmp/new" "$ext"
cp "$ext/native/turboviewer-helper" "$data/.new" && mv -f "$data/.new" "$data/turboviewer-helper"
# the helper keeps its things in this folder and nowhere else
printf '#!/bin/sh\nXDG_DATA_HOME="%s" exec "%s" "$@"\n' "$root" "$data/turboviewer-helper" > "$data/start"; chmod 755 "$data/start"

# a copy of the history you have, for the test to start with; the original is only read
old="${XDG_DATA_HOME:-$HOME/.local/share}/turboviewer/history/turboviewer-history.json"; copied=
if [ -f "$old" ] && [ ! -e "$data/history.db" ]; then copied="$("$data/start" --take "$old")" || copied=; fi

# the browsers that know the usual helper, and every other one used on this account
n=0
while IFS= read -r d; do
  mkdir -p "$d/NativeMessagingHosts"; n=$((n+1))
  printf '{"name":"%s","description":"TurboViewer test","path":"%s","type":"stdio","allowed_origins":["chrome-extension://@ID@/"]}\n' "$host" "$data/start" > "$d/NativeMessagingHosts/$host.json"
done < <({ find "$cfg" -maxdepth 4 -name com.turbonzl.turboviewer.json -path '*/NativeMessagingHosts/*' -printf '%h\n' 2>/dev/null | sed 's|/NativeMessagingHosts$||'; find "$cfg" -maxdepth 3 -name 'Local State' -type f -printf '%h\n' 2>/dev/null; } | sort -u)
[ "$n" -gt 0 ] || { echo "No Chromium browser was found. Start yours once, then run this again." >&2; exit 1; }

echo "TurboViewer test is in $ext"
if [ -n "$copied" ]; then echo "It has a copy of your history: $copied watches."; elif [ ! -e "$data/history.db" ]; then echo "No history was found to copy. Bring a backup in under Settings > Data if you want yours in the test."; fi
echo
echo "In your browser, on the page brave://extensions (or chrome://extensions):"
echo "  1. Switch your usual TurboViewer OFF. Two at once get in each other's way."
echo "  2. Switch on Developer mode, press 'Load unpacked' and choose: $ext"
echo "  3. Open youtube.com."
echo "To go back: switch the test off and the usual one on. To take it away: run this with the word remove."
