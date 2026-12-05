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

/** Prefer watermarked preview when present; fall back to original if wm missing. */
export async function getCatalogImageUrl(image: CatalogImage): Promise<string> {
  if (image.role === 'preview' && image.wmPath) {
    try {
      return await getPublicUrl(image.wmPath)
    } catch {
      // Watermark may not be ready yet (or failed) — use original
    }
  }
  return getPublicUrl(image.path)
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
