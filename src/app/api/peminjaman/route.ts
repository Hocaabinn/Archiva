import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

/**
 * GET /api/peminjaman
 * Mengambil daftar peminjaman dokumen inaktif.
 * - Pengaju (user): hanya melihat riwayat peminjaman miliknya.
 * - Admin, PIC Arsip, Atasan, Accounting: melihat semua peminjaman.
 * - Viewer: ditolak (tidak berhak melihat operasional peminjaman).
 */
export async function GET(request: NextRequest) {
  try {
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
      .select('id, role')
      .eq('id', user.id)
      .single()

    const role = profile?.role || 'staff'

    const admin = createAdminClient()
    const buildQuery = (extraCols: string[]) => {
      const extra = extraCols.length > 0 ? `${extraCols.join(', ')}, ` : ''
      let query = admin
        .from('peminjaman')
        .select(`
        id, dokumen_id, peminjam_id, pic_inaktif_id,
        tanggal_pinjam, tanggal_kembali, ${extra}status, keperluan, created_at,
        dokumen:dokumen (
          id, kode_arsip, judul, status, lokasi_saat_ini, bucket, boks_id, disetujui_oleh,
          kategori_dokumen ( nama )
        ),
        peminjam:profiles!peminjaman_peminjam_id_fkey (
          id, nama_lengkap, email, nomor_pegawai, jabatan
        ),
        pic_inaktif:profiles!peminjaman_pic_inaktif_id_fkey (
          id, nama_lengkap, email
        )
      `)
        .order('created_at', { ascending: false })

      // Pengguna non-pengelola/atasan hanya melihat peminjamannya sendiri
      if (
        role !== 'superadmin' &&
        role !== 'pic_inaktif' &&
        role !== 'pic_aktif' &&
        role !== 'atasan_inaktif' &&
        role !== 'atasan_aktif'
      ) {
        query = query.eq('peminjam_id', user.id)
      }

      return query
    }

    let optionalCols = [
      'pengembalian_diajukan_at',
      'alasan_penolakan',
      'alasan_pengembalian',
      'alasan_persetujuan',
      'batch_id',
      'is_hardcopy',
      'nomor_ba_pinjam',
      'nomor_ba_kembali',
    ]
    let { data: list, error: qError } = await buildQuery(optionalCols)

    // Fallback granular: hanya hapus kolom opsional yang belum dimigrasi agar pengembalian_diajukan_at tetap terbaca
    while (qError && optionalCols.length > 0) {
      const missingCol = optionalCols.find((c) => qError!.message?.includes(c))
      if (!missingCol) break
      optionalCols = optionalCols.filter((c) => c !== missingCol)
      const retry = await buildQuery(optionalCols)
      list = retry.data
      qError = retry.error
    }

    if (qError) {
      console.error('Error fetching peminjaman:', qError)
      return NextResponse.json({ error: qError.message }, { status: 500 })
    }

    // Pisahkan ruang lingkup Aktif vs Inaktif per role (tetap tampilkan jika user adalah peminjamnya sendiri)
    let filteredList = list || []
    if (role === 'pic_aktif' || role === 'atasan_aktif') {
      filteredList = filteredList.filter((item: any) => {
        const doc = Array.isArray(item.dokumen) ? item.dokumen[0] : item.dokumen
        return doc?.status === 'aktif' || item.peminjam_id === user.id
      })
    } else if (role === 'pic_inaktif' || role === 'atasan_inaktif') {
      filteredList = filteredList.filter((item: any) => {
        const doc = Array.isArray(item.dokumen) ? item.dokumen[0] : item.dokumen
        return doc?.status === 'inaktif' || item.peminjam_id === user.id
      })
    }

    // Ambil status peminjaman aktif lintas seluruh pengguna (hanya dokumen_id & status)
    // untuk menandai dan mengunci dokumen yang sedang dipinjam / sedang proses pinjam di modal Ajukan Peminjaman.
    const { data: globalActive } = await admin
      .from('peminjaman')
      .select('dokumen_id, status')
      .in('status', ['Diajukan', 'Disetujui', 'Dipinjam'])

    const activeDocLoans: Record<string, string> = {}
    for (const row of globalActive || []) {
      if (row.dokumen_id && row.status) {
        activeDocLoans[row.dokumen_id] = row.status
      }
    }

    return NextResponse.json({
      success: true,
      data: filteredList,
      active_doc_loans: activeDocLoans,
    })
  } catch (err: unknown) {
    console.error('Error in GET /api/peminjaman:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

