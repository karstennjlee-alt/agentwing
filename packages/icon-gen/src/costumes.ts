// Costumes for the pixel mascots: hats, glasses and the like, drawn on top of the sprite.
// Each one is placed from the frame's own rows (where its eyes are, how wide its head is), so
// it rides along as the crab dances, stretches or waves. Nothing but sunglasses covers an eye.
import { SPRITES, type Sprite } from './sprites';
import { type Eyes, findEyes, type Prop } from './idle';

export interface Costume { label: string; props(mascot: string, sprite: Sprite): Prop[] }

/** Where to dress a frame: its eyes, the forehead row just above them, and the head's edges. */
interface Fit { e: Eyes; brim: number; mid: number; headL: number; headR: number }

function fit(mascot: string, sprite: Sprite): Fit | null {
  // Head width comes from the resting pose (claws flung against the face in a dance frame
  // shouldn't stretch the headphones), measured from the eyes so it follows the frame.
  const base = SPRITES[mascot]?.rest ?? sprite;
  const be = findEyes(base);
  // A frame with its eyes shut (the stalk crab blinking or asleep) keeps its resting eye line.
  const e = findEyes(sprite) ?? be;
  if (!e || !be) return null;
  const row = base[be.top]!;
  let l = be.left, r = be.right;
  while (l > Math.max(0, be.left - 3) && row[l - 1] !== '.') l--;
  while (r < Math.min(row.length - 1, be.right + 3) && row[r + 1] !== '.') r++;
  return { e, brim: e.top - 1, mid: Math.round(e.mid), headL: e.left - (be.left - l), headR: e.right + (r - be.right) };
}

/** A hat `rows` tall whose bottom row sits on the forehead, centred over the eyes. */
const hat = (f: Fit, rows: string[], palette: Record<string, string>): Prop => ({
  rows,
  palette,
  x: f.mid - Math.floor(rows[0]!.length / 2),
  y: f.brim - rows.length + 1,
});

const dressed = (draw: (f: Fit) => Prop[]) => (mascot: string, sprite: Sprite): Prop[] => {
  const f = fit(mascot, sprite);
  return f ? draw(f) : [];
};

export const COSTUMES: Record<string, Costume> = {
  // December: a floppy red hat, white fur trim and a pompom flopping off to one side.
  santa: {
    label: 'Santa hat',
    props: dressed((f) => [
      hat(f, ['....RRP', '.RRRRR.', 'WWWWWWW'], { R: '#D62839', W: '#F7F4EE', P: '#FFFFFF' }),
    ]),
  },

  // Haidilao: a puffed white toque with a pleated band.
  chef: {
    label: "Chef's hat",
    props: dressed((f) => [
      // Puffs on top, a shaded right side for roundness, and a dark band so it reads as a hat.
      hat(f, ['.WW.WS.', 'WWWWWWS', '.WWWWS.', '.GGGGG.'], { W: '#FFFFFF', S: '#BFC4CE', G: '#6E7480' }),
    ]),
  },

  // Deal with it: dark shades over both eyes, a glint on each lens.
  sunglasses: {
    label: 'Sunglasses',
    props: dressed((f): Prop[] => {
      const { e } = f;
      return [
        {
          rows: ['SKKKSKK', 'KKK.KKK'],
          palette: { K: '#0C0C10', S: '#9FD8FF' },
          x: e.left - 1,
          y: e.top,
        },
        // Arms back to the edges of the head.
        ...(f.headL < e.left - 1 ? [{ rows: ['K'], palette: { K: '#0C0C10' }, x: e.left - 2, y: e.top }] : []),
        ...(f.headR > e.right + 1 ? [{ rows: ['K'], palette: { K: '#0C0C10' }, x: e.right + 2, y: e.top }] : []),
      ];
    }),
  },

  // A striped cone with a pompom on top.
  party: {
    label: 'Party hat',
    props: dressed((f) => [
      hat(f, ['..Y..', '..P..', '.CCC.', 'PPPPP'], { Y: '#FFE066', P: '#FF5DA2', C: '#5BD1F5' }),
    ]),
  },

  // Over-ear headphones: a band across the top of the head, cups over the ears.
  headphones: {
    label: 'Headphones',
    props: dressed((f) => {
      const l = f.headL - 1, r = f.headR + 1;
      const w = r - l + 1;
      // An arc: flat over the crown, stepping down to the cups.
      const top = '..' + 'B'.repeat(w - 4) + '..';
      const side = '.B' + '.'.repeat(w - 4) + 'B.';
      const cup = 'CC' + '.'.repeat(w - 4) + 'CC';
      const pad = 'CA' + '.'.repeat(w - 4) + 'AC';
      return [{ rows: [top, side, cup, pad], palette: { B: '#E8E8EE', C: '#B9BDC7', A: '#5AC8FA' }, x: l, y: f.e.top - 2 }];
    }),
  },

  // A curly handlebar moustache under the eyes: reads at a glance even at key size (a bow
  // tie had no room — these crabs have no neck).
  moustache: {
    label: 'Moustache',
    props: dressed((f) => [
      { rows: ['K.....K', '.KK.KK.'], palette: { K: '#2A1A10' }, x: f.mid - 3, y: f.e.bottom + 1 },
    ]),
  },

  // A tiny gold crown with a ruby and a sapphire.
  crown: {
    label: 'Tiny crown',
    props: dressed((f) => [
      hat(f, ['Y.Y.Y', 'YYYYY', 'RYBYR'], { Y: '#FFCB3D', R: '#E8435A', B: '#4DA3FF' }),
    ]),
  },
};
