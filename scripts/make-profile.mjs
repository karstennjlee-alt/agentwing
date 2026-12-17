#!/usr/bin/env node
// Writes dist/AgentWing.streamDeckProfile: an importable Elgato Stream Deck profile for a
// 5×3 deck with the AgentWing Slot action (com.agentdeck.slot) on all 15 keys.
//
//   node scripts/make-profile.mjs [--model 20GBL9901] [--device-uuid <id>] [--name AgentWing] [--out <file>]
//
// Format notes (learned from the app's own files, Stream Deck 7.6.0, ProfilesV3):
//
// - A profile is a directory `<UPPER-UUID>.sdProfile/` holding:
//     manifest.json                  {"Device":{"Model","UUID"},"Name","Pages":{"Current","Default","Pages":[…]},"Version":"3.0"}
//     Profiles/<UPPER-UUID>/manifest.json + Images/   one directory per page
//   Page ids inside manifest.json are lower-case; the page directories are upper-case.
// - "Pages.Default" names a separate, empty page that is NOT listed in "Pages.Pages"
//   ({"Controllers":[{"Actions":null,"Type":"Keypad"}],"Icon":"","Name":""}). "Pages.Pages" lists
//   the visible pages in order and "Current" is the one shown first. We mirror that shape.
// - A page manifest is {"Controllers":[{"Actions":{ "<col>,<row>": action },"Type":"Keypad"}],"Icon":"","Name":""}.
//   Keys are addressed "col,row", zero-based, column first: "0,0" top-left, "4,0" top-right,
//   "0,1" first key of the middle row, "4,2" bottom-right.
// - An action instance, exactly as the app records the AgentWing Slot actions the user placed:
//     {"ActionID":"<fresh lower-case uuid>","LinkedTitle":true,"Name":"AgentWing Slot",
//      "Plugin":{"Name":"AgentWing","UUID":"com.agentdeck","Version":"0.1.0.0"},
//      "Resources":null,"Settings":{},"State":0,
//      "States":[{"FontFamily":"","FontSize":12,"FontStyle":"","FontUnderline":false,
//                 "OutlineThickness":2,"ShowTitle":false,"TitleAlignment":"bottom","TitleColor":"#ffffff"}],
//      "UUID":"com.agentdeck.slot"}
//   Settings are empty: the plugin derives the slot (1–15) from the key's coordinates.
// - Device.Model: the deck DeckBridge presents (MK.2 identity, USB pid 0x00a5) is recorded by the
//   app as "20GBL9901"; the app's device-less default profile uses "20GAA9901" (original 15-key).
//   Both are 5×3. Override with --model if your app shows a different model.
// - Device.UUID: a paired deck is "@(128)[4057/165/<serial>]" (VID 4057 = 0x0FD9, PID 165 = 0xA5).
//   The app's own device-less profile uses "@(0)[]", which we write by default so the profile is
//   not bound to one deck's serial; the app then attaches it to a connected deck of that model
//   (or asks, if it cannot decide). Pass --device-uuid to bind it to a specific deck.
// - A .streamDeckProfile file is a zip whose root is the single `<UUID>.sdProfile/` directory
//   (built here with `ditto -c -k --keepParent`, without AppleDouble ._ files). Opening it makes the app import it.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function args(argv) {
  const opts = { model: '20GBL9901', deviceUuid: '@(0)[]', name: 'AgentWing', out: join(repoRoot, 'dist', 'AgentWing.streamDeckProfile') };
  for (let i = 0; i < argv.length; i++) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (flag === '--model') opts.model = value;
    else if (flag === '--device-uuid') opts.deviceUuid = value;
    else if (flag === '--name') opts.name = value;
    else if (flag === '--out') opts.out = resolve(value);
    else if (flag === '-h' || flag === '--help') {
      console.log('usage: make-profile.mjs [--model 20GBL9901] [--device-uuid "@(0)[]"] [--name AgentWing] [--out file]');
      process.exit(0);
    } else throw new Error(`unknown argument: ${flag}`);
    if (value === undefined) throw new Error(`${flag} needs a value`);
    i++;
  }
  return opts;
}

const COLS = 5;
const ROWS = 3;

const plugin = JSON.parse(readFileSync(join(repoRoot, 'packages/streamdeck-plugin/com.agentdeck.sdPlugin/manifest.json'), 'utf8'));
const slotAction = plugin.Actions.find((a) => a.UUID === 'com.agentdeck.slot');
if (!slotAction) throw new Error('com.agentdeck.slot not found in the plugin manifest');

function action() {
  return {
    ActionID: randomUUID(),
    LinkedTitle: true,
    Name: slotAction.Name,
    Plugin: { Name: plugin.Name, UUID: plugin.UUID, Version: plugin.Version },
    Resources: null,
    Settings: {},
    State: 0,
    States: [
      {
        FontFamily: '',
        FontSize: 12,
        FontStyle: '',
        FontUnderline: false,
        OutlineThickness: 2,
        ShowTitle: false,
        TitleAlignment: 'bottom',
        TitleColor: '#ffffff',
      },
    ],
    UUID: slotAction.UUID,
  };
}

function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value));
}

function main() {
  const opts = args(process.argv.slice(2));
  const profileId = randomUUID().toUpperCase();
  const pageId = randomUUID();
  const defaultPageId = randomUUID();

  const work = mkdtempSync(join(tmpdir(), 'agentdeck-profile-'));
  try {
    const root = join(work, `${profileId}.sdProfile`);
    writeJson(join(root, 'manifest.json'), {
      Device: { Model: opts.model, UUID: opts.deviceUuid },
      Name: opts.name,
      Pages: { Current: pageId, Default: defaultPageId, Pages: [pageId] },
      Version: '3.0',
    });

    const actions = {};
    for (let row = 0; row < ROWS; row++) for (let col = 0; col < COLS; col++) actions[`${col},${row}`] = action();
    const page = (acts) => ({ Controllers: [{ Actions: acts, Type: 'Keypad' }], Icon: '', Name: '' });
    writeJson(join(root, 'Profiles', pageId.toUpperCase(), 'manifest.json'), page(actions));
    writeJson(join(root, 'Profiles', defaultPageId.toUpperCase(), 'manifest.json'), page(null));
    mkdirSync(join(root, 'Profiles', pageId.toUpperCase(), 'Images'), { recursive: true });
    mkdirSync(join(root, 'Profiles', defaultPageId.toUpperCase(), 'Images'), { recursive: true });
    mkdirSync(join(root, 'Images'), { recursive: true });

    mkdirSync(dirname(opts.out), { recursive: true });
    rmSync(opts.out, { force: true });
    execFileSync('/usr/bin/ditto', ['-c', '-k', '--norsrc', '--noextattr', '--noqtn', '--keepParent', root, opts.out]);
    console.log(`wrote ${opts.out} (${opts.name}, model ${opts.model}, ${COLS * ROWS} x ${slotAction.UUID})`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

try {
  main();
} catch (e) {
  console.error(`make-profile: ${e.message}`);
  process.exit(1);
}
