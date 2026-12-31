// The public side: spots left, signing up, and Stripe's messages. Mounted at /api/gravel-social/.
import { check } from './validate.js';
import { signed } from './stripe.js';
import * as svc from './service.js';
import { EVENT } from '../../src/lib/gravel-social/event.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
const MAX_BODY = 40000;

async function body(request, url) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) throw new svc.Refused('This request came from another website.', 403);
  if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) throw new svc.Refused('Unexpected request.', 415);
  const text = await request.text();
  if (text.length > MAX_BODY) throw new svc.Refused('That is too much text.', 413);
  try { return JSON.parse(text); } catch { throw new svc.Refused('Unexpected request.', 400); }
}

async function status(c) {
  await svc.releaseLapsed(c);
  const event = await svc.getEvent(c);
  const n = await svc.counts(c);
  const total = event ? svc.totalOf(event) : 0;
  return {
    open: Boolean(event?.open && total >= 100),
    capacity: event?.capacity ?? 0, left: Math.max(0, (event?.capacity ?? 0) - n.taken), held: n.held,
    lines: event ? svc.linesOf(event) : [], total,
  };
}

export async function handleApi(request, c) {
  const url = new URL(request.url);
  c.origin = url.origin;
  const path = url.pathname.replace(/^\/api\/gravel-social\/?/, '').replace(/\/$/, '');
  const who = { ip: request.headers.get('CF-Connecting-IP') || '', agent: (request.headers.get('User-Agent') || '').slice(0, 300) };
  const route = `${request.method} ${path}`;
  try {
    if (!c.db) return json({ error: 'Registration is not set up yet.' }, 503);

    if (route === 'GET status') return json(await status(c));

    if (route === 'GET invite') {
      const i = await svc.openInvite(c, url.searchParams.get('token') || '');
      if (!i) return json({ error: `This link was already used or cancelled. Text us at ${EVENT.phone}.` }, 404);
      return json({ kind: i.kind, name: i.name, email: i.email, from: i.kind === 'transfer' ? `${i.from_first} ${i.from_last}` : '' });
    }

    if (route === 'POST register') {
      const input = await body(request, url);
      const r = check(input);
      if (r.errors) return json({ error: 'Some answers need a fix.', fields: r.errors }, 422);
      if (input.waiverHash !== await svc.waiverHash()) return json({ error: 'The waiver was updated while this page was open. Reload the page, then read and sign the new version.', code: 'waiver' }, 409);
      if (input.invite) return json(await svc.finishInvite(c, input.invite, r.fields, who));
      const out = await svc.startCheckout(c, r.fields, who, input.replaces);
      return json({ ...out, publishableKey: c.env.STRIPE_PUBLISHABLE_KEY });
    }

    if (route === 'POST confirm') return json(await svc.checkPayment(c, (await body(request, url)).id));

    if (route === 'POST start-over') return json(await svc.startOver(c, (await body(request, url)).id));

    if (route === 'POST stripe') {
      const text = await request.text();
      if (!await signed(text, request.headers.get('Stripe-Signature'), c.env.STRIPE_WEBHOOK_SECRET, c.now())) return json({ error: 'Bad signature.' }, 400);
      await svc.stripeEvent(c, JSON.parse(text));   // an error here returns 500, and Stripe sends it again
      return json({ received: true });
    }
    return json({ error: 'Not found.' }, 404);
  } catch (e) {
    if (e instanceof svc.Refused) return json({ error: e.message, code: e.code }, e.status);
    console.error('gravel-social', route, e.name, String(e.message).slice(0, 200));   // no rider details in the log
    return json({ error: `Something went wrong on our side. Please try again, or text us at ${EVENT.phone}.` }, 500);
  }
}
