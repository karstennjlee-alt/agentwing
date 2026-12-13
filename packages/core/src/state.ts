// ~/.agentdeck/state.json: which agent is active and what each one is doing.
// Written atomically (temp file + rename) by the CLI, hooks and MCP server; the
// Stream Deck plugin and renderer only read it.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { paths } from './paths';

export const AGENT_STATES = ['offline', 'idle', 'thinking', 'needs_approval', 'done'] as const;
export type AgentState = (typeof AGENT_STATES)[number];

export interface DeckState {
  active: string | null;
  agents: Record<string, { state: AgentState; at: string }>;
}

const EMPTY: DeckState = { active: null, agents: {} };

export function readState(file = paths.state): DeckState {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<DeckState>;
    return { active: raw.active ?? null, agents: raw.agents ?? {} };
  } catch {
    return structuredClone(EMPTY);
  }
}

export function writeAtomic(file: string, data: string | Uint8Array): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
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
    s.agents[id] = { state, at: new Date().toISOString() };
    s.active ??= id;
  });
}
