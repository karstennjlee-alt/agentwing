// tmux is the router: every agent lives in a tmux session named after its id, and the
// deck talks to it with send-keys, so a press never depends on which window has focus.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const CANDIDATES = ['/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux'];

/** Absolute path: the Stream Deck app runs the plugin with a minimal PATH. */
export function tmuxBin(): string {
  return CANDIDATES.find((p) => existsSync(p)) ?? 'tmux';
}

export function hasSession(name: string): boolean {
  return spawnSync(tmuxBin(), ['has-session', '-t', `=${name}`], { stdio: 'ignore' }).status === 0;
}

/** Named keys (Enter, Escape, C-c, …) to the session's active pane. */
export function sendKeys(name: string, keys: readonly string[]): void {
  execFileSync(tmuxBin(), ['send-keys', '-t', `=${name}:`, ...keys]);
}

/** Literal text (never interpreted as key names), then Enter. */
export function sendText(name: string, text: string): void {
  execFileSync(tmuxBin(), ['send-keys', '-t', `=${name}:`, '-l', text]);
  execFileSync(tmuxBin(), ['send-keys', '-t', `=${name}:`, 'Enter']);
}

/** The tmux session this process runs in (hooks inherit $TMUX from the agent). */
export function currentSession(): string | null {
  if (!process.env.TMUX) return null;
  const r = spawnSync(tmuxBin(), ['display-message', '-p', '#S'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() || null : null;
}

/** Shell-quote one argument for the command line a terminal runs. */
export const sq = (s: string): string => `'${s.replaceAll("'", `'\\''`)}'`;

/** The command that attaches to an agent's session, creating it (running the CLI) if needed. */
export function attachCommand(session: string, cwd: string, command: string): string {
  return `exec ${sq(tmuxBin())} new-session -A -s ${sq(session)} -c ${sq(cwd)} ${sq(command)}`;
}
