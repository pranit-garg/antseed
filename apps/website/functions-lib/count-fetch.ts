/**
 * Counts fetches of /skill.md and /install.sh per creator code.
 *
 * A creator's link is https://antseed.com/skill.md?ref=<code>. When a request
 * carries a valid ?ref, one GA4 Measurement Protocol event (skill_fetch or
 * install_fetch, param `ref`) goes to the same GA4 property and with the same
 * env names as apps/download-proxy (GA4_MEASUREMENT_ID, GA4_API_SECRET). It is
 * sent with waitUntil, so the file is never delayed or blocked by GA; a GA
 * failure is ignored. The event carries a random client id and nothing about
 * the visitor: no IP (the request to GA comes from Cloudflare), no user agent.
 * No ref or an invalid one sends nothing. The file is always served unchanged
 * from the static assets (context.next()).
 *
 * GA4_ENDPOINT overrides the GA URL, for local tests against a stand-in.
 */

// Same rule as the installer's ANTSEED_REF check and the skill's Creator code section.
export const REF_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

const GA4_ENDPOINT = 'https://www.google-analytics.com/mp/collect';

export interface CountEnv {
  GA4_MEASUREMENT_ID?: string;
  GA4_API_SECRET?: string;
  GA4_ENDPOINT?: string;
}

// The parts of the Pages Functions context this uses (kept local so the
// website needs no Workers type package).
interface PagesContext {
  request: Request;
  env: CountEnv;
  next: () => Promise<Response>;
  waitUntil: (promise: Promise<unknown>) => void;
}

export function validRef(raw: string | null): string | null {
  return raw && REF_RE.test(raw) ? raw : null;
}

export async function sendEvent(env: CountEnv, name: string, ref: string): Promise<void> {
  if (!env.GA4_MEASUREMENT_ID || !env.GA4_API_SECRET) return;
  const url =
    `${env.GA4_ENDPOINT || GA4_ENDPOINT}?measurement_id=${encodeURIComponent(env.GA4_MEASUREMENT_ID)}` +
    `&api_secret=${encodeURIComponent(env.GA4_API_SECRET)}`;
  await fetch(url, {
    method: 'POST',
    body: JSON.stringify({client_id: crypto.randomUUID(), events: [{name, params: {ref}}]}),
  }).catch(() => {});
}

export function countFetch(context: PagesContext, eventName: string): Promise<Response> {
  if (context.request.method === 'GET') {
    const ref = validRef(new URL(context.request.url).searchParams.get('ref'));
    if (ref) {
      console.log(JSON.stringify({event: eventName, ref}));
      context.waitUntil(sendEvent(context.env, eventName, ref));
    }
  }
  return context.next();
}
