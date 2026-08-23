-- =========================================================
-- Ticket Booking System - PostgreSQL Schema
-- =========================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------- USERS ----------
CREATE TYPE user_role AS ENUM ('customer', 'organiser', 'admin');

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(120) NOT NULL,
  email VARCHAR(160) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role user_role NOT NULL DEFAULT 'customer',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- VENUES ----------
CREATE TABLE venues (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(160) NOT NULL,
  address TEXT,
  city VARCHAR(100),
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- SEATS (physical seat layout belonging to a venue) ----------
CREATE TABLE seats (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  venue_id UUID NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  row_label VARCHAR(10) NOT NULL,
  seat_number INT NOT NULL,
  category VARCHAR(30) NOT NULL DEFAULT 'standard', -- 'premium' | 'standard'
  UNIQUE (venue_id, row_label, seat_number)
);

-- ---------- EVENTS ----------
CREATE TABLE events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organiser_id UUID NOT NULL REFERENCES users(id),
  venue_id UUID NOT NULL REFERENCES venues(id),
  title VARCHAR(200) NOT NULL,
  description TEXT,
  event_date TIMESTAMPTZ NOT NULL,
  price_premium NUMERIC(10,2) NOT NULL DEFAULT 0,
  price_standard NUMERIC(10,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- EVENT_SEATS (per-event seat state -- this is what the seat map reads) ----------
CREATE TYPE seat_status AS ENUM ('AVAILABLE', 'HELD', 'BOOKED');

CREATE TABLE event_seats (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  seat_id UUID NOT NULL REFERENCES seats(id) ON DELETE CASCADE,
  status seat_status NOT NULL DEFAULT 'AVAILABLE',
  held_by UUID REFERENCES users(id),
  hold_expires_at TIMESTAMPTZ,
  version INT NOT NULL DEFAULT 0,          -- optimistic-lock guard, belt & braces
  UNIQUE (event_id, seat_id)
);

CREATE INDEX idx_event_seats_status ON event_seats(event_id, status);
CREATE INDEX idx_event_seats_hold_expiry ON event_seats(hold_expires_at) WHERE status = 'HELD';

-- ---------- BOOKINGS ----------
CREATE TYPE booking_status AS ENUM ('CONFIRMED', 'CANCELLED');

CREATE TABLE bookings (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  booking_ref VARCHAR(20) UNIQUE NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id),
  event_id UUID NOT NULL REFERENCES events(id),
  status booking_status NOT NULL DEFAULT 'CONFIRMED',
  total_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  qr_data TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  cancelled_at TIMESTAMPTZ
);

-- ---------- BOOKING_SEATS (line items) ----------
CREATE TABLE booking_seats (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  event_seat_id UUID NOT NULL REFERENCES event_seats(id),
  price NUMERIC(10,2) NOT NULL
);

-- ---------- WAITLIST ----------
CREATE TYPE waitlist_status AS ENUM ('WAITING', 'OFFERED', 'CONVERTED', 'EXPIRED', 'CANCELLED');

CREATE TABLE waitlists (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id),
  category VARCHAR(30) NOT NULL DEFAULT 'standard',
  status waitlist_status NOT NULL DEFAULT 'WAITING',
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (event_id, user_id, category, status) -- prevents duplicate active entries (partial approach handled in app layer too)
);

CREATE INDEX idx_waitlist_queue ON waitlists(event_id, category, status, joined_at);

-- ---------- WAITLIST_OFFERS ----------
CREATE TYPE offer_status AS ENUM ('PENDING', 'ACCEPTED', 'EXPIRED', 'CANCELLED');

CREATE TABLE waitlist_offers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  waitlist_id UUID NOT NULL REFERENCES waitlists(id) ON DELETE CASCADE,
  event_seat_id UUID NOT NULL REFERENCES event_seats(id),
  status offer_status NOT NULL DEFAULT 'PENDING',
  offered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX idx_offer_expiry ON waitlist_offers(expires_at) WHERE status = 'PENDING';
