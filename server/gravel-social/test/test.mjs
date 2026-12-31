// Run from the site folder: node server/gravel-social/test/test.mjs
// Uses stand-ins for Stripe and the database. No network, no real money, no real email.
import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fakeD1, fakeStripe, signature } from './fakes.mjs';
import { handleApi } from '../api.js';
import { handleAdmin } from '../admin.js';
import { handleInfo } from '../info-page.js';
import { blocks, STARTING_TEXT } from '../rider-info.js';
import * as svc from '../service.js';
import { check, phone } from '../validate.js';
import { WAIVER_TEXT } from '../../../src/lib/gravel-social/waiver.js';
import { BAG_PICKUP_PLACE, CHECKLIST, GAME, MENU_NOTE, QUESTIONS } from '../../../src/lib/gravel-social/event.js';

const SITE = 'https://highcamp.test';
const SECRET = 'whsec_test';
let passed = 0;
const t = async (name, fn) => { try { await fn(); passed += 1; } catch (e) { console.error(`FAIL ${name}\n`, e); process.exitCode = 1; } };
const hash = await svc.waiverHash();

// One rider's complete form.
const form = (n = 1, over = {}) => ({
  firstName: 'Pat', lastName: `Rider${n}`, email: `pat${n}@example.com`, phone: '530-555-0100', age21: true,
  emergencyName: 'Sam Rider', emergencyPhone: '530-555-0199',
  answers: { start: 'truckee', saturday: 'gold-lake', sleep: 'tent-solo', breakfast: 'meat', friday: 'vegetarian', saturdayDinner: 'none' },
  comments: '', checklist: Object.fromEntries(CHECKLIST.map((c) => [c.id, true])),
  waiverAgree: true, signature: `Pat Rider${n}`, waiverHash: hash, ...over,
});

async function world({ capacity = 40, price = [{ label: 'Event entry', cents: 25000 }, { label: 'Meals', cents: 6000 }, { label: 'Two nights of camping', cents: 4000 }], open = 1, env = {}, start = Date.parse('2027-01-10T18:00:00Z') } = {}) {
  const w = { clock: start, mail: [] };
  const db = fakeD1();
  w.stripe = fakeStripe({ now: () => w.clock });
  w.db = db;
  w.env = { DB: db, STRIPE_KEY: 'rk_test_x', STRIPE_PUBLISHABLE_KEY: 'pk_test_x', STRIPE_WEBHOOK_SECRET: SECRET, STRIPE_API_BASE: 'https://stripe.fake', NOTIFY_EMAIL: 'contact@example.com', DEV_ADMIN_EMAIL: 'forest@example.com', ...env };
  db.raw.prepare('UPDATE events SET capacity=?, open=?, lines=?').run(capacity, open, JSON.stringify(price));
  const fetchImpl = async (url, init) => {
    if (String(url).startsWith('https://stripe.fake')) return w.stripe.fetch(url, init);
    if (String(url).includes('/email/sending/send')) { w.auth = new Headers(init.headers).get('Authorization'); w.mail.push(JSON.parse(init.body)); return w.mailAnswer?.() ?? Response.json({ success: true, result: { delivered: ['x'], permanent_bounces: [] } }); }
    if (w.certs && String(url).includes('/cdn-cgi/access/certs')) return Response.json({ keys: w.certs });
    throw new Error(`unexpected request ${url}`);
  };
  const jobs = [];
  const ctx = () => svc.context(w.env, { now: () => w.clock, fetchImpl, waitUntil: (p) => jobs.push(p) });
  w.ctx = ctx;
  w.api = async (method, path, body, headers = {}) => {
    const r = await handleApi(new Request(`${SITE}/api/gravel-social/${path}`, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), 'CF-Connecting-IP': w.ip || '203.0.113.9', ...headers }, body: typeof body === 'string' ? body : body && JSON.stringify(body) }), ctx());
    await Promise.all(jobs.splice(0));
    return { status: r.status, ...(await r.json()) };
  };
  w.hook = (type, object) => { const b = JSON.stringify({ type, data: { object } }); return w.api('POST', 'stripe', b, { 'Stripe-Signature': signature(b, SECRET, w.clock) }); };
  w.admin = async (path, fields, { host = 'http://localhost:8788', headers = {}, origin = host } = {}) => {
    const r = await handleAdmin(new Request(`${host}/gravel-social-admin${path}`, fields ? { method: 'POST', body: new URLSearchParams(fields), headers: { Origin: origin, ...headers } } : { headers }), ctx());
    await Promise.all(jobs.splice(0));
    const to = r.headers.get('Location');
    return { status: r.status, text: to ? decodeURIComponent(to.split('?')[1]) : await r.text(), type: r.headers.get('Content-Type') };
  };
  w.regs = () => db.raw.prepare('SELECT * FROM registrations ORDER BY created_at, rowid').all();
  w.reg = (id) => db.raw.prepare('SELECT * FROM registrations WHERE id=?').get(id);
  w.emails = (kind) => db.raw.prepare('SELECT * FROM emails WHERE kind=?').all(kind);
  w.left = async () => (await w.api('GET', 'status')).left;
  w.sign = async (n = 1, over) => { w.ip = `198.51.100.${n % 250}`; return w.api('POST', 'register', form(n, over)); };
  w.join = async (n = 1, over) => {
    const r = await w.sign(n, over);
    assert.equal(r.status, 200, r.error);
    const s = w.stripe.pay(w.reg(r.id).stripe_session_id);
    await w.hook('checkout.session.completed', s);
    return { id: r.id, session: s };
  };
  return w;
}

// ---- signing up
await t('a normal signup holds a spot, takes payment, confirms, and emails once', async () => {
  const w = await world();
  assert.equal(await w.left(), 40);
  const r = await w.sign();
  assert.equal(r.status, 200, r.error);
  assert.match(r.clientSecret, /_secret_/);
  assert.equal(r.total, 35000);
  assert.equal(await w.left(), 39);
  const s = w.stripe.pay(w.reg(r.id).stripe_session_id);
  assert.equal(s.amount_total, 35000);
  assert.equal(s.lines.length, 3);
  assert.equal((await w.api('POST', 'confirm', { id: r.id })).status, 'confirmed');   // the rider's page asks first
  await w.hook('checkout.session.completed', s);                                       // then Stripe tells us, twice
  await w.hook('checkout.session.completed', s);
  const reg = w.reg(r.id);
  assert.deepEqual([reg.status, reg.amount_cents, reg.payment_intent, reg.signature], ['confirmed', 35000, s.payment_intent, 'Pat Rider1']);
  assert.equal(w.emails('Confirmation').length, 1);
  assert.equal(w.emails('Notice to High Camp').length, 1);
  const m = w.emails('Confirmation')[0].text;
  for (const part of ['June 11 to 13, 2027', 'Between 8 and 9 AM', 'Event entry: $250.00', 'Total paid: $350.00', 'Vegetarian', 'April 30, 2027']) assert.ok(m.includes(part), part);
  assert.equal(await w.left(), 39);
});
await t('every checklist box is required, including the Sunday bag pickup', async () => {
  for (const id of ['included', 'bag', 'pickup', 'food', 'cancel']) {
    const f = form();
    f.checklist[id] = false;
    assert.deepEqual(Object.keys(check(f).errors), [`check-${id}`]);
  }
  assert.equal(CHECKLIST.length, 5);
});
await t('the event page keeps the right to change caterers, and only it names them', async () => {
  const read = (f) => readFileSync(new URL(`../../../src/pages/${f}.astro`, import.meta.url), 'utf8');
  const page = read('gravel-social-june-2027');
  assert.ok(page.includes('Cuccia\'s in Graeagle plans to cater Friday dinner, and Sierra Smokeshow in Blairsden plans to cater Saturday dinner.') && page.includes('We reserve the right to change the dishes, drinks, caterers, and sponsors.'));
  for (const name of ['Cuccia', 'Smokeshow', 'Alibi']) assert.equal(page.split(name).length, 2, name);
  assert.ok(page.includes('2026 Happy Hour Sponsor'));
  assert.ok(!/Cuccia|Smokeshow|Alibi/.test(JSON.stringify([QUESTIONS, CHECKLIST, MENU_NOTE]) + read('gravel-social-register')));
  assert.ok(read('gravel-social-register').includes('{MENU_NOTE}') && CHECKLIST.find((c) => c.id === 'food').text.includes('High Camp may change'));
});
await t('the emails give the bag pickup time and place and the short meal answer', async () => {
  const w = await world();
  await w.join();
  const m = w.emails('Confirmation')[0].text;
  assert.ok(m.includes('Sunday bag pickup: Between 1 and 4 PM on Sunday, June 13, at Truckee Brewing Company, 10001 Soaring Way, Unit A, Suite 110, Truckee, CA 96161.'));
  for (const e of w.db.raw.prepare('SELECT * FROM emails').all()) assert.ok(!/Alibi|to be announced/i.test(e.text + e.html), e.subject);
  assert.ok(CHECKLIST.find((c) => c.id === 'pickup').text.includes(BAG_PICKUP_PLACE));
  const page = readFileSync(new URL('../../../src/pages/gravel-social-june-2027.astro', import.meta.url), 'utf8');
  assert.ok(page.includes(BAG_PICKUP_PLACE), 'the event page gives the same pickup address');
  assert.ok(!/pick up your bag[^.]*Alibi|Alibi[^.]*pick up your bag/i.test(page), 'the event page has no old pickup spot');
  assert.match(m, /Saturday dinner: No Saturday dinner for me\n/);
});
await t('the confirmation email covers everything riders were sent in 2026', async () => {
  const w = await world();
  await w.join();
  const parts = ['fresh sealant', 'brake pads', 'at least 2 liters of water', 'repair tools', 'no mechanical or sweep support', 'weather forecast for Portola', 'Between 8 and 9 AM on Friday, June 11', 'shampoo, conditioner, and body wash', 'WiFi', 'size and weight reasonable', '2-person tent', 'ground pad', 'sleeping bag', 'Bug spray', 'long sleeves and pants', 'Battery pack', 'Tennis shoes', 'Towel', 'zip-top bag', 'Rain jacket', 'maps.app.goo.gl/iqii5Qf4CnJRjWCc9', 'maps.app.goo.gl/KUNq3itqeScx5emFA', 'there are bears', 'ridewithgps.com/events/', 'ride a loop from High Camp on Saturday', 'update some of them for 2027', 'We have refrigerators', 'a Forest Service closure, a fire, or smoke cancels the event, you get a full refund, including any cabin or yurt rental for the event. There are no refunds for weather.', 'Bring your helmet', 'youtu.be/PNZeXZkkMBA', 'youtu.be/qPUjjl0LQ3I', 'rolls out at 9 AM', 'start by 8:15 AM', 'no water here', 'Call 911', 'about 80% of the routes', 'last resort', '/gravel-social-june-2027/', 'Forest and Annie', '530-322-0322'];
  const m = w.emails('Confirmation')[0];
  for (const p of parts) for (const v of [m.text, m.html]) assert.ok(v.includes(p), p);
  assert.ok(!/facebook|massage|yoga/i.test(m.text) && m.text.includes('Text us at 530-322-0322. We may have a vehicle'));
  assert.ok(!/undefined|null|\[object/.test(m.text + m.html));
  assert.match((await w.admin('/settings', { open: '1', capacity: '40', label: 'Entry', amount: '350', facebook: 'https://www.facebook.com/groups/1/' })).text, /^done=/);
  await w.join(2);
  const n = w.emails('Confirmation')[1].text;
  assert.ok(n.includes('https://www.facebook.com/groups/1/') && n.includes('post your question in the Facebook group'));
});
await t('the riders\' help number comes from the HELP_PHONE setting, and the code never holds it', async () => {
  const w = await world({ env: { HELP_PHONE: ' 530-555-0142 (Pat\'s cell phone) ' } });
  await w.join();
  const m = w.emails('Confirmation')[0];
  for (const v of [m.text, m.html.replaceAll('&#39;', "'")]) {
    assert.equal(v.split('530-555-0142 (Pat\'s cell phone)').length, 3);   // the ride help row and the Questions line
    assert.ok(!v.includes('530-322-0322') && !v.includes('{help phone}'));
  }
  const key = w.db.raw.prepare('SELECT info_key FROM events').get().info_key;
  const page = await (await handleInfo(new Request(`${SITE}/gravel-social-info/${key}`), w.ctx())).text();
  assert.match(page, /<body><!--email_off-->[\s\S]*<!--\/email_off--><\/body>/);
  assert.equal(page.replaceAll('&#39;', "'").split('530-555-0142 (Pat\'s cell phone)').length, 3);
  assert.ok(!page.includes('{help phone}'));
});
await t('the waiver is for riders 21 and older, with the 2026 typos fixed', async () => {
  assert.ok(WAIVER_TEXT.includes('REPRESENT that I am at least 21 years of age') && WAIVER_TEXT.includes('Participants must be at least 21 years of age.'));
  assert.ok(!/\bminor|\b18\b|guardian|bicyle|racoons|may cannot|a Releasors/i.test(WAIVER_TEXT));
});
await t('the waiver has the eight sentences Forest added and not the two Forest removed', async () => {
  for (const s of [
    "I will wear a fastened helmet whenever I ride, and I will follow traffic laws, closures, and event rules.",
    "I understand that the rides are self-guided and unsupported, that cell service and medical help may be far away, and that I am responsible for my own navigation, water, food, and repairs.",
    "I accept the risks of riding and camping near other people, vehicles, campfires, and open water, including mistakes or careless acts by others.",
    "If I drink alcohol, I accept the added risk, and I will not ride or drive while impaired.",
    "I also release the owners of the bag drop, bag pickup, and other event locations, and the event's caterers and sponsors.",
    "I accept the risk of loss or damage to bags and bikes carried for me, and of injury if I ride in an event vehicle.",
    "I accept the risks of shared meals and facilities, including illness and allergic reactions, and I will tell High Camp about any serious allergy.",
    "I understand that High Camp may change or cancel routes and activities because of fire, smoke, weather, or closures. The cancellation policy I agreed to controls refunds.",
  ]) assert.equal(WAIVER_TEXT.split(s).length, 2, s);
  assert.ok(!/trial by jury|cannot be modified/i.test(WAIVER_TEXT));
});
await t('saved rider info shows on the private page and in the next email', async () => {
  const w = await world();
  const key = w.db.raw.prepare('SELECT info_key FROM events').get().info_key;
  assert.match(key, /^[0-9a-f]{32}$/);
  const open = async (path, method = 'GET') => { const r = await handleInfo(new Request(`${SITE}/gravel-social-info/${path}`, { method }), w.ctx()); return { status: r.status, headers: r.headers, text: await r.text() }; };
  const first = await open(key);
  assert.equal(first.status, 200);
  assert.ok(first.text.includes('fresh sealant') && first.text.includes('Parking') === false && first.text.includes('PARKING'));
  assert.ok(!first.text.includes('Last updated') && !/undefined|null|\[object|<script/.test(first.text));
  assert.match(first.headers.get('X-Robots-Tag'), /noindex/);
  assert.equal((await open(`${key}/`)).status, 200);
  for (const bad of ['', 'nope', '0'.repeat(32), `${key}/more`, key.slice(1)]) { const r = await open(bad); assert.equal(r.status, 404); assert.ok(!r.text.includes('sealant')); }
  assert.equal((await open(key, 'POST')).status, 405);
  await w.join();
  assert.ok(w.emails('Confirmation')[0].text.includes(`Open the rider info page: `) && w.emails('Confirmation')[0].html.includes(`/gravel-social-info/${key}`));

  const editor = (await w.admin('/info')).text;
  assert.ok(editor.includes('name="base" value="0"') && editor.includes('fresh sealant') && editor.includes(`/gravel-social-info/${key}`));
  assert.match((await w.admin('/info', { base: '0', text: STARTING_TEXT.replace(/\n/g, '\r\n') })).text, /^done=Nothing changed/);
  assert.match((await w.admin('/info', { base: '0', text: 'PARKING\r\n\r\nPark by the <big> barn. Map: https://example.com/a?b=1&c=2.' })).text, /^done=Rider info saved/);
  const next = await open(key);
  assert.ok(next.text.includes('Park by the &lt;big&gt; barn. <a href="https://example.com/a?b=1&amp;c=2"') && !next.text.includes('sealant'));
  assert.ok(next.text.includes('Last updated January 10, 2027.'));
  await w.join(2);
  assert.ok(w.emails('Confirmation')[1].text.includes('PARKING\n\nPark by the <big> barn. Map: https://example.com/a?b=1&c=2.\n\nYOUR ANSWERS'));

  // A second person who opened the old version cannot wipe out the new one, and keeps what they typed.
  const clash = await w.admin('/info', { base: '0', text: 'My other changes' });
  assert.ok(clash.status === 409 && clash.text.includes('Someone saved a newer version') && clash.text.includes('My other changes') && clash.text.includes('name="base" value="0"'));
  assert.equal((await w.admin('/info', { base: '1', text: '  ' })).status, 409);
  assert.equal((await w.admin('/info', { base: '1', text: 'x'.repeat(20001) })).status, 409);
  assert.match((await w.admin('/info', { base: '1', text: 'Third version' })).text, /^done=/);
  assert.ok((await w.admin('/info')).text.includes('Earlier versions'));
  assert.equal((await w.admin('/info', { base: '2', text: 'x' }, { origin: 'https://evil.test' })).status, 403);
  assert.equal(w.db.raw.prepare('SELECT COUNT(*) AS n FROM rider_info').get().n, 2);
});
await t('rider info text turns into headings, rows, bullets, links, and buttons', async () => {
  const kinds = blocks(STARTING_TEXT).map((b) => Object.keys(b)[0]);
  assert.deepEqual(kinds, ['h', 'rows', 'h', 'rows', 'h', 'list', 'h', 'p', 'list', 'h', 'p', 'p', 'button', 'list', 'h', 'rows', 'h', 'list']);
  assert.deepEqual(blocks('BRING THIS\nOne line\nsecond line\n\nNext one'), [{ h: 'BRING THIS' }, { p: ['One line', '\n', 'second line'] }, { p: ['Next one'] }]);
  assert.deepEqual(blocks('See the files: https://a.test/x'), [{ button: 'See the files', url: 'https://a.test/x' }]);
  assert.deepEqual(blocks('- Go to https://a.test/x, then ride. Map: https://b.test.'), [{ list: [['Go to ', { link: 'https://a.test/x', url: 'https://a.test/x' }, ', then ride. ', { link: 'Map', url: 'https://b.test' }, '.']] }]);
  assert.deepEqual(blocks('Start by 8:15 AM on Friday.'), [{ p: ['Start by 8:15 AM on Friday.'] }]);
  assert.deepEqual(blocks('Truckee: The lot. Map: https://a.test'), [{ rows: [['Truckee', ['The lot. ', { link: 'Map', url: 'https://a.test' }]]] }]);
  assert.deepEqual(blocks('javascript:alert(1)'), [{ p: ['javascript:alert(1)'] }]);
});
await t('the exact waiver text is kept with the signature', async () => {
  const w = await world();
  const { id } = await w.join();
  const row = w.db.raw.prepare('SELECT w.text FROM registrations r JOIN waivers w ON w.hash=r.waiver_hash WHERE r.id=?').get(id);
  assert.match(row.text, /^RELEASE OF LIABILITY/);
  assert.ok(w.reg(id).signed_at && w.reg(id).ip);
  assert.equal((await w.sign(2, { waiverHash: 'old' })).code, 'waiver');
});
await t('Stripe alone is enough when the rider closes the page', async () => {
  const w = await world();
  const { id } = await w.join();
  assert.equal(w.reg(id).status, 'confirmed');
});
await t('a lost Stripe message heals itself, and the paid rider keeps the spot', async () => {
  const w = await world({ capacity: 1 });
  const r = await w.sign();
  w.stripe.pay(w.reg(r.id).stripe_session_id);
  w.clock += 40 * 60000;
  assert.equal(await w.left(), 0);
  assert.equal(w.reg(r.id).status, 'confirmed');
  assert.equal(w.emails('Confirmation').length, 1);
});
await t('an abandoned payment puts the spot back on sale after 31 minutes', async () => {
  const w = await world({ capacity: 1 });
  const r = await w.sign();
  w.clock += 29 * 60000;
  assert.equal(await w.left(), 0);
  w.clock += 3 * 60000;
  assert.equal(await w.left(), 1);
  assert.equal(w.reg(r.id).status, 'expired');
  assert.equal((await w.sign(2)).status, 200);
});
await t('a spot stays held while Stripe is unreachable', async () => {
  const w = await world({ capacity: 1 });
  await w.sign();
  w.clock += 60 * 60000;
  w.stripe.down = true;
  assert.equal(await w.left(), 0);
  w.stripe.down = false;
  assert.equal(await w.left(), 1);
});
await t('two riders going for the last spot: one gets it', async () => {
  const w = await world({ capacity: 3 });
  await w.join(1); await w.join(2);
  const out = await Promise.all([w.sign(3), w.sign(4), w.sign(5)]);
  assert.deepEqual(out.map((x) => x.status).sort(), [200, 409, 409]);
  assert.equal(out.find((x) => x.status === 409).code, 'full');
});
await t('41 riders cannot fit in 40 spots', async () => {
  const w = await world();
  for (let i = 1; i <= 40; i += 1) await w.join(i);
  assert.equal(await w.left(), 0);
  assert.equal((await w.sign(41)).code, 'full');
  assert.equal(w.regs().filter((r) => r.status === 'confirmed').length, 40);
});
await t('a rider who goes back and pays again keeps one spot, and cannot pay twice', async () => {
  const w = await world();
  const a = await w.sign(1);
  const b = await w.sign(1, { email: 'new@example.com', replaces: a.id });
  assert.equal(w.reg(a.id).status, 'expired');
  assert.throws(() => w.stripe.pay(w.reg(a.id).stripe_session_id), /expired/);
  assert.equal(await w.left(), 39);
  w.stripe.pay(w.reg(b.id).stripe_session_id);
  assert.equal((await w.sign(1, { email: 'new@example.com' })).code, 'already');
  assert.equal(w.reg(b.id).status, 'confirmed');
});
await t('a reload gives back the hold, or finds the payment', async () => {
  const w = await world({ capacity: 1 });
  const a = await w.sign();
  assert.equal((await w.api('POST', 'start-over', { id: a.id })).status, 'expired');
  assert.equal(await w.left(), 1);
  const b = await w.sign();
  w.stripe.pay(w.reg(b.id).stripe_session_id);
  assert.equal((await w.api('POST', 'start-over', { id: b.id })).status, 'confirmed');
  assert.equal((await w.api('POST', 'start-over', { id: 'nope' })).status, 'expired');
});
await t('a Stripe failure charges nobody and frees the spot', async () => {
  const w = await world();
  w.stripe.down = true;
  const r = await w.sign();
  assert.equal(r.status, 502);
  assert.match(r.error, /not charged/);
  assert.equal(w.regs()[0].status, 'expired');
});
await t('closed, and open with no price, both refuse signups', async () => {
  for (const o of [{ open: 0 }, { price: [] }]) {
    const w = await world(o);
    assert.equal((await w.api('GET', 'status')).open, false);
    assert.equal((await w.sign()).code, 'closed');
  }
});
await t('one computer cannot hold every spot', async () => {
  const w = await world();
  const codes = [];
  for (let i = 1; i <= 6; i += 1) { w.ip = '192.0.2.1'; codes.push((await w.api('POST', 'register', form(i))).status); }
  assert.deepEqual(codes, [200, 200, 200, 200, 200, 429]);
});
await t('a slow bank payment keeps the spot until it clears or fails', async () => {
  const w = await world();
  const r = await w.sign();
  const s = w.stripe.sessions.get(w.reg(r.id).stripe_session_id);
  s.status = 'complete';
  await w.hook('checkout.session.completed', s);
  w.clock += 60 * 60000;
  assert.equal(await w.left(), 39);
  assert.equal(w.reg(r.id).status, 'held');
  await w.hook('checkout.session.async_payment_failed', s);
  assert.equal(w.reg(r.id).status, 'expired');
});
await t('messages that are not from Stripe are refused, and other products are ignored', async () => {
  const w = await world();
  const r = await w.sign();
  const s = { ...w.stripe.sessions.get(w.reg(r.id).stripe_session_id), payment_status: 'paid', status: 'complete' };
  const b = JSON.stringify({ type: 'checkout.session.completed', data: { object: s } });
  for (const h of ['', 't=1,v1=00', signature(b, 'wrong', w.clock), signature(b, SECRET, w.clock - 600000)]) assert.equal((await w.api('POST', 'stripe', b, { 'Stripe-Signature': h })).status, 400);
  assert.equal(w.reg(r.id).status, 'held');
  assert.equal((await w.hook('checkout.session.completed', { ...s, metadata: {} })).status, 200);
  assert.equal((await w.hook('checkout.session.completed', { ...s, id: 'cs_other' })).status, 200);
  assert.equal(w.reg(r.id).status, 'held');
});
await t('answers are checked', async () => {
  const bad = (over) => Object.keys(check(form(1, over)).errors || {});
  assert.deepEqual(bad({}), []);
  assert.deepEqual(bad({ email: 'nope' }), ['email']);
  assert.deepEqual(bad({ age21: false }), ['age21']);
  assert.deepEqual(bad({ emergencyPhone: '(530) 555-0100' }), ['emergencyPhone']);
  assert.deepEqual(bad({ signature: 'Someone Else' }), ['signature']);
  assert.deepEqual(bad({ signature: ' pat  RIDER1 ' }), []);
  assert.deepEqual(bad({ waiverAgree: false }), ['waiverAgree']);
  assert.deepEqual(bad({ answers: { ...form().answers, sleep: 'other' } }), ['sleepDetail']);
  assert.deepEqual(bad({ answers: { ...form().answers, friday: 'steak' } }), ['friday']);
  assert.ok(Object.keys(check(null).errors).length > 15);
  assert.equal(phone('+1 530.555.0100'), '(530) 555-0100');
  assert.equal(phone('+44 20 7946 0958'), '+44 20 7946 0958');
  assert.equal(phone('555-0100'), '');
  const w = await world();
  const r = await w.sign(1, { email: 'x' });
  assert.equal(r.status, 422);
  assert.ok(r.fields.email);
  assert.equal((await w.api('POST', 'register', form(), { Origin: 'https://evil.test' })).status, 403);
  assert.equal(w.regs().length, 0);
});

// ---- the dashboard
await t('cancel before the deadline: 90% back, spot on sale, food counts drop, rider emailed', async () => {
  const w = await world();
  const { id } = await w.join(1); await w.join(2);
  const page = await w.admin(`/rider/${id}`);
  assert.match(page.text, /name="amount" value="315.00"/);
  const r = await w.admin(`/rider/${id}/cancel`, { amount: '315.00', tell: '1' });
  assert.match(r.text, /^done=Cancelled. Refunded \$315.00/);
  assert.deepEqual([w.reg(id).status, w.reg(id).refunded_cents], ['cancelled', 31500]);
  assert.equal(w.stripe.refunds.length, 1);
  assert.equal(await w.left(), 39);
  assert.match(w.emails('Cancellation')[0].text, /\$315\.00/);
  const home = (await w.admin('/')).text;
  assert.match(home, /<b>1<\/b><span>registered riders/);
  assert.match(home, /Friday dinner<\/h3><table><tr><td>Vegetarian<\/td><td class="n">1/);
  assert.match((await w.admin(`/rider/${id}/cancel`, { amount: '10' })).text, /^problem=/);
  assert.equal(w.stripe.refunds.length, 1);
});
await t('after April 30 the suggested refund is $0, and Forest can override it', async () => {
  const w = await world();
  const { id } = await w.join(1); const b = await w.join(2);
  w.clock = Date.parse('2027-05-01T06:59:00Z');   // 11:59 PM on April 30 in California
  assert.match((await w.admin(`/rider/${id}`)).text, /value="315.00"/);
  w.clock = Date.parse('2027-05-01T07:00:00Z');
  assert.match((await w.admin(`/rider/${id}`)).text, /value="0.00"/);
  await w.admin(`/rider/${id}/cancel`, { amount: '0', tell: '1' });
  assert.equal(w.reg(id).status, 'cancelled');
  assert.equal(w.stripe.refunds.length, 0);
  assert.match(w.emails('Cancellation')[0].text, /does not include a refund/);
  assert.match((await w.admin(`/rider/${b.id}/cancel`, { amount: '100' })).text, /^done=/);
  assert.equal(w.reg(b.id).refunded_cents, 10000);
  assert.equal(w.emails('Cancellation').length, 1);   // "Email the rider" was not checked
});
await t('a double click refunds once', async () => {
  const w = await world();
  const { id } = await w.join();
  const out = await Promise.all([1, 2, 3].map(() => w.admin(`/rider/${id}/refund`, { amount: '100' })));
  assert.equal(out.filter((x) => x.text.startsWith('done=')).length, 1);
  assert.equal(w.stripe.refunds.length, 1);
});
await t('a lost answer from Stripe does not refund twice', async () => {
  const w = await world();
  const { id } = await w.join();
  w.stripe.dropNextAnswer = true;
  assert.match((await w.admin(`/rider/${id}/cancel`, { amount: '315' })).text, /^done=/);
  assert.equal(w.stripe.refunds.length, 1);
});
await t('Stripe down during a refund: nothing is guessed, and "Check with Stripe" clears it', async () => {
  const w = await world();
  const { id } = await w.join();
  w.stripe.down = true;
  assert.match((await w.admin(`/rider/${id}/cancel`, { amount: '315' })).text, /^problem=Stripe did not answer/);
  assert.equal(w.reg(id).status, 'confirmed');
  w.stripe.down = false;
  assert.match((await w.admin('/')).text, /has not been confirmed/);
  assert.match((await w.admin(`/rider/${id}/cancel`, { amount: '315' })).text, /already in progress/);
  await w.admin(`/rider/${id}/sync`, {});
  assert.match((await w.admin(`/rider/${id}/cancel`, { amount: '315' })).text, /^done=/);
  assert.equal(w.stripe.refunds.length, 1);
});
await t('a refund Stripe refuses changes nothing', async () => {
  const w = await world();
  const { id } = await w.join();
  w.stripe.refuseRefund = 'Insufficient funds';
  assert.match((await w.admin(`/rider/${id}/cancel`, { amount: '315' })).text, /Insufficient funds/);
  assert.deepEqual([w.reg(id).status, w.reg(id).pending_refund_cents], ['confirmed', 0]);
});
await t('a partial refund can keep the spot, and too much is refused', async () => {
  const w = await world();
  const { id } = await w.join();
  await w.admin(`/rider/${id}/refund`, { amount: '50', tell: '1' });
  assert.deepEqual([w.reg(id).status, w.reg(id).refunded_cents], ['confirmed', 5000]);
  assert.match((await w.admin(`/rider/${id}`)).text, /id="ca"[^>]*value="265.00"/);
  for (const amount of ['300.01', '-5', 'abc', '1e3']) assert.match((await w.admin(`/rider/${id}/refund`, { amount })).text, /^problem=/, amount);
  assert.equal(w.stripe.refunds.length, 1);
});
await t('a refund made inside Stripe asks whether to release the spot; our own refunds do not', async () => {
  const w = await world();
  const { id, session } = await w.join();
  w.stripe.refunds.push({ status: 'succeeded', amount: 20000, payment_intent: session.payment_intent });
  await w.hook('charge.refunded', { payment_intent: session.payment_intent });
  assert.equal(w.reg(id).refunded_cents, 20000);
  assert.match((await w.admin('/')).text, /Did the rider cancel/);
  await w.admin(`/rider/${id}/keep`, {});
  assert.equal(w.reg(id).needs_review, '');
  await w.admin(`/rider/${id}/cancel`, { amount: '10' });
  await w.hook('charge.refunded', { payment_intent: session.payment_intent });
  assert.deepEqual([w.reg(id).status, w.reg(id).needs_review, w.reg(id).refunded_cents], ['cancelled', '', 21000]);
});
await t('transfer: the new rider signs, pays nothing, and the count stays the same', async () => {
  const w = await world({ capacity: 1 });
  const { id, session } = await w.join();
  await w.admin(`/rider/${id}/transfer`, { name: 'Alex New', email: 'alex@example.com' });
  const token = w.db.raw.prepare('SELECT token FROM invites').get().token;
  assert.match(w.emails('Transfer link')[0].text, new RegExp(token));
  assert.equal((await w.api('GET', `invite?token=${token}`)).from, 'Pat Rider1');
  assert.equal(w.reg(id).status, 'confirmed');
  const body = form(2, { firstName: 'Alex', lastName: 'New', signature: 'Alex New', email: 'alex@example.com', invite: token });
  const r = await w.api('POST', 'register', body);
  assert.equal(r.status, 'confirmed', r.error);
  assert.deepEqual([w.reg(id).status, w.reg(id).amount_cents, w.reg(r.id).amount_cents, w.reg(r.id).payment_intent], ['transferred', 0, 35000, session.payment_intent]);
  assert.equal(await w.left(), 0);
  assert.equal(w.emails('Transfer finished').length, 1);
  assert.equal((await w.api('POST', 'register', { ...body, email: 'third@example.com' })).code, 'invite');
  assert.ok(!w.emails('Confirmation').at(-1).text.includes('Total paid'));
  await w.admin(`/rider/${r.id}/cancel`, { amount: '315' });
  assert.equal(w.stripe.refunds[0].payment_intent, session.payment_intent);
  assert.equal(await w.left(), 1);
});
await t('a transfer link stops working when the rider cancels or Forest revokes it', async () => {
  for (const [action, fields] of [['cancel', { amount: '315' }], ['revoke', {}]]) {
    const w = await world();
    const { id } = await w.join();
    await w.admin(`/rider/${id}/transfer`, { name: 'Alex New', email: 'alex@example.com' });
    const token = w.db.raw.prepare('SELECT token FROM invites').get().token;
    await w.admin(`/rider/${id}/${action}`, fields);
    assert.equal((await w.api('GET', `invite?token=${token}`)).status, 404);
    assert.equal((await w.api('POST', 'register', form(2, { invite: token }))).code, 'invite');
  }
});
await t('a rider added by hand holds a spot, even while registration is closed', async () => {
  const w = await world({ capacity: 1, open: 0 });
  assert.match((await w.admin('/add', { name: 'Kim Guest', email: 'kim@example.com', note: 'Sponsor' })).text, /^done=/);
  assert.equal(await w.left(), 0);
  assert.match((await w.admin('/add', { name: 'Lee Guest', email: 'lee@example.com' })).text, /^problem=Every spot is taken/);
  const token = w.db.raw.prepare('SELECT token FROM invites').get().token;
  const r = await w.api('POST', 'register', form(3, { firstName: 'Kim', lastName: 'Guest', signature: 'Kim Guest', email: 'kim@example.com', invite: token }));
  assert.equal(r.status, 'confirmed', r.error);
  assert.deepEqual([w.reg(r.id).note, w.reg(r.id).amount_cents, w.regs().length], ['Sponsor', 0, 1]);
  await w.admin(`/rider/${r.id}/cancel`, { amount: '0' });
  assert.equal(await w.left(), 1);
});
await t('settings: price before opening, limits, and the change shows at once', async () => {
  const w = await world({ open: 0, price: [] });
  assert.match((await w.admin('/settings', { open: '1', capacity: '40' })).text, /^problem=Set the price/);
  assert.match((await w.admin('/settings', [['open', '1'], ['capacity', '35'], ['label', 'Entry'], ['amount', '$300'], ['label', 'Tax'], ['amount', '4.50']])).text, /Registration is open/);
  const s = await w.api('GET', 'status');
  assert.deepEqual([s.open, s.left, s.total], [true, 35, 30450]);
  for (const f of [{ capacity: '-1' }, { capacity: '40', label: 'x', amount: 'free' }, { capacity: '40', facebook: 'https://evil.test/' }]) assert.match((await w.admin('/settings', f)).text, /^problem=/);
});
await t('the spreadsheet has every answer and defuses formulas', async () => {
  const w = await world();
  await w.join(1, { comments: '=HYPERLINK("http://evil.test")', answers: { ...form().answers, sleep: 'other', sleepDetail: 'Van' } });
  const r = await w.admin('/riders.csv');
  assert.match(r.type, /text\/csv/);
  assert.equal(r.text.trim().split('\r\n').length, 2);
  assert.ok(r.text.includes('"\'=HYPERLINK(""http://evil.test"")"'));
  assert.ok(r.text.includes('"Somewhere else: Van"') && r.text.includes('"350.00"'));
});
// ---- the question for the weekend's game
const RECORDING = new Uint8Array(100000).map((_, i) => i % 251);
const speech = (say) => { const heard = []; return { heard, run: async (model, input) => { heard.push({ model, ...input }); return typeof say === 'function' ? say() : { text: say }; } }; };
const sendAudio = async (w, id, { bytes = RECORDING, headers = {} } = {}) => {
  const r = await handleApi(new Request(`${SITE}/api/gravel-social/game-audio?id=${id}`, { method: 'POST', body: bytes, headers: { 'Content-Type': 'audio/webm', Origin: SITE, ...headers } }), w.ctx());
  return { status: r.status, ...(await r.json()) };
};
await t('game question: a spoken answer is saved as text with that rider, and the email links to it', async () => {
  const AI = speech(' I once rode a unicycle\r\nacross Iowa. ');
  const w = await world({ env: { AI } });
  const { id } = await w.join();
  await w.join(2);
  const m = w.emails('Confirmation')[0];
  for (const v of [m.text, m.html]) assert.ok(v.includes(`${SITE}${GAME.page}?r=${id}`));
  assert.ok((await w.admin(`/rider/${id}`)).text.includes(`${GAME.page}?r=${id}`));
  assert.deepEqual(await sendAudio(w, id), { status: 200, text: 'I once rode a unicycle\nacross Iowa.' });
  assert.deepEqual([...Buffer.from(AI.heard[0].audio, 'base64')], [...RECORDING]);
  assert.deepEqual(await w.api('GET', `game?id=${id}`), { status: 200, firstName: 'Pat', text: 'I once rode a unicycle\nacross Iowa.' });
  assert.ok((await w.admin(`/rider/${id}`)).text.includes('I once rode a unicycle<br>across Iowa.'));
  const list = (await w.admin('/game')).text;
  assert.ok(list.includes('1 of 2 registered riders have answered') && list.includes('I once rode a unicycle<br>across Iowa.') && list.includes('No answer yet'));
  assert.ok((await w.admin('/riders.csv')).text.includes('"I once rode a unicycle\nacross Iowa."'));
  assert.ok(!JSON.stringify(w.db.raw.prepare('SELECT * FROM game_answers').all()).includes(AI.heard[0].audio.slice(0, 40)));
});
await t('game question: riders can type or fix the answer, and nobody else can answer', async () => {
  const w = await world({ env: { AI: speech('x') } });
  const { id } = await w.join();
  const held = await w.sign(2);
  assert.equal((await w.api('POST', 'game', { id, text: '<b>I met a bear</b>' })).text, '<b>I met a bear</b>');
  assert.ok((await w.admin('/game')).text.includes('&lt;b&gt;I met a bear'));
  assert.equal((await w.api('POST', 'game', { id, text: '  ' })).status, 422);
  assert.equal((await w.api('POST', 'game', { id, text: 'y'.repeat(9000) })).text.length, GAME.maxText);
  for (const other of [held.id, 'nope', '']) {
    assert.equal((await w.api('GET', `game?id=${other}`)).status, 404);
    assert.equal((await w.api('POST', 'game', { id: other, text: 'hi' })).status, 404);
    assert.equal((await sendAudio(w, other)).status, 404);
  }
  assert.equal((await sendAudio(w, id, { headers: { Origin: 'https://evil.test' } })).status, 403);
  assert.equal((await sendAudio(w, id, { headers: { 'Content-Type': 'text/plain' } })).status, 415);
  assert.equal((await sendAudio(w, id, { bytes: new Uint8Array(4000001) })).status, 413);
  await w.admin(`/rider/${id}/cancel`, { amount: '0' });
  assert.equal((await w.api('GET', `game?id=${id}`)).status, 404);
  assert.ok((await w.admin('/game')).text.includes('0 of 0'));
});
await t('game question: silence, a failure, and too many recordings keep the earlier answer', async () => {
  let say = () => ({ text: 'First answer' });
  const w = await world({ env: { AI: speech(() => say()) } });
  const { id } = await w.join();
  await sendAudio(w, id);
  say = () => ({ text: ' ' });
  assert.deepEqual([(await sendAudio(w, id)).code, (await w.api('GET', `game?id=${id}`)).text], ['silent', 'First answer']);
  say = () => { throw new Error('model down'); };
  assert.equal((await sendAudio(w, id)).status, 502);
  say = () => ({ text: 'Later answer' });
  let last; for (let i = 0; i < 18; i += 1) last = await sendAudio(w, id);
  assert.equal(last.status, 429);
  assert.equal((await w.api('GET', `game?id=${id}`)).text, 'Later answer');
  const off = await world();
  const rider = await off.join();
  assert.match((await sendAudio(off, rider.id)).error, /type your answer/);
  assert.equal((await off.api('POST', 'game', { id: rider.id, text: 'Typed' })).text, 'Typed');
});
await t('what riders type cannot run as code in the dashboard or an email', async () => {
  const w = await world();
  const x = '<img src=x onerror=alert(1)>';
  const { id } = await w.join(1, { comments: x, emergencyName: x, firstName: x, signature: `${x} Rider1` });
  for (const p of ['/', `/rider/${id}`, `/rider/${id}/waiver`, `/?q=${encodeURIComponent('"><script>')}`]) { const r = await w.admin(p); assert.equal(r.status, 200); assert.ok(!r.text.includes('<img src=x') && !r.text.includes('"><script>'), p); }
  assert.ok(!w.emails('Confirmation')[0].html.includes('<img src=x'));
});
await t('email: sends when set up, reports failures, and sends again', async () => {
  const w = await world({ env: { EMAIL_TOKEN: 'x', CLOUDFLARE_ACCOUNT_ID: 'acct' } });
  w.mailAnswer = () => Response.json({ success: false, errors: [{ message: 'Domain not verified' }] }, { status: 403 });
  const { id } = await w.join();
  assert.equal(w.reg(id).status, 'confirmed');
  assert.match((await w.admin('/')).text, /did not go out/);
  w.mailAnswer = null;
  const m = w.emails('Confirmation')[0];
  assert.equal(m.error, 'Domain not verified');
  assert.match((await w.admin(`/rider/${id}/resend`, { email: m.id })).text, /^done=Email sent/);
  assert.match((await w.admin(`/rider/${id}/resend`, { email: m.id })).text, /^problem=/);
  assert.equal(w.mail.at(-1).to, 'pat1@example.com');
  assert.equal(w.mail.at(-1).reply_to, 'contact@beckwourthpeakhighcamp.com');
});
await t('email: a stray space around the token is ignored, and one inside it is explained', async () => {
  const w = await world({ env: { EMAIL_TOKEN: ' abc_123\n', CLOUDFLARE_ACCOUNT_ID: 'acct' } });
  await w.join();
  assert.equal(w.auth, 'Bearer abc_123');
  assert.equal(w.emails('Confirmation')[0].status, 'sent');
  const bad = await world({ env: { EMAIL_TOKEN: 'abc\n123', CLOUDFLARE_ACCOUNT_ID: 'acct' } });
  const { id } = await bad.join();
  assert.equal(bad.reg(id).status, 'confirmed');
  assert.equal(bad.mail.length, 0);
  assert.match(bad.emails('Confirmation')[0].error, /Paste the token again/);
});

// ---- who can open the dashboard
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const token = (claims, key = privateKey) => {
  const p = [{ alg: 'RS256', kid: 'k1' }, claims].map((x) => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.');
  return `${p}.${createSign('RSA-SHA256').update(p).sign(key, 'base64url')}`;
};
await t('the dashboard is closed to everyone without a valid sign-in', async () => {
  const w = await world({ env: { ACCESS_TEAM_DOMAIN: 'highcamp.cloudflareaccess.com', ACCESS_AUD: 'aud1' } });
  w.certs = [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }];
  const good = { aud: ['aud1'], iss: 'https://highcamp.cloudflareaccess.com', email: 'annie@example.com', exp: w.clock / 1000 + 600 };
  const as = (jwt) => w.admin('/', null, { host: SITE, headers: jwt ? { 'Cf-Access-Jwt-Assertion': jwt } : {} });
  const ok = await as(token(good));
  assert.equal(ok.status, 200);
  assert.match(ok.text, /annie@example.com/);
  const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  for (const [why, jwt] of [['none', ''], ['junk', 'a.b.c'], ['wrong key', token(good, stranger)], ['wrong app', token({ ...good, aud: ['other'] })], ['expired', token({ ...good, exp: w.clock / 1000 - 1 })], ['wrong team', token({ ...good, iss: 'https://x.cloudflareaccess.com' })]]) {
    const r = await as(jwt);
    assert.equal(r.status, 403, why);
    assert.ok(!r.text.includes('registered riders'));
  }
  // The local testing shortcut must never work on a real website address.
  assert.equal(w.env.DEV_ADMIN_EMAIL, 'forest@example.com');
  const off = await world({ env: { ACCESS_TEAM_DOMAIN: '', ACCESS_AUD: '' } });
  assert.equal((await off.admin('/', null, { host: SITE })).status, 403);
});
await t('Cloudflare is told not to hide email addresses on the dashboard', async () => {
  const w = await world();
  const { id } = await w.join();
  for (const p of ['/', `/rider/${id}`, `/rider/${id}/waiver`, '/game', '/settings']) assert.match((await w.admin(p)).text, /<body><!--email_off-->[\s\S]*<!--\/email_off--><\/body>/, p);
});
await t('another website cannot press the dashboard\'s buttons', async () => {
  const w = await world();
  const { id } = await w.join();
  assert.equal((await w.admin(`/rider/${id}/cancel`, { amount: '315' }, { origin: 'https://evil.test' })).status, 403);
  assert.equal(w.reg(id).status, 'confirmed');
});

console.log(process.exitCode ? 'Some tests failed.' : `All ${passed} tests passed.`);
