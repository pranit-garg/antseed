import { describe, expect, it } from 'vitest';
import type { ChatModel } from '../../../types/bridge';
import { designRowBy, designRowPrice, isAgentTab, sharedTeeTag } from './ChatModelDropdown';

function model(over: Partial<ChatModel> = {}): ChatModel {
  return {
    id: 'test-model',
    label: 'Test model',
    type: 'text',
    protocol: 'openai-chat-completions',
    supportsImages: false,
    sellers: 2,
    free: false,
    minImageUsd: null,
    freeSellerId: null,
    freeForStakers: false,
    tee: false,
    toolUse: false,
    reasoning: false,
    inputUsdPerMillion: 1.83,
    outputUsdPerMillion: 9.15,
    ...over,
  };
}

describe('designRowPrice', () => {
  it('writes both token prices in full, with no dot separator', () => {
    const price = designRowPrice(model());
    expect(price?.amount).toMatch(/^from .+ in, .+ out$/);
    expect(price?.amount).not.toContain('·');
    expect(price?.perMillion).toBe(true);
    expect(price?.note).toBeNull();
  });

  it('leaves the price out when the model lists none', () => {
    expect(designRowPrice(model({ inputUsdPerMillion: null, outputUsdPerMillion: null }))).toBeNull();
  });

  it('says Free for a free model, without /M', () => {
    expect(designRowPrice(model({ free: true }))).toEqual({ amount: 'Free', perMillion: false, note: null });
  });

  it('adds free for stakers as plain text after the price', () => {
    expect(designRowPrice(model({ freeForStakers: true }))?.note).toBe('free for stakers');
  });
});

describe('sharedTeeTag', () => {
  it('finds the tag every row repeats', () => {
    expect(sharedTeeTag([model({ tee: true }), model({ tee: true })])?.label).toBe('Partial TEE');
  });

  it('is null when rows differ, have none, or there is one row', () => {
    expect(sharedTeeTag([model({ tee: true }), model()])).toBeNull();
    expect(sharedTeeTag([model(), model()])).toBeNull();
    expect(sharedTeeTag([model({ tee: true })])).toBeNull();
  });
});

describe('designRowBy', () => {
  const router = model({ tee: true, router: { sellerName: 'Seller', priceUsdPerRequest: 0, models: 3 } });

  it('joins the maker and the TEE level with a comma', () => {
    expect(designRowBy(router, true)).toBe('by Seller, partial TEE');
  });

  it('drops the TEE level when the caption already says it', () => {
    expect(designRowBy(router, false)).toBe('by Seller');
  });
});

describe('isAgentTab', () => {
  it('keeps only Auto and Text', () => {
    expect((['auto', 'text', 'image', 'video', 'decision'] as const).filter(isAgentTab)).toEqual(['auto', 'text']);
  });
});
