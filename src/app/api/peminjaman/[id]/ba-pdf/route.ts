import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  generateBeritaAcaraPeminjamanPDF,
  generateBeritaAcaraPengembalianPDF,
} from '@/lib/pdf-peminjaman'
import {
  hitungNomorBaPeminjaman,
  hitungNomorBaPengembalian,
} from '@/lib/server-peminjaman'

export const dynamic = 'force-dynamic'

/**
 * GET /api/peminjaman/[id]/ba-pdf?jenis=peminjaman|pengembalian
 * Mengunduh Berita Acara Penyerahan Peminjaman atau Pengembalian Arsip (PDF).
 * - BA Peminjaman hanya terbit setelah scan serah terima fisik selesai (status Dipinjam / Dikembalikan).
 * - Nomor BA bersifat berurutan per bulan (BA-PINJAM/YYYY/MM/0001 dan BA-KEMBALI/YYYY/MM/0001).
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const jenis = request.nextUrl.searchParams.get('jenis') === 'pengembalian' ? 'pengembalian' : 'peminjaman'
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

    const admin = createAdminClient()
    const buildLoanQuery = (extraCols: string[]) => {
      const extra = extraCols.length > 0 ? `${extraCols.join(', ')}, ` : ''
      return admin
        .from('peminjaman')
        .select(`
        id, dokumen_id, peminjam_id, pic_inaktif_id,
        tanggal_pinjam, tanggal_kembali, status, keperluan, ${extra}created_at,
        dokumen:dokumen (
          id, kode_arsip, judul, status, lokasi_saat_ini,
          kategori_dokumen ( nama )
        ),
        peminjam:profiles!peminjaman_peminjam_id_fkey (
          id, nama_lengkap, email, nomor_pegawai, jabatan
        ),
        pic_inaktif:profiles!peminjaman_pic_inaktif_id_fkey (
          id, nama_lengkap, email
        )
      `)
        .eq('id', id)
        .single()
    }

    let optionalCols = ['alasan_pengembalian', 'nomor_ba_pinjam', 'nomor_ba_kembali', 'batch_id', 'is_hardcopy']
    let res = await buildLoanQuery(optionalCols)
    let loan: any = res.data
    let loanErr = res.error
    while (loanErr && optionalCols.length > 0) {
      const missingCol = optionalCols.find((c) => loanErr!.message?.includes(c))
      if (!missingCol) break
      optionalCols = optionalCols.filter((c) => c !== missingCol)
      const retry = await buildLoanQuery(optionalCols)
      loan = retry.data
      loanErr = retry.error
    }

    if (loanErr || !loan) {
      return NextResponse.json({ error: 'Data peminjaman tidak ditemukan.' }, { status: 404 })
    }

    const role = profile?.role || 'staff'
    const isOwner = loan.peminjam_id === user.id
    const isPrivileged = ['superadmin', 'pic_inaktif', 'atasan_inaktif', 'atasan_aktif', 'pic_aktif'].includes(role)
    if (!isOwner && !isPrivileged) {
      return NextResponse.json({ error: 'Anda tidak memiliki akses ke Berita Acara ini.' }, { status: 403 })
    }

    if (jenis === 'pengembalian') {
      if (loan.status !== 'Dikembalikan') {
        return NextResponse.json(
          { error: 'Berita Acara Pengembalian baru tersedia setelah dokumen diterima kembali oleh PIC Arsip.' },
          { status: 400 }
        )
      }

      const doc: any = Array.isArray(loan.dokumen) ? loan.dokumen[0] : loan.dokumen
      const peminjam: any = Array.isArray(loan.peminjam) ? loan.peminjam[0] : loan.peminjam
      const penerima: any = Array.isArray(loan.pic_inaktif) ? loan.pic_inaktif[0] : loan.pic_inaktif

      const nomorBaKembali = await hitungNomorBaPengembalian(
        admin,
        loan.id,
        loan.tanggal_kembali || loan.created_at,
        (loan as any).nomor_ba_kembali
      )
      const safeFileSuffix = nomorBaKembali.replace(/[^A-Za-z0-9_-]/g, '_')

      const pdfBytes = await generateBeritaAcaraPengembalianPDF({
        nomorBa: nomorBaKembali,
        tanggalPengembalian: loan.tanggal_kembali || new Date().toISOString(),
        tanggalPinjam: loan.tanggal_pinjam || loan.created_at,
        peminjam: {
          nama: peminjam?.nama_lengkap || peminjam?.email || 'Peminjam',
          email: peminjam?.email || '-',
          jabatan: peminjam?.jabatan || undefined,
          nomorPegawai: peminjam?.nomor_pegawai || undefined,
        },
        penerima: {
          nama: penerima?.nama_lengkap || penerima?.email || 'PIC Arsip',
          email: penerima?.email || '-',
          peran: doc?.status === 'aktif' ? 'PIC Arsip Aktif' : 'PIC Arsip Inaktif',
        },
        dokumen: {
          kodeArsip: doc?.kode_arsip || '-',
          judul: doc?.judul || '-',
          kategori: doc?.kategori_dokumen?.nama || 'Umum',
          statusArsip: doc?.status || 'inaktif',
          lokasi: doc?.lokasi_saat_ini || '-',
        },
        keperluan: loan.keperluan || '-',
        alasanPengembalian: (loan as any).alasan_pengembalian || null,
      })

      return new NextResponse(Buffer.from(pdfBytes), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `inline; filename="Berita_Acara_Pengembalian_${safeFileSuffix}.pdf"`,
        },
      })
    }

    // ATURAN KERAS: Berita Acara Peminjaman baru terbit setelah berkas fisik dipindai (scan) & diserahkan (status Dipinjam / Dikembalikan)
    if (loan.status !== 'Dipinjam' && loan.status !== 'Dikembalikan') {
      return NextResponse.json(
        {
          error:
            'Berita Acara Peminjaman baru terbit setelah berkas fisik dipindai (scan) QR/Barcode dan diserahterimakan oleh PIC Arsip kepada peminjam.',
        },
        { status: 400 }
      )
    }

    const doc: any = Array.isArray(loan.dokumen) ? loan.dokumen[0] : loan.dokumen
    const peminjam: any = Array.isArray(loan.peminjam) ? loan.peminjam[0] : loan.peminjam
    const penyerah: any = Array.isArray(loan.pic_inaktif) ? loan.pic_inaktif[0] : loan.pic_inaktif

    // Kumpulkan semua dokumen dalam batch yang sama (jika 1 pengajuan multi-dokumen) -> 1 BA Peminjaman
    let batchLoans: any[] = [loan]
    if (loan.batch_id) {
      const { data: siblings } = await admin
        .from('peminjaman')
        .select(`
          id, dokumen_id, tanggal_pinjam, tanggal_kembali, status, nomor_ba_pinjam, created_at,
          dokumen:dokumen (
            id, kode_arsip, judul, status, lokasi_saat_ini,
            kategori_dokumen ( nama )
          )
        `)
        .eq('batch_id', loan.batch_id)
        .in('status', ['Dipinjam', 'Dikembalikan'])
        .order('created_at', { ascending: true })

      if (siblings && siblings.length > 0) {
        batchLoans = siblings
      }
    } else if (loan.created_at && loan.peminjam_id && loan.keperluan) {
      // Fallback bila kolom batch_id belum dimigrasi: cek pengajuan dengan peminjam & keperluan sama dalam jendela ±5 detik
      const createdMs = new Date(loan.created_at).getTime()
      if (!Number.isNaN(createdMs)) {
        const minIso = new Date(createdMs - 5000).toISOString()
        const maxIso = new Date(createdMs + 5000).toISOString()
        const { data: siblings } = await admin
          .from('peminjaman')
          .select(`
            id, dokumen_id, tanggal_pinjam, tanggal_kembali, status, created_at,
            dokumen:dokumen (
              id, kode_arsip, judul, status, lokasi_saat_ini,
              kategori_dokumen ( nama )
            )
          `)
          .eq('peminjam_id', loan.peminjam_id)
          .eq('keperluan', loan.keperluan)
          .in('status', ['Dipinjam', 'Dikembalikan'])
          .gte('created_at', minIso)
          .lte('created_at', maxIso)
          .order('created_at', { ascending: true })

        if (siblings && siblings.length > 1) {
          batchLoans = siblings
        }
      }
    }

    const existingBatchBa =
      (loan as any).nomor_ba_pinjam ||
      batchLoans.find((b) => typeof b.nomor_ba_pinjam === 'string' && b.nomor_ba_pinjam.trim())?.nomor_ba_pinjam ||
      null

    const nomorBa = await hitungNomorBaPeminjaman(
      admin,
      loan.id,
      loan.tanggal_pinjam || loan.created_at,
      existingBatchBa,
      (loan as any).batch_id || null
    )
    const safeFileSuffix = nomorBa.replace(/[^A-Za-z0-9_-]/g, '_')

    const dokumenList = batchLoans.map((item) => {
      const d: any = Array.isArray(item.dokumen) ? item.dokumen[0] : item.dokumen
      return {
        kodeArsip: d?.kode_arsip || '-',
        judul: d?.judul || '-',
        kategori: d?.kategori_dokumen?.nama || 'Umum',
        statusArsip: d?.status || 'inaktif',
        lokasi: d?.lokasi_saat_ini || '-',
      }
    })

    const pdfBytes = await generateBeritaAcaraPeminjamanPDF({
      nomorBa,
      tanggalPenyerahan: loan.tanggal_pinjam || loan.created_at,
      peminjam: {
        nama: peminjam?.nama_lengkap || peminjam?.email || 'Peminjam',
        email: peminjam?.email || '-',
        jabatan: peminjam?.jabatan || undefined,
        nomorPegawai: peminjam?.nomor_pegawai || undefined,
      },
      penyerah: {
        nama: penyerah?.nama_lengkap || penyerah?.email || 'PIC Arsip',
        email: penyerah?.email || '-',
        peran: doc?.status === 'aktif' ? 'PIC Arsip Aktif' : 'PIC Arsip Inaktif',
      },
      dokumenList,
      isHardcopy: typeof (loan as any).is_hardcopy === 'boolean' ? (loan as any).is_hardcopy : true,
      keperluan: loan.keperluan || '-',
      statusPeminjaman: loan.status === 'Dipinjam' ? 'Sedang Dipinjam' : loan.status,
      tanggalKembali: loan.tanggal_kembali || null,
    })

    return new NextResponse(Buffer.from(pdfBytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="Berita_Acara_Peminjaman_${safeFileSuffix}.pdf"`,
      },
    })
  } catch (err: unknown) {
    console.error('Error generate BA Peminjaman PDF:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

