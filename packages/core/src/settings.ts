// Deck-wide settings that `agentdeck get` / `agentdeck set` (and so the Stream Deck settings
// panel) can read and change. deck.yaml stays the only place they live; each write goes
// through the comment-preserving editors in yaml-edit and is validated before it lands.
import { APP_STYLES, COSTUME_NAMES, DANCES, FONTS, IDLES, OPEN_IN, TERMINALS, loadDeck, type DeckConfig } from './config';
import { paths } from './paths';
import { setThemeValue, setTopValue } from './yaml-edit';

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
