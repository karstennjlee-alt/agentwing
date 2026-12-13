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
