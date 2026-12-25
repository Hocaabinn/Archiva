import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

interface RouteParams {
  params: Promise<{ id: string }>
}

// Foto yang diambil saat penerimaan fisik tersimpan pada catatan serah terima.
// Akses dokumen diperiksa dengan client pengguna sebelum URL privat diterbitkan.
export async function GET(_request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
      return NextResponse.json({ error: 'Anda harus masuk untuk melihat foto.' }, { status: 401 })
    }

    const { data: dokumen } = await supabase
      .from('dokumen')
      .select('id')
      .eq('id', id)
      .maybeSingle()
    if (!dokumen) {
      return NextResponse.json({ error: 'Dokumen tidak ditemukan atau akses ditolak.' }, { status: 404 })
    }

    const admin = createAdminClient()
    const { data: buktiLampiran, error: lampiranError } = await admin
      .from('lampiran')
      .select('*')
      .eq('dokumen_id', id)
      .like('nama_file', 'Bukti_Berkas_Fisik_%')
      .order('created_at', { ascending: true })
    if (lampiranError) throw lampiranError
    const { data: serahTerima, error } = await admin
      .from('serah_terima')
      .select('id, keterangan, created_at')
      .eq('dokumen_id', id)
      .order('created_at', { ascending: false })
    if (error) throw error

    const foto = await Promise.all((serahTerima || []).map(async (row) => {
      const token = (row.keterangan || '')
        .split('|')
        .map((part: string) => part.trim())
        .find((part: string) => part.startsWith('SCAN_VERIFIED:'))
      if (!token) return null

      try {
        const payload = JSON.parse(token.slice('SCAN_VERIFIED:'.length))
        const path = typeof payload.fotoPath === 'string' ? payload.fotoPath : ''
        if (!path) return null
        const { data, error: signedError } = await admin.storage
          .from('arsip-inaktif')
          .createSignedUrl(path, 300)
        if (signedError || !data?.signedUrl) return null
        return {
          id: row.id,
          fotoUrl: data.signedUrl,
          createdAt: payload.verifiedAt || row.created_at,
        }
      } catch {
        return null
      }
    }))

    return NextResponse.json({ foto: foto.filter(Boolean), buktiLampiran: buktiLampiran || [] })
  } catch (error) {
    console.error('GET /api/dokumen/[id]/bukti-transfer:', error)
    return NextResponse.json({ error: 'Gagal memuat foto bukti penerimaan.' }, { status: 500 })
  }
}
