import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  catatLogAktivitas,
  kirimNotifikasiKeUser,
  kirimNotifikasiKePeran,
} from '@/lib/server-dokumen'
import {
  hitungJumlahKata,
  isKodeScanCocok,
  MIN_KATA_KEPERLUAN,
  normalisasiKodeScan,
} from '@/lib/peminjaman-validasi'
import { hitungNomorBaPengembalian } from '@/lib/server-peminjaman'

export const dynamic = 'force-dynamic'

/**
 * POST /api/peminjaman/[id]/kembali
 * Pengembalian Dokumen Inaktif (Blueprint 3.6).
 * - Peminjam atau PIC Arsip (atau Admin) mencatat pengembalian berkas fisik.
 * - Status peminjaman menjadi 'Dikembalikan', tanggal_kembali dicatat.
 * - ATURAN KERAS: Status dokumen TETAP 'inaktif' dan berkas TETAP di bucket 'arsip-inaktif' (Gudang Inaktif).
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

    const supabase = await createClient()
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Akses Ditolak: Anda harus login terlebih dahulu.' },
        { status: 401 }
      )
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('id, nama, nama_lengkap, role')
      .eq('id', user.id)
      .single()

    const body = await request.json().catch(() => ({}))
    const aksiKembali = typeof body.aksi === 'string' ? body.aksi : 'terima'
    const alasanTolakKembali = typeof body.alasan_tolak_kembali === 'string' ? body.alasan_tolak_kembali.trim() : ''
    const alasanPengembalian = typeof body.alasan_pengembalian === 'string' ? body.alasan_pengembalian.trim() : ''
    const tanggalPengembalianRaw = typeof body.tanggal_pengembalian === 'string' ? body.tanggal_pengembalian.trim() : ''

    const admin = createAdminClient()

    // Ambil data peminjaman
    let { data: loan, error: loanError } = await admin
      .from('peminjaman')
      .select(`
        id, dokumen_id, peminjam_id, tanggal_pinjam, tanggal_kembali, status, keperluan, pengembalian_diajukan_at, alasan_pengembalian,
        dokumen:dokumen ( id, kode_arsip, judul, status, bucket )
      `)
      .eq('id', id)
      .single()

    if (loanError && loanError.message?.includes('alasan_pengembalian')) {
      const fb = await admin
        .from('peminjaman')
        .select(`
          id, dokumen_id, peminjam_id, tanggal_pinjam, tanggal_kembali, status, keperluan, pengembalian_diajukan_at,
          dokumen:dokumen ( id, kode_arsip, judul, status, bucket )
        `)
        .eq('id', id)
        .single()
      loan = fb.data as any
      loanError = fb.error
    }

    if (loanError && loanError.message?.includes('pengembalian_diajukan_at')) {
      return NextResponse.json(
        {
          error:
            'Kolom pengembalian_diajukan_at belum tersedia di database. Jalankan migrasi SQL migrasi_m12_pengembalian_peminjaman.sql terlebih dahulu.',
        },
        { status: 500 }
      )
    }

    if (loanError || !loan) {
      return NextResponse.json(
        { error: 'Data peminjaman tidak ditemukan.' },
        { status: 404 }
      )
    }

    const doc = Array.isArray(loan.dokumen) ? loan.dokumen[0] : loan.dokumen
    const isBorrower = loan.peminjam_id === user.id
    const isPicPengelola =
      profile?.role === 'superadmin' ||
      (doc?.status === 'inaktif' && profile?.role === 'pic_inaktif') ||
      (doc?.status === 'aktif' && profile?.role === 'pic_aktif')

    if (!isBorrower && !isPicPengelola) {
      return NextResponse.json(
        { error: 'Akses Ditolak: Hanya peminjam dokumen atau PIC Arsip pengelola yang dapat memproses pengembalian.' },
        { status: 403 }
      )
    }

    if (loan.status !== 'Dipinjam') {
      return NextResponse.json(
        { error: `Dokumen tidak sedang dalam status Dipinjam (status saat ini: '${loan.status}').` },
        { status: 400 }
      )
    }

    const userNama = profile?.nama_lengkap || profile?.nama || user.email || 'Pengguna'
    const nowIso = new Date().toISOString()

    // LANGKAH 1: Peminjam (staff / non-PIC pengelola) mengajukan Pengembalian -> menunggu penerimaan PIC
    if (isBorrower && !isPicPengelola && !loan.pengembalian_diajukan_at) {
      if (!alasanPengembalian) {
        return NextResponse.json(
          { error: 'Alasan pengembalian wajib diisi.' },
          { status: 400 }
        )
      }
      const jumlahKata = hitungJumlahKata(alasanPengembalian)
      if (jumlahKata < MIN_KATA_KEPERLUAN) {
        return NextResponse.json(
          { error: `Alasan pengembalian minimal ${MIN_KATA_KEPERLUAN} kata (saat ini ${jumlahKata} kata).` },
          { status: 400 }
        )
      }

      let tglAjukanIso = nowIso
      if (tanggalPengembalianRaw) {
        const minPinjamYmd = loan.tanggal_pinjam ? String(loan.tanggal_pinjam).slice(0, 10) : ''
        if (minPinjamYmd && tanggalPengembalianRaw < minPinjamYmd) {
          return NextResponse.json(
            { error: 'Tanggal pengembalian tidak boleh lebih awal dari tanggal peminjaman.' },
            { status: 400 }
          )
        }
        const parsed = new Date(`${tanggalPengembalianRaw}T12:00:00`)
        if (!Number.isNaN(parsed.getTime())) {
          tglAjukanIso = parsed.toISOString()
        }
      }

      let { data: updatedLoan, error: upError } = await admin
        .from('peminjaman')
        .update({
          pengembalian_diajukan_at: tglAjukanIso,
          alasan_pengembalian: alasanPengembalian,
        })
        .eq('id', loan.id)
        .select()
        .single()

      if (upError && upError.message?.includes('alasan_pengembalian')) {
        const fallback = await admin
          .from('peminjaman')
          .update({ pengembalian_diajukan_at: tglAjukanIso })
          .eq('id', loan.id)
          .select()
          .single()
        updatedLoan = fallback.data
        upError = fallback.error
      }

      if (upError) {
        return NextResponse.json({ error: upError.message }, { status: 500 })
      }

      await catatLogAktivitas({
        dokumen_id: loan.dokumen_id,
        user_id: user.id,
        aksi: 'peminjaman',
        keterangan: `Peminjam (${userNama}) mengembalikan arsip "${doc?.judul}" (${doc?.kode_arsip}) pada ${new Date(tglAjukanIso).toLocaleDateString('id-ID')}. Alasan: "${alasanPengembalian}". Menunggu konfirmasi penerimaan PIC Arsip.`,
      })

      await kirimNotifikasiKePeran({
        roles: doc?.status === 'aktif' ? ['pic_aktif'] : ['pic_inaktif'],
        judul: 'Berkas Dikembalikan Peminjam — Menunggu Penerimaan PIC',
        isi: `Peminjam (${userNama}) telah mengembalikan dokumen "${doc?.judul}" (${doc?.kode_arsip}) pada ${new Date(tglAjukanIso).toLocaleDateString('id-ID')} dengan alasan: "${alasanPengembalian}". Silakan terima dan konfirmasi untuk menerbitkan Berita Acara Pengembalian.`,
        dokumenId: loan.dokumen_id,
      })

      return NextResponse.json({
        success: true,
        step: 'menunggu_penerimaan_pic',
        message: 'Pengembalian arsip berhasil diajukan. Menunggu konfirmasi penerimaan oleh PIC Arsip.',
        data: updatedLoan,
      })
    }

    // Jika peminjam klik ulang saat sudah diajukan tapi belum diterima PIC
    if (isBorrower && !isPicPengelola && loan.pengembalian_diajukan_at) {
      return NextResponse.json(
        { error: 'Pengembalian sudah diajukan dan sedang menunggu penerimaan oleh PIC Arsip.' },
        { status: 400 }
      )
    }

    // LANGKAH 2: PIC Arsip memindai (scan) berkas yang dikembalikan untuk mengubah status menjadi 'Dikembalikan'
    if (!isPicPengelola) {
      return NextResponse.json(
        {
          error:
            'Akses Ditolak: Hanya PIC Arsip pengelola yang dapat memindai & menerima pengembalian dokumen.',
        },
        { status: 403 }
      )
    }

    if (aksiKembali === 'tolak_kembali') {
      if (!loan.pengembalian_diajukan_at) {
        return NextResponse.json(
          { error: 'Belum ada pengajuan pengembalian untuk ditolak.' },
          { status: 400 }
        )
      }
      if (!alasanTolakKembali) {
        return NextResponse.json(
          { error: 'Alasan penolakan pengembalian wajib diisi.' },
          { status: 400 }
        )
      }

      let { data: updatedLoan, error: upError } = await admin
        .from('peminjaman')
        .update({
          pengembalian_diajukan_at: null,
          alasan_pengembalian: null,
        })
        .eq('id', loan.id)
        .select()
        .single()

      if (upError && upError.message?.includes('alasan_pengembalian')) {
        const fb = await admin
          .from('peminjaman')
          .update({ pengembalian_diajukan_at: null })
          .eq('id', loan.id)
          .select()
          .single()
        updatedLoan = fb.data
        upError = fb.error
      }

      if (upError) {
        return NextResponse.json({ error: upError.message }, { status: 500 })
      }

      await catatLogAktivitas({
        dokumen_id: loan.dokumen_id,
        user_id: user.id,
        aksi: 'peminjaman',
        keterangan: `PIC Arsip (${userNama}) menolak pengembalian arsip "${doc?.judul}" (${doc?.kode_arsip}). Alasan: "${alasanTolakKembali}". Status tetap Dipinjam.`,
      })

      await kirimNotifikasiKeUser({
        userId: loan.peminjam_id,
        judul: 'Pengembalian Arsip Ditolak PIC',
        isi: `Pengembalian arsip "${doc?.judul}" (${doc?.kode_arsip}) ditolak oleh PIC Arsip (${userNama}). Alasan: "${alasanTolakKembali}". Silakan perbaiki dan ajukan pengembalian kembali.`,
        dokumenId: loan.dokumen_id,
      })

      return NextResponse.json({
        success: true,
        step: 'ditolak_pic',
        message: 'Pengembalian arsip ditolak. Status kembali ke Dipinjam dan peminjam telah diberi tahu.',
        data: updatedLoan,
      })
    }

    // ATURAN KERAS: Wajib scan ulang QR/Barcode kode arsip fisik saat PIC menerima pengembalian
    const rawScan =
      typeof body.scanned_kode_arsip === 'string'
        ? body.scanned_kode_arsip
        : typeof body.kode_scan === 'string'
          ? body.kode_scan
          : ''
    const scannedKode = normalisasiKodeScan(rawScan)

    if (!scannedKode) {
      return NextResponse.json(
        {
          error:
            'Wajib memindai (scan) ulang QR/Barcode kode arsip berkas fisik terlebih dahulu sebelum menerima pengembalian dokumen.',
        },
        { status: 400 }
      )
    }

    if (!isKodeScanCocok(rawScan, doc?.kode_arsip)) {
      return NextResponse.json(
        {
          error: `Kode arsip hasil scan (${scannedKode}) tidak cocok dengan dokumen yang dikembalikan (${doc?.kode_arsip || '-'}). Pastikan fisik berkas yang diterima benar.`,
        },
        { status: 400 }
      )
    }

    const tanggalKembaliFinal = loan.pengembalian_diajukan_at || nowIso
    const nomorBaKembali = await hitungNomorBaPengembalian(admin, loan.id, tanggalKembaliFinal)

    let { data: updatedLoan, error: upError } = await admin
      .from('peminjaman')
      .update({
        status: 'Dikembalikan',
        tanggal_kembali: tanggalKembaliFinal,
        pic_inaktif_id: user.id,
        nomor_ba_kembali: nomorBaKembali,
      })
      .eq('id', loan.id)
      .select()
      .single()

    if (upError && upError.message?.includes('nomor_ba_kembali')) {
      const fb = await admin
        .from('peminjaman')
        .update({
          status: 'Dikembalikan',
          tanggal_kembali: tanggalKembaliFinal,
          pic_inaktif_id: user.id,
        })
        .eq('id', loan.id)
        .select()
        .single()
      updatedLoan = fb.data
      upError = fb.error
    }

    if (upError) {
      return NextResponse.json({ error: upError.message }, { status: 500 })
    }

    await catatLogAktivitas({
      dokumen_id: loan.dokumen_id,
      user_id: user.id,
      aksi: 'peminjaman',
      keterangan: `PIC Arsip (${userNama}) menerima kembali dan menyimpan dokumen "${doc?.judul}" (${doc?.kode_arsip}) terverifikasi via scan ulang QR/Barcode. Status peminjaman: Dikembalikan. Berita Acara Pengembalian diterbitkan (${nomorBaKembali}).`,
    })

    await kirimNotifikasiKeUser({
      userId: loan.peminjam_id,
      judul: `Pengembalian Berkas Diterima (Scan Terverifikasi) & BA Terbit — ${nomorBaKembali}`,
      isi: `Dokumen "${doc?.judul}" (${doc?.kode_arsip}) telah dipindai (scan) ulang dan diterima kembali oleh PIC Arsip (${userNama}). Berita Acara Pengembalian (${nomorBaKembali}) sudah dapat diunduh.`,
      dokumenId: loan.dokumen_id,
    })

    return NextResponse.json({
      success: true,
      step: 'dikembalikan',
      nomorBa: nomorBaKembali,
      baKembaliPdfUrl: `/api/peminjaman/${loan.id}/ba-pdf?jenis=pengembalian`,
      message:
        `Scan ulang cocok! Dokumen berhasil diterima kembali (Status: Dikembalikan) dan Berita Acara Pengembalian (${nomorBaKembali}) siap diunduh.`,
      data: updatedLoan,
    })
  } catch (err: unknown) {
    console.error('Error in POST /api/peminjaman/[id]/kembali:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

