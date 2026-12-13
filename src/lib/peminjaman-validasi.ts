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
