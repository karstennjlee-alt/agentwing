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
// The laptop, a small one seen from behind at an angle (a three-quarter rear view): it sits on
// the right of the key, its open lid turned away from us so we see the lid's back, a plain
// silver slab receding to the left (its near edge tall, its far edge short, a lit edge showing
// its thickness), and from its hinge the keyboard deck, a thin slanted strip running left
// towards the crab with a row of dark keys. The crab stands on the left, its whole body
// showing, facing it, both claws reaching onto the keys.

/** The scene is drawn in key cells, where the sprite's own 13×8 box is columns 0–12, rows 0–7
 *  (the key shows about five more on each side). The laptop's art starts at LAPTOP_X, LAPTOP_Y. */
const LAPTOP_X = 7, LAPTOP_Y = 1;
const LAPTOP = [
  '........OOH', // 1
  '......LOSSH', // 2
  '......LSSSH', // 3
  '......LSMSH', // 4
  '......LSSSH', // 5
  '..BBBBLSSH.', // 6
  '.BKBKBKOOH.', // 7
  'EEEEEEEEEE.', // 8
];
const LAPTOP_PAL = {
  O: '#7C838F', // the lid's rim
  S: '#C4C9D1', // the lid's back
  H: '#E8ECF1', // the lid's near edge, catching the light
  L: '#DADFE6', // the lid's far edge: its thickness
  M: '#99A0AB', // the plain mark in the middle of the lid
  B: '#B3B9C2', // the deck
  K: '#3B4048', // the keys
  E: '#8A919C', // the deck's front edge
};
/** The keys' row, in key cells. */
const KEYS = 7;
/** The furthest right the crab's body may come, in key cells (the deck starts past it), and
 *  the furthest left anything of it may go. */
const CRAB_RIGHT = 4, SCENE_LEFT = -4;
/** The claws' left edges on the keys, in key cells: the near one, the far one. */
const CLAW_X = [8, 11] as const;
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
  // Typing at a small laptop seen from behind at an angle: the crab on the left, facing the
  // laptop on its right, eyes on the screen, both arms reaching onto the keys and the claws
  // tapping in turn (near, far, both) with short pauses; now and then a longer one to look
  // round at us and blink.
  typing: {
    label: 'Typing',
    fps: 4,
    frames(name, costume) {
      const a = anatomy(name);
      if (!a) return null;
      const body = a.bare;
      const xs = cellsOf(body).map(([x]) => x);
      // The crab where it rests, only moved left: its body's right edge on CRAB_RIGHT, its
      // left no further than SCENE_LEFT. A hat drops it a row in the renderer, as at rest.
      const dx = Math.max(CRAB_RIGHT - Math.max(...xs), SCENE_LEFT - Math.min(...xs)), dy = 0;
      const hat = !!costume && HATS.has(costume);
      // Key cells to the props' cells (the sprite's): less the crab's offset, and the hat's drop.
      const ox = dx, oy = dy + (hat ? 1 : 0);
      const laptop: Prop = { rows: LAPTOP, palette: LAPTOP_PAL, x: LAPTOP_X - ox, y: LAPTOP_Y - oy };
      // A claw on the keys: the tips of the crab's right claw from the resting pose (the top
      // two rows, turned down onto the keys), or a small round hand for a mascot without
      // claws (or with a claw of a pixel or two); its left edge on column `x`, its foot on row
      // `foot`.
      const mine = a.right.length ? pincer(a.right) : pincer(a.left).map(([x, y]): Cell => [-x, y]);
      const own: Cell[] = mine.length >= 3 ? mine : [[0, 0], [1, 0], [0, 1], [1, 1]];
      const up = Math.min(...own.map(([, cy]) => cy));
      const tips = own.filter(([, cy]) => cy <= up + 1).map(([cx, cy]): Cell => [cx, 2 * up + 1 - cy]);
      const lo = Math.min(...tips.map(([cx]) => cx));
      const claw = (x: number, foot: number): Cell[] => tips.map(([cx, cy]): Cell => [x + cx - lo, foot - (up + 1 - cy)]);
      // The arms leave the body's right side, the far one a row above the near one, each running
      // to its claw's top-left corner.
      const edge = (ky: number): number => body[ky - oy]?.lastIndexOf('X') ?? -1;
      const shoulderAt = (ky: number): Cell => [Math.max(edge(ky), 0) + ox + 1, ky];
      const near = shoulderAt(KEYS - 2), far = shoulderAt(KEYS - 3);
      const arm = (from: Cell, c: Cell[]): Cell[] => {
        const t = Math.min(...c.map(([, cy]) => cy));
        return line(from, [Math.min(...c.filter(([, cy]) => cy === t).map(([cx]) => cx)) - 1, t]);
      };
      const paint = (cs: Cell[], colour = 'body'): Prop[] => cs.map(([kx, ky]): Prop => ({ rows: ['C'], palette: { C: colour }, x: kx - ox, y: ky - oy }));
      // Eyes on the screen: glancing right, unless that would put an eye on the body's edge.
      const g = side(name, body, 1);
      const look = g.every((r, y) => [...r].every((c, x) => c !== 'E' || solid(g, x + 1, y))) ? g : body;
      // The near claw on the keys' row, the far one on the deck's back edge; a tap puts a claw
      // down a row.
      const pose = (sprite: Sprite, n: boolean, f: boolean): ExtraFrame => {
        const nc = claw(CLAW_X[0], KEYS - 1 + (n ? 1 : 0));
        const fc = claw(CLAW_X[1], KEYS - 2 + (f ? 1 : 0));
        return { sprite, dx, dy, dress: body, props: [laptop, ...paint([...arm(far, fc), ...fc], 'dark'), ...paint([...arm(near, nc), ...nc])] };
      };
      // A beat: N near claw, F far claw, B both, . neither (claws resting over the keys).
      const beats = (s: string, sprite = look): ExtraFrame[] =>
        [...s].map((c) => pose(sprite, c === 'N' || c === 'B', c === 'F' || c === 'B'));
      return [
        ...beats('NFNFB.NFNFNB..'), ...beats('FNFNB.NFFNB...'),
        // A look round at us, a blink, back to it.
        ...beats('...', body), ...beats('.', shut(body)), ...beats('.', body), ...beats('..'),
        ...beats('NFNFB.FNFNNFB..'), ...beats('NFB.NFNFB....'),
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
