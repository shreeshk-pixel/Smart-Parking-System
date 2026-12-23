// GET /api/slots?location_id=&start=&end=[&floor=LG|G|F1|F2|F3][&type=B|C]
// -> { slots: [...with available], floors: per-floor counts for the whole lot, floor_names, type_names }
import { query } from "@/lib/db";
import { ok, fail, needUser, handle } from "@/lib/server";
import { FLOORS, VEHICLE_TYPES, FLOOR_SORT_SQL, floorSummary, validFloor, validType } from "@/lib/floors";

export const dynamic = "force-dynamic";
export const GET = handle(async (req) => {
  const [, err] = await needUser();
  if (err) return err;
  const p = new URL(req.url).searchParams;
  const loc = parseInt(p.get("location_id"));
  if (!loc) return fail("location_id required");
  // start / end are accepted but not used: a slot is free unless it has an active booking (see below)
  const floor = String(p.get("floor") || "").toUpperCase();
  const type = String(p.get("type") || "").toUpperCase();
  if (floor && !validFloor(floor)) return fail("floor must be one of " + Object.keys(FLOORS).join(", "));
  if (type && !validType(type)) return fail("type must be B (bike) or C (car)");

  // Free = no active booking (booked or entered) on the slot. Booking dates/times are display only.
  const all = await query(`
    SELECT s.id, s.floor, s.vehicle_type, s.slot_no, s.slot_label,
      NOT EXISTS (SELECT 1 FROM bookings b WHERE b.slot_id = s.id AND b.status IN ('booked','entered')) AS available
    FROM slots s WHERE s.location_id = $1 AND s.is_active = TRUE
    ORDER BY ${FLOOR_SORT_SQL()}, s.vehicle_type, s.slot_no`, [loc]);
  // Counts always cover the whole lot, so the floor tabs can show numbers for every floor
  const slots = all.filter((s) => (!floor || s.floor === floor) && (!type || s.vehicle_type === type));
  return ok({ slots, floors: floorSummary(all), floor_names: FLOORS, type_names: VEHICLE_TYPES });
});
