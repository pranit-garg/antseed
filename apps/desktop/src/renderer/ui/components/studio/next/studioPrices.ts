import { useMemo } from 'react';
import type { ChatModel } from '../../../../../shared/chat-gateway-types.js';
import { useUiSelector } from '../../../hooks/useUiSelector';
import type { StudioCardBlock } from './cardScope';
import { usd } from './catalog';

/** A video model's live price at its lowest seller: per second of video, plus any fixed charge per video. */
export type VideoRate = { perSecondUsd: number; perVideoUsd: number };

/** What the Studio reads of one row of the gateway's model list. */
export type PricedModel = Pick<ChatModel, 'id' | 'minImageUsd' | 'videoPrice'>;

/** Shown in place of a figure while the model list has no price for a model. Never a guess. */
export const PRICE_IN_QUOTE = 'Price in the quote';

function isPrice(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** The live per-second and per-video price of a video model, or null when the list is empty or does not have it. */
export function videoRate(models: readonly PricedModel[], id: string): VideoRate | null {
  const listed = models.find((model) => model.id === id)?.videoPrice;
  if (!listed || !isPrice(listed.perSecondUsd) || !isPrice(listed.perVideoUsd)) return null;
  return { perSecondUsd: listed.perSecondUsd, perVideoUsd: listed.perVideoUsd };
}

/** The live price of one image from an image model (the lowest seller's), or null when the list does not have it. */
export function imagePrice(models: readonly PricedModel[], id: string): number | null {
  const listed = models.find((model) => model.id === id)?.minImageUsd;
  return isPrice(listed) ? listed : null;
}

/** To whole cents, as one line of a quote reads. A price under half a cent stays as it is, so it never reads as free. */
export function toCents(value: number): number {
  const cents = Math.round(value * 100) / 100;
  return cents === 0 && value > 0 ? value : cents;
}

/**
 * What a clip request costs: each take is one line, rounded to cents, and the takes are added up. The one place a
 * clip is priced, so the button and the lines of the quote agree. Null when the model has no live price.
 */
export function clipCost(rate: VideoRate | null, seconds: number, takes = 1): number | null {
  if (rate === null) return null;
  return takes * toCents(rate.perSecondUsd * seconds + rate.perVideoUsd);
}

/** What `count` images cost at one price each, every image a line rounded to cents. Null when there is no live price. */
export function lineCost(unitUsd: number | null, count = 1): number | null {
  if (unitUsd === null) return null;
  return count * toCents(unitUsd);
}

/** The id with the lowest price, when at least two of the ids have a price and one is lower. Null otherwise. */
export function lowestPriced(ids: readonly string[], priceOf: (id: string) => number | null): string | null {
  let lowest: string | null = null;
  let value = Infinity;
  let priced = 0;
  let tied = false;
  for (const id of ids) {
    const price = priceOf(id);
    if (price === null) continue;
    priced += 1;
    if (price < value) {
      lowest = id;
      value = price;
      tied = false;
    } else if (price === value) {
      tied = true;
    }
  }
  return priced > 1 && !tied ? lowest : null;
}

/** A price shown before the quote. It is the lowest seller's, so it says "from"; with no live price it shows no figure. */
export function fromPrice(value: number | null): string {
  if (value === null) return PRICE_IN_QUOTE;
  return value > 0 && value < 0.01 ? usd(value) : `from ${usd(value)}`;
}

/** The same, to follow a comma inside a button: "Make 6 samples, from $0.36". */
export function fromPriceInline(value: number | null): string {
  return value === null ? 'price in the quote' : fromPrice(value);
}

/** The line under an image model in its menu. */
export function imagePriceLine(price: number | null, lowest: boolean): string {
  if (price === null) return PRICE_IN_QUOTE;
  return `${lowest ? 'Lowest price, ' : ''}${fromPrice(lineCost(price))} an image`;
}

/**
 * Voices have no live price in the model list. A short voiceover reads "under $0.01" only when the catalog's
 * number says so; anything longer shows no figure.
 */
export function voicePriceLabel(characters: number, per1k: number): string {
  const cost = (characters / 1000) * per1k;
  return cost > 0 && cost < 0.01 ? usd(cost) : PRICE_IN_QUOTE;
}

/** Why a Studio button cannot send now. The chat's own rule comes first; `canSend` covers what only the project view knows. */
export function studioSendBlock(chat: StudioCardBlock, canSend: boolean): StudioCardBlock {
  return chat ?? (canSend ? null : 'busy');
}

/** The words beside a button that cannot send, or null when it can. */
export function studioSendReason(blocked: StudioCardBlock): string | null {
  if (blocked === 'busy') return 'The agent is working';
  if (blocked === 'model') return 'Pick a model in the chat';
  return null;
}

export type StudioPrices = {
  /** A video model's live price by its catalog id, or null when the list is empty or does not have it. */
  video: (id: string) => VideoRate | null;
  /** An image model's live price for one image, or null. */
  image: (id: string) => number | null;
  /** The video model with the lowest live price for a clip of this length, among these ids. */
  lowestVideo: (ids: readonly string[], seconds: number) => string | null;
  /** The image model with the lowest live price, among these ids. */
  lowestImage: (ids: readonly string[]) => string | null;
};

export function studioPrices(models: readonly PricedModel[]): StudioPrices {
  const video = (id: string) => videoRate(models, id);
  const image = (id: string) => imagePrice(models, id);
  return {
    video,
    image,
    lowestVideo: (ids, seconds) => lowestPriced(ids, (id) => clipCost(video(id), seconds)),
    lowestImage: (ids) => lowestPriced(ids, image),
  };
}

/** Live prices for the models in catalog.ts, from the model list the chat already holds. */
export function useStudioPrices(): StudioPrices {
  const models = useUiSelector((state) => state.chatModels);
  return useMemo(() => studioPrices(models), [models]);
}
