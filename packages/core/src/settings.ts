// Deck-wide settings that `agentdeck get` / `agentdeck set` (and so the Stream Deck settings
// panel) can read and change. deck.yaml stays the only place they live; each write goes
// through the comment-preserving editors in yaml-edit and is validated before it lands.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { APP_STYLES, COSTUME_NAMES, DANCES, FONTS, IDLES, MASCOT_NAMES, OPEN_IN, TERMINALS, WORKINGS, loadDeck, parseDeck, type DeckConfig } from './config';
import { expandHome, paths } from './paths';
import { ghosttyVersion } from './route';
import { setAgentField, setThemeValue, setTopValue } from './yaml-edit';

type Setting =
  | { where: 'top' | 'theme'; kind: 'enum'; values: readonly string[] }
  | { where: 'top' | 'theme'; kind: 'bool' }
  | { where: 'top' | 'theme'; kind: 'number'; min: number; max: number };

/** Every setting by its deck.yaml path (theme ones are also accepted without `theme.`). */
export const DECK_SETTINGS: Record<string, Setting> = {
  terminal: { where: 'top', kind: 'enum', values: TERMINALS },
  open_in: { where: 'top', kind: 'enum', values: OPEN_IN },
  desktop_sessions: { where: 'top', kind: 'bool' },
  editor_sessions: { where: 'top', kind: 'bool' },
  'theme.font': { where: 'theme', kind: 'enum', values: FONTS },
  'theme.command_font': { where: 'theme', kind: 'enum', values: FONTS },
  'theme.app_style': { where: 'theme', kind: 'enum', values: APP_STYLES },
  'theme.costume': { where: 'theme', kind: 'enum', values: COSTUME_NAMES },
  'theme.idle': { where: 'theme', kind: 'enum', values: IDLES },
  'theme.working': { where: 'theme', kind: 'enum', values: WORKINGS },
  'theme.dance': { where: 'theme', kind: 'enum', values: DANCES },
  'theme.done_dance': { where: 'theme', kind: 'enum', values: DANCES },
  'theme.dance_bpm': { where: 'theme', kind: 'number', min: 60, max: 200 },
};

export class SettingError extends Error {}

/** `font` → `theme.font`; unknown names stay as they are (and are refused by the caller). */
const fullName = (name: string): string => (DECK_SETTINGS[name] || !DECK_SETTINGS[`theme.${name}`] ? name : `theme.${name}`);

/** The current value of every setting (defaults filled in), keyed by its deck.yaml path. */
export function deckSettings(deck: DeckConfig = loadDeck()): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const name of Object.keys(DECK_SETTINGS)) {
    const [a, b] = name.split('.') as [string, string | undefined];
    const from = (b ? deck.theme : deck) as unknown as Record<string, string | number | boolean>;
    out[name] = from[b ?? a]!;
  }
  return out;
}

/** Check one `set` and write it into deck.yaml; returns the full name and the value written. */
export function setDeckSetting(name: string, raw: string, file = paths.deck): { name: string; value: string } {
  const agent = /^(?:agents\.)?([a-z][a-z0-9-]{0,23})\.([a-z_]+)$/.exec(name);
  if (agent && agent[1] !== 'theme' && !DECK_SETTINGS[name]) return setAgentSetting(agent[1]!, agent[2]!, raw, file);
  const full = fullName(name);
  const s = DECK_SETTINGS[full];
  if (!s) throw new SettingError(`unknown setting ${name} — choose ${Object.keys(DECK_SETTINGS).join(', ')}`);
  let value = raw.trim();
  if (s.kind === 'enum' && !s.values.includes(value)) throw new SettingError(`${full} can't be ${raw} — choose ${s.values.join(', ')}`);
  if (s.kind === 'bool') {
    if (/^(true|yes|on|1)$/i.test(value)) value = 'true';
    else if (/^(false|no|off|0)$/i.test(value)) value = 'false';
    else throw new SettingError(`${full} is true or false, not ${raw}`);
  }
  if (s.kind === 'number') {
    const n = Number(value);
    if (!value || !Number.isFinite(n) || n < s.min || n > s.max) throw new SettingError(`${full} is a number from ${s.min} to ${s.max}, not ${raw}`);
    value = String(n);
  }
  const key = full.replace(/^theme\./, '');
  if (s.where === 'theme') setThemeValue(key, value, file);
  else setTopValue(key, value, file);
  return { name: full, value };
}

// ── Per-agent ("this crab") settings ────────────────────────────────────────────────────

/** Fields of one agent that `agentdeck set <agent>.<field> <value>` can change. */
export const AGENT_SETTINGS = ['costume', 'color', 'mascot', 'label', 'cwd'] as const;
export type AgentSettingName = (typeof AGENT_SETTINGS)[number];

/** Values that take an agent's own costume away, so it wears the theme's again. */
const SAME_AS_ALL = /^(default|inherit|theme|same|all|unset)?$/i;

/** One agent's own values (costume null: it wears the theme's). */
export function agentSettings(id: string, deck: DeckConfig = loadDeck()): Record<string, string | null> & { id: string } {
  const a = deck.agents[id];
  if (!a) throw new SettingError(`no agent ${id} — agents: ${Object.keys(deck.agents).join(', ')}`);
  return { id, label: a.label, color: a.color, mascot: a.mascot, costume: a.costume ?? null, cwd: a.cwd, cli: a.cli };
}

/** Validate and write `agents.<id>.<field>`; returns the full name and the value written. */
export function setAgentSetting(id: string, field: string, raw: string, file = paths.deck): { name: string; value: string } {
  const name = `${id}.${field}`;
  if (!(AGENT_SETTINGS as readonly string[]).includes(field)) throw new SettingError(`${name}: an agent's ${field} can't be set here — choose ${AGENT_SETTINGS.map((f) => `${id}.${f}`).join(', ')}`);
  const deck = parseDeck(readDeck(file));
  if (!deck.agents[id]) throw new SettingError(`no agent ${id} — agents: ${Object.keys(deck.agents).join(', ')}`);
  let value = raw.trim();
  let text: string | null;
  switch (field as AgentSettingName) {
    case 'costume':
      if (SAME_AS_ALL.test(value)) {
        setAgentField(id, 'costume', null, file);
        return { name, value: `default (same as all: ${deck.theme.costume})` };
      }
      if (!(COSTUME_NAMES as readonly string[]).includes(value)) throw new SettingError(`${name} can't be ${raw} — choose ${COSTUME_NAMES.join(', ')}, or default (same as all crabs)`);
      text = value;
      break;
    case 'color':
      if (/^[0-9a-f]{6}$/i.test(value)) value = `#${value}`;
      if (!/^#[0-9a-f]{6}$/i.test(value)) throw new SettingError(`${name} is a colour like #33AAFF, not ${raw}`);
      value = value.toUpperCase();
      text = JSON.stringify(value);
      break;
    case 'mascot':
      if (!(MASCOT_NAMES as readonly string[]).includes(value)) throw new SettingError(`${name} can't be ${raw} — choose ${MASCOT_NAMES.join(', ')}`);
      text = value;
      break;
    case 'label':
      if (!value || value.length > 16 || /[\x00-\x1f\x7f]/.test(value)) throw new SettingError(`${name} is 1–16 characters on one line, not ${JSON.stringify(raw)}`);
      text = JSON.stringify(value);
      break;
    case 'cwd': {
      if (value.length > 1) value = value.replace(/\/+$/, '');
      if (value.startsWith(`${homedir()}/`) || value === homedir()) value = `~${value.slice(homedir().length)}`;
      if (!(value === '~' || value.startsWith('~/') || value.startsWith('/'))) throw new SettingError(`${name} is a full path (/… or ~/…), not ${raw}`);
      const dir = expandHome(value);
      if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new SettingError(`${name}: no folder ${dir}`);
      text = JSON.stringify(value);
      break;
    }
  }
  setAgentField(id, field, text, file);
  return { name, value };
}

const readDeck = (file: string): string => readFileSync(file, 'utf8');

// ── Installed terminals ─────────────────────────────────────────────────────────────────

/** A terminal app new sessions can open in; Ghostty also says whether it can do tabs (1.4+). */
export interface TerminalInfo {
  id: (typeof TERMINALS)[number];
  version?: string;
  /** Ghostty: false before 1.4 (no AppleScript tabs or tty lookup). */
  tabs?: boolean;
}

const appInstalled = (name: string): boolean => [`/Applications/${name}.app`, `${homedir()}/Applications/${name}.app`].some((p) => existsSync(p));

/** Whether version `v` is at least `min` (dotted numbers; anything unreadable counts as 0). */
export function versionAtLeast(v: string, min: string): boolean {
  const a = v.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const b = min.split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
}

/** The terminal apps on this Mac (Terminal is always there). */
export function installedTerminals(): TerminalInfo[] {
  const out: TerminalInfo[] = [{ id: 'terminal' }];
  if (appInstalled('iTerm')) out.push({ id: 'iterm' });
  if (appInstalled('Ghostty')) {
    const version = ghosttyVersion() ?? undefined;
    out.push({ id: 'ghostty', ...(version ? { version } : {}), tabs: !!version && versionAtLeast(version, '1.4') });
  }
  return out;
}
