import { createContext, createElement, type ReactElement, type ReactNode } from 'react';
import { parseStudioPlan, parseStudioQuote, studioCardJson, studioQuoteSum } from '../../../../../shared/studio-quote.js';

/** Why a card's buttons are off: the agent is working, or the chat has no model. Null when an answer can be sent. */
export type StudioCardBlock = 'busy' | 'model' | null;

/** What a quote or plan card knows about the chat around its message. ChatView provides it in test builds. */
export type StudioCardScope = {
  /** Conversation id and message key: the same for as long as the message is in the chat. */
  id: string;
  /** The agent is still writing this message. */
  streaming: boolean;
  /** The text of the first user message after this one, or null while there is none. */
  reply: string | null;
  /** When that user message was written (ms), when the chat carries a time for it. Left out when the scope is built without it. */
  replyAt?: number | null;
  /** A later message holds another quote or plan card. */
  newerCard: boolean;
  /** The quote and plan cards in this message, in order (see studioCardKey). */
  cards: readonly string[];
  /** For each card in `cards`: what earlier quotes in this chat were paid without asking, in dollars. */
  paidBefore?: readonly number[];
  /** The app itself is on Bypass permissions. */
  bypass: boolean;
  blocked: StudioCardBlock;
  /** Sends the answer as the user's message. False when the chat did not take it. */
  send: (text: string) => boolean;
};

export type StudioCardStatus = 'readonly' | 'approved' | 'declined' | 'changed' | 'replaced' | 'sending' | 'open';

export type StudioCardKinds = { quote: boolean; plan: boolean };

export type StudioCardThread = Pick<StudioCardScope, 'streaming' | 'reply' | 'replyAt' | 'newerCard' | 'cards' | 'paidBefore'>;

/** The chat fields that decide whether a card may send, named as in the UI state. */
type StudioCardChat = {
  chatActiveConversation: string | null;
  chatSending: boolean;
  chatSendingConversationIds: readonly string[];
  chatStreamingMessage: unknown;
  chatSelectedModelId: string;
  chatInputDisabled: boolean;
};

export const StudioCardScopeContext = createContext<StudioCardScope | null>(null);

/** The plain code block for a studio fence, shown when the block is not a whole quote or plan. */
export const StudioCardFallback = createContext<ReactNode>(null);

/** Puts a chat bubble inside its card scope. Without a scope the bubble comes back as it is. */
export function withStudioCardScope(scope: StudioCardScope | null, bubble: ReactElement): ReactElement {
  return scope ? createElement(StudioCardScopeContext.Provider, { value: scope }, bubble) : bubble;
}

/** One card's text without its spacing: the same card reads the same however the block was laid out. */
export function studioCardKey(code: string): string {
  return code.replace(/\s+/g, '');
}

/** The words of a chat message: its text, or its text blocks joined. Tool calls and their results are left out. */
export function studioMessageText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content as unknown[]) {
    if (block === null || typeof block !== 'object') continue;
    const typed = block as { type?: unknown; text?: unknown };
    if (typed.type === 'text' && typeof typed.text === 'string') parts.push(typed.text);
  }
  return parts.join('\n\n');
}

function messageStreaming(content: unknown): boolean {
  return Array.isArray(content)
    && (content as unknown[]).some((block) => block !== null && typeof block === 'object' && Boolean((block as { streaming?: unknown }).streaming));
}

/** One whole card found in a message's text. `paidUsd` is what a quote says was paid without asking, else 0. */
type FoundCard = { key: string; paidUsd: number };

function foundCards(text: string, kinds: StudioCardKinds): FoundCard[] {
  const found: FoundCard[] = [];
  if (!text.includes('```studio-')) return found;
  // A fence the agent has not closed yet runs to the end of the text.
  const fence = /(?:^|\n) {0,3}```(studio-quote|studio-plan)[ \t]*\r?\n([\s\S]*?)(?:\r?\n {0,3}```|$)/g;
  let match = fence.exec(text);
  while (match !== null) {
    const code = match[2] ?? '';
    if (match[1] === 'studio-quote') {
      const quote = kinds.quote ? parseStudioQuote(studioCardJson(code)) : null;
      if (quote !== null) found.push({ key: studioCardKey(code), paidUsd: quote.bypass ? studioQuoteSum(quote) : 0 });
    } else if (kinds.plan && parseStudioPlan(studioCardJson(code)) !== null) {
      found.push({ key: studioCardKey(code), paidUsd: 0 });
    }
    match = fence.exec(text);
  }
  return found;
}

/** The quote and plan cards a message's text holds, in order. A block that is not a whole card yet is not one. */
export function studioCardKeys(text: string, kinds: StudioCardKinds): string[] {
  return foundCards(text, kinds).map((card) => card.key);
}

/** The cards in one message, for example the one the agent is writing now. */
export function studioMessageCards(message: unknown, kinds: StudioCardKinds): string[] {
  if (message === null || typeof message !== 'object') return [];
  return studioCardKeys(studioMessageText((message as { content?: unknown }).content), kinds);
}

/**
 * For each assistant message: the user's first message after it (the answer to its cards) and whether a later
 * message holds a newer card. Keyed by the message key the chat already uses.
 */
export function studioCardThreads(messages: ReadonlyArray<{ key: string; message: unknown }>, kinds: StudioCardKinds): Map<string, StudioCardThread> {
  const threads = new Map<string, StudioCardThread>();
  // Down the chat first: each message's cards, and what was paid without asking before each of them.
  const byIndex = new Map<number, { cards: string[]; paidBefore: number[] }>();
  let paid = 0;
  messages.forEach((entry, index) => {
    if (entry.message === null || typeof entry.message !== 'object') return;
    const message = entry.message as { role?: unknown; content?: unknown };
    if (message.role !== 'assistant') return;
    const cards: string[] = [];
    const paidBefore: number[] = [];
    for (const card of foundCards(studioMessageText(message.content), kinds)) {
      cards.push(card.key);
      paidBefore.push(paid);
      paid = Math.round((paid + card.paidUsd) * 100) / 100;
    }
    byIndex.set(index, { cards, paidBefore });
  });
  let reply: string | null = null;
  let replyAt: number | null = null;
  let newerCard = false;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const entry = messages[index];
    if (!entry || entry.message === null || typeof entry.message !== 'object') continue;
    const message = entry.message as { role?: unknown; content?: unknown };
    if (message.role === 'user') {
      reply = studioMessageText(message.content);
      replyAt = studioMessageTime(entry.message);
      continue;
    }
    if (message.role !== 'assistant') continue;
    const cards = byIndex.get(index)?.cards ?? [];
    const paidBefore = byIndex.get(index)?.paidBefore ?? [];
    threads.set(entry.key, { streaming: messageStreaming(message.content), reply, replyAt, newerCard, cards, paidBefore });
    if (cards.length > 0) newerCard = true;
  }
  return threads;
}

/** What the user's message after a card means for it. */
export function studioCardReply(reply: string): 'approved' | 'declined' | 'changed' {
  // A message about a selected shot or clip starts with the app's own "[Studio: …]" line; the user's words follow it.
  const said = reply.replace(/^\s*\[Studio:[^\n]*\n?/, '').trim();
  if (/^yes\b/i.test(said)) return 'approved';
  if (/^not now\b/i.test(said)) return 'declined';
  return 'changed';
}

/** A newer card replaces this one: in a later message, or further down the same message. */
export function studioCardReplaced(scope: Pick<StudioCardScope, 'newerCard' | 'cards'>, code: string): boolean {
  if (scope.newerCard) return true;
  const at = scope.cards.lastIndexOf(studioCardKey(code));
  return at !== -1 && at < scope.cards.length - 1;
}

/**
 * What a card shows. The chat decides: the user's message after the card is its answer, a newer card replaces an
 * unanswered one, and only then does the card's own "sending" count. Outside a chat scope the card is read-only.
 */
export function studioCardStatus(card: { scoped: boolean; reply: string | null; replaced: boolean; sending: boolean }): StudioCardStatus {
  if (!card.scoped) return 'readonly';
  if (card.reply !== null) return studioCardReply(card.reply);
  if (card.replaced) return 'replaced';
  return card.sending ? 'sending' : 'open';
}

/** The card id an answer names, as the Approve button writes it: "(quote q3)" or "(plan p1)". Null when it names none. */
export function studioReplyCardId(reply: string): string | null {
  const match = /\((?:quote|plan) ([A-Za-z0-9][A-Za-z0-9_-]{0,15})\)/.exec(reply);
  return match?.[1] ?? null;
}

/**
 * A yes that names another card is not a yes to this one, so this card never reads as paid for it.
 * A yes that names no card counts as before.
 */
export function studioCardStatusFor(status: StudioCardStatus, reply: string | null, id: string | null): StudioCardStatus {
  if (status !== 'approved' || reply === null) return status;
  const named = studioReplyCardId(reply);
  return named === null || named === id ? status : 'replaced';
}

/** When a chat message was written, in ms, for a message that carries a time (`createdAt` or `timestamp`). Null otherwise. */
export function studioMessageTime(message: unknown): number | null {
  if (message === null || typeof message !== 'object') return null;
  const timed = message as { createdAt?: unknown; timestamp?: unknown };
  for (const value of [timed.createdAt, timed.timestamp]) {
    // A count this small is in seconds, not ms.
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value < 1e11 ? value * 1000 : value;
    if (typeof value === 'string') {
      const parsed = Date.parse(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

const MONTHS: readonly string[] = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A day as the cards write it, in the user's own time: "11 Dec". Empty for a time that is not one. */
export function studioDayMonth(ms: number): string {
  if (!Number.isFinite(ms)) return '';
  const date = new Date(ms);
  const month = MONTHS[date.getMonth()] ?? '';
  return month ? `${String(date.getDate())} ${month}` : '';
}

/** What earlier quotes in this chat were paid without asking, before this card. Null when the chat did not say. */
export function studioPaidBefore(scope: Pick<StudioCardScope, 'cards' | 'paidBefore'>, code: string): number | null {
  const at = scope.cards.lastIndexOf(studioCardKey(code));
  const paid = at === -1 ? undefined : scope.paidBefore?.[at];
  return typeof paid === 'number' && Number.isFinite(paid) ? paid : null;
}

/** Whether the open chat can take a card's answer now. */
export function studioCardBlock(chat: StudioCardChat): StudioCardBlock {
  const busy = chat.chatActiveConversation
    ? chat.chatSendingConversationIds.includes(chat.chatActiveConversation)
    : chat.chatSending;
  if (busy || Boolean(chat.chatStreamingMessage)) return 'busy';
  if (!chat.chatSelectedModelId) return 'model';
  return chat.chatInputDisabled ? 'busy' : null;
}
