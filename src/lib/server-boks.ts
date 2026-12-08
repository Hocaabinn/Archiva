import { createAdminClient } from '@/lib/supabase/admin'
import QRCode from 'qrcode'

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

/**
 * Alokasi Box (revisi client 8 Des 2026):
 *
 * - Kapasitas dihitung dari JUMLAH BOX per rak, bukan jumlah lembar.
 * - Satu dokumen masuk ke satu box (tidak dipecah per 500 lembar).
 * - Dokumen masuk ke box Aktif pertama di rak; jika belum ada, dibuat box baru
 *   bernomor urut berikutnya. Status Penuh ditandai manual (Master Box).
 * - jumlah_lembar_terisi hanya catatan informasi, tidak membatasi alokasi.
 */
export async function alokasiBoksMulti(
  jumlahHalamanBaru: number,
  rakId: string
): Promise<HasilAlokasiMulti> {
  const admin = createAdminClient()
  const lembar = Math.max(1, jumlahHalamanBaru)

  const { data: boksAktifList, error: errCari } = await admin
    .from('boks')
    .select('*')
    .eq('rak_id', rakId)
    .eq('status', 'Aktif')
    .order('nomor_boks', { ascending: true })
    .limit(1)

  if (errCari) {
    console.error('Error mencari box aktif:', errCari)
  }

  let boks: BoksRecord

  if (boksAktifList && boksAktifList.length > 0) {
    const aktif = boksAktifList[0] as BoksRecord
    const { data: updated, error: updateErr } = await admin
      .from('boks')
      .update({ jumlah_lembar_terisi: (aktif.jumlah_lembar_terisi || 0) + lembar })
      .eq('id', aktif.id)
      .select()
      .single()
    if (updateErr || !updated) {
      throw new Error(`Gagal mengupdate boks: ${updateErr?.message}`)
    }
    boks = updated as BoksRecord
  } else {
    const nextNomor = await getNextNomorBoks(rakId)
    const { data: created, error: createErr } = await admin
      .from('boks')
      .insert({
        nomor_boks: nextNomor,
        rak_id: rakId,
        jumlah_lembar_terisi: lembar,
        status: 'Aktif',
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
    boks = created as BoksRecord
  }

  return {
    boksUtama: boks,
    detailAlokasi: [{ boks, jumlah_lembar: lembar, urutan: 1 }],
  }
}

/**
 * Menyimpan relasi multi-boks ke tabel junction `dokumen_boks`
 */
export async function simpanDokumenBoks(
  dokumenId: string,
  detailAlokasi: DetailAlokasiBoks[]
): Promise<void> {
  const admin = createAdminClient()

  // Hapus relasi lama jika ada (untuk re-alokasi atau pindah inaktif)
  try {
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
    console.error('Error insert dokumen_boks:', error)
    // Jangan hentikan seluruh request jika tabel belum dimigrasi di remote
  }
}

/**
 * Wrapper alokasi box untuk kompatibilitas fungsi lama
 * Mengembalikan box utama (boks pertama) dengan properti multi-boks tambahan
 */
export async function alokasiBoks(
  jumlahHalamanBaru: number,
  rakId: string
): Promise<BoksRecord & { detailAlokasi?: DetailAlokasiBoks[] }> {
  const hasil = await alokasiBoksMulti(jumlahHalamanBaru, rakId)
  const boksRecord = {
    ...hasil.boksUtama,
    detailAlokasi: hasil.detailAlokasi,
  }
  return boksRecord
}
