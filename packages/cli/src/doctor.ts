// agentdeck doctor: checks every piece install.sh sets up and prints ✓ / ✗ with a fix.
// Read-only: it reads files, `launchctl print` and the process list, and changes nothing.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { companionInstalled, companionWindows, discover, EDITOR_APP, editorInstalled, extensionsDir, loadDeck, paths, readState, tmuxBin, type Editor } from '@agentdeck/core';

export const LABEL = 'com.agentdeck.deckbridge';
const SD_APP = '/Applications/Elgato Stream Deck.app';

/** This node, by a path that survives upgrades: Homebrew's /opt/homebrew/bin/node rather than
 *  the versioned Cellar path process.execPath resolves to. */
export function stableNode(): string {
  const real = realpathSync(process.execPath);
  for (const p of ['/opt/homebrew/bin/node', '/usr/local/bin/node']) {
    try {
      if (realpathSync(p) === real) return p;
    } catch {
      /* not there */
    }
  }
  return process.execPath;
}

let failures = 0;
function check(ok: boolean, what: string, fix?: string): boolean {
  console.log(`${ok ? '✓' : '✗'} ${what}`);
  if (!ok) {
    failures++;
    if (fix) console.log(`    fix: ${fix}`);
  }
  return ok;
}
const note = (what: string): void => console.log(`· ${what}`);
const section = (title: string): void => console.log(`\n${title}`);

function run(cmd: string, args: string[]): string | null {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 });
  } catch {
    return null;
  }
}

function readJson(file: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Prints the checks; returns 1 if any failed. `repoRoot` is the checkout the CLI runs from. */
export function doctor(hookEvents: string[], repoRoot: string): number {
  failures = 0;
  const home = homedir();
  const shim = join(paths.bin, 'agentdeck');
  const install = `run ./install.sh in ${repoRoot}`;

  section('AgentWing');
  const major = Number(process.versions.node.split('.')[0]);
  check(major >= 20, `Node.js ${process.versions.node} (${process.execPath})`, 'install Node.js 20 or newer: brew install node (or https://nodejs.org)');
  let deckError = '';
  try {
    loadDeck();
  } catch (e) {
    deckError = (e as Error).message.split('\n')[0] ?? 'invalid';
  }
  check(!deckError, `deck.yaml (${paths.deck})${deckError ? `: ${deckError}` : ''}`, existsSync(paths.deck) ? 'fix the error above, or restore a deck.yaml.bak-* copy' : install);
  let shimTarget = '';
  if (existsSync(shim)) shimTarget = /"([^"]+\.mjs)"/.exec(readFileSync(shim, 'utf8'))?.[1] ?? '';
  check(!!shimTarget && existsSync(shimTarget), `agentdeck command (${shim}${shimTarget ? ` -> ${shimTarget}` : ''})`, install);
  const keys = existsSync(paths.native) ? readdirSync(paths.native).filter((f) => /^key-\d+\.bmp$/.test(f)).length : 0;
  check(keys > 0, `rendered key images (${keys} in ${paths.native})`, `${shim} render`);
  if (existsSync(tmuxBin())) note(`tmux ${tmuxBin()} (optional)`);
  else note('tmux not installed (optional; brew install tmux)');

  section('Stream Deck app');
  const version = existsSync(SD_APP) ? run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', join(SD_APP, 'Contents/Info.plist')])?.trim() : undefined;
  if (check(!!version, `Elgato Stream Deck installed${version ? ` (${version})` : ''}`, 'install Elgato Stream Deck 7.6.0 and turn off its automatic updates')) {
    check(version === '7.6.0', `Stream Deck version is 7.6.0`, '7.6.1+ will not pair with a network dock on the same Mac: install 7.6.0 over it, turn off auto-update');
  }
  const sd = join(home, 'Library/Application Support/com.elgato.StreamDeck');
  const plugin = join(sd, 'Plugins/com.agentdeck.sdPlugin');
  let pluginDesc = 'not installed';
  try {
    pluginDesc = lstatSync(plugin).isSymbolicLink() ? `linked -> ${readlinkSync(plugin)}` : 'copied';
  } catch {
    /* missing */
  }
  check(existsSync(join(plugin, 'manifest.json')) && existsSync(join(plugin, 'bin/plugin.js')), `AgentWing plugin (${pluginDesc})`, `${install}, then quit and reopen the Stream Deck app`);
  const models: string[] = [];
  const profilesDir = join(sd, 'ProfilesV3');
  if (existsSync(profilesDir)) {
    for (const d of readdirSync(profilesDir)) {
      const m = readJson(join(profilesDir, d, 'manifest.json')) as { Name?: string; Device?: { Model?: string } } | null;
      if (m?.Name === 'AgentWing' || m?.Name === 'AgentDeck') models.push(m.Device?.Model ?? '?');
    }
  }
  check(models.length > 0, `AgentWing profile in the app${models.length ? ` (models ${models.join(', ')})` : ''}`, `double-click ${join(paths.root, 'profiles')}/AgentWing-*.streamDeckProfile (or ${install})`);

  section('DeckBridge');
  const plist = join(home, 'Library/LaunchAgents', `${LABEL}.plist`);
  if (check(existsSync(plist), `LaunchAgent ${plist}`, install)) {
    const json = run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', plist]);
    const p = json ? (JSON.parse(json) as { ProgramArguments?: string[]; EnvironmentVariables?: Record<string, string>; StandardOutPath?: string }) : {};
    const program = p.ProgramArguments?.[0] ?? '';
    check(!!program && existsSync(program), `DeckBridge program (${program || '?'})`, install);
    const script = p.ProgramArguments?.find((a) => a.endsWith('.js'));
    if (script) check(existsSync(script), `DeckBridge bundle (${script})`, install);
    const keyDir = p.EnvironmentVariables?.DECKBRIDGE_NATIVE_KEY_DIR;
    check(keyDir === paths.native, `DECKBRIDGE_NATIVE_KEY_DIR=${keyDir ?? '(unset)'}`, `${install} (it should be ${paths.native})`);
    const uid = process.getuid?.() ?? 0;
    const loaded = run('/bin/launchctl', ['print', `gui/${uid}/${LABEL}`]);
    const pid = loaded ? /\bpid = (\d+)/.exec(loaded)?.[1] : undefined;
    check(!!loaded, `service loaded${pid ? ` and running (pid ${pid})` : loaded ? ' (not running right now)' : ''}`, `launchctl bootstrap gui/${uid} ${plist}`);
    if (loaded && !pid) console.log(`    see the log: ${p.StandardOutPath ?? ''}`);
  } else {
    const other = run('/usr/bin/pgrep', ['-fl', 'bundle\\.js run|deckbridge run'])?.trim();
    if (other) note(`a DeckBridge started by hand is running: ${other.split('\n')[0]}`);
  }

  section('Claude Code');
  const settings = readJson(join(home, '.claude/settings.json')) as { hooks?: Record<string, Array<{ hooks?: Array<{ command?: string }> }>> } | null;
  const missing = hookEvents.filter(
    (ev) => !(settings?.hooks?.[ev] ?? []).some((g) => (g.hooks ?? []).some((h) => h.command?.startsWith(`${shim} hook`))),
  );
  check(!missing.length, `hooks in ~/.claude/settings.json${missing.length ? ` (missing: ${missing.join(', ')})` : ''}`, install);
  const claudeJson = readJson(join(home, '.claude.json')) as { mcpServers?: Record<string, unknown> } | null;
  const claudeInstalled = !!run('/bin/sh', ['-c', 'command -v claude']) || existsSync(join(home, '.claude'));
  if (claudeInstalled) {
    check(!!claudeJson?.mcpServers?.agentdeck, 'MCP server "agentdeck" (user scope)', `claude mcp add --scope user agentdeck -- ${stableNode()} ${join(repoRoot, 'packages/mcp-server/dist/agentdeck-mcp.mjs')}`);
  } else note('Claude Code not installed');

  section('Codex');
  const codexToml = join(home, '.codex/config.toml');
  if (existsSync(join(home, '.codex'))) {
    const toml = existsSync(codexToml) ? readFileSync(codexToml, 'utf8') : '';
    check(/^\s*\[\s*mcp_servers\.agentdeck\s*\]/m.test(toml), `[mcp_servers.agentdeck] in ${codexToml}`, install);
    const notify = /^\s*notify\s*=.*$/m.exec(toml)?.[0];
    check(!!notify?.includes('.agentdeck/bin/agentdeck'), `notify runs agentdeck codex-notify${notify && !notify.includes('agentdeck') ? ` (you have your own: ${notify.trim()})` : ''}`, notify ? `have your notify program also run: ${shim} codex-notify "$1"` : install);
  } else note('Codex not installed (no ~/.codex)');

  section('VS Code / Cursor');
  const want = readJson(join(repoRoot, 'packages/vscode-companion/package.json'))?.version as string | undefined;
  const live = companionWindows();
  for (const editor of ['vscode', 'cursor'] as Editor[]) {
    const app = EDITOR_APP[editor];
    if (!editorInstalled(editor)) {
      note(`${app} not installed`);
      continue;
    }
    const have = companionInstalled(editor);
    const fix = `${install} (it runs ${editor === 'cursor' ? 'cursor' : 'code'} --install-extension), then reload the editor's windows`;
    if (check(!!have, `AgentWing companion extension in ${app}${have ? ` (${have} in ${extensionsDir(editor)})` : ''}`, fix) && want && have !== want) {
      note(`  version ${have} is installed; this checkout has ${want}: ${fix}`);
    }
    const windows = live.filter((w) => (editor === 'cursor' ? /^Cursor/.test(w.appName) : /^(Visual Studio )?Code/.test(w.appName)));
    if (windows.length) note(`  ${windows.length} ${app} window(s) running the companion: ${windows.map((w) => w.folders[0] ?? '(no folder)').join(', ')}`);
  }

  section('Permissions (cannot be checked from here)');
  note('Input Monitoring: DeckBridge (tjs) - System Settings > Privacy & Security > Input Monitoring');
  note('Accessibility: Elgato Stream Deck - needed for Stop/Esc and Ctrl-C in Apple Terminal');
  note('Automation: Stream Deck -> Terminal / iTerm - asked on first use');

  section('Agents');
  const found = discover();
  if (!found.length) note('no agent CLIs running');
  for (const x of found) console.log(`  ${x.cli} pid ${x.pid} ${x.tty ? `on ${x.tty}` : '(chat, no terminal)'} in ${x.host} - ${x.cwd ?? '?'}`);
  for (const [id, b] of Object.entries(readState().bindings)) console.log(`  ${id} -> ${b.cli} pid ${b.pid} (${b.host})`);

  console.log(failures ? `\n${failures} problem(s) found.` : '\nAll good.');
  return failures ? 1 : 0;
}
