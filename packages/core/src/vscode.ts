// VS Code / Cursor support (prototype — not wired in yet).
//
// Three kinds of agent session live in an editor window:
//   1. The Claude Code extension's own chat (a webview). The extension runs one `claude`
//      native binary per conversation as a child of that window's extension host, with no
//      tty: …/extensions/anthropic.claude-code-<ver>/resources/native-binary/claude
//      --output-format stream-json --input-format stream-json … [--resume=<id> | --session-id=<id>]
//      and CLAUDE_CODE_ENTRYPOINT=claude-vscode. It loads user/project/local settings, so the
//      ~/.claude/settings.json hooks fire, and it writes ~/.claude/projects/*/<id>.jsonl.
//   2. A CLI agent in the integrated terminal: a normal tty process under the editor's pty
//      host (a child of the app's main process, not of the window's extension host), with
//      TERM_PROGRAM=vscode and — when the Claude Code extension is installed —
//      CLAUDE_CODE_SSE_PORT=<port>, the port of that window's ~/.claude/ide/<port>.lock.
//   3. Anything else (a terminal outside the editor) is not ours.
//
// Window identity, without any extension of our own:
//   • ~/.claude/ide/<port>.lock (written by the Claude Code extension, one per window):
//     { pid: <editor main pid>, workspaceFolders, ideName, transport, authToken }. pid is the
//     app's main process, shared by all its windows; workspaceFolders tells windows apart.
//   • CLAUDE_CODE_SSE_PORT in an integrated-terminal agent's environment names its window's
//     lock file, hence its folders. (Desktop VS Code sets no VSCODE_IPC_HOOK_CLI in its
//     terminals — that per-window CLI socket exists only for remote/server windows.)
//   • Focus = `open -a <App> <exact window folder>`: the editor focuses the window that
//     already has that folder open. A sub-folder would open a NEW window, so never pass cwd.
// With the optional AgentDeck companion extension (see scratchpad prototype), each window
// also publishes <dir>/<extHostPid>.json and a socket that can show / type into a specific
// integrated terminal.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import { processTable, type Session } from './sessions';

export type Editor = 'vscode' | 'cursor';
type Table = ReturnType<typeof processTable>;

export const EDITOR_APP: Record<Editor, string> = { vscode: 'Visual Studio Code', cursor: 'Cursor' };

/** The editor's own CLI inside its bundle (works without the user installing `code` on PATH). */
export function editorCli(editor: Editor): string | null {
  const p =
    editor === 'vscode'
      ? '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code'
      : '/Applications/Cursor.app/Contents/Resources/app/bin/cursor';
  return existsSync(p) ? p : null;
}

/** Which editor an app path / command line belongs to. */
export function editorOfPath(args: string): Editor | null {
  if (args.includes('/Cursor.app/')) return 'cursor';
  if (/\/Visual Studio Code( - Insiders)?\.app\//.test(args) || args.includes('/Code.app/')) return 'vscode';
  return null;
}

/** The pids from `pid` up to launchd (pid first). */
export function ancestors(pid: number, table: Table = processTable()): number[] {
  const out: number[] = [];
  for (let p: number | undefined = pid, hops = 0; p && p > 1 && hops < 40; p = table.get(p)?.ppid, hops++) out.push(p);
  return out;
}

/** The editor hosting this process (walking up its parents), if any. */
export function editorOf(pid: number, table: Table = processTable()): Editor | null {
  for (const p of ancestors(pid, table).slice(1)) {
    const e = editorOfPath(table.get(p)?.comm ?? '');
    if (e) return e;
  }
  return null;
}

// ── 1. Claude Code extension sessions ──────────────────────────────────────────

/** The `claude` binary bundled in the Claude Code extension (VS Code, Insiders, Cursor, Windsurf…). */
export const isClaudeExtensionExe = (comm: string): boolean =>
  /\/extensions\/anthropic\.claude-code-[^/]+\/resources\/native-binar(?:y|ies)(?:\/[^/]+)?\/claude$/.test(comm);

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const sessionIdOf = (args: string): string | undefined => new RegExp(`--(?:resume|session-id)[= ](${UUID})`).exec(args)?.[1];

export interface ExtensionSession extends Session {
  host: Editor;
  /** The window's extension host: the `claude` process's parent. */
  extHostPid: number;
}

/** Full command lines for these pids (processTable only reads them for tty processes). */
function argsOf(pids: number[]): Map<number, string> {
  const m = new Map<number, string>();
  if (pids.length === 0) return m;
  const r = spawnSync('/bin/ps', ['-ww', '-o', 'pid=,args=', '-p', pids.join(',')], { encoding: 'utf8' });
  for (const line of (r.stdout ?? '').split('\n')) {
    const x = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (x) m.set(Number(x[1]), x[2]!);
  }
  return m;
}

/**
 * Conversations of the Claude Code extension's chat UI, in every VS Code / Cursor window.
 * cwd is left null: lsof it (sessions.cwdOf) or take it from the transcript.
 */
export function discoverExtensionSessions(table: Table = processTable()): ExtensionSession[] {
  const procs = [...table.values()].filter((p) => (p.tty === '??' || p.tty === '-') && isClaudeExtensionExe(p.comm));
  const args = argsOf(procs.map((p) => p.pid));
  const out: ExtensionSession[] = [];
  for (const p of procs) {
    const a = args.get(p.pid) ?? '';
    if (!a.includes('stream-json')) continue; // not a chat conversation (e.g. a one-shot helper)
    const host = editorOf(p.pid, table) ?? 'vscode';
    const id = sessionIdOf(a);
    out.push({ pid: p.pid, cli: 'claude', tty: '', host, cwd: null, extHostPid: p.ppid, ...(id ? { sessionId: id } : {}) });
  }
  return out.sort((a, b) => a.pid - b.pid);
}

/**
 * The extension's documented-in-code URI: reveals the session's tab if this window already
 * shows it, else opens a tab resuming it. `prompt` only pre-fills the input box (never sends)
 * and is ignored when the tab is already open. NOTE: the editor delivers the URI to its last
 * active window — focus the right window first, or a second window may resume the same
 * session in parallel.
 */
export function claudeSessionUri(editor: Editor, sessionId: string, prompt?: string): string {
  const q = new URLSearchParams({ session: sessionId, ...(prompt ? { prompt } : {}) });
  return `${editor === 'cursor' ? 'cursor' : 'vscode'}://anthropic.claude-code/open?${q}`;
}

// ── Window identity ────────────────────────────────────────────────────────────

export interface IdeLock {
  port: number;
  /** The editor's main process (shared by all its windows). */
  pid: number;
  workspaceFolders: string[];
  ideName: string;
  editor: Editor | null;
  file: string;
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/** ~/.claude/ide/*.lock of live editor windows. Read-only; the auth token is never returned. */
export function readIdeLocks(dir = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'ide')): IdeLock[] {
  let names: string[];
  try {
    names = readdirSync(dir).filter((f) => /^\d+\.lock$/.test(f));
  } catch {
    return [];
  }
  const out: IdeLock[] = [];
  for (const name of names) {
    try {
      const j = JSON.parse(readFileSync(join(dir, name), 'utf8')) as { pid?: number; workspaceFolders?: string[]; ideName?: string };
      if (typeof j.pid !== 'number' || !alive(j.pid)) continue;
      const ideName = j.ideName ?? '';
      out.push({
        port: Number(name.slice(0, -5)),
        pid: j.pid,
        workspaceFolders: Array.isArray(j.workspaceFolders) ? j.workspaceFolders : [],
        ideName,
        editor: /cursor/i.test(ideName) ? 'cursor' : /visual studio code|vs ?code/i.test(ideName) ? 'vscode' : null,
        file: join(dir, name),
      });
    } catch {
      /* half-written or foreign file */
    }
  }
  return out;
}

/**
 * Selected environment variables of one of the user's processes (`ps -E`: its environment
 * at exec). Only values without spaces are read reliably, which holds for the keys we use.
 */
export function processEnv(pid: number, keys: readonly string[]): Record<string, string> {
  const r = spawnSync('/bin/ps', ['-E', '-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8' });
  const line = r.stdout ?? '';
  const env: Record<string, string> = {};
  for (const k of keys) {
    const m = new RegExp(`(?:^|\\s)${k}=(\\S*)`).exec(line);
    if (m) env[k] = m[1]!;
  }
  return env;
}

export interface TerminalContext {
  /** 'vscode' for VS Code and Cursor integrated terminals. */
  termProgram?: string;
  /** Port of this window's ~/.claude/ide/<port>.lock (Claude Code extension installed). */
  ssePort?: number;
}

/** What an integrated-terminal agent's environment says about its window. */
export function terminalContext(pid: number): TerminalContext {
  const e = processEnv(pid, ['TERM_PROGRAM', 'CLAUDE_CODE_SSE_PORT']);
  return {
    ...(e.TERM_PROGRAM ? { termProgram: e.TERM_PROGRAM } : {}),
    ...(e.CLAUDE_CODE_SSE_PORT && /^\d+$/.test(e.CLAUDE_CODE_SSE_PORT) ? { ssePort: Number(e.CLAUDE_CODE_SSE_PORT) } : {}),
  };
}

const within = (dir: string, root: string): boolean => dir === root || dir.startsWith(root.endsWith(sep) ? root : root + sep);

/** The window folder that holds `cwd` (the deepest one), among the given window folders. */
export function windowFolderFor(cwd: string, folders: readonly string[]): string | null {
  let best: string | null = null;
  for (const f of folders) if (within(cwd, f) && (!best || f.length > best.length)) best = f;
  return best;
}

/** Every folder open in an editor window, from the Claude Code lock files and the companion. */
export function openFolders(editor: Editor, locks = readIdeLocks(), windows = companionWindows()): string[] {
  const all = [
    ...locks.filter((l) => l.editor === editor).flatMap((l) => l.workspaceFolders),
    ...windows.filter((w) => editorOfApp(w.appName) === editor).flatMap((w) => w.folders),
  ];
  return [...new Set(all)];
}

const editorOfApp = (appName: string): Editor | null => (/cursor/i.test(appName) ? 'cursor' : /code/i.test(appName) ? 'vscode' : null);

// ── Focus ──────────────────────────────────────────────────────────────────────

/**
 * Focus the editor window for `cwd` by reopening its exact window folder with `open -a` (the
 * editor focuses a window that already has it). If no open window holds `cwd`, only activate
 * the app — reopening a sub-folder would open a NEW window. Returns the folder used, or null.
 */
export function focusWindowForCwd(editor: Editor, cwd: string | null, folders = openFolders(editor)): string | null {
  const folder = cwd ? windowFolderFor(cwd, folders) : null;
  execFileSync('/usr/bin/open', folder ? ['-a', EDITOR_APP[editor], folder] : ['-a', EDITOR_APP[editor]]);
  return folder;
}

/**
 * The window folder of an editor session: for an integrated-terminal agent, from the lock
 * file its CLAUDE_CODE_SSE_PORT names (exact window, even with the same folder open twice
 * in different apps); otherwise the deepest open folder holding its cwd.
 */
export function windowFolderOf(
  s: { pid: number; host: Editor; cwd: string | null; tty: string },
  locks = readIdeLocks(),
  windows = companionWindows(),
): string | null {
  if (s.tty) {
    const port = terminalContext(s.pid).ssePort;
    const lock = port ? locks.find((l) => l.port === port) : undefined;
    if (lock) return (s.cwd && windowFolderFor(s.cwd, lock.workspaceFolders)) ?? lock.workspaceFolders[0] ?? null;
  }
  return s.cwd ? windowFolderFor(s.cwd, openFolders(s.host, locks, windows)) : null;
}

/** Focus an editor session's window: its exact folder when known, else just the app. */
export function focusEditorSession(s: { pid: number; host: Editor; cwd: string | null; tty: string }): 'folder' | 'app' {
  const folder = windowFolderOf(s);
  execFileSync('/usr/bin/open', folder ? ['-a', EDITOR_APP[s.host], folder] : ['-a', EDITOR_APP[s.host]]);
  return folder ? 'folder' : 'app';
}

// ── Companion extension (optional) ─────────────────────────────────────────────

export interface CompanionWindow {
  extHostPid: number;
  appName: string;
  uriScheme: string;
  folders: string[];
  workspaceFile: string | null;
  focused: boolean;
  socket: string;
  terminals: { index: number; name: string; pid: number | null; active: boolean }[];
  at: number;
}

export const COMPANION_DIR = join(homedir(), '.agentdeck', 'vscode');

/** Windows running the AgentDeck companion (live extension hosts only). */
export function companionWindows(dir = COMPANION_DIR): CompanionWindow[] {
  let names: string[];
  try {
    names = readdirSync(dir).filter((f) => /^\d+\.json$/.test(f));
  } catch {
    return [];
  }
  const out: CompanionWindow[] = [];
  for (const n of names) {
    try {
      const w = JSON.parse(readFileSync(join(dir, n), 'utf8')) as CompanionWindow;
      if (alive(w.extHostPid)) out.push(w);
    } catch {
      /* skip */
    }
  }
  return out;
}

/** The companion window and terminal that hold this agent process (by its ancestor pids). */
export function companionFor(
  pid: number,
  table: Table = processTable(),
  windows = companionWindows(),
): { window: CompanionWindow; terminal?: CompanionWindow['terminals'][number] } | null {
  const chain = ancestors(pid, table);
  for (const w of windows) {
    if (chain.includes(w.extHostPid)) return { window: w }; // an extension-hosted session
    const t = w.terminals.find((x) => x.pid !== null && chain.includes(x.pid));
    if (t) return { window: w, terminal: t };
  }
  return null;
}

/** One request to a companion socket: {op:'info'|'focus'|'send'|'claudeOpen', …}. */
export function companionRequest<T = unknown>(socket: string, req: Record<string, unknown>, timeoutMs = 3000): Promise<T> {
  return new Promise((resolve, reject) => {
    const c = createConnection(socket);
    let buf = '';
    const timer = setTimeout(() => c.destroy(new Error('companion timed out')), timeoutMs);
    c.setEncoding('utf8');
    c.on('connect', () => c.write(JSON.stringify(req) + '\n'));
    c.on('data', (d) => {
      buf += d;
      const nl = buf.indexOf('\n');
      if (nl < 0) return;
      clearTimeout(timer);
      c.end();
      try {
        const r = JSON.parse(buf.slice(0, nl)) as { result?: T; error?: string };
        if (r.error) reject(new Error(r.error));
        else resolve(r.result as T);
      } catch (e) {
        reject(e as Error);
      }
    });
    c.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}

/** Show the integrated terminal running this agent, in its window (window raise is separate). */
export async function companionFocusTerminal(pid: number, table: Table = processTable(), windows = companionWindows()): Promise<boolean> {
  const hit = companionFor(pid, table, windows);
  if (!hit?.terminal) return false;
  await companionRequest(hit.window.socket, { op: 'focus', pids: ancestors(pid, table) });
  return true;
}

/** Type into the integrated terminal running this agent (terminal.sendText; Enter unless enter=false). */
export async function companionSendText(pid: number, text: string, enter = true, table: Table = processTable(), windows = companionWindows()): Promise<void> {
  const hit = companionFor(pid, table, windows);
  if (!hit?.terminal) throw new Error('no companion terminal for that process');
  await companionRequest(hit.window.socket, { op: 'send', pids: ancestors(pid, table), text, enter });
}
