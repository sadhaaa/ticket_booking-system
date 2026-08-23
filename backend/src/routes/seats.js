import { Router } from "express";
import { pool, withTransaction } from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
const HOLD_MINUTES = Number(process.env.SEAT_HOLD_MINUTES || 10);

// GET /api/seats/event/:eventId -- the visual seat map data
// A HELD seat whose hold has already expired is treated as AVAILABLE here
// (the background job will formally flip it soon, this just avoids showing stale data).
router.get("/event/:eventId", async (req, res) => {
  const result = await pool.query(
    `SELECT es.id AS event_seat_id, es.status, es.hold_expires_at,
            s.row_label, s.seat_number, s.category,
            CASE
              WHEN es.status = 'HELD' AND es.hold_expires_at < now() THEN 'AVAILABLE'
              ELSE es.status::text
            END AS effective_status
     FROM event_seats es
     JOIN seats s ON s.id = es.seat_id
     WHERE es.event_id = $1
     ORDER BY s.row_label, s.seat_number`,
    [req.params.eventId]
  );
  res.json(result.rows);
});

/**
 * POST /api/seats/hold
 * body: { eventId, eventSeatIds: [...] }
 *
 * THE CONCURRENCY-CRITICAL ENDPOINT.
 *
 * Strategy: a single SQL statement per seat using
 *   UPDATE ... WHERE id = $1 AND (status = 'AVAILABLE' OR (status='HELD' AND hold_expires_at < now()))
 * combined with `SELECT ... FOR UPDATE` row locking inside a transaction.
 * Postgres row-level locks make this atomic: if two requests race for the same
 * row, the second one blocks until the first transaction commits/rolls back,
 * then re-evaluates the WHERE clause and finds the row no longer eligible -> 0 rows affected -> fails cleanly.
 * This guarantees "User A -> SUCCESS, User B -> FAIL" for the same seat.
 */
router.post("/hold", requireAuth, async (req, res) => {
  const { eventId, eventSeatIds } = req.body;
  if (!eventId || !Array.isArray(eventSeatIds) || eventSeatIds.length === 0) {
    return res.status(400).json({ error: "eventId and eventSeatIds[] are required" });
  }

  try {
    const held = await withTransaction(async (client) => {
      const results = [];
      for (const seatId of eventSeatIds) {
        // Lock the row first so concurrent requests serialize on this seat
        const locked = await client.query(
          `SELECT id, status, hold_expires_at FROM event_seats
           WHERE id = $1 AND event_id = $2 FOR UPDATE`,
          [seatId, eventId]
        );
        if (!locked.rows.length) {
          throw { code: "NOT_FOUND", seatId };
        }
        const row = locked.rows[0];
        const isFree =
          row.status === "AVAILABLE" ||
          (row.status === "HELD" && row.hold_expires_at && new Date(row.hold_expires_at) < new Date());

        if (!isFree) {
          throw { code: "SEAT_UNAVAILABLE", seatId };
        }

        const update = await client.query(
          `UPDATE event_seats
           SET status = 'HELD', held_by = $1, hold_expires_at = now() + ($2 || ' minutes')::interval,
               version = version + 1
           WHERE id = $3 RETURNING *`,
          [req.user.id, HOLD_MINUTES, seatId]
        );
        results.push(update.rows[0]);
      }
      return results;
    });

    // Notify all connected clients so seat maps update live without refresh
    req.app.get("io")?.to(`event:${eventId}`).emit("seats:updated", { eventId });

    res.json({ held, expiresInMinutes: HOLD_MINUTES });
  } catch (err) {
    if (err && err.code === "SEAT_UNAVAILABLE") {
      return res.status(409).json({ error: "One or more seats are no longer available", seatId: err.seatId });
    }
    if (err && err.code === "NOT_FOUND") {
      return res.status(404).json({ error: "Seat not found for this event", seatId: err.seatId });
    }
    console.error(err);
    res.status(500).json({ error: "Failed to hold seats" });
  }
});

// POST /api/seats/release -- customer manually deselects seats before checkout
router.post("/release", requireAuth, async (req, res) => {
  const { eventId, eventSeatIds } = req.body;
  if (!eventId || !Array.isArray(eventSeatIds)) {
    return res.status(400).json({ error: "eventId and eventSeatIds[] are required" });
  }
  await pool.query(
    `UPDATE event_seats SET status = 'AVAILABLE', held_by = NULL, hold_expires_at = NULL
     WHERE id = ANY($1::uuid[]) AND event_id = $2 AND held_by = $3 AND status = 'HELD'`,
    [eventSeatIds, eventId, req.user.id]
  );
  req.app.get("io")?.to(`event:${eventId}`).emit("seats:updated", { eventId });
  res.status(204).send();
});

export default router;
