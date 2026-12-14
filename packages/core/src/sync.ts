import { execFileSync } from 'node:child_process';
// Keep the agent keys in step with the Claude sessions actually open — in any terminal or
// in the Claude desktop app. Each agent key shows one live session: a tmux session named
// after the key binds to it; the rest fill free keys by rank (see rank()). Sessions that
// end, or are pushed out by busier ones, free their key.
import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { DeckConfig } from './config';
import { frontApp, frontTty, tmuxClients } from './route';
import { discover, isEditorChat, type Session } from './sessions';
import { updateState, type Binding, type DeckState } from './state';
import { editorFrontPid } from './vscode';

const PENDING_MS = 30_000;

const toBinding = (s: Session): Binding => ({
  pid: s.pid,
  cli: s.cli,
  tty: s.tty,
  host: s.host,
  cwd: s.cwd,
  ...(s.pane ? { pane: s.pane, tmuxSession: s.tmuxSession } : {}),
  ...(s.sessionId ? { sessionId: s.sessionId } : {}),
  ...(s.transcript ? { transcript: s.transcript } : {}),
  ...(s.title ? { title: s.title } : {}),
  ...(s.context ? { context: s.context } : {}),
});

export function bindingToSession(b: Binding): Session {
  return { ...b, host: b.host as Session['host'] };
}

/** Sessions shown but not typed into: the Claude desktop app's and the editor extension's chats. */
const showOnly = (x: Session): boolean => x.host === 'desktop' || isEditorChat(x);

/**
 * Which sessions get a key, best first: terminal sessions (they can take commands) oldest
 * first, then Claude desktop and VS Code / Cursor chat sessions, most recently active first.
 */
export function rank(sessions: Session[]): Session[] {
  const term = sessions.filter((x) => !showOnly(x)).sort((a, b) => a.pid - b.pid);
  const recent = (a: Session, b: Session) => (b.lastActive ?? 0) - (a.lastActive ?? 0);
  // Editor chats (VS Code / Cursor panel) before the desktop app's: someone working in an
  // editor wants that chat on the deck, and the desktop app keeps many background sessions.
  const editor = sessions.filter((x) => showOnly(x) && x.host !== 'desktop').sort(recent);
  const desk = sessions.filter((x) => showOnly(x) && x.host === 'desktop').sort(recent);
  return [...term, ...editor, ...desk];
}

/** Apply discovered sessions to state; pure, for tests. */
export function applySessions(deck: DeckConfig, s: DeckState, sessions: Session[], now = Date.now()): void {
  const ids = Object.keys(deck.agents);
  const stamp = new Date(now).toISOString();
  // The sessions that earn a key: per CLI, as many as there are keys for it, best first.
  const ranked = rank(sessions);
  const shown = new Map<number, Session>();
  for (const cli of new Set(ids.map((id) => deck.agents[id]!.cli))) {
    const slots = ids.filter((id) => deck.agents[id]!.cli === cli).length;
    for (const x of ranked.filter((r) => r.cli === cli).slice(0, slots)) shown.set(x.pid, x);
  }
  // Drop bindings whose process is gone or that were pushed out by busier sessions.
  for (const [id, b] of Object.entries(s.bindings)) {
    const x = shown.get(b.pid);
    if (!x || x.cli !== b.cli || !ids.includes(id)) {
      delete s.bindings[id];
      if (s.agents[id]) s.agents[id] = { state: 'offline', at: stamp };
    } else {
      s.bindings[id] = { ...b, ...toBinding(x) }; // refresh host/pane/cwd/title, keep the rest
    }
  }
  const bound = new Set(Object.values(s.bindings).map((b) => b.pid));
  const bind = (id: string, x: Session): void => {
    s.bindings[id] = toBinding(x);
    bound.add(x.pid);
    const st = s.agents[id]?.state;
    if (!st || st === 'offline') s.agents[id] = { state: 'idle', at: stamp };
  };
  // tmux sessions named after a key belong to that key.
  for (const x of shown.values()) {
    if (!bound.has(x.pid) && x.tmuxSession && ids.includes(x.tmuxSession) && !s.bindings[x.tmuxSession]) bind(x.tmuxSession, x);
  }
  if (s.pending && now - s.pending.at > PENDING_MS) s.pending = null;
  if (s.armed && now >= s.armed.until) s.armed = null; // a confirm key goes back to normal
  if (s.dancing && now >= s.dancing.until) s.dancing = null;
  if (s.react && now >= s.react.until) s.react = null; // the click reaction is over
  for (const x of ranked) {
    if (bound.has(x.pid) || !shown.has(x.pid)) continue;
    // Only onto a key for that CLI (a Claude-only deck never shows a Codex session).
    const fits = (id: string): boolean => !s.bindings[id] && deck.agents[id]!.cli === x.cli;
    const want = s.pending && fits(s.pending.agent) ? s.pending.agent : ids.find(fits);
    if (!want) continue;
    if (s.pending?.agent === want) s.pending = null;
    bind(want, x);
  }
  for (const id of ids) if (!s.bindings[id] && s.agents[id] && s.agents[id].state !== 'offline') s.agents[id] = { state: 'offline', at: stamp };
  if (s.active && !s.bindings[s.active] && s.pending?.agent !== s.active) {
    s.active = ids.find((id) => s.bindings[id]) ?? null;
  }
}

/** Discover sessions and update state.json; returns true when anything changed. */
export function sync(deck: DeckConfig): boolean {
  return updateState((s) => {
    const known = new Map(Object.values(s.bindings).map((b) => [b.pid, b]));
    const sessions = discover((pid) => known.get(pid)?.cwd, { desktop: deck.desktop_sessions, editor: deck.editor_sessions });
    for (const x of sessions) {
      // Desktop and editor chat sessions name their session id; terminal ones learn their
      // transcript from hooks.
      x.transcript ??= (x.sessionId ? transcriptFor(x.sessionId) : null) ?? known.get(x.pid)?.transcript;
      if (!x.transcript) continue;
      x.lastActive = mtime(x.transcript);
      x.title = sessionTitle(x.transcript) ?? undefined;
      if (!x.title) delete x.title;
      const ctx = contextUse(x.transcript, deck.context_window);
      if (ctx) x.context = ctx;
    }
    applySessions(deck, s, sessions);
    followFront(s);
    const running = runningApps(deck);
    if (running.join() !== (s.running ?? []).join()) s.running = running;
  });
}

const PROJECTS = join(homedir(), '.claude', 'projects');
const transcripts = new Map<string, string>();

/** ~/.claude/projects/<folder>/<session id>.jsonl, found once and remembered. */
export function transcriptFor(sessionId: string): string | null {
  const hit = transcripts.get(sessionId);
  if (hit && existsSync(hit)) return hit;
  try {
    for (const dir of readdirSync(PROJECTS)) {
      const f = join(PROJECTS, dir, `${sessionId}.jsonl`);
      if (existsSync(f)) {
        transcripts.set(sessionId, f);
        return f;
      }
    }
  } catch {
    /* no projects folder */
  }
  return null;
}

const mtime = (f: string): number => {
  try {
    return statSync(f).mtimeMs;
  } catch {
    return 0;
  }
};

const titleCache = new Map<string, { size: number; title: string | null }>();

/** The session's title: the user's own (/rename) or Claude Code's generated one; last wins. */
export function sessionTitle(transcript: string): string | null {
  let size: number;
  try {
    size = statSync(transcript).size;
  } catch {
    return null;
  }
  const hit = titleCache.get(transcript);
  if (hit && hit.size === size) return hit.title;
  const read = (from: number): string => {
    const fd = openSync(transcript, 'r');
    try {
      const buf = Buffer.alloc(size - from);
      readSync(fd, buf, 0, buf.length, from);
      return buf.toString('utf8');
    } finally {
      closeSync(fd);
    }
  };
  const find = (text: string): string | null => {
    let custom: string | null = null;
    let ai: string | null = null;
    for (const m of text.matchAll(/"type":"(custom-title|ai-title)","(?:customTitle|aiTitle)":"((?:[^"\\]|\\.)*)"/g)) {
      const value = JSON.parse(`"${m[2]}"`) as string;
      if (m[1] === 'custom-title') custom = value;
      else ai = value;
    }
    return custom ?? ai;
  };
  // Titles are re-appended as a session grows: the tail usually has one.
  const TAIL = 512 << 10;
  const title = find(read(Math.max(0, size - TAIL))) ?? (size > TAIL ? find(read(0)) : null);
  titleCache.set(transcript, { size, title });
  return title;
}

/** Make the agent in the given terminal tab active (the plugin's front-tab watcher calls
 *  this the moment you switch tabs) — with no tty, the agent in front in VS Code / Cursor.
 *  Returns true when the active agent changed. */
export function follow(tty: string | null): boolean {
  return updateState((s) => (tty ? followFront(s, tty) : followEditor(s)));
}

const contextCache = new Map<string, { size: number; ctx: { used: number; max: number } | null }>();

/** How full the session's context window is: the last main-thread reply's input tokens
 *  (fresh + cache read + cache written). The window is deck.context_window, else 200k —
 *  or 1M once a session is past 200k (only 1M-context models get there). */
export function contextUse(transcript: string, window?: number): { used: number; max: number } | null {
  let size: number;
  try {
    size = statSync(transcript).size;
  } catch {
    return null;
  }
  const hit = contextCache.get(transcript);
  if (hit && hit.size === size) return hit.ctx;
  const from = Math.max(0, size - (256 << 10));
  const fd = openSync(transcript, 'r');
  let text: string;
  try {
    const buf = Buffer.alloc(size - from);
    readSync(fd, buf, 0, buf.length, from);
    text = buf.toString('utf8');
  } finally {
    closeSync(fd);
  }
  let ctx: { used: number; max: number } | null = null;
  for (const line of text.split('\n').reverse()) {
    if (!line.includes('"usage"') || line.includes('"isSidechain":true')) continue;
    try {
      const u = (JSON.parse(line) as { message?: { usage?: Record<string, number> } }).message?.usage;
      if (!u) continue;
      const used = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
      ctx = { used, max: window ?? (used > 200_000 ? 1_000_000 : 200_000) };
      break;
    } catch {
      /* a partial first line */
    }
  }
  contextCache.set(transcript, { size, ctx });
  return ctx;
}

/** Make the agent whose tab is in front the active one, so command keys go where you are. */
function followFront(s: DeckState, tty: string | null = frontTty()): void {
  if (!tty) return followEditor(s);
  const bindings = Object.entries(s.bindings);
  let hit = bindings.find(([, b]) => b.tty === tty && b.host !== 'tmux')?.[0];
  if (!hit) {
    const session = tmuxClients().get(tty); // a tab showing a tmux session
    if (session) hit = bindings.find(([, b]) => b.tmuxSession === session)?.[0];
  }
  if (hit && s.active !== hit && !justPicked(s, hit)) {
    s.active = hit;
    markSeen(s, hit);
  }
}

/** "Done" means finished while you weren't looking: once you switch to it, it's idle. */
export function markSeen(s: DeckState, id: string): void {
  if (s.agents[id]?.state === 'done') s.agents[id] = { ...s.agents[id], state: 'idle', at: new Date().toISOString() };
}

/** While a pressed agent key's window comes forward, other windows pass through the front
 *  for a moment: following them would flick the selection away and back. */
export const PICK_GRACE_MS = 2000;
const justPicked = (s: DeckState, hit: string): boolean =>
  !!s.picked && s.picked.agent !== hit && Date.now() - s.picked.at < PICK_GRACE_MS;

/** VS Code / Cursor in front: the agent in the focused window's active terminal (or its one
 *  Claude Code chat), as the companion extension reports them. */
function followEditor(s: DeckState): void {
  const bindings = Object.entries(s.bindings).filter(([, b]) => b.host === 'vscode' || b.host === 'cursor');
  if (bindings.length === 0) return;
  const pid = editorFrontPid(frontApp(), bindings.map(([, b]) => b));
  const hit = pid === null ? undefined : bindings.find(([, b]) => b.pid === pid)?.[0];
  if (hit && s.active !== hit && !justPicked(s, hit)) {
    s.active = hit;
    markSeen(s, hit);
  }
}

/** Apps named by open_app keys that have a process running from their bundle. */
export function runningApps(deck: DeckConfig): string[] {
  const apps = [...new Set(Object.values(deck.keys).flatMap((k) => (k.type === 'open_app' ? [k.app] : [])))];
  if (apps.length === 0) return [];
  const comms = execFileSync('/bin/ps', ['-axo', 'comm='], { encoding: 'utf8', maxBuffer: 16 << 20 });
  return apps.filter((a) => comms.includes(`/${a}.app/Contents/MacOS/`)).sort();
}
