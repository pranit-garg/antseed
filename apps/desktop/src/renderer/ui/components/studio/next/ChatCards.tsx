import { useContext, useEffect, useState } from 'react';
import { Button } from '@antseed/ui';
import { HugeiconsIcon } from '@hugeicons/react';
import { CheckmarkCircle02Icon, Tick02Icon } from '@hugeicons/core-free-icons';
import { STUDIO_CLIP_LIMIT_USD, parseStudioPlan, parseStudioQuote, studioBypassUsed, studioCardJson, studioMoney, studioQuoteMoved, studioQuoteProblem, studioQuoteSum, studioQuoteTotalLabel, type StudioPlan, type StudioQuote } from '../../../../../shared/studio-quote.js';
import { StudioCardFallback, StudioCardScopeContext, studioCardReplaced, studioCardStatus, studioCardStatusFor, studioDayMonth, studioPaidBefore, type StudioCardBlock, type StudioCardStatus } from './cardScope';
import { studioNext } from './flags';
import { clipCost, useStudioPrices } from './studioPrices';
import { clipNumberFromName, setPendingQuote } from './pendingQuote';
import styles from './next.module.scss';
import quoteStyles from './quote.module.scss';

/**
 * The agent writes a quote or a shot plan as a fenced block (```studio-quote or ```studio-plan, JSON inside).
 * With the quote flag on, the chat shows it as a card with buttons; without it, as the text the agent wrote.
 */
export function studioChatCard(lang: string | undefined, code: string): JSX.Element | null {
  if (lang === 'studio-quote' && studioNext('quote')) {
    const quote = parseStudioQuote(studioCardJson(code));
    return quote ? <QuoteCard quote={quote} code={code} /> : <UnreadCard label="Writing the quote…" />;
  }
  if (lang === 'studio-plan' && studioNext('plan')) {
    const plan = parseStudioPlan(studioCardJson(code));
    return plan ? <PlanCard plan={plan} code={code} /> : <UnreadCard label="Writing the plan…" />;
  }
  return null;
}

/** How long a card waits for its answer to show in the chat before it offers its buttons again. */
const ANSWER_WAIT_MS = 8000;

/** A block that is not a whole quote or plan: a small card while the agent still writes it, the plain code block after. */
function UnreadCard({ label }: { label: string }) {
  const scope = useContext(StudioCardScopeContext);
  const fallback = useContext(StudioCardFallback);
  if (!scope?.streaming) return <>{fallback}</>;
  return (
    <div className={styles.quote} role="status">
      <p className={styles.fine}>{label}</p>
    </div>
  );
}

type CardState = {
  status: StudioCardStatus;
  /** The user tapped the change button. Kept here only, so a card drawn again offers all its buttons again. */
  changing: boolean;
  blocked: StudioCardBlock;
  /** Bypass permissions is on in the app itself, whatever the card says. */
  bypass: boolean;
  answer: (text: string) => void;
  change: () => void;
  /** The card's place in the chat, or null outside one. */
  id: string | null;
  /** The user's message after the card, and when it was written if the chat says. */
  reply: string | null;
  replyAt: number | null;
  /** A newer card took this one's place. */
  replaced: boolean;
  /** What earlier quotes in this chat were paid without asking, or null when the chat did not say. */
  paidBefore: number | null;
  /** Sends a message for the user that is not an answer to this card. False when the chat did not take it. */
  ask: (text: string) => boolean;
};

/**
 * What a card shows comes from the chat around it: the user's message after it is its answer, and a newer card
 * replaces it. Nothing is stored, so two cards with the same words never share an answer.
 */
function useCard(code: string): CardState {
  const scope = useContext(StudioCardScopeContext);
  const scopeId = scope?.id ?? null;
  const reply = scope?.reply ?? null;
  const [sentFor, setSentFor] = useState<string | null>(null);
  const [changeFor, setChangeFor] = useState<string | null>(null);
  const sending = scopeId !== null && sentFor === scopeId;
  useEffect(() => {
    if (!sending || reply !== null) return undefined;
    // The answer never showed in the chat: offer the buttons again.
    const timer = window.setTimeout(() => setSentFor(null), ANSWER_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [sending, reply]);
  const replaced = scope !== null && studioCardReplaced(scope, code);
  const status = studioCardStatus({ scoped: scope !== null, reply, replaced, sending });
  return {
    status,
    changing: status === 'open' && scopeId !== null && changeFor === scopeId,
    blocked: scope?.blocked ?? null,
    bypass: scope?.bypass === true,
    // The card counts as answered only once the chat took the message.
    answer: (text) => { if (scope && status === 'open' && scope.send(text)) setSentFor(scope.id); },
    change: () => setChangeFor(scopeId),
    id: scopeId,
    reply,
    replyAt: scope?.replyAt ?? null,
    replaced,
    paidBefore: scope ? studioPaidBefore(scope, code) : null,
    ask: (text) => scope !== null && scope.send(text),
  };
}

/** The line at the top right of a card: how it was answered, or that a newer card took its place. */
function CardStatus({ status, approved, kind }: { status: StudioCardStatus; approved: string; kind: 'quote' | 'plan' }) {
  if (status === 'approved') return <span className={styles.approved}><HugeiconsIcon icon={CheckmarkCircle02Icon} size={14} strokeWidth={1.8} />{approved}</span>;
  const words = status === 'declined' ? 'Not now' : status === 'changed' ? 'Changed in the chat' : status === 'replaced' ? `Replaced by a newer ${kind}` : status === 'sending' ? 'Sending…' : null;
  return words ? <span className={styles.muted}>{words}</span> : null;
}

/** Why the buttons are off: an answer sent now would not reach the agent. */
function BlockedLine({ blocked }: { blocked: StudioCardBlock }) {
  if (blocked === null) return null;
  return <p className={styles.fine}>{blocked === 'model' ? 'Pick a model in the chat' : 'The agent is still working'}</p>;
}

/** The agent's words for a line, with its "·" joins turned into commas so the card reads as plain sentences. */
const FIRST_TAKE = /,\s*take 1$/i;

function plain(text: string): string {
  return text.replace(/\s*·\s*/g, ', ').trim();
}

function money(value: number): string {
  return `$${Number(value).toFixed(2)}`;
}

/** The quote card: the 11 Dec design with the "design" switch on, the card as it was without it. */
function QuoteCard({ quote, code }: { quote: StudioQuote; code: string }) {
  const design = studioNext('design');
  return design ? <QuoteCardNext quote={quote} code={code} /> : <QuoteCardClassic quote={quote} code={code} />;
}

/** What "Ask again" sends for the user. A new quote card answers it. */
const ASK_AGAIN = 'Quote it again, please.';

/** Why a button is off, in the card's words. Null when an answer can be sent. */
function blockedWords(blocked: StudioCardBlock): string | null {
  if (blocked === null) return null;
  return blocked === 'model' ? 'Pick a model in the chat' : 'The agent is still working';
}

/** The tick beside a paid line. */
function PaidTick() {
  return (
    <span className={quoteStyles.statusIcon} aria-hidden="true">
      <HugeiconsIcon icon={Tick02Icon} size={16} strokeWidth={1.5} />
    </span>
  );
}

/** The lines of a quote: one item reads as a name with its price once; several read as rows with one total. */
function QuoteLines({ quote, total }: { quote: StudioQuote; total: number }) {
  const only = quote.items.length === 1 ? quote.items[0] : undefined;
  if (only) {
    return (
      <>
        <div className={quoteStyles.head}>
          <span className={quoteStyles.name}>{plain(only.name)}</span>
          <span className={quoteStyles.price}>{studioMoney(only.usd)}</span>
        </div>
        {only.detail ? <div className={quoteStyles.meta}>{plain(only.detail)}</div> : null}
      </>
    );
  }
  // Every row a first take: ", take 1" says nothing, so the rows read "Clip 1→2" as in the mock-up.
  const firstTakes = quote.items.every((item) => FIRST_TAKE.test(plain(item.name)));
  return (
    <>
      <div className={quoteStyles.rows} role="list">
        {quote.items.map((item, index) => (
          <div key={`${item.name}-${String(index)}`} className={quoteStyles.row} role="listitem">
            <span className={quoteStyles.rowName}>{firstTakes ? plain(item.name).replace(FIRST_TAKE, '') : plain(item.name)}</span>
            {item.detail ? <span className={quoteStyles.rowMeta}>{plain(item.detail)}</span> : null}
            <span className={quoteStyles.rowPrice}>{studioMoney(item.usd)}</span>
          </div>
        ))}
      </div>
      <div className={quoteStyles.total}>
        <span className={quoteStyles.totalLabel}>{studioQuoteTotalLabel(quote)}</span>
        <span className={quoteStyles.price}>{studioMoney(total)}</span>
      </div>
    </>
  );
}

/** Under Bypass permissions: what has been paid without asking in this chat, this quote included, against the limit. */
function BypassUsed({ usd, within }: { usd: number; within: boolean }) {
  if (!within) return <span><span className={quoteStyles.num}>{studioMoney(usd)}</span> used on this video</span>;
  return (
    <span>
      <span className={quoteStyles.num}>{studioMoney(usd)}</span> of <span className={quoteStyles.num}>{studioMoney(STUDIO_CLIP_LIMIT_USD)}</span> used on this video
    </span>
  );
}

/**
 * The 11 Dec quote card. One flat card: the lines with each price once, a total only for two or more lines, then
 * either the buttons (one green Approve) or one line that says what happened. The answer still comes from the chat.
 */
function QuoteCardNext({ quote, code }: { quote: StudioQuote; code: string }) {
  const card = useCard(code);
  const prices = useStudioPrices();
  // Kept with the card's place in the chat, like its other answers, so a card drawn again starts clean.
  const [moved, setMoved] = useState<{ id: string; total: number } | null>(null);
  const [askedFor, setAskedFor] = useState<string | null>(null);
  // The agent's bypass flag counts only while the app really is on Bypass permissions; otherwise this is a normal quote.
  const bypass = quote.bypass && card.bypass;
  // The price asked for is the sum of the lines, never the total as written.
  const total = studioQuoteSum(quote);
  const problem = studioQuoteProblem(quote);
  // A yes that names another card is not a yes to this one.
  const status = studioCardStatusFor(card.status, card.reply, quote.id);
  const open = !bypass && status === 'open';
  const live = bypass || status === 'open' || status === 'readonly';
  const after = quote.balance !== null && quote.balance >= total ? Math.round((quote.balance - total) * 100) / 100 : null;
  const named = quote.id ? ` (quote ${quote.id})` : '';
  const movedTo = open && moved !== null && moved.id === card.id ? moved.total : null;
  const off = card.blocked !== null;
  // The newest quote that can still be approved shows its price on its clip in the editor.
  const waiting = open && problem === null && movedTo === null
    && studioQuoteMoved(quote, (model, seconds) => clipCost(prices.video(model), seconds)) === null;
  const waitingKey = waiting ? JSON.stringify([quote.id ?? '', total, quote.items.map((item) => [item.name, item.usd])]) : '';
  useEffect(() => {
    if (waitingKey === '') return undefined;
    setPendingQuote({
      id: quote.id ?? '',
      totalUsd: total,
      lines: quote.items.map((item) => ({ name: item.name, usd: item.usd, clip: clipNumberFromName(item.name) })),
    });
    return () => setPendingQuote(null);
  }, [waitingKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const approve = () => {
    // A quote can be days old, so the price list is read again at the moment of the yes.
    const now = studioQuoteMoved(quote, (model, seconds) => clipCost(prices.video(model), seconds));
    if (now !== null && card.id !== null) setMoved({ id: card.id, total: now });
    else card.answer(`Yes, make it for ${money(total)}${named}.`);
  };

  if (!bypass && status === 'declined') {
    // After "Not now" the card folds to one line. "Ask again" stays only while no newer quote took its place.
    const only = quote.items.length === 1 ? quote.items[0] : undefined;
    const asked = card.id !== null && askedFor === card.id;
    return (
      <div className={quoteStyles.card} role="group" aria-label="Quote">
        <div className={quoteStyles.folded}>
          <span className={quoteStyles.name}>{only ? plain(only.name) : studioQuoteTotalLabel(quote)}</span>
          <span className={quoteStyles.price}>{studioMoney(total)}</span>
          {card.replaced || asked ? null : (
            <button
              type="button"
              className={`${quoteStyles.btn} ${quoteStyles.btnText} ${quoteStyles.btnFolded}`}
              disabled={off}
              title={blockedWords(card.blocked) ?? undefined}
              onClick={() => { if (card.ask(ASK_AGAIN) && card.id !== null) setAskedFor(card.id); }}
            >
              Ask again
            </button>
          )}
        </div>
      </div>
    );
  }

  const used = bypass && card.paidBefore !== null ? studioBypassUsed(card.paidBefore, quote) : null;
  const paidOn = card.replyAt !== null ? studioDayMonth(card.replyAt) : '';
  const words = status === 'sending' ? 'Sending…' : status === 'changed' ? 'Changed in the chat' : status === 'replaced' ? 'Replaced by a newer quote' : null;
  return (
    <div className={quoteStyles.card} role="group" aria-label="Quote">
      <QuoteLines quote={quote} total={total} />
      <div aria-live="polite">
        {live && problem === 'sum' ? <div className={quoteStyles.note}>These lines do not add up. Ask for a new quote.</div> : null}
        {live && problem === 'limit' ? <div className={quoteStyles.note}>One line is above the <span className={quoteStyles.num}>{studioMoney(STUDIO_CLIP_LIMIT_USD)}</span> limit per video.</div> : null}
        {live && problem === 'funds' ? <div className={quoteStyles.note}>Your balance is below this total. Add funds, then ask again.</div> : null}
        {bypass ? (
          <div className={quoteStyles.status}>
            <PaidTick />
            <span className={quoteStyles.statusText}>
              <span>Paid without asking</span>
              {used !== null ? <BypassUsed usd={used.usd} within={used.within} /> : null}
            </span>
          </div>
        ) : status === 'approved' ? (
          <div className={quoteStyles.status}>
            <PaidTick />
            <span>{paidOn ? `Paid ${paidOn}` : 'Paid'}</span>
          </div>
        ) : words !== null ? (
          <div className={quoteStyles.status}>
            <span>{words}</span>
          </div>
        ) : open ? (
          <>
            {after !== null && movedTo === null ? <div className={quoteStyles.note}>Balance after this: <span className={quoteStyles.num}>{studioMoney(after)}</span></div> : null}
            {movedTo !== null ? <div className={quoteStyles.note}>The price moved to <span className={quoteStyles.num}>{studioMoney(movedTo)}</span> since this quote. Ask for a new quote.</div> : null}
            {card.changing ? <div className={quoteStyles.note}>Say what to change in the box below. A change gets a new quote.</div> : null}
            <div className={quoteStyles.actions}>
              {movedTo !== null ? (
                <button type="button" className={`${quoteStyles.btn} ${quoteStyles.btnGhost}`} disabled={off} onClick={() => card.answer(ASK_AGAIN)}>Ask again</button>
              ) : problem === null ? (
                <button type="button" className={`${quoteStyles.btn} ${quoteStyles.btnPrimary}`} disabled={off} onClick={approve}>Approve <span className={quoteStyles.num}>{studioMoney(total)}</span></button>
              ) : null}
              {card.changing || movedTo !== null ? null : <button type="button" className={`${quoteStyles.btn} ${quoteStyles.btnGhost}`} onClick={card.change}>Change</button>}
              <button type="button" className={`${quoteStyles.btn} ${quoteStyles.btnText}`} disabled={off} onClick={() => card.answer('Not now, thanks.')}>Not now</button>
            </div>
            {off ? <div className={quoteStyles.note}>{blockedWords(card.blocked)}</div> : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

/** One flat card: a line per item with its price, the total, then the buttons. No tiles, pills or boxes inside it. */
function QuoteCardClassic({ quote, code }: { quote: StudioQuote; code: string }) {
  const card = useCard(code);
  // The agent's bypass flag counts only while the app really is on Bypass permissions; otherwise this is a normal quote.
  const bypass = quote.bypass && card.bypass;
  // The price asked for is the sum of the lines, never the total as written.
  const total = studioQuoteSum(quote);
  const problem = studioQuoteProblem(quote);
  // A card that was answered or replaced keeps its lines and total; what stops an approval is said only while it matters.
  const live = bypass || card.status === 'open' || card.status === 'readonly';
  const after = quote.balance !== null && quote.balance >= total ? Math.round((quote.balance - total) * 100) / 100 : null;
  const named = quote.id ? ` (quote ${quote.id})` : '';
  return (
    <div className={styles.quote} role="group" aria-label="Quote">
      <div className={styles.quoteHead}>
        <span className={styles.quoteLabel}>Quote</span>
        <CardStatus status={bypass ? 'approved' : card.status} approved={bypass ? 'Going ahead' : 'Approved'} kind="quote" />
      </div>
      <div className={styles.quoteItems}>
        {quote.items.map((item, index) => (
          <div key={`${item.name}-${String(index)}`} className={styles.quoteItem}>
            <span className={styles.quoteName}>
              {plain(item.name)}
              {item.detail ? <span className={styles.quoteMeta}>{plain(item.detail)}</span> : null}
            </span>
            <span className={styles.quotePrice}>{money(item.usd)}</span>
          </div>
        ))}
      </div>
      <div className={styles.quoteTotal}>
        <span>Total</span>
        <strong>{money(total)}</strong>
      </div>
      {after !== null ? <p className={styles.fine}>Balance after this: <span className={styles.mono}>{money(after)}</span></p> : null}
      {live && problem === 'sum' ? <p className={styles.fine}>These lines do not add up. Ask for a new quote.</p> : null}
      {live && problem === 'limit' ? <p className={styles.fine}>One line is above the <span className={styles.mono}>{money(STUDIO_CLIP_LIMIT_USD)}</span> limit per video.</p> : null}
      {live && problem === 'funds' ? <p className={styles.fine}>Your balance is below this total. Add funds, then ask again.</p> : null}
      {bypass ? (
        <p className={styles.fine}>Bypass permissions is on, so this goes ahead without asking.</p>
      ) : card.status === 'open' ? (
        <>
          {card.changing ? <p className={styles.fine}>Say what to change in the box below. A change gets a new quote.</p> : null}
          <div className={styles.quoteActions}>
            {problem === null ? <Button size="sm" variant="primary" disabled={card.blocked !== null} onClick={() => card.answer(`Yes, make it for ${money(total)}${named}.`)}>Approve {money(total)}</Button> : null}
            {card.changing ? null : <Button size="sm" variant="ghost" onClick={card.change}>Change something</Button>}
            <Button size="sm" variant="ghost" disabled={card.blocked !== null} onClick={() => card.answer('Not now, thanks.')}>Not now</Button>
          </div>
          <BlockedLine blocked={card.blocked} />
        </>
      ) : null}
    </div>
  );
}

function PlanCard({ plan, code }: { plan: StudioPlan; code: string }) {
  const card = useCard(code);
  const named = plan.id ? ` (plan ${plan.id})` : '';
  return (
    <div className={styles.quote} role="group" aria-label="Shot plan">
      <div className={styles.quoteHead}>
        <span className={styles.quoteLabel}>Shot plan <span className={styles.quoteSub}>{plan.shots.length} shots, about {plan.seconds} s</span></span>
        <CardStatus status={card.status} approved="On the storyboard" kind="plan" />
      </div>
      <ol className={styles.planList}>
        {plan.shots.map((shot, index) => (
          <li key={`${shot.title}-${String(index)}`} className={styles.planRow}>
            <span className={styles.planNum}>{index + 1}</span>
            <span><span className={styles.planTitle}>{plain(shot.title)}</span> <span className={styles.planLine}>{plain(shot.line)}</span></span>
            {shot.join ? <span className={styles.planJoin}>{shot.join === 'extend' ? 'Extend' : 'Cut'}, {shot.seconds ?? 5} s</span> : <span />}
          </li>
        ))}
      </ol>
      <div className={styles.quoteTotal}>
        <span>Images now, {plan.images.count} with {plan.images.model}</span>
        <strong>{money(plan.images.usd)}</strong>
      </div>
      <p className={styles.fine}>Clips come later, each quoted on its own: about <span className={styles.mono}>{money(plan.clips.usd)}</span> with {plan.clips.model}.</p>
      {card.status === 'open' ? (
        <>
          {card.changing ? <p className={styles.fine}>Say what to change in the box below: add, drop or reorder shots, or a Cut or Extend. The agent sends a new plan.</p> : null}
          <div className={styles.quoteActions}>
            <Button size="sm" variant="primary" disabled={card.blocked !== null} onClick={() => card.answer(`Yes, put the shots on the storyboard and make the images for ${money(plan.images.usd)}${named}.`)}>Put on storyboard for {money(plan.images.usd)}</Button>
            {card.changing ? null : <Button size="sm" variant="ghost" onClick={card.change}>Change the plan</Button>}
          </div>
          <BlockedLine blocked={card.blocked} />
        </>
      ) : null}
    </div>
  );
}
