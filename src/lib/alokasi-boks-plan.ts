/**
 * Perencanaan alokasi boks (logika murni, tanpa akses database).
 *
 * Dipakai jalur fallback pra-migrasi M17 di server-boks.ts dan dicerminkan
 * oleh RPC `alokasi_boks_atomik` di migrasi M17. Aturannya sama persis:
 *
 * - Pilihan boks eksplisit user TIDAK PERNAH diam-diam diganti rekomendasi
 *   lain. Boks pilihan tidak ada di rak / penuh / sisa tidak cukup untuk
 *   dokumen yang muat satu boks -> error jelas (kode BOKS_PILIHAN_*),
 *   user harus memilih ulang.
 * - Dokumen <= kapasitas satu boks: masuk utuh ke satu boks (pilihan user,
 *   atau boks lama pertama yang sisa kapasitasnya cukup, atau boks baru).
 * - Dokumen > kapasitas satu boks: dipecah berurutan ke beberapa boks.
 *   Bila user memilih boks lama, potongan pertama mengisi sisa boks itu,
 *   sisanya ke boks-boks baru sebesar kapasitas. Tanpa pilihan, semua
 *   potongan masuk boks baru berurutan (nomor berurutan, lokasi mudah
 *   dilacak) — tidak disebar ke sisa-sisa boks lama.
 * - Mode boks baru: selalu boks baru, dipecah per kapasitas bila perlu.
 */

export interface BoksUntukPlan {
  id: string
  nomor_boks: string
  status: string
  terisi: number
}

export interface PotonganAlokasi {
  /** null = buat boks baru di rak tujuan. */
  boksId: string | null
  jumlah_lembar: number
}

export class BoksPilihanError extends Error {
  kode: 'BOKS_PILIHAN_TIDAK_DITEMUKAN' | 'BOKS_PILIHAN_PENUH' | 'BOKS_PILIHAN_TIDAK_MUAT'
  constructor(
    kode: BoksPilihanError['kode'],
    message: string
  ) {
    super(message)
    this.name = 'BoksPilihanError'
    this.kode = kode
  }
}

export function rencanakanAlokasiBoks(input: {
  jumlahLembar: number
  kapasitasMaks: number
  boksDiRak: BoksUntukPlan[]
  pilihanBoksId?: string | null
  buatBoksBaru?: boolean
}): PotonganAlokasi[] {
  const lembar = Math.max(1, Math.floor(input.jumlahLembar) || 1)
  const kapasitas = Math.max(1, Math.floor(input.kapasitasMaks) || 1)
  const sisaDari = (b: BoksUntukPlan) => Math.max(0, kapasitas - Math.max(0, b.terisi))

  const potonganBoksBaru = (sisaLembar: number): PotonganAlokasi[] => {
    const hasil: PotonganAlokasi[] = []
    let sisa = sisaLembar
    while (sisa > 0) {
      const ambil = Math.min(kapasitas, sisa)
      hasil.push({ boksId: null, jumlah_lembar: ambil })
      sisa -= ambil
    }
    return hasil
  }

  // 1. Pilihan eksplisit user: hormati atau gagal dengan pesan jelas.
  if (!input.buatBoksBaru && input.pilihanBoksId) {
    const pilihan = input.boksDiRak.find((b) => b.id === input.pilihanBoksId)
    if (!pilihan) {
      throw new BoksPilihanError(
        'BOKS_PILIHAN_TIDAK_DITEMUKAN',
        'Boks yang dipilih tidak ditemukan di rak tujuan. Muat ulang rekomendasi boks lalu pilih ulang.'
      )
    }
    const sisa = sisaDari(pilihan)
    if (pilihan.status === 'Penuh' || sisa <= 0) {
      throw new BoksPilihanError(
        'BOKS_PILIHAN_PENUH',
        `Boks ${pilihan.nomor_boks} yang dipilih sudah penuh (sisa 0 dari ${kapasitas} lembar). Pilih boks lain atau buat boks baru.`
      )
    }
    if (lembar <= kapasitas && sisa < lembar) {
      throw new BoksPilihanError(
        'BOKS_PILIHAN_TIDAK_MUAT',
        `Boks ${pilihan.nomor_boks} yang dipilih hanya tersisa ${sisa} lembar, tidak cukup untuk dokumen ${lembar} lembar. Pilih boks lain atau buat boks baru.`
      )
    }
    // Dokumen lebih besar dari satu boks: potongan pertama mengisi sisa
    // boks pilihan, sisanya dipecah ke boks baru berurutan.
    const pertama = Math.min(sisa, lembar)
    return [
      { boksId: pilihan.id, jumlah_lembar: pertama },
      ...potonganBoksBaru(lembar - pertama),
    ]
  }

  // 2. Mode boks baru eksplisit.
  if (input.buatBoksBaru) {
    return potonganBoksBaru(lembar)
  }

  // 3. Otomatis, dokumen muat satu boks: boks lama pertama yang cukup.
  if (lembar <= kapasitas) {
    const kandidat = input.boksDiRak.find((b) => b.status !== 'Penuh' && sisaDari(b) >= lembar)
    if (kandidat) return [{ boksId: kandidat.id, jumlah_lembar: lembar }]
    return potonganBoksBaru(lembar)
  }

  // 4. Otomatis, dokumen lebih besar dari satu boks: pecah ke boks baru
  //    berurutan agar nomor boksnya berurutan dan mudah dilacak.
  return potonganBoksBaru(lembar)
}
