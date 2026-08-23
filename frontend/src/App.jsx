import { Routes, Route, Link, Navigate } from "react-router-dom";
import { useAuth } from "./context/AuthContext.jsx";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";
import Events from "./pages/Events.jsx";
import EventDetail from "./pages/EventDetail.jsx";
import SeatMap from "./pages/SeatMap.jsx";
import Bookings from "./pages/Bookings.jsx";
import Offers from "./pages/Offers.jsx";
import AdminDashboard from "./pages/AdminDashboard.jsx";
import OrganiserDashboard from "./pages/OrganiserDashboard.jsx";

function Protected({ children, roles }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" />;
  return children;
}

export default function App() {
  const { user, logout } = useAuth();
  return (
    <div>
      <nav className="navbar">
        <Link to="/" style={{ fontWeight: "bold" }}>🎟️ TicketBooking</Link>
        <div>
          <Link to="/">Events</Link>
          {user && <Link to="/bookings">My Bookings</Link>}
          {user && <Link to="/offers">My Offers</Link>}
          {user?.role === "admin" && <Link to="/admin">Admin</Link>}
          {(user?.role === "organiser" || user?.role === "admin") && (
            <Link to="/organiser">Organiser</Link>
          )}
          {user ? (
            <>
              <span style={{ marginLeft: 16 }}>{user.name} ({user.role})</span>
              <button style={{ marginLeft: 12 }} onClick={logout}>Logout</button>
            </>
          ) : (
            <>
              <Link to="/login">Login</Link>
              <Link to="/register">Register</Link>
            </>
          )}
        </div>
      </nav>

      <div className="container">
        <Routes>
          <Route path="/" element={<Events />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/events/:id" element={<EventDetail />} />
          <Route
            path="/events/:id/seats"
            element={
              <Protected>
                <SeatMap />
              </Protected>
            }
          />
          <Route
            path="/bookings"
            element={
              <Protected>
                <Bookings />
              </Protected>
            }
          />
          <Route
            path="/offers"
            element={
              <Protected>
                <Offers />
              </Protected>
            }
          />
          <Route
            path="/admin"
            element={
              <Protected roles={["admin"]}>
                <AdminDashboard />
              </Protected>
            }
          />
          <Route
            path="/organiser"
            element={
              <Protected roles={["organiser", "admin"]}>
                <OrganiserDashboard />
              </Protected>
            }
          />
        </Routes>
      </div>
    </div>
  );
}
