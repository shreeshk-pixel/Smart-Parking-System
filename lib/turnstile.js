// Optional Cloudflare Turnstile server-side verification.
// Disabled unless TURNSTILE_SECRET_KEY is set, so local dev and deployments without Turnstile keep working.
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export function isTurnstileEnabled() {
  return Boolean((process.env.TURNSTILE_SECRET_KEY || "").trim());
}

// Verify a Turnstile token against Cloudflare's siteverify endpoint.
// Returns { ok: true } when Turnstile is disabled or the token is valid,
// or { ok: false, error } when verification fails.
export async function verifyTurnstile(token, remoteIp) {
  const secret = (process.env.TURNSTILE_SECRET_KEY || "").trim();
  if (!secret) return { ok: true };

  const response = String(token || "").trim();
  if (!response || response.length > 2048) {
    return { ok: false, error: "Please complete the verification check." };
  }

  try {
    const body = new URLSearchParams({ secret, response });
    if (remoteIp && remoteIp !== "unknown") body.set("remoteip", remoteIp);

    const res = await fetch(VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { ok: false, error: "Verification service unavailable. Please try again." };
    const data = await res.json();
    if (data?.success === true) return { ok: true };
    return { ok: false, error: "Verification check failed. Please try again." };
  } catch {
    return { ok: false, error: "Verification check timed out. Please try again." };
  }
}
