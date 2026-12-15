/**
 * The New film dialog's facts and sums (card v08, 11 Dec 2026): the starting points, what each costs at the
 * network's current prices, the frame shapes, and the lines a picked file adds to the idea.
 * Pure functions: no flags, no React.
 */
import { formatUsd, joinFacts } from './format';
import { clipCost, lineCost, toCents, type VideoRate } from './studioPrices';

export type FilmShape = '16:9' | '9:16' | '1:1';

export type FilmStart = {
  id: string;
  name: string;
  /** The film's planned length. */
  seconds: number;
  shots: number;
  /** What else the plan includes ("voiceover", "captions"), or ''. */
  extra: string;
  /** The frame shape this start sets when it is picked. */
  shape: FilmShape;
};

export const FILM_STARTS: readonly FilmStart[] = [
  { id: 'launch', name: 'Launch film', seconds: 30, shots: 6, extra: '', shape: '16:9' },
  { id: 'explainer', name: 'Explainer', seconds: 60, shots: 10, extra: 'voiceover', shape: '16:9' },
  { id: 'ad', name: 'Vertical ad', seconds: 15, shots: 4, extra: 'captions', shape: '9:16' },
  { id: 'story', name: 'Short story', seconds: 45, shots: 8, extra: '', shape: '16:9' },
];

/** The line under a start's name: "60 s, 10 shots, voiceover". No frame shape: that has its own control. */
export function startFacts(start: FilmStart): string {
  return joinFacts([`${String(start.seconds)} s`, `${String(start.shots)} ${start.shots === 1 ? 'shot' : 'shots'}`, start.extra]);
}

/** What the agent is told about the picked start: "Launch film (30 s, 6 shots)". '' when none is picked. */
export function startBrief(start: FilmStart | null): string {
  return start ? `${start.name} (${startFacts(start)})` : '';
}

/** A clip sits between each pair of shots, and together the clips fill the film's length. */
export function startClips(start: FilmStart): { count: number; seconds: number } {
  const count = Math.max(0, start.shots - 1);
  return { count, seconds: count > 0 ? start.seconds / count : 0 };
}

/**
 * What a start costs at the live prices: one picture per shot plus its clips, each line rounded to cents as a
 * quote does. Null when a price it needs cannot be read, and then nothing is shown.
 */
export function startEstimate(start: FilmStart, pictureUsd: number | null, rate: VideoRate | null): number | null {
  const pictures = lineCost(pictureUsd, start.shots);
  const clips = startClips(start);
  const video = clips.count > 0 ? clipCost(rate, clips.seconds, clips.count) : 0;
  if (pictures === null || video === null) return null;
  return toCents(pictures + video);
}

/** "about $6.24". Under a cent reads "under $0.01"; with no figure there is no label. */
export function estimateLabel(value: number | null): string | null {
  if (value === null) return null;
  return value > 0 && value < 0.01 ? formatUsd(value) : `about ${formatUsd(value)}`;
}

/** The tooltip on an estimate. */
export function estimateHint(pictureModel: string, clipModel: string): string {
  return `Estimate at current network prices for ${pictureModel} and ${clipModel}. The plan gives the exact price of each item.`;
}

export const FRAME_SHAPES: readonly { value: FilmShape; label: string; use: string }[] = [
  { value: '16:9', label: '16:9 wide', use: 'For X and YouTube' },
  { value: '9:16', label: '9:16 tall', use: 'For Reels and TikTok' },
  { value: '1:1', label: '1:1 square', use: 'For square feed posts' },
];

/** The line under the frame shape control. The second sentence only where export can make the other shapes. */
export function shapeHelp(shape: FilmShape, canReframe: boolean): string {
  const use = FRAME_SHAPES.find((entry) => entry.value === shape)?.use ?? '';
  return canReframe && use !== '' ? `${use}. You can export the other shapes later.` : use;
}

/** Where an arrow key (or Home, End) moves a radio group's choice, wrapping at the ends. Null for other keys. */
export function radioStep(index: number, key: string, count: number): number | null {
  if (count <= 0) return null;
  if (key === 'ArrowRight' || key === 'ArrowDown') return index < 0 ? 0 : (index + 1) % count;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return index < 0 ? count - 1 : (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

/** How a picked file is written into the idea, so the agent can open it. */
export const FILE_LINE = 'Use this file: ';

/** The most files one idea carries. */
export const MAX_FILES = 6;

/** The file paths already written into the idea. */
export function fileLines(idea: string): string[] {
  return idea
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith(FILE_LINE))
    .map((line) => line.slice(FILE_LINE.length).trim())
    .filter((path) => path !== '');
}

/**
 * The idea with one "Use this file: <path>" line added per new path. A path already there is not added twice,
 * and no more than `max` are kept. Returns the idea as it was when nothing was added.
 */
export function addFileLines(idea: string, paths: readonly string[], max: number = MAX_FILES): string {
  const have = fileLines(idea);
  let next = idea.replace(/\s+$/, '');
  let added = false;
  for (const raw of paths) {
    const path = raw.trim();
    if (path === '' || have.includes(path) || have.length >= max) continue;
    have.push(path);
    next = `${next}${next === '' ? '' : '\n'}${FILE_LINE}${path}`;
    added = true;
  }
  return added ? next : idea;
}

/** True when this app's File objects say where they are on disk (Electron's File.path, gone from Electron 32). */
export function filePathsReadable(prototype: object | null | undefined): boolean {
  return prototype !== null && prototype !== undefined && 'path' in prototype;
}

/**
 * Where a picked file is on this Mac: from the caller's reader when it has one (Electron's
 * webUtils.getPathForFile), else from File.path. Null when neither says.
 */
export function pickedFilePath<T extends object>(file: T, pathOf?: (file: T) => string | null): string | null {
  if (pathOf) {
    try {
      const given: unknown = pathOf(file);
      if (typeof given === 'string' && given !== '') return given;
    } catch {
      // The reader could not say: File.path is tried next.
    }
  }
  const own: unknown = Reflect.get(file, 'path');
  return typeof own === 'string' && own !== '' ? own : null;
}
