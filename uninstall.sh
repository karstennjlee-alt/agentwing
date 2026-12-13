#!/usr/bin/env bash
# AgentDeck uninstaller. Removes what install.sh added; keeps ~/.agentdeck unless --purge.
#
#   ./uninstall.sh [--dry-run] [--yes] [--purge]
#
#   --dry-run  print every action instead of doing it
#   --yes      do not ask before removing
#   --purge    also delete ~/.agentdeck (deck.yaml, rendered images, custom icons, brand art)
#
# Left alone on purpose: the Elgato app and its profiles (delete the "AgentDeck" profile in
# the app), DeckBridge's own settings.json, and the Claude Code MCP registration
# (`claude mcp remove agentdeck`).
set -euo pipefail

DRY_RUN=0
YES=0
PURGE=0

usage() { sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; }

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --yes | -y) YES=1 ;;
    --purge) PURGE=1 ;;
    -h | --help) usage; exit 0 ;;
    *) echo "unknown option: $arg" >&2; usage >&2; exit 2 ;;
  esac
done

AGENTDECK_HOME="$HOME/.agentdeck"
SD_PLUGIN_DIR="$HOME/Library/Application Support/com.elgato.StreamDeck/Plugins/com.agentdeck.sdPlugin"
LABEL="com.agentdeck.deckbridge"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
CLAUDE_SETTINGS="$HOME/.claude/settings.json"
STAMP="$(date +%Y%m%d-%H%M%S)"

bold=$'\033[1m' yellow=$'\033[33m' green=$'\033[32m' reset=$'\033[0m'
if [[ ! -t 1 ]]; then bold='' yellow='' green='' reset=''; fi

step() { printf '\n%s==> %s%s\n' "$bold" "$*" "$reset"; }
info() { printf '    %s\n' "$*"; }
ok() { printf '    %sok%s  %s\n' "$green" "$reset" "$*"; }
warn() { printf '    %s! %s%s\n' "$yellow" "$*" "$reset"; }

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
  if ((YES || DRY_RUN)); then return 0; fi
  if [[ ! -t 0 ]]; then info "$prompt [y/N] n (no terminal; pass --yes)"; return 1; fi
  read -r -p "    $prompt [y/N] " reply
  [[ "$reply" =~ ^[Yy]([Ee][Ss])?$ ]]
}

((DRY_RUN)) && printf '%sDry run: nothing will be changed.%s\n' "$bold" "$reset"

if ! confirm "Remove the AgentDeck service, Stream Deck plugin and Claude Code hooks?"; then
  info "Nothing changed."
  exit 0
fi

# ---------------------------------------------------------------- DeckBridge service
step "Removing the DeckBridge login service ($LABEL)"
if launchctl print "gui/$UID/$LABEL" >/dev/null 2>&1; then
  run launchctl bootout "gui/$UID/$LABEL"
else
  ok "not loaded"
fi
if [[ -f "$PLIST" ]]; then
  run rm "$PLIST"
else
  ok "no $PLIST"
fi
info "The DeckBridge binary copy stays in $AGENTDECK_HOME/bin (removed with --purge)."

# ---------------------------------------------------------------- Stream Deck plugin
step "Removing the Stream Deck plugin (com.agentdeck)"
if [[ -L "$SD_PLUGIN_DIR" ]]; then
  run rm "$SD_PLUGIN_DIR" # the development link only; the checkout is untouched
elif [[ -d "$SD_PLUGIN_DIR" ]]; then
  run rm -rf "$SD_PLUGIN_DIR"
else
  ok "not installed"
fi
info "Restart the Stream Deck app so it forgets the plugin, then delete the 'AgentDeck' profile there."

# ---------------------------------------------------------------- Claude Code hooks
step "Removing AgentDeck hooks from $CLAUDE_SETTINGS"
if [[ -f "$CLAUDE_SETTINGS" ]]; then
  # Only hook entries whose command runs ~/.agentdeck/bin/agentdeck; everything else is kept.
  # shellcheck disable=SC2016 # JavaScript, not shell
  DRY_RUN="$DRY_RUN" STAMP="$STAMP" node -e '
    const fs = require("fs");
    const file = process.argv[1], dry = process.env.DRY_RUN === "1";
    const settings = JSON.parse(fs.readFileSync(file, "utf8"));
    const ours = (h) => typeof h?.command === "string" && h.command.includes("/.agentdeck/bin/agentdeck");
    let removed = 0;
    for (const [event, groups] of Object.entries(settings.hooks ?? {})) {
      if (!Array.isArray(groups)) continue;
      const kept = [];
      for (const group of groups) {
        const hooks = Array.isArray(group?.hooks) ? group.hooks : [];
        for (const h of hooks.filter(ours)) { console.log(`    ${dry ? "[dry-run] would remove" : "removed"} ${event}: ${h.command}`); removed++; }
        const rest = hooks.filter((h) => !ours(h));
        if (rest.length || !hooks.length) kept.push(rest.length === hooks.length ? group : { ...group, hooks: rest });
      }
      if (kept.length) settings.hooks[event] = kept;
      else delete settings.hooks[event];
    }
    if (settings.hooks && !Object.keys(settings.hooks).length) delete settings.hooks;
    if (!removed) { console.log("    ok  no AgentDeck hooks found"); process.exit(0); }
    if (dry) process.exit(0);
    const backup = `${file}.agentdeck-backup-${process.env.STAMP}`;
    fs.copyFileSync(file, backup);
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(settings, null, 2) + "\n");
    fs.renameSync(`${file}.tmp`, file);
    console.log(`    backup: ${backup}`);
  ' "$CLAUDE_SETTINGS"
else
  ok "no $CLAUDE_SETTINGS"
fi

# ---------------------------------------------------------------- ~/.agentdeck
step "AgentDeck data ($AGENTDECK_HOME)"
if ((PURGE)); then
  if [[ -d "$AGENTDECK_HOME" ]]; then
    warn "This deletes your deck.yaml, custom icons and local brand art."
    if confirm "Delete $AGENTDECK_HOME?"; then
      run rm -rf "$AGENTDECK_HOME"
    else
      info "Kept."
    fi
  else
    ok "already gone"
  fi
else
  info "Kept (deck.yaml, custom icons, brand art). Run ./uninstall.sh --purge to delete it."
fi

step "Also, if you set them up"
info "MCP server:      claude mcp remove agentdeck"
info "DeckBridge:      side keys 16-18 still point at ~/.agentdeck/strip; change them in its web UI."
info "Privacy prompts: remove entries in System Settings > Privacy & Security if you no longer need them."
((DRY_RUN)) && info "Dry run finished; nothing was changed."
exit 0
