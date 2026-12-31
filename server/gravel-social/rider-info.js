// What a registered rider needs for the weekend. One text feeds the confirmation email and the private
// rider info page (info-page.js). High Camp edits it in the dashboard, and the newest saved version is
// used. The text below is only the starting point.
// This repo is public, so the riders' help number is never written here. It is the HELP_PHONE setting in
// Cloudflare. {help phone} in the text becomes that setting, or High Camp's main number when it is not set.
import { EVENT, BAG_DROP, BAG_PICKUP } from '../../src/lib/gravel-social/event.js';

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const LIFT = 'Map: https://maps.app.goo.gl/iqii5Qf4CnJRjWCc9';

// Checked on December 22, 2026 against the June 2026 "Important Info" email and its Google Doc. Forest
// confirmed the start times and routes for 2027 that day, and asked to leave massage out.
export const STARTING_TEXT = `BAG SHUTTLE AND START TIMES

Friday bag drop: ${cap(BAG_DROP)}. Drop your bag here even if you start riding at Stampede Reservoir. ${LIFT}
Friday start from Truckee: The group rolls out at 9 AM from the Lift Co-Working parking lot. You can start as soon as you drop your bag. If you are riding the longest route, about 77 miles, we suggest that you start by 8:15 AM.
Friday start from Stampede Reservoir: Start whenever you like after you drop your bag in Truckee.
Sunday bag pickup: ${cap(BAG_PICKUP)}. Map: https://www.google.com/maps/search/?api=1&query=Truckee+Brewing+Company+10001+Soaring+Way+Truckee+CA+96161

PARKING

Truckee: The Lift Co-Working parking lot. ${LIFT}
Stampede Reservoir: Off the side of the road, at the intersection of Dog Valley and Stampede Reservoir. There is no water here. Do not leave food in your car, because there are bears. Keep valuables out of sight. Map: https://maps.app.goo.gl/KUNq3itqeScx5emFA

GET READY TO RIDE

- Check your bike and gear. Your tires should be in good shape with fresh sealant, and your brake pads should have plenty of pad left.
- Bring your helmet. Every rider must wear one while riding.
- Set up your bike to carry at least 2 liters of water, snacks, repair tools, and extra layers.
- Pack water and snacks for Friday's ride. You can fill your bottles at Lift Co-Working.
- Check the weather forecast for Portola before you pack.

WHAT TO PACK IN YOUR SHUTTLE BAG

Bring one bag, and please keep the size and weight reasonable.

- Tent (if you are by yourself, please bring one no larger than a 2-person tent), ground pad, and sleeping bag. If you booked a cabin or the yurt, bedding is included.
- Clothes for two nights, with long sleeves and pants for cool evenings and bugs
- Rain jacket
- Tennis shoes for walking the property and playing disc golf
- Towel for showering
- Bug spray
- Battery pack to charge your phone
- Small bag or large zip-top bag for food and anything else with a strong smell. We store these in our shed, away from bears.

ROUTES

The plan is the same as in 2026. Ride from Truckee to High Camp on Friday, ride a loop from High Camp on Saturday, and ride back to Truckee on Sunday. The links below show our 2026 routes. We'll update some of them for 2027, and the distances will be similar. We'll add the 2027 route files to the rider info page before the event.

Navigate with the Ride with GPS app on your phone or with a GPS device. There is no mechanical or sweep support on the rides.

See the 2026 routes: https://ridewithgps.com/events/435768-gravel-social-june-2026

- Preview all three days in our 2026 routes video. Watch: https://youtu.be/PNZeXZkkMBA
- Preview the 77-mile Friday route from 2026. Watch: https://youtu.be/qPUjjl0LQ3I

IF YOU NEED HELP ON A RIDE

Medical emergency: Call 911. Cell service covers about 80% of the routes.
Mechanical problem you cannot fix: Text us at {help phone}. We may have a vehicle that can pick you up. It may take an hour to reach you, so please treat this as a last resort.

AT HIGH CAMP

- The bathrooms have hand soap, shampoo, conditioner, and body wash.
- High Camp has WiFi and great cell phone coverage.
- We have refrigerators. If you plan to bring food for a special diet, tell us before the event so we can plan for it.`;

export const helpPhone = (env) => String(env?.HELP_PHONE || '').trim() || EVENT.phone;
export const withPhone = (text, env) => String(text).replaceAll('{help phone}', helpPhone(env));

export const tidy = (v) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();

const LINK = /https?:\/\/[^\s<>"]+/;
const NAMED = /(^|[.!?]\s+)([^\s.!?:][^.!?:\n]{0,59}): (https?:\/\/[^\s<>"]+)/;   // "Map: https://..."

// Splits a line into plain text and links. "Map: https://..." becomes a link that says Map.
export function parts(line) {
  const out = [];
  let rest = line;
  for (;;) {
    const bare = rest.match(LINK);
    if (!bare) break;
    const named = rest.match(NAMED);
    const use = named && named.index + named[0].length >= bare.index + bare[0].length && named.index <= bare.index ? named : null;
    const raw = use ? use[3] : bare[0];
    const url = raw.replace(/[.,;:!?)\]]+$/, '');
    const start = use ? use.index + use[1].length : bare.index;
    const end = (use ? use.index + use[0].length : bare.index + raw.length) - (raw.length - url.length);
    if (start) out.push(rest.slice(0, start));
    out.push({ link: use ? use[2] : url, url });
    rest = rest.slice(end);
  }
  if (rest) out.push(rest);
  return out;
}

// Turns the saved text into the blocks an email or page is drawn from:
//   A LINE IN CAPITALS is a heading. "- " starts a bullet. "Label: words" is a labeled row.
//   "Words: https://..." alone on a line is a button. Everything else is a paragraph.
export function blocks(text) {
  const out = [];
  const add = (kind, item) => { const last = out.at(-1); if (last?.[kind]) last[kind].push(item); else out.push({ [kind]: [item] }); };
  let open = false;   // a paragraph is still going
  for (const line of tidy(text).split('\n').map((l) => l.trim())) {
    if (!line) { open = false; continue; }
    const bullet = line.match(/^[-*\u2022]\s+(.+)$/);
    const p = parts(line);
    const label = line.match(/^([^.!?:]{1,60}): +(\S.*)$/);
    if (bullet) add('list', parts(bullet[1]));
    else if (p.length === 1 && p[0].url) out.push(p[0].link === p[0].url ? { p } : { button: p[0].link, url: p[0].url });
    else if (/[A-Z]{2}/.test(line) && line === line.toUpperCase() && line.length <= 80) out.push({ h: line });
    else if (label) add('rows', [label[1], parts(label[2])]);
    else if (open) out.at(-1).p.push('\n', ...p);
    else { out.push({ p }); open = true; continue; }
    if (!out.at(-1).p) open = false;
  }
  return out;
}
