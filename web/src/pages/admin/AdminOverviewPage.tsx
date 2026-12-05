import { useEffect, useState } from 'react'
import { listCatalogs } from '../../lib/catalogs'
import { listCoupons } from '../../lib/coupons'

export function AdminOverviewPage() {
  const [catalogCount, setCatalogCount] = useState(0)
  const [activeCoupons, setActiveCoupons] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      setLoading(true)
      setError(null)
      try {
        const [catalogs, coupons] = await Promise.all([listCatalogs(), listCoupons()])
        setCatalogCount(catalogs.length)
        setActiveCoupons(coupons.filter((c) => c.status === 'active').length)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load overview')
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0, fontSize: '1.2rem' }}>Overview</h1>
        {loading && (
          <div className="status-bar">
            <span className="spinner" aria-hidden />
            Loading…
          </div>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="grid">
        <div className="card stack">
          <span className="muted">Catalogues</span>
          <strong style={{ fontSize: '1.6rem' }}>{loading ? '—' : catalogCount}</strong>
        </div>
        <div className="card stack">
          <span className="muted">Active coupons</span>
          <strong style={{ fontSize: '1.6rem' }}>{loading ? '—' : activeCoupons}</strong>
        </div>
      </div>
    </div>
  )
}
