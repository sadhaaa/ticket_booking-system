import { useEffect, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import api from "../api";
import { socket } from "../socket";

export default function Offers() {
  const [offers, setOffers] = useState([]);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [, forceTick] = useState(0);
  const nav = useNavigate();

  async function load() {
    const { data } = await api.get("/waitlist/my-offers");
    setOffers(data);
  }

  useEffect(() => {
    load();
    // Re-render every second so countdowns stay live
    const t = setInterval(() => forceTick((n) => n + 1), 1000);
    // If a new offer arrives while this page is open, refresh the list
    socket.on("waitlist:offer", load);
    return () => {
      clearInterval(t);
      socket.off("waitlist:offer", load);
    };
  }, []);

  function secondsLeft(expiresAt) {
    return Math.max(0, Math.floor((new Date(expiresAt) - new Date()) / 1000));
  }

  async function acceptAndBook(offer) {
    setError("");
    setBusyId(offer.id);
    try {
      // Step 1: accept the offer -- this puts the seat on HELD for us
      const acceptRes = await api.post(`/waitlist/offers/${offer.id}/accept`);
      const eventSeatId = acceptRes.data.eventSeat.id;

      // Step 2: immediately complete checkout for that single seat
      await api.post("/bookings/checkout", {
        eventId: offer.event_id,
        eventSeatIds: [eventSeatId],
      });

      nav("/bookings");
    } catch (err) {
      setError(err.response?.data?.error || "Could not complete this booking -- it may have expired.");
      load();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div>
      <h2>Your Waitlist Offers</h2>
      <p>When a seat you're waitlisted for frees up, it appears here with a countdown. Accept before it expires or it passes to the next person in line.</p>

      {error && <p className="error">{error}</p>}

      {offers.map((offer) => {
        const secs = secondsLeft(offer.expires_at);
        return (
          <div key={offer.id} className="card">
            <h3>{offer.event_title}</h3>
            <p>Seat {offer.row_label}{offer.seat_number}</p>
            <p className={secs < 60 ? "error" : "success"}>
              Expires in {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}
            </p>
            <button disabled={secs <= 0 || busyId === offer.id} onClick={() => acceptAndBook(offer)}>
              {busyId === offer.id ? "Booking..." : "Accept & Complete Booking"}
            </button>
          </div>
        );
      })}

      {offers.length === 0 && <p>No active offers right now.</p>}
    </div>
  );
}
