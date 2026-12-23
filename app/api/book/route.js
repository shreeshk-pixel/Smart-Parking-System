// POST /api/book  {slot_id, vehicle_number, start_time, end_time}
// start_time / end_time are only stored for display on the ticket: a booking is never refused because of
// them (missing or odd values fall back to "now" -> "now + 1 hour").
// Stops double booking: locks the slot row, then checks that the slot has no active (booked/entered) booking.
import crypto from "crypto";
import { transaction } from "@/lib/db";
import { ok, fail, needCustomer, readBody, parseTime, handle } from "@/lib/server";
import { floorName } from "@/lib/floors";
import { VEHICLE, check, rateLimit } from "@/lib/security";
import { newExitCode, sealExitCode } from "@/lib/exitCode";

export const POST = handle(async (req) => {
  const [user, err] = await needCustomer();
  if (err) return err;
  // Any attempt counts (120/hour, even invalid ones); valid bookings are limited to 30/hour below
  const tries = await rateLimit(`book_try:user:${user.id}`, 120, 3600);
  if (tries) return tries;
  const b = await readBody(req);
  const slotId = parseInt(b.slot_id);
  const start = parseTime(b.start_time);
  const end = parseTime(b.end_time);
  if (!slotId || !String(b.vehicle_number || "").trim()) return fail("slot and vehicle number are required");
  const [vehicle, bad] = check(VEHICLE, String(b.vehicle_number));
  if (bad) return bad;
  // Times are for display only. Missing or unreadable times: use now -> now + 1 hour (IST).
  const istText = (ms) => new Date(ms + 330 * 60000).toISOString().slice(0, 16).replace("T", " ") + ":00+05:30";
  let startT = start || istText(Date.now());
  let endT = end;
  const t = (x) => new Date(String(x).replace(" ", "T")).getTime();
  // No end, or an end that isn't after the start: show a 1-hour slot from the start
  if (!endT || !(t(endT) > t(startT))) endT = istText(t(startT) - 330 * 60000 + 3600000);
  // The amount is always worked out here on the server from the slot's price; anything the browser
  // sends about price is ignored.
  const limited = await rateLimit(`book:user:${user.id}`, 30, 3600);
  if (limited) return limited;

  return transaction(async (db) => {
    // Lock this slot so two people can't book it at the same moment
    const slot = (await db.query(
      `SELECT s.id, s.slot_label, s.floor, s.vehicle_type, l.price_per_hour FROM slots s JOIN parking_locations l ON l.id = s.location_id
       WHERE s.id = $1 AND s.is_active = TRUE FOR UPDATE OF s`, [slotId])).rows[0];
    if (!slot) return fail("slot not found", 404);

    // A slot is taken while it has an active booking (booked or entered), whatever the dates/times say
    const clash = await db.query(
      `SELECT 1 FROM bookings WHERE slot_id = $1 AND status IN ('booked','entered') LIMIT 1`, [slotId]);
    if (clash.rows.length) return fail("slot already booked", 409);

    const hours = Math.max(1, Math.ceil((t(endT) - t(startT)) / 3600000));
    const amount = hours * Number(slot.price_per_hour);
    const row = (await db.query(
      `INSERT INTO bookings (user_id, slot_id, vehicle_number, start_time, end_time, amount, status, payment_status, qr_token, exit_code_enc)
       VALUES ($1, $2, $3, $4, $5, $6, 'booked', 'pending', $7, $8) RETURNING id`,
      // qr_token: secret behind the signed QR pass. exit_code_enc: the customer's 6-digit exit code, encrypted.
      [user.id, slotId, vehicle, startT, endT, amount, crypto.randomBytes(16).toString("hex"), sealExitCode(newExitCode())])).rows[0];
    return ok({ booking_id: row.id, amount, slot_label: slot.slot_label, floor: slot.floor,
                floor_name: floorName(slot.floor), vehicle_type: slot.vehicle_type });
  });
});
