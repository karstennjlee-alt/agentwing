// Working animations for the pixel mascots: what a crab does while its session is busy. A
// session can work for ten minutes or more, so each is a slow, calm loop with nothing that
// flashes: typing on a laptop, thinking (dots appearing over its head), or reading.
// Every crab keeps its whole body, the same as its resting pose: only its claws move (round the
// sides of a laptop it sits behind, or to the sides of a book), redrawn as props.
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
// The laptop, seen from behind: the crab sits behind it facing us, so we see the back of the
// open lid (a plain silver shell with a small dot in the middle) hiding its lower body, the
// hinge along the lid's foot, and a slice of the base below. The screen faces the crab: its
// light tints the face just over the lid. The claws come round the sides to the keyboard.

/** The lid's half-width (the lid is 2·LID_HALF + 1 columns), and the base's, a column wider. */
const LID_HALF = 5;
/** The rows the lid's top may sit on: just under the eyes, but never higher than row 4 (the lid
 *  then hides less than half the crab) nor lower than row 5 (it would be too thin to read). */
const LID_TOP = { min: 4, max: 5 };
/** The lid's foot (the hinge) is the sprite's floor row or the one under it; the base is under that. */
const HINGE = 7;
const LID_PAL = {
  O: '#767D89', // the shell's rim
  L: '#A8ECFA', // the rim's top edge, lit by the screen behind it
  S: '#C4C9D1', // the shell
  M: '#F7F9FC', // the dot in the middle
  D: '#4A505A', // the hinge
  B: '#B3B9C2', // the base
  b: '#757C87', // the base's ends
};
/** The screen's light on the face: cyan, see-through, so the crab's own colour shows. */
const GLOW = { G: 'rgba(110, 230, 255, 0.3)' };

/** The lid's back from row `top` to the hinge, centred on column `cx`, and the base under it. */
function lidBack(cx: number, top: number, hinge: number): Prop[] {
  const w = 2 * LID_HALF + 1;
  const h = hinge - top + 1;
  // A rim all round with rounded top corners (its top edge lit by the screen), the shell plain
  // inside, the hinge along the foot.
  const rows = Array.from({ length: h }, (_, j) =>
    j === 0 ? `.${'L'.repeat(w - 2)}.` : j === h - 1 ? `O${'D'.repeat(w - 2)}O` : `O${'S'.repeat(w - 2)}O`);
  // The dot, in the middle of the shell.
  const mj = Math.max(1, Math.floor((h - 1) / 2));
  rows[mj] = `${rows[mj]!.slice(0, LID_HALF)}M${rows[mj]!.slice(LID_HALF + 1)}`;
  return [
    { rows, palette: LID_PAL, x: cx - LID_HALF, y: top },
    { rows: [`b${'B'.repeat(w)}b`], palette: LID_PAL, x: cx - LID_HALF - 1, y: hinge + 1 },
  ];
}

/** The screen's light on the row of the face just over the lid; the eyes stay dark. */
function glow(body: Sprite, cx: number, top: number): Prop[] {
  const out: Prop[] = [];
  for (let x = cx - LID_HALF + 1; x <= cx + LID_HALF - 1; x++)
    if (body[top - 1]?.[x] === 'X') out.push({ rows: ['G'], palette: GLOW, x, y: top - 1 });
  return out;
}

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
  // Typing at a laptop seen from behind: the crab peeks over the lid with the screen's light on
  // its face, both claws round the sides on the keys, tapping in turn (left, right, both) with
  // short pauses; now and then a longer one to look up and blink.
  typing: {
    label: 'Typing',
    fps: 4,
    frames(name, costume) {
      const a = anatomy(name);
      if (!a) return null;
      const body = a.bare;
      const e = findEyes(body)!;
      // The lid's top just under the eyes; a crab whose eyes sit low rises to see over it. The
      // lid comes down to the row under the feet, so the whole scene rises a row to keep the base
      // clear of the status word; under a hat (which drops the crab a row, and needs the room
      // above) it stays put and the lid is a row shorter instead, its base as low as the book's.
      const hat = !!costume && HATS.has(costume);
      const top = Math.max(LID_TOP.min, Math.min(LID_TOP.max, e.bottom + 1));
      const dy = Math.min(0, top - (e.bottom + 1)) - (hat ? 0 : 1);
      const foot = HINGE + (hat ? 0 : 1);
      // The laptop centred on the body; crab and laptop together centred in the key.
      const xs = cellsOf(body).map(([x]) => x);
      const cx = Math.round((Math.min(...xs) + Math.max(...xs)) / 2);
      const dx = 6 - cx;
      // Props move with the sprite: the lid's rows on the crab's own (risen) rows.
      const lt = top - dy - (hat ? 0 : 1);
      const hinge = foot - dy - (hat ? 0 : 1);
      const lid = lidBack(cx, lt, hinge);
      // Each claw, its own shape from the resting pose, just outside the lid's edge with its foot
      // on the lid's last row (the keys are behind it); a tap puts it down on the base. A mascot
      // without claws gets a small round hand.
      const hand = (cells: Cell[], d: -1 | 1, tap: boolean): Cell[] => {
        const own: Cell[] = cells.length ? pincer(cells) : [[0, 0], [1, 0], [0, 1], [1, 1]];
        const cxs = own.map(([x]) => x), cys = own.map(([, y]) => y);
        const inner = d < 0 ? Math.max(...cxs) : Math.min(...cxs);
        const ox = cx + d * (LID_HALF + 1) - inner, oy = hinge - 1 + (tap ? 1 : 0) - Math.max(...cys);
        return own.map(([x, y]): Cell => [x + ox, y + oy]);
      };
      const glowing = glow(body, cx, lt);
      const pose = (sprite: Sprite, l: boolean, r: boolean): ExtraFrame => ({
        sprite, dx, dy, dress: body, props: [...glowing, ...lid, ...limb([...hand(a.left, -1, l), ...hand(a.right, 1, r)])],
      });
      // A beat: L left, R right, B both, . neither (claws resting on the keys).
      const beats = (s: string, sprite = body): ExtraFrame[] =>
        [...s].map((c) => pose(sprite, c === 'L' || c === 'B', c === 'R' || c === 'B'));
      const up = lookUp(body);
      return [
        ...beats('LRLRB.LRLRLB..'), ...beats('RLRLB.LRRLB...'),
        // A look up from the keys, a blink, back to it.
        ...beats('....', up), ...beats('.', shut(body)), ...beats('..'),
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
