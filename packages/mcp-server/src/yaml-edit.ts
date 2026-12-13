// Comment- and format-preserving edit of one `keys.<slot>` entry in deck.yaml.
// The Document API locates the node; only its source range is rewritten, so every
// other byte of the file (comments, spacing, quoting, long lines) stays as it was.
import { isDeepStrictEqual } from 'node:util';
import { Document, isMap, isNode, isScalar, parseDocument, type Pair, type YAMLMap } from 'yaml';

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
