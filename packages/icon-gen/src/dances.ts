// Dances for the crab mascots: the noodle (the default), the swivel, the moonwalk, the robot, a disco point, the sprinkler and a
// victory dance for a finished task. Each crab is built from a kit: its torso standing and
// squatting (arms removed), plus its own way of holding each arm pose. Arm pixels that reach
// outside the 13×8 sprite, and anything the crab wears or holds (a fedora, shades, a party
// hat, an antenna, a disco ball, water, confetti), come back as props drawn with the sprite.
import { BABY, CRAB_PARTS, FIDDLER, flip, HERMIT_CLAW, KING, type Px, SLEEPY, type Sprite } from './sprites';

/** Extra pixels drawn with the sprite, in sprite-pixel units relative to the sprite's top-left
 *  (may extend up to 3 px outside the 13×8 box on any side). `rows` use single chars mapped by
 *  `palette` to CSS colours; '.' is transparent; the special colour 'body' means the agent's colour. */
export interface Prop {
  rows: string[];
  palette: Record<string, string>;
  x: number;
  y: number;
}
export interface ExtraFrame {
  sprite: Sprite;
  dx: number;
  dy: number;
  beat?: 'pop' | 'down' | 'up';
  props?: Prop[];
  /** The pose a costume is fitted to, when not the sprite (eyes glancing shouldn't slide a hat). */
  dress?: Sprite;
  /** Feet on the floor though the sprite is lifted (it stands on longer legs). */
  planted?: boolean;
}
export interface Dance {
  label: string;
  bpm: number;
  framesPerBeat: number;
  /** null → mascot not supported (falls back). */
  frames(mascot: string): ExtraFrame[] | null;
}

// ---------------------------------------------------------------------------------------------
// Kits

type Cell = readonly [number, number];
/** How an arm is held. Drawn for the crab's left (the viewer's left); the right is the mirror. */
type Arm =
  | 'tuck' // tucked away (none)
  | 'out' // the crab's resting claw
  | 'up' // raised beside the head
  | 'low' // hanging low by the hip
  | 'hip' // claw on the hip, elbow out
  | 'head' // claw resting on top of the head (or hat)
  | 'mouth' // claw held in front of the mouth
  | 'elbowUp' // robot: upper arm level, forearm straight up
  | 'elbowDown' // robot: upper arm level, forearm straight down
  | 'point' // disco: straight up and out, diagonally
  | 'pointDown' // disco: down and out, diagonally
  | 'sweep' // swivel: swung out low, at a shallow angle
  | 'reach' // swivel: stretched up and out, at a shallow angle
  | 'wing' // swivel: elbow out level with the shoulder (the forearm is a prop)
  | 'out1' // sprinkler: arm pointing out, foreshortened…
  | 'out2'
  | 'out3'; // …to full length
type Legs = 'stand' | 'squat' | 'walkA' | 'walkB' | 'tiptoe' | Footwork;
/** The noodle's footwork: a foot thrown wide, that foot kicked up off the other leg, or the
 *  ankles rolled in (rolled out is the squat's legs). */
type Footwork = 'lungeL' | 'lungeR' | 'kickL' | 'kickR' | 'ankles';
/** How a claw ends on the generic (robot, disco, sprinkler) arms. */
type Tip = 'nip' | 'pincer' | 'hook' | 'fist' | 'none';

interface Kit {
  stand: Sprite;
  squat: Sprite;
  legs: Record<Legs, string>;
  /** The crab's own arm poses (left arm); generic poses are built from `shoulder`. */
  arms: Partial<Record<Arm, readonly Cell[]>>;
  /** The first arm pixel next to the body at shoulder height (left side). */
  shoulder: Cell;
  tip: Tip;
  /** Top row of the head and its first/last column (standing). */
  head: { row: number; x0: number; x1: number };
  /** Top eye row and how many rows the eyes take (standing), and the left eye's column when
   *  it isn't 4 (the shades are fitted to it). */
  eyes: { row: number; h: number; x?: number };
  /** One-armed crabs (the hermit, whose shell is on its left): no left arm at all. */
  noLeft?: boolean;
  /** A right arm unlike the left (the fiddler's big claw), drawn mirrored like the left's. */
  right?: { arms: Partial<Record<Arm, readonly Cell[]>>; tip: Tip; shoulder?: Cell };
}

const WIDE_LEGS: Record<Legs, string> = {
  stand: '..X.X...X.X..',
  squat: '.X..X...X..X.',
  walkA: '...XX...X.X..',
  walkB: '..X.X...XX...',
  tiptoe: '.....X.X.....',
  lungeL: 'XX..X...X.X..',
  lungeR: '..X.X...X..XX',
  kickL: 'XX......X.X..',
  kickR: '..X.X......XX',
  ankles: '...XX...XX...',
};
const NARROW_LEGS: Record<Legs, string> = {
  stand: '...X.X.X.X...',
  squat: '.X..X...X..X.',
  walkA: '....XX.X.X...',
  walkB: '...X.X.XX....',
  tiptoe: '.....X.X.....',
  lungeL: '.XX..X.X.X...',
  lungeR: '...X.X.X..XX.',
  kickL: '.XX....X.X...',
  kickR: '...X.X....XX.',
  ankles: '....XX.XX....',
};

const KITS: Record<string, Kit> = {
  crab: {
    stand: [
      '...XXXXXXX...',
      '..XXXXXXXXX..',
      '..XXEXXXEXX..',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '..X.X...X.X..',
    ],
    squat: [
      '.............',
      '...XXXXXXX...',
      '..XXXXXXXXX..',
      '..XXEXXXEXX..',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '.X..X...X..X.',
    ],
    legs: WIDE_LEGS,
    arms: {
      out: [[0, 3], [1, 3], [0, 4], [1, 4]],
      up: [[0, 0], [0, 1], [0, 2], [1, 2]],
      low: [[1, 5], [0, 5], [0, 6]],
      hip: [[1, 4], [0, 5], [1, 6]],
      head: [[1, 2], [1, 1], [1, 0], [2, -1], [3, -1]],
    },
    shoulder: [1, 3],
    tip: 'nip',
    head: { row: 0, x0: 3, x1: 9 },
    eyes: { row: 2, h: 2 },
  },
  'crab-alt': {
    stand: [
      '.............',
      '.............',
      '...XXXXXXX...',
      '..XXEXXXEXX..',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      '...X.X.X.X...',
    ],
    squat: [
      '.............',
      '.............',
      '.............',
      '...XXXXXXX...',
      '..XXEXXXEXX..',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '.X..X...X..X.',
    ],
    legs: NARROW_LEGS,
    arms: {
      out: [[1, 4], [0, 3], [1, 3], [0, 5], [1, 5]],
      up: [[0, 0], [2, 0], [0, 1], [1, 1], [2, 1], [1, 2], [1, 3]],
      low: [[1, 5], [0, 4], [0, 5], [0, 6]],
      hip: [[1, 4], [0, 5], [1, 6], [2, 6]],
      head: [[1, 3], [1, 2], [1, 1], [2, 0], [0, 0]],
    },
    shoulder: [1, 4],
    tip: 'pincer',
    head: { row: 2, x0: 3, x1: 9 },
    eyes: { row: 3, h: 2 },
  },
  'crab-stalk': {
    stand: [
      '..XX.....XX..',
      '...X.....X...',
      '..XXXXXXXXX..',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
    squat: [
      '.............',
      '..XX.....XX..',
      '...X.....X...',
      '..XXXXXXXXX..',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      '.X..X...X..X.',
    ],
    legs: WIDE_LEGS,
    arms: {
      out: [[0, 3], [0, 4], [1, 4]],
      up: [[0, 0], [0, 1], [0, 2], [1, 2]],
      low: [[1, 5], [0, 5], [0, 6]],
      hip: [[1, 4], [0, 5], [1, 6], [2, 6]],
      head: [[1, 3], [1, 2], [1, 1], [1, 0]],
    },
    shoulder: [1, 4],
    tip: 'hook',
    head: { row: 2, x0: 4, x1: 8 }, // between the eyestalks
    eyes: { row: 3, h: 1 },
  },
  'crab-fists': {
    stand: [
      '.............',
      '...XXXXXXX...',
      '..XXEXXXEXX..',
      '..XXEXXXEXX..',
      '...XXXXXXX...',
      '...XXXXXXX...',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
    squat: [
      '.............',
      '.............',
      '...XXXXXXX...',
      '..XXEXXXEXX..',
      '..XXEXXXEXX..',
      '...XXXXXXX...',
      '...XXXXXXX...',
      '.X..X...X..X.',
    ],
    legs: WIDE_LEGS,
    arms: {
      out: [[1, 3], [0, 4], [1, 4], [0, 5], [1, 5]],
      up: [[0, 0], [1, 0], [0, 1], [1, 1], [1, 2]],
      low: [[2, 4], [0, 5], [1, 5], [0, 6], [1, 6]],
      hip: [[1, 4], [2, 4], [1, 5], [2, 5]],
      head: [[1, 2], [1, 1], [1, 0], [2, 0], [1, -1], [2, -1]],
    },
    shoulder: [1, 3],
    tip: 'fist',
    head: { row: 1, x0: 3, x1: 9 },
    eyes: { row: 2, h: 2 },
  },
  // The round crab dances a row lower than it rests, so its claws have room to go up.
  'crab-round': {
    stand: [
      '.............',
      '....XXXXX....',
      '..XXXXXXXXX..',
      '.XXXEEXEEXXX.',
      '.XXXEEXEEXXX.',
      '.XXXXXXXXXXX.',
      '..XXXXXXXXX..',
      '...X.X.X.X...',
    ],
    squat: [
      '.............',
      '.............',
      '....XXXXX....',
      '.XXXXXXXXXXX.',
      '.XXXEEXEEXXX.',
      '.XXXEEXEEXXX.',
      '..XXXXXXXXX..',
      '.X..X...X..X.',
    ],
    legs: NARROW_LEGS,
    arms: {
      out: [[0, 4], [0, 3]],
      up: [[0, 0], [0, 1], [0, 2], [1, 2]],
      low: [[0, 5], [0, 6], [1, 6]],
      hip: [[0, 5], [1, 6]],
      head: [[1, 2], [1, 1], [2, 0], [3, 0]],
    },
    shoulder: [0, 4],
    tip: 'none',
    head: { row: 1, x0: 4, x1: 8 },
    eyes: { row: 3, h: 2 },
  },
  ...newCrabKits(),
};

/** Kits for the crabs built from parts (sprites.ts CRAB_PARTS): the same torsos and claws
 *  their sprites use. */
function newCrabKits(): Record<string, Kit> {
  const P = CRAB_PARTS;
  // Claws given in absolute pixels on the right side, as a left arm to be mirrored.
  const asLeft = (cells: readonly Px[]): Cell[] => flip(cells);
  const big = FIDDLER.big;
  const lift = (cells: readonly Cell[], by: number): Cell[] => cells.map(([x, y]) => [x, y - by] as const);
  return {
    'crab-hermit': {
      ...P['crab-hermit']!,
      legs: NARROW_LEGS,
      arms: {
        out: asLeft(HERMIT_CLAW.out),
        up: asLeft(HERMIT_CLAW.up),
        low: asLeft([[11, 5], [12, 6], [12, 7]]),
        hip: asLeft([[12, 4], [12, 5], [11, 6]]),
        head: asLeft([[12, 1], [12, 0], [11, -1], [10, -1]]),
      },
      shoulder: [0, 4],
      tip: 'nip',
      head: { row: 1, x0: 7, x1: 11 },
      eyes: { row: 2, h: 2, x: 7 },
      noLeft: true,
    },
    'crab-fiddler': {
      ...P['crab-fiddler']!,
      legs: { stand: '..X.X.X.X....', squat: '.X.X...X.X...', walkA: '...XX.X.X....', walkB: '..X.X.XX.....', tiptoe: '....X.X......', lungeL: 'XX..X.X.X....', lungeR: '..X.X.X..XX..', kickL: 'XX....X.X....', kickR: '..X.X....XX..', ankles: '...XX.XX.....' },
      arms: {
        out: FIDDLER.small.out,
        up: FIDDLER.small.up,
        low: FIDDLER.small.low,
        hip: [[1, 5], [0, 5]],
        head: FIDDLER.small.head,
      },
      right: {
        arms: {
          out: asLeft(big.up),
          up: lift(asLeft(big.up), 1),
          low: asLeft(big.low),
          hip: asLeft(big.low),
          head: asLeft([[9, 3], [9, 2], [9, 1], [9, 0], [8, -1], [7, -1], [6, -1], [5, -1], [9, -1]]),
        },
        tip: 'fist',
        shoulder: [3, 4],
      },
      shoulder: [1, 4],
      tip: 'nip',
      head: { row: 1, x0: 3, x1: 7 },
      eyes: { row: 2, h: 2, x: 3 },
    },
    'crab-baby': {
      ...P['crab-baby']!,
      legs: NARROW_LEGS,
      arms: { out: BABY.out, up: BABY.up, low: BABY.low, hip: [[2, 5], [1, 5], [1, 6]], head: BABY.head },
      shoulder: [2, 4],
      tip: 'pincer',
      head: { row: 3, x0: 4, x1: 8 },
      eyes: { row: 4, h: 2 },
    },
    'crab-king': {
      ...P['crab-king']!,
      legs: { stand: 'X...........X', squat: 'X...X...X...X', walkA: '.X..........X', walkB: 'X..........X.', tiptoe: '.....X.X.....', lungeL: 'XX..........X', lungeR: 'X..........XX', kickL: 'XX......X....', kickR: '....X......XX', ankles: '..X.......X..' },
      arms: { out: KING.out, up: lift(KING.out, 2), low: KING.low, hip: [[2, 2], [1, 3]], head: [[2, 1], [2, 0], [3, -1], [4, -1]] },
      shoulder: [2, 2],
      tip: 'pincer',
      head: { row: 0, x0: 3, x1: 9 },
      eyes: { row: 2, h: 2 },
    },
    'crab-sleepy': {
      ...P['crab-sleepy']!,
      legs: { stand: '..X.X.X.X.X..', squat: '.X..X...X..X.', walkA: '...XX.X.X.X..', walkB: '..X.X.X.XX...', tiptoe: '.....X.X.....', lungeL: 'XX..X.X.X.X..', lungeR: '..X.X.X.X..XX', kickL: 'XX....X.X.X..', kickR: '..X.X.X....XX', ankles: '...XX.X.XX...' },
      arms: { out: SLEEPY.out, up: SLEEPY.up, low: SLEEPY.low, hip: [[1, 5], [0, 6]], head: SLEEPY.head },
      shoulder: [1, 5],
      tip: 'hook',
      head: { row: 1, x0: 3, x1: 9 },
      eyes: { row: 2, h: 1 },
    },
  };
}

/** The claw at the end of a generic arm whose last segment ran from `prev` to `end`. */
function tipCells(tip: Tip, prev: Cell, end: Cell): Cell[] {
  const d: Cell = [end[0] - prev[0], end[1] - prev[1]];
  const [x, y] = end;
  const diagonal = d[0] !== 0 && d[1] !== 0;
  switch (tip) {
    case 'none':
      return [];
    case 'nip': // a second pixel beside the end: a chunky claw
      return [diagonal ? [x + d[0], y] : d[0] === 0 ? [x - 1, y] : [x, y - 1]];
    case 'hook': // curls up (or outward when the arm is vertical)
      return [diagonal ? [x, y + d[1]] : d[0] === 0 ? [x - 1, y + d[1]] : [x + d[0], y - 1]];
    case 'pincer': // two prongs: a fork
      return diagonal
        ? [[x + d[0], y], [x, y + d[1]]]
        : d[0] === 0
          ? [[x - 1, y + d[1]], [x + 1, y + d[1]]]
          : [[x + d[0], y - 1], [x + d[0], y + 1]];
    case 'fist': // a 2×2 block, out and up from the end
      return diagonal
        ? [[x + d[0], y], [x, y + d[1]], [x + d[0], y + d[1]]]
        : d[0] === 0
          ? [[x - 1, y], [x, y + d[1]], [x - 1, y + d[1]]]
          : [[x + d[0], y], [x, y - 1], [x + d[0], y - 1]];
  }
}

function armCells(kit: Kit, arm: Arm): readonly Cell[] {
  const own = kit.arms[arm];
  if (own) return own;
  if (arm === 'tuck' || arm === 'mouth') return []; // (the claw at the mouth is a prop)
  const [ax, ay] = kit.shoulder;
  let path: Cell[];
  switch (arm) {
    case 'elbowUp':
      path = [[ax, ay], [ax - 1, ay], [ax - 2, ay], [ax - 2, ay - 1], [ax - 2, ay - 2]];
      break;
    case 'elbowDown':
      path = [[ax, ay], [ax - 1, ay], [ax - 2, ay], [ax - 2, ay + 1], [ax - 2, ay + 2]];
      break;
    case 'point':
      path = [[ax, ay], [ax - 1, ay - 1], [ax - 2, ay - 2], [ax - 3, ay - 3]];
      break;
    case 'pointDown':
      path = [[ax, ay + 1], [ax - 1, ay + 2], [ax - 2, ay + 3], [ax - 3, ay + 4]];
      break;
    case 'sweep':
      path = [[ax, ay + 1], [ax - 1, ay + 1], [ax - 2, ay + 2], [ax - 3, ay + 2]];
      break;
    case 'reach':
      path = [[ax, ay], [ax - 1, ay], [ax - 1, ay - 1], [ax - 2, ay - 1], [ax - 3, ay - 2], [ax - 4, ay - 2]];
      break;
    case 'wing':
      return [[ax, ay], [ax - 1, ay], [ax - 1, ay + 1], [ax, ay + 1]];
    case 'out1':
    case 'out2':
    case 'out3': {
      const n = Number(arm[3]);
      path = [];
      for (let i = 0; i <= n; i++) path.push([ax - i, ay]);
      break;
    }
    default:
      path = [];
  }
  if (path.length < 2) return path;
  return [...path, ...tipCells(kit.tip, path[path.length - 2]!, path[path.length - 1]!)];
}

// ---------------------------------------------------------------------------------------------
// Poses

interface Pose {
  l?: Arm;
  r?: Arm;
  squat?: boolean;
  legs?: Legs;
  /** The swivel's long legs, with the hips and knees swung this many columns (-2 to 2) under a
   *  still head. At full swing the foot on that side is up on its toe. */
  swing?: number;
  /** Arms drawn in a light tint, like pale sleeves, so they show against the body. */
  sleeves?: boolean;
  /** Eyes: shifted sideways by n columns (a glance, or the crab half turned), 'back' (turned
   *  away: no eyes) or 'shut' (a blink: the top eye row closes). */
  eyes?: number | 'back' | 'shut';
}

const SLEEVE = { L: 'light' };
const W = 13;
const H = 8;
const LIMIT = 3; // props may reach this far outside the sprite

function shiftEyes(rows: string[][], by: number): void {
  if (by === 0) return;
  for (const row of rows) {
    const at = row.flatMap((c, i) => (c === 'E' ? [i] : []));
    if (!at.length) continue;
    const was = row.slice();
    // A glance on a narrow head would put an eye on its very edge, where it looks like a bite.
    if (Math.abs(by) === 1 && at.some((i) => was[i + by] === 'X' && was[i + 2 * by] === '.')) continue;
    for (const i of at) row[i] = 'X';
    for (const i of at) if (was[i + by] === 'X' || was[i + by] === 'E') row[i + by] = 'E';
  }
}

/** Swings the lower body sideways over a pair of bent legs: shins replace the leg row, and the
 *  feet (returned) go on the row below the sprite. */
function longLegs(rows: string[][], swing: number, shoulder: number): Cell[] {
  const hips = rows[H - 2]!;
  const x0 = hips.indexOf('X');
  const x1 = hips.lastIndexOf('X');
  const slide = (y: number, by: number): void => {
    const row = rows[y]!;
    if (row.includes('E')) return;
    // (a wide crab only goes as far as the sprite's edge)
    for (let n = Math.abs(by); n > 0 && row[by < 0 ? 0 : W - 1] === '.'; n--) by < 0 ? row.push(row.shift()!) : row.unshift(row.pop()!);
  };
  if (shoulder < H - 3) slide(H - 3, Math.trunc(swing / 2)); // (the arms don't move)
  slide(H - 2, swing);
  const [l, r] = [x0 + 1, x1 - 1];
  rows[H - 1] = Array<string>(W).fill('.');
  // the leg that bends goes all the way, the other only leans, so both stay on their feet
  const lean = Math.sign(swing);
  const [bl, br] = swing < 0 ? [swing, lean] : [lean, swing];
  for (const x of [l + bl, l + 1 + bl, r - 1 + br, r + br]) if (x >= 0 && x < W) rows[H - 1]![x] = 'X';
  const left: Cell[] = swing === -2 ? [[l - 1, H]] : [[l - 1, H], [l, H]];
  const right: Cell[] = swing === 2 ? [[r + 1, H]] : [[r, H], [r + 1, H]];
  return [...left, ...right];
}

/** A pose for a kit: the sprite, plus the arm pixels that fall outside it (as a body prop). */
function build(kit: Kit, pose: Pose): { sprite: Sprite; body: Prop | null; sleeves: Prop | null } {
  const sq = !!pose.squat;
  const rows = (sq ? kit.squat : kit.stand).map((r) => [...r]);
  if (pose.legs) rows[H - 1] = [...kit.legs[pose.legs]];
  const feet = pose.swing === undefined ? null : longLegs(rows, pose.swing, kit.shoulder[1]);
  const eyes = pose.eyes ?? 0;
  if (eyes === 'back') for (const row of rows) row.forEach((c, i) => c === 'E' && (row[i] = 'X'));
  else if (eyes === 'shut') {
    const top = kit.eyes.row + (sq ? 1 : 0);
    if (kit.eyes.h > 1) rows[top]!.forEach((c, i) => c === 'E' && (rows[top]![i] = 'X'));
  } else shiftEyes(rows, eyes);
  const outside: Cell[] = feet ?? [];
  const sleeves: Cell[] = [];
  const plot = (x: number, y: number): void => {
    if (pose.sleeves) {
      sleeves.push([x, y]);
      return;
    }
    if (x >= 0 && x < W && y >= 0 && y < H) {
      if (rows[y]![x] === '.') rows[y]![x] = 'X';
    } else if (x >= -LIMIT && x < W + LIMIT && y >= -LIMIT && y < H + LIMIT) outside.push([x, y]);
  };
  const dy = sq ? 1 : 0;
  if (!kit.noLeft) for (const [x, y] of armCells(kit, pose.l ?? 'out')) plot(x, y + dy);
  const right = kit.right ? { ...kit, arms: kit.right.arms, tip: kit.right.tip, shoulder: kit.right.shoulder ?? kit.shoulder } : kit;
  for (const [x, y] of armCells(right, pose.r ?? 'out')) plot(W - 1 - x, y + dy);
  return { sprite: rows.map((r) => r.join('')), body: outside.length ? cellsProp(outside, 'B', { B: 'body' }) : null, sleeves: sleeves.length ? cellsProp(sleeves, 'L', SLEEVE) : null };
}

/** A prop from a list of cells, all one char. */
function cellsProp(cells: readonly Cell[], ch: string, palette: Record<string, string>): Prop {
  const x0 = Math.min(...cells.map((c) => c[0]));
  const y0 = Math.min(...cells.map((c) => c[1]));
  const x1 = Math.max(...cells.map((c) => c[0]));
  const y1 = Math.max(...cells.map((c) => c[1]));
  const grid = Array.from({ length: y1 - y0 + 1 }, () => Array<string>(x1 - x0 + 1).fill('.'));
  for (const [x, y] of cells) grid[y - y0]![x - x0] = ch;
  return { rows: grid.map((r) => r.join('')), palette, x: x0, y: y0 };
}

/** Scattered single pixels in world space (compensated for the frame's nudge). */
function dots(list: ReadonlyArray<readonly [number, number, string]>, palette: Record<string, string>, dx: number, dy: number): Prop[] {
  return list
    .filter(([x, y]) => x >= -LIMIT && x < W + LIMIT && y >= -LIMIT && y < H + LIMIT)
    .map(([x, y, c]) => ({ rows: [c], palette, x: x - dx, y: y - dy }));
}

// ---------------------------------------------------------------------------------------------
// Things to wear and hold

const INK = '#141418';
const WHITE = '#FFFFFF';

/** A cream fedora with a grey band (a black one would vanish on the key), sitting on the head (the brim covers its top row). */
function fedora(kit: Kit, sq: boolean, tilt = 0): Prop {
  const top = kit.head.row + (sq ? 1 : 0);
  const mid = Math.round((kit.head.x0 + kit.head.x1) / 2);
  const narrow = kit.head.x1 - kit.head.x0 <= 4;
  const rows = narrow ? ['.HHH.', '.BBB.', 'HHHHH'] : ['..HHHHH..', '..BBBBB..', 'HHHHHHHHH'];
  const w = rows[0]!.length;
  return { rows, palette: { H: '#F2EEE4', B: '#55555E' }, x: mid - (w - 1) / 2 + tilt, y: top - rows.length + 1 };
}

/** Sunglasses over the eyes, with a glint; `drop` lifts them above the face (deal with it). */
function shades(kit: Kit, sq: boolean, drop = 0, glint = true): Prop {
  const row = kit.eyes.row + (sq ? 1 : 0) - drop;
  const rows = kit.eyes.h > 1 ? ['GGGGGGG', 'GGG.GGG'] : ['GGGGGGG', '.G...G.'];
  // The shine sits in each lens's outer corner, soft blue: a white pixel mid-lens read as a
  // pupil (an eye with a white centre) rather than as a reflection.
  if (glint) rows[0] = 'WGGGWGG';
  return { rows, palette: { G: INK, W: '#9FD8FF' }, x: (kit.eyes.x ?? 4) - 1, y: row };
}

/** A striped party hat with a pom-pom. */
function partyHat(kit: Kit, sq: boolean): Prop {
  const top = kit.head.row + (sq ? 1 : 0);
  const mid = Math.round((kit.head.x0 + kit.head.x1) / 2);
  return { rows: ['.Y.', '.P.', 'PCP'], palette: { Y: '#FFD84D', P: '#FF5FA2', C: '#5FD4FF' }, x: mid - 1, y: top - 2 };
}

/** A little antenna with a light on top. */
function antenna(kit: Kit, sq: boolean, light: string): Prop {
  const top = kit.head.row + (sq ? 1 : 0);
  const mid = Math.round((kit.head.x0 + kit.head.x1) / 2);
  return { rows: ['L', 'S'], palette: { L: light, S: '#9AA0AA' }, x: mid, y: top - 2 };
}

/** A disco ball hanging top left, turning: its mirror tiles trade places and a glint walks
 *  round it each frame. Kept within the prop margin whatever the frame's nudge. */
function discoBall(frame: number, dx: number, dy: number): Prop {
  const rows = ['.aba.', 'ababa', 'babab', 'ababa', '.bab.'].map((r) => [...(frame % 2 ? r.replace(/a/g, 'x').replace(/b/g, 'a').replace(/x/g, 'b') : r)]);
  const glints: Cell[] = [[1, 1], [3, 1], [3, 3], [1, 3]];
  const [gx, gy] = glints[frame % 4]!;
  rows[gy]![gx] = 'w';
  return { rows: rows.map((r) => r.join('')), palette: { a: '#E3E7EF', b: '#8A93A6', w: WHITE }, x: Math.max(-LIMIT, -3 - dx), y: Math.max(-LIMIT, -3 - dy) };
}

const FLECK = { p: '#FF6AD5', c: '#5FE6FF', y: '#FFE66A', w: WHITE };
/** Light thrown by the disco ball: flecks that hop about each frame. */
function flecks(frame: number, dx: number, dy: number): Prop[] {
  const spots: Array<readonly [number, number, string]> = [
    [14, -1, 'p'], [-2, 4, 'c'], [13, 6, 'y'], [2, -2, 'w'], [15, 2, 'c'], [-3, 8, 'y'],
    [11, -2, 'y'], [-1, 9, 'p'], [15, 9, 'w'], [-3, 2, 'p'], [8, -3, 'c'], [14, 4, 'p'],
  ];
  const on = spots.filter((_, i) => (i + frame) % 3 === 0);
  return dots(on, FLECK, dx, dy);
}

const CONFETTI = { r: '#FF5F6D', y: '#FFD84D', g: '#4CE08A', b: '#5FB8FF', p: '#C77DFF', w: WHITE };
/** Confetti drifting down past the crab (world space), more of it after the jump. */
function confetti(frame: number, count: number, dx: number, dy: number, burst = false): Prop[] {
  const cols = [-3, -1, 1, 3, 5, 7, 9, 11, 13, 15, -2, 14];
  const colours = 'rygbpw';
  const fall = 12; // rows a piece falls through before it loops
  const out: Array<readonly [number, number, string]> = [];
  cols.forEach((x, i) => {
    const y = ((frame + i * 5) % count) * (fall / count) - 3 + (i % 3);
    // pieces over the crab's body would hide its face: only the edges and the top
    if (x > 0 && x < 12 && y > -1) return;
    const sway = (Math.floor(frame / 2) + i) % 2;
    out.push([x + sway, Math.round(y), colours[i % colours.length]!]);
  });
  if (burst) {
    out.push([-2, -2, 'y'], [14, -2, 'g'], [-3, 0, 'p'], [15, 0, 'r'], [0, -3, 'b'], [12, -3, 'w'], [6, -3, 'r']);
  }
  return dots(out, CONFETTI, dx, dy);
}

const WATER = { d: '#5FB8FF', l: '#C9ECFF' };
/** Spray from the sprinkler claw at (x, y), fanning out to the left (mirrored when `right`):
 *  near and far drops trade places every frame, so it pulses like a jet. */
function spray(x: number, y: number, frame: number, right: boolean): Prop[] {
  const fans: Array<Array<readonly [number, number, string]>> = [
    [[-1, -1, 'l'], [-2, -2, 'd'], [-2, 0, 'd'], [-3, -3, 'l']],
    [[-1, 0, 'l'], [-2, -1, 'd'], [-3, -2, 'l'], [-3, 1, 'd']],
  ];
  const arc = fans[frame % 2]!.map(([ox, oy, c]) => [x + ox, y + oy, c] as const);
  const placed = right ? arc.map(([px, py, c]) => [W - 1 - px, py, c] as const) : arc;
  return placed
    .filter(([px, py]) => px >= -LIMIT && px < W + LIMIT && py >= -LIMIT && py < H + LIMIT)
    .map(([px, py, c]) => ({ rows: [c], palette: WATER, x: px, y: py }));
}

/** Dust puffs left behind by a gliding foot. `side` -1 = to the left of the crab. */
function dust(side: -1 | 1, age: number): Prop | null {
  if (age > 2) return null;
  const rows = [['.d.', 'ddd'], ['d.d', '.d.'], ['...', 'd.d']][age]!;
  const x = side < 0 ? -1 - age : 11 + age;
  return { rows, palette: { d: age === 0 ? '#9A9AA2' : '#6A6A72' }, x, y: 6 };
}

const SPARK = { s: '#FFF6D5' };
const sparkle = (x: number, y: number): Prop => ({ rows: ['.s.', 'sss', '.s.'], palette: SPARK, x, y });

// ---------------------------------------------------------------------------------------------
// Dances

type Beat = 'pop' | 'down' | 'up';
interface Step {
  pose: Pose;
  dx: number;
  dy: number;
  beat: Beat;
  /** Extra props for this frame, given the kit and the frame's index and nudge. */
  fx?: (kit: Kit, frame: number) => Array<Prop | null>;
}

function render(name: string, steps: readonly Step[], wear?: (kit: Kit, sq: boolean, frame: number) => Array<Prop | null>): ExtraFrame[] | null {
  const kit = KITS[name];
  if (!kit) return null;
  return steps.map((step, i) => {
    const { sprite, body, sleeves } = build(kit, step.pose);
    const sq = !!step.pose.squat;
    const props = [body, sleeves, ...(wear ? wear(kit, sq, i) : []), ...(step.fx ? step.fx(kit, i) : [])].flatMap((p) => (p ? clip(p) : []));
    return { sprite, dx: step.dx, dy: step.dy, beat: step.beat, ...(step.pose.swing === undefined ? {} : { planted: true }), ...(props.length ? { props } : {}) };
  });
}

/** A prop without the pixels that fall more than LIMIT outside the sprite (null if none left). */
function clip(p: Prop): Prop[] {
  const inside = (i: number, j: number): boolean => p.x + i >= -LIMIT && p.x + i <= W - 1 + LIMIT && p.y + j >= -LIMIT && p.y + j <= H - 1 + LIMIT;
  const rows = p.rows.map((r, j) => [...r].map((c, i) => (inside(i, j) ? c : '.')).join(''));
  return rows.some((r) => /[^.]/.test(r)) ? [{ ...p, rows }] : [];
}

const beatOf = (i: number): Beat => (i % 2 ? 'up' : 'down');

// The noodle: the viral noodle-shop dance, four phrases of four beats.
//   1 Flick: lunge side to side with the elbows up, the wrists flipping over on each off-beat.
//   2 Ankles: shuffle across the key and back on rolling ankles, claws rolling past each other.
//   3 Kiss: claw to the mouth, then blow a kiss with the arm flung out; once to each side.
//   4 Turn: kick a foot out, sway with the back to the viewer, kick, and drop facing front.
const HEART = { h: '#FF6A8A' };
/** A heart beside the crab, `rise` pixels up from the top of its head. */
const kiss = (side: 'l' | 'r', rise: number): Prop => ({ rows: ['h.h', 'hhh', '.h.'], palette: HEART, x: side === 'l' ? -3 : 13, y: -rise });
/** The claw over the mouth, drawn in a darker shade so it shows against the face. */
const hush = (kit: Kit, sq: boolean, side: 'l' | 'r'): Prop => {
  const at = [...kit.stand[kit.eyes.row]!].flatMap((c, i) => (c === 'E' ? [i] : []));
  const mid = Math.round((at[0]! + at[at.length - 1]!) / 2);
  const rows = side === 'l' ? ['..DD', 'DDDD'] : ['DD..', 'DDDD'];
  return { rows, palette: { D: 'dark' }, x: side === 'l' ? mid - 3 : mid, y: kit.eyes.row + kit.eyes.h + (sq ? 1 : 0) };
};
const noodle = (kisses: ReadonlyArray<'l' | 'r'>): Step[] => {
  const s: Step[] = [];
  const add = (pose: Pose, dx: number, up: boolean, fx?: Step['fx']): void => {
    s.push({ pose, dx, dy: up ? -0.5 : 0, beat: up ? 'up' : s.length % 8 === 0 ? 'pop' : 'down', ...(fx ? { fx } : {}) });
  };
  for (const side of ['l', 'r', 'l', 'r'] as const) {
    const left = side === 'l';
    const dx = left ? -1 : 1;
    add({ l: left ? 'elbowUp' : 'elbowDown', r: left ? 'elbowDown' : 'elbowUp', squat: true, legs: left ? 'lungeL' : 'lungeR', eyes: dx }, dx, false);
    add({ l: left ? 'elbowDown' : 'elbowUp', r: left ? 'elbowUp' : 'elbowDown', eyes: dx }, dx / 2, true);
  }
  [-1.5, -0.5, 0.5, 1.5, 1.5, 0.5, -0.5, -1.5].forEach((dx, i) => {
    const high = Math.floor(i / 2) % 2 === 0;
    const rolled = i % 2 === 1;
    add({ l: rolled ? 'out' : high ? 'up' : 'low', r: rolled ? 'out' : high ? 'low' : 'up', legs: rolled ? 'ankles' : 'squat', eyes: i < 4 ? 1 : -1 }, dx, rolled);
  });
  for (const side of kisses) {
    const left = side === 'l';
    const out = left ? -1 : 1;
    const arms = (arm: Arm): Pose => (left ? { l: arm, r: 'hip' } : { l: 'hip', r: arm });
    add({ ...arms('mouth'), squat: true, legs: 'squat', eyes: 'shut' }, -out / 2, false, (kit) => [hush(kit, true, side)]);
    add({ ...arms('mouth'), eyes: out }, 0, true, (kit) => [hush(kit, false, side)]);
    add({ ...arms('out2'), legs: left ? 'lungeL' : 'lungeR', eyes: out }, out / 2, false, () => [kiss(side, 1)]);
    add({ ...arms('out2'), legs: left ? 'lungeL' : 'lungeR', eyes: out }, out / 2, true, () => [kiss(side, 3)]);
  }
  add({ l: 'elbowUp', r: 'elbowUp', legs: 'kickR' }, -0.5, false);
  add({ l: 'out', r: 'tuck', legs: 'tiptoe', eyes: -2 }, 0, true);
  add({ l: 'up', r: 'low', legs: 'lungeL', eyes: 'back' }, -1, false);
  add({ l: 'out', r: 'out', legs: 'ankles', eyes: 'back' }, 0, true);
  add({ l: 'low', r: 'up', legs: 'lungeR', eyes: 'back' }, 1, false);
  add({ l: 'tuck', r: 'out', legs: 'tiptoe', eyes: 2 }, 0, true);
  add({ l: 'elbowUp', r: 'elbowUp', legs: 'kickL' }, 0.5, false);
  add({ l: 'up', r: 'up', squat: true, legs: 'squat' }, 0, true);
  return s;
};
const NOODLE = noodle(['l', 'r']);
/** For a crab with no left arm: it blows both kisses with the right. */
const NOODLE_ONE_ARM = noodle(['r', 'r']);
/** The noodle's sway and beats, for mascots that can't be posed (they bob along). */
export const NOODLE_STEPS: ReadonlyArray<Pick<Step, 'dx' | 'dy' | 'beat'>> = NOODLE;

// The swivel: the head and arms hold dead still while the hips and knees swing from side to
// side under them, a heel popping up on every beat. Sixteen beats, four frames each.
//   4 beats  scoop and fling: crouch with the claws crossed low, then fling one out, elbow high
//   6        point: one arm stretched up and out, the other claw tucked under the chin
//   6        forearms crossed in an X under the chin
const eyeMid = (kit: Kit): number => {
  const at = [...kit.stand[kit.eyes.row]!].flatMap((c, i) => (c === 'E' ? [i] : []));
  return Math.round((at[0]! + at[at.length - 1]!) / 2);
};
/** The first row under the eyes (standing), leaving room for `rows` above the legs. */
const chest = (kit: Kit, rows: number): number => Math.min(H - 1 - rows, kit.eyes.row + kit.eyes.h);
/** Forearms crossed in an X under the chin (on a low crab, its elbows reach down to the legs). */
const crossed = (kit: Kit): Prop => ({
  rows: ['.LL.LL.', '..LLL..', 'LLL.LLL'],
  palette: SLEEVE,
  x: eyeMid(kit) - 3,
  y: Math.min(H - 3, Math.max(kit.eyes.row + kit.eyes.h, kit.shoulder[1] - 1)),
});
/** A forearm across the chest from the `side` elbow, its claw up under the chin. */
const forearm = (kit: Kit, side: 'l' | 'r'): Prop => ({ rows: side === 'l' ? ['...LL', 'LLLL.'] : ['LL...', '.LLLL'], palette: SLEEVE, x: eyeMid(kit) - (side === 'l' ? 4 : 0), y: Math.max(chest(kit, 2), kit.shoulder[1] - 1) });
/** Both forearms crossed low, between the knees (crouched). */
const scoop = (kit: Kit): Prop => ({ rows: ['LL.LL', '.LLL.'], palette: SLEEVE, x: eyeMid(kit) - 2, y: H - 2 });

const SWIVEL: Step[] = (() => {
  const s: Step[] = [];
  const add = (pose: Pose, fx: (kit: Kit) => Prop): void => {
    const i = s.length;
    const low = pose.swing === undefined;
    // the lean: the body tips half a pixel away from the hips
    s.push({ pose: { ...pose, sleeves: true }, dx: -Math.sign(pose.swing ?? 0) / 2, dy: low ? 0 : -1, beat: i % 16 === 0 ? 'pop' : i % 4 === 3 ? 'up' : 'down', fx: (kit) => [fx(kit)] });
  };
  const SWING = [1, 2, 2, 1];
  for (let n = 0; n < 4; n++) {
    const right = n % 2 === 0;
    const out = right ? 1 : -1;
    const fling = (arm: Arm): Pose => (right ? { l: 'wing', r: arm } : { l: arm, r: 'wing' });
    add({ l: 'tuck', r: 'tuck', squat: true, legs: 'squat' }, scoop);
    for (const swing of [1, 2, 2]) add({ ...fling('sweep'), swing: swing * out }, (kit) => forearm(kit, right ? 'l' : 'r'));
  }
  for (let n = 0; n < 12; n++) {
    const out = n % 2 ? -1 : 1;
    for (const swing of SWING) {
      if (n < 6) add({ l: 'wing', r: 'reach', swing: swing * out }, (kit) => forearm(kit, 'l'));
      else add({ l: 'wing', r: 'wing', swing: swing * out }, crossed);
    }
  }
  return s;
})();

// The moonwalk: glide back across the key in half-pixel slides, feet trading heel and toe on
// every frame and dust puffing up behind, then freeze up on tiptoe with a claw on the fedora
// (hee-hee!) and glide back the other way.
const MOONWALK: Step[] = (() => {
  const steps: Step[] = [];
  const glide = (dx: number, i: number, dir: -1 | 1): Step => ({
    pose: { l: i % 2 ? 'hip' : 'low', r: i % 2 ? 'low' : 'hip', legs: i % 2 ? 'walkB' : 'walkA' },
    dx,
    dy: 0,
    beat: beatOf(i),
    // moving left leaves dust on the right, and the other way round
    fx: () => [dust(dir < 0 ? 1 : -1, i % 3)],
  });
  const freeze = (dx: number, hand: 'l' | 'r', lift: number, pop: boolean): Step => ({
    pose: { l: hand === 'l' ? 'head' : 'low', r: hand === 'r' ? 'head' : 'low', legs: 'tiptoe' },
    dx,
    dy: -lift,
    beat: pop ? 'pop' : 'up',
    fx: () => (pop ? [sparkle(hand === 'r' ? 13 : -3, -2)] : []),
  });
  [1, 0.5, 0, -0.5, -1, -1.5].forEach((dx, i) => steps.push(glide(dx, i, -1)));
  steps.push(freeze(-1.5, 'r', 1, true), freeze(-1.5, 'r', 0.5, false));
  [-1, -0.5, 0, 0.5, 1, 1.5].forEach((dx, i) => steps.push(glide(dx, i, 1)));
  steps.push(freeze(1.5, 'l', 1, true), freeze(1.5, 'l', 0.5, false));
  return steps;
})();

// The robot: stiff right-angled arms snapping to a new position on every beat and holding it
// for the off-beat, eyes flicking side to side, an antenna light blinking. The last beat
// powers down (squat, eyes half shut, light off) and reboots.
const ROBOT: Step[] = (() => {
  const poses: Array<[Pose, number]> = [
    [{ l: 'elbowDown', r: 'elbowDown' }, 0],
    [{ l: 'elbowUp', r: 'elbowDown', eyes: -1 }, 0],
    [{ l: 'elbowDown', r: 'elbowUp', eyes: 1 }, 0],
    [{ l: 'out3', r: 'out3' }, 0],
    [{ l: 'elbowUp', r: 'elbowUp' }, 0],
    [{ l: 'out3', r: 'elbowUp', eyes: -1 }, -0.5],
    [{ l: 'elbowUp', r: 'out3', eyes: 1 }, 0.5],
    [{ l: 'low', r: 'low', squat: true, legs: 'squat', eyes: 'shut' }, 0],
  ];
  const steps: Step[] = [];
  poses.forEach(([pose, dx], b) => {
    const off = b === 7;
    steps.push({ pose, dx, dy: 0, beat: b === 0 || b === 4 ? 'pop' : 'down' });
    // the hold: nothing moves but the light (the power-down beat reboots on its off-beat)
    steps.push({ pose: off ? { l: 'elbowDown', r: 'elbowDown' } : pose, dx: off ? 0 : dx, dy: 0, beat: 'up' });
  });
  return steps;
})();
const robotLight = (frame: number): string => (frame === 14 ? '#2A2A30' : frame === 15 ? '#4CE08A' : frame % 2 ? '#FF4D5E' : '#FFB04D');

// Disco: Saturday-night point, a claw jabbing up to the sky then down to the floor, hip
// popping side to side; then a hands-on-hips strut, glancing left and right. Shades on, a
// glitter ball turning overhead and its light flecking the walls.
const DISCO: Step[] = (() => {
  const up: Pose = { l: 'hip', r: 'point', legs: 'walkB' };
  const down: Pose = { l: 'pointDown', r: 'hip', legs: 'walkA' };
  const strut: Pose = { l: 'hip', r: 'hip' };
  const s: Step[] = [];
  for (let k = 0; k < 2; k++) {
    s.push({ pose: up, dx: 0.5, dy: 0, beat: k === 0 ? 'pop' : 'down' }, { pose: up, dx: 0.5, dy: -0.5, beat: 'up' });
    s.push({ pose: down, dx: -0.5, dy: 0, beat: 'down' }, { pose: down, dx: -0.5, dy: -0.5, beat: 'up' });
  }
  s.push(
    { pose: { ...strut, legs: 'walkA', eyes: -1 }, dx: -1, dy: 0, beat: 'pop' },
    { pose: { ...strut, eyes: -1 }, dx: -0.5, dy: -0.5, beat: 'up' },
    { pose: { ...strut, legs: 'walkB', eyes: 1 }, dx: 1, dy: 0, beat: 'down' },
    { pose: { ...strut, eyes: 1 }, dx: 0.5, dy: -0.5, beat: 'up' },
    { pose: { ...strut, legs: 'walkA', eyes: -1 }, dx: -1, dy: 0, beat: 'down' },
    { pose: { l: 'hip', r: 'up' }, dx: -0.5, dy: -0.5, beat: 'up' },
    { pose: { l: 'up', r: 'point', squat: true, legs: 'squat' }, dx: 0.5, dy: 0, beat: 'down' },
    { pose: up, dx: 0.5, dy: -0.5, beat: 'up' },
  );
  return s.map((step) => ({ ...step, fx: (_kit: Kit, i: number) => [discoBall(i, step.dx, step.dy), ...flecks(i, step.dx, step.dy)] }));
})();

// The sprinkler: one claw on the head, the other arm out, ratcheting round in ticks (the arm
// foreshortens as it swings to the front) spraying water, then whipping back. Then the
// other side.
const SPRINKLER: Step[] = (() => {
  const reach: Arm[] = ['out2', 'out2', 'out1', 'out1', 'out1', 'out1', 'out2', 'out3'];
  const shift = [0, 0.5, 0.5, 1, 1, 1.5, 0.5, 0];
  const s: Step[] = [];
  for (const side of ['l', 'r'] as const) {
    reach.forEach((arm, i) => {
      const n = Number(arm[3]);
      const dx = side === 'l' ? shift[i]! : -shift[i]!;
      s.push({
        pose: side === 'l' ? { l: arm, r: 'head', legs: i % 2 ? 'walkA' : 'stand' } : { l: 'head', r: arm, legs: i % 2 ? 'walkB' : 'stand' },
        dx,
        dy: i >= 6 ? -0.5 : 0,
        beat: i === 0 ? 'pop' : beatOf(i),
        // (a one-armed crab has no left arm to spray from)
        fx: (kit: Kit, f: number) => {
          if (i >= 6 || (kit.noLeft && side === 'l')) return [];
          const [sx, sy] = side === 'r' && kit.right?.shoulder ? kit.right.shoulder : kit.shoulder;
          return spray(sx - n, sy, f, side === 'r');
        },
      });
    });
  }
  return s;
})();

// Victory, for a finished task: crouch, jump with both claws up into a burst of confetti,
// raise the roof, spin round (front, side, back, side) and land with one claw punched up.
const VICTORY: Step[] = [
  { pose: { l: 'low', r: 'low', squat: true, legs: 'squat' }, dx: 0, dy: 0, beat: 'down' },
  { pose: { l: 'up', r: 'up', legs: 'tiptoe' }, dx: 0, dy: -1.5, beat: 'pop', fx: () => [sparkle(-3, -1), sparkle(13, -1)] },
  { pose: { l: 'up', r: 'up', squat: true, legs: 'squat' }, dx: 0, dy: 0, beat: 'down' },
  { pose: { l: 'up', r: 'up' }, dx: 0, dy: -0.5, beat: 'up' },
  { pose: { l: 'elbowUp', r: 'elbowUp', legs: 'walkA' }, dx: -0.5, dy: 0, beat: 'down' },
  { pose: { l: 'up', r: 'up' }, dx: 0, dy: -0.5, beat: 'up' },
  { pose: { l: 'elbowUp', r: 'elbowUp', legs: 'walkB' }, dx: 0.5, dy: 0, beat: 'down' },
  { pose: { l: 'up', r: 'up' }, dx: 0, dy: -0.5, beat: 'up' },
  { pose: { l: 'up', r: 'up', legs: 'tiptoe' }, dx: 0, dy: -0.5, beat: 'pop' },
  { pose: { l: 'tuck', r: 'up', legs: 'tiptoe', eyes: -2 }, dx: 0, dy: -1, beat: 'up' },
  { pose: { l: 'up', r: 'up', legs: 'tiptoe', eyes: 'back' }, dx: 0, dy: -1, beat: 'down' },
  { pose: { l: 'up', r: 'tuck', legs: 'tiptoe', eyes: 2 }, dx: 0, dy: -0.5, beat: 'up' },
  { pose: { l: 'out', r: 'out', squat: true, legs: 'squat' }, dx: 0, dy: 0, beat: 'down' },
  { pose: { l: 'hip', r: 'up' }, dx: 0, dy: -0.5, beat: 'up', fx: () => [sparkle(13, -2)] },
  { pose: { l: 'hip', r: 'up' }, dx: 0, dy: 0, beat: 'down' },
  { pose: { l: 'hip', r: 'up' }, dx: 0, dy: -0.5, beat: 'up' },
];

export const DANCES: Record<string, Dance> = {
  noodle: {
    label: 'Noodle',
    bpm: 132, // theme.dance_bpm overrides it
    framesPerBeat: 2,
    frames: (m) => render(m, KITS[m]?.noLeft ? NOODLE_ONE_ARM : NOODLE),
  },
  swivel: {
    label: 'Swivel',
    bpm: 132, // theme.dance_bpm overrides it
    framesPerBeat: 4,
    frames: (m) => render(m, SWIVEL),
  },
  moonwalk: {
    label: 'Moonwalk',
    bpm: 117,
    framesPerBeat: 2,
    frames: (m) => render(m, MOONWALK, (kit, sq) => [fedora(kit, sq)]),
  },
  robot: {
    label: 'The Robot',
    bpm: 100,
    framesPerBeat: 2,
    frames: (m) => render(m, ROBOT, (kit, sq, i) => [antenna(kit, sq, robotLight(i))]),
  },
  disco: {
    label: 'Disco',
    bpm: 104,
    framesPerBeat: 2,
    frames: (m) => render(m, DISCO, (kit, sq) => [shades(kit, sq)]),
  },
  sprinkler: {
    label: 'Sprinkler',
    bpm: 120,
    framesPerBeat: 2,
    frames: (m) => render(m, SPRINKLER),
  },
  victory: {
    label: 'Victory',
    bpm: 128,
    framesPerBeat: 2,
    frames: (m) =>
      render(m, VICTORY, (kit, sq, i) => {
        const step = VICTORY[i]!;
        return [partyHat(kit, sq), ...confetti(i, VICTORY.length, step.dx, step.dy, i === 1 || i === 2)];
      }),
  },
};
