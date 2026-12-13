// Focus the terminal tab that shows an agent's tmux session, or open one. Tabs are
// found by the title AgentDeck gives them (the session name).
import { execFileSync } from 'node:child_process';

const TERMINAL_APP = `
on run argv
  set t to item 1 of argv
  set cmd to item 2 of argv
  tell application "Terminal"
    repeat with w in windows
      repeat with tb in tabs of w
        if custom title of tb is t then
          set selected of tb to true
          set index of w to 1
          activate
          return "focused"
        end if
      end repeat
    end repeat
    set tb to do script cmd
    set custom title of tb to t
    activate
    return "opened"
  end tell
end run`;

const ITERM = `
on run argv
  set t to item 1 of argv
  set cmd to item 2 of argv
  tell application "iTerm"
    repeat with w in windows
      repeat with tb in tabs of w
        repeat with s in sessions of tb
          if name of s starts with t then
            select w
            select tb
            activate
            return "focused"
          end if
        end repeat
      end repeat
    end repeat
    set w to (create window with default profile command "/bin/zsh -lc " & quoted form of cmd)
    set name of current session of w to t
    activate
    return "opened"
  end tell
end run`;

export type TerminalKind = 'terminal' | 'iterm' | 'ghostty';

/** Returns 'focused' or 'opened'. `command` attaches to (or creates) the tmux session. */
export function focusOrOpen(kind: TerminalKind, title: string, command: string, sessionExists: boolean): string {
  if (kind === 'ghostty') {
    // Ghostty has no tab scripting: bring it forward, or open a window for a new session.
    if (sessionExists) {
      execFileSync('/usr/bin/open', ['-a', 'Ghostty']);
      return 'focused';
    }
    execFileSync('/usr/bin/open', ['-na', 'Ghostty', '--args', '-e', '/bin/zsh', '-lc', command]);
    return 'opened';
  }
  const script = kind === 'iterm' ? ITERM : TERMINAL_APP;
  return execFileSync('/usr/bin/osascript', ['-e', script, title, command], { encoding: 'utf8' }).trim();
}
