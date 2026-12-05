import { useEffect, useMemo, useState } from 'react'
import { listCatalogs } from '../../lib/catalogs'
import { createCoupon, listCoupons, redeemUrl, revokeCoupon } from '../../lib/coupons'
import type { Catalog, Coupon } from '../../types/models'
import { useAdminAuth } from '../../hooks/useAdminAuth'

function defaultExpiry(): string {
  const d = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
  return d.toISOString().slice(0, 10)
}

function maxExpiryDate(): string {
  return defaultExpiry()
}

export function AdminCouponsPage() {
  const { user } = useAdminAuth()
  const [catalogs, setCatalogs] = useState<Catalog[]>([])
  const [coupons, setCoupons] = useState<Coupon[]>([])
  const [catalogId, setCatalogId] = useState('')
  const [maxAccesses, setMaxAccesses] = useState(3)
  const [expiresOn, setExpiresOn] = useState(defaultExpiry())
  const [note, setNote] = useState('')
  const [lastUrl, setLastUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const catalogMap = useMemo(
    () => Object.fromEntries(catalogs.map((c) => [c.id, c])),
    [catalogs],
  )

  async function refresh() {
    const [c, couponsList] = await Promise.all([listCatalogs(), listCoupons()])
    setCatalogs(c)
    setCoupons(couponsList)
    if (!catalogId && c[0]) setCatalogId(c[0].id)
  }

  useEffect(() => {
    void refresh()
  }, [])

  async function onCreate() {
    if (!catalogId) return
    setBusy(true)
    try {
      const expiresAt = new Date(`${expiresOn}T23:59:59`)
      const code = await createCoupon({
        catalogId,
        maxAccesses,
        expiresAt,
        note,
        createdBy: user?.phoneNumber ?? undefined,
      })
      const catalog = catalogMap[catalogId]
      const url = redeemUrl(catalog?.slug || catalogId, code)
      setLastUrl(url)
      await navigator.clipboard.writeText(url).catch(() => undefined)
      setNote('')
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      <h1 style={{ margin: 0, fontSize: '1.2rem' }}>Coupons</h1>

      <div className="card stack">
        <label>
          Catalogue
          <select value={catalogId} onChange={(e) => setCatalogId(e.target.value)}>
            {catalogs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </label>
        <div className="row">
          <label style={{ flex: 1 }}>
            Max URL accesses
            <input
              type="number"
              min={1}
              max={50}
              value={maxAccesses}
              onChange={(e) => setMaxAccesses(Number(e.target.value))}
            />
          </label>
          <label style={{ flex: 1 }}>
            Expires on (max 3 days)
            <input
              type="date"
              value={expiresOn}
              max={maxExpiryDate()}
              min={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setExpiresOn(e.target.value)}
            />
          </label>
        </div>
        <label>
          Note (WhatsApp name / amount)
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <button type="button" disabled={busy || !catalogId} onClick={() => void onCreate()}>
          Generate coupon
        </button>
        {lastUrl && (
          <p className="ok">
            Redeem URL copied:
            <br />
            <code>{lastUrl}</code>
          </p>
        )}
      </div>

      <div className="card" style={{ overflowX: 'auto' }}>
        <table className="table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Catalogue</th>
              <th>Uses</th>
              <th>Expires</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {coupons.map((c) => {
              const expires =
                c.expiresAt && typeof c.expiresAt === 'object' && 'toDate' in (c.expiresAt as object)
                  ? (c.expiresAt as { toDate: () => Date }).toDate().toLocaleDateString()
                  : '—'
              return (
                <tr key={c.code}>
                  <td>
                    <code>{c.code}</code>
                  </td>
                  <td>{catalogMap[c.catalogId]?.title || c.catalogId}</td>
                  <td>
                    {c.accessCount}/{c.maxAccesses}
                  </td>
                  <td>{expires}</td>
                  <td>{c.status}</td>
                  <td>
                    {c.status === 'active' && (
                      <button
                        type="button"
                        className="danger"
                        onClick={() => void revokeCoupon(c.code).then(refresh)}
                      >
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
