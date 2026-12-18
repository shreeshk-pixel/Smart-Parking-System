-- Least-privilege application role for PostgreSQL / Neon.
-- Run as the database owner/admin AFTER initial schema setup (lib/setup.js) has completed.
-- Replace CHANGE_ME_STRONG_PASSWORD and smart_parking before running. Never commit real credentials.
--
-- Note: because this role cannot run DDL (CREATE TABLE / ALTER TABLE), run future schema migrations
-- with the owner connection string and use this role for the live DATABASE_URL in Vercel.

CREATE ROLE smart_parking_app LOGIN PASSWORD 'CHANGE_ME_STRONG_PASSWORD';

GRANT CONNECT ON DATABASE smart_parking TO smart_parking_app;
GRANT USAGE ON SCHEMA public TO smart_parking_app;

-- Read/write access on application tables only (no DROP, ALTER, TRUNCATE, or CREATE)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  app_meta,
  users,
  parking_locations,
  slots,
  bookings,
  rate_limits,
  otp_attempts
TO smart_parking_app;

-- Append-only audit log: application can insert and read, but cannot edit or delete entries
GRANT SELECT, INSERT ON TABLE audit_log TO smart_parking_app;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO smart_parking_app;

-- Verify effective grants
SELECT grantee, table_name, privilege_type
  FROM information_schema.role_table_grants
 WHERE grantee = 'smart_parking_app'
 ORDER BY table_name, privilege_type;
