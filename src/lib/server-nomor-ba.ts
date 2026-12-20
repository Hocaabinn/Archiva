import {
  formatNomorBa,
  isNomorBaValid,
  seqNomorBaDariKeterangan,
  tahunBulanWib,
} from '@/lib/transfer-ba'

/**
 * Penerbitan nomor Berita Acara transfer BST/YYYY/MM/0001 (Rekaman 1 poin 3).
 *
 * Jalur utama: RPC `terbitkan_nomor_ba_transfer` (migrasi M16) — penghitung
 * per periode WIB dinaikkan atomik dan nomor didaftarkan dengan primary key,
 * jadi dua pengajuan bersamaan tidak bisa mendapat nomor yang sama.
 *
 * Fallback sebelum M16 diterapkan: cara lama yang diperbaiki — periode WIB,
 * nomor urut hanya dari token nomor BA yang persis (bukan substring catatan),
 * cek tabrakan nomor persis, retry terbatas. Fallback ini TIDAK atomik;
 * race dua pengajuan bersamaan masih mungkin sampai M16 dijalankan.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AdminClient = any

function isRpcBelumAda(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const e = error as { code?: string; message?: string }
  if (e.code === '42883' || e.code === 'PGRST202') return true
  const msg = (e.message || '').toLowerCase()
  return msg.includes('terbitkan_nomor_ba_transfer') && msg.includes('could not find')
}

async function nomorSudahDipakai(admin: AdminClient, nomorBa: string): Promise<boolean> {
  const { data } = await admin
    .from('serah_terima')
    .select('keterangan')
    .ilike('keterangan', `TRANSFER_INAKTIF | ${nomorBa} |%`)
    .limit(5)
  return (data || []).some(
    (r: { keterangan?: string | null }) =>
      (r.keterangan || '').split('|').map((s: string) => s.trim())[1] === nomorBa
  )
}

export async function terbitkanNomorBaTransfer(
  admin: AdminClient,
  dibuatOleh: string
): Promise<string> {
  const { tahun, bulan } = tahunBulanWib()

  const { data: rpcNomor, error: rpcError } = await admin.rpc('terbitkan_nomor_ba_transfer', {
    p_tahun: tahun,
    p_bulan: bulan,
    p_dibuat_oleh: dibuatOleh,
  })

  if (!rpcError && typeof rpcNomor === 'string' && isNomorBaValid(rpcNomor)) {
    return rpcNomor
  }
  if (rpcError && !isRpcBelumAda(rpcError)) {
    // RPC ada tapi gagal: jangan fallback diam-diam, bisa menabrak penghitung.
    throw new Error(`Gagal menerbitkan nomor Berita Acara: ${rpcError.message}`)
  }

  // Fallback pra-M16 (lihat catatan di atas).
  const prefix = `BST/${tahun}/${String(bulan).padStart(2, '0')}/`
  for (let percobaan = 0; percobaan < 5; percobaan++) {
    const { data: rows, error } = await admin
      .from('serah_terima')
      .select('keterangan')
      .ilike('keterangan', `TRANSFER_INAKTIF | ${prefix}%`)
    if (error) {
      throw new Error(`Gagal membaca nomor Berita Acara terakhir: ${error.message}`)
    }

    let maxSeq = 0
    for (const row of rows || []) {
      const seq = seqNomorBaDariKeterangan(row.keterangan, tahun, bulan)
      if (seq !== null && seq > maxSeq) maxSeq = seq
    }

    const kandidat = formatNomorBa(tahun, bulan, maxSeq + 1)
    if (!(await nomorSudahDipakai(admin, kandidat))) {
      return kandidat
    }
    // Nomor kandidat ternyata sudah dipakai baris lain: hitung ulang.
  }

  throw new Error(
    'Gagal menerbitkan nomor Berita Acara: nomor urut bentrok berulang kali. Coba lagi, atau jalankan migrasi M16 untuk penomoran atomik.'
  )
}
