/**
 * A quote or a shot plan the Studio agent writes in the chat as a fenced block (```studio-quote or
 * ```studio-plan, JSON inside). The chat draws a card only for a block that passes these checks.
 */

export const STUDIO_QUOTE_KINDS = ['clip', 'image', 'voice', 'edit', 'look'] as const;

export type StudioQuoteKind = (typeof STUDIO_QUOTE_KINDS)[number];

/** The most one video may cost. A quote with a clip line above it gets no Approve. */
export const STUDIO_CLIP_LIMIT_USD = 5;

export type StudioQuoteItem = {
  kind: StudioQuoteKind;
  name: string;
  detail: string;
  usd: number;
  /** The model's id in the price list ("kling-v3-pro"), when the agent gave it: Approve can then look at the price again. */
  model?: string;
  /** The clip's length in seconds, when the agent gave it. */
  seconds?: number;
};

export type StudioQuote = {
  /** The agent's short name for this card ("q3"), echoed in the answer; null when it gave none. */
  id: string | null;
  items: StudioQuoteItem[];
  /** The total as the agent wrote it. The card shows and asks a yes for the sum of the lines. */
  total: number;
  balance: number | null;
  /** The agent says it goes ahead without asking. The card believes it only while the app is on Bypass permissions. */
  bypass: boolean;
};

export type StudioPlanShot = { title: string; line: string; join: 'cut' | 'extend' | null; seconds: number | null };

export type StudioPlan = {
  id: string | null;
  shots: StudioPlanShot[];
  images: { count: number; model: string; usd: number };
  clips: { model: string; usd: number };
  seconds: number;
};

export type StudioQuoteProblem = 'sum' | 'limit' | 'funds';

/** Half a cent, with room for float noise: a total this close to the sum of the lines is the same price. */
const HALF_CENT = 0.005 + 1e-9;

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function words(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function amount(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function positive(value: unknown): number | null {
  const number = amount(value);
  return number !== null && number > 0 ? number : null;
}

/** A card id goes back to the agent inside the user's answer, so only a short plain one is kept. */
function cardId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,15}$/.test(trimmed) ? trimmed : null;
}

/** The JSON inside a fenced block, or null while it is not whole. */
export function studioCardJson(code: string): unknown {
  try {
    return JSON.parse(code) as unknown;
  } catch {
    return null;
  }
}

/** A quote the agent wrote. Null when any line is missing a name, a kind or a price, so no card is drawn from half a quote. */
export function parseStudioQuote(raw: unknown): StudioQuote | null {
  const card = record(raw);
  const list = card ? card['items'] : null;
  if (!card || !Array.isArray(list) || list.length === 0) return null;
  const items: StudioQuoteItem[] = [];
  for (const entry of list as unknown[]) {
    const item = record(entry);
    if (!item) return null;
    const kind = STUDIO_QUOTE_KINDS.find((known) => known === item['kind']);
    const name = words(item['name'], 120);
    const usd = amount(item['usd']);
    const detailRaw = item['detail'];
    const detail = detailRaw === undefined ? '' : typeof detailRaw === 'string' ? detailRaw.trim().slice(0, 200) : null;
    if (!kind || name === null || usd === null || detail === null) return null;
    const line: StudioQuoteItem = { kind, name, detail, usd };
    // Both are optional: a line without them is approved as before, with no second look at the price.
    const model = words(item['model'], 80);
    const seconds = positive(item['seconds']);
    if (model !== null) line.model = model;
    if (seconds !== null) line.seconds = seconds;
    items.push(line);
  }
  const total = amount(card['total']);
  if (total === null) return null;
  let balance: number | null = null;
  const balanceRaw = card['balance'];
  if (balanceRaw !== undefined) {
    if (typeof balanceRaw !== 'number' || !Number.isFinite(balanceRaw)) return null;
    balance = balanceRaw;
  }
  const bypassRaw = card['bypass'];
  if (bypassRaw !== undefined && typeof bypassRaw !== 'boolean') return null;
  return { id: cardId(card['id']), items, total, balance, bypass: bypassRaw === true };
}

/** A shot plan the agent wrote. Null when a shot has no title or line, or the images or clips part is missing. */
export function parseStudioPlan(raw: unknown): StudioPlan | null {
  const card = record(raw);
  const list = card ? card['shots'] : null;
  if (!card || !Array.isArray(list) || list.length === 0) return null;
  const shots: StudioPlanShot[] = [];
  for (const entry of list as unknown[]) {
    const shot = record(entry);
    if (!shot) return null;
    const title = words(shot['title'], 80);
    const line = words(shot['line'], 240);
    if (title === null || line === null) return null;
    const joinRaw = shot['join'];
    const join = joinRaw === 'cut' ? 'cut' : joinRaw === 'extend' ? 'extend' : null;
    if (join === null && joinRaw !== undefined && joinRaw !== null) return null;
    const timed = shot['seconds'] !== undefined && shot['seconds'] !== null;
    const seconds = timed ? positive(shot['seconds']) : null;
    if (timed && seconds === null) return null;
    shots.push({ title, line, join, seconds });
  }
  const images = record(card['images']);
  const clips = record(card['clips']);
  if (!images || !clips) return null;
  const count = amount(images['count']);
  const imageModel = words(images['model'], 80);
  const imageUsd = amount(images['usd']);
  const clipModel = words(clips['model'], 80);
  const clipUsd = amount(clips['usd']);
  const seconds = positive(card['seconds']);
  if (count === null || !Number.isInteger(count) || imageModel === null || imageUsd === null) return null;
  if (clipModel === null || clipUsd === null || seconds === null) return null;
  return {
    id: cardId(card['id']),
    shots,
    images: { count, model: imageModel, usd: imageUsd },
    clips: { model: clipModel, usd: clipUsd },
    seconds,
  };
}

/** The sum of the lines, to the cent: the price the card shows and asks a yes for. */
export function studioQuoteSum(quote: StudioQuote): number {
  return Math.round(quote.items.reduce((sum, item) => sum + item.usd, 0) * 100) / 100;
}

/**
 * Why a quote gets no Approve, or null when it can have one:
 * - `sum`: the total the agent wrote is not the sum of its lines;
 * - `limit`: a clip line is above the limit per video;
 * - `funds`: the balance the agent read is below the total.
 */
export function studioQuoteProblem(quote: StudioQuote): StudioQuoteProblem | null {
  const sum = studioQuoteSum(quote);
  if (Math.abs(quote.total - sum) > HALF_CENT) return 'sum';
  if (quote.items.some((item) => item.kind === 'clip' && item.usd > STUDIO_CLIP_LIMIT_USD)) return 'limit';
  if (quote.balance !== null && quote.balance < sum) return 'funds';
  return null;
}

/**
 * The total at today's list prices when a clip line now costs more than the quote says, or null while the quote holds.
 * `priceOf` gives the lowest live price for a model and a length, or null when the list has none. That is a "from"
 * price: a line quoted above it may be right (another seller, a higher resolution, sound), so only a list price
 * above the line by more than half a cent means the quote is out of date. A line with no model or length is not checked.
 */
export function studioQuoteMoved(quote: StudioQuote, priceOf: (model: string, seconds: number) => number | null): number | null {
  let moved = false;
  let sum = 0;
  for (const item of quote.items) {
    let usd = item.usd;
    if (item.kind === 'clip' && item.model !== undefined && item.seconds !== undefined) {
      const live = priceOf(item.model, item.seconds);
      if (live !== null && live - item.usd > HALF_CENT) {
        usd = live;
        moved = true;
      }
    }
    sum += usd;
  }
  return moved ? Math.round(sum * 100) / 100 : null;
}

/** Dollars as the Studio writes them: "$1,468.78". An amount under a cent reads "under $0.01", never as free. */
export function studioMoney(usd: number): string {
  if (usd > 0 && usd < 0.01) return 'under $0.01';
  const fixed = usd.toFixed(2);
  const dot = fixed.indexOf('.');
  return `$${fixed.slice(0, dot).replace(/\B(?=(\d{3})+$)/g, ',')}${fixed.slice(dot)}`;
}

/** The words beside the total of a quote with several lines: "Total, 6 clips". Mixed lines read "Total". */
export function studioQuoteTotalLabel(quote: StudioQuote): string {
  const count = quote.items.length;
  if (count > 1 && quote.items.every((item) => item.kind === 'clip')) return `Total, ${String(count)} clips`;
  if (count > 1 && quote.items.every((item) => item.kind === 'image')) return `Total, ${String(count)} pictures`;
  return 'Total';
}

/** What was paid without asking in this chat once this quote is added, and whether that is within the limit. */
export function studioBypassUsed(paidBefore: number, quote: StudioQuote): { usd: number; within: boolean } {
  const usd = Math.round((paidBefore + studioQuoteSum(quote)) * 100) / 100;
  return { usd, within: usd <= STUDIO_CLIP_LIMIT_USD + HALF_CENT };
}
