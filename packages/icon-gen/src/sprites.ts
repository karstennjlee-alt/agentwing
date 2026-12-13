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

/** Which dance the mascots do: the Haidilao dance (科目三, the default) or the original bounce. */
export type DanceStyle = 'haidilao' | 'classic';
/** Frames per second for each dance (the plugin flips through the frames at this rate). */
export const DANCE_STYLE_FPS: Record<DanceStyle, number> = { haidilao: 8, classic: 4 };

// The Haidilao dance (科目三): hips sway side to side with a bounce on every other beat, one
// claw circles up and over the head while the other swings low, feet step out and in.
// Each crab has four poses for the sway to its left (A: one claw up high and the other low,
// B: the high claw arcs over the head in a dip, C: claws swap, D: the other claw arcs over
// in a dip); the sway back is the mirror image, so the loop is eight frames.
type Poses = readonly [Sprite, Sprite, Sprite, Sprite];
const HAIDILAO: Record<string, Poses> = {
  crab: [
    [
      '...........XX',
      '...XXXXXXX.XX',
      '..XXXXXXXXXX.',
      '..XXEXXXEXX..',
      'XXXXEXXXEXX..',
      'XXXXXXXXXXX..',
      '..XXXXXXXXX..',
      '..X.X...X..X.',
    ],
    [
      '........XX...',
      '........XX...',
      '..........X..',
      '...XXXXXXXX..',
      'XXXXEXXXEXX..',
      'XXXXEXXXEXX..',
      '..XXXXXXXXX..',
      '.XX.X...X.XX.',
    ],
    [
      'XX...........',
      'XX.XXXXXXX...',
      '.XXXXXXXXXX..',
      '..XXEXXXEXXXX',
      '..XXEXXXEXXXX',
      '..XXXXXXXXX..',
      '..XXXXXXXXX..',
      '..X.X...X.X..',
    ],
    [
      '...XX........',
      '...XX........',
      '..X..........',
      '..XXXXXXXX...',
      '..XXEXXXEXX..',
      '..XXEXXXEXX..',
      '..XXXXXXXXXXX',
      '.XX.X...X..XX',
    ],
  ],
  'crab-alt': [
    [
      '..........X.X',
      '..........XXX',
      '...XXXXXXX.X.',
      '..XXEXXXEXX..',
      'X.XXEXXXEXXX.',
      'XXXXXXXXXXX..',
      '.X.XXXXXXX...',
      '..X.X..X.X...',
    ],
    [
      '......X.X....',
      '......XXX....',
      '........XXX..',
      'X.XXXXXXXXX..',
      'XXXXEXXXEXX..',
      '.XXXEXXXEXXX.',
      '..XXXXXXXXX..',
      '..X.X...X.X..',
    ],
    [
      'X.X..........',
      'XXX..........',
      '.X.XXXXXXX...',
      '..XXEXXXEXX..',
      '.XXXEXXXEXX.X',
      '..XXXXXXXXXXX',
      '...XXXXXXX.X.',
      '...X.X.X.X...',
    ],
    [
      '....X.X......',
      '....XXX......',
      '..XXX........',
      '..XXXXXXXXX.X',
      '..XXEXXXEXXXX',
      '.XXXEXXXEXXX.',
      '..XXXXXXXXX..',
      '..X.X...X.X..',
    ],
  ],
  'crab-stalk': [
    [
      '..XX.....XX.X',
      '...X.....X..X',
      '..XXXXXXXXXXX',
      '..XXEXXXEXX..',
      '.XXXXXXXXXX..',
      'XX.XXXXXXX...',
      'X..XXXXXXX...',
      '..X.X...X..X.',
    ],
    [
      '......X.X....',
      '......XXX....',
      '..XX.....XX..',
      '..XXXXXXXXX..',
      'X.XXEXXXEXX..',
      'XXXXXXXXXXX..',
      '..XXXXXXXXX..',
      '.XX.X...X.XX.',
    ],
    [
      'X.XX.....XX..',
      'X..X.....X...',
      'XXXXXXXXXXX..',
      '..XXEXXXEXX.X',
      '..XXXXXXXXXXX',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
    [
      '....X.X......',
      '....XXX......',
      '..XX.....XX..',
      '..XXXXXXXXX..',
      '..XXEXXXEXX..',
      '..XXXXXXXXX..',
      '..XXXXXXXXX.X',
      '.XX.X...X..XX',
    ],
  ],
  'crab-fists': [
    [
      '...........XX',
      '...XXXXXXX.XX',
      '..XXEXXXEXX..',
      '.XXXEXXXEXXX.',
      '..XXXXXXXXX..',
      '...XXXXXXX...',
      'XX.XXXXXXX...',
      'XX..X...X..X.',
    ],
    [
      '........XX...',
      '........XX...',
      '.............',
      'XX.XXXXXXX...',
      'XX.XEXXXEXX..',
      '.XXXEXXXEXXX.',
      '..XXXXXXXXX..',
      '.XX.X...X.XX.',
    ],
    [
      'XX...........',
      'XX.XXXXXXX...',
      '..XXEXXXEXX..',
      '.XXXEXXXEXXX.',
      '..XXXXXXXX.XX',
      '...XXXXXXX.XX',
      '...XXXXXXX...',
      '..X.X...X.X..',
    ],
    [
      '...XX........',
      '...XX........',
      '.............',
      '...XXXXXXX...',
      '..XXEXXXEXX..',
      '.XXXEXXXEXXX.',
      '...XXXXXXX.XX',
      '.XX.X...X..XX',
    ],
  ],
  'crab-round': [
    [
      '............X',
      '....XXXXX..X.',
      '..XXXXXXXXXX.',
      '.XXXEEXEEXX..',
      'XXXXEEXEEXX..',
      'X.XXXXXXXXX..',
      '...XXXXXXX...',
      '..X.X..X..X..',
    ],
    [
      '......XX.....',
      '........X.X..',
      '....XXXXX..X.',
      '..XXXXXXXXXX.',
      'XXXXEEXEEXX..',
      '.XXXEEXEEXX..',
      '..XXXXXXXXX..',
      '.X.X.X.X.X.X.',
    ],
    [
      'X............',
      '.X..XXXXX....',
      '.XXXXXXXXXX..',
      '..XXEEXEEXXX.',
      '..XXEEXEEXXXX',
      '..XXXXXXXXX.X',
      '...XXXXXXX...',
      '...X.X.X.X...',
    ],
    [
      '.....XX......',
      '..X.X........',
      '.X..XXXXX....',
      '.XXXXXXXXXX..',
      '..XXEEXEEXXXX',
      '..XXEEXEEXXX.',
      '..XXXXXXXXX..',
      '.X.X.X.X.X.X.',
    ],
  ],
};
// Sway and bounce for poses A–D (the mirrored half sways the other way).
const HAIDILAO_STEPS = [
  { dx: -1, dy: 0 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: -1 },
  { dx: 0, dy: 0 },
] as const;

/** The frames of a mascot's dance; every mascot in one style has the same number of frames. */
export function danceFrames(name: string, style: DanceStyle = 'haidilao'): DanceFrame[] {
  const set = SPRITES[name] ?? SPRITES.robot!;
  const poses = HAIDILAO[name];
  if (style === 'haidilao' && poses) {
    const half = poses.map((sprite, i) => ({ sprite, ...HAIDILAO_STEPS[i]! }));
    return [...half, ...half.map((f) => ({ sprite: mirror(f.sprite), dx: -f.dx, dy: f.dy }))];
  }
  const classic = classicFrames(name, set);
  // Mascots without Haidilao poses keep the bounce, each frame held twice at the faster rate.
  return style === 'haidilao' ? classic.flatMap((f) => [f, f]) : classic;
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
