'use client';
// Customer account and security controls: view profile details, sign out everywhere, or delete account.
import { useState } from 'react';
import { api } from '../lib/api';
import { useCurrentUser } from './AppShell';

export default function AccountSettings() {
  const user = useCurrentUser();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function logoutEverywhere() {
    setError('');
    try { await api('/api/logout', {}); } catch {}
    window.location.href = '/login';
  }

  async function deleteAccount(e) {
    e.preventDefault();
    setError('');
    if (confirm.trim() !== 'DELETE') {
      setError('Type DELETE in the confirmation box to proceed.');
      return;
    }
    setBusy(true);
    try {
      await api('/api/account/delete', { password, confirm: confirm.trim() });
      window.location.href = '/login?deleted=1';
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ maxWidth: 560 }}>
      <div className="page-head">
        <div>
          <h1>Account &amp; <b>security</b></h1>
          <p className="sub">Manage your session and personal data.</p>
        </div>
      </div>

      <section className="card stack">
        <h3>Your profile</h3>
        <p className="muted" style={{ margin: 0 }}>
          <b>{user?.name || '—'}</b> · {user?.email || '—'}
        </p>
        <div>
          <button type="button" className="btn ghost" onClick={logoutEverywhere}>
            Log out on all devices
          </button>
        </div>
      </section>

      <section className="card stack">
        <h3>Delete my account</h3>
        <p className="sub" style={{ margin: 0 }}>
          This permanently removes your name, email, phone number and vehicle numbers, cancels any
          upcoming bookings to free their slots, and signs you out everywhere. Historical booking
          totals stay anonymised for parking lot records. You cannot delete your account while a
          vehicle is parked inside a lot.
        </p>
        {error && <p className="msg error">{error}</p>}
        <form className="stack" onSubmit={deleteAccount}>
          <label className="field">
            <span>Current password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              autoComplete="current-password"
              required
            />
          </label>
          <label className="field">
            <span>Type <b>DELETE</b> to confirm</span>
            <input
              type="text"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="DELETE"
              autoComplete="off"
              required
            />
          </label>
          <div>
            <button
              type="submit"
              className="btn danger"
              disabled={busy || !password || confirm.trim() !== 'DELETE'}
            >
              {busy ? 'Deleting account…' : 'Permanently delete my account'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
