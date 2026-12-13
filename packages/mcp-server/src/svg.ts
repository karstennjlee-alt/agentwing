// Strict allow-list checks for user/agent-supplied key SVGs. The SVG is only ever
// rasterised by resvg (no scripting, no network), but it is also a file in
// ~/.agentdeck that other tools may open, so anything active or external is refused.

export const MAX_SVG_BYTES = 200 * 1024;

/** Returns a list of problems; an empty list means the SVG is acceptable. */
export function svgProblems(svg: string): string[] {
  const problems: string[] = [];
  const bytes = Buffer.byteLength(svg, 'utf8');
  if (bytes > MAX_SVG_BYTES) problems.push(`SVG is ${bytes} bytes; the limit is ${MAX_SVG_BYTES}`);

  const body = svg.replace(/^﻿/, '').trim();
  if (!/^(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(body)) problems.push('must start with an <svg> element');
  if (!/<\/svg>\s*$/i.test(body)) problems.push('must end with </svg>');

  const banned: [RegExp, string][] = [
    [/<\s*script/i, '<script> is not allowed'],
    [/<\s*foreignObject/i, '<foreignObject> is not allowed'],
    [/<\s*(iframe|embed|object|audio|video|canvas|handler|listener)\b/i, 'embedded/active elements are not allowed'],
    [/<!\s*(DOCTYPE|ENTITY)/i, 'DOCTYPE/ENTITY declarations are not allowed'],
    [/[\s"'/]on[a-z]+\s*=/i, 'event handler (on*) attributes are not allowed'],
    [/javascript\s*:/i, 'javascript: URIs are not allowed'],
    [/@import/i, 'CSS @import is not allowed'],
    [/url\(\s*(?!['"]?#)/i, 'url(...) may only reference #fragments'],
    [/attributeName\s*=\s*["']?\s*(xlink:)?href/i, 'animating href is not allowed'],
    [/attributeName\s*=\s*["']?\s*on/i, 'animating event handlers is not allowed'],
  ];
  for (const [re, msg] of banned) if (re.test(body)) problems.push(msg);

  // Every href / xlink:href must be a same-document fragment or an inline PNG/JPEG.
  const hrefRe = /(?:^|[\s"'])((?:[a-z]+:)?href)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  for (const m of body.matchAll(hrefRe)) {
    const value = (m[3] ?? m[4] ?? m[5] ?? '').trim();
    const ok = /^#[A-Za-z_][\w.-]*$/.test(value) || /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=\s]*$/.test(value);
    if (!ok) problems.push(`${m[1]}="${value.slice(0, 40)}${value.length > 40 ? '…' : ''}" is not a #fragment or data:image/(png|jpeg) URI`);
  }
  // A src attribute has no meaning in SVG; refuse it rather than reason about it.
  if (/[\s"']src\s*=/i.test(body)) problems.push('src attributes are not allowed');
  return [...new Set(problems)];
}
