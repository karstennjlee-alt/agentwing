// Keep the agent keys in step with the CLIs actually running. Each agent key (agent1…)
// shows one live session: a tmux session named after the key binds to it; any other
// session takes the first free key, oldest first. Sessions that end free their key.
import type { DeckConfig } from './config';
import { frontTty, tmuxClients } from './route';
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
      s.bindings[id] = toBinding(x); // refresh host/pane/cwd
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
  if (s.armed && now >= s.armed.until) s.armed = null; // a confirm key goes back to normal
  if (s.dancing && now >= s.dancing.until) s.dancing = null;
  for (const x of sessions) {
    if (bound.has(x.pid)) continue;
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
    const cwds = new Map(Object.values(s.bindings).map((b) => [b.pid, b.cwd]));
    applySessions(deck, s, discover((pid) => cwds.get(pid)));
    followFront(s);
  });
}

/** Make the agent whose tab is in front the active one, so command keys go where you are. */
function followFront(s: DeckState): void {
  const tty = frontTty();
  if (!tty) return;
  const bindings = Object.entries(s.bindings);
  let hit = bindings.find(([, b]) => b.tty === tty && b.host !== 'tmux')?.[0];
  if (!hit) {
    const session = tmuxClients().get(tty); // a tab showing a tmux session
    if (session) hit = bindings.find(([, b]) => b.tmuxSession === session)?.[0];
  }
  if (hit && s.active !== hit) s.active = hit;
}
