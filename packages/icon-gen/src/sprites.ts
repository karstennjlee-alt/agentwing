// Pixel mascots as character grids: X = body colour, E = eye, . = empty.
// Each mascot has a resting frame and an "alert" frame (shown while waiting for approval).
export type Sprite = readonly string[];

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

/** One dance frame: a sprite and a nudge, in sprite pixels. */
export interface DanceFrame {
  sprite: Sprite;
  dx: number;
  dy: number;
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

export function danceFrames(name: string): DanceFrame[] {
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
