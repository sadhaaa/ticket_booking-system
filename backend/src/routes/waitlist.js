import { Router } from "express";
import { pool, withTransaction } from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

// POST /api/waitlist/join { eventId, category }
router.post("/join", requireAuth, async (req, res) => {
  const { eventId, category } = req.body;
  if (!eventId || !category) return res.status(400).json({ error: "eventId and category required" });

  try {
    const result = await pool.query(
      `INSERT INTO waitlists (event_id, user_id, category, status)
       VALUES ($1,$2,$3,'WAITING')
       ON CONFLICT (event_id, user_id, category, status) DO NOTHING
       RETURNING *`,
      [eventId, req.user.id, category]
    );
    if (!result.rows.length) {
      return res.status(200).json({ message: "Already on the waitlist for this category" });
    }
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to join waitlist" });
  }
});

// GET /api/waitlist/position?eventId=&category=
router.get("/position", requireAuth, async (req, res) => {
  const { eventId, category } = req.query;
  const queue = await pool.query(
    `SELECT id, user_id, joined_at FROM waitlists
     WHERE event_id = $1 AND category = $2 AND status = 'WAITING'
     ORDER BY joined_at ASC`,
    [eventId, category]
  );
  const position = queue.rows.findIndex((r) => r.user_id === req.user.id);
  res.json({ position: position === -1 ? null : position + 1, totalWaiting: queue.rows.length });
});

// GET /api/waitlist/my-offers -- pending offers for the logged-in user
router.get("/my-offers", requireAuth, async (req, res) => {
  const result = await pool.query(
    `SELECT wo.*, w.event_id, e.title AS event_title, s.row_label, s.seat_number
     FROM waitlist_offers wo
     JOIN waitlists w ON w.id = wo.waitlist_id
     JOIN events e ON e.id = w.event_id
     JOIN event_seats es ON es.id = wo.event_seat_id
     JOIN seats s ON s.id = es.seat_id
     WHERE w.user_id = $1 AND wo.status = 'PENDING' AND wo.expires_at > now()
     ORDER BY wo.offered_at DESC`,
    [req.user.id]
  );
  res.json(result.rows);
});

// POST /api/waitlist/offers/:offerId/accept -- converts offer into HELD seat for checkout
router.post("/offers/:offerId/accept", requireAuth, async (req, res) => {
  try {
    const result = await withTransaction(async (client) => {
      const offerResult = await client.query(
        `SELECT wo.*, w.user_id, w.event_id FROM waitlist_offers wo
         JOIN waitlists w ON w.id = wo.waitlist_id
         WHERE wo.id = $1 FOR UPDATE`,
        [req.params.offerId]
      );
      if (!offerResult.rows.length) throw { code: "NOT_FOUND" };
      const offer = offerResult.rows[0];

      if (offer.user_id !== req.user.id) throw { code: "FORBIDDEN" };
      if (offer.status !== "PENDING" || new Date(offer.expires_at) < new Date()) {
        throw { code: "EXPIRED" };
      }

      await client.query("UPDATE waitlist_offers SET status = 'ACCEPTED' WHERE id = $1", [offer.id]);
      await client.query("UPDATE waitlists SET status = 'CONVERTED' WHERE id = $1", [offer.waitlist_id]);

      // Put the seat on HOLD for this user so they can go through the normal checkout flow
      const held = await client.query(
        `UPDATE event_seats SET status = 'HELD', held_by = $1,
         hold_expires_at = now() + interval '10 minutes', version = version + 1
         WHERE id = $2 RETURNING *`,
        [req.user.id, offer.event_seat_id]
      );

      return { eventId: offer.event_id, eventSeat: held.rows[0] };
    });

    req.app.get("io")?.to(`event:${result.eventId}`).emit("seats:updated", { eventId: result.eventId });
    res.json({ message: "Offer accepted, seat held for checkout", eventSeat: result.eventSeat });
  } catch (err) {
    if (err && err.code === "NOT_FOUND") return res.status(404).json({ error: "Offer not found" });
    if (err && err.code === "FORBIDDEN") return res.status(403).json({ error: "Not your offer" });
    if (err && err.code === "EXPIRED") return res.status(410).json({ error: "Offer expired or already used" });
    console.error(err);
    res.status(500).json({ error: "Failed to accept offer" });
  }
});

export default router;
