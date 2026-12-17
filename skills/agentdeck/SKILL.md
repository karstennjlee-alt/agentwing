---
name: agentdeck
description: Inspect, customize or reprogram the user's AgentWing (the 15-key macro deck that controls their AI coding agents). Use when the user wants to see what a key does, change a key's action, label or icon, give a key custom art, or fix an agent's status light.
---

# AgentWing

AgentWing is a 15-key deck. `~/.agentdeck/deck.yaml` defines every key; images are rendered from it plus `~/.agentdeck/state.json` (active agent, per-agent state). Change keys through the `agentdeck` MCP tools, not by hand-editing files.

## Layout

Slots 1–15, row-major, 5 per row:

```
 1  2  3  4  5
 6  7  8  9 10
11 12 13 14 15
```

Slot 1 is top-left, 15 bottom-right. The default deck puts agents on 1–3, Approve on 4, Esc (interrupt) on 5.

## Workflow

1. Call `list_buttons` first, every time. Never assume the current layout or agent ids.
2. Make the change with `set_button` or `render_key_icon`.
3. Look at the preview image returned (or call `preview_key`). If the label is cut off or the icon is missing, fix it.
4. Tell the user which slot changed and what it does now.

Change only the slots the user asked about. Before overwriting a non-empty key the user did not mention, confirm with them.

## Tools

| Tool | Use it to | Args |
|---|---|---|
| `list_buttons` | read all 15 slots, agents, active agent and states | — |
| `set_button` | set or clear one key's action, label, icon or style | `slot` 1–15, `key` object |
| `render_key_icon` | replace a key's whole face with custom SVG art, or remove it | `slot`, `svg` or `clear: true` |
| `preview_key` | see a key as a 144×144 PNG | `slot` |
| `set_agent_state` | fix a stuck status light or test the display | `agent` id, `state`: offline, idle, thinking, needs_approval, done |

`set_button` validates the whole deck before writing. If it fails, nothing is saved: read the error, fix the key, and retry. It keeps the file's comments and formatting.

## Key types (the only ones that exist)

Pass these as `key` to `set_button`. The deck.yaml line looks like the example.

```yaml
1:  { type: agent, agent: agent1 }                      # select agent + focus/open its session
4:  { type: preset, preset: approve, label: Approve }   # approve | reject | interrupt, sent to the active agent
10: { type: send, text: /compact, label: compact }      # type one line of text, then Enter
11: { type: send, keys: [C-c], label: Ctrl+C }          # tmux key names: Enter Escape Tab Up C-x M-x, a single char …
6:  { type: open_app, app: Google Chrome, label: Chrome }
14: { type: open_url, url: "https://github.com", label: GitHub, icon: "si:github" }  # http(s) only
13: { type: run, command: npm test, confirm: true }      # opens a new terminal window and runs it; needs two presses
12: { type: shortcut, shortcut: Focus Mode }            # a macOS Shortcuts shortcut by name
9:  { type: empty }                                     # blank key
```

- `send` needs exactly one of `text` (single line, ≤200 chars) or `keys` (1–8 tmux key names).
- `agent` must name an agent already in deck.yaml.
- Optional on every key: `label` (≤16 chars; aim for ≤8 so it fits), `icon`, `style: color | monochrome`.

## Icons

- `icon: "app:<App Name>"`: the app's own icon, e.g. `app:Safari`. `open_app` keys use the app's icon by default.
- `icon: "si:<slug>"`: a Simple Icons brand mark, e.g. `si:github`, `si:figma`. Add `style: color` for the brand color.
- `icon: "file:<path>"`: a local PNG or SVG.
- Custom art: call `render_key_icon` with an SVG (use `viewBox="0 0 144 144"`, keep it simple and high-contrast). It replaces the whole key face, caption included, so draw any text yourself. The key's action is unchanged. Remove it with `clear: true`.
- Real brand art (Claude, OpenAI, …) is local only: the user drops `<name>.png|svg` into `~/.agentdeck/brands`. Never fetch or embed trademarked logos yourself.

SVG rules for `render_key_icon`: no `<script>`, `<foreignObject>` or `on*=` attributes, no external links. Every `href` must be `#fragment` or `data:image/png|jpeg;base64,…`. Max 200 KB. Anything else is rejected.

## Safety

- `run` keys, and `send` keys whose text starts with `!`, run a shell command. `set_button` always saves them with `confirm: true`, so they need two presses: tell the user. Only make one when the user asked for that command.
- `preset: approve`/`reject` fire only while the active agent is waiting for approval, so a stray press never submits half-typed text. Don't promise that Approve does anything at other times.
- Don't change `agents`, `clis`, `theme` or `terminal` through these tools. If the user wants that, show them the deck.yaml edit and let them make it.

## Setup

If the `agentdeck` tools are missing, tell the user to register the server (do not run it for them):

```
claude mcp add agentdeck -- node ~/agentwing/packages/mcp-server/dist/agentdeck-mcp.mjs
```

Build it first with `npm run build -w packages/mcp-server`. If a tool says `No deck config`, the user needs to run `agentdeck init`.
