-- Migrasi M17: Rekaman 1 poin 2 — alokasi boks atomik anti-race,
-- reservasi draft berkedaluwarsa, dan nomor boks unik per rak.
--
-- URUTAN DEPLOY: jalankan kode aplikasi versi baru DULU, baru migrasi ini.
-- Kode baru tetap jalan sebelum migrasi (fallback perencanaan + CAS/retry
-- di server-boks.ts), dan otomatis memakai RPC atomik begitu migrasi ini
-- diterapkan. Migrasi ini idempotent: aman dijalankan ulang.
--
-- Isi:
-- 1. Kolom boks.jumlah_lembar_terisi dipastikan ada (sempat di-drop M11,
--    padahal kode alokasi memakainya) + disinkronkan dari dokumen_boks.
-- 2. Kolom dokumen_boks.jenis_alokasi ('reservasi' | 'fisik') dan
--    reservasi_kedaluwarsa_at. Reservasi = rencana boks dokumen Draft •
--    Menunggu Hardcopy dari tahap upload; kedaluwarsa 14 hari (konstanta
--    RESERVASI_DRAFT_HARI di src/lib/server-boks.ts) lalu dilepas cron
--    harian agar tidak memakan kapasitas selamanya. Dokumennya TIDAK
--    dihapus, hanya rencana boksnya yang lepas.
-- 3. Unique index boks(rak_id, nomor_boks). Duplikat lama TIDAK membuat
--    migrasi gagal: boks duplikat selain yang paling awal dinomori ulang
--    ke nomor bebas berikutnya di rak yang sama dan qr_path-nya
--    dikosongkan (payload QR memuat nomor lama; QR dibuat ulang saat
--    boks itu teralokasi lagi). Lihat NOTICE saat migrasi berjalan.
-- 4. RPC alokasi_boks_atomik: satu transaksi per rak (advisory lock),
--    menghitung sisa dari dokumen_boks (reservasi kedaluwarsa tidak
--    dihitung), menghormati pilihan boks user atau gagal dengan pesan
--    jelas, memecah dokumen > kapasitas ke beberapa boks berurutan,
--    membuat boks baru bernomor urut, dan menulis relasi dokumen_boks
--    dalam transaksi yang sama.

-- =========================================================================
-- 1. Kolom jumlah_lembar_terisi + sinkronisasi dari junction
-- =========================================================================
ALTER TABLE public.boks
  ADD COLUMN IF NOT EXISTS jumlah_lembar_terisi INT NOT NULL DEFAULT 0;

UPDATE public.boks b
SET jumlah_lembar_terisi = COALESCE((
      SELECT SUM(db.jumlah_lembar)
      FROM public.dokumen_boks db
      WHERE db.boks_id = b.id
    ), 0),
    -- Status memakai kapasitas default 500; aplikasi menyinkronkan ulang
    -- dengan kapasitas terkonfigurasi pada alokasi berikutnya.
    status = CASE
      WHEN COALESCE((
             SELECT SUM(db.jumlah_lembar)
             FROM public.dokumen_boks db
             WHERE db.boks_id = b.id
           ), 0) >= 500
        THEN 'Penuh'
      ELSE 'Aktif'
    END;

-- =========================================================================
-- 2. Jenis alokasi + kedaluwarsa reservasi draft
-- =========================================================================
ALTER TABLE public.dokumen_boks
  ADD COLUMN IF NOT EXISTS jenis_alokasi TEXT NOT NULL DEFAULT 'fisik'
    CHECK (jenis_alokasi IN ('reservasi', 'fisik')),
  ADD COLUMN IF NOT EXISTS reservasi_kedaluwarsa_at TIMESTAMPTZ;

-- Backfill: relasi milik dokumen yang masih Draft • Menunggu Hardcopy
-- adalah reservasi rencana dari upload. Beri masa tenggang minimal 7 hari
-- dari sekarang agar reservasi lama tidak langsung lepas saat migrasi.
UPDATE public.dokumen_boks db
SET jenis_alokasi = 'reservasi',
    reservasi_kedaluwarsa_at = GREATEST(
      COALESCE(db.created_at, NOW()) + INTERVAL '14 days',
      NOW() + INTERVAL '7 days'
    )
FROM public.dokumen d
WHERE d.id = db.dokumen_id
  AND d.status = 'menunggu_persetujuan'
  AND db.jenis_alokasi = 'fisik'
  AND db.reservasi_kedaluwarsa_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_dokumen_boks_reservasi_kedaluwarsa
  ON public.dokumen_boks (reservasi_kedaluwarsa_at)
  WHERE jenis_alokasi = 'reservasi';

COMMENT ON COLUMN public.dokumen_boks.jenis_alokasi IS
  'reservasi = rencana boks dokumen Draft Menunggu Hardcopy dari upload (kedaluwarsa 14 hari, dilepas cron); fisik = berkas benar-benar tersimpan di boks ini.';
COMMENT ON COLUMN public.dokumen_boks.reservasi_kedaluwarsa_at IS
  'Batas reservasi draft; lewat waktu ini reservasi tidak dihitung sebagai isi boks dan dilepas cron harian. NULL untuk alokasi fisik.';

-- =========================================================================
-- 3. Nomor boks unik per rak (duplikat lama dinomori ulang, bukan gagal)
-- =========================================================================
DO $$
DECLARE
  r RECORD;
  v_nomor_baru TEXT;
  v_dasar INT;
BEGIN
  FOR r IN
    SELECT b.id, b.rak_id, b.nomor_boks,
           ROW_NUMBER() OVER (
             PARTITION BY b.rak_id, b.nomor_boks
             ORDER BY b.created_at NULLS LAST, b.id
           ) AS urutan_duplikat
    FROM public.boks b
  LOOP
    IF r.urutan_duplikat > 1 THEN
      SELECT COALESCE(MAX(NULLIF(regexp_replace(nomor_boks, '\D', '', 'g'), '')::INT), 0)
        INTO v_dasar
        FROM public.boks
       WHERE rak_id = r.rak_id;
      v_nomor_baru := LPAD((v_dasar + 1)::TEXT, 2, '0');
      RAISE NOTICE 'M17: boks duplikat rak % nomor % (id %) dinomori ulang menjadi %',
        r.rak_id, r.nomor_boks, r.id, v_nomor_baru;
      UPDATE public.boks
         SET nomor_boks = v_nomor_baru, qr_path = NULL
       WHERE id = r.id;
    END IF;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_boks_rak_nomor
  ON public.boks (rak_id, nomor_boks);

-- =========================================================================
-- 4. RPC alokasi boks atomik
-- =========================================================================
CREATE OR REPLACE FUNCTION public.alokasi_boks_atomik(
  p_rak_id UUID,
  p_jumlah_lembar INT,
  p_kapasitas INT,
  p_dokumen_id UUID,
  p_pilihan_boks_id UUID DEFAULT NULL,
  p_buat_baru BOOLEAN DEFAULT FALSE,
  p_jenis_alokasi TEXT DEFAULT 'fisik',
  p_reservasi_hari INT DEFAULT 14
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lembar INT := GREATEST(1, COALESCE(p_jumlah_lembar, 1));
  v_kapasitas INT := GREATEST(1, COALESCE(p_kapasitas, 500));
  v_pilihan RECORD;
  v_sisa_pilihan INT;
  v_sisa_lembar INT;
  v_ambil INT;
  v_urutan INT := 0;
  v_boks RECORD;
  v_nomor_berikut INT;
  v_detail JSONB := '[]'::JSONB;
  v_kedaluwarsa TIMESTAMPTZ;
BEGIN
  IF p_dokumen_id IS NULL THEN
    RAISE EXCEPTION 'ALOKASI_BOKS: dokumen_id wajib diisi agar relasi dokumen_boks atomik.';
  END IF;
  IF p_jenis_alokasi NOT IN ('reservasi', 'fisik') THEN
    RAISE EXCEPTION 'ALOKASI_BOKS: jenis_alokasi tidak valid: %', p_jenis_alokasi;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.lokasi WHERE id = p_rak_id) THEN
    RAISE EXCEPTION 'ALOKASI_BOKS: rak tujuan tidak ditemukan.';
  END IF;

  -- Serialkan semua alokasi pada rak yang sama dalam transaksi ini.
  PERFORM pg_advisory_xact_lock(hashtextextended('alokasi_boks:' || p_rak_id::TEXT, 0));

  v_kedaluwarsa := CASE
    WHEN p_jenis_alokasi = 'reservasi'
      THEN NOW() + make_interval(days => GREATEST(1, COALESCE(p_reservasi_hari, 14)))
    ELSE NULL
  END;

  -- Relasi lama dokumen ini diganti seluruhnya oleh alokasi baru, jadi
  -- lembarnya tidak ikut menghitung isi boks (re-alokasi dokumen sama).
  DELETE FROM public.dokumen_boks WHERE dokumen_id = p_dokumen_id;

  -- Fungsi bantu inline lewat CTE di tiap query: isi boks = jumlah lembar
  -- dokumen_boks selain reservasi yang sudah kedaluwarsa.
  IF NOT p_buat_baru AND p_pilihan_boks_id IS NOT NULL THEN
    -- Pilihan eksplisit user: hormati atau gagal jelas, jangan diganti.
    SELECT b.id, b.nomor_boks, b.status,
           COALESCE(SUM(db.jumlah_lembar) FILTER (
             WHERE NOT (db.jenis_alokasi = 'reservasi'
                        AND db.reservasi_kedaluwarsa_at IS NOT NULL
                        AND db.reservasi_kedaluwarsa_at < NOW())
           ), 0) AS terisi
      INTO v_pilihan
      FROM public.boks b
      LEFT JOIN public.dokumen_boks db ON db.boks_id = b.id
     WHERE b.id = p_pilihan_boks_id AND b.rak_id = p_rak_id
     GROUP BY b.id, b.nomor_boks, b.status;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'BOKS_PILIHAN_TIDAK_DITEMUKAN: Boks yang dipilih tidak ditemukan di rak tujuan. Muat ulang rekomendasi boks lalu pilih ulang.';
    END IF;

    v_sisa_pilihan := GREATEST(0, v_kapasitas - v_pilihan.terisi);
    IF v_pilihan.status = 'Penuh' OR v_sisa_pilihan <= 0 THEN
      RAISE EXCEPTION 'BOKS_PILIHAN_PENUH: Boks % yang dipilih sudah penuh (sisa 0 dari % lembar). Pilih boks lain atau buat boks baru.',
        v_pilihan.nomor_boks, v_kapasitas;
    END IF;
    IF v_lembar <= v_kapasitas AND v_sisa_pilihan < v_lembar THEN
      RAISE EXCEPTION 'BOKS_PILIHAN_TIDAK_MUAT: Boks % yang dipilih hanya tersisa % lembar, tidak cukup untuk dokumen % lembar. Pilih boks lain atau buat boks baru.',
        v_pilihan.nomor_boks, v_sisa_pilihan, v_lembar;
    END IF;

    v_ambil := LEAST(v_sisa_pilihan, v_lembar);
    v_urutan := 1;
    INSERT INTO public.dokumen_boks (dokumen_id, boks_id, jumlah_lembar, urutan, jenis_alokasi, reservasi_kedaluwarsa_at)
    VALUES (p_dokumen_id, v_pilihan.id, v_ambil, v_urutan, p_jenis_alokasi, v_kedaluwarsa);
    UPDATE public.boks
       SET jumlah_lembar_terisi = v_pilihan.terisi + v_ambil,
           status = CASE WHEN v_pilihan.terisi + v_ambil >= v_kapasitas THEN 'Penuh' ELSE 'Aktif' END
     WHERE id = v_pilihan.id
     RETURNING id, nomor_boks, rak_id, qr_path, status, jumlah_lembar_terisi INTO v_boks;
    v_detail := v_detail || jsonb_build_object(
      'boks_id', v_boks.id, 'nomor_boks', v_boks.nomor_boks, 'rak_id', v_boks.rak_id,
      'qr_path', v_boks.qr_path, 'status', v_boks.status,
      'jumlah_lembar_terisi', v_boks.jumlah_lembar_terisi,
      'jumlah_lembar', v_ambil, 'urutan', v_urutan
    );
    v_sisa_lembar := v_lembar - v_ambil;
  ELSIF NOT p_buat_baru AND v_lembar <= v_kapasitas THEN
    -- Otomatis muat satu boks: boks lama pertama yang sisanya cukup.
    SELECT b.id, b.nomor_boks, b.status,
           COALESCE(SUM(db.jumlah_lembar) FILTER (
             WHERE NOT (db.jenis_alokasi = 'reservasi'
                        AND db.reservasi_kedaluwarsa_at IS NOT NULL
                        AND db.reservasi_kedaluwarsa_at < NOW())
           ), 0) AS terisi
      INTO v_pilihan
      FROM public.boks b
      LEFT JOIN public.dokumen_boks db ON db.boks_id = b.id
     WHERE b.rak_id = p_rak_id AND b.status <> 'Penuh'
     GROUP BY b.id, b.nomor_boks, b.status
    HAVING v_kapasitas - COALESCE(SUM(db.jumlah_lembar) FILTER (
             WHERE NOT (db.jenis_alokasi = 'reservasi'
                        AND db.reservasi_kedaluwarsa_at IS NOT NULL
                        AND db.reservasi_kedaluwarsa_at < NOW())
           ), 0) >= v_lembar
     ORDER BY b.nomor_boks
     LIMIT 1;

    IF FOUND THEN
      v_urutan := 1;
      INSERT INTO public.dokumen_boks (dokumen_id, boks_id, jumlah_lembar, urutan, jenis_alokasi, reservasi_kedaluwarsa_at)
      VALUES (p_dokumen_id, v_pilihan.id, v_lembar, v_urutan, p_jenis_alokasi, v_kedaluwarsa);
      UPDATE public.boks
         SET jumlah_lembar_terisi = v_pilihan.terisi + v_lembar,
             status = CASE WHEN v_pilihan.terisi + v_lembar >= v_kapasitas THEN 'Penuh' ELSE 'Aktif' END
       WHERE id = v_pilihan.id
       RETURNING id, nomor_boks, rak_id, qr_path, status, jumlah_lembar_terisi INTO v_boks;
      v_detail := v_detail || jsonb_build_object(
        'boks_id', v_boks.id, 'nomor_boks', v_boks.nomor_boks, 'rak_id', v_boks.rak_id,
        'qr_path', v_boks.qr_path, 'status', v_boks.status,
        'jumlah_lembar_terisi', v_boks.jumlah_lembar_terisi,
        'jumlah_lembar', v_lembar, 'urutan', v_urutan
      );
      v_sisa_lembar := 0;
    ELSE
      v_sisa_lembar := v_lembar;
    END IF;
  ELSE
    -- Boks baru eksplisit, atau dokumen > kapasitas: pecah ke boks baru
    -- berurutan sebesar kapasitas.
    v_sisa_lembar := v_lembar;
  END IF;

  -- Sisa lembar (termasuk seluruh dokumen pada mode boks baru / pecah)
  -- masuk boks baru bernomor urut berikutnya di rak ini.
  WHILE v_sisa_lembar > 0 LOOP
    v_ambil := LEAST(v_kapasitas, v_sisa_lembar);
    SELECT COALESCE(MAX(NULLIF(regexp_replace(nomor_boks, '\D', '', 'g'), '')::INT), 0) + 1
      INTO v_nomor_berikut
      FROM public.boks
     WHERE rak_id = p_rak_id;
    v_urutan := v_urutan + 1;
    INSERT INTO public.boks (nomor_boks, rak_id, jumlah_lembar_terisi, status)
    VALUES (
      LPAD(v_nomor_berikut::TEXT, 2, '0'),
      p_rak_id,
      v_ambil,
      CASE WHEN v_ambil >= v_kapasitas THEN 'Penuh' ELSE 'Aktif' END
    )
    RETURNING id, nomor_boks, rak_id, qr_path, status, jumlah_lembar_terisi INTO v_boks;
    INSERT INTO public.dokumen_boks (dokumen_id, boks_id, jumlah_lembar, urutan, jenis_alokasi, reservasi_kedaluwarsa_at)
    VALUES (p_dokumen_id, v_boks.id, v_ambil, v_urutan, p_jenis_alokasi, v_kedaluwarsa);
    v_detail := v_detail || jsonb_build_object(
      'boks_id', v_boks.id, 'nomor_boks', v_boks.nomor_boks, 'rak_id', v_boks.rak_id,
      'qr_path', v_boks.qr_path, 'status', v_boks.status,
      'jumlah_lembar_terisi', v_boks.jumlah_lembar_terisi,
      'jumlah_lembar', v_ambil, 'urutan', v_urutan
    );
    v_sisa_lembar := v_sisa_lembar - v_ambil;
  END LOOP;

  RETURN v_detail;
END;
$$;

REVOKE ALL ON FUNCTION public.alokasi_boks_atomik(UUID, INT, INT, UUID, UUID, BOOLEAN, TEXT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.alokasi_boks_atomik(UUID, INT, INT, UUID, UUID, BOOLEAN, TEXT, INT)
  TO authenticated, service_role;

COMMENT ON FUNCTION public.alokasi_boks_atomik(UUID, INT, INT, UUID, UUID, BOOLEAN, TEXT, INT) IS
  'Alokasi boks atomik per rak (advisory lock): pilihan user dihormati atau gagal jelas, dokumen > kapasitas dipecah berurutan, relasi dokumen_boks ditulis dalam transaksi yang sama. Reservasi draft kedaluwarsa tidak dihitung sebagai isi.';
