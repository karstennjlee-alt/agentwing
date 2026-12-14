// Idle animations for the pixel mascots: what a crab gets up to while its session waits for
// you. Each is a long, calm loop (about 17 s): the resting pose most of the time, blinking now
// and then, with one short bit of business (a glance, a yawn, a wave, a sip of coffee, a nap).
// Frames are built from the mascot's own sprite by moving its eyes and claws, so every crab
// keeps its shape; extra bits (z's, a mug, motion marks) are props drawn on top.
import { BABY, CRAB_PARTS, FIDDLER, flip, HERMIT_CLAW, KING, paint, SLEEPY, SPRITES, type Sprite } from './sprites';

/** Extra pixels drawn with the sprite, in sprite-pixel units relative to the sprite's top-left
 *  (may extend up to 3 px outside the 13×8 box on any side). `rows` use single chars mapped by
 *  `palette` to CSS colours; '.' is transparent; the colour 'body' means the agent's colour. */
export interface Prop { rows: string[]; palette: Record<string, string>; x: number; y: number }
export interface ExtraFrame {
  sprite: Sprite;
  dx: number;
  dy: number;
  beat?: 'pop' | 'down' | 'up';
  props?: Prop[];
  /** The pose a costume is fitted to, when not the sprite (eyes glancing shouldn't slide a hat). */
  dress?: Sprite;
}

export interface IdleAnim { label: string; fps: number; frames(mascot: string): ExtraFrame[] | null } // null → unsupported

// ---------------------------------------------------------------------------------------------
// Reading and editing sprites

/** Where a sprite's eyes are: their rows and columns (inclusive). */
export interface Eyes { top: number; bottom: number; left: number; right: number; mid: number }

/** The eyes of a sprite, or null when it has none (e.g. the codex mark). */
export function findEyes(s: Sprite): Eyes | null {
  let top = Infinity, bottom = -1, left = Infinity, right = -1;
  s.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      if (row[c] !== 'E') continue;
      top = Math.min(top, r); bottom = Math.max(bottom, r);
      left = Math.min(left, c); right = Math.max(right, c);
    }
  });
  return bottom < 0 ? null : { top, bottom, left, right, mid: (left + right) / 2 };
}

type Grid = string[][];
const edit = (s: Sprite, f: (g: Grid) => void): Sprite => {
  const g = s.map((row) => [...row]);
  f(g);
  return g.map((row) => row.join(''));
};
const at = (g: Grid, r: number, c: number): string => g[r]?.[c] ?? '';
const put = (g: Grid, r: number, c: number, v: string): void => {
  if (g[r] && c >= 0 && c < g[r]!.length) g[r]![c] = v;
};

/** Eyelids: 'lids' closes the top half of each eye (a sleepy line), 'happy' the bottom half
 *  (a contented ^ ^, or pupils rolled up). */
export function eyelids(s: Sprite, how: 'lids' | 'happy'): Sprite {
  const e = findEyes(s);
  if (!e) return s;
  // One-row eyes (the stalk crab): lids shut them; there's no half to roll up.
  if (e.top === e.bottom) return how === 'lids' ? s.map((row) => row.replace(/E/g, 'X')) : s;
  return edit(s, (g) => {
    const row = how === 'lids' ? e.top : e.bottom;
    for (let c = 0; c < g[row]!.length; c++) if (g[row]![c] === 'E') g[row]![c] = 'X';
  });
}

/** Eyes glancing sideways by `d` columns (the whites, i.e. the body, fill in behind them). */
export function glance(s: Sprite, d: number): Sprite {
  const e = findEyes(s);
  if (!e || d === 0) return s;
  return edit(s, (g) => {
    const cells: [number, number][] = [];
    g.forEach((row, r) => row.forEach((v, c) => v === 'E' && cells.push([r, c])));
    // Only glance if every eye pixel lands on the face.
    if (!cells.every(([r, c]) => ['X', 'E'].includes(at(g, r, c + d)))) return;
    for (const [r, c] of cells) g[r]![c] = 'X';
    for (const [r, c] of cells) g[r]![c + d] = 'E';
  });
}

/** Glance up: just the top row of the eyes stays (pupils rolled up). */
export const lookUp = (s: Sprite): Sprite => eyelids(s, 'happy');

// ---------------------------------------------------------------------------------------------
// Hand-drawn poses: each crab with its right claw (the viewer's right) raised, for waving and
// holding things up. The second pose tips the claw outward for a waggle.

const RAISED: Record<string, [Sprite, Sprite]> = {
  crab: [
    [
      '...XXXXXXX..X',
      '..XXXXXXXXX.X',
      '..XXEXXXEXXXX',
      'XXXXEXXXEXX..',
      'XXXXXXXXXXX..',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '..X.X...X.X..',
    ],
    [
      '...XXXXXXX.X.',
      '..XXXXXXXXX.X',
      '..XXEXXXEXXXX',
      'XXXXEXXXEXX..',
      'XXXXXXXXXXX..',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '..X.X...X.X..',
    ],
  ],
  'crab-alt': [
    [
      'X.X.......X.X',
      'XXX.......XXX',
      '.X.XXXXXXX.X.',
      '..XXEXXXEXX..',
      '.XXXEXXXEXX..',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      '...X.X.X.X...',
    ],
    [
      'X.X........XX',
      'XXX.......XX.',
      '.X.XXXXXXXX..',
      '..XXEXXXEXX..',
      '.XXXEXXXEXX..',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      '...X.X.X.X...',
    ],
  ],
  'crab-stalk': [
    [
      '..XX.....XX.X',
      '...X.....X..X',
      '..XXXXXXXXXXX',
      'X.XXEXXXEXX..',
      'XXXXXXXXXXX..',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
    [
      '..XX.....XXX.',
      '...X.....X..X',
      '..XXXXXXXXXXX',
      'X.XXEXXXEXX..',
      'XXXXXXXXXXX..',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
  ],
  'crab-fists': [
    [
      '...........XX',
      '...XXXXXXX.XX',
      '..XXEXXXEXXX.',
      '.XXXEXXXEXX..',
      'XX.XXXXXXX...',
      'XX.XXXXXXX...',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
    [
      '..........XX.',
      '...XXXXXXXXX.',
      '..XXEXXXEXX.X',
      '.XXXEXXXEXX..',
      'XX.XXXXXXX...',
      'XX.XXXXXXX...',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
  ],
  'crab-round': [
    [
      '....XXXXX...X',
      '..XXXXXXXXX.X',
      '.XXXEEXEEXXXX',
      'XXXXEEXEEXXX.',
      '.XXXXXXXXXXX.',
      '..XXXXXXXXX..',
      '...X.X.X.X...',
      '.............',
    ],
    [
      '....XXXXX..X.',
      '..XXXXXXXXX.X',
      '.XXXEEXEEXXXX',
      'XXXXEEXEEXXX.',
      '.XXXXXXXXXXX.',
      '..XXXXXXXXX..',
      '...X.X.X.X...',
      '.............',
    ],
  ],
  ...newCrabRaised(),
};

/** The crabs built from parts wave their right claw (the hermit its only one, the fiddler
 *  its big one, opening and shutting). */
function newCrabRaised(): Record<string, [Sprite, Sprite]> {
  const P = CRAB_PARTS;
  const F = FIDDLER;
  return {
    'crab-hermit': [paint(P['crab-hermit']!.stand, HERMIT_CLAW.up), paint(P['crab-hermit']!.stand, [[12, 1], [12, 0], [10, 0]])],
    'crab-fiddler': [paint(P['crab-fiddler']!.stand, F.big.up, F.small.out), paint(P['crab-fiddler']!.stand, F.big.open, F.small.out)],
    'crab-baby': [paint(P['crab-baby']!.stand, BABY.out, flip(BABY.up)), paint(P['crab-baby']!.stand, BABY.out, flip([[2, 4], [2, 3], [1, 2], [0, 1], [2, 1]]))],
    'crab-king': [paint(P['crab-king']!.stand, KING.out, flip(KING.up)), paint(P['crab-king']!.stand, KING.out, flip([[0, 0], [1, 0], [0, 1]]))],
    'crab-sleepy': [paint(P['crab-sleepy']!.stand, SLEEPY.out, flip(SLEEPY.up)), paint(P['crab-sleepy']!.stand, SLEEPY.out, flip([[1, 5], [1, 4], [0, 3], [0, 2]]))],
  };
}


// ---------------------------------------------------------------------------------------------
// Props

const INK = '#1A1A1E'; // the eye colour on the key, for mouths
const ZZ = '#CFE3FF';
const MARK = 'rgba(255,255,255,0.55)';

/** A small open mouth under the eyes ('o' for a yawn). */
function mouth(e: Eyes, big: boolean): Prop {
  const c = Math.floor(e.mid);
  return big
    ? { rows: ['M', 'M'], palette: { M: INK }, x: c, y: e.bottom + 1 }
    : { rows: ['M'], palette: { M: INK }, x: c, y: e.bottom + 1 };
}

const Z_SMALL = ['ZZZ', '.Z.', 'ZZZ'];
const Z_BIG = ['ZZZZ', '..Z.', '.Z..', 'ZZZZ'];
/** A z drifting up and out from the right of the head, `age` frames old (kept clear of the title). */
function zee(age: number, big: boolean, opacity: number): Prop {
  return {
    rows: big ? Z_BIG : Z_SMALL,
    palette: { Z: opacity < 1 ? fade(ZZ, opacity) : ZZ },
    x: (big ? 9 : 10) + Math.min(3, Math.floor(age / 2)),
    y: (big ? 1 : 2) - Math.min(2, Math.floor(age / 2)),
  };
}
function fade(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// Coffee: a little white mug with a dark brew and a wisp of steam.
const MUG = { rows: ['WCCW.', 'WWWWH', 'WWWW.'], palette: { W: '#F3EEE6', C: '#6B3E26', H: '#D9D2C5' } };
/** A boba milk tea: straw, domed lid, tea, and tapioca pearls settled at the bottom. */
const BOBA = { rows: ['..P.', '..P.', 'LLLL', 'TTTT', 'TBTB', 'BTBT'], palette: { P: '#FF7A9C', L: '#EDE7F6', T: '#D8B48A', B: '#3A2418' } };
const STEAM: string[][] = [
  ['.S', 'S.', '.S'],
  ['S.', '.S', 'S.'],
];

// ---------------------------------------------------------------------------------------------
// Building loops

export const rest = (name: string): Sprite | null => {
  const s = SPRITES[name]?.rest;
  return s && findEyes(s) ? s : null;
};
export const still = (sprite: Sprite, n: number, extra: Partial<ExtraFrame> = {}): ExtraFrame[] =>
  Array.from({ length: n }, () => ({ sprite, dx: 0, dy: 0, ...extra }));

/** A blink: one frame with the lids down, between open frames. */
export const blinkAt = (s: Sprite): ExtraFrame => ({ sprite: eyelids(s, 'lids'), dx: 0, dy: 0 });

/** How long one idle loop lasts: mostly resting, the bit of business once in that time. */
export const IDLE_LOOP_SECS = 17;

/** The resting stretch before the business: as long as it takes to fill the loop, with a
 *  blink every five seconds or so. Only repeats frames the loop already has, so it's cheap. */
function wait(s: Sprite, fps: number, move: number, frame: (i: number, blink: boolean) => ExtraFrame = (_, b) => (b ? blinkAt(s) : { sprite: s, dx: 0, dy: 0 })): ExtraFrame[] {
  const n = Math.max(2 * fps, Math.round(IDLE_LOOP_SECS * fps) - move);
  const every = 5 * fps;
  return Array.from({ length: n }, (_, i) => frame(i, i > 0 && i % every === Math.floor(every / 2) && n - i > fps));
}
/** A loop: the resting stretch, then the business. */
const loop = (s: Sprite, fps: number, move: ExtraFrame[], frame?: (i: number, blink: boolean) => ExtraFrame): ExtraFrame[] => [...wait(s, fps, move.length, frame), ...move];

export const IDLE: Record<string, IdleAnim> = {
  // Just breathing and blinking: a long rest, a blink, a while, a double blink.
  blink: {
    label: 'Blink',
    fps: 5,
    frames(name) {
      const s = rest(name);
      if (!s) return null;
      // Blinking is the business here: a blink now and then, and a double blink once a loop.
      return loop(s, 5, [...still(s, 3), blinkAt(s), ...still(s, 1), blinkAt(s), ...still(s, 3)]);
    },
  },

  // Glances left, then right, then up at the title, then a blink and back to you.
  look: {
    label: 'Look around',
    fps: 5,
    frames(name) {
      const s = rest(name);
      if (!s) return null;
      const l = glance(s, -1), r = glance(s, 1), u = lookUp(s);
      return loop(s, 5, [
        ...still(s, 3),
        ...still(l, 5),
        ...still(s, 1),
        ...still(r, 5),
        ...still(s, 4),
        ...still(u, 3),
        ...still(s, 2),
        blinkAt(s),
        ...still(s, 3),
      ]);
    },
  },

  // A big yawn: claws up into a stretch, lift on tiptoe, mouth wide, eyes screwed shut; then
  // settle back down with a sleepy blink.
  yawn: {
    label: 'Yawn and stretch',
    fps: 5,
    frames(name) {
      const s = rest(name);
      const alert = SPRITES[name]?.alert;
      if (!s || !alert) return null;
      const e = findEyes(s)!;
      const ea = findEyes(alert) ?? e;
      const reach = eyelids(alert, 'lids');
      const sleepy = eyelids(s, 'lids');
      return loop(s, 5, [
        ...still(s, 2),
        { sprite: sleepy, dx: 0, dy: 0, props: [mouth(e, false)] },
        { sprite: reach, dx: 0, dy: 0, props: [mouth(ea, false)] },
        { sprite: reach, dx: 0, dy: -0.5, props: [mouth(ea, true)] },
        { sprite: reach, dx: 0, dy: -1, props: [mouth(ea, true)] },
        { sprite: reach, dx: 0, dy: -1, props: [mouth(ea, true)] },
        { sprite: reach, dx: 0, dy: -0.5, props: [mouth(ea, false)] },
        { sprite: sleepy, dx: 0, dy: 0 },
        ...still(sleepy, 2),
        ...still(s, 3),
        blinkAt(s),
        ...still(s, 6),
      ]);
    },
  },

  // Waiting on you: eyes cut sideways, the right claw drums and the back foot taps, twice
  // over, with a little scuff of dust on each tap.
  tap: {
    label: 'Impatient tap',
    fps: 6,
    frames(name) {
      const s = rest(name);
      if (!s) return null;
      const side = glance(s, 1);
      const up = liftFoot(drumClaw(side, name));
      const foot = footOf(s);
      const dust: Prop[] = foot ? [{ rows: ['D...D', '.D.D.'], palette: { D: MARK }, x: foot.c - 2, y: foot.r }] : [];
      const tap = (): ExtraFrame[] => [{ sprite: up, dx: 0, dy: 0 }, { sprite: side, dx: 0, dy: 0, props: dust }];
      return loop(s, 6, [
        ...still(s, 2),
        ...still(side, 2),
        ...tap(), ...tap(), ...tap(),
        ...still(side, 4),
        ...tap(), ...tap(),
        ...still(side, 2),
        ...still(s, 4),
        blinkAt(s),
        ...still(s, 4),
      ]);
    },
  },

  // Nodding off: eyes droop, the head nods, then sleep with z's floating up, breathing slowly;
  // a sudden start awake at the end, and back to the vigil.
  doze: {
    label: 'Doze off',
    fps: 4,
    frames(name) {
      const s = rest(name);
      if (!s) return null;
      const lids = eyelids(s, 'lids');
      const out: ExtraFrame[] = [...still(s, 2), blinkAt(s), ...still(s, 2), ...still(lids, 2), { sprite: s, dx: 0, dy: 0 }, ...still(lids, 2)];
      // Asleep: breathe (sink half a pixel every other second), a z every four frames.
      for (let i = 0; i < 24; i++) {
        const props: Prop[] = [];
        for (const born of [0, 8, 16]) {
          const age = i - born;
          if (age >= 0 && age < 8) props.push(zee(age, born === 8, age < 6 ? 1 : 0.5));
        }
        out.push({ sprite: lids, dx: 0, dy: Math.floor(i / 4) % 2 ? 0.5 : 0, props });
      }
      const alert = SPRITES[name]!.alert;
      out.push({ sprite: alert, dx: 0, dy: -0.5, props: [{ rows: ['!'], palette: { '!': '#FFF6D5' }, x: 13, y: -1 }] });
      out.push(...still(s, 1), blinkAt(s), ...still(s, 3));
      // The nap fills most of the loop: awake about 7 s between naps.
      return loop(s, 4, out);
    },
  },

  // Waving hello: the right claw shoots up and waggles, with a happy squint.
  wave: {
    label: 'Wave hello',
    fps: 5,
    frames(name) {
      const s = rest(name);
      const poses = RAISED[name];
      if (!s || !poses) return null;
      const [a, b] = poses;
      const ha = eyelids(a, 'happy'), hb = eyelids(b, 'happy');
      const swish = (x: number): Prop => ({ rows: ['M', '.', 'M'], palette: { M: MARK }, x, y: 0 });
      return loop(s, 5, [
        ...still(s, 2),
        { sprite: a, dx: 0, dy: 0 },
        { sprite: hb, dx: 0, dy: 0, props: [swish(13)] },
        { sprite: ha, dx: 0, dy: 0 },
        { sprite: hb, dx: 0, dy: 0, props: [swish(13)] },
        { sprite: ha, dx: 0, dy: 0 },
        { sprite: a, dx: 0, dy: 0 },
        ...still(s, 6),
        blinkAt(s),
        ...still(s, 4),
      ]);
    },
  },

  // A tiny coffee: the mug steams on the floor beside the crab; now and then it picks it up
  // for a long sip, eyes closed in bliss, and a little heart floats up when it puts it down.
  coffee: {
    label: 'Coffee break',
    fps: 5,
    frames(name) {
      const s = rest(name);
      const foot = s && footOf(s);
      if (!s || !foot) return null;
      const e = findEyes(s)!;
      const steam = (i: number, x: number, y: number): Prop => ({ rows: STEAM[Math.floor(i / 2) % 2]!, palette: { S: MARK }, x, y });
      // On the floor at the crab's right, level with its feet, steaming.
      const floor = (i: number): Prop[] => [{ ...MUG, x: 11, y: foot.r - 2 }, steam(i, 12, foot.r - 5)];
      // At the mouth: just under the eyes, in front of the body.
      const sip: Prop[] = [{ ...MUG, x: Math.round(e.mid) - 2, y: e.bottom + 1 }];
      const heart = (y: number): Prop => ({ rows: ['H.H', 'HHH', '.H.'], palette: { H: '#FF7A9C' }, x: 12, y });
      const bliss = eyelids(s, 'happy');
      const out: ExtraFrame[] = [];
      for (let i = 0; i < 4; i++) out.push({ sprite: s, dx: 0, dy: 0, props: floor(i) });
      out.push({ sprite: s, dx: 0, dy: 0, props: sip });
      out.push(...still(bliss, 2, { props: sip }), ...still(bliss, 2, { dy: -0.5, props: sip }), ...still(bliss, 1, { props: sip }));
      out.push({ sprite: bliss, dx: 0, dy: 0, props: [...floor(0), heart(-1)] });
      out.push({ sprite: bliss, dx: 0, dy: 0, props: [...floor(1), heart(-2)] });
      for (let i = 2; i < 8; i++) out.push({ sprite: s, dx: 0, dy: 0, props: floor(i) });
      // Before it: the mug steaming on the floor (the steam's four frames, over and over).
      return loop(s, 5, out, (i, blink) => ({ sprite: blink ? blinkAt(s).sprite : s, dx: 0, dy: 0, props: floor(i) }));
    },
  },
  // Boba: the same break with a milk tea — cup on the floor, a long sip through the straw
  // (the pearls go up the straw), a heart.
  boba: {
    label: 'Boba break',
    fps: 5,
    frames(name) {
      const s = rest(name);
      const foot = s && footOf(s);
      if (!s || !foot) return null;
      const e = findEyes(s)!;
      const floor: Prop[] = [{ ...BOBA, x: 11, y: foot.r - 5 }];
      const sipAt = (pearl: number): Prop[] => {
        const cup = { ...BOBA, x: Math.round(e.mid) - 2, y: e.bottom };
        // A pearl travelling up the straw while it sips.
        return pearl < 0 ? [cup] : [cup, { rows: ['B'], palette: { B: '#3A2418' }, x: cup.x + 2, y: cup.y + 1 - pearl }];
      };
      const heart = (y: number): Prop => ({ rows: ['H.H', 'HHH', '.H.'], palette: { H: '#FF7A9C' }, x: 12, y });
      const bliss = eyelids(s, 'happy');
      const out: ExtraFrame[] = [];
      for (let i = 0; i < 4; i++) out.push({ sprite: s, dx: 0, dy: 0, props: floor });
      out.push({ sprite: s, dx: 0, dy: 0, props: sipAt(-1) });
      for (const pearl of [0, 1, -1, 0, 1]) out.push({ sprite: bliss, dx: 0, dy: pearl === 1 ? -0.5 : 0, props: sipAt(pearl) });
      out.push({ sprite: bliss, dx: 0, dy: 0, props: [...floor, heart(-1)] });
      out.push({ sprite: bliss, dx: 0, dy: 0, props: [...floor, heart(-2)] });
      for (let i = 0; i < 6; i++) out.push({ sprite: s, dx: 0, dy: 0, props: floor });
      return loop(s, 5, out, (_, blink) => ({ sprite: blink ? blinkAt(s).sprite : s, dx: 0, dy: 0, props: floor }));
    },
  },
};

// ---------------------------------------------------------------------------------------------
// Claws and feet

/** The right edge of the head (the face row through the top of the eyes, scanned outward). */
function headRight(s: Sprite, e: Eyes): number {
  const row = s[e.top]!;
  let r = e.right;
  while (r < row.length - 1 && row[r + 1] !== '.') r++;
  return r;
}

/** The right claw raised a row, mid-drum. The crab with its claws already up tips it instead. */
function drumClaw(s: Sprite, name: string): Sprite {
  if (name === 'crab-alt') return glance(RAISED['crab-alt']![1], 1);
  const e = findEyes(s);
  if (!e) return s;
  const edge = headRight(SPRITES[name]?.rest ?? s, findEyes(SPRITES[name]?.rest ?? s) ?? e);
  const last = s.length - 1;
  return edit(s, (g) => {
    const cells: [number, number][] = [];
    for (let r = e.top; r < last; r++) for (let c = edge + 1; c < g[r]!.length; c++) if (g[r]![c] === 'X') cells.push([r, c]);
    if (!cells.length || cells.some(([r]) => r === 0)) return;
    for (const [r, c] of cells) g[r]![c] = '.';
    for (const [r, c] of cells) g[r - 1]![c] = 'X';
  });
}

/** The back (rightmost) foot: its bottom pixel. */
function footOf(s: Sprite): { r: number; c: number } | null {
  for (let r = s.length - 1; r >= 0; r--) {
    const c = s[r]!.lastIndexOf('X');
    if (c >= 0) return { r, c };
  }
  return null;
}

/** The back foot raised: its bottom pixel kicks up and out a column. */
function liftFoot(s: Sprite): Sprite {
  const f = footOf(s);
  if (!f) return s;
  return edit(s, (g) => {
    put(g, f.r, f.c, '.');
    if (at(g, f.r - 1, f.c + 1) === '.') put(g, f.r - 1, f.c + 1, 'X');
    else put(g, f.r, f.c + 1, 'X');
  });
}
