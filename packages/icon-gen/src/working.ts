// Working animations for the pixel mascots: what a crab does while its session is busy. A
// session can work for ten minutes or more, so each is a slow, calm loop with nothing that
// flashes: typing on a laptop, thinking (dots appearing over its head), or reading.
// Every crab keeps its whole body, the same as its resting pose: only its claws move (to the
// keyboard, or to the sides of a book), redrawn as props over the laptop or book they touch.
// Few distinct frames: the renderer stores frames by content, so a repeated pose costs nothing.
import { CRAB_PARTS, type Sprite } from './sprites';
import { blinkAt, type ExtraFrame, eyelids, findEyes, glance, lookUp, type Prop, rest, still } from './idle';
import { COSTUMES, HATS } from './costumes';

export interface WorkAnim {
  label: string;
  fps: number;
  /** null → this mascot stays still. `costume` is what it wears (dots keep clear of a hat). */
  frames(mascot: string, costume?: string | null): ExtraFrame[] | null;
}

// ---------------------------------------------------------------------------------------------
// Bodies and claws

/** The original five crabs with their claws off: what's left is the body, so the claws are
 *  the difference from the resting pose. (The newer crabs are built that way in sprites.ts.) */
const BARE: Record<string, Sprite> = {
  crab: ['...XXXXXXX...', '..XXXXXXXXX..', '..XXEXXXEXX..', '..XXEXXXEXX..', '..XXXXXXXXX..', '..XXXXXXXXX..', '..XXXXXXXXX..', '..X.X...X.X..'],
  'crab-alt': ['.............', '.............', '...XXXXXXX...', '..XXEXXXEXX..', '..XXEXXXEXX..', '..XXXXXXXXX..', '...XXXXXXX...', '...X.X.X.X...'],
  'crab-stalk': ['..XX.....XX..', '...X.....X...', '..XXXXXXXXX..', '..XXEXXXEXX..', '..XXXXXXXXX..', '..XXXXXXXXX..', '...XXXXXXX...', '..X.X...X.X..'],
  'crab-fists': ['.............', '...XXXXXXX...', '..XXEXXXEXX..', '..XXEXXXEXX..', '...XXXXXXX...', '...XXXXXXX...', '...XXXXXXX...', '..X.X...X.X..'],
  'crab-round': ['....XXXXX....', '..XXXXXXXXX..', '.XXXEEXEEXXX.', '.XXXEEXEEXXX.', '.XXXXXXXXXXX.', '..XXXXXXXXX..', '...X.X.X.X...', '.............'],
};

type Cell = [number, number];
const solid = (s: Sprite, x: number, y: number): boolean => (s[y]?.[x] ?? '.') !== '.';
const cellsOf = (s: Sprite): Cell[] => s.flatMap((row, y) => [...row].flatMap((c, x): Cell[] => (c === '.' ? [] : [[x, y]])));
/** A sprite with some pixels cleared. */
const erase = (s: Sprite, cells: Cell[]): Sprite => {
  const g = s.map((row) => [...row]);
  for (const [x, y] of cells) if (g[y]?.[x]) g[y]![x] = '.';
  return g.map((row) => row.join(''));
};

interface Anatomy {
  /** The resting pose, claws and all. */
  full: Sprite;
  /** The body: the resting pose without its claws. */
  bare: Sprite;
  /** The claws' pixels, on the viewer's left and right. */
  left: Cell[];
  right: Cell[];
  /** Where an arm leaves the body on each side: the claw's root, or beside the body. */
  shoulder: { left: Cell; right: Cell };
}

/** The floor row: the lowest row with anything on it. */
const floorOf = (s: Sprite): number => {
  for (let r = s.length - 1; r >= 0; r--) if (s[r]!.includes('X')) return r;
  return s.length - 1;
};

function anatomy(name: string): Anatomy | null {
  const full = rest(name);
  if (!full) return null;
  const bare = BARE[name] ?? CRAB_PARTS[name]?.stand ?? full;
  const left: Cell[] = [], right: Cell[] = [];
  for (const [x, y] of cellsOf(full)) if (!solid(bare, x, y)) (x <= 6 ? left : right).push([x, y]);
  const floor = floorOf(bare);
  const shoulder = (claw: Cell[], d: -1 | 1): Cell => {
    // The lowest claw pixel touching the body.
    const roots = claw.filter(([x, y]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => solid(bare, x + a!, y + b!)));
    roots.sort((a, b) => b[1] - a[1] || d * (a[0] - b[0]));
    if (roots[0]) return roots[0];
    // No claw (the robot, the octopus): just beside the body, low on its side.
    const y = Math.max(0, floor - 3);
    const row = bare[y]!;
    const x = d < 0 ? row.indexOf('X') - 1 : row.lastIndexOf('X') + 1;
    return [x, y];
  };
  return { full, bare, left, right, shoulder: { left: shoulder(left, -1), right: shoulder(right, 1) } };
}

/** The cells of a line from a to b (both ends included). */
function line(a: Cell, b: Cell): Cell[] {
  const out: Cell[] = [];
  let [x, y] = a;
  const dx = Math.abs(b[0] - x), dy = -Math.abs(b[1] - y), sx = Math.sign(b[0] - x), sy = Math.sign(b[1] - y);
  let err = dx + dy;
  for (;;) {
    out.push([x, y]);
    if (x === b[0] && y === b[1]) return out;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
}

/** Pixels in the agent's colour (an arm, a claw), drawn as a prop over whatever it touches. */
const limb = (cells: Cell[], colour = 'body'): Prop[] => cells.map(([x, y]) => ({ rows: ['C'], palette: { C: colour }, x, y }));

/** Eyes looking down (at a page): the lids come halfway down. One-row eyes stay. */
const down = (s: Sprite): Sprite => {
  const e = findEyes(s)!;
  return e.top === e.bottom ? s : eyelids(s, 'lids');
};
/** Eyes glancing sideways, except the sleepy crab's, whose eyes on stalks don't glance well. */
const side = (name: string, s: Sprite, d: number): Sprite => (name === 'crab-sleepy' ? s : glance(s, d));
/** Eyes shut for a blink, whatever they were doing. */
const shut = (s: Sprite): Sprite => s.map((row) => row.replace(/E/g, 'X'));

// ---------------------------------------------------------------------------------------------
// The laptop: open, seen from the front and a little to the left, beside the crab. The lid
// stands up from the hinge with its screen lit (two lines of code and a cursor), leaning back; the
// keyboard deck runs forward from the hinge as a parallelogram, its front edge under it.

const LAPTOP = [
  '...KKKKKKK.',
  '...KBBBBBK.',
  '..KBTTTTBK.',
  '..KBTTBBK..',
  '..KBBBBBK..',
  '..HHHHHHH..',
  '.SkkkkkkS..',
  'SkkkkkkS...',
  'FFFFFFF....',
];
/** The laptop's top row (the lid's top) on the sprite's rows: the front edge lands on row 8. */
const LAPTOP_TOP = 0;
/** The deck row the claw taps on (from the laptop's top), and the key columns it taps. */
const KEYS_ROW = 7;
const KEY_COLS = [2, 4];
/** The rows that are the lid (and hinge): these keep a column clear of the crab. */
const LID_ROWS = 6;
/** The most columns crab and laptop may take together (the key has room for about 23). */
const MAX_SPAN = 20;
const LAPTOP_PAL = { K: '#A9B0BB', B: '#2F6FD6', T: '#9FE6FF', C: '#FFFFFF', H: '#5E6570', S: '#D5DAE1', k: '#6C7380', F: '#8D949F' };

function laptop(x: number, cursor: boolean): Prop[] {
  const rows = LAPTOP.map((r, i) => (cursor && i === 3 ? `${r.slice(0, 6)}C${r.slice(7)}` : r));
  return [{ rows, palette: LAPTOP_PAL, x, y: LAPTOP_TOP }];
}
const laptopCells = (x: number): Cell[] => LAPTOP.flatMap((row, j) => [...row].flatMap((c, i): Cell[] => (c === '.' ? [] : [[x + i, LAPTOP_TOP + j]])));

// ---------------------------------------------------------------------------------------------
// The book: open in front of it, over its feet, a claw holding each top corner.

const PAGE = '#F3EEE6';
const INKLINE = '#A7A196';
const COVER = '#4F7FD8';
function book(mid: number, top: number): Prop {
  return { rows: ['.WWWW.WWWW.', 'WLLLWSWLLLW', 'CCCCCCCCCCC'], palette: { W: PAGE, L: INKLINE, S: '#CFC7B8', C: COVER }, x: mid - 5, y: top };
}
/** A page being turned, right to left: lifting, upright over the crease, settling. */
function turning(mid: number, top: number, step: 0 | 1 | 2): Prop {
  const p = { W: PAGE };
  if (step === 0) return { rows: ['WWW'], palette: p, x: mid + 1, y: top - 1 };
  if (step === 1) return { rows: ['W', 'W'], palette: p, x: mid, y: top - 2 };
  return { rows: ['WWW'], palette: p, x: mid - 3, y: top - 1 };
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
  // Typing at a laptop beside it: the claw nearer the laptop on the keys, its two pincer tips
  // tapping in turn; eyes on the screen; now and then a pause to look it over and blink.
  typing: {
    label: 'Typing',
    fps: 4,
    frames(name) {
      const a = anatomy(name);
      if (!a) return null;
      // The body with its far claw where it rests; the near claw goes to the keyboard.
      const body = erase(a.full, a.right);
      const occupied = new Set(cellsOf(body).map(([x, y]) => `${x},${y}`));
      // The laptop as close as it goes without touching the crab (a column clear of it).
      // The deck may go in front of its feet; nothing else of the laptop touches it.
      const floor = floorOf(body);
      // A column clear of it, unless that makes the pair too wide for the key (the king's legs).
      const place = (gap: boolean): number => {
        const clear = (x: number): boolean =>
          laptopCells(x).every(([cx, cy]) =>
            cy >= floor || (!occupied.has(`${cx},${cy}`) && !(gap && cy < LAPTOP_TOP + LID_ROWS && occupied.has(`${cx - 1},${cy}`))));
        let x = 4;
        while (!clear(x)) x++;
        return x;
      };
      const left = Math.min(...cellsOf(body).map(([x]) => x));
      const span = (x: number): number => x + LAPTOP[0]!.length - left;
      let lx = place(true);
      if (span(lx) > MAX_SPAN) lx = place(false);
      // Crab and laptop together, centred in the key.
      const xs = [left, lx + LAPTOP[0]!.length - 1];
      const dx = Math.round(6 - (Math.min(...xs) + Math.max(...xs)) / 2);
      const ky = LAPTOP_TOP + KEYS_ROW;
      // The claw: an arm from its root to just over the keys, the pincer's two tips over two
      // keys; a tap puts one tip down on its key.
      const [k0, k1] = KEY_COLS.map((c) => lx + c) as [number, number];
      const hand: Cell = [k0, ky - 1];
      const arm = line(a.shoulder.right, hand);
      const claw = (tap: -1 | 0 | 1): Prop[] =>
        limb([...arm, [k0 + 1, ky - 1], [k1, ky - 1], ...(tap < 0 ? [[k0, ky] as Cell] : tap > 0 ? [[k1, ky] as Cell] : [])]);
      const screen = side(name, body, 1);
      const pose = (tap: -1 | 0 | 1, sprite = screen, cursor = true): ExtraFrame => ({
        sprite, dx, dy: 0, dress: body, props: [...laptop(lx, cursor), ...claw(tap)],
      });
      const burst = (n: number): ExtraFrame[] => Array.from({ length: n }, (_, i) => pose(i % 2 === 0 ? -1 : 1));
      const pause = (n: number, sprite = screen): ExtraFrame[] => Array.from({ length: n }, (_, i) => pose(0, sprite, i % 4 < 2));
      const up = lookUp(body);
      return [
        ...burst(8), ...pause(2), ...burst(6), ...pause(4),
        // A look up from the keys, a blink, back to it.
        ...pause(4, up), pose(0, shut(body)), ...pause(3, body),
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

  // Reading: a book held up in both claws, eyes going along the lines, a page turned now and then.
  reading: {
    label: 'Reading',
    fps: 4,
    frames(name, costume) {
      const a = anatomy(name);
      if (!a) return null;
      const body = a.bare;
      const e = findEyes(body)!;
      const mid = Math.round(e.mid);
      // Low in front, over its feet, so the whole body shows above it; a row higher under a
      // hat (which drops the crab a row), so it stays clear of the status word.
      const hat = !!costume && HATS.has(costume);
      const top = Math.max(e.bottom + 1, Math.min(floorOf(body), hat ? 6 : 7));
      const open = book(mid, top);
      // Each claw holding a top corner of the book open, an arm from its root.
      const grip = (from: Cell, x: number, d: number): Prop[] => limb([...line(from, [x + d, top]), [x, top]]);
      const hands = [...grip(a.shoulder.left, mid - 5, -1), ...grip(a.shoulder.right, mid + 5, 1)];
      const s = down(body);
      const l = side(name, s, -1), r = side(name, s, 1);
      const f = (sprite: Sprite, k: number, extra: Prop[] = []): ExtraFrame[] => still(sprite, k, { props: [open, ...extra, ...hands], dress: body });
      const reading = (): ExtraFrame[] => [...f(l, 6), ...f(s, 3), ...f(r, 6)];
      return [
        ...reading(), ...reading(), ...f(s, 2), ...reading(), ...reading(),
        // Turn the page, a blink, start at the top of the next.
        ...f(r, 2), ...f(s, 1, [turning(mid, top, 0)]), ...f(s, 1, [turning(mid, top, 1)]), ...f(s, 1, [turning(mid, top, 2)]),
        ...f(s, 3), ...f(shut(body), 1), ...f(s, 3),
      ];
    },
  },
};
