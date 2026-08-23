import { pool } from "../db.js";

/**
 * Runs on an interval. Finds all HELD seats whose hold_expires_at has passed,
 * flips them back to AVAILABLE, and notifies subscribed clients per event
 * over Socket.IO so seat maps update live without a page refresh.
 */
export function startReleaseExpiredHoldsJob(io, intervalMs = 15000) {
  async function tick() {
    try {
      const result = await pool.query(
        `UPDATE event_seats
         SET status = 'AVAILABLE', held_by = NULL, hold_expires_at = NULL, version = version + 1
         WHERE status = 'HELD' AND hold_expires_at < now()
         RETURNING event_id`
      );
      if (result.rows.length) {
        const eventIds = [...new Set(result.rows.map((r) => r.event_id))];
        for (const eventId of eventIds) {
          io?.to(`event:${eventId}`).emit("seats:updated", { eventId, reason: "hold_expired" });
        }
        console.log(`[auto-release] freed ${result.rows.length} expired held seat(s)`);
      }
    } catch (err) {
      console.error("[auto-release] job error:", err.message);
    }
  }
  tick();
  return setInterval(tick, intervalMs);
}
