import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage'
import { httpsCallable } from 'firebase/functions'
import { storage, functions } from './firebase'
import type { CatalogImage, ImageRole } from '../types/models'

export async function uploadCatalogImage(opts: {
  catalogId: string
  imageId: string
  role: ImageRole
  file: File
  onProgress?: (pct: number) => void
}): Promise<string> {
  const folder = opts.role === 'full' ? 'full' : 'images'
  const path = `catalogs/${opts.catalogId}/${folder}/${opts.imageId}`
  const storageRef = ref(storage, path)
  const contentType = opts.file.type || 'image/jpeg'

  await new Promise<void>((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, opts.file, { contentType })
    task.on(
      'state_changed',
      (snap) => {
        if (!opts.onProgress || snap.totalBytes <= 0) return
        opts.onProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100))
      },
      reject,
      () => resolve(),
    )
  })

  return path
}

export async function getPublicUrl(path: string): Promise<string> {
  return getDownloadURL(ref(storage, path))
}

/** Alternate folder if a Preview↔Locked move left a stale path. */
export function alternateStoragePath(path: string): string | null {
  if (path.includes('/full/')) return path.replace('/full/', '/images/')
  if (path.includes('/images/')) return path.replace('/images/', '/full/')
  return null
}

/** Resolve a download URL, trying the other folder when the stored path 404s. */
export async function getPublicUrlWithFallback(path: string): Promise<string> {
  try {
    return await getPublicUrl(path)
  } catch (err) {
    const alt = alternateStoragePath(path)
    if (!alt) throw err
    return getPublicUrl(alt)
  }
}

/** Prefer watermarked preview when present; fall back to original if wm missing. */
export async function getCatalogImageUrl(image: CatalogImage): Promise<string> {
  if (image.role === 'preview' && image.wmPath) {
    try {
      return await getPublicUrl(image.wmPath)
    } catch {
      // Watermark may not be ready yet (or failed) — use original
    }
  }
  return getPublicUrlWithFallback(image.path)
}

/** Prefer the path whose folder matches the image role (avoids stale post-move paths). */
export function pickStorageFields(
  role: ImageRole,
  local: CatalogImage,
  server?: CatalogImage,
): { path: string; wmPath?: string } {
  const folder = role === 'full' ? '/full/' : '/images/'
  const path =
    (local.path?.includes(folder) && local.path) ||
    (server?.path?.includes(folder) && server.path) ||
    local.path ||
    server?.path ||
    ''
  if (role === 'full') return { path }
  const wmPath = local.wmPath || server?.wmPath
  return wmPath ? { path, wmPath } : { path }
}

/** Rehome one image Preview↔Locked and (re)generate its watermark. */
export async function syncCatalogImageStorage(
  catalogId: string,
  imageId: string,
): Promise<CatalogImage> {
  const callable = httpsCallable<
    { catalogId: string; imageId: string },
    { ok: boolean; image: CatalogImage }
  >(functions, 'syncCatalogImageStorage')
  const result = await callable({ catalogId, imageId })
  if (!result.data.image) {
    throw new Error('Sync did not return the updated image')
  }
  return result.data.image
}
