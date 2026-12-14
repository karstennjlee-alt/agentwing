// deck.yaml: schema, defaults and loading. Every key action is one of a fixed set of
// structured types — there is no raw shell action anywhere in the config.
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { z } from 'zod';
import { paths } from './paths';

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'expected a #rrggbb colour');
/** tmux key names we allow: named keys, C-x/M-x chords, or one printable character. */
export const tmuxKey = z
  .string()
  .regex(
    /^(Enter|Escape|Tab|BTab|BSpace|Space|Up|Down|Left|Right|Home|End|PageUp|PageDown|[CM]-[a-z0-9]|[ -~])$/,
    'not an allowed tmux key',
  );
/** One line of printable text: typed literally, never interpreted by a shell. */
const line = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[^\n\r\t\x00-\x1f]*$/, 'must be one line of plain text');

const httpUrl = z.string().url().regex(/^https?:\/\//, 'http(s) only');

/** Fonts the key renderer can use (all ship with macOS). */
export const FONTS = ['helvetica', 'avenir', 'avenir-condensed', 'sf-compact', 'menlo', 'georgia', 'charter', 'rockwell', 'clarendon', 'typewriter'] as const;

/** Dances (the haidilao/classic built-ins plus the extra dances), idle and working animations, costumes. */
export const DANCES = ['haidilao', 'classic', 'moonwalk', 'robot', 'disco', 'sprinkler', 'victory', 'random'] as const;
export const IDLES = ['shuffle', 'none', 'blink', 'look', 'yawn', 'tap', 'doze', 'wave', 'coffee', 'boba'] as const;
export const WORKINGS = ['shuffle', 'none', 'typing', 'thinking', 'reading'] as const;
export const COSTUME_NAMES = ['none', 'santa', 'chef', 'sunglasses', 'party', 'headphones', 'halo', 'crown'] as const;
export const APP_STYLES = ['classic', 'big', 'icon', 'logo'] as const;
export const TERMINALS = ['terminal', 'iterm', 'ghostty'] as const;
/** The crab designs, in the order new agents are given them; Claude sessions always show one. */
export const CRAB_MASCOTS = ['crab', 'crab-alt', 'crab-stalk', 'crab-fists', 'crab-round', 'crab-hermit', 'crab-fiddler', 'crab-baby', 'crab-king', 'crab-sleepy'] as const;
/** Display names for the crab designs (settings panels, help). */
export const CRAB_LABELS: Record<(typeof CRAB_MASCOTS)[number], string> = {
  crab: 'Classic crab',
  'crab-alt': 'Claws-up crab',
  'crab-stalk': 'Stalk-eyed crab',
  'crab-fists': 'Boxer crab',
  'crab-round': 'Round crab',
  'crab-hermit': 'Hermit crab',
  'crab-fiddler': 'Fiddler crab',
  'crab-baby': 'Baby crab',
  'crab-king': 'King crab',
  'crab-sleepy': 'Sleepy crab',
};
/** Mascot sprites: the crabs, plus the sprites other CLIs' sessions show. */
export const MASCOT_NAMES = [...CRAB_MASCOTS, 'codex', 'gemini', 'robot'] as const;
export const OPEN_IN = ['window', 'tab'] as const;

export const agentId = z.string().regex(/^[a-z][a-z0-9-]{0,23}$/, 'agent ids are lowercase, e.g. agent1');

const common = {
  label: z.string().max(16).optional(),
  icon: z.string().max(200).optional(),
  style: z.enum(['color', 'monochrome']).optional(),
  /** App keys: show the label under the icon (default: from theme.app_style). */
  show_label: z.boolean().optional(),
};

export const keySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('agent'), agent: agentId, ...common }),
  z.object({ type: z.literal('preset'), preset: z.enum(['approve', 'reject', 'interrupt']), ...common }),
  z
    .object({
      type: z.literal('send'),
      text: line.optional(),
      /** text only: press Enter after typing (false leaves it in the prompt to edit or run). */
      enter: z.boolean().optional(),
      /** Press twice (within 2.5 s) to send: for commands that are hard to undo, like /clear. */
      confirm: z.boolean().optional(),
      keys: z.array(tmuxKey).min(1).max(8).optional(),
      ...common,
    })
    .refine((k) => !!k.text !== !!k.keys, 'a send key needs exactly one of text or keys'),
  /** Run a command in a new terminal window or tab (deck.terminal / deck.open_in), in `cwd`,
   *  else the selected session's folder, else home: ssh, a dev server, anything long-running. */
  z.object({
    type: z.literal('run'),
    command: line,
    cwd: z.string().max(300).optional(),
    confirm: z.boolean().optional(),
    ...common,
  }),
  z.object({
    type: z.literal('open_app'),
    app: z.string().min(1).max(80).regex(/^[^/\n]+$/),
    /** Opened instead when the app isn't installed (e.g. its web version). */
    url: httpUrl.optional(),
    ...common,
  }),
  z.object({ type: z.literal('open_url'), url: httpUrl, ...common }),
  z.object({ type: z.literal('shortcut'), shortcut: z.string().min(1).max(80), ...common }),
  z.object({ type: z.literal('empty'), ...common }),
]);
export type KeyConfig = z.infer<typeof keySchema>;

const cliSchema = z.object({
  command: z.string().regex(/^[A-Za-z0-9._-]+$/, 'a bare command name, e.g. claude'),
  approve: z.array(tmuxKey).min(1),
  reject: z.array(tmuxKey).min(1),
  interrupt: z.array(tmuxKey).min(1),
  /** Opened when an agent key would start this CLI but it isn't installed. */
  install_url: httpUrl.optional(),
});

const agentSchema = z.object({
  label: z.string().max(16),
  cli: z.string(),
  color: hex,
  mascot: z.enum(MASCOT_NAMES).default('robot'),
  costume: z.enum(COSTUME_NAMES).optional(),
  badge: z.string().max(2),
  cwd: z.string().default('~'),
});
export type AgentConfig = z.infer<typeof agentSchema>;

export const deckSchema = z
  .object({
    version: z.literal(1),
    theme: z.object({
      background: hex,
      foreground: hex,
      muted: hex,
      /** Titles, labels and status words. */
      font: z.enum(FONTS).default('helvetica'),
      /** Command keys (/compact …). */
      command_font: z.enum(FONTS).default('menlo'),
      /** App keys: classic (icon + label), big (larger icon), icon (icon only), logo (flat brand logo). */
      app_style: z.enum(APP_STYLES).default('icon'),
      /** How the mascots dance (`agentdeck dance`): the Haidilao dance (科目三), or the original bounce. */
      dance: z.enum(DANCES).default('haidilao'),
      /** The dance when a session finishes. */
      done_dance: z.enum(DANCES).default('victory'),
      /** What idle mascots do now and then (shuffle: a different one per agent and hour). */
      idle: z.enum(IDLES).default('shuffle'),
      /** What mascots do while their session works (shuffle: one per agent and hour). */
      working: z.enum(WORKINGS).default('shuffle'),
      /** What every mascot wears (an agent's own costume wins). */
      costume: z.enum(COSTUME_NAMES).default('none'),
      /** Tempo of the Haidilao dance in beats per minute: every step lands on a beat. */
      dance_bpm: z.number().min(60).max(200).default(132),
    }),
    terminal: z.enum(TERMINALS).default('terminal'),
    /** Whether a new session opens in its own window or as a tab in the front window. */
    open_in: z.enum(OPEN_IN).default('window'),
    /** How an agent key starts a new session: a plain terminal tab, or inside tmux. */
    launch: z.enum(['terminal', 'tmux']).default('terminal'),
    /** Also show Claude desktop app sessions (they can be shown, not typed into). */
    desktop_sessions: z.boolean().default(false),
    /** Also show Claude Code chat sessions of the VS Code / Cursor extension (shown, not typed into). */
    editor_sessions: z.boolean().default(true),
    agents: z.record(agentId, agentSchema),
    clis: z.record(z.string(), cliSchema),
    /** Context window size for the strip's context bar (default: 200k, 1M once past it). */
    context_window: z.number().int().min(10_000).max(10_000_000).optional(),
    keys: z.record(z.string().regex(/^([1-9]|1[0-5])$/, 'slots are 1–15'), keySchema),
  })
  .superRefine((deck, ctx) => {
    for (const [id, agent] of Object.entries(deck.agents)) {
      if (!deck.clis[agent.cli]) ctx.addIssue({ code: 'custom', path: ['agents', id, 'cli'], message: `no clis.${agent.cli} preset` });
    }
    for (const [slot, key] of Object.entries(deck.keys)) {
      if (key.type === 'agent' && !deck.agents[key.agent]) {
        ctx.addIssue({ code: 'custom', path: ['keys', slot, 'agent'], message: `unknown agent ${key.agent}` });
      }
    }
  });
export type DeckConfig = z.infer<typeof deckSchema>;

export function parseDeck(source: string): DeckConfig {
  const result = deckSchema.safeParse(parse(source));
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`deck.yaml is invalid:\n${issues}`);
  }
  return result.data;
}

export function loadDeck(file = paths.deck): DeckConfig {
  const deck = parseDeck(readFileSync(file, 'utf8'));
  if (file === paths.deck) Object.assign(deck.keys, pageKeys());
  return deck;
}

/** The Stream Deck app's keys on the page shown (see paths.pageKeys); invalid ones skipped. */
export function pageKeys(): Record<string, KeyConfig> {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(readFileSync(paths.pageKeys, 'utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
  const out: Record<string, KeyConfig> = {};
  for (const [slot, key] of Object.entries(raw)) {
    const r = keySchema.safeParse(key);
    if (/^([1-9]|1[0-5])$/.test(slot) && r.success) out[slot] = r.data;
  }
  return out;
}

export function keyAt(deck: DeckConfig, slot: number): KeyConfig {
  return deck.keys[String(slot)] ?? { type: 'empty' };
}
