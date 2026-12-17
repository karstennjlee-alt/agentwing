// Smoke test: spawns the built server over stdio against a throwaway AGENTDECK_HOME
// (never the real ~/.agentdeck) and exercises every tool.
//   npm run build -w packages/mcp-server && node packages/mcp-server/test/smoke.mjs
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const here = dirname(fileURLToPath(import.meta.url));
const server = join(here, '..', 'dist', 'agentdeck-mcp.mjs');
const repoDeck = join(here, '..', '..', '..', 'deck.yaml');
assert.ok(existsSync(server), 'build first: npm run build -w packages/mcp-server');

const home = mkdtempSync(join(tmpdir(), 'agentdeck-mcp-test-'));
const deckFile = join(home, 'deck.yaml');
// Drop slot 13 so set_button also has to insert a new entry.
const original = readFileSync(repoDeck, 'utf8');
const seeded = original.replace(/^ {2}13: .*\n/m, '');
assert.notEqual(seeded, original);
writeFileSync(deckFile, seeded);

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [server],
  env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', AGENTDECK_HOME: home },
  stderr: 'inherit',
});
const client = new Client({ name: 'agentdeck-smoke', version: '0.0.0' });

let passed = 0;
async function step(name, fn) {
  await fn();
  passed++;
  console.log(`ok   ${name}`);
}
const call = (name, args = {}) => client.callTool({ name, arguments: args });
const textOf = (r) => r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
const imageOf = (r) => r.content.find((c) => c.type === 'image');
function assertPng(r) {
  const img = imageOf(r);
  assert.ok(img, 'expected an image block');
  assert.equal(img.mimeType, 'image/png');
  const bytes = Buffer.from(img.data, 'base64');
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
  assert.equal(bytes.readUInt32BE(16), 144); // IHDR width
}
const commentLines = (s) => s.split('\n').filter((l) => l.includes('#'));
const iconFile = join(home, 'custom-icons', 'key-03.svg');

try {
  await client.connect(transport);

  await step('lists the five tools', async () => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), ['list_buttons', 'preview_key', 'render_key_icon', 'set_agent_state', 'set_button']);
    const setButton = tools.find((t) => t.name === 'set_button');
    assert.match(setButton.description, /two presses/i);
    assert.ok(setButton.inputSchema.properties.key, 'set_button advertises a key schema');
  });

  await step('list_buttons returns 15 slots, agents and state from the temp home', async () => {
    const r = await call('list_buttons');
    assert.ok(!r.isError, textOf(r));
    const s = r.structuredContent;
    assert.equal(s.deckPath, deckFile);
    assert.equal(s.slots.length, 15);
    assert.deepEqual(s.slots[0].key, { type: 'agent', agent: 'agent1' });
    assert.deepEqual(s.slots[12].key, { type: 'empty' });
    assert.deepEqual(Object.keys(s.agents), ['agent1', 'agent2', 'agent3', 'agent4', 'agent5']);
    assert.equal(s.state.active, null);
    assert.match(textOf(r), /15 \[r3c5\] open_app/);
  });

  await step('set_button edits one line, keeps comments and formatting, re-renders', async () => {
    const before = readFileSync(deckFile, 'utf8');
    const r = await call('set_button', { slot: 15, key: { type: 'open_app', app: 'Safari', label: 'Safari' } });
    assert.ok(!r.isError, textOf(r));
    assertPng(r);
    const after = readFileSync(deckFile, 'utf8');
    const a = before.split('\n');
    const b = after.split('\n');
    assert.equal(a.length, b.length);
    const changed = a.map((l, i) => [l, b[i]]).filter(([x, y]) => x !== y);
    const old15 = a.find((l) => l.startsWith('  15:'));
    assert.deepEqual(changed, [[old15, '  15: { type: open_app, app: Safari, label: Safari }']]);
    assert.deepEqual(commentLines(after), commentLines(before));
    assert.ok(existsSync(join(home, 'render', 'key-15.png')), 'renderAll wrote key images');
    assert.ok(existsSync(join(home, 'native', 'key-15.bmp')));
  });

  await step('set_button keeps nested flow sequences unpadded', async () => {
    const r = await call('set_button', { slot: 11, key: { type: 'send', keys: ['C-x'], label: 'Ctrl+X' } });
    assert.ok(!r.isError, textOf(r));
    assert.match(readFileSync(deckFile, 'utf8'), /^ {2}11: \{ type: send, keys: \[C-x\], label: Ctrl\+X \}$/m);
  });

  await step('set_button inserts a missing slot in order', async () => {
    const r = await call('set_button', { slot: 13, key: { type: 'open_url', url: 'https://example.com', label: 'Docs' } });
    assert.ok(!r.isError, textOf(r));
    const lines = readFileSync(deckFile, 'utf8').split('\n');
    const i = lines.findIndex((l) => l.startsWith('  13:'));
    assert.ok(lines[i - 1].startsWith('  12:') && lines[i + 1].startsWith('  14:'), lines.slice(i - 1, i + 2).join('\n'));
  });

  await step('set_button {type: empty} clears a key', async () => {
    const r = await call('set_button', { slot: 9, key: { type: 'empty' } });
    assert.ok(!r.isError, textOf(r));
    assert.match(readFileSync(deckFile, 'utf8'), /^ {2}9: \{ type: empty \}$/m);
  });

  await step('set_button rejects an invalid deck and writes nothing', async () => {
    const before = readFileSync(deckFile, 'utf8');
    const r = await call('set_button', { slot: 1, key: { type: 'agent', agent: 'nobody' } });
    assert.ok(r.isError);
    assert.match(textOf(r), /unknown agent nobody/);
    assert.equal(readFileSync(deckFile, 'utf8'), before);
  });

  await step('set_button makes command keys need two presses', async () => {
    const before = readFileSync(deckFile, 'utf8');
    for (const key of [{ type: 'run', command: 'npm test', confirm: false }, { type: 'send', text: '!git status' }]) {
      const r = await call('set_button', { slot: 9, key });
      assert.ok(!r.isError, textOf(r));
      assert.match(textOf(r), /two presses/);
      assert.match(readFileSync(deckFile, 'utf8'), /^ {2}9: .*confirm: true/m);
    }
    const plain = await call('set_button', { slot: 9, key: { type: 'send', text: '/review' } });
    assert.doesNotMatch(textOf(plain), /two presses/);
    writeFileSync(deckFile, before);
  });

  await step('set_button rejects unknown key types', async () => {
    const before = readFileSync(deckFile, 'utf8');
    let rejected = false;
    try {
      const r = await call('set_button', { slot: 2, key: { type: 'shell', command: 'rm -rf ~' } });
      rejected = !!r.isError;
    } catch {
      rejected = true;
    }
    assert.ok(rejected, 'shell key must be rejected');
    const r2 = await call('set_button', { slot: 2, key: { type: 'send', text: 'a\nb' } });
    assert.ok(r2.isError, 'multi-line send text must be rejected');
    assert.equal(readFileSync(deckFile, 'utf8'), before);
  });

  await step('render_key_icon rejects malicious SVGs', async () => {
    const bad = {
      script: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144"><script>alert(1)</script></svg>',
      onload: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144" onload="alert(1)"><rect width="10" height="10"/></svg>',
      foreignObject: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144"><foreignObject><div/></foreignObject></svg>',
      externalHref: '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 144 144"><image xlink:href="https://evil.example/x.png" width="144" height="144"/></svg>',
      fileHref: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144"><image href="file:///etc/passwd" width="144" height="144"/></svg>',
      svgDataHref: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144"><image href="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" width="1" height="1"/></svg>',
      entity: '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg">&x;</svg>',
      cssUrl: '<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:url(https://evil.example/a)" width="1" height="1"/></svg>',
      huge: `<svg xmlns="http://www.w3.org/2000/svg"><!--${'x'.repeat(210 * 1024)}--></svg>`,
      notSvg: '<html><body>hi</body></html>',
    };
    for (const [name, svg] of Object.entries(bad)) {
      const r = await call('render_key_icon', { slot: 3, svg });
      assert.ok(r.isError, `${name} should be rejected`);
      assert.match(textOf(r), /rejected/, name);
      assert.ok(!existsSync(iconFile), `${name} must not be saved`);
    }
  });

  await step('render_key_icon accepts a benign SVG and clears it again', async () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144"><defs><linearGradient id="g"><stop offset="0" stop-color="#D97757"/><stop offset="1" stop-color="#10A37F"/></linearGradient></defs>' +
      '<rect width="144" height="144" rx="20" fill="url(#g)"/><use href="#c"/><circle id="c" cx="72" cy="64" r="30" fill="#fff"/>' +
      '<text x="72" y="128" font-size="20" text-anchor="middle" fill="#fff">HI</text></svg>';
    const before = readFileSync(join(home, 'render', 'key-03.png'));
    const r = await call('render_key_icon', { slot: 3, svg });
    assert.ok(!r.isError, textOf(r));
    assertPng(r);
    assert.equal(readFileSync(iconFile, 'utf8'), svg);
    assert.notDeepEqual(readFileSync(join(home, 'render', 'key-03.png')), before, 'key re-rendered with the custom art');
    const listed = await call('list_buttons');
    assert.equal(listed.structuredContent.slots[2].customIcon, true);
    const cleared = await call('render_key_icon', { slot: 3, clear: true });
    assert.ok(!cleared.isError, textOf(cleared));
    assert.ok(!existsSync(iconFile));
    assert.deepEqual(readFileSync(join(home, 'render', 'key-03.png')), before, 'clearing restores the generated key');
    const both = await call('render_key_icon', { slot: 3 });
    assert.ok(both.isError, 'needs svg or clear');
  });

  await step('preview_key returns a PNG', async () => {
    const r = await call('preview_key', { slot: 1 });
    assert.ok(!r.isError, textOf(r));
    assertPng(r);
    const bad = await call('preview_key', { slot: 16 }).catch(() => ({ isError: true }));
    assert.ok(bad.isError, 'slot 16 is out of range');
  });

  await step('set_agent_state updates state.json and re-renders', async () => {
    const r = await call('set_agent_state', { agent: 'agent1', state: 'needs_approval' });
    assert.ok(!r.isError, textOf(r));
    const state = JSON.parse(readFileSync(join(home, 'state.json'), 'utf8'));
    assert.equal(state.agents.agent1.state, 'needs_approval');
    assert.equal(state.active, 'agent1');
    const unknown = await call('set_agent_state', { agent: 'ghost', state: 'idle' });
    assert.ok(unknown.isError);
    const listed = await call('list_buttons');
    assert.equal(listed.structuredContent.agents.agent1.state, 'needs_approval');
  });

  console.log(`\n${passed} checks passed (AGENTDECK_HOME=${home})`);
} finally {
  await client.close().catch(() => {});
  if (!process.env.KEEP_TMP) rmSync(home, { recursive: true, force: true });
}
