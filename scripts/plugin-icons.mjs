// Renders the plugin's manifest icons: category, plugin, the default key image, and one
// list icon per action (white line glyphs on a 24-unit grid, as Stream Deck expects).
import { Resvg } from '@resvg/resvg-js';
import { mkdirSync, writeFileSync } from 'node:fs';
const out = new URL('../packages/streamdeck-plugin/com.agentdeck.sdPlugin/imgs/', import.meta.url);
mkdirSync(new URL('actions/', out), { recursive: true });

const svg = (size, body, bg) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24">
${bg ? `<rect width="24" height="24" fill="${bg}"/>` : ''}${body}</svg>`;
const line = (c) => `fill="none" stroke="${c}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"`;

// The deck: a tiny 4-key grid, one key lit in Claude orange.
const grid = (c) => `<g ${line(c)}><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/></g>
<rect x="13" y="13" width="7" height="7" rx="1.5" fill="#D97757"/>`;
// A pixel crab (the AgentDeck mascot), 13×8 cells scaled into the box.
const CRAB = ['...XXXXXXX...', '..XXXXXXXXX..', '..XX.XXX.XX..', 'XXXX.XXX.XXXX', 'XXXXXXXXXXXXX', '..XXXXXXXXX..', '..XXXXXXXXX..', '..X.X...X.X..'];
const crab = (c) => CRAB.flatMap((row, y) => [...row].map((ch, x) => (ch === 'X' ? `<rect x="${2.25 + x * 1.5}" y="${6 + y * 1.5}" width="1.5" height="1.5" fill="${c}"/>` : ''))).join('');

const GLYPHS = {
  session: crab,
  approve: (c) => `<circle cx="12" cy="12" r="8.5" ${line(c)}/><path d="M8 12.2l2.8 2.8L16.2 9.4" ${line(c)}/>`,
  esc: (c) => `<rect x="3" y="6.5" width="18" height="11" rx="2.5" ${line(c)}/><text x="12" y="14.6" font-family="Helvetica Neue" font-weight="bold" font-size="6.4" fill="${c}" text-anchor="middle">esc</text>`,
  send: (c) => `<rect x="3" y="5" width="18" height="14" rx="2.5" ${line(c)}/><path d="M7 10l2.5 2-2.5 2M12 15h5" ${line(c)}/>`,
  app: (c) => `<g ${line(c)}><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></g>`,
  url: (c) => `<g ${line(c)}><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.6 5.2 3.6 8.5s-1 6.1-3.6 8.5c-2.6-2.4-3.6-5.2-3.6-8.5s1-6.1 3.6-8.5z"/></g>`,
  shortcut: (c) => `<path d="M13.5 3L5.5 13.5h6L10.5 21l8-10.5h-6z" ${line(c)}/>`,
  slot: grid,
};

const write = (name, size, body, bg) => {
  for (const [suffix, k] of [['', 1], ['@2x', 2]]) {
    const png = new Resvg(svg(size, body, bg), {
      fitTo: { mode: 'width', value: size * k },
      font: { fontFiles: ['/System/Library/Fonts/HelveticaNeue.ttc'], loadSystemFonts: false },
    }).render().asPng();
    writeFileSync(new URL(`${name}${suffix}.png`, out), png);
  }
};

write('category', 28, grid('#EDEDED'));
write('action', 20, grid('#EDEDED'));
write('plugin', 144, grid('#EDEDED'), '#121216');
write('key', 72, grid('#3a3a40'), '#050505');
for (const [name, g] of Object.entries(GLYPHS)) write(`actions/${name}`, 20, g('#EDEDED'));
console.log('icons written');
