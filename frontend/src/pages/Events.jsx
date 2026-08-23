import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api";

export default function Events() {
  const [events, setEvents] = useState([]);
  const [q, setQ] = useState("");
  const [city, setCity] = useState("");
  const [from, setFrom] = useState("");

  async function load() {
    const params = {};
    if (q) params.q = q;
    if (city) params.city = city;
    if (from) params.from = from;
    const { data } = await api.get("/events", { params });
    setEvents(data);
  }

  useEffect(() => {
    load();
  }, []);

  return (
    <div>
      <h2>Browse Events</h2>
      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
        <input placeholder="Search by title..." value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 160 }} />
        <input placeholder="City" value={city} onChange={(e) => setCity(e.target.value)} style={{ flex: 1, minWidth: 120 }} />
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ minWidth: 140 }} />
        <button onClick={load}>Search</button>
      </div>
      {events.map((ev) => (
        <div key={ev.id} className="card">
          <h3>
            <Link to={`/events/${ev.id}`}>{ev.title}</Link>
          </h3>
          <p>{ev.venue_name} — {ev.venue_city}</p>
          <p>{new Date(ev.event_date).toLocaleString()}</p>
          <p>Premium: ₹{ev.price_premium} | Standard: ₹{ev.price_standard}</p>
        </div>
      ))}
      {events.length === 0 && <p>No events found.</p>}
    </div>
  );
}
