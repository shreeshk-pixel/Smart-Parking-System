// POST /api/account/delete  {password, confirm: "DELETE"}
// Self-service account deletion/anonymisation for logged-in parking customers.
// Requires password re-entry and explicit "DELETE" confirmation, runs inside a single transaction,
// refuses if a vehicle is currently parked inside a lot (status='entered'), cancels upcoming bookings
// so slots are freed, anonymises personal data (name, email, phone, vehicle numbers) while keeping
// historical booking counts and revenue totals intact for admin reports, revokes all sessions, and
// writes an audit log entry without storing personal details.
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { queryOne, transaction } from "@/lib/db";
import { clearSession } from "@/lib/session";
import { ok, fail, needCustomer, readBody, handle, HttpError } from "@/lib/server";
import { rateLimit, audit } from "@/lib/security";

export const POST = handle(async (req) => {
  const [user, deny] = await needCustomer();
  if (deny) return deny;

  const limited = await rateLimit(`delete_account:user:${user.id}`, 5, 900);
  if (limited) return limited;

  const b = await readBody(req);
  const password = String(b.password || "").slice(0, 200);
  const confirm = String(b.confirm || "").trim();

  if (confirm !== "DELETE") {
    return fail('Type DELETE in the confirmation box to delete your account.', 400);
  }
  if (!password) {
    return fail("Enter your current password to confirm account deletion.", 400);
  }

  const row = await queryOne(
    "SELECT id, password_hash, role FROM users WHERE id = $1",
    [user.id]
  );
  if (!row || row.role !== "user") {
    return fail("Account cannot be deleted here.", 403);
  }

  const good = await bcrypt.compare(password, row.password_hash);
  if (!good) {
    await audit(req, user, "account_delete_failed", user.id);
    return fail("Incorrect password.", 401);
  }

  const anonEmail = `deleted-${user.id}-${crypto.randomBytes(6).toString("hex")}@deleted.invalid`;

  const summary = await transaction(async (client) => {
    const active = await client.query(
      "SELECT COUNT(*)::int AS n FROM bookings WHERE user_id = $1 AND status = 'entered'",
      [user.id]
    );
    if (active.rows[0].n > 0) {
      throw new HttpError(
        "You have a vehicle currently parked inside a lot. Complete exit before deleting your account.",
        409
      );
    }

    const cancelled = await client.query(
      `UPDATE bookings
          SET status = 'cancelled', qr_token = NULL, exit_code_enc = NULL, exit_code_hash = NULL
        WHERE user_id = $1 AND status = 'booked'`,
      [user.id]
    );

    await client.query(
      "UPDATE bookings SET vehicle_number = 'REDACTED' WHERE user_id = $1",
      [user.id]
    );

    await client.query(
      `UPDATE users
          SET name = 'Deleted User',
              email = $2,
              phone = NULL,
              password_hash = '!deleted!',
              token_version = token_version + 1
        WHERE id = $1`,
      [user.id, anonEmail]
    );

    return { cancelled_bookings: cancelled.rowCount || 0 };
  });

  await audit(req, { id: user.id, email: "[deleted]" }, "account_delete", user.id, summary);
  await clearSession();
  return ok({ deleted: true, cancelled_bookings: summary.cancelled_bookings });
});
