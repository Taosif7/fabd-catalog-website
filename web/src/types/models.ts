export type ImageRole = 'hero' | 'preview' | 'full'

export interface CatalogImage {
  id: string
  path: string
  role: ImageRole
  sortOrder: number
  /** Watermarked path for preview role (filled by Cloud Function) */
  wmPath?: string
}

export interface Catalog {
  id: string
  title: string
  slug: string
  isFree: boolean
  priceLabel: string
  featured: boolean
  sortOrder: number
  whatsappMessage: string
  images: CatalogImage[]
  createdAt?: unknown
  updatedAt?: unknown
}

export type CouponStatus = 'active' | 'revoked' | 'exhausted' | 'expired'

export interface Coupon {
  code: string
  catalogId: string
  maxAccesses: number
  accessCount: number
  lastSessionId?: string
  expiresAt: unknown
  note: string
  status: CouponStatus
  createdBy?: string
  createdAt?: unknown
}

export interface RedeemResult {
  ok: boolean
  remainingAccesses: number
  maxAccesses: number
  expiresAt: string
  catalogId: string
  sessionId: string
  fullImageUrls: string[]
  error?: string
}

export interface AnalyticsDaily {
  catalogViews: number
  unlockTaps: number
  couponRedeems: number
  downloads: number
}
