// deck.yaml + state.json → key images (~/.agentdeck/render/key-NN.png, 144×144) and the
// right-hand strip (~/.agentdeck/strip/side-0N.bmp, 95×95 each, sliced from one 95×285
// banner). Files are only rewritten when their bytes change, so watchers repaint only
// what actually changed.
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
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
import { SPRITES, spriteSize, spriteSvg } from './sprites';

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

const FONT_FILES = ['/System/Library/Fonts/HelveticaNeue.ttc', '/System/Library/Fonts/Menlo.ttc'].filter((f) => existsSync(f));
const SANS = 'Helvetica Neue';
const MONO = 'Menlo';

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
  const img = new ResvgCtor(svg, { font: { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: SANS } }).render();
  return { png: img.asPng(), pixels: img.pixels, width: img.width, height: img.height };
}

const text = (s: string, x: number, y: number, size: number, fill: string, opts: { font?: string; weight?: string } = {}): string =>
  `<text x="${x}" y="${y}" font-family="${opts.font ?? SANS}" font-weight="${opts.weight ?? 'normal'}" font-size="${size}" fill="${fill}" text-anchor="middle">${esc(s)}</text>`;

/** The agent's mascot inside a w×h box at (x, y): local art, a brand mark, or a pixel sprite. */
function mascot(agent: AgentConfig, state: AgentState, x: number, y: number, w: number, h: number): string {
  const local = override(agent.mascot);
  if (local) return `<image href="${local}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"/>`;
  const brand = ({ gemini: 'googlegemini' } as Record<string, string>)[agent.mascot];
  const icon = brand ? simpleIcon(brand) : null;
  if (icon) {
    const s = Math.min(w, h) * 0.8;
    return `<g transform="translate(${x + (w - s) / 2},${y + (h - s) / 2}) scale(${s / 24})"><path d="${icon.path}" fill="${agent.color}"/></g>`;
  }
  const set = SPRITES[agent.mascot] ?? SPRITES.robot!;
  const sprite = state === 'needs_approval' ? set.alert : set.rest;
  // Snap to whole output pixels: every sprite pixel becomes an exact block, at any size.
  const { w: cw, h: ch } = spriteSize(sprite);
  const cell = Math.floor(Math.min((w * scale) / cw, (h * scale) / ch));
  const ox = Math.round(x * scale + (w * scale - cw * cell) / 2);
  const oy = Math.round(y * scale + (h * scale - ch * cell) / 2);
  return `<g transform="scale(${1 / scale})" shape-rendering="crispEdges">${spriteSvg(sprite, ox, oy, cell, agent.color, '#1A1A1E')}</g>`;
}

const MASCOT_FOR_CLI: Record<string, string> = { codex: 'codex', gemini: 'gemini', aider: 'robot', opencode: 'robot', goose: 'robot' };

/** The agent as shown: its key's config, adjusted to the session actually bound to it. */
function shownAgent(deck: DeckConfig, state: DeckState, id: string): AgentConfig {
  const agent = deck.agents[id]!;
  const b = state.bindings[id];
  if (!b) return agent;
  const mascot = b.cli === 'claude' ? (agent.mascot.startsWith('crab') ? agent.mascot : 'crab') : (MASCOT_FOR_CLI[b.cli] ?? 'robot');
  const folder = b.cwd ? basename(b.cwd) || '/' : agent.label;
  const label = folder.length > 9 ? `${folder.slice(0, 8)}…` : folder;
  return { ...agent, cli: b.cli, mascot: mascot as AgentConfig['mascot'], label };
}

/** What a coding session is doing, in the words of a review queue. */
export const SESSION_WORD: Record<AgentState, string> = {
  offline: 'NEW',
  idle: 'READY',
  thinking: 'WORKING',
  needs_approval: 'APPROVE',
  done: 'REVIEW',
};

/** Greedy word wrap into at most `lines` lines of ~`width` characters, with an ellipsis. */
export function wrapTitle(title: string, width: number, lines: number): string[] {
  const out: string[] = [];
  let cur = '';
  const words = title.trim().split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    let w = words[i]!;
    if (w.length > width) w = `${w.slice(0, width - 1)}…`;
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= width) {
      cur = next;
      continue;
    }
    out.push(cur);
    cur = w;
    if (out.length === lines) {
      const last = out[lines - 1]!;
      out[lines - 1] = `${last.length >= width ? last.slice(0, width - 1) : last}…`;
      return out;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * An agent key shows a coding session: its title (or folder), a status chip that says what
 * it needs from you, and the CLI's mascot small in the corner.
 */
function agentKey(deck: DeckConfig, state: DeckState, id: string): string {
  const agent = shownAgent(deck, state, id);
  const st = agentState(state, id);
  const bound = state.bindings[id];
  const { foreground: fg, muted } = deck.theme;
  const active = state.active === id ? `<rect x="3" y="3" width="138" height="138" rx="20" fill="none" stroke="${agent.color}" stroke-width="4"/>` : '';
  if (!bound) {
    // No session: a quiet "start one" key.
    return `<g opacity="0.45">${mascot(agent, st, 36, 18, 72, 56)}</g>
${text(`+ ${deck.clis[agent.cli]?.command ?? agent.cli}`, 72, 104, 22, LABEL, { weight: 'bold' })}
${text(agent.badge, 21, 31, 22, muted, { weight: 'bold' })}${active}`;
  }
  const title = bound.title ?? agent.label;
  const lines = wrapTitle(title, 11, 3);
  const size = 21;
  const top = 64 + ((3 - lines.length) * size) / 2;
  const body = lines.map((l, i) => text(l, 72, top + i * (size + 3), size, fg, { weight: 'bold' })).join('');
  const word = SESSION_WORD[st];
  const chipW = word.length * 10 + 22;
  const urgent = st === 'needs_approval' || st === 'done';
  const chip = `<rect x="${140 - chipW - 6}" y="8" width="${chipW}" height="26" rx="13" fill="${urgent ? STATUS_COLOR[st] : 'none'}" stroke="${STATUS_COLOR[st]}" stroke-width="2"/>
${text(word, 140 - 6 - chipW / 2, 27, 15, urgent ? '#FFFFFF' : STATUS_COLOR[st], { weight: 'bold' })}`;
  const folder = bound.title && bound.cwd ? basename(bound.cwd) : '';
  const foot = folder ? text(folder.length > 13 ? `${folder.slice(0, 12)}…` : folder, 72, 134, 15, muted, { weight: 'bold' }) : '';
  return `${mascot(agent, st, 6, 6, 32, 30)}${chip}${body}${foot}${active}`;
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

function sendKey(deck: DeckConfig, key: Extract<KeyConfig, { type: 'send' }>): string {
  const { foreground: fg, muted } = deck.theme;
  const big = key.text ?? key.keys!.map(glyphFor).join(' ');
  // Menlo is 0.6 em per character: fill ~136 of the 144 units, capped for short labels.
  const size = Math.min(50, Math.floor(136 / (big.length * 0.6)));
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

export function keySvg(deck: DeckConfig, state: DeckState, slot: number, size = KEY_SIZE): string {
  scale = size / KEY_SIZE;
  const { background: bg } = deck.theme;
  const whole = override(`key-${pad2(slot)}`);
  if (whole) return svgDoc(KEY_SIZE, KEY_SIZE, bg, `<image href="${whole}" width="144" height="144"/>`, size);
  const key = keyAt(deck, slot);
  let body = '';
  switch (key.type) {
    case 'agent':
      body = agentKey(deck, state, key.agent);
      break;
    case 'preset':
      body = presetKey(deck, state, key);
      break;
    case 'send':
      body = sendKey(deck, key);
      break;
    case 'open_app': {
      const icon = key.icon ? resolveIcon(key.icon) : null;
      const image = icon && 'image' in icon ? icon.image : icon ? null : appIcon(key.app);
      body = iconKey(deck, key, image, icon && 'path' in icon ? icon : null, key.label ?? key.app);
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
  scale = 1;
  const { background: bg, muted } = deck.theme;
  const id = state.active && deck.agents[state.active] ? state.active : null;
  if (!id) {
    return svgDoc(STRIP_W, STRIP_H, bg, `${text('AGENT', 47.5, 140, 18, muted, { weight: 'bold' })}${text('DECK', 47.5, 162, 18, muted, { weight: 'bold' })}`);
  }
  const agent = shownAgent(deck, state, id);
  const st = agentState(state, id);
  return svgDoc(
    STRIP_W,
    STRIP_H,
    bg,
    `${mascot(agent, st, 6, 14, 83, 67)}
${text(sessionTag(agent), 47.5, 95 + 66, 50, agent.color, { weight: 'bold' })}
${text(STATUS_WORD[st], 47.5, 190 + 52, 28, STATUS_COLOR[st], { weight: 'bold' })}
${text(agent.label, 47.5, 190 + 78, 13, muted)}`,
  );
}

function writeIfChanged(file: string, bytes: Uint8Array): boolean {
  if (existsSync(file) && Buffer.compare(readFileSync(file), bytes) === 0) return false;
  writeAtomic(file, bytes);
  return true;
}

/** Render every key and the strip; returns how many files changed. */
export function renderAll(deck: DeckConfig, state: DeckState): number {
  let changed = 0;
  let nativeChanged = false;
  for (let slot = 1; slot <= 15; slot++) {
    // 144 px PNG for the Elgato app (fallback, and what the app's own UI shows) …
    if (writeIfChanged(join(paths.render, `key-${pad2(slot)}.png`), rasterize(keySvg(deck, state, slot)).png)) changed++;
    // … and the 95 px native BMP DeckBridge puts on the key as is.
    const native = rasterize(keySvg(deck, state, slot, NATIVE_SIZE));
    if (writeIfChanged(join(paths.native, `key-${pad2(slot)}.bmp`), rgbaToBmp(native.pixels, NATIVE_SIZE, NATIVE_SIZE))) {
      changed++;
      nativeChanged = true;
    }
  }
  if (nativeChanged) writeAtomic(join(paths.native, 'rev'), `${Date.now()}\n`);
  const strip = rasterize(stripSvg(deck, state));
  const zone = STRIP_W * STRIP_W * 4;
  for (let i = 0; i < 3; i++) {
    const bmp = rgbaToBmp(strip.pixels.subarray(i * zone, (i + 1) * zone), STRIP_W, STRIP_W);
    if (writeIfChanged(join(paths.strip, `side-0${i + 1}.bmp`), bmp)) changed++;
  }
  return changed;
}
