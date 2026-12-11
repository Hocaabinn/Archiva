-- Migrasi M14: Kolom alasan_pengembalian pada tabel peminjaman
-- Revisi Client 11 Des 2026

ALTER TABLE public.peminjaman
  ADD COLUMN IF NOT EXISTS alasan_pengembalian TEXT;

COMMENT ON COLUMN public.peminjaman.alasan_pengembalian IS 'Alasan atau catatan pengembalian arsip yang diisi oleh peminjam (staff).';

