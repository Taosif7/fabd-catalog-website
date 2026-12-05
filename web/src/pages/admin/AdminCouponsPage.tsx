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
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [revoking, setRevoking] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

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
    void (async () => {
      setLoading(true)
      setError(null)
      try {
        await refresh()
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load coupons')
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  async function onCreate() {
    if (!catalogId) return
    setBusy(true)
    setError(null)
    setCopied(false)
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
      setCopied(true)
      setNote('')
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create coupon')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0, fontSize: '1.2rem' }}>Coupons</h1>
        {loading && (
          <div className="status-bar">
            <span className="spinner" aria-hidden />
            Loading…
          </div>
        )}
      </div>

      <div className="card stack">
        <label>
          Catalogue
          <select
            value={catalogId}
            disabled={busy || loading || catalogs.length === 0}
            onChange={(e) => setCatalogId(e.target.value)}
          >
            {catalogs.length === 0 && <option value="">No catalogues</option>}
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
              disabled={busy}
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
              disabled={busy}
              onChange={(e) => setExpiresOn(e.target.value)}
            />
          </label>
        </div>
        <label>
          Note (WhatsApp name / amount)
          <input value={note} disabled={busy} onChange={(e) => setNote(e.target.value)} />
        </label>
        <button type="button" disabled={busy || !catalogId} onClick={() => void onCreate()}>
          {busy ? (
            <>
              <span className="spinner spinner-light" aria-hidden /> Generating…
            </>
          ) : (
            'Generate coupon'
          )}
        </button>
        {error && <p className="error">{error}</p>}
        {lastUrl && (
          <div className="ok stack">
            <strong>{copied ? 'Redeem URL copied' : 'Redeem URL'}</strong>
            <code className="url-box">{lastUrl}</code>
            <button
              type="button"
              className="secondary"
              onClick={() => void navigator.clipboard.writeText(lastUrl).then(() => setCopied(true))}
            >
              Copy again
            </button>
          </div>
        )}
      </div>

      <div className="card" style={{ overflowX: 'auto' }}>
        {loading ? (
          <div className="status-bar">
            <span className="spinner" aria-hidden />
            Loading coupons…
          </div>
        ) : coupons.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            No coupons yet.
          </p>
        ) : (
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
                          disabled={revoking === c.code}
                          onClick={() => {
                            setRevoking(c.code)
                            void revokeCoupon(c.code)
                              .then(refresh)
                              .catch((e: unknown) =>
                                setError(e instanceof Error ? e.message : 'Revoke failed'),
                              )
                              .finally(() => setRevoking(null))
                          }}
                        >
                          {revoking === c.code ? 'Revoking…' : 'Revoke'}
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
