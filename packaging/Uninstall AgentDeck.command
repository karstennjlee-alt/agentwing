#!/bin/bash
# Double-click to remove AgentDeck from this Mac.
set -uo pipefail
LOG="$HOME/Library/Logs/agentdeck-uninstall.log"
printf '\nThis removes AgentDeck: its service, keys, settings and Claude Code setup.\n'
printf 'Stream Deck, Claude and your other settings stay.\n\n'
read -r -p 'Type y and press Return to remove it: ' reply
[[ "$reply" == [Yy]* ]] || { echo 'Nothing changed.'; exit 0; }
mkdir -p "$(dirname "$LOG")"
SRC="$HOME/.agentdeck/app"
if [[ ! -x "$SRC/uninstall.sh" || ! -x "$SRC/node/bin/node" ]]; then
  echo "AgentDeck isn't installed on this Mac (or the installer didn't get that far)."
  read -r -p 'Press Return to close. ' _
  exit 0
fi
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
# Run a copy, because the uninstaller deletes the installed one.
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
ditto "$SRC" "$TMP/app"
if "$TMP/app/uninstall.sh" --yes --purge >"$LOG" 2>&1; then
  rm -rf "$HOME/Library/Caches/deckbridge" # pairing and side-strip settings
  open -b com.elgato.StreamDeck 2>/dev/null
  printf '\nAgentDeck is removed.\n'
  printf 'To finish, you can remove "tjs" in System Settings > Privacy & Security > Input Monitoring,\n'
  printf 'and drag the Stream Deck app to the Trash if you no longer want it.\n'
else
  printf '\nSomething went wrong. Details: %s\n' "$LOG"
fi
read -r -p 'Press Return to close. ' _
