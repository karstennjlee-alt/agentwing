// Keep the agent keys in step with the CLIs actually running. Each agent key (agent1…)
// shows one live session: a tmux session named after the key binds to it; any other
// session takes the first free key, oldest first. Sessions that end free their key.
import { closeSync, openSync, readSync, statSync } from 'node:fs';
import type { DeckConfig } from './config';
import { discover, type Session } from './sessions';
import { updateState, type Binding, type DeckState } from './state';

const PENDING_MS = 30_000;

const toBinding = (s: Session): Binding => ({
  pid: s.pid,
  cli: s.cli,
  tty: s.tty,
  host: s.host,
  cwd: s.cwd,
  ...(s.pane ? { pane: s.pane, tmuxSession: s.tmuxSession } : {}),
});

export function bindingToSession(b: Binding): Session {
  return { ...b, host: b.host as Session['host'] };
}

/** Apply discovered sessions to state; pure, for tests. */
export function applySessions(deck: DeckConfig, s: DeckState, sessions: Session[], now = Date.now()): void {
  const ids = Object.keys(deck.agents);
  const live = new Map(sessions.map((x) => [x.pid, x]));
  const stamp = new Date(now).toISOString();
  // Drop bindings whose process is gone (or whose pid now belongs to another program).
  for (const [id, b] of Object.entries(s.bindings)) {
    const x = live.get(b.pid);
    if (!x || x.cli !== b.cli || !ids.includes(id)) {
      delete s.bindings[id];
      if (s.agents[id]) s.agents[id] = { state: 'offline', at: stamp };
    } else {
      s.bindings[id] = { ...b, ...toBinding(x) }; // refresh host/pane/cwd, keep title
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
  for (const x of sessions) {
    if (!bound.has(x.pid) && x.tmuxSession && ids.includes(x.tmuxSession) && !s.bindings[x.tmuxSession]) bind(x.tmuxSession, x);
  }
  if (s.pending && now - s.pending.at > PENDING_MS) s.pending = null;
  for (const x of sessions) {
    if (bound.has(x.pid)) continue;
    const want = s.pending && !s.bindings[s.pending.agent] ? s.pending.agent : ids.find((id) => !s.bindings[id]);
    if (!want) break;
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
    const cwds = new Map(Object.values(s.bindings).map((b) => [b.pid, b.cwd]));
    applySessions(deck, s, discover((pid) => cwds.get(pid)));
    for (const b of Object.values(s.bindings)) {
      if (!b.transcript) continue;
      const t = sessionTitle(b.transcript);
      if (t) b.title = t;
    }
  });
}

const titleCache = new Map<string, { size: number; title: string | null }>();

/**
 * A Claude Code session's title: the user's own name for it (/rename) or the one Claude Code
 * generated. Both are appended to the transcript as it grows; the last one wins.
 */
export function sessionTitle(transcript: string): string | null {
  let size: number;
  try {
    size = statSync(transcript).size;
  } catch {
    return null;
  }
  const hit = titleCache.get(transcript);
  if (hit && hit.size === size) return hit.title;
  // Titles are re-appended regularly: the tail usually has one; fall back to the whole file.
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
  const title = find(read(Math.max(0, size - (512 << 10)))) ?? (size > 512 << 10 ? find(read(0)) : null);
  titleCache.set(transcript, { size, title });
  return title;
}
