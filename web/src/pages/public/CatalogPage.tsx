import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { getCatalogBySlug, imagesByRole, publicImagePath } from '../../lib/catalogs'
import { getPublicUrl } from '../../lib/storageUpload'
import { buildWhatsAppUnlockUrl } from '../../lib/whatsapp'
import { redeemCoupon, requestCatalogZip } from '../../lib/coupons'
import { getOrCreateSessionId } from '../../lib/session'
import { track } from '../../lib/analytics'
import type { Catalog, RedeemResult } from '../../types/models'
import { saveAs } from 'file-saver'

export function CatalogPage() {
  const { slug = '' } = useParams()
  const [params] = useSearchParams()
  const couponCode = params.get('coupon') || ''

  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [redeem, setRedeem] = useState<RedeemResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      try {
        const item = await getCatalogBySlug(slug)
        setCatalog(item)
        if (!item) return
        void track('catalog_view', { catalog_id: item.id, slug: item.slug })

        const map: Record<string, string> = {}
        const previewAndHero = [
          ...imagesByRole(item, 'hero'),
          ...imagesByRole(item, 'preview'),
        ]
        await Promise.all(
          previewAndHero.map(async (img) => {
            map[img.id] = await getPublicUrl(publicImagePath(img))
          }),
        )
        setUrls(map)

        if (couponCode && !item.isFree) {
          const sessionId = getOrCreateSessionId()
          const result = await redeemCoupon({
            code: couponCode,
            catalogId: item.id,
            sessionId,
          })
          if (!result.ok) {
            setError(result.error || 'Coupon invalid')
          } else {
            setRedeem(result)
            void track('coupon_redeem', { catalog_id: item.id })
          }
        }
      } catch (e) {
        const message =
          e && typeof e === 'object' && 'message' in e
            ? String((e as { message: unknown }).message)
            : 'Failed to load catalogue'
        setError(message)
      }
    })()
  }, [slug, couponCode])

  const previewImages = useMemo(
    () => (catalog ? [...imagesByRole(catalog, 'hero'), ...imagesByRole(catalog, 'preview')] : []),
    [catalog],
  )

  const unlocked = Boolean(catalog?.isFree || redeem?.ok)

  async function onUnlock() {
    if (!catalog) return
    void track('unlock_tap', { catalog_id: catalog.id })
    const url = buildWhatsAppUnlockUrl(
      catalog.title,
      `${window.location.origin}/catalog/${catalog.slug}`,
    )
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  async function onDownloadAll() {
    if (!catalog) return
    setBusy(true)
    setError(null)
    try {
      const sessionId = getOrCreateSessionId()
      const { url } = await requestCatalogZip({
        catalogId: catalog.id,
        code: couponCode || undefined,
        sessionId,
      })
      const res = await fetch(url)
      const blob = await res.blob()
      saveAs(blob, `${catalog.slug || 'catalogue'}.zip`)
      void track('download_all', { catalog_id: catalog.id })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Download failed')
    } finally {
      setBusy(false)
    }
  }

  if (!catalog && !error) {
    return (
      <div className="shell">
        <p className="muted">Loading…</p>
      </div>
    )
  }

  if (!catalog) {
    return (
      <div className="shell">
        <p className="error">{error || 'Catalogue not found'}</p>
        <Link to="/">Back</Link>
      </div>
    )
  }

  return (
    <div className="shell">
      <header className="topbar">
        <Link to="/" className="brand">
          Fab D
        </Link>
        <span className={`badge ${catalog.isFree ? 'free' : ''}`}>
          {catalog.isFree ? 'Free' : catalog.priceLabel || 'Paid'}
        </span>
      </header>

      <section className="stack" style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ margin: 0 }}>{catalog.title}</h1>
        {redeem?.ok && (
          <p className="ok">
            Unlocked · {redeem.remainingAccesses}/{redeem.maxAccesses} accesses left · expires{' '}
            {new Date(redeem.expiresAt).toLocaleDateString()}
          </p>
        )}
        {error && <p className="error">{error}</p>}
        <div className="row">
          {!catalog.isFree && !redeem?.ok && (
            <button type="button" onClick={() => void onUnlock()}>
              Unlock on WhatsApp
            </button>
          )}
          {unlocked && (
            <button type="button" onClick={() => void onDownloadAll()} disabled={busy}>
              {busy ? 'Preparing zip…' : 'Download all'}
            </button>
          )}
        </div>
      </section>

      <section className="stack">
        <h2 style={{ margin: 0, fontSize: '1rem' }}>
          {unlocked && !catalog.isFree ? 'Preview + unlocked set ready for download' : 'Free preview'}
        </h2>
        <div className="grid">
          {previewImages.map((img) => (
            <div key={img.id} className="card">
              {urls[img.id] ? (
                <img className="hero-img" src={urls[img.id]} alt="" />
              ) : (
                <div className="hero-img" />
              )}
            </div>
          ))}
        </div>
        {previewImages.length === 0 && <p className="muted">No preview images yet.</p>}
      </section>
    </div>
  )
}
