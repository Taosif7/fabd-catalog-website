import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  DragOverlay,
  useDroppable,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { getCatalog, saveCatalog } from '../../lib/catalogs'
import { getPublicUrl, uploadCatalogImage } from '../../lib/storageUpload'
import type { Catalog, CatalogImage, ImageRole } from '../../types/models'

const ROLES: ImageRole[] = ['hero', 'preview', 'full']

export function AdminCatalogEditPage() {
  const { id = '' } = useParams()
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [images, setImages] = useState<CatalogImage[]>([])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [activeId, setActiveId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  useEffect(() => {
    void (async () => {
      const item = await getCatalog(id)
      setCatalog(item)
      if (!item) return
      setImages(item.images)
      const map: Record<string, string> = {}
      await Promise.all(
        item.images.map(async (img) => {
          try {
            map[img.id] = await getPublicUrl(img.path)
          } catch {
            /* ignore missing */
          }
        }),
      )
      setUrls(map)
    })()
  }, [id])

  const byRole = useMemo(() => {
    const map: Record<ImageRole, CatalogImage[]> = { hero: [], preview: [], full: [] }
    for (const role of ROLES) {
      map[role] = images.filter((i) => i.role === role).sort((a, b) => a.sortOrder - b.sortOrder)
    }
    return map
  }, [images])

  async function persist(nextImages: CatalogImage[], patch?: Partial<Catalog>) {
    if (!catalog) return
    setBusy(true)
    setMessage(null)
    try {
      const normalized = ROLES.flatMap((role) =>
        nextImages
          .filter((i) => i.role === role)
          .map((img, index) => {
            const base = {
              id: img.id,
              path: img.path,
              role,
              sortOrder: index,
            }
            // Firestore rejects undefined; only attach wmPath for previews
            if (role === 'preview') {
              return {
                ...base,
                wmPath: img.wmPath || `catalogs/${catalog.id}/preview_wm/${img.id}.jpg`,
              }
            }
            return base
          }),
      )
      await saveCatalog({ ...catalog, ...patch, images: normalized })
      setImages(normalized)
      setCatalog({ ...catalog, ...patch, images: normalized })
      setMessage('Saved')
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  async function onUpload(files: FileList | null, role: ImageRole) {
    if (!files || !catalog) return
    setBusy(true)
    try {
      const added: CatalogImage[] = []
      for (const file of Array.from(files)) {
        const imageId = crypto.randomUUID()
        const path = await uploadCatalogImage({
          catalogId: catalog.id,
          imageId,
          role,
          file,
        })
        added.push({
          id: imageId,
          path,
          role,
          sortOrder: byRole[role].length + added.length,
        })
        urls[imageId] = await getPublicUrl(path)
      }
      setUrls({ ...urls })
      const next = [...images, ...added]
      // hero: keep only latest as hero if multiple
      const withHeroRule =
        role === 'hero'
          ? next.map((img) =>
              img.role === 'hero' && !added.some((a) => a.id === img.id)
                ? { ...img, role: 'preview' as ImageRole }
                : img,
            )
          : next
      await persist(withHeroRule)
    } finally {
      setBusy(false)
    }
  }

  function onDragEnd(event: DragEndEvent) {
    const { active, over } = event
    setActiveId(null)
    if (!over) return

    const activeImage = images.find((i) => i.id === active.id)
    if (!activeImage) return

    const overRole = (String(over.id).startsWith('bucket-')
      ? String(over.id).replace('bucket-', '')
      : images.find((i) => i.id === over.id)?.role) as ImageRole | undefined

    if (!overRole) return

    let next = [...images]
    if (activeImage.role !== overRole) {
      next = next.map((img) => (img.id === activeImage.id ? { ...img, role: overRole } : img))
      if (overRole === 'hero') {
        next = next.map((img) =>
          img.role === 'hero' && img.id !== activeImage.id ? { ...img, role: 'preview' } : img,
        )
      }
    } else if (active.id !== over.id && !String(over.id).startsWith('bucket-')) {
      const same = next.filter((i) => i.role === overRole).sort((a, b) => a.sortOrder - b.sortOrder)
      const oldIndex = same.findIndex((i) => i.id === active.id)
      const newIndex = same.findIndex((i) => i.id === over.id)
      const reordered = arrayMove(same, oldIndex, newIndex).map((img, index) => ({
        ...img,
        sortOrder: index,
      }))
      next = [...next.filter((i) => i.role !== overRole), ...reordered]
    }

    void persist(next)
  }

  if (!catalog) {
    return <p className="muted">Loading catalogue…</p>
  }

  return (
    <div className="stack">
      <div className="row">
        <Link to="/admin/catalogs">← Catalogues</Link>
        {message && <span className="muted">{message}</span>}
      </div>

      <div className="card stack">
        <label>
          Title
          <input
            value={catalog.title}
            onChange={(e) => setCatalog({ ...catalog, title: e.target.value })}
            onBlur={() => void persist(images, { title: catalog.title })}
          />
        </label>
        <div className="row">
          <label style={{ flex: 1 }}>
            Price label
            <input
              value={catalog.priceLabel}
              onChange={(e) => setCatalog({ ...catalog, priceLabel: e.target.value })}
              onBlur={() => void persist(images, { priceLabel: catalog.priceLabel })}
              placeholder="₹499"
            />
          </label>
          <label>
            <span>Free catalogue</span>
            <input
              type="checkbox"
              checked={catalog.isFree}
              onChange={(e) => {
                const isFree = e.target.checked
                setCatalog({ ...catalog, isFree })
                void persist(images, { isFree })
              }}
            />
          </label>
          <label>
            <span>Featured</span>
            <input
              type="checkbox"
              checked={catalog.featured}
              onChange={(e) => {
                const featured = e.target.checked
                setCatalog({ ...catalog, featured })
                void persist(images, { featured })
              }}
            />
          </label>
        </div>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={(e) => setActiveId(String(e.active.id))}
        onDragEnd={onDragEnd}
      >
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
          {ROLES.map((role) => (
            <Bucket
              key={role}
              role={role}
              items={byRole[role]}
              urls={urls}
              busy={busy}
              onUpload={(files) => void onUpload(files, role)}
              onRemove={(imageId) => {
                void persist(images.filter((i) => i.id !== imageId))
              }}
            />
          ))}
        </div>
        <DragOverlay>
          {activeId ? <div className="dnd-item">Moving image…</div> : null}
        </DragOverlay>
      </DndContext>
    </div>
  )
}

function Bucket({
  role,
  items,
  urls,
  busy,
  onUpload,
  onRemove,
}: {
  role: ImageRole
  items: CatalogImage[]
  urls: Record<string, string>
  busy: boolean
  onUpload: (files: FileList | null) => void
  onRemove: (id: string) => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `bucket-${role}` })
  const title =
    role === 'hero' ? 'Hero (1)' : role === 'preview' ? 'Free preview' : 'Full (locked)'

  return (
    <div
      ref={setNodeRef}
      className="bucket"
      style={{ outline: isOver ? '2px solid var(--accent)' : undefined }}
    >
      <h3>{title}</h3>
      <label className="btn secondary" style={{ display: 'inline-block', marginBottom: '0.75rem' }}>
        Upload
        <input
          hidden
          type="file"
          accept="image/*"
          multiple={role !== 'hero'}
          disabled={busy}
          onChange={(e) => onUpload(e.target.files)}
        />
      </label>
      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <div className="dnd-list">
          {items.map((img) => (
            <SortableImage key={img.id} image={img} url={urls[img.id]} onRemove={() => onRemove(img.id)} />
          ))}
        </div>
      </SortableContext>
    </div>
  )
}

function SortableImage({
  image,
  url,
  onRemove,
}: {
  image: CatalogImage
  url?: string
  onRemove: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: image.id })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  }
  return (
    <div ref={setNodeRef} style={style} className="dnd-item" {...attributes} {...listeners}>
      {url ? <img src={url} alt="" /> : <div style={{ width: 64, height: 64, background: '#ddd' }} />}
      <div style={{ flex: 1 }} className="muted">
        {image.id.slice(0, 8)}
      </div>
      <button
        type="button"
        className="danger"
        onClick={(e) => {
          e.stopPropagation()
          onRemove()
        }}
      >
        Remove
      </button>
    </div>
  )
}
