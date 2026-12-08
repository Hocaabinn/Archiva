-- Migrasi M11: Kapasitas berdasarkan jumlah box per rak, bukan jumlah lembar per box
-- Revisi Client 8 Des 2026

-- 1. Pastikan kolom kapasitas_boks ada di tabel lokasi (untuk tingkat Rak)
ALTER TABLE public.lokasi
  ADD COLUMN IF NOT EXISTS kapasitas_boks INT NOT NULL DEFAULT 5;

-- 2. Hapus kolom kapasitas berbasis lembar dari tabel boks
ALTER TABLE public.boks
  DROP COLUMN IF EXISTS kapasitas_maks_lembar,
  DROP COLUMN IF EXISTS jumlah_lembar_terisi;
