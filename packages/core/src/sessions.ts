// Session discovery: find coding-agent CLIs running in a terminal, with no wrapper or
// tmux required. One `ps` gives every process with its tty and parent, so for each agent
// we know its terminal (tty), what hosts it (by walking up the parents) and, via lsof,
// its working directory.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { tmuxBin } from './tmux';

export const KNOWN_CLIS = ['claude', 'codex', 'gemini', 'aider', 'opencode', 'goose'] as const;

export type Host =
  | 'tmux'
  | 'terminal'
  | 'iterm'
  | 'ghostty'
  | 'wezterm'
  | 'kitty'
  | 'warp'
  | 'alacritty'
  | 'vscode'
  | 'cursor'
  | 'desktop'
  | 'unknown';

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

/** The last `ps` listing (every process's executable path) and when it was taken. */
let lastPs: { at: number; out: string } | null = null;

/** Every process's executable path, one per line: reuses a listing under a second old (ps is slow on a busy Mac). */
export function processPaths(): string {
  if (lastPs && Date.now() - lastPs.at < 1000) return lastPs.out;
  const out = execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,tty=,comm='], { encoding: 'utf8', maxBuffer: 16 << 20 });
  lastPs = { at: Date.now(), out };
  return out;
}

export function processTable(): Map<number, Proc> {
  // Two passes: executable paths for every process (cheap), full command lines only for
  // processes on a terminal (reading every process's arguments is the slow part of ps).
  const out = execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,tty=,comm='], { encoding: 'utf8', maxBuffer: 16 << 20 });
  lastPs = { at: Date.now(), out };
  const table = new Map<number, Proc>();
  for (const line of out.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (!m) continue;
    table.set(Number(m[1]), { pid: Number(m[1]), ppid: Number(m[2]), tty: m[3]!, comm: m[4]!, args: m[4]! });
  }
  const onTty = [...table.values()]
    .filter((p) => (p.tty !== '??' && p.tty !== '-') || isDesktopExe(p.comm) || isClaudeExtensionExe(p.comm))
    .map((p) => p.pid);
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

const isKnown = (name: string): boolean => (KNOWN_CLIS as readonly string[]).includes(name);

/** A version-numbered executable, as native installers lay them out (…/claude/versions/2.1.211). */
const VERSION_EXE = /^v?\d+\.\d+\.\d+(?:[-+][\w.]+)?$/;

/** The CLI a version-named executable belongs to: the nearest known CLI name among its parent dirs. */
function cliOfVersionPath(path: string): string | null {
  const parts = path.split('/');
  if (!VERSION_EXE.test(parts.at(-1) ?? '')) return null;
  for (let i = parts.length - 2; i >= 0; i--) {
    const seg = parts[i]!.replace(/^\./, ''); // ~/.claude/…, ~/.codex/…
    if (isKnown(seg)) return seg;
  }
  return null;
}

/**
 * The CLI a process is, from its executable or — for node/bun/python launchers — its script.
 * `comm` (ps's executable path) helps with native installs, whose executable is named after
 * its version: ps can show `2.1.211` or `~/.local/share/claude/versions/2.1.211`, with the
 * CLI's name only in argv[0] or in the path.
 */
export function cliOf(args: string, comm?: string): string | null {
  const argv = args.split(/\s+/);
  const exe = basename(argv[0] ?? '');
  if (isKnown(exe)) return exe;
  if (/^(node|bun|python3?|deno)$/.test(exe)) {
    const script = argv.slice(1).find((a) => !a.startsWith('-'));
    const name = script ? basename(script).replace(/\.(m?js|py)$/, '') : '';
    if (isKnown(name)) return name;
    // npm installs run as .../node_modules/@openai/codex/bin/codex.js and the like.
    const hit = KNOWN_CLIS.find((c) => script?.includes(`/${c}/`) || script?.includes(`/${c}-cli/`));
    if (hit) return hit;
    return null;
  }
  // Native installs: a version-named executable under a directory named after the CLI.
  const viaArgs = cliOfVersionPath(argv[0] ?? '');
  if (viaArgs) return viaArgs;
  if (comm && comm !== args) {
    const commExe = basename(comm);
    // comm is the bare version (or the versioned path) while argv[0] says `claude`: handled
    // above; here argv[0] is something else, so trust only a versioned path in comm.
    if (VERSION_EXE.test(commExe)) return cliOfVersionPath(comm);
  }
  return null;
}

/** Which app hosts a process, from the executable path of one ancestor (exported for tests). */
export function hostOfExe(args: string): Host | null {
  if (/(^|\/)tmux(\s|$|:)/.test(args)) return 'tmux';
  if (args.includes('/Terminal.app/')) return 'terminal';
  if (args.includes('/iTerm.app/') || args.includes('/iTerm2.app/')) return 'iterm';
  if (/\/[Gg]hostty(\.app)?\//.test(args) || /(^|\/)ghostty(\s|$)/.test(args)) return 'ghostty';
  // WezTerm: the GUI (wezterm-gui) or, with a mux domain, wezterm-mux-server owns the pty.
  if (args.includes('/WezTerm.app/') || /(^|\/)wezterm(-gui|-mux-server)?(\s|$)/.test(args)) return 'wezterm';
  if (args.includes('/kitty.app/') || /(^|\/)kitty(\s|$)/.test(args)) return 'kitty';
  if (/\/Warp(Preview)?\.app\//.test(args)) return 'warp';
  if (args.includes('/Alacritty.app/') || /(^|\/)alacritty(\s|$)/.test(args)) return 'alacritty';
  if (args.includes('/Cursor.app/')) return 'cursor';
  if (args.includes('/Visual Studio Code.app/') || args.includes('/Code.app/')) return 'vscode';
  return null;
}

function hostOf(pid: number, table: Map<number, Proc>): Host {
  for (let p = table.get(pid)?.ppid, hops = 0; p && p > 1 && hops < 40; p = table.get(p)?.ppid, hops++) {
    const host = hostOfExe(table.get(p)?.args ?? '');
    if (host) return host;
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
    if (proc && cliOf(proc.args, proc.comm)) return p;
  }
  return null;
}

export interface DiscoverOptions {
  /** Claude desktop app sessions (default true). */
  desktop?: boolean;
  /** Claude Code chat sessions of the VS Code / Cursor extension (default true). */
  editor?: boolean;
}

/**
 * Every agent CLI attached to a terminal, plus Claude desktop and editor-extension sessions.
 * `knownCwd` skips lsof for pids seen before.
 */
export function discover(knownCwd: (pid: number) => string | null | undefined = () => undefined, opts: DiscoverOptions = {}): Session[] {
  const table = processTable();
  let panes: Map<string, { pane: string; session: string }> | null = null;
  const sessions: Session[] = [];
  for (const proc of table.values()) {
    if (proc.tty === '??' || proc.tty === '-') {
      const d = (opts.desktop !== false ? desktopSession(proc) : null) ?? (opts.editor !== false ? extensionSession(proc, table) : null);
      if (d) sessions.push({ ...d, cwd: knownCwd(proc.pid) ?? cwdOf(proc.pid) });
      continue;
    }
    const cli = cliOf(proc.args, proc.comm);
    if (!cli) continue;
    // A CLI started by another CLI's process (a wrapper, or a subagent) is not a new session.
    const parent = table.get(proc.ppid);
    if (parent && cliOf(parent.args, parent.comm) && parent.tty === proc.tty) continue;
    const tty = `/dev/${proc.tty}`;
    const host = hostOf(proc.pid, table);
    const cached = knownCwd(proc.pid);
    const session: Session = { pid: proc.pid, cli, tty, host, cwd: cached !== undefined ? cached : cwdOf(proc.pid) };
    const sid = sessionIdOf(proc.args, proc.pid);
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * A claude process's session id: `--resume <id>` / `--session-id <id>` on its command line,
 * else the record Claude Code keeps for each running process (~/.claude/sessions/<pid>.json),
 * which also covers fresh chats (a new VS Code panel chat has no id on its command line).
 */
export function sessionIdOf(args: string, pid?: number): string | undefined {
  const flag = /--(?:resume|session-id)[= ]([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/.exec(args)?.[1];
  if (flag || pid === undefined) return flag;
  try {
    const dir = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
    const rec = JSON.parse(readFileSync(join(dir, 'sessions', `${pid}.json`), 'utf8')) as { pid?: unknown; sessionId?: unknown };
    return rec.pid === pid && typeof rec.sessionId === 'string' && UUID.test(rec.sessionId) ? rec.sessionId : undefined;
  } catch {
    return undefined;
  }
}

function desktopSession(proc: { pid: number; comm: string; args: string }): Omit<Session, 'cwd'> | null {
  if (!isDesktopExe(proc.comm) || !proc.args.includes('--output-format stream-json')) return null;
  const id = sessionIdOf(proc.args, proc.pid);
  return { pid: proc.pid, cli: 'claude', tty: '', host: 'desktop', ...(id ? { sessionId: id } : {}) };
}

// ── Claude Code extension in VS Code / Cursor ──────────────────────────────────
// The extension's chat runs one `claude` per conversation as a child of the window's
// extension host, with no tty: …/extensions/anthropic.claude-code-<ver>/resources/
// native-binary/claude --output-format stream-json … [--resume <id> | --session-id <id>].
// It can't take keys from outside the editor: the deck shows it and brings it forward.

/** The `claude` binary bundled in the Claude Code extension (VS Code, Insiders, Cursor, …). */
export const isClaudeExtensionExe = (comm: string): boolean =>
  /\/extensions\/anthropic\.claude-code-[^/]+\/resources\/native-binar(?:y|ies)(?:\/[^/]+)?\/claude$/.test(comm);

/**
 * The extension's short-lived settings probe has the same binary and arguments as a chat
 * (its CLAUDE_CODE_CONFIG_PROBE=1 environment isn't visible to ps on macOS) and exits
 * within a second or two, so an extension process counts as a chat once it is 2 s old.
 */
export function isConfigProbe(pid: number): boolean {
  const r = spawnSync('/bin/ps', ['-o', 'etime=', '-p', String(pid)], { encoding: 'utf8', timeout: 2000 });
  const t = (r.stdout ?? '').trim(); // [[dd-]hh:]mm:ss
  const m = /^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)$/.exec(t);
  if (!m) return true; // gone already
  const secs = ((Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 60 + Number(m[3])) * 60 + Number(m[4]);
  return secs < 2;
}

function extensionSession(proc: Proc, table: Map<number, Proc>): Omit<Session, 'cwd'> | null {
  if (!isClaudeExtensionExe(proc.comm) || !proc.args.includes('stream-json')) return null; // not a chat (a one-shot helper)
  if (isConfigProbe(proc.pid)) return null;
  const host = hostOf(proc.pid, table);
  const id = sessionIdOf(proc.args, proc.pid);
  return { pid: proc.pid, cli: 'claude', tty: '', host: host === 'cursor' ? 'cursor' : 'vscode', ...(id ? { sessionId: id } : {}) };
}

/** A Claude Code extension chat session (shown in the editor, no terminal). */
export const isEditorChat = (s: { host: string; tty: string }): boolean => (s.host === 'vscode' || s.host === 'cursor') && !s.tty;
