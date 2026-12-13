// AgentDeck Stream Deck plugin: one generic action ("AgentDeck Slot"). Each key derives
// its slot (1–15) from its grid position, shows ~/.agentdeck/render/key-NN.png, and
// repaints whenever that file changes. Presses go to the `agentdeck` CLI, which runs the
// slot's deck.yaml action. The plugin itself never runs arbitrary shell commands.
import streamDeck, {
  action,
  SingletonAction,
  type KeyAction,
  type KeyDownEvent,
  type WillAppearEvent,
  type WillDisappearEvent,
} from '@elgato/streamdeck';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, watch, writeFileSync, appendFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const ROOT = process.env.AGENTDECK_HOME ?? join(homedir(), '.agentdeck');
const RENDER_DIR = join(ROOT, 'render');
const CLI = join(ROOT, 'bin', 'agentdeck');
const COLUMNS = 5; // Stream Deck MK.2 layout that DeckBridge emulates

type SlotSettings = { slot?: number };

const pad = (n: number): string => String(n).padStart(2, '0');

/** Slot 1–15, row-major from the top-left key; a `slot` setting overrides it. */
function slotOf(act: KeyAction<SlotSettings>, settings: SlotSettings): number | null {
  if (typeof settings.slot === 'number' && settings.slot >= 1) return settings.slot;
  const c = act.coordinates;
  return c ? c.row * COLUMNS + c.column + 1 : null;
}

function placeholder(slot: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">
<rect width="144" height="144" fill="#050505"/>
<text x="72" y="84" font-family="Helvetica" font-size="34" fill="#3a3a40" text-anchor="middle">${pad(slot)}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

function imageFor(slot: number): string {
  const file = join(RENDER_DIR, `key-${pad(slot)}.png`);
  try {
    const bytes = readFileSync(file);
    // A PNG ends with the IEND chunk; anything else is a write in progress.
    if (bytes.length > 12 && bytes.subarray(-8, -4).toString('latin1') === 'IEND') {
      return `data:image/png;base64,${bytes.toString('base64')}`;
    }
  } catch {
    /* no image for this slot yet */
  }
  return placeholder(slot);
}

@action({ UUID: 'com.agentdeck.slot' })
class SlotAction extends SingletonAction<SlotSettings> {
  private readonly keys = new Map<string, { act: KeyAction<SlotSettings>; slot: number }>();
  private readonly shown = new Map<string, string>();

  override async onWillAppear(ev: WillAppearEvent<SlotSettings>): Promise<void> {
    if (!ev.action.isKey()) return;
    const slot = slotOf(ev.action, ev.payload.settings);
    if (slot === null) return;
    this.keys.set(ev.action.id, { act: ev.action, slot });
    this.shown.delete(ev.action.id);
    await ev.action.setTitle('');
    await this.paint(ev.action.id);
  }

  override onWillDisappear(ev: WillDisappearEvent<SlotSettings>): void {
    this.keys.delete(ev.action.id);
    this.shown.delete(ev.action.id);
  }

  override async onKeyDown(ev: KeyDownEvent<SlotSettings>): Promise<void> {
    const entry = this.keys.get(ev.action.id);
    if (!entry) return;
    appendFileSync(join(ROOT, 'events.log'), `${new Date().toISOString()} press ${entry.slot}\n`);
    if (!existsSync(CLI)) return;
    execFile(CLI, ['press', String(entry.slot)], { timeout: 15_000 }, (err) => {
      if (err) {
        streamDeck.logger.warn(`slot ${entry.slot}: ${err.message}`);
        void entry.act.showAlert();
      }
    });
  }

  /** Repaint every key, or only the keys of the given slots; unchanged images are skipped. */
  async repaint(slots?: ReadonlySet<number>): Promise<void> {
    for (const [id, { slot }] of this.keys) if (!slots || slots.has(slot)) await this.paint(id);
  }

  private async paint(id: string): Promise<void> {
    const entry = this.keys.get(id);
    if (!entry) return;
    const image = imageFor(entry.slot);
    if (this.shown.get(id) === image) return;
    this.shown.set(id, image);
    await entry.act.setImage(image);
  }
}

const slots = new SlotAction();
streamDeck.actions.registerAction(slots);

// Watch the render dir. Writers rename finished files into place, so one event per
// update; a short debounce folds bursts (a full re-render touches all 15 files).
mkdirSync(RENDER_DIR, { recursive: true });
let pending = new Set<number>();
let timer: NodeJS.Timeout | null = null;
watch(RENDER_DIR, (_event, name) => {
  const m = name ? /^key-(\d{2})\.png$/.exec(name.toString()) : null;
  if (m) pending.add(Number(m[1]));
  else pending = new Set(Array.from({ length: 15 }, (_, i) => i + 1));
  timer ??= setTimeout(() => {
    const due = pending;
    pending = new Set();
    timer = null;
    void slots.repaint(due);
  }, 30);
});

// Agent CLIs started or closed in any terminal show up on (or leave) the agent keys:
// `agentdeck sync` rebinds them and re-renders only when something changed.
const SYNC_MS = 3000;
let syncing = false;
setInterval(() => {
  if (syncing || !existsSync(CLI)) return;
  syncing = true;
  execFile(CLI, ['sync'], { timeout: 10_000 }, (err) => {
    syncing = false;
    if (err) streamDeck.logger.warn(`sync: ${err.message}`);
  });
}, SYNC_MS);

// Dancing mascots: the renderer leaves each frame in native/anim and lists them in
// native/anim.json; this flips the key's native image through them (DeckBridge only
// re-sends keys whose image changed). When the dance ends, sync redraws the still key.
const NATIVE_DIR = join(ROOT, 'native');
const ANIM_FILE = join(NATIVE_DIR, 'anim.json');
type SlotAnim = { frames: string[]; fps: number; until: number | null };
type Anim = { slots: Record<string, SlotAnim> };
let anim: Anim = { slots: {} };
let animMtime = 0;
const frameCache = new Map<string, Buffer>();
const shownFrame = new Map<string, number>(); // slot → frame index last written
let wasLive = new Set<string>();

function loadAnim(): void {
  try {
    const m = statSync(ANIM_FILE).mtimeMs;
    if (m === animMtime) return;
    animMtime = m;
    const raw = JSON.parse(readFileSync(ANIM_FILE, 'utf8')) as { v?: number; slots?: Record<string, unknown> };
    anim = raw.v === 2 && raw.slots ? (raw as Anim) : { slots: {} };
    frameCache.clear();
    shownFrame.clear();
  } catch {
    anim = { slots: {} };
  }
}

const frame = (file: string): Buffer | null => {
  let b = frameCache.get(file);
  if (!b) {
    try {
      b = readFileSync(file);
      frameCache.set(file, b);
    } catch {
      return null;
    }
  }
  return b;
};

// Every 50 ms: write each live slot's current frame if it moved on, then bump `rev` once.
setInterval(() => {
  loadAnim();
  const now = Date.now();
  const live = new Set<string>();
  let wrote = false;
  for (const [nn, a] of Object.entries(anim.slots)) {
    if (a.until !== null && now >= a.until) continue;
    if (!a.frames.length) continue;
    live.add(nn);
    const i = Math.floor((now * a.fps) / 1000) % a.frames.length;
    if (shownFrame.get(nn) === i) continue;
    const bytes = frame(a.frames[i]!);
    if (!bytes) continue;
    const out = join(NATIVE_DIR, `key-${nn}.bmp`);
    writeFileSync(`${out}.anim.tmp`, bytes);
    renameSync(`${out}.anim.tmp`, out);
    shownFrame.set(nn, i);
    wrote = true;
  }
  if (wrote) {
    writeFileSync(`${NATIVE_DIR}/rev.anim.tmp`, `${now}\n`);
    renameSync(`${NATIVE_DIR}/rev.anim.tmp`, join(NATIVE_DIR, 'rev'));
  }
  // A timed animation (a dance) ended: redraw the still key.
  if ([...wasLive].some((nn) => !live.has(nn))) execFile(CLI, ['sync'], { timeout: 10_000 }, () => undefined);
  wasLive = live;
}, 50);

void streamDeck.connect();
