/**
 * Studio test features (internal build, 7 Dec 2026). Each improvement sits behind its own flag so it can be
 * shown, approved and tested one at a time. Nothing here is on unless a flag turns it on.
 *
 * Turn flags on with `?next=controls,quote` (or `?next=all`) in the URL, or with the localStorage key
 * `antseed:studioNext` (same format). The Studio "…" menu lists them in a test build.
 */
export const STUDIO_NEXT_FLAGS = [
  'controls',
  'quote',
  'progress',
  'takes',
  'camera',
  'plan',
  'timeline',
  'sound',
  'text',
  'export',
  'cast',
  'editclip',
  'look',
  'auto',
  'design',
] as const;

export type StudioNextFlag = (typeof STUDIO_NEXT_FLAGS)[number];

export const STUDIO_NEXT_LABELS: Record<StudioNextFlag, string> = {
  controls: 'Settings under the preview',
  quote: 'Quote card in chat',
  progress: 'Progress while a clip is made',
  takes: 'Takes side by side',
  camera: 'Camera moves',
  plan: 'Idea to shot plan',
  timeline: 'Timeline with lanes',
  sound: 'Sound, music and voice',
  text: 'Titles and captions',
  export: 'Export for X, Reels and Square',
  cast: 'Cast that stays the same',
  editclip: 'Change a clip by typing',
  look: 'Film look',
  auto: 'Auto access in chat',
  design: 'New design (11 Dec review)',
};

const STORAGE_KEY = 'antseed:studioNext';

/**
 * A test build is started with `VITE_STUDIO_NEXT=all` (or a list): those features start on, and the Studio "…"
 * menu lists every feature with a switch. A normal build has none of this.
 */
const BUILD_DEFAULT: string = (import.meta.env?.['VITE_STUDIO_NEXT'] as string | undefined) ?? '';

export function studioTestBuild(): boolean {
  return BUILD_DEFAULT.trim() !== '';
}

function readRaw(): string {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get('next');
    if (fromUrl !== null) return fromUrl;
    return window.localStorage.getItem(STORAGE_KEY) ?? BUILD_DEFAULT;
  } catch {
    return BUILD_DEFAULT;
  }
}

function parse(raw: string): Set<StudioNextFlag> {
  const words = raw.split(',').map((word) => word.trim()).filter(Boolean);
  if (words.includes('all')) return new Set(STUDIO_NEXT_FLAGS);
  return new Set(words.filter((word): word is StudioNextFlag => (STUDIO_NEXT_FLAGS as readonly string[]).includes(word)));
}

let flags = parse(readRaw());

export function studioNext(flag: StudioNextFlag): boolean {
  return flags.has(flag);
}

export function studioNextAny(): boolean {
  return flags.size > 0;
}

export function studioNextFlags(): StudioNextFlag[] {
  return STUDIO_NEXT_FLAGS.filter((flag) => flags.has(flag));
}

/** Test builds only: turn one feature on or off, then reload the Studio view. */
export function setStudioNext(flag: StudioNextFlag, on: boolean): void {
  const next = new Set(flags);
  if (on) next.add(flag);
  else next.delete(flag);
  flags = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, [...next].join(','));
  } catch {
    // Storage off: the change lasts until the app reloads.
  }
}

/** A demo state for screenshots and the test build, from `?demo=` (for example `progress`, `export`, `cast`). */
export function studioDemo(): Set<string> {
  try {
    const raw = new URLSearchParams(window.location.search).get('demo') ?? '';
    return new Set(raw.split(',').map((word) => word.trim()).filter(Boolean));
  } catch {
    return new Set();
  }
}
