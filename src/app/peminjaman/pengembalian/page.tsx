import { redirect } from 'next/navigation'

/**
 * Pengembalian arsip kini terintegrasi langsung pada tombol aksi (Pengembalian & Terima)
 * di dalam tabel Daftar Peminjaman (/peminjaman). Rute lama dialihkan ke /peminjaman.
 */
export default function PengembalianArsipRedirectPage() {
  redirect('/peminjaman')
}
