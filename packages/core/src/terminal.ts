// Open a new terminal window/tab running a command line. Existing sessions are focused
// through route.ts (by tty), so this only ever creates.
import { execFileSync } from 'node:child_process';

export type TerminalKind = 'terminal' | 'iterm' | 'ghostty';

const TERMINAL_NEW = `
on run argv
  tell application "Terminal"
    set tb to do script (item 2 of argv)
    set custom title of tb to (item 1 of argv)
    activate
  end tell
end run`;

const GHOSTTY_NEW = `
on run argv
  tell application "Ghostty"
    set cfg to new surface configuration
    set initial input of cfg to (item 2 of argv) & linefeed
    if (count of windows) > 0 then
      set t to new tab in front window with configuration cfg
    else
      set w to new window with configuration cfg
      set t to selected tab of w
    end if
    set name override of t to (item 1 of argv)
    activate
  end tell
end run`;

const ITERM_NEW = `
on run argv
  tell application "iTerm"
    set w to (create window with default profile command "/bin/zsh -lc " & quoted form of ((item 2 of argv) & "; exec /bin/zsh -l"))
    set name of current session of w to (item 1 of argv)
    activate
  end tell
end run`;

export function openNew(kind: TerminalKind, title: string, command: string): void {
  if (kind === 'ghostty') {
    // Ghostty 1.4+: a new tab in the front window (or a window if none), typing the command
    // into the user's own shell so it stays open afterwards. Older Ghostty has no such
    // scripting: fall back to a fresh window of its own.
    try {
      execFileSync('/usr/bin/osascript', ['-e', GHOSTTY_NEW, title, command], { timeout: 10_000, stdio: ['ignore', 'ignore', 'pipe'] });
    } catch {
      execFileSync('/usr/bin/open', ['-na', 'Ghostty', '--args', '-e', '/bin/zsh', '-lc', `${command}; exec /bin/zsh -l`]);
    }
    return;
  }
  execFileSync('/usr/bin/osascript', ['-e', kind === 'iterm' ? ITERM_NEW : TERMINAL_NEW, title, command], { timeout: 10_000 });
}
