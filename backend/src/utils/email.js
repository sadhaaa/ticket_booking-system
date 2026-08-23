import { Resend } from "resend";

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;

export async function sendEmail({ to, subject, html }) {
  if (!resend) {
    // No API key configured -- log instead of failing, useful for local dev
    console.log(`[email:mock] to=${to} subject="${subject}"`);
    return { mocked: true };
  }
  try {
    return await resend.emails.send({
      from: process.env.EMAIL_FROM,
      to,
      subject,
      html,
    });
  } catch (err) {
    console.error("Email send failed:", err.message);
    return { error: err.message };
  }
}

export function bookingConfirmationHtml({ name, bookingRef, eventTitle, seats, total }) {
  return `
    <div style="font-family: sans-serif; max-width:520px; margin:auto;">
      <h2>Booking Confirmed 🎟️</h2>
      <p>Hi ${name},</p>
      <p>Your booking for <strong>${eventTitle}</strong> is confirmed.</p>
      <p><strong>Booking Reference:</strong> ${bookingRef}</p>
      <p><strong>Seats:</strong> ${seats.join(", ")}</p>
      <p><strong>Total Paid:</strong> ${total}</p>
      <p>Your QR code is attached in-app under "My Bookings". Show it at entry.</p>
    </div>`;
}

export function waitlistOfferHtml({ name, eventTitle, minutes, link }) {
  return `
    <div style="font-family: sans-serif; max-width:520px; margin:auto;">
      <h2>A seat opened up! 🎉</h2>
      <p>Hi ${name},</p>
      <p>A seat for <strong>${eventTitle}</strong> is now available for you from the waitlist.</p>
      <p>You have <strong>${minutes} minutes</strong> to accept this offer before it passes to the next person in line.</p>
      <p><a href="${link}" style="display:inline-block; background:#4f46e5; color:white; padding:10px 18px; border-radius:6px; text-decoration:none;">Complete your booking</a></p>
      <p style="font-size:12px; color:#666;">Or copy this link: ${link}</p>
    </div>`;
}
