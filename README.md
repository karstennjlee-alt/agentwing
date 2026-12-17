# AgentWing

**A physical wingman for your AI agents.**

![The 15 keys: pixel crabs for agent sessions, plus approve, stop and command keys](docs/keys.png)

AgentWing turns a 15-key LCD macro pad into a control panel for AI coding agents. Every open
Claude Code session (and Codex, Gemini and other terminal CLIs) gets its own key with a little
pixel crab that shows what the session is doing: idle, working, waiting for your approval, or
done. Press a crab to jump to that session's terminal tab. Other keys approve or stop the
selected session, type commands into it, run commands in a new terminal, or open apps and
websites.

- **Live status on every session key**: the crab types, thinks and reads while its session
  works, and dances when it's done. The side strip shows the selected session's status,
  title and how full its context window is.
- **Works with the terminal you already use**: Terminal, iTerm2, Ghostty, tmux, WezTerm, and
  VS Code / Cursor. No wrapper and no special launch: AgentWing finds running sessions itself.
- **Set up in the Stream Deck app**: drag actions onto keys, and change everything (crab,
  colour, costume, animations, terminal, fonts) in the key's settings panel.
- **Agents can rearrange the deck themselves** through an MCP server.
- **Local only**: no telemetry, no network calls.

## Install it the easy way

You need an Apple silicon Mac with macOS 15 or newer, and the AJAZZ AKP153E deck (revision 2).

1. Download [AgentWing-Installer.zip](https://github.com/karstennjlee-alt/agentwing/releases/latest/download/AgentWing-Installer.zip)
   and open it.
2. Double-click **Install AgentWing** and follow the steps in the window.
3. The app isn't notarized by Apple, so macOS will say it can't verify it. Click Done, open
   System Settings > Privacy & Security, scroll down, click **Open Anyway**, and double-click it again.

It fetches Node.js and Stream Deck 7.6.0 for you. **Uninstall AgentWing** in the same folder undoes it.

## Install from source

You need the same Mac and deck, plus:

- [Node.js](https://nodejs.org) 20 or newer (`brew install node` works);
- the Elgato Stream Deck app, **version 7.6.0** ([download](https://edge.elgato.com/egc/macos/sd/Stream_Deck_7.6.0.23012.pkg)), with
  automatic updates turned off (Stream Deck > Preferences > General). Newer versions refuse
  the deck; see [Troubleshooting](#troubleshooting).

Then:

```sh
git clone https://github.com/karstennjlee-alt/agentwing.git ~/agentwing
cd ~/agentwing
./install.sh --dry-run   # shows every step and changes nothing
./install.sh             # asks before anything that touches a running app
```

The installer explains each step as it goes. When it finishes:

1. **Pair the deck.** In the Stream Deck app, open the device menu at the top left, choose
   **Add Network Device...** and enter `127.0.0.1` (port `5343` if it asks). Then run
   `./install.sh` once more so it can set up the side strip.
2. **Grant permissions** when macOS asks (see [Permissions](#permissions)). If a key does
   nothing, this is usually why.
3. **Check everything:** `~/.agentdeck/bin/agentdeck doctor` lists each part with ✓ or ✗ and
   how to fix it.
4. **Start a Claude session** in any terminal. Its crab appears on the deck within a second.

The command, its folder and the plugin ID are still called `agentdeck`, the project's first name.
`scripts/make-package.sh` builds the double-click installer.

## Using it

| Key | What it does |
| --- | --- |
| **Crab** (session) | Shows that session's status. Press: switch to its terminal tab, window or editor chat. An empty crab key (**+ NEW**) starts a new session in your preferred terminal. |
| **Approve** | Says yes to the selected session's permission prompt. Only works while it is asking. |
| **Stop** | Stops the selected session (Esc). Does nothing if there's nothing to stop. |
| **Send Command** | Types a command into the selected session: a slash command like `/compact`, a shell command like `!git status`, or a sentence for Claude. Can be set to need two presses. |
| **Run Command** | Opens a new terminal window or tab and runs a command there (`npm run dev`, `ssh myserver`). |
| **Open App / Open Website / Run Shortcut** | What they say. App keys show the app's icon and a dot while it's running. |

The **selected** session has a coloured outline; command keys act on it. Selecting happens by
pressing its crab, or by clicking into its terminal tab.

**What the crab shows:**

| Crab | Status |
| --- | --- |
| Typing, thinking or reading; yellow **WORKING** | Working on your request |
| Claws up; red **APPROVE** | Waiting for you to approve something |
| A short victory dance; green **DONE** | The turn finished. It becomes idle once you've looked at that session. |
| Blinking, looking around, sipping coffee; grey **IDLE** | Idle |
| Dimmed; **+ NEW** | No session on this key yet |

**Settings.** Select any AgentWing key in the Stream Deck app and open its settings panel:

- **This crab**: mascot (10 crabs, plus Codex, Gemini and robot characters), colour, costume
  (santa hat, chef hat, sunglasses, party hat, headphones, halo, crown), name and folder.
  "This crab" or "All crabs" picks whether a change applies to one key or every key. Changes
  preview live on the deck.
- **Deck settings**: terminal for new sessions (only installed ones are listed), new window
  or new tab, fonts, how apps are drawn, and the idle, working and "done" animations.

Everything is stored in `~/.agentdeck/deck.yaml`, so you can also edit it by hand, or use
`agentdeck get` and `agentdeck set` (see below).

## Ask Claude to change it

The installer connects the deck to Claude Code over MCP, so you can change keys by asking in
any Claude session started after the install:

- "Put Slack on key 12 of my deck."
- "Make key 8 send /review."
- "Make key 13 run npm test." Keys Claude makes that run a command need two presses.
- "Draw a coffee cup icon for key 10."
- "What does key 9 do?"

Keys count left to right, from 1 at the top left to 15 at the bottom right. Claude asks before
it uses the tool.

## Hardware

| | |
| --- | --- |
| Deck | AJAZZ AKP153E, revision 2 (USB `0x0300:0x3010`) |
| Keys | 15 LCD keys, 5 x 3, 95 x 95 px each |
| Side strip | 3 display-only zones on the right, 95 x 95 px each. They show status; they are not buttons. |
| Host | macOS 15 or newer on Apple silicon |
| Software | Elgato Stream Deck 7.6.0, DeckBridge (patched fork, bundled), Node.js 20+ |

The deck is not an Elgato product. [DeckBridge](https://github.com/lukasMega/DeckBridge)
drives it over USB and presents it to the Elgato Stream Deck app as a Stream Deck MK.2
network dock, so the standard Stream Deck plugin SDK works unchanged. AgentWing bundles a
DeckBridge fork (`vendor/deckbridge`) that adds:

- the AKP153E rev. 2 side strip and an "image file" side-key widget;
- `DECKBRIDGE_NATIVE_KEY_DIR`, which shows AgentWing's pre-rendered key images at the panel's
  native 95 px instead of scaling the app's 144 px images down;
- automatic recovery when the Stream Deck app drops the connection (re-pairing, a fresh
  Bonjour announcement, and as a last resort restarting the app), including after sleep.

## Architecture

```
                    USB HID                    network dock (CORA)              plugin SDK (WebSocket)
 AKP153E deck  <------------>  DeckBridge  <-------------------------->  Elgato   <------------------>  AgentWing plugin
 15 keys + strip               (LaunchAgent)   emulates Stream Deck MK.2  Stream Deck                    (actions on keys)
      ^                             |                                     app 7.6.0                       |
      |                             | reads                                                               | key press
      +---- 95 px key BMPs   ~/.agentdeck/native/key-NN.bmp  <-- animation frames (plugin, 50 ms)         v
      +---- strip images     ~/.agentdeck/strip/side-0N.bmp                                      agentdeck serve (kept warm)
                                    ^                                                                     |
                                    | writes                                                              v
 deck.yaml --------------->  icon-gen  <--------  ~/.agentdeck/state.json  <---------  agent hooks      focus a session, send
 (~/.agentdeck/deck.yaml)    (resvg)              selected session, per-     (agentdeck hook <event>)   keys, run, open app / URL
        ^                       |                 session status
        |                       +--> ~/.agentdeck/render/key-NN.png (144 px, shown in the Stream Deck app)
        |
 MCP server (stdio)  ---  agents call list_buttons, set_button, render_key_icon, preview_key, set_agent_state
```

- **packages/core**: `deck.yaml` schema and loading, `state.json`, key actions, hook handling,
  terminal, tmux and editor routing, session discovery, settings.
- **packages/icon-gen**: draws every key (PNG for the Stream Deck app, native 95 px BMP for
  DeckBridge), the animation frames, and the 95 x 285 px side strip, sliced into three zones.
  Files are only rewritten when their bytes change.
- **packages/cli**: the `agentdeck` command used by the plugin, the hooks and you.
- **packages/streamdeck-plugin**: the actions in the Stream Deck app, their settings panel,
  the press animation, and the animation player. It keeps one `agentdeck serve` running so a
  press doesn't wait for Node.js to start.
- **packages/mcp-server**: stdio MCP server that edits `deck.yaml` and re-renders.
- **packages/vscode-companion**: a small VS Code / Cursor extension so the deck can find and
  type into the editor's terminals and chats.

## Install

`install.sh` is idempotent: run it again after pulling, and once more after pairing. It:

1. checks macOS/arm64, Node.js, the Stream Deck version and tmux (optional);
2. runs `npm ci` (only when needed) and builds the CLI, plugin and MCP server;
3. runs `agentdeck init`: creates `~/.agentdeck`, copies `deck.yaml` only if you have none,
   installs the `~/.agentdeck/bin/agentdeck` command, and renders every key. For a new
   `deck.yaml` it picks the terminal for new sessions: Ghostty 1.4+, else iTerm2, else Terminal;
4. copies the Stream Deck plugin into the app's `Plugins` folder (`--dev`: symlinks it) and
   offers to quit and reopen the app, which loads plugins only at startup;
5. writes `~/.agentdeck/profiles/AgentWing-{MK2,NetworkDock}.streamDeckProfile` (the deck
   appears as model 20GBA9901 and, while pairing, 20GBL9901) and opens them so the app imports them;
6. copies the DeckBridge runtime to `~/.agentdeck/deckbridge` and installs the LaunchAgent
   `com.agentdeck.deckbridge` (RunAtLoad, KeepAlive, `DECKBRIDGE_NATIVE_KEY_DIR=~/.agentdeck/native`,
   log `~/.agentdeck/logs/deckbridge.log`), and once paired merges side keys 16-18 and privacy
   settings into DeckBridge's `settings.json`;
7. merges the hooks into `~/.claude/settings.json` (backup first, your hooks kept) and runs
   `claude mcp add --scope user agentdeck`;
8. if Codex is installed, adds `[mcp_servers.agentdeck]` and `notify = [agentdeck, "codex-notify"]`
   to `~/.codex/config.toml` (backup first; an existing `notify` is left alone);
9. installs the VS Code / Cursor companion extension if `code` or `cursor` is installed;
10. explains the macOS permissions and offers to open the Accessibility pane;
11. ends with `agentdeck doctor`, which checks all of the above (✓ / ✗ with a fix).

Options: `--dry-run`, `--yes`, `--dev`, `--deckbridge <path>` (a built DeckBridge checkout on
branch `akp153e-rev2-side-keys`, a runtime folder, or a compiled binary; default
`vendor/deckbridge`, refreshed with `scripts/vendor-deckbridge.sh ../DeckBridge`),
`--skip-build`, `--skip-launch` (files only: no launchctl, open, osascript or `claude`; forced on
when `$HOME` is not your real home, so `HOME=$(mktemp -d) ./install.sh --yes` is a safe test).

`./uninstall.sh` reverses every step (same `--dry-run`, `--yes`, `--skip-launch`; `--purge`
also deletes `~/.agentdeck`).

## Agent sessions

AgentWing finds agent CLIs that are already running (`claude`, `codex`, `gemini`, `aider`,
`opencode`, `goose`) in any terminal tab: no wrapper, no special launch, tmux optional. The
plugin checks the running processes every half second, so a session gets its key, or loses
it, within about a second. `agentdeck sessions` lists what it finds.

- **Binding.** Each crab key shows one live session, oldest first. A tmux session named after
  a key (`agent1`) always lands on that key. When a CLI exits, its key goes back to **+ NEW**.
- **Crab key.** Switches to that session's tab. On an empty key it starts a new session (in
  `terminal:`, as a new window or tab per `open_in:`) running the key's `cli` in its `cwd`;
  with `launch: tmux`, inside tmux.
- **Following.** Clicking into a session's tab yourself selects its crab too.
- **Command keys** go to the selected session, by where it runs:

| Host | Text and Enter | Other keys (Esc, Ctrl-C, ...) | Needs |
|---|---|---|---|
| tmux | `send-keys` to the pane | same | nothing |
| iTerm2 | `write text` to the session with that tty | same, as bytes | Automation |
| Terminal | `do script` in the tab with that tty | focus the tab, verify it is in front, then keystrokes | Automation; Accessibility for keys |
| Ghostty 1.4+ | `input text` to the terminal with that tty, then `send key "enter"` | `send key` to that terminal (no Meta/Alt chords) | Automation; `macos-applescript` on (default) |
| Ghostty 1.3 | focus only (the terminal in the session's directory, else the app) | focus only | Ghostty 1.4 for keys, or tmux |
| WezTerm | `wezterm cli send-text --no-paste` to the pane with that tty | same, as bytes | nothing (the `wezterm` command from WezTerm.app or Homebrew) |
| VS Code, Cursor (integrated terminal) | the companion's `terminal.sendText` to the terminal running the agent, then Enter | same, as bytes | the AgentWing companion extension |
| VS Code, Cursor (Claude Code chat panel) | none: it takes commands in the editor | none | shown when `editor_sessions: true` (default) |
| Claude desktop app | none | none | shown when `desktop_sessions: true` |
| kitty, Warp, Alacritty | focus only | focus only | run the agent in tmux for keys |

Terminal, iTerm2, Ghostty 1.4, tmux and VS Code have been tested live; WezTerm support is
written from its documentation and has not. A key is only sent once the exact terminal is
found by tty; otherwise the deck refuses rather than type into the wrong tab. kitty can only be
scripted with `allow_remote_control` and `listen_on` set, Warp has no scripting interface and
Alacritty can't send text to a window, so they get focus only.

**VS Code and Cursor.** A crab key raises the exact editor window (by reopening its folder or
`.code-workspace`, which focuses the window that has it), then shows the integrated terminal
running the agent, or the Claude Code chat tab. Text and keys need the AgentWing companion
extension (`packages/vscode-companion`; reload open windows once after installing). In each
window it publishes the window's folders and terminals to `~/.agentdeck/vscode/` (0700) and
answers on a socket there; it acts only on a terminal whose shell is an ancestor of the agent's
process, so it never types into the wrong terminal. A new chat in the Claude Code panel
appears on the deck once you've sent its first message (that is when the extension starts it).

**Hooks** find their session from the CLI process that ran them, so status works in any host.
Hooks can finish out of order; each carries the time it fired, and older ones are ignored.

## Command line

`~/.agentdeck/bin/agentdeck` (add `~/.agentdeck/bin` to your `PATH` if you like):

| Command | What it does |
| --- | --- |
| `agentdeck doctor` | Checks the whole setup and says how to fix what's wrong. |
| `agentdeck sessions` | Lists the agent sessions it can see. |
| `agentdeck get [--json]` | Shows the deck settings. `agentdeck get agent1` shows one crab's. |
| `agentdeck set <name> <value>` | Changes a setting, e.g. `set terminal ghostty`, `set open_in tab`, `set theme.idle coffee`, `set agent1.costume santa`, `set agent1.mascot crab-king`. `default` removes a crab's own value. |
| `agentdeck dance <seconds> [style]` | Makes every crab dance, or preview an animation: `dance 6 moonwalk`, `dance 6 idle:boba`, `dance 8 work:typing`. |
| `agentdeck render` | Redraws every key (after editing `deck.yaml` by hand). |
| `agentdeck press <slot>` | Presses a key from the command line. |

## deck.yaml reference

`agentdeck init` copies the repository's `deck.yaml` to `~/.agentdeck/deck.yaml`. Edit that
copy, then run `agentdeck render` (the settings panel, hooks and the MCP server re-render on
their own). Slots are numbered 1-15, left to right, top to bottom. Keys placed in the Stream
Deck app override the matching slots here for the page shown.

```yaml
version: 1
theme:
  background: "#050505"
  foreground: "#EDEDED"
  muted: "#6B6B73"
  font: avenir
  idle: shuffle          # what idle crabs do
  working: shuffle       # what busy crabs do: typing | thinking | reading | shuffle | none
  costume: none
terminal: ghostty        # where new sessions open: terminal | iterm | ghostty
open_in: window          # window | tab
launch: terminal         # terminal | tmux
agents:
  agent1: { label: "Agent 1", cli: claude, color: "#D97757", mascot: crab, badge: "1", cwd: "~" }
clis:
  claude: { command: claude, approve: [Enter], reject: [Escape], interrupt: [Escape] }
keys:
  1: { type: agent, agent: agent1 }
  6: { type: preset, preset: approve, label: Approve }
  8: { type: send, text: /compact }
  9: { type: send, text: "!git status", label: git status }
  12: { type: run, command: "npm run dev", label: dev server }
  14: { type: open_app, app: Claude }
```

### Key types

| `type` | Fields | What a press does |
| --- | --- | --- |
| `agent` | `agent` (an id from `agents`) | Selects the session and switches to it (or starts one). The key shows its live status. |
| `preset` | `preset`: `approve` \| `reject` \| `interrupt` | Sends that CLI's keystrokes from `clis` to the selected session. Approve and reject only fire while it waits for approval; interrupt only while it's working. |
| `send` | exactly one of `text` (one line, max 200 chars) or `keys` (1-8 key names); optional `enter: false`, `confirm: true` | Types the text and presses Enter, or sends the keys, to the selected session. With `confirm`, the first press arms the key and a second press within 2.5 s sends. |
| `run` | `command` (one line); optional `cwd`, `confirm` | Opens a new terminal window or tab (per `terminal` and `open_in`) in `cwd` (default: the selected session's folder, else home) and runs the command there, where you can see it. |
| `open_app` | `app` (application name); optional `url` | Launches or focuses a macOS app, or opens `url` if it isn't installed. |
| `open_url` | `url` (http or https only) | Opens the URL. |
| `shortcut` | `shortcut` (name) | Runs a macOS Shortcuts shortcut. |
| `empty` | none | Nothing. Slots missing from `keys` are empty. |

Every key also accepts `label` (max 16 chars), `icon` (see below) and `style`
(`color` | `monochrome`).

Allowed key names for `keys`, `approve`, `reject` and `interrupt`: `Enter`, `Escape`, `Tab`,
`BTab`, `BSpace`, `Space`, arrow keys, `Home`, `End`, `PageUp`, `PageDown`, `C-x` / `M-x`
chords, or a single printable character.

### Other sections

| Section | Fields |
| --- | --- |
| `theme` | `background`, `foreground`, `muted`: `#rrggbb` colours. `font`, `command_font`: `helvetica`, `avenir`, `avenir-condensed`, `sf-compact`, `menlo`, `georgia`, `charter`, `rockwell`, `clarendon`, `typewriter`. `app_style`: `classic`, `big`, `icon`, `logo`. `idle`: `shuffle`, `none`, `blink`, `look`, `yawn`, `tap`, `doze`, `wave`, `coffee`, `boba`. `working`: `shuffle`, `none`, `typing`, `thinking`, `reading`. `dance`, `done_dance`: `noodle`, `swivel`, `classic`, `moonwalk`, `robot`, `disco`, `sprinkler`, `victory`, `random`. `dance_bpm`: 60-200. `costume`: `none`, `santa`, `chef`, `sunglasses`, `party`, `headphones`, `halo`, `crown`. |
| `terminal` | where new sessions open: `terminal`, `iterm` or `ghostty` |
| `open_in` | `window` or `tab` (Terminal needs Accessibility for tabs) |
| `launch` | `terminal` or `tmux` |
| `desktop_sessions`, `editor_sessions` | also show Claude desktop app chats / VS Code and Cursor chat panels (default: `false` / `true`) |
| `context_window` | context size for the strip's ring (default 200k, 1M once a session passes it) |
| `agents.<id>` | `label` (max 16), `cli` (a key of `clis`), `color`, `mascot` (a crab: `crab`, `crab-alt`, `crab-stalk`, `crab-fists`, `crab-round`, `crab-hermit`, `crab-fiddler`, `crab-baby`, `crab-king`, `crab-sleepy`; or `codex`, `gemini`, `robot`), `costume`, `badge` (max 2 chars), `cwd` |
| `clis.<name>` | `command` (bare command name), `approve`, `reject`, `interrupt` (key-name lists) |

Agent ids are lowercase (`agent1`, `review-bot`). The file is validated on every load; an
invalid file is reported with the path of each problem.

## Customizing icons

The `icon` field takes one of:

| Value | Source |
| --- | --- |
| `app:<App Name>` | The installed app's own icon, extracted once and cached in `~/.agentdeck/cache/apps`. `open_app` keys use this by default. |
| `si:<slug>` | A [Simple Icons](https://simpleicons.org) mark, e.g. `si:github`. |
| `file:<path>` | Any PNG or SVG; `~` is expanded. |

Local overrides, checked first (PNG or SVG):

- `~/.agentdeck/custom-icons/key-NN.png` replaces the whole image of slot NN.
- `~/.agentdeck/custom-icons/<name>.png` or `~/.agentdeck/brands/<name>.png` replaces a named
  asset: `app-<App Name>` for an app icon, a Simple Icons slug, or a mascot name such as
  `crab` or `codex`.

`~/.agentdeck/brands` is for brand art you have the right to use. It stays on your machine:
the repository ships only original pixel mascots and never contains brand art (`brands/` is in
`.gitignore`).

## Permissions

macOS asks for these once each. If a key does nothing, check System Settings > Privacy &
Security first.

| Permission | For | Why |
| --- | --- | --- |
| Input Monitoring | DeckBridge | Read the USB deck (HID). Asked again whenever the binary changes. |
| Local Network | DeckBridge, Stream Deck | The app pairs with DeckBridge as a network dock. |
| Automation | Stream Deck -> Terminal / iTerm / Ghostty / System Events | Switch to a session's tab and send it keystrokes. |
| Accessibility | Stream Deck -> System Events | Type keys into Apple Terminal, and open new Terminal tabs. |

## Troubleshooting

**The deck never pairs.** Stream Deck 7.6.1 and newer refuse a network dock on the same
computer. Install 7.6.0 over it and turn off automatic updates in Stream Deck > Preferences >
General. DeckBridge's "Fix pairing" wizard and its `docs/elgato-same-computer.md` cover this
and the relay alternative. The app only looks for network docks at startup: after pairing,
restart it (DeckBridge does this itself for a deck it has paired before).

**"No device found" / the deck stays dark.** Grant DeckBridge Input Monitoring, then
`launchctl kickstart -k gui/$UID/com.agentdeck.deckbridge`. Check
`~/.agentdeck/logs/deckbridge.log`. Only one DeckBridge may run: quit any copy started
by hand.

**The deck froze or went blank.** DeckBridge reconnects on its own: within seconds if the app
dropped it, re-announcing itself after 8 s, and restarting the Stream Deck app after 45 s as
a last resort. Look for `[recovery]` lines in the DeckBridge log. If it still doesn't come back,
`launchctl kickstart -k gui/$UID/com.agentdeck.deckbridge`.

**Keys show the Stream Deck app's images instead of crabs.** DeckBridge isn't reading
AgentWing's images: it must run with `DECKBRIDGE_NATIVE_KEY_DIR=~/.agentdeck/native` (the
LaunchAgent sets it). A copy started by hand without it shows only the app's images.

**"Operation not permitted".** A TCC denial. Find the process in the message, then grant the
matching permission from the table above (Automation and Accessibility are per app pair). If
the checkout lives in `~/Downloads`, `~/Documents` or `~/Desktop`, macOS also asks before the
Stream Deck app may read it; moving the checkout elsewhere avoids that. A binary that was
downloaded rather than built may also be quarantined: `install.sh` removes the quarantine
flag from its DeckBridge copy.

**The AgentWing actions are missing in the Stream Deck app.** The app only loads new plugins
at startup: quit it completely and reopen it. With `--dev`, check that
`~/Library/Application Support/com.elgato.StreamDeck/Plugins/com.agentdeck.sdPlugin` links to
the checkout. Import the profile after the plugin is installed, or its keys show as missing
actions.

**Keys show placeholder numbers.** Images are not rendered yet: run
`~/.agentdeck/bin/agentdeck render`, then `agentdeck doctor`.

**Side strip is blank.** In DeckBridge's web UI, side keys 16-18 should use the "image"
widget with `~/.agentdeck/strip/side-01.bmp` to `side-03.bmp`. `install.sh` sets this once
the deck has been paired (run it again after first pairing).

**Presses feel slow.** On a heavily loaded Mac everything is slower; Activity Monitor's CPU
tab shows what's busy. The first press after a long pause can also be slower while macOS wakes
the apps involved.

## Privacy

AgentWing itself sends nothing anywhere: no analytics, no update checks, no network calls.
Rendering, hooks and the MCP server are local. Commands only run where you can see them: a
Run Command key opens a visible terminal, and Send Command types into a session you chose.

DeckBridge has a daily usage ping and an update check. The installer turns both off: the
LaunchAgent sets `DO_NOT_TRACK=1` and passes `--no-daily-ping`, and DeckBridge's
`settings.json` gets `"a7s": false` and `"updateCheck": false`.

## Credits

- [DeckBridge](https://github.com/lukasMega/DeckBridge) by lukasMega (MIT): the USB-to-Elgato
  bridge this project depends on. AgentWing bundles a fork with AKP153E rev. 2 additions. Its
  runtime includes [txiki.js](https://github.com/saghul/txiki.js) (MIT) and
  [HIDAPI](https://github.com/libusb/hidapi) (used under its BSD-style license).
- [Simple Icons](https://simpleicons.org) (CC0) for marks used on app and website keys, rendered
  with [resvg](https://github.com/RazrFalcon/resvg).
- Elgato Stream Deck SDK (`@elgato/streamdeck`, `@elgato/cli`).

AgentWing is not affiliated with Elgato, AJAZZ, Anthropic, OpenAI or Google. Product names
are used only to say what AgentWing works with.

## License

MIT
