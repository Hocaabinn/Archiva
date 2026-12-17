import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { catatLogAktivitas } from '@/lib/server-dokumen'

export const dynamic = 'force-dynamic'

interface RouteParams {
  params: Promise<{ id: string }>
}

/**
 * GET /api/transfer-arsip/[id]/scan-verifikasi
 * Mengembalikan signed URL foto bukti berkas fisik jika tersimpan di storage.
 */
export async function GET(_request: NextRequest, { params }: RouteParams) {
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

    const admin = createAdminClient()
    const { data: st } = await admin
      .from('serah_terima')
      .select('id, keterangan')
      .eq('id', serahTerimaId)
      .single()

    if (!st) {
      return NextResponse.json({ error: 'Data tidak ditemukan.' }, { status: 404 })
    }

    const scanToken = (st.keterangan || '')
      .split('|')
      .map((s: string) => s.trim())
      .find((s: string) => s.startsWith('SCAN_VERIFIED:'))

    if (!scanToken) {
      return NextResponse.json({ fotoUrl: null })
    }

    const parsed = JSON.parse(scanToken.slice('SCAN_VERIFIED:'.length))
    const fotoPath = typeof parsed.fotoPath === 'string' ? parsed.fotoPath : ''
    if (!fotoPath) {
      return NextResponse.json({ fotoUrl: null })
    }

    const { data: signed } = await admin.storage
      .from('arsip-inaktif')
      .createSignedUrl(fotoPath, 300)

    return NextResponse.json({ fotoUrl: signed?.signedUrl || null })
  } catch (err) {
    console.error('Error GET /api/transfer-arsip/[id]/scan-verifikasi:', err)
    return NextResponse.json({ fotoUrl: null }, { status: 500 })
  }
}

/**
 * POST /api/transfer-arsip/[id]/scan-verifikasi
 * Menyimpan hasil Verifikasi Scan QR + Ceklis Kelengkapan + Foto/Alasan Tanpa Foto
 * ke kolom `serah_terima.keterangan` di database (dan foto ke Supabase Storage)
 * agar tersinkronisasi realtime antar perangkat.
 * Mendukung juga melengkapi foto susulan setelah status `Diterima` jika sebelumnya tanpa foto.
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
      .select('role, nama_lengkap, email')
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
    const fotoDataUrl = typeof body.fotoDataUrl === 'string' ? body.fotoDataUrl : ''
    const adaFoto = Boolean(body.adaFoto || fotoDataUrl)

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
      .select('id, dokumen_id, status_serah, keterangan')
      .eq('id', serahTerimaId)
      .single()

    if (stErr || !st) {
      return NextResponse.json({ error: 'Data serah terima tidak ditemukan.' }, { status: 404 })
    }

    const isSusulanSetelahTerima = st.status_serah === 'Diterima'
    if (st.status_serah !== 'Menunggu konfirmasi' && !isSusulanSetelahTerima) {
      return NextResponse.json(
        { error: 'Berkas ini sudah diproses dan tidak dapat diubah.' },
        { status: 400 }
      )
    }

    if (isSusulanSetelahTerima && (!adaFoto || tanpaFoto)) {
      return NextResponse.json(
        { error: 'Berkas yang sudah diterima hanya dapat dilengkapi dengan foto berkas fisik.' },
        { status: 400 }
      )
    }

    // Upload foto bukti fisik ke Supabase Storage jika ada fotoDataUrl
    let fotoPath = ''
    if (!tanpaFoto && fotoDataUrl.startsWith('data:image/')) {
      const match = fotoDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/)
      if (match) {
        const mimeType = match[1]
        const base64Data = match[2]
        const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg'
        const storagePath = `bukti-fisik/${serahTerimaId}.${ext}`
        const buffer = Buffer.from(base64Data, 'base64')
        const { error: upErr } = await admin.storage
          .from('arsip-inaktif')
          .upload(storagePath, buffer, {
            contentType: mimeType,
            upsert: true,
          })
        if (!upErr) {
          fotoPath = storagePath
        } else {
          console.warn('Gagal upload foto bukti fisik ke storage:', upErr.message)
        }
      }
    }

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
      fotoPath: !tanpaFoto ? fotoPath : '',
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

    if (isSusulanSetelahTerima && st.dokumen_id) {
      const picNama = profile.nama_lengkap || profile.email || 'PIC Arsip Inaktif'
      await catatLogAktivitas({
        dokumen_id: st.dokumen_id,
        user_id: user.id,
        aksi: 'verifikasi_fisik',
        keterangan: `PIC Arsip Inaktif (${picNama}) melengkapi foto bukti berkas fisik susulan untuk serah terima ${st.id}.`,
      })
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
