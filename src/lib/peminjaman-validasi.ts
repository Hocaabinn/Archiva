/** Jumlah kata bermakna minimal yang wajib diisi pada kolom Keperluan Peminjaman. */
export const MIN_KATA_KEPERLUAN = 5

/**
 * Menghitung jumlah kata bermakna dari teks keperluan peminjaman.
 * Hanya menghitung kata yang mengandung minimal 2 huruf alfabet agar input iseng
 * seperti "-,.,i." atau "a . ," tidak lolos validasi.
 */
export function hitungJumlahKata(teks: string): number {
  const trimmed = teks.trim()
  if (!trimmed) return 0
  return trimmed
    .split(/\s+/)
    .filter((kata) => /[a-zA-ZÀ-ÿ]{2,}/.test(kata)).length
}

/**
 * Menormalkan teks hasil scan QR / Barcode ke format Kode Arsip SIG (TAHUN_KODEPERUSAHAAN_NOPAYMENT_DOCVOUCHER).
 * Mendukung QR murni kode arsip, URL detail dokumen, format gabungan "BA|KODE_ARSIP", serta 28 digit tanpa pemisah.
 */
export function normalisasiKodeScan(raw: string): string {
  let code = (raw || '').trim().replace(/^["']|["']$/g, '').trim()
  if (!code) return ''

  if (code.includes('|')) {
    const parts = code
      .split('|')
      .map((p) => p.trim())
      .filter(Boolean)
    if (parts.length > 0) {
      code = parts[parts.length - 1]
    }
  }

  if (code.startsWith('http://') || code.startsWith('https://')) {
    try {
      const parsed = new URL(code)
      const segments = parsed.pathname.split('/').filter(Boolean)
      const lastSegment = segments[segments.length - 1]
      if (lastSegment) {
        code = decodeURIComponent(lastSegment).trim()
      }
    } catch {
      // Biarkan apa adanya jika URL tidak valid
    }
  }

  code = code.replace(/[\s\-]+/g, '_')
  if (/^\d{28}$/.test(code)) {
    code = `${code.slice(0, 4)}_${code.slice(4, 8)}_${code.slice(8, 18)}_${code.slice(18)}`
  }

  return code.toUpperCase()
}

/**
 * Memeriksa apakah kode hasil scan cocok dengan kode arsip target.
 */
export function isKodeScanCocok(rawScan: string, targetKodeArsip?: string | null): boolean {
  const normalizedScan = normalisasiKodeScan(rawScan)
  const normalizedTarget = normalisasiKodeScan(targetKodeArsip || '')
  if (!normalizedScan || !normalizedTarget) return false
  return normalizedScan === normalizedTarget
}
