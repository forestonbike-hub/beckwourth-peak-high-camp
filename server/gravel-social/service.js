// The registration rules: who holds a spot, when a payment counts, and how refunds and transfers work.
import { EVENT, GAME } from '../../src/lib/gravel-social/event.js';
import { WAIVER_TEXT } from '../../src/lib/gravel-social/waiver.js';
import * as stripe from './stripe.js';
import * as mail from './email.js';
import { STARTING_TEXT, helpPhone, withPhone } from './rider-info.js';
import { cleanLong } from './validate.js';

const HOLD_MS = 31 * 60 * 1000;          // Stripe's shortest checkout is 30 minutes
const MAX_HOLDS_PER_IP = 5;              // stops one computer from holding every spot
const USES_SPOT = "('held','invited','confirmed')";
const TAKEN = `(SELECT COUNT(*) FROM registrations t WHERE t.event_slug = e.slug AND t.status IN ${USES_SPOT})`;

// Everything a request needs. Tests pass their own clock and network.
export function context(env, { waitUntil, now = Date.now, fetchImpl = (...a) => fetch(...a) } = {}) {
  return { env, db: env.DB, now, iso: (ms = now()) => new Date(ms).toISOString(), fetch: fetchImpl, waitUntil: waitUntil || ((p) => p) };
}
export class Refused extends Error {
  constructor(message, status = 409, code = '') { super(message); Object.assign(this, { status, code }); }
}

const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const waiverHash = () => sha256(WAIVER_TEXT);
export const getEvent = (c) => c.db.prepare('SELECT * FROM events WHERE slug=?').bind(EVENT.slug).first();
// The newest saved rider info. id 0 is the starting text, before anyone saves a version.
export const getInfo = async (c) => await c.db.prepare('SELECT * FROM rider_info WHERE event_slug=? ORDER BY id DESC LIMIT 1').bind(EVENT.slug).first() || { id: 0, text: STARTING_TEXT, who: '', created_at: '' };
export const infoUrl = (c, event) => (event.info_key ? `${siteUrl(c)}/gravel-social-info/${event.info_key}` : '');
export const getReg = (c, id) => c.db.prepare('SELECT * FROM registrations WHERE id=? AND event_slug=?').bind(String(id), EVENT.slug).first();
export const linesOf = (event) => JSON.parse(event.lines || '[]').filter((l) => l.cents > 0);
export const totalOf = (event) => linesOf(event).reduce((sum, l) => sum + l.cents, 0);
export const log = (c, who, id, what) => c.db.prepare('INSERT INTO history (at, who, registration_id, what) VALUES (?,?,?,?)').bind(c.iso(), who, id, what);

export async function counts(c) {
  const { results } = await c.db.prepare('SELECT status, COUNT(*) AS n FROM registrations WHERE event_slug=? GROUP BY status').bind(EVENT.slug).all();
  const n = Object.fromEntries(results.map((r) => [r.status, r.n]));
  return { held: n.held || 0, invited: n.invited || 0, confirmed: n.confirmed || 0, taken: (n.held || 0) + (n.invited || 0) + (n.confirmed || 0) };
}

// ---- payments

// Applies what Stripe says about a checkout. Safe to call many times for the same checkout.
export async function settle(c, session) {
  if (session?.metadata?.app !== 'gravel-social') return;
  const reg = await getReg(c, session.metadata.registration_id);
  if (!reg || reg.stripe_session_id !== session.id) return;

  if (session.payment_status === 'paid') {
    const r = await c.db.prepare("UPDATE registrations SET status='confirmed', confirmed_at=?, payment_intent=?, amount_cents=?, hold_expires_at=NULL WHERE id=? AND status IN ('held','expired')")
      .bind(c.iso(), typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null, session.amount_total, reg.id).run();
    if (r.meta.changes !== 1) return;
    await log(c, 'Rider', reg.id, 'Paid and registered').run();
    await announce(c, reg.id);
  } else if (session.status === 'expired') {
    await release(c, reg.id);
  } else if (session.status === 'complete') {
    // A bank payment can take days to clear. Keep the spot and look again later.
    await c.db.prepare("UPDATE registrations SET hold_expires_at=? WHERE id=? AND status='held'").bind(c.iso(c.now() + 6 * 3600 * 1000), reg.id).run();
  }
}

export const release = (c, id) => c.db.prepare("UPDATE registrations SET status='expired', hold_expires_at=NULL WHERE id=? AND status='held'").bind(id).run();

// Gives back a held spot. Closes the checkout first, so nobody can pay for a spot we gave away.
async function giveBack(c, reg) {
  if (!reg.stripe_session_id) { await release(c, reg.id); return; }
  let session;
  try {
    session = await stripe.expireSession(c, reg.stripe_session_id);
  } catch (e) {
    if (e.unknown) throw e;
    session = await stripe.getSession(c, reg.stripe_session_id);   // already expired, or already paid
  }
  await settle(c, session);
}

// Spots whose time ran out. We ask Stripe about each one before we put it back on sale. If Stripe
// does not answer, the spot stays held, so a paid rider can never lose a spot.
export async function releaseLapsed(c) {
  const { results } = await c.db.prepare("SELECT * FROM registrations WHERE event_slug=? AND status='held' AND hold_expires_at < ? ORDER BY hold_expires_at LIMIT 10").bind(EVENT.slug, c.iso()).all();
  await Promise.all(results.map((reg) => giveBack(c, reg).catch(() => {})));
}

async function announce(c, id) {
  const [reg, event, n] = [await getReg(c, id), await getEvent(c), await counts(c)];
  const site = siteUrl(c);
  await mail.send(c, { dedupe: `confirm:${id}`, registrationId: id, kind: 'Confirmation', to: reg.email, message: mail.confirmationEmail(reg, event, site, { text: withPhone((await getInfo(c)).text, c.env), url: infoUrl(c, event), phone: helpPhone(c.env), gameUrl: gameUrl(c, id) }) });
  await mail.send(c, { dedupe: `notice:${id}`, registrationId: id, kind: 'Notice to High Camp', to: c.env.NOTIFY_EMAIL, message: mail.newRiderNotice(reg, n.taken, event.capacity, site) });
}
export const siteUrl = (c) => String(c.env.SITE_URL || c.origin || 'https://beckwourthpeakhighcamp.com').replace(/\/$/, '');

// ---- signing up

async function saveWaiver(c) {
  const hash = await waiverHash();
  await c.db.prepare('INSERT OR IGNORE INTO waivers (hash, text, created_at) VALUES (?,?,?)').bind(hash, WAIVER_TEXT, c.iso()).run();
  return hash;
}

const signedColumns = (f, hash, who, c) => ({
  first_name: f.first_name, last_name: f.last_name, email: f.email, phone: f.phone,
  emergency_name: f.emergency_name, emergency_phone: f.emergency_phone,
  answers: JSON.stringify(f.answers), comments: f.comments, waiver_hash: hash, signature: f.signature,
  signed_at: c.iso(), ip: who.ip, user_agent: who.agent,
});

// Saves the answers, holds a spot, and opens a Stripe checkout.
export async function startCheckout(c, fields, who, replaces) {
  await releaseLapsed(c);
  const event = await getEvent(c);
  if (!event?.open) throw new Refused('Registration is closed.', 409, 'closed');
  const total = totalOf(event);
  if (total < 100) throw new Refused('Registration is closed.', 409, 'closed');

  const { results: mine } = await c.db.prepare(`SELECT * FROM registrations WHERE event_slug=? AND status IN ${USES_SPOT} AND (email=? OR id=?)`).bind(EVENT.slug, fields.email, String(replaces || '')).all();
  for (const reg of mine) if (reg.status === 'held') await giveBack(c, reg);
  const { results: still } = await c.db.prepare("SELECT id FROM registrations WHERE event_slug=? AND email=? AND status='confirmed'").bind(EVENT.slug, fields.email).all();
  if (still.length) throw new Refused(`${fields.email} is already registered. Each rider needs their own email address.`, 409, 'already');

  const held = await c.db.prepare("SELECT COUNT(*) AS n FROM registrations WHERE event_slug=? AND status='held' AND ip=? AND ip<>''").bind(EVENT.slug, who.ip).first();
  if (held.n >= MAX_HOLDS_PER_IP) throw new Refused(`Too many registrations are waiting for payment from your network. Finish one of them, or text us at ${EVENT.phone}.`, 429, 'busy');

  const id = crypto.randomUUID();
  const expiresAt = c.now() + HOLD_MS;
  const cols = { id, event_slug: EVENT.slug, status: 'held', source: 'web', ...signedColumns(fields, await saveWaiver(c), who, c), hold_expires_at: c.iso(expiresAt), created_at: c.iso() };
  // One statement both counts the spots and takes one, so two riders can never take the last spot.
  const r = await c.db.prepare(`INSERT INTO registrations (${Object.keys(cols).join(',')}) SELECT ${Object.keys(cols).map(() => '?').join(',')} FROM events e WHERE e.slug=? AND e.open=1 AND ${TAKEN} < e.capacity`)
    .bind(...Object.values(cols), EVENT.slug).run();
  if (r.meta.changes !== 1) throw new Refused('Every spot is taken right now.', 409, 'full');

  let session;
  try {
    session = await stripe.createSession(c, {
      registrationId: id, email: fields.email, lines: linesOf(event), expiresAt,
      description: `${EVENT.name}, ${EVENT.dates}: ${fields.first_name} ${fields.last_name}`,
    });
  } catch (e) {
    await release(c, id);   // the rider never saw this checkout, so nobody can pay it
    console.error('gravel-social checkout failed', e.status, e.code);
    throw new Refused(`We could not open the payment form. Your card was not charged. Please try again, or text us at ${EVENT.phone}.`, 502, 'payment');
  }
  await c.db.prepare('UPDATE registrations SET stripe_session_id=? WHERE id=?').bind(session.id, id).run();
  return { id, clientSecret: session.client_secret, expiresAt: c.iso(expiresAt), lines: linesOf(event), total };
}

// The rider's page asks this after paying, in case Stripe's own message is slow.
export async function checkPayment(c, id) {
  let reg = await getReg(c, id);
  if (!reg) throw new Refused('We could not find that registration.', 404);
  if (reg.status === 'held' && reg.stripe_session_id) {
    await settle(c, await stripe.getSession(c, reg.stripe_session_id)).catch((e) => { if (!e.unknown) throw e; });
    reg = await getReg(c, id);
  }
  return { status: reg.status, firstName: reg.first_name };
}

// A rider who reloads the page gives back their own hold, so it never counts against them.
// If they already paid, this finds the payment instead.
export async function startOver(c, id) {
  const reg = await getReg(c, id);
  if (reg?.status === 'held') await giveBack(c, reg);
  const now = reg && await getReg(c, id);
  return now ? { status: now.status, firstName: now.first_name } : { status: 'expired', firstName: '' };
}

// ---- private links: transfers, and riders added by hand

export const openInvite = (c, token) => c.db.prepare(`SELECT i.*, r.status AS reg_status, r.first_name AS from_first, r.last_name AS from_last
  FROM invites i JOIN registrations r ON r.id=i.registration_id
  WHERE i.token=? AND i.used_at IS NULL AND i.revoked_at IS NULL AND r.status = CASE i.kind WHEN 'transfer' THEN 'confirmed' ELSE 'invited' END`).bind(String(token)).first();
export const inviteFor = (c, regId) => c.db.prepare('SELECT * FROM invites WHERE registration_id=? AND used_at IS NULL AND revoked_at IS NULL ORDER BY created_at DESC').bind(regId).first();
export const inviteUrl = (c, token) => `${siteUrl(c)}${EVENT.registerPage}?invite=${token}`;

const newToken = () => [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function startTransfer(c, reg, { name, email }, who) {
  if (reg.status !== 'confirmed') throw new Refused('Only a registered rider can transfer a spot.');
  if (email === reg.email) throw new Refused('Enter the new rider\'s email address, not the current rider\'s.');
  const taken = await c.db.prepare("SELECT 1 AS x FROM registrations WHERE event_slug=? AND email=? AND status='confirmed'").bind(EVENT.slug, email).first();
  if (taken) throw new Refused(`${email} is already registered.`);
  const token = newToken();
  await c.db.batch([
    c.db.prepare('UPDATE invites SET revoked_at=? WHERE registration_id=? AND used_at IS NULL AND revoked_at IS NULL').bind(c.iso(), reg.id),
    c.db.prepare("INSERT INTO invites (token, kind, registration_id, name, email, created_at) VALUES (?,'transfer',?,?,?,?)").bind(token, reg.id, name, email, c.iso()),
    log(c, who, reg.id, `Sent a transfer link to ${name} (${email})`),
  ]);
  await mail.send(c, { dedupe: `invite:${token}`, registrationId: reg.id, kind: 'Transfer link', to: email, message: mail.inviteEmail({ kind: 'transfer', name, url: inviteUrl(c, token), from: `${reg.first_name} ${reg.last_name}` }) });
}

export async function addByHand(c, { name, email, note }, who) {
  const taken = await c.db.prepare("SELECT 1 AS x FROM registrations WHERE event_slug=? AND email=? AND status IN ('confirmed','invited')").bind(EVENT.slug, email).first();
  if (taken) throw new Refused(`${email} is already on the list.`);
  const id = crypto.randomUUID();
  const token = newToken();
  const [first, ...rest] = name.split(' ');
  const r = await c.db.prepare(`INSERT INTO registrations (id, event_slug, status, source, first_name, last_name, email, note, created_at) SELECT ?,e.slug,'invited','manual',?,?,?,?,? FROM events e WHERE e.slug=? AND ${TAKEN} < e.capacity`)
    .bind(id, first, rest.join(' '), email, note, c.iso(), EVENT.slug).run();
  if (r.meta.changes !== 1) throw new Refused('Every spot is taken. Raise the spot limit first.');
  await c.db.batch([
    c.db.prepare("INSERT INTO invites (token, kind, registration_id, name, email, created_at) VALUES (?,'manual',?,?,?,?)").bind(token, id, name, email, c.iso()),
    log(c, who, id, `Added by hand: ${name} (${email})`),
  ]);
  await mail.send(c, { dedupe: `invite:${token}`, registrationId: id, kind: 'Registration link', to: email, message: mail.inviteEmail({ kind: 'manual', name: first, url: inviteUrl(c, token) }) });
  return id;
}

// The invited rider's answers and waiver. No payment.
export async function finishInvite(c, token, fields, who) {
  const invite = await openInvite(c, token);
  if (!invite) throw new Refused(`This link was already used or cancelled. Text us at ${EVENT.phone}.`, 409, 'invite');
  const other = await c.db.prepare("SELECT 1 AS x FROM registrations WHERE event_slug=? AND email=? AND status='confirmed'").bind(EVENT.slug, fields.email).first();
  if (other) throw new Refused(`${fields.email} is already registered. Each rider needs their own email address.`, 409, 'already');
  const cols = signedColumns(fields, await saveWaiver(c), who, c);
  const names = Object.keys(cols);
  const name = `${fields.first_name} ${fields.last_name}`;
  const unused = 'EXISTS (SELECT 1 FROM invites WHERE token=? AND used_at IS NULL AND revoked_at IS NULL)';
  const use = c.db.prepare('UPDATE invites SET used_at=? WHERE token=? AND used_at IS NULL').bind(c.iso(), token);

  if (invite.kind === 'manual') {
    const [r] = await c.db.batch([
      c.db.prepare(`UPDATE registrations SET ${names.map((k) => `${k}=?`).join(',')}, status='confirmed', confirmed_at=? WHERE id=? AND status='invited' AND ${unused}`).bind(...Object.values(cols), c.iso(), invite.registration_id, token),
      use,
      log(c, 'Rider', invite.registration_id, 'Answered the questions and signed the waiver'),
    ]);
    if (r.meta.changes !== 1) throw new Refused('This link was already used.', 409, 'invite');
    await announce(c, invite.registration_id);
    return { id: invite.registration_id, status: 'confirmed', firstName: fields.first_name };
  }

  // The new rider takes over the spot and its payment, so a later refund still reaches the first card.
  const id = crypto.randomUUID();
  const old = await getReg(c, invite.registration_id);
  const all = { id, event_slug: EVENT.slug, status: 'confirmed', source: 'transfer', ...cols, created_at: c.iso(), confirmed_at: c.iso() };
  const keys = Object.keys(all);
  const [r] = await c.db.batch([
    c.db.prepare(`INSERT INTO registrations (${keys.join(',')}, payment_intent, amount_cents, refunded_cents) SELECT ${keys.map(() => '?').join(',')}, payment_intent, amount_cents, refunded_cents FROM registrations WHERE id=? AND status='confirmed' AND pending_refund_cents=0 AND ${unused}`).bind(...Object.values(all), old.id, token),
    c.db.prepare("UPDATE registrations SET status='transferred', transferred_to=?, payment_intent=NULL, amount_cents=0, refunded_cents=0, needs_review='' WHERE id=? AND EXISTS (SELECT 1 FROM registrations n WHERE n.id=?)").bind(id, old.id, id),
    c.db.prepare('UPDATE invites SET used_at=? WHERE token=? AND EXISTS (SELECT 1 FROM registrations n WHERE n.id=?)').bind(c.iso(), token, id),
  ]);
  if (r.meta.changes !== 1) throw new Refused(`We could not finish this transfer. Text us at ${EVENT.phone}.`, 409, 'invite');
  await c.db.batch([
    log(c, 'Rider', old.id, `Spot transferred to ${name}`),
    log(c, 'Rider', id, `Took over the spot from ${old.first_name} ${old.last_name}`),
  ]);
  await announce(c, id);
  await mail.send(c, { dedupe: `transferred:${old.id}`, registrationId: old.id, kind: 'Transfer finished', to: old.email, message: mail.transferredEmail(old, name) });
  return { id, status: 'confirmed', firstName: fields.first_name };
}

// ---- the question for the weekend's game

const SPEECH_MODEL = '@cf/openai/whisper-large-v3-turbo';   // Cloudflare Workers AI
const MAX_RECORDINGS = 20;                                   // each one costs a little, so a rider cannot send them forever

export const gameUrl = (c, id) => `${siteUrl(c)}${GAME.page}?r=${id}`;
export const getGameText = async (c, id) => (await c.db.prepare('SELECT text FROM game_answers WHERE registration_id=?').bind(id).first())?.text || '';

// The registration's own long random ID is the key, and only the rider has it.
async function gameRider(c, id) {
  const reg = await getReg(c, id);
  if (reg?.status !== 'confirmed') throw new Refused(`This link is only for registered riders. Text us at ${EVENT.phone} if you need help.`, 404);
  return reg;
}
export async function openGame(c, id) {
  const reg = await gameRider(c, id);
  return { firstName: reg.first_name, text: await getGameText(c, reg.id) };
}
async function keepGameText(c, id, value) {
  const text = cleanLong(value, GAME.maxText);
  await c.db.prepare('INSERT INTO game_answers (registration_id, text, updated_at) VALUES (?,?,?) ON CONFLICT (registration_id) DO UPDATE SET text=excluded.text, updated_at=excluded.updated_at').bind(id, text, c.iso()).run();
  return { text };
}
export async function typeGameAnswer(c, id, value) {
  const reg = await gameRider(c, id);
  if (!cleanLong(value, GAME.maxText)) throw new Refused('Type your answer first.', 422);
  return keepGameText(c, reg.id, value);
}

const base64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };

// Turns a recording into text and keeps only the text.
export async function hearGameAnswer(c, id, bytes) {
  const reg = await gameRider(c, id);
  const r = await c.db.prepare('INSERT INTO game_answers (registration_id, recordings, updated_at) VALUES (?,1,?) ON CONFLICT (registration_id) DO UPDATE SET recordings=recordings+1 WHERE recordings < ?').bind(reg.id, c.iso(), MAX_RECORDINGS).run();
  if (r.meta.changes !== 1) throw new Refused('You have recorded this answer many times. Please type it instead.', 429);
  let heard;
  try {
    heard = await c.env.AI.run(SPEECH_MODEL, { audio: base64(bytes), language: 'en', vad_filter: true });
  } catch (e) {
    console.error('gravel-social speech', e.name, String(e.message).slice(0, 200));
    throw new Refused('We could not turn your recording into text. Send it again, or type your answer.', 502);
  }
  if (!cleanLong(heard?.text, GAME.maxText)) throw new Refused('We did not hear any words. Check your microphone and record again, or type your answer.', 422, 'silent');
  return keepGameText(c, reg.id, heard.text);
}

// ---- cancellations and refunds

// What the cancellation policy gives back today.
export function policyRefund(c, event, reg) {
  if (c.iso() >= event.refund_until) return 0;
  return Math.max(0, Math.round((reg.amount_cents * event.refund_percent) / 100) - reg.refunded_cents);
}

// Refunds `cents`, and when `cancel` is true also gives up the spot.
export async function refund(c, reg, cents, { cancel, who, tell = true }) {
  const left = reg.amount_cents - reg.refunded_cents;
  if (!Number.isInteger(cents) || cents < 0 || cents > left) throw new Refused('Enter an amount from $0 up to what the rider paid.');
  if (!cancel && cents === 0) throw new Refused('Enter an amount to refund.');
  if (reg.status !== 'confirmed') throw new Refused('This rider is not registered, so there is nothing to cancel.');
  if (cents > 0 && !reg.payment_intent) throw new Refused('This rider did not pay by card here.');

  if (cents > 0) {
    // Marks the refund as in progress. A second click finds the mark and stops.
    const lock = await c.db.prepare("UPDATE registrations SET pending_refund_cents=? WHERE id=? AND status='confirmed' AND pending_refund_cents=0 AND refunded_cents=?").bind(cents, reg.id, reg.refunded_cents).run();
    if (lock.meta.changes !== 1) throw new Refused('A refund for this rider is already in progress. Reload the page.');
    const ask = { paymentIntent: reg.payment_intent, cents, registrationId: reg.id, attempt: crypto.randomUUID() };
    try {
      try { await stripe.createRefund(c, ask); } catch (e) {
        if (!e.unknown) throw e;
        await stripe.createRefund(c, ask);   // the same key, so Stripe never refunds twice
      }
    } catch (e) {
      if (e.unknown) {
        await log(c, who, reg.id, `Asked Stripe to refund $${(cents / 100).toFixed(2)}, and Stripe did not answer`).run();
        throw new Refused('Stripe did not answer, so we do not know if the refund went through. Wait a minute, then click "Check with Stripe".', 502);
      }
      await c.db.prepare('UPDATE registrations SET pending_refund_cents=0 WHERE id=?').bind(reg.id).run();
      throw new Refused(`Stripe refused the refund: ${e.message}`, 502);
    }
  }
  const amount = `$${(cents / 100).toFixed(2)}`;
  const now = c.iso();
  const statements = [
    c.db.prepare("UPDATE registrations SET refunded_cents=MAX(refunded_cents, ?), pending_refund_cents=0, needs_review='' WHERE id=?").bind(reg.refunded_cents + cents, reg.id),
    log(c, who, reg.id, cancel ? `Cancelled, refunded ${amount}` : `Refunded ${amount} and kept the spot`),
  ];
  if (cancel) {
    statements.push(
      c.db.prepare("UPDATE registrations SET status='cancelled', cancelled_at=? WHERE id=? AND status='confirmed'").bind(now, reg.id),
      c.db.prepare('UPDATE invites SET revoked_at=? WHERE registration_id=? AND used_at IS NULL').bind(now, reg.id),
    );
  }
  await c.db.batch(statements);
  if (tell) await mail.send(c, { dedupe: `${cancel ? 'cancel' : 'refund'}:${reg.id}:${reg.refunded_cents + cents}`, registrationId: reg.id, kind: cancel ? 'Cancellation' : 'Refund', to: reg.email, message: cancel ? mail.cancelEmail(reg, cents) : mail.refundEmail(reg, cents) });
}

// Copies the refund total from Stripe. `external` marks refunds that someone made in Stripe itself.
// `settled` clears an unfinished refund that never reached Stripe; only a person's click passes it.
export async function syncRefunds(c, reg, { settled = false } = {}) {
  if (!reg.payment_intent) return;
  const total = await stripe.refundedTotal(c, reg.payment_intent);
  const external = total > reg.refunded_cents + reg.pending_refund_cents;
  const pending = settled || total >= reg.refunded_cents + reg.pending_refund_cents ? 0 : reg.pending_refund_cents;
  const review = external && reg.status === 'confirmed' ? 'Someone refunded this rider in Stripe. Did the rider cancel?' : reg.needs_review;
  const r = await c.db.prepare('UPDATE registrations SET refunded_cents=?, pending_refund_cents=?, needs_review=? WHERE id=? AND refunded_cents=? AND pending_refund_cents=?')
    .bind(total, pending, review, reg.id, reg.refunded_cents, reg.pending_refund_cents).run();
  if (r.meta.changes === 1 && total !== reg.refunded_cents) await log(c, 'Stripe', reg.id, `Total refunded is now $${(total / 100).toFixed(2)}`).run();
}

export async function cancelInvited(c, reg, who) {
  await c.db.batch([
    c.db.prepare("UPDATE registrations SET status='cancelled', cancelled_at=? WHERE id=? AND status='invited'").bind(c.iso(), reg.id),
    c.db.prepare('UPDATE invites SET revoked_at=? WHERE registration_id=? AND used_at IS NULL').bind(c.iso(), reg.id),
    log(c, who, reg.id, 'Cancelled the saved spot'),
  ]);
}

// ---- Stripe's messages to us
export async function stripeEvent(c, event) {
  const o = event?.data?.object;
  if (!o) return;
  if (['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.expired'].includes(event.type)) await settle(c, o);
  else if (event.type === 'checkout.session.async_payment_failed') {
    if (o.metadata?.app === 'gravel-social') await release(c, o.metadata.registration_id);
  } else if (['charge.refunded', 'refund.updated', 'refund.failed'].includes(event.type)) {
    const pi = typeof o.payment_intent === 'string' ? o.payment_intent : o.payment_intent?.id;
    const reg = pi && await c.db.prepare('SELECT * FROM registrations WHERE payment_intent=?').bind(pi).first();
    if (reg) await syncRefunds(c, reg);
  }
}
