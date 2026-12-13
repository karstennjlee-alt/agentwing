// Agent lifecycle hooks → agent state. The agent is identified by the tmux session the
// hook runs in, so hooks need no per-agent configuration.
import type { DeckConfig } from './config';
import { readState, setAgentState, type AgentState } from './state';
import { currentSession } from './tmux';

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

/** Returns the agent whose state changed, or null (not an AgentDeck session / no change). */
export function handleHook(deck: DeckConfig, event: string, payload: HookPayload, agent = currentSession()): string | null {
  if (!agent || !deck.agents[agent]) return null;
  const next = stateForEvent(event, payload, readState().agents[agent]?.state ?? 'offline');
  return next && setAgentState(agent, next) ? agent : null;
}
