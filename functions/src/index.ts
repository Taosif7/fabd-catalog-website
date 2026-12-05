import * as admin from 'firebase-admin'
import { onCall, HttpsError } from 'firebase-functions/v2/https'
import { onObjectFinalized } from 'firebase-functions/v2/storage'
import { setGlobalOptions } from 'firebase-functions/v2'
import sharp from 'sharp'
import archiver from 'archiver'
import { PassThrough } from 'stream'

setGlobalOptions({ region: 'asia-south1' })
admin.initializeApp()

const db = admin.firestore()
const bucket = () => admin.storage().bucket()

/** Sets admin custom claim when the signed-in phone is allowlisted in Firestore admins/{E.164}. */
export const syncAdminClaim = onCall(async (request) => {
  if (!request.auth?.uid) {
    throw new HttpsError('unauthenticated', 'Sign in required')
  }

  const phone = request.auth.token.phone_number as string | undefined
  if (!phone) {
    throw new HttpsError('failed-precondition', 'Phone auth required')
  }

  const snap = await db.collection('admins').doc(phone).get()
  const isAdmin = snap.exists

  await admin.auth().setCustomUserClaims(request.auth.uid, { admin: isAdmin })

  return { admin: isAdmin, phone }
})

type CatalogImage = {
  id: string
  path: string
  role: 'hero' | 'preview' | 'full' // hero treated as preview legacy
  sortOrder: number
  wmPath?: string
}

function isPreviewRole(role: string): boolean {
  return role === 'preview' || role === 'hero'
}

function asDate(value: admin.firestore.Timestamp | Date | undefined): Date | null {
  if (!value) return null
  if (value instanceof Date) return value
  if (typeof (value as admin.firestore.Timestamp).toDate === 'function') {
    return (value as admin.firestore.Timestamp).toDate()
  }
  return null
}

function requireAdmin(request: { auth?: { token: Record<string, unknown> } | null }) {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in required')
  }
  if (request.auth.token.admin !== true) {
    throw new HttpsError('permission-denied', 'Admin only')
  }
}

async function writeWatermark(catalogId: string, imageId: string, sourcePath: string): Promise<string> {
  const [buf] = await bucket().file(sourcePath).download()
  const tileSvg = Buffer.from(`<svg width="280" height="160" xmlns="http://www.w3.org/2000/svg">
  <rect width="280" height="160" fill="rgba(0,0,0,0.06)"/>
  <g transform="rotate(-28 140 80)" font-family="Arial, Helvetica, sans-serif" font-weight="700">
    <text x="140" y="52" text-anchor="middle" font-size="34" fill="rgba(0,0,0,0.28)">Fab D</text>
    <text x="140" y="50" text-anchor="middle" font-size="34" fill="rgba(255,255,255,0.55)">Fab D</text>
    <text x="140" y="108" text-anchor="middle" font-size="34" fill="rgba(0,0,0,0.28)">Fab D</text>
    <text x="140" y="106" text-anchor="middle" font-size="34" fill="rgba(255,255,255,0.55)">Fab D</text>
  </g>
</svg>`)

  const watermarked = await sharp(buf)
    .composite([{ input: tileSvg, gravity: 'northwest', tile: true }])
    .jpeg({ quality: 82 })
    .toBuffer()

  const wmPath = `catalogs/${catalogId}/preview_wm/${imageId}.jpg`
  await bucket().file(wmPath).save(watermarked, {
    contentType: 'image/jpeg',
    metadata: { cacheControl: 'public,max-age=31536000' },
  })
  return wmPath
}

async function copyObject(fromPath: string, toPath: string): Promise<void> {
  if (fromPath === toPath) return
  await bucket().file(fromPath).copy(bucket().file(toPath))
}

async function fileExists(path: string): Promise<boolean> {
  const [exists] = await bucket().file(path).exists()
  return exists
}

/** Find a real object for this image (handles stale Firestore paths after moves). */
async function findImageObject(
  catalogId: string,
  imageId: string,
  currentPath: string,
): Promise<string> {
  const candidates = [
    currentPath,
    `catalogs/${catalogId}/images/${imageId}`,
    `catalogs/${catalogId}/full/${imageId}`,
  ].filter(Boolean)
  const seen = new Set<string>()
  for (const path of candidates) {
    if (seen.has(path)) continue
    seen.add(path)
    if (await fileExists(path)) return path
  }
  throw new HttpsError('not-found', `Image file missing for ${imageId}`)
}

// Storage bucket is in us-east1; trigger region must match the bucket.
export const onPreviewUpload = onObjectFinalized({ region: 'us-east1' }, async (event) => {
  const object = event.data
  const filePath = object.name
  if (!filePath) return

  const match = /^catalogs\/([^/]+)\/images\/([^/]+)$/.exec(filePath)
  if (!match) return

  const [, catalogId, imageId] = match
  const wmPath = await writeWatermark(catalogId, imageId, filePath)

  const catalogRef = db.collection('catalogs').doc(catalogId)
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(catalogRef)
    if (!snap.exists) return
    const images = (snap.data()?.images as CatalogImage[] | undefined) ?? []
    const next = images.map((img) =>
      img.id === imageId && isPreviewRole(img.role) ? { ...img, wmPath } : img,
    )
    tx.update(catalogRef, { images: next })
  })
})

/**
 * After drag between Preview/Locked, rehome files and (re)generate watermarks.
 * Locked files live under full/; preview under images/ + preview_wm/.
 * Pass imageId to sync only that item (fast path for DnD).
 * Keeps the source object after copy so a stale Firestore path still resolves.
 */
export const syncCatalogImageStorage = onCall(
  { timeoutSeconds: 300, memory: '1GiB' },
  async (request) => {
    requireAdmin(request)
    const catalogId = String(request.data?.catalogId ?? '')
    const onlyImageId = request.data?.imageId ? String(request.data.imageId) : ''
    if (!catalogId) throw new HttpsError('invalid-argument', 'catalogId required')

    const catalogRef = db.collection('catalogs').doc(catalogId)
    const snap = await catalogRef.get()
    if (!snap.exists) throw new HttpsError('not-found', 'Catalogue not found')

    const images = [...((snap.data()?.images as CatalogImage[] | undefined) ?? [])]
    const indices = onlyImageId
      ? (() => {
          const idx = images.findIndex((img) => img.id === onlyImageId)
          if (idx < 0) throw new HttpsError('not-found', 'Image not found')
          return [idx]
        })()
      : images.map((_, idx) => idx)

    type Patch = { index: number; next: CatalogImage }
    const patches: Patch[] = []

    for (const i of indices) {
      const img = images[i]!
      const role = isPreviewRole(img.role) ? 'preview' : 'full'
      const foundPath = await findImageObject(catalogId, img.id, img.path)
      const targetPath =
        role === 'preview'
          ? `catalogs/${catalogId}/images/${img.id}`
          : `catalogs/${catalogId}/full/${img.id}`

      await copyObject(foundPath, targetPath)

      if (role === 'preview') {
        const wmPath = await writeWatermark(catalogId, img.id, targetPath)
        patches.push({
          index: i,
          next: {
            ...img,
            role: 'preview',
            path: targetPath,
            wmPath,
            sortOrder: img.sortOrder,
          },
        })
      } else {
        const { wmPath: _removed, ...rest } = img
        patches.push({
          index: i,
          next: {
            ...rest,
            role: 'full',
            path: targetPath,
            sortOrder: img.sortOrder,
          },
        })
      }
    }

    let updatedImage: CatalogImage | null = null

    if (patches.length > 0) {
      await db.runTransaction(async (tx) => {
        const fresh = await tx.get(catalogRef)
        if (!fresh.exists) throw new HttpsError('not-found', 'Catalogue not found')
        const latest = [...((fresh.data()?.images as CatalogImage[] | undefined) ?? [])]
        for (const patch of patches) {
          const idx = latest.findIndex((img) => img.id === patch.next.id)
          if (idx < 0) continue
          const current = latest[idx]!
          const freshRole = isPreviewRole(current.role) ? 'preview' : 'full'
          const patchRole = isPreviewRole(patch.next.role) ? 'preview' : 'full'
          // Role changed again while copying — leave storage for the next sync
          if (freshRole !== patchRole) continue

          if (freshRole === 'preview') {
            latest[idx] = {
              ...current,
              role: 'preview',
              path: patch.next.path,
              ...(patch.next.wmPath ? { wmPath: patch.next.wmPath } : {}),
            }
          } else {
            const { wmPath: _drop, ...rest } = current
            latest[idx] = {
              ...rest,
              role: 'full',
              path: patch.next.path,
            }
          }
          updatedImage = latest[idx]!
        }
        tx.update(catalogRef, {
          images: latest,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        })
      })
    }

    const finalSnap = await catalogRef.get()
    const finalImages = (finalSnap.data()?.images as CatalogImage[] | undefined) ?? []
    if (onlyImageId) {
      updatedImage = finalImages.find((img) => img.id === onlyImageId) ?? updatedImage
    }

    return { ok: true, images: finalImages, image: updatedImage }
  },
)

export const redeemCoupon = onCall(async (request) => {
  const code = String(request.data?.code ?? '').trim().toUpperCase()
  const catalogId = String(request.data?.catalogId ?? '')
  const sessionId = String(request.data?.sessionId ?? '')

  if (!code || !catalogId || !sessionId) {
    throw new HttpsError('invalid-argument', 'code, catalogId, and sessionId are required')
  }

  const couponRef = db.collection('coupons').doc(code)
  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(couponRef)
    if (!snap.exists) {
      return { ok: false as const, error: 'Key not found' }
    }
    const data = snap.data()!
    if (data.catalogId !== catalogId) {
      return { ok: false as const, error: 'Key does not match this catalogue' }
    }
    if (data.status === 'revoked') {
      return { ok: false as const, error: 'Key revoked' }
    }

    const expiresAt = asDate(data.expiresAt)
    if (expiresAt && expiresAt.getTime() < Date.now()) {
      tx.update(couponRef, { status: 'expired' })
      return { ok: false as const, error: 'Key expired' }
    }

    const maxAccesses = Number(data.maxAccesses ?? 3)
    let accessCount = Number(data.accessCount ?? 0)
    const lastSessionId = String(data.lastSessionId ?? '')

    if (accessCount >= maxAccesses && lastSessionId !== sessionId) {
      tx.update(couponRef, { status: 'exhausted' })
      return { ok: false as const, error: 'Key access limit reached' }
    }

    if (lastSessionId !== sessionId) {
      if (accessCount >= maxAccesses) {
        return { ok: false as const, error: 'Key access limit reached' }
      }
      accessCount += 1
      tx.update(couponRef, {
        accessCount,
        lastSessionId: sessionId,
        status: accessCount >= maxAccesses ? 'exhausted' : 'active',
      })
    }

    return {
      ok: true as const,
      remainingAccesses: Math.max(0, maxAccesses - accessCount),
      maxAccesses,
      expiresAt: expiresAt?.toISOString() ?? '',
      catalogId,
      sessionId,
    }
  })

  if (!result.ok) {
    return { ...result, fullImageUrls: [] as string[] }
  }

  // Unlock is valid even if signed URL generation fails; download uses createCatalogZip.
  const catalogSnap = await db.collection('catalogs').doc(catalogId).get()
  const images = (catalogSnap.data()?.images as CatalogImage[] | undefined) ?? []
  const locked = images
    .filter((i) => i.role === 'full' && i.path)
    .sort((a, b) => a.sortOrder - b.sortOrder)

  const fullImages: { id: string; url: string }[] = []
  const fullImageUrls: string[] = []
  for (const img of locked) {
    try {
      const [url] = await bucket().file(img.path).getSignedUrl({
        action: 'read',
        expires: Date.now() + 60 * 60 * 1000,
      })
      fullImages.push({ id: img.id, url })
      fullImageUrls.push(url)
    } catch (err) {
      console.error('Failed to sign full image URL', img.path, err)
    }
  }

  return { ...result, fullImages, fullImageUrls }
})

export const createCatalogZip = onCall(
  { timeoutSeconds: 300, memory: '1GiB' },
  async (request) => {
    const catalogId = String(request.data?.catalogId ?? '')
    const code = String(request.data?.code ?? '').trim().toUpperCase()
    const sessionId = String(request.data?.sessionId ?? '')

    if (!catalogId || !sessionId) {
      throw new HttpsError('invalid-argument', 'catalogId and sessionId are required')
    }

    const catalogSnap = await db.collection('catalogs').doc(catalogId).get()
    if (!catalogSnap.exists) {
      throw new HttpsError('not-found', 'Catalogue not found')
    }
    const catalog = catalogSnap.data()!
    const isFree = Boolean(catalog.isFree)

    if (!isFree) {
      if (!code) throw new HttpsError('permission-denied', 'Key required')
      const couponSnap = await db.collection('coupons').doc(code).get()
      if (!couponSnap.exists) throw new HttpsError('permission-denied', 'Invalid key')
      const coupon = couponSnap.data()!
      if (coupon.catalogId !== catalogId) {
        throw new HttpsError('permission-denied', 'Key mismatch')
      }
      if (coupon.status === 'revoked' || coupon.status === 'expired') {
        throw new HttpsError('permission-denied', 'Key not active')
      }
      const expiresAt = asDate(coupon.expiresAt)
      if (expiresAt && expiresAt.getTime() < Date.now()) {
        throw new HttpsError('permission-denied', 'Key expired')
      }
      // Must have been redeemed at least once in this or any valid session while active
      if (Number(coupon.accessCount ?? 0) < 1 && coupon.lastSessionId !== sessionId) {
        throw new HttpsError('permission-denied', 'Open the key URL before download')
      }
    }

    const images = (catalog.images as CatalogImage[] | undefined) ?? []
    const toZip = isFree
      ? images
      : images.filter((i) => i.role === 'full' || isPreviewRole(i.role))

    if (toZip.length === 0) {
      throw new HttpsError('failed-precondition', 'No images to zip')
    }

    const slug = String(catalog.slug || catalogId)
    const zipPath = `zips/${catalogId}/${sessionId}-${Date.now()}.zip`
    const zipFile = bucket().file(zipPath)
    const passthrough = new PassThrough()
    const writeStream = zipFile.createWriteStream({
      contentType: 'application/zip',
      metadata: {
        cacheControl: 'private,max-age=3600',
        contentDisposition: `attachment; filename="${slug}.zip"`,
      },
    })

    const archive = archiver('zip', { zlib: { level: 9 } })
    archive.pipe(passthrough)
    passthrough.pipe(writeStream)

    let index = 1
    for (const img of toZip.sort((a, b) => a.sortOrder - b.sortOrder)) {
      const [buf] = await bucket().file(img.path).download()
      const ext = img.path.includes('.') ? img.path.split('.').pop() : 'jpg'
      archive.append(buf, { name: `${String(index).padStart(3, '0')}-${img.role}.${ext}` })
      index += 1
    }
    await archive.finalize()

    await new Promise<void>((resolve, reject) => {
      writeStream.on('finish', () => resolve())
      writeStream.on('error', reject)
    })

    const [url] = await zipFile.getSignedUrl({
      action: 'read',
      expires: Date.now() + 30 * 60 * 1000,
    })

    return { url }
  },
)
