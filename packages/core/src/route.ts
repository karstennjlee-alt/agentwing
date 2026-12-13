// Deliver focus, text and keys to a discovered session, by host:
//   tmux      send-keys to the pane — no focus change, no permissions
//   iterm     `write text` to the session with that tty — no focus change
//   terminal  text and bare Enter: `do script … in` the tab with that tty, no permission;
//             other keys: focus that exact tab, verify it is frontmost, then System Events
//             keystrokes (needs Accessibility for the Stream Deck app)
//   ghostty / vscode / cursor
//             focus only: their windows can't be matched to a tty from AppleScript, so a
//             keystroke could land in the wrong tab. Run the agent inside tmux to get keys.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import type { Session } from './sessions';
import { tmuxBin } from './tmux';

export class RouteError extends Error {}

const osa = (script: string, ...args: string[]): string =>
  execFileSync('/usr/bin/osascript', ['-e', script, ...args], { encoding: 'utf8', timeout: 10_000 }).trim();

const asString = (s: string): string => `"${s.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;

// ── Apple Terminal ─────────────────────────────────────────────────────────────
const TERMINAL_FOCUS = `
on run argv
  set t to item 1 of argv
  tell application "Terminal"
    -- one Apple Event for every tab's tty, instead of one per tab
    set ttys to tty of every tab of every window
    repeat with i from 1 to count of ttys
      set row to item i of ttys
      repeat with j from 1 to count of row
        if item j of row is t then
          set w to window i
          set selected of tab j of w to true
          set index of w to 1
          activate
          return "ok"
        end if
      end repeat
    end repeat
  end tell
  error "no Terminal tab with tty " & t
end run`;

const TERMINAL_TEXT = `
on run argv
  set t to item 1 of argv
  tell application "Terminal"
    repeat with w in windows
      repeat with tb in tabs of w
        if tty of tb is t then
          do script (item 2 of argv) in tb
          return "ok"
        end if
      end repeat
    end repeat
  end tell
  error "no Terminal tab with tty " & t
end run`;

const KEY_CODES: Record<string, number> = {
  Enter: 36, Escape: 53, Tab: 48, BSpace: 51, Space: 49, Up: 126, Down: 125, Left: 123, Right: 124,
  Home: 115, End: 119, PageUp: 116, PageDown: 121,
};

/** AppleScript System Events lines for tmux-style key names (already allowlisted by deck.yaml). */
function keystrokeLines(keys: readonly string[]): string {
  return keys
    .map((k) => {
      if (k in KEY_CODES) return `key code ${KEY_CODES[k]}`;
      if (k === 'BTab') return 'key code 48 using shift down';
      const chord = /^([CM])-(.)$/.exec(k);
      if (chord) return `keystroke ${asString(chord[2]!)} using ${chord[1] === 'C' ? 'control' : 'option'} down`;
      return `keystroke ${asString(k)}`;
    })
    .join('\n      ');
}

function terminalKeys(tty: string, keys: readonly string[]): void {
  // One script: focus the tab, prove it is the front tab of the front app, then type.
  osa(
    `on run argv
  set t to item 1 of argv
  tell application "Terminal"
    set found to false
    repeat with w in windows
      repeat with tb in tabs of w
        if tty of tb is t then
          set selected of tb to true
          set index of w to 1
          set found to true
          exit repeat
        end if
      end repeat
      if found then exit repeat
    end repeat
    if not found then error "no Terminal tab with tty " & t
    activate
  end tell
  delay 0.15
  tell application "System Events" to set frontApp to name of first application process whose frontmost is true
  if frontApp is not "Terminal" then error "Terminal did not come to the front"
  tell application "Terminal" to set frontTty to tty of selected tab of front window
  if frontTty is not t then error "the wrong Terminal tab is in front"
  tell application "System Events"
      ${keystrokeLines(keys)}
  end tell
  return "ok"
end run`,
    tty,
  );
}

// ── iTerm2 ─────────────────────────────────────────────────────────────────────
const ITERM_WRITE = `
on run argv
  set t to item 1 of argv
  tell application "iTerm"
    repeat with w in windows
      repeat with tb in tabs of w
        repeat with s in sessions of tb
          if tty of s is t then
            tell s to write text (item 2 of argv) newline ((item 3 of argv) is "1")
            return "ok"
          end if
        end repeat
      end repeat
    end repeat
  end tell
  error "no iTerm session with tty " & t
end run`;

const ITERM_FOCUS = `
on run argv
  set t to item 1 of argv
  tell application "iTerm"
    repeat with w in windows
      repeat with tb in tabs of w
        repeat with s in sessions of tb
          if tty of s is t then
            select w
            select tb
            select s
            activate
            return "ok"
          end if
        end repeat
      end repeat
    end repeat
  end tell
  error "no iTerm session with tty " & t
end run`;

const BYTES: Record<string, string> = {
  Enter: '\r', Escape: '\x1b', Tab: '\t', BTab: '\x1b[Z', BSpace: '\x7f', Space: ' ',
  Up: '\x1b[A', Down: '\x1b[B', Right: '\x1b[C', Left: '\x1b[D', Home: '\x1b[H', End: '\x1b[F',
  PageUp: '\x1b[5~', PageDown: '\x1b[6~',
};

/** The bytes a terminal would send for a tmux-style key name. */
export function keyBytes(k: string): string {
  if (k in BYTES) return BYTES[k]!;
  const chord = /^([CM])-(.)$/.exec(k);
  if (chord) return chord[1] === 'C' ? String.fromCharCode(chord[2]!.toLowerCase().charCodeAt(0) & 0x1f) : `\x1b${chord[2]}`;
  return k;
}

// ── Routing ────────────────────────────────────────────────────────────────────
const APP_NAME: Partial<Record<Session['host'], string>> = { ghostty: 'Ghostty', vscode: 'Visual Studio Code', cursor: 'Cursor', desktop: 'Claude' };

/** Bring the session's tab forward; false when it isn't shown anywhere (a detached tmux session). */
export function focus(s: Session): boolean {
  switch (s.host) {
    case 'terminal':
      osa(TERMINAL_FOCUS, s.tty);
      return true;
    case 'iterm':
      osa(ITERM_FOCUS, s.tty);
      return true;
    case 'tmux': {
      // The pane's tty is not a tab: select the pane, then bring forward the tab of a
      // terminal attached to its session (Terminal or iTerm, matched by the client's tty).
      execFileSync(tmuxBin(), ['select-window', '-t', s.pane!]);
      execFileSync(tmuxBin(), ['select-pane', '-t', s.pane!]);
      const r = spawnSync(tmuxBin(), ['list-clients', '-t', `=${s.tmuxSession}`, '-F', '#{client_tty}'], { encoding: 'utf8' });
      const scripts = [TERMINAL_FOCUS, ...(existsSync('/Applications/iTerm.app') ? [ITERM_FOCUS] : [])];
      for (const tty of (r.stdout ?? '').split('\n').filter(Boolean)) {
        for (const script of scripts) {
          try {
            osa(script, tty);
            return true;
          } catch {
            /* not this app */
          }
        }
      }
      return false;
    }
    default: {
      const app = APP_NAME[s.host];
      if (!app) throw new RouteError(`can't focus a ${s.host} session`);
      execFileSync('/usr/bin/open', s.cwd && (s.host === 'vscode' || s.host === 'cursor') ? ['-a', app, s.cwd] : ['-a', app]);
      return true;
    }
  }
}

function noKeys(s: Session): never {
  if (s.host === 'desktop') throw new RouteError('a Claude app session takes commands in the app — the deck can only bring it forward');
  throw new RouteError(`${s.cli} in ${APP_NAME[s.host] ?? s.host} can't receive keys safely — run it inside tmux, Terminal or iTerm`);
}

/** Type one line of text, then Enter unless `enter` is false. */
export function sendText(s: Session, text: string, enter = true): void {
  switch (s.host) {
    case 'tmux':
      execFileSync(tmuxBin(), ['send-keys', '-t', s.pane!, '-l', text]);
      if (enter) execFileSync(tmuxBin(), ['send-keys', '-t', s.pane!, 'Enter']);
      return;
    case 'iterm':
      osa(ITERM_WRITE, s.tty, text, enter ? '1' : '0');
      return;
    case 'terminal':
      // `do script` always ends with Return; without one, type it (needs Accessibility).
      if (enter) osa(TERMINAL_TEXT, s.tty, text);
      else terminalKeys(s.tty, [text]);
      return;
    default:
      noKeys(s);
  }
}

/** Named keys (Enter, Escape, C-c, …). */
export function sendKeys(s: Session, keys: readonly string[]): void {
  switch (s.host) {
    case 'tmux':
      execFileSync(tmuxBin(), ['send-keys', '-t', s.pane!, ...keys]);
      return;
    case 'iterm':
      osa(ITERM_WRITE, s.tty, keys.map(keyBytes).join(''), '0');
      return;
    case 'terminal':
      // A bare Return needs no permission: `do script ""` sends exactly one to the tab.
      // (Approve in Claude Code is Enter.) Other keys go through System Events.
      if (keys.every((k) => k === 'Enter')) for (const _ of keys) osa(TERMINAL_TEXT, s.tty, '');
      else terminalKeys(s.tty, keys);
      return;
    default:
      noKeys(s);
  }
}

// ── What the user is looking at ────────────────────────────────────────────────
/** The frontmost app's name (lsappinfo: no permission needed, never launches anything). */
export function frontApp(): string | null {
  const front = spawnSync('/usr/bin/lsappinfo', ['front'], { encoding: 'utf8' }).stdout?.trim();
  if (!front) return null;
  const out = spawnSync('/usr/bin/lsappinfo', ['info', '-only', 'name', front], { encoding: 'utf8' }).stdout ?? '';
  return /"LSDisplayName"="([^"]*)"/.exec(out)?.[1] ?? null;
}

/**
 * The tty of the terminal tab in front, if a terminal is the frontmost app. Only asks the
 * terminal that is already frontmost, so it never launches or wakes another app.
 */
export function frontTty(): string | null {
  const app = frontApp();
  const script =
    app === 'Terminal'
      ? 'tell application "Terminal" to tty of selected tab of front window'
      : app === 'iTerm2' || app === 'iTerm'
        ? 'tell application "iTerm" to tty of current session of current window'
        : null;
  if (!script) return null;
  const r = spawnSync('/usr/bin/osascript', ['-e', script], { encoding: 'utf8', timeout: 3000 });
  const tty = r.stdout?.trim();
  return r.status === 0 && tty?.startsWith('/dev/') ? tty : null;
}

/** tmux client tty → the tmux session it shows. */
export function tmuxClients(): Map<string, string> {
  const r = spawnSync(tmuxBin(), ['list-clients', '-F', '#{client_tty} #{session_name}'], { encoding: 'utf8' });
  const m = new Map<string, string>();
  for (const line of (r.status === 0 ? r.stdout : '').split('\n')) {
    const [tty, ...name] = line.split(' ');
    if (tty && name.length) m.set(tty, name.join(' '));
  }
  return m;
}
