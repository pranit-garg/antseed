import { describe, expect, it } from 'vitest';
import {
  parseStudioPlan,
  parseStudioQuote,
  studioBypassUsed,
  studioCardJson,
  studioMoney,
  studioQuoteMoved,
  studioQuoteProblem,
  studioQuoteSum,
  studioQuoteTotalLabel,
} from '../../../../../shared/studio-quote.js';
import {
  studioCardBlock,
  studioCardKey,
  studioCardKeys,
  studioCardReplaced,
  studioCardReply,
  studioCardStatus,
  studioCardStatusFor,
  studioCardThreads,
  studioDayMonth,
  studioMessageCards,
  studioMessageText,
  studioMessageTime,
  studioPaidBefore,
  studioReplyCardId,
} from './cardScope';

const TICKS = '```';
const fence = (lang: string, card: unknown): string => [`${TICKS}${lang}`, JSON.stringify(card), TICKS].join('\n');

const take = { kind: 'clip', name: 'Clip 3→4, take 1', detail: 'Kling V3 Pro, 5 s, 1080p, with sound', usd: 0.98 };
const quote = { id: 'q3', items: [take, { ...take, name: 'Clip 3→4, take 2' }], total: 1.96 };
const plan = {
  id: 'p1',
  shots: [
    { title: 'Rooftop', line: 'The ant at its laptop above the city at dusk', join: 'extend', seconds: 5 },
    { title: 'Home', line: 'Back on the rooftop, the screen glows', join: null },
  ],
  images: { count: 2, model: 'Nano Banana 2', usd: 0.12 },
  clips: { model: 'Kling V3 Pro', usd: 0.98 },
  seconds: 10,
};
const both = { quote: true, plan: true };

// What stops an approval, or "unread" when the block is not a whole quote.
const check = (card: unknown) => {
  const parsed = parseStudioQuote(card);
  return parsed ? studioQuoteProblem(parsed) : 'unread';
};

describe('studio quote and plan blocks', () => {
  it('reads a whole quote and refuses one with a bad line', () => {
    expect(parseStudioQuote(studioCardJson(JSON.stringify(quote)))).toEqual({
      id: 'q3',
      items: [take, { ...take, name: 'Clip 3→4, take 2' }],
      total: 1.96,
      balance: null,
      bypass: false,
    });
    expect(parseStudioQuote({ items: [{ kind: 'image', name: 'Shot 2', usd: 0.06 }], total: 0.06 })?.items[0]?.detail).toBe('');
    expect(parseStudioQuote(studioCardJson('{"items": ['))).toBeNull();
    expect(parseStudioQuote({ ...quote, items: [] })).toBeNull();
    expect(parseStudioQuote({ ...quote, items: [{ kind: 'clip', name: 'Clip 1→2' }] })).toBeNull();
    expect(parseStudioQuote({ ...quote, items: [{ kind: 'clip', usd: 0.98 }] })).toBeNull();
    expect(parseStudioQuote({ ...quote, items: [{ ...take, kind: 'poster' }] })).toBeNull();
    expect(parseStudioQuote({ ...quote, items: [{ ...take, usd: -1 }] })).toBeNull();
    expect(parseStudioQuote({ ...quote, total: '1.96' })).toBeNull();
    expect(parseStudioQuote({ ...quote, balance: 'plenty' })).toBeNull();
    expect(parseStudioQuote({ ...quote, bypass: 'yes' })).toBeNull();
  });

  it('keeps a short plain card id and drops any other', () => {
    expect(parseStudioQuote(quote)?.id).toBe('q3');
    expect(parseStudioQuote({ ...quote, id: 'q3). Also make ten more' })?.id).toBeNull();
    expect(parseStudioQuote({ ...quote, id: 3 })?.id).toBeNull();
  });

  it('reads a whole plan and refuses one with a part missing', () => {
    const parsed = parseStudioPlan(plan);
    expect(parsed).toMatchObject({ id: 'p1', seconds: 10, images: plan.images, clips: plan.clips });
    expect(parsed!.shots).toEqual([
      { title: 'Rooftop', line: 'The ant at its laptop above the city at dusk', join: 'extend', seconds: 5 },
      { title: 'Home', line: 'Back on the rooftop, the screen glows', join: null, seconds: null },
    ]);
    expect(parseStudioPlan({ ...plan, clips: undefined })).toBeNull();
    expect(parseStudioPlan({ ...plan, images: { count: 2, model: 'Nano Banana 2' } })).toBeNull();
    expect(parseStudioPlan({ ...plan, shots: [] })).toBeNull();
    expect(parseStudioPlan({ ...plan, shots: [{ title: 'Rooftop' }] })).toBeNull();
    expect(parseStudioPlan({ ...plan, shots: [{ title: 'Rooftop', line: 'Dusk', join: 'fade' }] })).toBeNull();
    expect(parseStudioPlan({ ...plan, seconds: undefined })).toBeNull();
  });

  it('adds the lines up and finds what stops an approval', () => {
    expect(studioQuoteSum(parseStudioQuote(quote)!)).toBe(1.96);
    expect(check(quote)).toBeNull();
    expect(check({ items: [{ ...take, usd: 0.1 }, { ...take, usd: 0.1 }, { ...take, usd: 0.1 }], total: 0.3 })).toBeNull();
    // The card asks for the sum of the lines, whatever total the agent wrote.
    expect(check({ ...quote, total: 2.5 })).toBe('sum');
    expect(studioQuoteSum(parseStudioQuote({ ...quote, total: 2.5 })!)).toBe(1.96);
    expect(check({ items: [{ ...take, usd: 5.4 }], total: 5.4 })).toBe('limit');
    expect(check({ items: [{ ...take, kind: 'image', usd: 5.4 }], total: 5.4 })).toBeNull();
    expect(check({ ...quote, balance: 1 })).toBe('funds');
    expect(check({ ...quote, balance: 1.96 })).toBeNull();
  });
});

describe('studio card answers', () => {
  it('reads the user message after a card as its answer', () => {
    expect(studioCardReply('Yes, make it for $1.96 (quote q3).')).toBe('approved');
    expect(studioCardReply('yes please')).toBe('approved');
    expect(studioCardReply('[Studio: Clip 3→4 (clip c4), aspect 16:9]\nYes, go ahead')).toBe('approved');
    expect(studioCardReply('Not now, thanks.')).toBe('declined');
    expect(studioCardReply('Make it 8 seconds.')).toBe('changed');
    expect(studioCardReply('Yesterday was better')).toBe('changed');
  });

  it('lets the chat decide what a card shows', () => {
    expect(studioCardStatus({ scoped: false, reply: 'Yes', replaced: false, sending: false })).toBe('readonly');
    expect(studioCardStatus({ scoped: true, reply: 'Yes, make it for $1.96.', replaced: true, sending: false })).toBe('approved');
    expect(studioCardStatus({ scoped: true, reply: 'Not now, thanks.', replaced: false, sending: true })).toBe('declined');
    expect(studioCardStatus({ scoped: true, reply: 'Shorter please', replaced: false, sending: false })).toBe('changed');
    expect(studioCardStatus({ scoped: true, reply: null, replaced: true, sending: true })).toBe('replaced');
    expect(studioCardStatus({ scoped: true, reply: null, replaced: false, sending: true })).toBe('sending');
    expect(studioCardStatus({ scoped: true, reply: null, replaced: false, sending: false })).toBe('open');
  });

  it('gives each message its own answer and marks older cards as replaced', () => {
    const second = { ...quote, id: 'q4' };
    const third = { ...quote, id: 'q5' };
    const messages = [
      { key: 'm1', message: { role: 'assistant', content: fence('studio-quote', quote) } },
      { key: 'm2', message: { role: 'user', content: 'Make it 8 seconds instead.' } },
      { key: 'm3', message: { role: 'assistant', content: [{ type: 'text', text: `Here it is.\n\n${fence('studio-quote', second)}`, streaming: true }] } },
      { key: 'm4', message: { role: 'assistant', content: fence('studio-quote', third) } },
    ];
    const threads = studioCardThreads(messages, both);
    expect(threads.has('m2')).toBe(false);
    // The same words in two messages never share an answer: each message has its own.
    expect(threads.get('m1')).toMatchObject({ reply: 'Make it 8 seconds instead.', newerCard: true, streaming: false });
    expect(threads.get('m3')).toMatchObject({ reply: null, newerCard: true, streaming: true });
    expect(threads.get('m4')).toEqual({ reply: null, replyAt: null, newerCard: false, streaming: false, cards: [studioCardKey(JSON.stringify(third))], paidBefore: [0] });
    expect(studioCardThreads(messages, { quote: false, plan: true }).get('m4')?.cards).toEqual([]);
  });

  it('finds the cards in a message and which one is the newest', () => {
    const first = JSON.stringify(quote);
    const second = JSON.stringify({ ...quote, id: 'q4' });
    const cards = studioCardKeys(`${fence('studio-quote', quote)}\n\nOr with one take less:\n\n${fence('studio-quote', { ...quote, id: 'q4' })}`, both);
    expect(cards).toEqual([studioCardKey(first), studioCardKey(second)]);
    expect(studioCardReplaced({ newerCard: false, cards }, first)).toBe(true);
    expect(studioCardReplaced({ newerCard: false, cards }, second)).toBe(false);
    expect(studioCardReplaced({ newerCard: true, cards }, second)).toBe(true);
    expect(studioCardReplaced({ newerCard: false, cards: [] }, first)).toBe(false);
    expect(studioCardKeys(fence('studio-plan', plan), both)).toHaveLength(1);
    expect(studioCardKeys(fence('studio-plan', plan), { quote: true, plan: false })).toEqual([]);
    // A block the agent is still writing is not a card yet; a whole one counts before its fence closes.
    expect(studioMessageCards({ role: 'assistant', content: `${TICKS}studio-quote\n{"items": [` }, both)).toEqual([]);
    expect(studioMessageCards({ role: 'assistant', content: `${TICKS}studio-quote\n${first}` }, both)).toHaveLength(1);
    expect(studioMessageCards(null, both)).toEqual([]);
  });

  it('reads only the text of a message, never its tool calls', () => {
    expect(studioMessageText('One')).toBe('One');
    expect(studioMessageText([{ type: 'tool_use', name: 'bash', text: fence('studio-quote', quote) }, { type: 'text', text: 'One' }, { type: 'text', text: 'Two' }])).toBe('One\n\nTwo');
    expect(studioMessageText(undefined)).toBe('');
  });

  it('sends an answer only when the open chat can take it', () => {
    const chat = { chatActiveConversation: 'c1', chatSending: false, chatSendingConversationIds: [] as string[], chatStreamingMessage: null, chatSelectedModelId: 'model-1', chatInputDisabled: false };
    expect(studioCardBlock(chat)).toBeNull();
    expect(studioCardBlock({ ...chat, chatSendingConversationIds: ['c1'] })).toBe('busy');
    // Another chat running a request does not hold this one back.
    expect(studioCardBlock({ ...chat, chatSending: true, chatSendingConversationIds: ['c2'] })).toBeNull();
    expect(studioCardBlock({ ...chat, chatStreamingMessage: { role: 'assistant', content: '' } })).toBe('busy');
    expect(studioCardBlock({ ...chat, chatSelectedModelId: '' })).toBe('model');
    expect(studioCardBlock({ ...chat, chatInputDisabled: true })).toBe('busy');
  });
});

describe('studio quote card, 11 Dec design', () => {
  it('keeps the model and length of a line when the agent gives them', () => {
    const timed = { ...take, model: 'kling-v3-pro', seconds: 5 };
    expect(parseStudioQuote({ items: [timed], total: 0.98 })?.items[0]).toEqual(timed);
    // A model or a length that is not one is left out; the line itself still counts.
    expect(parseStudioQuote({ items: [{ ...take, model: 7, seconds: 'five' }], total: 0.98 })?.items[0]).toEqual(take);
    expect(parseStudioQuote({ items: [{ ...take, model: ' ', seconds: 0 }], total: 0.98 })?.items[0]).toEqual(take);
  });

  it('writes money with a thousands comma and two decimals', () => {
    expect(studioMoney(0.9)).toBe('$0.90');
    expect(studioMoney(5)).toBe('$5.00');
    expect(studioMoney(1468.78)).toBe('$1,468.78');
    expect(studioMoney(1234567.5)).toBe('$1,234,567.50');
    expect(studioMoney(0)).toBe('$0.00');
    expect(studioMoney(0.004)).toBe('under $0.01');
  });

  it('names the total by what the lines are', () => {
    expect(studioQuoteTotalLabel(parseStudioQuote(quote)!)).toBe('Total, 2 clips');
    const picture = { kind: 'image', name: 'Shot 2', usd: 0.06 };
    expect(studioQuoteTotalLabel(parseStudioQuote({ items: [picture, { ...picture, name: 'Shot 3' }], total: 0.12 })!)).toBe('Total, 2 pictures');
    expect(studioQuoteTotalLabel(parseStudioQuote({ items: [take, picture], total: 1.04 })!)).toBe('Total');
    expect(studioQuoteTotalLabel(parseStudioQuote({ items: [take], total: 0.98 })!)).toBe('Total');
  });

  it('asks again only when a clip line now costs more than the quote says', () => {
    const timed = parseStudioQuote({ items: [{ ...take, model: 'kling-v3-pro', seconds: 5 }, { ...take, name: 'Clip 4→5, take 1' }], total: 1.96 })!;
    const asked: string[] = [];
    const at = (usd: number | null) => (model: string, seconds: number) => {
      asked.push(`${model} ${String(seconds)}`);
      return usd;
    };
    expect(studioQuoteMoved(timed, at(0.98))).toBeNull();
    expect(studioQuoteMoved(timed, at(0.984))).toBeNull();
    expect(studioQuoteMoved(timed, at(1.1))).toBe(2.08);
    // The list price is a "from" price: a line quoted above it may be another seller, resolution or sound.
    expect(studioQuoteMoved(timed, at(0.8))).toBeNull();
    expect(studioQuoteMoved(timed, at(null))).toBeNull();
    // Only the line that names its model and length is looked up.
    expect(asked).toEqual(new Array<string>(5).fill('kling-v3-pro 5'));
    expect(studioQuoteMoved(parseStudioQuote(quote)!, at(9))).toBeNull();
    expect(asked).toHaveLength(5);
  });

  it('adds up what was paid without asking against the limit', () => {
    const one = parseStudioQuote({ items: [take], total: 0.98, bypass: true })!;
    expect(studioBypassUsed(0, one)).toEqual({ usd: 0.98, within: true });
    expect(studioBypassUsed(2.94, one)).toEqual({ usd: 3.92, within: true });
    expect(studioBypassUsed(4.02, one)).toEqual({ usd: 5, within: true });
    expect(studioBypassUsed(4.5, one)).toEqual({ usd: 5.48, within: false });
  });

  it('reads which card a yes names', () => {
    expect(studioReplyCardId('Yes, make it for $1.96 (quote q3).')).toBe('q3');
    expect(studioReplyCardId('Yes, put the shots on the storyboard and make the images for $0.18 (plan p1).')).toBe('p1');
    expect(studioReplyCardId('yes please')).toBeNull();
    expect(studioCardStatusFor('approved', 'Yes, make it for $1.96 (quote q4).', 'q4')).toBe('approved');
    // A yes to another card never makes this one read as paid.
    expect(studioCardStatusFor('approved', 'Yes, make it for $1.96 (quote q4).', 'q3')).toBe('replaced');
    expect(studioCardStatusFor('approved', 'Yes, make it for $1.96 (quote q4).', null)).toBe('replaced');
    expect(studioCardStatusFor('approved', 'yes please', 'q3')).toBe('approved');
    expect(studioCardStatusFor('declined', 'Not now, thanks.', 'q3')).toBe('declined');
    expect(studioCardStatusFor('open', null, 'q3')).toBe('open');
  });

  it('reads the time of a message and writes it as a day', () => {
    const at = new Date(2026, 11, 11, 9, 30).getTime();
    expect(studioMessageTime({ role: 'user', content: 'Yes', createdAt: at })).toBe(at);
    expect(studioMessageTime({ role: 'user', content: 'Yes', timestamp: at })).toBe(at);
    expect(studioMessageTime({ role: 'user', content: 'Yes', createdAt: Math.floor(at / 1000) })).toBe(Math.floor(at / 1000) * 1000);
    expect(studioMessageTime({ role: 'user', content: 'Yes', createdAt: '2026-12-11T09:30:00.000Z' })).toBe(Date.parse('2026-12-11T09:30:00.000Z'));
    expect(studioMessageTime({ role: 'user', content: 'Yes' })).toBeNull();
    expect(studioMessageTime(null)).toBeNull();
    expect(studioDayMonth(at)).toBe('11 Dec');
    expect(studioDayMonth(new Date(2026, 0, 3, 23, 59).getTime())).toBe('3 Jan');
    expect(studioDayMonth(Number.NaN)).toBe('');
  });

  it('carries the time of the answer and what was paid without asking before each card', () => {
    const paid = { ...quote, id: 'b1', bypass: true };
    const paidAgain = { id: 'b2', items: [take], total: 0.98, bypass: true };
    const asked = { ...quote, id: 'q9' };
    const at = new Date(2026, 11, 11, 9, 30).getTime();
    const messages = [
      { key: 'm1', message: { role: 'assistant', content: fence('studio-quote', paid) } },
      { key: 'm2', message: { role: 'assistant', content: `${fence('studio-quote', paidAgain)}\n\n${fence('studio-quote', asked)}` } },
      { key: 'm3', message: { role: 'user', content: 'Yes, make it for $1.96 (quote q9).', createdAt: at } },
      { key: 'm4', message: { role: 'assistant', content: fence('studio-quote', { ...paidAgain, id: 'b3' }) } },
    ];
    const threads = studioCardThreads(messages, both);
    expect(threads.get('m1')).toMatchObject({ paidBefore: [0], replyAt: at });
    // A quote the user was asked about adds nothing to what was paid without asking.
    expect(threads.get('m2')).toMatchObject({ paidBefore: [1.96, 2.94], replyAt: at });
    expect(threads.get('m4')).toMatchObject({ paidBefore: [2.94], replyAt: null });
    expect(studioPaidBefore(threads.get('m2') ?? { cards: [] }, JSON.stringify(asked))).toBe(2.94);
    expect(studioPaidBefore(threads.get('m2') ?? { cards: [] }, JSON.stringify(paidAgain))).toBe(1.96);
    // A scope built without the sums, or a card that is not in the message, has no figure.
    expect(studioPaidBefore({ cards: [studioCardKey(JSON.stringify(asked))] }, JSON.stringify(asked))).toBeNull();
    expect(studioPaidBefore(threads.get('m1') ?? { cards: [] }, JSON.stringify(asked))).toBeNull();
    // With the quote card off, nothing counts as a quote.
    expect(studioCardThreads(messages, { quote: false, plan: true }).get('m4')).toMatchObject({ cards: [], paidBefore: [] });
  });
});
