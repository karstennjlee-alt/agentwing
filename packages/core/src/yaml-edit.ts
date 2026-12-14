// Comment- and format-preserving edit of one `keys.<slot>` entry in deck.yaml.
// The Document API locates the node; only its source range is rewritten, so every
// other byte of the file (comments, spacing, quoting, long lines) stays as it was.
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { keySchema, parseDeck } from './config';
import { paths } from './paths';
import { writeAtomic } from './state';
import { Document, isMap, isNode, isScalar, parse, parseDocument, type Pair, type YAMLMap } from 'yaml';

/** `{ type: send, text: /x }` — the deck.yaml house style for one key. */
export function flowKey(value: object): string {
  const doc = new Document();
  doc.contents = doc.createNode(value, { flow: true });
  // No inner padding, so nested sequences stay `[C-c]`; then pad only the outer braces.
  const flow = doc.toString({ lineWidth: 0, flowCollectionPadding: false }).trim();
  return flow.startsWith('{') && flow.endsWith('}') && flow.length > 2 ? `{ ${flow.slice(1, -1)} }` : flow;
}

const slotOf = (p: Pair): number => Number(isScalar(p.key) ? p.key.value : p.key);

export class YamlEditError extends Error {}

/** Returns the new file text with keys.<slot> set to `value`. */
export function setKeyInYaml(source: string, slot: number, value: object): string {
  const doc = parseDocument(source);
  if (doc.errors.length) throw new YamlEditError(`deck.yaml has YAML errors; fix them first:\n${doc.errors.map((e) => e.message).join('\n')}`);
  const keys = doc.get('keys', true);
  if (keys !== undefined && keys !== null && !isMap(keys)) throw new YamlEditError('deck.yaml: `keys` is not a map');

  const spliced = keys ? splice(source, keys as YAMLMap, slot, value) : null;
  if (spliced !== null) {
    // Belt and braces: the splice must produce exactly the intended value.
    const check = parseDocument(spliced);
    const got = (check.get('keys') as YAMLMap | undefined)?.items.find((p) => slotOf(p) === slot)?.value;
    if (!check.errors.length && isNode(got) && isDeepStrictEqual(got.toJSON(), JSON.parse(JSON.stringify(value)))) return spliced;
  }

  // Fallback (block-style entries, missing keys map, …): Document round-trip.
  const pair = (keys as YAMLMap | undefined)?.items.find((p) => slotOf(p) === slot);
  const keyPath = pair && isScalar(pair.key) ? pair.key.value : slot;
  doc.setIn(['keys', keyPath], doc.createNode(value, { flow: true }));
  return doc.toString({ lineWidth: 0 });
}

function splice(source: string, keys: YAMLMap, slot: number, value: object): string | null {
  const text = flowKey(value);
  const pair = keys.items.find((p) => slotOf(p) === slot);
  if (pair) {
    const old = pair.value;
    if (!isNode(old) || !old.range || !(isMap(old) && old.flow)) return null;
    return source.slice(0, old.range[0]) + text + source.slice(old.range[1]);
  }
  // New slot in a block map: insert a line after the nearest lower slot (or before the first).
  if (keys.flow || keys.items.length === 0) return null;
  const first = keys.items[0]!;
  if (!isNode(first.key) || !first.key.range) return null;
  const lineStart = source.lastIndexOf('\n', first.key.range[0] - 1) + 1;
  const indent = source.slice(lineStart, first.key.range[0]);
  if (!/^ *$/.test(indent)) return null;
  const line = `${indent}${slot}: ${text}\n`;
  const before = keys.items.filter((p) => slotOf(p) < slot).pop();
  if (!before) return source.slice(0, lineStart) + line + source.slice(lineStart);
  const v = before.value;
  if (!isNode(v) || !v.range) return null;
  const eol = source.indexOf('\n', v.range[1]);
  if (eol === -1) return `${source}\n${line.trimEnd()}\n`;
  return source.slice(0, eol + 1) + line + source.slice(eol + 1);
}

/**
 * Set one key in the user's deck.yaml (comments and layout kept), validated as a whole
 * before writing. Returns false when the key already has exactly this value.
 */
export function setDeckKey(slot: number, value: object, file = paths.deck): boolean {
  const source = readFileSync(file, 'utf8');
  const current = parseDeck(source).keys[String(slot)];
  const wanted = keySchema.parse(value);
  if (current && isDeepStrictEqual(keySchema.parse(current), wanted)) return false;
  const next = setKeyInYaml(source, slot, value);
  parseDeck(next); // throws with the problems; nothing written
  writeAtomic(file, next);
  return true;
}

const MASCOTS = ['crab', 'crab-alt', 'crab-stalk', 'crab-fists', 'crab-round'] as const;
const MORE_COLORS = ['#5EA8F2', '#F2C14E', '#2DD4BF', '#FB923C', '#E879F9', '#94A3B8'];

/** Add one more Claude agent to deck.yaml (next free id, a mascot and colour); returns its id. */
export function addAgent(cli = 'claude', file = paths.deck): string {
  const source = readFileSync(file, 'utf8');
  const deck = parseDeck(source);
  const ids = Object.keys(deck.agents);
  let n = ids.length + 1;
  while (deck.agents[`agent${n}`]) n++;
  const id = `agent${n}`;
  const used = new Set(Object.values(deck.agents).map((a) => a.color.toUpperCase()));
  const color = MORE_COLORS.find((c) => !used.has(c)) ?? MORE_COLORS[n % MORE_COLORS.length]!;
  const mascot = MASCOTS[(n - 1) % MASCOTS.length]!;
  const line = `  ${id}: { label: "Agent ${n}", cli: ${cli}, color: "${color}", mascot: ${mascot}, badge: "${n % 100}", cwd: "~" }`;
  const lines = source.split('\n');
  // After the last agent entry inside the top-level `agents:` block.
  const start = lines.findIndex((l) => /^agents:\s*$/.test(l));
  if (start < 0) throw new YamlEditError('deck.yaml has no block-style agents: section');
  let last = start;
  for (let i = start + 1; i < lines.length && (/^\s/.test(lines[i]!) || lines[i] === ''); i++) if (/^\s+[a-z][\w-]*:/.test(lines[i]!)) last = i;
  lines.splice(last + 1, 0, line);
  const next = lines.join('\n');
  parseDeck(next);
  writeAtomic(file, next);
  return id;
}

/**
 * Returns the new file text with `agents.<id>.<field>` set to `text` (a YAML scalar as it
 * should appear, e.g. `halo` or `"#33AAFF"`), or removed when `text` is null. Only the
 * touched field's bytes change: in a flow map (`{ label: …, cwd: "~" }`) a new field goes
 * before the closing brace and a removed one takes its comma with it; a block map gets or
 * loses one line. Falls back to a Document round-trip if the splice doesn't check out.
 */
export function setAgentFieldInYaml(source: string, id: string, field: string, text: string | null): string {
  const doc = parseDocument(source);
  if (doc.errors.length) throw new YamlEditError(`deck.yaml has YAML errors; fix them first:\n${doc.errors.map((e) => e.message).join('\n')}`);
  const agent = doc.getIn(['agents', id], true);
  if (!isMap(agent)) throw new YamlEditError(`deck.yaml has no agent ${id}`);
  const want = text === null ? undefined : (parseDocument(text).toJSON() as unknown);

  const spliced = spliceAgentField(source, agent, field, text);
  if (spliced !== null) {
    const check = parseDocument(spliced);
    const before = { ...(agent.toJSON() as Record<string, unknown>) };
    if (text === null) delete before[field];
    else before[field] = want;
    const after = check.getIn(['agents', id]);
    if (!check.errors.length && isMap(after) && isDeepStrictEqual(after.toJSON(), before)) return spliced;
  }
  if (text === null) doc.deleteIn(['agents', id, field]);
  else doc.setIn(['agents', id, field], want);
  return doc.toString({ lineWidth: 0 });
}

function spliceAgentField(source: string, agent: YAMLMap, field: string, text: string | null): string | null {
  const keyOf = (p: Pair): unknown => (isScalar(p.key) ? p.key.value : p.key);
  const i = agent.items.findIndex((p) => keyOf(p) === field);
  const pair = agent.items[i];
  if (text === null && !pair) return source; // nothing to remove
  if (pair) {
    const v = pair.value;
    if (!isNode(v) || !v.range || !isNode(pair.key) || !pair.key.range) return null;
    if (text !== null) return source.slice(0, v.range[0]) + text + source.slice(v.range[1]);
    if (agent.flow) {
      // `, costume: halo` goes (or `costume: halo, ` when it is the first of several).
      const prev = agent.items[i - 1];
      if (prev) {
        const pv = prev.value;
        if (!isNode(pv) || !pv.range) return null;
        return source.slice(0, pv.range[1]) + source.slice(v.range[1]);
      }
      const next = agent.items[i + 1];
      if (!next || !isNode(next.key) || !next.key.range) return null;
      return source.slice(0, pair.key.range[0]) + source.slice(next.key.range[0]);
    }
    // Block map: drop the field's line(s).
    const start = source.lastIndexOf('\n', pair.key.range[0] - 1) + 1;
    const eol = source.indexOf('\n', v.range[1]);
    return source.slice(0, start) + (eol === -1 ? '' : source.slice(eol + 1));
  }
  // A new field, after the last one.
  const last = agent.items[agent.items.length - 1];
  if (!last || !isNode(last.value) || !last.value.range || !isNode(last.key) || !last.key.range) return null;
  const end = last.value.range[1];
  if (agent.flow) return `${source.slice(0, end)}, ${field}: ${text}${source.slice(end)}`;
  const lineStart = source.lastIndexOf('\n', last.key.range[0] - 1) + 1;
  const indent = source.slice(lineStart, last.key.range[0]);
  if (!/^ +$/.test(indent)) return null;
  const eol = source.indexOf('\n', end);
  if (eol === -1) return `${source}\n${indent}${field}: ${text}\n`;
  return `${source.slice(0, eol + 1)}${indent}${field}: ${text}\n${source.slice(eol + 1)}`;
}

/**
 * Set (or with null, remove) one field of one agent in the user's deck.yaml, comments and
 * layout kept, validated as a whole before writing. Returns false when nothing changed.
 */
export function setAgentField(id: string, field: string, text: string | null, file = paths.deck): boolean {
  const source = readFileSync(file, 'utf8');
  const next = setAgentFieldInYaml(source, id, field, text);
  if (next === source) return false;
  parseDeck(next); // throws with the problems; nothing written
  if (isDeepStrictEqual(parse(next), parse(source))) return false;
  writeAtomic(file, next);
  return true;
}

/** Set one `theme:` value in deck.yaml (a line under the block-style theme map), validated. */
export function setThemeValue(name: string, value: string, file = paths.deck): void {
  const source = readFileSync(file, 'utf8');
  const lines = source.split('\n');
  const start = lines.findIndex((l) => /^theme:\s*$/.test(l));
  if (start < 0) throw new YamlEditError('deck.yaml has no block-style theme: section');
  let end = start + 1;
  while (end < lines.length && /^\s+\S/.test(lines[end]!)) end++;
  const at = lines.slice(start + 1, end).findIndex((l) => new RegExp(`^\\s+${name}:`).test(l));
  const line = `  ${name}: ${value}`;
  if (at >= 0) {
    const old = lines[start + 1 + at]!;
    const comment = /\s#.*$/.exec(old)?.[0] ?? '';
    lines[start + 1 + at] = line + comment;
  } else lines.splice(end, 0, line);
  const next = lines.join('\n');
  parseDeck(next);
  writeAtomic(file, next);
}

/**
 * Set one top-level scalar (`terminal: ghostty`) in deck.yaml, validated. An existing line
 * keeps its trailing comment; a missing key goes after the last top-level scalar line (the
 * settings block above `agents:`), so the comments around it are left alone.
 */
export function setTopValue(name: string, value: string, file = paths.deck): void {
  const source = readFileSync(file, 'utf8');
  const lines = source.split('\n');
  const line = `${name}: ${value}`;
  const at = lines.findIndex((l) => new RegExp(`^${name}:`).test(l));
  if (at >= 0) {
    const comment = /\s#.*$/.exec(lines[at]!)?.[0] ?? '';
    lines[at] = line + comment;
  } else {
    // Last `key: value` line at the top level (not a block opener like `theme:`).
    let last = -1;
    lines.forEach((l, i) => {
      if (/^[a-z_]+:\s*[^\s#]/.test(l)) last = i;
    });
    lines.splice(last + 1, 0, line);
  }
  const next = lines.join('\n');
  parseDeck(next);
  writeAtomic(file, next);
}
