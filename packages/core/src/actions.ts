// What a key press does. Every branch is one of the allowlisted key types in deck.yaml;
// nothing here hands config text to a shell.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { keyAt, type DeckConfig } from './config';
import { expandHome, paths } from './paths';
import { agentState, readState, setAgentState, updateState } from './state';
import { focusOrOpen } from './terminal';
import { attachCommand, hasSession, sendKeys, sendText } from './tmux';

export class PressError extends Error {}

function log(line: string): void {
  try {
    appendFileSync(paths.log, `${new Date().toISOString()} ${line}\n`);
  } catch {
    /* logging is best effort */
  }
}

/** The active agent, which must have a live session to receive keys. */
function activeAgent(deck: DeckConfig): string {
  const { active } = readState();
  if (!active || !deck.agents[active]) throw new PressError('no active agent — press an agent key first');
  if (!hasSession(active)) throw new PressError(`${active} has no tmux session — press its key to start it`);
  return active;
}

export function selectAgent(deck: DeckConfig, id: string): string {
  const agent = deck.agents[id];
  if (!agent) throw new PressError(`unknown agent ${id}`);
  const cli = deck.clis[agent.cli]!;
  const existed = hasSession(id);
  const how = focusOrOpen(deck.terminal, id, attachCommand(id, expandHome(agent.cwd), cli.command), existed);
  updateState((s) => {
    s.active = id;
    if (!s.agents[id] || s.agents[id].state === 'offline') s.agents[id] = { state: 'idle', at: new Date().toISOString() };
  });
  return how;
}

export function press(deck: DeckConfig, slot: number): string {
  const key = keyAt(deck, slot);
  log(`press ${slot} ${key.type}`);
  switch (key.type) {
    case 'empty':
      return 'empty';
    case 'agent':
      return `${key.agent}: ${selectAgent(deck, key.agent)}`;
    case 'preset': {
      const id = activeAgent(deck);
      const cli = deck.clis[deck.agents[id]!.cli]!;
      const waiting = agentState(readState(), id) === 'needs_approval';
      if (key.preset !== 'interrupt' && !waiting) throw new PressError(`${id} is not waiting for approval`);
      sendKeys(id, cli[key.preset]);
      setAgentState(id, key.preset === 'approve' ? 'thinking' : 'idle');
      return `${id}: ${key.preset}`;
    }
    case 'send': {
      const id = activeAgent(deck);
      // Typing into an open permission menu could pick an option: approve/reject first.
      if (agentState(readState(), id) === 'needs_approval') throw new PressError(`${id} is waiting for approval`);
      if (key.text) sendText(id, key.text);
      else sendKeys(id, key.keys!);
      return `${id}: sent`;
    }
    case 'open_app':
      execFileSync('/usr/bin/open', ['-a', key.app]);
      return `opened ${key.app}`;
    case 'open_url':
      execFileSync('/usr/bin/open', [key.url]);
      return `opened ${key.url}`;
    case 'shortcut':
      execFileSync('/usr/bin/shortcuts', ['run', key.shortcut], { timeout: 60_000 });
      return `ran ${key.shortcut}`;
  }
}
