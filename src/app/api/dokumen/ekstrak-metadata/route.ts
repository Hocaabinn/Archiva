import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { bacaTeksPdf } from '@/lib/baca-berkas'
import { parseDocMetadata } from '@/lib/extract-doc-metadata'

export const dynamic = 'force-dynamic'
// OCR berkas scan bisa lama; tanpa ini fungsi Vercel berhenti di batas bawaan
export const maxDuration = 60

export async function POST(req: NextRequest) {
  try {
    // Hanya PIC Arsip Aktif (pengentri) yang boleh; OCR memakan banyak CPU
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      return NextResponse.json({ error: 'Anda harus login terlebih dahulu.' }, { status: 401 })
    }
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profile?.role !== 'pic_aktif') {
      return NextResponse.json({ error: 'Hanya PIC Arsip Aktif yang berhak.' }, { status: 403 })
    }

    const file = (await req.formData()).get('file') as File | null
    if (!file || typeof file === 'string') {
      return NextResponse.json({ error: 'File tidak ditemukan.' }, { status: 400 })
    }
    if (file.size > 25 * 1024 * 1024) {
      return NextResponse.json({ error: 'Ukuran berkas melebihi 25 MB.' }, { status: 413 })
    }

    if (!file.name.toLowerCase().endsWith('.pdf')) {
      return NextResponse.json({ error: 'Berkas harus berformat PDF.' }, { status: 400 })
    }

    const { teks, jumlahHalaman } = await bacaTeksPdf(
      await file.arrayBuffer(),
      (t) => Object.values(parseDocMetadata(t)).every(Boolean),
      (t) => Boolean(parseDocMetadata(t).nomorPpl)
    )

    return NextResponse.json({ ...parseDocMetadata(teks), jumlahHalaman })
  } catch (err: unknown) {
    console.error('Gagal membaca berkas:', err)
    return NextResponse.json({ error: 'Gagal membaca isi berkas.' }, { status: 500 })
  }
}
