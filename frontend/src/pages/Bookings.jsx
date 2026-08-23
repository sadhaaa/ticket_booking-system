import { useEffect, useState } from "react";
import api from "../api";

export default function Bookings() {
  const [bookings, setBookings] = useState([]);

  async function load() {
    const { data } = await api.get("/bookings/mine");
    setBookings(data);
  }

  useEffect(() => {
    load();
  }, []);

  async function cancel(id) {
    if (!confirm("Cancel this booking?")) return;
    await api.post(`/bookings/${id}/cancel`);
    load();
  }

  return (
    <div>
      <h2>My Bookings</h2>
      {bookings.map((b) => (
        <div key={b.id} className="card">
          <h3>{b.event_title}</h3>
          <p>{new Date(b.event_date).toLocaleString()}</p>
          <p>Ref: <strong>{b.booking_ref}</strong> — <span className="badge">{b.status}</span></p>
          <p>Total: ₹{b.total_amount}</p>
          {b.qr_data && b.status === "CONFIRMED" && (
            <img src={b.qr_data} alt="QR code" width={140} />
          )}
          {b.status === "CONFIRMED" && (
            <div>
              <button onClick={() => cancel(b.id)}>Cancel Booking</button>
            </div>
          )}
        </div>
      ))}
      {bookings.length === 0 && <p>No bookings yet.</p>}
    </div>
  );
}
