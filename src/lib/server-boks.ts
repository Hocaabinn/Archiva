import { createAdminClient } from '@/lib/supabase/admin'
import QRCode from 'qrcode'
import { rencanakanAlokasiBoks, BoksPilihanError } from '@/lib/alokasi-boks-plan'

export const DEFAULT_KAPASITAS_BOKS = 500

/**
 * Masa berlaku reservasi boks dokumen Draft • Menunggu Hardcopy (hari).
 * Lewat batas ini reservasi dilepas cron harian agar tidak memakan
 * kapasitas selamanya; dokumennya tidak dihapus, PIC memilih rak/boks
 * lagi saat konfirmasi simpan fisik. Ubah nilai ini + default
 * p_reservasi_hari di migrasi M17 bila kebijakan berubah.
 */
export const RESERVASI_DRAFT_HARI = 14

export type JenisAlokasiBoks = 'reservasi' | 'fisik'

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
  /** true bila relasi dokumen_boks sudah ditulis atomik oleh RPC M17. */
  sudahTersimpan?: boolean
}

export interface AlokasiBoksOptions {
  pilihanBoksId?: string | null
  buatBoksBaru?: boolean
  excludeDokumenId?: string | null
  /** Dokumen pemilik alokasi; wajib agar relasi dokumen_boks atomik. */
  dokumenId?: string | null
  /** 'reservasi' untuk rencana draft dari upload, 'fisik' untuk simpan nyata. */
  jenisAlokasi?: JenisAlokasiBoks
}

export { BoksPilihanError }

type AdminClient = ReturnType<typeof createAdminClient>

const UKURAN_HALAMAN_QUERY = 1000

/** Ambil semua baris query berhalaman agar tidak terpotong batas PostgREST. */
async function ambilSemuaBaris<T>(
  buatQuery: (dari: number, sampai: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const hasil: T[] = []
  for (let dari = 0; ; dari += UKURAN_HALAMAN_QUERY) {
    const { data, error } = await buatQuery(dari, dari + UKURAN_HALAMAN_QUERY - 1)
    if (error) throw new Error(error.message)
    const baris = data || []
    hasil.push(...baris)
    if (baris.length < UKURAN_HALAMAN_QUERY) break
  }
  return hasil
}

function isKolomReservasiBelumAda(error: { message?: string; code?: string } | null | undefined): boolean {
  if (!error) return false
  const pesan = error.message || ''
  return (
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    /jenis_alokasi|reservasi_kedaluwarsa_at/.test(pesan)
  )
}

function isRpcAlokasiBelumAda(error: { message?: string; code?: string } | null | undefined): boolean {
  if (!error) return false
  const pesan = error.message || ''
  return (
    error.code === '42883' ||
    error.code === 'PGRST202' ||
    /alokasi_boks_atomik/.test(pesan) && /not exist|not find|schema cache/i.test(pesan)
  )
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

interface BarisDokumenBoks {
  boks_id: string | null
  dokumen_id: string | null
  jumlah_lembar: number | null
  jenis_alokasi?: string | null
  reservasi_kedaluwarsa_at?: string | null
}

/**
 * Menghitung jumlah lembar terisi aktual tiap boks dari tabel `dokumen_boks`.
 * Reservasi draft yang sudah kedaluwarsa tidak dihitung sebagai isi.
 * Opsional: mengecualikan dokumen tertentu (re-alokasi dokumen yang sama).
 * Query berhalaman agar tidak terpotong batas baris PostgREST.
 */
export async function hitungLembarTerisiMap(
  boksIds?: string[],
  excludeDokumenId?: string | null
): Promise<Map<string, number>> {
  const admin = createAdminClient()
  const sekarang = Date.now()

  const ambil = async (denganKolomReservasi: boolean) =>
    ambilSemuaBaris<BarisDokumenBoks>((dari, sampai) => {
      let query = admin
        .from('dokumen_boks')
        .select(
          denganKolomReservasi
            ? 'boks_id, dokumen_id, jumlah_lembar, jenis_alokasi, reservasi_kedaluwarsa_at'
            : 'boks_id, dokumen_id, jumlah_lembar'
        )
        .order('id', { ascending: true })
        .range(dari, sampai)
      if (boksIds && boksIds.length > 0) {
        query = query.in('boks_id', boksIds)
      }
      return query as PromiseLike<{ data: BarisDokumenBoks[] | null; error: { message: string } | null }>
    })

  let rows: BarisDokumenBoks[]
  try {
    rows = await ambil(true)
  } catch (err) {
    // Migrasi M17 belum diterapkan: kolom reservasi belum ada.
    if (!isKolomReservasiBelumAda(err instanceof Error ? { message: err.message } : null)) throw err
    rows = await ambil(false)
  }

  const map = new Map<string, number>()
  for (const row of rows) {
    if (!row.boks_id) continue
    if (excludeDokumenId && row.dokumen_id === excludeDokumenId) continue
    if (
      row.jenis_alokasi === 'reservasi' &&
      row.reservasi_kedaluwarsa_at &&
      new Date(row.reservasi_kedaluwarsa_at).getTime() < sekarang
    ) {
      continue
    }
    map.set(row.boks_id, (map.get(row.boks_id) || 0) + (Number(row.jumlah_lembar) || 0))
  }
  return map
}

/**
 * Menyinkronkan kolom `jumlah_lembar_terisi` dan status `Aktif`/`Penuh` pada tabel `boks`
 * berdasarkan isi aktual di `dokumen_boks` (reservasi kedaluwarsa tidak dihitung).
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

/** Pastikan boks (terutama yang baru dibuat RPC) punya QR; buat bila kosong. */
async function pastikanQrBoks(admin: AdminClient, boks: BoksRecord): Promise<BoksRecord> {
  if (boks.qr_path) return boks
  const qrPath = await generateAndUploadBoksQR(boks.id, boks.nomor_boks)
  if (qrPath) {
    await admin.from('boks').update({ qr_path: qrPath }).eq('id', boks.id)
    return { ...boks, qr_path: qrPath }
  }
  return boks
}

/**
 * Mencari nomor urut box berikutnya untuk rak tertentu (01, 02, 03...)
 */
export async function getNextNomorBoks(rakId: string): Promise<string> {
  const admin = createAdminClient()
  const listBoks = await ambilSemuaBaris<{ nomor_boks: string }>((dari, sampai) =>
    admin
      .from('boks')
      .select('nomor_boks')
      .eq('rak_id', rakId)
      .order('id', { ascending: true })
      .range(dari, sampai) as PromiseLike<{
      data: { nomor_boks: string }[] | null
      error: { message: string } | null
    }>
  )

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

interface BarisDetailRpc {
  boks_id: string
  nomor_boks: string
  rak_id: string
  qr_path: string | null
  status: 'Aktif' | 'Penuh'
  jumlah_lembar_terisi?: number
  jumlah_lembar: number
  urutan: number
}

/**
 * Alokasi boks berbasis kapasitas lembar (default 500 lembar per boks).
 *
 * Jalur utama (migrasi M17 sudah diterapkan): RPC `alokasi_boks_atomik`
 * mengunci rak, menghormati pilihan user atau gagal jelas, memecah
 * dokumen > kapasitas ke beberapa boks berurutan, dan menulis relasi
 * dokumen_boks dalam satu transaksi — dua alokasi bersamaan tidak bisa
 * membuat boks kelebihan isi atau nomor boks dobel.
 *
 * Jalur fallback (M17 belum diterapkan): perencanaan yang sama persis
 * (alokasi-boks-plan.ts) dieksekusi dengan CAS pada penghitung terisi +
 * retry saat tabrakan, dan retry nomor boks saat insert bentrok.
 * RPC ada tapi gagal = error diteruskan, tidak fallback diam-diam.
 */
export async function alokasiBoksMulti(
  jumlahHalamanBaru: number,
  rakId: string,
  options?: AlokasiBoksOptions
): Promise<HasilAlokasiMulti> {
  const admin = createAdminClient()
  const lembar = Math.max(1, Math.floor(jumlahHalamanBaru) || 1)
  const kapasitasMaks = await getKapasitasMaksBoks()
  const dokumenId = options?.dokumenId || options?.excludeDokumenId || null
  const jenisAlokasi: JenisAlokasiBoks = options?.jenisAlokasi || 'fisik'

  if (dokumenId) {
    const { data, error } = await admin.rpc('alokasi_boks_atomik', {
      p_rak_id: rakId,
      p_jumlah_lembar: lembar,
      p_kapasitas: kapasitasMaks,
      p_dokumen_id: dokumenId,
      p_pilihan_boks_id: options?.buatBoksBaru ? null : options?.pilihanBoksId || null,
      p_buat_baru: Boolean(options?.buatBoksBaru),
      p_jenis_alokasi: jenisAlokasi,
      p_reservasi_hari: RESERVASI_DRAFT_HARI,
    })

    if (!error) {
      const baris = (Array.isArray(data) ? data : []) as BarisDetailRpc[]
      if (baris.length === 0) {
        throw new Error('Alokasi boks tidak menghasilkan boks tujuan.')
      }
      const detailAlokasi: DetailAlokasiBoks[] = []
      for (const r of baris.sort((a, b) => a.urutan - b.urutan)) {
        const boks = await pastikanQrBoks(admin, {
          id: r.boks_id,
          nomor_boks: r.nomor_boks,
          rak_id: r.rak_id,
          qr_path: r.qr_path,
          status: r.status,
          jumlah_lembar_terisi: r.jumlah_lembar_terisi,
        })
        detailAlokasi.push({ boks, jumlah_lembar: r.jumlah_lembar, urutan: r.urutan })
      }
      return { boksUtama: detailAlokasi[0].boks, detailAlokasi, sudahTersimpan: true }
    }

    if (!isRpcAlokasiBelumAda(error)) {
      // RPC ada tapi menolak/gagal (mis. boks pilihan penuh): teruskan
      // pesannya apa adanya agar user memilih ulang, jangan diganti diam-diam.
      const pesan = (error.message || 'Alokasi boks gagal.').replace(
        /^(BOKS_PILIHAN_[A-Z_]+|ALOKASI_BOKS):\s*/,
        ''
      )
      if (/^BOKS_PILIHAN_/.test(error.message || '')) {
        const kode = (error.message || '').split(':')[0] as BoksPilihanError['kode']
        throw new BoksPilihanError(kode, pesan)
      }
      throw new Error(pesan)
    }
    // RPC belum ada (M17 belum diterapkan): lanjut jalur fallback di bawah.
  }

  return alokasiBoksFallback(admin, lembar, rakId, kapasitasMaks, {
    ...options,
    dokumenId,
    jenisAlokasi,
  })
}

/** Eksekusi rencana alokasi pra-M17 dengan CAS penghitung + retry tabrakan. */
async function alokasiBoksFallback(
  admin: AdminClient,
  lembar: number,
  rakId: string,
  kapasitasMaks: number,
  options: AlokasiBoksOptions & { dokumenId: string | null; jenisAlokasi: JenisAlokasiBoks }
): Promise<HasilAlokasiMulti> {
  const MAKS_PERCOBAAN = 5
  let errorTerakhir: Error | null = null

  for (let percobaan = 0; percobaan < MAKS_PERCOBAAN; percobaan++) {
    const semuaBoksRak = await ambilSemuaBaris<BoksRecord>((dari, sampai) =>
      admin
        .from('boks')
        .select('*')
        .eq('rak_id', rakId)
        .order('nomor_boks', { ascending: true })
        .range(dari, sampai) as PromiseLike<{
        data: BoksRecord[] | null
        error: { message: string } | null
      }>
    )
    const lembarMap = await hitungLembarTerisiMap(
      semuaBoksRak.map((b) => b.id),
      options.dokumenId
    )

    // Rencana melempar BoksPilihanError bila pilihan user tidak bisa
    // dipakai — diteruskan, tidak diganti rekomendasi lain.
    const rencana = rencanakanAlokasiBoks({
      jumlahLembar: lembar,
      kapasitasMaks,
      boksDiRak: semuaBoksRak.map((b) => ({
        id: b.id,
        nomor_boks: b.nomor_boks,
        status: b.status,
        terisi: lembarMap.get(b.id) ?? b.jumlah_lembar_terisi ?? 0,
      })),
      pilihanBoksId: options.pilihanBoksId,
      buatBoksBaru: options.buatBoksBaru,
    })

    const detailAlokasi: DetailAlokasiBoks[] = []
    const boksBaruDibuat: string[] = []
    const counterDiubah: { id: string; terisiBaru: number; tambahan: number }[] = []
    let tabrakan = false

    try {
      for (let i = 0; i < rencana.length; i++) {
        const potongan = rencana[i]
        if (potongan.boksId) {
          const boks = semuaBoksRak.find((b) => b.id === potongan.boksId)!
          const terisiAwal = lembarMap.get(boks.id) ?? boks.jumlah_lembar_terisi ?? 0
          const terisiBaru = terisiAwal + potongan.jumlah_lembar
          const nextStatus: 'Aktif' | 'Penuh' = terisiBaru >= kapasitasMaks ? 'Penuh' : 'Aktif'
          // CAS: hanya berhasil bila penghitung belum berubah sejak dibaca.
          const { data: updated, error: updateErr } = await admin
            .from('boks')
            .update({ jumlah_lembar_terisi: terisiBaru, status: nextStatus })
            .eq('id', boks.id)
            .eq('jumlah_lembar_terisi', boks.jumlah_lembar_terisi ?? terisiAwal)
            .select()
          if (updateErr) throw new Error(`Gagal mengupdate boks: ${updateErr.message}`)
          if (!updated || updated.length === 0) {
            tabrakan = true
            break
          }
          counterDiubah.push({ id: boks.id, terisiBaru, tambahan: potongan.jumlah_lembar })
          detailAlokasi.push({
            boks: updated[0] as BoksRecord,
            jumlah_lembar: potongan.jumlah_lembar,
            urutan: i + 1,
          })
        } else {
          const nextNomor = await getNextNomorBoks(rakId)
          const statusAwal: 'Aktif' | 'Penuh' =
            potongan.jumlah_lembar >= kapasitasMaks ? 'Penuh' : 'Aktif'
          const { data: created, error: createErr } = await admin
            .from('boks')
            .insert({
              nomor_boks: nextNomor,
              rak_id: rakId,
              jumlah_lembar_terisi: potongan.jumlah_lembar,
              status: statusAwal,
            })
            .select()
            .single()
          if (createErr || !created) {
            // Nomor bentrok dengan alokasi bersamaan: coba lagi dari awal.
            if (/duplicate|unique/i.test(createErr?.message || '')) {
              tabrakan = true
              break
            }
            throw new Error(`Gagal membuat box baru: ${createErr?.message}`)
          }
          boksBaruDibuat.push(created.id)
          const boks = await pastikanQrBoks(admin, created as BoksRecord)
          detailAlokasi.push({ boks, jumlah_lembar: potongan.jumlah_lembar, urutan: i + 1 })
        }
      }

      if (!tabrakan && options.dokumenId) {
        await simpanDokumenBoks(options.dokumenId, detailAlokasi, {
          jenisAlokasi: options.jenisAlokasi,
        })
      }
    } catch (err) {
      // Kompensasi: kembalikan penghitung dan hapus boks baru kosong agar
      // percobaan berikutnya (atau alokasi lain) tidak melihat sisa gagal.
      for (const c of counterDiubah) {
        await admin
          .from('boks')
          .update({ jumlah_lembar_terisi: Math.max(0, c.terisiBaru - c.tambahan) })
          .eq('id', c.id)
          .eq('jumlah_lembar_terisi', c.terisiBaru)
      }
      if (boksBaruDibuat.length > 0) {
        await admin.from('boks').delete().in('id', boksBaruDibuat)
      }
      throw err
    }

    if (tabrakan) {
      for (const c of counterDiubah) {
        await admin
          .from('boks')
          .update({ jumlah_lembar_terisi: Math.max(0, c.terisiBaru - c.tambahan) })
          .eq('id', c.id)
          .eq('jumlah_lembar_terisi', c.terisiBaru)
      }
      if (boksBaruDibuat.length > 0) {
        await admin.from('boks').delete().in('id', boksBaruDibuat)
      }
      errorTerakhir = new Error(
        'Alokasi boks bertabrakan dengan proses lain. Muat ulang rekomendasi boks lalu coba lagi.'
      )
      continue
    }

    return {
      boksUtama: detailAlokasi[0].boks,
      detailAlokasi,
      sudahTersimpan: Boolean(options.dokumenId),
    }
  }

  throw errorTerakhir || new Error('Alokasi boks gagal setelah beberapa percobaan.')
}

/**
 * Menyimpan relasi multi-boks ke tabel junction `dokumen_boks`
 * dan menyinkronkan jumlah lembar terisi pada boks lama maupun baru.
 * Bila relasi yang sama persis sudah tersimpan (mis. ditulis atomik oleh
 * RPC M17), tidak ditulis ulang — cukup sinkronkan penghitung.
 */
export async function simpanDokumenBoks(
  dokumenId: string,
  detailAlokasi: DetailAlokasiBoks[],
  options?: { jenisAlokasi?: JenisAlokasiBoks }
): Promise<void> {
  const admin = createAdminClient()
  const jenisAlokasi: JenisAlokasiBoks = options?.jenisAlokasi || 'fisik'
  const affectedBoksIds: string[] = detailAlokasi.map((d) => d.boks.id)

  const { data: oldRows } = await admin
    .from('dokumen_boks')
    .select('boks_id, jumlah_lembar, urutan')
    .eq('dokumen_id', dokumenId)
    .order('urutan', { ascending: true })

  const sudahSama =
    oldRows &&
    oldRows.length === detailAlokasi.length &&
    oldRows.every((r, i) => {
      const d = detailAlokasi[i]
      return r.boks_id === d.boks.id && r.jumlah_lembar === d.jumlah_lembar && r.urutan === d.urutan
    })

  if (sudahSama) {
    await sinkronkanTerisiBoks(affectedBoksIds)
    return
  }

  if (oldRows) {
    for (const r of oldRows as { boks_id: string | null }[]) {
      if (r.boks_id) affectedBoksIds.push(r.boks_id)
    }
  }
  const { error: deleteErr } = await admin
    .from('dokumen_boks')
    .delete()
    .eq('dokumen_id', dokumenId)
  if (deleteErr) {
    throw new Error(`Gagal membersihkan relasi dokumen_boks lama: ${deleteErr.message}`)
  }

  const kedaluwarsa =
    jenisAlokasi === 'reservasi'
      ? new Date(Date.now() + RESERVASI_DRAFT_HARI * 86_400_000).toISOString()
      : null
  const rows = detailAlokasi.map((item) => ({
    dokumen_id: dokumenId,
    boks_id: item.boks.id,
    jumlah_lembar: item.jumlah_lembar,
    urutan: item.urutan,
    jenis_alokasi: jenisAlokasi,
    reservasi_kedaluwarsa_at: kedaluwarsa,
  }))

  let { error } = await admin.from('dokumen_boks').insert(rows)
  if (error && isKolomReservasiBelumAda(error)) {
    // Migrasi M17 belum diterapkan: simpan tanpa kolom reservasi.
    const rowsLama = rows.map((r) => {
      const sisa: Record<string, unknown> = { ...r }
      delete sisa.jenis_alokasi
      delete sisa.reservasi_kedaluwarsa_at
      return sisa
    })
    ;({ error } = await admin.from('dokumen_boks').insert(rowsLama))
  }
  if (error) {
    // Jangan ditelan: pemanggil (simpan fisik, terima transfer) wajib gagal
    // sekalian agar status dokumen tidak maju tanpa relasi boks.
    throw new Error(`Gagal menyimpan relasi dokumen_boks: ${error.message}`)
  }

  await sinkronkanTerisiBoks(affectedBoksIds)
}

/** Detail relasi dokumen_boks yang tersimpan untuk satu dokumen (urut). */
export async function ambilDetailDokumenBoks(dokumenId: string): Promise<DetailAlokasiBoks[]> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('dokumen_boks')
    .select('jumlah_lembar, urutan, boks:boks_id ( id, nomor_boks, rak_id, qr_path, status, jumlah_lembar_terisi )')
    .eq('dokumen_id', dokumenId)
    .order('urutan', { ascending: true })
  if (error) throw new Error(`Gagal membaca relasi dokumen_boks: ${error.message}`)
  return ((data || []) as unknown as { jumlah_lembar: number; urutan: number; boks: BoksRecord }[])
    .filter((r) => r.boks)
    .map((r) => ({ boks: r.boks, jumlah_lembar: r.jumlah_lembar, urutan: r.urutan }))
}

/**
 * Ubah reservasi draft dokumen menjadi alokasi fisik (konfirmasi simpan
 * fisik ke boks rencana). Pra-M17 kolomnya belum ada: tidak ada yang diubah.
 */
export async function tandaiReservasiJadiFisik(dokumenId: string): Promise<void> {
  const admin = createAdminClient()
  const { error } = await admin
    .from('dokumen_boks')
    .update({ jenis_alokasi: 'fisik', reservasi_kedaluwarsa_at: null })
    .eq('dokumen_id', dokumenId)
  if (error && !isKolomReservasiBelumAda(error)) {
    throw new Error(`Gagal menandai alokasi boks sebagai fisik: ${error.message}`)
  }
}

/**
 * Lepas reservasi draft yang sudah kedaluwarsa (dipanggil cron harian):
 * hapus relasi reservasi, kosongkan rencana boks_id dokumen Draft terkait,
 * sinkronkan penghitung boks. Dokumen tidak dihapus/diubah statusnya.
 */
export async function lepaskanReservasiKedaluwarsa(): Promise<{
  dilepas: number
  dokumenTerdampak: string[]
  dilewatiPraMigrasi?: boolean
}> {
  const admin = createAdminClient()
  let baris: { id: string; dokumen_id: string; boks_id: string }[]
  try {
    baris = await ambilSemuaBaris((dari, sampai) =>
      admin
        .from('dokumen_boks')
        .select('id, dokumen_id, boks_id')
        .eq('jenis_alokasi', 'reservasi')
        .lt('reservasi_kedaluwarsa_at', new Date().toISOString())
        .order('id', { ascending: true })
        .range(dari, sampai) as PromiseLike<{
        data: { id: string; dokumen_id: string; boks_id: string }[] | null
        error: { message: string } | null
      }>
    )
  } catch (err) {
    if (isKolomReservasiBelumAda(err instanceof Error ? { message: err.message } : null)) {
      return { dilepas: 0, dokumenTerdampak: [], dilewatiPraMigrasi: true }
    }
    throw err
  }

  if (baris.length === 0) return { dilepas: 0, dokumenTerdampak: [] }

  const dokumenIds = Array.from(new Set(baris.map((b) => b.dokumen_id)))
  const boksIds = Array.from(new Set(baris.map((b) => b.boks_id)))

  const { error: deleteErr } = await admin
    .from('dokumen_boks')
    .delete()
    .in('id', baris.map((b) => b.id))
  if (deleteErr) throw new Error(`Gagal melepas reservasi kedaluwarsa: ${deleteErr.message}`)

  // Kosongkan rencana boks dokumen Draft yang reservasinya lepas, hanya
  // bila boks_id-nya memang salah satu boks reservasi yang dilepas.
  for (const dokumenId of dokumenIds) {
    await admin
      .from('dokumen')
      .update({ boks_id: null, updated_at: new Date().toISOString() })
      .eq('id', dokumenId)
      .eq('status', 'menunggu_persetujuan')
      .in('boks_id', boksIds)
  }

  await sinkronkanTerisiBoks(boksIds)
  return { dilepas: baris.length, dokumenTerdampak: dokumenIds }
}

/**
 * Validasi pilihan boks eksplisit user tanpa mengalokasi (cek awal sebelum
 * dokumen dibuat). Melempar BoksPilihanError bila boks tidak ada di rak,
 * penuh, atau sisa tidak cukup — pilihan tidak pernah diganti diam-diam.
 * Hasil cek bisa berubah oleh alokasi bersamaan; alokasi atomik sesudahnya
 * tetap penentu akhir.
 */
export async function validasiPilihanBoks(input: {
  rakId: string
  pilihanBoksId: string
  jumlahLembar: number
}): Promise<void> {
  const admin = createAdminClient()
  const kapasitasMaks = await getKapasitasMaksBoks()
  const { data: boks } = await admin
    .from('boks')
    .select('id, nomor_boks, rak_id, status')
    .eq('id', input.pilihanBoksId)
    .eq('rak_id', input.rakId)
    .maybeSingle()
  const lembarMap = boks ? await hitungLembarTerisiMap([boks.id]) : new Map<string, number>()
  // Pakai perencana yang sama agar aturan validasi tidak bercabang.
  rencanakanAlokasiBoks({
    jumlahLembar: input.jumlahLembar,
    kapasitasMaks,
    boksDiRak: boks
      ? [
          {
            id: boks.id,
            nomor_boks: boks.nomor_boks,
            status: boks.status,
            terisi: lembarMap.get(boks.id) || 0,
          },
        ]
      : [],
    pilihanBoksId: input.pilihanBoksId,
  })
}

/**
 * Wrapper alokasi box untuk kompatibilitas fungsi lama
 * Mengembalikan box utama (boks pertama) dengan properti multi-boks tambahan
 */
export async function alokasiBoks(
  jumlahHalamanBaru: number,
  rakId: string,
  options?: AlokasiBoksOptions
): Promise<BoksRecord & { detailAlokasi?: DetailAlokasiBoks[]; sudahTersimpan?: boolean }> {
  const hasil = await alokasiBoksMulti(jumlahHalamanBaru, rakId, options)
  return {
    ...hasil.boksUtama,
    detailAlokasi: hasil.detailAlokasi,
    sudahTersimpan: hasil.sudahTersimpan,
  }
}
