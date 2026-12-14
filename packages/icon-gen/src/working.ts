// Working animations for the pixel mascots: what a crab does while its session is busy. A
// session can work for ten minutes or more, so each is a slow, calm loop with nothing that
// flashes: typing on a tiny laptop, thinking (dots appearing over its head), or reading.
// Frames are built from the mascot's own sprite (its claws taken off where it holds
// something); the laptop, book, claws and dots are props drawn on top. Few distinct frames:
// the renderer stores frames by content, so a repeated pose costs nothing.
import { CRAB_PARTS, SPRITES, type Sprite } from './sprites';
import { blinkAt, type ExtraFrame, eyelids, findEyes, glance, lookUp, type Prop, rest, still } from './idle';
import { COSTUMES, HATS } from './costumes';

export interface WorkAnim {
  label: string;
  fps: number;
  /** null → this mascot stays still. `costume` is what it wears (dots keep clear of a hat). */
  frames(mascot: string, costume?: string | null): ExtraFrame[] | null;
}

// ---------------------------------------------------------------------------------------------
// Torsos: the crabs with their claws off, for holding a laptop or a book with props for claws.

const ARMLESS: Record<string, Sprite> = {
  crab: ['...XXXXXXX...', '..XXXXXXXXX..', '..XXEXXXEXX..', '..XXEXXXEXX..', '..XXXXXXXXX..', '..XXXXXXXXX..', '..XXXXXXXXX..', '..X.X...X.X..'],
  'crab-alt': ['.............', '.............', '...XXXXXXX...', '..XXEXXXEXX..', '..XXEXXXEXX..', '..XXXXXXXXX..', '...XXXXXXX...', '...X.X.X.X...'],
  'crab-stalk': ['..XX.....XX..', '...X.....X...', '..XXXXXXXXX..', '..XXEXXXEXX..', '..XXXXXXXXX..', '..XXXXXXXXX..', '...XXXXXXX...', '..X.X...X.X..'],
  'crab-fists': ['.............', '...XXXXXXX...', '..XXEXXXEXX..', '..XXEXXXEXX..', '...XXXXXXX...', '...XXXXXXX...', '...XXXXXXX...', '..X.X...X.X..'],
  'crab-round': ['....XXXXX....', '..XXXXXXXXX..', '.XXXEEXEEXXX.', '.XXXEEXEEXXX.', '.XXXXXXXXXXX.', '..XXXXXXXXX..', '...X.X.X.X...', '.............'],
};

/** The mascot without its claws (the robot and the octopus have none to take off). */
function torso(name: string): Sprite | null {
  const s = ARMLESS[name] ?? CRAB_PARTS[name]?.stand ?? (name === 'robot' || name === 'gemini' ? SPRITES[name]!.rest : null);
  return s && findEyes(s) ? s : null;
}

/** Eyes looking down (at a screen or a page): the lids come halfway down. One-row eyes stay. */
const down = (s: Sprite): Sprite => {
  const e = findEyes(s)!;
  return e.top === e.bottom ? s : eyelids(s, 'lids');
};
/** Eyes glancing sideways, except the sleepy crab's, whose eyes on stalks don't glance well. */
const side = (name: string, s: Sprite, d: number): Sprite => (name === 'crab-sleepy' ? s : glance(s, d));
/** Eyes shut for a blink, whatever they were doing. */
const shut = (s: Sprite): Sprite => s.map((row) => row.replace(/E/g, 'X'));

/** The floor row: the lowest row with anything on it. */
const floorOf = (s: Sprite): number => {
  for (let r = s.length - 1; r >= 0; r--) if (s[r]!.includes('X')) return r;
  return s.length - 1;
};

/** A claw tip: the agent's colour where it sticks out of the body, a darker shade over it. */
function claw(s: Sprite, cells: [number, number][]): Prop[] {
  return cells.map(([x, y]) => ({ rows: ['C'], palette: { C: s[y]?.[x] && s[y]![x] !== '.' ? 'dark' : 'body' }, x, y }));
}

// ---------------------------------------------------------------------------------------------
// Props

/** Where a laptop or book goes: low in front, below the eyes, at most a row under the feet. */
function deskBox(s: Sprite): { mid: number; top: number } {
  const e = findEyes(s)!;
  return { mid: Math.round(e.mid), top: Math.min(6, Math.max(floorOf(s) - 1, e.bottom + 1)) };
}

/** A tiny laptop, drawn the cartoon way round so its screen shows: a glowing screen with two
 *  lines of code (and a cursor when `cursor`), on a silver base a column wider each side. */
function laptop(mid: number, top: number, cursor: boolean): Prop[] {
  const x = mid - 3;
  return [
    { rows: ['KBBBBBK', 'KBBBBBK'], palette: { K: '#3A3F4A', B: '#3D6FB8' }, x, y: top },
    { rows: ['.TT.T..', cursor ? '.TC....' : '.T.....'], palette: { T: '#CDE5FF', C: '#FFFFFF' }, x, y: top },
    { rows: ['SSSSSSSSS'], palette: { S: '#C9CED6' }, x: x - 1, y: top + 2 },
  ];
}

const PAGE = '#F3EEE6';
const INKLINE = '#A7A196';
const COVER = '#4F7FD8';
/** An open book held up in front: two pages with lines of text, a crease, the cover under. */
function book(mid: number, top: number): Prop {
  return { rows: ['.WWW.WWW.', 'WLLWSWLLW', 'CCCCCCCCC'], palette: { W: PAGE, L: INKLINE, S: '#CFC7B8', C: COVER }, x: mid - 4, y: top };
}
/** A page being turned, right to left: lifting, upright over the crease, settling. */
function turning(mid: number, top: number, step: 0 | 1 | 2): Prop {
  const p = { W: PAGE };
  if (step === 0) return { rows: ['WW'], palette: p, x: mid + 1, y: top - 1 };
  if (step === 1) return { rows: ['W', 'W'], palette: p, x: mid, y: top - 2 };
  return { rows: ['WW'], palette: p, x: mid - 2, y: top - 1 };
}

// ---------------------------------------------------------------------------------------------
// Thinking dots: over the head, or beside it when a hat is in the way.

const DOT = '#F2EBDD';

/** Where the three dots go for this mascot and costume: [x of the first, y], or null. */
function dotsAt(name: string, sprites: Sprite[], costume: string | null | undefined): [number, number] | null {
  const s = sprites[0]!;
  const e = findEyes(s)!;
  const taken = new Set<string>();
  const mark = (x: number, y: number): void => void taken.add(`${x},${y}`);
  for (const sp of sprites) {
    sp.forEach((row, y) => [...row].forEach((c, x) => c !== '.' && mark(x, y)));
    const worn = costume && COSTUMES[costume] ? COSTUMES[costume]!.props(name, sp) : [];
    for (const p of worn) p.rows.forEach((row, j) => [...row].forEach((c, i) => c !== '.' && p.palette[c] && mark(p.x + i, p.y + j)));
  }
  // Over the head, a row clear of it; under a hat, beside the head at the top instead (the hat
  // takes the room over it, and the title is just above that).
  const hat = !!costume && HATS.has(costume);
  const head = s.findIndex((row) => row.includes('X'));
  const want = hat ? { x: 11, y: head } : { x: Math.round(e.mid) - 2, y: Math.max(-2, head - 2) };
  const minY = -2;
  let best: [number, number] | null = null;
  let cost = Infinity;
  for (const gap of [1, 0]) {
    for (let y = minY; y <= 3; y++) {
      for (let x = -3; x + 4 <= 15; x++) {
        const cells = [x, x + 2, x + 4];
        const clear = cells.every((cx) => {
          for (let dy = -gap; dy <= gap; dy++) for (let dx = -gap; dx <= gap; dx++) if (taken.has(`${cx + dx},${y + dy}`)) return false;
          return true;
        });
        if (!clear) continue;
        const c = (x - want.x) ** 2 + 2 * (y - want.y) ** 2;
        if (c < cost) [best, cost] = [[x, y], c];
      }
    }
    if (best) return best;
  }
  return null;
}

const dots = (at: [number, number], n: number): Prop[] =>
  n ? [{ rows: ['D.D.D'.slice(0, 2 * n - 1)], palette: { D: DOT }, x: at[0], y: at[1] }] : [];

// ---------------------------------------------------------------------------------------------

export const WORKING: Record<string, WorkAnim> = {
  // Typing: eyes on the screen, the claws tapping in turn, a pause now and then to look it over.
  typing: {
    label: 'Typing',
    fps: 4,
    frames(name) {
      const t = torso(name);
      if (!t) return null;
      const s = down(t);
      const { mid, top } = deskBox(t);
      // The claws on the keys, a tap lifting one in front of the screen. The cursor stays lit
      // while it types and blinks slowly while it stops to look.
      const paw = (x: number, up: boolean): Prop => ({ rows: ['CC'], palette: { C: 'body' }, x, y: top + (up ? 1 : 2) });
      const pose = (lu: boolean, ru: boolean, sprite = s, cursor = true): ExtraFrame => ({
        sprite, dx: 0, dy: 0,
        props: [...laptop(mid, top, cursor), paw(mid - 3, lu), paw(mid + 2, ru)],
      });
      const burst = (n: number): ExtraFrame[] => Array.from({ length: n }, (_, i) => pose(i % 2 === 0, i % 2 === 1));
      const pause = (n: number, sprite = s): ExtraFrame[] => Array.from({ length: n }, (_, i) => pose(false, false, sprite, i % 4 < 2));
      return [
        ...burst(8), ...pause(2), ...burst(6), ...pause(4),
        // A look at what it wrote: eyes up from the keys, a blink, back to it.
        ...pause(4, t), pose(false, false, shut(t)), ...pause(3, t),
        ...burst(10), ...pause(3),
      ];
    },
  },

  // Thinking: "…" one dot at a time over its head (beside it under a hat), eyes up at them.
  thinking: {
    label: 'Thinking',
    fps: 2,
    frames(name, costume) {
      const s = rest(name);
      if (!s) return null;
      const up = lookUp(s);
      const at = dotsAt(name, [s, up, shut(s)], costume);
      const f = (sprite: Sprite, n: number, k = 1): ExtraFrame[] => still(sprite, k, at ? { props: dots(at, n) } : {});
      return [
        ...f(s, 0, 2), ...f(s, 1, 2), ...f(up, 2, 2), ...f(up, 3, 5), ...f(s, 3, 2),
        ...f(s, 0, 2), blinkAt(s), ...f(s, 0, 2),
      ];
    },
  },

  // Reading: a book held up, eyes going along the lines, a page turned now and then.
  reading: {
    label: 'Reading',
    fps: 4,
    frames(name) {
      const t = torso(name);
      if (!t) return null;
      const s = down(t);
      const { mid, top } = deskBox(t);
      const open = book(mid, top);
      const hands = claw(t, [[mid - 5, top + 1], [mid + 5, top + 1]]);
      const l = side(name, s, -1), r = side(name, s, 1);
      const f = (sprite: Sprite, k: number, extra: Prop[] = []): ExtraFrame[] => still(sprite, k, { props: [open, ...extra, ...hands], dress: s });
      const line = (): ExtraFrame[] => [...f(l, 6), ...f(s, 3), ...f(r, 6)];
      return [
        ...line(), ...line(), ...f(s, 2), ...line(), ...line(),
        // Turn the page, a blink, start at the top of the next.
        ...f(r, 2), ...f(s, 1, [turning(mid, top, 0)]), ...f(s, 1, [turning(mid, top, 1)]), ...f(s, 1, [turning(mid, top, 2)]),
        ...f(s, 3), ...f(shut(t), 1), ...f(s, 3),
      ];
    },
  },
};
