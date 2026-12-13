// Session discovery: find coding-agent CLIs running in a terminal, with no wrapper or
// tmux required. One `ps` gives every process with its tty and parent, so for each agent
// we know its terminal (tty), what hosts it (by walking up the parents) and, via lsof,
// its working directory.
import { execFileSync, spawnSync } from 'node:child_process';
import { basename } from 'node:path';
import { tmuxBin } from './tmux';

export const KNOWN_CLIS = ['claude', 'codex', 'gemini', 'aider', 'opencode', 'goose'] as const;

export type Host = 'tmux' | 'terminal' | 'iterm' | 'ghostty' | 'vscode' | 'cursor' | 'desktop' | 'unknown';

export interface Session {
  pid: number;
  /** Claude Code session id, when known (desktop sessions carry it on the command line). */
  sessionId?: string;
  /** Its transcript, title and last activity (transcript mtime), when known. */
  transcript?: string;
  title?: string;
  context?: { used: number; max: number };
  lastActive?: number;
  cli: string;
  /** e.g. /dev/ttys004: the pane's tty for tmux, the tab's tty otherwise. */
  tty: string;
  host: Host;
  cwd: string | null;
  /** tmux only: the pane to send keys to, and its session name. */
  pane?: string;
  tmuxSession?: string;
}

interface Proc {
  pid: number;
  ppid: number;
  tty: string;
  comm: string;
  args: string;
}

export function processTable(): Map<number, Proc> {
  // Two passes: executable paths for every process (cheap), full command lines only for
  // processes on a terminal (reading every process's arguments is the slow part of ps).
  const out = execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,tty=,comm='], { encoding: 'utf8', maxBuffer: 16 << 20 });
  const table = new Map<number, Proc>();
  for (const line of out.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (!m) continue;
    table.set(Number(m[1]), { pid: Number(m[1]), ppid: Number(m[2]), tty: m[3]!, comm: m[4]!, args: m[4]! });
  }
  const onTty = [...table.values()].filter((p) => (p.tty !== '??' && p.tty !== '-') || isDesktopExe(p.comm)).map((p) => p.pid);
  if (onTty.length > 0) {
    const r = spawnSync('/bin/ps', ['-ww', '-o', 'pid=,args=', '-p', onTty.join(',')], { encoding: 'utf8' });
    for (const line of (r.stdout ?? '').split('\n')) {
      const m = /^\s*(\d+)\s+(.*)$/.exec(line);
      const proc = m ? table.get(Number(m[1])) : undefined;
      if (proc) proc.args = m![2]!;
    }
  }
  return table;
}

/** The CLI a process is, from its executable or — for node/bun/python launchers — its script. */
export function cliOf(args: string): string | null {
  const argv = args.split(/\s+/);
  const exe = basename(argv[0] ?? '');
  if ((KNOWN_CLIS as readonly string[]).includes(exe)) return exe;
  if (/^(node|bun|python3?|deno)$/.test(exe)) {
    const script = argv.slice(1).find((a) => !a.startsWith('-'));
    const name = script ? basename(script).replace(/\.(m?js|py)$/, '') : '';
    if ((KNOWN_CLIS as readonly string[]).includes(name)) return name;
    // npm installs run as .../node_modules/@openai/codex/bin/codex.js and the like.
    const hit = KNOWN_CLIS.find((c) => script?.includes(`/${c}/`) || script?.includes(`/${c}-cli/`));
    if (hit) return hit;
  }
  return null;
}

function hostOf(pid: number, table: Map<number, Proc>): Host {
  for (let p = table.get(pid)?.ppid, hops = 0; p && p > 1 && hops < 40; p = table.get(p)?.ppid, hops++) {
    const args = table.get(p)?.args ?? '';
    if (/(^|\/)tmux(\s|$|:)/.test(args)) return 'tmux';
    if (args.includes('/Terminal.app/')) return 'terminal';
    if (args.includes('/iTerm.app/') || args.includes('/iTerm2.app/')) return 'iterm';
    if (/\/[Gg]hostty(\.app)?\//.test(args) || /(^|\/)ghostty(\s|$)/.test(args)) return 'ghostty';
    if (args.includes('/Cursor.app/')) return 'cursor';
    if (args.includes('/Visual Studio Code.app/') || args.includes('/Code.app/')) return 'vscode';
  }
  return 'unknown';
}

export function cwdOf(pid: number): string | null {
  const r = spawnSync('/usr/sbin/lsof', ['-a', '-d', 'cwd', '-p', String(pid), '-Fn'], { encoding: 'utf8' });
  const line = r.stdout?.split('\n').find((l) => l.startsWith('n'));
  return line ? line.slice(1) : null;
}

function tmuxPanes(): Map<string, { pane: string; session: string }> {
  const panes = new Map<string, { pane: string; session: string }>();
  const r = spawnSync(tmuxBin(), ['list-panes', '-a', '-F', '#{pane_tty} #{pane_id} #{session_name}'], { encoding: 'utf8' });
  if (r.status !== 0) return panes;
  for (const line of r.stdout.split('\n')) {
    const [tty, pane, ...name] = line.split(' ');
    if (tty && pane) panes.set(tty, { pane, session: name.join(' ') });
  }
  return panes;
}

/** The agent CLI process this process runs under (hooks are its children). */
export function agentAncestor(pid = process.ppid, table = processTable()): number | null {
  for (let p: number | undefined = pid, hops = 0; p && p > 1 && hops < 20; p = table.get(p)?.ppid, hops++) {
    const proc = table.get(p);
    if (proc && cliOf(proc.args)) return p;
  }
  return null;
}

/** Every agent CLI attached to a terminal. `knownCwd` skips lsof for pids seen before. */
export function discover(knownCwd: (pid: number) => string | null | undefined = () => undefined): Session[] {
  const table = processTable();
  let panes: Map<string, { pane: string; session: string }> | null = null;
  const sessions: Session[] = [];
  for (const proc of table.values()) {
    if (proc.tty === '??' || proc.tty === '-') {
      const d = desktopSession(proc);
      if (d) sessions.push({ ...d, cwd: knownCwd(proc.pid) ?? cwdOf(proc.pid) });
      continue;
    }
    const cli = cliOf(proc.args);
    if (!cli) continue;
    // A CLI started by another CLI's process (a wrapper, or a subagent) is not a new session.
    const parent = table.get(proc.ppid);
    if (parent && cliOf(parent.args) && parent.tty === proc.tty) continue;
    const tty = `/dev/${proc.tty}`;
    const host = hostOf(proc.pid, table);
    const cached = knownCwd(proc.pid);
    const session: Session = { pid: proc.pid, cli, tty, host, cwd: cached !== undefined ? cached : cwdOf(proc.pid) };
    const sid = sessionIdOf(proc.args);
    if (sid) session.sessionId = sid;
    if (host === 'tmux') {
      panes ??= tmuxPanes();
      const p = panes.get(tty);
      if (p) Object.assign(session, { pane: p.pane, tmuxSession: p.session });
    }
    sessions.push(session);
  }
  return sessions.sort((a, b) => a.pid - b.pid);
}

// ── Claude desktop app ─────────────────────────────────────────────────────────
// The desktop app runs each Code session as its own `claude` process with no terminal,
// e.g. …/Application Support/Claude/claude-code…/claude.app/Contents/MacOS/claude
// --output-format stream-json … --resume=<session id>.
const isDesktopExe = (comm: string): boolean => /\/Application Support\/Claude\/claude-code[^/]*\/.*\/MacOS\/claude$/.test(comm);

/** `--resume <id>` / `--session-id <id>` on a claude command line. */
const sessionIdOf = (args: string): string | undefined =>
  /--(?:resume|session-id)[= ]([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/.exec(args)?.[1];

function desktopSession(proc: { pid: number; comm: string; args: string }): Omit<Session, 'cwd'> | null {
  if (!isDesktopExe(proc.comm) || !proc.args.includes('--output-format stream-json')) return null;
  const id = sessionIdOf(proc.args);
  return { pid: proc.pid, cli: 'claude', tty: '', host: 'desktop', ...(id ? { sessionId: id } : {}) };
}
