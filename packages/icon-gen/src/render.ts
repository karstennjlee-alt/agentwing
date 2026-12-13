// deck.yaml + state.json → key images (~/.agentdeck/render/key-NN.png, 144×144) and the
// right-hand strip (~/.agentdeck/strip/side-0N.bmp, 95×95 each, sliced from one 95×285
// banner). Files are only rewritten when their bytes change, so watchers repaint only
// what actually changed.
import { existsSync, readFileSync } from 'node:fs';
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
import { appIcon, override, resolveIcon, simpleIcon } from './assets';
import { type DanceFrame, danceFps, danceFrames, type DanceStyle, SPRITES, type Sprite, spriteSize, spriteSvg } from './sprites';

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

/** The agent's mascot inside a w×h box at (x, y): local art, a brand mark, or a pixel sprite. */
function mascot(agent: AgentConfig, state: AgentState, x: number, y: number, w: number, h: number, frame: number | null = null): string {
  const local = override(agent.mascot);
  if (local) return `<image href="${local}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"/>`;
  const brand = ({ gemini: 'googlegemini' } as Record<string, string>)[agent.mascot];
  const icon = brand ? simpleIcon(brand) : null;
  if (icon) {
    const s = Math.min(w, h) * 0.8;
    return `<g transform="translate(${x + (w - s) / 2},${y + (h - s) / 2}) scale(${s / 24})"><path d="${icon.path}" fill="${agent.color}"/></g>`;
  }
  const set = SPRITES[agent.mascot] ?? SPRITES.robot!;
  const dance = frame === null ? null : danceFrames(agent.mascot, danceNow);
  const step = dance ? dance[frame! % dance.length]! : null;
  const sprite = step ? step.sprite : state === 'needs_approval' ? set.alert : set.rest;
  // Snap to whole output pixels: every sprite pixel becomes an exact block, at any size.
  // (Sized from the resting pose, so dance frames keep the same pixel size.)
  const { w: cw, h: ch } = spriteSize(set.rest);
  const cell = Math.floor(Math.min((w * scale) / cw, (h * scale) / ch));
  const box = { x: Math.round(x * scale + (w * scale - cw * cell) / 2), y: Math.round(y * scale + (h * scale - ch * cell) / 2), w: cw * cell, h: ch * cell, cell };
  const ox = box.x + Math.round((step?.dx ?? 0) * cell);
  const oy = box.y + Math.round((step?.dy ?? 0) * cell);
  const art = spriteSvg(sprite, ox, oy, cell, agent.color, '#1A1A1E');
  const fx = step ? danceFx(step, frame! % dance!.length, dance!.length, box, ox, oy, agent.color) : { under: '', over: '' };
  return `<g transform="scale(${1 / scale})" shape-rendering="crispEdges">${fx.under}${art}${fx.over}</g>`;
}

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
): { under: string; over: string } {
  const p = Math.max(1, Math.round(box.cell / 2));
  const ground = box.y + box.h;
  const top = Math.ceil(44 * scale);
  // Shadow: two pixel rows under the feet, wide in a squat, narrow and faint on a lift.
  const cells = step.beat === 'pop' ? 12 : step.dy < 0 ? 7 : 10;
  const sw = Math.round((cells * box.cell) / (2 * p)) * 2 * p;
  const cx = ox + box.w / 2;
  const alpha = step.dy < 0 ? 0.25 : 0.4;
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
  for (let spawn = 0; spawn < 16; spawn += 4) {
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
  const dim = bound ? '' : ' opacity="0.4"';
  return `${head}<g${dim}>${mascot(agent, st, 26, 46, 92, 56, isDancing(state, id) ? frameNow : null)}</g>
${text(word, 72, 129, 19, color, { weight: 'bold' })}${active}`;
}

const CHECK = 'M52 64 L66 78 L94 48';
const CROSS = 'M54 46 L90 82 M90 46 L54 82';

function presetKey(deck: DeckConfig, state: DeckState, key: Extract<KeyConfig, { type: 'preset' }>): string {
  const { foreground: fg, muted } = deck.theme;
  const st = state.active ? agentState(state, state.active) : 'offline';
  const label = key.label ?? key.preset;
  if (key.preset === 'interrupt') {
    const on = st === 'thinking' || st === 'needs_approval';
    const c = on ? fg : muted;
    return `<rect x="34" y="34" width="76" height="58" rx="12" fill="none" stroke="${c}" stroke-width="3"/>
${text('esc', 72, 73, 28, c, { font: MONO, weight: 'bold' })}${caption(label)}`;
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
    return `<rect x="4" y="4" width="136" height="136" rx="20" fill="none" stroke="#E5B566" stroke-width="5"/>
${text(key.text ?? '', 72, 62, Math.min(34, Math.floor(124 / ((key.text ?? '').length * 0.6))), fg, { font: MONO, weight: 'bold' })}
${text('press again', 72, 104, 20, '#E5B566', { weight: 'bold' })}`;
  }
  const big = key.text ?? key.keys!.map(glyphFor).join(' ');
  // One size for every command on the deck, set by the longest, so /model and /compact
  // match. Menlo is 0.6 em per character: the longest fills ~136 of the 144 units.
  const longest = Math.max(
    big.length,
    ...Object.values(deck.keys).flatMap((k) => (k.type === 'send' && k.text ? [k.text.length] : [])),
  );
  const size = Math.min(50, Math.floor(136 / (longest * 0.6)));
  const sub = key.label && key.text?.replace(/^\//, '') !== key.label ? caption(key.label) : '';
  return `${text(big, 72, sub ? 78 : 84, size, fg, { font: MONO, weight: 'bold' })}${sub}`;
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

/** The dance frame being drawn by keySvg (agent keys only use it while their agent dances). */
let frameNow = 0;
/** The dance keySvg draws: the deck theme's. */
let danceNow: DanceStyle = 'haidilao';

export const isDancing = (state: DeckState, id: string, now = Date.now()): boolean =>
  !!state.dancing && now < state.dancing.until && state.dancing.agents.includes(id);

export function keySvg(deck: DeckConfig, state: DeckState, slot: number, size = KEY_SIZE, frame = 0, title: 'static' | 'none' = 'static'): string {
  useFonts(deck, state, slot);
  scale = size / KEY_SIZE;
  frameNow = frame;
  danceNow = deck.theme.dance;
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
  const agent = shownAgent(deck, state, id);
  const st = agentState(state, id);
  const ctx = state.bindings[id]?.context;
  if (deck.strip === 'context' && ctx) return svgDoc(STRIP_W, STRIP_H, bg, contextGauge(agent, st, ctx));
  // Middle zone: the session's title, wrapped onto up to three lines.
  const lines = wrapWords(agentTitle(deck, state, id), 10, 3);
  const top = 95 + 47.5 - ((lines.length - 1) * 18) / 2 + 5;
  const title = lines.map((l, i) => text(l, 47.5, top + i * 18, 14, deck.theme.foreground, { weight: 'bold' })).join('');
  return svgDoc(
    STRIP_W,
    STRIP_H,
    bg,
    `${mascot(agent, st, 6, 14, 83, 67)}
${title}
${text(AGENT_WORD[st], 47.5, 190 + 50, 16, st === 'idle' ? LABEL : STATUS_COLOR[st], { weight: 'bold' })}
${contextBar(state.bindings[id]?.context, muted)}`,
  );
}

/** The whole strip as one gauge of the session's context window, filling from the bottom;
 *  the agent's mascot on top says whose session it is. */
function contextGauge(agent: AgentConfig, st: AgentState, ctx: { used: number; max: number }): string {
  const f = Math.min(1, ctx.used / ctx.max);
  const color = f < 0.6 ? '#4CC38A' : f < 0.8 ? '#E5B566' : '#E5484D';
  const x = 14, w = 67, top = 64, bottom = 276;
  const h = Math.max(6, Math.round((bottom - top) * f));
  const k = (n: number): string => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : `${Math.round(n / 1000)}k`);
  const shade = (y: number): string => (top + (bottom - top) - h > y ? '#EDEDED' : '#0B0B0D');
  return `${mascot(agent, st, 20, 10, 55, 44)}
<rect x="${x}" y="${top}" width="${w}" height="${bottom - top}" rx="12" fill="#1A1A1E"/>
<clipPath id="g"><rect x="${x}" y="${top}" width="${w}" height="${bottom - top}" rx="12"/></clipPath>
<rect x="${x}" y="${bottom - h}" width="${w}" height="${h}" fill="${color}" clip-path="url(#g)"/>
<rect x="${x}" y="${bottom - h}" width="${w}" height="3" fill="#FFFFFF" opacity="0.35" clip-path="url(#g)"/>
${text('CONTEXT', 47.5, 124, 11, shade(120), { weight: 'bold' })}
${text(`${Math.round(f * 100)}%`, 47.5, 158, 26, shade(150), { weight: 'bold' })}
${text(`${k(ctx.used)}/${k(ctx.max)}`, 47.5, 177, 11, shade(173), { weight: 'bold' })}`;
}

/** The strip's context gauge: how full the session's context window is, green → amber → red. */
function contextBar(ctx: { used: number; max: number } | undefined, muted: string): string {
  if (!ctx) return '';
  const f = Math.min(1, ctx.used / ctx.max);
  const pct = Math.round(f * 100);
  const color = f < 0.6 ? '#4CC38A' : f < 0.8 ? '#E5B566' : '#E5484D';
  const x = 12, w = 71, y = 266;
  return `${text(`CONTEXT ${pct}%`, 47.5, 259, 11, f < 0.8 ? muted : color, { weight: 'bold' })}
<rect x="${x}" y="${y}" width="${w}" height="8" rx="4" fill="#26262B"/>
<rect x="${x}" y="${y}" width="${Math.max(8, Math.round(w * f))}" height="8" rx="4" fill="${color}"/>`;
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

function marquee(deck: DeckConfig, state: DeckState, slot: number, id: string): Uint8Array[] | null {
  useFonts(deck, state, slot);
  const title = agentTitle(deck, state, id);
  if (titleFits(deck, title)) return null;
  const s = NATIVE_SIZE / KEY_SIZE;
  const base = rasterize(keySvg(deck, state, slot, NATIVE_SIZE, 0, 'none')).pixels;
  const fill = state.bindings[id] ? deck.theme.foreground : deck.theme.muted;
  const strip = titleStrip(title, fill, deck.theme.background);
  const loop = strip.ink + MARQUEE_GAP;
  const x0 = Math.round(TITLE.x0 * s);
  const x1 = Math.round(TITLE.x1 * s);
  const y0 = Math.round(TITLE.top * s);
  const rows = Math.min(strip.height, NATIVE_SIZE - y0);
  const frames: Uint8Array[] = [];
  for (let off = 0; off < loop; off += MARQUEE_STEP) {
    const px = Uint8Array.from(base);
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
    if (key.type !== 'agent') continue;
    if (isDancing(state, key.agent)) {
      const count = danceFrames(shownAgent(deck, state, key.agent).mascot, deck.theme.dance).length;
      const bmps = Array.from({ length: count }, (_, f) => rgbaToBmp(rasterize(keySvg(deck, state, slot, NATIVE_SIZE, f)).pixels, NATIVE_SIZE, NATIVE_SIZE));
      const frames = bmps.map((b, f) => (writeIfChanged(frameFile(slot, f), b), frameFile(slot, f)));
      anim[pad2(slot)] = { frames, fps: danceFps(deck.theme.dance, deck.theme.dance_bpm), until: state.dancing!.until, sig: sigOf(bmps) };
      continue;
    }
    const scroll = marquee(deck, state, slot, key.agent);
    if (scroll) {
      const bmps = scroll.map((px) => rgbaToBmp(px, NATIVE_SIZE, NATIVE_SIZE));
      const frames = bmps.map((b, f) => (writeIfChanged(frameFile(slot, f), b), frameFile(slot, f)));
      anim[pad2(slot)] = { frames, fps: MARQUEE_FPS, until: null, sig: sigOf(bmps) };
    }
  }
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
