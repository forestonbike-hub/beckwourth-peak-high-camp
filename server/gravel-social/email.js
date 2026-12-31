// Every email riders and High Camp receive, and the code that sends them.
import { EVENT, GAME, QUESTIONS, CANCEL_POLICY_EMAIL, answerLabel, money } from '../../src/lib/gravel-social/event.js';
import { blocks } from './rider-info.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim().slice(0, 180);
const nameOf = (r) => `${r.first_name} ${r.last_name}`.trim();
export const answersOf = (r) => { try { return JSON.parse(r.answers || '{}'); } catch { return {}; } };
export const answerText = (r, id) => {
  const a = answersOf(r);
  return [answerLabel(id, a[id]), a[`${id}Detail`]].filter(Boolean).join(': ');
};

// Blocks: a string or { p } is a paragraph, { h } a heading, { rows } a table, { list } bullets,
// { button, url } a link. A paragraph, a row's value, and a bullet can be a list of text and { link, url }.
const plain = (x) => [x].flat().map((y) => (y?.url ? (y.link === y.url ? y.url : `${y.link}: ${y.url}`) : y)).join('');
const rich = (x) => [x].flat().map((y) => (y?.url ? `<a href="${esc(y.url)}" style="color:#0E75D8;font-weight:bold">${esc(y.link)}</a>` : esc(y).replace(/\n/g, '<br>'))).join('');
const blocksText = (blocks) => blocks.map((b) => {
  if (typeof b === 'string') return b;
  if (b.p) return plain(b.p);
  if (b.h) return b.h.toUpperCase();
  if (b.rows) return b.rows.map(([k, v]) => `${k}: ${plain(v)}`).join('\n');
  if (b.list) return b.list.map((x) => `- ${plain(x)}`).join('\n');
  return `${b.button}: ${b.url}`;
}).join('\n\n');
export const blocksHtml = (blocks) => blocks.map((b) => {
  const cell = 'border-bottom:1px solid #eee;font:15px/1.45 Lato,Arial,sans-serif;vertical-align:top';
  if (typeof b === 'string' || b.p) return `<p style="margin:0 0 16px;font:16px/1.55 Lato,Arial,sans-serif;color:#3E3E3E">${rich(b.p || b)}</p>`;
  if (b.h) return `<h2 style="margin:26px 0 10px;font:bold 18px/1.3 Oswald,Arial,sans-serif;color:#3E3E3E;text-transform:uppercase">${esc(b.h)}</h2>`;
  if (b.rows) return `<table role="presentation" style="border-collapse:collapse;width:100%;margin:0 0 16px">${b.rows.map(([k, v]) => `<tr><td style="padding:7px 14px 7px 0;color:#666;${cell}">${esc(k)}</td><td style="padding:7px 0;color:#3E3E3E;${cell}">${rich(v)}</td></tr>`).join('')}</table>`;
  if (b.list) return `<ul style="margin:0 0 16px;padding:0 0 0 22px;font:16px/1.55 Lato,Arial,sans-serif;color:#3E3E3E">${b.list.map((x) => `<li style="margin:0 0 6px">${rich(x)}</li>`).join('')}</ul>`;
  return `<p style="margin:0 0 20px"><a href="${esc(b.url)}" style="display:inline-block;background:#0E75D8;color:#fff;font:bold 16px Lato,Arial,sans-serif;text-decoration:none;padding:12px 22px">${esc(b.button)}</a></p>`;
}).join('');
const render = (blocks) => ({
  text: blocksText(blocks),
  html: `<div style="background:#FAFAF7;padding:24px 12px"><div style="max-width:600px;margin:0 auto;background:#fff;padding:28px 24px;border-top:4px solid #0E75D8">${blocksHtml(blocks)}</div></div>`,
});

const answerRows = (r) => QUESTIONS.map((q) => [q.short, answerText(r, q.id)]);
const names = 'Forest and Annie\nBeckwourth Peak High Camp';
const sign = `Questions? Reply to this email or text us at ${EVENT.phone}.\n\n${names}`;

// info: { text, url, phone, gameUrl }, the rider info as saved now, the link to its page, the riders' help number,
// and this rider's private link to the game question.
export function confirmationEmail(r, event, site, info) {
  const lines = JSON.parse(event.lines || '[]').filter((l) => l.cents > 0);
  const paid = r.amount_cents > 0 && r.source === 'web';
  const receipt = paid && lines.reduce((s, l) => s + l.cents, 0) === r.amount_cents ? lines.map((l) => [l.label, money(l.cents)]) : [];
  return {
    subject: `You're in: ${EVENT.name}, ${EVENT.dates}`,
    ...render([
      `Hi ${r.first_name},`,
      `You're registered for the ${EVENT.name}, ${EVENT.dates}. We can't wait to ride with you.`,
      `Keep this email. It has what you need for the weekend, and your answers${paid ? ' and receipt' : ''} are near the end.`,
      ...(info.url ? ['We update the rider info page if anything changes. Check it again before you pack.', { button: 'Open the rider info page', url: info.url }] : []),
      { button: 'See the event page and itinerary', url: `${site}${EVENT.page}` },
      ...(event.facebook_url ? ['We post updates in our private Facebook group. You can also chat with other riders and plan carpools there.', { button: 'Join the riders\' Facebook group', url: event.facebook_url }] : []),
      `If you have not answered our question for the weekend's game yet, you can do it now. It takes about a minute: "${GAME.question}"`, { button: 'Answer the question', url: info.gameUrl },
      ...blocks(info.text),
      { h: 'Your answers' },
      { rows: [...answerRows(r), ['Emergency contact', `${r.emergency_name}, ${r.emergency_phone}`], ...(r.comments ? [['Your note', r.comments]] : [])] },
      'Need to change an answer? Reply to this email.',
      ...(paid ? [{ h: 'Your payment' }, { rows: [...receipt, ['Total paid', money(r.amount_cents)]] }] : []),
      ...(paid ? [{ h: 'If your plans change' }, CANCEL_POLICY_EMAIL] : []),
      { h: 'Questions?' },
      `First, check the ${info.url ? 'rider info page and the ' : ''}event page.${event.facebook_url ? ' Second, post your question in the Facebook group, because other riders may have the same one.' : ''} For anything else, reply to this email or text us at ${info.phone}.`,
      names,
    ]),
  };
}

export function cancelEmail(r, cents) {
  return {
    subject: `Your ${EVENT.name} registration is cancelled`,
    ...render([
      `Hi ${r.first_name},`,
      `We cancelled your registration for the ${EVENT.name}, ${EVENT.dates}.`,
      cents > 0
        ? `We refunded ${money(cents)} to the card or bank account that paid for the registration. Most banks show a refund within 5 to 10 business days.`
        : 'This cancellation does not include a refund.',
      'We hope to see you on a ride soon.',
      sign,
    ]),
  };
}

export function refundEmail(r, cents) {
  return {
    subject: `Your ${EVENT.name} refund`,
    ...render([
      `Hi ${r.first_name},`,
      `We refunded ${money(cents)} to the card or bank account that paid for your ${EVENT.name} registration. Most banks show a refund within 5 to 10 business days.`,
      'You are still registered.',
      sign,
    ]),
  };
}

export function inviteEmail({ kind, name, url, from }) {
  return {
    subject: `Finish your ${EVENT.name} registration`,
    ...render([
      `Hi ${name},`,
      kind === 'transfer'
        ? `${from} is transferring their spot in the ${EVENT.name}, ${EVENT.dates}, to you. There is nothing to pay.`
        : `We saved you a spot in the ${EVENT.name}, ${EVENT.dates}. There is nothing to pay.`,
      'To take the spot, answer a few questions and sign the waiver. This link is only for you.',
      { button: 'Finish registering', url },
      sign,
    ]),
  };
}

export function transferredEmail(r, newName) {
  return {
    subject: `Your ${EVENT.name} spot is transferred`,
    ...render([
      `Hi ${r.first_name},`,
      `${newName} finished registering and now has your spot in the ${EVENT.name}, ${EVENT.dates}. You are no longer registered.`,
      sign,
    ]),
  };
}

export function noticeEmail(subject, blocks) {
  return { subject, ...render(blocks) };
}
export const newRiderNotice = (r, taken, capacity, site) => noticeEmail(
  `New rider: ${nameOf(r)} (${taken} of ${capacity} spots taken)`,
  [`${nameOf(r)} is registered for the ${EVENT.name}.`,
    { rows: [['Email', r.email], ['Phone', r.phone], ...answerRows(r), ['Note', r.comments || 'None'], ['Paid', money(r.amount_cents)]] },
    { button: 'Open the dashboard', url: `${site}/gravel-social-admin/rider/${r.id}` }],
);

// Saves the email, then sends it. `dedupe` makes a second call with the same key do nothing.
export async function send(c, { dedupe, registrationId = null, kind, to, message }) {
  if (!to) return;
  const id = crypto.randomUUID();
  const r = await c.db.prepare('INSERT OR IGNORE INTO emails (id, dedupe, registration_id, kind, recipient, subject, text, html, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .bind(id, dedupe, registrationId, kind, to, oneLine(message.subject), message.text, message.html, c.iso()).run();
  if (r.meta.changes === 1) c.waitUntil(deliver(c, id));
}

export async function deliver(c, id) {
  const m = await c.db.prepare('SELECT * FROM emails WHERE id=?').bind(id).first();
  if (!m || m.status === 'sent') return;
  const mark = (status, error = '') => c.db.prepare('UPDATE emails SET status=?, error=?, sent_at=? WHERE id=?').bind(status, error.slice(0, 300), status === 'sent' ? c.iso() : null, id).run();
  const token = String(c.env.EMAIL_TOKEN || '').trim();   // a pasted token can carry a stray space or line break
  if (!token || !c.env.CLOUDFLARE_ACCOUNT_ID) { await mark('test'); return; }
  if (!/^[\x21-\x7e]+$/.test(token)) { await mark('failed', 'The email token saved in Cloudflare has a space or line break inside it. Paste the token again.'); return; }
  try {
    const r = await c.fetch(`https://api.cloudflare.com/client/v4/accounts/${c.env.CLOUDFLARE_ACCOUNT_ID}/email/sending/send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: { address: c.env.EMAIL_FROM || EVENT.email, name: 'Beckwourth Peak High Camp' }, reply_to: EVENT.email,
        to: m.recipient, subject: m.subject, text: m.text, html: m.html,
      }),
      signal: AbortSignal.timeout(20000),
    });
    const d = await r.json().catch(() => ({}));
    const bounced = d.result?.permanent_bounces?.length || d.result?.suppressed_recipients?.length;
    if (r.ok && d.success && !bounced) await mark('sent');
    else await mark('failed', bounced ? 'The address did not accept the email.' : d.errors?.[0]?.message || `The email service returned ${r.status}.`);
  } catch (e) {
    console.error('gravel-social email', e?.name);   // the name only, never the token
    await mark('failed', `The email service did not answer (${e?.name || 'unknown error'}).`);
  }
}
