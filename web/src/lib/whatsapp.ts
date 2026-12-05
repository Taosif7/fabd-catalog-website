export function buildWhatsAppUnlockUrl(catalogTitle: string, catalogUrl: string): string {
  const number = (import.meta.env.VITE_WHATSAPP_NUMBER as string | undefined)?.replace(/\D/g, '')
  const text = encodeURIComponent(
    `Hi Fab D, I want to unlock the catalogue "${catalogTitle}".\nLink: ${catalogUrl}`,
  )
  if (!number) {
    return `https://wa.me/?text=${text}`
  }
  return `https://wa.me/${number}?text=${text}`
}
