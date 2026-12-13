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
    execFileSync('/usr/bin/open', ['-na', 'Ghostty', '--args', '-e', '/bin/zsh', '-lc', `${command}; exec /bin/zsh -l`]);
    return;
  }
  execFileSync('/usr/bin/osascript', ['-e', kind === 'iterm' ? ITERM_NEW : TERMINAL_NEW, title, command], { timeout: 10_000 });
}
