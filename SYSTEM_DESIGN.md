# System Design — Ticket Booking System

## 1. Seat Hold + TTL

Each physical seat has one row per event in `event_seats`, with a `status`
enum (`AVAILABLE`, `HELD`, `BOOKED`), a `held_by` user reference, and a
`hold_expires_at` timestamp. When a customer selects seats, `POST /api/seats/hold`
transitions each seat from `AVAILABLE` to `HELD`, stamping `hold_expires_at =
now() + 10 minutes` (configurable via `SEAT_HOLD_MINUTES`). This is a soft
reservation: it stops other customers from booking the seat while the current
customer completes payment/checkout, without permanently reserving it if they
abandon the flow.

Two mechanisms keep holds from leaking capacity forever:

- **Lazy expiry on read**: the seat-map query treats a `HELD` seat whose
  `hold_expires_at` has already passed as effectively `AVAILABLE`, so the UI
  never shows stale holds even between sweep cycles.
- **Active sweep**: a background job (`releaseExpiredHolds.js`) runs every 15
  seconds, finds all `HELD` rows past their expiry, flips them to `AVAILABLE`
  in a single `UPDATE ... WHERE status='HELD' AND hold_expires_at < now()`, and
  broadcasts a `seats:updated` event over Socket.IO for every affected event so
  connected seat maps refresh live.

The frontend also runs its own countdown timer from the `expiresInMinutes`
value returned by the hold endpoint, so the customer sees exactly how long
they have — but the server-side TTL is the source of truth; the client timer
is purely UX.

## 2. Concurrency Prevention

The hard requirement is: if two users race for the same seat, exactly one
succeeds. This is solved with Postgres row-level locking rather than
application-level mutexes, so it works correctly even with multiple backend
instances behind a load balancer.

Every state-changing operation on a seat (hold, checkout, cancellation,
waitlist offer) follows the same pattern inside a single transaction:

```sql
BEGIN;
SELECT * FROM event_seats WHERE id = $1 FOR UPDATE;   -- acquires row lock
-- application checks: is this seat still eligible?
UPDATE event_seats SET status = ... WHERE id = $1;
COMMIT;
```

`FOR UPDATE` blocks any other transaction trying to lock the same row until
the first transaction commits or rolls back. So if User A and User B both hit
`/api/seats/hold` for seat `A1` at the same instant:

1. Both requests open a transaction and try to `SELECT ... FOR UPDATE` on the
   same row.
2. Postgres lets one through immediately; the other blocks.
3. The first transaction sees the seat is `AVAILABLE`, flips it to `HELD`,
   and commits.
4. The second transaction is unblocked, re-reads the row (now `HELD`, not
   expired), determines it's no longer eligible, and the request handler
   throws a `SEAT_UNAVAILABLE` error before any `UPDATE` runs. The API
   returns `409 Conflict`.

No seat can end up double-held or double-booked, because the eligibility
check and the mutation happen inside the same lock, in the same transaction —
there is no window between "check" and "act" for a second process to sneak
into.

Checkout re-validates the same way: it only converts a `HELD` seat to
`BOOKED` if `held_by` matches the requesting user and the hold hasn't expired,
closing the gap where a hold could silently expire mid-checkout.

## 3. Waitlist Auto-Assignment

When every seat in a category is `BOOKED`, customers can join a per-event,
per-category FIFO queue (`waitlists`, ordered by `joined_at`). Whenever a seat
becomes `AVAILABLE` again — through a cancellation, or through an expired
offer cascading — `triggerWaitlistOffer(eventId, seatId)` runs:

1. Locks the freed seat row (`FOR UPDATE`) and confirms it's genuinely
   `AVAILABLE` (guards against a race with a customer booking it directly at
   the same moment).
2. Locks the *next* waiting entry for that category with
   `FOR UPDATE SKIP LOCKED` — this is important: if two seats free up at once,
   two concurrent triggers each grab a *different* waiting customer instead of
   both fighting over the same one.
3. Transitions the seat to `HELD` (owned by that customer) and the waitlist
   entry to `OFFERED`, and inserts a `waitlist_offers` row with a 15-minute
   expiry.
4. Sends an email and a Socket.IO `waitlist:offer` event to that specific
   user's personal room.

## 4. Time-Limited Offers

An offer is really just a specially-flagged seat hold: the seat is `HELD` for
that customer, so they can accept it by walking through the normal checkout
flow (`POST /api/waitlist/offers/:id/accept` simply confirms the offer and
leaves the seat `HELD` for `/api/bookings/checkout` to finish). If they don't
act in time, `startWaitlistOfferExpiryJob` (same 15-second cadence as the hold
sweep) finds `PENDING` offers past `expires_at`, marks them `EXPIRED`, frees
the seat, marks the waitlist entry `EXPIRED`, and immediately calls
`triggerWaitlistOffer` again for that seat — cascading the offer to the next
person in the queue. This repeats until someone accepts or the queue is
empty, so a single unresponsive customer never blocks the seat indefinitely.
