import { homedir } from 'node:os';
import { join } from 'node:path';

export const ROOT = process.env.AGENTDECK_HOME ?? join(homedir(), '.agentdeck');

export const paths = {
  root: ROOT,
  deck: join(ROOT, 'deck.yaml'),
  state: join(ROOT, 'state.json'),
  /** Keys set in the Stream Deck app on the page shown (written by the plugin): they
   *  stand in for deck.yaml's keys at those slots while that page is shown. */
  pageKeys: join(ROOT, 'page-keys.json'),
  render: join(ROOT, 'render'),
  strip: join(ROOT, 'strip'),
  /** 95×95 key BMPs DeckBridge shows at the panel's native size (DECKBRIDGE_NATIVE_KEY_DIR). */
  native: join(ROOT, 'native'),
  cache: join(ROOT, 'cache'),
  /** User drop-in art: key-NN.(png|svg) overrides a whole key; <name>.(png|svg) is an icon. */
  customIcons: join(ROOT, 'custom-icons'),
  /** Real brand art (Claude, OpenAI, …): local only, never part of the repo. */
  brands: join(ROOT, 'brands'),
  bin: join(ROOT, 'bin'),
  log: join(ROOT, 'events.log'),
};

export const pad2 = (n: number): string => String(n).padStart(2, '0');

export function expandHome(p: string): string {
  return p === '~' ? homedir() : p.startsWith('~/') ? join(homedir(), p.slice(2)) : p;
}
