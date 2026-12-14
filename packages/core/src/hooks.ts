// Agent lifecycle hooks → agent state. The hook finds its agent by walking up to the CLI
// process that ran it and looking up which agent key shows that process — no tmux and no
// per-agent configuration needed.
import { loadDeck } from './config';
import type { DeckConfig } from './config';
import { agentAncestor } from './sessions';
import { readState, updateState, type AgentState } from './state';
import { sync } from './sync';
import { appendFileSync } from 'node:fs';
import { paths } from './paths';

export interface HookPayload {
  hook_event_name?: string;
  notification_type?: string;
  message?: string;
  transcript_path?: string;
}

/** Claude Code hook events (and generic names other CLIs can send) → state. */
export function stateForEvent(event: string, payload: HookPayload, current: AgentState): AgentState | null {
  switch (event) {
    case 'SessionStart':
      return 'idle';
    case 'UserPromptSubmit':
    case 'PreToolUse':
    case 'PostToolUse':
      return 'thinking';
    case 'PermissionRequest':
      return 'needs_approval';
    case 'Notification':
      if (payload.notification_type === 'permission_prompt') return 'needs_approval';
      if (payload.notification_type === 'idle_prompt') return current === 'needs_approval' ? null : 'done';
      return null;
    case 'Stop':
      return 'done';
    case 'SessionEnd':
      return 'offline';
    default:
      return null;
  }
}

/** The agent key showing the CLI process that ran this hook, if any. */
export function hookAgent(deck: DeckConfig, cliPid = agentAncestor()): string | null {
  if (!cliPid) return null;
  const find = (): string | null => Object.entries(readState().bindings).find(([, b]) => b.pid === cliPid)?.[0] ?? null;
  const hit = find();
  if (hit) return hit;
  sync(deck); // a session we have not bound yet (just started)
  return find();
}

/** Returns the agent whose state changed, or null (not shown on the deck / no change). */
export function handleHook(deck: DeckConfig, event: string, payload: HookPayload, agent = hookAgent(deck), fired = Date.now()): string | null {
  // One line per hook in events.log: shows when a CLI's events arrive late or not at all.
  try {
    appendFileSync(paths.log, `${new Date().toISOString()} hook ${event} ${agent ?? '-'}\n`);
  } catch {
    /* logging is best effort */
  }
  if (!agent || !deck.agents[agent]) return null;
  const transcript = payload.transcript_path;
  if (transcript?.endsWith('.jsonl')) {
    updateState((s) => {
      const b = s.bindings[agent];
      if (b && b.transcript !== transcript) b.transcript = transcript;
    });
  }
  const next = stateForEvent(event, payload, readState().agents[agent]?.state ?? 'offline');
  if (!next) return null;
  // Hook processes take up to ~2 s and can finish out of order: a PostToolUse that fired
  // before Stop but finished after it must not turn "done" back into "working". Order by
  // when each hook fired, not when it got here.
  let moved = false;
  updateState((s) => {
    const cur = s.agents[agent];
    if (cur?.fired !== undefined && fired < cur.fired) return;
    if (cur?.state === next) {
      cur.fired = fired;
      return;
    }
    s.agents[agent] = { state: next, at: new Date().toISOString(), fired };
    s.active ??= agent;
    moved = true;
  });
  if (!moved) return null;
  if (next === 'done') dance([agent], DONE_DANCE_MS, doneDance()); // a little celebration when it finishes
  return agent;
}

export const DONE_DANCE_MS = 6000;

/** Make these agents' mascots dance for `ms` (the plugin plays the frames). */
export function dance(agents: string[], ms: number, style?: string, now = Date.now()): void {
  updateState((s) => {
    const until = now + ms;
    const keep = s.dancing && now < s.dancing.until ? s.dancing.agents : [];
    s.dancing = { agents: [...new Set([...keep, ...agents])], until: Math.max(until, s.dancing?.until ?? 0), ...(style ? { style } : {}) };
  });
}

/** The deck's dance for a finished session (victory unless deck.yaml says otherwise). */
function doneDance(): string {
  try {
    return loadDeck().theme.done_dance;
  } catch {
    return 'victory';
  }
}
