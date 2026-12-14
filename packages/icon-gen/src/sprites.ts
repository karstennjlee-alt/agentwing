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
};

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
    return HAIDILAO_STEPS.map(({ pose, flip, dx, dy, beat }) => ({ sprite: flip ? mirror(poses[pose]) : poses[pose], dx, dy, beat }));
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
