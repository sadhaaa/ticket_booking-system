export function registerSocketHandlers(io) {
  io.on("connection", (socket) => {
    // Client joins the room for the event they're viewing, to receive live seat updates
    socket.on("join:event", (eventId) => {
      socket.join(`event:${eventId}`);
    });
    socket.on("leave:event", (eventId) => {
      socket.leave(`event:${eventId}`);
    });
    // Client joins a personal room to receive waitlist offer notifications
    socket.on("join:user", (userId) => {
      socket.join(`user:${userId}`);
    });
  });
}
