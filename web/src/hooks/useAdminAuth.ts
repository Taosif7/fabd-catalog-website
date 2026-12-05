import { useEffect, useState } from 'react'
import {
  onAuthStateChanged,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signOut,
  type ConfirmationResult,
  type User,
} from 'firebase/auth'
import { httpsCallable } from 'firebase/functions'
import { auth, functions } from '../lib/firebase'

function toE164India(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (digits.startsWith('91') && digits.length === 12) return `+${digits}`
  if (digits.length === 10) return `+91${digits}`
  if (phone.startsWith('+')) return phone
  return `+${digits}`
}

async function syncAdminClaimAndRefresh(user: User): Promise<boolean> {
  const sync = httpsCallable(functions, 'syncAdminClaim')
  const result = await sync({})
  const data = result.data as { admin?: boolean }
  await user.getIdToken(true)
  const token = await user.getIdTokenResult(true)
  return Boolean(data.admin || token.claims.admin === true)
}

export function useAdminAuth() {
  const [user, setUser] = useState<User | null>(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [loading, setLoading] = useState(true)
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (next) => {
      setUser(next)
      if (!next?.phoneNumber) {
        setIsAdmin(false)
        setLoading(false)
        return
      }
      try {
        const token = await next.getIdTokenResult()
        if (token.claims.admin === true) {
          setIsAdmin(true)
        } else {
          const ok = await syncAdminClaimAndRefresh(next)
          if (!ok) {
            await signOut(auth)
            setIsAdmin(false)
          } else {
            setIsAdmin(true)
          }
        }
      } catch {
        setIsAdmin(false)
      } finally {
        setLoading(false)
      }
    })
    return unsub
  }, [])

  async function sendOtp(phoneInput: string): Promise<void> {
    setError(null)
    const phone = toE164India(phoneInput)
    const container = document.getElementById('recaptcha-container')
    if (!container) throw new Error('Missing reCAPTCHA container')

    container.innerHTML = ''
    const verifier = new RecaptchaVerifier(auth, 'recaptcha-container', { size: 'invisible' })
    const result = await signInWithPhoneNumber(auth, phone, verifier)
    setConfirmation(result)
  }

  async function confirmOtp(code: string): Promise<void> {
    setError(null)
    if (!confirmation) throw new Error('Send OTP first')
    const cred = await confirmation.confirm(code)
    const ok = await syncAdminClaimAndRefresh(cred.user)
    if (!ok) {
      await signOut(auth)
      setIsAdmin(false)
      throw new Error('This phone is not an admin. Add it under Firestore admins.')
    }
    setIsAdmin(true)
  }

  async function logout(): Promise<void> {
    await signOut(auth)
    setIsAdmin(false)
  }

  return {
    user,
    isAdmin,
    loading,
    error,
    setError,
    sendOtp,
    confirmOtp,
    logout,
    hasPendingOtp: Boolean(confirmation),
  }
}
