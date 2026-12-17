#!/usr/bin/env bash
# AgentWing uninstaller: reverses every step of install.sh. Keeps your deck.yaml, custom icons
# and brand art in ~/.agentdeck unless --purge.
#
#   ./uninstall.sh [--dry-run] [--yes] [--purge] [--skip-launch]
#
#   --dry-run      print every action instead of doing it
#   --yes, -y      do not ask
#   --purge        also delete all of ~/.agentdeck (deck.yaml, rendered images, icons, logs)
#   --skip-launch  files only: never call launchctl, osascript or the `claude` CLI.
#                  Forced on when $HOME is not your real home folder.
#
# Left alone: the Stream Deck app itself, macOS permission grants (remove them in System
# Settings > Privacy & Security), and DeckBridge's pairing in its own settings.json.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DRY_RUN=0 YES=0 PURGE=0 SKIP_LAUNCH=0

usage() { sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; }

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --yes | -y) YES=1 ;;
    --purge) PURGE=1 ;;
    --skip-launch | --sandbox) SKIP_LAUNCH=1 ;;
    -h | --help) usage; exit 0 ;;
    *) echo "unknown option: $arg" >&2; usage >&2; exit 2 ;;
  esac
done

AGENTDECK_HOME="$HOME/.agentdeck"
SD_APP="/Applications/Elgato Stream Deck.app"
SD_BUNDLE_ID="com.elgato.StreamDeck"
SD_SUPPORT="$HOME/Library/Application Support/com.elgato.StreamDeck"
SD_PLUGIN_DIR="$SD_SUPPORT/Plugins/com.agentdeck.sdPlugin"
LABEL="com.agentdeck.deckbridge"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
CLAUDE_SETTINGS="$HOME/.claude/settings.json"
CODEX_CONFIG="$HOME/.codex/config.toml"
HELPERS="$REPO/scripts/setup-helpers.mjs"
STAMP="$(date +%Y%m%d-%H%M%S)"
export STAMP DRY_RUN

bold=$'\033[1m' yellow=$'\033[33m' green=$'\033[32m' red=$'\033[31m' reset=$'\033[0m'
if [[ ! -t 1 ]]; then bold='' yellow='' green='' red='' reset=''; fi
STEP=0
step() { STEP=$((STEP + 1)); printf '\n%s[%d] %s%s\n' "$bold" "$STEP" "$*" "$reset"; }
info() { printf '    %s\n' "$*"; }
ok() { printf '    %s✓%s %s\n' "$green" "$reset" "$*"; }
warn() { printf '    %s! %s%s\n' "$yellow" "$*" "$reset"; }
skipped() { info "[skip-launch] not run: $*"; }

run() {
  if ((DRY_RUN)); then
    printf '    [dry-run] '; printf '%q ' "$@"; printf '\n'
  else
    printf '    $ '; printf '%q ' "$@"; printf '\n'
    "$@"
  fi
}

confirm() {
  local prompt="$1" reply
  if ((YES)); then info "$prompt [y/N] y (--yes)"; return 0; fi
  if ((DRY_RUN)); then info "[dry-run] would ask: $prompt [y/N]"; return 0; fi
  if [[ ! -t 0 ]]; then info "$prompt [y/N] n (no terminal; pass --yes)"; return 1; fi
  read -r -p "    $prompt [y/N] " reply
  [[ "$reply" =~ ^[Yy]([Ee][Ss])?$ ]]
}
sd_running() { pgrep -f "$SD_APP/Contents/MacOS/" >/dev/null 2>&1; }
# Ask the app to quit. The request can be refused (a cancelled pop-up, no Automation permission):
# never stop for that, and end the app directly if it is still there after ten seconds.
quit_sd() {
  run osascript -e "tell application id \"$SD_BUNDLE_ID\" to quit" || true
  ((DRY_RUN)) && return 0
  for _ in 1 2 3 4 5 6 7 8 9 10; do sd_running || return 0; sleep 1; done
  run pkill -TERM -f "$SD_APP/Contents/MacOS/" || true
  for _ in 1 2 3 4 5; do sd_running || return 0; sleep 1; done
  return 1
}
rm_path() { if [[ -L "$1" || -e "$1" ]]; then run rm -rf "$1"; else ok "no $1"; fi; }

[[ -x "$REPO/node/bin/node" ]] && export PATH="$REPO/node/bin:$PATH"
command -v node >/dev/null 2>&1 || { printf '%serror: node is needed to edit the JSON/TOML files.%s\n' "$red" "$reset" >&2; exit 1; }
REAL_HOME="$(dscl . -read "/Users/$(id -un)" NFSHomeDirectory 2>/dev/null | awk '{print $2}')"
if [[ -n "$REAL_HOME" && "$(cd "$HOME" 2>/dev/null && pwd -P)" != "$(cd "$REAL_HOME" && pwd -P)" ]] && ((!SKIP_LAUNCH)); then
  SKIP_LAUNCH=1
  printf '%sHOME=%s is not your home folder (%s): --skip-launch is on.%s\n' "$bold" "$HOME" "$REAL_HOME" "$reset"
fi
((DRY_RUN)) && printf '%sDry run: nothing will be changed.%s\n' "$bold" "$reset"

if ! confirm "Remove AgentWing (DeckBridge service, Stream Deck plugin and profiles, Claude Code and Codex setup, editor companion)?"; then
  info "Nothing changed."
  exit 0
fi

# ---------------------------------------------------------------- DeckBridge
step "DeckBridge login service ($LABEL)"
if ((SKIP_LAUNCH)); then
  skipped "launchctl bootout gui/$UID/$LABEL"
elif launchctl print "gui/$UID/$LABEL" >/dev/null 2>&1; then
  run launchctl bootout "gui/$UID/$LABEL"
else
  ok "not loaded"
fi
rm_path "$PLIST"
rm_path "$AGENTDECK_HOME/deckbridge"
info "DeckBridge's own settings (pairing, side keys) stay in ~/Library/Caches/deckbridge."

# ---------------------------------------------------------------- Stream Deck
step "Stream Deck plugin (com.agentdeck)"
PLUGIN_REMOVED=0
if [[ -L "$SD_PLUGIN_DIR" || -e "$SD_PLUGIN_DIR" ]]; then
  run rm -rf "$SD_PLUGIN_DIR" # a link removes only the link; the checkout is untouched
  PLUGIN_REMOVED=1
else
  ok "not installed"
fi

step "AgentWing profiles in the Stream Deck app"
PROFILES="$(node "$HELPERS" profiles "$SD_SUPPORT/ProfilesV3" | cut -f1)"
if [[ -z "$PROFILES" ]]; then
  ok "none"
elif ((!SKIP_LAUNCH)) && sd_running; then
  # The app keeps profiles in memory and writes them back: delete them while it is closed.
  warn "The Stream Deck app is running, so its profiles cannot be removed safely."
  if confirm "Quit the Stream Deck app to remove the AgentWing profile(s)?"; then
    if quit_sd; then
      while IFS= read -r d; do run rm -rf "$SD_SUPPORT/ProfilesV3/$d"; done <<<"$PROFILES"
    else
      warn "Still running; delete the 'AgentWing' profile in the app instead."
    fi
  else
    info "Delete the 'AgentWing' profile in the app (profile menu > Edit Profiles)."
  fi
else
  while IFS= read -r d; do run rm -rf "$SD_SUPPORT/ProfilesV3/$d"; done <<<"$PROFILES"
fi
rm_path "$AGENTDECK_HOME/profiles"
if ((PLUGIN_REMOVED)) && ((!SKIP_LAUNCH)) && sd_running; then
  info "Quit and reopen the Stream Deck app so it forgets the plugin."
fi

# ---------------------------------------------------------------- Claude Code
step "Claude Code hooks and MCP server"
node "$HELPERS" claude-hooks-remove "$CLAUDE_SETTINGS"
CLAUDE_BIN="${AGENTDECK_CLAUDE_BIN:-$(command -v claude || true)}"
for p in "$HOME/.local/bin/claude" "$HOME/.claude/local/claude" /opt/homebrew/bin/claude /usr/local/bin/claude; do
  [[ -z "$CLAUDE_BIN" && -x "$p" ]] && CLAUDE_BIN="$p"
done
if [[ -z "$CLAUDE_BIN" ]]; then
  ok "Claude Code CLI not found"
elif ((SKIP_LAUNCH)) && [[ -z "${AGENTDECK_CLAUDE_BIN:-}" ]]; then
  skipped "claude mcp remove --scope user agentdeck"
elif "$CLAUDE_BIN" mcp get agentdeck >/dev/null 2>&1; then
  run "$CLAUDE_BIN" mcp remove --scope user agentdeck
else
  ok "MCP server 'agentdeck' is not registered"
fi

# ---------------------------------------------------------------- Codex
step "Codex config ($CODEX_CONFIG)"
node "$HELPERS" codex-remove "$CODEX_CONFIG"

# ---------------------------------------------------------------- VS Code / Cursor
step "VS Code / Cursor companion extension"
COMPANION_ID="agentdeck.agentdeck-companion"
editor_cli() {
  local c
  for c in "/Applications/$1.app/Contents/Resources/app/bin/$2" "$HOME/Applications/$1.app/Contents/Resources/app/bin/$2"; do
    [[ -x "$c" ]] && { printf '%s' "$c"; return 0; }
  done
  command -v "$2" 2>/dev/null || true
}
for spec in "Visual Studio Code|code|.vscode|AGENTDECK_CODE_BIN" "Cursor|cursor|.cursor|AGENTDECK_CURSOR_BIN"; do
  IFS='|' read -r app cli dir override <<<"$spec"
  if ! compgen -G "$HOME/$dir/extensions/$COMPANION_ID-*" >/dev/null; then
    ok "not installed in $app"
    continue
  fi
  bin="${!override:-$(editor_cli "$app" "$cli")}" # override: tests only
  if [[ -z "$bin" ]]; then
    warn "$app's command-line tool was not found; remove 'AgentWing Companion' in its Extensions view."
  elif ((SKIP_LAUNCH)) && [[ -z "${!override:-}" ]]; then
    skipped "$bin --uninstall-extension $COMPANION_ID"
  else
    run "$bin" --uninstall-extension "$COMPANION_ID" || warn "remove 'AgentWing Companion' in $app's Extensions view."
    info "Open $app windows stop it after a reload."
  fi
done

# ---------------------------------------------------------------- ~/.agentdeck
step "AgentWing data ($AGENTDECK_HOME)"
if ((PURGE)); then
  if [[ -d "$AGENTDECK_HOME" ]]; then
    warn "This deletes your deck.yaml, custom icons, brand art and logs."
    if confirm "Delete $AGENTDECK_HOME?"; then run rm -rf "$AGENTDECK_HOME"; else info "Kept."; fi
  else
    ok "already gone"
  fi
else
  rm_path "$AGENTDECK_HOME/bin"
  info "Kept deck.yaml, custom-icons, brands, rendered images and logs. ./uninstall.sh --purge deletes them."
fi

step "Not removed"
info "Permissions: System Settings > Privacy & Security (Input Monitoring: tjs; Accessibility and"
info "             Automation: Elgato Stream Deck) - remove the entries if you no longer need them."
info "Backups:     *.agentdeck-backup-* next to ~/.claude/settings.json and ~/.codex/config.toml."
((DRY_RUN)) && info "Dry run finished; nothing was changed."
exit 0
