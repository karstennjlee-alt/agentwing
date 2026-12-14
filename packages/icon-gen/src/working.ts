// Working animations for the pixel mascots: what a crab does while its session is busy. A
// session can work for ten minutes or more, so each is a slow, calm loop with nothing that
// flashes: typing on a laptop, thinking (dots appearing over its head), or reading.
// Every crab keeps its whole body, the same as its resting pose: only its claws move (resting on
// the keys of a laptop beside it, or holding the sides of a book), redrawn as props.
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
// The laptop, a small one in side view on the right of the key: a thin flat base on the floor
// running left to the crab, and from its hinge at the right end the open lid, leaning back
// away from the crab, its screen (the side facing the crab) faintly lit. The crab stands
// right beside the base, its whole body showing, its claws resting on the keyboard's near end.

/** The laptop's art, from its top-left; its bottom row is the base, on the crab's floor. */
const LAPTOP = [
  '........GS',
  '........GS',
  '.......GS.',
  '.......GS.',
  '.......GS.',
  '......GS..',
  '......GS..',
  'BBBBBBBB..',
];
const LAPTOP_PAL = {
  S: '#B3B9C2', // the lid's back
  G: '#9FD4F5', // the screen, faintly lit
  B: '#C4C9D1', // the base
};
/** A key catching the light as the claws tap. */
const GLINT = '#FFF6D8';
/** The furthest right the crab's body may come, in key cells, and the furthest left anything
 *  of it may go; the laptop starts just past the body, but no further right than LAPTOP_MAX. */
const CRAB_RIGHT = 6, SCENE_LEFT = -3, LAPTOP_MAX = 8;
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
  // Typing at a small laptop: the crab on the left right beside it, eyes on the screen, its
  // claws resting on the near end of the keyboard and bobbing in turn, a key glinting under
  // them now and then; every so often it looks round at us and blinks.
  typing: {
    label: 'Typing',
    fps: 4,
    frames(name) {
      const a = anatomy(name);
      if (!a) return null;
      const body = a.bare;
      const xs = cellsOf(body).map(([x]) => x);
      // The crab where it rests, only moved left: its body's right edge on CRAB_RIGHT, its left
      // no further than SCENE_LEFT. A hat drops it a row in the renderer, as at rest.
      const dx = Math.max(CRAB_RIGHT - Math.max(...xs), SCENE_LEFT - Math.min(...xs)), dy = 0;
      // Columns are key cells (props are drawn from the moved sprite, so less ox); rows are the
      // sprite's, so a hat's drop takes the laptop down with the crab.
      const ox = dx;
      // The body's right edge; the laptop's base on the crab's floor, starting just past it;
      // the keys' row just over the base.
      const right = Math.max(...xs) + dx;
      const floor = floorOf(body);
      const lx = Math.min(right + 1, LAPTOP_MAX);
      const laptop: Prop = { rows: LAPTOP, palette: LAPTOP_PAL, x: lx - ox, y: floor - (LAPTOP.length - 1) };
      const keys = floor - 1;
      // Its own right claw from the resting pose, held forward over the keys: the same pixels,
      // moved down beside the body so the claw's foot rests on the keys' row. A claw too big
      // to fit under the screen (the fiddler's), or none at all, is a small round one instead.
      const own = a.right.length >= 3 ? a.right : [];
      const w = own.length ? Math.max(...own.map(([x]) => x)) - Math.min(...own.map(([x]) => x)) + 1 : 0;
      const h = own.length ? Math.max(...own.map(([, y]) => y)) - Math.min(...own.map(([, y]) => y)) + 1 : 0;
      const shape: Cell[] = own.length && w <= 3 && h <= 2 ? own : [[0, 0], [1, 0], [0, 1], [1, 1]];
      const x0 = Math.min(...shape.map(([x]) => x)), y1 = Math.max(...shape.map(([, y]) => y));
      const edge = (y: number): number => (body[y]?.lastIndexOf('X') ?? -1) + dx;
      // The claw with its left edge on x and its foot on row, lifted by `lift` (half a cell is a bob).
      // A one-cell wrist joins it to the body, on the claw's bottom row (the far claw's is
      // hidden behind the near one).
      const claw = (x: number, row: number, lift: number, colour: string, wrist = true): Prop[] => [
        ...shape.map(([cx, cy]): Prop => ({ rows: ['C'], palette: { C: colour }, x: x + cx - x0 - ox, y: row + cy - y1 - lift })),
        ...Array.from({ length: wrist ? Math.max(0, x - edge(row) - 1) : 0 }, (_, i): Prop => ({ rows: ['C'], palette: { C: colour }, x: edge(row) + 1 + i - ox, y: row - lift })),
      ];
      const nearX = edge(keys) + 2, farX = nearX + 2;
      // Eyes on the screen: glancing right, unless that would put an eye on the body's edge.
      const g = side(name, body, 1);
      const look = g.every((r, y) => [...r].every((c, x) => c !== 'E' || solid(g, x + 1, y))) ? g : body;
      // n, f: how far each claw is lifted (half a cell); glint: a key lit just past the claws.
      const pose = (sprite: Sprite, n: number, f: number, glint: number | null = null): ExtraFrame => {
        const props: Prop[] = [laptop];
        if (glint !== null) props.push({ rows: ['W'], palette: { W: GLINT }, x: glint - ox, y: keys });
        props.push(...claw(farX, keys, f, 'dark', false), ...claw(nearX, keys, n, 'body'));
        return { sprite, dx, dy, dress: body, props };
      };
      // Typing: the claws bobbing in turn, near then far, a key glinting on every other far tap.
      const tap = (k: number): ExtraFrame[] =>
        Array.from({ length: k }, (_, i) => (i % 2 ? pose(look, 0, 0.5, i % 4 === 1 ? farX + 2 : null) : pose(look, 0.5, 0)));
      const hold = (sprite: Sprite, k = 1): ExtraFrame[] => Array.from({ length: k }, () => pose(sprite, 0, 0));
      return [
        ...tap(12), ...hold(look, 2), ...tap(10), ...hold(look),
        // A look round at us, a blink, back to it.
        ...hold(body, 3), ...hold(shut(body)), ...hold(body, 2),
        ...tap(14), ...hold(look, 2),
      ];
    },
  },

  // Thinking: "…" one dot at a time over its head (beside it under a hat), eyes up at them.
  thinking: {
    label: 'Thinking',
    fps: 4,
    frames(name, costume) {
      const s = rest(name);
      if (!s) return null;
      const up = lookUp(s);
      const at = dotsAt(name, [s, up, shut(s)], costume);
      const f = (sprite: Sprite, n: number, k = 1): ExtraFrame[] => still(sprite, k, at ? { props: dots(at, n) } : {});
      // The dots go round in about 3 s, twice, then a pause and a blink as before (~9 s in all).
      const cycle = (): ExtraFrame[] => [...f(s, 0, 2), ...f(s, 1, 2), ...f(up, 2, 2), ...f(up, 3, 5), ...f(s, 3, 2)];
      return [...cycle(), ...cycle(), ...f(s, 0, 4), blinkAt(s), blinkAt(s), ...f(s, 0, 4)];
    },
  },

  // Reading: a book held up in both claws, eyes going along the lines, a page turned every ~9 s.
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
      // Turn the page, start at the top of the next.
      const turn = (): ExtraFrame[] => [
        ...f(r, 2), ...f(s, 1, [turning(mid, top, 0)]), ...f(s, 1, [turning(mid, top, 1)]), ...f(s, 1, [turning(mid, top, 2)]), ...f(s, 3),
      ];
      // A page every ~9 s: two in the loop, a blink after the first.
      return [...reading(), ...reading(), ...turn(), ...f(shut(body), 1), ...f(s, 2), ...reading(), ...reading(), ...turn()];
    },
  },
};
