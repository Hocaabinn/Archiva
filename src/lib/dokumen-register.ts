import type { DokumenStatus } from '@/types'
import { inferensiJenisDokumen, type JenisDokumen } from '@/lib/jenis-dokumen'

export interface DocRow {
  id: string
  kode_arsip: string
  kode_sig: string
  nomor_dokumen: string
  nomor_ppl?: string
  judul: string
  kategori_id: string
  kategori: string
  deskripsi: string
  status: DokumenStatus
  lokasi_saat_ini: string
  pemegang_saat_ini?: string
  pemegang_nama?: string
  pemilik_nama?: string
  boks_id?: string | null
  boks_nomor?: string
  rak_id?: string | null
  jenis_dokumen: JenisDokumen
  isHardcopy: boolean
  tanggal_dokumen: string // yyyy-mm-dd
  tanggal_kadaluarsa: string | null // yyyy-mm-dd
  created_at: string // ISO timestamp waktu upload
  file_size: number | null
  file_path: string
  bucket: string
  pemilik_id: string
  unit_id?: string
  jumlah_halaman?: number
  alasan_penolakan?: string
}

export type LokasiNode = {
  id: string
  nama: string
  tingkat: string
  parent_id: string | null
  tingkatan_rak?: string | null
}

/**
 * Query tunggal register dokumen yang dipakai bersama oleh:
 * - Daftar Dokumen (/dokumen)
 * - Penyimpanan Dokumen (/serah-terima)
 *
 * Catatan: `jenis_dokumen` (migrasi M16) sengaja TIDAK dimasukkan ke select
 * ini agar query klien tidak gagal sebelum migrasi diterapkan. Jenis
 * diturunkan di mapDocRow lewat inferensiJenisDokumen; baris yang kebetulan
 * membawa kolom jenis_dokumen dari query lain tetap dihormati.
 */
export const DOC_SELECT = `
  id, kode_arsip, nomor_dokumen, nomor_ppl, judul, deskripsi, status, kategori_id,
  file_path, bucket, ukuran_file, jumlah_halaman, lokasi_saat_ini, tanggal_dokumen,
  tanggal_kadaluarsa, tanggal_masuk, created_at, disetujui_oleh, pemilik_id, pemegang_saat_ini, boks_id, unit_id, alasan_penolakan,
  kategori_dokumen ( id, nama, kode ),
  unit_organisasi:unit_id ( id, nama, kode_perusahaan ),
  boks:boks_id ( id, nomor_boks, status, rak_id ),
  dokumen_boks ( urutan, jumlah_lembar, boks:boks_id ( nomor_boks, rak_id ) ),
  pemegang:profiles!dokumen_pemegang_saat_ini_fkey ( id, nama_lengkap, email ),
  pemilik:profiles!dokumen_pemilik_id_fkey ( id, nama_lengkap, email )
`

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapDocRow(d: any, lokasiMap?: Map<string, LokasiNode>): DocRow {
  let boksDisplay: string | undefined = undefined
  let resolvedLokasiId: string | undefined = undefined

  if (Array.isArray(d.dokumen_boks) && d.dokumen_boks.length > 0) {
    const sorted = [...d.dokumen_boks].sort((a, b) => (a.urutan || 1) - (b.urutan || 1))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const boksNomorList = sorted.map((item: any) => item.boks?.nomor_boks).filter(Boolean)
    if (boksNomorList.length > 0) {
      boksDisplay = boksNomorList.join(', ')
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    resolvedLokasiId = sorted.find((item: any) => item.boks?.rak_id)?.boks?.rak_id
  }

  if (!boksDisplay) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    boksDisplay = (d.boks as any)?.nomor_boks || undefined
  }
  if (!resolvedLokasiId) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    resolvedLokasiId = (d.boks as any)?.rak_id || undefined
  }

  let resolvedLokasiText =
    typeof d.lokasi_saat_ini === 'string' && d.lokasi_saat_ini.trim()
      ? d.lokasi_saat_ini.replace(/\s*>\s*/g, ' → ')
      : '-'

  if (resolvedLokasiId && lokasiMap && lokasiMap.has(resolvedLokasiId)) {
    const rak = lokasiMap.get(resolvedLokasiId)!
    const ruangan = rak.parent_id ? lokasiMap.get(rak.parent_id) : undefined
    const gedung = ruangan?.parent_id ? lokasiMap.get(ruangan.parent_id) : undefined
    const rakLabel = rak.tingkatan_rak ? `${rak.nama} (${rak.tingkatan_rak})` : rak.nama
    const parts = [gedung?.nama, ruangan?.nama, rakLabel].filter(Boolean)
    if (parts.length > 0) {
      resolvedLokasiText = parts.join(' → ')
    }
  }

  const sigParts = typeof d.kode_arsip === 'string' ? d.kode_arsip.split('_') : []
  const extractedSig = sigParts.length >= 2 && /^\d{4}$/.test(sigParts[1]) ? sigParts[1] : ''
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const kodeSig = extractedSig || (d.unit_organisasi as any)?.kode_perusahaan || '2000'

  return {
    id: d.id,
    kode_arsip: d.kode_arsip,
    kode_sig: kodeSig,
    nomor_dokumen: d.nomor_dokumen || '',
    nomor_ppl: d.nomor_ppl || '',
    judul: d.judul,
    kategori_id: d.kategori_id || '',
    kategori: d.kategori_dokumen?.nama || 'Umum',
    deskripsi: d.deskripsi || '',
    status: d.status,
    lokasi_saat_ini: resolvedLokasiText,
    pemegang_saat_ini: d.pemegang_saat_ini || d.pemilik_id,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    pemegang_nama: (d.pemegang as any)?.nama_lengkap || (d.pemegang as any)?.email || (d.pemilik as any)?.nama_lengkap || (d.pemilik as any)?.email || 'PIC Unit',
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    pemilik_nama: (d.pemilik as any)?.nama_lengkap || (d.pemilik as any)?.email || 'PIC Arsip Aktif',
    boks_id: d.boks_id || (d.boks as any)?.id || null,
    boks_nomor: boksDisplay,
    rak_id: resolvedLokasiId || null,
    jenis_dokumen: inferensiJenisDokumen(d),
    isHardcopy: inferensiJenisDokumen(d) === 'hardcopy',
    tanggal_dokumen: d.tanggal_dokumen || '',
    tanggal_kadaluarsa: d.tanggal_kadaluarsa || null,
    created_at: d.created_at || d.tanggal_masuk || '',
    file_size: d.ukuran_file ?? d.file_size ?? null,
    file_path: d.file_path || '',
    bucket: d.bucket || 'arsip-aktif',
    pemilik_id: d.pemilik_id,
    unit_id: d.unit_id || '',
    jumlah_halaman: d.jumlah_halaman || 1,
    alasan_penolakan: d.alasan_penolakan || '',
  }
}

