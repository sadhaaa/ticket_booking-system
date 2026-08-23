import { Router } from "express";
import { v4 as uuidv4 } from "uuid";
import { pool, withTransaction } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { generateQrDataUrl } from "../utils/qr.js";
import { sendEmail, bookingConfirmationHtml } from "../utils/email.js";
import { triggerWaitlistOffer } from "../jobs/waitlistOffers.js";

const router = Router();

function generateBookingRef() {
  return "BK-" + uuidv4().split("-")[0].toUpperCase();
}

/**
 * POST /api/bookings/checkout
 * body: { eventId, eventSeatIds: [...] }
 * Converts seats this user currently HOLDS into a CONFIRMED booking.
 * Only seats held by the requesting user and not expired can be confirmed --
 * this re-check inside the transaction prevents booking an expired hold.
 */
router.post("/checkout", requireAuth, async (req, res) => {
  const { eventId, eventSeatIds } = req.body;
  if (!eventId || !Array.isArray(eventSeatIds) || eventSeatIds.length === 0) {
    return res.status(400).json({ error: "eventId and eventSeatIds[] are required" });
  }

  try {
    const booking = await withTransaction(async (client) => {
      const event = await client.query("SELECT * FROM events WHERE id = $1", [eventId]);
      if (!event.rows.length) throw { code: "NOT_FOUND", message: "Event not found" };
      const ev = event.rows[0];

      const seatRows = [];
      let total = 0;

      for (const seatId of eventSeatIds) {
        const locked = await client.query(
          `SELECT es.*, s.category FROM event_seats es
           JOIN seats s ON s.id = es.seat_id
           WHERE es.id = $1 AND es.event_id = $2 FOR UPDATE`,
          [seatId, eventId]
        );
        if (!locked.rows.length) throw { code: "NOT_FOUND", message: "Seat not found" };
        const row = locked.rows[0];

        const validHold =
          row.status === "HELD" &&
          row.held_by === req.user.id &&
          row.hold_expires_at &&
          new Date(row.hold_expires_at) > new Date();

        if (!validHold) {
          throw { code: "HOLD_EXPIRED", message: `Hold expired or invalid for seat ${seatId}` };
        }

        const price = row.category === "premium" ? ev.price_premium : ev.price_standard;
        total += Number(price);
        seatRows.push({ eventSeatId: seatId, price, category: row.category });
      }

      const bookingRef = generateBookingRef();
      const bookingResult = await client.query(
        `INSERT INTO bookings (booking_ref, user_id, event_id, status, total_amount)
         VALUES ($1,$2,$3,'CONFIRMED',$4) RETURNING *`,
        [bookingRef, req.user.id, eventId, total]
      );
      const b = bookingResult.rows[0];

      for (const s of seatRows) {
        await client.query(
          `INSERT INTO booking_seats (booking_id, event_seat_id, price) VALUES ($1,$2,$3)`,
          [b.id, s.eventSeatId, s.price]
        );
        await client.query(
          `UPDATE event_seats SET status = 'BOOKED', held_by = NULL, hold_expires_at = NULL, version = version + 1
           WHERE id = $1`,
          [s.eventSeatId]
        );
      }

      return { booking: b, event: ev, seatRows };
    });

    const qrDataUrl = await generateQrDataUrl(booking.booking.booking_ref);
    await pool.query("UPDATE bookings SET qr_data = $1 WHERE id = $2", [qrDataUrl, booking.booking.id]);

    sendEmail({
      to: req.user.email,
      subject: `Booking Confirmed: ${booking.event.title}`,
      html: bookingConfirmationHtml({
        name: req.user.name,
        bookingRef: booking.booking.booking_ref,
        eventTitle: booking.event.title,
        seats: booking.seatRows.map((s) => s.category),
        total: booking.booking.total_amount,
      }),
    }).catch(() => {});

    req.app.get("io")?.to(`event:${eventId}`).emit("seats:updated", { eventId });

    res.status(201).json({ ...booking.booking, qr_data: qrDataUrl });
  } catch (err) {
    if (err && err.code === "HOLD_EXPIRED") {
      return res.status(409).json({ error: err.message });
    }
    if (err && err.code === "NOT_FOUND") {
      return res.status(404).json({ error: err.message });
    }
    console.error(err);
    res.status(500).json({ error: "Checkout failed" });
  }
});

// GET /api/bookings/mine -- booking history for the logged-in customer
router.get("/mine", requireAuth, async (req, res) => {
  const result = await pool.query(
    `SELECT b.*, e.title AS event_title, e.event_date
     FROM bookings b JOIN events e ON e.id = b.event_id
     WHERE b.user_id = $1 ORDER BY b.created_at DESC`,
    [req.user.id]
  );
  res.json(result.rows);
});

// POST /api/bookings/:id/cancel
router.post("/:id/cancel", requireAuth, async (req, res) => {
  try {
    const result = await withTransaction(async (client) => {
      const bookingResult = await client.query(
        "SELECT * FROM bookings WHERE id = $1 AND user_id = $2 FOR UPDATE",
        [req.params.id, req.user.id]
      );
      if (!bookingResult.rows.length) throw { code: "NOT_FOUND" };
      const booking = bookingResult.rows[0];
      if (booking.status === "CANCELLED") throw { code: "ALREADY_CANCELLED" };

      await client.query(
        "UPDATE bookings SET status = 'CANCELLED', cancelled_at = now() WHERE id = $1",
        [booking.id]
      );

      const seatRows = await client.query(
        "SELECT event_seat_id FROM booking_seats WHERE booking_id = $1",
        [booking.id]
      );

      const freedSeatIds = [];
      for (const row of seatRows.rows) {
        await client.query(
          `UPDATE event_seats SET status = 'AVAILABLE', held_by = NULL, hold_expires_at = NULL, version = version + 1
           WHERE id = $1`,
          [row.event_seat_id]
        );
        freedSeatIds.push(row.event_seat_id);
      }

      return { booking, freedSeatIds };
    });

    req.app.get("io")?.to(`event:${result.booking.event_id}`).emit("seats:updated", {
      eventId: result.booking.event_id,
    });

    // For each freed seat, see if anyone is waiting -- fire and forget
    for (const seatId of result.freedSeatIds) {
      triggerWaitlistOffer(result.booking.event_id, seatId, req.app.get("io")).catch(console.error);
    }

    res.json({ message: "Booking cancelled", booking: result.booking });
  } catch (err) {
    if (err && err.code === "NOT_FOUND") return res.status(404).json({ error: "Booking not found" });
    if (err && err.code === "ALREADY_CANCELLED") return res.status(400).json({ error: "Booking already cancelled" });
    console.error(err);
    res.status(500).json({ error: "Cancellation failed" });
  }
});

export default router;
