import { pool, withTransaction } from "../db.js";
import { sendEmail, waitlistOfferHtml } from "../utils/email.js";

const OFFER_MINUTES = Number(process.env.WAITLIST_OFFER_MINUTES || 15);

/**
 * Called whenever a seat becomes AVAILABLE (cancellation, or an offer expiring
 * unaccepted). Finds the longest-waiting person for that seat's category and
 * creates a time-limited offer, holding the seat for them in the meantime.
 */
export async function triggerWaitlistOffer(eventId, eventSeatId, io) {
  return withTransaction(async (client) => {
    const seatResult = await client.query(
      `SELECT es.*, s.category FROM event_seats es
       JOIN seats s ON s.id = es.seat_id WHERE es.id = $1 FOR UPDATE`,
      [eventSeatId]
    );
    if (!seatResult.rows.length) return null;
    const seat = seatResult.rows[0];
    if (seat.status !== "AVAILABLE") return null; // someone already grabbed it directly

    const nextInLine = await client.query(
      `SELECT * FROM waitlists
       WHERE event_id = $1 AND category = $2 AND status = 'WAITING'
       ORDER BY joined_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [eventId, seat.category]
    );
    if (!nextInLine.rows.length) return null; // nobody waiting

    const waitlistEntry = nextInLine.rows[0];

    // Hold the seat for this user and create the offer atomically
    await client.query(
      `UPDATE event_seats SET status = 'HELD', held_by = $1,
       hold_expires_at = now() + ($2 || ' minutes')::interval, version = version + 1
       WHERE id = $3`,
      [waitlistEntry.user_id, OFFER_MINUTES, eventSeatId]
    );
    await client.query(`UPDATE waitlists SET status = 'OFFERED' WHERE id = $1`, [waitlistEntry.id]);

    const offerResult = await client.query(
      `INSERT INTO waitlist_offers (waitlist_id, event_seat_id, status, expires_at)
       VALUES ($1,$2,'PENDING', now() + ($3 || ' minutes')::interval) RETURNING *`,
      [waitlistEntry.id, eventSeatId, OFFER_MINUTES]
    );

    const userResult = await client.query("SELECT * FROM users WHERE id = $1", [waitlistEntry.user_id]);
    const eventResult = await client.query("SELECT title FROM events WHERE id = $1", [eventId]);

    const user = userResult.rows[0];
    const link = `${process.env.FRONTEND_URL || "http://localhost:5173"}/offers`;
    sendEmail({
      to: user.email,
      subject: `Seat available: ${eventResult.rows[0]?.title}`,
      html: waitlistOfferHtml({ name: user.name, eventTitle: eventResult.rows[0]?.title, minutes: OFFER_MINUTES, link }),
    }).catch(() => {});

    io?.to(`event:${eventId}`).emit("seats:updated", { eventId, reason: "waitlist_offer" });
    io?.to(`user:${waitlistEntry.user_id}`).emit("waitlist:offer", { offer: offerResult.rows[0] });

    return offerResult.rows[0];
  });
}

/**
 * Periodic sweep: expires PENDING offers past their expiry, frees the seat,
 * marks the waitlist entry EXPIRED, and cascades the offer to the next person.
 */
export function startWaitlistOfferExpiryJob(io, intervalMs = 15000) {
  async function tick() {
    try {
      const expired = await pool.query(
        `SELECT wo.*, w.event_id, w.id AS waitlist_id FROM waitlist_offers wo
         JOIN waitlists w ON w.id = wo.waitlist_id
         WHERE wo.status = 'PENDING' AND wo.expires_at < now()`
      );

      for (const offer of expired.rows) {
        await withTransaction(async (client) => {
          await client.query("UPDATE waitlist_offers SET status = 'EXPIRED' WHERE id = $1", [offer.id]);
          await client.query("UPDATE waitlists SET status = 'EXPIRED' WHERE id = $1", [offer.waitlist_id]);
          await client.query(
            `UPDATE event_seats SET status = 'AVAILABLE', held_by = NULL, hold_expires_at = NULL, version = version + 1
             WHERE id = $1`,
            [offer.event_seat_id]
          );
        });
        // Cascade to next person in line
        await triggerWaitlistOffer(offer.event_id, offer.event_seat_id, io);
      }
    } catch (err) {
      console.error("[waitlist-expiry] job error:", err.message);
    }
  }
  tick();
  return setInterval(tick, intervalMs);
}
