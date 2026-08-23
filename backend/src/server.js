import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import http from "http";
import { Server } from "socket.io";

import authRoutes from "./routes/auth.js";
import venueRoutes from "./routes/venues.js";
import eventRoutes from "./routes/events.js";
import seatRoutes from "./routes/seats.js";
import bookingRoutes from "./routes/bookings.js";
import waitlistRoutes from "./routes/waitlist.js";
import { registerSocketHandlers } from "./sockets/index.js";
import { startReleaseExpiredHoldsJob } from "./jobs/releaseExpiredHolds.js";
import { startWaitlistOfferExpiryJob } from "./jobs/waitlistOffers.js";

dotenv.config();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.FRONTEND_URL || "*" },
});

app.set("io", io);
app.use(cors({ origin: process.env.FRONTEND_URL || "*" }));
app.use(express.json());

app.get("/api/health", (req, res) => res.json({ status: "ok", time: new Date().toISOString() }));

app.use("/api/auth", authRoutes);
app.use("/api/venues", venueRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/seats", seatRoutes);
app.use("/api/bookings", bookingRoutes);
app.use("/api/waitlist", waitlistRoutes);

// 404 + error handler
app.use((req, res) => res.status(404).json({ error: "Not found" }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

registerSocketHandlers(io);
startReleaseExpiredHoldsJob(io);
startWaitlistOfferExpiryJob(io);

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => console.log(`Backend listening on http://localhost:${PORT}`));
