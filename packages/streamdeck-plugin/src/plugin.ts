// AgentDeck Stream Deck plugin: one generic action ("AgentDeck Slot"). Each key derives
// its slot (1–15) from its grid position, shows ~/.agentdeck/render/key-NN.png, and
// repaints whenever that file changes. Presses go to the `agentdeck` CLI, which runs the
// slot's deck.yaml action. The plugin itself never runs arbitrary shell commands.
import streamDeck, {
  SingletonAction,
  type DidReceiveSettingsEvent,
  type KeyAction,
  type KeyDownEvent,
  KeyUpEvent,
  type WillAppearEvent,
  type WillDisappearEvent,
} from '@elgato/streamdeck';
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, watch, writeFileSync, appendFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

type Settings = Record<string, string | boolean | number | undefined> & SlotSettings;

/**
 * The deck.yaml key an action stands for, from its settings (null: keep whatever deck.yaml
 * has, as the generic Slot does, or the settings are not filled in yet).
 */
type ToKey = (s: Settings) => Record<string, unknown> | null;

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const withLabel = (k: Record<string, unknown>, s: Settings): Record<string, unknown> => (str(s.label) ? { ...k, label: str(s.label).slice(0, 16) } : k);

/** Every AgentDeck action: dropping one on a key (or editing its settings) writes that key
 *  into deck.yaml, the art comes from the AgentDeck renderer, a press runs `agentdeck press`. */
const ACTIONS: Record<string, ToKey> = {
  'com.agentdeck.slot': () => null,
  'com.agentdeck.session': () => ({ type: 'session' }),
  'com.agentdeck.approve': (s) => withLabel({ type: 'preset', preset: 'approve' }, s),
  'com.agentdeck.esc': (s) => withLabel({ type: 'preset', preset: 'interrupt' }, s),
  'com.agentdeck.send': (s) =>
    str(s.text)
      ? withLabel({ type: 'send', text: str(s.text), ...(s.enter === false ? { enter: false } : {}), ...(s.confirm === true ? { confirm: true } : {}) }, s)
      : null,
  'com.agentdeck.run': (s) =>
    str(s.command)
      ? withLabel({ type: 'run', command: str(s.command), ...(str(s.cwd) ? { cwd: str(s.cwd) } : {}), ...(s.confirm === true ? { confirm: true } : {}) }, s)
      : null,
  'com.agentdeck.app': (s) =>
    str(s.app)
      ? withLabel({ type: 'open_app', app: str(s.app), ...(str(s.url) ? { url: str(s.url) } : {}), ...(typeof s.show_label === 'boolean' ? { show_label: s.show_label } : {}) }, s)
      : null,
  'com.agentdeck.url': (s) => (/^https?:\/\/\S+$/.test(str(s.url)) ? withLabel({ type: 'open_url', url: str(s.url) }, s) : null),
  'com.agentdeck.shortcut': (s) => (str(s.shortcut) ? withLabel({ type: 'shortcut', shortcut: str(s.shortcut) }, s) : null),
};

/** Every visible AgentDeck key, whichever action it is: id → its key and slot. */
const keys = new Map<string, { act: KeyAction<Settings>; slot: number; key?: Record<string, unknown> | null }>();
const shown = new Map<string, string>();

async function paint(id: string): Promise<void> {
  const entry = keys.get(id);
  if (!entry) return;
  const image = imageFor(entry.slot);
  if (shown.get(id) === image) return;
  shown.set(id, image);
  await entry.act.setImage(image);
}

/** Repaint every key, or only the keys of the given slots; unchanged images are skipped. */
async function repaint(slots?: ReadonlySet<number>): Promise<void> {
  for (const [id, { slot }] of keys) if (!slots || slots.has(slot)) await paint(id);
}

// Tell DeckBridge which keys are AgentDeck's on the page shown (native/claimed): only those
// get AgentDeck art; the rest keep the Stream Deck app's own images (its built-in actions,
// other pages and folders). Rewritten whenever AgentDeck keys appear or disappear.
let claimTimer: NodeJS.Timeout | null = null;
function claimKeys(): void {
  claimTimer ??= setTimeout(() => {
    claimTimer = null;
    const dir = join(ROOT, 'native');
    mkdirSync(dir, { recursive: true });
    // Only keys on a deck that is connected: the app also reports keys on decks it merely
    // remembers (the AKP153E can be remembered under two device ids).
    const live = [...keys.values()].filter((k) => streamDeck.devices.getDeviceById(k.act.device.id)?.isConnected);
    const slots = [...new Set(live.map((k) => k.slot))].sort((a, b) => a - b);
    const byDevice = new Map<string, number[]>();
    for (const k of keys.values()) byDevice.set(k.act.device.id, [...(byDevice.get(k.act.device.id) ?? []), k.slot]);
    streamDeck.logger.info(
      `claimed ${slots.join(',')} — ${[...byDevice].map(([d, s]) => `${d}${streamDeck.devices.getDeviceById(d)?.isConnected ? '' : ' (offline)'}: ${s.sort((a, b) => a - b).join(',')}`).join(' | ')}`,
    );
    // The keys this page sets (pages: each page's AgentDeck keys carry their own settings,
    // standing in for deck.yaml's keys at those slots while the page is shown). A slot whose
    // key isn't showing (another page is) keeps its last setting: forgetting it would redraw
    // the slot from deck.yaml and flash that for a moment when the page comes back. A shown
    // key with no settings of its own ("From deck.yaml", Claude Session) clears its slot.
    const pageFile = join(ROOT, 'page-keys.json');
    let page: Record<string, Record<string, unknown>> = {};
    try {
      page = JSON.parse(readFileSync(pageFile, 'utf8')) as typeof page;
    } catch {
      page = {};
    }
    for (const k of live) {
      if (k.key) page[String(k.slot)] = k.key;
      else delete page[String(k.slot)];
    }
    const pageJson = `${JSON.stringify(Object.fromEntries(Object.entries(page).sort(([a], [b]) => Number(a) - Number(b))), null, 2)}\n`;
    // Hand DeckBridge its keys only once their images are drawn, so a page coming back
    // never shows a stale image first.
    const claim = (): void => {
      writeFileSync(join(dir, 'claimed.tmp'), `${slots.join(',')}\n`);
      renameSync(join(dir, 'claimed.tmp'), join(dir, 'claimed'));
      writeFileSync(join(dir, 'rev.claim.tmp'), `${Date.now()}\n`);
      renameSync(join(dir, 'rev.claim.tmp'), join(dir, 'rev'));
    };
    if (!existsSync(pageFile) || readFileSync(pageFile, 'utf8') !== pageJson) {
      writeFileSync(`${pageFile}.tmp`, pageJson);
      renameSync(`${pageFile}.tmp`, pageFile);
      if (existsSync(CLI)) execFile(CLI, ['render'], { timeout: 15_000 }, claim);
      else claim();
    } else claim();
  }, 150);
}

/** Write the action's key into deck.yaml (the CLI skips it when nothing changed). */
function applyKey(act: KeyAction<Settings>, slot: number, key: Record<string, unknown> | null): void {
  if (!key || !existsSync(CLI)) return;
  execFile(CLI, ['set-key', String(slot), JSON.stringify(key)], { timeout: 15_000 }, (err, _out, stderr) => {
    if (err) {
      streamDeck.logger.warn(`set-key ${slot}: ${(stderr || err.message).split('\n')[0]}`);
      void act.showAlert();
    }
  });
}

class AgentDeckAction extends SingletonAction<Settings> {
  constructor(
    override readonly manifestId: string,
    private readonly toKey: ToKey,
  ) {
    super();
  }

  override async onWillAppear(ev: WillAppearEvent<Settings>): Promise<void> {
    if (!ev.action.isKey()) return;
    const slot = slotOf(ev.action, ev.payload.settings);
    if (slot === null) return;
    keys.set(ev.action.id, { act: ev.action, slot, key: this.pageKey(ev.action, slot, ev.payload.settings) });
    claimKeys();
    shown.delete(ev.action.id);
    await ev.action.setTitle('');
    await paint(ev.action.id);
  }

  override onDidReceiveSettings(ev: DidReceiveSettingsEvent<Settings>): void {
    const entry = keys.get(ev.action.id);
    if (!entry) return;
    entry.key = this.pageKey(entry.act, entry.slot, ev.payload.settings);
    claimKeys();
  }

  /** The key this action sets on its page. A Claude Session key instead takes an agent in
   *  deck.yaml (agents live there), and From deck.yaml sets nothing: both return null. */
  private pageKey(act: KeyAction<Settings>, slot: number, settings: Settings): Record<string, unknown> | null {
    const key = this.toKey(settings);
    if (key?.type === 'session') {
      applyKey(act, slot, key);
      return null;
    }
    return key;
  }

  override onWillDisappear(ev: WillDisappearEvent<Settings>): void {
    keys.delete(ev.action.id);
    claimKeys();
    shown.delete(ev.action.id);
  }

  // A tap runs on release; holding HOLD_MS runs `agentdeck hold` (quits an app key's app;
  // any other key just presses), so a press is never lost if the release goes missing.
  override async onKeyDown(ev: KeyDownEvent<Settings>): Promise<void> {
    const entry = keys.get(ev.action.id);
    if (!entry) return;
    pressDown(entry.slot);
    if (!holdable().has(entry.slot)) return run(entry, 'press', ev.action.device.id);
    clearTimeout(held.get(ev.action.id));
    held.set(
      ev.action.id,
      setTimeout(() => {
        held.delete(ev.action.id);
        run(entry, 'hold', ev.action.device.id);
      }, HOLD_MS),
    );
  }

  override async onKeyUp(ev: KeyUpEvent<Settings>): Promise<void> {
    const entry = keys.get(ev.action.id);
    if (entry) pressUp(entry.slot);
    const timer = held.get(ev.action.id);
    if (!entry || timer === undefined) return;
    clearTimeout(timer);
    held.delete(ev.action.id);
    run(entry, 'press', ev.action.device.id);
  }
}

const HOLD_MS = 500;
/** Slots with a long-press action, from native/holdable (written by the CLI on render). */
function holdable(): Set<number> {
  try {
    return new Set(readFileSync(join(ROOT, 'native', 'holdable'), 'utf8').split(',').filter(Boolean).map(Number));
  } catch {
    return new Set();
  }
}
const held = new Map<string, ReturnType<typeof setTimeout>>();

function run(entry: { act: KeyAction<Settings>; slot: number }, cmd: 'press' | 'hold', device: string): void {
  appendFileSync(join(ROOT, 'events.log'), `${new Date().toISOString()} ${cmd} ${entry.slot} device ${device}\n`);
  if (!existsSync(CLI)) return;
  const done = (ok: boolean, why: string): void => {
    if (ok) return;
    streamDeck.logger.warn(`slot ${entry.slot}: ${why}`);
    void entry.act.showAlert();
  };
  if (warm.send([cmd, String(entry.slot)], done)) return;
  execFile(CLI, [cmd, String(entry.slot)], { timeout: 15_000 }, (err) => done(!err, err?.message ?? ''));
}

/**
 * A warm `agentdeck serve` for key presses: starting node and loading the CLI costs 0.3–2 s,
 * which every press used to pay before anything happened. Commands run one at a time; if it
 * isn't up, is busy for too long, or was rebuilt (`@@stale`), presses fall back to a fresh
 * CLI and a new one is started for next time.
 */
const warm = (() => {
  type Job = { argv: string[]; cb: (ok: boolean, why: string) => void; sent: number };
  let child: ReturnType<typeof spawn> | null = null;
  let queue: Job[] = [];
  let out = '';
  const fallback = (job: Job): void => {
    execFile(CLI, job.argv, { timeout: 15_000 }, (err) => job.cb(!err, err?.message ?? ''));
  };
  const drop = (): void => {
    const c = child;
    child = null;
    c?.kill();
    const pending = queue;
    queue = [];
    pending.forEach(fallback);
  };
  const start = (): void => {
    if (child || !existsSync(CLI)) return;
    const c = spawn(CLI, ['serve'], { stdio: ['pipe', 'pipe', 'ignore'] });
    child = c;
    out = '';
    c.stdout!.setEncoding('utf8');
    c.stdout!.on('data', (chunk: string) => {
      out += chunk;
      for (let nl = out.indexOf('\n'); nl >= 0; nl = out.indexOf('\n')) {
        const line = out.slice(0, nl);
        out = out.slice(nl + 1);
        if (line === '@@stale') {
          if (child === c) drop();
          start();
        } else if (line.startsWith('@@done ') && child === c) {
          const job = queue.shift();
          job?.cb(line === '@@done 0', `exit ${line.slice(7)}`);
          if (queue[0]) writeJob(c, queue[0]);
        }
      }
    });
    c.on('exit', () => {
      if (child === c) drop();
    });
    c.on('error', () => {
      if (child === c) drop();
    });
  };
  const writeJob = (c: NonNullable<typeof child>, job: Job): void => {
    job.sent = Date.now();
    c.stdin!.write(`${JSON.stringify(job.argv)}\n`);
  };
  // A command stuck for 15 s: give up on this one and start over.
  setInterval(() => {
    if (queue[0] && queue[0].sent && Date.now() - queue[0].sent > 15_000) drop();
  }, 1000).unref();
  start();
  return {
    send(argv: string[], cb: Job['cb']): boolean {
      start();
      if (!child) return false;
      // Busy with a slow command: don't make a press wait behind it.
      if (queue.length >= 2) return false;
      const job: Job = { argv, cb, sent: 0 };
      queue.push(job);
      if (queue.length === 1) writeJob(child, job);
      return true;
    },
  };
})();

for (const [uuid, toKey] of Object.entries(ACTIONS)) streamDeck.actions.registerAction(new AgentDeckAction(uuid, toKey));

// The settings panel's "Deck settings" (and, on an agent key, "This crab"): it asks for the
// current values when it opens ({ deck: 'get' }) and sends each change ({ deck: 'set', name,
// value }). Both go through the CLI, so deck.yaml stays the one place they live; the reply is
// always the values as they now stand (plus the terminal apps installed, the key's agent if it
// has one, and the error if a change was refused), so the panel never shows a stale state.
type PanelPayload = Parameters<typeof streamDeck.ui.sendToPropertyInspector>[0];
type DeckMsg = { deck?: string; name?: string; value?: string | boolean | number };
streamDeck.ui.onSendToPlugin<DeckMsg>((ev) => {
  const msg = ev.payload;
  if (!existsSync(CLI) || (msg.deck !== 'get' && msg.deck !== 'set')) return;
  const slot = keys.get(ev.action.id)?.slot;
  const reply = (error?: string): void =>
    void execFile(CLI, ['get', '--json', ...(slot ? ['--slot', String(slot)] : [])], { timeout: 15_000 }, (err, out) => {
      let values: Record<string, unknown> | null = null;
      try {
        values = err ? null : (JSON.parse(out) as Record<string, unknown>);
      } catch {
        /* sent as null: the panel says deck.yaml could not be read */
      }
      const { terminals, agent, ...rest } = values ?? {};
      const payload = { deck: 'values', values: values ? rest : null, terminals: terminals ?? null, agent: agent ?? null, error: error ?? (err ? 'could not read deck.yaml' : null) };
      void streamDeck.ui.sendToPropertyInspector(payload as PanelPayload);
    });
  if (msg.deck === 'get' || typeof msg.name !== 'string') return reply();
  const name = msg.name;
  const value = String(msg.value);
  execFile(CLI, ['set', name, value], { timeout: 15_000 }, (err, _out, stderr) => {
    if (err) streamDeck.logger.warn(`set ${name}: ${(stderr || err.message).split('\n')[0]}`);
    else {
      const show = preview(name, value);
      if (show) execFile(CLI, ['dance', ...show], { timeout: 15_000 }, () => undefined);
    }
    reply(err ? (stderr || err.message).split('\n')[0] : undefined);
  });
});

/**
 * A short live demo on the deck after a look change in the panel: the chosen dance, idle or
 * working animation, or a few seconds of blinking so the crabs are seen wearing the new costume
 * (only the one crab, for that crab's own costume). Arguments for `agentdeck dance`.
 */
function preview(name: string, value: string): string[] | null {
  const own = /^(?:agents\.)?([a-z][a-z0-9-]{0,23})\.costume$/.exec(name);
  if (own && own[1] !== 'theme') return ['4', 'idle:blink', own[1]!];
  switch (name.replace(/^theme\./, '')) {
    case 'dance':
    case 'done_dance':
      return /^[a-z]+$/.test(value) ? ['6', value] : null;
    case 'idle':
      // "A bit of everything" shows one of them; "Stay still" has nothing to show.
      return value === 'none' || !/^[a-z]+$/.test(value) ? null : ['6', `idle:${value === 'shuffle' ? 'wave' : value}`];
    case 'working':
      return value === 'none' || !/^[a-z]+$/.test(value) ? null : ['6', `work:${value === 'shuffle' ? 'typing' : value}`];
    case 'costume':
      return ['4', 'idle:blink'];
    default:
      return null;
  }
}

// Watch the render dir. Writers rename finished files into place, so one event per
// update; a short debounce folds bursts (a full re-render touches all 15 files), and
// repaints are at least REPAINT_GAP_MS apart: every image goes to the Stream Deck app,
// which waits on each one, and a flood of them can stall its connection to the deck.
const REPAINT_GAP_MS = 250;
mkdirSync(RENDER_DIR, { recursive: true });
let pending = new Set<number>();
let timer: NodeJS.Timeout | null = null;
let lastRepaint = 0;
watch(RENDER_DIR, (_event, name) => {
  const m = name ? /^key-(\d{2})\.png$/.exec(name.toString()) : null;
  if (m) pending.add(Number(m[1]));
  else pending = new Set(Array.from({ length: 15 }, (_, i) => i + 1));
  timer ??= setTimeout(
    () => {
      const due = pending;
      pending = new Set();
      timer = null;
      lastRepaint = Date.now();
      void repaint(due);
    },
    Math.max(30, REPAINT_GAP_MS - (Date.now() - lastRepaint)),
  );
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

// Follow the terminal tab in front: a long-lived osascript watcher prints the front tab's
// tty when it changes, and `agentdeck follow` makes that tab's agent the active one. In
// VS Code / Cursor it prints `editor:…` when the focused window or active terminal changes.
function watchFrontTab(): void {
  const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'front-tab.js');
  if (!existsSync(script)) return;
  // Its argument: where the VS Code / Cursor companion publishes each window's terminals.
  const editorDir = process.env.AGENTDECK_VSCODE_DIR ?? join(ROOT, 'vscode');
  const child = spawn('/usr/bin/osascript', ['-l', 'JavaScript', script, editorDir], { stdio: ['ignore', 'pipe', 'ignore'] });
  let buf = '';
  child.stdout.on('data', (d: Buffer) => {
    buf += d.toString();
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const tty = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (tty.startsWith('/dev/') && existsSync(CLI)) execFile(CLI, ['follow', tty], { timeout: 10_000 }, () => undefined);
      else if (tty.startsWith('editor:') && existsSync(CLI)) execFile(CLI, ['follow', '--editor'], { timeout: 10_000 }, () => undefined);
    }
  });
  child.on('exit', () => setTimeout(watchFrontTab, 2000)); // restart if it dies
}
watchFrontTab();

// One cheap ps twice a second drives two things instead of waiting for the 3 s session sync:
// app keys' green dots (re-render only when the running set changes), and agent keys —
// a bound session exiting, or a new agent CLI starting, syncs right away.
let appsSeen = '';
let cliSeen = '';
let appsBusy = false;
const CLI_NAMES = /^(?:claude|codex|gemini)$/;
const boundPids = (): number[] => {
  try {
    const st = JSON.parse(readFileSync(join(ROOT, 'state.json'), 'utf8')) as { bindings?: Record<string, { pid?: number }> };
    return Object.values(st.bindings ?? {}).flatMap((b) => (typeof b.pid === 'number' ? [b.pid] : []));
  } catch {
    return [];
  }
};
setInterval(() => {
  if (appsBusy || !existsSync(CLI)) return;
  appsBusy = true;
  execFile('/bin/ps', ['-axo', 'pid=,comm='], { maxBuffer: 16 << 20 }, (err, out) => {
    if (err) {
      appsBusy = false;
      return;
    }
    const apps = [...new Set(out.match(/[^/\n]+\.app(?=\/Contents\/MacOS\/)/g) ?? [])].sort().join('\n');
    const pids = new Set<number>();
    const clis: number[] = [];
    for (const line of out.split('\n')) {
      const m = /^\s*(\d+)\s+(.*)$/.exec(line);
      if (!m) continue;
      const pid = Number(m[1]);
      pids.add(pid);
      // Native Claude installs run as …/claude/versions/<version>.
      if (CLI_NAMES.test(basename(m[2]!)) || /\/claude\/versions\/[^/]+$/.test(m[2]!)) clis.push(pid);
    }
    const cli = clis.sort((a, b) => a - b).join(',');
    const gone = boundPids().some((pid) => !pids.has(pid));
    const sessionsMoved = cli !== cliSeen || gone;
    cliSeen = cli;
    const appsMoved = apps !== appsSeen;
    appsSeen = apps;
    const jobs = [...(appsMoved ? [['running']] : []), ...(sessionsMoved ? [['sync']] : [])];
    const next = (): void => {
      const args = jobs.shift();
      if (!args) {
        appsBusy = false;
        return;
      }
      execFile(CLI, args, { timeout: 10_000 }, next);
    };
    next();
  });
}, 500);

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

// Press feedback, like the Stream Deck app's own: the key shrinks while held and pops back
// on release. Done here, straight on the native image, so it shows at once (a CLI render
// takes ~0.5 s). Frames are the key's current image scaled about its centre.
const PRESS_DOWN = [0.9, 0.85];
const PRESS_UP = [0.93];
const PRESS_MAX_MS = 3000;
type Press = { nn: string; base: Buffer; last: Buffer | null; downAt: number; upAt: number | null };
const presses = new Map<string, Press>();

function squish(bmp: Buffer, k: number): Buffer {
  const w = bmp.readInt32LE(18);
  const h = Math.abs(bmp.readInt32LE(22));
  const bpp = bmp.readUInt16LE(28) / 8;
  const off = bmp.readUInt32LE(10);
  const row = (w * bpp + 3) & ~3;
  const out = Buffer.from(bmp);
  out.fill(0, off);
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  for (let y = 0; y < h; y++) {
    const sy = Math.round(cy + (y - cy) / k);
    if (sy < 0 || sy >= h) continue;
    for (let x = 0; x < w; x++) {
      const sx = Math.round(cx + (x - cx) / k);
      if (sx < 0 || sx >= w) continue;
      bmp.copy(out, off + y * row + x * bpp, off + sy * row + sx * bpp, off + sy * row + sx * bpp + bpp);
    }
  }
  return out;
}

function pressDown(slot: number): void {
  const nn = pad(slot);
  try {
    const base = readFileSync(join(NATIVE_DIR, `key-${nn}.bmp`));
    if (base.length < 54 || base.toString('latin1', 0, 2) !== 'BM') return;
    presses.set(nn, { nn, base, last: null, downAt: Date.now(), upAt: null });
    pressTick();
  } catch {
    // no native image for this key
  }
}

function pressUp(slot: number): void {
  const p = presses.get(pad(slot));
  if (p && p.upAt === null) p.upAt = Date.now();
}

/** Writes the pressed keys' frames; returns true if any image changed. */
function pressTick(): boolean {
  const now = Date.now();
  let wrote = false;
  for (const p of presses) {
    const [nn, st] = p;
    const out = join(NATIVE_DIR, `key-${nn}.bmp`);
    // A render or an animation frame replaced the image meanwhile: squish that instead.
    try {
      const cur = readFileSync(out);
      if (st.last && !cur.equals(st.last)) st.base = cur;
    } catch {
      // keep the old base
    }
    if (st.upAt === null && now - st.downAt > PRESS_MAX_MS) st.upAt = now;
    let img: Buffer;
    if (st.upAt === null) {
      img = squish(st.base, PRESS_DOWN[Math.min(PRESS_DOWN.length - 1, Math.floor((now - st.downAt) / 50))]!);
    } else {
      const i = Math.floor((now - st.upAt) / 50);
      if (i >= PRESS_UP.length) {
        img = st.base;
        presses.delete(nn);
        shownFrame.delete(nn); // let a running animation redraw its frame
      } else img = squish(st.base, PRESS_UP[i]!);
    }
    if (st.last && img.equals(st.last)) continue;
    writeFileSync(`${out}.press.tmp`, img);
    renameSync(`${out}.press.tmp`, out);
    st.last = img;
    wrote = true;
  }
  if (wrote) {
    writeFileSync(`${NATIVE_DIR}/rev.press.tmp`, `${now}\n`);
    renameSync(`${NATIVE_DIR}/rev.press.tmp`, join(NATIVE_DIR, 'rev'));
  }
  return wrote;
}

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
    if (presses.has(nn)) continue; // the press squish owns the key for now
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
  if (pressTick()) wrote = false; // pressTick bumped rev already
  if (wrote) {
    writeFileSync(`${NATIVE_DIR}/rev.anim.tmp`, `${now}\n`);
    renameSync(`${NATIVE_DIR}/rev.anim.tmp`, join(NATIVE_DIR, 'rev'));
  }
  // A timed animation (a dance) ended: redraw the still key.
  if ([...wasLive].some((nn) => !live.has(nn))) execFile(CLI, ['sync'], { timeout: 10_000 }, () => undefined);
  wasLive = live;
}, 50);

streamDeck.devices.onDeviceDidConnect(() => claimKeys());
streamDeck.devices.onDeviceDidDisconnect(() => claimKeys());

void streamDeck.connect().then(() => {
  for (const d of streamDeck.devices) streamDeck.logger.info(`device ${d.id}: ${d.name} type=${d.type} connected=${d.isConnected} ${d.size?.columns}x${d.size?.rows}`);
});
