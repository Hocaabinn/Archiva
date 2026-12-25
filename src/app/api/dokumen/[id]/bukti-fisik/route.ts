import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { cekAksesBacaDokumen } from '@/lib/server-dokumen'

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params
    if (!id) {
      return NextResponse.json({ error: 'ID dokumen wajib diisi.' }, { status: 400 })
    }

    const supabase = await createClient()
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser()

    if (authErr || !user) {
      return NextResponse.json({ error: 'Tidak terautentikasi.' }, { status: 401 })
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role, unit_id')
      .eq('id', user.id)
      .single()

    if (!profile) {
      return NextResponse.json({ error: 'Profil pengguna tidak ditemukan.' }, { status: 403 })
    }

    const admin = createAdminClient()
    const { data: doc, error: docErr } = await admin
      .from('dokumen')
      .select('id, bucket, status, unit_id, pemilik_id')
      .eq('id', id)
      .single()

    if (docErr || !doc) {
      return NextResponse.json({ error: 'Dokumen tidak ditemukan.' }, { status: 404 })
    }

    if (!cekAksesBacaDokumen(profile, user.id, doc)) {
      return NextResponse.json({ error: 'Akses Ditolak: Anda tidak berhak melihat bukti fisik dokumen ini.' }, { status: 403 })
    }

    const { data: lamps, error: lampErr } = await admin
      .from('lampiran')
      .select('id, nama_file, file_path, file_size, mime_type')
      .eq('dokumen_id', id)
      .like('nama_file', 'Bukti_Berkas_Fisik_%')
      .order('created_at', { ascending: true })

    if (lampErr) {
      return NextResponse.json({ error: lampErr.message }, { status: 500 })
    }

    const bucketName = doc.bucket || 'arsip-aktif'
    const files = await Promise.all(
      (lamps || []).map(async (l) => {
        const { data: signed } = await admin.storage
          .from(bucketName)
          .createSignedUrl(l.file_path, 300)
        return {
          id: l.id,
          nama_file: l.nama_file,
          file_size: l.file_size,
          url: signed?.signedUrl || '',
        }
      })
    )

    return NextResponse.json({
      files: files.filter((f) => Boolean(f.url)),
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memuat bukti berkas fisik.'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

