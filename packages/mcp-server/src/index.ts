// AgentWing MCP server (stdio): lets an agent inspect and reprogram the 15 deck keys.
// Every key action is one of core's structured types (keySchema). Keys that run a shell
// command (run, and send text starting with "!") always get confirm: true here, so a key an
// agent made never runs a command on a single press.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { Resvg } from '@resvg/resvg-js';
import { z } from 'zod';
import {
  AGENT_STATES,
  keyAt,
  keySchema,
  loadDeck,
  pad2,
  parseDeck,
  paths,
  readState,
  setAgentState,
  writeAtomic,
  type KeyConfig,
  setKeyInYaml,
} from '@agentdeck/core';
import { keySvg, renderAll } from '@agentdeck/icon-gen';
import { svgProblems } from './svg';


const FONT_FILES = ['/System/Library/Fonts/HelveticaNeue.ttc', '/System/Library/Fonts/Menlo.ttc'].filter((f) => existsSync(f));
const slotArg = z.number().int().min(1).max(15).describe('Key slot 1–15, row-major: 1 = top-left, 5 = top-right, 15 = bottom-right');
const KEY_TYPES = 'agent, preset (approve|reject|interrupt), send (text or tmux keys), run (a command in a new, visible terminal window), open_app, open_url (http/https), shortcut (macOS Shortcuts), empty';

const text = (t: string): CallToolResult['content'][number] => ({ type: 'text', text: t });
const fail = (t: string): CallToolResult => ({ isError: true, content: [text(t)] });
const customIconFile = (slot: number, ext = 'svg'): string => join(paths.customIcons, `key-${pad2(slot)}.${ext}`);

function describeKey(k: KeyConfig): string {
  const extra = Object.entries(k)
    .filter(([name]) => name !== 'type')
    .map(([name, v]) => `${name}=${JSON.stringify(v)}`)
    .join(' ');
  return extra ? `${k.type} ${extra}` : k.type;
}

function deckMissing(): CallToolResult | null {
  return existsSync(paths.deck) ? null : fail(`No deck config at ${paths.deck}. Run \`agentdeck init\` first.`);
}

/** The key as a 144×144 PNG image block. */
function previewBlock(slot: number): CallToolResult['content'][number] {
  const svg = keySvg(loadDeck(), readState(), slot);
  const png = new Resvg(svg, { font: { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: 'Helvetica Neue' } })
    .render()
    .asPng();
  return { type: 'image', data: Buffer.from(png).toString('base64'), mimeType: 'image/png' };
}

/** Re-render all key images; returns a warning line on failure instead of throwing. */
function rerender(): string | null {
  try {
    renderAll(loadDeck(), readState());
    return null;
  } catch (e) {
    return `Warning: saved, but re-rendering failed: ${(e as Error).message}`;
  }
}

const server = new McpServer({ name: 'agentdeck', version: '0.1.0' });

server.registerTool(
  'list_buttons',
  {
    title: 'List AgentWing buttons',
    description:
      'List all 15 AgentWing key slots (1 = top-left, row-major, 5 per row) with their config from deck.yaml, ' +
      'the configured agents, and the live state (active agent, per-agent state). Call this before changing anything.',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  },
  async () => {
    const missing = deckMissing();
    if (missing) return missing;
    let deck;
    try {
      deck = loadDeck();
    } catch (e) {
      return fail((e as Error).message);
    }
    const state = readState();
    const slots = Array.from({ length: 15 }, (_, i) => {
      const slot = i + 1;
      const custom = existsSync(customIconFile(slot)) || existsSync(customIconFile(slot, 'png'));
      return { slot, row: Math.floor(i / 5) + 1, col: (i % 5) + 1, key: keyAt(deck, slot), customIcon: custom };
    });
    const agents = Object.fromEntries(
      Object.entries(deck.agents).map(([id, a]) => [id, { ...a, state: state.agents[id]?.state ?? 'offline' }]),
    );
    const lines = [
      `Deck: ${paths.deck}`,
      '',
      'Keys (row-major, 5 per row; 1 = top-left):',
      ...slots.map((s) => `  ${String(s.slot).padStart(2)} [r${s.row}c${s.col}] ${describeKey(s.key)}${s.customIcon ? '  (custom icon)' : ''}`),
      '',
      'Agents:',
      ...Object.entries(agents).map(([id, a]) => `  ${id}: "${a.label}" cli=${a.cli} state=${a.state}${state.active === id ? ' (active)' : ''}`),
      '',
      `Active agent: ${state.active ?? 'none'}`,
    ];
    return {
      content: [text(lines.join('\n'))],
      structuredContent: { deckPath: paths.deck, slots, agents, state: { active: state.active, agents: state.agents } },
    };
  },
);

server.registerTool(
  'set_button',
  {
    title: 'Set an AgentWing button',
    description:
      `Reprogram one key in ~/.agentdeck/deck.yaml (comments and formatting are preserved), re-render, and return a preview. ` +
      `Allowed key types are ONLY: ${KEY_TYPES}. ` +
      'Keys that run a shell command (run, or send text starting with "!") are always saved with confirm: true, so they need two presses; tell the user. ' +
      'Optional on any key: label (≤16 chars), icon ("app:<App Name>", "si:<simple-icons slug>", "file:<path>"), style (color|monochrome). ' +
      'Use {"type":"empty"} to clear a key. The whole deck is validated before anything is written.',
    inputSchema: {
      slot: slotArg,
      key: keySchema.describe('The key config, e.g. {"type":"open_app","app":"Safari"} or {"type":"send","text":"/review","label":"review"}'),
    },
  },
  async ({ slot, key: asked }) => {
    const missing = deckMissing();
    if (missing) return missing;
    const runsCommand = asked.type === 'run' || (asked.type === 'send' && !!asked.text?.trimStart().startsWith('!'));
    const key = runsCommand ? { ...asked, confirm: true } : asked;
    const source = readFileSync(paths.deck, 'utf8');
    let next: string;
    try {
      next = setKeyInYaml(source, slot, key);
    } catch (e) {
      return fail((e as Error).message);
    }
    try {
      parseDeck(next);
    } catch (e) {
      return fail(`Not saved — the resulting deck would be invalid:\n${(e as Error).message}`);
    }
    writeAtomic(paths.deck, next);
    const warning = rerender();
    const overridden = existsSync(customIconFile(slot)) || existsSync(customIconFile(slot, 'png'));
    return {
      content: [
        text(
          `Slot ${slot} is now: ${describeKey(key as KeyConfig)}` +
            (runsCommand ? '\nIt runs a command, so it needs two presses.' : '') +
            (overridden ? `\nNote: a custom icon in ${paths.customIcons} still overrides this key's image; clear it with render_key_icon {clear:true}.` : '') +
            (warning ? `\n${warning}` : ''),
        ),
        previewBlock(slot),
      ],
    };
  },
);

server.registerTool(
  'render_key_icon',
  {
    title: 'Set a custom key image',
    description:
      'Give a key a custom image from an SVG (144×144 viewBox recommended; it replaces the whole key face, caption included), ' +
      'or pass clear:true to remove it. Only changes the picture — the key action stays as configured in deck.yaml. ' +
      'The SVG is sanitized strictly: no <script>, <foreignObject>, on* handlers, external links; href only #fragment or ' +
      'data:image/png|jpeg; max 200 KB. Returns a preview.',
    inputSchema: {
      slot: slotArg,
      svg: z.string().optional().describe('A complete <svg>…</svg> document'),
      clear: z.boolean().optional().describe('true to remove the custom image for this slot'),
    },
  },
  async ({ slot, svg, clear }) => {
    const missing = deckMissing();
    if (missing) return missing;
    if (!!clear === (svg !== undefined)) return fail('Pass exactly one of svg or clear:true.');
    const file = customIconFile(slot);
    const notes: string[] = [];
    if (clear) {
      rmSync(file, { force: true });
      notes.push(`Cleared the custom image for slot ${slot}.`);
    } else {
      const problems = svgProblems(svg!);
      if (problems.length) return fail(`SVG rejected:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
      try {
        new Resvg(svg!, { font: { fontFiles: FONT_FILES, loadSystemFonts: false } }).render();
      } catch (e) {
        return fail(`SVG rejected: it does not render (${(e as Error).message})`);
      }
      writeAtomic(file, svg!);
      notes.push(`Saved ${file}.`);
    }
    if (existsSync(customIconFile(slot, 'png'))) {
      notes.push(`Note: ${customIconFile(slot, 'png')} exists and takes precedence over the SVG; remove it by hand if unwanted.`);
    }
    const warning = rerender();
    if (warning) notes.push(warning);
    return { content: [text(notes.join('\n')), previewBlock(slot)] };
  },
);

server.registerTool(
  'preview_key',
  {
    title: 'Preview a key',
    description: 'Render one key (slot 1–15) exactly as it appears on the deck right now, as a 144×144 PNG.',
    inputSchema: { slot: slotArg },
    annotations: { readOnlyHint: true },
  },
  async ({ slot }) => {
    const missing = deckMissing();
    if (missing) return missing;
    try {
      return { content: [text(`Slot ${slot}: ${describeKey(keyAt(loadDeck(), slot))}`), previewBlock(slot)] };
    } catch (e) {
      return fail((e as Error).message);
    }
  },
);

server.registerTool(
  'set_agent_state',
  {
    title: 'Set an agent state',
    description:
      `Set an agent's displayed state (${AGENT_STATES.join(', ')}) in state.json and re-render the deck. ` +
      'Normally hooks do this automatically; use it to fix a stuck indicator or to test the display.',
    inputSchema: {
      agent: z.string().describe('Agent id from deck.yaml, e.g. agent1'),
      state: z.enum(AGENT_STATES),
    },
  },
  async ({ agent, state }) => {
    const missing = deckMissing();
    if (missing) return missing;
    let deck;
    try {
      deck = loadDeck();
    } catch (e) {
      return fail((e as Error).message);
    }
    if (!deck.agents[agent]) return fail(`Unknown agent "${agent}". Known: ${Object.keys(deck.agents).join(', ')}`);
    const changed = setAgentState(agent, state);
    const warning = rerender();
    return { content: [text(`${agent} → ${state}${changed ? '' : ' (unchanged)'}${warning ? `\n${warning}` : ''}`)] };
  },
);

await server.connect(new StdioServerTransport());
