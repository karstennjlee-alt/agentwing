// ~/.agentdeck/state.json: which agent is active and what each one is doing.
// Written atomically (temp file + rename) by the CLI, hooks and MCP server; the
// Stream Deck plugin and renderer only read it.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { paths } from './paths';

export const AGENT_STATES = ['offline', 'idle', 'thinking', 'needs_approval', 'done'] as const;
export type AgentState = (typeof AGENT_STATES)[number];

/** A live CLI session shown on an agent key (see sync.ts). */
export interface Binding {
  pid: number;
  cli: string;
  tty: string;
  host: string;
  cwd: string | null;
  pane?: string;
  tmuxSession?: string;
  sessionId?: string;
  transcript?: string;
  /** The session's title (/rename, or the one Claude Code generated). */
  title?: string;
  /** Context window use from the transcript's last reply: tokens used and the window size. */
  context?: { used: number; max: number };
}

export interface DeckState {
  active: string | null;
  /** `fired`: when the hook that set this state started (ms), to drop hooks that finish late. */
  agents: Record<string, { state: AgentState; at: string; fired?: number }>;
  /** Agent key → the session it shows. Rebuilt from running processes by sync(). */
  bindings: Record<string, Binding>;
  /** An agent key just launched a session: the next new one binds to it. */
  pending?: { agent: string; at: number } | null;
  /** A `confirm` key pressed once: a second press of the same slot before `until` sends it. */
  armed?: { slot: number; until: number } | null;
  /** Agents whose mascot is dancing, until a time (ms since epoch). */
  dancing?: { agents: string[]; until: number; style?: string } | null;
  /** `agentdeck font test`: each column of keys drawn in a different font. */
  fontTest?: boolean | 'serif';
  /** `agentdeck app-style test`: the bottom row shows each app-key style. */
  appTest?: boolean;
  /** A key just pressed: drawn with a ring for a moment so the press is seen. */
  flash?: { slot: number; until: number } | null;
  /** Apps from open_app keys that are running (green dot). */
  running?: string[];
  /** An agent key just pressed: its mascot reacts (startled, a "!") until `until` (ms). */
  react?: { agent: string; until: number } | null;
  /** The agent key last pressed, and when: front-window following leaves it be briefly. */
  picked?: { agent: string; at: number } | null;
}

const EMPTY: DeckState = { active: null, agents: {}, bindings: {} };

export function readState(file = paths.state): DeckState {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<DeckState>;
    return { active: raw.active ?? null, agents: raw.agents ?? {}, bindings: raw.bindings ?? {}, pending: raw.pending ?? null, armed: raw.armed ?? null, dancing: raw.dancing ?? null, fontTest: raw.fontTest ?? false, appTest: raw.appTest ?? false, running: raw.running ?? [], flash: raw.flash ?? null, picked: raw.picked ?? null, react: raw.react ?? null };
  } catch {
    return structuredClone(EMPTY);
  }
}

export function writeAtomic(file: string, data: string | Uint8Array): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

/** Read-modify-write; returns true when anything changed. */
export function updateState(mutate: (s: DeckState) => void, file = paths.state): boolean {
  const before = readState(file);
  const after = structuredClone(before);
  mutate(after);
  if (JSON.stringify(after) === JSON.stringify(before)) return false;
  writeAtomic(file, `${JSON.stringify(after, null, 2)}\n`);
  return true;
}

export function agentState(s: DeckState, id: string): AgentState {
  return s.agents[id]?.state ?? 'offline';
}

export function setAgentState(id: string, state: AgentState): boolean {
  return updateState((s) => {
    if (s.agents[id]?.state === state) return;
    // Stamped like a hook that fired now, so a hook that fired earlier can't undo it.
    s.agents[id] = { state, at: new Date().toISOString(), fired: Date.now() };
    s.active ??= id;
  });
}
