import { studioNext } from './flags';
import { formatUsd } from './format';

/**
 * The models the Studio controls offer: each one's name, lengths, sound, resolution and whether it can land on the
 * next shot. Prices on screen do not come from here: they come from the gateway's live model list (studioPrices.ts).
 * The perSecond and price numbers are the lowest seller prices read on 7 Dec 2026. They are never shown; they only
 * say which model cost more then, as a sort order. A voice's per1k is used for one thing: to say that a short
 * voiceover is under $0.01.
 */
export type VideoModel = {
  id: string;
  name: string;
  /** The lowest seller's USD per second on 7 Dec 2026, at the resolution named. Never shown: a sort order only. */
  perSecond: number;
  resolution: string;
  /** Makes its own sound track. */
  sound: boolean;
  /** Takes an end frame, so the clip can land on the next shot (Extend). */
  landsOnNext: boolean;
  lengths: number[];
  note?: string;
};

export const CLIP_MODELS: VideoModel[] = [
  { id: 'fal-ai/kling-video/v3/pro/image-to-video', name: 'Kling V3 Pro', perSecond: 0.196, resolution: 'HD', sound: true, landsOnNext: true, lengths: [3, 5, 8, 10, 15] },
  { id: 'fal-ai/kling-video/v3/standard/image-to-video', name: 'Kling V3 Standard', perSecond: 0.1449, resolution: 'HD', sound: true, landsOnNext: true, lengths: [3, 5, 8, 10, 15] },
  { id: 'seedance-2-5-image-to-video', name: 'Seedance 2.5', perSecond: 0.2, resolution: '720p', sound: true, landsOnNext: true, lengths: [4, 5, 8, 10, 15] },
  { id: 'seedance-2-0-fast-image-to-video', name: 'Seedance 2.0 Fast', perSecond: 0.0915, resolution: '720p', sound: true, landsOnNext: true, lengths: [4, 5, 8, 10, 15] },
  { id: 'alibaba/wan-3.0/image-to-video', name: 'Wan 3.0', perSecond: 0.1, resolution: '720p', sound: false, landsOnNext: true, lengths: [2, 3, 5, 8, 10] },
  { id: 'minimax/h3/image-to-video', name: 'MiniMax H3', perSecond: 0.06, resolution: '768p', sound: false, landsOnNext: true, lengths: [5, 8, 10] },
  { id: 'xai/grok-imagine-video/v1.5/lite/image-to-video', name: 'Grok Imagine Video Lite', perSecond: 0.03, resolution: '720p', sound: false, landsOnNext: false, lengths: [1, 3, 5, 8, 10] },
  { id: 'fal-ai/veo3.1/fast/image-to-video', name: 'Veo 3.1 Fast', perSecond: 0.09075, resolution: '720p', sound: true, landsOnNext: false, lengths: [4, 6, 8] },
];

export const EDIT_MODELS: VideoModel[] = [
  { id: 'kling/v4/video-to-video/edit', name: 'Kling V4 Edit', perSecond: 0.21, resolution: '720p', sound: false, landsOnNext: true, lengths: [], note: 'Keeps the rest of the clip' },
  { id: 'fal-ai/wan/v2.7/edit-video', name: 'Wan 2.7 Edit', perSecond: 0.1, resolution: '720p', sound: false, landsOnNext: false, lengths: [] },
];

export type ImageModel = { id: string; name: string; price: number; note?: string };

export const SHOT_MODELS: ImageModel[] = [
  { id: 'nano-banana-2', name: 'Nano Banana 2', price: 0.055 },
  { id: 'seedream-v5-pro', name: 'Seedream V5 Pro', price: 0.033 },
  { id: 'qwen-image-3', name: 'Qwen Image 3', price: 0.022 },
  { id: 'fal-ai/flux-2-pro', name: 'Flux 2 Pro', price: 0.0165 },
];

/** Text-to-speech voices on the network: USD per 1,000 characters. */
/** `voice`: a voice the seller lists (gateway catalog, 8 Dec 2026), sent unless the user names another. */
export type Voice = { id: string; name: string; per1k: number; sample: string; voice?: string };

export const VOICES: Voice[] = [
  { id: 'tts-elevenlabs-turbo-v2-5', name: 'ElevenLabs Turbo 2.5', per1k: 0.0344, sample: 'Warm, natural', voice: 'Rachel' },
  { id: 'tts-minimax-speech-02-hd', name: 'MiniMax Speech 02 HD', per1k: 0.0688, sample: 'Clear, studio' },
  { id: 'tts-gemini-3-1-flash', name: 'Gemini 3.1 Flash TTS', per1k: 0.1031, sample: 'Expressive' },
  { id: 'tts-inworld-1-5-max', name: 'Inworld 1.5 Max', per1k: 0.0069, sample: 'Friendly' },
  { id: 'tts-kokoro', name: 'Kokoro', per1k: 0.0019, sample: 'Light, fast', voice: 'af_heart' },
];

export function usd(value: number): string {
  // New design (11 Dec): one money format for all of Studio, with a thousands comma.
  if (studioNext('design')) return formatUsd(value);
  if (value > 0 && value < 0.01) return 'under $0.01';
  return `$${value.toFixed(2)}`;
}
