import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { verifyQrPayload } from '@/lib/qr-token'

export const dynamic = 'force-dynamic'

/**
 * POST /api/transfer-arsip/verify-qr
 * Memvalidasi bahwa hasil scan QR memuat token resmi dari stiker fisik (`KODE_ARSIP|TOKEN`),
 * sehingga input kode arsip polos hasil copy-paste dari tabel ditolak.
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser()

    if (authErr || !user) {
      return NextResponse.json({ error: 'Akses Ditolak: Anda belum login.' }, { status: 401 })
    }

    const body = await request.json().catch(() => ({}))
    const qrPayload = typeof body.qrPayload === 'string' ? body.qrPayload.trim() : ''

    const result = verifyQrPayload(qrPayload)
    if (!result.valid) {
      return NextResponse.json(
        {
          valid: false,
          kodeArsip: result.kodeArsip,
          error: result.reason || 'Token verifikasi QR tidak valid.',
        },
        { status: 400 }
      )
    }

    return NextResponse.json({
      valid: true,
      kodeArsip: result.kodeArsip,
    })
  } catch (err) {
    console.error('Error POST /api/transfer-arsip/verify-qr:', err)
    return NextResponse.json({ error: 'Gagal memverifikasi token QR.' }, { status: 500 })
  }
}

