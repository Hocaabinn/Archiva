import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { kirimNotifikasiKePeran } from '@/lib/server-dokumen'
import { UserRole } from '@/types'

export const dynamic = 'force-dynamic'

/**
 * POST /api/dokumen/hapus-massal
 * Superadmin menghapus permanen beberapa dokumen arsip sekaligus.
 */
export async function POST(req: NextRequest) {
  try {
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
    if (!allowedRoles.includes(role)) {
      return NextResponse.json(
        { error: 'Akses Ditolak: Anda tidak memiliki izin untuk menghapus dokumen.' },
        { status: 403 }
      )
    }

    const body = await req.json().catch(() => ({}))
    const rawIds: unknown = body?.ids
    const alasanRaw: string = typeof body?.alasan === 'string' ? body.alasan.trim() : ''

    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      return NextResponse.json({ error: 'Pilih minimal satu dokumen untuk dihapus.' }, { status: 400 })
    }

    const ids = Array.from(new Set(rawIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)))
    if (ids.length === 0) {
      return NextResponse.json({ error: 'Daftar ID dokumen tidak valid.' }, { status: 400 })
    }

    const admin = createAdminClient()

    const { data: rawDocs, error: fetchErr } = await admin
      .from('dokumen')
      .select('id, kode_arsip, judul, status, file_path, bucket')
      .in('id', ids)

    if (fetchErr) {
      return NextResponse.json({ error: fetchErr.message }, { status: 500 })
    }

    const docs = (rawDocs || []).filter((d) => {
      if (role === 'superadmin') return true
      if (role === 'pic_aktif' || role === 'atasan_aktif') return d.status !== 'inaktif'
      if (role === 'pic_inaktif' || role === 'atasan_inaktif') return d.status === 'inaktif'
      return false
    })

    if (docs.length === 0) {
      return NextResponse.json(
        { error: 'Tidak ada dokumen yang valid untuk dihapus oleh peran Anda.' },
        { status: 403 }
      )
    }

    const foundIds = docs.map((d) => d.id)

    // Hapus baris dokumen di database terlebih dahulu
    const { error: deleteErr } = await admin.from('dokumen').delete().in('id', foundIds)
    if (deleteErr) {
      return NextResponse.json({ error: deleteErr.message }, { status: 500 })
    }

    // Bersihkan file di Storage hanya jika tidak lagi dipakai oleh dokumen lain yang tersisa
    const byBucket = new Map<string, Set<string>>()
    for (const d of docs) {
      if (!d.file_path) continue
      const b = d.bucket || 'arsip-aktif'
      if (!byBucket.has(b)) byBucket.set(b, new Set())
      byBucket.get(b)!.add(d.file_path)
    }

    for (const [bucket, pathSet] of byBucket.entries()) {
      const candidatePaths = Array.from(pathSet)
      if (candidatePaths.length === 0) continue

      const { data: stillUsed } = await admin
        .from('dokumen')
        .select('file_path')
        .in('file_path', candidatePaths)

      const usedSet = new Set((stillUsed || []).map((r) => r.file_path))
      const toRemove = candidatePaths.filter((p) => !usedSet.has(p))

      if (toRemove.length > 0) {
        try {
          await admin.storage.from(bucket).remove(toRemove)
        } catch (storageErr) {
          console.warn(`Gagal membersihkan berkas storage (${bucket}):`, storageErr)
        }
      }
    }

    const namaAktor = profile?.nama_lengkap || profile?.email || role
    const alasan = alasanRaw || `Dihapus massal oleh ${namaAktor}`
    const contohKode = docs
      .slice(0, 5)
      .map((d) => d.kode_arsip)
      .join(', ')
    const sisaTeks = docs.length > 5 ? ` dan ${docs.length - 5} dokumen lainnya` : ''

    await admin.from('log_aktivitas').insert({
      dokumen_id: null,
      user_id: user.id,
      aksi: 'hapus_permanen',
      keterangan: `${namaAktor} (${role}) menghapus permanen ${docs.length} dokumen secara massal (${contohKode}${sisaTeks}). Alasan: ${alasan}.`,
    })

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
        judul: `${docs.length} Dokumen Dihapus Massal`,
        isi: `${namaAktor} telah menghapus permanen ${docs.length} dokumen (${contohKode}${sisaTeks}). Alasan: ${alasan}.`,
      })
    } catch (notifErr) {
      console.warn('Gagal menyebarkan notifikasi hapus massal:', notifErr)
    }

    return NextResponse.json({
      success: true,
      deletedCount: docs.length,
      message: `${docs.length} dokumen beserta berkasnya berhasil dihapus permanen.`,
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

