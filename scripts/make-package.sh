#!/usr/bin/env bash
# Build the double-click version: a zip with Install, Uninstall and one archive of everything
# prebuilt, so the other Mac needs no git, Node.js or npm. Only committed files and their builds go in.
#
#   scripts/make-package.sh [out.zip]     (default: dist/AgentWing-Installer.zip)
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="${1:-$REPO/dist/AgentWing-Installer.zip}"
[[ "$OUT" == /* ]] || OUT="$PWD/$OUT"
cd "$REPO"
npm run -s build
npm run -s build -w packages/mcp-server
npm run -s build -w packages/vscode-companion
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/app" "$T/AgentWing"
git ls-files -z -- install.sh uninstall.sh deck.yaml LICENSE package.json README.md scripts vendor \
  packages/vscode-companion/package.json packages/streamdeck-plugin/com.agentdeck.sdPlugin |
  tar --null -T - -cf - | tar -xf - -C "$T/app"
for d in packages/cli/dist packages/mcp-server/dist packages/vscode-companion/dist packages/streamdeck-plugin/com.agentdeck.sdPlugin/bin; do
  mkdir -p "$T/app/$d" && cp -R "$d/." "$T/app/$d/"
done
# the only packages the builds load at run time
mkdir -p "$T/app/node_modules/@resvg" "$T/app/node_modules/simple-icons"
cp -R node_modules/@resvg/resvg-js node_modules/@resvg/resvg-js-darwin-arm64 "$T/app/node_modules/@resvg/"
cp node_modules/simple-icons/{package.json,index.js,LICENSE.md,DISCLAIMER.md} "$T/app/node_modules/simple-icons/"
COPYFILE_DISABLE=1 tar -cJf "$T/AgentWing/app.tar.xz" -C "$T/app" .
cp packaging/*.command "$T/AgentWing/"
chmod 755 "$T/AgentWing/"*.command
{ cat packaging/setup.md; sed -n '/^## Every day/,$p' QUICKSTART.md | grep -v 'README.md'; } >"$T/AgentWing/Quick start.txt"
mkdir -p "$(dirname "$OUT")" && rm -f "$OUT"
ditto -c -k --norsrc --keepParent "$T/AgentWing" "$OUT"
ls -lh "$OUT"
