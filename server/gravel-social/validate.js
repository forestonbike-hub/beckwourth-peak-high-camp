// Checks a submitted registration. Returns { fields } or { errors: { fieldId: message } }.
import { QUESTIONS, CHECKLIST } from '../../src/lib/gravel-social/event.js';

const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
export const cleanLong = (v, max) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '');
const plain = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();

export const validEmail = (e) => /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@.,;<>"]{2,}$/.test(e) && e.length <= 254;

// US numbers get one format. Other numbers keep what the rider typed.
export function phone(v) {
  const raw = clean(v, 40);
  const digits = raw.replace(/\D/g, '');
  const ten = digits.length === 11 && digits[0] === '1' ? digits.slice(1) : digits;
  if (ten.length === 10 && !(raw.startsWith('+') && digits[0] !== '1')) return `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`;
  return digits.length >= 8 && digits.length <= 15 ? raw : '';
}

export function check(input) {
  const i = input && typeof input === 'object' ? input : {};
  const errors = {};
  const f = {
    first_name: clean(i.firstName, 80), last_name: clean(i.lastName, 80),
    email: clean(i.email, 254).toLowerCase(), phone: phone(i.phone),
    emergency_name: clean(i.emergencyName, 120), emergency_phone: phone(i.emergencyPhone),
    comments: cleanLong(i.comments, 2000), signature: clean(i.signature, 170), answers: {},
  };
  if (!f.first_name) errors.firstName = 'Enter your first name.';
  if (!f.last_name) errors.lastName = 'Enter your last name.';
  if (!validEmail(f.email)) errors.email = 'Enter an email address, such as name@example.com.';
  if (!f.phone) errors.phone = 'Enter a phone number with area code.';
  if (!f.emergency_name) errors.emergencyName = 'Enter the name of your emergency contact.';
  if (!f.emergency_phone) errors.emergencyPhone = 'Enter your emergency contact\'s phone number with area code.';
  else if (f.emergency_phone === f.phone) errors.emergencyPhone = 'Enter a different phone number from your own.';
  if (i.age21 !== true) errors.age21 = 'You must be at least 21 to take part.';

  for (const q of QUESTIONS) {
    const o = q.options.find((x) => x.value === i.answers?.[q.id]);
    if (!o) { errors[q.id] = 'Choose one.'; continue; }
    f.answers[q.id] = o.value;
    if (o.detail) {
      const detail = clean(i.answers[`${q.id}Detail`], 200);
      if (detail) f.answers[`${q.id}Detail`] = detail; else errors[`${q.id}Detail`] = 'Tell us where.';
    }
  }
  for (const c of CHECKLIST) if (i.checklist?.[c.id] !== true) errors[`check-${c.id}`] = 'Check this box to continue.';

  if (i.waiverAgree !== true) errors.waiverAgree = 'Check this box to agree to the waiver.';
  const full = `${f.first_name} ${f.last_name}`;
  if (!f.signature) errors.signature = 'Type your full name to sign.';
  else if (f.first_name && f.last_name && plain(f.signature) !== plain(full)) errors.signature = `Type your name the way you entered it: ${full}`;
  return Object.keys(errors).length ? { errors } : { fields: f };
}
