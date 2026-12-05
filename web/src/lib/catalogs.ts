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
import type { Catalog, CatalogImage } from '../types/models'

function mapCatalog(id: string, data: Record<string, unknown>): Catalog {
  return {
    id,
    title: String(data.title ?? ''),
    slug: String(data.slug ?? ''),
    isFree: Boolean(data.isFree),
    priceLabel: String(data.priceLabel ?? ''),
    featured: Boolean(data.featured),
    sortOrder: Number(data.sortOrder ?? 0),
    whatsappMessage: String(data.whatsappMessage ?? ''),
    images: Array.isArray(data.images) ? (data.images as CatalogImage[]) : [],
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

function stripUndefined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as T
}

export async function saveCatalog(
  catalog: Omit<Catalog, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
): Promise<string> {
  const id = catalog.id || doc(collection(db, 'catalogs')).id
  const ref = doc(db, 'catalogs', id)
  const existing = await getDoc(ref)
  const images = catalog.images.map((img) =>
    stripUndefined({ ...img } as unknown as Record<string, unknown>),
  ) as CatalogImage[]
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
      images,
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
    images,
    updatedAt: serverTimestamp(),
  })
}

export function imagesByRole(catalog: Catalog, role: CatalogImage['role']): CatalogImage[] {
  return [...catalog.images]
    .filter((img) => img.role === role)
    .sort((a, b) => a.sortOrder - b.sortOrder)
}

export function publicImagePath(image: CatalogImage): string {
  if (image.role === 'preview' && image.wmPath) return image.wmPath
  return image.path
}
