import { createHash, randomUUID } from 'node:crypto';
import { constants, type Dirent } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseAudioPath, STUDIO_BOARD_FILE, STUDIO_MEDIA_TOOLS_MISSING, studioBoardFiles, studioMediaKind, type StudioBoard, type StudioJob } from '../../shared/studio.js';
import {
  addStudioExport,
  anchorName,
  clipName,
  applyStudioDelivery,
  applyTrackEdit,
  emptyStudioTrack,
  exportCheck,
  filmSpans,
  isStudioAgentEditRequest,
  isUserOnlyStudioEdit,
  libraryUseOf,
  MAX_INGESTED,
  parseStudioAgentEdit,
  parseStudioDelivery,
  parseStudioTrack,
  STUDIO_ASPECT_RATIOS,
  STUDIO_DELIVERIES_DIR,
  STUDIO_END_CARD_SECONDS,
  STUDIO_EXPORT_SIZES,
  STUDIO_TRACK_FILE,
  trackFromBoard,
  TrackEditError,
  undoTo,
  voiceCaptionLines,
  type IngestRecord,
  type StudioDelivery,
  type StudioEditResult,
  type StudioExportOptions,
  type StudioLibraryItem,
  type StudioTextPictures,
  type StudioTrack,
  type TrackEdit,
  type TrackFiles,
} from '../../shared/studio-track.js';
import { createSerialQueue } from '../serial-queue.js';

const run = promisify(execFile);
const queue = createSerialQueue();

const HISTORY_FILE = 'track.history.json';
/** The states Undo stepped back from, newest last; any other change to the track clears it. */
const REDO_FILE = 'track.redo.json';
const HISTORY_LIMIT = 30;
const MAX_TRACK_BYTES = 2 * 1024 * 1024;
const MAX_HISTORY_BYTES = MAX_TRACK_BYTES * 4;
const MAX_LIBRARY_FILES = 2000;
const SKIPPED_DIRS = new Set([STUDIO_DELIVERIES_DIR, 'node_modules']);

/** The project folder, refused when it is a link or resolves outside the Studio folder. */
export async function studioFolder(id: string, root: string): Promise<string> {
  const dir = path.join(root, id);
  if ((await lstat(dir)).isSymbolicLink() || await realpath(dir) !== path.join(await realpath(root), id)) throw new Error('Invalid project folder');
  return dir;
}

async function exists(file: string): Promise<boolean> {
  return lstat(file).then(() => true, () => false);
}

async function readJson(file: string, max: number): Promise<unknown> {
  const info = await lstat(file);
  if (!info.isFile() || info.size > max) throw new Error(`${path.basename(file)} is not readable`);
  return JSON.parse(await readFile(file, 'utf8')) as unknown;
}

async function writeAtomic(dir: string, name: string, content: string): Promise<void> {
  const tmp = path.join(dir, `.${randomUUID()}.tmp`);
  await writeFile(tmp, content, { flag: 'wx', mode: 0o600 });
  await rename(tmp, path.join(dir, name));
}

export const STUDIO_TRACK_TOO_LARGE = 'This change was not saved: the track would grow past the 2 MB the app can read back. Remove shots you no longer need, then try again.';

class TrackTooLargeError extends TrackEditError {}

/** track.json as it is written, refused when a read would not take it back, so the file on disk stays the last track that fits. */
function trackJson(track: StudioTrack): string {
  const json = `${JSON.stringify(track, null, 2)}\n`;
  if (Buffer.byteLength(json) > MAX_TRACK_BYTES) throw new TrackTooLargeError(STUDIO_TRACK_TOO_LARGE);
  return json;
}

/** The newest snapshots, at most HISTORY_LIMIT, that fit the size readHistory takes; the oldest go first. */
function historyJson(snapshots: unknown[]): string {
  const kept: string[] = [];
  let bytes = '[]\n'.length;
  for (let index = snapshots.length - 1; index >= 0 && kept.length < HISTORY_LIMIT; index -= 1) {
    const entry = JSON.stringify(snapshots[index]);
    const size = Buffer.byteLength(entry) + (kept.length > 0 ? 1 : 0);
    if (bytes + size > MAX_HISTORY_BYTES) break;
    kept.push(entry);
    bytes += size;
  }
  return `[${kept.reverse().join(',')}]\n`;
}

export async function readStudioTrack(dir: string): Promise<StudioTrack | null> {
  try {
    return parseStudioTrack(await readJson(path.join(dir, STUDIO_TRACK_FILE), MAX_TRACK_BYTES));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/** Whether Undo has a step to go back to. */
export async function studioCanUndo(dir: string): Promise<boolean> {
  return (await readHistory(dir)).length > 0;
}

async function readHistory(dir: string): Promise<unknown[]> {
  try {
    const raw = await readJson(path.join(dir, HISTORY_FILE), MAX_HISTORY_BYTES);
    return Array.isArray(raw) ? raw.slice(-HISTORY_LIMIT) : [];
  } catch {
    return [];
  }
}

async function saveTrack(dir: string, track: StudioTrack, previous: StudioTrack | null): Promise<void> {
  const json = trackJson(track);
  if (previous) await writeAtomic(dir, HISTORY_FILE, historyJson([...await readHistory(dir), previous]));
  await writeAtomic(dir, STUDIO_TRACK_FILE, json);
  // Any change other than Undo or Redo (an edit, a delivery) ends what Redo can bring back.
  await clearRedo(dir);
}

/** Whether Redo has a step to bring back. */
export async function studioCanRedo(dir: string): Promise<boolean> {
  return (await readRedo(dir)).length > 0;
}

async function readRedo(dir: string): Promise<unknown[]> {
  try {
    const raw = await readJson(path.join(dir, REDO_FILE), MAX_HISTORY_BYTES);
    return Array.isArray(raw) ? raw.slice(-HISTORY_LIMIT) : [];
  } catch {
    return [];
  }
}

async function clearRedo(dir: string): Promise<void> {
  await rm(path.join(dir, REDO_FILE), { force: true });
}

/** A file inside the project folder, by its project path: its real path and time, or null when it is missing or leads outside the folder. */
export async function resolveProjectFile(dir: string, relative: string): Promise<{ file: string; name: string; modifiedAt: number } | null> {
  try {
    const [realDir, realFile] = await Promise.all([realpath(dir), realpath(path.join(dir, relative))]);
    const within = path.relative(realDir, realFile);
    if (!within || within.startsWith('..') || path.isAbsolute(within)) return null;
    const info = await stat(realFile);
    return info.isFile() ? { file: realFile, name: within.split(path.sep).join('/'), modifiedAt: info.mtimeMs } : null;
  } catch {
    return null;
  }
}

/** Every file the track uses, used or exported, and the files an edit, a delivery or a storyboard names. */
function namedFiles(track: StudioTrack | null, extra: readonly unknown[]): string[] {
  const used = track ? libraryUseOf(track) : null;
  const sound = track ? [track.sound.music, track.sound.voice?.file].filter((file): file is string => typeof file === 'string') : [];
  return [...(used?.inUse ?? []), ...(used?.earlier ?? []), ...(track?.exports ?? []), ...sound, ...extra.filter((file): file is string => typeof file === 'string')];
}

/**
 * The library scan stops at its depth and count limits, so it never decides that a file is missing:
 * each file the track or a request names that the scan did not reach is looked up on its own.
 */
async function addNamedFiles(dir: string, media: Map<string, number>, files: readonly string[]): Promise<void> {
  for (const file of new Set(files)) {
    if (media.has(file) || (!studioMediaKind(file) && !parseAudioPath(file))) continue;
    const found = await resolveProjectFile(dir, file);
    // Only under its own name, as the scan lists it: a folder that ignores case or a link would give one file two names.
    if (found?.name === file) media.set(file, found.modifiedAt);
  }
}

/** The scanned media, with every file the track names that the scan did not reach, so the library lists all of them. */
export async function addTrackFiles(dir: string, media: Map<string, number>, track: StudioTrack | null): Promise<void> {
  await addNamedFiles(dir, media, namedFiles(track, []));
}

/** Every picture and video in the project folder, so nothing made for the project is ever out of reach. */
export async function scanStudioMedia(dir: string): Promise<Map<string, number>> {
  const found = new Map<string, number>();
  const walk = async (relative: string, depth: number): Promise<void> => {
    if (depth > 3 || found.size >= MAX_LIBRARY_FILES) return;
    let entries: Dirent[];
    try {
      entries = await readdir(path.join(dir, relative), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || found.size >= MAX_LIBRARY_FILES) continue;
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name)) await walk(child, depth + 1);
      } else if (entry.isFile() && studioMediaKind(entry.name)) {
        try {
          found.set(child, Math.floor((await stat(path.join(dir, child))).mtimeMs));
        } catch {
          // Gone between the listing and the stat.
        }
      }
    }
  };
  await walk('', 0);
  return found;
}

export function studioLibrary(track: StudioTrack | null, media: Map<string, number>): StudioLibraryItem[] {
  const use = track ? libraryUseOf(track) : { inUse: new Set<string>(), earlier: new Set<string>() };
  const exports = new Set(track?.exports ?? []);
  return [...media.entries()]
    // Sound files (music, the voiceover) are the Sound panel's, not the picture library's.
    .filter(([file]) => studioMediaKind(file) !== null)
    .map(([file, version]): StudioLibraryItem => ({
      file,
      kind: studioMediaKind(file)!,
      label: track?.labels[file] ?? path.posix.basename(file),
      version,
      status: use.inUse.has(file) ? 'in-use' : exports.has(file) ? 'export' : use.earlier.has(file) ? 'earlier' : 'unused',
    }))
    .sort((left, right) => right.version - left.version);
}

/** Whether `ffmpeg` and `ffprobe` both run from PATH. The desktop does not ship them; trim and export need them. */
export async function detectStudioMediaTools(): Promise<boolean> {
  const runs = (command: string) => run(command, ['-version'], { timeout: 10_000 }).then(() => true, () => false);
  const [ffmpeg, ffprobe] = await Promise.all([runs('ffmpeg'), runs('ffprobe')]);
  return ffmpeg && ffprobe;
}

let mediaTools: Promise<boolean> | null = null;

/** detectStudioMediaTools, checked once per launch. */
export function studioMediaTools(): Promise<boolean> {
  mediaTools ??= detectStudioMediaTools();
  return mediaTools;
}

/** ffmpeg, with a missing executable reported as the reason instead of ENOENT. */
async function ffmpeg(args: string[], options: { timeout: number; maxBuffer?: number }): Promise<void> {
  try {
    await run('ffmpeg', args, options);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new TrackEditError(STUDIO_MEDIA_TOOLS_MISSING);
    throw error;
  }
}

/** The video's length, or null when it cannot be read (ffprobe missing, or not a video it knows). */
async function probeSeconds(file: string): Promise<number | null> {
  try {
    // Only the file itself: a seller made it, and a file can ask for other files or the network.
    const { stdout } = await run('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file', ...inputFormat(file), '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { timeout: 20_000 });
    const value = Number(stdout.trim());
    return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null;
  } catch {
    return null;
  }
}

async function mediaDir(dir: string, sub: string): Promise<string> {
  const target = path.join(dir, sub);
  await mkdir(target, { recursive: true });
  if (await realpath(target) !== path.join(await realpath(dir), sub)) throw new Error('Invalid media folder');
  return target;
}

function inputFormat(file: string): string[] {
  const extension = path.extname(file).toLowerCase();
  if (extension === '.webm') return ['-f', 'matroska'];
  if (['.mp4', '.m4v', '.mov'].includes(extension)) return ['-f', 'mov'];
  return [];
}

async function saveFrame(dir: string, video: string, at: number): Promise<string> {
  await mediaDir(dir, 'frames');
  const relative = `frames/${randomUUID()}.png`;
  // The frame on screen at `at`; at the very end of a clip there is none, so step back to the last one.
  for (const seek of [at, at - 0.05, at - 0.2]) {
    await ffmpeg(['-nostdin', '-v', 'error', '-protocol_whitelist', 'file', '-ss', Math.max(0, seek).toFixed(3), ...inputFormat(video), '-i', path.join(dir, video), '-frames:v', '1', '-y', path.join(dir, relative)], { timeout: 60_000 });
    try {
      if ((await stat(path.join(dir, relative))).size > 0) return relative;
    } catch {
      // No frame at this time; try a little earlier.
    }
  }
  throw new TrackEditError('The end frame could not be saved.');
}

const END_CARD_SECONDS = STUDIO_END_CARD_SECONDS;
const SAMPLE_RATE = 48_000;

/** Whether the video file has a sound track (ffprobe missing or unreadable: no). */
async function hasAudioStream(file: string): Promise<boolean> {
  try {
    const { stdout } = await run('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file', ...inputFormat(file), '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file], { timeout: 20_000 });
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
}

let drawtextSupport: Promise<boolean> | null = null;

/** Whether this ffmpeg can draw text (it needs libfreetype; most builds, Homebrew's included, have it). */
function ffmpegDrawsText(): Promise<boolean> {
  drawtextSupport ??= run('ffmpeg', ['-hide_banner', '-filters'], { timeout: 10_000, maxBuffer: 4 * 1024 * 1024 })
    .then(({ stdout }) => /\sdrawtext\s/.test(stdout), () => false);
  return drawtextSupport;
}

const FONT_CANDIDATES: Record<'sans' | 'heavy' | 'serif', string[]> = {
  sans: ['/System/Library/Fonts/Supplemental/Arial Bold.ttf', '/Library/Fonts/Arial Bold.ttf', '/System/Library/Fonts/Helvetica.ttc', 'C:/Windows/Fonts/arialbd.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'],
  heavy: ['/System/Library/Fonts/Supplemental/Arial Black.ttf', '/Library/Fonts/Arial Black.ttf', '/System/Library/Fonts/Supplemental/Arial Bold.ttf', 'C:/Windows/Fonts/ariblk.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'],
  serif: ['/System/Library/Fonts/Supplemental/Georgia Bold Italic.ttf', '/System/Library/Fonts/Supplemental/Georgia Italic.ttf', '/Library/Fonts/Georgia Italic.ttf', 'C:/Windows/Fonts/georgiai.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf'],
};

async function fontFile(kind: 'sans' | 'heavy' | 'serif'): Promise<string | null> {
  for (const candidate of FONT_CANDIDATES[kind]) {
    if (await exists(candidate)) return candidate;
  }
  return null;
}

/** A value inside single quotes in a filter graph: only a quote needs care there. */
function quoted(value: string): string {
  return `'${value.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`;
}

type TextDraw = { textfile: string; font: string | null; size: number; x: string; y: string; from: number; to: number; box?: boolean; fade?: boolean; border?: boolean };

function drawtext(draw: TextDraw): string {
  const parts = [
    `textfile=${quoted(draw.textfile)}`,
    'expansion=none',
    ...(draw.font ? [`fontfile=${quoted(draw.font)}`] : []),
    `fontsize=${String(Math.round(draw.size))}`,
    'fontcolor=white',
    `x=${draw.x}`,
    `y=${draw.y}`,
    `enable=${quoted(`between(t,${draw.from.toFixed(2)},${draw.to.toFixed(2)})`)}`,
  ];
  if (draw.box) parts.push('box=1', 'boxcolor=black@0.55', `boxborderw=${String(Math.round(draw.size * 0.35))}`);
  else parts.push('shadowcolor=black@0.6', 'shadowx=0', `shadowy=${String(Math.max(2, Math.round(draw.size / 18)))}`);
  if (draw.border) parts.push('borderw=2', 'bordercolor=black@0.35');
  if (draw.fade) {
    const fade = Math.min(0.4, (draw.to - draw.from) / 3);
    parts.push(`alpha=${quoted(`if(lt(t,${(draw.from + fade).toFixed(2)}),(t-${draw.from.toFixed(2)})/${fade.toFixed(2)},if(gt(t,${(draw.to - fade).toFixed(2)}),(${draw.to.toFixed(2)}-t)/${fade.toFixed(2)},1))`)}`);
  }
  return `drawtext=${parts.join(':')}`;
}

/**
 * Lines of text, each centred on its own, stacked from `top` (a filter expression) down: drawtext never wraps,
 * and centres a block of several lines only as one left-aligned box.
 */
async function drawLines(lines: string[], textFile: (value: string) => Promise<string>, draw: Omit<TextDraw, 'textfile' | 'x' | 'y'> & { top: (blockHeight: number) => string }): Promise<string[]> {
  const step = Math.round(draw.size * (draw.box ? 1.55 : 1.22));
  const top = draw.top(step * lines.length);
  const out: string[] = [];
  for (const [index, line] of lines.entries()) {
    out.push(drawtext({ ...draw, textfile: await textFile(line), x: '(w-text_w)/2', y: `${top}+${String(index * step)}` }));
  }
  return out;
}

/** Text broken into lines of about `width` characters at spaces, for drawtext, which never wraps by itself. */
function wrapLine(value: string, width: number): string {
  const lines: string[] = [];
  let line = '';
  for (const word of value.split(/\s+/)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.join('\n');
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Most text pictures an export takes: a title, a long voiceover's captions and the end card fit well inside it. */
const MAX_TEXT_PICTURES = 120;
const MAX_TEXT_PICTURE_BASE64 = 12 * 1024 * 1024;

/** A PNG sent as base64 and its size from its header, or null when it is anything else. */
function pngFrom(value: unknown): { png: Buffer; width: number; height: number } | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_TEXT_PICTURE_BASE64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const png = Buffer.from(value, 'base64');
  if (png.length < 24 || !png.subarray(0, 8).equals(PNG_SIGNATURE) || png.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { png, width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

type TextPictures = { layers: Array<{ png: Buffer; x: number; y: number; from: number; to: number; fade: boolean }>; endCard: Buffer | null };

/**
 * The editor's pictures of the export's text, checked: made for this frame size, each a PNG that fits inside the
 * frame where it is placed, at sensible times. Null when none were sent or any of them is wrong, so the export
 * falls back to ffmpeg drawing the text instead of laying something odd over the film.
 */
export function readTextPictures(value: StudioTextPictures | undefined, width: number, height: number): TextPictures | null {
  if (!value || typeof value !== 'object' || value.width !== width || value.height !== height || !Array.isArray(value.layers)) return null;
  if (value.layers.length > MAX_TEXT_PICTURES) return null;
  const layers: TextPictures['layers'] = [];
  for (const layer of value.layers as unknown[]) {
    if (!layer || typeof layer !== 'object') return null;
    const item = layer as Record<string, unknown>;
    const picture = pngFrom(item['png']);
    const { x, y, from, to } = item;
    if (!picture || !Number.isInteger(x) || !Number.isInteger(y) || typeof from !== 'number' || typeof to !== 'number') return null;
    const left = x as number;
    const top = y as number;
    if (left < 0 || top < 0 || left + picture.width > width || top + picture.height > height) return null;
    if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to <= from || to > 24 * 3600) return null;
    layers.push({ png: picture.png, x: left, y: top, from, to, fade: item['fade'] === true });
  }
  let endCard: Buffer | null = null;
  if (value.endCard !== undefined && value.endCard !== null) {
    const card = pngFrom(value.endCard);
    if (!card || card.width !== width || card.height !== height) return null;
    endCard = card.png;
  }
  return { layers, endCard };
}

export type StudioExportPlan = { args: string[]; output: string; seconds: number; notes: string[]; textDir: string | null };

/**
 * The ffmpeg run for an export: each clip (or, for a draft, a shot's picture) fitted to the shape, joined in
 * order, then the title, the captions and the end card drawn on, and the clips' own sound, the music and the
 * voiceover mixed under it. Text goes through files, so nothing the user typed is read as a filter.
 */
export async function planStudioExport(dir: string, track: StudioTrack, media: Map<string, number>, options: StudioExportOptions = {}, now: Date = new Date()): Promise<StudioExportPlan> {
  const { blockers } = exportCheck(track, options);
  if (blockers.length > 0) throw new TrackEditError(blockers[0]!);
  const shape = STUDIO_ASPECT_RATIOS.find((ratio) => ratio === options.shape) ?? track.aspectRatio;
  const [width, height] = STUDIO_EXPORT_SIZES[shape] ?? STUDIO_EXPORT_SIZES['16:9']!;
  const reframe = shape !== track.aspectRatio;
  const spans = filmSpans(track, { stills: options.stills === true });
  const notes: string[] = [];
  for (const span of spans) {
    const anchor = track.anchors[span.index]!;
    const file = span.kind === 'clip' ? anchor.clip!.use! : anchor.image!;
    if (!media.has(file)) throw new TrackEditError(`${file} is missing from the project folder.`);
  }
  const sound = options.sound !== false;
  // Another shape keeps the whole picture, over a soft blurred fill of itself, so nothing at the edges is lost.
  const W = String(width);
  const H = String(height);
  const fit = (label: string) => (reframe
    ? `split[${label}bg][${label}fg];[${label}bg]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=24:2,eq=brightness=-0.06[${label}b];[${label}fg]scale=${W}:${H}:force_original_aspect_ratio=decrease[${label}f];[${label}b][${label}f]overlay=(W-w)/2:(H-h)/2`
    : `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2`);
  const inputs: string[] = [];
  const filters: string[] = [];
  const joined: string[] = [];
  let at = 0;
  let inputIndex = 0;
  for (const [position, span] of spans.entries()) {
    const anchor = track.anchors[span.index]!;
    const clip = anchor.clip!;
    let length = span.seconds;
    if (span.kind === 'clip') {
      const file = path.join(dir, clip.use!);
      // The real length, not the one the track was told: the sound must line up with the picture.
      if (clip.end === null) length = (await probeSeconds(file)) ?? length;
      inputs.push('-protocol_whitelist', 'file', ...inputFormat(clip.use!), '-i', file);
      const trim = clip.end !== null ? `trim=end=${clip.end.toFixed(3)},setpts=PTS-STARTPTS,` : '';
      filters.push(`[${String(inputIndex)}:v:0]${trim}${fit(`s${String(position)}`)},setsar=1,fps=30,format=yuv420p[v${String(position)}]`);
      if (sound) {
        const clipAudio = track.sound.clipSound && await hasAudioStream(file);
        filters.push(clipAudio
          ? `[${String(inputIndex)}:a:0]${clip.end !== null ? `atrim=end=${clip.end.toFixed(3)},` : ''}asetpts=PTS-STARTPTS,aresample=${String(SAMPLE_RATE)},aformat=channel_layouts=stereo,volume=${track.sound.clipVolume.toFixed(2)},apad,atrim=duration=${length.toFixed(3)}[a${String(position)}]`
          : `anullsrc=r=${String(SAMPLE_RATE)}:cl=stereo,atrim=duration=${length.toFixed(3)}[a${String(position)}]`);
      }
    } else {
      inputs.push('-protocol_whitelist', 'file', '-loop', '1', '-framerate', '30', '-t', length.toFixed(3), '-i', path.join(dir, anchor.image!));
      filters.push(`[${String(inputIndex)}:v:0]${fit(`s${String(position)}`)},setsar=1,fps=30,format=yuv420p,trim=duration=${length.toFixed(3)},setpts=PTS-STARTPTS[v${String(position)}]`);
      if (sound) filters.push(`anullsrc=r=${String(SAMPLE_RATE)}:cl=stereo,atrim=duration=${length.toFixed(3)}[a${String(position)}]`);
    }
    joined.push(`[v${String(position)}]${sound ? `[a${String(position)}]` : ''}`);
    inputIndex += 1;
    at += length;
  }
  const filmSeconds = at;

  const wantsTitle = options.title !== false && track.text.title.trim() !== '';
  const wantsCaptions = options.captions !== false && track.text.captions && track.sound.voice !== null;
  const wantsEndCard = options.endCard === true;
  const wantsText = wantsTitle || wantsCaptions || wantsEndCard;
  // The editor's own pictures of the text when it sent them: they look like the preview and need no font support
  // in ffmpeg. Otherwise ffmpeg draws the text itself, when this build can.
  const pictures = wantsText ? readTextPictures(options.text, width, height) : null;
  const canDraw = wantsText ? await ffmpegDrawsText() : false;
  const textOnFilm = pictures !== null || canDraw;
  const endCardPicture = pictures?.endCard ?? null;
  if (((wantsTitle || wantsCaptions) && !textOnFilm) || (wantsEndCard && !endCardPicture && !canDraw)) {
    notes.push('Titles, captions and the end card were left out: this computer\'s ffmpeg cannot draw text.');
  }
  let textDir: string | null = null;
  let textCount = 0;
  const tempFile = async (extension: string, value: string | Buffer): Promise<string> => {
    textDir ??= await mkdtemp(path.join(tmpdir(), 'antseed-studio-text-'));
    const file = path.join(textDir, `t${String(textCount += 1)}.${extension}`);
    await writeFile(file, value, { mode: 0o600 });
    return file;
  };
  const textFile = (value: string): Promise<string> => tempFile('txt', value);
  const still = async (png: Buffer, seconds: number): Promise<number> => {
    inputs.push('-protocol_whitelist', 'file', '-loop', '1', '-framerate', '30', '-t', seconds.toFixed(3), '-i', await tempFile('png', png));
    return (inputIndex += 1) - 1;
  };
  const short = Math.min(width, height);
  const tall = height > width;
  const style = track.text.style;
  const titleFont = await fontFile(style === 'storybook' ? 'serif' : style === 'bold' ? 'heavy' : 'sans');
  const bodyFont = await fontFile(style === 'storybook' ? 'serif' : 'sans');

  // The end card: the film's last two seconds, in its shape.
  const endCard = wantsEndCard && (endCardPicture !== null || canDraw);
  if (endCard) {
    const card = spans.length;
    if (endCardPicture) {
      const input = await still(endCardPicture, END_CARD_SECONDS);
      filters.push(`[${String(input)}:v:0]scale=${W}:${H},setsar=1,fps=30,format=yuv420p,trim=duration=${String(END_CARD_SECONDS)},setpts=PTS-STARTPTS[v${String(card)}]`);
    } else {
      filters.push(`color=c=0x0f1210:s=${String(width)}x${String(height)}:d=${String(END_CARD_SECONDS)}:r=30,format=yuv420p,setsar=1,${[
        drawtext({ textfile: await textFile('Made with Antseed Studio'), font: await fontFile('sans'), size: short * 0.06, x: '(w-text_w)/2', y: '(h-text_h)/2-h*0.03', from: 0, to: END_CARD_SECONDS + 1 }),
        drawtext({ textfile: await textFile('antseed.com'), font: await fontFile('sans'), size: short * 0.036, x: '(w-text_w)/2', y: '(h/2)+h*0.04', from: 0, to: END_CARD_SECONDS + 1 }),
      ].join(',')}[v${String(card)}]`);
    }
    if (sound) filters.push(`anullsrc=r=${String(SAMPLE_RATE)}:cl=stereo,atrim=duration=${String(END_CARD_SECONDS)}[a${String(card)}]`);
    joined.push(`[v${String(card)}]${sound ? `[a${String(card)}]` : ''}`);
  }
  const total = filmSeconds + (endCard ? END_CARD_SECONDS : 0);
  filters.push(`${joined.join('')}concat=n=${String(joined.length)}:v=1:a=${sound ? '1' : '0'}[vcat]${sound ? '[acat]' : ''}`);

  // Title and captions, over the film (never over the end card).
  const draws: string[] = [];
  if (pictures) {
    let current = '[vcat]';
    for (const [index, layer] of pictures.layers.entries()) {
      const to = Math.min(layer.to, filmSeconds);
      const length = to - layer.from;
      if (length <= 0.04) continue;
      const input = await still(layer.png, length);
      const fade = layer.fade ? Math.min(0.4, length / 3) : 0;
      const fades = fade > 0 ? `,fade=t=in:st=0:d=${fade.toFixed(2)}:alpha=1,fade=t=out:st=${(length - fade).toFixed(2)}:d=${fade.toFixed(2)}:alpha=1` : '';
      filters.push(`[${String(input)}:v:0]format=rgba${fades},setpts=PTS-STARTPTS+${layer.from.toFixed(3)}/TB[txt${String(index)}]`);
      filters.push(`${current}[txt${String(index)}]overlay=x=${String(layer.x)}:y=${String(layer.y)}:eof_action=pass:enable=${quoted(`between(t,${layer.from.toFixed(2)},${to.toFixed(2)})`)}[over${String(index)}]`);
      current = `[over${String(index)}]`;
    }
    filters.push(`${current}format=yuv420p[vout]`);
  }
  if (!pictures && canDraw && options.title !== false && track.text.title.trim()) {
    const until = Math.min(track.text.titleSeconds, filmSeconds);
    const big = short * (style === 'bold' ? 0.085 : 0.072);
    const titleLines = wrapLine(track.text.title.trim(), tall ? 18 : 34).split('\n');
    const subLines = track.text.subtitle.trim() ? wrapLine(track.text.subtitle.trim(), tall ? 32 : 60).split('\n') : [];
    const titleStep = Math.round(big * (style === 'bold' ? 1.55 : 1.22));
    const subSize = big * 0.48;
    const subStep = Math.round(subSize * 1.22);
    const block = titleStep * titleLines.length + (subLines.length > 0 ? Math.round(big * 0.35) + subStep * subLines.length : 0);
    draws.push(...await drawLines(titleLines, textFile, { font: titleFont, size: big, from: 0, to: until, fade: true, box: style === 'bold', top: () => `(h-${String(block)})/2` }));
    if (subLines.length > 0) {
      draws.push(...await drawLines(subLines, textFile, { font: bodyFont, size: subSize, from: 0, to: until, fade: true, top: () => `(h-${String(block)})/2+${String(titleStep * titleLines.length + Math.round(big * 0.35))}` }));
    }
  }
  if (!pictures && canDraw && options.captions !== false && track.text.captions) {
    const size = short * (tall ? 0.05 : 0.045);
    for (const line of voiceCaptionLines(track)) {
      if (line.start >= filmSeconds) break;
      const lines = wrapLine(line.text, tall ? 26 : 52).split('\n');
      draws.push(...await drawLines(lines, textFile, { font: bodyFont, size, from: line.start, to: Math.min(line.end, filmSeconds), box: true, top: (blockHeight) => (tall ? 'h*0.70' : `h*0.88-${String(blockHeight)}`) }));
    }
  }
  if (!pictures) filters.push(draws.length > 0 ? `[vcat]${draws.join(',')}[vout]` : '[vcat]null[vout]');

  // Sound: the clips' own, then the music and the voice over it, never louder than the limit.
  if (sound) {
    const layers = ['[acat]'];
    if (track.sound.music) {
      if (media.has(track.sound.music)) {
        inputs.push('-protocol_whitelist', 'file', '-i', path.join(dir, track.sound.music));
        const fade = track.sound.musicFade ? `,afade=t=out:st=${Math.max(0, total - 2.5).toFixed(2)}:d=2.5` : '';
        filters.push(`[${String(inputIndex)}:a:0]aresample=${String(SAMPLE_RATE)},aformat=channel_layouts=stereo,volume=${track.sound.musicVolume.toFixed(2)},apad,atrim=duration=${total.toFixed(3)}${fade}[music]`);
        layers.push('[music]');
        inputIndex += 1;
      } else {
        notes.push('The music was left out: its file is missing from the project folder.');
      }
    }
    const voice = track.sound.voice;
    if (voice) {
      if (media.has(voice.file)) {
        inputs.push('-protocol_whitelist', 'file', '-i', path.join(dir, voice.file));
        const delay = Math.round(voice.start * 1000);
        filters.push(`[${String(inputIndex)}:a:0]aresample=${String(SAMPLE_RATE)},aformat=channel_layouts=stereo,volume=${track.sound.voiceVolume.toFixed(2)},adelay=${String(delay)}|${String(delay)},apad,atrim=duration=${total.toFixed(3)}[voice]`);
        layers.push('[voice]');
        inputIndex += 1;
      } else {
        notes.push('The voiceover was left out: its file is missing from the project folder.');
      }
    }
    filters.push(layers.length > 1
      ? `${layers.join('')}amix=inputs=${String(layers.length)}:duration=first:normalize=0,alimiter=limit=0.95[aout]`
      : '[acat]anull[aout]');
  }

  const output = `exports/film-${shape.replace(':', 'x')}-${now.toISOString().replace(/[:.]/g, '-')}.mp4`;
  const args = [
    '-nostdin', '-v', 'error', ...inputs,
    '-filter_complex', filters.join(';'), '-map', '[vout]',
    ...(sound ? ['-map', '[aout]', '-c:a', 'aac', '-b:a', '192k'] : ['-an']),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-movflags', '+faststart', '-t', total.toFixed(3), '-n', path.join(dir, output),
  ];
  return { args, output, seconds: total, notes, textDir };
}

async function exportFilm(dir: string, track: StudioTrack, media: Map<string, number>, options: StudioExportOptions = {}): Promise<{ file: string; notes: string[] }> {
  const plan = await planStudioExport(dir, track, media, options);
  await mediaDir(dir, 'exports');
  try {
    await ffmpeg(plan.args, { timeout: 15 * 60_000, maxBuffer: 4 * 1024 * 1024 });
  } finally {
    if (plan.textDir) await rm(plan.textDir, { recursive: true, force: true }).catch(() => undefined);
  }
  return { file: plan.output, notes: plan.notes };
}

function trackFiles(media: Map<string, number>, seconds: Map<string, number | null>): TrackFiles {
  return {
    has: (file) => media.has(file) && studioMediaKind(file) !== null,
    seconds: (file) => seconds.get(file) ?? null,
    hasAudio: (file) => media.has(file) && parseAudioPath(file) !== null,
  };
}

/** The sound file an edit names: looked up in the project and its length read, so the track knows how long it plays. */
async function prepareAudio(dir: string, media: Map<string, number>, seconds: Map<string, number | null>, edit: TrackEdit): Promise<void> {
  const file = edit.type === 'voice' ? edit.file : edit.type === 'sound' && typeof edit.music === 'string' ? edit.music : null;
  if (!file) return;
  await addNamedFiles(dir, media, [file]);
  if (media.has(file)) seconds.set(file, await probeSeconds(path.join(dir, file)));
}

/** What a delivery is for, in the storyboard's words: "The image for Shot 2", "Clip 1→2". */
function deliverySubject(track: StudioTrack, delivery: StudioDelivery): string {
  if (delivery.kind === 'image') {
    return track.anchors.some((anchor) => anchor.id === delivery.anchor) ? `The image for ${anchorName(track, delivery.anchor)}` : 'An image the agent made';
  }
  const anchor = track.anchors.find((entry) => entry.clip?.id === delivery.clip);
  return anchor ? clipName(track, anchor.id) : 'A clip the agent made';
}

/** Applies one edit to a project's track, one edit at a time across all projects. */
export function editStudioTrack(dir: string, edit: TrackEdit, options: { picked?: string[]; board?: StudioBoard } = {}): Promise<StudioEditResult> {
  return queue.run(async () => {
    const previous = await readStudioTrack(dir);
    const current = previous ?? emptyStudioTrack();
    const media = await scanStudioMedia(dir);
    await addNamedFiles(dir, media, namedFiles(current, ['file' in edit ? edit.file : null, ...editPictures(edit), ...(edit.type === 'sound' ? [edit.music] : []), ...(edit.type === 'convert' && options.board ? studioBoardFiles(options.board) : [])]));
    const seconds = new Map<string, number | null>();
    switch (edit.type) {
      case 'undo': {
        const history = await readHistory(dir);
        const last = history.pop();
        if (last === undefined) throw new TrackEditError('Nothing to undo.');
        const restored = undoTo(parseStudioTrack(last), current);
        const json = trackJson(restored);
        await writeAtomic(dir, HISTORY_FILE, historyJson(history));
        await writeAtomic(dir, REDO_FILE, historyJson([...await readRedo(dir), current]));
        await writeAtomic(dir, STUDIO_TRACK_FILE, json);
        return { track: restored };
      }
      case 'redo': {
        const redo = await readRedo(dir);
        const next = redo.pop();
        if (next === undefined) throw new TrackEditError('Nothing to redo.');
        // Redo is cleared by every other change, so the state it brings back follows straight on from this one.
        const restored = parseStudioTrack(next);
        const json = trackJson(restored);
        await writeAtomic(dir, HISTORY_FILE, historyJson([...await readHistory(dir), current]));
        await writeAtomic(dir, REDO_FILE, historyJson(redo));
        await writeAtomic(dir, STUDIO_TRACK_FILE, json);
        return { track: restored };
      }
      case 'import': {
        const picked = (options.picked ?? []).slice(0, 20);
        if (picked.length === 0) return { track: current };
        await mediaDir(dir, 'uploads');
        let track = current;
        const images: string[] = [];
        for (const source of picked) {
          const kind = studioMediaKind(source);
          if (!kind || !(await stat(source)).isFile()) throw new TrackEditError('Choose a picture or a video.');
          const relative = `uploads/${randomUUID()}${path.extname(source).toLowerCase()}`;
          await copyFile(source, path.join(dir, relative), constants.COPYFILE_EXCL);
          media.set(relative, Date.now());
          track = { ...track, labels: { ...track.labels, [relative]: path.basename(source).trim().slice(0, 200) } };
          if (kind === 'image') images.push(relative);
        }
        const files = trackFiles(media, seconds);
        // An import for one shot only adds the picture: the editor then places it, asking first when clips were made from the old one.
        if (edit.index !== undefined && !edit.anchor) {
          images.forEach((file, offset) => {
            track = applyTrackEdit(track, { type: 'add-anchor', index: edit.index! + offset, file }, files);
          });
        }
        await saveTrack(dir, track, previous ?? current);
        return { track, imported: images, message: edit.anchor ? undefined : picked.length === 1 ? 'Added to the library.' : `Added ${String(picked.length)} files to the library.` };
      }
      case 'convert': {
        if (previous) return { track: previous };
        if (!options.board) throw new TrackEditError('There is no storyboard to open.');
        for (const shot of options.board.shots) {
          if (shot.clip && media.has(shot.clip)) seconds.set(shot.clip, await probeSeconds(path.join(dir, shot.clip)));
        }
        const track = trackFromBoard(options.board, trackFiles(media, seconds), Date.now());
        await saveTrack(dir, track, null);
        return { track };
      }
      case 'export': {
        const stale = exportCheck(current, edit.options).stale;
        const { file, notes } = await exportFilm(dir, current, media, edit.options);
        const track = addStudioExport(current, file);
        await saveTrack(dir, track, null);
        const staleNote = stale.length > 0 ? ` ${stale.join(', ')} still use${stale.length === 1 ? 's' : ''} an earlier image.` : '';
        return { track, message: `Exported ${file}.${staleNote}${notes.length > 0 ? ` ${notes.join(' ')}` : ''}` };
      }
      case 'music': {
        // Music is a file the user brings: copied into music/ and laid under the whole film.
        const source = (options.picked ?? [])[0];
        if (!source) return { track: current };
        if (!parseAudioPath(path.basename(source)) || !(await stat(source)).isFile()) throw new TrackEditError('Choose a sound file: MP3, M4A, WAV, AAC, OGG or FLAC.');
        await mediaDir(dir, 'music');
        const relative = `music/${randomUUID()}${path.extname(source).toLowerCase()}`;
        await copyFile(source, path.join(dir, relative), constants.COPYFILE_EXCL);
        media.set(relative, Date.now());
        const labelled = { ...current, labels: { ...current.labels, [relative]: path.basename(source).trim().slice(0, 200) } };
        const track = applyTrackEdit(labelled, { type: 'sound', music: relative }, trackFiles(media, seconds));
        await saveTrack(dir, track, previous ?? current);
        return { track };
      }
      case 'trim': {
        const anchor = current.anchors.find((entry) => entry.id === edit.anchor);
        const use = anchor?.clip?.use;
        if (!use || !media.has(use)) throw new TrackEditError('There is no clip to trim yet.');
        const frame = await saveFrame(dir, use, edit.end);
        media.set(frame, Date.now());
        const track = applyTrackEdit(current, edit, trackFiles(media, seconds), { frame });
        await saveTrack(dir, track, previous ?? current);
        return { track };
      }
      case 'withdraw-request': {
        // Not a step of the user's: Undo never brings the mark back.
        const track = applyTrackEdit(current, edit, trackFiles(media, seconds));
        await saveTrack(dir, track, null);
        return { track };
      }
      case 'add-version': {
        if (media.has(edit.file)) seconds.set(edit.file, await probeSeconds(path.join(dir, edit.file)));
        break;
      }
      case 'voice':
      case 'sound':
        await prepareAudio(dir, media, seconds, edit);
        break;
      default:
        break;
    }
    const track = applyTrackEdit(current, edit, trackFiles(media, seconds));
    await saveTrack(dir, track, previous ?? current);
    return { track };
  });
}

/** The pictures an agent edit names (cast references, look samples), so the library lookup finds them. */
function editPictures(edit: TrackEdit): string[] {
  if (edit.type === 'cast') return edit.member.refs;
  if (edit.type === 'look') return edit.look?.sample ? [edit.look.sample] : [];
  if (edit.type === 'look-samples') return edit.samples.flatMap((sample) => (sample.sample ? [sample.sample] : []));
  return [];
}

const EDIT_COST_LABELS: Partial<Record<TrackEdit['type'], string>> = { voice: 'Voiceover', 'look-samples': 'Look samples', look: 'Film look', cast: 'Cast pictures' };

/** `{"edit": {...}, "usd": 0.02, "model": "..."}`: the cost of a paid edit, as a spent line. */
function editCost(raw: unknown, edit: TrackEdit): { label: string; detail: string; usd: number } | null {
  const item = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
  const usd = item?.['usd'];
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd <= 0 || usd > 1000) return null;
  const label = typeof item?.['label'] === 'string' && item['label'].trim() ? item['label'].trim().slice(0, 120) : EDIT_COST_LABELS[edit.type] ?? 'Agent edit';
  const detail = typeof item?.['model'] === 'string' ? item['model'].trim().slice(0, 120) : '';
  return { label, detail, usd };
}

/** A paid job the agent is waiting on is older than this only when it was left behind; it no longer shows as being made. */
const JOB_STALE_MS = 30 * 60_000;

/**
 * The paid jobs the agent is waiting on. The video skill writes `<output>.job.json` right after each create and
 * deletes it once the file is saved, so each one is a clip being made now; its name tells which clip
 * (`clips/c4-v2.job.json`), and its time when it started.
 */
export async function studioJobs(dir: string, now: number = Date.now()): Promise<StudioJob[]> {
  const jobs: StudioJob[] = [];
  const walk = async (relative: string, depth: number): Promise<void> => {
    if (depth > 2 || jobs.length >= 20) return;
    let entries: Dirent[];
    try {
      entries = await readdir(path.join(dir, relative), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || jobs.length >= 20) continue;
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name) && entry.name !== 'exports') await walk(child, depth + 1);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith('.job.json') || entry.name.endsWith('.failed.job.json')) continue;
      try {
        const info = await stat(path.join(dir, child));
        if (now - info.mtimeMs > JOB_STALE_MS || info.size > 16 * 1024) continue;
        const raw = JSON.parse(await readFile(path.join(dir, child), 'utf8')) as Record<string, unknown>;
        const output = typeof raw['output'] === 'string' ? raw['output'] : child.replace(/\.job\.json$/, '.mp4');
        const name = path.posix.basename(output);
        const clip = /^(c[0-9]{1,6})(?:[-_.]|$)/.exec(name)?.[1] ?? null;
        const usd = typeof raw['usd'] === 'number' && Number.isFinite(raw['usd']) && raw['usd'] >= 0 ? raw['usd'] : null;
        jobs.push({ output: output.slice(0, 300), model: typeof raw['model'] === 'string' ? raw['model'].slice(0, 160) : '', startedAt: Math.floor(info.mtimeMs), usd, clip, seconds: typeof raw['seconds'] === 'number' && Number.isFinite(raw['seconds']) ? raw['seconds'] : null });
      } catch {
        // Half written, or gone: read again on the next poll.
      }
    }
  };
  await walk('', 0);
  return jobs;
}

/** A delivery file and its key: its name, time and content, so a file written again under the same name is new. */
async function readDelivery(file: string): Promise<{ raw: unknown; key: string }> {
  const info = await lstat(file);
  if (!info.isFile() || info.size > 64 * 1024) throw new Error(`${path.basename(file)} is not readable`);
  const content = await readFile(file);
  const hash = createHash('sha256').update(content).digest('hex').slice(0, 16);
  return { raw: JSON.parse(content.toString('utf8')) as unknown, key: `${path.basename(file)}:${String(Math.floor(info.mtimeMs))}:${hash}` };
}

/**
 * Takes in files the agent announced in deliveries/*.json: each becomes a new
 * version on the track. Read deliveries move to deliveries/done, unreadable
 * ones to deliveries/failed, so none is applied twice. Each one is saved to
 * the track, with its key, before it moves: a delivery that moved is never
 * lost, and one that could not be moved is only moved on the next read.
 */
export function ingestStudioDeliveries(dir: string, now: number = Date.now()): Promise<string[]> {
  return queue.run(async () => {
    const inbox = path.join(dir, STUDIO_DELIVERIES_DIR);
    let names: string[];
    try {
      if ((await lstat(inbox)).isSymbolicLink()) return [];
      names = (await readdir(inbox, { withFileTypes: true })).filter((entry) => entry.isFile() && entry.name.endsWith('.json') && !entry.name.startsWith('.')).map((entry) => entry.name).sort().slice(0, 50);
    } catch {
      return [];
    }
    if (names.length === 0) return [];
    // A new project has no track.json until its first edit; one with a storyboard waits to be opened in the editor.
    const onDisk = await readStudioTrack(dir);
    let track = onDisk ?? (await exists(path.join(dir, STUDIO_BOARD_FILE)) ? null : emptyStudioTrack());
    let saved = onDisk;
    const media = await scanStudioMedia(dir);
    await addNamedFiles(dir, media, namedFiles(track, []));
    const notices: string[] = [];
    for (const name of names) {
      const before = track;
      let applied = false;
      // The notice is for the user: it names the shot or clip and says why in plain words, never a path.
      let subject = 'Something the agent delivered';
      let problem = 'the app could not read it';
      let outcome = 'could not be placed';
      let key: string | null = null;
      // An edit the user asked for in chat is undoable like the user's own; a delivered file is not an edit of the user's, so Undo never takes it away.
      let undoable = false;
      let taken: IngestRecord | undefined;
      try {
        const read = await readDelivery(path.join(inbox, name));
        key = read.key;
        taken = track?.ingested.find((entry) => entry.key === read.key);
        const raw = read.raw;
        const agentEdit = taken ? null : parseStudioAgentEdit(raw);
        const delivery = taken || agentEdit ? null : parseStudioDelivery(raw);
        if (delivery) {
          await addNamedFiles(dir, media, [delivery.file]);
          subject = track ? deliverySubject(track, delivery) : `The ${delivery.kind} the agent made`;
        }
        if (agentEdit) [subject, outcome] = ['A change the agent asked for', 'could not be made'];
        if (taken) {
          // Saved to the track on an earlier read, which could not move it: only the move is left.
          applied = taken.applied;
          problem = 'it had no place on the storyboard';
        } else if (agentEdit) {
          if (!track) {
            problem = 'open this storyboard in the editor first';
          } else {
            // Only the edit's own refusal sets it aside; a failure to save it leaves it in the inbox.
            try {
              await addNamedFiles(dir, media, namedFiles(null, ['file' in agentEdit ? agentEdit.file : null, ...editPictures(agentEdit)]));
              const lengths = new Map<string, number | null>();
              await prepareAudio(dir, media, lengths, agentEdit);
              track = applyTrackEdit(track, agentEdit, trackFiles(media, lengths));
              applied = true;
              undoable = true;
              // What a paid edit cost (a voiceover, look samples): the agent says so beside the edit.
              const cost = editCost(raw, agentEdit);
              if (cost) track = { ...track, spent: [...track.spent, cost] };
            } catch (err) {
              problem = err instanceof Error ? err.message : String(err);
            }
          }
        } else if (!delivery) {
          if (isStudioAgentEditRequest(raw)) [subject, outcome] = ['A change the agent asked for', 'could not be made'];
          if (isUserOnlyStudioEdit(raw)) problem = 'only you can do that, here in the app';
        } else if (!media.has(delivery.file)) problem = 'its file was not found in the project';
        // An old storyboard not yet opened in the editor has no track to place it on: it waits in the inbox.
        else if (!track) continue;
        else {
          const seconds = delivery.kind === 'clip' ? await probeSeconds(path.join(dir, delivery.file)) : null;
          const next = applyStudioDelivery(track, delivery, seconds, now, { key: read.key });
          if (next) {
            track = next;
            applied = true;
          } else {
            problem = `its ${delivery.kind === 'clip' ? 'clip' : 'shot'} is no longer on the storyboard`;
          }
        }
        // What the agent paid for is spent even when the file has no place on the track. A file that
        // is not there was named wrong: the agent delivers it again, and that delivery counts what it cost.
        if (!applied && delivery && delivery.usd !== null && track && media.has(delivery.file)) {
          // A file's path may be longer than a cost label takes.
          track = { ...track, spent: [...track.spent, { label: `Not placed: ${delivery.file}`.slice(0, 120), detail: delivery.model, usd: delivery.usd }] };
        }
      } catch {
        applied = false;
      }
      if (track && track !== saved) {
        if (key) track = { ...track, ingested: [...track.ingested, { key, applied }].slice(-MAX_INGESTED) };
        try {
          await saveTrack(dir, track, undoable ? before : null);
          saved = track;
        } catch (error) {
          if (!(error instanceof TrackTooLargeError)) throw error;
          // Taking it in would leave a track no read takes back: it is set aside and the track stays as it was.
          track = before;
          applied = false;
          problem = 'the project would grow larger than the app can open';
        }
      }
      if (!applied) notices.push(`${subject} ${outcome}: ${problem.replace(/\.$/, '')}.`);
      await mediaDir(dir, `${STUDIO_DELIVERIES_DIR}/${applied ? 'done' : 'failed'}`);
      await rename(path.join(inbox, name), path.join(inbox, applied ? 'done' : 'failed', `${String(now)}-${name}`));
    }
    return notices;
  });
}
