import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { BUCKET_UNGGAH, MAKS_BERKAS_UTAMA, pathSementaraSah } from '@/lib/unggah-langsung'
import { bacaHalamanPdf, bacaTeksPdf } from '@/lib/baca-berkas'
import { parseDocMetadata } from '@/lib/extract-doc-metadata'

export const dynamic = 'force-dynamic'
// OCR berkas scan bisa lama; tanpa ini fungsi Vercel berhenti di batas bawaan
export const maxDuration = 60
// Sisakan waktu untuk unduh berkas dan menyusun respons sebelum maxDuration habis
const BATAS_BACA_MS = 40_000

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

    // Berkas diunggah browser langsung ke Storage (lihat sesi-unggah); di sini hanya path-nya
    const body = (await req.json().catch(() => null)) as {
      path?: unknown
      mode?: 'teks' | 'ocr'
      halaman?: number
      arah?: number
    } | null
    if (!pathSementaraSah(user.id, body?.path)) {
      return NextResponse.json({ error: 'Berkas tidak ditemukan.' }, { status: 400 })
    }
    if (!body.path.toLowerCase().endsWith('.pdf')) {
      return NextResponse.json({ error: 'Berkas harus berformat PDF.' }, { status: 400 })
    }

    const admin = createAdminClient()
    // Retry singkat untuk mengatasi jeda eventual consistency Supabase Storage tepat setelah unggah langsung
    let blob: Blob | null = null
    let dlError: unknown = null
    const jedaRetry = [0, 400, 900]
    for (const ms of jedaRetry) {
      if (ms > 0) await new Promise((r) => setTimeout(r, ms))
      const res = await admin.storage.from(BUCKET_UNGGAH).download(body.path)
      if (!res.error && res.data) {
        blob = res.data
        dlError = null
        break
      }
      dlError = res.error
    }
    if (dlError || !blob) {
      return NextResponse.json(
        { error: 'Berkas belum selesai diunggah atau tidak ditemukan.', detail: String((dlError as { message?: string } | null)?.message || '') },
        { status: 404 }
      )
    }
    if (blob.size > MAKS_BERKAS_UTAMA) {
      return NextResponse.json({ error: 'Ukuran berkas melebihi 30 MB.' }, { status: 413 })
    }

    const arrayBuffer = await blob.arrayBuffer()

    // Mode bertahap (anti-timeout 504 di Vercel): baca teks asli dulu (<1 dtk), lalu OCR 1 halaman per request
    if (body.mode === 'teks' || body.mode === 'ocr') {
      const hasil = await bacaHalamanPdf(arrayBuffer, {
        mode: body.mode,
        halaman: typeof body.halaman === 'number' ? body.halaman : undefined,
        arah: typeof body.arah === 'number' ? body.arah : undefined,
        batasMs: 7_500,
      })
      return NextResponse.json({
        ...parseDocMetadata(hasil.teks),
        teks: hasil.teks,
        jumlahHalaman: hasil.jumlahHalaman,
        halamanScan: hasil.halamanScan,
        arah: hasil.arah,
        terpotong: hasil.terpotong,
      })
    }

    // Cadangan mode tunggal bila dipanggil tanpa parameter mode
    const { teks, jumlahHalaman, terpotong } = await bacaTeksPdf(
      arrayBuffer,
      (t) => {
        const m = parseDocMetadata(t)
        return Boolean(m.tahun && m.nomorPpl && m.docVoucher)
      },
      (t) => Boolean(parseDocMetadata(t).nomorPpl),
      BATAS_BACA_MS
    )

    return NextResponse.json({ ...parseDocMetadata(teks), jumlahHalaman, terpotong })
  } catch (err: unknown) {
    console.error('Gagal membaca berkas:', err)
    const detail = (err instanceof Error ? `${err.name}: ${err.message}` : String(err)).slice(0, 300)
    return NextResponse.json({ error: 'Gagal membaca isi berkas.', detail }, { status: 500 })
  }
}
