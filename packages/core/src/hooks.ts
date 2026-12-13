// Agent lifecycle hooks → agent state. The hook finds its agent by walking up to the CLI
// process that ran it and looking up which agent key shows that process — no tmux and no
// per-agent configuration needed.
import type { DeckConfig } from './config';
import { agentAncestor } from './sessions';
import { readState, setAgentState, type AgentState } from './state';
import { sync } from './sync';

export interface HookPayload {
  hook_event_name?: string;
  notification_type?: string;
  message?: string;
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
export function handleHook(deck: DeckConfig, event: string, payload: HookPayload, agent = hookAgent(deck)): string | null {
  if (!agent || !deck.agents[agent]) return null;
  const next = stateForEvent(event, payload, readState().agents[agent]?.state ?? 'offline');
  return next && setAgentState(agent, next) ? agent : null;
}
