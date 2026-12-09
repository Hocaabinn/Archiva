import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  BUCKET_UNGGAH,
  MAKS_BERKAS_UTAMA,
  MAKS_TOTAL_LAMPIRAN,
  POLA_LAMPIRAN,
  bersihkanNama,
} from '@/lib/unggah-langsung'

export const dynamic = 'force-dynamic'

type Permintaan = { jenis: 'utama' | 'lampiran'; nama: string; ukuran: number }

// Menerbitkan signed upload URL berumur pendek agar browser mengunggah langsung ke Storage.
// Hanya PIC Arsip Aktif; tipe dan ukuran divalidasi lagi saat dokumen didaftarkan.
export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      return NextResponse.json({ error: 'Anda harus login terlebih dahulu.' }, { status: 401 })
    }
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profile?.role !== 'pic_aktif') {
      return NextResponse.json({ error: 'Hanya PIC Arsip Aktif yang berhak mengunggah.' }, { status: 403 })
    }

    const body = (await req.json().catch(() => null)) as { berkas?: Permintaan[] } | null
    const berkas = body?.berkas
    if (!Array.isArray(berkas) || berkas.length === 0 || berkas.length > 30) {
      return NextResponse.json({ error: 'Daftar berkas tidak valid.' }, { status: 400 })
    }

    let totalLampiran = 0
    for (const b of berkas) {
      if (!b || typeof b.nama !== 'string' || typeof b.ukuran !== 'number' || b.ukuran <= 0) {
        return NextResponse.json({ error: 'Daftar berkas tidak valid.' }, { status: 400 })
      }
      if (b.jenis === 'utama') {
        if (!b.nama.toLowerCase().endsWith('.pdf')) {
          return NextResponse.json({ error: 'Berkas utama dokumen harus berformat PDF.' }, { status: 400 })
        }
        if (b.ukuran > MAKS_BERKAS_UTAMA) {
          return NextResponse.json({ error: 'Ukuran berkas utama melebihi batas maksimal 30 MB.' }, { status: 413 })
        }
      } else if (b.jenis === 'lampiran') {
        if (!POLA_LAMPIRAN.test(b.nama)) {
          return NextResponse.json({ error: 'Lampiran harus berformat PDF, JPG, JPEG, atau PNG.' }, { status: 400 })
        }
        totalLampiran += b.ukuran
      } else {
        return NextResponse.json({ error: 'Jenis berkas tidak dikenal.' }, { status: 400 })
      }
    }
    if (totalLampiran > MAKS_TOTAL_LAMPIRAN) {
      return NextResponse.json({ error: 'Total ukuran lampiran melebihi batas 25 MB.' }, { status: 413 })
    }

    const admin = createAdminClient()
    const sesi = randomUUID()
    const hasil = []
    for (let i = 0; i < berkas.length; i++) {
      const b = berkas[i]
      const path = `${user.id}/tmp/${sesi}/${i}_${bersihkanNama(b.nama)}`
      const { data, error } = await admin.storage.from(BUCKET_UNGGAH).createSignedUploadUrl(path)
      if (error || !data) {
        return NextResponse.json({ error: `Gagal menyiapkan unggahan: ${error?.message}` }, { status: 500 })
      }
      hasil.push({ jenis: b.jenis, nama: b.nama, path: data.path, token: data.token })
    }
    return NextResponse.json({ berkas: hasil })
  } catch (err) {
    console.error('Gagal membuat sesi unggah:', err)
    return NextResponse.json({ error: 'Gagal menyiapkan unggahan.' }, { status: 500 })
  }
}
