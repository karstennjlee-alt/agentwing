// Prints the tty of the terminal tab in front (or an empty line when no terminal is in
// front) each time it changes. Run by the AgentWing plugin with `osascript -l JavaScript`;
// one long-lived process asking a few times a second is cheap, unlike one osascript per check.
// With VS Code or Cursor in front it prints `editor:<window>:<terminal>` instead, read from
// the AgentWing companion's files in the directory given as the first argument (no
// Automation permission needed), whenever the focused window or its active terminal changes.
ObjC.import('Foundation');
ObjC.import('AppKit');
// Written straight to stdout, unbuffered (console.log would wait for exit).
const out = $.NSFileHandle.fileHandleWithStandardOutput;
const say = (s) => out.writeData($(`${s}\n`).dataUsingEncoding($.NSUTF8StringEncoding));

// Ghostty 1.4+ exposes each terminal's tty (1.3 has no tty: this then finds nothing and the
// deck simply doesn't follow Ghostty tabs). UNTESTED against a live Ghostty. Looked up once a
// minute at most, so a Mac without Ghostty doesn't pay a failed lookup every tick.
let ghostty = null;
let ghosttyTried = 0;
function ghosttyApp() {
  if (!ghostty && Date.now() - ghosttyTried > 60000) {
    ghosttyTried = Date.now();
    try {
      ghostty = Application('Ghostty');
    } catch (e) {}
  }
  return ghostty;
}

const EDITORS = ['com.microsoft.VSCode', 'com.microsoft.VSCodeInsiders', 'com.todesktop.230313mzl4w4u92'];

/** `editor:<extHostPid>:<active terminal pid>` of the focused companion window, or 'editor:'. */
function editorFront(dir) {
  let sig = '';
  try {
    const fm = $.NSFileManager.defaultManager;
    const names = ObjC.deepUnwrap(fm.contentsOfDirectoryAtPathError(dir, null)) || [];
    let best = 0;
    for (const n of names) {
      if (!/^\d+\.json$/.test(n)) continue;
      const text = ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError(`${dir}/${n}`, $.NSUTF8StringEncoding, null));
      if (!text) continue;
      const w = JSON.parse(text);
      if (!w.focused || w.at < best) continue;
      best = w.at;
      const t = (w.terminals || []).find((x) => x.active);
      sig = `${w.extHostPid}:${t && t.pid ? t.pid : ''}`;
    }
  } catch (e) {}
  return `editor:${sig}`;
}

function run(argv) {
  const editorDir = argv && argv[0];
  let last = null;
  for (;;) {
    let tty = '';
    if (editorDir) {
      try {
        const id = ObjC.unwrap($.NSWorkspace.sharedWorkspace.frontmostApplication.bundleIdentifier);
        if (EDITORS.includes(id)) tty = editorFront(editorDir);
      } catch (e) {}
    }
    if (!tty) {
      try {
        const t = Application('Terminal');
        if (t.running() && t.frontmost()) tty = t.windows[0].selectedTab.tty();
      } catch (e) {}
    }
    if (!tty) {
      try {
        const i = Application('iTerm');
        if (i.running() && i.frontmost()) tty = i.currentWindow.currentSession.tty();
      } catch (e) {}
    }
    if (!tty) {
      try {
        const g = ghosttyApp();
        if (g && g.running() && g.frontmost()) tty = g.frontWindow.selectedTab.focusedTerminal.tty();
      } catch (e) {}
    }
    if (tty !== last) {
      last = tty;
      say(tty);
    }
    // Spin the run loop rather than sleep: NSWorkspace learns of app switches from
    // notifications delivered there, so frontmostApplication would otherwise go stale.
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.15));
  }
}
