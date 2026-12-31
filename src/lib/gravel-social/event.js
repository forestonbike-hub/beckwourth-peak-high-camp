// Every fact and question for the June 2027 Gravel Social. The registration page, the server, the
// emails, and the dashboard all read this file, so a wording change happens in one place.
// Price, spot limit, and open or closed live in the database, and the dashboard changes them.
export const EVENT = {
  slug: 'gravel-social-june-2027',
  name: 'High Camp Gravel Social',
  dates: 'June 11 to 13, 2027',
  page: '/gravel-social-june-2027/',
  registerPage: '/gravel-social-register/',
  phone: '530-322-0322',
  email: 'contact@beckwourthpeakhighcamp.com',
};

export const BAG_DROP = 'between 8 and 9 AM on Friday, June 11, at the Lift Co-Working parking lot in Truckee';
// The event page (gravel-social-june-2027.astro) also gives this address, in the Sunday plan and the packing answer.
export const BAG_PICKUP_PLACE = 'Truckee Brewing Company, 10001 Soaring Way, Unit A, Suite 110, Truckee, CA 96161';
export const BAG_PICKUP = `between 1 and 4 PM on Sunday, June 13, at ${BAG_PICKUP_PLACE}`;

const MEAT = 'meat';
const VEG = 'vegetarian';
const NONE = 'none';
const OWN_PLANS = 'I\'ll share my plans with the organizer';   // the form adds this after the short label

// One entry per question. `count` marks the questions the dashboard totals. The form shows an option's
// `more` text after its label. The dashboard and the emails show only the label.
export const QUESTIONS = [
  {
    id: 'start', count: true, short: 'Start and finish',
    label: 'Where do you plan to start and end the ride?',
    options: [
      { value: 'truckee', label: 'Truckee', note: 'Longer rides on the first and last day' },
      { value: 'stampede', label: 'Stampede Reservoir', note: 'Shorter rides on the first and last day' },
    ],
  },
  {
    id: 'saturday', count: true, short: 'Saturday ride',
    label: 'On Saturday, how high do you plan to climb up the Sierra Buttes?',
    hint: 'We may change the Saturday route. The distance and effort will be similar.',
    options: [
      { value: 'gold-lake', label: 'Gold Lake', note: 'About 50 miles and 4,500 feet of climbing' },
      { value: 'mills-peak', label: 'Mills Peak Lookout', note: 'About 57 miles and 5,500 feet of climbing' },
    ],
  },
  {
    id: 'sleep', count: true, short: 'Sleeping',
    label: 'Where do you plan to sleep?',
    options: [
      { value: 'tent-solo', label: 'In a tent, by myself' },
      { value: 'tent-shared', label: 'In a tent, shared with others' },
      { value: 'cabin-yurt', label: 'In a cabin or the yurt', note: 'Booked and paid for separately. Text 530-322-0322.' },
      { value: 'other', label: 'Somewhere else', detail: 'Where?' },
    ],
  },
  {
    id: 'breakfast', count: true, meal: true, short: 'Breakfast (Saturday and Sunday)',
    label: 'Breakfast, Saturday and Sunday',
    hint: 'Your choice covers both mornings.',
    options: [
      { value: MEAT, label: 'Meat', note: 'Bagel or burrito with egg, ham, cheese, and bacon' },
      { value: VEG, label: 'Vegetarian', note: 'Oatmeal with dried fruit' },
      { value: NONE, label: 'No breakfast for me', more: OWN_PLANS },
    ],
  },
  {
    id: 'friday', count: true, meal: true, short: 'Friday dinner',
    label: 'Friday dinner',
    hint: 'Served with Caesar and spinach salads, garlic bread, and dessert.',
    options: [
      { value: MEAT, label: 'Meat', note: 'Pasta with pesto and grilled chicken, and meat ravioli' },
      { value: VEG, label: 'Vegetarian', note: 'Mushroom-filled sacchetti with Alfredo sauce' },
      { value: NONE, label: 'No Friday dinner for me', more: OWN_PLANS },
    ],
  },
  {
    id: 'saturdayDinner', count: true, meal: true, short: 'Saturday dinner',
    label: 'Saturday dinner',
    hint: 'Served with potato salad, seasonal salad, cornbread, and banana cake.',
    options: [
      { value: MEAT, label: 'Meat and fish', note: 'Grilled tri-tip and cedar plank salmon' },
      { value: VEG, label: 'Vegetarian', note: 'Smoked portobello mushrooms' },
      { value: NONE, label: 'No Saturday dinner for me', more: OWN_PLANS },
    ],
  },
];

// Both dinner caterers confirmed their 2027 dates in December 2026. The menu and the happy hour sponsor are still open. The event page
// (gravel-social-june-2027.astro) gives the same menu and a longer version of this note.
export const MENU_NOTE = 'This is our planned menu. We reserve the right to change the dishes, drinks, and caterers.';
export const OTHER_FOOD = 'We also plan to serve ride snacks on Saturday and Sunday (PB&J sandwiches, chips, and fruit), water, bubbly water, soda, coffee, tea, beer, and NA beer.';

export const DIET_NOTE = 'Do you have a food allergy or a special diet? Tell us in the box below. You can also bring your own food and keep it in our refrigerators.';

export const CANCEL_POLICY = 'If I cancel by April 30, 2027, I get 90% of my payment back. After April 30, 2027, I get no refund, but I can transfer my entry to another rider, who must register and sign the waiver. If a county order, a Forest Service closure, a fire, or smoke cancels the event, I get a full refund, including any cabin or yurt rental for the event. There are no refunds for weather.';
// The same policy, written to the rider, for the event page and the confirmation email.
export const CANCEL_POLICY_YOU = 'If you cancel by April 30, 2027, you get 90% of your payment back. After April 30, 2027, you get no refund, but you can transfer your entry to another rider, who must register and sign the waiver. If a county order, a Forest Service closure, a fire, or smoke cancels the event, you get a full refund, including any cabin or yurt rental for the event. There are no refunds for weather.';
export const CANCEL_POLICY_EMAIL = `${CANCEL_POLICY_YOU} To cancel or transfer, reply to this email.`;

// DRAFT: Forest approves these five lines, the agreement line, and the waiver before registration opens.
export const CHECKLIST = [
  { id: 'included', text: 'My entry includes two nights of tent camping (June 11 and 12), two dinners, two breakfasts, ride snacks, and a shuttle for one bag to and from High Camp. It does not include any support while I am riding.' },
  { id: 'bag', text: `I must drop my bag with the shuttle ${BAG_DROP}.` },
  { id: 'pickup', text: `I must pick up my bag from the shuttle ${BAG_PICKUP}.` },
  { id: 'food', text: 'The meals, snacks, and drinks listed on this page are the only food provided. High Camp may change the dishes, drinks, and caterers.' },
  { id: 'cancel', text: CANCEL_POLICY },
];

// The question riders answer out loud after they register. High Camp turns the answers into a game for the weekend.
// Forest wrote the intro, question, and hint and approved the notice on December 31, 2026. Any change needs Forest's yes.
export const GAME = {
  page: '/gravel-social-question/',
  title: 'One quick question',
  intro: 'During the weekend, we like to help riders get to know each other, so we\'d like you to answer one quick question that we\'ll use in a game we\'ll play. Just talk, like in an interview. It doesn\'t have to be perfect or well-crafted. Please share whatever you want.',
  question: 'Please share a cycling experience or unusual fact about you.',
  hint: 'Do you have any strange, crazy, or favorite ride stories? Have you ridden in any interesting places? Chased by an ostrich? Bike toured and slept under a freeway overpass? We\'d love to hear it. Please share!',
  notice: 'We\'ll record your answer and turn it into text. Your words and your name will be part of a game with the other riders. By tapping Start recording, you agree to this.',
  maxSeconds: 120,
  maxText: 4000,
};

export const question = (id) => QUESTIONS.find((q) => q.id === id);
export const answerLabel = (id, value) => question(id)?.options.find((o) => o.value === value)?.label || value || '';
export const money = (cents) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
