// tmux helpers. tmux is optional: route.ts uses it when a session runs inside tmux, and
// `launch: tmux` in deck.yaml starts new agent sessions inside it.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const CANDIDATES = ['/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux'];

/** Absolute path: the Stream Deck app runs the plugin with a minimal PATH. */
export function tmuxBin(): string {
  return CANDIDATES.find((p) => existsSync(p)) ?? 'tmux';
}

export function hasSession(name: string): boolean {
  return spawnSync(tmuxBin(), ['has-session', '-t', `=${name}`], { stdio: 'ignore' }).status === 0;
}

/** Shell-quote one argument for the command line a terminal runs. */
export const sq = (s: string): string => `'${s.replaceAll("'", `'\\''`)}'`;

/** The command that attaches to an agent's session, creating it (running the CLI) if needed. */
export function attachCommand(session: string, cwd: string, command: string): string {
  return `exec ${sq(tmuxBin())} new-session -A -s ${sq(session)} -c ${sq(cwd)} ${sq(command)}`;
}
