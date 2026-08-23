import { useEffect, useState } from "react";
import api from "../api";

export default function OrganiserDashboard() {
  const [venues, setVenues] = useState([]);
  const [events, setEvents] = useState([]);
  const [form, setForm] = useState({
    venue_id: "", title: "", description: "", event_date: "", price_premium: 0, price_standard: 0,
  });
  const [error, setError] = useState("");
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [bookings, setBookings] = useState([]);
  const [revenue, setRevenue] = useState(null);

  async function loadVenues() {
    const { data } = await api.get("/venues");
    setVenues(data);
  }
  async function loadEvents() {
    const { data } = await api.get("/events");
    setEvents(data);
  }
  useEffect(() => { loadVenues(); loadEvents(); }, []);

  async function createEvent(e) {
    e.preventDefault();
    setError("");
    try {
      await api.post("/events", form);
      setForm({ venue_id: "", title: "", description: "", event_date: "", price_premium: 0, price_standard: 0 });
      loadEvents();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to create event");
    }
  }

  async function viewDetails(ev) {
    setSelectedEvent(ev);
    const [b, r] = await Promise.all([
      api.get(`/events/${ev.id}/bookings`),
      api.get(`/events/${ev.id}/revenue`),
    ]);
    setBookings(b.data);
    setRevenue(r.data);
  }

  return (
    <div>
      <h2>Organiser Dashboard</h2>
      <div className="card">
        <h3>Create Event</h3>
        <form onSubmit={createEvent}>
          <select value={form.venue_id} onChange={(e) => setForm({ ...form, venue_id: e.target.value })} required>
            <option value="">Select venue</option>
            {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
          <input placeholder="Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          <textarea placeholder="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <input type="datetime-local" value={form.event_date} onChange={(e) => setForm({ ...form, event_date: e.target.value })} required />
          <input type="number" placeholder="Premium price" value={form.price_premium} onChange={(e) => setForm({ ...form, price_premium: e.target.value })} />
          <input type="number" placeholder="Standard price" value={form.price_standard} onChange={(e) => setForm({ ...form, price_standard: e.target.value })} />
          {error && <p className="error">{error}</p>}
          <button type="submit">Create Event</button>
        </form>
      </div>

      <h3>My Events</h3>
      {events.map((ev) => (
        <div key={ev.id} className="card">
          <strong>{ev.title}</strong> — {new Date(ev.event_date).toLocaleString()}
          <div><button onClick={() => viewDetails(ev)}>View Bookings & Revenue</button></div>
        </div>
      ))}

      {selectedEvent && (
        <div className="card">
          <h3>{selectedEvent.title} — Details</h3>
          {revenue && (
            <p>
              Confirmed: {revenue.confirmed_bookings} | Revenue: ₹{revenue.total_revenue} | Cancelled: {revenue.cancelled_bookings}
            </p>
          )}
          <h4>Bookings</h4>
          {bookings.map((b) => (
            <p key={b.id}>{b.booking_ref} — {b.customer_name} ({b.customer_email}) — {b.status} — ₹{b.total_amount}</p>
          ))}
        </div>
      )}
    </div>
  );
}
