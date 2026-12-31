// The private rider info page, /gravel-social-info/<key>. Riders open it from their confirmation email.
// Anyone with the link can read it. Search engines are told to skip it, and no public page links to it.
import { EVENT } from '../../src/lib/gravel-social/event.js';
import { blocksHtml, esc } from './email.js';
import { blocks, helpPhone, withPhone } from './rider-info.js';
import { getEvent, getInfo } from './service.js';

const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow',
  'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
const CSS = `
@font-face{font-family:Oswald;font-weight:600 700;font-display:swap;src:url(/fonts/oswald-latin-600-normal.woff2) format('woff2')}
@font-face{font-family:Lato;font-weight:400;font-display:swap;src:url(/fonts/lato-latin-400-normal.woff2) format('woff2')}
@font-face{font-family:Lato;font-weight:700;font-display:swap;src:url(/fonts/lato-latin-700-normal.woff2) format('woff2')}
*{box-sizing:border-box}body{margin:0;background:#FAFAF7;color:#3E3E3E;font:16px/1.55 Lato,Arial,sans-serif;overflow-wrap:anywhere}
header{background:#1C1C1C;color:#fff;padding:34px 20px;border-bottom:4px solid #D4A574}
header div{max-width:720px;margin:auto}main{max-width:760px;margin:auto}
h1{font:600 38px/1.15 Oswald,sans-serif;text-transform:uppercase;letter-spacing:.03em;margin:0 0 6px}
header p{margin:0}
main{padding:28px 20px 60px}
main>div{background:#fff;border:1px solid #e4e2dc;padding:26px 24px}
h2:first-child{margin-top:0!important}
td:first-child{width:34%}
a:focus-visible{outline:3px solid #0E75D8;outline-offset:2px}
@media print{header{background:#fff;color:#000;padding:0 0 12px}main{padding:0}main>div{border:0;padding:0}}`;
// The email_off marks stop Cloudflare from hiding email addresses on this page. The script that shows them again is blocked here.
const shell = (title, sub, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} | ${esc(EVENT.name)}</title><link rel="icon" href="/images/logos/favicon.png"><style>${CSS}</style></head><body><!--email_off-->
<header><div><h1>${esc(title)}</h1><p>${esc(sub)}</p></div></header><main><div>${body}</div></main><!--/email_off--></body></html>`;

export function infoPage({ event, info, env }) {
  const updated = info.created_at && new Date(info.created_at).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'long', day: 'numeric', year: 'numeric' });
  return shell('Rider info', `${EVENT.name}, ${EVENT.dates}${updated ? `. Last updated ${updated}.` : ''}`, blocksHtml([
    ...blocks(withPhone(info.text, env)),
    { h: 'Questions?' },
    { p: ['First, check the ', { link: 'event page', url: EVENT.page }, `.${event.facebook_url ? ' Second, post your question in the Facebook group, because other riders may have the same one.' : ''} For anything else, email us at ${EVENT.email} or text us at ${helpPhone(env)}.`] },
    ...(event.facebook_url ? [{ button: 'Join the riders\' Facebook group', url: event.facebook_url }] : []),
  ]));
}
const missing = shell('Link not found', EVENT.name, `<p style="margin:0">This link does not work. Open the rider info link in your confirmation email again, or text us at ${EVENT.phone}.</p>`);

export async function handleInfo(request, c) {
  const reply = (body, status) => new Response(request.method === 'HEAD' ? null : body, { status, headers: HEADERS });
  if (!['GET', 'HEAD'].includes(request.method)) return reply(missing, 405);
  const key = new URL(request.url).pathname.split('/').filter(Boolean).slice(1).join('/');
  const event = c.db && /^[0-9a-f]{32}$/.test(key) ? await getEvent(c) : null;
  if (!event?.info_key || event.info_key !== key) return reply(missing, 404);
  return reply(infoPage({ event, info: await getInfo(c), env: c.env }), 200);
}
