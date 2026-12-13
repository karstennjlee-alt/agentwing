// VS Code / Cursor support.
//
// Three kinds of agent session live in an editor window:
//   1. The Claude Code extension's own chat (a webview). The extension runs one `claude`
//      native binary per conversation as a child of that window's extension host, with no
//      tty: …/extensions/anthropic.claude-code-<ver>/resources/native-binary/claude
//      --output-format stream-json --input-format stream-json … [--resume=<id> | --session-id=<id>]
//      and CLAUDE_CODE_ENTRYPOINT=claude-vscode. It loads user/project/local settings, so the
//      ~/.claude/settings.json hooks fire, and it writes ~/.claude/projects/*/<id>.jsonl.
//      Nothing outside the editor can type into it: the deck shows it and reveals its tab.
//   2. A CLI agent in the integrated terminal: a normal tty process under the editor's pty
//      host (a child of the app's main process, not of the window's extension host), with
//      TERM_PROGRAM=vscode and — when the Claude Code extension is installed —
//      CLAUDE_CODE_SSE_PORT=<port>, the port of that window's ~/.claude/ide/<port>.lock.
//   3. Anything else (a terminal outside the editor) is not ours.
//
// Window identity:
//   • The AgentDeck companion extension (packages/vscode-companion), when installed, writes
//     <dir>/<extHostPid>.json per window (folders, focus, terminals with their shell pids)
//     and serves <dir>/<extHostPid>.sock to show / type into one integrated terminal. A
//     terminal agent belongs to the window with a terminal whose shell is its ancestor; an
//     extension chat to the window whose extension host is its parent.
//   • Without it: ~/.claude/ide/<port>.lock (written by the Claude Code extension, one per
//     window): { pid: <editor main pid>, workspaceFolders, ideName, … }, and
//     CLAUDE_CODE_SSE_PORT in an integrated-terminal agent's environment names that file.
//   • Focus = `open -a <App> <exact window folder or .code-workspace>`: the editor focuses the
//     window that already has it open. A sub-folder would open a NEW window, so never pass cwd.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import { ROOT } from './paths';
import { isClaudeExtensionExe, processTable, type Session } from './sessions';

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

export { isClaudeExtensionExe };

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const sessionIdOf = (args: string): string | undefined => new RegExp(`--(?:resume|session-id)[= ](${UUID})`).exec(args)?.[1];

export interface ExtensionSession extends Session {
  host: Editor;
  /** The window's extension host: the `claude` process's parent. */
  extHostPid: number;
}

/**
 * Conversations of the Claude Code extension's chat UI, in every VS Code / Cursor window
 * (sessions.discover includes them too). cwd is left null: lsof it (sessions.cwdOf).
 */
export function discoverExtensionSessions(table: Table = processTable()): ExtensionSession[] {
  const out: ExtensionSession[] = [];
  for (const p of table.values()) {
    if ((p.tty !== '??' && p.tty !== '-') || !isClaudeExtensionExe(p.comm)) continue;
    if (!p.args.includes('stream-json')) continue; // not a chat conversation (e.g. a one-shot helper)
    const host = editorOf(p.pid, table) ?? 'vscode';
    const id = sessionIdOf(p.args);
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

/**
 * The folders of single-folder editor windows, from the Claude Code lock files and the
 * companion: reopening one of these focuses its window. (A folder of a multi-root window
 * would open a new window instead, so those are left out.)
 */
export function openFolders(editor: Editor, locks = readIdeLocks(), windows = companionWindows()): string[] {
  const all = [
    ...locks.filter((l) => l.editor === editor && l.workspaceFolders.length === 1).flatMap((l) => l.workspaceFolders),
    ...windows.filter((w) => editorOfApp(w.appName) === editor && w.folders.length === 1 && !w.workspaceFile).flatMap((w) => w.folders),
  ];
  return [...new Set(all)];
}

/** Which editor an app name is (vscode.env.appName, or the front app's display name). */
export const editorOfApp = (appName: string): Editor | null =>
  /^Cursor\b/.test(appName) ? 'cursor' : /^(Visual Studio )?Code(\b|$)/.test(appName) ? 'vscode' : null;

// ── Focus ──────────────────────────────────────────────────────────────────────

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
    if (lock) return lock.workspaceFolders.length === 1 ? lock.workspaceFolders[0]! : null; // multi-root: app only
  }
  return s.cwd ? windowFolderFor(s.cwd, openFolders(s.host, locks, windows)) : null;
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
  /** When this window's state last changed (ms). */
  at: number;
}

/** Where companions publish their windows (the extension uses the same rule). */
export const companionDir = (): string => process.env.AGENTDECK_VSCODE_DIR ?? join(ROOT, 'vscode');

/** Only a directory of ours that nobody else can write is trusted (no planted sockets). */
function privateDir(dir: string): boolean {
  try {
    const st = lstatSync(dir);
    return st.isDirectory() && st.uid === process.getuid?.() && (st.mode & 0o022) === 0;
  } catch {
    return false;
  }
}

/** Windows running the AgentDeck companion (live extension hosts only). */
export function companionWindows(dir = companionDir()): CompanionWindow[] {
  if (!privateDir(dir)) return [];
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
      if (w.extHostPid === Number(n.slice(0, -5)) && alive(w.extHostPid) && Array.isArray(w.terminals) && Array.isArray(w.folders)) out.push(w);
    } catch {
      /* half-written or foreign file */
    }
  }
  return out;
}

export interface CompanionHit {
  window: CompanionWindow;
  /** The integrated terminal running the agent (absent for an extension chat session). */
  terminal?: CompanionWindow['terminals'][number];
}

/** The companion window (and terminal) that holds this agent process, by its ancestor pids. */
export function companionFor(pid: number, table: Table = processTable(), windows = companionWindows()): CompanionHit | null {
  const chain = ancestors(pid, table);
  for (const w of windows) {
    const t = w.terminals.find((x) => x.pid !== null && chain.includes(x.pid));
    if (t) return { window: w, terminal: t };
  }
  const w = windows.find((x) => chain.slice(1).includes(x.extHostPid)); // an extension chat
  return w ? { window: w } : null;
}

// A one-shot client run as a child, so callers stay synchronous (route.ts is).
const CLIENT = `const s=require('net').createConnection(process.argv[1]);let b='';s.setEncoding('utf8');
s.on('connect',()=>s.write(process.argv[2]+'\\n'));
s.on('data',d=>{b+=d;const i=b.indexOf('\\n');if(i>=0){process.stdout.write(b.slice(0,i));process.exit(0)}});
s.on('error',e=>{process.stderr.write(String(e.code||e.message));process.exit(2)});
s.on('end',()=>process.exit(3));`;

export class CompanionError extends Error {}

/** One request to a companion socket ({op:'info'|'focus'|'send'|'claudeOpen', …}); throws CompanionError. */
export function companionCall<T = unknown>(socket: string, req: Record<string, unknown>, timeoutMs = 5000): T {
  const r = spawnSync(process.execPath, ['-e', CLIENT, socket, JSON.stringify(req)], {
    encoding: 'utf8',
    timeout: timeoutMs,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  });
  if (r.error || r.status !== 0) {
    const why = (r.stderr ?? '').trim() || (r.error ? r.error.message : `exit ${r.status}`);
    throw new CompanionError(`the AgentDeck companion in that window did not answer (${why}) — reload the window`);
  }
  let reply: { result?: T; error?: string };
  try {
    reply = JSON.parse(r.stdout) as typeof reply;
  } catch {
    throw new CompanionError('the AgentDeck companion sent a reply that is not JSON');
  }
  if (reply.error) throw new CompanionError(reply.error);
  return reply.result as T;
}

/** Wait without an event loop (short pauses between synchronous steps). */
const pause = (ms: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** What to give `open -a` to raise this companion window: its .code-workspace or its one folder. */
function openTarget(w: CompanionWindow, cwd: string | null): string | null {
  if (w.workspaceFile) return w.workspaceFile;
  if (w.folders.length !== 1) return null; // empty or untitled multi-root: reopening would add a window
  return (cwd && windowFolderFor(cwd, w.folders)) ?? w.folders[0]!;
}

type EditorSession = Pick<Session, 'pid' | 'tty' | 'cwd' | 'sessionId' | 'cli'> & { host: Editor };

/**
 * Bring an editor session forward: raise its window (by its exact folder / workspace file;
 * only the app when that is unknown), then — with the companion — show its integrated
 * terminal, or reveal its Claude Code chat tab. Without the companion, a chat tab is revealed
 * with the extension's own vscode:// URI, but only right after its window was raised (the URI
 * goes to the last active window). Returns what was done, for messages.
 */
export function focusEditor(s: EditorSession): string {
  const table = processTable();
  const hit = companionFor(s.pid, table);
  const target = hit ? openTarget(hit.window, s.cwd) : windowFolderOf(s);
  execFileSync('/usr/bin/open', target ? ['-a', EDITOR_APP[s.host], target] : ['-a', EDITOR_APP[s.host]]);
  const done = [target ? 'window' : 'app'];
  try {
    if (hit?.terminal) {
      companionCall(hit.window.socket, { op: 'focus', pid: s.pid });
      done.push('terminal');
    } else if (!s.tty && s.sessionId) {
      if (hit) {
        companionCall(hit.window.socket, { op: 'claudeOpen', sessionId: s.sessionId });
        done.push('chat');
      } else if (target) {
        pause(300); // let the raised window become the last active one
        execFileSync('/usr/bin/open', [claudeSessionUri(s.host, s.sessionId)]);
        done.push('chat (uri)');
      }
    }
  } catch {
    /* the window is up; the terminal / tab could not be shown */
  }
  return done.join(' + ');
}

/**
 * Type into the integrated terminal that runs this agent, through its window's companion:
 * `text` (if any), then Enter when `enter`. Raw bytes (Escape, Ctrl-C) go as text with no
 * Enter. Throws CompanionError with what to do when it can't.
 */
export function companionSend(s: EditorSession, text: string, enter: boolean): void {
  const app = EDITOR_APP[s.host];
  if (!s.tty) throw new CompanionError(`a Claude Code chat in ${app} takes commands in the editor — the deck can only bring it forward`);
  const windows = companionWindows();
  const hit = companionFor(s.pid, processTable(), windows);
  if (!hit?.terminal) {
    throw new CompanionError(
      windows.some((w) => editorOfApp(w.appName) === s.host)
        ? `no ${app} window's companion lists the terminal running ${s.cli} — reload that window (Developer: Reload Window)`
        : `${app} needs the AgentDeck companion extension to receive keys — run ./install.sh again (it installs it), then reload the window`,
    );
  }
  companionCall(hit.window.socket, { op: 'send', pid: s.pid, text, enter });
}

/**
 * The agent in front when an editor is the frontmost app: in the focused window, the agent
 * running in the active integrated terminal; else that window's only Claude Code chat.
 * `candidates` are the pids on the deck.
 */
export function editorFrontPid(app: string | null, candidates: readonly { pid: number; host: string; tty: string }[]): number | null {
  const editor = app ? editorOfApp(app) : null;
  if (!editor) return null;
  const mine = candidates.filter((c) => c.host === editor);
  if (mine.length === 0) return null;
  const w = companionWindows()
    .filter((x) => x.focused && editorOfApp(x.appName) === editor)
    .sort((a, b) => b.at - a.at)[0];
  if (!w) return null;
  const table = processTable();
  const active = w.terminals.find((t) => t.active)?.pid;
  if (active) {
    const hit = mine.find((c) => c.tty && ancestors(c.pid, table).includes(active));
    if (hit) return hit.pid;
  }
  const chats = mine.filter((c) => !c.tty && table.get(c.pid)?.ppid === w.extHostPid);
  return chats.length === 1 ? chats[0]!.pid : null;
}

// ── Installation (doctor) ──────────────────────────────────────────────────────

export const COMPANION_ID = 'agentdeck.agentdeck-companion';

/** The editor's per-user extensions folder. */
export const extensionsDir = (editor: Editor): string => join(homedir(), editor === 'cursor' ? '.cursor' : '.vscode', 'extensions');

/** Whether the editor app is installed in /Applications or ~/Applications. */
export const editorInstalled = (editor: Editor): boolean =>
  [join('/Applications', `${EDITOR_APP[editor]}.app`), join(homedir(), 'Applications', `${EDITOR_APP[editor]}.app`)].some((p) => existsSync(p));

/** The companion version installed for this editor (read-only look at its extensions folder), or null. */
export function companionInstalled(editor: Editor, dir = extensionsDir(editor)): string | null {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return null;
  }
  let obsolete: Record<string, unknown> = {};
  try {
    obsolete = JSON.parse(readFileSync(join(dir, '.obsolete'), 'utf8')) as Record<string, unknown>;
  } catch {
    /* none */
  }
  const versions = names
    .filter((n) => n.startsWith(`${COMPANION_ID}-`) && !obsolete[n])
    .map((n) => n.slice(COMPANION_ID.length + 1))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return versions.at(-1) ?? null;
}
