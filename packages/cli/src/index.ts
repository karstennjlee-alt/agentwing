// agentdeck — the command behind every key press, hook and render.
//   agentdeck init                 set up ~/.agentdeck (deck.yaml, bin shim) and render
//   agentdeck render               re-render all keys and the strip
//   agentdeck press <slot>         run slot 1–15's deck.yaml action (called by the plugin)
//   agentdeck select <agent>       make an agent active and focus/open its session
//   agentdeck state <agent> <st>   set an agent's state (offline|idle|thinking|needs_approval|done)
//   agentdeck hook [event]         agent lifecycle hook; reads the hook JSON on stdin
//   agentdeck hooks-config         print the Claude Code hooks block for ~/.claude/settings.json
//   agentdeck codex-notify <json>  Codex `notify` program: a finished turn marks its agent done
//   agentdeck sync                 bind running agent CLIs to agent keys; re-render on change
//   agentdeck dance [secs] [agent…] make the mascots dance (they also do when a task finishes)
//   agentdeck sessions             list the agent CLIs found running (read-only)
//   agentdeck get [--json] [--slot n] print the deck-wide settings (terminal, open_in, theme.font …)
//                                  and the terminal apps installed; --slot adds that key's agent
//   agentdeck get <agent>          print one agent's own settings (costume, color, mascot, label, cwd)
//   agentdeck set <name> <value>   change one of them in deck.yaml (validated) and re-render;
//                                  <agent>.<field> changes one agent's own (default: remove costume)
//   agentdeck status | doctor
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  AGENT_STATES,
  PressError,
  dance,
  followUp,
  setDeckKey,
  setThemeValue,
  DECK_SETTINGS,
  AGENT_SETTINGS,
  agentSettings,
  installedTerminals,
  SettingError,
  deckSettings,
  setDeckSetting,
  DANCES,
  runningApps,
  follow,
  writeAtomic,
  hold,
  keyAt,
  updateState,
  FONTS,
  addAgent,
  discover,
  handleHook,
  sync,
  loadDeck,
  paths,
  press,
  readState,
  selectAgent,
  setAgentState,
  type AgentState,
  type HookPayload,
} from '@agentdeck/core';
import { reactStarted, renderAll } from '@agentdeck/icon-gen';
import { doctor, stableNode } from './doctor';

const self = realpathSync(fileURLToPath(import.meta.url));
const repoRoot = resolve(dirname(self), '../../..');


function render(): number {
  const deck = loadDeck();
  // Keys whose long press does something else (app keys quit their app): the plugin waits
  // for the release only on these, and acts on every other key as soon as it goes down.
  const holdable = Object.entries(deck.keys).filter(([, k]) => k.type === 'open_app').map(([n]) => n).join(',');
  const file = join(paths.native, 'holdable');
  if (!existsSync(file) || readFileSync(file, 'utf8') !== holdable) writeAtomic(file, holdable);
  return renderAll(deck, readState());
}

/** How long a press's render may take and still start the mascot's reaction. */
const REACT_WINDOW_MS = 4000;

function readStdin(): string {
  try {
    return process.stdin.isTTY ? '' : readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

const HOOK_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PermissionRequest', 'Notification', 'Stop', 'SessionEnd'];

function hooksConfig(): object {
  const command = join(paths.bin, 'agentdeck');
  const hooks: Record<string, unknown> = {};
  for (const event of HOOK_EVENTS) hooks[event] = [{ hooks: [{ type: 'command', command: `${command} hook ${event}`, timeout: 10 }] }];
  return { hooks };
}

function init(): void {
  for (const dir of [paths.root, paths.render, paths.strip, paths.cache, paths.customIcons, paths.brands, paths.bin]) {
    mkdirSync(dir, { recursive: true });
  }
  if (!existsSync(paths.deck)) {
    copyFileSync(join(repoRoot, 'deck.yaml'), paths.deck);
    console.log(`created ${paths.deck}`);
  }
  // Absolute node + script paths: the Stream Deck app and hooks run with a minimal PATH.
  const shim = join(paths.bin, 'agentdeck');
  writeFileSync(shim, `#!/bin/sh\nexec "${stableNode()}" "${self}" "$@"\n`);
  chmodSync(shim, 0o755);
  console.log(`installed ${shim}`);
  console.log(`rendered ${render()} file(s)`);
}

function main(argv: string[]): number {
  const [cmd, ...args] = argv;
  try {
    switch (cmd) {
      case 'init':
        init();
        return 0;
      case 'render':
        console.log(`rendered ${render()} file(s)`);
        return 0;
      case 'press':
      case 'hold': {
        const slot = Number(args[0]);
        if (!Number.isInteger(slot) || slot < 1 || slot > 15) throw new PressError(`usage: agentdeck ${cmd} <1-15>`);
        const deck = loadDeck();
        // (The Stream Deck plugin squishes the key itself on key-down, so nothing is drawn first.)
        const result = (cmd === 'hold' ? hold : press)(deck, slot);
        // A pressed agent key's mascot reacts (react.ts). Its end is only known once the
        // frames are drawn, so the render starts it and the end is pinned in state after.
        const key = cmd === 'press' ? keyAt(deck, slot) : null;
        const agent = key?.type === 'agent' ? key.agent : null;
        if (agent) updateState((st) => void (st.react = { agent, until: Date.now() + REACT_WINDOW_MS }));
        render();
        const started = reactStarted;
        if (agent) updateState((st) => void (st.react?.agent === agent && (st.react = started?.agent === agent ? started : null)));
        console.log(result);
        return 0;
      }
      case 'follow': {
        // agentdeck follow <tty>: the tab in front changed (from the plugin's watcher);
        // agentdeck follow --editor: the window or terminal in front in VS Code / Cursor did.
        const editor = args[0] === '--editor';
        if (!editor && !args[0]?.startsWith('/dev/')) throw new PressError('usage: agentdeck follow </dev/ttysNNN> | --editor');
        if (follow(editor ? null : args[0]!)) console.log(`rendered ${renderAll(loadDeck(), readState())} file(s)`);
        return 0;
      }
      case 'running': {
        // Refresh only the app keys' running dots (the plugin calls this when apps start or quit).
        const deck = loadDeck();
        const running = runningApps(deck);
        if (updateState((st) => void (st.running = running))) console.log(`rendered ${renderAll(deck, readState())} file(s)`);
        return 0;
      }
      case 'sync': {
        const deck = loadDeck();
        if (sync(deck)) console.log(`rendered ${renderAll(deck, readState())} file(s)`);
        return 0;
      }
      case 'dance': {
        // agentdeck dance [seconds] [dance] [agent…] — the theme's dance, every agent by default.
        const deck = loadDeck();
        const rest = args.slice(1);
        const style = rest.find((a) => (DANCES as readonly string[]).includes(a) || /^(idle|work):[a-z]+$/.test(a));
        const who = rest.filter((a) => a !== style);
        const agents = who.length ? who : Object.keys(deck.agents);
        const secs = Math.min(60, Math.max(1, Number(args[0]) || 8));
        dance(agents, secs * 1000, style);
        render();
        console.log(`dancing${style ? ` ${style}` : ''}: ${agents.join(', ')} for ${secs}s`);
        return 0;
      }
      case 'set-key': {
        // agentdeck set-key <slot> <key JSON> — used by the Stream Deck actions. A key of
        // {"type":"session"} becomes an agent key for a Claude session not on another key.
        const slot = Number(args[0]);
        if (!Number.isInteger(slot) || slot < 1 || slot > 15 || !args[1]) throw new PressError('usage: agentdeck set-key <1-15> <json>');
        const deck = loadDeck();
        let key = JSON.parse(args[1]) as Record<string, unknown>;
        if (key.type === 'session') {
          const here = deck.keys[String(slot)];
          const used = new Set(Object.entries(deck.keys).filter(([n, k]) => n !== String(slot) && k.type === 'agent').map(([, k]) => (k as { agent: string }).agent));
          const agent = (here?.type === 'agent' ? here.agent : Object.keys(deck.agents).find((id) => !used.has(id))) ?? addAgent();
          key = { type: 'agent', agent };
        }
        if (setDeckKey(slot, key)) {
          render();
          console.log(`slot ${slot} set`);
        }
        return 0;
      }
      case 'app-style': {
        // agentdeck app-style <classic|big|icon|logo>, or test / done for the bottom-row comparison
        const v = args[0];
        if (v === 'test' || v === 'done') {
          updateState((st) => {
            st.appTest = v === 'test';
          });
          render();
          console.log(v === 'test' ? 'bottom row (Spotify): classic · big · icon · logo · big + running dot' : 'app style test off');
          return 0;
        }
        if (!v || !['classic', 'big', 'icon', 'logo'].includes(v)) throw new PressError('usage: agentdeck app-style <classic|big|icon|logo|test|done>');
        setThemeValue('app_style', v);
        render();
        console.log(`app style ${v}`);
        return 0;
      }
      case 'font': {
        // agentdeck font <labels font> [command font] — helvetica | avenir | sf-compact | menlo
        if (!args[0]) {
          const t = loadDeck().theme;
          console.log(`font: ${t.font}  command_font: ${t.command_font}  (choices: ${FONTS.join(', ')})`);
          return 0;
        }
        if (args[0] === 'test' || args[0] === 'done') {
          const serif = args[1] === 'serif';
          updateState((st) => {
            st.fontTest = args[0] === 'test' ? (serif ? 'serif' : true) : false;
          });
          render();
          console.log(
            args[0] !== 'test'
              ? 'font test off'
              : serif
                ? 'columns: 1 georgia · 2 charter · 3 rockwell · 4 clarendon · 5 typewriter'
                : 'columns: 1 helvetica · 2 avenir · 3 sf-compact · 4 menlo · 5 avenir-condensed',
          );
          return 0;
        }
        for (const f of args.slice(0, 2)) if (!(FONTS as readonly string[]).includes(f)) throw new PressError(`unknown font ${f} — choose ${FONTS.join(', ')}`);
        setThemeValue('font', args[0]);
        if (args[1]) setThemeValue('command_font', args[1]);
        render();
        console.log(`font ${args[0]}${args[1] ? `, commands ${args[1]}` : ''}`);
        return 0;
      }
      case 'get': {
        // agentdeck get [--json] [--slot <n>] — the deck-wide settings plus the terminal apps
        // installed (the Stream Deck settings panel reads --json; --slot adds the agent on that
        // key, if it is an agent key). agentdeck get <agent> — one agent's own settings.
        const json = args.includes('--json');
        const rest = args.filter((a) => a !== '--json');
        const deck = loadDeck();
        if (rest[0] && rest[0] !== '--slot') {
          const a = agentSettings(rest[0], deck);
          if (json) console.log(JSON.stringify(a));
          else for (const [k, v] of Object.entries(a)) if (k !== 'id') console.log(`${a.id}.${k}: ${v ?? `default (same as all: ${deck.theme.costume})`}`);
          return 0;
        }
        const slot = rest[0] === '--slot' ? Number(rest[1]) : NaN;
        const key = Number.isInteger(slot) ? deck.keys[String(slot)] : undefined;
        const agent = key?.type === 'agent' && deck.agents[key.agent] ? agentSettings(key.agent, deck) : undefined;
        const now = deckSettings(deck);
        const terminals = installedTerminals();
        if (json) console.log(JSON.stringify({ ...now, terminals, ...(agent ? { agent } : {}) }));
        else {
          for (const [name, v] of Object.entries(now)) console.log(`${name}: ${v}`);
          console.log(`terminals installed: ${terminals.map((t) => `${t.id}${t.version ? ` ${t.version}` : ''}${t.tabs === false ? ' (no tabs before 1.4)' : ''}`).join(', ')}`);
          if (agent) for (const [k, v] of Object.entries(agent)) if (k !== 'id') console.log(`${agent.id}.${k}: ${v ?? 'default'}`);
        }
        return 0;
      }
      case 'set': {
        // agentdeck set <name> <value> — e.g. `set terminal ghostty`, `set costume santa`, or one
        // agent's own: `set agent5.costume halo` (`default` removes it), agent5.color "#33AAFF",
        // agent5.mascot crab-alt, agent5.label "API", agent5.cwd ~/code/proj.
        if (args.length !== 2)
          throw new PressError(
            `usage: agentdeck set <name> <value>\n  names: ${Object.keys(DECK_SETTINGS).join(', ')}\n  per agent: <agent>.${AGENT_SETTINGS.join(' | <agent>.')}  (e.g. agent5.costume halo; agent5.costume default removes it)`,
          );
        const { name, value } = setDeckSetting(args[0]!, args[1]!);
        render();
        console.log(`${name}: ${value}`);
        return 0;
      }
      case 'sessions':
        for (const x of discover()) console.log(`${x.cli}\tpid ${x.pid}\t${x.tty || '(chat)'}\t${x.host}${x.pane ? ` ${x.tmuxSession}:${x.pane}` : ''}\t${x.cwd ?? '?'}`);
        return 0;
      case 'select':
        console.log(selectAgent(loadDeck(), args[0] ?? ''));
        render();
        return 0;
      case 'state': {
        const [id, st] = args as [string, AgentState];
        if (!id || !AGENT_STATES.includes(st)) throw new PressError(`usage: agentdeck state <agent> <${AGENT_STATES.join('|')}>`);
        if (setAgentState(id, st)) render();
        return 0;
      }
      case 'hook': {
        // Never fail or print: a hook must not disturb the agent it reports on.
        try {
          const payload = JSON.parse(readStdin() || '{}') as HookPayload;
          const event = args[0] ?? payload.hook_event_name ?? '';
          // performance.timeOrigin: when this hook process started, before any slow work.
          if (handleHook(loadDeck(), event, payload, undefined, Math.round(performance.timeOrigin))) render();
        } catch {
          /* ignore */
        }
        return 0;
      }
      case 'codex-notify': {
        // Codex runs `notify` with one JSON argument after each turn; never fail or print.
        try {
          const payload = JSON.parse(args[args.length - 1] ?? '{}') as { type?: string };
          if (payload.type === 'agent-turn-complete' && handleHook(loadDeck(), 'Stop', {})) render();
        } catch {
          /* ignore */
        }
        return 0;
      }
      case 'hooks-config':
        console.log(JSON.stringify(hooksConfig(), null, 2));
        return 0;
      case 'status':
        console.log(JSON.stringify(readState(), null, 2));
        return 0;
      case 'doctor':
        return doctor(HOOK_EVENTS, repoRoot);
      default:
        console.log('usage: agentdeck <init|render|sync|sessions|dance|get|set|set-key|font|press|select|state|hook|hooks-config|codex-notify|status|doctor>');
        return cmd ? 1 : 0;
    }
  } catch (e) {
    console.error(e instanceof PressError || e instanceof SettingError ? e.message : (e as Error).stack);
    return 1;
  }
}

/**
 * agentdeck serve: stay running and take one command per stdin line (a JSON array of
 * arguments), answering `@@done <code>` after each. The Stream Deck plugin keeps one of
 * these warm for key presses: starting node and loading this bundle costs 0.3–2 s on a busy
 * Mac, which every press used to pay. It exits when stdin closes, or (answering `@@stale`)
 * when this file was rebuilt, so a new build is never served by old code.
 */
function serve(): void {
  const built = statSync(self).mtimeMs;
  followUp.sync = () => spawn(process.execPath, [self, 'sync'], { detached: true, stdio: 'ignore' }).unref();
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk: string) => {
    buf += chunk;
    for (let nl = buf.indexOf('\n'); nl >= 0; nl = buf.indexOf('\n')) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      let stale = false;
      try {
        stale = statSync(self).mtimeMs !== built;
      } catch {
        stale = true;
      }
      if (stale) {
        process.stdout.write('@@stale\n');
        process.exit(0);
      }
      let code = 1;
      try {
        const argv = JSON.parse(line) as unknown;
        if (Array.isArray(argv) && argv.every((a) => typeof a === 'string') && argv[0] !== 'serve') code = main(argv);
      } catch (e) {
        console.error((e as Error).stack);
      }
      process.stdout.write(`@@done ${code}\n`);
    }
  });
  process.stdin.on('end', () => process.exit(0));
}

if (process.argv[2] === 'serve') serve();
else process.exitCode = main(process.argv.slice(2));
