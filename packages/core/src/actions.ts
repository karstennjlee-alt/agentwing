// What a key press does. Every branch is one of the allowlisted key types in deck.yaml;
// nothing here hands config text to a shell.
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { keyAt, type DeckConfig } from './config';
import { expandHome, paths } from './paths';
import { focus, RouteError, sendKeys, sendText } from './route';
import type { Session } from './sessions';
import { agentState, readState, setAgentState, updateState } from './state';
import { bindingToSession, markSeen, sync } from './sync';
import { openNew } from './terminal';
import { attachCommand, sq, tmuxBin } from './tmux';

export class PressError extends Error {}

function log(line: string): void {
  try {
    appendFileSync(paths.log, `${new Date().toISOString()} ${line}\n`);
  } catch {
    /* logging is best effort */
  }
}

/** Is `command` on the user's login-shell PATH? (The deck app's own PATH is minimal.) */
function installed(command: string): boolean {
  return spawnSync('/bin/zsh', ['-lc', `command -v ${sq(command)}`], { stdio: 'ignore' }).status === 0;
}

function activeSession(deck: DeckConfig): { id: string; session: Session } {
  sync(deck);
  const s = readState();
  const id = s.active;
  const b = id ? s.bindings[id] : undefined;
  if (!id || !b) throw new PressError('no active agent — press an agent key first');
  return { id, session: bindingToSession(b) };
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0); // signal 0: only checks the process exists
    return true;
  } catch {
    return false;
  }
};

/**
 * The rediscovery after a fast focus (ps, lsof, the tab in front: ~1 s on a busy Mac). Run
 * inline by default; `agentdeck serve` runs it in a separate process instead, so the next
 * key press never waits behind it.
 */
export const followUp = { sync: (deck: DeckConfig): void => void sync(deck) };

export function selectAgent(deck: DeckConfig, id: string): string {
  const agent = deck.agents[id];
  if (!agent) throw new PressError(`unknown agent ${id}`);
  // Fast path: a session we already know that is still running is focused right away;
  // the slower rediscovery (ps, lsof, transcripts) runs after.
  const known = readState().bindings[id];
  if (known && alive(known.pid)) {
    updateState((s) => {
      s.active = id;
      s.picked = { agent: id, at: Date.now() };
      markSeen(s, id);
    });
    const shown = focus(bindingToSession(known));
    followUp.sync(deck);
    if (shown || !known.tmuxSession) return `${id}: focused ${known.cli} (pid ${known.pid})`;
  } else sync(deck);
  const bound = readState().bindings[id];
  if (bound) {
    updateState((s) => {
      s.active = id;
      s.picked = { agent: id, at: Date.now() };
      markSeen(s, id);
    });
    if (!focus(bindingToSession(bound)) && bound.tmuxSession) {
      // A detached tmux session: show it in a new tab.
      openNew(deck.terminal, id, `exec ${sq(tmuxBin())} attach -t ${sq(`=${bound.tmuxSession}`)}`, deck.open_in);
      return `${id}: attached tmux ${bound.tmuxSession}`;
    }
    return `${id}: focused ${bound.cli} (pid ${bound.pid})`;
  }
  const { command, install_url } = deck.clis[agent.cli]!;
  if (!installed(command)) {
    if (install_url) {
      execFileSync('/usr/bin/open', [install_url]);
      return `${command} isn't installed: opened ${install_url}`;
    }
    throw new PressError(`${command} isn't installed`);
  }
  const cwd = expandHome(agent.cwd);
  const line = deck.launch === 'tmux' ? attachCommand(id, cwd, command) : `cd ${sq(cwd)} && ${command}`;
  openNew(deck.terminal, id, line, deck.open_in);
  updateState((s) => {
    s.active = id;
    s.picked = { agent: id, at: Date.now() };
    s.pending = { agent: id, at: Date.now() };
  });
  return `${id}: launched ${command}`;
}

export const CONFIRM_MS = 2500;

/**
 * First press of a confirm key arms it (false); a second press while it is armed goes (true).
 * Armed lasts until sync() clears it after CONFIRM_MS, so the key reads "press again" exactly
 * as long as a second press would send.
 */
function takeArmed(slot: number, now = Date.now()): boolean {
  let go = false;
  updateState((s) => {
    go = !!s.armed && s.armed.slot === slot;
    s.armed = go ? null : { slot, until: now + CONFIRM_MS };
  });
  return go;
}

/** A long press: quits an app key's running app; on any other key it is a normal press. */
export function hold(deck: DeckConfig, slot: number): string {
  const key = keyAt(deck, slot);
  if (key.type !== 'open_app') return press(deck, slot);
  const r = spawnSync('/usr/bin/osascript', ['-e', `if application ${JSON.stringify(key.app)} is running then tell application ${JSON.stringify(key.app)} to quit`], { stdio: 'ignore', timeout: 10_000 });
  return r.status === 0 ? `quit ${key.app}` : `couldn't quit ${key.app}`;
}

export function press(deck: DeckConfig, slot: number): string {
  const key = keyAt(deck, slot);
  log(`press ${slot} ${key.type}`);
  try {
    switch (key.type) {
      case 'empty':
        return 'empty';
      case 'agent':
        return selectAgent(deck, key.agent);
      case 'preset': {
        const { id, session } = activeSession(deck);
        const cli = deck.clis[session.cli] ?? deck.clis[deck.agents[id]!.cli]!;
        const now = agentState(readState(), id);
        const waiting = now === 'needs_approval';
        if (key.preset !== 'interrupt' && !waiting) throw new PressError(`${id} is not waiting for approval`);
        // Stop only while there is something to stop: Esc to an idle Claude does nothing, and
        // two in a row open its rewind menu (a second Stop press used to do exactly that).
        if (key.preset === 'interrupt' && now !== 'thinking' && !waiting) return `${id}: nothing to stop`;
        sendKeys(session, cli[key.preset]);
        setAgentState(id, key.preset === 'approve' ? 'thinking' : 'idle');
        return `${id}: ${key.preset}`;
      }
      case 'send': {
        if (key.confirm && !takeArmed(slot)) return 'press again to send';
        const { id, session } = activeSession(deck);
        // Typing into an open permission menu could pick an option: approve/reject first.
        if (agentState(readState(), id) === 'needs_approval') throw new PressError(`${id} is waiting for approval`);
        if (key.text) sendText(session, key.text, key.enter !== false);
        else sendKeys(session, key.keys!);
        return `${id}: sent`;
      }
      case 'run': {
        if (key.confirm && !takeArmed(slot)) return 'press again to run';
        const active = readState().active;
        const here = key.cwd ? expandHome(key.cwd) : ((active && readState().bindings[active]?.cwd) || expandHome('~'));
        openNew(deck.terminal, key.label ?? key.command.slice(0, 16), `cd ${sq(here)} && ${key.command}`, deck.open_in);
        return `ran ${key.command} in ${here}`;
      }
      case 'open_app':
        if (spawnSync('/usr/bin/open', ['-a', key.app], { stdio: 'ignore' }).status === 0) return `opened ${key.app}`;
        if (!key.url) throw new PressError(`${key.app} isn't installed`);
        execFileSync('/usr/bin/open', [key.url]);
        return `${key.app} isn't installed: opened ${key.url}`;
      case 'open_url':
        execFileSync('/usr/bin/open', [key.url]);
        return `opened ${key.url}`;
      case 'shortcut':
        execFileSync('/usr/bin/shortcuts', ['run', key.shortcut], { timeout: 60_000 });
        return `ran ${key.shortcut}`;
    }
  } catch (e) {
    const msg = e instanceof RouteError || e instanceof PressError ? e.message : (e as Error).message.split('\n')[0]!;
    log(`press ${slot} failed: ${msg}`);
    throw e instanceof PressError ? e : new PressError(msg);
  }
}
