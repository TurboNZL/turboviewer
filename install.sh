#!/usr/bin/env bash
# TurboViewer one-command installer for Linux (Arch, Debian/Ubuntu, Fedora...):
#   curl -fsSL https://raw.githubusercontent.com/TurboNZL/turboviewer/main/install.sh | bash
# It downloads the latest release, puts the extension in ~/.local/share/turboviewer/extension, registers the updater helper,
# asks which browser and profile you want it in (normal profile folders and separate --user-data-dir folders), and then:
#   Brave, Chromium, Vivaldi, Edge, Opera: adds a "<browser> with TurboViewer" launcher that starts that profile with the extension
#     loaded (--load-extension, still allowed in browsers that are not Google Chrome);
#   Google Chrome (137 and newer ignores --load-extension): opens the steps for a one-time "Load unpacked".
# Nothing runs in the background. Run it again to update or to add another profile. Options: --yes (no questions, Brave Default).
set -euo pipefail

REPO="TurboNZL/turboviewer"
DATA="${XDG_DATA_HOME:-$HOME/.local/share}/turboviewer"
EXT="$DATA/extension"
APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
CFG="${XDG_CONFIG_HOME:-$HOME/.config}"
YES=0; [ "${1:-}" = "--yes" ] && YES=1

say() { printf '%s\n' "$*"; }
ask() { # ask "question" default -> answer (reads the terminal, also when this script comes through a pipe)
  local a=""; if [ "$YES" = 1 ] || [ ! -r /dev/tty ]; then printf '%s\n' "$2"; return; fi
  printf '%s ' "$1" > /dev/tty; IFS= read -r a < /dev/tty || true; printf '%s\n' "${a:-$2}"
}
need() { command -v "$1" >/dev/null 2>&1 || { say "TurboViewer needs '$1'. Install it first (Debian/Ubuntu: sudo apt install $2, Arch: sudo pacman -S $3, Fedora: sudo dnf install $2)."; exit 1; }; }
need python3 python3 python
need curl curl curl

say "TurboViewer installer"
say "Finding the latest release..."
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
python3 -I - "$REPO" "$TMP" <<'PY'
import json, sys, urllib.request, zipfile, io, os
repo, tmp = sys.argv[1], sys.argv[2]
req = urllib.request.Request(f"https://api.github.com/repos/{repo}/releases/latest", headers={"Accept": "application/vnd.github+json", "User-Agent": "turboviewer-installer"})
rel = json.load(urllib.request.urlopen(req, timeout=30))
asset = next((a for a in rel.get("assets", []) if a["name"].endswith("-extension.zip")), None)
if not asset: sys.exit("The latest release has no extension zip.")
url = asset["browser_download_url"]
if not url.startswith(f"https://github.com/{repo}/releases/download/"): sys.exit("Unexpected download address.")
data = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "turboviewer-installer"}), timeout=120).read()
z = zipfile.ZipFile(io.BytesIO(data))
for n in z.namelist():
    if n.startswith("/") or ".." in n.split("/"): sys.exit("Unsafe file name in the zip.")
z.extractall(os.path.join(tmp, "ext"))
print(rel.get("tag_name", "?"))
PY
# the release's own installer copies the extension and registers the helper for the usual browser folders
bash "$TMP/ext/native/install.sh" > "$TMP/native.log"
ID="$(grep -o 'Extension ID: .*' "$TMP/native.log" | cut -d' ' -f3)"
VER="$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$EXT/manifest.json")"
say "TurboViewer $VER is in $EXT (extension ID $ID)."

# ---- browsers and profiles -------------------------------------------------------------------------------------------
# name|config folder under ~/.config|commands to start it
KNOWN="Brave|BraveSoftware/Brave-Browser|brave-browser brave com.brave.Browser
Brave Beta|BraveSoftware/Brave-Browser-Beta|brave-browser-beta
Brave Nightly|BraveSoftware/Brave-Browser-Nightly|brave-browser-nightly
Google Chrome|google-chrome|google-chrome-stable google-chrome
Chromium|chromium|chromium chromium-browser org.chromium.Chromium
Vivaldi|vivaldi|vivaldi-stable vivaldi
Microsoft Edge|microsoft-edge|microsoft-edge-stable microsoft-edge
Opera|opera|opera
Helium|net.imput.helium|helium helium-browser net.imput.helium
Thorium|thorium|thorium-browser thorium
Cromite|cromite|cromite"

binary_for() { local c; for c in $1; do
  if command -v "$c" >/dev/null 2>&1; then command -v "$c"; return; fi
  if command -v flatpak >/dev/null 2>&1 && [[ "$c" == *.*.* ]] && flatpak info "$c" >/dev/null 2>&1; then printf 'flatpak run %s\n' "$c"; return; fi
done; }

# every user-data-dir: the usual ones, plus any folder in your home that holds a Chromium "Local State" file (separate --user-data-dir)
DIRS="$TMP/dirs"; : > "$DIRS"
while IFS='|' read -r name folder cmds; do
  [ -f "$CFG/$folder/Local State" ] && printf '%s|%s|%s\n' "$name" "$CFG/$folder" "$cmds" >> "$DIRS"
done <<< "$KNOWN"
while IFS= read -r ls; do
  d="$(dirname "$ls")"; grep -qF "|$d|" "$DIRS" && continue
  # an unknown folder is named after itself, never guessed as a particular browser (round 13: a Helium folder was called Brave)
  guess="$(basename "$d")|"
  case "$d" in */net.imput.helium*|*elium*) guess="Helium|helium helium-browser net.imput.helium";; */BraveSoftware/*|*/com.brave.Browser/*) guess="Brave|brave-browser brave com.brave.Browser";; *thorium*) guess="Thorium|thorium-browser thorium";; esac
  case "$d" in */net.imput.helium*|*elium*|*/BraveSoftware/*|*thorium*) ;; *)
  case "$d" in */.var/app/com.brave.Browser/*) guess="Brave|com.brave.Browser";; */.var/app/org.chromium.Chromium/*) guess="Chromium|org.chromium.Chromium";; */.var/app/com.google.Chrome/*) guess="Google Chrome|com.google.Chrome";; */.var/app/com.microsoft.Edge/*) guess="Microsoft Edge|com.microsoft.Edge";; *chrome*|*Chrome*) guess="Google Chrome|google-chrome-stable google-chrome";; *chromium*|*Chromium*) guess="Chromium|chromium chromium-browser";; *vivaldi*) guess="Vivaldi|vivaldi-stable vivaldi";; *edge*|*Edge*) guess="Microsoft Edge|microsoft-edge-stable";; esac ;; esac
  printf '%s (own folder)|%s|%s\n' "${guess%%|*}" "$d" "${guess#*|}" >> "$DIRS"
done < <( { find "$HOME" -maxdepth 4 -name 'Local State' -type f -not -path '*/.cache/*' -not -path '*/.local/share/Trash/*' -not -path '*/.var/*' 2>/dev/null; [ -d "$HOME/.var/app" ] && find "$HOME/.var/app" -maxdepth 5 -name 'Local State' -type f 2>/dev/null; } | sort -u)

LIST="$TMP/list"
python3 -I - "$DIRS" > "$LIST" <<'PY'
import json, sys, os
for line in open(sys.argv[1]):
    name, d, cmds = line.rstrip("\n").split("|", 2)
    try: cache = json.load(open(os.path.join(d, "Local State"))).get("profile", {}).get("info_cache", {})
    except Exception: cache = {}
    if not cache: cache = {"Default": {"name": "Default"}}
    for key, info in sorted(cache.items()):
        if os.path.isdir(os.path.join(d, key)) or key == "Default":
            label = str(info.get("name") or key).replace("|", " ")[:40]
            print(f"{name}|{d}|{cmds}|{key}|{label}")
PY
if [ ! -s "$LIST" ]; then say "No Chromium-based browser profile was found. Start your browser once, then run this again."; exit 0; fi

say ""; say "Which browser profiles should have TurboViewer?"
i=0; while IFS='|' read -r name d cmds key label; do i=$((i+1)); say "  $i) $name: $label  ($d/$key)"; done < "$LIST"
picks="$(ask "Numbers separated by spaces [1]:" 1)"

for n in $picks; do
  line="$(sed -n "${n}p" "$LIST")"; [ -z "$line" ] && { say "No profile number $n."; continue; }
  IFS='|' read -r name d cmds key label <<< "$line"
  # the helper (updates, safety copy) must be registered in this user-data-dir too (needed for separate --user-data-dir folders)
  mkdir -p "$d/NativeMessagingHosts"
  for f in "$CFG"/*/NativeMessagingHosts/com.turbonzl.turboviewer.json "$CFG"/BraveSoftware/*/NativeMessagingHosts/com.turbonzl.turboviewer.json; do
    [ -f "$f" ] && { cp "$f" "$d/NativeMessagingHosts/com.turbonzl.turboviewer.json" 2>/dev/null || true; break; }
  done
  bin="$(binary_for "$cmds")"
  case "$name" in
    "Google Chrome"*)
      say ""; say "$name ($label): Google Chrome no longer lets an installer load an extension, so this one step is yours, once:"
      say "  1. In that profile open chrome://extensions and switch on Developer mode (top right)."
      say "  2. Press 'Load unpacked' and choose $EXT  (hidden folder: Ctrl+H shows it)."
      say "  After that, updates come from TurboViewer's 'Update now' button; Chrome keeps the extension across restarts."
      ;;
    *)
      case "$bin" in flatpak*) say "$name ($label) is a Flatpak: it may not be allowed to read $EXT. If the extension does not appear, run: flatpak override --user --filesystem=$EXT:ro ${bin##* }";; esac
      if [ -z "$bin" ]; then
        bin="$(ask "$name ($label): which command starts this browser (a name like helium, or a full path, e.g. to an AppImage)? Leave empty to skip:" "")"
        [ -n "$bin" ] && ! command -v "$bin" >/dev/null 2>&1 && [ ! -x "$bin" ] && { say "  '$bin' was not found."; bin=""; }
      fi
      if [ -z "$bin" ]; then say "$name ($label): no launcher was made. Load $EXT with 'Load unpacked' instead."; continue; fi
      slug="$(printf '%s-%s' "$name" "$label" | tr 'A-Z' 'a-z' | tr -c 'a-z0-9' '-' | sed 's/-\+/-/g; s/^-//; s/-$//')"
      mkdir -p "$APPS"
      cat > "$APPS/turboviewer-$slug.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=$name with TurboViewer ($label)
Comment=Starts $name's "$label" profile with the TurboViewer extension loaded
Exec=$bin --user-data-dir="$d" --profile-directory="$key" --load-extension="$EXT" %U
Icon=$EXT/icons/icon-128.png
Categories=Network;WebBrowser;
StartupNotify=true
DESK
      say ""; say "$name ($label): added the launcher '$name with TurboViewer ($label)' to your app menu."
      say "  Close $name completely first: the extension is loaded only when the browser starts from this launcher."
      say "  If you already loaded TurboViewer with 'Load unpacked' in this profile, you don't need the launcher."
      ;;
  esac
done
say ""; say "Done. Open youtube.com: its Home and You pages are TurboViewer. Run this command again any time to update."
