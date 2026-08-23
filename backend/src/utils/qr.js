import QRCode from "qrcode";

// Generates a QR code as a base64 data URL encoding the booking reference
export async function generateQrDataUrl(bookingRef) {
  const payload = JSON.stringify({ bookingRef, ts: Date.now() });
  return QRCode.toDataURL(payload, { errorCorrectionLevel: "M", margin: 1, width: 300 });
}
