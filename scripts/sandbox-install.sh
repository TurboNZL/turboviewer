#!/usr/bin/env bash
# `pnpm install` in the cloud sandbox. The engine dependency (`turbothemes`) is a tarball from the PRIVATE-looking codeload URL, which the
# sandbox's proxy answers 403, so: clone the engine (the public repo is readable through the git proxy), install with the dependency pointed
# at the local copy, then put package.json and the lockfile back EXACTLY as they were (CI uses the real tarball entry).
# Usage: scripts/sandbox-install.sh [engine-checkout]      (default: ~/turbonzl/turboengine, cloned if missing)
set -euo pipefail
cd "$(dirname "$0")/.."
ENGINE="${1:-$HOME/turbonzl/turboengine}"
[ -d "$ENGINE/themes" ] || GIT_LFS_SKIP_SMUDGE=1 git clone --depth 1 https://github.com/TurboNZL/turboengine "$ENGINE"
cp package.json /tmp/tv-package.json.bak; cp pnpm-lock.yaml /tmp/tv-lock.bak
trap 'cp /tmp/tv-package.json.bak package.json; cp /tmp/tv-lock.bak pnpm-lock.yaml' EXIT
sed -i "s#\"turbothemes\": \"github:TurboNZL/turboengine\#path:/themes\"#\"turbothemes\": \"file:$ENGINE/themes\"#" package.json
pnpm install --no-frozen-lockfile
echo "installed; package.json and pnpm-lock.yaml restored"
