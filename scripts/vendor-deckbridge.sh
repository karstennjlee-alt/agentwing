#!/usr/bin/env bash
# Copy the DeckBridge runtime AgentWing needs out of a built DeckBridge checkout into
# vendor/deckbridge/, so install.sh works on a Mac that has no DeckBridge checkout.
#
#   scripts/vendor-deckbridge.sh [/path/to/DeckBridge]     (default: ../DeckBridge)
#
# The checkout must be on the AgentWing fork branch (akp153e-rev2-side-keys) and built
# (`mise run build`: src/ts/dist/bundle.js, vendor/txiki.js/build/tjs, vendor/native/*.dylib).
# Result (~5 MB): vendor/deckbridge/{tjs, bundle.js, native/*.dylib, LICENSE, SOURCE}.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="${1:-$REPO/../DeckBridge}"
[[ -d "$SRC" ]] || { echo "no DeckBridge checkout at $SRC" >&2; exit 1; }
SRC="$(cd "$SRC" && pwd)"
OUT="$REPO/vendor/deckbridge"

need() { [[ -f "$SRC/$1" ]] || { echo "missing $SRC/$1 (run 'mise run build' in $SRC)" >&2; exit 1; }; }
need src/ts/dist/bundle.js
need vendor/txiki.js/build/tjs
need vendor/native/libdeckbridge_native.dylib
need vendor/native/libhidapi.dylib

rm -rf "$OUT.tmp"
mkdir -p "$OUT.tmp/native"
cp "$SRC/vendor/txiki.js/build/tjs" "$OUT.tmp/tjs"
cp "$SRC/src/ts/dist/bundle.js" "$OUT.tmp/bundle.js"
cp "$SRC/vendor/native/libdeckbridge_native.dylib" "$SRC/vendor/native/libhidapi.dylib" "$OUT.tmp/native/"
# Homebrew builds hidapi for the macOS it runs on, though it only needs long-standing IOKit and
# CoreFoundation calls: mark it for macOS 11 so it loads on older systems, and sign it again.
xcrun vtool -set-build-version macos 11.0 26.0 -replace -output "$OUT.tmp/native/libhidapi.dylib" "$OUT.tmp/native/libhidapi.dylib"
codesign --force --sign - "$OUT.tmp/native/libhidapi.dylib"
cp "$SRC/LICENSE" "$OUT.tmp/LICENSE"
chmod 755 "$OUT.tmp/tjs"
{
  echo "DeckBridge runtime vendored by scripts/vendor-deckbridge.sh on $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "branch: $(git -C "$SRC" rev-parse --abbrev-ref HEAD 2>/dev/null || echo '?')"
  echo "commit: $(git -C "$SRC" rev-parse HEAD 2>/dev/null || echo '?')$(git -C "$SRC" diff --quiet HEAD 2>/dev/null || echo ' (+ uncommitted changes)')"
  echo "tjs:    $("$OUT.tmp/tjs" --version 2>/dev/null || echo '?')"
  echo "Upstream: https://github.com/lukasMega/DeckBridge (MIT, see LICENSE)"
} >"$OUT.tmp/SOURCE"
rm -rf "$OUT"
mv "$OUT.tmp" "$OUT"
du -sh "$OUT"
cat "$OUT/SOURCE"
