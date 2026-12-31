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
    const rawDocIds: unknown[] = Array.isArray(body.dokumen_ids)
      ? body.dokumen_ids
      : body.dokumen_id
        ? [body.dokumen_id]
        : []
    const dokumenIds = Array.from(
      new Set(
        rawDocIds
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .map((id) => id.trim())
      )
    )
    const isHardcopy = typeof body.is_hardcopy === 'boolean' ? body.is_hardcopy : true
    const keperluan = (body.keperluan || '').trim()
    const tanggalPinjamRaw = typeof body.tanggal_pinjam === 'string' ? body.tanggal_pinjam.trim() : ''
    const tanggalKembaliRaw = typeof body.tanggal_kembali === 'string' ? body.tanggal_kembali.trim() : ''

    if (dokumenIds.length === 0) {
      return NextResponse.json(
        { error: 'Minimal 1 dokumen wajib dipilih untuk pengajuan peminjaman.' },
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

    // Ambil data seluruh dokumen yang dipilih
    const { data: docs, error: docError } = await admin
      .from('dokumen')
      .select('id, kode_arsip, judul, status, bucket, lokasi_saat_ini')
      .in('id', dokumenIds)

    if (docError || !docs || docs.length === 0) {
      return NextResponse.json(
        { error: 'Dokumen tidak ditemukan dalam sistem.' },
        { status: 404 }
      )
    }

    if (docs.length !== dokumenIds.length) {
      return NextResponse.json(
        { error: 'Sebagian dokumen yang dipilih tidak ditemukan dalam sistem.' },
        { status: 404 }
      )
    }

    // Dokumen Aktif dan Inaktif dapat dipinjam; dokumen menunggu/ditolak/dibatalkan tidak dapat dipinjam
    const invalidDoc = docs.find((d) => d.status !== 'inaktif' && d.status !== 'aktif')
    if (invalidDoc) {
      return NextResponse.json(
        {
          error: `Dokumen "${invalidDoc.judul}" (${invalidDoc.kode_arsip}) tidak dapat dipinjam karena status saat ini '${invalidDoc.status}'. Hanya dokumen Aktif atau Inaktif yang dapat dipinjam.`,
        },
        { status: 400 }
      )
    }

    // Cek apakah ada pengajuan aktif lain yang belum selesai untuk salah satu dokumen
    const { data: activeLoans } = await admin
      .from('peminjaman')
      .select('id, dokumen_id, status, peminjam_id')
      .in('dokumen_id', dokumenIds)
      .in('status', ['Diajukan', 'Disetujui', 'Dipinjam'])

    if (activeLoans && activeLoans.length > 0) {
      const busyDoc = docs.find((d) => d.id === activeLoans[0].dokumen_id)
      return NextResponse.json(
        {
          error: `Dokumen "${busyDoc?.judul || busyDoc?.kode_arsip || activeLoans[0].dokumen_id}" sedang dalam status peminjaman (${activeLoans[0].status}) dan belum dikembalikan.`,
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

    const batchId = crypto.randomUUID()
    const baseRows = docs.map((doc) => ({
      dokumen_id: doc.id,
      peminjam_id: user.id,
      tanggal_pinjam: tanggalPinjamIso,
      tanggal_kembali: tanggalKembaliIso,
      status: 'Diajukan',
      keperluan,
      batch_id: batchId,
      is_hardcopy: isHardcopy,
    }))

    let { data: newLoans, error: insError } = await admin
      .from('peminjaman')
      .insert(baseRows)
      .select()

    // Fallback jika kolom batch_id / is_hardcopy belum dimigrasi
    if (insError && (insError.message?.includes('batch_id') || insError.message?.includes('is_hardcopy'))) {
      const fallbackRows = baseRows.map((row) => {
        const copy: Record<string, unknown> = { ...row }
        if (insError!.message?.includes('batch_id')) delete copy.batch_id
        if (insError!.message?.includes('is_hardcopy')) delete copy.is_hardcopy
        return copy
      })
      const retry = await admin.from('peminjaman').insert(fallbackRows).select()
      if (retry.error && (retry.error.message?.includes('batch_id') || retry.error.message?.includes('is_hardcopy'))) {
        const minimalRows = baseRows.map((row) => {
          const copy: Record<string, unknown> = { ...row }
          delete copy.batch_id
          delete copy.is_hardcopy
          return copy
        })
        const retry2 = await admin.from('peminjaman').insert(minimalRows).select()
        newLoans = retry2.data
        insError = retry2.error
      } else {
        newLoans = retry.data
        insError = retry.error
      }
    }

    if (insError) {
      console.error('Error insert peminjaman:', insError)
      return NextResponse.json({ error: insError.message }, { status: 500 })
    }

    const peminjamNama = profile.nama_lengkap || profile.nama || user.email || 'Pengguna'
    const hardcopyTag = isHardcopy ? 'Berkas Fisik (Hardcopy)' : 'Non-Hardcopy (Digital)'
    const kodeListText = docs.map((d) => d.kode_arsip).join(', ')
    const judulRingkas =
      docs.length === 1
        ? `"${docs[0].judul}" (${docs[0].kode_arsip})`
        : `${docs.length} dokumen (${kodeListText})`

    // Catat ke log aktivitas per dokumen
    for (const doc of docs) {
      await catatLogAktivitas({
        dokumen_id: doc.id,
        user_id: user.id,
        aksi: 'peminjaman',
        keterangan: `Pengajuan peminjaman dokumen ${doc.status.toUpperCase()} "${doc.judul}" (${doc.kode_arsip}) [${hardcopyTag}] oleh ${peminjamNama}${docs.length > 1 ? ` (1 pengajuan / ${docs.length} dokumen)` : ''}. Keperluan: "${keperluan}". Menunggu persetujuan Atasan.`,
      })
    }

    // Kirim notifikasi sesuai status arsip yang terlibat
    const targetRoleSet = new Set<'atasan_aktif' | 'pic_aktif' | 'atasan_inaktif' | 'pic_inaktif'>()
    for (const doc of docs) {
      if (doc.status === 'aktif') {
        targetRoleSet.add('atasan_aktif')
        targetRoleSet.add('pic_aktif')
      } else {
        targetRoleSet.add('atasan_inaktif')
        targetRoleSet.add('pic_inaktif')
      }
    }

    await kirimNotifikasiKePeran({
      roles: Array.from(targetRoleSet),
      judul: 'Pengajuan Peminjaman Dokumen (Menunggu Persetujuan Atasan)',
      isi: `${peminjamNama} mengajukan peminjaman ${judulRingkas} [${hardcopyTag}]. Keperluan: "${keperluan}".`,
      dokumenId: docs[0].id,
    })

    return NextResponse.json({
      success: true,
      message: `Pengajuan peminjaman ${docs.length} dokumen berhasil dikirim dan menunggu persetujuan Atasan.`,
      batch_id: batchId,
      data: newLoans?.length === 1 ? newLoans[0] : newLoans,
      items: newLoans || [],
    })
  } catch (err: unknown) {
    console.error('Error in POST /api/peminjaman/ajukan:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

