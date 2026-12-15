/**
 * Demo content for the designs: what the sound, voice and text lanes hold once someone adds them. A test build
 * keeps these in the project (track.json gains `audio` and `text` lists); nothing here is paid for.
 */
/** `row`: half a lane, for items that overlap in time (a title over the first captions). */
export type LaneItem = { id: string; start: number; end: number; label: string; detail?: string; row?: 'top' | 'bottom' };

export const DEMO_MUSIC: LaneItem[] = [
  { id: 'm1', start: 0, end: 35, label: 'launch-music.mp3', detail: 'Your upload, fades out at the end' },
];

export const DEMO_VOICE: LaneItem[] = [
  { id: 'v1', start: 0.5, end: 4.5, label: 'Every film starts as an idea.' },
  { id: 'v2', start: 10.5, end: 14.5, label: 'Describe it, and the agent plans the shots.' },
  { id: 'v3', start: 20.5, end: 24.5, label: 'Each picture becomes a clip.' },
  { id: 'v4', start: 30.5, end: 34.5, label: 'Then it all comes home.' },
];

export const DEMO_TEXT: LaneItem[] = [
  { id: 't1', start: 0, end: 2.4, label: 'Title' },
  { id: 't2', start: 2.5, end: 4.5, label: 'Caption', detail: 'from the voiceover' },
  { id: 't3', start: 10.5, end: 14.5, label: 'Caption' },
  { id: 't4', start: 20.5, end: 24.5, label: 'Caption' },
  { id: 't5', start: 30.5, end: 34.5, label: 'Caption' },
];

/** Clip sound: only models that make sound give a clip its own track. */
export const DEMO_CLIP_SOUND: LaneItem[] = [
  { id: 's1', start: 30, end: 35, label: 'Clip 7→8 sound', detail: 'thunder, waves' },
];
