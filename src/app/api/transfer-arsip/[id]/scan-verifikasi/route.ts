import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

interface RouteParams {
  params: Promise<{ id: string }>
}

/**
 * POST /api/transfer-arsip/[id]/scan-verifikasi
 * Menyimpan hasil Verifikasi Scan QR + Ceklis Kelengkapan + Foto/Alasan Tanpa Foto
 * ke kolom `serah_terima.keterangan` di database agar tersinkronisasi realtime antar perangkat.
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const { id: serahTerimaId } = await params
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

    if (!profile || (profile.role !== 'pic_inaktif' && profile.role !== 'superadmin' && profile.role !== 'atasan_inaktif')) {
      return NextResponse.json(
        { error: 'Akses Ditolak: Hanya PIC Arsip Inaktif yang berwenang menyimpan verifikasi scan.' },
        { status: 403 }
      )
    }

    const body = await request.json().catch(() => ({}))
    const lengkap = Boolean(body.lengkap)
    const tanpaFoto = Boolean(body.tanpaFoto)
    const alasanTanpaFoto = typeof body.alasanTanpaFoto === 'string' ? body.alasanTanpaFoto.trim() : ''
    const adaFoto = Boolean(body.adaFoto)

    if (!lengkap) {
      return NextResponse.json({ error: 'Ceklis kelengkapan berkas fisik wajib dicentang.' }, { status: 400 })
    }

    if (!adaFoto && (!tanpaFoto || !alasanTanpaFoto)) {
      return NextResponse.json(
        { error: 'Foto berkas fisik atau alasan tanpa foto wajib diisi.' },
        { status: 400 }
      )
    }

    const admin = createAdminClient()
    const { data: st, error: stErr } = await admin
      .from('serah_terima')
      .select('id, status_serah, keterangan')
      .eq('id', serahTerimaId)
      .single()

    if (stErr || !st) {
      return NextResponse.json({ error: 'Data serah terima tidak ditemukan.' }, { status: 404 })
    }

    if (st.status_serah !== 'Menunggu konfirmasi') {
      return NextResponse.json(
        { error: 'Berkas ini sudah diproses sebelumnya.' },
        { status: 400 }
      )
    }

    // Bersihkan tag SCAN_VERIFIED lama jika ada, lalu tempelkan yang terbaru
    const cleanedKet = (st.keterangan || '')
      .split('|')
      .map((s: string) => s.trim())
      .filter((s: string) => s && !s.startsWith('SCAN_VERIFIED:'))
      .join(' | ')

    const payload = {
      lengkap: true,
      tanpaFoto,
      alasanTanpaFoto: tanpaFoto ? alasanTanpaFoto : '',
      adaFoto: !tanpaFoto && adaFoto,
      verifiedAt: new Date().toISOString(),
    }

    const nextKet = cleanedKet
      ? `${cleanedKet} | SCAN_VERIFIED:${JSON.stringify(payload)}`
      : `SCAN_VERIFIED:${JSON.stringify(payload)}`

    const { error: updErr } = await admin
      .from('serah_terima')
      .update({ keterangan: nextKet })
      .eq('id', st.id)

    if (updErr) {
      return NextResponse.json({ error: `Gagal menyimpan verifikasi scan: ${updErr.message}` }, { status: 500 })
    }

    return NextResponse.json({
      success: true,
      scan_verifikasi: payload,
    })
  } catch (err) {
    console.error('Error POST /api/transfer-arsip/[id]/scan-verifikasi:', err)
    return NextResponse.json({ error: 'Gagal menyimpan verifikasi scan.' }, { status: 500 })
  }
}

