import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  applyTrackEdit,
  castNamed,
  emptyStudioTrack,
  exportCheck,
  filmSpans,
  parseStudioAgentEdit,
  parseStudioTrack,
  voiceCaptionLines,
  type StudioTrack,
  type TrackEdit,
} from '../../shared/studio-track.js';
import { createStudioProject, getStudioProject } from './store.js';
import { editStudioTrack, ingestStudioDeliveries, readTextPictures, studioJobs } from './track.js';

const present = ['stills/a.png', 'stills/b.png', 'stills/c.png', 'cast/ant-1.png', 'cast/ant-2.png', 'looks/clay.png', 'voice/vo-1.mp3', 'music/song.mp3', 'clips/one.mp4'];
const files = {
  has: (file: string) => present.includes(file),
  seconds: (file: string) => (file === 'voice/vo-1.mp3' ? 6 : 4),
  hasAudio: (file: string) => present.includes(file) && file.endsWith('.mp3'),
};
const edit = (track: StudioTrack, ...edits: TrackEdit[]) => edits.reduce((current, next) => applyTrackEdit(current, next, files, { now: 1 }), track);

function threeShots(): StudioTrack {
  return edit(emptyStudioTrack(),
    { type: 'add-anchor', index: 0, file: 'stills/a.png' },
    { type: 'add-anchor', index: 1, file: 'stills/b.png', scene: 'continue' },
    { type: 'add-anchor', index: 2, file: 'stills/c.png', scene: 'new' },
  );
}

test('a new track starts with no look, no cast, the default sound mix and no title', () => {
  const track = emptyStudioTrack();
  assert.equal(track.look, null);
  assert.deepEqual(track.looks, []);
  assert.deepEqual(track.cast, []);
  assert.deepEqual(track.sound, { clipSound: true, clipVolume: 0.8, music: null, musicVolume: 0.5, musicFade: true, voice: null, voiceVolume: 1 });
  assert.deepEqual(track.text, { title: '', subtitle: '', titleSeconds: 3, captions: true, style: 'clean' });
  assert.deepEqual(parseStudioTrack({ anchors: [] }).sound, track.sound, 'a track saved before these fields reads with the defaults');
});

test('the agent may set the look, samples, cast, voiceover and title, but music and the mix are the user\'s', () => {
  assert.deepEqual(parseStudioAgentEdit({ edit: { type: 'look', look: { name: 'Claymation', words: 'claymation, soft light', sample: 'looks/clay.png' } } }), { type: 'look', look: { name: 'Claymation', words: 'claymation, soft light', sample: 'looks/clay.png' } });
  assert.deepEqual(parseStudioAgentEdit({ edit: { type: 'look', look: null } }), { type: 'look', look: null });
  assert.equal(parseStudioAgentEdit({ edit: { type: 'look-samples', samples: [{ name: 'Anime', words: 'anime' }] } }), null, 'a sample needs its picture');
  assert.deepEqual(parseStudioAgentEdit({ edit: { type: 'cast', member: { handle: '@ant', name: 'The ant', kind: 'character', refs: ['cast/ant-1.png', 'cast/ant-1.png'] } } }), { type: 'cast', member: { handle: '@ant', name: 'The ant', kind: 'character', refs: ['cast/ant-1.png'], note: '' } });
  assert.equal(parseStudioAgentEdit({ edit: { type: 'cast', member: { handle: 'Ant', refs: ['cast/ant-1.png'] } } })?.type === 'cast', true, 'a handle without its @ gets one');
  assert.equal(parseStudioAgentEdit({ edit: { type: 'cast', member: { handle: '@the ant!', refs: ['cast/ant-1.png'] } } }), null, 'a handle is one word');
  assert.deepEqual(parseStudioAgentEdit({ edit: { type: 'voice', file: 'voice/vo-1.mp3', script: 'Hello.', model: 'tts-kokoro', voice: 'af_heart', start: 1.25 } }), { type: 'voice', file: 'voice/vo-1.mp3', script: 'Hello.', model: 'tts-kokoro', voice: 'af_heart', start: 1.25 });
  assert.equal(parseStudioAgentEdit({ edit: { type: 'voice', file: 'voice/vo-1.png', script: 'Hello.' } }), null, 'a voiceover is a sound file');
  assert.deepEqual(parseStudioAgentEdit({ edit: { type: 'text', title: 'Harbor', style: 'storybook', captions: false } }), { type: 'text', title: 'Harbor', captions: false, style: 'storybook' });
  assert.equal(parseStudioAgentEdit({ edit: { type: 'text' } }), null, 'a text edit changes something');
  for (const type of ['music', 'sound']) {
    assert.equal(parseStudioAgentEdit({ edit: { type, music: 'music/song.mp3', clipVolume: 0 } }), null, `${type} is the user's alone`);
  }
});

test('cast members are added, renamed and removed by handle, and need a picture in the project', () => {
  let track = edit(threeShots(), { type: 'cast', member: { handle: '@ant', name: 'The ant', kind: 'character', refs: ['cast/ant-1.png'], note: '' } });
  assert.deepEqual(track.cast.map((member) => member.handle), ['@ant']);
  track = edit(track, { type: 'cast', previous: '@ant', member: { handle: '@hero', name: 'Hero', kind: 'character', refs: ['cast/ant-1.png', 'cast/ant-2.png'], note: '' } });
  assert.deepEqual(track.cast.map((member) => [member.handle, member.refs.length]), [['@hero', 2]], 'a rename keeps one member');
  assert.throws(() => edit(track, { type: 'cast', member: { handle: '@roof', name: 'Roof', kind: 'place', refs: ['cast/missing.png'], note: '' } }), /picture from the library/);
  assert.throws(() => edit(track, { type: 'cast', member: { handle: '@roof', name: 'Roof', kind: 'place', refs: [], note: '' } }), /at least one picture/);
  assert.deepEqual(castNamed(track, 'the @Hero runs to @nobody'), track.cast, 'a prompt names a member by handle, in any case');
  track = edit(track, { type: 'cast-remove', handle: '@hero' });
  assert.deepEqual(track.cast, []);
  assert.throws(() => edit(track, { type: 'cast-remove', handle: '@hero' }), /no longer in the film/);
});

test('a look applies to the film, samples gather by name, and the newest sample of a look wins', () => {
  let track = edit(threeShots(), { type: 'look-samples', samples: [{ name: 'Claymation', words: 'clay', sample: 'looks/clay.png' }, { name: 'Anime', words: 'anime', sample: 'stills/b.png' }] });
  track = edit(track, { type: 'look-samples', samples: [{ name: 'claymation', words: 'clay, newer', sample: 'stills/c.png' }] });
  assert.deepEqual(track.looks.map((look) => [look.name, look.sample]), [['Anime', 'stills/b.png'], ['claymation', 'stills/c.png']]);
  track = edit(track, { type: 'look', look: { name: 'Claymation', words: 'clay', sample: 'looks/clay.png' } });
  assert.equal(track.look?.name, 'Claymation');
  assert.throws(() => edit(track, { type: 'look', look: { name: ' ', words: 'x', sample: null } }), /name/);
  track = edit(track, { type: 'look', look: null });
  assert.equal(track.look, null);
});

test('the voiceover takes its length from the file, and captions split its words across that length', () => {
  const script = 'Every film starts as an idea. Describe it, and the agent plans every one of the shots for you in a single go. Then it comes home.';
  const track = edit(threeShots(), { type: 'voice', file: 'voice/vo-1.mp3', script, model: 'tts-kokoro', voice: 'af_heart', start: 0.5 });
  assert.equal(track.sound.voice?.seconds, 6);
  assert.equal(track.labels['voice/vo-1.mp3'], 'Voiceover');
  const lines = voiceCaptionLines(track);
  assert.equal(lines[0]!.text, 'Every film starts as an idea.');
  assert.ok(lines.length >= 4, 'the long middle sentence splits in two');
  assert.ok(lines.every((line) => line.text.length <= 48));
  assert.equal(lines[0]!.start, 0.5);
  assert.ok(Math.abs(lines.at(-1)!.end - 6.5) < 0.02, 'the lines end with the voice');
  assert.throws(() => edit(track, { type: 'voice', file: 'voice/vo-9.mp3', script: 'x' }), /sound file is not in the project/);
  const moved = edit(track, { type: 'sound', voiceStart: 2 });
  assert.equal(voiceCaptionLines(moved)[0]!.start, 2, 'moving the voice moves its captions');
  assert.equal(edit(moved, { type: 'sound', removeVoice: true }).sound.voice, null);
});

test('the mix keeps volumes between 0 and 1, and music must be a sound file in the project', () => {
  let track = edit(threeShots(), { type: 'sound', music: 'music/song.mp3', musicVolume: 3, clipVolume: -1, musicFade: false });
  assert.equal(track.sound.music, 'music/song.mp3');
  assert.equal(track.sound.musicVolume, 1);
  assert.equal(track.sound.clipVolume, 0);
  assert.equal(track.sound.musicFade, false);
  assert.throws(() => edit(track, { type: 'sound', music: 'stills/a.png' }), /sound file/);
  track = edit(track, { type: 'sound', music: null });
  assert.equal(track.sound.music, null);
});

test('the title keeps to 80 characters and shows for 1 to 10 seconds', () => {
  let track = edit(threeShots(), { type: 'text', title: `  ${'A'.repeat(100)} `, subtitle: 'Made in Studio', titleSeconds: 4.26, style: 'bold' });
  assert.equal(track.text.title.length, 80);
  assert.equal(track.text.titleSeconds, 4.3);
  assert.equal(track.text.style, 'bold');
  assert.throws(() => edit(track, { type: 'text', titleSeconds: 11 }), /1 to 10 seconds/);
  track = edit(track, { type: 'text', captions: false });
  assert.equal(track.text.captions, false);
  assert.equal(track.text.subtitle, 'Made in Studio', 'a text edit changes only what it names');
});

test('with stills on, empty clips play their shot\'s picture for their planned length, and export is not blocked by them', () => {
  const track = edit(threeShots(), { type: 'then', anchor: 'a1', then: 'cut' }, { type: 'clip', anchor: 'a2', plannedSeconds: 3 });
  assert.deepEqual(filmSpans(track), [], 'without stills an empty film has nothing to play');
  assert.deepEqual(filmSpans(track, { stills: true }).map((span) => [span.anchor, span.start, span.seconds, span.kind]), [['a1', 0, 5, 'still'], ['a2', 5, 3, 'still']]);
  assert.ok(exportCheck(track).blockers.length > 0);
  assert.deepEqual(exportCheck(track, { stills: true }).blockers, []);
});

test('look, cast, sound and text come back the same from a save and a read', () => {
  const track = edit(threeShots(),
    { type: 'look', look: { name: 'Claymation', words: 'clay', sample: 'looks/clay.png' } },
    { type: 'cast', member: { handle: '@ant', name: 'The ant', kind: 'character', refs: ['cast/ant-1.png'], note: 'green scarf' } },
    { type: 'voice', file: 'voice/vo-1.mp3', script: 'Hello there.', model: 'tts-kokoro', voice: 'af_heart', start: 1 },
    { type: 'sound', music: 'music/song.mp3', musicVolume: 0.4 },
    { type: 'text', title: 'Harbor', subtitle: 'A film', style: 'storybook' },
  );
  const read = parseStudioTrack(JSON.parse(JSON.stringify(track)));
  assert.deepEqual({ look: read.look, cast: read.cast, sound: read.sound, text: read.text }, { look: track.look, cast: track.cast, sound: track.sound, text: track.text });
});

test('a job file the video skill writes shows as a clip being made, until it is old, failed or gone', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-jobs-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(path.join(dir, 'clips'));
  await mkdir(path.join(dir, 'deliveries'));
  await writeFile(path.join(dir, 'clips/c4-v2.job.json'), JSON.stringify({ model: 'kling-v3-pro', protocol: 'fal-video', job_id: 'j1', output: 'clips/c4-v2.mp4', usd: 0.98, seconds: 5 }));
  await writeFile(path.join(dir, 'clips/c4-v3.failed.job.json'), JSON.stringify({ model: 'kling-v3-pro', output: 'clips/c4-v3.mp4' }));
  await writeFile(path.join(dir, 'clips/c5-v1.job.json'), JSON.stringify({ model: 'veo-3', output: 'clips/c5-v1.mp4' }));
  const old = new Date(Date.now() - 31 * 60_000);
  await utimes(path.join(dir, 'clips/c5-v1.job.json'), old, old);
  await writeFile(path.join(dir, 'deliveries/x.job.json'), JSON.stringify({ model: 'x', output: 'clips/c6-v1.mp4' }));
  const jobs = await studioJobs(dir);
  assert.equal(jobs.length, 1);
  assert.deepEqual({ ...jobs[0], startedAt: 0 }, { output: 'clips/c4-v2.mp4', model: 'kling-v3-pro', startedAt: 0, usd: 0.98, clip: 'c4', seconds: 5 });
});

function makeImage(file: string, color: string) {
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=c=${color}:s=160x90`, '-frames:v', '1', file]);
}

function makeTone(file: string, seconds: number, frequency: number) {
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=${String(frequency)}:duration=${String(seconds)}`, '-c:a', 'libmp3lame', '-q:a', '6', file]);
}

function probe(file: string): { width: number; height: number; seconds: number; audio: boolean } {
  const out = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', file]).toString()) as { streams: Array<{ codec_type: string; width?: number; height?: number }>; format: { duration: string } };
  const video = out.streams.find((stream) => stream.codec_type === 'video')!;
  return { width: video.width!, height: video.height!, seconds: Number(out.format.duration), audio: out.streams.some((stream) => stream.codec_type === 'audio') };
}

test('a draft film exports from its pictures, with music, a paid voiceover, a title and another shape', async (t) => {
  try { execFileSync('ffmpeg', ['-version']); execFileSync('ffprobe', ['-version']); } catch { t.skip('ffmpeg unavailable'); return; }
  const tmp = await mkdtemp(path.join(tmpdir(), 'studio-finish-'));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const root = path.join(tmp, 'studio');
  await mkdir(root);
  const { id } = await createStudioProject('Harbor', root);
  const dir = path.join(root, id);
  const red = path.join(tmp, 'red.png');
  const blue = path.join(tmp, 'blue.png');
  const song = path.join(tmp, 'Song.mp3');
  makeImage(red, 'red');
  makeImage(blue, 'blue');
  makeTone(song, 8, 440);
  let { track } = await editStudioTrack(dir, { type: 'import', index: 0 }, { picked: [red, blue] });
  track = (await editStudioTrack(dir, { type: 'then', anchor: track.anchors[0]!.id, then: 'cut' })).track;
  track = (await editStudioTrack(dir, { type: 'clip', anchor: track.anchors[0]!.id, plannedSeconds: 3 })).track;

  // Music the user picks is copied in and labelled with its own name.
  track = (await editStudioTrack(dir, { type: 'music' }, { picked: [song] })).track;
  assert.match(track.sound.music ?? '', /^music\/.+\.mp3$/);
  assert.equal(track.labels[track.sound.music!], 'Song.mp3');

  // The agent delivers a voiceover it paid for: it lands on the track and counts as spent.
  await mkdir(path.join(dir, 'voice'));
  makeTone(path.join(dir, 'voice/vo-1.mp3'), 2, 880);
  await mkdir(path.join(dir, 'deliveries'));
  await writeFile(path.join(dir, 'deliveries/vo-1.json'), JSON.stringify({ edit: { type: 'voice', file: 'voice/vo-1.mp3', script: 'Every film starts as an idea.', model: 'tts-kokoro', voice: 'af_heart', start: 0.5 }, usd: 0.01, model: 'Kokoro' }));
  assert.deepEqual(await ingestStudioDeliveries(dir, 7), []);
  const detail = await getStudioProject(id, root);
  track = detail!.track!;
  assert.ok(Math.abs((track.sound.voice?.seconds ?? 0) - 2) < 0.1);
  assert.deepEqual(track.spent, [{ label: 'Voiceover', detail: 'Kokoro', usd: 0.01 }]);
  assert.equal(detail!.library.some((item) => item.file.startsWith('voice/') || item.file.startsWith('music/')), false, 'sound files stay out of the picture library');
  assert.deepEqual(await readdir(path.join(dir, 'deliveries/done')), ['7-vo-1.json']);

  track = (await editStudioTrack(dir, { type: 'text', title: 'Harbor', subtitle: 'A test film' })).track;
  await assert.rejects(editStudioTrack(dir, { type: 'export' }), /at least one clip/, 'without stills a film of empty clips does not export');
  const result = await editStudioTrack(dir, { type: 'export', options: { shape: '9:16', stills: true, sound: true, title: true, captions: true, endCard: true } });
  const exported = result.track.exports.at(-1)!;
  assert.match(exported, /^exports\/film-9x16-.+\.mp4$/);
  const info = probe(path.join(dir, exported));
  assert.deepEqual([info.width, info.height, info.audio], [1080, 1920, true]);
  const drew = !/cannot draw text/.test(result.message ?? '');
  assert.ok(Math.abs(info.seconds - (3 + (drew ? 2 : 0))) < 0.2, `the film is its pictures${drew ? ' and the end card' : ''}`);

  // The editor's own pictures of the text: laid over the film at their place and time, whatever this ffmpeg can draw.
  const titlePng = pngOf(tmp, 'white', 1080, 200);
  const cardPng = pngOf(tmp, '0x00ff00', 1080, 1920);
  const withPictures = await editStudioTrack(dir, { type: 'export', options: {
    shape: '9:16', stills: true, sound: true, title: true, captions: false, endCard: true,
    text: { width: 1080, height: 1920, layers: [{ png: titlePng, x: 0, y: 860, from: 0, to: 2, fade: true }], endCard: cardPng },
  } });
  assert.doesNotMatch(withPictures.message ?? '', /cannot draw text/);
  const film = path.join(dir, withPictures.track.exports.at(-1)!);
  assert.ok(Math.abs(probe(film).seconds - 5) < 0.2, 'three seconds of film and the two-second end card');
  const [title, after, card] = [pixel(film, 1, 540, 960), pixel(film, 2.6, 540, 960), pixel(film, 4, 540, 960)];
  assert.ok(title.every((value) => value > 235), `the title picture is on screen at 1 s (${title.join(',')})`);
  assert.ok(!after.every((value) => value > 235), `and gone after its time (${after.join(',')})`);
  assert.ok(card[1]! > 200 && card[0]! < 60 && card[2]! < 60, `the end card is the editor's picture (${card.join(',')})`);
});

function pngOf(dir: string, color: string, width: number, height: number): string {
  const file = path.join(dir, `${color}-${String(width)}x${String(height)}.png`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${color}:s=${String(width)}x${String(height)}`, '-frames:v', '1', '-pix_fmt', 'rgba', file]);
  return readFileSync(file).toString('base64');
}

function pixel(file: string, at: number, x: number, y: number): number[] {
  // 2×2: a 1-pixel crop has no room for the colour planes of a 4:2:0 film.
  return [...execFileSync('ffmpeg', ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', `crop=2:2:${String(x)}:${String(y)}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])].slice(0, 3);
}

test('text pictures from the editor are checked before they go over a film', () => {
  const tiny = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=white:s=100x40', '-frames:v', '1', '-pix_fmt', 'rgba', '-f', 'image2pipe', '-c:v', 'png', '-']).toString('base64');
  const layer = { png: tiny, x: 10, y: 20, from: 0, to: 2, fade: true };
  const ok = readTextPictures({ width: 1080, height: 1920, layers: [layer] }, 1080, 1920);
  assert.equal(ok?.layers.length, 1);
  assert.deepEqual({ ...ok!.layers[0]!, png: null }, { png: null, x: 10, y: 20, from: 0, to: 2, fade: true });
  assert.equal(ok!.endCard, null);
  assert.equal(readTextPictures(undefined, 1080, 1920), null, 'none sent');
  assert.equal(readTextPictures({ width: 1920, height: 1080, layers: [layer] }, 1080, 1920), null, 'made for another shape');
  assert.equal(readTextPictures({ width: 1080, height: 1920, layers: [{ ...layer, png: Buffer.from('not a png').toString('base64') }] }, 1080, 1920), null, 'not a PNG');
  assert.equal(readTextPictures({ width: 1080, height: 1920, layers: [{ ...layer, png: 'data:image/png;base64,AAAA' }] }, 1080, 1920), null, 'a data URL, not bare base64');
  assert.equal(readTextPictures({ width: 1080, height: 1920, layers: [{ ...layer, x: 1000 }] }, 1080, 1920), null, 'past the right edge');
  assert.equal(readTextPictures({ width: 1080, height: 1920, layers: [{ ...layer, y: -1 }] }, 1080, 1920), null, 'above the frame');
  assert.equal(readTextPictures({ width: 1080, height: 1920, layers: [{ ...layer, x: 1.5 }] }, 1080, 1920), null, 'between pixels');
  assert.equal(readTextPictures({ width: 1080, height: 1920, layers: [{ ...layer, from: 2, to: 2 }] }, 1080, 1920), null, 'no time on screen');
  assert.equal(readTextPictures({ width: 1080, height: 1920, layers: [{ ...layer, to: Number.NaN }] }, 1080, 1920), null, 'not a time');
  assert.equal(readTextPictures({ width: 1080, height: 1920, layers: [], endCard: tiny }, 1080, 1920), null, 'an end card fills the frame');
  assert.equal(readTextPictures({ width: 1080, height: 1920, layers: Array.from({ length: 121 }, () => layer) }, 1080, 1920), null, 'too many');
});
