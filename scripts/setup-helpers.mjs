#!/usr/bin/env node
// File edits for install.sh / uninstall.sh. Each one merges into a config file it does not own,
// keeps everything else as it was, writes a timestamped backup before changing anything, and
// with DRY_RUN=1 only prints what it would do.
//
//   setup-helpers.mjs claude-hooks-add    <settings.json> <hooks-json>
//   setup-helpers.mjs claude-hooks-remove <settings.json>
//   setup-helpers.mjs codex-add           <config.toml> <node> <mcp-server.mjs> <agentdeck shim>
//   setup-helpers.mjs codex-remove        <config.toml>
//   setup-helpers.mjs deckbridge-settings <settings.json>
//   setup-helpers.mjs profiles            <ProfilesV3 dir>   (prints "<dir>\t<model>" per AgentWing profile)
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const DRY = process.env.DRY_RUN === '1';
const STAMP = process.env.STAMP || new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const say = (line) => console.log(`    ${line}`);
const would = (what) => say(`${DRY ? '[dry-run] would ' : ''}${what}`);

/** Back up `file` (if it exists) and replace it atomically with `text`. */
function save(file, text) {
  if (DRY) return;
  if (existsSync(file)) {
    const backup = `${file}.agentdeck-backup-${STAMP}`;
    copyFileSync(file, backup);
    say(`backup: ${backup}`);
  } else {
    mkdirSync(dirname(file), { recursive: true });
  }
  writeFileSync(`${file}.agentdeck-tmp`, text);
  renameSync(`${file}.agentdeck-tmp`, file);
  say(`wrote ${file}`);
}

const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {});

// ---------------------------------------------------------------- Claude Code hooks
const isOurs = (h) => typeof h?.command === 'string' && h.command.includes('/.agentdeck/bin/agentdeck');

function claudeHooksAdd(file, addJson) {
  const add = JSON.parse(addJson).hooks ?? {};
  const settings = readJson(file);
  settings.hooks ??= {};
  let added = 0;
  for (const [event, groups] of Object.entries(add)) {
    const list = (settings.hooks[event] ??= []);
    const have = new Set(list.flatMap((g) => (g?.hooks ?? []).map((h) => h.command)));
    for (const group of groups) {
      const fresh = (group.hooks ?? []).filter((h) => !have.has(h.command));
      if (!fresh.length) continue;
      list.push({ ...group, hooks: fresh });
      for (const h of fresh) {
        have.add(h.command);
        would(`add ${event}: ${h.command}`);
        added++;
      }
    }
  }
  if (!added) return say('ok  all AgentWing hooks are already present');
  save(file, JSON.stringify(settings, null, 2) + '\n');
}

function claudeHooksRemove(file) {
  if (!existsSync(file)) return say(`ok  no ${file}`);
  const settings = readJson(file);
  let removed = 0;
  for (const [event, groups] of Object.entries(settings.hooks ?? {})) {
    if (!Array.isArray(groups)) continue;
    const kept = [];
    for (const group of groups) {
      const hooks = Array.isArray(group?.hooks) ? group.hooks : [];
      for (const h of hooks.filter(isOurs)) {
        would(`remove ${event}: ${h.command}`);
        removed++;
      }
      const rest = hooks.filter((h) => !isOurs(h));
      if (rest.length || !hooks.length) kept.push(rest.length === hooks.length ? group : { ...group, hooks: rest });
    }
    if (kept.length) settings.hooks[event] = kept;
    else delete settings.hooks[event];
  }
  if (settings.hooks && !Object.keys(settings.hooks).length) delete settings.hooks;
  if (!removed) return say('ok  no AgentWing hooks found');
  save(file, JSON.stringify(settings, null, 2) + '\n');
}

// ---------------------------------------------------------------- Codex config.toml
// Line-based on purpose (no TOML library in the repo): we only add or drop whole tables named
// mcp_servers.agentdeck(.*) and one top-level `notify` line that runs our shim.
const HEADER = /^\s*\[/;
const OUR_TABLE = /^\s*\[\s*mcp_servers\.agentdeck\s*(\]|\.)/;
const NOTIFY = /^\s*notify\s*=/;
const OUR_NOTIFY = /\.agentdeck\/bin\/agentdeck/;
const OUR_COMMENT = '# AgentWing: Codex turn-complete -> deck (added by install.sh)';
const OLD_COMMENT = OUR_COMMENT.replace('AgentWing', 'AgentDeck'); // the project's first name

/** Split into lines, without the tables named mcp_servers.agentdeck(.*). */
function withoutOurTables(lines) {
  const out = [];
  let skipping = false;
  for (const line of lines) {
    if (HEADER.test(line)) skipping = OUR_TABLE.test(line);
    if (!skipping) out.push(line);
  }
  while (out.length && out[out.length - 1].trim() === '') out.pop();
  return out;
}

const firstHeader = (lines) => {
  const i = lines.findIndex((l) => HEADER.test(l));
  return i < 0 ? lines.length : i;
};

function codexAdd(file, node, mcp, shim) {
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const original = text.split('\n');
  const table = ['[mcp_servers.agentdeck]', `command = ${JSON.stringify(node)}`, `args = [${JSON.stringify(mcp)}]`];
  let lines = withoutOurTables(original);
  const hadTable = original.some((l) => OUR_TABLE.test(l));
  const top = lines.slice(0, firstHeader(lines));
  const notifyLine = top.find((l) => NOTIFY.test(l));
  if (notifyLine && !OUR_NOTIFY.test(notifyLine)) {
    say(`! keeping your existing top-level notify (${notifyLine.trim()})`);
    say(`  To also update the deck when a Codex turn ends, have that program run: ${shim} codex-notify "$1"`);
  } else if (!notifyLine) {
    const at = firstHeader(lines);
    const insert = [OUR_COMMENT, `notify = [${JSON.stringify(shim)}, "codex-notify"]`, ''];
    // top-level keys must come before the first [table]
    lines = [...lines.slice(0, at), ...insert, ...lines.slice(at)];
    would(`set top-level notify = ["${shim}", "codex-notify"]`);
  }
  lines.push('', ...table);
  const next = lines.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '') + '\n';
  if (next === text) return say(`ok  ${file} already has [mcp_servers.agentdeck] and notify`);
  would(`${hadTable ? 'update' : 'add'} [mcp_servers.agentdeck] -> ${node} ${mcp}`);
  save(file, next);
}

function codexRemove(file) {
  if (!existsSync(file)) return say(`ok  no ${file}`);
  const text = readFileSync(file, 'utf8');
  const original = text.split('\n');
  let lines = withoutOurTables(original);
  if (original.some((l) => OUR_TABLE.test(l))) would('remove [mcp_servers.agentdeck]');
  const top = firstHeader(lines);
  lines = lines.filter((l, i) => {
    if (i >= top) return true;
    if (l === OUR_COMMENT || l === OLD_COMMENT) return false;
    if (NOTIFY.test(l) && OUR_NOTIFY.test(l)) {
      would(`remove ${l.trim()}`);
      return false;
    }
    return true;
  });
  const next = lines.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '') + (lines.length ? '\n' : '');
  if (next === text) return say('ok  no AgentWing entries in config.toml');
  save(file, next);
}

// ---------------------------------------------------------------- DeckBridge settings.json
function deckbridgeSettings(file) {
  const s = readJson(file);
  const changes = [];
  for (const k of ['updateCheck', 'a7s']) {
    if (s[k] !== false) {
      s[k] = false;
      changes.push(`${k}: false`);
    }
  }
  const dev = Array.isArray(s.devices) ? s.devices[0] : undefined;
  if (dev && typeof dev === 'object') {
    dev.extraKeys ??= {};
    ['16', '17', '18'].forEach((slot, i) => {
      const want = { widget: 'image', param: `~/.agentdeck/strip/side-0${i + 1}.bmp` };
      const have = dev.extraKeys[slot] ?? {};
      if (have.widget !== want.widget || have.param !== want.param) {
        dev.extraKeys[slot] = { ...have, ...want };
        changes.push(`devices[0].extraKeys.${slot}: image ${want.param}`);
      }
    });
  } else {
    say('! DeckBridge has no paired deck yet (no devices[0]); run ./install.sh again after pairing');
    say('  to point side keys 16-18 at ~/.agentdeck/strip/side-0N.bmp.');
  }
  if (!changes.length) return say('ok  DeckBridge settings already up to date');
  for (const c of changes) would(`set ${c}`);
  save(file, JSON.stringify(s, null, 2) + '\n');
}

// ---------------------------------------------------------------- Elgato profiles
function profiles(dir) {
  if (!existsSync(dir)) return;
  for (const d of readdirSync(dir)) {
    try {
      const m = JSON.parse(readFileSync(join(dir, d, 'manifest.json'), 'utf8'));
      if (m.Name === 'AgentWing' || m.Name === 'AgentDeck') console.log(`${d}\t${m.Device?.Model ?? '?'}`);
    } catch {
      /* not a profile */
    }
  }
}

const [cmd, ...a] = process.argv.slice(2);
const table = {
  'claude-hooks-add': () => claudeHooksAdd(a[0], a[1]),
  'claude-hooks-remove': () => claudeHooksRemove(a[0]),
  'codex-add': () => codexAdd(a[0], a[1], a[2], a[3]),
  'codex-remove': () => codexRemove(a[0]),
  'deckbridge-settings': () => deckbridgeSettings(a[0]),
  profiles: () => profiles(a[0]),
};
if (!table[cmd]) {
  console.error(`usage: setup-helpers.mjs <${Object.keys(table).join('|')}> …`);
  process.exit(2);
}
try {
  table[cmd]();
} catch (e) {
  console.error(`setup-helpers ${cmd}: ${e.message}`);
  process.exit(1);
}
