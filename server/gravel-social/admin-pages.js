// The dashboard's screens. Plain HTML from the server, with no scripts.
import { EVENT, GAME, QUESTIONS, answerLabel, money } from '../../src/lib/gravel-social/event.js';
import { esc, answersOf, answerText } from './email.js';

const BASE = '/gravel-social-admin';
const nameOf = (r) => `${r.first_name} ${r.last_name}`.trim();
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' }) : '');
const STATUS = {
  confirmed: ['Registered', 'ok'], held: ['At payment', 'wait'], invited: ['Link sent', 'wait'],
  cancelled: ['Cancelled', 'off'], transferred: ['Transferred', 'off'], expired: ['Did not pay', 'off'],
};
const badge = (s) => `<span class="badge ${STATUS[s][1]}">${STATUS[s][0]}</span>`;

const CSS = `
@font-face{font-family:Oswald;font-weight:600;font-display:swap;src:url(/fonts/oswald-latin-600-normal.woff2) format('woff2')}
@font-face{font-family:Lato;font-weight:400;font-display:swap;src:url(/fonts/lato-latin-400-normal.woff2) format('woff2')}
@font-face{font-family:Lato;font-weight:700;font-display:swap;src:url(/fonts/lato-latin-700-normal.woff2) format('woff2')}
*{box-sizing:border-box}
body{margin:0;background:#FAFAF7;color:#3E3E3E;font:16px/1.5 Lato,system-ui,sans-serif}
a{color:#0b62b6}
header{background:#1C1C1C;color:#fff}
header div{max-width:1200px;margin:auto;padding:12px 20px;display:flex;flex-wrap:wrap;gap:6px 24px;align-items:center}
header b{font:600 18px/1.2 Oswald,sans-serif;text-transform:uppercase;letter-spacing:.04em}
header a{color:#fff;padding:6px 0;text-decoration:none;border-bottom:2px solid transparent}
header a:hover,header a.on{border-color:#D4A574}
header small{margin-left:auto;color:#c9c9c9;overflow-wrap:anywhere}
main{max-width:1200px;margin:auto;padding:24px 20px 80px}
h1,h2,h3{font-family:Oswald,sans-serif;font-weight:600;text-transform:uppercase;letter-spacing:.03em;line-height:1.2;margin:0 0 12px}
h1{font-size:30px}h2{font-size:20px}h3{font-size:16px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:0 0 24px}
.tile,.card{background:#fff;border:1px solid #e4e2dc;padding:18px}
.tile b{display:block;font:600 32px/1.15 Oswald,sans-serif;color:#1C1C1C}
.tile span{display:block;color:#5f5f5f;font-size:14px}
.card{margin:0 0 20px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:20px;margin:0 0 20px}
.grid>.card{margin:0}
.split{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:20px;align-items:start}
@media(max-width:820px){.split{grid-template-columns:minmax(0,1fr)}}
table{border-collapse:collapse;width:100%}
th,td{text-align:left;padding:9px 12px 9px 0;border-bottom:1px solid #eceae4;vertical-align:top}
th{font-size:13px;color:#5f5f5f;font-weight:700}
td.n{text-align:right;font-weight:700;padding-right:0;font-variant-numeric:tabular-nums}
.scroll{overflow-x:auto}
.scroll table{min-width:900px}
.scroll td{font-size:15px}
.badge{display:inline-block;padding:2px 9px;font-size:13px;font-weight:700;white-space:nowrap}
.ok{background:#dff1e3;color:#175c2a}.wait{background:#fbeed9;color:#754a10}.off{background:#e9e8e4;color:#4d4d4d}
.flash{padding:12px 16px;margin:0 0 20px;font-weight:700}
.flash.done{background:#dff1e3;color:#175c2a}.flash.problem,.alert{background:#fde6e2;color:#8a1f11}
.alert{padding:14px 16px;margin:0 0 12px}.alert a{color:inherit;font-weight:700}
.tabs{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}
.tabs a{padding:7px 13px;border:1px solid #cfccc4;background:#fff;text-decoration:none;color:#3E3E3E}
.tabs a.on{background:#1C1C1C;border-color:#1C1C1C;color:#fff}
label{display:block;font-weight:700;margin:12px 0 4px}
label.check{font-weight:400;display:flex;gap:9px;align-items:flex-start}label.check input{width:18px;height:18px;margin-top:3px;flex:none}
input[type=text],input[type=email],input[type=number],input[type=search],input[type=url],textarea{width:100%;font:inherit;padding:10px 11px;border:1px solid #8c8a84;background:#fff;color:#1C1C1C}
input:focus-visible,textarea:focus-visible,button:focus-visible,a:focus-visible,summary:focus-visible{outline:3px solid #0E75D8;outline-offset:2px}
button,.button{display:inline-block;font:700 16px/1.2 Lato,sans-serif;background:#0b62b6;color:#fff;border:0;padding:12px 18px;margin:14px 8px 0 0;cursor:pointer;text-decoration:none}
button:hover,.button:hover{background:#084d90}
button.stop{background:#a32715}button.stop:hover{background:#7e1c0e}
button.plain,.button.plain{background:#fff;color:#1C1C1C;border:1px solid #8c8a84}
details{border-top:1px solid #eceae4;padding:12px 0}details:first-of-type{border-top:0}
summary{cursor:pointer;font-weight:700}
.muted{color:#5f5f5f;font-size:14px}
.link{overflow-wrap:anywhere;background:#FAFAF7;border:1px dashed #a9a69e;padding:10px;margin:8px 0;font-size:14px;user-select:all}
.row{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:10px;margin-bottom:8px}
pre{white-space:pre-wrap;font:15px/1.6 Lato,sans-serif;margin:0}
@media print{header,.noprint{display:none}body{background:#fff}.card{border:0;padding:0}}
`;

// The email_off marks stop Cloudflare from hiding email addresses on this page. The script that shows them again is blocked here.
function page(title, body, { who, flash, on } = {}) {
  const nav = (href, label, key) => `<a href="${BASE}${href}"${on === key ? ' class="on" aria-current="page"' : ''}>${label}</a>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} | Gravel Social</title><link rel="icon" href="/images/logos/favicon.png"><style>${CSS}</style></head><body><!--email_off-->
<header><div><b>Gravel Social 2027</b>${who ? `<nav style="display:flex;gap:20px">${nav('/', 'Riders', 'riders')}${nav('/game', 'Game answers', 'game')}${nav('/info', 'Rider info', 'info')}${nav('/settings', 'Settings', 'settings')}</nav><small>${esc(who)}</small>` : ''}</div></header>
<main>${flash?.done ? `<p class="flash done" role="status">${esc(flash.done)}</p>` : ''}${flash?.problem ? `<p class="flash problem" role="alert">${esc(flash.problem)}</p>` : ''}${body}</main><!--/email_off--></body></html>`;
}

export const refused = () => page('Sign in', '<div class="card"><h1>Sign in needed</h1><p>This page is for High Camp only. Open it again and sign in with an approved email address.</p></div>');
export const message = (text, who) => page('Gravel Social', `<div class="card"><p>${esc(text)}</p><p><a href="${BASE}/">Back to riders</a></p></div>`, { who });

// Totals for one question, highest first.
function tally(regs, q) {
  const n = new Map();
  for (const r of regs) { const v = answersOf(r)[q.id]; if (v) n.set(v, (n.get(v) || 0) + 1); }
  return [...n].sort((a, b) => b[1] - a[1]);
}

const TABS = [['confirmed', 'Registered', ['confirmed']], ['waiting', 'Not finished yet', ['held', 'invited']], ['gone', 'Cancelled or transferred', ['cancelled', 'transferred']], ['expired', 'Did not pay', ['expired']]];

export function overview({ who, flash, event, regs, failed, show, q }) {
  const by = (s) => regs.filter((r) => r.status === s);
  const inn = by('confirmed');
  const [held, invited] = [by('held').length, by('invited').length];
  const taken = inn.length + held + invited;
  const collected = regs.reduce((s, r) => s + r.amount_cents, 0);
  const refunded = regs.reduce((s, r) => s + r.refunded_cents, 0);
  const alerts = [
    ...regs.filter((r) => r.needs_review).map((r) => `<div class="alert"><a href="${BASE}/rider/${r.id}">${esc(nameOf(r))}</a>: ${esc(r.needs_review)}</div>`),
    ...regs.filter((r) => r.pending_refund_cents).map((r) => `<div class="alert"><a href="${BASE}/rider/${r.id}">${esc(nameOf(r))}</a>: a ${money(r.pending_refund_cents)} refund has not been confirmed. Open the rider and click "Check with Stripe".</div>`),
    ...(taken > event.capacity ? [`<div class="alert">${taken} spots are taken, and the limit is ${event.capacity}.</div>`] : []),
    ...failed.map((m) => `<div class="alert">The "${esc(m.kind)}" email to ${esc(m.recipient)} did not go out.${m.registration_id ? ` <a href="${BASE}/rider/${m.registration_id}">Open the rider</a> to send it again.` : ''}</div>`),
  ].join('');
  const tab = TABS.find((t) => t[0] === show) || TABS[0];
  const needle = q.toLowerCase();
  const list = regs.filter((r) => (needle ? [nameOf(r), r.email, r.phone, r.comments, r.note].join(' ').toLowerCase().includes(needle) : tab[2].includes(r.status)));
  const waiting = [held && `${held} at the payment step`, invited && `${invited} with a link to finish`].filter(Boolean).join(', ');
  return page('Riders', `
<h1>${esc(EVENT.dates)}</h1>
<div class="tiles">
<div class="tile"><b>${inn.length}</b><span>registered riders</span></div>
<div class="tile"><b>${Math.max(0, event.capacity - taken)} of ${event.capacity}</b><span>spots left${waiting ? `<br>${waiting}` : ''}</span></div>
<div class="tile"><b>${money(collected)}</b><span>collected, before Stripe's fees</span></div>
<div class="tile"><b>${money(refunded)}</b><span>refunded</span></div>
</div>
${event.open ? '' : `<div class="alert" style="background:#fbeed9;color:#754a10">Registration is closed. Open it in <a href="${BASE}/settings">Settings</a>.</div>`}
${alerts}
<h2>Food and plans <span class="muted" style="text-transform:none;letter-spacing:0;font-family:Lato">registered riders only</span></h2>
<div class="grid">${[...QUESTIONS].sort((a, b) => Boolean(b.meal) - Boolean(a.meal)).map((x) => `<div class="card"><h3>${esc(x.short)}</h3>${inn.length ? `<table>${tally(inn, x).map(([v, n]) => `<tr><td>${esc(answerLabel(x.id, v))}</td><td class="n">${n}</td></tr>`).join('')}</table>` : '<p class="muted">No riders yet.</p>'}</div>`).join('')}</div>
<div class="card"><h2>Riders</h2>
<form method="get" action="${BASE}/" role="search" style="display:flex;gap:8px;margin:0 0 14px"><input type="search" name="q" value="${esc(q)}" placeholder="Search name, email, phone, or notes" aria-label="Search riders"><button style="margin:0">Search</button></form>
<div class="tabs">${TABS.map(([k, l, s]) => `<a href="${BASE}/?show=${k}"${!needle && k === tab[0] ? ' class="on"' : ''}>${l} (${regs.filter((r) => s.includes(r.status)).length})</a>`).join('')}</div>
${list.length ? `<div class="scroll"><table><tr><th>Rider</th><th>Status</th><th>Start</th><th>Saturday</th><th>Sleeping</th><th>Breakfast</th><th>Friday dinner</th><th>Saturday dinner</th><th>Paid</th><th>Date</th></tr>${list.map((r) => {
    const a = answersOf(r);
    return `<tr><td><a href="${BASE}/rider/${r.id}">${esc(nameOf(r) || r.email)}</a>${r.comments ? `<br><span class="muted">"${esc(r.comments.slice(0, 90))}${r.comments.length > 90 ? '...' : ''}"</span>` : ''}</td><td>${badge(r.status)}</td>${['start', 'saturday', 'sleep', 'breakfast', 'friday', 'saturdayDinner'].map((k) => `<td>${a[k] === 'none' ? 'None' : esc(answerLabel(k, a[k]))}</td>`).join('')}<td>${money(r.amount_cents)}${r.refunded_cents ? `<br><span class="muted">${money(r.refunded_cents)} refunded</span>` : ''}</td><td>${day(r.confirmed_at || r.created_at)}</td></tr>`;
  }).join('')}</table></div>` : `<p>${needle ? 'Nobody matches that search.' : 'Nobody here yet.'}</p>`}
<a class="button plain" href="${BASE}/riders.csv">Download spreadsheet</a></div>
<div class="card" style="max-width:560px"><h2>Add a rider by hand</h2><p>This saves a spot and emails the rider a private link to answer the questions and sign the waiver. They pay nothing on the website.</p>
<form method="post" action="${BASE}/add"><label for="an">Name</label><input id="an" type="text" name="name" required maxlength="120"><label for="ae">Email</label><input id="ae" type="email" name="email" required><label for="at">Your private note (optional)</label><input id="at" type="text" name="note" maxlength="500"><button>Save the spot and send the link</button></form></div>`, { who, flash, on: 'riders' });
}

export function rider({ who, flash, event, reg, invite, inviteUrl, suggested, deadlinePassed, gameText, gameUrl, emails, history, next }) {
  const post = (action, inner) => `<form method="post" action="${BASE}/rider/${reg.id}/${action}">${inner}</form>`;
  const left = reg.amount_cents - reg.refunded_cents;
  const facts = [
    ['Email', `<a href="mailto:${esc(reg.email)}">${esc(reg.email)}</a>`], ['Phone', esc(reg.phone)],
    ['Emergency contact', esc([reg.emergency_name, reg.emergency_phone].filter(Boolean).join(', '))],
    ...QUESTIONS.map((q) => [q.short, esc(answerText(reg, q.id))]),
    ['Comments', esc(reg.comments).replace(/\n/g, '<br>')],
  ].filter(([, v]) => v && !v.includes('mailto:"'));
  const tell = '<label class="check"><input type="checkbox" name="tell" value="1" checked> Email the rider</label>';
  const why = !reg.amount_cents ? 'This rider paid nothing here.' : deadlinePassed ? `The policy gives no refund after the deadline. You can enter another amount, up to ${money(left)}.` : `The policy gives back ${event.refund_percent}% through April 30, 2027. You can change the amount, up to ${money(left)}.`;
  const actions = {
    confirmed: `
${reg.needs_review ? `<div class="alert">${esc(reg.needs_review)}${post('keep', '<button class="plain">No, keep the spot</button>')}</div>` : ''}
${reg.pending_refund_cents ? `<div class="alert">A ${money(reg.pending_refund_cents)} refund has not been confirmed.${post('sync', '<button class="plain">Check with Stripe</button>')}</div>` : ''}
<details${reg.needs_review ? ' open' : ''}><summary>Cancel and refund</summary><p>${why}</p>${post('cancel', `<label for="ca">Refund amount</label><input id="ca" type="text" inputmode="decimal" name="amount" value="${(suggested / 100).toFixed(2)}"${reg.amount_cents ? '' : ' readonly'}>${tell}<button class="stop">Cancel ${esc(reg.first_name)}'s registration</button>`)}</details>
${left > 0 && reg.payment_intent ? `<details><summary>Refund and keep the spot</summary>${post('refund', `<label for="ra">Refund amount, up to ${money(left)}</label><input id="ra" type="text" inputmode="decimal" name="amount" required>${tell}<button>Refund this amount</button>`)}</details>` : ''}
<details${invite ? ' open' : ''}><summary>Transfer to another rider</summary>${invite ? `<p>${esc(invite.name)} (${esc(invite.email)}) has not finished yet. ${esc(reg.first_name)} keeps the spot until then. You can also text this link:</p><div class="link">${esc(inviteUrl)}</div>${post('revoke', '<button class="plain">Cancel this link</button>')}` : `<p>The new rider gets a private link to answer the questions and sign the waiver. They pay nothing. ${esc(reg.first_name)} keeps the spot until they finish.</p>${post('transfer', '<label for="tn">New rider\'s name</label><input id="tn" type="text" name="name" required maxlength="120"><label for="te">New rider\'s email</label><input id="te" type="email" name="email" required><button>Send the transfer link</button>')}`}</details>`,
    invited: `<p>This spot is saved. ${esc(reg.first_name)} needs to answer the questions and sign the waiver. You can also text this link:</p><div class="link">${esc(inviteUrl || '')}</div>${post('cancel', '<button class="stop">Cancel this spot</button>')}`,
    held: `<p>This rider is at the payment step. The spot goes back on sale if they do not pay by ${when(reg.hold_expires_at)}.</p>`,
    expired: '<p>This rider reached the payment step and did not pay. They do not have a spot.</p>',
    cancelled: `<p>Cancelled ${when(reg.cancelled_at)}.</p>${reg.payment_intent ? post('sync', '<button class="plain">Check refunds with Stripe</button>') : ''}`,
    transferred: `<p>This spot now belongs to ${next ? `<a href="${BASE}/rider/${next.id}">${esc(nameOf(next))}</a>` : 'another rider'}.</p>`,
  }[reg.status];
  const mailState = { sent: 'Sent', failed: 'Did not go out', test: 'Not sent (email is off)', queued: 'Sending' };
  return page(nameOf(reg), `
<p><a href="${BASE}/">Back to riders</a></p>
<h1>${esc(nameOf(reg) || reg.email)}</h1><p>${badge(reg.status)}</p>
<div class="split"><div>
<div class="card"><h2>Answers</h2><table>${facts.map(([k, v]) => `<tr><th style="width:38%">${k}</th><td style="overflow-wrap:anywhere">${v}</td></tr>`).join('')}</table></div>
${gameText || reg.status === 'confirmed' ? `<div class="card"><h2>Game answer</h2><p class="muted">${esc(GAME.question)}</p>${gameText ? `<p>${esc(gameText).replace(/\n/g, '<br>')}</p>` : `<p>No answer yet. You can text ${esc(reg.first_name)} this private link:</p><div class="link">${esc(gameUrl)}</div>`}</div>` : ''}
<div class="card"><h2>Waiver</h2>${reg.signed_at ? `<p>Signed "${esc(reg.signature)}" on ${when(reg.signed_at)} (Pacific)${reg.ip ? ` from ${esc(reg.ip)}` : ''}.</p><a class="button plain" href="${BASE}/rider/${reg.id}/waiver">See the signed waiver</a>` : '<p>Not signed yet.</p>'}</div>
<div class="card"><h2>Emails</h2>${emails.length ? emails.map((m) => `<details><summary>${esc(m.kind)} <span class="muted">${mailState[m.status]}${m.status === 'sent' ? ` ${when(m.sent_at)}` : ''}</span></summary>${m.error ? `<p class="alert">${esc(m.error)}</p>` : ''}<p class="muted">To ${esc(m.recipient)}<br>Subject: ${esc(m.subject)}</p><pre>${esc(m.text)}</pre>${m.status === 'sent' ? '' : post('resend', `<input type="hidden" name="email" value="${m.id}"><button class="plain">Send it</button>`)}</details>`).join('') : '<p class="muted">None yet.</p>'}</div>
</div><div>
<div class="card"><h2>Registration</h2>${actions}</div>
<div class="card"><h2>Payment</h2><table><tr><th>Paid</th><td class="n">${money(reg.amount_cents)}</td></tr><tr><th>Refunded</th><td class="n">${money(reg.refunded_cents)}</td></tr></table>${reg.payment_intent ? `<p class="muted">Stripe payment ${esc(reg.payment_intent)}</p>` : ''}</div>
<div class="card"><h2>Your private note</h2>${post('note', `<textarea name="note" rows="3" maxlength="2000" aria-label="Private note">${esc(reg.note)}</textarea><button class="plain">Save note</button>`)}</div>
<div class="card"><h2>History</h2><table>${history.map((h) => `<tr><td>${esc(h.what)}<br><span class="muted">${when(h.at)}, ${esc(h.who)}</span></td></tr>`).join('') || '<tr><td class="muted">Nothing yet.</td></tr>'}</table></div>
</div></div>`, { who, flash, on: 'riders' });
}

// What riders said, in one place, for whoever makes the weekend's game.
export function game({ who, flash, regs }) {
  const inn = regs.filter((r) => r.status === 'confirmed');
  const link = (r) => `<a href="${BASE}/rider/${r.id}">${esc(nameOf(r))}</a>`;
  const [yes, no] = [inn.filter((r) => r.game_text), inn.filter((r) => !r.game_text)];
  return page('Game answers', `<h1>Game answers</h1><div class="card"><p>We ask every rider this question after they register: <b>${esc(GAME.question)}</b></p><p>${yes.length} of ${inn.length} registered riders have answered.</p>
${yes.length ? `<table><tr><th style="width:25%">Rider</th><th>Answer</th></tr>${yes.map((r) => `<tr><td>${link(r)}</td><td style="overflow-wrap:anywhere">${esc(r.game_text).replace(/\n/g, '<br>')}</td></tr>`).join('')}</table>` : ''}
<a class="button plain" href="${BASE}/riders.csv">Download spreadsheet</a></div>
${no.length ? `<div class="card"><h2>No answer yet</h2><p>Open a rider to get their private link to the question.</p><p>${no.map(link).join(', ')}</p></div>` : ''}`, { who, flash, on: 'game' });
}

export function settings({ who, flash, event, counts, site }) {
  const lines = JSON.parse(event.lines || '[]');
  const total = lines.reduce((s, l) => s + l.cents, 0);
  const rows = [...lines, ...Array(Math.max(1, 5 - lines.length)).fill({ label: '', cents: 0 })];
  return page('Settings', `<h1>Settings</h1><div class="card" style="max-width:680px"><form method="post" action="${BASE}/settings">
<h2>Registration</h2>
<label class="check"><input type="radio" name="open" value="1"${event.open ? ' checked' : ''}> Open. Riders can sign up and pay.</label>
<label class="check"><input type="radio" name="open" value="0"${event.open ? '' : ' checked'}> Closed. The event page shows no Register button.</label>
<label for="cap">Spot limit</label><input id="cap" type="number" name="capacity" min="0" max="500" value="${event.capacity}" style="max-width:140px" required>
<p class="muted">${counts.taken} taken now.</p>
<h2 style="margin-top:26px">Price</h2><p>Each line shows on the payment form and the receipt. The rider pays the total${total ? `, now ${money(total)}` : ''}. A new price applies to riders who start after you save it.</p>
<div class="row"><b>Name</b><b>Amount</b></div>
${rows.map((l, i) => `<div class="row"><input type="text" name="label" value="${esc(l.label)}" maxlength="80" aria-label="Line ${i + 1} name"><input type="text" inputmode="decimal" name="amount" value="${l.cents ? (l.cents / 100).toFixed(2) : ''}" aria-label="Line ${i + 1} amount"></div>`).join('')}
<label for="fb">Facebook group link (optional, goes in the confirmation email and on the rider info page)</label><input id="fb" type="url" name="facebook" value="${esc(event.facebook_url)}">
<button>Save settings</button></form></div>
<p class="muted">Registration page: <a href="${esc(site)}${EVENT.registerPage}">${esc(site)}${EVENT.registerPage}</a></p>`, { who, flash, on: 'settings' });
}

export function info({ who, flash, info: now, versions, url, draft }) {
  return page('Rider info', `<h1>Rider info</h1><div class="split"><div class="card"><form method="post" action="${BASE}/info">
<input type="hidden" name="base" value="${draft ? draft.base : now.id}">
<label for="ri" style="margin-top:0">What riders need to know</label>
<textarea id="ri" name="text" rows="32" maxlength="20000" required>\n${esc(draft ? draft.text : now.text)}</textarea>
<button>Save rider info</button></form></div>
<div><div class="card"><h2>Where this shows</h2><p>Saving updates the rider info page right away. New confirmation emails include the same text. Emails that already went out do not change, but they link to the page.</p>
${url ? `<p class="link">${esc(url)}</p><a class="button" style="margin-top:0" href="${esc(url)}" target="_blank" rel="noopener">See the page</a><p class="muted" style="margin:14px 0 0">Riders do not sign in. Anyone who has this link can read the page.</p>` : '<p>The page has no link yet.</p>'}
<p class="muted">${now.created_at ? `Last saved ${when(now.created_at)} by ${esc(now.who)}.` : 'Nobody has saved a change yet. This is the starting text.'}</p></div>
<div class="card"><h2>How to format it</h2><table>
<tr><th>Heading</th><td>PARKING</td></tr><tr><th>Bullet</th><td>- Rain jacket</td></tr><tr><th>Labeled row</th><td>Truckee: The parking lot</td></tr>
<tr><th>Link</th><td style="overflow-wrap:anywhere">Map: https://example.com</td></tr><tr><th>Button</th><td>A link like the one above, alone on its line</td></tr><tr><th>Help number</th><td>{help phone}</td></tr></table>
<p class="muted">Type a heading in capital letters. Leave a blank line between paragraphs.</p></div>
${versions.length ? `<div class="card"><h2>Earlier versions</h2>${versions.map((v) => `<details><summary>${when(v.created_at)}, ${esc(v.who)}</summary><pre style="margin-top:10px;overflow-wrap:anywhere">${esc(v.text)}</pre></details>`).join('')}</div>` : ''}</div></div>`, { who, flash, on: 'info' });
}

export function waiver({ reg, waiver: w }) {
  return page(`Waiver, ${nameOf(reg)}`, `<div class="card"><p class="noprint"><a href="${BASE}/rider/${reg.id}">Back to ${esc(nameOf(reg))}</a></p><pre>${esc(w.text)}</pre>
<table style="margin-top:24px"><tr><th>Signed by</th><td>${esc(reg.signature)}</td></tr><tr><th>Date</th><td>${when(reg.signed_at)} (Pacific)</td></tr><tr><th>Email</th><td>${esc(reg.email)}</td></tr><tr><th>Phone</th><td>${esc(reg.phone)}</td></tr><tr><th>Internet address</th><td>${esc(reg.ip)}</td></tr><tr><th>Browser</th><td>${esc(reg.user_agent)}</td></tr><tr><th>Waiver version</th><td style="overflow-wrap:anywhere">${esc(w.hash)}</td></tr></table></div>`);
}

export function csv(regs) {
  // A leading apostrophe stops a spreadsheet from running a typed answer as a formula.
  const cell = (v) => { const s = String(v ?? ''); return `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
  const dollars = (n) => (n / 100).toFixed(2);
  const head = ['Status', 'First name', 'Last name', 'Email', 'Phone', 'Emergency contact', 'Emergency phone', ...QUESTIONS.map((q) => q.short), 'Comments', 'Game answer', 'Private note', 'Paid', 'Refunded', 'Waiver signature', 'Signed (Pacific)', 'Registered (Pacific)', 'Source', 'Stripe payment'];
  const rows = regs.filter((r) => r.status !== 'expired' && r.status !== 'held').map((r) => [STATUS[r.status][0], r.first_name, r.last_name, r.email, r.phone, r.emergency_name, r.emergency_phone, ...QUESTIONS.map((q) => answerText(r, q.id)), r.comments, r.game_text, r.note, dollars(r.amount_cents), dollars(r.refunded_cents), r.signature, when(r.signed_at), when(r.confirmed_at), r.source, r.payment_intent]);
  return `\ufeff${[head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
