import type { SupabaseClient } from '@supabase/supabase-js'

function getYearMonth(isoDate?: string | null): { yyyy: number; mm: string } {
  const d = isoDate ? new Date(isoDate) : new Date()
  const safe = Number.isNaN(d.getTime()) ? new Date() : d
  return {
    yyyy: safe.getFullYear(),
    mm: String(safe.getMonth() + 1).padStart(2, '0'),
  }
}

/**
 * Menghasilkan Nomor Berita Acara Peminjaman yang terstruktur & berurutan per bulan:
 * Format: BA-PINJAM/YYYY/MM/0001
 * Deterministik berdasarkan urutan penyerahan di bulan yang sama (tidak memakai potongan UUID acak).
 */
export async function hitungNomorBaPeminjaman(
  admin: SupabaseClient,
  loanId: string,
  tanggalPinjamIso?: string | null,
  existingNomorBa?: string | null,
  batchId?: string | null
): Promise<string> {
  if (existingNomorBa && /^BA-PINJAM\/\d{4}\/\d{2}\/\d{4,}$/.test(existingNomorBa.trim())) {
    return existingNomorBa.trim()
  }

  // Jika bagian dari batch, cek apakah dokumen lain dalam batch yang sama sudah punya nomor_ba_pinjam
  if (batchId) {
    const { data: siblingWithBa } = await admin
      .from('peminjaman')
      .select('nomor_ba_pinjam')
      .eq('batch_id', batchId)
      .not('nomor_ba_pinjam', 'is', null)
      .limit(1)
      .maybeSingle()

    const siblingBa = siblingWithBa?.nomor_ba_pinjam
    if (siblingBa && /^BA-PINJAM\/\d{4}\/\d{2}\/\d{4,}$/.test(siblingBa.trim())) {
      return siblingBa.trim()
    }
  }

  const { yyyy, mm } = getYearMonth(tanggalPinjamIso)
  const prefix = `BA-PINJAM/${yyyy}/${mm}/`

  let rows: Array<{ id: string; batch_id?: string | null; tanggal_pinjam?: string | null; created_at?: string | null }> | null = null
  const resWithBatch = await admin
    .from('peminjaman')
    .select('id, batch_id, tanggal_pinjam, created_at')
    .in('status', ['Dipinjam', 'Dikembalikan'])
    .order('tanggal_pinjam', { ascending: true })
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })

  if (resWithBatch.error && resWithBatch.error.message?.includes('batch_id')) {
    const resFallback = await admin
      .from('peminjaman')
      .select('id, tanggal_pinjam, created_at')
      .in('status', ['Dipinjam', 'Dikembalikan'])
      .order('tanggal_pinjam', { ascending: true })
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
    rows = resFallback.data
  } else {
    rows = resWithBatch.data
  }

  const sameMonth = (rows || []).filter((r) => {
    const ym = getYearMonth(r.tanggal_pinjam || r.created_at)
    return ym.yyyy === yyyy && ym.mm === mm
  })

  // Kelompokkan berdasarkan batch_id (jika ada) agar 1 batch multi-dokumen dihitung sebagai 1 nomor BA
  const groupKeys: string[] = []
  for (const r of sameMonth) {
    const key = r.batch_id ? `batch:${r.batch_id}` : `loan:${r.id}`
    if (!groupKeys.includes(key)) {
      groupKeys.push(key)
    }
  }

  const targetKey = batchId ? `batch:${batchId}` : `loan:${loanId}`
  const idx = groupKeys.indexOf(targetKey)
  const seq = idx >= 0 ? idx + 1 : groupKeys.length + 1
  return `${prefix}${String(seq).padStart(4, '0')}`
}

/**
 * Menghasilkan Nomor Berita Acara Pengembalian yang terstruktur & berurutan per bulan:
 * Format: BA-KEMBALI/YYYY/MM/0001
 */
export async function hitungNomorBaPengembalian(
  admin: SupabaseClient,
  loanId: string,
  tanggalKembaliIso?: string | null,
  existingNomorBa?: string | null
): Promise<string> {
  if (existingNomorBa && /^BA-KEMBALI\/\d{4}\/\d{2}\/\d{4,}$/.test(existingNomorBa.trim())) {
    return existingNomorBa.trim()
  }

  const { yyyy, mm } = getYearMonth(tanggalKembaliIso)
  const prefix = `BA-KEMBALI/${yyyy}/${mm}/`

  const { data: rows } = await admin
    .from('peminjaman')
    .select('id, tanggal_kembali, created_at')
    .eq('status', 'Dikembalikan')
    .order('tanggal_kembali', { ascending: true })
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })

  const sameMonth = (rows || []).filter((r) => {
    const ym = getYearMonth(r.tanggal_kembali || r.created_at)
    return ym.yyyy === yyyy && ym.mm === mm
  })

  const idx = sameMonth.findIndex((r) => r.id === loanId)
  const seq = idx >= 0 ? idx + 1 : sameMonth.length + 1
  return `${prefix}${String(seq).padStart(4, '0')}`
}

