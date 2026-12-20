-- Migrasi M16: Perbaikan P0 Rekaman 1 (poin 1, 3, 4, 5)
-- 1) Kolom jenis_dokumen ('digital' | 'hardcopy') + hasil deteksi TTE di tabel dokumen.
-- 3) Penomoran Berita Acara transfer BST/YYYY/MM/0001 yang unik & atomik
--    (tabel penomoran + tabel register berita_acara_transfer + RPC).
--
-- URUTAN DEPLOY: jalankan kode aplikasi versi baru DULU, baru migrasi ini.
-- Kode baru tetap jalan sebelum migrasi (fallback inferensi jenis lama dan
-- penomoran cara lama yang diperbaiki), dan otomatis memakai kolom/RPC
-- begitu migrasi ini diterapkan. Migrasi ini idempotent: aman dijalankan ulang.
--
-- ASUMSI BACKFILL jenis_dokumen untuk data lama (jenis sebelumnya tidak
-- disimpan, hanya disimpulkan dari disetujui_oleh):
--   * 'digital'  : status aktif, disetujui_oleh kosong, boks_id kosong, dan
--                  lokasi 'Arsip Digital%' — pola persis hasil upload Digital
--                  (langsung Aktif, tanpa fisik/boks, tanpa penyetuju).
--   * 'hardcopy' : semua sisanya, termasuk menunggu_persetujuan (Draft •
--                  Menunggu Hardcopy), inaktif (hanya hardcopy yang
--                  ditransfer), aktif dengan penyetuju/boks, serta
--                  ditolak/dibatalkan yang jenis aslinya tidak tercatat
--                  (default aman: hardcopy, bukan digital).
-- Dokumen lama yang salah klasifikasi karena asumsi ini dapat dikoreksi
-- manual: UPDATE public.dokumen SET jenis_dokumen = 'digital' WHERE id = '...';

-- =========================================================================
-- 1. Kolom jenis_dokumen + hasil deteksi TTE
-- =========================================================================
ALTER TABLE public.dokumen
  ADD COLUMN IF NOT EXISTS jenis_dokumen TEXT
    CHECK (jenis_dokumen IN ('digital', 'hardcopy')),
  ADD COLUMN IF NOT EXISTS tte_terdeteksi BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS tte_ringkasan TEXT;

UPDATE public.dokumen
SET jenis_dokumen = CASE
  WHEN status = 'aktif'
       AND disetujui_oleh IS NULL
       AND boks_id IS NULL
       AND COALESCE(lokasi_saat_ini, '') ILIKE 'Arsip Digital%'
    THEN 'digital'
  ELSE 'hardcopy'
END
WHERE jenis_dokumen IS NULL;

ALTER TABLE public.dokumen
  ALTER COLUMN jenis_dokumen SET DEFAULT 'hardcopy',
  ALTER COLUMN jenis_dokumen SET NOT NULL;

COMMENT ON COLUMN public.dokumen.jenis_dokumen IS
  'Jenis dokumen: digital (lahir digital, TTE terdeteksi server, langsung Aktif) atau hardcopy (fisik disimpan ke rak/boks, Draft Menunggu Hardcopy sampai simpan fisik). Default aman: hardcopy.';
COMMENT ON COLUMN public.dokumen.tte_terdeteksi IS
  'Hasil deteksi TTE di server saat upload klaim Digital. Deteksi struktur tanda tangan/sertifikat, bukan verifikasi kriptografis penuh.';
COMMENT ON COLUMN public.dokumen.tte_ringkasan IS
  'Ringkasan hasil deteksi TTE di server saat upload klaim Digital.';

-- =========================================================================
-- 3. Penomoran Berita Acara transfer yang unik & atomik
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.penomoran_berita_acara (
  prefix TEXT NOT NULL,
  tahun INT NOT NULL,
  bulan INT NOT NULL CHECK (bulan BETWEEN 1 AND 12),
  nomor_terakhir INT NOT NULL DEFAULT 0 CHECK (nomor_terakhir >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (prefix, tahun, bulan)
);

CREATE TABLE IF NOT EXISTS public.berita_acara_transfer (
  nomor_ba TEXT PRIMARY KEY,
  dibuat_oleh UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.penomoran_berita_acara ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.berita_acara_transfer ENABLE ROW LEVEL SECURITY;
-- Tanpa policy: hanya service role (API server) dan RPC SECURITY DEFINER
-- di bawah yang dapat mengakses kedua tabel ini.

COMMENT ON TABLE public.penomoran_berita_acara IS
  'Penghitung nomor Berita Acara per prefix/periode (WIB). Dinaikkan atomik oleh RPC terbitkan_nomor_ba_transfer.';
COMMENT ON TABLE public.berita_acara_transfer IS
  'Register nomor Berita Acara transfer yang pernah diterbitkan. Primary key menjamin nomor tidak dobel.';

-- Seed penghitung + register dari nomor BST yang sudah ada di keterangan
-- serah_terima, supaya penomoran tidak mulai lagi dari 0001 dan menabrak
-- nomor lama. Hanya pola persis 'TRANSFER_INAKTIF | BST/YYYY/MM/NNNN'
-- yang dihitung; teks bebas lain yang kebetulan memuat pola BST diabaikan.
INSERT INTO public.berita_acara_transfer (nomor_ba)
SELECT DISTINCT substring(keterangan FROM 'TRANSFER_INAKTIF \| (BST/[0-9]{4}/[0-9]{2}/[0-9]+) \|')
FROM public.serah_terima
WHERE keterangan ~ 'TRANSFER_INAKTIF \| BST/[0-9]{4}/[0-9]{2}/[0-9]+ \|'
ON CONFLICT (nomor_ba) DO NOTHING;

INSERT INTO public.penomoran_berita_acara (prefix, tahun, bulan, nomor_terakhir)
SELECT
  'BST',
  substring(keterangan FROM 'TRANSFER_INAKTIF \| BST/([0-9]{4})/[0-9]{2}/[0-9]+ \|')::INT,
  substring(keterangan FROM 'TRANSFER_INAKTIF \| BST/[0-9]{4}/([0-9]{2})/[0-9]+ \|')::INT,
  MAX(substring(keterangan FROM 'TRANSFER_INAKTIF \| BST/[0-9]{4}/[0-9]{2}/([0-9]+) \|')::INT)
FROM public.serah_terima
WHERE keterangan ~ 'TRANSFER_INAKTIF \| BST/[0-9]{4}/[0-9]{2}/[0-9]+ \|'
GROUP BY 1, 2, 3
ON CONFLICT (prefix, tahun, bulan) DO UPDATE
  SET nomor_terakhir = GREATEST(
        public.penomoran_berita_acara.nomor_terakhir,
        EXCLUDED.nomor_terakhir
      ),
      updated_at = NOW();

-- RPC atomik: naikkan penghitung periode (tahun/bulan WIB dari pemanggil)
-- dan daftarkan nomornya dalam satu transaksi. Dua panggilan bersamaan
-- diserialkan oleh row lock upsert, jadi nomor tidak akan dobel.
CREATE OR REPLACE FUNCTION public.terbitkan_nomor_ba_transfer(
  p_tahun INT,
  p_bulan INT,
  p_dibuat_oleh UUID DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seq INT;
  v_nomor TEXT;
BEGIN
  IF p_bulan < 1 OR p_bulan > 12 THEN
    RAISE EXCEPTION 'Bulan tidak valid: %', p_bulan;
  END IF;

  INSERT INTO public.penomoran_berita_acara (prefix, tahun, bulan, nomor_terakhir)
  VALUES ('BST', p_tahun, p_bulan, 1)
  ON CONFLICT (prefix, tahun, bulan) DO UPDATE
    SET nomor_terakhir = public.penomoran_berita_acara.nomor_terakhir + 1,
        updated_at = NOW()
  RETURNING nomor_terakhir INTO v_seq;

  v_nomor := 'BST/' || p_tahun::TEXT || '/' || LPAD(p_bulan::TEXT, 2, '0')
             || '/' || LPAD(v_seq::TEXT, 4, '0');

  -- Primary key nomor_ba adalah pengaman terakhir terhadap nomor dobel;
  -- bila bentrok, seluruh transaksi (termasuk kenaikan penghitung) batal.
  INSERT INTO public.berita_acara_transfer (nomor_ba, dibuat_oleh)
  VALUES (v_nomor, p_dibuat_oleh);

  RETURN v_nomor;
END;
$$;

REVOKE ALL ON FUNCTION public.terbitkan_nomor_ba_transfer(INT, INT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.terbitkan_nomor_ba_transfer(INT, INT, UUID)
  TO authenticated, service_role;

COMMENT ON FUNCTION public.terbitkan_nomor_ba_transfer(INT, INT, UUID) IS
  'Menerbitkan nomor Berita Acara transfer BST/YYYY/MM/0001 berikutnya secara atomik. Tahun/bulan menurut WIB (Asia/Jakarta) dari pemanggil.';
