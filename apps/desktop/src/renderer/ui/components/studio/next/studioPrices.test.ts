import { describe, expect, it } from 'vitest';
import { studioCardBlock } from './cardScope';
import { CLIP_MODELS, EDIT_MODELS, SHOT_MODELS, usd } from './catalog';
import {
  clipCost,
  fromPrice,
  fromPriceInline,
  imagePriceLine,
  lineCost,
  lowestPriced,
  studioPrices,
  studioSendBlock,
  studioSendReason,
  voicePriceLabel,
  type PricedModel,
} from './studioPrices';

const KLING_PRO = 'fal-ai/kling-video/v3/pro/image-to-video';
const KLING_STANDARD = 'fal-ai/kling-video/v3/standard/image-to-video';

// The gateway's model list, cut down to what the Studio reads of it.
const live: PricedModel[] = [
  { id: KLING_STANDARD, minImageUsd: null, videoPrice: { perSecondUsd: 0.1449, perVideoUsd: 0 } },
  { id: KLING_PRO, minImageUsd: null, videoPrice: { perSecondUsd: 0.196, perVideoUsd: 0.05 } },
  { id: 'nano-banana-2', minImageUsd: 0.058 },
  { id: 'fal-ai/flux-2-pro', minImageUsd: 0.0165 },
  { id: 'some-text-model', minImageUsd: null },
];

const chat = {
  chatActiveConversation: 'c1',
  chatSending: false,
  chatSendingConversationIds: [] as string[],
  chatStreamingMessage: null,
  chatSelectedModelId: 'a-text-model',
  chatInputDisabled: false,
};

describe('studio prices before the quote', () => {
  it('reads the live price of a catalog model, or null when the list does not have it', () => {
    const prices = studioPrices(live);
    expect(prices.video(KLING_STANDARD)).toEqual({ perSecondUsd: 0.1449, perVideoUsd: 0 });
    expect(prices.image('nano-banana-2')).toBe(0.058);
    // A video model has no image price, an image model no video price, and an unlisted id has neither.
    expect(prices.image(KLING_PRO)).toBeNull();
    expect(prices.video('nano-banana-2')).toBeNull();
    expect(prices.video('seedance-2-5-image-to-video')).toBeNull();
    expect(prices.image('some-text-model')).toBeNull();
    const empty = studioPrices([]);
    expect(empty.video(KLING_PRO)).toBeNull();
    expect(empty.image('nano-banana-2')).toBeNull();
  });

  it('prices a clip as takes times one clip rounded to cents', () => {
    const standard = studioPrices(live).video(KLING_STANDARD);
    expect(clipCost(standard, 5)).toBeCloseTo(0.72, 10);
    // Two takes are two $0.72 lines, as the quote card adds them: $1.44, not $1.45.
    expect(clipCost(standard, 5, 2)).toBeCloseTo(1.44, 10);
    // A fixed charge per video is part of each take.
    expect(clipCost(studioPrices(live).video(KLING_PRO), 5)).toBeCloseTo(1.03, 10);
    expect(clipCost(null, 5, 2)).toBeNull();
    expect(lineCost(0.058, 6)).toBeCloseTo(0.36, 10);
    // Under half a cent never rounds down to free.
    expect(lineCost(0.004, 3)).toBeCloseTo(0.012, 10);
    expect(lineCost(null, 6)).toBeNull();
  });

  it('marks the lowest live price only when there is one to compare', () => {
    const prices = studioPrices(live);
    expect(prices.lowestVideo([KLING_PRO, KLING_STANDARD], 5)).toBe(KLING_STANDARD);
    expect(prices.lowestVideo([KLING_PRO, 'not-listed'], 5)).toBeNull();
    expect(prices.lowestImage(SHOT_MODELS.map((model) => model.id))).toBe('fal-ai/flux-2-pro');
    expect(studioPrices([]).lowestImage(SHOT_MODELS.map((model) => model.id))).toBeNull();
    expect(lowestPriced(['a', 'b'], () => 0.5)).toBeNull();
  });

  it('labels a price with "from", and shows no figure when there is none', () => {
    expect(usd(0.72)).toBe('$0.72');
    expect(usd(0.004)).toBe('under $0.01');
    expect(fromPrice(1.44)).toBe('from $1.44');
    expect(fromPrice(0.004)).toBe('under $0.01');
    expect(fromPrice(null)).toBe('Price in the quote');
    expect(fromPriceInline(0.36)).toBe('from $0.36');
    expect(fromPriceInline(null)).toBe('price in the quote');
    expect(imagePriceLine(0.058, false)).toBe('from $0.06 an image');
    expect(imagePriceLine(0.0165, true)).toBe('Lowest price, from $0.02 an image');
    expect(imagePriceLine(null, true)).toBe('Price in the quote');
    // A voice has no live price: only a short one gets words, from the catalog's number.
    expect(voicePriceLabel(120, 0.0344)).toBe('under $0.01');
    expect(voicePriceLabel(400, 0.1031)).toBe('Price in the quote');
    // The catalog carries no note about price any more.
    expect(JSON.stringify([...CLIP_MODELS, ...EDIT_MODELS, ...SHOT_MODELS])).not.toMatch(/cheap/i);
  });

  it('says why a button cannot send', () => {
    expect(studioSendReason(studioCardBlock(chat))).toBeNull();
    expect(studioSendReason(studioCardBlock({ ...chat, chatSendingConversationIds: ['c1'] }))).toBe('The agent is working');
    expect(studioSendReason(studioCardBlock({ ...chat, chatSelectedModelId: '' }))).toBe('Pick a model in the chat');
    // The chat's own rule comes first; the project view's canSend covers the rest.
    expect(studioSendBlock('model', false)).toBe('model');
    expect(studioSendBlock(null, false)).toBe('busy');
    expect(studioSendBlock(null, true)).toBeNull();
  });
});
