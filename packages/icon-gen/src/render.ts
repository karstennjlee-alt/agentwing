// deck.yaml + state.json → key images (~/.agentdeck/render/key-NN.png, 144×144) and the
// right-hand strip (~/.agentdeck/strip/side-0N.bmp, 95×95 each, sliced from one 95×285
// banner). Files are only rewritten when their bytes change, so watchers repaint only
// what actually changed.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import {
  agentState,
  keyAt,
  pad2,
  paths,
  writeAtomic,
  type AgentConfig,
  type AgentState,
  type DeckConfig,
  type DeckState,
  type KeyConfig,
} from '@agentdeck/core';
import { rgbaToBmp } from './bmp';
import { appIcon, override, resolveIcon } from './assets';
import { CLASSIC_FPS, classicFrames, type DanceFrame, SPRITES, type Sprite, spriteSize, spriteSvg } from './sprites';
import { DANCES, type ExtraFrame, NOODLE_STEPS, type Prop } from './dances';
import { IDLE } from './idle';
import { WORKING } from './working';
import { REACT_FPS, REACT_MS, reactFrames } from './react';
import { COSTUMES, HATS } from './costumes';

/** Press feedback: key scale per frame at PRESS_FPS (shrink, then pop back and hold). */
const PRESS_SCALES = [0.9, 0.84, 0.84, 0.92, 1, 1];
const PRESS_FPS = 20;

export const KEY_SIZE = 144;
/** The AKP153E's own key size: the native files DeckBridge shows 1:1. */
export const NATIVE_SIZE = 95;

/** Output px per design unit for the image being built (designs use a 144-unit grid). */
let scale = 1;
export const STRIP_W = 95;
export const STRIP_H = 285;

export const STATUS_COLOR: Record<AgentState, string> = {
  offline: '#3A3A40',
  idle: '#8A8A92',
  thinking: '#E5B566',
  needs_approval: '#E5484D',
  done: '#46A758',
};
export const STATUS_WORD: Record<AgentState, string> = {
  offline: 'OFF',
  idle: 'IDLE',
  thinking: 'WORK',
  needs_approval: 'WAIT',
  done: 'DONE',
};

/** Font name in deck.yaml → its family and file (all in macOS). */
const FONT_FAMILY: Record<string, { family: string; file: string }> = {
  helvetica: { family: 'Helvetica Neue', file: 'HelveticaNeue.ttc' },
  avenir: { family: 'Avenir Next', file: 'Avenir Next.ttc' },
  'sf-compact': { family: '.SF Compact', file: 'SFCompact.ttf' },
  menlo: { family: 'Menlo', file: 'Menlo.ttc' },
  'avenir-condensed': { family: 'Avenir Next Condensed', file: 'Avenir Next Condensed.ttc' },
  georgia: { family: 'Georgia', file: 'Supplemental/Georgia Bold.ttf' },
  charter: { family: 'Charter', file: 'Supplemental/Charter.ttc' },
  rockwell: { family: 'Rockwell', file: 'Supplemental/Rockwell.ttc' },
  clarendon: { family: 'Superclarendon', file: 'Supplemental/SuperClarendon.ttc' },
  typewriter: { family: 'American Typewriter', file: 'Supplemental/AmericanTypewriter.ttc' },
};
/** `agentdeck font test serif`: five serifs that hold up at 95 px. */
export const FONT_TEST_SERIF = ['georgia', 'charter', 'rockwell', 'clarendon', 'typewriter'] as const;
/** `agentdeck font test`: one font per column, everything on the key in it. */
export const FONT_TEST = ['helvetica', 'avenir', 'sf-compact', 'menlo', 'avenir-condensed'] as const;
const FONT_FILES = Object.values(FONT_FAMILY)
  .map((f) => `/System/Library/Fonts/${f.file}`)
  .filter((f) => existsSync(f));
/** The fonts of the deck being drawn (set from deck.theme by useFonts). */
let SANS = 'Helvetica Neue';
let MONO = 'Menlo';
function useFonts(deck: DeckConfig, state?: DeckState, slot?: number): void {
  if (state?.fontTest && slot) {
    const set = state.fontTest === 'serif' ? FONT_TEST_SERIF : FONT_TEST;
    SANS = MONO = FONT_FAMILY[set[(slot - 1) % 5]!]!.family;
    return;
  }
  SANS = FONT_FAMILY[deck.theme.font]?.family ?? 'Helvetica Neue';
  MONO = FONT_FAMILY[deck.theme.command_font]?.family ?? 'Menlo';
}

/** Key captions: bold and bright enough to read on a 95 px panel. */
const LABEL = '#B4B4BC';
const caption = (s: string, fill = LABEL): string => text(s, 72, 131, 21, fill, { weight: 'bold' });

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function svgDoc(w: number, h: number, bg: string, body: string, out = w): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${out}" height="${Math.round((h * out) / w)}" viewBox="0 0 ${w} ${h}">
<defs><filter id="mono"><feColorMatrix type="saturate" values="0"/></filter></defs>
<rect width="${w}" height="${h}" fill="${bg}"/>${body}</svg>`;
}

// Loaded on first render only: `agentdeck sync` runs every few seconds and rarely draws.
let ResvgCtor: typeof import('@resvg/resvg-js').Resvg | null = null;

function rasterize(svg: string): { png: Buffer; pixels: Uint8Array; width: number; height: number } {
  ResvgCtor ??= (createRequire(import.meta.url)('@resvg/resvg-js') as typeof import('@resvg/resvg-js')).Resvg;
  const img = new ResvgCtor(svg, { font: { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: 'Helvetica Neue' } }).render();
  return { png: img.asPng(), pixels: img.pixels, width: img.width, height: img.height };
}

const text = (s: string, x: number, y: number, size: number, fill: string, opts: { font?: string; weight?: string } = {}): string =>
  `<text x="${x}" y="${y}" font-family="${opts.font ?? SANS}" font-weight="${opts.weight ?? 'normal'}" font-size="${size}" fill="${fill}" text-anchor="middle">${esc(s)}</text>`;

/**
 * The agent's mascot inside a w×h box at (x, y): the user's own art from ~/.agentdeck
 * (brands/<mascot> or custom-icons/<mascot>) if present, else the original pixel sprite.
 * No company's mark is ever drawn here by default.
 */
function mascot(agent: AgentConfig, state: AgentState, x: number, y: number, w: number, h: number, play: Play | null = null): string {
  const local = override(agent.mascot);
  if (local) return `<image href="${local}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"/>`;
  const set = SPRITES[agent.mascot] ?? SPRITES.robot!;
  const step = play ? play.motion.frames[play.frame % play.motion.frames.length]! : null;
  const sprite = step ? step.sprite : state === 'needs_approval' ? set.alert : set.rest;
  // Snap to whole output pixels: every sprite pixel becomes an exact block, at any size.
  // (Sized from the resting pose, so dance frames keep the same pixel size.)
  const { w: cw, h: ch } = spriteSize(set.rest);
  const cell = Math.floor(Math.min((w * scale) / cw, (h * scale) / ch));
  const costume = costumeNow(agent);
  // A hat needs headroom: drop the mascot a row so the hat clears the title above.
  const hatDrop = costume && HATS.has(costume) ? cell : 0;
  const box = { x: Math.round(x * scale + (w * scale - cw * cell) / 2), y: Math.round(y * scale + (h * scale - ch * cell) / 2) + hatDrop, w: cw * cell, h: ch * cell, cell };
  const ox = box.x + Math.round((step?.dx ?? 0) * cell);
  const oy = box.y + Math.round((step?.dy ?? 0) * cell);
  const art = spriteSvg(sprite, ox, oy, cell, agent.color, '#1A1A1E');
  let fx = { under: '', over: '' };
  if (step && play!.motion.fx !== 'none') {
    fx = danceFx(step as DanceFrame, play!.frame % play!.motion.frames.length, play!.motion.frames.length, box, ox, oy, agent.color, play!.motion.fx === 'all');
    if (play!.motion.fx === 'shadow') fx.over = '';
  }
  const props = (step?.props ?? []).map((p) => propSvg(p, ox, oy, cell, agent.color)).join('');
  const worn = costume ? COSTUMES[costume]!.props(agent.mascot, step?.dress ?? sprite).map((p) => propSvg(p, ox, oy, cell, agent.color)).join('') : '';
  return `<g transform="scale(${1 / scale})" shape-rendering="crispEdges">${fx.under}${art}${props}${worn}${fx.over}</g>`;
}

/** The agent's colour darkened, for a claw held in front of its body ('dark' in a prop). */
function shade(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1]!, 16);
  const d = (v: number): string => Math.round(v * 0.68).toString(16).padStart(2, '0');
  return `#${d((n >> 16) & 255)}${d((n >> 8) & 255)}${d(n & 255)}`;
}

/** … and lightened, for forearms that should stand out from the body ('light' in a prop). */
function tint(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1]!, 16);
  const l = (v: number): string => Math.round(v + (255 - v) * 0.65).toString(16).padStart(2, '0');
  return `#${l((n >> 16) & 255)}${l((n >> 8) & 255)}${l(n & 255)}`;
}

/** A prop (hat, confetti, coffee…) in sprite pixels from the sprite's top-left; the colour
 *  'body' is the agent's colour, 'dark' a shade of it and 'light' a tint. */
function propSvg(p: Prop, ox: number, oy: number, cell: number, body: string): string {
  let out = '';
  p.rows.forEach((row, j) => {
    [...row].forEach((ch, i) => {
      const c = p.palette[ch];
      if (ch === '.' || !c) return;
      out += `<rect x="${ox + Math.round(p.x * cell) + i * cell}" y="${oy + Math.round(p.y * cell) + j * cell}" width="${cell}" height="${cell}" fill="${c === 'body' ? body : c === 'dark' ? shade(body) : c === 'light' ? tint(body) : c}"/>`;
    });
  });
  return out;
}

/** An animation a mascot can play: its frames, their rate, and which dance effects it gets. */
export interface Motion {
  frames: ExtraFrame[];
  fps: number;
  /** all: shadow, notes and sparkles; sparkle: no notes (the noodle's claws reach where they
   *  float); shadow: shadow only; none. */
  fx: 'all' | 'sparkle' | 'shadow' | 'none';
}
interface Play {
  motion: Motion;
  frame: number;
}

/** A small stable hash, to pick a dance or idle animation per agent. */
const pick = (seed: string, n: number): number => [...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % n;

/** The dance an agent does: the one asked for, else the theme's; "random" picks one per dance. */
export function danceMotion(deck: DeckConfig, mascotName: string, style: string, seed = '', costume: string | null = null): Motion {
  let name = style;
  if (name.startsWith('idle:')) {
    // A showcase of an idle animation on demand (agentdeck dance <secs> idle:<name>).
    const anim = IDLE[name.slice(5)];
    const frames = anim?.frames(mascotName);
    if (anim && frames) return { frames, fps: anim.fps, fx: 'none' };
    name = 'noodle';
  }
  if (name.startsWith('work:')) {
    // … or a working one (agentdeck dance <secs> work:<name>).
    const anim = WORKING[name.slice(5)];
    const frames = anim?.frames(mascotName, costume);
    if (anim && frames) return { frames, fps: anim.fps, fx: 'none' };
    name = 'noodle';
  }
  if (name === 'random') {
    const all = Object.keys(DANCES);
    name = all[pick(seed, all.length)]!;
  }
  if (name === 'classic') return { frames: classicFrames(mascotName), fps: CLASSIC_FPS, fx: 'shadow' };
  const dance = DANCES[name];
  const frames = dance?.frames(mascotName);
  if (dance && frames && name === 'swivel') return { frames, fps: (deck.theme.dance_bpm * dance.framesPerBeat) / 60, fx: 'shadow' };
  if (dance && frames && name !== 'noodle') return { frames, fps: (dance.bpm * dance.framesPerBeat) / 60, fx: 'shadow' };
  // The noodle follows the theme's tempo. Mascots without poses bob along to the same beat:
  // swayed on the beat, up in the alert pose on the off-beat.
  const set = SPRITES[mascotName] ?? SPRITES.robot!;
  const noodle = DANCES.noodle!;
  const bob = (): ExtraFrame[] => NOODLE_STEPS.map(({ dx, dy, beat }) => ({ dx, dy, beat, sprite: beat === 'up' ? set.alert : set.rest }));
  const fps = (deck.theme.dance_bpm * noodle.framesPerBeat) / 60;
  const posed = noodle.frames(mascotName);
  return posed ? { frames: posed, fps, fx: 'sparkle' } : { frames: bob(), fps, fx: 'all' };
}

/** What an agent's mascot is doing right now: dancing, an idle or working animation, or nothing. */
export function motionOf(deck: DeckConfig, state: DeckState, id: string, now = Date.now()): Motion | null {
  const agent = shownAgent(deck, state, id);
  const costume = deck.agents[id]!.costume ?? deck.theme.costume;
  if (isReacting(state, id, now)) return { frames: reactFrames(agent.mascot), fps: REACT_FPS, fx: 'none' };
  if (isDancing(state, id, now)) return danceMotion(deck, agent.mascot, state.dancing!.style ?? deck.theme.dance, `${id}${state.dancing!.until}`, costume);
  if (!state.bindings[id]) return null;
  const st = agentState(state, id);
  // Shuffle: a different one per agent and hour.
  const shuffled = <T>(set: Record<string, T>, name: string): T | undefined =>
    set[name === 'shuffle' ? Object.keys(set)[pick(`${id}${Math.floor(now / 3_600_000)}`, Object.keys(set).length)]! : name];
  if (st === 'thinking') {
    const anim = shuffled(WORKING, deck.theme.working);
    const frames = anim?.frames(agent.mascot, costume);
    return anim && frames ? { frames, fps: anim.fps, fx: 'none' } : null;
  }
  if (st !== 'idle') return null;
  const anim = shuffled(IDLE, deck.theme.idle);
  const frames = anim?.frames(agent.mascot);
  return anim && frames ? { frames, fps: anim.fps, fx: 'none' } : null;
}

/** The costume keySvg draws on the agent being drawn (set by agentKey). */
let costumeFor: string | null = null;
const costumeNow = (agent: AgentConfig): string | null => {
  void agent;
  return costumeFor && costumeFor !== 'none' && COSTUMES[costumeFor] ? costumeFor : null;
};

// While a mascot dances: a soft shadow on the floor, music notes floating up beside it and a
// sparkle on each bar's downbeat. All in output pixels on a grid of half sprite pixels, inside
// the band between the title (y 44) and the status word (y 106).
const SHADOW = '#8A8A92';
const SPARKLE = '#FFF6D5';
const NOTE: Sprite = ['.XX.', '.X.X', '.X..', 'XX..', 'XX..'];
const STAR: Sprite = ['.X.', 'XXX', '.X.'];
const TWINKLE: Sprite = ['X.X', '...', 'X.X'];
/** How a floating note fades over its eight frames. */
const NOTE_FADE = [0.45, 0.85, 1, 1, 0.95, 0.8, 0.55, 0.3];

function pixels(s: Sprite, x: number, y: number, p: number, fill: string, opacity = 1): string {
  const out = spriteSvg(s, x, y, p, fill, fill);
  return opacity < 1 ? `<g opacity="${opacity}">${out}</g>` : out;
}

function danceFx(
  step: DanceFrame,
  frame: number,
  count: number,
  box: { x: number; y: number; w: number; h: number; cell: number },
  ox: number,
  oy: number,
  color: string,
  notes: boolean,
): { under: string; over: string } {
  const p = Math.max(1, Math.round(box.cell / 2));
  const ground = box.y + box.h;
  const top = Math.ceil(44 * scale);
  // Shadow: two pixel rows under the feet, wide in a squat, narrow and faint on a lift.
  const lifted = step.dy < 0 && !step.planted;
  const cells = step.beat === 'pop' ? 12 : lifted ? 7 : 10;
  const sw = Math.round((cells * box.cell) / (2 * p)) * 2 * p;
  const cx = ox + box.w / 2;
  const alpha = lifted ? 0.25 : 0.4;
  const under =
    `<g opacity="${alpha}" fill="${SHADOW}">` +
    `<rect x="${Math.round(cx - sw / 2)}" y="${ground - p}" width="${sw}" height="${p}"/>` +
    `<rect x="${Math.round(cx - sw / 2) + 2 * p}" y="${ground}" width="${sw - 4 * p}" height="${p}"/></g>`;
  if (!step.beat || count % 16 !== 0) return { under, over: '' };
  let over = '';
  // Notes: one every two beats, left and right in turn, rising over a bar and fading out.
  const left = box.x - 7 * p;
  const right = box.x + box.w + 3 * p;
  const start = ground - 6 * p;
  for (let spawn = 0; notes && spawn < 16; spawn += 4) {
    const age = (frame - spawn + 16) % 16;
    if (age >= 8) continue;
    const nx = (spawn % 8 === 0 ? left : right) + (Math.floor(age / 2) % 2) * p;
    const ny = Math.round(start - (age * (start - top)) / 7);
    over += pixels(NOTE, nx, ny, p, color, NOTE_FADE[age]!);
  }
  // Sparkle beside the flung-up claws on the bar's downbeat, a twinkle on the off-beat after.
  if (step.beat === 'pop' || (step.beat === 'up' && frame % 8 === 1)) {
    const star = step.beat === 'pop' ? STAR : TWINKLE;
    const sy = Math.max(top, oy - p);
    over += pixels(star, ox - 4 * p, sy, p, SPARKLE, 0.9) + pixels(star, ox + box.w + p, sy, p, SPARKLE, 0.9);
  }
  return { under, over };
}

const MASCOT_FOR_CLI: Record<string, string> = { codex: 'codex', gemini: 'gemini', aider: 'robot', opencode: 'robot', goose: 'robot' };

/** The agent as shown: its key's config, adjusted to the session actually bound to it. */
function shownAgent(deck: DeckConfig, state: DeckState, id: string): AgentConfig {
  const agent = deck.agents[id]!;
  const b = state.bindings[id];
  if (!b) return agent;
  const mascot = b.cli === 'claude' ? (agent.mascot.startsWith('crab') ? agent.mascot : 'crab') : (MASCOT_FOR_CLI[b.cli] ?? 'robot');
  const name = b.title ?? (b.cwd ? basename(b.cwd) || '/' : agent.label);
  const label = name.length > 9 ? `${name.slice(0, 8)}…` : name;
  return { ...agent, cli: b.cli, mascot: mascot as AgentConfig['mascot'], label };
}

/** What the bottom of an agent key says. */
export const AGENT_WORD: Record<AgentState, string> = {
  offline: 'NEW',
  idle: 'IDLE',
  thinking: 'WORKING',
  needs_approval: 'APPROVE',
  done: 'DONE',
};

// Agent key layout (144-unit grid): title band on top, mascot in the middle, status below.
const TITLE = { x0: 8, x1: 136, top: 8, bottom: 40, base: 31, size: 19 } as const;

/** The full title an agent key shows: the session's title, else its folder; "Claude" when free. */
export function agentTitle(deck: DeckConfig, state: DeckState, id: string): string {
  const b = state.bindings[id];
  const agent = deck.agents[id]!;
  if (!b) return deck.clis[agent.cli]?.command === 'claude' ? 'Claude' : (deck.clis[agent.cli]?.command ?? agent.label);
  return b.title ?? (b.cwd ? basename(b.cwd) || '/' : agent.label);
}

/**
 * `title: 'static'` draws the title (shortened with … if long); 'none' leaves the band empty
 * so a scrolling title can be laid over it frame by frame.
 */
function agentKey(deck: DeckConfig, state: DeckState, id: string, title: 'static' | 'none' = 'static'): string {
  const agent = shownAgent(deck, state, id);
  const st = agentState(state, id);
  const bound = !!state.bindings[id];
  const { foreground: fg, muted } = deck.theme;
  const active = state.active === id ? `<rect x="3" y="3" width="138" height="138" rx="20" fill="none" stroke="${agent.color}" stroke-width="4"/>` : '';
  const full = agentTitle(deck, state, id);
  let shown = full;
  for (let n = full.length - 1; n > 1 && !titleFits(deck, shown); n--) shown = `${full.slice(0, n).trimEnd()}…`;
  const head = title === 'static' ? text(shown, 72, TITLE.base, TITLE.size, bound ? fg : muted, { weight: 'bold' }) : '';
  const word = bound ? AGENT_WORD[st] : '+ NEW';
  const color = bound ? (st === 'idle' ? LABEL : STATUS_COLOR[st]) : muted;
  // Crabs with no session are dimmed, except while a dance (or `agentdeck dance` demo) plays.
  const dim = bound || isDancing(state, id) ? '' : ' opacity="0.4"';
  const motion = playing ? motionOf(deck, state, id) : null;
  costumeFor = deck.agents[id]!.costume ?? deck.theme.costume;
  return `${head}<g${dim}>${mascot(agent, st, 26, 46, 92, 56, motion ? { motion, frame: frameNow } : null)}</g>
${text(word, 72, 129, 19, color, { weight: 'bold' })}${active}`;
}

const CHECK = 'M52 64 L66 78 L94 48';
const CROSS = 'M54 46 L90 82 M90 46 L54 82';

function presetKey(deck: DeckConfig, state: DeckState, key: Extract<KeyConfig, { type: 'preset' }>): string {
  const { foreground: fg, muted } = deck.theme;
  const st = state.active ? agentState(state, state.active) : 'offline';
  const label = key.label ?? key.preset;
  if (key.preset === 'interrupt') {
    // Stop: a stop square in a ring, lit red while the session is working (when it matters).
    const on = st === 'thinking' || st === 'needs_approval';
    const ring = on ? `<circle cx="72" cy="64" r="40" fill="#E5484D"/>` : `<circle cx="72" cy="64" r="38" fill="none" stroke="${muted}" stroke-width="5"/>`;
    return `${ring}<rect x="56" y="48" width="32" height="32" rx="6" fill="${on ? '#FFFFFF' : muted}"/>${caption(label === 'interrupt' ? 'Stop' : label, on ? fg : LABEL)}`;
  }
  const waiting = st === 'needs_approval';
  const tint = key.preset === 'approve' ? '#46A758' : '#E5484D';
  const glyph = key.preset === 'approve' ? CHECK : CROSS;
  const circle = waiting
    ? `<circle cx="72" cy="64" r="40" fill="${tint}"/>`
    : `<circle cx="72" cy="64" r="40" fill="none" stroke="${muted}" stroke-width="3"/>`;
  return `${circle}<path d="${glyph}" fill="none" stroke="${waiting ? '#FFFFFF' : muted}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
${caption(label, waiting ? fg : LABEL)}`;
}

const KEY_GLYPH: Record<string, string> = { Escape: 'esc', Enter: '↵', Tab: 'tab', BSpace: '⌫', Up: '↑', Down: '↓' };
const glyphFor = (k: string): string => KEY_GLYPH[k] ?? (/^C-(.)$/.test(k) ? `^${k.slice(2).toUpperCase()}` : k);

function sendKey(deck: DeckConfig, key: Extract<KeyConfig, { type: 'send' }>, armed = false): string {
  const { foreground: fg, muted } = deck.theme;
  if (armed) {
    const shown = key.text && !key.text.startsWith('/') && key.label ? key.label : (key.text ?? '');
    return `<rect x="4" y="4" width="136" height="136" rx="20" fill="none" stroke="#E5B566" stroke-width="5"/>
${text(shown, 72, 62, Math.min(34, Math.floor(124 / (shown.length * 0.6))), fg, { font: MONO, weight: 'bold' })}
${text('press again', 72, 104, 20, '#E5B566', { weight: 'bold' })}`;
  }
  // A shell command (`!git status`) or a prompt for Claude ("commit and push…") shows its
  // short label in up to two lines, tagged "shell" / "ask claude"; slash commands show as typed.
  if (key.text && !key.text.startsWith('/') && key.label) return wordsKey(key.label, key.text.startsWith('!') ? 'shell' : 'ask claude', fg, muted);
  const big = key.text ?? key.keys!.map(glyphFor).join(' ');
  // One size for every slash command on the deck, set by the longest, so /model and /compact
  // match. Menlo is 0.6 em per character: the longest fills ~136 of the 144 units.
  const longest = Math.max(
    big.length,
    ...Object.values(deck.keys).flatMap((k) => (k.type === 'send' && k.text?.startsWith('/') ? [k.text.length] : [])),
  );
  const size = Math.min(50, Math.floor(136 / (longest * 0.6)));
  const sub = key.label && key.text?.replace(/^\//, '') !== key.label ? caption(key.label) : '';
  return `${text(big, 72, sub ? 78 : 84, size, fg, { font: MONO, weight: 'bold' })}${sub}`;
}

/** A label in up to two lines of the command font, with a small tag under it. */
function wordsKey(label: string, tag: string, fg: string, muted: string): string {
  const words = label.split(/\s+/);
  const half = Math.ceil(words.length / 2);
  const lines = words.length > 1 && label.length > 8 ? [words.slice(0, half).join(' '), words.slice(half).join(' ')] : [label];
  const widest = Math.max(...lines.map((l) => l.length));
  const size = Math.min(34, Math.floor(130 / (widest * 0.6)));
  const top = lines.length === 2 ? 62 - size * 0.55 : 70;
  const body = lines.map((l, i) => text(l, 72, top + i * size * 1.1, size, fg, { font: MONO, weight: 'bold' })).join('');
  return `${body}${caption(tag, muted)}`;
}

/** Run keys: their label (or the command), tagged "run"; armed like a confirm send key. */
function runKey(deck: DeckConfig, key: Extract<KeyConfig, { type: 'run' }>, armed = false): string {
  const { foreground: fg, muted } = deck.theme;
  const label = key.label ?? key.command.split(/\s+/).slice(0, 2).join(' ');
  if (armed) {
    return `<rect x="4" y="4" width="136" height="136" rx="20" fill="none" stroke="#E5B566" stroke-width="5"/>
${text(label, 72, 62, Math.min(34, Math.floor(124 / (label.length * 0.6))), fg, { font: MONO, weight: 'bold' })}
${text('press again', 72, 104, 20, '#E5B566', { weight: 'bold' })}`;
  }
  return wordsKey(label, 'run', fg, muted);
}

function iconKey(deck: DeckConfig, key: KeyConfig, image: string | null, vector: { path: string; hex: string } | null, label: string): string {
  const { foreground: fg, muted } = deck.theme;
  const mono = key.style === 'monochrome' ? ' filter="url(#mono)"' : '';
  let art: string;
  if (image) art = `<image href="${image}" x="24" y="6" width="96" height="96"${mono}/>`;
  else if (vector) {
    const fill = key.style === 'color' ? vector.hex : fg;
    art = `<g transform="translate(40,22) scale(2.6667)"><path d="${vector.path}" fill="${fill}"/></g>`;
  } else art = text(label.slice(0, 10), 72, 76, 22, fg, { weight: 'bold' });
  return `${art}${caption(label)}`;
}

type AppStyle = 'classic' | 'big' | 'icon' | 'logo';

/** An open_app key in one of the theme's styles; a green dot when the app is running. */
function appKey(deck: DeckConfig, key: Extract<KeyConfig, { type: 'open_app' }>, style: AppStyle, running: boolean): string {
  const label = key.label ?? key.app;
  const icon = key.icon ? resolveIcon(key.icon) : null;
  const image = icon && 'image' in icon ? icon.image : icon ? null : appIcon(key.app);
  const vector = icon && 'path' in icon ? icon : null;
  if (style === 'classic' || (!image && !vector)) return iconKey(deck, key, image, vector, label);
  const dot = running ? `<circle cx="126" cy="18" r="10" fill="#30D158" stroke="${deck.theme.background}" stroke-width="3"/>` : '';
  if (style === 'logo') {
    const logo = resolveIcon(`si:${key.app.toLowerCase().replace(/[^a-z0-9]/g, '')}`);
    if (logo && 'path' in logo)
      return key.show_label === false
        ? `<g transform="translate(18,18) scale(4.5)"><path d="${logo.path}" fill="${logo.hex}"/></g>${dot}`
        : `<g transform="translate(30,12) scale(3.5)"><path d="${logo.path}" fill="${logo.hex}"/></g>${caption(label, deck.theme.foreground)}${dot}`;
  }
  const art = (x: number, y: number, w: number): string =>
    image ? `<image href="${image}" x="${x}" y="${y}" width="${w}" height="${w}"/>` : `<g transform="translate(${x + w * 0.15},${y + w * 0.15}) scale(${(w * 0.7) / 24})"><path d="${vector!.path}" fill="${vector!.hex}"/></g>`;
  if (style === 'icon') return `${art(-6, -6, 156)}${dot}`;
  return `${art(8, -6, 128)}${text(label, 72, 134, 20, deck.theme.foreground, { weight: 'bold' })}${dot}`;
}

/** The animation frame keySvg draws (null: the still image, no animation). */
let frameNow = 0;
let playing = false;

export const isDancing = (state: DeckState, id: string, now = Date.now()): boolean =>
  !!state.dancing && now < state.dancing.until && state.dancing.agents.includes(id);

/** An agent key just pressed: its mascot does the click reaction (see react.ts). */
export const isReacting = (state: DeckState, id: string, now = Date.now()): boolean => !!state.react && now < state.react.until && state.react.agent === id;

/** The reaction renderAll last started: the CLI pins its end in state (see `press`). */
export let reactStarted: { agent: string; until: number } | null = null;

export function keySvg(deck: DeckConfig, state: DeckState, slot: number, size = KEY_SIZE, frame: number | null = null, title: 'static' | 'none' = 'static'): string {
  useFonts(deck, state, slot);
  scale = size / KEY_SIZE;
  playing = frame !== null;
  frameNow = frame ?? 0;
  const { background: bg } = deck.theme;
  const whole = override(`key-${pad2(slot)}`);
  if (whole) return svgDoc(KEY_SIZE, KEY_SIZE, bg, `<image href="${whole}" width="144" height="144"/>`, size);
  const key = keyAt(deck, slot);
  let body = '';
  switch (key.type) {
    case 'agent':
      body = agentKey(deck, state, key.agent, title);
      break;
    case 'preset':
      body = presetKey(deck, state, key);
      break;
    case 'send':
      body = sendKey(deck, key, state.armed?.slot === slot);
      break;
    case 'run':
      body = runKey(deck, key, state.armed?.slot === slot);
      break;
    case 'open_app': {
      if (state.appTest && slot >= 11 && slot <= 15) {
        const demo = ['classic', 'big', 'icon', 'logo', 'big'] as const;
        body = appKey(deck, { type: 'open_app', app: 'Spotify' }, demo[slot - 11]!, slot === 15);
        break;
      }
      // A key's own show_label turns the theme's style into its with/without-label twin.
      let style: AppStyle = deck.theme.app_style;
      if (key.show_label === false && (style === 'big' || style === 'classic')) style = 'icon';
      if (key.show_label === true && style === 'icon') style = 'big';
      body = key.icon
        ? appKey(deck, key, style === 'logo' ? 'big' : style, false)
        : appKey(deck, key, style, (state.running ?? []).includes(key.app));
      break;
    }
    case 'open_url':
    case 'shortcut': {
      const icon = key.icon ? resolveIcon(key.icon) : null;
      const label = key.label ?? (key.type === 'shortcut' ? key.shortcut : new URL(key.url).hostname);
      body = iconKey(deck, key, icon && 'image' in icon ? icon.image : null, icon && 'path' in icon ? icon : null, label);
      break;
    }
    case 'empty':
      break;
  }
  return svgDoc(KEY_SIZE, KEY_SIZE, bg, body, size);
}

/** C1 / C2 for Claude agents, CX for Codex, G1 for Gemini; otherwise the badge. */
export function sessionTag(agent: AgentConfig): string {
  if (agent.cli === 'codex') return 'CX';
  const prefix = ({ claude: 'C', gemini: 'G' } as Record<string, string>)[agent.cli];
  return prefix ? `${prefix}${agent.badge}`.slice(0, 2) : agent.badge.slice(0, 2);
}

export function stripSvg(deck: DeckConfig, state: DeckState): string {
  useFonts(deck);
  scale = 1;
  const { background: bg, muted } = deck.theme;
  const id = state.active && deck.agents[state.active] ? state.active : null;
  if (!id) {
    return svgDoc(STRIP_W, STRIP_H, bg, `${text('AGENT', 47.5, 140, 18, muted, { weight: 'bold' })}${text('DECK', 47.5, 162, 18, muted, { weight: 'bold' })}`);
  }
  // Three separate buttons, 95 units each, every one complete on its own:
  // 1 who (mascot + status) · 2 what (session title) · 3 how full (context ring).
  const agent = shownAgent(deck, state, id);
  const st = agentState(state, id);
  const b = state.bindings[id];
  costumeFor = deck.agents[id]!.costume ?? deck.theme.costume;
  const who = `${mascot(agent, st, 14, 8, 67, 56)}
${text(AGENT_WORD[st], 47.5, 84, 15, st === 'idle' ? LABEL : STATUS_COLOR[st], { weight: 'bold' })}`;
  const lines = wrapWords(agentTitle(deck, state, id), 10, 4);
  const top = 95 + 47.5 - ((lines.length - 1) * 17) / 2 + 5;
  const what = lines.map((l, i) => text(l, 47.5, top + i * 17, 14, deck.theme.foreground, { weight: 'bold' })).join('');
  const how = b?.context ? contextRing(b.context, muted) : text(b?.cwd ? basename(b.cwd).slice(0, 12) : '', 47.5, 242, 12, muted, { weight: 'bold' });
  return svgDoc(STRIP_W, STRIP_H, bg, `${who}\n${what}\n${how}`);
}

/** The bottom strip button: a ring that fills as the session's context window does. */
function contextRing(ctx: { used: number; max: number }, muted: string): string {
  const f = Math.min(1, ctx.used / ctx.max);
  const color = f < 0.6 ? '#4CC38A' : f < 0.8 ? '#E5B566' : '#E5484D';
  const cx = 47.5, cy = 231, r = 30, c = 2 * Math.PI * r;
  const k = (n: number): string => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : `${Math.round(n / 1000)}k`);
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#26262B" stroke-width="9"/>
<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round"
  stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/>
${text(`${Math.round(f * 100)}%`, cx, cy + 6, 18, '#EDEDED', { weight: 'bold' })}
${text(`${k(ctx.used)} of ${k(ctx.max)}`, cx, 280, 10, muted, { weight: 'bold' })}`;
}

/** Greedy word wrap to at most `max` lines of ~`width` characters, with … when cut. */
function wrapWords(s: string, width: number, max: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (let w of s.trim().split(/\s+/)) {
    if (w.length > width) w = `${w.slice(0, width - 1)}…`;
    if (!cur) cur = w;
    else if (`${cur} ${w}`.length <= width) cur = `${cur} ${w}`;
    else {
      out.push(cur);
      cur = w;
      if (out.length === max) {
        out[max - 1] = `${out[max - 1]!.slice(0, width - 1)}…`;
        return out;
      }
    }
  }
  if (cur) out.push(cur);
  return out;
}

function writeIfChanged(file: string, bytes: Uint8Array): boolean {
  if (existsSync(file) && Buffer.compare(readFileSync(file), bytes) === 0) return false;
  writeAtomic(file, bytes);
  return true;
}

export const MARQUEE_FPS = 10;
const MARQUEE_STEP = 2; // native px per frame: 20 px/s
const MARQUEE_GAP = 24; // native px between the end of the title and its next start

/**
 * A long title scrolls: frames of the native key with the title band sliding left, or null
 * when the title fits. Built by drawing the key once without a title and the title once as a
 * wide strip, then copying a moving window of the strip into the band for each frame.
 */
/** A title drawn once as a wide strip at native size, with its ink width. Cached. */
const strips = new Map<string, { pixels: Uint8Array; width: number; height: number; ink: number }>();
function titleStrip(title: string, fill: string, bgColor: string): { pixels: Uint8Array; width: number; height: number; ink: number } {
  const k = `${title}\u0000${fill}\u0000${bgColor}\u0000${SANS}`;
  const hit = strips.get(k);
  if (hit) return hit;
  const s = NATIVE_SIZE / KEY_SIZE;
  const bandH = TITLE.bottom - TITLE.top;
  const wideU = Math.ceil(title.length * TITLE.size * 0.75) + 20;
  const prev = scale;
  scale = s;
  const strip = rasterize(
    svgDoc(wideU, bandH, bgColor, `<text x="0" y="${TITLE.base - TITLE.top}" font-family="${SANS}" font-weight="bold" font-size="${TITLE.size}" fill="${fill}">${esc(title)}</text>`, Math.round(wideU * s)),
  );
  scale = prev;
  // Ink width: the last column with a clearly lit pixel. (Skip the bottom row: the band is a
  // fraction of a pixel taller than the image, so that row is blended and never pure bg.)
  const bg = strip.pixels.subarray(0, 4);
  const lit = (i: number): boolean =>
    Math.abs(strip.pixels[i]! - bg[0]!) + Math.abs(strip.pixels[i + 1]! - bg[1]!) + Math.abs(strip.pixels[i + 2]! - bg[2]!) > 60;
  let ink = 0;
  for (let x = strip.width - 1; x >= 0 && !ink; x--) {
    for (let y = 0; y < strip.height - 1; y++) {
      if (lit((y * strip.width + x) * 4)) {
        ink = x + 2; // keep the anti-aliased edge
        break;
      }
    }
  }
  const out = { pixels: strip.pixels, width: strip.width, height: strip.height, ink };
  strips.set(k, out);
  return out;
}

/** Does the title fit the band as is (measured at native size, where it matters)? */
function titleFits(deck: DeckConfig, title: string): boolean {
  const band = Math.round((TITLE.x1 - TITLE.x0) * (NATIVE_SIZE / KEY_SIZE));
  return titleStrip(title, deck.theme.foreground, deck.theme.background).ink <= band;
}

function marquee(deck: DeckConfig, state: DeckState, slot: number, id: string, baseAt?: (i: number) => Uint8Array, span = 0): Uint8Array[] | null {
  useFonts(deck, state, slot);
  const title = agentTitle(deck, state, id);
  if (titleFits(deck, title)) return null;
  const s = NATIVE_SIZE / KEY_SIZE;
  const still = baseAt ? null : nativePixels(keySvg(deck, state, slot, NATIVE_SIZE, null, 'none'));
  const fill = state.bindings[id] ? deck.theme.foreground : deck.theme.muted;
  const strip = titleStrip(title, fill, deck.theme.background);
  const loop = strip.ink + MARQUEE_GAP;
  const x0 = Math.round(TITLE.x0 * s);
  const x1 = Math.round(TITLE.x1 * s);
  const y0 = Math.round(TITLE.top * s);
  const rows = Math.min(strip.height, NATIVE_SIZE - y0);
  // Scroll the title round as often as it takes to play the mascot's whole loop (`span`
  // frames of the title's clock); frames where the mascot rests repeat, and are stored once.
  const turns = Math.min(4, Math.max(1, Math.ceil(span / Math.ceil(loop / MARQUEE_STEP))));
  const frames: Uint8Array[] = [];
  for (let n = 0, i = 0; n < turns; n++) for (let off = 0; off < loop; off += MARQUEE_STEP, i++) {
    const px = Uint8Array.from(still ?? baseAt!(i));
    for (let y = 0; y < rows; y++) {
      for (let x = x0; x < x1; x++) {
        const sx = (x - x0 + off) % loop;
        if (sx >= strip.ink) continue;
        const from = (y * strip.width + sx) * 4;
        px.set(strip.pixels.subarray(from, from + 4), ((y0 + y) * NATIVE_SIZE + x) * 4);
      }
    }
    frames.push(px);
  }
  return frames;
}

// Rasterising is the slow part of a render (an idle loop is ~35 frames a key), so native
// frames are cached by their SVG across runs, in native/cache.
const pixelCache = new Map<string, Uint8Array>();
function nativePixels(svg: string): Uint8Array {
  const id = createHash('sha1').update(svg).digest('hex').slice(0, 20);
  const hit = pixelCache.get(id);
  if (hit) return hit;
  const file = join(paths.native, 'cache', `${id}.rgba`);
  let px: Uint8Array;
  try {
    px = new Uint8Array(readFileSync(file));
    if (px.length !== NATIVE_SIZE * NATIVE_SIZE * 4) throw new Error('size');
    utimesSync(file, new Date(), new Date());
  } catch {
    px = rasterize(svg).pixels;
    mkdirSync(join(paths.native, 'cache'), { recursive: true });
    writeFileSync(file, px);
  }
  pixelCache.set(id, px);
  return px;
}

/** A native animation frame, named by its pixels; written once. */
function animFrame(px: Uint8Array, live: Set<string>): string {
  const file = join(paths.native, 'anim', `${createHash('sha1').update(px).digest('hex').slice(0, 20)}.bmp`);
  if (!existsSync(file)) writeIfChanged(file, rgbaToBmp(px, NATIVE_SIZE, NATIVE_SIZE));
  live.add(file);
  return file;
}

/** Drop frames no animation uses (after a grace period: the plugin may still be showing
 *  the previous set) and cache entries unused for a week. */
function pruneAnim(live: Set<string>): void {
  const now = Date.now();
  const sweep = (dir: string, keep: (f: string) => boolean, age: number): void => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const n of names) {
      const f = join(dir, n);
      if (keep(f)) continue;
      try {
        if (now - statSync(f).mtimeMs > age) unlinkSync(f);
      } catch {
        /* gone already */
      }
    }
  };
  sweep(join(paths.native, 'anim'), (f) => live.has(f), 10 * 60_000);
  sweep(join(paths.native, 'cache'), () => false, 7 * 86_400_000);
}

/** Render every key and the strip; returns how many files changed. */
export function renderAll(deck: DeckConfig, state: DeckState): number {
  let changed = 0;
  let nativeChanged = false;
  const anim: Record<string, { frames: string[]; fps: number; until: number | null; sig: string }> = {};
  // A fingerprint of a slot's frames: the plugin caches frames, so anim.json must change
  // whenever their pixels do (file names alone stay the same).
  const sigOf = (bufs: Uint8Array[]): string => {
    const h = createHash('sha1');
    for (const b of bufs) h.update(b);
    return h.digest('hex').slice(0, 16);
  };
  const frameFile = (slot: number, f: number): string => join(paths.native, 'anim', `key-${pad2(slot)}-${f}.bmp`);
  const live = new Set<string>();
  let react: { nn: string; agent: string; frames: string[] } | null = null;
  reactStarted = null;
  for (let slot = 1; slot <= 15; slot++) {
    // 144 px PNG for the Elgato app (fallback, and what the app's own UI shows) …
    if (writeIfChanged(join(paths.render, `key-${pad2(slot)}.png`), rasterize(keySvg(deck, state, slot)).png)) changed++;
    // … and the 95 px native BMP DeckBridge puts on the key as is.
    const native = rasterize(keySvg(deck, state, slot, NATIVE_SIZE));
    if (writeIfChanged(join(paths.native, `key-${pad2(slot)}.bmp`), rgbaToBmp(native.pixels, NATIVE_SIZE, NATIVE_SIZE))) {
      changed++;
      nativeChanged = true;
    }
    // Animated keys also get frames in native/anim; the plugin flips through them.
    const key = keyAt(deck, slot);
    if (state.flash?.slot === slot && Date.now() < state.flash.until) {
      // Just pressed: the key shrinks and pops back, like the Stream Deck app's own press.
      const base = keySvg(deck, state, slot, NATIVE_SIZE);
      const [, vw = '144', vh = '144'] = /viewBox="0 0 (\d+) (\d+)"/.exec(base) ?? [];
      const bufs = PRESS_SCALES.map((k, f) => {
        const t = `translate(${(Number(vw) * (1 - k)) / 2} ${(Number(vh) * (1 - k)) / 2}) scale(${k})`;
        const svg = base.replace(/^(<svg[^>]*>)/, `$1<rect width="${vw}" height="${vh}" fill="#000"/><g transform="${t}">`).replace(/<\/svg>$/, '</g></svg>');
        const bmp = rgbaToBmp(rasterize(svg).pixels, NATIVE_SIZE, NATIVE_SIZE);
        writeIfChanged(frameFile(slot, f), bmp);
        live.add(frameFile(slot, f));
        return bmp;
      });
      anim[pad2(slot)] = {
        frames: PRESS_SCALES.map((_, f) => frameFile(slot, f)),
        fps: PRESS_FPS,
        until: state.flash.until,
        sig: sigOf(bufs),
      };
      continue;
    }
    if (key.type !== 'agent') continue;
    const motion = motionOf(deck, state, key.agent);
    const dancing = isDancing(state, key.agent);
    const reacting = isReacting(state, key.agent);
    let px: Uint8Array[] | null = null;
    let fps = MARQUEE_FPS;
    if (motion && reacting) {
      // The click reaction plays once: timed after the frames are drawn (below).
      const frames = motion.frames.map((_, f) => animFrame(nativePixels(keySvg(deck, state, slot, NATIVE_SIZE, f)), live));
      react = { nn: pad2(slot), agent: key.agent, frames };
      continue;
    } else if (motion && dancing) {
      // Dancing: the title stays still (cut with …) while the mascot moves.
      px = motion.frames.map((_, f) => nativePixels(keySvg(deck, state, slot, NATIVE_SIZE, f)));
      fps = motion.fps;
    } else if (motion) {
      // Idle or working animation: under a scrolling title the mascot keeps its own pace on
      // the title's frame clock; otherwise it plays at its own rate.
      const bases = motion.frames.map((_, f) => nativePixels(keySvg(deck, state, slot, NATIVE_SIZE, f, 'none')));
      const span = Math.ceil((bases.length * MARQUEE_FPS) / motion.fps);
      px = marquee(deck, state, slot, key.agent, (i) => bases[Math.floor((i * motion.fps) / MARQUEE_FPS) % bases.length]!, span);
      if (!px) {
        px = motion.frames.map((_, f) => nativePixels(keySvg(deck, state, slot, NATIVE_SIZE, f)));
        fps = motion.fps;
      }
    } else px = marquee(deck, state, slot, key.agent);
    if (px) {
      // Frames are stored by content, so a repeated frame (most of an idle loop is the
      // resting pose) is one file, and an unchanged animation rewrites nothing.
      const frames = px.map((p) => animFrame(p, live));
      anim[pad2(slot)] = { frames, fps, until: dancing ? state.dancing!.until : null, sig: createHash('sha1').update(frames.join()).digest('hex').slice(0, 16) };
    }
  }
  if (react && state.react) {
    // The plugin shows frame ⌊t·fps⌋ mod n: turn the list so the reaction starts now (or when
    // an earlier render started it), and ends when the list has gone round once.
    const until = Math.min(Date.now() + REACT_MS, state.react.until);
    const n = react.frames.length;
    const at = Math.floor(((until - REACT_MS) * REACT_FPS) / 1000) % n;
    const frames = react.frames.map((_, i) => react!.frames[(i - at + n) % n]!);
    anim[react.nn] = { frames, fps: REACT_FPS, until, sig: createHash('sha1').update(frames.join()).digest('hex').slice(0, 16) };
    reactStarted = { agent: react.agent, until };
  }
  pruneAnim(live);
  writeIfChanged(join(paths.native, 'anim.json'), Buffer.from(JSON.stringify({ v: 2, slots: anim })));
  if (nativeChanged) writeAtomic(join(paths.native, 'rev'), `${Date.now()}\n`);
  const strip = rasterize(stripSvg(deck, state));
  const zone = STRIP_W * STRIP_W * 4;
  for (let i = 0; i < 3; i++) {
    const bmp = rgbaToBmp(strip.pixels.subarray(i * zone, (i + 1) * zone), STRIP_W, STRIP_W);
    if (writeIfChanged(join(paths.strip, `side-0${i + 1}.bmp`), bmp)) changed++;
  }
  return changed;
}
