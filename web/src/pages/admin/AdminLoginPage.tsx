import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAdminAuth } from '../../hooks/useAdminAuth'

export function AdminLoginPage() {
  const authState = useAdminAuth()
  const [phone, setPhone] = useState('')
  const [otp, setOtp] = useState('')
  const [busy, setBusy] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  if (!authState.loading && authState.isAdmin) {
    return <Navigate to="/admin" replace />
  }

  async function onSend() {
    setBusy(true)
    setLocalError(null)
    try {
      await authState.sendOtp(phone)
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : 'Failed to send OTP')
    } finally {
      setBusy(false)
    }
  }

  async function onConfirm() {
    setBusy(true)
    setLocalError(null)
    try {
      await authState.confirmOtp(otp)
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : 'Invalid OTP')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="shell" style={{ maxWidth: 420 }}>
      <header className="topbar">
        <div className="brand">Fab D Admin</div>
      </header>
      <div className="card stack">
        <h1 style={{ margin: 0, fontSize: '1.2rem' }}>Phone login</h1>
        <p className="muted" style={{ margin: 0 }}>
          Only allowlisted numbers can open the dashboard.
        </p>
        <label>
          Phone
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="9876543210"
            inputMode="tel"
          />
        </label>
        {!authState.hasPendingOtp ? (
          <button type="button" disabled={busy || !phone} onClick={() => void onSend()}>
            {busy ? 'Sending…' : 'Send OTP'}
          </button>
        ) : (
          <>
            <label>
              OTP
              <input value={otp} onChange={(e) => setOtp(e.target.value)} inputMode="numeric" />
            </label>
            <button type="button" disabled={busy || !otp} onClick={() => void onConfirm()}>
              {busy ? 'Verifying…' : 'Verify & enter'}
            </button>
          </>
        )}
        {(localError || authState.error) && (
          <p className="error">{localError || authState.error}</p>
        )}
        <div id="recaptcha-container" />
      </div>
    </div>
  )
}
