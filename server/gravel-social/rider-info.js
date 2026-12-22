// What a registered rider needs for the weekend. The confirmation email sends all of it.
// Checked on December 22, 2026 against the June 2026 "Important Info" email and its Google Doc.
// This repo is public: the ride help phone number lives in the dashboard settings, not here.
import { EVENT, BAG_DROP, BAG_PICKUP } from '../../src/lib/gravel-social/event.js';

const LIFT_MAP = 'https://maps.app.goo.gl/iqii5Qf4CnJRjWCc9';
const STAMPEDE_MAP = 'https://maps.app.goo.gl/KUNq3itqeScx5emFA';
const PICKUP_MAP = 'https://www.google.com/maps/search/?api=1&query=Truckee+Brewing+Company+10001+Soaring+Way+Truckee+CA+96161';
const ROUTES = 'https://ridewithgps.com/events/435768-gravel-social-june-2026';
const ROUTES_VIDEO = 'https://youtu.be/PNZeXZkkMBA';
const LONG_ROUTE_VIDEO = 'https://youtu.be/qPUjjl0LQ3I';

const cap = (s) => s[0].toUpperCase() + s.slice(1);

export const riderInfo = (event) => [
  { h: 'Bag shuttle and start times' },
  { rows: [
    ['Friday bag drop', { t: `${cap(BAG_DROP)}. Drop your bag here even if you start riding at Stampede Reservoir.`, link: 'Map', url: LIFT_MAP }],
    ['Friday start from Truckee', 'The group rolls out at 9 AM from the Lift Co-Working parking lot. You can start as soon as you drop your bag. If you are riding the 77-mile route, we suggest that you start by 8:15 AM.'],
    ['Friday start from Stampede Reservoir', 'Start whenever you like after you drop your bag in Truckee.'],
    ['Sunday bag pickup', { t: `${cap(BAG_PICKUP)}.`, link: 'Map', url: PICKUP_MAP }],
  ] },
  { h: 'Parking' },
  { rows: [
    ['Truckee', { t: 'The Lift Co-Working parking lot.', link: 'Map', url: LIFT_MAP }],
    ['Stampede Reservoir', { t: 'Off the side of the road, at the intersection of Dog Valley and Stampede Reservoir. There is no water here. Do not leave food in your car, because there are bears. Keep valuables out of sight.', link: 'Map', url: STAMPEDE_MAP }],
  ] },
  { h: 'Get ready to ride' },
  { list: [
    'Check your bike and gear. Your tires should be in good shape with fresh sealant, and your brake pads should have plenty of pad left.',
    'Set up your bike to carry at least 2 liters of water, snacks, repair tools, and extra layers.',
    'Pack water and snacks for Friday\'s ride. You can fill your bottles at Lift Co-Working.',
    'Check the weather forecast for Portola before you pack.',
  ] },
  { h: 'What to pack in your shuttle bag' },
  'Bring one bag, and please keep the size and weight reasonable.',
  { list: [
    'Tent (a 2-person tent if you are by yourself, please), ground pad, and sleeping bag. If you booked a cabin or the yurt, bedding is included.',
    'Clothes for two nights, with long sleeves and pants for cool evenings and bugs',
    'Rain jacket',
    'Tennis shoes for walking the property and playing disc golf',
    'Towel for showering',
    'Bug spray',
    'Battery pack to charge your phone',
    'Small bag or large zip-top bag for food and anything else with a strong smell. We store these in our shed, away from bears.',
  ] },
  { h: 'Routes' },
  'Navigate with the Ride with GPS app on your phone or with a GPS device. There is no mechanical or sweep support on the rides.',
  { button: 'Open the route files', url: ROUTES },
  { list: [
    { t: 'Preview all three days in our 2026 routes video.', link: 'Watch', url: ROUTES_VIDEO },
    { t: 'Preview the 77-mile route for Friday.', link: 'Watch', url: LONG_ROUTE_VIDEO },
  ] },
  { h: 'If you need help on a ride' },
  { rows: [
    ['Medical emergency', 'Call 911. Cell service covers about 80% of the routes.'],
    ['Mechanical problem you cannot fix', `${event.ride_phone ? `Call us at ${event.ride_phone}` : `Text us at ${EVENT.phone}`}. We may have a vehicle that can pick you up. It may take an hour to reach you, so please treat this as a last resort.`],
  ] },
  { h: 'At High Camp' },
  { list: [
    'The bathrooms have hand soap, shampoo, conditioner, and body wash.',
    'High Camp has WiFi and great cell phone coverage.',
    `Sports massage is available to book separately, and slots are limited. Text us at ${EVENT.phone} to schedule.`,
  ] },
];
