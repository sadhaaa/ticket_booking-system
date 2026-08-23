# 🎟️ Ticket Booking System

A full-stack event ticket booking platform with seat-level concurrency control,
timed seat holds, an automatic waitlist, QR-coded e-tickets, and real-time seat
map updates.

## Features

- **Auth**: register/login with JWT + bcrypt, role-based access (`customer`, `organiser`, `admin`)
- **Admin**: create/edit/delete venues, define seat layouts with categories (premium/standard)
- **Organiser**: create events against a venue, set pricing, view bookings & revenue
- **Customer**: browse/search events, view live seat map, hold seats, checkout, view booking history, cancel bookings, join waitlist
- **Seat hold**: selecting seats locks them for **10 minutes** (configurable)
- **Concurrency-safe**: `SELECT ... FOR UPDATE` row locking + a transactional status
  check guarantees two users can never both hold/book the same seat
- **Auto-release**: a background job sweeps expired holds back to `AVAILABLE`
- **QR + Email**: confirmed bookings generate a QR code (booking reference) and
  trigger a confirmation email (via Resend, with a console-log fallback if no API key is set)
- **Waitlist**: when a category is full, customers can join a queue; when a seat
  frees up, the longest-waiting customer gets a time-limited offer via email +
  in-app notification. If they don't accept in time, the offer cascades to the next person.
- **Real-time**: Socket.IO pushes seat map changes to every connected client — no refresh needed

## Tech Stack

| Layer | Choice |
|---|---|
| Frontend | React 18 + Vite |
| Backend | Node.js + Express |
| Database | PostgreSQL |
| Real-time | Socket.IO |
| Auth | JWT + bcryptjs |
| QR codes | `qrcode` npm package |
| Email | Resend |

## Project Structure

```
ticket-booking/
├── frontend/            # React + Vite SPA
├── backend/              # Express API + Socket.IO + background jobs
├── database/schema.sql   # Full Postgres schema
├── README.md
└── SYSTEM_DESIGN.md
```

## Installation

### 1. Database

Create a Postgres database (locally, or a free instance on Neon/Supabase/Railway), then run:

```bash
cd backend
cp .env.example .env      # fill in DATABASE_URL, JWT_SECRET, etc.
npm install
npm run migrate           # applies database/schema.sql
```

### 2. Backend

```bash
cd backend
npm install
npm run dev                # starts on http://localhost:4000
```

### 3. Frontend

```bash
cd frontend
cp .env.example .env       # points at the backend URL
npm install
npm run dev                # starts on http://localhost:5173
```

Open `http://localhost:5173`, register an **admin** account first (role dropdown
on the register page), then an **organiser**, then a **customer** — or register
one of each to exercise every role.

## Environment Variables

### backend/.env
| Var | Purpose |
|---|---|
| `PORT` | API port (default 4000) |
| `DATABASE_URL` | Postgres connection string |
| `JWT_SECRET` | Secret for signing JWTs |
| `JWT_EXPIRES_IN` | Token lifetime, e.g. `7d` |
| `FRONTEND_URL` | For CORS |
| `RESEND_API_KEY` | Optional — omit to log emails to console instead |
| `EMAIL_FROM` | Sender address for Resend |
| `SEAT_HOLD_MINUTES` | How long a seat hold lasts (default 10) |
| `WAITLIST_OFFER_MINUTES` | How long a waitlist offer is valid (default 15) |

### frontend/.env
| Var | Purpose |
|---|---|
| `VITE_API_URL` | Backend REST base URL |
| `VITE_SOCKET_URL` | Backend Socket.IO URL |

## Database Schema

See [`database/schema.sql`](database/schema.sql). Core tables: `users`, `venues`,
`seats` (physical layout), `events`, `event_seats` (per-event seat state —
`AVAILABLE` / `HELD` / `BOOKED`), `bookings`, `booking_seats`, `waitlists`,
`waitlist_offers`.

## Seat Hold Logic

1. Customer selects seats on the map → `POST /api/seats/hold`.
2. Each seat is locked with `SELECT ... FOR UPDATE`, checked for eligibility
   (`AVAILABLE`, or `HELD` with an expired timestamp), then flipped to `HELD`
   with `hold_expires_at = now() + 10 minutes`.
3. Frontend shows a live countdown. If checkout doesn't happen in time, the
   background job (`releaseExpiredHolds.js`) flips the seat back to `AVAILABLE`
   and broadcasts the change over Socket.IO.

## Concurrency Logic

Every seat-state mutation (hold, checkout, cancel, waitlist offer) happens
inside a Postgres transaction that takes a row lock (`FOR UPDATE`) on the
specific `event_seats` row **before** checking its status. If two requests race
for the same seat, Postgres serializes them: the second transaction blocks
until the first commits, then re-reads the row and finds it no longer eligible
— so it fails cleanly with `409 Conflict` instead of double-booking.

## Waitlist Logic

1. When all seats in a category are gone, customers can `POST /api/waitlist/join`.
2. On cancellation (or an expired offer), `triggerWaitlistOffer()` finds the
   longest-waiting customer for that category (`FOR UPDATE SKIP LOCKED` so
   concurrent triggers don't double-assign), holds the seat for them, and
   creates a `waitlist_offers` row with a 15-minute expiry — plus an email/socket notification.
3. A periodic job (`startWaitlistOfferExpiryJob`) expires unanswered offers and
   automatically cascades the seat to the next person in line.
4. The customer receives an email with a link to `/offers`, an in-app page
   (`frontend/src/pages/Offers.jsx`) that lists their pending offers with a
   live countdown and a one-click "Accept & Complete Booking" button.

## How to Run (quick reference)

```bash
# Terminal 1
cd backend && npm install && npm run migrate && npm run dev

# Terminal 2
cd frontend && npm install && npm run dev
```

## API Overview

| Method | Route | Access |
|---|---|---|
| POST | `/api/auth/register` | public |
| POST | `/api/auth/login` | public |
| GET/POST/PATCH/DELETE | `/api/venues` | admin |
| GET | `/api/events` | public (search via `?q=`) |
| POST | `/api/events` | organiser/admin |
| GET | `/api/events/:id/bookings`, `/revenue` | organiser/admin |
| GET | `/api/seats/event/:eventId` | public |
| POST | `/api/seats/hold`, `/release` | authenticated |
| POST | `/api/bookings/checkout` | authenticated |
| GET | `/api/bookings/mine` | authenticated |
| POST | `/api/bookings/:id/cancel` | authenticated |
| POST | `/api/waitlist/join` | authenticated |
| GET | `/api/waitlist/position`, `/my-offers` | authenticated |
| POST | `/api/waitlist/offers/:id/accept` | authenticated |

## Deployment

- **Frontend** → Vercel (set `VITE_API_URL`/`VITE_SOCKET_URL` to your deployed backend)
- **Backend** → Render or Railway (set all backend env vars; run `npm run migrate` once)
- **Database** → Neon, Supabase, or Railway Postgres
