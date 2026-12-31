-- Gravel Social registration (Cloudflare D1). Times are ISO 8601 in UTC. Money is in cents.

CREATE TABLE IF NOT EXISTS events (
  slug TEXT PRIMARY KEY,
  capacity INTEGER NOT NULL CHECK (capacity >= 0),
  open INTEGER NOT NULL DEFAULT 0,
  lines TEXT NOT NULL DEFAULT '[]',          -- the receipt lines: [{"label":"Event entry","cents":10000}]
  refund_percent INTEGER NOT NULL,
  refund_until TEXT NOT NULL,                -- the first moment the refund no longer applies
  facebook_url TEXT NOT NULL DEFAULT '',
  info_key TEXT NOT NULL DEFAULT ''          -- the private part of the rider info page's address
);

-- Every saved version of the rider info. The newest one shows on the page and in the confirmation email.
CREATE TABLE IF NOT EXISTS rider_info (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_slug TEXT NOT NULL REFERENCES events(slug),
  text TEXT NOT NULL,
  who TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- held: at the payment step. invited: a spot saved for a rider added by hand. confirmed: in.
-- These three statuses use a spot. expired, cancelled, and transferred do not.
CREATE TABLE IF NOT EXISTS registrations (
  id TEXT PRIMARY KEY,
  event_slug TEXT NOT NULL REFERENCES events(slug),
  status TEXT NOT NULL CHECK (status IN ('held','invited','confirmed','expired','cancelled','transferred')),
  source TEXT NOT NULL DEFAULT 'web',        -- web, manual, or transfer
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  emergency_name TEXT NOT NULL DEFAULT '',
  emergency_phone TEXT NOT NULL DEFAULT '',
  answers TEXT NOT NULL DEFAULT '{}',
  comments TEXT NOT NULL DEFAULT '',
  waiver_hash TEXT REFERENCES waivers(hash),
  signature TEXT NOT NULL DEFAULT '',
  signed_at TEXT,
  ip TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  hold_expires_at TEXT,
  stripe_session_id TEXT UNIQUE,
  payment_intent TEXT,
  amount_cents INTEGER NOT NULL DEFAULT 0,
  refunded_cents INTEGER NOT NULL DEFAULT 0,
  pending_refund_cents INTEGER NOT NULL DEFAULT 0,
  needs_review TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  transferred_to TEXT,
  created_at TEXT NOT NULL,
  confirmed_at TEXT,
  cancelled_at TEXT
);
CREATE INDEX IF NOT EXISTS reg_event_status ON registrations (event_slug, status);
CREATE INDEX IF NOT EXISTS reg_payment ON registrations (payment_intent);

-- The exact text each rider signed, stored once per version.
CREATE TABLE IF NOT EXISTS waivers (
  hash TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- What each rider said to the game question, as text. The recording is never stored.
CREATE TABLE IF NOT EXISTS game_answers (
  registration_id TEXT PRIMARY KEY REFERENCES registrations(id),
  text TEXT NOT NULL DEFAULT '',
  recordings INTEGER NOT NULL DEFAULT 0,     -- how many times this rider sent a recording
  updated_at TEXT NOT NULL
);

-- A private link that lets one person register without paying.
CREATE TABLE IF NOT EXISTS invites (
  token TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('transfer','manual')),
  registration_id TEXT NOT NULL REFERENCES registrations(id),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL,
  used_at TEXT,
  revoked_at TEXT
);

-- Every email, sent or not. dedupe stops a second copy.
CREATE TABLE IF NOT EXISTS emails (
  id TEXT PRIMARY KEY,
  dedupe TEXT NOT NULL UNIQUE,
  registration_id TEXT,
  kind TEXT NOT NULL,
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL,
  text TEXT NOT NULL,
  html TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',     -- queued, sent, failed, or test (email sending is off)
  error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  sent_at TEXT
);

CREATE TABLE IF NOT EXISTS history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  who TEXT NOT NULL,
  registration_id TEXT,
  what TEXT NOT NULL
);

-- Closed, with no price. The dashboard sets the price before it lets registration open.
-- The 90% refund applies through April 30, 2027, Pacific time.
INSERT OR IGNORE INTO events (slug, capacity, open, lines, refund_percent, refund_until, info_key)
VALUES ('gravel-social-june-2027', 40, 0, '[]', 90, '2027-05-01T07:00:00.000Z', lower(hex(randomblob(16))));
