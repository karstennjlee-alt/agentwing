// The click reaction: pressing an agent key startles its mascot for a moment. It jumps a
// little with its claws thrown up, eyes wide and mouth open, and a "!" pops up beside its
// head. Then it settles back. Short and quiet, because agent keys get pressed all the time.
// Frames are built from the mascot's own sprites (its alert pose is the startled one), so
// every mascot keeps its shape and costumes stay put.
import { SPRITES, type Sprite } from './sprites';
import { type ExtraFrame, findEyes, type Prop } from './idle';

/** Frame rate and length: 7 frames at 10 fps, 0.7 s in all. */
export const REACT_FPS = 10;
export const REACT_MS = 700;

const INK = '#1A1A1E'; // the eye colour on the key, for the mouth
const BANG = '#FFD84D';

/** Eyes opened wide: each eye grows a pixel up (or down, if the face ends above it). */
function wideEyes(s: Sprite): Sprite {
  const e = findEyes(s);
  if (!e) return s;
  const g = s.map((row) => [...row]);
  const cols = [...new Set(s.flatMap((row) => [...row].flatMap((v, c) => (v === 'E' ? [c] : []))))];
  const grow = (r: number): boolean => r >= 0 && r < g.length && cols.every((c) => g[r]![c] === 'X');
  const row = grow(e.top - 1) ? e.top - 1 : grow(e.bottom + 1) ? e.bottom + 1 : -1;
  if (row < 0) return s;
  for (const c of cols) g[row]![c] = 'E';
  return g.map((r) => r.join(''));
}

/** A little "o" of surprise under the eyes, if there's face there. */
function gasp(s: Sprite): Prop[] {
  const e = findEyes(s);
  if (!e) return [];
  const c = Math.round(e.mid);
  const r = e.bottom + 1;
  return s[r]?.[c] === 'X' ? [{ rows: ['M'], palette: { M: INK }, x: c, y: r }] : [];
}

/** The "!" beside the head, top right; `dy` undoes the jump so it stays where it popped up. */
const bang = (dy: number, short = false): Prop => ({
  rows: short ? ['B', 'B', '.', 'B'] : ['B', 'B', 'B', '.', 'B'],
  palette: { B: BANG },
  x: 15,
  y: (short ? -1 : -2) - dy,
});

/** The reaction for a mascot (an unknown one is drawn as the robot, as on the key). */
export function reactFrames(mascot: string): ExtraFrame[] {
  const set = SPRITES[mascot] ?? SPRITES.robot!;
  const { rest, alert } = set;
  const jump = wideEyes(alert);
  const stare = wideEyes(rest);
  // `dress`: costumes fit the pose as drawn, not the widened eyes (a hat mustn't rise with them).
  const f = (sprite: Sprite, dress: Sprite, dy: number, props: Prop[]): ExtraFrame => ({ sprite, dress, dx: 0, dy, props });
  return [
    f(jump, alert, -1, [...gasp(jump), bang(-1, true)]),
    f(jump, alert, -1, [...gasp(jump), bang(-1)]),
    f(jump, alert, 0, [...gasp(jump), bang(0)]),
    f(stare, rest, 0, [bang(0)]),
    f(stare, rest, 0, [bang(0)]),
    f(rest, rest, 0, [bang(0)]),
    f(rest, rest, 0, []),
  ];
}
