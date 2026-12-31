// The few Stripe calls we make, over plain HTTPS. Card numbers never reach this server.
const VERSION = '2026-09-30.endive';
const TOLERANCE_S = 300;   // an older signature is refused, so a copied message cannot be replayed

export class StripeError extends Error {
  // `unknown` is true when we cannot tell whether Stripe acted (no answer, or a server error).
  constructor(message, { status = 0, code = '', unknown = false } = {}) {
    super(message);
    Object.assign(this, { status, code, unknown });
  }
}

function encode(value, prefix, out) {
  if (value === undefined || value === null) return out;
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) encode(v, prefix ? `${prefix}[${k}]` : k, out);
  } else out.append(prefix, String(value));
  return out;
}

async function call(c, method, path, params, key) {
  if (!c.env.STRIPE_KEY) throw new StripeError('The Stripe key is missing.');
  const base = c.env.STRIPE_API_BASE || 'https://api.stripe.com';
  const body = params ? encode(params, '', new URLSearchParams()) : null;
  const headers = { Authorization: `Bearer ${c.env.STRIPE_KEY}`, 'Stripe-Version': VERSION };
  if (key) headers['Idempotency-Key'] = key;
  let r;
  let data;
  try {
    r = await c.fetch(`${base}/v1/${path}${method === 'GET' && body ? `?${body}` : ''}`, {
      method, headers, body: method === 'GET' ? undefined : body, signal: AbortSignal.timeout(20000),
    });
    data = await r.json();
  } catch {
    throw new StripeError('Stripe did not answer.', { unknown: true });
  }
  if (!r.ok) {
    throw new StripeError(data?.error?.message || `Stripe returned ${r.status}.`, { status: r.status, code: data?.error?.code || '', unknown: r.status >= 500 });
  }
  return data;
}

export function createSession(c, { registrationId, email, lines, expiresAt, description }) {
  return call(c, 'POST', 'checkout/sessions', {
    mode: 'payment',
    ui_mode: 'embedded_page',
    redirect_on_completion: 'never',   // the rider stays on our page
    client_reference_id: registrationId,
    customer_email: email,
    expires_at: Math.floor(expiresAt / 1000),
    adaptive_pricing: { enabled: false },
    integration_identifier: 'gravel-social-kwhtzmbe',
    line_items: lines.filter((l) => l.cents > 0).map((l) => ({
      quantity: 1, price_data: { currency: 'usd', unit_amount: l.cents, product_data: { name: l.label } },
    })),
    metadata: { app: 'gravel-social', registration_id: registrationId },
    payment_intent_data: { description, metadata: { app: 'gravel-social', registration_id: registrationId } },
  }, `session:${registrationId}`);
}
export const getSession = (c, id) => call(c, 'GET', `checkout/sessions/${encodeURIComponent(id)}`);
export const expireSession = (c, id) => call(c, 'POST', `checkout/sessions/${encodeURIComponent(id)}/expire`);
export const createRefund = (c, { paymentIntent, cents, registrationId, attempt }) => call(c, 'POST', 'refunds', {
  payment_intent: paymentIntent, amount: cents, metadata: { app: 'gravel-social', registration_id: registrationId },
}, `refund:${attempt}`);

// Everything refunded on a payment, from the dashboard or from Stripe itself.
export async function refundedTotal(c, paymentIntent) {
  const list = await call(c, 'GET', 'refunds', { payment_intent: paymentIntent, limit: 100 });
  return list.data.filter((r) => !['failed', 'canceled'].includes(r.status)).reduce((sum, r) => sum + r.amount, 0);
}

const hex = (s) => (/^[0-9a-f]{64}$/.test(s) ? Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16)) : null);

// Checks the Stripe-Signature header against the exact bytes received.
export async function signed(body, header, secret, nowMs) {
  if (!secret || !header) return false;
  const parts = String(header).split(',').map((p) => p.trim().split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  if (!Number.isInteger(t) || Math.abs(nowMs / 1000 - t) > TOLERANCE_S) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  for (const [k, v] of parts) {
    const sig = k === 'v1' && hex(v || '');
    if (sig && await crypto.subtle.verify('HMAC', key, sig, enc.encode(`${t}.${body}`))) return true;
  }
  return false;
}
