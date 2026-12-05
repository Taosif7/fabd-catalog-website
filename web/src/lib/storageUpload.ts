import { ref, uploadBytes, getDownloadURL } from 'firebase/storage'
import { storage } from './firebase'
import type { ImageRole } from '../types/models'

export async function uploadCatalogImage(opts: {
  catalogId: string
  imageId: string
  role: ImageRole
  file: File
}): Promise<string> {
  const folder = opts.role === 'full' ? 'full' : 'images'
  const path = `catalogs/${opts.catalogId}/${folder}/${opts.imageId}`
  const storageRef = ref(storage, path)
  const contentType = opts.file.type || 'image/jpeg'
  await uploadBytes(storageRef, opts.file, { contentType })
  return path
}

export async function getPublicUrl(path: string): Promise<string> {
  return getDownloadURL(ref(storage, path))
}
