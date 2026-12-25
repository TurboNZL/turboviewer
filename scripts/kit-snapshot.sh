#!/usr/bin/env bash
# The native design kit (Look, Theme, Glass, Menu, dock ...) is moving to TurboNZL/turboengine. Until it is there, this copies TurboKeep's files into one
# folder under the kit's name; nobody edits them here, and the folder goes as a whole when the module lands.
# Usage: scripts/kit-snapshot.sh <TurboKeep checkout> <git ref>
set -euo pipefail
keep=$1; ref=$2; root="$(cd "$(dirname "$0")/.." && pwd)"; out="$root/native/android/app/src/kit"; from=apps/android/app/src/main
rm -rf "$out"; mkdir -p "$out/kotlin/turbonzl/kit/liquid" "$out/assets" "$out/res/drawable"
show() { git -C "$keep" show "$ref:$1"; }
rename() { sed -e 's/app\.turbokeep\.android\.ui/turbonzl.kit/g' -e 's/app\.turbokeep\.android\.R\b/app.turboviewer.R/g'; }
for f in Look Theme Touch Ex Glass Goo Menu Layers Parts Character; do show "$from/kotlin/app/turbokeep/android/ui/$f.kt" | rename > "$out/kotlin/turbonzl/kit/$f.kt"; done
for f in $(git -C "$keep" ls-tree --name-only "$ref" "$from/kotlin/app/turbokeep/android/ui/liquid/"); do show "$f" | rename > "$out/kotlin/turbonzl/kit/liquid/$(basename "$f")"; done
for f in Geist.ttf Geist-OFL.txt AlbertSans.ttf AlbertSans-OFL.txt palettes.json; do show "$from/assets/$f" > "$out/assets/$f"; done
for f in $(git -C "$keep" ls-tree --name-only "$ref" "$from/res/drawable/" | grep /ic_l_); do show "$f" > "$out/res/drawable/$(basename "$f")"; done
# the page's own background stands in TurboKeep's App.kt, and the sheets need it
{ printf 'package turbonzl.kit\n\n'; show "$from/kotlin/app/turbokeep/android/ui/App.kt" | grep -E '^import androidx\.compose\.(foundation\.background|runtime\.|ui\.(Modifier|draw\.drawBehind|geometry\.|graphics\.|unit\.dp))'; echo
  show "$from/kotlin/app/turbokeep/android/ui/App.kt" | awk '/^\/\*\* The page itself/{on=1} on{print} on&&/^}/{exit}'; } > "$out/kotlin/turbonzl/kit/Wash.kt"
# what only a notes app has: custom emoji, Markdown, the order of its list
python3 - "$out/kotlin/turbonzl/kit" <<'P'
import re, sys, pathlib
d = pathlib.Path(sys.argv[1])
def drop(s, name):
    m = re.search(r'\n(?:/\*\*(?:(?!\*/).)*\*/\n)?(?:@\w+(?:\([^)]*\))?\n)*(?:private )?fun ' + name + r'\(', s, re.S)
    if not m: return s
    i = s.index('{', s.index(')', m.end())); n = 0
    for j in range(i, len(s)):
        n += (s[j] == '{') - (s[j] == '}')
        if n == 0: return s[:m.start()] + s[j + 1:]
for f, names in {'Parts.kt': ['Emoji', 'MarkdownText'], 'Character.kt': ['SortControl']}.items():
    s = (d / f).read_text()
    for n in names: s = drop(s, n)
    s = re.sub(r'\nimport app\.turbokeep\.[^\n]*', '', s)
    (d / f).write_text(s)
P
git -C "$keep" rev-parse "$ref" > "$out/FROM"; grep -rn "turbokeep" "$out/kotlin" || true
