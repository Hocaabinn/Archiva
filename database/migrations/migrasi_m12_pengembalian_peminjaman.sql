-- Migrasi M12: Alur pengembalian peminjaman 2 tahap (Peminjam mengajukan kembali -> PIC menerima & menerbitkan BA Pengembalian)
-- Revisi Client 10 Des 2026 (Poin 1)

ALTER TABLE public.peminjaman
  ADD COLUMN IF NOT EXISTS pengembalian_diajukan_at TIMESTAMPTZ;

COMMENT ON COLUMN public.peminjaman.pengembalian_diajukan_at IS 'Waktu peminjam mengklik kembalikan berkas sebelum dikonfirmasi penerimaan oleh PIC Arsip.';

