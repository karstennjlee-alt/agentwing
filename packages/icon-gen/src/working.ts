// Working animations for the pixel mascots: what a crab does while its session is busy. A
// session can work for ten minutes or more, so each is a slow, calm loop with nothing that
// flashes: typing on a laptop, thinking (dots appearing over its head), or reading.
// Every crab keeps its whole body, the same as its resting pose: only its claws move (reaching onto
// the keys of a laptop beside it, or to the sides of a book), redrawn as props.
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

/** A claw without the loose bits of arm that joined it to the body: its biggest piece. */
function pincer(cells: Cell[]): Cell[] {
  const left = new Set(cells.map(([x, y]) => `${x},${y}`));
  let best: Cell[] = [];
  for (const start of cells) {
    if (!left.delete(`${start[0]},${start[1]}`)) continue;
    const piece: Cell[] = [start];
    for (let i = 0; i < piece.length; i++) {
      const [x, y] = piece[i]!;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (left.delete(`${x + a},${y + b}`)) piece.push([x + a, y + b]);
    }
    if (piece.length > best.length) best = piece;
  }
  return best;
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
// The laptop, seen from behind at an angle (a three-quarter rear view): it sits on the left of
// the key, its open lid turned away from us so we see the lid's back, a plain silver slab
// receding to the right (its near edge tall, its far edge short, a lit edge showing its
// thickness), and past it, to the right, the keyboard deck in perspective: dark keys on a
// silver base whose front edge shows its layers. The crab sits on the right facing it, both
// claws reaching onto the keys.

/** The scene is drawn in key cells, where the sprite's own 13×8 box is columns 0–12, rows 0–7
 *  (the key shows about five more on each side). The laptop's art starts at column -4, row -2:
 *  the lid on the left, the deck to its right, running on under the crab. */
const LAPTOP_X = -4, LAPTOP_Y = -2;
const LAPTOP = [
  '.....................', // -2
  'HOOO.................', // -1
  'HSSSOOL..............', //  0
  'HSSSSSL..............', //  1
  '.HSSSSTL.............', //  2
  '.HSSMSTL.............', //  3
  '.HSSSSTLBBBBBBBBBBB..', //  4
  '..HSSSTLKkKkKkKkKkBB.', //  5
  '..HSSSTLBKkKkKkKkKkB.', //  6
  '..HHSSTLBBKkKkKkKkKkB', //  7
  '...HHOOOEEEEEEEEEEEEE', //  8
  '........FFFFFFFFFFFFF', //  9
];
const LAPTOP_PAL = {
  O: '#7C838F', // the lid's rim
  S: '#C4C9D1', // the lid's back
  H: '#E8ECF1', // the lid's near edge, catching the light
  L: '#DADFE6', // the lid's far edge: its thickness
  M: '#99A0AB', // the plain mark in the middle of the lid
  B: '#B3B9C2', // the deck
  K: '#3B4048', // the keys
  k: '#5B616B', // the keys, every other one
  T: '#B2B8C1', // the lid's back, further off
  E: '#E1E5EA', // the deck's front edge
  F: '#8A919C', // and its underside
};
/** The keys' top row, in key cells (the deck's back edge is the row over it). */
const KEYS_TOP = 5;
/** The crab's floor (hidden behind the deck), its head's right edge, and the furthest right
 *  anything of it may go, in key cells. */
const CRAB_FLOOR = 5, CRAB_RIGHT = 15, SCENE_RIGHT = 16;
/** The claws' right edges on the keys, in key cells: the one reaching furthest, the other. */
const CLAW_X = [6, 10] as const;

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
  // Typing at a laptop seen from behind at an angle: the laptop on the left, the crab on the
  // right behind its keyboard, eyes on the screen, both arms reaching onto the keys and the
  // claws tapping in turn (left, right, both) with short pauses; now and then a longer one to
  // look round at us and blink.
  typing: {
    label: 'Typing',
    fps: 4,
    frames(name, costume) {
      const a = anatomy(name);
      if (!a) return null;
      // A crab that faces right at rest (the hermit, its shell behind it) turns round to face
      // the laptop: its body and claws mirrored.
      const turn = name === 'crab-hermit';
      const mirror = (cs: Cell[]): Cell[] => cs.map(([x, y]): Cell => [12 - x, y]);
      const body = turn ? a.bare.map((row) => [...row].reverse().join('')) : a.bare;
      const [left, right] = turn ? [mirror(a.right), mirror(a.left)] : [a.left, a.right];
      const xs = cellsOf(body).map(([x]) => x);
      // The crab on the right, its floor behind the deck: its head's right edge on CRAB_RIGHT
      // (a wide crab's legs no further than SCENE_RIGHT), its top clear of the title. A hat
      // drops the crab a row in the renderer, and here another if the hat needs the room; the
      // laptop stays put (its props' offset takes the drop back).
      const e = findEyes(body)!;
      const head = cellsOf(body).filter(([, y]) => y >= e.top && y <= e.bottom).map(([x]) => x);
      const hat = !!costume && HATS.has(costume);
      const top = body.findIndex((row) => row.includes('X'));
      const dx = Math.min(CRAB_RIGHT - Math.max(...head), SCENE_RIGHT - Math.max(...xs));
      const dy = Math.max(CRAB_FLOOR - floorOf(body), (hat ? -1 : -2) - top);
      // Key cells to the props' cells (the sprite's): less the crab's offset, and the hat's drop.
      const ox = dx, oy = dy + (hat ? 1 : 0);
      const laptop: Prop = { rows: LAPTOP, palette: LAPTOP_PAL, x: LAPTOP_X - ox, y: LAPTOP_Y - oy };
      // A claw on the keys: the tips of its own claw from the resting pose (the top two rows,
      // turned down onto the keys; the right claw turned to point left too), or a small round
      // hand for a mascot without claws; its right edge on column `x`, its foot on row `foot`.
      const claw = (from: Cell[], flip: boolean, x: number, foot: number): Cell[] => {
        const own: Cell[] = from.length ? pincer(from) : [[0, 0], [1, 0], [0, 1], [1, 1]];
        const up = Math.min(...own.map(([, cy]) => cy));
        const tips = own.filter(([, cy]) => cy <= up + 1).map(([cx, cy]): Cell => [flip ? -cx : cx, 2 * up + 1 - cy]);
        const hi = Math.max(...tips.map(([cx]) => cx));
        return tips.map(([cx, cy]): Cell => [x - (hi - cx), foot - (up + 1 - cy)]);
      };
      // Its arm: from the body's side along the deck's back edge to the claw's top corner.
      const reach = KEYS_TOP - 1;
      const side0 = body[reach - oy]?.indexOf('X') ?? -1;
      const shoulder: Cell = [side0 < 0 ? CLAW_X[1] + 1 : side0 + ox - 1, reach];
      const arm = (from: Cell, c: Cell[]): Cell[] => {
        const t = Math.min(...c.map(([, cy]) => cy));
        return line(from, [Math.max(...c.filter(([, cy]) => cy === t).map(([cx]) => cx)) + 1, t]);
      };
      // Key cells → props, in the agent's colour; an arm crossing the body over the deck is
      // just the body there.
      const paint = (cs: Cell[]): Prop[] => cs.flatMap(([kx, ky]): Prop[] =>
        ky < reach && solid(body, kx - ox, ky - oy) ? [] : [{ rows: ['C'], palette: { C: 'body' }, x: kx - ox, y: ky - oy }]);
      // Eyes on the screen: glancing left, unless that would put an eye on the body's edge.
      const g = side(name, body, -1);
      const look = g.every((r, y) => [...r].every((c, x) => c !== 'E' || solid(g, x - 1, y))) ? g : body;
      // The left claw reaches furthest, along the deck's back edge; the right one is a row
      // nearer us. A tap puts a claw down a row.
      const pose = (sprite: Sprite, l: boolean, r: boolean): ExtraFrame => {
        const lc = claw(left, false, CLAW_X[0], KEYS_TOP + (l ? 1 : 0));
        const rc = claw(right, !turn, CLAW_X[1], KEYS_TOP + 1 + (r ? 1 : 0));
        const arms = [...arm(shoulder, lc), ...arm([Math.max(shoulder[0] + 2, CLAW_X[1] + 1), reach], rc)];
        return { sprite, dx, dy, dress: body, props: [laptop, ...paint([...arms, ...lc, ...rc])] };
      };
      // A beat: L left, R right, B both, . neither (claws resting on the keys).
      const beats = (s: string, sprite = look): ExtraFrame[] =>
        [...s].map((c) => pose(sprite, c === 'L' || c === 'B', c === 'R' || c === 'B'));
      return [
        ...beats('LRLRB.LRLRLB..'), ...beats('RLRLB.LRRLB...'),
        // A look round at us, a blink, back to it.
        ...beats('...', body), ...beats('.', shut(body)), ...beats('.', body), ...beats('..'),
        ...beats('LRLRB.RLRLLRB..'), ...beats('LRB.LRLRB....'),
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
