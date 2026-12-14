// Deliver focus, text and keys to a discovered session, by host:
//   tmux      send-keys to the pane — no focus change, no permissions
//   iterm     `write text` to the session with that tty — no focus change
//   terminal  text and bare Enter: `do script … in` the tab with that tty, no permission;
//             other keys: focus that exact tab, verify it is frontmost, then System Events
//             keystrokes (needs Accessibility for the Stream Deck app)
//   ghostty   1.4+: AppleScript finds the terminal whose `tty` is the session's, then
//             `input text` / `send key` to that terminal object — no focus change. 1.3 has
//             AppleScript but no `tty`: focus by working directory, never keys.
//             (UNTESTED against a live Ghostty: written from Ghostty.sdef and its sources.)
//   wezterm   `wezterm cli list` maps the tty to a pane id; `send-text --pane-id` to it.
//             (UNTESTED against a live WezTerm: written from its docs and sources.)
//   vscode / cursor
//             focus: `open -a` the window's exact folder (or .code-workspace), then the
//             AgentDeck companion extension shows the integrated terminal running the agent
//             (or reveals a Claude Code chat tab). Text and keys: the companion's
//             terminal.sendText into the terminal whose shell is the agent's ancestor; no
//             companion → refused. Claude Code chat sessions (no tty) take no keys from outside.
//   kitty / warp / alacritty
//             focus only: no by-tty scripting without extra setup (kitty needs
//             allow_remote_control + listen_on; Warp and Alacritty have none), so a keystroke
//             could land in the wrong tab. Run the agent inside tmux to get keys.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import type { Session } from './sessions';
import { tmuxBin } from './tmux';
import { companionSend, focusEditor } from './vscode';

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

// ── Ghostty ────────────────────────────────────────────────────────────────────
// UNTESTED against a live Ghostty: written from macos/Ghostty.sdef and
// macos/Sources/Features/AppleScript/*.swift in ghostty-org/ghostty (tags v1.3.0, v1.4.0).
//   1.3.0  AppleScript: application → windows → tabs → terminals; terminal has `id`, `name`,
//          `working directory`; commands `focus`, `input text … to`, `send key … to`.
//   1.4.0  terminal gains `tty` ("/dev/ttys016") and `pid` (the foreground process), PR #11922.
// `input text` is a paste (bracketed when the app asked for it), so Enter goes as `send key`.
// `macos-applescript = false` in Ghostty's config hides every terminal and refuses commands.

/** tmux key name → Ghostty `send key` arguments (Ghostty.Input.Key raw values, W3C codes). */
const GHOSTTY_KEYS: Record<string, [string, string?]> = {
  Enter: ['enter'], Escape: ['escape'], Tab: ['tab'], BTab: ['tab', 'shift'], BSpace: ['backspace'],
  Space: ['space'], Up: ['arrowUp'], Down: ['arrowDown'], Left: ['arrowLeft'], Right: ['arrowRight'],
  Home: ['home'], End: ['end'], PageUp: ['pageUp'], PageDown: ['pageDown'],
};

/** A letter or digit as a Ghostty physical key name (`a`…`z`, `digit0`…`digit9`). */
const ghosttyCode = (c: string): string | null =>
  /^[a-z]$/.test(c) ? c : /^[0-9]$/.test(c) ? `digit${c}` : null;

/**
 * AppleScript lines (inside `tell application "Ghostty"`, aimed at `target`) for tmux-style
 * key names. Letters and digits go as key presses — Ghostty translates them through the
 * current keyboard layout, as a real key press would be; other printable characters go as
 * `input text`. Meta chords are refused: whether Option is Alt depends on the user's
 * `macos-option-as-alt`, and an Escape prefix would read as a bare Esc (interrupt).
 */
export function ghosttyKeyLines(keys: readonly string[]): string[] {
  return keys.flatMap((k): string[] => {
    const named = GHOSTTY_KEYS[k];
    if (named) return [`send key ${asString(named[0])}${named[1] ? ` modifiers ${asString(named[1])}` : ''} to target`];
    const chord = /^([CM])-(.)$/.exec(k);
    if (chord) {
      const code = ghosttyCode(chord[2]!.toLowerCase());
      if (chord[1] === 'M' || !code) throw new RouteError(`${k} can't be sent to Ghostty safely — run the agent inside tmux for that key`);
      return [`send key ${asString(code)} modifiers "control" to target`];
    }
    if ([...k].length !== 1) throw new RouteError(`unknown key ${JSON.stringify(k)}`);
    const code = ghosttyCode(k.toLowerCase());
    if (code) return [`send key ${asString(code)}${k !== k.toLowerCase() ? ' modifiers "shift"' : ''} to target`];
    return [`input text ${asString(k)} to target`];
  });
}

/**
 * One AppleScript that finds the Ghostty terminal whose tty is `item 1 of argv`, then runs
 * `actions` on it (as `target`). With no actions it focuses that terminal, falling back to
 * the one terminal whose working directory is `item 2 of argv`, then to the app.
 * Errors start with "agentdeck:" so the caller can tell why it refused.
 */
export function ghosttyScript(actions: readonly string[] | null): string {
  const act = actions
    ? `if n is 0 then error "agentdeck:none"
    if not hasTty then error "agentdeck:notty"
    if target is missing value then error "agentdeck:notfound"
    ${actions.join('\n    ')}
    return "ok"`
    : `if target is missing value and d is not "" then
      set hits to 0
      repeat with i in ids
        try
          set term to terminal id (contents of i)
          if working directory of term is d then
            set hits to hits + 1
            set hit to term
          end if
        end try
      end repeat
      if hits is 1 then
        set target to hit
        set how to "cwd"
      end if
    end if
    if target is missing value then
      activate
      return "app"
    end if
    focus target
    activate
    return how`;
  return `
on run argv
  set t to item 1 of argv
  set d to item 2 of argv
  tell application "Ghostty"
    set ids to id of every terminal
    set n to count of ids
    set target to missing value
    set how to "tty"
    set hasTty to true
    -- Every tty in one Apple Event (one per terminal made switching slow with many tabs).
    set ttys to {}
    if n > 0 then
      try
        set ttys to tty of every terminal
      on error
        -- Ghostty before 1.4 has no tty property.
        set hasTty to false
      end try
    end if
    if hasTty and (count of ttys) is n then
      repeat with k from 1 to n
        if item k of ttys is t then
          try
            set target to terminal id (item k of ids)
          end try
          exit repeat
        end if
      end repeat
    end if
    ${act}
  end tell
end run`;
}

/** Ghostty's version from its bundle (Info.plist), when it is in a usual place. */
export function ghosttyVersion(): string | null {
  for (const app of ['/Applications/Ghostty.app', `${homedir()}/Applications/Ghostty.app`]) {
    const plist = `${app}/Contents/Info.plist`;
    if (!existsSync(plist)) continue;
    const r = spawnSync('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', plist], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  }
  return null;
}

/** Run a Ghostty script for a session, turning its refusals into clear RouteErrors. */
function ghostty(s: Session, actions: readonly string[] | null): string {
  try {
    return osa(ghosttyScript(actions), s.tty, s.cwd ?? '');
  } catch (e) {
    const msg = String((e as { stderr?: unknown }).stderr ?? (e as Error).message);
    const v = ghosttyVersion();
    if (msg.includes('agentdeck:notty'))
      throw new RouteError(
        `Ghostty ${v ?? '(version unknown)'} can't tell its terminals apart by tty — that needs Ghostty 1.4 or later; until then run the agent inside tmux for keys`,
      );
    if (msg.includes('agentdeck:none'))
      throw new RouteError('Ghostty lists no terminals — is `macos-applescript = false` in its config? Keys need it on (the default)');
    if (msg.includes('agentdeck:notfound')) throw new RouteError(`no Ghostty terminal has ${s.cli}'s tty ${s.tty} — not sending anything`);
    if (/-1743|not allowed|Not authorized/i.test(msg))
      throw new RouteError('macOS refused to let AgentDeck control Ghostty — allow it in System Settings › Privacy & Security › Automation');
    throw new RouteError(`Ghostty: ${msg.trim().split('\n').at(-1)}`);
  }
}

// ── WezTerm ────────────────────────────────────────────────────────────────────
// UNTESTED against a live WezTerm: written from https://wezterm.org/cli/cli/ and
// wezterm/src/cli/{list,list_clients,send_text,activate_pane}.rs. `wezterm cli` talks to
// the running GUI over its default socket — no config. `list --format json` gives each
// pane's `pane_id` and `tty_name` (/dev/ttys…, local panes only).
function weztermBin(): string | null {
  const bins = [
    '/Applications/WezTerm.app/Contents/MacOS/wezterm',
    `${homedir()}/Applications/WezTerm.app/Contents/MacOS/wezterm`,
    '/opt/homebrew/bin/wezterm',
    '/usr/local/bin/wezterm',
  ];
  return bins.find((b) => existsSync(b)) ?? null;
}

function wezterm(args: string[], input?: string): string {
  const bin = weztermBin();
  if (!bin) throw new RouteError("can't find the wezterm command (looked in WezTerm.app and Homebrew)");
  // --no-auto-start: never spawn a mux server; talk only to the GUI that is running.
  return execFileSync(bin, ['cli', '--no-auto-start', ...args], { encoding: 'utf8', timeout: 5000, ...(input !== undefined ? { input } : {}) });
}

/** The one pane in `wezterm cli list --format json` output whose tty is `tty`, else null. */
export function weztermPaneOf(listJson: string, tty: string): number | null {
  let panes: { pane_id?: unknown; tty_name?: unknown }[];
  try {
    panes = JSON.parse(listJson) as typeof panes;
  } catch {
    return null;
  }
  if (!Array.isArray(panes)) return null;
  const hits = panes.filter((p) => p.tty_name === tty && typeof p.pane_id === 'number');
  return hits.length === 1 ? (hits[0]!.pane_id as number) : null;
}

function weztermPane(s: Session): number {
  const pane = weztermPaneOf(wezterm(['list', '--format', 'json']), s.tty);
  if (pane === null) throw new RouteError(`no WezTerm pane has ${s.cli}'s tty ${s.tty} — not sending anything`);
  return pane;
}

// ── Routing ────────────────────────────────────────────────────────────────────
const APP_NAME: Partial<Record<Session['host'], string>> = {
  ghostty: 'Ghostty',
  wezterm: 'WezTerm',
  kitty: 'kitty',
  warp: 'Warp',
  alacritty: 'Alacritty',
  vscode: 'Visual Studio Code',
  cursor: 'Cursor',
  desktop: 'Claude',
};

/** Bring the session's tab forward; false when it isn't shown anywhere (a detached tmux session). */
export function focus(s: Session): boolean {
  switch (s.host) {
    case 'terminal':
      osa(TERMINAL_FOCUS, s.tty);
      return true;
    case 'iterm':
      osa(ITERM_FOCUS, s.tty);
      return true;
    case 'ghostty':
      // The terminal with this tty (1.4+), else the one in this directory (1.3), else the app.
      ghostty(s, null);
      return true;
    case 'wezterm': {
      try {
        wezterm(['activate-pane', '--pane-id', String(weztermPane(s))]);
      } catch {
        /* can't find the pane: still bring WezTerm forward */
      }
      execFileSync('/usr/bin/open', ['-a', 'WezTerm']);
      return true;
    }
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
    case 'vscode':
    case 'cursor':
      // Never `open` the cwd: a folder no window has open would open a new window.
      focusEditor({ ...s, host: s.host });
      return true;
    default: {
      const app = APP_NAME[s.host];
      if (!app) throw new RouteError(`can't focus a ${s.host} session`);
      execFileSync('/usr/bin/open', ['-a', app]);
      return true;
    }
  }
}

function noKeys(s: Session): never {
  if (s.host === 'desktop') throw new RouteError('a Claude app session takes commands in the app — the deck can only bring it forward');
  const why: Partial<Record<Session['host'], string>> = {
    kitty: ' (kitty can only be scripted with allow_remote_control and listen_on set)',
    warp: ' (Warp has no scripting interface)',
    alacritty: ' (Alacritty has no way to send text to a window)',
  };
  throw new RouteError(
    `${s.cli} in ${APP_NAME[s.host] ?? s.host} can't receive keys safely${why[s.host] ?? ''} — run it inside tmux (or Terminal, iTerm, Ghostty 1.4+, WezTerm)`,
  );
}

/** Through the VS Code / Cursor companion; its refusals become RouteErrors. */
function editor(s: Session & { host: 'vscode' | 'cursor' }, text: string, enter: boolean): void {
  try {
    companionSend(s, text, enter);
  } catch (e) {
    throw new RouteError((e as Error).message);
  }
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
    case 'ghostty':
      // A paste, then a real Enter key a moment later so it isn't taken as part of the paste.
      ghostty(s, [`input text ${asString(text)} to target`, ...(enter ? ['delay 0.05', 'send key "enter" to target'] : [])]);
      return;
    case 'wezterm': {
      const pane = String(weztermPane(s));
      wezterm(['send-text', '--pane-id', pane, '--no-paste'], text);
      if (enter) wezterm(['send-text', '--pane-id', pane, '--no-paste'], '\r');
      return;
    }
    case 'vscode':
    case 'cursor':
      editor({ ...s, host: s.host }, text, enter);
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
    case 'ghostty':
      ghostty(s, ghosttyKeyLines(keys)); // throws before running anything on an unsafe key
      return;
    case 'wezterm':
      wezterm(['send-text', '--pane-id', String(weztermPane(s)), '--no-paste'], keys.map(keyBytes).join(''));
      return;
    case 'vscode':
    case 'cursor':
      // Raw bytes, as the terminal would send them (Enter is \r, Escape \x1b, C-c \x03).
      editor({ ...s, host: s.host }, keys.map(keyBytes).join(''), false);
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
  if (app === 'WezTerm') return weztermFrontTty();
  const script =
    app === 'Terminal'
      ? 'tell application "Terminal" to tty of selected tab of front window'
      : app === 'iTerm2' || app === 'iTerm'
        ? 'tell application "iTerm" to tty of current session of current window'
        : app === 'Ghostty'
          ? // 1.4+ (UNTESTED live); 1.3 has no tty property, so this fails and we return null.
            'tell application "Ghostty" to tty of focused terminal of selected tab of front window'
          : null;
  if (!script) return null;
  const r = spawnSync('/usr/bin/osascript', ['-e', script], { encoding: 'utf8', timeout: 3000 });
  const tty = r.stdout?.trim();
  return r.status === 0 && tty?.startsWith('/dev/') ? tty : null;
}

/** WezTerm's focused pane's tty: the most recently active client's focused pane (UNTESTED live). */
function weztermFrontTty(): string | null {
  try {
    const clients = JSON.parse(wezterm(['list-clients', '--format', 'json'])) as { focused_pane_id?: number; idle_time?: { secs?: number; nanos?: number } }[];
    const idle = (c: (typeof clients)[number]) => (c.idle_time?.secs ?? 0) + (c.idle_time?.nanos ?? 0) / 1e9;
    const pane = clients.filter((c) => typeof c.focused_pane_id === 'number').sort((a, b) => idle(a) - idle(b))[0]?.focused_pane_id;
    if (pane === undefined) return null;
    const panes = JSON.parse(wezterm(['list', '--format', 'json'])) as { pane_id?: number; tty_name?: string | null }[];
    const tty = panes.find((p) => p.pane_id === pane)?.tty_name;
    return tty?.startsWith('/dev/') ? tty : null;
  } catch {
    return null;
  }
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
