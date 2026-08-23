import { Router } from "express";
import { pool, withTransaction } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();

// GET /api/venues -- list (any authenticated user, needed for organiser event creation)
router.get("/", requireAuth, async (req, res) => {
  const result = await pool.query("SELECT * FROM venues ORDER BY created_at DESC");
  res.json(result.rows);
});

// GET /api/venues/:id/seats -- physical layout
router.get("/:id/seats", requireAuth, async (req, res) => {
  const result = await pool.query(
    "SELECT * FROM seats WHERE venue_id = $1 ORDER BY row_label, seat_number",
    [req.params.id]
  );
  res.json(result.rows);
});

// POST /api/venues -- admin only
// body: { name, address, city, rows: [{ row_label, seatCount, category }] }
router.post("/", requireAuth, requireRole("admin"), async (req, res) => {
  const { name, address, city, rows } = req.body;
  if (!name || !Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ error: "name and rows[] are required" });
  }
  try {
    const venue = await withTransaction(async (client) => {
      const venueResult = await client.query(
        `INSERT INTO venues (name, address, city, created_by) VALUES ($1,$2,$3,$4) RETURNING *`,
        [name, address || null, city || null, req.user.id]
      );
      const v = venueResult.rows[0];

      for (const row of rows) {
        const { row_label, seatCount, category } = row;
        for (let n = 1; n <= seatCount; n++) {
          await client.query(
            `INSERT INTO seats (venue_id, row_label, seat_number, category) VALUES ($1,$2,$3,$4)`,
            [v.id, row_label, n, category || "standard"]
          );
        }
      }
      return v;
    });
    res.status(201).json(venue);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to create venue" });
  }
});

// PATCH /api/venues/:id -- admin only, edit basic details
router.patch("/:id", requireAuth, requireRole("admin"), async (req, res) => {
  const { name, address, city } = req.body;
  const result = await pool.query(
    `UPDATE venues SET name = COALESCE($1,name), address = COALESCE($2,address),
     city = COALESCE($3,city) WHERE id = $4 RETURNING *`,
    [name, address, city, req.params.id]
  );
  if (!result.rows.length) return res.status(404).json({ error: "Venue not found" });
  res.json(result.rows[0]);
});

// DELETE /api/venues/:id -- admin only
router.delete("/:id", requireAuth, requireRole("admin"), async (req, res) => {
  await pool.query("DELETE FROM venues WHERE id = $1", [req.params.id]);
  res.status(204).send();
});

// PATCH /api/venues/:id/seats/:seatId -- admin edits a seat's category
router.patch("/:id/seats/:seatId", requireAuth, requireRole("admin"), async (req, res) => {
  const { category } = req.body;
  const result = await pool.query(
    "UPDATE seats SET category = $1 WHERE id = $2 AND venue_id = $3 RETURNING *",
    [category, req.params.seatId, req.params.id]
  );
  if (!result.rows.length) return res.status(404).json({ error: "Seat not found" });
  res.json(result.rows[0]);
});

export default router;
