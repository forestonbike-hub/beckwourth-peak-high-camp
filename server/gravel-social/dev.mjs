// Runs the whole signup on this computer: node server/gravel-social/dev.mjs, then http://localhost:8788
// With Stripe sandbox keys in .dev.vars it uses Stripe's sandbox. Without them it uses a stand-in.
// Emails are never sent from here. The dashboard shows what each email would say.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { fakeStripe, signature } from './test/fakes.mjs';

const site = new URL('../../', import.meta.url).pathname.replaceAll('%20', ' ');
const state = `${site}.wrangler/gravel-social`;
const DB_ID = 'gravel-social-local';
const wrangler = ['-y', 'wrangler@4.176.0'];
const run = (args) => { const r = spawnSync('npx', [...wrangler, ...args], { cwd: site, encoding: 'utf8' }); if (r.status) { console.error(r.stdout, r.stderr); process.exit(1); } };

const vars = existsSync(`${site}.dev.vars`) ? readFileSync(`${site}.dev.vars`, 'utf8') : '';
if (/[sr]k_live_/.test(vars)) { console.error('.dev.vars holds a LIVE Stripe key. Use sandbox keys only.'); process.exit(1); }
const real = /^STRIPE_KEY=\s*[sr]k_test_/m.test(vars);

mkdirSync(state, { recursive: true });
writeFileSync(`${state}/wrangler.json`, JSON.stringify({ name: 'gravel-social-local', compatibility_date: '2026-09-01', d1_databases: [{ binding: 'DB', database_name: DB_ID, database_id: DB_ID }] }));
const sql = (args) => run(['d1', 'execute', DB_ID, '--local', '--persist-to', state, '--config', `${state}/wrangler.json`, ...args]);
sql(['--file', `${site}server/gravel-social/schema.sql`]);
// A test price only: the 2026 entry price. The live database starts closed, with no price.
sql(['--command', `UPDATE events SET open=1, lines='[{"label":"TEST PRICE: 2026 entry","cents":33500}]' WHERE lines='[]'`]);

const bind = ['--binding', 'DEV_ADMIN_EMAIL=local-test@example.com'];
if (!real) {
  const secret = 'whsec_local';
  const stripe = fakeStripe();
  createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', async () => {
      const u = new URL(req.url, 'http://x');
      const pay = u.pathname.match(/^\/pay\/(.+)$/);   // the stand-in for a rider paying: POST /pay/<checkout>
      if (pay) {
        const event = JSON.stringify({ type: 'checkout.session.completed', data: { object: stripe.pay(pay[1]) } });
        const r = await fetch('http://localhost:8788/api/gravel-social/stripe', { method: 'POST', body: event, headers: { 'Stripe-Signature': signature(event, secret, Date.now()) } });
        res.writeHead(r.status).end(await r.text());
        return;
      }
      const out = stripe.request(req.method, u.pathname.replace('/v1/', ''), req.method === 'GET' ? u.searchParams : new URLSearchParams(body), req.headers['idempotency-key']);
      res.writeHead(out.status, { 'Content-Type': 'application/json' }).end(JSON.stringify(out.body));
    });
  }).listen(8790, '127.0.0.1');
  bind.push('--binding', 'STRIPE_API_BASE=http://127.0.0.1:8790', '--binding', 'STRIPE_KEY=rk_test_local', '--binding', 'STRIPE_PUBLISHABLE_KEY=pk_test_local', '--binding', `STRIPE_WEBHOOK_SECRET=${secret}`);
}
console.log(real ? 'Using the Stripe sandbox.' : 'Using a stand-in for Stripe. No card form will appear.');
const child = spawn('npx', [...wrangler, 'pages', 'dev', 'dist', '--port', '8788', '--d1', `DB=${DB_ID}`, '--persist-to', state, '--compatibility-date', '2026-09-01', ...bind], { cwd: site, stdio: 'inherit' });
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { child.kill(s); process.exit(0); });
child.on('exit', (code) => process.exit(code ?? 0));
