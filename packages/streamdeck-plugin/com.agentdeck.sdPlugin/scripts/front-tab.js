// Prints the tty of the terminal tab in front (or an empty line when no terminal is in
// front) each time it changes. Run by the AgentDeck plugin with `osascript -l JavaScript`;
// one long-lived process asking a few times a second is cheap, unlike one osascript per check.
ObjC.import('Foundation');
// Written straight to stdout, unbuffered (console.log would wait for exit).
const out = $.NSFileHandle.fileHandleWithStandardOutput;
const say = (s) => out.writeData($(`${s}\n`).dataUsingEncoding($.NSUTF8StringEncoding));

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
    if (tty !== last) {
      last = tty;
      say(tty);
    }
    delay(0.15);
  }
}
