// Pixel mascots as character grids: X = body colour, E = eye, . = empty.
// Each mascot has a resting frame and an "alert" frame (shown while waiting for approval).
export type Sprite = readonly string[];

/** A sprite pixel: column, row. */
export type Px = readonly [number, number];
/** A sprite with body pixels added (only over empty cells; pixels outside the 13×8 box are dropped). */
export function paint(base: Sprite, ...cells: ReadonlyArray<readonly Px[]>): Sprite {
  const g = base.map((row) => [...row]);
  for (const list of cells) for (const [x, y] of list) if (g[y]?.[x] === '.') g[y]![x] = 'X';
  return g.map((row) => row.join(''));
}
/** Pixels drawn for the crab's left side (the viewer's left) moved to the right side. */
export const flip = (cells: readonly Px[]): Px[] => cells.map(([x, y]) => [12 - x, y] as const);
/** The same claw on both sides. */
export const both = (cells: readonly Px[]): Px[] => [...cells, ...flip(cells)];

/** Armless torsos of the newer crabs, standing and squatting (dropped a row, knees out). */
export const CRAB_PARTS: Record<string, { stand: Sprite; squat: Sprite }> = {
  'crab-hermit': {
    stand: [
      '.XXX.........',
      'X...X..XXXXX.',
      'X.X.X.XEXXXEX',
      'X.XXX.XEXXXEX',
      'X.....XXXXXX.',
      '.XXXXXXXXX...',
      '..XXXXXXXXX..',
      '...X.X.X.X...',
    ],
    squat: [
      '.............',
      '.XXX.........',
      'X...X..XXXXX.',
      'X.X.X.XEXXXEX',
      'X.XXX.XEXXXEX',
      'X.....XXXXXX.',
      '.XXXXXXXXXX..',
      '.X..X...X..X.',
    ],
  },
  // Off-centre to the left, to leave room for the big claw.
  'crab-fiddler': {
    stand: [
      '.............',
      '...XXXXX.....',
      '..XEXXXEX....',
      '..XEXXXEX....',
      '..XXXXXXX....',
      '..XXXXXXX....',
      '...XXXXX.....',
      '..X.X.X.X....',
    ],
    squat: [
      '.............',
      '.............',
      '...XXXXX.....',
      '..XEXXXEX....',
      '..XEXXXEX....',
      '..XXXXXXX....',
      '..XXXXXXX....',
      '.X.X...X.X...',
    ],
  },
  'crab-baby': {
    stand: [
      '.............',
      '.............',
      '.............',
      '....XXXXX....',
      '...XEXXXEX...',
      '...XEXXXEX...',
      '...XXXXXXX...',
      '...X.X.X.X...',
    ],
    squat: [
      '.............',
      '.............',
      '.............',
      '.............',
      '....XXXXX....',
      '...XEXXXEX...',
      '...XEXXXEX...',
      '..XX.X.X.XX..',
    ],
  },
  'crab-king': {
    stand: [
      '....X.X.X....',
      '...XXXXXXX...',
      '...XEXXXEX...',
      '..XXEXXXEXX..',
      'XXXXXXXXXXXXX',
      '..X.XXXXX.X..',
      '.X...X.X...X.',
      'X...........X',
    ],
    squat: [
      '.............',
      '....X.X.X....',
      '...XXXXXXX...',
      '...XEXXXEX...',
      '..XXEXXXEXX..',
      'XXXXXXXXXXXXX',
      '.XX.XXXXX.XX.',
      'X...X...X...X',
    ],
  },
  'crab-sleepy': {
    stand: [
      '.............',
      '...XXX.XXX...',
      '...XEX.XEX...',
      '...XXX.XXX...',
      '.....X.X.....',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '..X.X.X.X.X..',
    ],
    squat: [
      '.............',
      '.............',
      '...XXX.XXX...',
      '...XEX.XEX...',
      '...XXX.XXX...',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '.X..X...X..X.',
    ],
  },
};

// Their claws, drawn for the crab's left (the viewer's left) unless noted.
/** The hermit's one claw, on its right (the viewer's right), the shell being on its left. */
export const HERMIT_CLAW = {
  out: [[12, 4], [11, 5], [12, 5], [11, 6]],
  up: [[12, 1], [12, 0], [11, 0]],
  half: [[12, 4], [12, 1], [12, 0]],
  low: [[11, 5], [12, 5], [12, 6]],
  over: [[12, 1], [12, 0], [11, 0], [10, 0]],
} satisfies Record<string, Px[]>;
/** The fiddler: a big claw on its right (absolute pixels) and a tiny one on its left. */
export const FIDDLER = {
  big: {
    up: [[10, 0], [12, 0], [10, 1], [12, 1], [10, 2], [11, 2], [12, 2], [10, 3], [11, 3], [12, 3], [9, 4], [10, 4]],
    open: [[9, 0], [10, 1], [12, 0], [12, 1], [10, 2], [11, 2], [12, 2], [10, 3], [11, 3], [12, 3], [9, 4], [10, 4]],
    low: [[9, 4], [10, 4], [11, 4], [12, 4], [10, 5], [11, 5], [12, 5], [10, 6], [12, 6], [10, 7], [12, 7]],
  },
  small: {
    out: [[1, 4], [0, 4], [0, 3]],
    up: [[1, 3], [0, 2], [0, 1]],
    low: [[1, 5], [0, 6]],
    head: [[1, 2], [1, 1], [2, 0], [3, 0]],
  },
} satisfies Record<string, Record<string, Px[]>>;
export const BABY = {
  out: [[2, 4], [2, 3], [1, 2], [3, 2]],
  up: [[2, 4], [2, 3], [2, 2], [1, 1], [3, 1]],
  low: [[2, 5], [1, 5], [0, 4], [0, 6]],
  head: [[2, 4], [2, 3], [3, 2], [4, 2]],
} satisfies Record<string, Px[]>;
export const KING = {
  out: [[1, 1], [0, 2], [1, 2]],
  up: [[1, 0], [0, 1], [1, 1]],
  low: [[1, 3], [0, 3], [0, 2]],
  head: [[2, 1], [2, 0], [3, 0]],
} satisfies Record<string, Px[]>;
export const SLEEPY = {
  out: [[1, 6], [0, 6], [0, 5]],
  up: [[1, 5], [0, 4], [0, 3], [1, 3]],
  mid: [[1, 5], [0, 4]],
  low: [[1, 6], [0, 7]],
  head: [[1, 5], [1, 4], [1, 3], [2, 2], [2, 1], [2, 0], [3, 0]],
} satisfies Record<string, Px[]>;

export const SPRITES: Record<string, { rest: Sprite; alert: Sprite }> = {
  crab: {
    rest: [
      '...XXXXXXX...',
      '..XXXXXXXXX..',
      '..XXEXXXEXX..',
      'XXXXEXXXEXXXX',
      'XXXXXXXXXXXXX',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '..X.X...X.X..',
    ],
    alert: [
      'X..XXXXXXX..X',
      'X.XXXXXXXXX.X',
      'XXXXEXXXEXXXX',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '.X.X.....X.X.',
    ],
  },
  'crab-alt': {
    rest: [
      'X.X.......X.X',
      'XXX.......XXX',
      '.X.XXXXXXX.X.',
      '..XXEXXXEXX..',
      '.XXXEXXXEXXX.',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      '...X.X.X.X...',
    ],
    alert: [
      'X.X.......X.X',
      'XXX.XXXXX.XXX',
      '.XXXXXXXXXXX.',
      '..XXEXXXEXX..',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
  },
  'crab-stalk': {
    rest: [
      '..XX.....XX..',
      '...X.....X...',
      '..XXXXXXXXX..',
      'X.XXEXXXEXX.X',
      'XXXXXXXXXXXXX',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
    alert: [
      'X.XX.....XX.X',
      'X..X.....X..X',
      'XXXXXXXXXXXXX',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
  },
  'crab-fists': {
    rest: [
      '.............',
      '...XXXXXXX...',
      '..XXEXXXEXX..',
      '.XXXEXXXEXXX.',
      'XX.XXXXXXX.XX',
      'XX.XXXXXXX.XX',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
    alert: [
      'XX.........XX',
      'XX.XXXXXXX.XX',
      '.XXXEXXXEXXX.',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
  },
  'crab-round': {
    rest: [
      '....XXXXX....',
      '..XXXXXXXXX..',
      '.XXXEEXEEXXX.',
      'XXXXEEXEEXXXX',
      '.XXXXXXXXXXX.',
      '..XXXXXXXXX..',
      '...X.X.X.X...',
      '.............',
    ],
    alert: [
      'X...XXXXX...X',
      'X.XXXXXXXXX.X',
      'XXXXEEXEEXXXX',
      '.XXXEEXEEXXX.',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '...X.X.X.X...',
      '.............',
    ],
  },
  // The five crabs below are built from an armless torso plus their claws (see CRAB_PARTS),
  // so their dances and idle animations can move the claws.
  // A hermit crab: a coiled shell on its back, its face and one claw poking out the front.
  'crab-hermit': {
    rest: paint(CRAB_PARTS['crab-hermit']!.stand, HERMIT_CLAW.out),
    alert: [
      '.XXX......X.X',
      'X...X..XXXXXX',
      'X.X.X.XEXXXEX',
      'X.XXX.XEXXXEX',
      'X.....XXXXXX.',
      '.XXXXXXXXXX..',
      '..XXXXXXXXX..',
      '...X.X.X.X...',
    ],
  },
  // A fiddler crab: one huge claw held up beside its face, one tiny one.
  'crab-fiddler': {
    rest: paint(CRAB_PARTS['crab-fiddler']!.stand, FIDDLER.big.up, FIDDLER.small.out),
    alert: paint(CRAB_PARTS['crab-fiddler']!.stand, FIDDLER.big.up, FIDDLER.small.up),
  },
  // A baby crab: half the size of the others, with tiny pincers held up.
  'crab-baby': {
    rest: paint(CRAB_PARTS['crab-baby']!.stand, both(BABY.out)),
    alert: [
      '.............',
      '.X.X.....X.X.',
      '.X.X.....X.X.',
      '..X.XXXXX.X..',
      '..XXEXXXEXX..',
      '...XEXXXEX...',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
  },
  // A king crab: a spiny shell, claws up by its face and long legs splayed out wide.
  'crab-king': {
    rest: paint(CRAB_PARTS['crab-king']!.stand, both(KING.out)),
    alert: [
      'XX..X.X.X..XX',
      '.X.XXXXXXX.X.',
      '...XEXXXEX...',
      '..XXEXXXEXX..',
      'XXXXXXXXXXXXX',
      '..X.XXXXX.X..',
      '.X...X.X...X.',
      'X...........X',
    ],
  },
  // A sleepy crab: flat as a pancake, claws on the ground, heavy-lidded eyes drooping
  // outward on their stalks.
  'crab-sleepy': {
    rest: paint(CRAB_PARTS['crab-sleepy']!.stand, both(SLEEPY.out)),
    alert: [
      '...XXX.XXX...',
      '...XEX.XEX...',
      '...XEX.XEX...',
      '...XXX.XXX...',
      'X...X...X...X',
      'X.XXXXXXXXX.X',
      'XXXXXXXXXXXXX',
      '..X.X.X.X.X..',
    ],
  },
  codex: {
    rest: [
      'XXXXXXXXXXXXX',
      'X...........X',
      'X.X.........X',
      'X..X........X',
      'X...X.......X',
      'X..X..XXXX..X',
      'X.X.........X',
      'XXXXXXXXXXXXX',
    ],
    alert: [
      'XXXXXXXXXXXXX',
      'XXXXXXXXXXXXX',
      'XX.XXXXXXXXXX',
      'XXX.XXXXXXXXX',
      'XXXX.XXXXXXXX',
      'XXX.XX....XXX',
      'XX.XXXXXXXXXX',
      'XXXXXXXXXXXXX',
    ],
  },
  // The gemini mascot: a little octopus (a crab's neighbour), not any company's mark.
  gemini: {
    rest: [
      '....XXXXX....',
      '..XXXXXXXXX..',
      '.XXXEXXXEXXX.',
      '.XXXEXXXEXXX.',
      '.XXXXXXXXXXX.',
      '..X.X.X.X.X..',
      '.X..X.X.X..X.',
      '.XX.X...X.XX.',
    ],
    // Startled: the skirt flares and the tentacles splay out.
    alert: [
      '....XXXXX....',
      '..XXXXXXXXX..',
      '.XXXEXXXEXXX.',
      '.XXXEXXXEXXX.',
      'XXXXXXXXXXXXX',
      'X.X.X.X.X.X.X',
      'X..X..X..X..X',
      '.X..X...X..X.',
    ],
  },
  robot: {
    rest: [
      '......X......',
      '...XXXXXXX...',
      '..XXXXXXXXX..',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '..XX.XXX.XX..',
      '..XXXXXXXXX..',
      '...XX...XX...',
    ],
    alert: [
      '......X......',
      '..XXXXXXXXX..',
      'X.XXXXXXXXX.X',
      'XXXXEXXXEXXXX',
      '..XXXXXXXXX..',
      '..XXX...XXX..',
      '..XXXXXXXXX..',
      '...XX...XX...',
    ],
  },
};

/** SVG rects for a sprite, `cell` px per pixel, top-left at (x, y). */
export function spriteSvg(sprite: Sprite, x: number, y: number, cell: number, body: string, eye: string): string {
  const out: string[] = [];
  sprite.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const c = row[i];
      if (c === '.') continue;
      out.push(`<rect x="${x + i * cell}" y="${y + j * cell}" width="${cell}" height="${cell}" fill="${c === 'E' ? eye : body}"/>`);
    }
  });
  return out.join('');
}

export const spriteSize = (s: Sprite): { w: number; h: number } => ({ w: s[0]!.length, h: s.length });

/** One dance frame: a sprite, a nudge in sprite pixels (halves allowed), and its place in the beat. */
export interface DanceFrame {
  sprite: Sprite;
  dx: number;
  dy: number;
  beat?: 'pop' | 'down' | 'up';
  planted?: boolean;
}

const mirror = (s: Sprite): Sprite => s.map((row) => [...row].reverse().join(''));

// The crab's dance: lean left with the left claw up, hop with both claws up, lean right,
// then squat with claws out. Four frames, about a beat a second.
const CRAB_LEAN: Sprite = [
  'X..XXXXXXX...',
  'X.XXXXXXXXX..',
  'XXXXEXXXEXX..',
  '..XXEXXXEXXXX',
  '..XXXXXXXXXXX',
  '..XXXXXXXXX..',
  '..XXXXXXXXX..',
  '.X.X....X.X..',
];
const CRAB_SQUAT: Sprite = [
  '.............',
  '...XXXXXXX...',
  '..XXXXXXXXX..',
  'XXXXEXXXEXXXX',
  'XXXXEXXXEXXXX',
  '..XXXXXXXXX..',
  '..XXXXXXXXX..',
  '.XX.X...X.XX.',
];

/** The classic bounce's rate, in frames per second. */
export const CLASSIC_FPS = 4;

/** The original four-frame dance. */
export function classicFrames(name: string): DanceFrame[] {
  const set = SPRITES[name] ?? SPRITES.robot!;
  if (name === 'crab') {
    return [
      { sprite: CRAB_LEAN, dx: -1, dy: 0 },
      { sprite: set.alert, dx: 0, dy: -1 },
      { sprite: mirror(CRAB_LEAN), dx: 1, dy: 0 },
      { sprite: CRAB_SQUAT, dx: 0, dy: 1 },
    ];
  }
  // Everyone else bounces: left, hop (alert pose), right, down.
  return [
    { sprite: set.rest, dx: -1, dy: 0 },
    { sprite: set.alert, dx: 0, dy: -1 },
    { sprite: set.rest, dx: 1, dy: 0 },
    { sprite: set.alert, dx: 0, dy: 1 },
  ];
}
