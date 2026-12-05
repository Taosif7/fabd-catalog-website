import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  getCatalogBySlug,
  getHeroImage,
  getLockedImages,
  getPreviewImages,
} from '../../lib/catalogs'
import { getCatalogImageUrl, getPublicUrlWithFallback } from '../../lib/storageUpload'
import { buildWhatsAppUnlockUrl } from '../../lib/whatsapp'
import { redeemCoupon, requestCatalogZip } from '../../lib/coupons'
import { getOrCreateSessionId } from '../../lib/session'
import { track } from '../../lib/analytics'
import type { Catalog, RedeemResult } from '../../types/models'
import { ImageViewer, type ViewerImage } from '../../components/ImageViewer'

export function CatalogPage() {
  const { slug = '' } = useParams()
  const [params, setSearchParams] = useSearchParams()
  const keyCode = params.get('key') || params.get('coupon') || ''

  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [redeem, setRedeem] = useState<RedeemResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [viewerIndex, setViewerIndex] = useState<number | null>(null)

  // Prefer ?key= in the address bar; rewrite legacy ?coupon=
  useEffect(() => {
    const legacy = params.get('coupon')
    if (!legacy) return
    if (params.get('key')) {
      const next = new URLSearchParams(params)
      next.delete('coupon')
      setSearchParams(next, { replace: true })
      return
    }
    const next = new URLSearchParams(params)
    next.set('key', legacy)
    next.delete('coupon')
    setSearchParams(next, { replace: true })
  }, [params, setSearchParams])

  useEffect(() => {
    void (async () => {
      setLoading(true)
      setError(null)
      setRedeem(null)
      try {
        const item = await getCatalogBySlug(slug)
        setCatalog(item)
        if (!item) return
        void track('catalog_view', { catalog_id: item.id, slug: item.slug })

        const map: Record<string, string> = {}
        const previews = getPreviewImages(item)

        // Locked browsing: watermarked previews. Full/free mode: clean originals.
        if (item.isFree) {
          await Promise.all(
            [...previews, ...getLockedImages(item)].map(async (img) => {
              try {
                map[img.id] = await getPublicUrlWithFallback(img.path)
              } catch {
                /* ignore */
              }
            }),
          )
        } else {
          await Promise.all(
            previews.map(async (img) => {
              try {
                map[img.id] = await getCatalogImageUrl(img)
              } catch {
                /* ignore missing / stale path */
              }
            }),
          )
        }

        let redeemResult: RedeemResult | null = null
        if (keyCode && !item.isFree) {
          const sessionId = getOrCreateSessionId()
          redeemResult = await redeemCoupon({
            code: keyCode,
            catalogId: item.id,
            sessionId,
          })
          if (!redeemResult.ok) {
            setError(redeemResult.error || 'Key invalid')
          } else {
            setRedeem(redeemResult)
            void track('coupon_redeem', { catalog_id: item.id })

            // Full mode: replace watermarked previews with clean originals
            await Promise.all(
              previews.map(async (img) => {
                try {
                  map[img.id] = await getPublicUrlWithFallback(img.path)
                } catch {
                  /* keep previous */
                }
              }),
            )

            for (const full of redeemResult.fullImages || []) {
              map[full.id] = full.url
            }
            if ((!redeemResult.fullImages || redeemResult.fullImages.length === 0) && redeemResult.fullImageUrls) {
              getLockedImages(item).forEach((img, i) => {
                const url = redeemResult!.fullImageUrls![i]
                if (url) map[img.id] = url
              })
            }
          }
        }

        setUrls(map)
      } catch (e) {
        const message =
          e && typeof e === 'object' && 'message' in e
            ? String((e as { message: unknown }).message)
            : 'Failed to load catalogue'
        setError(message)
      } finally {
        setLoading(false)
      }
    })()
  }, [slug, keyCode])

  const unlocked = Boolean(catalog?.isFree || redeem?.ok)

  const galleryItems = useMemo(() => {
    if (!catalog) return [] as { id: string; url: string; label: string; locked?: boolean }[]
    const previews = getPreviewImages(catalog).map((img, index) => ({
      id: img.id,
      url: urls[img.id],
      label: index === 0 ? 'Hero' : 'Preview',
    }))
    if (!unlocked) return previews.filter((p) => p.url)

    const locked = getLockedImages(catalog).map((img) => ({
      id: img.id,
      url: urls[img.id],
      label: 'Full',
      locked: true as const,
    }))
    return [...previews, ...locked].filter((p) => p.url)
  }, [catalog, urls, unlocked])

  const viewerImages: ViewerImage[] = useMemo(
    () => galleryItems.map((g) => ({ id: g.id, url: g.url, alt: g.label })),
    [galleryItems],
  )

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
        code: keyCode || undefined,
        sessionId,
      })
      // Navigate to signed URL directly — avoids Storage CORS issues with fetch()
      const a = document.createElement('a')
      a.href = url
      a.download = `${catalog.slug || 'catalogue'}.zip`
      a.rel = 'noopener'
      document.body.appendChild(a)
      a.click()
      a.remove()
      void track('download_all', { catalog_id: catalog.id })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Download failed')
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="shell">
        <div className="status-bar">
          <span className="spinner" aria-hidden />
          Loading catalogue…
        </div>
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

  const hero = getHeroImage(catalog)
  const heroUrl = hero ? urls[hero.id] : undefined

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

      {heroUrl && (
        <button
          type="button"
          className="hero-hit"
          onClick={() => {
            const idx = galleryItems.findIndex((g) => g.id === hero!.id)
            if (idx >= 0) setViewerIndex(idx)
          }}
        >
          <img className="hero-img" src={heroUrl} alt={`${catalog.title} hero`} />
        </button>
      )}

      <section className="stack" style={{ marginTop: '1.25rem' }}>
        <h2 style={{ margin: 0, fontSize: '1rem' }}>
          {unlocked ? 'Full catalogue' : 'Free preview'}
        </h2>
        <div className="grid">
          {galleryItems.map((item, index) => (
            <button
              key={item.id}
              type="button"
              className="card image-hit"
              onClick={() => setViewerIndex(index)}
            >
              <img className="hero-img" src={item.url} alt={item.label} />
              <div className="row" style={{ justifyContent: 'space-between', marginTop: '0.5rem' }}>
                <span className="muted">{item.label}</span>
              </div>
            </button>
          ))}
        </div>
        {galleryItems.length === 0 && <p className="muted">No images yet.</p>}
        {!unlocked && getLockedImages(catalog).length > 0 && (
          <p className="muted">
            {getLockedImages(catalog).length} locked image
            {getLockedImages(catalog).length === 1 ? '' : 's'} — unlock to view the full catalogue.
          </p>
        )}
      </section>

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
