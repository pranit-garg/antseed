/**
 * Pure logic for card v09 (Sound, Library and Export panels): how the Library groups a film's files, and the
 * words and sums the Sound and Export panels show. No React, no flags.
 */
import { anchorName, clipName, type StudioLibraryItem, type StudioTrack } from '../../../../../shared/studio-track.js';
import { formatUsd } from './format';

export type LibraryFilter = 'all' | 'pictures' | 'clips' | 'exports';

export const LIBRARY_FILTERS: ReadonlyArray<{ value: LibraryFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'pictures', label: 'Pictures' },
  { value: 'clips', label: 'Clips' },
  { value: 'exports', label: 'Exports' },
];

export type LibraryTile = {
  file: string;
  kind: 'image' | 'video';
  /** "Version 2", "Take 1": never a file name. */
  caption: string;
  inUse: boolean;
  /** A clip's length, for its badge. */
  seconds: number | null;
  /** The file's own name, for the tooltip. */
  name: string;
};

export type LibraryGroup = {
  key: string;
  name: string;
  count: string;
  /** The shot or clip a tile of this group can be put in use for; null for files that belong to none. */
  target: { anchor: string; clip: boolean } | null;
  tiles: LibraryTile[];
};

function countOf(n: number, one: string, many: string): string {
  return `${String(n)} ${n === 1 ? one : many}`;
}

/** Newest first, with the one in use at the front. */
function inUseFirst(tiles: LibraryTile[]): LibraryTile[] {
  return [...tiles].reverse().sort((a, b) => Number(b.inUse) - Number(a.inUse));
}

/** The library as groups: each shot's pictures, each clip's takes, then files that belong to neither. Exports show only under Exports. */
export function groupLibrary(items: readonly StudioLibraryItem[], track: StudioTrack, filter: LibraryFilter): LibraryGroup[] {
  const byFile = new Map(items.map((item) => [item.file, item] as const));
  const isExport = (item: StudioLibraryItem) => item.status === 'export' || track.exports.includes(item.file);
  if (filter === 'exports') {
    const tiles = items.filter(isExport).map((item, index): LibraryTile => ({ file: item.file, kind: item.kind, caption: `Export ${String(index + 1)}`, inUse: false, seconds: null, name: item.label }));
    return tiles.length > 0 ? [{ key: 'exports', name: 'Exports', count: countOf(tiles.length, 'file', 'files'), target: null, tiles }] : [];
  }
  const groups: LibraryGroup[] = [];
  const placed = new Set<string>();
  for (const anchor of track.anchors) {
    const files = [...new Set([...anchor.earlier, ...(anchor.image ? [anchor.image] : [])])].filter((file) => byFile.get(file)?.kind === 'image');
    files.forEach((file) => placed.add(file));
    if (files.length === 0 || filter === 'clips') continue;
    groups.push({
      key: anchor.id,
      name: anchorName(track, anchor.id),
      count: countOf(files.length, 'version', 'versions'),
      target: { anchor: anchor.id, clip: false },
      tiles: inUseFirst(files.map((file, index): LibraryTile => ({ file, kind: 'image', caption: `Version ${String(index + 1)}`, inUse: file === anchor.image, seconds: null, name: byFile.get(file)?.label ?? file }))),
    });
  }
  for (const anchor of track.anchors) {
    const clip = anchor.clip;
    if (!clip) continue;
    const versions = clip.versions.filter((version) => byFile.get(version.file)?.kind === 'video');
    versions.forEach((version) => placed.add(version.file));
    if (versions.length === 0 || filter === 'pictures') continue;
    groups.push({
      key: clip.id,
      name: clipName(track, anchor.id),
      count: countOf(versions.length, 'take', 'takes'),
      target: { anchor: anchor.id, clip: true },
      tiles: inUseFirst(versions.map((version, index): LibraryTile => ({ file: version.file, kind: 'video', caption: `Take ${String(index + 1)}`, inUse: version.file === clip.use, seconds: version.seconds, name: byFile.get(version.file)?.label ?? version.file }))),
    });
  }
  const others = items
    .filter((item) => !placed.has(item.file) && !isExport(item) && (filter === 'all' || (filter === 'pictures') === (item.kind === 'image')))
    .map((item, index): LibraryTile => ({ file: item.file, kind: item.kind, caption: `File ${String(index + 1)}`, inUse: item.status === 'in-use', seconds: null, name: item.label }));
  if (others.length > 0) groups.push({ key: 'others', name: 'Other files', count: countOf(others.length, 'file', 'files'), target: null, tiles: others });
  return groups;
}

/** When a file was made and what it cost, where the film recorded it. */
export function libraryMade(track: StudioTrack, file: string): { at: number | null; usd: number | null } {
  const entry = [...track.delivered].reverse().find((candidate) => candidate.delivery.file === file);
  if (entry) return { at: entry.at > 0 ? entry.at : null, usd: entry.delivery.usd };
  for (const anchor of track.anchors) {
    const version = anchor.clip?.versions.find((candidate) => candidate.file === file);
    if (version) return { at: version.addedAt > 0 ? version.addedAt : null, usd: null };
  }
  return { at: null, usd: null };
}

/** How long the words take to say: the voice file's own length when known, else about 15 characters a second. */
export function speechSeconds(characters: number, known: number | null): number {
  return Math.round((known ?? characters / 15) * 10) / 10;
}

/** A short voiceover's price in words ("under $0.01"); null when the catalog's number gives no such answer, and then no figure is shown. */
export function voicePriceWords(characters: number, per1k: number): string | null {
  const cost = (characters / 1000) * per1k;
  return cost > 0 && cost < 0.01 ? formatUsd(cost) : null;
}

/** "Cinematic Electronic (BerryDeep, Pixabay).mp3" reads as the track name and who it is by. */
export function musicNames(label: string): { title: string; by: string | null } {
  const plain = label.replace(/\.[a-z0-9]{2,5}$/i, '').trim();
  const match = /^(.*?)\s*\(([^,)]+)/.exec(plain);
  const title = match?.[1]?.trim();
  const by = match?.[2]?.trim();
  return title ? { title, by: by || null } : { title: plain, by: null };
}

/** The clips the film has room for, and how many of them are not made yet. */
export function draftCounts(track: StudioTrack): { missing: number; total: number } {
  const slots = track.anchors.filter((anchor, index) => anchor.clip !== null && index < track.anchors.length - 1);
  return { missing: slots.filter((anchor) => !anchor.clip?.use).length, total: slots.length };
}

export function draftTitle(missing: number, total: number): string {
  return `${String(missing)} of ${String(total)} ${total === 1 ? 'clip is' : 'clips are'} not made yet`;
}

export function exportTitle(draft: boolean): string {
  return draft ? 'Export a draft' : 'Export the film';
}

export function exportButtonLabel(draft: boolean, files: number): string {
  if (draft) return files <= 1 ? 'Export draft' : `Export ${String(files)} drafts`;
  return files <= 1 ? 'Export 1 file' : `Export ${String(files)} files`;
}
