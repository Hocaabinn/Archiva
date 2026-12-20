import { NextRequest, NextResponse } from 'next/server'
import { requireLogin } from '@/lib/server-admin'
import { createAdminClient } from '@/lib/supabase/admin'
import { getKapasitasMaksBoks, hitungLembarTerisiMap } from '@/lib/server-boks'

export const dynamic = 'force-dynamic'

/**
 * GET /api/boks
 * Mengambil daftar seluruh Box Arsip beserta info Rak, kapasitas lembar terisi, dan sisa lembar.
 * Opsional query params:
 * - rak_id: filter hanya boks pada rak tertentu
 * - jumlah_halaman: bila diberikan bersama rak_id, sertakan objek `rekomendasi`
 *   (apakah cukup masuk boks lama atau disarankan membuat boks baru)
 * - exclude_dokumen_id: kecualikan lembar dokumen tertentu (saat edit/konfirmasi dokumen yang sama)
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireLogin()
    if ('error' in auth) return auth.error
    const admin = createAdminClient()

    const { searchParams } = new URL(request.url)
    const rakId = (searchParams.get('rak_id') || '').trim()
    const jumlahHalamanRaw = Number(searchParams.get('jumlah_halaman') || '0')
    const jumlahHalaman = Number.isFinite(jumlahHalamanRaw) && jumlahHalamanRaw > 0 ? Math.floor(jumlahHalamanRaw) : 0
    const excludeDokumenId = (searchParams.get('exclude_dokumen_id') || '').trim() || null

    // Query berhalaman agar daftar boks tidak terpotong batas PostgREST.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const boksList: any[] = []
    for (let dari = 0; ; dari += 1000) {
      let query = admin
        .from('boks')
        .select(`
          id, nomor_boks, rak_id, qr_path, status, created_at,
          rak:rak_id ( id, nama, tingkat, parent_id )
        `)
        .order('nomor_boks', { ascending: true })
        .range(dari, dari + 999)

      if (rakId) {
        query = query.eq('rak_id', rakId)
      }

      const { data, error } = await query
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 })
      }
      boksList.push(...(data || []))
      if (!data || data.length < 1000) break
    }

    const kapasitasMaksLembar = await getKapasitasMaksBoks()
    const boksIds = boksList.map((b: { id: string }) => b.id)
    const lembarMap = await hitungLembarTerisiMap(
      rakId ? boksIds : undefined,
      excludeDokumenId
    )

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const enriched = boksList.map((b: any) => {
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
        cukup_untuk_dokumen: jumlahHalaman > 0 ? b.status !== 'Penuh' && sisa >= jumlahHalaman : b.status !== 'Penuh' && sisa > 0,
      }
    })

    // Hitung nomor boks baru berikutnya untuk rak yang diminta
    let nomorBoksBaru = '01'
    if (rakId) {
      let maxNum = 0
      for (const b of enriched) {
        const match = String(b.nomor_boks || '').match(/\d+/)
        if (match) {
          const n = parseInt(match[0], 10)
          if (n > maxNum) maxNum = n
        }
      }
      const next = maxNum + 1
      nomorBoksBaru = next < 10 ? `0${next}` : `${next}`
    }

    // Susun rekomendasi boks bila rak_id disediakan
    let rekomendasi: {
      mode: 'boks_lama' | 'boks_baru'
      boks: (typeof enriched)[number] | null
      nomor_boks_baru: string
      kapasitas_maks_lembar: number
      jumlah_halaman: number
      sisa_setelah_simpan: number
      jumlah_boks_dibutuhkan: number
      alasan: string
    } | null = null

    if (rakId) {
      const butuhLembar = Math.max(1, jumlahHalaman || 1)
      const jumlahBoksDibutuhkan = Math.max(1, Math.ceil(butuhLembar / kapasitasMaksLembar))
      const kandidatMuat =
        butuhLembar <= kapasitasMaksLembar
          ? enriched.find((b) => b.status !== 'Penuh' && b.sisa_lembar >= butuhLembar)
          : undefined

      if (kandidatMuat) {
        const sisaSetelah = Math.max(0, kandidatMuat.sisa_lembar - butuhLembar)
        rekomendasi = {
          mode: 'boks_lama',
          boks: kandidatMuat,
          nomor_boks_baru: nomorBoksBaru,
          kapasitas_maks_lembar: kapasitasMaksLembar,
          jumlah_halaman: butuhLembar,
          sisa_setelah_simpan: sisaSetelah,
          jumlah_boks_dibutuhkan: 1,
          alasan: `Boks ${kandidatMuat.nomor_boks} masih memiliki sisa ${kandidatMuat.sisa_lembar} lembar (cukup untuk ${butuhLembar} lembar).`,
        }
      } else {
        const sisaSetelah =
          jumlahBoksDibutuhkan * kapasitasMaksLembar - butuhLembar
        rekomendasi = {
          mode: 'boks_baru',
          boks: null,
          nomor_boks_baru: nomorBoksBaru,
          kapasitas_maks_lembar: kapasitasMaksLembar,
          jumlah_halaman: butuhLembar,
          sisa_setelah_simpan: sisaSetelah,
          jumlah_boks_dibutuhkan: jumlahBoksDibutuhkan,
          alasan:
            butuhLembar > kapasitasMaksLembar
              ? `Dokumen ${butuhLembar} lembar melebihi kapasitas satu boks (${kapasitasMaksLembar} lembar), jadi dipecah berurutan ke ${jumlahBoksDibutuhkan} boks baru mulai BOX-${nomorBoksBaru}. Memilih boks lama akan mengisi sisa boks itu dulu, sisanya ke boks baru.`
              : enriched.length === 0
                ? `Belum ada boks di rak ini. Sistem merekomendasikan membuat Boks Baru (BOX-${nomorBoksBaru}).`
                : `Tidak ada boks aktif di rak ini yang cukup menampung ${butuhLembar} lembar. Sistem merekomendasikan Boks Baru (BOX-${nomorBoksBaru}).`,
        }
      }
    }

    return NextResponse.json({
      success: true,
      data: enriched,
      kapasitas_maks_lembar: kapasitasMaksLembar,
      nomor_boks_baru: rakId ? nomorBoksBaru : undefined,
      rekomendasi,
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
