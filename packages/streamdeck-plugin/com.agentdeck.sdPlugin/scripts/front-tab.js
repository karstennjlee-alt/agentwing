// Prints the tty of the terminal tab in front (or an empty line when no terminal is in
// front) each time it changes. Run by the AgentDeck plugin with `osascript -l JavaScript`;
// one long-lived process asking a few times a second is cheap, unlike one osascript per check.
ObjC.import('Foundation');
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

function run() {
  let last = null;
  for (;;) {
    let tty = '';
    try {
      const t = Application('Terminal');
      if (t.running() && t.frontmost()) tty = t.windows[0].selectedTab.tty();
    } catch (e) {}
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
    delay(0.15);
  }
}
