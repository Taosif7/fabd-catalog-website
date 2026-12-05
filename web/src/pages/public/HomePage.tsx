import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { listCatalogs, imagesByRole, publicImagePath } from '../../lib/catalogs'
import { getPublicUrl } from '../../lib/storageUpload'
import { track } from '../../lib/analytics'
import type { Catalog } from '../../types/models'

export function HomePage() {
  const [catalogs, setCatalogs] = useState<Catalog[]>([])
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      try {
        const items = await listCatalogs()
        setCatalogs(items)
        const map: Record<string, string> = {}
        await Promise.all(
          items.map(async (c) => {
            const hero = imagesByRole(c, 'hero')[0] || imagesByRole(c, 'preview')[0]
            if (!hero) return
            map[c.id] = await getPublicUrl(publicImagePath(hero))
          }),
        )
        setThumbs(map)
        void track('home_view')
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load catalogs')
      }
    })()
  }, [])

  const featured = catalogs.filter((c) => c.featured)

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">Fab D</div>
        <Link to="/admin" className="muted">
          Admin
        </Link>
      </header>

      <section className="stack" style={{ marginBottom: '1.5rem' }}>
        <h1 style={{ margin: 0 }}>Design catalogues</h1>
        <p className="muted" style={{ margin: 0 }}>
          Browse previews. Unlock full catalogues via WhatsApp.
        </p>
      </section>

      {error && <p className="error">{error}</p>}

      {featured.length > 0 && (
        <section className="stack" style={{ marginBottom: '1.5rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Featured</h2>
          <div className="grid">
            {featured.map((c) => (
              <CatalogCard key={c.id} catalog={c} thumb={thumbs[c.id]} />
            ))}
          </div>
        </section>
      )}

      <section className="stack">
        <h2 style={{ margin: 0, fontSize: '1.05rem' }}>All catalogues</h2>
        {catalogs.length === 0 && !error ? (
          <p className="muted">No catalogues yet.</p>
        ) : (
          <div className="grid">
            {catalogs.map((c) => (
              <CatalogCard key={c.id} catalog={c} thumb={thumbs[c.id]} />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function CatalogCard({ catalog, thumb }: { catalog: Catalog; thumb?: string }) {
  return (
    <Link to={`/catalog/${catalog.slug}`} className="card stack">
      {thumb ? <img className="thumb" src={thumb} alt={catalog.title} /> : <div className="thumb" />}
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>{catalog.title}</strong>
        <span className={`badge ${catalog.isFree ? 'free' : ''}`}>
          {catalog.isFree ? 'Free' : catalog.priceLabel || 'Paid'}
        </span>
      </div>
    </Link>
  )
}
