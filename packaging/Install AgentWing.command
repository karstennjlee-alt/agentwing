#!/bin/bash
# Double-click to install AgentWing. Safe to run again: it picks up where it left off.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP="$HOME/.agentdeck/app"
LOG="$HOME/Library/Logs/agentdeck-install.log"
SD_APP="/Applications/Elgato Stream Deck.app"
SD_URL="https://edge.elgato.com/egc/macos/sd/Stream_Deck_7.6.0.23012.pkg"
NODE_VERSION="v26.15.0"
NODE_SHA256="6de622de10ad1bd66a25d6d5d9cef09aafc9b9985a79e83dfa0d52f0c93be406"
SETTINGS="$HOME/Library/Caches/deckbridge/settings.json"
SERVICE="gui/$UID/com.agentdeck.deckbridge"
# where Claude Code and editors put their commands
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
bold=$'\033[1m' green=$'\033[32m' red=$'\033[31m' reset=$'\033[0m'

title() { printf '\n%s%s%s\n' "$bold" "$*" "$reset"; }
say() { printf '  %s\n' "$*"; }
ok() { printf '  %s✓%s %s\n' "$green" "$reset" "$*"; }
ANSWER=""
# (no keyboard, e.g. a closed window: skip rather than ask forever)
pause() { printf '  %s' "$1"; read -r ANSWER || ANSWER=s; }
fail() {
  printf '\n  %s✗ %s%s\n' "$red" "$1" "$reset"
  say "Details: $LOG"
  say "Nothing is broken. You can close this window and double-click the installer again."
  pause "Press Return to close. "
  exit 1
}

mkdir -p "$(dirname "$LOG")" && : >"$LOG"
clear 2>/dev/null || true
printf '%sAgentWing%s\n' "$bold" "$reset"
say "This sets up the deck on this Mac. It takes about 10 minutes."
say "To undo everything later, double-click \"Uninstall AgentWing\"."

[[ "$(uname -m)" == arm64 ]] || fail "AgentWing needs a Mac with Apple silicon (M1 or newer)."
os="$(sw_vers -productVersion)"
((${os%%.*} >= 15)) || fail "AgentWing needs macOS 15 or newer. This Mac has $os."
[[ -f "$HERE/app.tar.xz" ]] || fail "The file app.tar.xz is missing. Keep it next to this installer (unzip the whole folder)."
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# ---------------------------------------------------------------- 1. Stream Deck
title "1 of 4  Stream Deck app"
sd_version() { /usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$SD_APP/Contents/Info.plist" 2>/dev/null; }
if [[ "$(sd_version)" == 7.6.0 ]]; then
  ok "Version 7.6.0 is installed."
else
  have="$(sd_version)"
  [[ -n "$have" ]] && say "This Mac has version $have. AgentWing needs 7.6.0, so it has to be replaced."
  pause "Press Return to download version 7.6.0 from Elgato (360 MB). "
  curl -fL --progress-bar -o "$tmp/Stream Deck 7.6.0.pkg" "$SD_URL" || fail "The download didn't work. Check the internet connection."
  pkgutil --check-signature "$tmp/Stream Deck 7.6.0.pkg" >>"$LOG" 2>&1 || fail "The download is damaged."
  [[ -n "$have" ]] && osascript -e 'tell application id "com.elgato.StreamDeck" to quit' >>"$LOG" 2>&1
  say "Follow Elgato's installer, then come back here."
  open -W "$tmp/Stream Deck 7.6.0.pkg"
  [[ "$(sd_version)" == 7.6.0 ]] || fail "Stream Deck 7.6.0 is not installed yet."
  ok "Version 7.6.0 is installed."
fi
say "Please turn off its updates, because newer versions can't use this deck:"
say "open Stream Deck > Preferences > General, and switch off automatic updates."
open -b com.elgato.StreamDeck >>"$LOG" 2>&1
pause "Press Return when that's done. "

# ---------------------------------------------------------------- 2. AgentWing
title "2 of 4  AgentWing"
say "Installing. Stream Deck will close and reopen. If a pop-up asks to allow that, click Allow."
say "If it asks to import an AgentWing profile, say yes."
mkdir -p "$HOME/.agentdeck"
rm -rf "$APP.new" && mkdir "$APP.new"
tar -xJf "$HERE/app.tar.xz" -C "$APP.new" >>"$LOG" 2>&1 || fail "Couldn't unpack the files."
# Its own copy of Node.js: nothing is installed system-wide.
if [[ "$("$APP/node/bin/node" -v 2>/dev/null)" == "$NODE_VERSION" ]]; then
  mv "$APP/node" "$APP.new/node"
else
  say "Downloading Node.js (50 MB), kept inside AgentWing's own folder."
  curl -fL --progress-bar -o "$tmp/node.tar.gz" "https://nodejs.org/dist/$NODE_VERSION/node-$NODE_VERSION-darwin-arm64.tar.gz" || fail "The download didn't work. Check the internet connection."
  [[ "$(shasum -a 256 "$tmp/node.tar.gz" | cut -d' ' -f1)" == "$NODE_SHA256" ]] || fail "The Node.js download is damaged."
  mkdir -p "$APP.new/node"
  tar -xzf "$tmp/node.tar.gz" -C "$APP.new/node" --strip-components 1 "node-$NODE_VERSION-darwin-arm64/bin/node" "node-$NODE_VERSION-darwin-arm64/LICENSE" || fail "Couldn't unpack Node.js."
fi
# You already approved this installer; its files shouldn't each be blocked again.
xattr -dr com.apple.quarantine "$APP.new" 2>/dev/null
rm -rf "$APP" && mv "$APP.new" "$APP"
"$APP/install.sh" --yes --skip-build >>"$LOG" 2>&1 || { tail -5 "$LOG" | sed 's/^/    /'; fail "The installation stopped."; }
ok "Installed."

# ---------------------------------------------------------------- 3. the deck
node() { "$APP/node/bin/node" "$@"; }
# deck_is found | paired
deck_is() {
  node -e '
    const { readFileSync } = require("node:fs");
    let d;
    try { d = JSON.parse(readFileSync(process.argv[1], "utf8")).devices?.[0]; } catch {}
    process.exit(d && (process.argv[2] === "found" || d.pairedAt) ? 0 : 1);
  ' "$SETTINGS" "$1"
}
# wait_for found|paired SECONDS
wait_for() {
  local i
  for ((i = 0; i < $2; i += 2)); do deck_is "$1" && return 0; printf '.'; sleep 2; done
  return 1
}

title "3 of 4  Connect the deck"
say "Plug the deck into this Mac."
say "If macOS asks about \"tjs\" or Input Monitoring, choose Open System Settings and switch"
say "\"tjs\" on. It only reads the deck. If macOS asks about the local network, choose Allow."
until deck_is found; do
  pause "Press Return when the deck is plugged in and tjs is switched on (or type s to skip). "
  [[ "$ANSWER" == [Ss]* ]] && break
  launchctl kickstart -k "$SERVICE" >>"$LOG" 2>&1 # a new permission only counts after a restart
  printf '  Looking for the deck'
  if wait_for found 30; then printf '\n'; else
    printf '\n'
    say "Not found yet. Try another cable or USB port, and check that tjs is on in"
    say "System Settings > Privacy & Security > Input Monitoring."
  fi
done
deck_is found && ok "Found the deck."

# ---------------------------------------------------------------- 4. pairing
title "4 of 4  Pair it with Stream Deck"
if ! deck_is paired; then
  open -b com.elgato.StreamDeck >>"$LOG" 2>&1
  say "In the Stream Deck app:"
  say "  1. Open the device menu at the top left and choose \"Add Network Device...\""
  say "  2. Enter the IP address 127.0.0.1 (and the port 5343, if it asks)"
  until deck_is paired; do
    printf '  Waiting for Stream Deck'
    if wait_for paired 120; then printf '\n'; break; fi
    printf '\n'
    pause "Not paired yet. Press Return to keep waiting (or type s to skip). "
    [[ "$ANSWER" == [Ss]* ]] && break
  done
fi
deck_is paired && ok "Paired."
# The side strip can only be set up once DeckBridge knows the deck.
say "Finishing the side strip..."
"$APP/install.sh" --yes --skip-build >>"$LOG" 2>&1 || fail "The last step stopped."

if deck_is paired; then title "All done!"; else title "Almost done: the deck isn't paired yet. Run this installer again to finish."; fi
claude_bin=""
for p in "$(command -v claude)" "$HOME/.local/bin/claude" "$HOME/.claude/local/claude" /opt/homebrew/bin/claude /usr/local/bin/claude; do
  [[ -n "$p" && -x "$p" ]] && { claude_bin="$p"; break; }
done
if [[ -z "$claude_bin" ]]; then
  say "One thing is missing: the crabs need Claude Code, and it isn't on this Mac."
  say "Get it at https://claude.com/claude-code, then run this installer again."
elif ! command -v claude >/dev/null; then
  say "Claude Code is installed, but Terminal can't find it by name. Start it with:"
  say "  $claude_bin"
else
  say "Start Claude in a new terminal window and a crab will appear on the deck."
  say "You can also ask it to change keys: \"Put Slack on key 12 of my deck.\""
fi
say "For the Stop key in Apple's Terminal app, also switch on Elgato Stream Deck in"
say "System Settings > Privacy & Security > Accessibility (just opened)."
say "Crabs but no pictures? Pick the \"AgentWing\" profile in the Stream Deck app."
pause "Press Return to close. "
