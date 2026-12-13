// AgentDeck Companion. One instance runs in each VS Code / Cursor window's extension host.
// It publishes <dir>/<extHostPid>.json (the window's folders, whether it has focus, and its
// integrated terminals with their shell pids) and answers newline-delimited JSON on
// <dir>/<extHostPid>.sock, one reply line per request:
//   {"op":"info"}                                   the same snapshot as the .json file
//   {"op":"focus","pid":N}                          show the terminal that runs process N
//   {"op":"send","pid":N,"text":"…","enter":true}   type into that terminal (Enter after)
//   {"op":"claudeOpen","sessionId":"<uuid>"}        reveal a Claude Code chat session here
// <dir> is ~/.agentdeck/vscode ($AGENTDECK_VSCODE_DIR, else $AGENTDECK_HOME/vscode).
//
// Safety: the directory is 0700 and the socket and file 0600 (this user only). `focus` and
// `send` act only on a terminal whose shell process is an ancestor of process N — the
// companion walks the process tree itself (ps), it never takes the caller's word for it.
// Text is capped; there is no eval and no way to run a command other than `ps`.
'use strict';
const vscode = require('vscode');
const net = require('net');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const MAX_TEXT = 4096;
const MAX_REQUEST = 16 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function companionDir() {
  if (process.env.AGENTDECK_VSCODE_DIR) return process.env.AGENTDECK_VSCODE_DIR;
  return path.join(process.env.AGENTDECK_HOME || path.join(os.homedir(), '.agentdeck'), 'vscode');
}

/** A private directory of ours: created 0700, refused if it is a link or someone else's. */
function privateDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = fs.lstatSync(dir);
  if (!st.isDirectory() || (typeof process.getuid === 'function' && st.uid !== process.getuid())) {
    throw new Error(`${dir} is not a directory of this user`);
  }
  if ((st.mode & 0o077) !== 0) fs.chmodSync(dir, 0o700);
}

/** pid → parent pid for every process (one `ps`). */
function parents() {
  return new Promise((resolve, reject) => {
    execFile('/bin/ps', ['-axo', 'pid=,ppid='], { maxBuffer: 16 << 20, timeout: 3000 }, (err, out) => {
      if (err) return reject(err);
      const m = new Map();
      for (const line of out.split('\n')) {
        const x = /^\s*(\d+)\s+(\d+)/.exec(line);
        if (x) m.set(Number(x[1]), Number(x[2]));
      }
      resolve(m);
    });
  });
}

/** Process `pid` and its ancestors, from the live process table. */
async function chainOf(pid) {
  const table = await parents();
  if (!table.has(pid)) throw new Error(`no process ${pid}`);
  const chain = [];
  for (let p = pid, hops = 0; p > 1 && hops < 64; p = table.get(p) || 0, hops++) chain.push(p);
  return chain;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function activate(ctx) {
  const dir = companionDir();
  try {
    privateDir(dir);
  } catch (e) {
    console.error(`AgentDeck companion: ${e.message}`);
    return;
  }
  const base = path.join(dir, String(process.pid));
  const sock = `${base}.sock`;
  const info = `${base}.json`;
  try { fs.unlinkSync(sock); } catch {}

  const terminals = () =>
    Promise.all(
      vscode.window.terminals.map(async (t, index) => ({
        index,
        name: t.name,
        pid: (await t.processId) ?? null,
        active: vscode.window.activeTerminal === t,
      })),
    );

  const snapshot = async () => ({
    extHostPid: process.pid,
    appName: vscode.env.appName,
    uriScheme: vscode.env.uriScheme,
    folders: (vscode.workspace.workspaceFolders || []).filter((f) => f.uri.scheme === 'file').map((f) => f.uri.fsPath),
    workspaceFile: vscode.workspace.workspaceFile && vscode.workspace.workspaceFile.scheme === 'file' ? vscode.workspace.workspaceFile.fsPath : null,
    focused: vscode.window.state.focused,
    socket: sock,
    terminals: await terminals(),
    at: Date.now(),
  });

  let writing = Promise.resolve();
  let closed = false;
  let last = '';
  const publish = () => {
    writing = writing
      .then(async () => {
        if (closed) return;
        const snap = await snapshot();
        const key = JSON.stringify({ ...snap, at: 0 });
        if (key === last && fs.existsSync(info)) return; // `at` = when something last changed
        const tmp = `${info}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(snap), { mode: 0o600 });
        fs.renameSync(tmp, info);
        last = key;
      })
      .catch(() => {});
  };

  /** The terminal whose shell runs `pid` (its shell is the process or one of its ancestors). */
  const terminalFor = async (pid) => {
    if (!Number.isInteger(pid) || pid <= 1) throw new Error('bad pid');
    const chain = await chainOf(pid);
    for (const t of vscode.window.terminals) {
      const shell = await t.processId;
      if (shell && chain.includes(shell)) return t;
    }
    throw new Error('no terminal in this window runs that process');
  };

  const handle = async (req) => {
    switch (req && req.op) {
      case 'info':
        return snapshot();
      case 'focus': {
        const t = await terminalFor(req.pid);
        t.show(false);
        return { ok: true, name: t.name };
      }
      case 'send': {
        if (typeof req.text !== 'string' || req.text.length > MAX_TEXT) throw new Error('bad text');
        const t = await terminalFor(req.pid);
        if (req.text) t.sendText(req.text, false);
        // Enter as its own write a moment later, so a TUI doesn't take it as part of a paste.
        if (req.enter === true) {
          if (req.text) await sleep(40);
          t.sendText('\r', false);
        }
        return { ok: true, name: t.name };
      }
      case 'claudeOpen': {
        if (typeof req.sessionId !== 'string' || !UUID.test(req.sessionId)) throw new Error('bad session id');
        const cmds = await vscode.commands.getCommands(true);
        if (!cmds.includes('claude-vscode.primaryEditor.open')) throw new Error('the Claude Code extension is not active in this window');
        // What the extension's own vscode://anthropic.claude-code/open?session=<id> runs: shows
        // the session's tab (opening it if this window doesn't show it yet). Never sends a prompt.
        await vscode.commands.executeCommand('claude-vscode.primaryEditor.open', req.sessionId);
        return { ok: true };
      }
      default:
        throw new Error('unknown op');
    }
  };

  const server = net.createServer((c) => {
    let buf = '';
    c.setEncoding('utf8');
    c.setTimeout(10000, () => c.destroy());
    c.on('data', (d) => {
      buf += d;
      if (buf.length > MAX_REQUEST) return c.destroy();
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        let req;
        try {
          req = JSON.parse(line);
        } catch {
          c.write(JSON.stringify({ error: 'bad json' }) + '\n');
          continue;
        }
        handle(req).then(
          (r) => c.write(JSON.stringify({ result: r }) + '\n'),
          (e) => c.write(JSON.stringify({ error: String((e && e.message) || e) }) + '\n'),
        );
      }
    });
    c.on('error', () => {});
  });
  server.on('error', (e) => console.error(`AgentDeck companion: ${e.message}`));
  // The directory is already 0700; the socket is also made 0600 once it exists.
  server.listen(sock, () => {
    try { fs.chmodSync(sock, 0o600); } catch {}
    publish();
  });

  const poll = setInterval(publish, 5000); // a shell pid resolves after onDidOpenTerminal
  ctx.subscriptions.push(
    vscode.window.onDidOpenTerminal(publish),
    vscode.window.onDidCloseTerminal(publish),
    vscode.window.onDidChangeActiveTerminal(publish),
    vscode.window.onDidChangeWindowState(publish),
    vscode.workspace.onDidChangeWorkspaceFolders(publish),
    {
      dispose: () => {
        closed = true;
        clearInterval(poll);
        server.close();
        for (const f of [sock, info]) {
          try { fs.unlinkSync(f); } catch {}
        }
      },
    },
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
