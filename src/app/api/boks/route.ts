import { NextResponse } from 'next/server'
import { requireLogin } from '@/lib/server-admin'
import { createAdminClient } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

const DEFAULT_KAPASITAS_LEMBAR = 500

/**
 * GET /api/boks
 * Mengambil daftar seluruh Box Arsip beserta info Rak, kapasitas lembar terisi, dan sisa lembar.
 */
export async function GET() {
  try {
    const auth = await requireLogin()
    if ('error' in auth) return auth.error
    const admin = createAdminClient()

    const { data: boksList, error } = await admin
      .from('boks')
      .select(`
        id, nomor_boks, rak_id, qr_path, status, created_at,
        rak:rak_id ( id, nama, tingkat, parent_id )
      `)
      .order('nomor_boks', { ascending: true })

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    // Ambil kapasitas maksimal lembar per boks dari pengaturan_sistem (default 500 lembar)
    let kapasitasMaksLembar = DEFAULT_KAPASITAS_LEMBAR
    const { data: settingRow } = await admin
      .from('pengaturan_sistem')
      .select('kapasitas_boks')
      .limit(1)
      .maybeSingle()
    if (settingRow?.kapasitas_boks && Number(settingRow.kapasitas_boks) > 0) {
      kapasitasMaksLembar = Number(settingRow.kapasitas_boks)
    }

    // Hitung total lembar terisi per boks dari tabel relasi dokumen_boks
    const lembarMap = new Map<string, number>()
    const { data: docBoksRows } = await admin
      .from('dokumen_boks')
      .select('boks_id, jumlah_lembar')

    if (docBoksRows) {
      for (const row of docBoksRows as { boks_id: string; jumlah_lembar: number | null }[]) {
        if (!row.boks_id) continue
        lembarMap.set(row.boks_id, (lembarMap.get(row.boks_id) || 0) + (Number(row.jumlah_lembar) || 0))
      }
    }

    const enriched = (boksList || []).map((b: any) => {
      const terisi = lembarMap.get(b.id) || 0
      const persentase = Math.min(100, Math.round((terisi / kapasitasMaksLembar) * 100))
      const sisa = Math.max(0, kapasitasMaksLembar - terisi)
      const kondisi_isi =
        b.status === 'Penuh' || terisi >= kapasitasMaksLembar
          ? 'Penuh'
          : terisi === 0
            ? 'Kosong'
            : persentase >= 40 && persentase <= 65
              ? 'Terisi Separuh'
              : 'Terisi Sebagian'

      return {
        ...b,
        jumlah_lembar_terisi: terisi,
        kapasitas_maks_lembar: kapasitasMaksLembar,
        sisa_lembar: sisa,
        persentase_lembar: persentase,
        kondisi_isi,
      }
    })

    return NextResponse.json({ success: true, data: enriched })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
