# AgentDeck

AgentDeck turns a 15-key LCD macro pad into a control surface for AI coding agents. Each
agent (Claude Code, Codex, Gemini and other terminal CLIs) gets a key that shows its live
state: idle, thinking, waiting for approval, done. One press focuses that agent's terminal;
other keys approve, reject or interrupt the active agent, type slash commands, or open apps
and URLs. The whole layout lives in one YAML file, every key image is rendered locally from
it, and agents themselves can rearrange the deck through an MCP server.

- Live agent status on the keys and on the side display strip, driven by agent hooks
- Approve / reject / interrupt keys that only fire while an agent is actually asking
- One declarative `deck.yaml`: agents, per-CLI keystrokes, 15 keys, theme
- Locally rendered icons: macOS app icons, Simple Icons, or your own PNG/SVG art
- No shell actions in the config: every key is one of a fixed set of typed actions
- MCP server so an agent can list, change and preview keys itself
- No telemetry

## Hardware

| | |
| --- | --- |
| Deck | AJAZZ AKP153E, revision 2 (USB `0x0300:0x3010`) |
| Keys | 15 LCD keys, 5 x 3, 95 x 95 px each |
| Side strip | 3 display-only zones on the right (slots 16-18), 95 x 95 px each |
| Host | macOS on Apple silicon |
| Software | Elgato Stream Deck 7.6.0, DeckBridge (patched fork), Node.js 20+ |

The deck is not an Elgato product. [DeckBridge](https://github.com/lukasMega/DeckBridge)
drives it over USB and presents it to the Elgato Stream Deck app as a Stream Deck MK.2
network dock, so the standard Stream Deck plugin SDK works unchanged. AgentDeck uses a local
DeckBridge fork that adds the AKP153E rev. 2 side strip, an "image file" side-key widget,
and `DECKBRIDGE_NATIVE_KEY_DIR`, which shows pre-rendered key images at the panel's native
95 px instead of scaling the app's 144 px images down.

## Architecture

```
                    USB HID                    network dock (CORA)              plugin SDK (WebSocket)
 AKP153E deck  <------------>  DeckBridge  <-------------------------->  Elgato   <------------------>  AgentDeck plugin
 15 keys + strip               (LaunchAgent)   emulates Stream Deck MK.2  Stream Deck                    com.agentdeck.slot
      ^                             |                                     app 7.6.0                       on every key
      |                             | reads                                                                    |
      |                             v                                                                          | key press
      +---- 95 px key BMPs   ~/.agentdeck/native/key-NN.bmp                                                    v
      +---- strip images     ~/.agentdeck/strip/side-0N.bmp                                         agentdeck press <slot>
                                    ^                                                                          |
                                    | writes                                                                   v
 deck.yaml --------------->  icon-gen  <--------  ~/.agentdeck/state.json  <---------  agent hooks      deck.yaml action:
 (~/.agentdeck/deck.yaml)    (resvg)              active agent, per-agent    (agentdeck hook <event>)   focus agent, send keys,
        ^                       |                 state                                                 open app / URL, ...
        |                       +--> ~/.agentdeck/render/key-NN.png (144 px, shown by the plugin)
        |
 MCP server (stdio)  ---  agents call list_buttons, set_button, render_key_icon, preview_key, set_agent_state
```

- **packages/core**: `deck.yaml` schema and loading, `state.json`, key actions, hook handling,
  terminal and tmux routing, session discovery.
- **packages/icon-gen**: renders every key (PNG for the plugin, native 95 px BMP for
  DeckBridge) and the 95 x 285 px side strip, sliced into three zones. Files are only
  rewritten when their bytes change.
- **packages/cli**: the `agentdeck` command used by the plugin, the hooks and you.
- **packages/streamdeck-plugin**: one generic action, *AgentDeck Slot*. It works out its
  slot (1-15) from its key position, shows that slot's image, and calls `agentdeck press`.
- **packages/mcp-server**: stdio MCP server that edits `deck.yaml` and re-renders.

## Install

Needs an Apple silicon Mac, Node.js 20+ (`brew install node`, or the installer from
nodejs.org) and Elgato Stream Deck **7.6.0** with automatic updates off.

```sh
cd ~/agentdeck          # keep the checkout here: the agentdeck command runs from it
./install.sh --dry-run  # print every step, change nothing
./install.sh            # asks before anything that touches a running app
```

`install.sh` is idempotent (run it again after pulling, and once more after pairing). It:

1. checks macOS/arm64, Node.js, the Stream Deck version and tmux (optional);
2. runs `npm ci` (only when needed) and builds the CLI, plugin and MCP server;
3. runs `agentdeck init`: `~/.agentdeck` (copies `deck.yaml` only if you have none), the
   `~/.agentdeck/bin/agentdeck` command, and renders every key;
4. copies the Stream Deck plugin into the app's `Plugins` folder (`--dev`: symlinks it) and
   offers to quit and reopen the app, which loads plugins only at startup;
5. writes `~/.agentdeck/profiles/AgentDeck-{MK2,NetworkDock}.streamDeckProfile` (the deck
   appears as model 20GBA9901 and, while pairing, 20GBL9901) and opens them so the app imports them;
6. copies the DeckBridge runtime to `~/.agentdeck/deckbridge` and installs the LaunchAgent
   `com.agentdeck.deckbridge` (RunAtLoad, KeepAlive, `DECKBRIDGE_NATIVE_KEY_DIR=~/.agentdeck/native`,
   log `~/.agentdeck/logs/deckbridge.log`), and once paired merges side keys 16-18 and privacy
   settings into DeckBridge's `settings.json`;
7. merges the hooks into `~/.claude/settings.json` (backup first, your hooks kept) and runs
   `claude mcp add --scope user agentdeck`;
8. if Codex is installed, adds `[mcp_servers.agentdeck]` and `notify = [agentdeck, "codex-notify"]`
   to `~/.codex/config.toml` (backup first; an existing `notify` is left alone);
9. explains the macOS permissions and offers to open the Accessibility pane;
10. ends with `agentdeck doctor`, which checks all of the above (✓ / ✗ with a fix).

Options: `--dry-run`, `--yes`, `--dev`, `--deckbridge <path>` (a built DeckBridge checkout on
branch `akp153e-rev2-side-keys`, a runtime folder, or a compiled binary; default
`vendor/deckbridge`, refreshed with `scripts/vendor-deckbridge.sh ../DeckBridge`),
`--skip-build`, `--skip-launch` (files only: no launchctl, open, osascript or `claude`; forced on
when `$HOME` is not your real home, so `HOME=$(mktemp -d) ./install.sh --yes` is a safe test).

Then pair the deck in DeckBridge's web UI (<http://localhost:3000>) and run
`~/.agentdeck/bin/agentdeck doctor`. `./uninstall.sh` reverses every step (same `--dry-run`,
`--yes`, `--skip-launch`; `--purge` also deletes `~/.agentdeck`).

## Agent sessions

AgentDeck finds agent CLIs that are already running (`claude`, `codex`, `gemini`, `aider`,
`opencode`, `goose`) in any terminal tab: no wrapper, no special launch, tmux optional.
`agentdeck sessions` lists what it finds; the plugin runs `agentdeck sync` every 3 s.

- **Binding.** Each agent key shows one live session, oldest first. A tmux session named after
  a key (`agent1`) always lands on that key. When a CLI exits, its key goes offline.
- **Agent key.** Focuses that session's tab. On an empty key it opens a new tab (in
  `terminal:`) running the key's `cli` in its `cwd`; with `launch: tmux`, inside tmux.
- **Command keys** go to the last selected agent, by where it runs:

| Host | Text and Enter | Other keys (Esc, Ctrl-C, ...) | Needs |
|---|---|---|---|
| tmux | `send-keys` to the pane | same | nothing |
| iTerm2 | `write text` to the session with that tty | same, as bytes | Automation |
| Terminal | `do script` in the tab with that tty | focus the tab, verify it is in front, then keystrokes | Automation; Accessibility for keys |
| Ghostty 1.4+ | `input text` to the terminal with that tty, then `send key "enter"` | `send key` to that terminal (no Meta/Alt chords) | Automation; `macos-applescript` on (default) |
| Ghostty 1.3 | focus only (the terminal in the session's directory, else the app) | focus only | Ghostty 1.4 for keys, or tmux |
| WezTerm | `wezterm cli send-text --no-paste` to the pane with that tty | same, as bytes | nothing (the `wezterm` command from WezTerm.app or Homebrew) |
| VS Code, Cursor (integrated terminal) | the companion's `terminal.sendText` to the terminal running the agent, then Enter | same, as bytes | the AgentDeck companion extension (`install.sh` installs it) |
| VS Code, Cursor (Claude Code chat panel) | none: it takes commands in the editor | none | shown when `editor_sessions: true` (default) |
| kitty, Warp, Alacritty | focus only | focus only | run the agent in tmux for keys |

Ghostty and WezTerm support is written from their documentation and source and has not yet
been tried against a live Ghostty or WezTerm. A key is only sent once the exact terminal is
found by tty; otherwise the deck refuses rather than type into the wrong tab. kitty can only be
scripted with `allow_remote_control` and `listen_on` set, Warp has no scripting interface and
Alacritty can't send text to a window, so they get focus only.

**VS Code and Cursor.** An agent key raises the exact editor window (by reopening its folder or
`.code-workspace`, which focuses the window that has it, never a sub-folder that would open a new
one), then shows the integrated terminal running the agent. Text and keys need the AgentDeck
companion extension (`packages/vscode-companion`, installed by `install.sh` with
`code --install-extension` / `cursor --install-extension`; reload open windows once). In each
window it publishes the window's folders and terminals to `~/.agentdeck/vscode/` (0700) and
answers on a socket there; it acts only on a terminal whose shell is an ancestor of the agent's
process, so it never types into the wrong terminal. Without it, the deck focuses the window and
refuses keys. Chats in the Claude Code extension's own panel show on the agent keys too
(`editor_sessions: false` hides them); pressing the key reveals the chat's tab, but nothing outside
the editor can type into them. With an editor in front, the deck follows its focused window's
active terminal.

- **Hooks** find their agent from the CLI process that ran them, so status works in any host.

## deck.yaml reference

`agentdeck init` copies the repository's `deck.yaml` to `~/.agentdeck/deck.yaml`. Edit that
copy, then run `agentdeck render` (hooks and the MCP server re-render on their own). Slots are
numbered 1-15, left to right, top to bottom.

```yaml
version: 1
theme: { background: "#050505", foreground: "#EDEDED", muted: "#6B6B73" }
terminal: terminal            # where new sessions open: terminal | iterm | ghostty
launch: terminal              # terminal | tmux
agents:
  agent1: { label: "Agent 1", cli: claude, color: "#D97757", mascot: crab, badge: "1", cwd: "~" }
clis:
  claude: { command: claude, approve: [Enter], reject: [Escape], interrupt: [Escape] }
keys:
  1: { type: agent, agent: agent1 }
  4: { type: preset, preset: approve, label: Approve }
  10: { type: send, text: /compact }
  14: { type: open_url, url: "https://github.com", icon: "si:github" }
```

### Key types

| `type` | Fields | What a press does |
| --- | --- | --- |
| `agent` | `agent` (an id from `agents`) | Makes the agent active and focuses (or opens) its session. The key shows its live state. |
| `preset` | `preset`: `approve` \| `reject` \| `interrupt` | Sends that CLI's keystrokes from `clis` to the active agent. Approve and reject only fire while the agent waits for approval. |
| `send` | exactly one of `text` (one line, max 200 chars) or `keys` (1-8 key names) | Types the text and presses Enter, or sends the keys, to the active agent. |
| `open_app` | `app` (application name) | Launches or focuses a macOS app. |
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
| `theme` | `background`, `foreground`, `muted`: `#rrggbb` colours |
| `terminal` | where new sessions open: `terminal`, `iterm` or `ghostty` |
| `agents.<id>` | `label` (max 16), `cli` (a key of `clis`), `color`, `mascot` (a crab: `crab`, `crab-alt`, `crab-stalk`, `crab-fists`, `crab-round`, `crab-hermit`, `crab-fiddler`, `crab-baby`, `crab-king`, `crab-sleepy`; or `codex`, `gemini`, `robot`), `badge` (max 2 chars), `cwd` |
| `clis.<name>` | `command` (bare command name), `approve`, `reject`, `interrupt` (key-name lists) |

Agent ids are lowercase (`agent1`, `review-bot`). The file is validated on every load; an
invalid file is reported with the path of each problem.

## Customizing icons

The `icon` field takes one of:

| Value | Source |
| --- | --- |
| `app:<App Name>` | The installed app's own icon, extracted once and cached in `~/.agentdeck/cache/apps`. `open_app` keys use this by default. |
| `si:<slug>` | A [Simple Icons](https://simpleicons.org) brand mark, e.g. `si:github`. |
| `file:<path>` | Any PNG or SVG; `~` is expanded. |

Local overrides, checked first (PNG or SVG):

- `~/.agentdeck/custom-icons/key-NN.png` replaces the whole image of slot NN.
- `~/.agentdeck/custom-icons/<name>.png` or `~/.agentdeck/brands/<name>.png` replaces a named
  asset: `app-<App Name>` for an app icon, a Simple Icons slug, or a mascot name such as
  `crab` or `codex`.

`~/.agentdeck/brands` is for real brand art (Claude, OpenAI, Gemini, app logos). It stays on
your machine: the repository ships only generic pixel mascots and never contains brand art
(`brands/` is in `.gitignore`).

## Permissions

macOS asks for these once each. If a key does nothing, check System Settings > Privacy &
Security first.

| Permission | For | Why |
| --- | --- | --- |
| Input Monitoring | DeckBridge | Read the USB deck (HID). Asked again whenever the binary changes. |
| Local Network | DeckBridge, Stream Deck | The app pairs with DeckBridge as a network dock. |
| Automation | Stream Deck -> Terminal / iTerm | Focus an agent's window and send keystrokes. |
| Accessibility | Stream Deck -> System Events | Type keys into Apple Terminal. |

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

**"Operation not permitted".** A TCC denial. Find the process in the message, then grant the
matching permission from the table above (Automation and Accessibility are per app pair). If
the checkout lives in `~/Downloads`, `~/Documents` or `~/Desktop`, macOS also asks before the
Stream Deck app may read it; moving the checkout elsewhere avoids that. A binary that was
downloaded rather than built may also be quarantined: `install.sh` removes the quarantine
flag from its DeckBridge copy.

**The AgentDeck action is missing in the Stream Deck app.** The app only loads new plugins at
startup: quit it completely and reopen it. With `--dev`, check that
`~/Library/Application Support/com.elgato.StreamDeck/Plugins/com.agentdeck.sdPlugin` links to
the checkout. Import the profile after the plugin is installed, or its keys show as missing
actions.

**Keys show placeholder numbers.** Images are not rendered yet: run
`~/.agentdeck/bin/agentdeck render`, then `agentdeck doctor`.

**Side strip is blank.** In DeckBridge's web UI, side keys 16-18 should use the "image"
widget with `~/.agentdeck/strip/side-01.bmp` to `side-03.bmp`. `install.sh` sets this once
the deck has been paired (run it again after first pairing).

## Privacy

AgentDeck itself sends nothing anywhere: no analytics, no update checks, no network calls.
Rendering, hooks and the MCP server are local.

DeckBridge has a daily usage ping and an update check. The installer turns both off: the
LaunchAgent sets `DO_NOT_TRACK=1` and passes `--no-daily-ping`, and DeckBridge's
`settings.json` gets `"a7s": false` and `"updateCheck": false`.

## Credits

- [DeckBridge](https://github.com/lukasMega/DeckBridge) by lukasMega (MIT): the USB-to-Elgato
  bridge this project depends on. AgentDeck uses a local fork with AKP153E rev. 2 additions.
- [Simple Icons](https://simpleicons.org) (CC0) for brand marks, rendered with
  [resvg](https://github.com/RazrFalcon/resvg).
- Elgato Stream Deck SDK (`@elgato/streamdeck`, `@elgato/cli`).

AgentDeck is not affiliated with Elgato, AJAZZ, Anthropic, OpenAI or Google.

## License

MIT
