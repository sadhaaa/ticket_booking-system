import { Router } from "express";
import { pool, withTransaction } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();

// GET /api/events -- public browse, with optional search/filter
router.get("/", async (req, res) => {
  const { q, city, from, to } = req.query;
  const clauses = [];
  const params = [];

  if (q) {
    params.push(`%${q}%`);
    clauses.push(`e.title ILIKE $${params.length}`);
  }
  if (city) {
    params.push(city);
    clauses.push(`v.city = $${params.length}`);
  }
  if (from) {
    params.push(from);
    clauses.push(`e.event_date >= $${params.length}`);
  }
  if (to) {
    params.push(to);
    clauses.push(`e.event_date <= $${params.length}`);
  }

  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const result = await pool.query(
    `SELECT e.*, v.name AS venue_name, v.city AS venue_city
     FROM events e JOIN venues v ON v.id = e.venue_id
     ${where} ORDER BY e.event_date ASC`,
    params
  );
  res.json(result.rows);
});

// GET /api/events/:id
router.get("/:id", async (req, res) => {
  const result = await pool.query(
    `SELECT e.*, v.name AS venue_name, v.city AS venue_city, v.address AS venue_address
     FROM events e JOIN venues v ON v.id = e.venue_id WHERE e.id = $1`,
    [req.params.id]
  );
  if (!result.rows.length) return res.status(404).json({ error: "Event not found" });
  res.json(result.rows[0]);
});

// POST /api/events -- organiser only. Creates event + generates event_seats from venue layout.
router.post("/", requireAuth, requireRole("organiser", "admin"), async (req, res) => {
  const { venue_id, title, description, event_date, price_premium, price_standard } = req.body;
  if (!venue_id || !title || !event_date) {
    return res.status(400).json({ error: "venue_id, title, event_date are required" });
  }
  try {
    const event = await withTransaction(async (client) => {
      const eventResult = await client.query(
        `INSERT INTO events (organiser_id, venue_id, title, description, event_date, price_premium, price_standard)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [req.user.id, venue_id, title, description || null, event_date, price_premium || 0, price_standard || 0]
      );
      const ev = eventResult.rows[0];

      // Seed event_seats: one row per physical seat, all AVAILABLE
      await client.query(
        `INSERT INTO event_seats (event_id, seat_id, status)
         SELECT $1, id, 'AVAILABLE' FROM seats WHERE venue_id = $2`,
        [ev.id, venue_id]
      );
      return ev;
    });
    res.status(201).json(event);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to create event" });
  }
});

// GET /api/events/:id/bookings -- organiser views bookings for their event
router.get("/:id/bookings", requireAuth, requireRole("organiser", "admin"), async (req, res) => {
  const result = await pool.query(
    `SELECT b.*, u.name AS customer_name, u.email AS customer_email
     FROM bookings b JOIN users u ON u.id = b.user_id
     WHERE b.event_id = $1 ORDER BY b.created_at DESC`,
    [req.params.id]
  );
  res.json(result.rows);
});

// GET /api/events/:id/revenue -- organiser views revenue summary
router.get("/:id/revenue", requireAuth, requireRole("organiser", "admin"), async (req, res) => {
  const result = await pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'CONFIRMED') AS confirmed_bookings,
       COALESCE(SUM(total_amount) FILTER (WHERE status = 'CONFIRMED'), 0) AS total_revenue,
       COUNT(*) FILTER (WHERE status = 'CANCELLED') AS cancelled_bookings
     FROM bookings WHERE event_id = $1`,
    [req.params.id]
  );
  res.json(result.rows[0]);
});

export default router;
