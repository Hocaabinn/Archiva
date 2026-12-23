import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { kirimNotifikasiKePeran } from '@/lib/server-dokumen'
import { UserRole } from '@/types'

export const dynamic = 'force-dynamic'

/**
 * POST /api/dokumen/[id]/hapus-permanen
 * Menghapus permanen dokumen arsip beserta berkasnya di Storage.
 * Diizinkan untuk: superadmin, pic_aktif, atasan_aktif (non-inaktif), pic_inaktif, atasan_inaktif (inaktif).
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params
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

    const role = (profile?.role || 'staff') as UserRole
    const allowedRoles: UserRole[] = ['superadmin', 'pic_aktif', 'atasan_aktif', 'pic_inaktif', 'atasan_inaktif']

    // 1. Cek otorisasi peran (Staff dilarang keras menghapus)
    if (!allowedRoles.includes(role)) {
      return NextResponse.json(
        { error: 'Akses Ditolak: Anda tidak memiliki izin untuk menghapus dokumen.' },
        { status: 403 }
      )
    }

    const body = await req.json().catch(() => ({}))
    const alasanRaw = typeof body?.alasan === 'string' ? body.alasan.trim() : ''

    const admin = createAdminClient()

    // 2. Cek apakah dokumen ada
    const { data: doc, error: docErr } = await admin
      .from('dokumen')
      .select('id, kode_arsip, judul, status, file_path, bucket, boks_id, jumlah_halaman')
      .eq('id', id)
      .single()

    if (docErr || !doc) {
      return NextResponse.json({ error: 'Dokumen arsip tidak ditemukan.' }, { status: 404 })
    }

    if ((role === 'pic_aktif' || role === 'atasan_aktif') && doc.status === 'inaktif') {
      return NextResponse.json(
        { error: 'Dokumen berstatus Inaktif hanya dapat dihapus oleh PIC/Atasan Inaktif atau Superadmin.' },
        { status: 403 }
      )
    }
    if ((role === 'pic_inaktif' || role === 'atasan_inaktif') && doc.status !== 'inaktif') {
      return NextResponse.json(
        { error: 'PIC/Atasan Inaktif hanya dapat menghapus dokumen berstatus Inaktif.' },
        { status: 403 }
      )
    }

    // 3. Catat persetujuan Atasan jika ada (opsional untuk Superadmin)
    const { data: approvalLogs } = await admin
      .from('log_aktivitas')
      .select('id, aksi, keterangan, created_at')
      .eq('dokumen_id', id)
      .eq('aksi', 'persetujuan_hapus')
      .order('created_at', { ascending: false })
      .limit(1)

    const atasanLog = approvalLogs?.[0]

    // 4. Hapus berkas fisik digital dari Supabase Storage
    const targetBucket = doc.bucket || 'arsip-aktif'
    if (doc.file_path) {
      try {
        await admin.storage.from(targetBucket).remove([doc.file_path])
      } catch (storageErr) {
        console.warn(`Gagal menghapus file dari storage ${targetBucket}:`, storageErr)
      }
    }

    const namaAktor = profile?.nama_lengkap || profile?.email || role
    const alasanFinal = alasanRaw || `Dihapus langsung oleh ${namaAktor}`

    // 6. Catat log_aktivitas audit hapus_permanen
    await admin.from('log_aktivitas').insert({
      dokumen_id: null, // Tetap tersimpan meski baris dokumen dihapus
      user_id: user.id,
      aksi: 'hapus_permanen',
      keterangan: `${namaAktor} (${role}) menghapus permanen dokumen ${doc.kode_arsip} ("${doc.judul}"). Alasan: ${alasanFinal}.${atasanLog ? ` Catatan persetujuan Atasan (${atasanLog.created_at}).` : ''} Berkas storage dan data telah dimusnahkan.`,
    })

    // 7. Hapus baris dokumen dari database
    const { error: deleteErr } = await admin.from('dokumen').delete().eq('id', id)
    if (deleteErr) {
      return NextResponse.json({ error: deleteErr.message }, { status: 500 })
    }

    // 8. Kirim notifikasi ke setiap role pengguna (Pemberitahuan Penghapusan Dokumen)
    try {
      const allRoles: UserRole[] = [
        'pic_aktif',
        'atasan_aktif',
        'pic_inaktif',
        'atasan_inaktif',
        'staff',
        'superadmin',
      ]
      await kirimNotifikasiKePeran({
        roles: allRoles,
        judul: `Dokumen Dihapus: ${doc.kode_arsip}`,
        isi: `${namaAktor} telah menghapus permanen dokumen "${doc.judul}" (${doc.kode_arsip}). Alasan: ${alasanFinal}.`,
      })
    } catch (notifErr) {
      console.warn('Gagal menyebarkan notifikasi hapus ke seluruh peran:', notifErr)
    }

    return NextResponse.json({
      success: true,
      message: `Dokumen ${doc.kode_arsip} beserta berkas fisiknya berhasil dihapus permanen dari sistem.`,
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

