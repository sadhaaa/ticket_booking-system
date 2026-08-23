import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import api from "../api";

export default function EventDetail() {
  const { id } = useParams();
  const [event, setEvent] = useState(null);

  useEffect(() => {
    api.get(`/events/${id}`).then((res) => setEvent(res.data));
  }, [id]);

  if (!event) return <p>Loading...</p>;

  return (
    <div className="card">
      <h2>{event.title}</h2>
      <p>{event.description}</p>
      <p><strong>Venue:</strong> {event.venue_name}, {event.venue_city}</p>
      <p><strong>Date:</strong> {new Date(event.event_date).toLocaleString()}</p>
      <p><strong>Premium:</strong> ₹{event.price_premium} &nbsp; <strong>Standard:</strong> ₹{event.price_standard}</p>
      <Link to={`/events/${id}/seats`}>
        <button>View Seat Map & Book</button>
      </Link>
    </div>
  );
}
