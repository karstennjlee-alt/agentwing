#!/usr/bin/env bash
# AgentDeck installer (macOS, Apple silicon). Safe to run again: every step checks first.
#
#   ./install.sh [--dry-run] [--yes] [--dev]
#
#   --dry-run  print every action instead of doing it (checks still run; they only read)
#   --yes      answer yes to every question (Claude Code hooks)
#   --dev      link the Stream Deck plugin to this checkout (npx streamdeck link)
#              instead of packaging and installing it
#
# Environment:
#   DECKBRIDGE_BIN  DeckBridge binary to install (default: ./vendor/deckbridge). Build one in
#                   the DeckBridge repo with `$TJS compile src/ts/dist/bundle.js deckbridge`.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DRY_RUN=0
YES=0
DEV=0

usage() { sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; }

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --yes | -y) YES=1 ;;
    --dev) DEV=1 ;;
    -h | --help) usage; exit 0 ;;
    *) echo "unknown option: $arg" >&2; usage >&2; exit 2 ;;
  esac
done

AGENTDECK_HOME="$HOME/.agentdeck"
AGENTDECK_SHIM="$AGENTDECK_HOME/bin/agentdeck"
SD_APP="/Applications/Elgato Stream Deck.app"
SD_SUPPORT="$HOME/Library/Application Support/com.elgato.StreamDeck"
SD_PLUGIN_DIR="$SD_SUPPORT/Plugins/com.agentdeck.sdPlugin"
PLUGIN_SRC="$REPO/packages/streamdeck-plugin"
LABEL="com.agentdeck.deckbridge"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DB_LOG="$HOME/Library/Logs/agentdeck-deckbridge.log"
DB_SETTINGS="$HOME/Library/Caches/deckbridge/settings.json"
DB_INSTALLED="$AGENTDECK_HOME/bin/deckbridge"
CLAUDE_SETTINGS="$HOME/.claude/settings.json"
CLI="$REPO/packages/cli/dist/agentdeck.mjs"
STAMP="$(date +%Y%m%d-%H%M%S)"

# ---------------------------------------------------------------- output helpers
bold=$'\033[1m' yellow=$'\033[33m' red=$'\033[31m' green=$'\033[32m' reset=$'\033[0m'
if [[ ! -t 1 ]]; then bold='' yellow='' red='' green='' reset=''; fi

step() { printf '\n%s==> %s%s\n' "$bold" "$*" "$reset"; }
info() { printf '    %s\n' "$*"; }
ok() { printf '    %sok%s  %s\n' "$green" "$reset" "$*"; }
warn() { printf '    %s! %s%s\n' "$yellow" "$*" "$reset"; }
die() { printf '%serror: %s%s\n' "$red" "$*" "$reset" >&2; exit 1; }

# run CMD...: execute, or print it in --dry-run.
run() {
  if ((DRY_RUN)); then
    printf '    [dry-run] '; printf '%q ' "$@"; printf '\n'
  else
    printf '    $ '; printf '%q ' "$@"; printf '\n'
    "$@"
  fi
}

# run_in DIR CMD...: run CMD inside DIR.
run_in() {
  local dir="$1"; shift
  if ((DRY_RUN)); then
    printf '    [dry-run] (cd %q && ' "$dir"; printf '%q ' "$@"; printf ')\n'
  else
    printf '    $ (cd %q && ' "$dir"; printf '%q ' "$@"; printf ')\n'
    (cd "$dir" && "$@")
  fi
}

# write_file PATH < content: write stdin to PATH only if it differs.
write_file() {
  local path="$1" content
  content="$(cat)"
  if [[ -f "$path" ]] && [[ "$(cat "$path")" == "$content" ]]; then
    ok "$path is up to date"
    return 0
  fi
  if ((DRY_RUN)); then
    info "[dry-run] would write $path:"
    printf '%s\n' "$content" | sed 's/^/        | /'
  else
    mkdir -p "$(dirname "$path")"
    printf '%s\n' "$content" >"$path"
    ok "wrote $path"
  fi
}

confirm() {
  local prompt="$1" reply
  if ((YES)); then info "$prompt [y/N] y (--yes)"; return 0; fi
  if [[ ! -t 0 ]]; then info "$prompt [y/N] n (no terminal; pass --yes)"; return 1; fi
  read -r -p "    $prompt [y/N] " reply
  [[ "$reply" =~ ^[Yy]([Ee][Ss])?$ ]]
}

xml_escape() { local s="$1"; s="${s//&/&amp;}"; s="${s//</&lt;}"; s="${s//>/&gt;}"; printf '%s' "$s"; }

((DRY_RUN)) && printf '%sDry run: nothing will be changed.%s\n' "$bold" "$reset"

# ---------------------------------------------------------------- 1. checks
step "Checking the system"

[[ "$(uname -s)" == "Darwin" ]] || die "AgentDeck needs macOS."
[[ "$(uname -m)" == "arm64" ]] || die "AgentDeck needs an Apple silicon Mac (arm64); this is $(uname -m)."
ok "macOS $(sw_vers -productVersion) on arm64"

command -v node >/dev/null 2>&1 || die "Node.js 20 or newer is required (https://nodejs.org or 'brew install node')."
NODE_VERSION="$(node -p 'process.versions.node')"
NODE_MAJOR="${NODE_VERSION%%.*}"
((NODE_MAJOR >= 20)) || die "Node.js 20 or newer is required; found $NODE_VERSION."
ok "node $NODE_VERSION ($(command -v node))"
command -v npm >/dev/null 2>&1 || die "npm is required (it ships with Node.js)."

SD_VERSION=""
if [[ -d "$SD_APP" ]]; then
  SD_VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$SD_APP/Contents/Info.plist" 2>/dev/null || true)"
  if [[ "$SD_VERSION" == "7.6.0" ]]; then
    ok "Elgato Stream Deck $SD_VERSION"
  else
    warn "Elgato Stream Deck is ${SD_VERSION:-an unknown version}; AgentDeck is tested with 7.6.0."
    warn "Stream Deck 7.6.1 and newer refuse a network dock on the same computer, so DeckBridge"
    warn "will never pair (see DeckBridge docs/elgato-same-computer.md). Fix:"
    warn "  1. Install Stream Deck 7.6.0 over this version (DeckBridge's 'Fix pairing' wizard links it)."
    warn "  2. In Stream Deck > Preferences > General, turn off automatic updates so it stays on 7.6.0."
    warn "  (Or run a DeckBridge relay on another device; see the same doc.)"
  fi
else
  warn "Elgato Stream Deck is not installed in /Applications. Install version 7.6.0 and turn off"
  warn "its automatic updates (Preferences > General) before pairing. Continuing."
fi

if command -v tmux >/dev/null 2>&1; then
  ok "tmux $(tmux -V | awk '{print $2}') (optional)"
else
  info "tmux not found. It is optional: agents in Terminal or iTerm work without it ('brew install tmux' to add it)."
fi

# ---------------------------------------------------------------- 2. build
step "Installing dependencies and building (npm ci, npm run build)"
run_in "$REPO" npm ci
run_in "$REPO" npm run build

# ---------------------------------------------------------------- 3. agentdeck CLI
step "Setting up ~/.agentdeck and the agentdeck command"
run node "$CLI" init
info "The command is $AGENTDECK_SHIM (add $AGENTDECK_HOME/bin to PATH if you want it in your shell)."

# ---------------------------------------------------------------- 4. Stream Deck plugin
step "Installing the Stream Deck plugin (com.agentdeck)"
if ((DEV)); then
  if [[ -L "$SD_PLUGIN_DIR" ]]; then
    ok "already linked: $SD_PLUGIN_DIR -> $(readlink "$SD_PLUGIN_DIR")"
  elif [[ -e "$SD_PLUGIN_DIR" ]]; then
    warn "A packaged copy is installed at $SD_PLUGIN_DIR. Run ./uninstall.sh first, then ./install.sh --dev."
  else
    run_in "$PLUGIN_SRC" npx --no-install streamdeck link com.agentdeck.sdPlugin
    info "Restart the Stream Deck app if 'AgentDeck' does not appear in its action list."
  fi
else
  if [[ -L "$SD_PLUGIN_DIR" ]]; then
    ok "linked for development ($SD_PLUGIN_DIR -> $(readlink "$SD_PLUGIN_DIR")); keeping the link."
    info "To switch to a packaged install: ./uninstall.sh, then ./install.sh."
  else
    run_in "$PLUGIN_SRC" npx --no-install streamdeck pack com.agentdeck.sdPlugin --output "$REPO/dist" --force
    run open "$REPO/dist/com.agentdeck.streamDeckPlugin"
    info "The Stream Deck app asks to install (or update) the plugin; accept it."
  fi
fi

# ---------------------------------------------------------------- 5. DeckBridge
step "Installing DeckBridge as a login service ($LABEL)"
DB_SRC="${DECKBRIDGE_BIN:-$REPO/vendor/deckbridge}"
[[ "$DB_SRC" == /* ]] || DB_SRC="$PWD/$DB_SRC"

if [[ ! -f "$DB_SRC" ]]; then
  warn "No DeckBridge binary at $DB_SRC; skipping the service."
  warn "Build one in the DeckBridge repo (branch akp153e-rev2-side-keys):"
  warn "  \$TJS compile src/ts/dist/bundle.js deckbridge   (embeds libhidapi and the native lib)"
  warn "then run: DECKBRIDGE_BIN=/path/to/deckbridge ./install.sh"
else
  # A stable copy outside ~/Downloads: TCC grants (Input Monitoring) follow the binary, and
  # launchd cannot always execute from protected folders.
  # Re-copy (and re-sign) only when the source changed: every new ad-hoc signature makes macOS
  # ask for Input Monitoring again.
  DB_SUM="$(shasum -a 256 <"$DB_SRC" | awk '{print $1}')"
  if [[ -f "$DB_INSTALLED" && "$(cat "$DB_INSTALLED.sha256" 2>/dev/null)" == "$DB_SUM" ]]; then
    ok "$DB_INSTALLED is current ($DB_SRC unchanged)"
  else
    run mkdir -p "$AGENTDECK_HOME/bin"
    run cp "$DB_SRC" "$DB_INSTALLED"
    run chmod 755 "$DB_INSTALLED"
    run xattr -cr "$DB_INSTALLED"
    run codesign --force --sign - "$DB_INSTALLED"
    if ((!DRY_RUN)); then
      codesign --verify "$DB_INSTALLED" || die "codesign could not sign $DB_INSTALLED"
    fi
    write_file "$DB_INSTALLED.sha256" <<<"$DB_SUM"
    info "macOS asks for Input Monitoring again after the binary changes."
  fi

  if pgrep -fl 'deckbridge|bundle\.js run' 2>/dev/null | grep -v -e "$DB_INSTALLED" -e pgrep >/dev/null; then
    warn "Another DeckBridge is running (started by hand?). Quit it before the service starts:"
    warn "two copies fight over the USB deck and ports 5343/5344, and it may overwrite settings.json."
  fi

  write_file "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$(xml_escape "$DB_INSTALLED")</string>
    <string>run</string>
    <string>--no-daily-ping</string>
    <string>--headless</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>DO_NOT_TRACK</key>
    <string>1</string>
    <key>DECKBRIDGE_NATIVE_KEY_DIR</key>
    <string>$(xml_escape "$AGENTDECK_HOME/native")</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ProcessType</key>
  <string>Interactive</string>
  <key>StandardOutPath</key>
  <string>$(xml_escape "$DB_LOG")</string>
  <key>StandardErrorPath</key>
  <string>$(xml_escape "$DB_LOG")</string>
</dict>
</plist>
PLIST
  [[ -f "$PLIST" ]] && plutil -lint "$PLIST" >/dev/null

  # Stop the service before touching settings.json: DeckBridge rewrites it while running.
  if launchctl print "gui/$UID/$LABEL" >/dev/null 2>&1; then
    run launchctl bootout "gui/$UID/$LABEL"
  fi

  step "Merging DeckBridge settings (privacy off, side keys 16-18 show AgentDeck images)"
  if [[ -f "$DB_SETTINGS" ]]; then
    # Merge, never overwrite: only these keys change; everything else is kept.
    # shellcheck disable=SC2016 # JavaScript, not shell
    DRY_RUN="$DRY_RUN" STAMP="$STAMP" node -e '
      const fs = require("fs");
      const file = process.argv[1], dry = process.env.DRY_RUN === "1";
      const text = fs.readFileSync(file, "utf8");
      const s = JSON.parse(text);
      const changes = [];
      for (const k of ["updateCheck", "a7s"]) if (s[k] !== false) { s[k] = false; changes.push(`${k}: false`); }
      const dev = Array.isArray(s.devices) ? s.devices[0] : undefined;
      if (dev && typeof dev === "object") {
        dev.extraKeys ??= {};
        ["16", "17", "18"].forEach((slot, i) => {
          const want = { widget: "image", param: `~/.agentdeck/strip/side-0${i + 1}.bmp` };
          const have = dev.extraKeys[slot] ?? {};
          if (have.widget !== want.widget || have.param !== want.param) {
            dev.extraKeys[slot] = { ...have, ...want };
            changes.push(`devices[0].extraKeys.${slot}: image ${want.param}`);
          }
        });
      } else {
        console.log("NO_DEVICE");
      }
      if (!changes.length) { console.log("    ok  settings already up to date"); process.exit(0); }
      for (const c of changes) console.log(`    ${dry ? "[dry-run] would set" : "set"} ${c}`);
      if (dry) process.exit(0);
      fs.copyFileSync(file, `${file}.agentdeck-backup-${process.env.STAMP}`);
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(s, null, 2) + "\n");
      fs.renameSync(`${file}.tmp`, file);
      console.log(`    backup: ${file}.agentdeck-backup-${process.env.STAMP}`);
    ' "$DB_SETTINGS" | while IFS= read -r line; do
      if [[ "$line" == NO_DEVICE ]]; then
        warn "DeckBridge has no paired deck yet (no devices[0] in settings.json)."
        warn "After the first run and pairing, run ./install.sh again to set up the side keys,"
        warn "or set keys 16-18 in the DeckBridge web UI to 'image' with ~/.agentdeck/strip/side-0N.bmp."
      else
        printf '%s\n' "$line"
      fi
    done
  else
    warn "No $DB_SETTINGS yet (DeckBridge has never run)."
    warn "After the first run and pairing, run ./install.sh again to turn off the update check and"
    warn "usage ping in settings.json and to point side keys 16-18 at ~/.agentdeck/strip/side-0N.bmp."
  fi

  run launchctl bootstrap "gui/$UID" "$PLIST"
  info "Logs: $DB_LOG"
fi

# ---------------------------------------------------------------- 6. Elgato profile
step "Importing the AgentDeck profile into the Stream Deck app"
HAVE_PROFILE=""
if [[ -d "$SD_SUPPORT/ProfilesV3" ]]; then
  HAVE_PROFILE="$(node -e '
    const fs = require("fs"), path = require("path"), dir = process.argv[1];
    for (const d of fs.readdirSync(dir)) {
      try { if (JSON.parse(fs.readFileSync(path.join(dir, d, "manifest.json"), "utf8")).Name === "AgentDeck") { console.log(d); break; } } catch {}
    }' "$SD_SUPPORT/ProfilesV3")"
fi
if [[ -n "$HAVE_PROFILE" ]]; then
  ok "a profile named AgentDeck already exists ($HAVE_PROFILE); not importing another."
  info "To re-import: delete it in the Stream Deck app, then run ./install.sh again."
else
  run node "$REPO/scripts/make-profile.mjs"
  run open "$REPO/dist/AgentDeck.streamDeckProfile"
  info "The app imports it as 'AgentDeck'. If it asks which device, pick the AJAZZ deck (shown as a Stream Deck MK.2)."
fi

# ---------------------------------------------------------------- 7. Claude Code hooks
step "Claude Code hooks (agent state on the deck)"
HOOKS_JSON=""
if [[ -f "$CLI" ]]; then
  HOOKS_JSON="$(node "$CLI" hooks-config)"
  printf '%s\n' "$HOOKS_JSON" | sed 's/^/        /'
else
  info "[dry-run] the hooks block is printed here once the CLI is built ($CLI)."
fi
if [[ -n "$HOOKS_JSON" ]] && { ((DRY_RUN)) || confirm "Merge these hooks into $CLAUDE_SETTINGS?"; }; then
  ((DRY_RUN)) && info "[dry-run] would ask: Merge these hooks into $CLAUDE_SETTINGS? [y/N]"
  # shellcheck disable=SC2016 # JavaScript, not shell
  DRY_RUN="$DRY_RUN" STAMP="$STAMP" node -e '
    const fs = require("fs"), path = require("path");
    const [file, addJson] = process.argv.slice(1);
    const dry = process.env.DRY_RUN === "1";
    const add = JSON.parse(addJson).hooks ?? {};
    const exists = fs.existsSync(file);
    const settings = exists ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
    settings.hooks ??= {};
    let added = 0;
    for (const [event, groups] of Object.entries(add)) {
      const list = (settings.hooks[event] ??= []);
      const have = new Set(list.flatMap((g) => (g.hooks ?? []).map((h) => h.command)));
      for (const group of groups) {
        const fresh = (group.hooks ?? []).filter((h) => !have.has(h.command));
        if (!fresh.length) continue;
        list.push({ ...group, hooks: fresh });
        for (const h of fresh) { have.add(h.command); console.log(`    ${dry ? "[dry-run] would add" : "added"} ${event}: ${h.command}`); added++; }
      }
    }
    if (!added) { console.log("    ok  all AgentDeck hooks are already present"); process.exit(0); }
    if (dry) process.exit(0);
    if (exists) {
      const backup = `${file}.agentdeck-backup-${process.env.STAMP}`;
      fs.copyFileSync(file, backup);
      console.log(`    backup: ${backup}`);
    } else fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(settings, null, 2) + "\n");
    fs.renameSync(`${file}.tmp`, file);
    console.log(`    wrote ${file}`);
  ' "$CLAUDE_SETTINGS" "$HOOKS_JSON"
  info "Running Claude Code sessions pick up new hooks after a restart (or /hooks)."
else
  info "Skipped. Add them later with: $AGENTDECK_SHIM hooks-config"
fi

# ---------------------------------------------------------------- 8. MCP (hint only)
step "Optional: let agents reprogram the deck (MCP server)"
info "Register the AgentDeck MCP server with Claude Code (not run for you):"
info "  claude mcp add agentdeck -- node $(printf '%q' "$REPO/packages/mcp-server/dist/agentdeck-mcp.mjs")"

# ---------------------------------------------------------------- 9. permissions
step "macOS permission prompts you will see"
info "Input Monitoring   DeckBridge, to read the USB deck (System Settings > Privacy & Security)."
info "Local Network      DeckBridge and Stream Deck, for pairing the emulated dock."
info "Automation         Stream Deck -> Terminal / iTerm, to focus agent windows and send keys."
info "Accessibility      Stream Deck -> System Events, to type keys into Apple Terminal."
info "Allow each once. If a key does nothing, check these panes first."

step "Done"
if ((DRY_RUN)); then
  info "Dry run finished; nothing was changed. Run ./install.sh without --dry-run to install."
else
  info "Next: open the DeckBridge web UI (http://localhost:3000) to pair, then check '$AGENTDECK_SHIM doctor'."
fi
