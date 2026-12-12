-- Migrasi M15: Alur persetujuan penambahan Master Lokasi oleh Atasan (Poin 2 Revisi Client)
-- PIC Aktif / PIC Inaktif mengajukan penambahan lokasi -> Atasan menyetujui atau menolak

ALTER TABLE public.lokasi
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'disetujui'
    CHECK (approval_status IN ('menunggu', 'disetujui', 'ditolak')),
  ADD COLUMN IF NOT EXISTS diajukan_oleh UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS disetujui_oleh UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS alasan_penolakan TEXT;

COMMENT ON COLUMN public.lokasi.approval_status IS 'Status persetujuan penambahan lokasi: menunggu, disetujui, atau ditolak.';

