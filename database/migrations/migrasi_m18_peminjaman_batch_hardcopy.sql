-- Migrasi M18: Dukungan 1 Berita Acara (BA) untuk banyak dokumen & penanda hardcopy pada peminjaman
-- Revisi Pak Huda (Peminjaman Dokumen):
-- 1. Peminjam dapat memilih beberapa dokumen sekaligus dalam satu pengajuan (batch_id sama),
--    sehingga seluruhnya digabung ke dalam 1 Berita Acara (BA Peminjaman).
-- 2. Mencatat opsi/penanda hardcopy (is_hardcopy) pada form peminjaman.
-- 3. Memastikan kolom nomor_ba_pinjam & nomor_ba_kembali tersedia untuk konsistensi nomor BA per batch.

ALTER TABLE public.peminjaman
  ADD COLUMN IF NOT EXISTS batch_id UUID,
  ADD COLUMN IF NOT EXISTS is_hardcopy BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS nomor_ba_pinjam TEXT,
  ADD COLUMN IF NOT EXISTS nomor_ba_kembali TEXT;

CREATE INDEX IF NOT EXISTS idx_peminjaman_batch_id ON public.peminjaman (batch_id);

COMMENT ON COLUMN public.peminjaman.batch_id IS 'ID kelompok pengajuan peminjaman; beberapa dokumen dalam 1 pengajuan berbagi batch_id dan 1 Berita Acara.';
COMMENT ON COLUMN public.peminjaman.is_hardcopy IS 'Penanda apakah peminjam membutuhkan berkas fisik (hardcopy) atau tidak.';
COMMENT ON COLUMN public.peminjaman.nomor_ba_pinjam IS 'Nomor Berita Acara Penyerahan Peminjaman (format BA-PINJAM/YYYY/MM/0001), sama untuk seluruh dokumen dalam 1 batch.';
COMMENT ON COLUMN public.peminjaman.nomor_ba_kembali IS 'Nomor Berita Acara Pengembalian (format BA-KEMBALI/YYYY/MM/0001).';

