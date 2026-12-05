import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  setDoc,
  deleteDoc,
  updateDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore'
import { db } from './firebase'
import type { Catalog, CatalogImage, ImageRole } from '../types/models'

function normalizeRole(role: unknown): ImageRole {
  // Legacy "hero" bucket → preview (first preview is hero in UI)
  if (role === 'full') return 'full'
  return 'preview'
}

function normalizeImage(raw: CatalogImage): CatalogImage {
  return {
    id: raw.id,
    path: raw.path,
    role: normalizeRole(raw.role),
    sortOrder: Number(raw.sortOrder ?? 0),
    ...(raw.wmPath ? { wmPath: raw.wmPath } : {}),
  }
}

function mapCatalog(id: string, data: Record<string, unknown>): Catalog {
  const images = Array.isArray(data.images)
    ? (data.images as CatalogImage[]).map(normalizeImage)
    : []
  return {
    id,
    title: String(data.title ?? ''),
    slug: String(data.slug ?? ''),
    isFree: Boolean(data.isFree),
    priceLabel: String(data.priceLabel ?? ''),
    featured: Boolean(data.featured),
    sortOrder: Number(data.sortOrder ?? 0),
    whatsappMessage: String(data.whatsappMessage ?? ''),
    images,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  }
}

export async function listCatalogs(): Promise<Catalog[]> {
  const snap = await getDocs(query(collection(db, 'catalogs'), orderBy('sortOrder', 'asc')))
  return snap.docs.map((d) => mapCatalog(d.id, d.data()))
}

export async function getCatalog(id: string): Promise<Catalog | null> {
  const snap = await getDoc(doc(db, 'catalogs', id))
  if (!snap.exists()) return null
  return mapCatalog(snap.id, snap.data())
}

export async function getCatalogBySlug(slug: string): Promise<Catalog | null> {
  const all = await listCatalogs()
  return all.find((c) => c.slug === slug) ?? null
}

export function slugify(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function sanitizeImage(img: CatalogImage): CatalogImage {
  const out: CatalogImage = {
    id: img.id,
    path: img.path,
    role: normalizeRole(img.role),
    sortOrder: img.sortOrder,
  }
  if (img.wmPath) {
    out.wmPath = img.wmPath
  }
  return out
}

export async function saveCatalog(
  catalog: Omit<Catalog, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
): Promise<string> {
  const id = catalog.id || doc(collection(db, 'catalogs')).id
  const ref = doc(db, 'catalogs', id)
  const existing = await getDoc(ref)
  await setDoc(
    ref,
    {
      title: catalog.title,
      slug: catalog.slug || slugify(catalog.title),
      isFree: catalog.isFree,
      priceLabel: catalog.priceLabel ?? '',
      featured: catalog.featured,
      sortOrder: catalog.sortOrder,
      whatsappMessage: catalog.whatsappMessage ?? '',
      images: catalog.images.map(sanitizeImage),
      updatedAt: serverTimestamp(),
      ...(existing.exists() ? {} : { createdAt: serverTimestamp() }),
    },
    { merge: true },
  )
  return id
}

export async function deleteCatalog(id: string): Promise<void> {
  await deleteDoc(doc(db, 'catalogs', id))
}

export async function reorderCatalogs(orderedIds: string[]): Promise<void> {
  const batch = writeBatch(db)
  orderedIds.forEach((id, index) => {
    batch.update(doc(db, 'catalogs', id), { sortOrder: index, updatedAt: serverTimestamp() })
  })
  await batch.commit()
}

export async function updateCatalogImages(id: string, images: CatalogImage[]): Promise<void> {
  await updateDoc(doc(db, 'catalogs', id), {
    images: images.map(sanitizeImage),
    updatedAt: serverTimestamp(),
  })
}

export function imagesByRole(catalog: Catalog, role: ImageRole): CatalogImage[] {
  return [...catalog.images]
    .filter((img) => normalizeRole(img.role) === role)
    .sort((a, b) => a.sortOrder - b.sortOrder)
}

/** Preview gallery images (ordered). First item is the hero. */
export function getPreviewImages(catalog: Catalog): CatalogImage[] {
  return imagesByRole(catalog, 'preview')
}

export function getHeroImage(catalog: Catalog): CatalogImage | undefined {
  return getPreviewImages(catalog)[0]
}

export function getLockedImages(catalog: Catalog): CatalogImage[] {
  return imagesByRole(catalog, 'full')
}

export function publicImagePath(image: CatalogImage): string {
  if (normalizeRole(image.role) === 'preview' && image.wmPath) return image.wmPath
  return image.path
}
