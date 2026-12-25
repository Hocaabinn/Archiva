import { NextResponse } from 'next/server'
import { getGoBackendUrl, panggilGoBackend } from '@/lib/go-backend'

export const dynamic = 'force-dynamic'

export async function GET() {
  const baseUrl = getGoBackendUrl()
  if (!baseUrl) {
    return NextResponse.json({
      enabled: false,
      mode: 'nextjs-fallback',
      message: 'GO_BACKEND_URL belum diset; semua proses berjalan via Next.js API.',
    })
  }

  const res = await panggilGoBackend('/health', { timeoutMs: 2500 })
  if (!res || !res.ok) {
    return NextResponse.json({
      enabled: true,
      reachable: false,
      mode: 'nextjs-fallback',
      url: baseUrl,
      message: 'Service backend-go tidak terjangkau, menggunakan fallback Next.js.',
    })
  }

  const data = await res.json().catch(() => ({}))
  return NextResponse.json({
    enabled: true,
    reachable: true,
    mode: 'backend-go',
    url: baseUrl,
    health: data,
  })
}

