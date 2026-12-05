import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage'
import { storage } from './firebase'
import type { ImageRole } from '../types/models'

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
