import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { buildQrPayload } from '@/lib/qr-token'

export const dynamic = 'force-dynamic'

/**
 * GET /api/dokumen/qr-token?kode=...
 * Mengembalikan payload QR bertoken (`KODE_ARSIP|TOKEN`) untuk dicetak sebagai stiker fisik.
 * PIC Inaktif / Staff tidak diberi token untuk dokumen yang masih berstatus aktif/transfer
 * guna mencegah bypass scan fisik saat serah terima transfer.
 */
export async function GET(request: NextRequest) {
  try {
    const kode = (request.nextUrl.searchParams.get('kode') || '').trim()
    if (!kode) {
      return NextResponse.json({ error: 'Parameter kode wajib diisi.' }, { status: 400 })
    }

    if (kode.toUpperCase().startsWith('BOX-')) {
      return NextResponse.json({ payload: kode })
    }

    const supabase = await createClient()
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser()

    if (authErr || !user) {
      return NextResponse.json({ error: 'Akses Ditolak: Anda belum login.' }, { status: 401 })
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

    if (!profile) {
      return NextResponse.json({ error: 'Profil pengguna tidak ditemukan.' }, { status: 403 })
    }

    if (profile.role === 'pic_inaktif' || profile.role === 'atasan_inaktif' || profile.role === 'staff') {
      const admin = createAdminClient()
      const { data: doc } = await admin
        .from('dokumen')
        .select('status')
        .eq('kode_arsip', kode)
        .maybeSingle()

      if (!doc || doc.status !== 'inaktif') {
        return NextResponse.json({ payload: kode, restricted: true })
      }
    }

    return NextResponse.json({ payload: buildQrPayload(kode) })
  } catch (err) {
    console.error('Error GET /api/dokumen/qr-token:', err)
    return NextResponse.json({ error: 'Gagal membuat token QR.' }, { status: 500 })
  }
}

