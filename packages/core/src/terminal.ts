// Open a new terminal window/tab running a command line. Existing sessions are focused
// through route.ts (by tty), so this only ever creates.
import { execFileSync } from 'node:child_process';

export type TerminalKind = 'terminal' | 'iterm' | 'ghostty';

export type OpenIn = 'window' | 'tab';

// Every script takes: title, command line, "tab" or "window". A tab goes in the terminal's
// front window; with no window open (or no way to make a tab) it opens a window instead.

const TERMINAL_NEW = `
on run argv
  set cmd to item 2 of argv
  tell application "Terminal"
    set made to false
    if item 3 of argv is "tab" and (count of windows) > 0 then
      -- Terminal can't script a new tab: press Cmd-T, but only once it is really in front.
      activate
      repeat 20 times
        if frontmost then exit repeat
        delay 0.05
      end repeat
      if frontmost then
        try
          tell application "System Events" to keystroke "t" using command down
          delay 0.3
          set tb to do script cmd in selected tab of front window
          set made to true
        end try
      end if
    end if
    if not made then set tb to do script cmd
    set custom title of tb to (item 1 of argv)
    activate
  end tell
end run`;

const GHOSTTY_NEW = `
on run argv
  tell application "Ghostty"
    set cfg to new surface configuration
    -- Typed into the user's own shell, so the tab stays open when the agent exits.
    set initial input of cfg to (item 2 of argv) & linefeed
    if item 3 of argv is "tab" and (count of windows) > 0 then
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
    set cmd to "/bin/zsh -lc " & quoted form of ((item 2 of argv) & "; exec /bin/zsh -l")
    if item 3 of argv is "tab" and (count of windows) > 0 then
      tell current window to set t to (create tab with default profile command cmd)
      set s to current session of t
    else
      set w to (create window with default profile command cmd)
      set s to current session of w
    end if
    set name of s to (item 1 of argv)
    activate
  end tell
end run`;

export function openNew(kind: TerminalKind, title: string, command: string, openIn: OpenIn = 'window'): void {
  const script = kind === 'ghostty' ? GHOSTTY_NEW : kind === 'iterm' ? ITERM_NEW : TERMINAL_NEW;
  try {
    execFileSync('/usr/bin/osascript', ['-e', script, title, command, openIn], { timeout: 10_000, stdio: ['ignore', 'ignore', 'pipe'] });
  } catch (err) {
    // Ghostty before 1.4 can't be scripted: a fresh window of its own.
    if (kind !== 'ghostty') throw err;
    execFileSync('/usr/bin/open', ['-na', 'Ghostty', '--args', '-e', '/bin/zsh', '-lc', `${command}; exec /bin/zsh -l`]);
  }
}
