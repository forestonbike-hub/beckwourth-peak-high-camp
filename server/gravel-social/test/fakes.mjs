// Stand-ins for Cloudflare's database and for Stripe, so the tests need no account and no network.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHmac, randomBytes } from 'node:crypto';

export function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const prepare = (sql, args = []) => ({
    bind: (...a) => { if (a.includes(undefined)) throw new Error('D1 refuses undefined'); return prepare(sql, a); },
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => runSync(sql, args),
    sql, args,
  });
  const runSync = (sql, args) => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } });
  return {
    prepare,
    batch: async (list) => {
      db.exec('BEGIN');
      try { const out = list.map((s) => runSync(s.sql, s.args)); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    raw: db,
  };
}

const unflatten = (params) => {
  const out = {};
  for (const [k, v] of params) {
    const keys = k.replace(/\]/g, '').split('[');
    let o = out;
    keys.forEach((key, i) => { if (i === keys.length - 1) o[key] = v; else o = (o[key] ??= {}); });
  }
  return out;
};

// Behaves like the parts of Stripe we use: 30-minute checkouts, repeat-safe keys, refund limits.
export function fakeStripe({ now = Date.now } = {}) {
  const sessions = new Map();
  const refunds = [];
  const keys = new Map();
  const s = { sessions, refunds, calls: [], down: false, dropNextAnswer: false, refuseRefund: '' };
  const id = (p) => `${p}_test_${randomBytes(9).toString('hex')}`;
  const fresh = (x) => { if (x.status === 'open' && now() / 1000 >= x.expires_at) x.status = 'expired'; return x; };
  const fail = (status, message, code) => ({ status, body: { error: { message, code } } });

  function route(method, path, p) {
    if (method === 'POST' && path === 'checkout/sessions') {
      if (Number(p.expires_at) < now() / 1000 + 1800) return fail(400, 'expires_at must be at least 30 minutes away');
      const lines = Object.values(p.line_items);
      const x = { id: id('cs'), object: 'checkout.session', status: 'open', payment_status: 'unpaid', expires_at: Number(p.expires_at), metadata: p.metadata, customer_email: p.customer_email, amount_total: lines.reduce((t, l) => t + Number(l.price_data.unit_amount) * Number(l.quantity), 0), payment_intent: null, ui_mode: p.ui_mode, lines };
      x.client_secret = `${x.id}_secret_x`;
      sessions.set(x.id, x);
      return { status: 200, body: x };
    }
    const m = path.match(/^checkout\/sessions\/([^/]+)(\/expire)?$/);
    if (m) {
      const x = sessions.get(m[1]);
      if (!x) return fail(404, 'No such checkout.session');
      fresh(x);
      if (!m[2]) return { status: 200, body: x };
      if (x.status !== 'open') return fail(400, `This session is ${x.status}`);
      x.status = 'expired';
      return { status: 200, body: x };
    }
    if (method === 'POST' && path === 'refunds') {
      if (s.refuseRefund) return fail(400, s.refuseRefund, 'balance_insufficient');
      const x = [...sessions.values()].find((y) => y.payment_intent === p.payment_intent);
      const done = refunds.filter((r) => r.payment_intent === p.payment_intent && r.status !== 'failed').reduce((t, r) => t + r.amount, 0);
      if (!x || done + Number(p.amount) > x.amount_total) return fail(400, 'Refund amount is greater than the charge');
      const r = { id: id('re'), object: 'refund', status: 'succeeded', amount: Number(p.amount), payment_intent: p.payment_intent, metadata: p.metadata || {} };
      refunds.push(r);
      return { status: 200, body: r };
    }
    if (method === 'GET' && path === 'refunds') return { status: 200, body: { data: refunds.filter((r) => r.payment_intent === p.payment_intent) } };
    return fail(404, `Unknown path ${method} ${path}`);
  }

  s.request = (method, path, params, key) => {
    s.calls.push(`${method} ${path}`);
    if (key && keys.has(key)) return keys.get(key);
    const out = route(method, path, unflatten(params));
    if (key) keys.set(key, out);
    return out;
  };
  s.fetch = async (url, init = {}) => {
    if (s.down) throw new Error('network');
    const u = new URL(url);
    const params = init.method === 'GET' ? u.searchParams : new URLSearchParams(String(init.body || ''));
    const out = s.request(init.method, u.pathname.replace('/v1/', ''), params, init.headers['Idempotency-Key']);
    if (s.dropNextAnswer) { s.dropNextAnswer = false; throw new Error('network'); }
    return new Response(JSON.stringify(out.body), { status: out.status });
  };
  s.pay = (sessionId) => {
    const x = fresh(sessions.get(sessionId));
    if (x.status !== 'open') throw new Error(`cannot pay: ${x.status}`);
    Object.assign(x, { status: 'complete', payment_status: 'paid', payment_intent: id('pi') });
    return x;
  };
  return s;
}

export function signature(body, secret, nowMs) {
  const t = Math.floor(nowMs / 1000);
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
}
