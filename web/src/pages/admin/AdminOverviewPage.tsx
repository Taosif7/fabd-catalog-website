import { useEffect, useState } from 'react'
import { listCatalogs } from '../../lib/catalogs'
import { listCoupons } from '../../lib/coupons'

export function AdminOverviewPage() {
  const [catalogCount, setCatalogCount] = useState(0)
  const [activeCoupons, setActiveCoupons] = useState(0)

  useEffect(() => {
    void (async () => {
      const [catalogs, coupons] = await Promise.all([listCatalogs(), listCoupons()])
      setCatalogCount(catalogs.length)
      setActiveCoupons(coupons.filter((c) => c.status === 'active').length)
    })()
  }, [])

  return (
    <div className="stack">
      <h1 style={{ margin: 0, fontSize: '1.2rem' }}>Overview</h1>
      <div className="grid">
        <div className="card stack">
          <span className="muted">Catalogues</span>
          <strong style={{ fontSize: '1.6rem' }}>{catalogCount}</strong>
        </div>
        <div className="card stack">
          <span className="muted">Active coupons</span>
          <strong style={{ fontSize: '1.6rem' }}>{activeCoupons}</strong>
        </div>
      </div>
      <p className="muted">
        Tip: add your phone in Firestore <code>admins/+91XXXXXXXXXX</code> before phone login works.
      </p>
    </div>
  )
}
