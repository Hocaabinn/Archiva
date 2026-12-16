import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  catatLogAktivitas,
  kirimNotifikasiKePeran,
} from '@/lib/server-dokumen'
import { hitungJumlahKata, MIN_KATA_KEPERLUAN } from '@/lib/peminjaman-validasi'

export const dynamic = 'force-dynamic'

/**
 * POST /api/peminjaman/ajukan
 * Mengajukan peminjaman dokumen Inaktif (Blueprint 3.6 & Kamus Data 4.4).
 * - Pengguna login mengajukan ke PIC Arsip Inaktif.
 * - ATURAN KERAS: Hanya dokumen dengan status 'inaktif' yang dapat dipinjam.
 * - Status dokumen TETAP 'inaktif' dan file TETAP di bucket 'arsip-inaktif'.
 * - Tidak ada batas lama pinjam atau pengembalian otomatis.
 */
export async function POST(request: NextRequest) {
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
      .select('id, nama, nama_lengkap, role')
      .eq('id', user.id)
      .single()

    if (!profile) {
      return NextResponse.json(
        { error: 'Profil pengguna tidak ditemukan.' },
        { status: 403 }
      )
    }

    const body = await request.json().catch(() => ({}))
    const dokumenId = body.dokumen_id
    const keperluan = (body.keperluan || '').trim()
    const tanggalPinjamRaw = typeof body.tanggal_pinjam === 'string' ? body.tanggal_pinjam.trim() : ''
    const tanggalKembaliRaw = typeof body.tanggal_kembali === 'string' ? body.tanggal_kembali.trim() : ''

    if (!dokumenId) {
      return NextResponse.json(
        { error: 'ID dokumen wajib dipilih untuk pengajuan peminjaman.' },
        { status: 400 }
      )
    }

    if (!keperluan) {
      return NextResponse.json(
        { error: 'Keperluan peminjaman wajib diisi.' },
        { status: 400 }
      )
    }

    const jumlahKata = hitungJumlahKata(keperluan)
    if (jumlahKata < MIN_KATA_KEPERLUAN) {
      return NextResponse.json(
        { error: `Keperluan peminjaman minimal ${MIN_KATA_KEPERLUAN} kata (saat ini ${jumlahKata} kata).` },
        { status: 400 }
      )
    }

    const admin = createAdminClient()

    // Ambil data dokumen
    const { data: doc, error: docError } = await admin
      .from('dokumen')
      .select('id, kode_arsip, judul, status, bucket, lokasi_saat_ini')
      .eq('id', dokumenId)
      .single()

    if (docError || !doc) {
      return NextResponse.json(
        { error: 'Dokumen tidak ditemukan dalam sistem.' },
        { status: 404 }
      )
    }

    // Dokumen Aktif dan Inaktif dapat dipinjam; dokumen menunggu/ditolak/dibatalkan tidak dapat dipinjam
    if (doc.status !== 'inaktif' && doc.status !== 'aktif') {
      return NextResponse.json(
        {
          error: `Dokumen tidak dapat dipinjam karena status saat ini '${doc.status}'. Hanya dokumen berstatus Aktif atau Inaktif yang dapat dipinjam.`,
        },
        { status: 400 }
      )
    }

    // Cek apakah ada pengajuan aktif lain yang belum selesai untuk dokumen ini
    const { data: activeLoan } = await admin
      .from('peminjaman')
      .select('id, status, peminjam_id')
      .eq('dokumen_id', doc.id)
      .in('status', ['Diajukan', 'Disetujui', 'Dipinjam'])
      .maybeSingle()

    if (activeLoan) {
      return NextResponse.json(
        {
          error: `Dokumen ini sedang dalam status peminjaman (${activeLoan.status}) dan belum dikembalikan.`,
        },
        { status: 400 }
      )
    }

    let tanggalPinjamIso = new Date().toISOString()
    if (tanggalPinjamRaw) {
      const parsed = new Date(`${tanggalPinjamRaw}T12:00:00`)
      if (!Number.isNaN(parsed.getTime())) {
        tanggalPinjamIso = parsed.toISOString()
      }
    }

    let tanggalKembaliIso: string | null = null
    if (tanggalKembaliRaw) {
      const parsedKembali = new Date(`${tanggalKembaliRaw}T12:00:00`)
      if (!Number.isNaN(parsedKembali.getTime())) {
        if (parsedKembali.getTime() < new Date(tanggalPinjamIso).getTime()) {
          return NextResponse.json(
            { error: 'Tanggal pengembalian tidak boleh lebih awal dari tanggal peminjaman.' },
            { status: 400 }
          )
        }
        tanggalKembaliIso = parsedKembali.toISOString()
      }
    }

    // Insert ke tabel peminjaman
    const { data: newLoan, error: insError } = await admin
      .from('peminjaman')
      .insert({
        dokumen_id: doc.id,
        peminjam_id: user.id,
        tanggal_pinjam: tanggalPinjamIso,
        tanggal_kembali: tanggalKembaliIso,
        status: 'Diajukan',
        keperluan,
      })
      .select()
      .single()

    if (insError) {
      console.error('Error insert peminjaman:', insError)
      return NextResponse.json({ error: insError.message }, { status: 500 })
    }

    const peminjamNama = profile.nama_lengkap || profile.nama || user.email || 'Pengguna'

    // Catat ke log aktivitas
    await catatLogAktivitas({
      dokumen_id: doc.id,
      user_id: user.id,
      aksi: 'peminjaman',
      keterangan: `Pengajuan peminjaman dokumen ${doc.status.toUpperCase()} "${doc.judul}" (${doc.kode_arsip}) oleh ${peminjamNama}. Keperluan: "${keperluan}". Menunggu persetujuan Atasan.`,
    })

    // Kirim notifikasi sesuai status arsip: Aktif -> atasan_aktif & pic_aktif; Inaktif -> atasan_inaktif & pic_inaktif
    const targetRoles: ('atasan_aktif' | 'pic_aktif' | 'atasan_inaktif' | 'pic_inaktif')[] =
      doc.status === 'aktif'
        ? ['atasan_aktif', 'pic_aktif']
        : ['atasan_inaktif', 'pic_inaktif']

    await kirimNotifikasiKePeran({
      roles: targetRoles,
      judul: 'Pengajuan Peminjaman Dokumen (Menunggu Persetujuan Atasan)',
      isi: `${peminjamNama} mengajukan peminjaman dokumen ${doc.status.toUpperCase()} "${doc.judul}" (${doc.kode_arsip}). Keperluan: "${keperluan}".`,
      dokumenId: doc.id,
    })

    return NextResponse.json({
      success: true,
      message: 'Pengajuan peminjaman berhasil dikirim dan menunggu persetujuan Atasan.',
      data: newLoan,
    })
  } catch (err: unknown) {
    console.error('Error in POST /api/peminjaman/ajukan:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

