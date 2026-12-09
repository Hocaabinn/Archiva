// Unggah langsung dari browser ke Supabase Storage (melewati batas ~4,5 MB body request Vercel).
// Berkas mendarat di folder sementara `${userId}/tmp/...` pada bucket arsip-aktif lewat signed upload URL
// yang hanya diterbitkan server setelah cek role. Server lalu membaca / memindahkan berkas itu.
import type { SupabaseClient } from '@supabase/supabase-js'

export const BUCKET_UNGGAH = 'arsip-aktif'
export const MAKS_BERKAS_UTAMA = 30 * 1024 * 1024
export const MAKS_TOTAL_LAMPIRAN = 25 * 1024 * 1024
export const POLA_LAMPIRAN = /\.(pdf|jpe?g|png)$/i

export function bersihkanNama(nama: string) {
  return nama.replace(/[^a-zA-Z0-9._-]/g, '_')
}

/** Path sementara harus milik pengguna itu sendiri dan tidak boleh menyusup ke folder lain. */
export function pathSementaraSah(userId: string, path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.startsWith(`${userId}/tmp/`) &&
    !path.includes('..') &&
    !path.includes('//')
  )
}

/** Ukuran berkas menurut Storage (bukan klaim klien). null bila berkas tidak ada. */
export async function ukuranBerkas(admin: SupabaseClient, path: string): Promise<number | null> {
  const idx = path.lastIndexOf('/')
  const { data, error } = await admin.storage
    .from(BUCKET_UNGGAH)
    .list(path.slice(0, idx), { search: path.slice(idx + 1), limit: 100 })
  if (error || !data) return null
  const item = data.find((d) => d.name === path.slice(idx + 1))
  const ukuran = item?.metadata?.size
  return typeof ukuran === 'number' ? ukuran : null
}

export async function hapusSementara(admin: SupabaseClient, paths: string[]) {
  if (paths.length === 0) return
  await admin.storage.from(BUCKET_UNGGAH).remove(paths)
}
