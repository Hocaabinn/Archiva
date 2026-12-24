import { NextRequest, NextResponse } from 'next/server'
import { requireLogin, PERAN_OPERASIONAL } from '@/lib/server-admin'
import { createAdminClient } from '@/lib/supabase/admin'
import { parseKeteranganTransfer } from '@/lib/transfer-ba'

export const dynamic = 'force-dynamic'

/**
 * GET /api/transfer-arsip/ba-pdf?path=...
 * Mengunduh atau menampilkan berkas PDF Berita Acara Penyerahan Arsip.
 *
 * Fail-closed (Rekaman 1 poin 4): path yang tidak cocok baris serah_terima
 * mana pun ditolak, PDF tetap terkunci selama batch belum disetujui Atasan
 * (termasuk baris lama tanpa token persetujuan), dan PIC/Atasan Aktif hanya
 * boleh mengunduh BA dokumen unitnya sendiri.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireLogin(PERAN_OPERASIONAL)
    if ('error' in auth) return auth.error
    const { profile } = auth

    const { searchParams } = new URL(request.url)
    const filePath = searchParams.get('path')

    // Hanya berkas Berita Acara (awalan berita-acara/) yang boleh diambil lewat endpoint ini.
    if (
      !filePath ||
      !filePath.startsWith('berita-acara/') ||
      filePath.includes('..') ||
      filePath.includes('\\')
    ) {
      return NextResponse.json({ error: 'Parameter path tidak valid.' }, { status: 400 })
    }

    const admin = createAdminClient()

    const { data: relatedRows, error: relatedErr } = await admin
      .from('serah_terima')
      .select('status_serah, keterangan, dokumen:dokumen_id ( unit_id )')
      .eq('bukti_pdf_path', filePath)

    if (relatedErr) {
      return NextResponse.json({ error: 'Gagal memeriksa Berita Acara.' }, { status: 500 })
    }

    // Fail-closed: tidak ada baris yang cocok = tidak ada BA yang sah.
    if (!relatedRows || relatedRows.length === 0) {
      return NextResponse.json({ error: 'Berkas Berita Acara tidak ditemukan.' }, { status: 404 })
    }

    // Terkunci sampai Atasan menyetujui. Batch yang sudah Diterima adalah
    // bukti persetujuan selesai untuk data lama tanpa token.
    const sudahDisetujui = relatedRows.some((r) => {
      if (r.status_serah === 'Diterima') return true
      return parseKeteranganTransfer(r.keterangan).tahapAtasan === 'disetujui_atasan'
    })
    if (!sudahDisetujui) {
      return NextResponse.json(
        { error: 'Berita Acara belum dapat diunduh karena masih berstatus Menunggu Persetujuan Atasan.' },
        { status: 403 }
      )
    }

    // PIC/Atasan Aktif hanya BA unitnya; PIC/Atasan Inaktif & Superadmin
    // menangani gudang lintas unit.
    if (profile?.role === 'pic_aktif' || profile?.role === 'atasan_aktif') {
      const unitDokumen = new Set(
        relatedRows
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          .map((r) => (r.dokumen as any)?.unit_id)
          .filter(Boolean)
      )
      if (!profile.unit_id || [...unitDokumen].some((unitId) => unitId !== profile.unit_id)) {
        return NextResponse.json(
          { error: 'Akses Ditolak: Berita Acara ini milik unit organisasi lain.' },
          { status: 403 }
        )
      }
    }

    let downloadRes = await admin.storage.from('arsip-aktif').download(filePath)
    if (downloadRes.error || !downloadRes.data) {
      downloadRes = await admin.storage.from('arsip-inaktif').download(filePath)
    }

    const { data: fileData, error: dlErr } = downloadRes

    if (dlErr || !fileData) {
      return NextResponse.json({ error: 'Berkas Berita Acara tidak ditemukan.' }, { status: 404 })
    }

    const buffer = Buffer.from(await fileData.arrayBuffer())
    return new NextResponse(buffer, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${searchParams.get('download') === '1' ? 'attachment' : 'inline'}; filename="Berita_Acara_Penyerahan.pdf"`,
      },
    })
  } catch (err: unknown) {
    console.error('Error download BA PDF:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
