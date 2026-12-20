import { createAdminClient } from '@/lib/supabase/admin'
import QRCode from 'qrcode'

export const DEFAULT_KAPASITAS_BOKS = 500

export interface BoksRecord {
  id: string
  nomor_boks: string
  rak_id: string
  qr_path: string | null
  status: 'Aktif' | 'Penuh'
  jumlah_lembar_terisi?: number
  created_at?: string
}

export interface DetailAlokasiBoks {
  boks: BoksRecord
  jumlah_lembar: number
  urutan: number
}

export interface HasilAlokasiMulti {
  boksUtama: BoksRecord
  detailAlokasi: DetailAlokasiBoks[]
}

export interface AlokasiBoksOptions {
  pilihanBoksId?: string | null
  buatBoksBaru?: boolean
  excludeDokumenId?: string | null
}

/**
 * Mengambil kapasitas maksimal lembar per boks dari tabel pengaturan_sistem (default 500 lembar).
 */
export async function getKapasitasMaksBoks(): Promise<number> {
  const admin = createAdminClient()
  const { data: settingRow } = await admin
    .from('pengaturan_sistem')
    .select('kapasitas_boks')
    .limit(1)
    .maybeSingle()

  const val = Number(settingRow?.kapasitas_boks)
  return Number.isFinite(val) && val > 0 ? val : DEFAULT_KAPASITAS_BOKS
}

/**
 * Menghitung jumlah lembar terisi aktual tiap boks dari tabel `dokumen_boks`.
 * Opsional: mengecualikan dokumen tertentu (berguna saat re-alokasi / pindah boks dokumen yang sama).
 */
export async function hitungLembarTerisiMap(
  boksIds?: string[],
  excludeDokumenId?: string | null
): Promise<Map<string, number>> {
  const admin = createAdminClient()
  let query = admin.from('dokumen_boks').select('boks_id, dokumen_id, jumlah_lembar')
  if (boksIds && boksIds.length > 0) {
    query = query.in('boks_id', boksIds)
  }

  const { data: rows } = await query
  const map = new Map<string, number>()

  if (rows) {
    for (const row of rows as { boks_id: string | null; dokumen_id: string | null; jumlah_lembar: number | null }[]) {
      if (!row.boks_id) continue
      if (excludeDokumenId && row.dokumen_id === excludeDokumenId) continue
      map.set(row.boks_id, (map.get(row.boks_id) || 0) + (Number(row.jumlah_lembar) || 0))
    }
  }

  return map
}

/**
 * Menyinkronkan kolom `jumlah_lembar_terisi` dan status `Aktif`/`Penuh` pada tabel `boks`
 * berdasarkan isi aktual di `dokumen_boks`.
 */
export async function sinkronkanTerisiBoks(boksIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(boksIds.filter(Boolean)))
  if (uniqueIds.length === 0) return

  const admin = createAdminClient()
  const [kapasitasMaks, lembarMap] = await Promise.all([
    getKapasitasMaksBoks(),
    hitungLembarTerisiMap(uniqueIds),
  ])

  for (const boksId of uniqueIds) {
    const terisi = lembarMap.get(boksId) || 0
    const nextStatus: 'Aktif' | 'Penuh' = terisi >= kapasitasMaks ? 'Penuh' : 'Aktif'
    await admin
      .from('boks')
      .update({
        jumlah_lembar_terisi: terisi,
        status: nextStatus,
      })
      .eq('id', boksId)
  }
}

/**
 * Menghasilkan dan mengunggah QR Code tersendiri per box ke bucket barcode
 * Format QR: Payload resmi identitas BOKS_ARSIP
 */
export async function generateAndUploadBoksQR(boksId: string, nomorBoks: string): Promise<string | null> {
  const admin = createAdminClient()
  try {
    const qrPayload = `BOKS:${nomorBoks}:${boksId}`
    const qrBuffer = await QRCode.toBuffer(qrPayload, {
      width: 300,
      margin: 1,
      color: { dark: '#1A1D21', light: '#FFFFFF' },
    })
    const fileName = `qr-boks/BOKS_${nomorBoks}_${boksId.slice(0, 8)}.png`
    const { error: uploadError } = await admin.storage
      .from('barcode')
      .upload(fileName, qrBuffer, {
        contentType: 'image/png',
        upsert: true,
      })

    if (!uploadError) {
      return fileName
    } else {
      console.warn('Gagal upload QR box ke storage:', uploadError)
    }
  } catch (err) {
    console.warn('Gagal membuat buffer QR boks:', err)
  }
  return null
}

/**
 * Mencari nomor urut box berikutnya untuk rak tertentu (01, 02, 03...)
 */
export async function getNextNomorBoks(rakId: string): Promise<string> {
  const admin = createAdminClient()
  const { data: listBoks } = await admin
    .from('boks')
    .select('nomor_boks')
    .eq('rak_id', rakId)

  if (!listBoks || listBoks.length === 0) {
    return '01'
  }

  let maxNum = 0
  for (const b of listBoks) {
    const match = b.nomor_boks.match(/\d+/)
    if (match) {
      const n = parseInt(match[0], 10)
      if (n > maxNum) maxNum = n
    }
  }

  const next = maxNum + 1
  return next < 10 ? `0${next}` : `${next}`
}

async function buatBoksBaruDiRak(rakId: string, lembarAwal: number, kapasitasMaks: number): Promise<BoksRecord> {
  const admin = createAdminClient()
  const nextNomor = await getNextNomorBoks(rakId)
  const statusAwal: 'Aktif' | 'Penuh' = lembarAwal >= kapasitasMaks ? 'Penuh' : 'Aktif'

  const { data: created, error: createErr } = await admin
    .from('boks')
    .insert({
      nomor_boks: nextNomor,
      rak_id: rakId,
      jumlah_lembar_terisi: lembarAwal,
      status: statusAwal,
    })
    .select()
    .single()

  if (createErr || !created) {
    throw new Error(`Gagal membuat box baru: ${createErr?.message}`)
  }

  const qrPath = await generateAndUploadBoksQR(created.id, nextNomor)
  if (qrPath) {
    await admin.from('boks').update({ qr_path: qrPath }).eq('id', created.id)
    created.qr_path = qrPath
  }

  return created as BoksRecord
}

/**
 * Alokasi Box berbasis kapasitas lembar (default 500 lembar per boks):
 * - Jika `buatBoksBaru` = true, langsung membuat boks baru bernomor urut berikutnya.
 * - Jika `pilihanBoksId` dipilih user dan masih muat di rak tersebut, gunakan boks pilihan tersebut.
 * - Jika otomatis, cari boks Aktif pertama di rak tersebut yang sisa kapasitasnya >= jumlahHalamanBaru.
 * - Jika tidak ada boks aktif yang muat (atau rak belum punya boks), buat boks baru otomatis.
 */
export async function alokasiBoksMulti(
  jumlahHalamanBaru: number,
  rakId: string,
  options?: AlokasiBoksOptions
): Promise<HasilAlokasiMulti> {
  const admin = createAdminClient()
  const lembar = Math.max(1, jumlahHalamanBaru)
  const kapasitasMaks = await getKapasitasMaksBoks()

  const { data: boksListRaw, error: errCari } = await admin
    .from('boks')
    .select('*')
    .eq('rak_id', rakId)
    .order('nomor_boks', { ascending: true })

  if (errCari) {
    console.error('Error mencari box di rak:', errCari)
  }

  const semuaBoksRak = (boksListRaw || []) as BoksRecord[]
  const lembarMap = await hitungLembarTerisiMap(
    semuaBoksRak.map((b) => b.id),
    options?.excludeDokumenId
  )

  let boksTerpilih: BoksRecord | null = null

  if (!options?.buatBoksBaru) {
    // 1. Jika user secara eksplisit memilih boks tertentu di rak tersebut
    if (options?.pilihanBoksId) {
      const found = semuaBoksRak.find((b) => b.id === options.pilihanBoksId)
      if (found) {
        const terisi = lembarMap.get(found.id) ?? found.jumlah_lembar_terisi ?? 0
        const sisa = Math.max(0, kapasitasMaks - terisi)
        if (found.status !== 'Penuh' && sisa >= lembar) {
          boksTerpilih = found
        }
      }
    }

    // 2. Rekomendasi otomatis: cari boks Aktif pertama yang masih cukup menampung jumlah lembar
    if (!boksTerpilih) {
      for (const b of semuaBoksRak) {
        if (b.status === 'Penuh') continue
        const terisi = lembarMap.get(b.id) ?? b.jumlah_lembar_terisi ?? 0
        const sisa = Math.max(0, kapasitasMaks - terisi)
        if (sisa >= lembar) {
          boksTerpilih = b
          break
        }
      }
    }
  }

  let boks: BoksRecord

  if (boksTerpilih) {
    const terisiBaru = (lembarMap.get(boksTerpilih.id) ?? boksTerpilih.jumlah_lembar_terisi ?? 0) + lembar
    const nextStatus: 'Aktif' | 'Penuh' = terisiBaru >= kapasitasMaks ? 'Penuh' : 'Aktif'
    const { data: updated, error: updateErr } = await admin
      .from('boks')
      .update({ jumlah_lembar_terisi: terisiBaru, status: nextStatus })
      .eq('id', boksTerpilih.id)
      .select()
      .single()

    if (updateErr || !updated) {
      throw new Error(`Gagal mengupdate boks: ${updateErr?.message}`)
    }
    boks = updated as BoksRecord
  } else {
    boks = await buatBoksBaruDiRak(rakId, lembar, kapasitasMaks)
  }

  return {
    boksUtama: boks,
    detailAlokasi: [{ boks, jumlah_lembar: lembar, urutan: 1 }],
  }
}

/**
 * Menyimpan relasi multi-boks ke tabel junction `dokumen_boks`
 * dan menyinkronkan jumlah lembar terisi pada boks lama maupun baru.
 */
export async function simpanDokumenBoks(
  dokumenId: string,
  detailAlokasi: DetailAlokasiBoks[]
): Promise<void> {
  const admin = createAdminClient()
  const affectedBoksIds: string[] = detailAlokasi.map((d) => d.boks.id)

  // Ambil boks lama sebelum dihapus agar kapasitasnya ikut disinkronkan
  try {
    const { data: oldRows } = await admin
      .from('dokumen_boks')
      .select('boks_id')
      .eq('dokumen_id', dokumenId)
    if (oldRows) {
      for (const r of oldRows as { boks_id: string | null }[]) {
        if (r.boks_id) affectedBoksIds.push(r.boks_id)
      }
    }
    await admin.from('dokumen_boks').delete().eq('dokumen_id', dokumenId)
  } catch (err) {
    console.warn('Gagal membersihkan dokumen_boks lama:', err)
  }

  const rows = detailAlokasi.map((item) => ({
    dokumen_id: dokumenId,
    boks_id: item.boks.id,
    jumlah_lembar: item.jumlah_lembar,
    urutan: item.urutan,
  }))

  const { error } = await admin.from('dokumen_boks').insert(rows)
  if (error) {
    // Jangan ditelan: pemanggil (simpan fisik, terima transfer) wajib gagal
    // sekalian agar status dokumen tidak maju tanpa relasi boks.
    throw new Error(`Gagal menyimpan relasi dokumen_boks: ${error.message}`)
  }

  await sinkronkanTerisiBoks(affectedBoksIds)
}

/**
 * Wrapper alokasi box untuk kompatibilitas fungsi lama
 * Mengembalikan box utama (boks pertama) dengan properti multi-boks tambahan
 */
export async function alokasiBoks(
  jumlahHalamanBaru: number,
  rakId: string,
  options?: AlokasiBoksOptions
): Promise<BoksRecord & { detailAlokasi?: DetailAlokasiBoks[] }> {
  const hasil = await alokasiBoksMulti(jumlahHalamanBaru, rakId, options)
  const boksRecord = {
    ...hasil.boksUtama,
    detailAlokasi: hasil.detailAlokasi,
  }
  return boksRecord
}
