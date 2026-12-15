/**
 * Studio chat, 11 Dec design: which user messages are requests the editor sent, the one line shown for them,
 * and the words of the quiet line under a reply. Pure text helpers, no React.
 */

const REQUEST_STARTS: readonly string[] = ['Quote ', 'Make ', 'Remake ', 'Update ', 'Add a shot'];

/** A message the Studio editor writes for the user: it opens with one of the editor's verbs, or names itself. */
export function isClipRequest(text: string): boolean {
  const said = text.trimStart();
  return said.includes('Studio request') || REQUEST_STARTS.some((start) => said.startsWith(start));
}

/** The first sentence of the first line, without its closing punctuation. "0.5 s" and "$0.90" are not sentence ends. */
export function clipRequestSummary(text: string): string {
  const line = (text.trim().split(/\r?\n/)[0] ?? '').replace(/^[#>*\-\s]+/, '').replace(/\*\*|`/g, '');
  const end = line.search(/[.!?…](?=\s|$)/);
  const cut = end === -1 ? line : line.slice(0, end);
  return cut.replace(/[\s:;,.]+$/, '');
}

/** The short row for a request, or null when the message is not one or has nothing more to show than its first sentence. */
export function clipRequestRow(text: string): { summary: string } | null {
  if (!isClipRequest(text)) return null;
  const summary = clipRequestSummary(text);
  const whole = text.trim().replace(/[\s.]+$/, '');
  return summary !== '' && summary !== whole ? { summary } : null;
}

/** "Claude Opus 5.5 from Banter". A missing part is left out, never replaced by a raw id. */
export function replySource(modelName: string | null, sellerName: string | null): string | null {
  const model = modelName?.trim() ?? '';
  const seller = sellerName?.trim() ?? '';
  if (model && seller) return `${model} from ${seller}`;
  return model || seller || null;
}

/** The hover text of the reply line: the raw ids live here, not in the chat. */
export function replyRouteTitle(asked: string | null, served: string | null): string | null {
  if (asked && served && asked !== served) return `Asked for ${asked}, served as ${served}`;
  return asked ?? served ?? null;
}
