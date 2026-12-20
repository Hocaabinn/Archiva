/**
 * Jenis dokumen (Rekaman 1): 'digital' (lahir digital, TTE terdeteksi di
 * server, langsung Aktif) atau 'hardcopy' (ada fisiknya; Draft • Menunggu
 * Hardcopy sampai fisik disimpan ke rak/boks).
 *
 * Kolom `dokumen.jenis_dokumen` ditambahkan migrasi M16. Kode harus tetap
 * jalan sebelum migrasi diterapkan, jadi pembacaan memakai fallback
 * inferensi lama hanya untuk baris yang kolomnya belum ada/kosong.
 */

export type JenisDokumen = 'digital' | 'hardcopy'

export function isJenisDokumen(value: unknown): value is JenisDokumen {
  return value === 'digital' || value === 'hardcopy'
}

/**
 * Normalisasi klaim jenis dari klien. Default aman: kosong/tidak valid =
 * hardcopy (Draft • Menunggu Hardcopy), BUKAN digital. Klaim 'digital'
 * tetap harus lolos deteksi TTE di server sebelum diterima.
 */
export function normalisasiJenisDokumen(raw: unknown): JenisDokumen {
  return typeof raw === 'string' && raw.trim().toLowerCase() === 'digital'
    ? 'digital'
    : 'hardcopy'
}

export interface BarisJenisDokumen {
  jenis_dokumen?: unknown
  status?: string | null
  disetujui_oleh?: string | null
  boks_id?: string | null
  lokasi_saat_ini?: string | null
}

/**
 * Jenis dokumen dari baris database. Kolom jenis_dokumen (M16) adalah
 * sumber kebenaran; inferensi lama hanya untuk data sebelum migrasi:
 * - menunggu_persetujuan = Draft • Menunggu Hardcopy.
 * - aktif + lokasi Arsip Digital + tanpa penyetuju/boks = Digital
 *   (pola persis hasil upload Digital).
 * - inaktif = hardcopy (hanya hardcopy yang ditransfer ke Inaktif).
 * - aktif dengan penyetuju atau boks = hardcopy tersimpan.
 * - sisanya (termasuk ditolak/dibatalkan yang jenisnya tidak tercatat)
 *   default aman hardcopy.
 */
export function inferensiJenisDokumen(row: BarisJenisDokumen): JenisDokumen {
  if (isJenisDokumen(row.jenis_dokumen)) return row.jenis_dokumen
  if (row.status === 'menunggu_persetujuan') return 'hardcopy'
  if (row.status === 'inaktif') return 'hardcopy'
  const lokasiDigital = /^arsip digital/i.test((row.lokasi_saat_ini || '').trim())
  if (row.status === 'aktif' && lokasiDigital && !row.disetujui_oleh && !row.boks_id) {
    return 'digital'
  }
  if (row.disetujui_oleh || row.boks_id) return 'hardcopy'
  if (row.status === 'aktif' && lokasiDigital) return 'digital'
  return 'hardcopy'
}

/** True bila error PostgREST/Postgres menandakan kolom jenis_dokumen belum ada (M16 belum diterapkan). */
export function isKolomJenisBelumAda(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const e = error as { code?: string; message?: string }
  if (e.code === '42703' || e.code === 'PGRST204') return true
  const msg = (e.message || '').toLowerCase()
  return (
    msg.includes('jenis_dokumen') &&
    (msg.includes('does not exist') || msg.includes('could not find') || msg.includes('schema cache'))
  )
}
