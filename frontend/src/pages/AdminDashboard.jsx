import { useEffect, useState } from "react";
import api from "../api";

export default function AdminDashboard() {
  const [venues, setVenues] = useState([]);
  const [form, setForm] = useState({ name: "", address: "", city: "" });
  const [rows, setRows] = useState([{ row_label: "A", seatCount: 10, category: "premium" }]);
  const [error, setError] = useState("");

  async function load() {
    const { data } = await api.get("/venues");
    setVenues(data);
  }
  useEffect(() => { load(); }, []);

  function updateRow(i, field, value) {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, [field]: value } : r)));
  }
  function addRow() {
    setRows((prev) => [...prev, { row_label: "", seatCount: 10, category: "standard" }]);
  }

  async function createVenue(e) {
    e.preventDefault();
    setError("");
    try {
      await api.post("/venues", { ...form, rows });
      setForm({ name: "", address: "", city: "" });
      setRows([{ row_label: "A", seatCount: 10, category: "premium" }]);
      load();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to create venue");
    }
  }

  async function deleteVenue(id) {
    if (!confirm("Delete this venue?")) return;
    await api.delete(`/venues/${id}`);
    load();
  }

  return (
    <div>
      <h2>Admin: Venues</h2>
      <div className="card">
        <h3>Create Venue</h3>
        <form onSubmit={createVenue}>
          <input placeholder="Venue name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <input placeholder="Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <input placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />

          <h4>Seat Rows</h4>
          {rows.map((r, i) => (
            <div key={i} style={{ display: "flex", gap: 8 }}>
              <input placeholder="Row label (A)" value={r.row_label} onChange={(e) => updateRow(i, "row_label", e.target.value)} />
              <input type="number" placeholder="Seat count" value={r.seatCount} onChange={(e) => updateRow(i, "seatCount", Number(e.target.value))} />
              <select value={r.category} onChange={(e) => updateRow(i, "category", e.target.value)}>
                <option value="standard">Standard</option>
                <option value="premium">Premium</option>
              </select>
            </div>
          ))}
          <button type="button" onClick={addRow}>+ Add Row</button>
          <br /><br />
          {error && <p className="error">{error}</p>}
          <button type="submit">Create Venue</button>
        </form>
      </div>

      <h3>Existing Venues</h3>
      {venues.map((v) => (
        <div key={v.id} className="card">
          <strong>{v.name}</strong> — {v.city}
          <div><button onClick={() => deleteVenue(v.id)}>Delete</button></div>
        </div>
      ))}
    </div>
  );
}
