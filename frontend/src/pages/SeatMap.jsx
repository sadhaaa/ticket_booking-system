import { useEffect, useState, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import api from "../api";
import { socket } from "../socket";

export default function SeatMap() {
  const { id: eventId } = useParams();
  const nav = useNavigate();
  const [seats, setSeats] = useState([]);
  const [selected, setSelected] = useState([]); // event_seat_ids held by me
  const [error, setError] = useState("");
  const [holdExpiresAt, setHoldExpiresAt] = useState(null);
  const [countdown, setCountdown] = useState(null);
  const timerRef = useRef(null);

  async function loadSeats() {
    const { data } = await api.get(`/seats/event/${eventId}`);
    setSeats(data);
  }

  useEffect(() => {
    loadSeats();
    socket.emit("join:event", eventId);
    socket.on("seats:updated", () => loadSeats());
    return () => {
      socket.emit("leave:event", eventId);
      socket.off("seats:updated");
    };
  }, [eventId]);

  useEffect(() => {
    if (!holdExpiresAt) return;
    clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      const secs = Math.max(0, Math.floor((new Date(holdExpiresAt) - new Date()) / 1000));
      setCountdown(secs);
      if (secs <= 0) {
        clearInterval(timerRef.current);
        setSelected([]);
        setHoldExpiresAt(null);
        loadSeats();
      }
    }, 1000);
    return () => clearInterval(timerRef.current);
  }, [holdExpiresAt]);

  function toggleSeat(seat) {
    if (seat.effective_status !== "AVAILABLE" && !selected.includes(seat.event_seat_id)) return;
    setSelected((prev) =>
      prev.includes(seat.event_seat_id)
        ? prev.filter((s) => s !== seat.event_seat_id)
        : [...prev, seat.event_seat_id]
    );
  }

  async function holdSelected() {
    setError("");
    try {
      const { data } = await api.post("/seats/hold", { eventId, eventSeatIds: selected });
      setHoldExpiresAt(new Date(Date.now() + data.expiresInMinutes * 60000));
      loadSeats();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to hold seats");
      loadSeats();
    }
  }

  async function checkout() {
    setError("");
    try {
      const { data } = await api.post("/bookings/checkout", { eventId, eventSeatIds: selected });
      nav("/bookings", { state: { justBooked: data.booking_ref } });
    } catch (err) {
      setError(err.response?.data?.error || "Checkout failed");
      loadSeats();
    }
  }

  async function joinWaitlist(category) {
    try {
      await api.post("/waitlist/join", { eventId, category });
      alert(`Joined the ${category} waitlist. We'll email you when a seat frees up.`);
    } catch (err) {
      alert(err.response?.data?.error || "Failed to join waitlist");
    }
  }

  const rows = [...new Set(seats.map((s) => s.row_label))].sort();
  const allBooked = seats.length > 0 && seats.every((s) => s.effective_status !== "AVAILABLE");

  return (
    <div>
      <h2>Select Your Seats</h2>
      <div className="card">
        <p>🟢 Available &nbsp; 🟡 Held &nbsp; 🔴 Booked &nbsp; 🟣 Selected by you</p>
        <div className="seat-grid">
          {rows.map((row) => (
            <div className="seat-row" key={row}>
              <strong style={{ width: 20 }}>{row}</strong>
              {seats
                .filter((s) => s.row_label === row)
                .sort((a, b) => a.seat_number - b.seat_number)
                .map((seat) => {
                  const isMine = selected.includes(seat.event_seat_id);
                  const cls = isMine ? "SELECTED" : seat.effective_status;
                  return (
                    <div
                      key={seat.event_seat_id}
                      className={`seat ${cls}`}
                      title={`${row}${seat.seat_number} (${seat.category})`}
                      onClick={() => toggleSeat(seat)}
                    >
                      {seat.seat_number}
                    </div>
                  );
                })}
            </div>
          ))}
        </div>

        {error && <p className="error">{error}</p>}

        {countdown !== null && (
          <p className="success">Held — checkout within {Math.floor(countdown / 60)}:{String(countdown % 60).padStart(2, "0")}</p>
        )}

        <div style={{ marginTop: 16, display: "flex", gap: 8 }}>
          {!holdExpiresAt ? (
            <button disabled={selected.length === 0} onClick={holdSelected}>
              Hold {selected.length || ""} Seat(s)
            </button>
          ) : (
            <button onClick={checkout}>Confirm & Checkout</button>
          )}
        </div>

        {allBooked && (
          <div style={{ marginTop: 20 }}>
            <p>All seats are booked. Join the waitlist:</p>
            <button onClick={() => joinWaitlist("standard")}>Join Standard Waitlist</button>{" "}
            <button onClick={() => joinWaitlist("premium")}>Join Premium Waitlist</button>
          </div>
        )}
      </div>
    </div>
  );
}
