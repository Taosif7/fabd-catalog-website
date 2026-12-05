import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { db, functions } from './firebase'
import type { Coupon, RedeemResult } from '../types/models'

function randomCode(length = 10): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')
}

export async function listCoupons(): Promise<Coupon[]> {
  const snap = await getDocs(query(collection(db, 'coupons'), orderBy('createdAt', 'desc')))
  return snap.docs.map((d) => {
    const data = d.data()
    return {
      code: d.id,
      catalogId: String(data.catalogId ?? ''),
      maxAccesses: Number(data.maxAccesses ?? 3),
      accessCount: Number(data.accessCount ?? 0),
      lastSessionId: data.lastSessionId as string | undefined,
      expiresAt: data.expiresAt,
      note: String(data.note ?? ''),
      status: (data.status as Coupon['status']) ?? 'active',
      createdBy: data.createdBy as string | undefined,
      createdAt: data.createdAt,
    }
  })
}

export async function createCoupon(input: {
  catalogId: string
  maxAccesses: number
  expiresAt: Date
  note: string
  createdBy?: string
}): Promise<string> {
  const code = randomCode(10)
  const maxAccesses = Math.max(1, Math.min(50, input.maxAccesses))
  const now = Date.now()
  const maxExpiry = now + 3 * 24 * 60 * 60 * 1000
  const expiresMs = Math.min(input.expiresAt.getTime(), maxExpiry)

  await setDoc(doc(db, 'coupons', code), {
    catalogId: input.catalogId,
    maxAccesses,
    accessCount: 0,
    expiresAt: Timestamp.fromMillis(expiresMs),
    note: input.note,
    status: 'active',
    createdBy: input.createdBy ?? null,
    createdAt: serverTimestamp(),
  })
  return code
}

export async function revokeCoupon(code: string): Promise<void> {
  await updateDoc(doc(db, 'coupons', code), { status: 'revoked' })
}

export function redeemUrl(slug: string, code: string): string {
  const origin = window.location.origin
  return `${origin}/catalog/${slug}?coupon=${encodeURIComponent(code)}`
}

export async function redeemCoupon(input: {
  code: string
  catalogId: string
  sessionId: string
}): Promise<RedeemResult> {
  const callable = httpsCallable<typeof input, RedeemResult>(functions, 'redeemCoupon')
  const result = await callable(input)
  return result.data
}

export async function requestCatalogZip(input: {
  catalogId: string
  code?: string
  sessionId: string
}): Promise<{ url: string }> {
  const callable = httpsCallable<typeof input, { url: string }>(functions, 'createCatalogZip')
  const result = await callable(input)
  return result.data
}
