import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { generateBeritaAcaraPeminjamanPDF } from '@/lib/pdf-peminjaman'

export const dynamic = 'force-dynamic'

/**
 * GET /api/peminjaman/[id]/ba-pdf
 * Mengunduh Berita Acara Penyerahan Peminjaman Arsip (PDF).
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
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
    const { data: loan, error: loanErr } = await admin
      .from('peminjaman')
      .select(`
        id, dokumen_id, peminjam_id, pic_inaktif_id,
        tanggal_pinjam, tanggal_kembali, status, keperluan, created_at,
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

    if (loanErr || !loan) {
      return NextResponse.json({ error: 'Data peminjaman tidak ditemukan.' }, { status: 404 })
    }

    const role = profile?.role || 'staff'
    const isOwner = loan.peminjam_id === user.id
    const isPrivileged = ['superadmin', 'pic_inaktif', 'atasan_inaktif', 'atasan_aktif', 'pic_aktif'].includes(role)
    if (!isOwner && !isPrivileged) {
      return NextResponse.json({ error: 'Anda tidak memiliki akses ke Berita Acara ini.' }, { status: 403 })
    }

    if (loan.status !== 'Dipinjam' && loan.status !== 'Dikembalikan') {
      return NextResponse.json(
        { error: 'Berita Acara Penyerahan baru tersedia setelah dokumen disetujui Atasan dan diserahkan.' },
        { status: 400 }
      )
    }

    const doc: any = Array.isArray(loan.dokumen) ? loan.dokumen[0] : loan.dokumen
    const peminjam: any = Array.isArray(loan.peminjam) ? loan.peminjam[0] : loan.peminjam
    const penyerah: any = Array.isArray(loan.pic_inaktif) ? loan.pic_inaktif[0] : loan.pic_inaktif

    const tgl = new Date(loan.tanggal_pinjam || loan.created_at)
    const nomorBa = `BA-PINJAM/${tgl.getFullYear()}${String(tgl.getMonth() + 1).padStart(2, '0')}/${loan.id.slice(0, 6).toUpperCase()}`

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
      dokumen: {
        kodeArsip: doc?.kode_arsip || '-',
        judul: doc?.judul || '-',
        kategori: doc?.kategori_dokumen?.nama || 'Umum',
        statusArsip: doc?.status || 'inaktif',
        lokasi: doc?.lokasi_saat_ini || '-',
      },
      keperluan: loan.keperluan || '-',
      statusPeminjaman: loan.status,
      tanggalKembali: loan.tanggal_kembali || null,
    })

    return new NextResponse(Buffer.from(pdfBytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="Berita_Acara_Peminjaman_${loan.id.slice(0, 6).toUpperCase()}.pdf"`,
      },
    })
  } catch (err: unknown) {
    console.error('Error generate BA Peminjaman PDF:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

