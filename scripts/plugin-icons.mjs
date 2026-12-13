// Renders the plugin's manifest icons (category, plugin, action list, default key).
import { Resvg } from '@resvg/resvg-js';
import { writeFileSync } from 'node:fs';
const out = new URL('../packages/streamdeck-plugin/com.agentdeck.sdPlugin/imgs/', import.meta.url);
// A tiny 4-key grid glyph: the deck, in one colour.
const glyph = (size, color, bg) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24">
${bg ? `<rect width="24" height="24" fill="${bg}"/>` : ''}
<g fill="none" stroke="${color}" stroke-width="1.6"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/></g>
<rect x="13" y="13" width="7" height="7" rx="1.5" fill="#D97757"/></svg>`;
const icons = { category: [28, '#EDEDED'], action: [20, '#EDEDED'], plugin: [144, '#EDEDED', '#121216'], key: [72, '#3a3a40', '#050505'] };
for (const [name, [size, color, bg]] of Object.entries(icons)) {
  for (const [suffix, scale] of [['', 1], ['@2x', 2]]) {
    const png = new Resvg(glyph(size, color, bg), { fitTo: { mode: 'width', value: size * scale } }).render().asPng();
    writeFileSync(new URL(`${name}${suffix}.png`, out), png);
  }
}
console.log('icons written');
