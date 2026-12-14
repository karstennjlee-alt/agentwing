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
/** A set of claws moved down a row (for a squatting torso). */
export const down = (cells: readonly Px[], by = 1): Px[] => cells.map(([x, y]) => [x, y + by] as const);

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

/** Which dance the mascots do: the Haidilao dance (科目三, the default) or the original bounce. */
export type DanceStyle = 'haidilao' | 'classic';
/** The classic bounce's own rate, in frames per second. */
export const CLASSIC_FPS = 4;
/** Haidilao frames per beat: one on the beat (down), one on the off-beat (up). */
export const FRAMES_PER_BEAT = 2;
/** Frames per second for a dance: the Haidilao dance follows the tempo, the classic keeps its own. */
export const danceFps = (style: DanceStyle, bpm = 132): number => (style === 'haidilao' ? (bpm * FRAMES_PER_BEAT) / 60 : CLASSIC_FPS);

// The Haidilao dance (科目三), two bars of 4/4 in sixteen frames, two frames a beat:
// on every beat the crab sinks (body squashed a row, knees in) with its hips swayed to one
// side, on every off-beat it rises (full height, legs straight, a small lift) through the
// middle. Each bar opens with a "pop": a deep squat with both claws flung up.
//   Bar 1, the big swing: one claw flicks up beside the head while the other swings low,
//          swapping sides every beat (A), rolling past each other on the off-beat (B).
//   Bar 2, the head circle: both claws up around the head, one over the top and one at the
//          side (C), trading places on the off-beat (D), so the hands roll round the head.
// Poses A–D are drawn swayed to the crab's left (the viewer's left); the mirror sways right.
type Poses = { pop: Sprite; swing: Sprite; roll: Sprite; circle: Sprite; trade: Sprite };
const HAIDILAO: Record<string, Poses> = {
  crab: {
    pop: [
      'XX.........XX',
      '.X.XXXXXXX.X.',
      '..XXEXXXEXX..',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '.X..X...X..X.',
    ],
    swing: [
      '...........XX',
      '...XXXXXXX.X.',
      '..XXEXXXEXX..',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      'XXXXXXXXXXX..',
      'X.XXXXXXXXX..',
      '...X.X.X.X...',
    ],
    roll: [
      '...XXXXXXX...',
      '..XXXXXXXXX.X',
      '..XXEXXXEXXXX',
      '..XXEXXXEXX..',
      'XXXXXXXXXXX..',
      'X.XXXXXXXXX..',
      '..XXXXXXXXX..',
      '..X.X...X.X..',
    ],
    circle: [
      '..........XX.',
      'XX.XXXXXXX.X.',
      '.XXXEXXXEXX..',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '...X.X.X.X...',
    ],
    trade: [
      'XX.XXXXXXX...',
      '.XXXXXXXXXX.X',
      '..XXEXXXEXXXX',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '..X.X...X.X..',
    ],
  },
  'crab-alt': {
    pop: [
      'X.X.......X.X',
      'XXX.......XXX',
      '.X.........X.',
      '.X.XXXXXXX.X.',
      '..XXEXXXEXX..',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '.X..X...X..X.',
    ],
    swing: [
      '..........X.X',
      '..........XXX',
      '...........X.',
      '...XXXXXXX.X.',
      'X.XXEXXXEXX..',
      'XXXXEXXXEXX..',
      'X.XXXXXXXXX..',
      '...X.X.X.X...',
    ],
    roll: [
      '..........X.X',
      '..........XXX',
      '...XXXXXXX.X.',
      '..XXEXXXEXX..',
      'X.XXEXXXEXX..',
      'XXXXXXXXXXX..',
      '.X.XXXXXXX...',
      '...X.X.X.X...',
    ],
    circle: [
      '.......X.X...',
      'X.X....XXX...',
      'XXX.....X....',
      '.X.XXXXXXX...',
      '..XXEXXXEXX..',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '...X.X.X.X...',
    ],
    trade: [
      'X.X..........',
      'XXX..........',
      '.X.XXXXXXX.X.',
      '..XXEXXXEXXXX',
      '..XXEXXXEXX.X',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      '...X.X.X.X...',
    ],
  },
  // The eyestalks stay up in every pose: the claws keep to the outer columns.
  'crab-stalk': {
    pop: [
      'X...........X',
      'X.XX.....XX.X',
      'X..X.....X..X',
      'XXXXXXXXXXXXX',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      '.X..X...X..X.',
    ],
    swing: [
      '............X',
      '..XX.....XX.X',
      '...X.....X..X',
      '..XXXXXXXXXXX',
      '..XXEXXXEXX..',
      'XXXXXXXXXXX..',
      'X..XXXXXXX...',
      '...X.X.X.X...',
    ],
    roll: [
      '..XX.....XX..',
      '...X.....X..X',
      '..XXXXXXXXXXX',
      '..XXEXXXEXX..',
      'XXXXXXXXXXX..',
      'X.XXXXXXXXX..',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
    circle: [
      '............X',
      'X.XX.....XX.X',
      'X..X.....X.X.',
      'XXXXXXXXXXX..',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      '...X.X.X.X...',
    ],
    trade: [
      'X.XX.....XX..',
      'X..X.....X...',
      'XXXXXXXXXXX.X',
      '..XXEXXXEXXXX',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
  },
  'crab-fists': {
    pop: [
      'XX.........XX',
      'XX.........XX',
      '..XXXXXXXXX..',
      '..XXEXXXEXX..',
      '..XXEXXXEXX..',
      '...XXXXXXX...',
      '...XXXXXXX...',
      '.X..X...X..X.',
    ],
    swing: [
      '...........XX',
      '...........XX',
      '...XXXXXXXX..',
      '..XXEXXXEXX..',
      '..XXEXXXEXX..',
      'XX.XXXXXXX...',
      'XX.XXXXXXX...',
      '...X.X.X.X...',
    ],
    roll: [
      '...........XX',
      '...XXXXXXX.XX',
      '..XXEXXXEXX..',
      '.XXXEXXXEXX..',
      'XX.XXXXXXX...',
      'XX.XXXXXXX...',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
    circle: [
      '..........XX.',
      'XX........XX.',
      'XX.XXXXXXX...',
      '..XXEXXXEXX..',
      '..XXEXXXEXX..',
      '...XXXXXXX...',
      '...XXXXXXX...',
      '...X.X.X.X...',
    ],
    trade: [
      'XX...........',
      'XX.XXXXXXX...',
      '..XXEXXXEXX..',
      '..XXEXXXEXX..',
      '...XXXXXXX.XX',
      '...XXXXXXX.XX',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
  },
  // The round crab is a row shorter, so it really does sink a row on the beat.
  'crab-round': {
    pop: [
      'X...........X',
      '.X..XXXXX..X.',
      '..XXXXXXXXX..',
      '.XXXEEXEEXXX.',
      '.XXXEEXEEXXX.',
      '.XXXXXXXXXXX.',
      '..XXXXXXXXX..',
      '..X.X...X.X..',
    ],
    swing: [
      '............X',
      '....XXXXX..X.',
      '..XXXXXXXXX..',
      '.XXXEEXEEXXX.',
      '.XXXEEXEEXXX.',
      '.XXXXXXXXXXX.',
      'X.XXXXXXXXX..',
      '....XX.XX....',
    ],
    roll: [
      '....XXXXX....',
      '..XXXXXXXXX.X',
      '.XXXEEXEEXXX.',
      '.XXXEEXEEXXX.',
      'XXXXXXXXXXXX.',
      '..XXXXXXXXX..',
      '...X.X.X.X...',
      '.............',
    ],
    circle: [
      '...........X.',
      '....XXXXX.X..',
      'X.XXXXXXXXX..',
      'XXXXEEXEEXXX.',
      '.XXXEEXEEXXX.',
      '.XXXXXXXXXXX.',
      '..XXXXXXXXX..',
      '....XX.XX....',
    ],
    trade: [
      'X...XXXXX....',
      '.XXXXXXXXXX.X',
      '.XXXEEXEEXXXX',
      '.XXXEEXEEXXX.',
      '.XXXXXXXXXXX.',
      '..XXXXXXXXX..',
      '...X.X.X.X...',
      '.............',
    ],
  },
  ...newCrabPoses(),
};

/** Haidilao poses for the crabs built from parts: the same swing/roll/circle/trade, with each
 *  crab's own claws. */
function newCrabPoses(): Record<string, Poses> {
  const P = CRAB_PARTS;
  const H = P['crab-hermit']!, F = P['crab-fiddler']!, B = P['crab-baby']!, K = P['crab-king']!, S = P['crab-sleepy']!;
  const hc = HERMIT_CLAW, big = FIDDLER.big, sm = FIDDLER.small;
  return {
    // One claw only: it flicks up, swings low, and rolls over the top of the head.
    'crab-hermit': {
      pop: paint(H.squat, hc.up),
      swing: paint(H.stand, hc.low),
      roll: paint(H.stand, hc.half),
      circle: paint(H.stand, hc.over),
      trade: paint(H.squat, down(hc.out)),
    },
    // The big claw stays big: up by the face, or swung down by the hip.
    'crab-fiddler': {
      pop: paint(F.squat, big.up, sm.up),
      swing: paint(F.stand, big.low, sm.up),
      roll: paint(F.stand, big.open, sm.out),
      circle: paint(F.stand, big.up, sm.head),
      trade: paint(F.squat, big.open, sm.low),
    },
    'crab-baby': {
      pop: paint(B.squat, both(BABY.out)),
      swing: paint(B.stand, BABY.low, flip(BABY.up)),
      roll: paint(B.stand, BABY.low, flip(BABY.out)),
      circle: paint(B.stand, BABY.up, flip(BABY.head)),
      trade: paint(B.stand, BABY.head, flip(BABY.up)),
    },
    'crab-king': {
      pop: paint(K.squat, both(KING.out)),
      swing: paint(K.stand, KING.low, flip(KING.up)),
      roll: paint(K.stand, KING.out, flip(KING.up)),
      circle: paint(K.stand, KING.up, flip(KING.head)),
      trade: paint(K.stand, KING.head, flip(KING.up)),
    },
    'crab-sleepy': {
      pop: paint(S.squat, both(SLEEPY.up)),
      swing: paint(S.stand, SLEEPY.low, flip(SLEEPY.up)),
      roll: paint(S.stand, SLEEPY.out, flip(SLEEPY.mid)),
      circle: paint(S.stand, SLEEPY.up, flip(SLEEPY.head)),
      trade: paint(S.stand, SLEEPY.head, flip(SLEEPY.up)),
    },
  };
}

/** Crabs that aren't symmetric: the Haidilao dance doesn't mirror them on alternate beats. */
const ONE_SIDED = new Set(['crab-hermit', 'crab-fiddler']);

/** Where a dance frame falls in the music: the bar's downbeat, another beat, or an off-beat. */
export type Beat = 'pop' | 'down' | 'up';
type Step = { pose: keyof Poses; flip: boolean; dx: number; dy: number; beat: Beat };
// Two bars. The sway alternates left/right on the beats and passes the middle on the
// off-beats, which lift half a sprite pixel.
const DOWN = (pose: keyof Poses, flip: boolean): Step => ({ pose, flip, dx: flip ? 1 : -1, dy: 0, beat: 'down' });
const UP = (pose: keyof Poses, flip: boolean): Step => ({ pose, flip, dx: 0, dy: -0.5, beat: 'up' });
const POP: Step = { pose: 'pop', flip: false, dx: 0, dy: 0, beat: 'pop' };
const HAIDILAO_STEPS: readonly Step[] = [
  POP, UP('roll', false), DOWN('swing', true), UP('roll', true), DOWN('swing', false), UP('roll', false), DOWN('swing', true), UP('roll', true),
  POP, UP('trade', false), DOWN('circle', true), UP('trade', true), DOWN('circle', false), UP('trade', false), DOWN('circle', true), UP('trade', true),
];

/** The frames of a mascot's dance; every mascot in one style has the same number of frames. */
export function danceFrames(name: string, style: DanceStyle = 'haidilao'): DanceFrame[] {
  const set = SPRITES[name] ?? SPRITES.robot!;
  if (style === 'classic') return classicFrames(name, set);
  const poses = HAIDILAO[name];
  if (poses) {
    // A one-sided crab (shell or big claw on one side) sways without turning round.
    const turn = !ONE_SIDED.has(name);
    return HAIDILAO_STEPS.map(({ pose, flip, dx, dy, beat }) => ({ sprite: flip && turn ? mirror(poses[pose]) : poses[pose], dx, dy, beat }));
  }
  // Mascots without Haidilao poses bob to the same beat: down and swayed on the beat,
  // up in the alert pose on the off-beat.
  return HAIDILAO_STEPS.map(({ dx, dy, beat }) => ({ sprite: beat === 'up' ? set.alert : set.rest, dx, dy, beat }));
}

/** The original four-frame dance. */
function classicFrames(name: string, set: { rest: Sprite; alert: Sprite }): DanceFrame[] {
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
