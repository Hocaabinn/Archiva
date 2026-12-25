/**
 * Helper opsional untuk meneruskan tugas batch/agregasi berat ke service `backend-go`.
 * Jika `GO_BACKEND_URL` tidak diset atau service Go sedang tidak aktif, mengembalikan `null`
 * agar caller otomatis melakukan fallback ke handler Next.js tanpa error.
 */
export function getGoBackendUrl(): string | null {
  const url = process.env.GO_BACKEND_URL?.trim()
  if (!url) return null
  return url.replace(/\/+$/, '')
}

export async function panggilGoBackend(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response | null> {
  const baseUrl = getGoBackendUrl()
  if (!baseUrl) return null

  const { timeoutMs = 4000, ...fetchInit } = init
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const res = await fetch(`${baseUrl}${path.startsWith('/') ? path : `/${path}`}`, {
      ...fetchInit,
      signal: controller.signal,
    })
    return res
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

