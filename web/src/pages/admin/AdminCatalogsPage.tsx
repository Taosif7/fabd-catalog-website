import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { deleteCatalog, listCatalogs, reorderCatalogs, saveCatalog, slugify } from '../../lib/catalogs'
import type { Catalog } from '../../types/models'

export function AdminCatalogsPage() {
  const [catalogs, setCatalogs] = useState<Catalog[]>([])
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  async function refresh() {
    setCatalogs(await listCatalogs())
  }

  useEffect(() => {
    void refresh()
  }, [])

  async function onCreate() {
    if (!title.trim()) return
    setBusy(true)
    try {
      await saveCatalog({
        title: title.trim(),
        slug: slugify(title),
        isFree: false,
        priceLabel: '',
        featured: false,
        sortOrder: catalogs.length,
        whatsappMessage: '',
        images: [],
      })
      setTitle('')
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  async function onDragEnd(event: DragEndEvent) {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const oldIndex = catalogs.findIndex((c) => c.id === active.id)
    const newIndex = catalogs.findIndex((c) => c.id === over.id)
    const next = arrayMove(catalogs, oldIndex, newIndex)
    setCatalogs(next)
    await reorderCatalogs(next.map((c) => c.id))
  }

  async function onDelete(id: string) {
    if (!confirm('Delete this catalogue?')) return
    await deleteCatalog(id)
    await refresh()
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0, fontSize: '1.2rem' }}>Catalogues</h1>
      </div>

      <div className="card row">
        <input
          style={{ flex: 1, minWidth: 180 }}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New catalogue title"
        />
        <button type="button" disabled={busy || !title.trim()} onClick={() => void onCreate()}>
          Create
        </button>
      </div>

      <p className="muted">Drag to reorder public listing.</p>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={(e) => void onDragEnd(e)}>
        <SortableContext items={catalogs.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          <div className="dnd-list">
            {catalogs.map((c) => (
              <SortableCatalogRow key={c.id} catalog={c} onDelete={() => void onDelete(c.id)} />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  )
}

function SortableCatalogRow({ catalog, onDelete }: { catalog: Catalog; onDelete: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: catalog.id })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  }

  return (
    <div ref={setNodeRef} style={style} className="dnd-item" {...attributes} {...listeners}>
      <div style={{ flex: 1 }}>
        <strong>{catalog.title}</strong>
        <div className="muted">
          /{catalog.slug} · {catalog.isFree ? 'Free' : catalog.priceLabel || 'Paid'} ·{' '}
          {catalog.images.length} images
        </div>
      </div>
      <Link className="btn secondary" to={`/admin/catalogs/${catalog.id}`} onClick={(e) => e.stopPropagation()}>
        Edit
      </Link>
      <button type="button" className="danger" onClick={(e) => { e.stopPropagation(); onDelete() }}>
        Delete
      </button>
    </div>
  )
}
