import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  catatLogAktivitas,
  kirimNotifikasiKePeran,
  kirimNotifikasiKeUser,
} from '@/lib/server-dokumen'
import { hitungJumlahKata, isKodeScanCocok, MIN_KATA_KEPERLUAN, normalisasiKodeScan } from '@/lib/peminjaman-validasi'
import { hitungNomorBaPeminjaman } from '@/lib/server-peminjaman'

export const dynamic = 'force-dynamic'

/**
 * POST /api/peminjaman/[id]/verifikasi
 * Alur peminjaman 2 tahap:
 * 1. Persetujuan Atasan (aksi: 'setujui_atasan' | 'tolak') pada status 'Diajukan':
 *    - Role: atasan_aktif, atasan_inaktif, atau superadmin.
 *    - 'setujui_atasan' -> status 'Disetujui', notifikasi ke PIC Arsip & Peminjam.
 *    - 'tolak' -> status 'Ditolak', notifikasi ke Peminjam.
 * 2. Serah Terima Berkas Fisik Wajib Scan QR/Barcode & Terbit Berita Acara (aksi: 'serahkan' | 'setujui') pada status 'Disetujui':
 *    - Role: pic_inaktif (atau pic_aktif jika dokumen berstatus aktif, atau superadmin).
 *    - WAJIB menyertakan `scanned_kode_arsip` yang cocok dengan kode arsip dokumen.
 *    - Setelah scan cocok: status menjadi 'Dipinjam' ("Sedang Dipinjam") dan Berita Acara Penyerahan PDF terbit dengan nomor BA berurutan.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    if (!id) {
      return NextResponse.json({ error: 'ID peminjaman wajib disertakan.' }, { status: 400 })
    }

    const authHeader = request.headers.get('authorization')
    const token = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : undefined
    const supabase = await createClient()
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser(token)

    if (authError || !user) {
      return NextResponse.json({ error: 'Akses Ditolak: Anda harus login terlebih dahulu.' }, { status: 401 })
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('id, nama, nama_lengkap, role')
      .eq('id', user.id)
      .single()

    if (!profile) {
      return NextResponse.json({ error: 'Profil pengguna tidak ditemukan.' }, { status: 403 })
    }

    const body = await request.json().catch(() => ({}))
    const aksi = body.aksi // 'setujui_atasan' | 'serahkan' | 'setujui' | 'tolak'
    const alasan = (body.alasan || '').trim()

    if (!['setujui_atasan', 'serahkan', 'setujui', 'tolak'].includes(aksi)) {
      return NextResponse.json(
        { error: "Aksi tidak valid. Pilih 'setujui_atasan', 'serahkan', atau 'tolak'." },
        { status: 400 }
      )
    }

    const admin = createAdminClient()
    let loan: any = null
    let loanError: any = null
    const resWithBatch = await admin
      .from('peminjaman')
      .select(`
        id, dokumen_id, peminjam_id, status, keperluan, batch_id,
        dokumen:dokumen ( id, kode_arsip, judul, status, bucket )
      `)
      .eq('id', id)
      .single()

    if (resWithBatch.error && resWithBatch.error.message?.includes('batch_id')) {
      const fb = await admin
        .from('peminjaman')
        .select(`
          id, dokumen_id, peminjam_id, status, keperluan,
          dokumen:dokumen ( id, kode_arsip, judul, status, bucket )
        `)
        .eq('id', id)
        .single()
      loan = fb.data
      loanError = fb.error
    } else {
      loan = resWithBatch.data
      loanError = resWithBatch.error
    }

    if (loanError || !loan) {
      return NextResponse.json({ error: 'Data peminjaman tidak ditemukan.' }, { status: 404 })
    }

    const aktorNama = profile.nama_lengkap || profile.nama || user.email || 'Petugas'
    const doc = Array.isArray(loan.dokumen) ? loan.dokumen[0] : loan.dokumen
    const isBorrower = loan.peminjam_id === user.id
    const isAtasan =
      profile.role === 'superadmin' ||
      (doc?.status === 'aktif' && profile.role === 'atasan_aktif') ||
      (doc?.status === 'inaktif' && profile.role === 'atasan_inaktif')
    const isPenyerah =
      profile.role === 'superadmin' ||
      (doc?.status === 'aktif' && profile.role === 'pic_aktif') ||
      (doc?.status === 'inaktif' && profile.role === 'pic_inaktif')

    // TAHAP 1A: PERSETUJUAN ATASAN
    if (aksi === 'setujui_atasan') {
      if (!isAtasan) {
        return NextResponse.json(
          { error: 'Akses Ditolak: Hanya Atasan Arsip yang berwenang menyetujui pengajuan peminjaman.' },
          { status: 403 }
        )
      }
      if (loan.status !== 'Diajukan') {
        return NextResponse.json(
          { error: `Peminjaman ini tidak berada pada status 'Diajukan' (status saat ini: '${loan.status}').` },
          { status: 400 }
        )
      }

      const jumlahKata = hitungJumlahKata(alasan)
      if (jumlahKata < MIN_KATA_KEPERLUAN) {
        return NextResponse.json(
          {
            error: `Penjelasan/alasan persetujuan wajib diisi minimal ${MIN_KATA_KEPERLUAN} kata (saat ini ${jumlahKata} kata).`,
          },
          { status: 400 }
        )
      }

      let { data: updatedLoan, error: upError } = await admin
        .from('peminjaman')
        .update({ status: 'Disetujui', alasan_persetujuan: alasan })
        .eq('id', loan.id)
        .select()
        .single()

      if (upError && upError.message?.includes('alasan_persetujuan')) {
        const fallback = await admin
          .from('peminjaman')
          .update({ status: 'Disetujui' })
          .eq('id', loan.id)
          .select()
          .single()
        updatedLoan = fallback.data
        upError = fallback.error
      }

      if (upError) return NextResponse.json({ error: upError.message }, { status: 500 })

      await catatLogAktivitas({
        dokumen_id: loan.dokumen_id,
        user_id: user.id,
        aksi: 'peminjaman',
        keterangan: `Pengajuan peminjaman dokumen "${doc?.judul}" (${doc?.kode_arsip}) disetujui oleh Atasan (${aktorNama}). Alasan persetujuan: ${alasan}. Menunggu penyerahan fisik oleh PIC Arsip.`,
      })

      await kirimNotifikasiKePeran({
        roles: doc?.status === 'aktif' ? ['pic_aktif'] : ['pic_inaktif'],
        judul: 'Peminjaman Disetujui Atasan — Wajib Scan Serah Terima',
        isi: `Atasan (${aktorNama}) menyetujui peminjaman dokumen "${doc?.judul}" (${doc?.kode_arsip}) dengan catatan: "${alasan}". Silakan pindai (scan) QR/Barcode berkas fisik saat menyerahkan ke peminjam agar status berubah menjadi Sedang Dipinjam dan Berita Acara terbit.`,
        dokumenId: loan.dokumen_id,
      })

      await kirimNotifikasiKeUser({
        userId: loan.peminjam_id,
        judul: 'Pengajuan Peminjaman Disetujui Atasan',
        isi: `Pengajuan peminjaman dokumen "${doc?.judul}" (${doc?.kode_arsip}) telah disetujui oleh Atasan (${aktorNama}). Catatan: "${alasan}". Menunggu serah terima fisik (scan QR/Barcode) oleh PIC Arsip sebelum Berita Acara diterbitkan.`,
        dokumenId: loan.dokumen_id,
      })

      return NextResponse.json({
        success: true,
        message: 'Pengajuan peminjaman disetujui Atasan. Menunggu scan serah terima fisik oleh PIC Arsip.',
        data: updatedLoan,
      })
    }

    // TAHAP 1B: PENOLAKAN (Atasan pada 'Diajukan', atau PIC pada 'Diajukan'/'Disetujui')
    if (aksi === 'tolak') {
      if (!isAtasan && !isPenyerah) {
        return NextResponse.json(
          { error: 'Akses Ditolak: Anda tidak berwenang menolak pengajuan peminjaman ini.' },
          { status: 403 }
        )
      }
      if (loan.status !== 'Diajukan' && loan.status !== 'Disetujui') {
        return NextResponse.json(
          { error: `Peminjaman ini sudah diproses dengan status '${loan.status}'.` },
          { status: 400 }
        )
      }

      if (!alasan) {
        return NextResponse.json(
          { error: 'Alasan penolakan wajib diisi.' },
          { status: 400 }
        )
      }

      let { data: updatedLoan, error: upError } = await admin
        .from('peminjaman')
        .update({
          status: 'Ditolak',
          pic_inaktif_id: user.id,
          alasan_penolakan: alasan,
        })
        .eq('id', loan.id)
        .select()
        .single()

      if (upError && upError.message?.includes('alasan_penolakan')) {
        const fallback = await admin
          .from('peminjaman')
          .update({
            status: 'Ditolak',
            pic_inaktif_id: user.id,
          })
          .eq('id', loan.id)
          .select()
          .single()
        updatedLoan = fallback.data
        upError = fallback.error
      }

      if (upError) return NextResponse.json({ error: upError.message }, { status: 500 })

      await catatLogAktivitas({
        dokumen_id: loan.dokumen_id,
        user_id: user.id,
        aksi: 'peminjaman',
        keterangan: `Pengajuan peminjaman dokumen "${doc?.judul}" (${doc?.kode_arsip}) ditolak oleh ${aktorNama}. Alasan: "${alasan || 'Tidak ada alasan spesifik'}"`,
      })

      await kirimNotifikasiKeUser({
        userId: loan.peminjam_id,
        judul: 'Pengajuan Peminjaman Ditolak',
        isi: `Pengajuan peminjaman dokumen "${doc?.judul}" (${doc?.kode_arsip}) ditolak oleh ${aktorNama}. Alasan: "${alasan || 'Tidak ada alasan spesifik'}"`,
        dokumenId: loan.dokumen_id,
      })

      return NextResponse.json({
        success: true,
        message: 'Pengajuan peminjaman telah ditolak.',
        data: updatedLoan,
      })
    }

    // TAHAP 2: SCAN SERAH TERIMA 1x (Peminjam atau PIC Arsip) & TERBIT BERITA ACARA ('serahkan' / 'setujui')
    if (!isBorrower && !isPenyerah) {
      return NextResponse.json(
        { error: 'Akses Ditolak: Hanya peminjam atau PIC Arsip pengelola yang berhak melakukan scan serah terima peminjaman.' },
        { status: 403 }
      )
    }

    if (loan.status !== 'Disetujui') {
      return NextResponse.json(
        {
          error:
            loan.status === 'Diajukan'
              ? 'Pengajuan peminjaman harus disetujui Atasan terlebih dahulu sebelum berkas dapat diserahkan.'
              : `Peminjaman ini sudah diproses dengan status '${loan.status}'.`,
        },
        { status: 400 }
      )
    }

    // ATURAN KERAS: Wajib scan QR/Barcode kode arsip fisik sebelum status berubah ke Dipinjam & BA terbit
    const rawScan = typeof body.scanned_kode_arsip === 'string'
      ? body.scanned_kode_arsip
      : typeof body.kode_scan === 'string'
        ? body.kode_scan
        : ''
    const scannedKode = normalisasiKodeScan(rawScan)

    if (!scannedKode) {
      return NextResponse.json(
        {
          error:
            'Wajib memindai (scan) QR/Barcode kode arsip berkas fisik terlebih dahulu sebelum menyerahkan dokumen kepada peminjam.',
        },
        { status: 400 }
      )
    }

    if (!isKodeScanCocok(rawScan, doc?.kode_arsip)) {
      return NextResponse.json(
        {
          error: `Kode arsip hasil scan (${scannedKode}) tidak cocok dengan dokumen yang diajukan (${doc?.kode_arsip || '-'}). Pastikan berkas fisik yang diserahkan benar.`,
        },
        { status: 400 }
      )
    }

    const handoverIso = new Date().toISOString()
    const nomorBa = await hitungNomorBaPeminjaman(
      admin,
      loan.id,
      handoverIso,
      null,
      loan.batch_id || null
    )

    // Ambil info boks & lokasi dokumen untuk dicatat keluar dari boks
    const { data: docBoxInfo } = await admin
      .from('dokumen')
      .select('lokasi_saat_ini, boks_id, boks:boks_id(nomor_boks)')
      .eq('id', loan.dokumen_id)
      .maybeSingle()

    const boksObj: any = Array.isArray((docBoxInfo as any)?.boks)
      ? (docBoxInfo as any).boks[0]
      : (docBoxInfo as any)?.boks
    const boksLabel = boksObj?.nomor_boks
      ? `BOX-${boksObj.nomor_boks}`
      : (docBoxInfo as any)?.lokasi_saat_ini || 'Ruang Arsip'

    const updatePayload: Record<string, unknown> = {
      status: 'Dipinjam',
      tanggal_pinjam: handoverIso,
      nomor_ba_pinjam: nomorBa,
    }
    if (isPenyerah) {
      updatePayload.pic_inaktif_id = user.id
    }

    let { data: updatedLoan, error: upError } = await admin
      .from('peminjaman')
      .update(updatePayload)
      .eq('id', loan.id)
      .select()
      .single()

    if (upError && upError.message?.includes('nomor_ba_pinjam')) {
      delete updatePayload.nomor_ba_pinjam
      const fallback = await admin
        .from('peminjaman')
        .update(updatePayload)
        .eq('id', loan.id)
        .select()
        .single()
      updatedLoan = fallback.data
      upError = fallback.error
    }

    if (upError) return NextResponse.json({ error: upError.message }, { status: 500 })

    // Catat pemegang dokumen sementara di tabel dokumen (best-effort)
    try {
      await admin
        .from('dokumen')
        .update({ pemegang_saat_ini: loan.peminjam_id })
        .eq('id', loan.dokumen_id)
    } catch {
      // Abaikan jika kolom belum ada atau terkendala
    }

    await catatLogAktivitas({
      dokumen_id: loan.dokumen_id,
      user_id: user.id,
      aksi: 'peminjaman',
      keterangan: `Scan serah terima (1x scan) peminjaman berkas "${doc?.judul}" (${doc?.kode_arsip}) oleh ${aktorNama}. Berkas tercatat keluar dari boks (${boksLabel}). Status: Sedang Dipinjam. Berita Acara diterbitkan (${nomorBa}).`,
    })

    await kirimNotifikasiKeUser({
      userId: loan.peminjam_id,
      judul: `Scan Berhasil & BA Terbit — ${nomorBa}`,
      isi: `Berkas "${doc?.judul}" (${doc?.kode_arsip}) telah dipindai (scan) dan tercatat keluar dari boks (${boksLabel}). Status kini Sedang Dipinjam dan Berita Acara Peminjaman (${nomorBa}) siap dicetak.`,
      dokumenId: loan.dokumen_id,
    })

    return NextResponse.json({
      success: true,
      message: `Scan cocok! Berkas tercatat keluar dari ${boksLabel} (Status: Sedang Dipinjam) dan Berita Acara ${nomorBa} siap dicetak.`,
      nomorBa,
      baPdfUrl: `/api/peminjaman/${loan.id}/ba-pdf`,
      data: updatedLoan,
    })
  } catch (err: unknown) {
    console.error('Error in POST /api/peminjaman/[id]/verifikasi:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
