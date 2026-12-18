'use client';
// Login form. Admins go to the dashboard, everyone else to the map (or back to the page they asked for).
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api, prefetchApi } from '../../../lib/api';
import ThemeToggle from '../../../components/ThemeToggle';
import TurnstileWidget, { TURNSTILE_CONFIGURED } from '../../../components/TurnstileWidget';

// Only same-site paths are allowed after login (no "//evil.com", "/\\evil.com" or "https://..."),
// and only paths that belong to the role. The server tells us the role's home and page prefixes, so
// the admin page names are not in this (public) page's code.
function safeNext(next, areas) {
  if (!next || !/^\/[A-Za-z0-9\-_/?=&.%]*$/.test(next) || next.startsWith('//')) return null;
  try {
    const u = new URL(next, window.location.origin);
    if (u.origin !== window.location.origin) return null;
    if (!(areas || []).some((a) => (a === '/' ? u.pathname === '/' : u.pathname === a || u.pathname.startsWith(a + '/')))) return null;
    return u.pathname + u.search;
  } catch { return null; }
}

function LoginForm() {
  const params = useSearchParams();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [resetKey, setResetKey] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const payload = TURNSTILE_CONFIGURED ? { email, password, turnstileToken } : { email, password };
      const user = await api('/api/login', payload);
      const next = params.get('next');
      const target = safeNext(next, user.areas) || user.home;
      // Start loading the landing page's data now, and switch pages without a full reload
      if (target === user.home && user.home_api) prefetchApi(user.home_api).catch(() => {});
      router.replace(target);
    } catch (err) {
      setError(err.message);
      setBusy(false);
      if (TURNSTILE_CONFIGURED) { setTurnstileToken(''); setResetKey((k) => k + 1); }
    }
  }
  return (
    <div className="auth-card">
      <div className="auth-top"><ThemeToggle /></div>
      <h2>Welcome <b>back</b></h2>
      <p className="sub">Log in to see the parking map and book a slot.</p>
      {error && <p className="msg error">{error}</p>}
      {params.get('registered') && <p className="msg success">Account ready. Please log in.</p>}
      {params.get('deleted') && <p className="msg success">Your account has been deleted and your personal details have been removed.</p>}
      <form className="stack" onSubmit={submit}>
        <label className="field"><span>Email</span><input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" required autoFocus /></label>
        <label className="field"><span>Password</span><input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Your password" required /></label>
        <TurnstileWidget onToken={setTurnstileToken} resetKey={resetKey} />
        <button className="btn cta" type="submit" disabled={busy || (TURNSTILE_CONFIGURED && !turnstileToken)}>{busy ? 'Logging in…' : 'Log in'}</button>
      </form>
      <p className="muted">New here? <Link href="/register"><b>Create an account</b></Link></p>
    </div>
  );
}

export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>;
}
