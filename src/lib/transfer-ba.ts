/**
 * Penomoran & parsing Berita Acara transfer (Rekaman 1 poin 3 & 5).
 *
 * Format keterangan serah_terima transfer:
 *   TRANSFER_INAKTIF | BST/YYYY/MM/0001 | MENUNGGU_ATASAN | catatan
 * Token tahap berubah menjadi DISETUJUI_ATASAN:<nama> / DITOLAK_ATASAN:<nama>
 * setelah Atasan memutuskan. Baris lama tanpa token tahap dianggap BELUM
 * diputuskan Atasan (fail-closed), bukan sudah disetujui.
 */

export type TahapAtasanTransfer = 'menunggu_atasan' | 'disetujui_atasan' | 'ditolak_atasan'

export interface KeteranganTransfer {
  nomorBa: string | null
  tahapAtasan: TahapAtasanTransfer
  disetujuiAtasanOleh: string | null
}

/** Parse keterangan transfer secara persis per token (bukan substring bebas). */
export function parseKeteranganTransfer(ket: string | null | undefined): KeteranganTransfer {
  const parts = (ket || '')
    .split('|')
    .map((s) => s.trim())
    .filter((p) => !p.startsWith('SCAN_VERIFIED:'))

  const isTransfer = parts[0] === 'TRANSFER_INAKTIF'
  const nomorBa = isTransfer && parts[1] ? parts[1] : null

  let tahapAtasan: TahapAtasanTransfer = 'menunggu_atasan'
  let disetujuiAtasanOleh: string | null = null
  for (const part of parts) {
    if (part.startsWith('DISETUJUI_ATASAN:')) {
      tahapAtasan = 'disetujui_atasan'
      disetujuiAtasanOleh = part.slice('DISETUJUI_ATASAN:'.length).trim() || null
    } else if (part.startsWith('DITOLAK_ATASAN:')) {
      tahapAtasan = 'ditolak_atasan'
      disetujuiAtasanOleh = part.slice('DITOLAK_ATASAN:'.length).trim() || null
    } else if (part === 'MENUNGGU_ATASAN') {
      tahapAtasan = 'menunggu_atasan'
    }
  }

  return { nomorBa, tahapAtasan, disetujuiAtasanOleh }
}

/** Tahun & bulan menurut WIB (Asia/Jakarta), bukan timezone server/UTC. */
export function tahunBulanWib(now: Date = new Date()): { tahun: number; bulan: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now)
  const tahun = Number(parts.find((p) => p.type === 'year')?.value)
  const bulan = Number(parts.find((p) => p.type === 'month')?.value)
  return { tahun, bulan }
}

export function formatNomorBa(tahun: number, bulan: number, seq: number): string {
  return `BST/${tahun}/${String(bulan).padStart(2, '0')}/${String(seq).padStart(4, '0')}`
}

const POLA_NOMOR_BA = /^BST\/(\d{4})\/(\d{2})\/(\d{4,})$/

export function isNomorBaValid(nomor: string): boolean {
  return POLA_NOMOR_BA.test(nomor)
}

/**
 * Nomor urut dari keterangan transfer untuk periode tertentu, hanya bila
 * token nomor BA-nya persis pola BST periode itu. Teks bebas/catatan user
 * yang kebetulan memuat pola BST tidak ikut dihitung.
 */
export function seqNomorBaDariKeterangan(
  ket: string | null | undefined,
  tahun: number,
  bulan: number
): number | null {
  const { nomorBa } = parseKeteranganTransfer(ket)
  if (!nomorBa) return null
  const m = nomorBa.match(POLA_NOMOR_BA)
  if (!m) return null
  if (Number(m[1]) !== tahun || Number(m[2]) !== bulan) return null
  const seq = Number(m[3])
  return Number.isNaN(seq) ? null : seq
}

/** Escape wildcard LIKE/ILIKE agar pencarian nomor BA tidak melebar. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`)
}
