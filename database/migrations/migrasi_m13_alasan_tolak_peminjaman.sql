-- Migrasi M13: Kolom alasan_penolakan pada tabel peminjaman
-- Revisi Client 10 Des 2026

ALTER TABLE public.peminjaman
  ADD COLUMN IF NOT EXISTS alasan_penolakan TEXT;

COMMENT ON COLUMN public.peminjaman.alasan_penolakan IS 'Alasan penolakan pengajuan peminjaman oleh Atasan atau PIC Arsip.';

