import { useEffect, useMemo, useRef, useState } from 'react'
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
import {
  getPublicUrl,
  getPublicUrlWithFallback,
  pickStorageFields,
  syncCatalogImageStorage,
  uploadCatalogImage,
} from '../../lib/storageUpload'
import type { Catalog, CatalogImage, ImageRole } from '../../types/models'
import { ImageViewer, type ViewerImage } from '../../components/ImageViewer'

const ROLES: ImageRole[] = ['preview', 'full']

type UploadState = {
  status: 'uploading' | 'saving' | 'done' | 'error'
  progress: number
  error?: string
  localUrl?: string
  fileName?: string
}

export function AdminCatalogEditPage() {
  const { id = '' } = useParams()
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [images, setImages] = useState<CatalogImage[]>([])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [uploads, setUploads] = useState<Record<string, UploadState>>({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [syncingIds, setSyncingIds] = useState<Set<string>>(() => new Set())
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const [viewerIndex, setViewerIndex] = useState<number | null>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  function markSyncing(imageId: string, on: boolean) {
    setSyncingIds((prev) => {
      const next = new Set(prev)
      if (on) next.add(imageId)
      else next.delete(imageId)
      return next
    })
  }

  useEffect(() => {
    void (async () => {
      setLoading(true)
      setLoadError(null)
      try {
        const item = await getCatalog(id)
        setCatalog(item)
        if (!item) {
          setLoadError('Catalogue not found')
          return
        }
        setImages(item.images)
        const map: Record<string, string> = {}
        const toHeal: CatalogImage[] = []
        await Promise.all(
          item.images.map(async (img) => {
            if (!img.path) {
              toHeal.push(img)
              return
            }
            const folder = img.role === 'full' ? '/full/' : '/images/'
            const folderMismatch = !img.path.includes(folder)
            try {
              map[img.id] = await getPublicUrl(img.path)
              if (folderMismatch) toHeal.push(img)
            } catch {
              try {
                map[img.id] = await getPublicUrlWithFallback(img.path)
              } catch {
                /* still missing */
              }
              toHeal.push(img)
            }
          }),
        )
        setUrls(map)

        // Heal stale paths left by concurrent Preview↔Locked saves
        if (toHeal.length > 0) {
          void (async () => {
            for (const img of toHeal) {
              try {
                markSyncing(img.id, true)
                const updated = await syncCatalogImageStorage(item.id, img.id)
                setImages((prev) => prev.map((row) => (row.id === updated.id ? updated : row)))
                setCatalog((prev) =>
                  prev
                    ? {
                        ...prev,
                        images: prev.images.map((row) => (row.id === updated.id ? updated : row)),
                      }
                    : prev,
                )
                try {
                  const url = await getPublicUrlWithFallback(updated.path)
                  setUrls((prev) => ({ ...prev, [updated.id]: url }))
                } catch {
                  /* ignore */
                }
              } catch {
                /* ignore heal errors */
              } finally {
                markSyncing(img.id, false)
              }
            }
          })()
        }
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : 'Failed to load catalogue')
      } finally {
        setLoading(false)
      }
    })()
  }, [id])

  const byRole = useMemo(() => {
    const map: Record<ImageRole, CatalogImage[]> = { preview: [], full: [] }
    for (const role of ROLES) {
      map[role] = images.filter((i) => i.role === role).sort((a, b) => a.sortOrder - b.sortOrder)
    }
    return map
  }, [images])

  const viewerImages: ViewerImage[] = useMemo(() => {
    const ordered = [...byRole.preview, ...byRole.full]
    const items: ViewerImage[] = []
    ordered.forEach((img, index) => {
      const url = urls[img.id]
      if (!url) return
      items.push({
        id: img.id,
        url,
        alt:
          img.role === 'preview' && index === 0
            ? 'Hero'
            : img.role === 'preview'
              ? 'Preview'
              : 'Locked',
      })
    })
    return items
  }, [byRole, urls])

  const uploadingCount = Object.values(uploads).filter(
    (u) => u.status === 'uploading' || u.status === 'saving',
  ).length

  function patchUpload(imageId: string, patch: Partial<UploadState>) {
    setUploads((prev) => ({
      ...prev,
      [imageId]: { ...(prev[imageId] || { status: 'uploading', progress: 0 }), ...patch },
    }))
  }

  async function persist(
    nextImages: CatalogImage[],
    patch?: Partial<Catalog>,
    opts?: { quiet?: boolean },
  ) {
    if (!catalog) return
    const quiet = opts?.quiet === true
    if (!quiet) {
      setBusy(true)
      setStatusMsg('Saving…')
    }
    try {
      // Merge storage paths from server so a concurrent sync isn't overwritten
      const latest = await getCatalog(catalog.id)
      const serverById = Object.fromEntries((latest?.images ?? []).map((img) => [img.id, img]))

      const normalized = ROLES.flatMap((role) =>
        nextImages
          .filter((i) => i.role === role)
          .map((img, index) => {
            const fields = pickStorageFields(role, img, serverById[img.id])
            return {
              id: img.id,
              role,
              sortOrder: index,
              path: fields.path,
              ...(fields.wmPath ? { wmPath: fields.wmPath } : {}),
            }
          }),
      )
      await saveCatalog({ ...catalog, ...patch, images: normalized })
      setImages(normalized)
      setCatalog({ ...catalog, ...patch, images: normalized })
      if (!quiet) {
        setStatusMsg('Saved')
        window.setTimeout(() => setStatusMsg(null), 2000)
      }
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : 'Save failed')
      throw e
    } finally {
      if (!quiet) setBusy(false)
    }
  }

  async function onUpload(files: FileList | null, role: ImageRole, inputEl: HTMLInputElement | null) {
    if (!files?.length || !catalog) return
    const fileList = Array.from(files)
    if (inputEl) inputEl.value = ''

    setBusy(true)
    setStatusMsg(`Uploading ${fileList.length} image${fileList.length > 1 ? 's' : ''}…`)

    const successful: CatalogImage[] = []
    const baseImages = images
    let roleCount = byRole[role].length

    for (const file of fileList) {
      const imageId = crypto.randomUUID()
      const localUrl = URL.createObjectURL(file)
      const pending: CatalogImage = {
        id: imageId,
        path: '',
        role,
        sortOrder: roleCount,
      }
      roleCount += 1

      setImages((prev) => [...prev, pending])
      setUrls((prev) => ({ ...prev, [imageId]: localUrl }))
      patchUpload(imageId, {
        status: 'uploading',
        progress: 0,
        localUrl,
        fileName: file.name,
      })

      try {
        const path = await uploadCatalogImage({
          catalogId: catalog.id,
          imageId,
          role,
          file,
          onProgress: (pct) => patchUpload(imageId, { progress: pct, status: 'uploading' }),
        })
        pending.path = path
        successful.push({ ...pending, path })
        patchUpload(imageId, { status: 'saving', progress: 100 })

        try {
          const remoteUrl = await getPublicUrl(path)
          setUrls((prev) => ({ ...prev, [imageId]: remoteUrl }))
          URL.revokeObjectURL(localUrl)
        } catch {
          // keep local blob preview
        }
      } catch (e) {
        patchUpload(imageId, {
          status: 'error',
          error: e instanceof Error ? e.message : 'Upload failed',
        })
        setImages((prev) => prev.filter((img) => img.id !== imageId))
        URL.revokeObjectURL(localUrl)
      }
    }

    try {
      if (successful.length === 0) {
        setStatusMsg('Upload failed')
        return
      }

      const next = [
        ...baseImages.filter((img) => !successful.some((s) => s.id === img.id)),
        ...successful,
      ]

      await persist(next)
      for (const item of successful) {
        patchUpload(item.id, { status: 'done', progress: 100 })
      }
      window.setTimeout(() => {
        setUploads((prev) => {
          const nextState = { ...prev }
          for (const item of successful) {
            if (nextState[item.id]?.status === 'done') delete nextState[item.id]
          }
          return nextState
        })
      }, 1200)
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : 'Save failed after upload')
    } finally {
      setBusy(false)
    }
  }

  async function onDragEnd(event: DragEndEvent) {
    const { active, over } = event
    setActiveId(null)
    if (!over || busy || uploadingCount > 0 || !catalog) return

    const imageId = String(active.id)
    if (syncingIds.has(imageId)) return

    const activeImage = images.find((i) => i.id === imageId)
    if (!activeImage || !activeImage.path) return

    const overRole = (String(over.id).startsWith('bucket-')
      ? String(over.id).replace('bucket-', '')
      : images.find((i) => i.id === over.id)?.role) as ImageRole | undefined

    if (!overRole) return

    let next = [...images]
    const roleChanged = activeImage.role !== overRole
    if (roleChanged) {
      next = next.map((img) =>
        img.id === activeImage.id
          ? {
              ...img,
              role: overRole,
              // Clear stale watermark when leaving preview; regenerate after sync
              ...(overRole === 'full' ? { wmPath: undefined } : {}),
            }
          : img,
      )
    } else if (active.id !== over.id && !String(over.id).startsWith('bucket-')) {
      const same = next.filter((i) => i.role === overRole).sort((a, b) => a.sortOrder - b.sortOrder)
      const oldIndex = same.findIndex((i) => i.id === active.id)
      const newIndex = same.findIndex((i) => i.id === over.id)
      const reordered = arrayMove(same, oldIndex, newIndex).map((img, index) => ({
        ...img,
        sortOrder: index,
      }))
      next = [...next.filter((i) => i.role !== overRole), ...reordered]
    } else {
      return
    }

    if (roleChanged) {
      markSyncing(imageId, true)
      setStatusMsg('Updating that image…')
      try {
        await persist(next, undefined, { quiet: true })
        const updated = await syncCatalogImageStorage(catalog.id, imageId)
        setImages((prev) => prev.map((img) => (img.id === updated.id ? updated : img)))
        setCatalog((prev) =>
          prev
            ? { ...prev, images: prev.images.map((img) => (img.id === updated.id ? updated : img)) }
            : prev,
        )
        try {
          const url = await getPublicUrlWithFallback(updated.path)
          setUrls((prev) => ({ ...prev, [updated.id]: url }))
        } catch {
          /* ignore */
        }
        setStatusMsg('Updated')
        window.setTimeout(() => setStatusMsg(null), 2000)
      } catch (e) {
        setStatusMsg(e instanceof Error ? e.message : 'Failed to update image role')
      } finally {
        markSyncing(imageId, false)
      }
      return
    }

    try {
      await persist(next)
    } catch {
      /* persist already set statusMsg */
    }
  }

  if (loading) {
    return (
      <div className="stack">
        <div className="status-bar">
          <span className="spinner" aria-hidden />
          Loading catalogue…
        </div>
        <div className="card skeleton-block" />
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="bucket skeleton-block" style={{ minHeight: 180 }} />
          <div className="bucket skeleton-block" style={{ minHeight: 180 }} />
        </div>
      </div>
    )
  }

  if (!catalog) {
    return (
      <div className="stack">
        <Link to="/admin/catalogs">← Catalogues</Link>
        <p className="error">{loadError || 'Catalogue not found'}</p>
      </div>
    )
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <Link to="/admin/catalogs">← Catalogues</Link>
        {(busy || statusMsg || uploadingCount > 0 || syncingIds.size > 0) && (
          <div className={`status-bar ${statusMsg?.toLowerCase().includes('fail') ? 'error' : ''}`}>
            {(busy || uploadingCount > 0 || syncingIds.size > 0) && (
              <span className="spinner" aria-hidden />
            )}
            <span>
              {uploadingCount > 0
                ? `Uploading ${uploadingCount}…`
                : syncingIds.size > 0
                  ? statusMsg || `Updating ${syncingIds.size} image${syncingIds.size > 1 ? 's' : ''}…`
                  : statusMsg || 'Working…'}
            </span>
          </div>
        )}
      </div>

      <div className="card stack">
        <label>
          Title
          <input
            value={catalog.title}
            disabled={busy}
            onChange={(e) => setCatalog({ ...catalog, title: e.target.value })}
            onBlur={() => void persist(images, { title: catalog.title })}
          />
        </label>
        <div className="row">
          <label style={{ flex: 1 }}>
            Price label
            <input
              value={catalog.priceLabel}
              disabled={busy}
              onChange={(e) => setCatalog({ ...catalog, priceLabel: e.target.value })}
              onBlur={() => void persist(images, { priceLabel: catalog.priceLabel })}
              placeholder="₹499"
            />
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              checked={catalog.isFree}
              disabled={busy}
              onChange={(e) => {
                const isFree = e.target.checked
                setCatalog({ ...catalog, isFree })
                void persist(images, { isFree })
              }}
            />
            Free catalogue
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              checked={catalog.featured}
              disabled={busy}
              onChange={(e) => {
                const featured = e.target.checked
                setCatalog({ ...catalog, featured })
                void persist(images, { featured })
              }}
            />
            Featured
          </label>
        </div>
        <p className="muted" style={{ margin: 0 }}>
          First image in Preview is the hero on the public site. Drag to reorder.
        </p>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={(e) => setActiveId(String(e.active.id))}
        onDragEnd={onDragEnd}
      >
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
          {ROLES.map((role) => (
            <Bucket
              key={role}
              role={role}
              items={byRole[role]}
              urls={urls}
              uploads={uploads}
              syncingIds={syncingIds}
              busy={busy || uploadingCount > 0}
              hide={catalog.isFree && role === 'full'}
              onUpload={(files, input) => void onUpload(files, role, input)}
              onOpen={(imageId) => {
                const idx = viewerImages.findIndex((v) => v.id === imageId)
                if (idx >= 0) setViewerIndex(idx)
              }}
              onRemove={(imageId) => {
                if (busy || uploadingCount > 0 || syncingIds.has(imageId)) return
                void persist(images.filter((i) => i.id !== imageId))
              }}
            />
          ))}
        </div>
        <DragOverlay>
          {activeId ? <div className="dnd-item">Moving image…</div> : null}
        </DragOverlay>
      </DndContext>

      {viewerIndex !== null && (
        <ImageViewer
          images={viewerImages}
          index={viewerIndex}
          onClose={() => setViewerIndex(null)}
          onIndexChange={setViewerIndex}
        />
      )}
    </div>
  )
}

function Bucket({
  role,
  items,
  urls,
  uploads,
  syncingIds,
  busy,
  hide,
  onUpload,
  onRemove,
  onOpen,
}: {
  role: ImageRole
  items: CatalogImage[]
  urls: Record<string, string>
  uploads: Record<string, UploadState>
  syncingIds: Set<string>
  busy: boolean
  hide?: boolean
  onUpload: (files: FileList | null, input: HTMLInputElement | null) => void
  onRemove: (id: string) => void
  onOpen: (id: string) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const { setNodeRef, isOver } = useDroppable({ id: `bucket-${role}` })
  if (hide) return null

  const title = role === 'preview' ? 'Preview' : 'Locked'
  const hint =
    role === 'preview'
      ? 'Public free images. First item = hero.'
      : 'Shown only after key unlock / download.'

  return (
    <div ref={setNodeRef} className={`bucket ${isOver ? 'bucket-over' : ''}`}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: '0.35rem' }}>
        <h3 style={{ margin: 0 }}>{title}</h3>
        <span className="muted">{items.length}</span>
      </div>
      <p className="muted" style={{ margin: '0 0 0.75rem', fontSize: '0.85rem' }}>
        {hint}
      </p>
      <label className={`btn secondary upload-btn ${busy ? 'is-disabled' : ''}`}>
        {busy ? 'Please wait…' : 'Upload images'}
        <input
          ref={inputRef}
          hidden
          type="file"
          accept="image/*"
          multiple
          disabled={busy}
          onChange={(e) => onUpload(e.target.files, inputRef.current)}
        />
      </label>
      {items.length === 0 && <p className="muted empty-hint">No images yet.</p>}
      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <div className="dnd-list">
          {items.map((img, index) => (
            <SortableImage
              key={img.id}
              image={img}
              url={urls[img.id]}
              upload={uploads[img.id]}
              busy={busy}
              syncing={syncingIds.has(img.id)}
              isHero={role === 'preview' && index === 0}
              onOpen={() => onOpen(img.id)}
              onRemove={() => onRemove(img.id)}
            />
          ))}
        </div>
      </SortableContext>
    </div>
  )
}

function SortableImage({
  image,
  url,
  upload,
  busy,
  syncing,
  isHero,
  onRemove,
  onOpen,
}: {
  image: CatalogImage
  url?: string
  upload?: UploadState
  busy: boolean
  syncing: boolean
  isHero?: boolean
  onRemove: () => void
  onOpen: () => void
}) {
  const inFlight = upload?.status === 'uploading' || upload?.status === 'saving'
  const locked = busy || syncing || inFlight
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: image.id,
    disabled: locked,
  })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  }
  const label = upload?.fileName || image.id.slice(0, 8)

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`dnd-item ${inFlight || syncing ? 'is-uploading' : ''}`}
      {...attributes}
      {...listeners}
    >
      <button
        type="button"
        className="thumb-wrap thumb-button"
        onClick={(e) => {
          e.stopPropagation()
          if (url && !inFlight && !syncing) onOpen()
        }}
      >
        {url ? <img src={url} alt={label} /> : <div className="thumb-placeholder" />}
        {(inFlight || syncing) && (
          <div className="thumb-overlay">
            <span className="spinner" aria-hidden />
            <span>
              {syncing
                ? 'Updating'
                : upload?.status === 'saving'
                  ? 'Saving'
                  : `${upload?.progress ?? 0}%`}
            </span>
          </div>
        )}
      </button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="row" style={{ gap: '0.35rem' }}>
          <div className="file-name">{label}</div>
          {isHero && <span className="badge">Hero</span>}
        </div>
        {upload?.status === 'uploading' && (
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${upload.progress}%` }} />
          </div>
        )}
        {syncing && <div className="muted">Updating storage…</div>}
        {upload?.status === 'saving' && <div className="muted">Saving to catalogue…</div>}
        {upload?.status === 'done' && <div className="ok">Uploaded</div>}
        {upload?.status === 'error' && <div className="error">{upload.error}</div>}
      </div>
      <button
        type="button"
        className="danger"
        disabled={locked}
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
