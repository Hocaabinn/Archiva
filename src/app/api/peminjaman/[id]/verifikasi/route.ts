import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  catatLogAktivitas,
  kirimNotifikasiKePeran,
  kirimNotifikasiKeUser,
} from '@/lib/server-dokumen'

export const dynamic = 'force-dynamic'

/**
 * POST /api/peminjaman/[id]/verifikasi
 * Alur peminjaman 2 tahap:
 * 1. Persetujuan Atasan (aksi: 'setujui_atasan' | 'tolak') pada status 'Diajukan':
 *    - Role: atasan_aktif, atasan_inaktif, atau superadmin.
 *    - 'setujui_atasan' -> status 'Disetujui', notifikasi ke PIC Inaktif & Peminjam.
 *    - 'tolak' -> status 'Ditolak', notifikasi ke Peminjam.
 * 2. Penyerahan Berkas & Terbit Berita Acara (aksi: 'serahkan' | 'setujui') pada status 'Disetujui':
 *    - Role: pic_inaktif (atau pic_aktif jika dokumen berstatus aktif, atau superadmin).
 *    - Status menjadi 'Dipinjam', Berita Acara Penyerahan PDF siap diunduh di /api/peminjaman/[id]/ba-pdf.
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
    const { data: loan, error: loanError } = await admin
      .from('peminjaman')
      .select(`
        id, dokumen_id, peminjam_id, status, keperluan,
        dokumen:dokumen ( id, kode_arsip, judul, status, bucket )
      `)
      .eq('id', id)
      .single()

    if (loanError || !loan) {
      return NextResponse.json({ error: 'Data peminjaman tidak ditemukan.' }, { status: 404 })
    }

    const aktorNama = profile.nama_lengkap || profile.nama || user.email || 'Petugas'
    const doc = Array.isArray(loan.dokumen) ? loan.dokumen[0] : loan.dokumen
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

      const { data: updatedLoan, error: upError } = await admin
        .from('peminjaman')
        .update({ status: 'Disetujui' })
        .eq('id', loan.id)
        .select()
        .single()

      if (upError) return NextResponse.json({ error: upError.message }, { status: 500 })

      await catatLogAktivitas({
        dokumen_id: loan.dokumen_id,
        user_id: user.id,
        aksi: 'peminjaman',
        keterangan: `Pengajuan peminjaman dokumen "${doc?.judul}" (${doc?.kode_arsip}) disetujui oleh Atasan (${aktorNama}). Menunggu penyerahan fisik oleh PIC Arsip.`,
      })

      await kirimNotifikasiKePeran({
        roles: doc?.status === 'aktif' ? ['pic_aktif'] : ['pic_inaktif'],
        judul: 'Peminjaman Disetujui Atasan — Siap Diserahkan',
        isi: `Atasan (${aktorNama}) menyetujui peminjaman dokumen "${doc?.judul}" (${doc?.kode_arsip}). Silakan serahkan berkas fisik dan terbitkan Berita Acara.`,
        dokumenId: loan.dokumen_id,
      })

      await kirimNotifikasiKeUser({
        userId: loan.peminjam_id,
        judul: 'Pengajuan Peminjaman Disetujui Atasan',
        isi: `Pengajuan peminjaman dokumen "${doc?.judul}" (${doc?.kode_arsip}) telah disetujui oleh Atasan (${aktorNama}). Menunggu penyerahan berkas dari PIC Arsip.`,
        dokumenId: loan.dokumen_id,
      })

      return NextResponse.json({
        success: true,
        message: 'Pengajuan peminjaman disetujui Atasan. Menunggu penyerahan berkas oleh PIC Arsip.',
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

    // TAHAP 2: PENYERAHAN BERKAS & TERBIT BERITA ACARA ('serahkan' / 'setujui')
    if (!isPenyerah) {
      return NextResponse.json(
        { error: 'Akses Ditolak: Hanya PIC Arsip pengelola yang berhak menyerahkan berkas peminjaman.' },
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

    const { data: updatedLoan, error: upError } = await admin
      .from('peminjaman')
      .update({
        status: 'Dipinjam',
        pic_inaktif_id: user.id,
        tanggal_pinjam: new Date().toISOString(),
      })
      .eq('id', loan.id)
      .select()
      .single()

    if (upError) return NextResponse.json({ error: upError.message }, { status: 500 })

    await catatLogAktivitas({
      dokumen_id: loan.dokumen_id,
      user_id: user.id,
      aksi: 'peminjaman',
      keterangan: `Berkas dokumen "${doc?.judul}" (${doc?.kode_arsip}) diserahkan kepada peminjam oleh ${aktorNama}. Berita Acara Penyerahan diterbitkan. Status peminjaman: Dipinjam.`,
    })

    await kirimNotifikasiKeUser({
      userId: loan.peminjam_id,
      judul: 'Berkas Peminjaman Diserahkan & Berita Acara Terbit',
      isi: `Berkas "${doc?.judul}" (${doc?.kode_arsip}) telah diserahkan oleh ${aktorNama}. Anda dapat mengunduh Berita Acara Penyerahan (PDF) di menu Peminjaman.`,
      dokumenId: loan.dokumen_id,
    })

    return NextResponse.json({
      success: true,
      message: 'Berkas berhasil diserahkan (Status: Dipinjam) dan Berita Acara Penyerahan siap diunduh.',
      baPdfUrl: `/api/peminjaman/${loan.id}/ba-pdf`,
      data: updatedLoan,
    })
  } catch (err: unknown) {
    console.error('Error in POST /api/peminjaman/[id]/verifikasi:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
