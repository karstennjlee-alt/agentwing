#!/usr/bin/env bash
# AgentWing installer (macOS, Apple silicon). Safe to run again: every step checks first.
#
#   ./install.sh [--dry-run] [--yes] [--dev] [--deckbridge <path>] [--skip-build] [--skip-launch]
#
#   --dry-run            print every action instead of doing it (checks still run; they only read)
#   --yes, -y            answer yes to every question
#   --dev                symlink the Stream Deck plugin to this checkout instead of copying it
#   --deckbridge <path>  where DeckBridge comes from: a DeckBridge checkout (built, branch
#                        akp153e-rev2-side-keys), a runtime folder (tjs + bundle.js + native/),
#                        or a compiled `deckbridge` binary. Default: ./vendor/deckbridge, then
#                        ../DeckBridge.
#   --skip-build         do not run npm ci / npm run build (use what is already built)
#   --skip-launch        change files only: never call launchctl, open, osascript or the
#                        `claude` CLI. Forced on when $HOME is not your real home folder.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DRY_RUN=0 YES=0 DEV=0 SKIP_BUILD=0 SKIP_LAUNCH=0
DB_SRC=""

usage() { sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'; }

while (($#)); do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --yes | -y) YES=1 ;;
    --dev) DEV=1 ;;
    --deckbridge) [[ $# -ge 2 ]] || { echo "--deckbridge needs a path" >&2; exit 2; }; DB_SRC="$2"; shift ;;
    --deckbridge=*) DB_SRC="${1#*=}" ;;
    --skip-build) SKIP_BUILD=1 ;;
    --skip-launch | --sandbox) SKIP_LAUNCH=1 ;;
    -h | --help) usage; exit 0 ;;
    *) echo "unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

AGENTDECK_HOME="$HOME/.agentdeck"
SHIM="$AGENTDECK_HOME/bin/agentdeck"
SD_APP="/Applications/Elgato Stream Deck.app"
SD_BUNDLE_ID="com.elgato.StreamDeck"
SD_SUPPORT="$HOME/Library/Application Support/com.elgato.StreamDeck"
SD_PLUGIN_DIR="$SD_SUPPORT/Plugins/com.agentdeck.sdPlugin"
PLUGIN_SRC="$REPO/packages/streamdeck-plugin/com.agentdeck.sdPlugin"
PROFILE_DIR="$AGENTDECK_HOME/profiles"
LABEL="com.agentdeck.deckbridge"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DB_HOME="$AGENTDECK_HOME/deckbridge"
DB_LOG="$AGENTDECK_HOME/logs/deckbridge.log"
DB_SETTINGS="$HOME/Library/Caches/deckbridge/settings.json"
CLAUDE_SETTINGS="$HOME/.claude/settings.json"
CODEX_HOME_DIR="$HOME/.codex"
CODEX_CONFIG="$CODEX_HOME_DIR/config.toml"
CLI="${AGENTDECK_CLI:-$REPO/packages/cli/dist/agentdeck.mjs}" # override: tests only
MCP="$REPO/packages/mcp-server/dist/agentdeck-mcp.mjs"
HELPERS="$REPO/scripts/setup-helpers.mjs"
STAMP="$(date +%Y%m%d-%H%M%S)"
export STAMP DRY_RUN

# ---------------------------------------------------------------- output helpers
bold=$'\033[1m' yellow=$'\033[33m' red=$'\033[31m' green=$'\033[32m' reset=$'\033[0m'
if [[ ! -t 1 ]]; then bold='' yellow='' red='' green='' reset=''; fi
STEP=0
step() { STEP=$((STEP + 1)); printf '\n%s[%d] %s%s\n' "$bold" "$STEP" "$*" "$reset"; }
info() { printf '    %s\n' "$*"; }
ok() { printf '    %s✓%s %s\n' "$green" "$reset" "$*"; }
warn() { printf '    %s! %s%s\n' "$yellow" "$*" "$reset"; }
die() { printf '%serror: %s%s\n' "$red" "$*" "$reset" >&2; exit 1; }
skipped() { info "[skip-launch] not run: $*"; }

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
    return 1
  fi
  if ((DRY_RUN)); then
    info "[dry-run] would write $path:"
    printf '%s\n' "$content" | sed 's/^/        | /'
  else
    mkdir -p "$(dirname "$path")"
    printf '%s\n' "$content" >"$path"
    ok "wrote $path"
  fi
  return 0
}

# confirm PROMPT: yes with --yes; in --dry-run, show the question and answer yes (to print the plan).
confirm() {
  local prompt="$1" reply
  if ((YES)); then info "$prompt [y/N] y (--yes)"; return 0; fi
  if ((DRY_RUN)); then info "[dry-run] would ask: $prompt [y/N]"; return 0; fi
  if [[ ! -t 0 ]]; then info "$prompt [y/N] n (no terminal; pass --yes)"; return 1; fi
  read -r -p "    $prompt [y/N] " reply
  [[ "$reply" =~ ^[Yy]([Ee][Ss])?$ ]]
}

xml_escape() { local s="$1"; s="${s//&/&amp;}"; s="${s//</&lt;}"; s="${s//>/&gt;}"; printf '%s' "$s"; }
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
# Opening an app right after it quit can fail for a moment.
open_sd() {
  run open -b "$SD_BUNDLE_ID" || { sleep 3; run open -b "$SD_BUNDLE_ID"; } || warn "Open the Stream Deck app yourself."
}
same_tree() { diff -rq -x logs -x .DS_Store "$1" "$2" >/dev/null 2>&1; }

# A run with HOME pointed elsewhere (a test) must never reach the real session: launchd,
# apps and the claude CLI all act on the real user, whatever $HOME says.
REAL_HOME="$(dscl . -read "/Users/$(id -un)" NFSHomeDirectory 2>/dev/null | awk '{print $2}')"
if [[ -n "$REAL_HOME" && "$(cd "$HOME" 2>/dev/null && pwd -P)" != "$(cd "$REAL_HOME" && pwd -P)" ]] && ((!SKIP_LAUNCH)); then
  SKIP_LAUNCH=1
  printf '%sHOME=%s is not your home folder (%s): --skip-launch is on.%s\n' "$bold" "$HOME" "$REAL_HOME" "$reset"
fi
((DRY_RUN)) && printf '%sDry run: nothing will be changed.%s\n' "$bold" "$reset"
((SKIP_LAUNCH)) && printf '%sSkip-launch: files only; no launchctl, open, osascript or claude CLI.%s\n' "$bold" "$reset"

# ---------------------------------------------------------------- checks
step "Checking the system"
[[ "$(uname -s)" == "Darwin" ]] || die "AgentWing needs macOS."
[[ "$(uname -m)" == "arm64" ]] || die "AgentWing needs an Apple silicon Mac (arm64); this is $(uname -m)."
MACOS_VERSION="$(sw_vers -productVersion)"
((${MACOS_VERSION%%.*} >= 15)) || die "AgentWing needs macOS 15 (Sequoia) or newer; this is $MACOS_VERSION."
ok "macOS $MACOS_VERSION on arm64"

# The packaged version (scripts/make-package.sh) brings its own Node.js.
[[ -x "$REPO/node/bin/node" ]] && export PATH="$REPO/node/bin:$PATH"

node_hint() {
  if command -v brew >/dev/null 2>&1; then
    info "Install it with Homebrew:  brew install node"
  else
    info "Either download the macOS installer (LTS) from https://nodejs.org and run it,"
    info "or install Homebrew (https://brew.sh) and then: brew install node"
  fi
  info "Then open a new Terminal window and run ./install.sh again."
}
if ! command -v node >/dev/null 2>&1; then
  printf '%serror: Node.js 20 or newer is required and was not found.%s\n' "$red" "$reset" >&2
  node_hint; exit 1
fi
NODE="$(command -v node)"
NODE_VERSION="$(node -p 'process.versions.node')"
if ((${NODE_VERSION%%.*} < 20)); then
  printf '%serror: Node.js 20 or newer is required; found %s.%s\n' "$red" "$NODE_VERSION" "$reset" >&2
  node_hint; exit 1
fi
ok "node $NODE_VERSION ($NODE)"
((SKIP_BUILD)) || command -v npm >/dev/null 2>&1 || die "npm is missing (it ships with Node.js); reinstall Node.js."
case "$NODE" in
  "$HOME"/.nvm/* | "$HOME"/.volta/* | "$HOME"/.local/share/fnm/* | "$HOME"/.asdf/* | "$HOME"/.local/share/mise/*)
    warn "node comes from a version manager ($NODE). The hooks and MCP server use this exact path;"
    warn "re-run ./install.sh if you remove that Node version." ;;
esac

if [[ -d "$SD_APP" ]]; then
  SD_VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$SD_APP/Contents/Info.plist" 2>/dev/null || true)"
  if [[ "$SD_VERSION" == "7.6.0" ]]; then
    ok "Elgato Stream Deck $SD_VERSION"
  else
    warn "Elgato Stream Deck is ${SD_VERSION:-an unknown version}; AgentWing is tested with 7.6.0."
    warn "Stream Deck 7.6.1 and newer refuse a network dock on the same computer, so DeckBridge"
    warn "never pairs. Install 7.6.0 over it (DeckBridge's 'Fix pairing' wizard links it) and turn"
    warn "off automatic updates in Stream Deck > Preferences > General."
  fi
else
  warn "Elgato Stream Deck is not installed in /Applications. Download version 7.6.0 from"
  warn "https://edge.elgato.com/egc/macos/sd/Stream_Deck_7.6.0.23012.pkg"
  warn "and install it. Turn off its"
  warn "automatic updates (Preferences > General), then run ./install.sh again. Continuing."
fi
if command -v tmux >/dev/null 2>&1; then
  ok "tmux $(tmux -V | awk '{print $2}') (optional)"
else
  info "tmux not found (optional: agents in Terminal or iTerm work without it)."
fi
case "$REPO" in
  "$HOME"/Downloads/* | "$HOME"/Desktop/* | "$HOME"/Documents/*)
    warn "This checkout is in a protected folder ($REPO). It must stay where it is (the agentdeck"
    warn "command runs from it), and macOS will ask once whether Stream Deck may access that folder."
    warn "Moving it to e.g. ~/agentdeck first avoids the prompt." ;;
esac

# ---------------------------------------------------------------- build
step "Building AgentWing (npm ci, npm run build)"
if ((SKIP_BUILD)); then
  info "--skip-build: using what is already built."
else
  if [[ -f "$REPO/node_modules/.package-lock.json" && "$REPO/node_modules/.package-lock.json" -nt "$REPO/package-lock.json" ]]; then
    ok "dependencies are installed (node_modules is newer than package-lock.json)"
  else
    run_in "$REPO" npm ci --no-audit --no-fund
  fi
  run_in "$REPO" npm run build
  run_in "$REPO" npm run build -w packages/mcp-server
  run_in "$REPO" npm run build -w packages/vscode-companion
fi
for f in "$CLI" "$MCP" "$PLUGIN_SRC/bin/plugin.js"; do
  [[ -f "$f" ]] || ((DRY_RUN)) || die "$f is missing; run without --skip-build."
done

# ---------------------------------------------------------------- ~/.agentdeck
step "Setting up ~/.agentdeck and the agentdeck command"
FRESH_DECK=0
if [[ -f "$AGENTDECK_HOME/deck.yaml" ]]; then
  ok "keeping your $AGENTDECK_HOME/deck.yaml"
else
  FRESH_DECK=1
  info "deck.yaml: a fresh copy of $REPO/deck.yaml"
fi
# init never overwrites deck.yaml; it (re)writes the shim and renders every key image.
run "$NODE" "$CLI" init

# New sessions open in the terminal this Mac uses: Ghostty 1.4+ (scriptable by tab), else
# iTerm, else Terminal. Only for a fresh deck.yaml; change it later in Deck settings.
if ((FRESH_DECK)); then
  TERM_APP=terminal
  for app in /Applications/Ghostty.app "$HOME/Applications/Ghostty.app"; do
    v=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist" 2>/dev/null || true)
    if [[ -n "$v" ]] && [[ "$(printf '%s\n1.4.0\n' "$v" | sort -V | head -1)" == "1.4.0" ]]; then TERM_APP=ghostty; break; fi
  done
  if [[ "$TERM_APP" == terminal ]] && [[ -d /Applications/iTerm.app || -d "$HOME/Applications/iTerm.app" ]]; then TERM_APP=iterm; fi
  # The Terminal app key opens that terminal too.
  case "$TERM_APP" in ghostty) TERM_KEY=Ghostty ;; iterm) TERM_KEY=iTerm ;; *) TERM_KEY="" ;; esac
  if [[ -n "$TERM_KEY" && -f "$AGENTDECK_HOME/deck.yaml" ]]; then
    run sed -i '' "s/{ type: open_app, app: Terminal }/{ type: open_app, app: $TERM_KEY }/" "$AGENTDECK_HOME/deck.yaml"
  fi
  run "$NODE" "$CLI" set terminal "$TERM_APP"
  ok "new sessions open in: $TERM_APP"
fi
info "Command: $SHIM (add $AGENTDECK_HOME/bin to PATH to type just 'agentdeck')."

# ---------------------------------------------------------------- Stream Deck plugin
step "Installing the Stream Deck plugin (com.agentdeck)"
PLUGIN_CHANGED=0
if [[ -L "$SD_PLUGIN_DIR" ]]; then
  if ((DEV)) || [[ "$(readlink "$SD_PLUGIN_DIR")" == "$PLUGIN_SRC" ]]; then
    ok "linked: $SD_PLUGIN_DIR -> $(readlink "$SD_PLUGIN_DIR")"
  else
    warn "$SD_PLUGIN_DIR links elsewhere ($(readlink "$SD_PLUGIN_DIR")); leaving it."
  fi
elif ((DEV)); then
  [[ -e "$SD_PLUGIN_DIR" ]] && run rm -rf "$SD_PLUGIN_DIR"
  run mkdir -p "$(dirname "$SD_PLUGIN_DIR")"
  run ln -s "$PLUGIN_SRC" "$SD_PLUGIN_DIR"
  PLUGIN_CHANGED=1
elif [[ -d "$SD_PLUGIN_DIR" ]] && same_tree "$PLUGIN_SRC" "$SD_PLUGIN_DIR"; then
  ok "$SD_PLUGIN_DIR is up to date"
else
  [[ -e "$SD_PLUGIN_DIR" ]] && run rm -rf "$SD_PLUGIN_DIR"
  run mkdir -p "$(dirname "$SD_PLUGIN_DIR")"
  run cp -R "$PLUGIN_SRC" "$SD_PLUGIN_DIR"
  run rm -rf "$SD_PLUGIN_DIR/logs"
  PLUGIN_CHANGED=1
fi

# The app loads plugins only at startup.
# The marker survives a run that stopped halfway, so the next one still restarts the app.
RESTART_MARK="$AGENTDECK_HOME/.restart-streamdeck"
if ((PLUGIN_CHANGED && !DRY_RUN)); then touch "$RESTART_MARK"; fi
[[ -e "$RESTART_MARK" ]] && PLUGIN_CHANGED=1
SD_FRESH=0 # 1 once the app is known to have (re)started with the plugin in place
if ((PLUGIN_CHANGED)); then
  if ((SKIP_LAUNCH)); then
    skipped "quit and reopen the Stream Deck app"
  elif sd_running; then
    info "The Stream Deck app is running and loads new plugins only when it starts."
    if confirm "Quit and reopen the Stream Deck app now?"; then
      if quit_sd; then
        open_sd
        SD_FRESH=1
        ((DRY_RUN)) || rm -f "$RESTART_MARK"
      else
        warn "The app is still running; quit it from its menu bar icon, then run this again."
      fi
    else
      info "Quit it from its menu bar icon (Quit Stream Deck) and reopen it before importing the profile."
    fi
  else
    SD_FRESH=1
    ((DRY_RUN)) || rm -f "$RESTART_MARK"
  fi
fi

# ---------------------------------------------------------------- Elgato profiles
# DeckBridge's deck shows up as a Stream Deck MK.2 (model 20GBA9901, USB pid 128) and, while it
# pairs, as the network dock itself (20GBL9901, pid 165): one profile for each, so whichever the
# app attaches has the 15 AgentWing Slot keys.
step "AgentWing profiles for the Stream Deck app"
HAVE_MODELS="$("$NODE" "$HELPERS" profiles "$SD_SUPPORT/ProfilesV3" | cut -f2 | tr '\n' ' ')"
TO_OPEN=""
for pair in "20GBA9901:AgentWing-MK2" "20GBL9901:AgentWing-NetworkDock"; do
  model="${pair%%:*}" file="$PROFILE_DIR/${pair#*:}.streamDeckProfile"
  if [[ " $HAVE_MODELS " == *" $model "* ]]; then
    ok "the app already has an AgentWing profile for model $model"
    continue
  fi
  if [[ -f "$file" ]]; then
    ok "$file exists"
  else
    run "$NODE" "$REPO/scripts/make-profile.mjs" --model "$model" --out "$file"
  fi
  TO_OPEN="$TO_OPEN$file"$'\n'
done
if [[ -n "$TO_OPEN" ]]; then
  if ((SKIP_LAUNCH)); then
    skipped "open the profiles in the Stream Deck app"
  elif ((SD_FRESH)) || [[ -L "$SD_PLUGIN_DIR" ]] || { [[ -d "$SD_PLUGIN_DIR" ]] && ((!PLUGIN_CHANGED)); }; then
    while IFS= read -r f; do [[ -n "$f" ]] && { run open "$f" || warn "Double-click $f to import it."; }; done <<<"$TO_OPEN"
    info "The app imports each as 'AgentWing'. If it asks for a device, pick the deck (a Stream Deck MK.2)."
  else
    info "After restarting the Stream Deck app, double-click these to import them:"
    while IFS= read -r f; do [[ -n "$f" ]] && info "  $f"; done <<<"$TO_OPEN"
  fi
  info "Then choose the 'AgentWing' profile for the deck in the app's profile menu."
fi

# ---------------------------------------------------------------- DeckBridge
step "DeckBridge (USB deck -> emulated Elgato network dock) as a login service"
# Where it comes from. The AgentWing changes live on a DeckBridge fork branch that is not
# published, so a clone is not possible: the default is the runtime copied into this repo by
# scripts/vendor-deckbridge.sh (tjs 2 MB + bundle.js 2 MB + two dylibs).
if [[ -z "$DB_SRC" ]]; then
  for c in "$REPO/vendor/deckbridge" "$REPO/../DeckBridge"; do
    [[ -e "$c" ]] && { DB_SRC="$c"; break; }
  done
fi
DB_MODE="" DB_TJS="" DB_BUNDLE="" DB_LIBDIR="" DB_BIN=""
if [[ -n "$DB_SRC" ]]; then
  [[ "$DB_SRC" == /* ]] || DB_SRC="$PWD/$DB_SRC"
  if [[ -f "$DB_SRC" ]]; then
    DB_MODE=binary DB_BIN="$DB_SRC"
  elif [[ -f "$DB_SRC/tjs" && -f "$DB_SRC/bundle.js" ]]; then
    DB_MODE=runtime DB_TJS="$DB_SRC/tjs" DB_BUNDLE="$DB_SRC/bundle.js" DB_LIBDIR="$DB_SRC/native"
  elif [[ -f "$DB_SRC/vendor/txiki.js/build/tjs" && -f "$DB_SRC/src/ts/dist/bundle.js" ]]; then
    DB_MODE=runtime DB_TJS="$DB_SRC/vendor/txiki.js/build/tjs" DB_BUNDLE="$DB_SRC/src/ts/dist/bundle.js" DB_LIBDIR="$DB_SRC/vendor/native"
    branch="$(git -C "$DB_SRC" rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
    [[ "$branch" == akp153e-rev2-side-keys ]] || warn "$DB_SRC is on branch '${branch:-?}', not akp153e-rev2-side-keys (needs the AgentWing patches)."
  elif [[ -d "$DB_SRC/src/ts" ]]; then
    warn "$DB_SRC is a DeckBridge checkout that is not built; run 'mise run build' there first."
  fi
fi

DB_READY=0
if [[ -z "$DB_MODE" ]]; then
  warn "No DeckBridge found (looked at --deckbridge, $REPO/vendor/deckbridge, $REPO/../DeckBridge)."
  warn "Get the runtime (scripts/vendor-deckbridge.sh on the Mac that has the built fork) and run"
  warn "./install.sh again, or pass --deckbridge <path>. Skipping the service."
else
  ok "source: $DB_SRC ($DB_MODE)"
  # A stable copy outside ~/Downloads: launchd and the Input Monitoring grant both key on the
  # executable's path; only changed files are copied, so a re-run does not re-trigger the prompt.
  install_file() { # SRC DEST MODE
    if [[ -f "$2" ]] && cmp -s "$1" "$2"; then ok "$2 is current"; return 0; fi
    if [[ ! -d "$(dirname "$2")" && "$MADE_DIRS" != *"|$(dirname "$2")|"* ]]; then
      run mkdir -p "$(dirname "$2")"
      MADE_DIRS+="|$(dirname "$2")|"
    fi
    run cp "$1" "$2"
    run chmod "$3" "$2"
    # A copy of a downloaded file stays quarantined, and launchd would refuse to run it.
    if xattr -p com.apple.quarantine "$1" >/dev/null 2>&1; then run xattr -d com.apple.quarantine "$2"; fi
    DB_CHANGED=1
  }
  DB_CHANGED=0 MADE_DIRS=""
  NATIVE_LIB="" HID_LIB=""
  if [[ "$DB_MODE" == binary ]]; then
    # Do not codesign: `tjs compile` appends its payload after a linker signature, and a new
    # signature makes the kernel reject the binary.
    install_file "$DB_BIN" "$DB_HOME/deckbridge" 755
    PROG_ARGS=("$DB_HOME/deckbridge" run --no-daily-ping --headless)
  else
    install_file "$DB_TJS" "$DB_HOME/tjs" 755
    install_file "$DB_BUNDLE" "$DB_HOME/bundle.js" 644
    for lib in libdeckbridge_native.dylib libhidapi.dylib; do
      if [[ -f "$DB_LIBDIR/$lib" ]]; then
        install_file "$DB_LIBDIR/$lib" "$DB_HOME/native/$lib" 755
      else
        warn "no $DB_LIBDIR/$lib; DeckBridge falls back to the copy embedded in bundle.js, if any."
      fi
    done
    [[ -f "$DB_LIBDIR/libdeckbridge_native.dylib" ]] && NATIVE_LIB="$DB_HOME/native/libdeckbridge_native.dylib"
    [[ -f "$DB_LIBDIR/libhidapi.dylib" ]] && HID_LIB="$DB_HOME/native/libhidapi.dylib"
    PROG_ARGS=("$DB_HOME/tjs" run "$DB_HOME/bundle.js" run --no-daily-ping --headless)
  fi
  [[ -f "$DB_SRC/SOURCE" ]] && install_file "$DB_SRC/SOURCE" "$DB_HOME/SOURCE" 644
  [[ -d "$(dirname "$DB_LOG")" ]] || run mkdir -p "$(dirname "$DB_LOG")"

  args_xml="" env_xml=""
  for a in "${PROG_ARGS[@]}"; do args_xml+="    <string>$(xml_escape "$a")</string>"$'\n'; done
  add_env() { env_xml+="    <key>$1</key>"$'\n'"    <string>$(xml_escape "$2")</string>"$'\n'; }
  add_env DECKBRIDGE_NATIVE_KEY_DIR "$AGENTDECK_HOME/native"
  [[ -n "$NATIVE_LIB" ]] && add_env DECKBRIDGE_NATIVE_LIB "$NATIVE_LIB"
  [[ -n "$HID_LIB" ]] && add_env HIDAPI_LIB "$HID_LIB"
  add_env DO_NOT_TRACK 1
  PLIST_CHANGED=0
  if write_file "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
${args_xml}  </array>
  <key>WorkingDirectory</key>
  <string>$(xml_escape "$DB_HOME")</string>
  <key>EnvironmentVariables</key>
  <dict>
${env_xml}  </dict>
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
  then PLIST_CHANGED=1; fi
  [[ -f "$PLIST" ]] && plutil -lint "$PLIST" >/dev/null
  DB_READY=1
fi

if ((DB_READY)); then
  if ((SKIP_LAUNCH)); then
    info "DeckBridge settings ($DB_SETTINGS): privacy off, side keys 16-18 show AgentWing images"
    [[ -f "$DB_SETTINGS" ]] && "$NODE" "$HELPERS" deckbridge-settings "$DB_SETTINGS"
    skipped "launchctl bootstrap gui/$UID $PLIST"
  else
    LOADED=0
    launchctl print "gui/$UID/$LABEL" >/dev/null 2>&1 && LOADED=1
    OTHER="$(pgrep -fl 'bundle\.js run|deckbridge run' 2>/dev/null | grep -v -F -e "$DB_HOME/" || true)"
    START=1
    if [[ -n "$OTHER" ]] && ((!LOADED)); then
      warn "Another DeckBridge is already running (started by hand?):"
      while IFS= read -r l; do warn "  $l"; done <<<"$OTHER"
      warn "Two copies fight over the deck and ports 5343/5344. Quit it first (Ctrl-C in its window)."
      confirm "Start the service anyway?" || START=0
    fi
    if ((START)); then
      # Stop before touching settings.json (DeckBridge rewrites it while running) and to pick
      # up a changed plist or runtime.
      SETTINGS_DIRTY=0
      if [[ -f "$DB_SETTINGS" ]] && DRY_RUN=1 "$NODE" "$HELPERS" deckbridge-settings "$DB_SETTINGS" | grep -q 'would set'; then
        SETTINGS_DIRTY=1
      fi
      if ((LOADED && (PLIST_CHANGED || DB_CHANGED || SETTINGS_DIRTY))); then
        run launchctl bootout "gui/$UID/$LABEL" || true
        LOADED=0
      fi
      if [[ -f "$DB_SETTINGS" ]]; then
        info "DeckBridge settings: privacy off, side keys 16-18 show AgentWing images"
        "$NODE" "$HELPERS" deckbridge-settings "$DB_SETTINGS"
      else
        info "DeckBridge has not run yet; run ./install.sh again after pairing to set up the side keys."
      fi
      ((LOADED)) || run launchctl bootstrap "gui/$UID" "$PLIST"
      ok "service $LABEL (log: $DB_LOG)"
      info "Pair it once: open http://localhost:3000 (DeckBridge web UI) and follow 'Pair with Stream Deck'."
    else
      info "Not started. Later: launchctl bootstrap gui/$UID $PLIST"
    fi
  fi
fi

# The claude command: on PATH, else where its installers put it.
find_claude() {
  command -v claude && return
  local p
  for p in "$HOME/.local/bin/claude" "$HOME/.claude/local/claude" /opt/homebrew/bin/claude /usr/local/bin/claude; do
    [[ -x "$p" ]] && { printf '%s\n' "$p"; return; }
  done
  return 0
}

# ---------------------------------------------------------------- Claude Code
step "Claude Code: hooks (agent state on the deck) and MCP server"
HOOKS_JSON=""
if [[ -f "$CLI" ]]; then
  HOOKS_JSON="$("$NODE" "$CLI" hooks-config)"
else
  info "[dry-run] the hooks come from '$CLI hooks-config' once it is built."
fi
if [[ -n "$HOOKS_JSON" ]]; then
  info "Hooks for $CLAUDE_SETTINGS (SessionStart, UserPromptSubmit, Pre/PostToolUse, PermissionRequest,"
  info "Notification, Stop, SessionEnd -> $SHIM hook <event>). Existing hooks are kept; a backup is made."
  if confirm "Merge the AgentWing hooks into $CLAUDE_SETTINGS?"; then
    "$NODE" "$HELPERS" claude-hooks-add "$CLAUDE_SETTINGS" "$HOOKS_JSON"
    info "Running Claude Code sessions pick up new hooks after a restart."
  else
    info "Skipped. Print them any time with: $SHIM hooks-config"
  fi
fi

CLAUDE_BIN="${AGENTDECK_CLAUDE_BIN:-$(find_claude)}"
MCP_CMD=(mcp add --scope user agentdeck -- "$NODE" "$MCP")
if [[ -z "$CLAUDE_BIN" ]]; then
  info "Claude Code CLI not found; later: claude ${MCP_CMD[*]}"
elif ((SKIP_LAUNCH)) && [[ -z "${AGENTDECK_CLAUDE_BIN:-}" ]]; then
  skipped "claude ${MCP_CMD[*]}"
else
  current="$("$CLAUDE_BIN" mcp get agentdeck 2>/dev/null || true)"
  if [[ "$current" == *"$MCP"* ]]; then
    ok "MCP server 'agentdeck' is registered with Claude Code"
  else
    [[ -n "$current" ]] && run "$CLAUDE_BIN" mcp remove --scope user agentdeck
    run "$CLAUDE_BIN" "${MCP_CMD[@]}"
  fi
fi

# ---------------------------------------------------------------- Codex
step "Codex: MCP server and turn-complete notify"
if [[ -d "$CODEX_HOME_DIR" ]] || command -v codex >/dev/null 2>&1; then
  info "$CODEX_CONFIG: [mcp_servers.agentdeck] and notify = [agentdeck codex-notify] (backup first)"
  "$NODE" "$HELPERS" codex-add "$CODEX_CONFIG" "$NODE" "$MCP" "$SHIM"
else
  info "Codex not found (no ~/.codex, no codex command); skipped. Run ./install.sh again after installing it."
fi

# ---------------------------------------------------------------- VS Code / Cursor
step "VS Code / Cursor: the AgentWing companion extension"
COMPANION_ID="agentdeck.agentdeck-companion"
COMPANION_VERSION="$("$NODE" -p 'require(process.argv[1]).version' "$REPO/packages/vscode-companion/package.json")"
VSIX="$REPO/packages/vscode-companion/dist/agentdeck-companion-$COMPANION_VERSION.vsix"
info "It lets the deck show and type into the integrated terminal that runs an agent, and"
info "reveal Claude Code chat tabs. It only talks to this user over ~/.agentdeck/vscode."
# editor_cli APP CLI: the editor's own command-line tool (in its bundle, else on PATH).
editor_cli() {
  local c
  for c in "/Applications/$1.app/Contents/Resources/app/bin/$2" "$HOME/Applications/$1.app/Contents/Resources/app/bin/$2"; do
    [[ -x "$c" ]] && { printf '%s' "$c"; return 0; }
  done
  command -v "$2" 2>/dev/null || true
}
for spec in "Visual Studio Code|code|.vscode|AGENTDECK_CODE_BIN" "Cursor|cursor|.cursor|AGENTDECK_CURSOR_BIN"; do
  IFS='|' read -r app cli dir override <<<"$spec"
  bin="${!override:-$(editor_cli "$app" "$cli")}" # override: tests only
  if [[ -z "$bin" ]]; then
    info "$app not found; skipped."
    continue
  fi
  ext_dir="$HOME/$dir/extensions"
  if [[ -d "$ext_dir/$COMPANION_ID-$COMPANION_VERSION" ]] && ! grep -qF "\"$COMPANION_ID-$COMPANION_VERSION\"" "$ext_dir/.obsolete" 2>/dev/null; then
    ok "$app has the companion $COMPANION_VERSION"
    continue
  fi
  if ((SKIP_LAUNCH)) && [[ -z "${!override:-}" ]]; then
    skipped "$bin --install-extension $VSIX"
    continue
  fi
  if [[ ! -f "$VSIX" ]] && ((!DRY_RUN)); then
    warn "$VSIX is missing; run without --skip-build (or: npm run build -w packages/vscode-companion)."
    continue
  fi
  if run "$bin" --install-extension "$VSIX" --force; then
    info "Open $app windows start it after a reload (Command Palette > Developer: Reload Window)."
  else
    warn "$app did not install the companion; later: $bin --install-extension $VSIX"
  fi
done

# ---------------------------------------------------------------- permissions
step "macOS permissions"
info "Input Monitoring  DeckBridge (tjs), to read the USB deck. macOS asks on its first start."
info "Local Network     DeckBridge and Stream Deck, to pair the emulated dock. Asked automatically."
info "Automation        Stream Deck -> Terminal / iTerm, to focus agent tabs and send text. Asked on first use."
info "Accessibility     Stream Deck, to type keys (Stop/Esc, Ctrl-C) into Apple Terminal. NOT asked"
info "                  automatically: add 'Elgato Stream Deck' in Privacy & Security > Accessibility."
if ((SKIP_LAUNCH)); then
  skipped "open System Settings > Privacy & Security > Accessibility"
elif confirm "Open System Settings > Privacy & Security > Accessibility now?"; then
  run open "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
fi

# ---------------------------------------------------------------- doctor
step "Checking the result (agentdeck doctor)"
if ((DRY_RUN)); then
  info "[dry-run] would run: $SHIM doctor"
else
  "$NODE" "$CLI" doctor || true
fi

printf '\n%sDone.%s ' "$bold" "$reset"
if ((DRY_RUN)); then
  echo "Dry run finished; nothing was changed. Run ./install.sh without --dry-run to install."
else
  echo "Next: pair the deck at http://localhost:3000, then check '$SHIM doctor' again."
fi
