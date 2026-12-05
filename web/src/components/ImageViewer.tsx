import { useEffect, useCallback } from 'react'

export type ViewerImage = {
  id: string
  url: string
  alt?: string
}

export function ImageViewer({
  images,
  index,
  onClose,
  onIndexChange,
}: {
  images: ViewerImage[]
  index: number
  onClose: () => void
  onIndexChange: (index: number) => void
}) {
  const current = images[index]

  const go = useCallback(
    (delta: number) => {
      if (images.length === 0) return
      const next = (index + delta + images.length) % images.length
      onIndexChange(next)
    },
    [images.length, index, onIndexChange],
  )

  useEffect(() => {
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') go(1)
      if (e.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [go, onClose])

  if (!current) return null

  return (
    <div className="viewer-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <button type="button" className="viewer-close" onClick={onClose} aria-label="Close">
        ×
      </button>

      {images.length > 1 && (
        <>
          <button
            type="button"
            className="viewer-nav viewer-prev"
            aria-label="Previous"
            onClick={(e) => {
              e.stopPropagation()
              go(-1)
            }}
          >
            ‹
          </button>
          <button
            type="button"
            className="viewer-nav viewer-next"
            aria-label="Next"
            onClick={(e) => {
              e.stopPropagation()
              go(1)
            }}
          >
            ›
          </button>
        </>
      )}

      <div className="viewer-stage" onClick={(e) => e.stopPropagation()}>
        <img src={current.url} alt={current.alt || ''} className="viewer-image" />
        <div className="viewer-meta">
          {current.alt || ''}
          {images.length > 1 ? ` · ${index + 1}/${images.length}` : ''}
        </div>
      </div>
    </div>
  )
}
