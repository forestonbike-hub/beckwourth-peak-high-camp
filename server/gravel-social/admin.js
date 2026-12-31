// The private dashboard at /gravel-social-admin/. Every request passes the sign-in check first.
import { signedInEmail } from './access.js';
import { validEmail } from './validate.js';
import { tidy } from './rider-info.js';
import { deliver } from './email.js';
import * as svc from './service.js';
import * as pages from './admin-pages.js';
import { EVENT } from '../../src/lib/gravel-social/event.js';

const BASE = '/gravel-social-admin';
const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow',
  'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};
const html = (text, status = 200) => new Response(text, { status, headers: HEADERS });
const go = (path, message, bad) => new Response(null, { status: 303, headers: { Location: `${BASE}${path}?${bad ? 'problem' : 'done'}=${encodeURIComponent(message)}`, 'Cache-Control': 'no-store' } });

const cents = (v) => {
  const s = String(v ?? '').replace(/[$,\s]/g, '');
  return /^\d{1,6}(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : NaN;
};
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

async function person(form) {
  const name = text(form.get('name'), 120);
  const email = text(form.get('email'), 254).toLowerCase();
  if (!name) throw new svc.Refused('Enter a name.');
  if (!validEmail(email)) throw new svc.Refused('Enter an email address.');
  return { name, email };
}

async function act(c, who, parts, form) {
  const [area, id, action] = parts;

  if (area === 'add') {
    const regId = await svc.addByHand(c, { ...await person(form), note: text(form.get('note'), 500) }, who);
    return [`/rider/${regId}`, 'Spot saved, and the registration link is on its way.'];
  }

  if (area === 'settings') {
    const labels = form.getAll('label');
    const amounts = form.getAll('amount');
    const lines = [];
    labels.forEach((l, i) => {
      const label = text(l, 80);
      if (!label && !String(amounts[i] ?? '').trim()) return;
      const n = cents(amounts[i]);
      if (!label || !(n > 0)) throw new svc.Refused('Each price line needs a name and an amount.');
      lines.push({ label, cents: n });
    });
    const capacity = Number(form.get('capacity'));
    const open = form.get('open') === '1' ? 1 : 0;
    const facebook = text(form.get('facebook'), 300);
    if (!Number.isInteger(capacity) || capacity < 0 || capacity > 500) throw new svc.Refused('Enter a spot limit from 0 to 500.');
    if (open && lines.reduce((s, l) => s + l.cents, 0) < 100) throw new svc.Refused('Set the price before you open registration.');
    if (facebook && !/^https:\/\/(www\.|m\.)?facebook\.com\//.test(facebook)) throw new svc.Refused('The Facebook link must start with https://www.facebook.com/');
    const before = await svc.getEvent(c);
    await c.db.batch([
      c.db.prepare('UPDATE events SET capacity=?, open=?, lines=?, facebook_url=? WHERE slug=?').bind(capacity, open, JSON.stringify(lines), facebook, EVENT.slug),
      svc.log(c, who, null, `Settings: ${capacity} spots, price $${(lines.reduce((s, l) => s + l.cents, 0) / 100).toFixed(2)}, registration ${open ? 'open' : 'closed'}`),
    ]);
    return ['/settings', before.open === open ? 'Settings saved.' : `Settings saved. Registration is ${open ? 'open' : 'closed'}.`];
  }

  if (area === 'info') {
    const body = tidy(form.get('text'));
    if (!body) throw new svc.Refused('The rider info is empty, so nothing was saved.');
    if (body.length > 20000) throw new svc.Refused('The rider info is too long. Keep it under 20,000 characters.');
    const now = await svc.getInfo(c);
    if (body === now.text) return ['/info', 'Nothing changed.'];
    // Saves only when nobody else saved since this person opened the editor.
    const r = await c.db.prepare('INSERT INTO rider_info (event_slug, text, who, created_at) SELECT ?,?,?,? WHERE (SELECT COALESCE(MAX(id), 0) FROM rider_info WHERE event_slug=?) = ?')
      .bind(EVENT.slug, body, who, c.iso(), EVENT.slug, Number(form.get('base'))).run();
    if (r.meta.changes !== 1) throw new svc.Refused('Someone saved a newer version while you were editing, so yours was not saved. Copy your changes from the box, open Rider info again, and add them there.');
    await svc.log(c, who, null, 'Updated the rider info').run();
    return ['/info', 'Rider info saved. The page shows it now, and new confirmation emails include it.'];
  }

  if (area !== 'rider') throw new svc.Refused('Not found.', 404);
  const reg = await svc.getReg(c, id);
  if (!reg) throw new svc.Refused('Rider not found.', 404);
  const here = `/rider/${id}`;

  if (action === 'cancel' || action === 'refund') {
    if (reg.status === 'invited') { await svc.cancelInvited(c, reg, who); return [here, 'Cancelled. The spot is back on sale.']; }
    const amount = cents(form.get('amount') || '0');
    if (Number.isNaN(amount)) throw new svc.Refused('Enter an amount in dollars, such as 310.50.');
    await svc.refund(c, reg, amount, { cancel: action === 'cancel', who, tell: form.get('tell') === '1' });
    const paid = amount ? `Refunded $${(amount / 100).toFixed(2)}.` : 'No refund was made.';
    return [here, action === 'cancel' ? `Cancelled. ${paid} The spot is back on sale.` : `${paid} The rider keeps the spot.`];
  }
  if (action === 'transfer') {
    const p = await person(form);
    await svc.startTransfer(c, reg, p, who);
    return [here, `Transfer link created for ${p.name}. ${reg.first_name} keeps the spot until ${p.name} finishes.`];
  }
  if (action === 'revoke') {
    await c.db.batch([
      c.db.prepare("UPDATE invites SET revoked_at=? WHERE registration_id=? AND kind='transfer' AND used_at IS NULL").bind(c.iso(), id),
      svc.log(c, who, id, 'Cancelled the transfer link'),
    ]);
    return [here, 'Transfer link cancelled.'];
  }
  if (action === 'keep') {
    await c.db.batch([c.db.prepare("UPDATE registrations SET needs_review='' WHERE id=?").bind(id), svc.log(c, who, id, 'Reviewed the Stripe refund and kept the spot')]);
    return [here, 'The rider keeps the spot.'];
  }
  if (action === 'sync') { await svc.syncRefunds(c, reg, { settled: true }); return [here, 'Refunds now match Stripe.']; }
  if (action === 'note') {
    await c.db.prepare('UPDATE registrations SET note=? WHERE id=?').bind(String(form.get('note') ?? '').trim().slice(0, 2000), id).run();
    return [here, 'Note saved.'];
  }
  if (action === 'resend') {
    const m = await c.db.prepare("SELECT id FROM emails WHERE id=? AND registration_id=? AND status<>'sent'").bind(String(form.get('email')), id).first();
    if (!m) throw new svc.Refused('That email was already sent.');
    await deliver(c, m.id);
    const after = await c.db.prepare('SELECT status, error FROM emails WHERE id=?').bind(m.id).first();
    if (after.status === 'failed') throw new svc.Refused(`The email did not go out. ${after.error}`);
    return [here, after.status === 'sent' ? 'Email sent.' : 'Email sending is off, so nothing went out.'];
  }
  throw new svc.Refused('Not found.', 404);
}

async function infoEditor(c, who, flash, form) {
  const versions = (await c.db.prepare('SELECT * FROM rider_info WHERE event_slug=? ORDER BY id DESC LIMIT 11').bind(EVENT.slug).all()).results;
  return pages.info({ who, flash, info: await svc.getInfo(c), versions: versions.slice(1), url: svc.infoUrl(c, await svc.getEvent(c)), draft: form && { text: String(form.get('text') ?? ''), base: Number(form.get('base')) || 0 } });
}

export async function handleAdmin(request, c) {
  const url = new URL(request.url);
  c.origin = url.origin;
  const who = await signedInEmail(c, request);
  if (!who) return html(pages.refused(), 403);
  if (!c.db) return html(pages.message('The database is not connected yet.', who), 503);
  const parts = url.pathname.slice(BASE.length).split('/').filter(Boolean);

  if (request.method === 'POST') {
    // Only our own forms may change anything.
    if (request.headers.get('Origin') !== url.origin) return html(pages.message('This request came from another website.', who), 403);
    const back = parts[0] === 'rider' ? `/rider/${parts[1]}` : parts[0] === 'settings' ? '/settings' : '/';
    const form = await request.formData();
    try {
      const [path, done] = await act(c, who, parts, form);
      return go(path, done);
    } catch (e) {
      // Show the editor again with what the person typed, so a problem never loses their work.
      if (e instanceof svc.Refused && parts[0] === 'info') return html(await infoEditor(c, who, { problem: e.message }, form), 409);
      if (e instanceof svc.Refused) return go(back, e.message, true);
      console.error('gravel-social admin', parts[0], parts[2], e.name, String(e.message).slice(0, 200));
      return go(back, 'Something went wrong. Reload the page to see what was saved before you try again.', true);
    }
  }
  if (request.method !== 'GET') return html(pages.message('Not found.', who), 405);

  const flash = { done: url.searchParams.get('done'), problem: url.searchParams.get('problem') };
  const event = await svc.getEvent(c);
  const all = async () => (await c.db.prepare("SELECT r.*, COALESCE(g.text, '') AS game_text FROM registrations r LEFT JOIN game_answers g ON g.registration_id=r.id WHERE r.event_slug=? ORDER BY COALESCE(r.confirmed_at, r.created_at) DESC").bind(EVENT.slug).all()).results;

  if (!parts.length) {
    await svc.releaseLapsed(c);
    const failed = (await c.db.prepare("SELECT * FROM emails WHERE status='failed' ORDER BY created_at DESC LIMIT 20").all()).results;
    return html(pages.overview({ who, flash, event, regs: await all(), failed, show: url.searchParams.get('show') || 'confirmed', q: text(url.searchParams.get('q'), 80) }));
  }
  if (parts[0] === 'riders.csv') {
    return new Response(pages.csv(await all()), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${EVENT.slug}-riders-${c.iso().slice(0, 10)}.csv"` } });
  }
  if (parts[0] === 'info') return html(await infoEditor(c, who, flash));
  if (parts[0] === 'game') return html(pages.game({ who, flash, regs: await all() }));
  if (parts[0] === 'settings') return html(pages.settings({ who, flash, event, counts: await svc.counts(c), site: svc.siteUrl(c) }));
  if (parts[0] === 'rider' && parts[1]) {
    const reg = await svc.getReg(c, parts[1]);
    if (!reg) return html(pages.message('Rider not found.', who), 404);
    if (parts[2] === 'waiver') {
      const w = reg.waiver_hash && await c.db.prepare('SELECT * FROM waivers WHERE hash=?').bind(reg.waiver_hash).first();
      return w ? html(pages.waiver({ reg, waiver: w })) : html(pages.message('This rider has not signed a waiver.', who), 404);
    }
    const invite = await svc.inviteFor(c, reg.id);
    return html(pages.rider({
      who, flash, event, reg, invite, inviteUrl: invite && svc.inviteUrl(c, invite.token), suggested: svc.policyRefund(c, event, reg),
      deadlinePassed: c.iso() >= event.refund_until, gameText: await svc.getGameText(c, reg.id), gameUrl: svc.gameUrl(c, reg.id),
      emails: (await c.db.prepare('SELECT * FROM emails WHERE registration_id=? ORDER BY created_at DESC').bind(reg.id).all()).results,
      history: (await c.db.prepare('SELECT * FROM history WHERE registration_id=? ORDER BY id DESC').bind(reg.id).all()).results,
      next: reg.transferred_to && await svc.getReg(c, reg.transferred_to),
    }));
  }
  return html(pages.message('Page not found.', who), 404);
}
