// Icon sources: macOS app icons (extracted from the installed app and cached), simple-icons
// brand marks, and user files. Local overrides in ~/.agentdeck/brands and custom-icons win.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expandHome, paths } from '@agentdeck/core';

// Finder and a few other system apps live in CoreServices, not in an Applications folder.
const APP_DIRS = ['/Applications', '/Applications/Utilities', '/System/Applications', '/System/Applications/Utilities', '/System/Library/CoreServices', '/System/Library/CoreServices/Applications', `${process.env.HOME}/Applications`];

// Draws the app's Finder icon into a fixed-size bitmap and writes a PNG. AppKit picks the
// right representation, so this works for .icns and Assets.car apps alike.
const JXA_APP_ICON = `
ObjC.import('AppKit');
function run(argv) {
  const [path, out, sizeStr] = argv; const size = Number(sizeStr);
  const img = $.NSWorkspace.sharedWorkspace.iconForFile(path);
  const rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(
    null, size, size, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0);
  $.NSGraphicsContext.saveGraphicsState;
  $.NSGraphicsContext.setCurrentContext($.NSGraphicsContext.graphicsContextWithBitmapImageRep(rep));
  img.drawInRectFromRectOperationFraction($.NSMakeRect(0, 0, size, size), $.NSZeroRect, $.NSCompositingOperationCopy, 1.0);
  $.NSGraphicsContext.restoreGraphicsState;
  rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $()).writeToFileAtomically(out, true);
}`;

const found = new Map<string, string | null>();

export function findApp(name: string): string | null {
  for (const dir of APP_DIRS) {
    const p = join(dir, `${name}.app`);
    if (existsSync(p)) return p;
  }
  // Anywhere else (an app in a subfolder, like /Applications/Adobe …/X.app): ask Spotlight once.
  if (found.has(name)) return found.get(name)!;
  let hit: string | null = null;
  if (/^[\w .&+()-]+$/.test(name)) {
    try {
      const out = execFileSync('/usr/bin/mdfind', [`kMDItemContentType == 'com.apple.application-bundle' && kMDItemFSName == '${name}.app'c`], { timeout: 3000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      hit = out.split('\n').find((p) => p.startsWith('/') && !p.includes('/Library/Caches/') && existsSync(p)) ?? null;
    } catch {
      hit = null;
    }
  }
  found.set(name, hit);
  return hit;
}

const dataUri = (file: string): string =>
  `data:${file.endsWith('.svg') ? 'image/svg+xml' : 'image/png'};base64,${readFileSync(file).toString('base64')}`;

/** First existing file among name.(png|svg) in dir. */
function firstOf(dir: string, name: string): string | null {
  for (const ext of ['png', 'svg']) {
    const p = join(dir, `${name}.${ext}`);
    if (existsSync(p)) return p;
  }
  return null;
}

/** A local override for a slot (custom-icons/key-NN) or a named asset (brands/<name>). */
export function override(name: string): string | null {
  const file = firstOf(paths.customIcons, name) ?? firstOf(paths.brands, name);
  return file ? dataUri(file) : null;
}

export function appIcon(app: string): string | null {
  const local = override(`app-${app}`);
  if (local) return local;
  const appPath = findApp(app);
  if (!appPath) return null;
  const dir = join(paths.cache, 'apps');
  mkdirSync(dir, { recursive: true });
  const out = join(dir, `${app}.png`);
  if (!existsSync(out)) {
    try {
      execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', JXA_APP_ICON, appPath, out, '256'], { stdio: 'ignore' });
    } catch {
      return null;
    }
  }
  return existsSync(out) ? dataUri(out) : null;
}

type SimpleIcon = { slug: string; path: string; hex: string; title: string };
let simpleIcons: SimpleIcon[] | null = null;

export function simpleIcon(slug: string): SimpleIcon | null {
  simpleIcons ??= Object.values(createRequire(import.meta.url)('simple-icons') as Record<string, SimpleIcon>);
  return simpleIcons.find((i) => i.slug === slug) ?? null;
}

/** Resolve an `icon:` value from deck.yaml to an embeddable image or a vector path. */
export function resolveIcon(spec: string): { image: string } | { path: string; hex: string } | null {
  const [kind, ...rest] = spec.split(':');
  const value = rest.join(':');
  if (kind === 'app') {
    const image = appIcon(value);
    return image ? { image } : null;
  }
  if (kind === 'si') {
    const local = override(value);
    if (local) return { image: local };
    const icon = simpleIcon(value);
    return icon ? { path: icon.path, hex: `#${icon.hex}` } : null;
  }
  if (kind === 'file') {
    const file = expandHome(value);
    return existsSync(file) ? { image: dataUri(file) } : null;
  }
  return null;
}
