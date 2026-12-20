import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import QRCode from 'qrcode'
import {
  validateKodeArsipSIG,
  generateNextDocVoucher,
  catatLogAktivitas,
  kirimNotifikasiKePeran,
} from '@/lib/server-dokumen'
import { alokasiBoks, validasiPilihanBoks, BoksPilihanError, RESERVASI_DRAFT_HARI } from '@/lib/server-boks'
import {
  BUCKET_UNGGAH,
  MAKS_BERKAS_UTAMA,
  MAKS_TOTAL_LAMPIRAN,
  POLA_LAMPIRAN,
  bersihkanNama,
  hapusSementara,
  pathSementaraSah,
  ukuranBerkas,
} from '@/lib/unggah-langsung'
import { isKolomJenisBelumAda, normalisasiJenisDokumen } from '@/lib/jenis-dokumen'
import { deteksiTteDariBytes, type HasilDeteksiTtePdf } from '@/lib/deteksi-tte-pdf'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    // 1. Sesi pengguna terautentikasi
    const supabase = await createClient()
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Akses Ditolak: Anda harus login terlebih dahulu.' },
        { status: 401 }
      )
    }

    // 2. Ambil profil pengguna & periksa role
    const { data: profile, error: profError } = await supabase
      .from('profiles')
      .select('id, nama, nama_lengkap, role, unit_id, unit:unit_organisasi(id, nama, kode_perusahaan)')
      .eq('id', user.id)
      .single()

    if (profError || !profile) {
      return NextResponse.json(
        { error: 'Profil pengguna tidak ditemukan.' },
        { status: 403 }
      )
    }

    // ATURAN KERAS BLUEPRINT BAB 5 & RENCANA MIGRASI M3:
    // HANYA PIC Arsip Aktif (role: 'pic_aktif') yang berhak mengentri dokumen baru.
    // Staff, Superadmin, Atasan, dan Inaktif DILARANG mengentri dokumen (403).
    if (profile.role !== 'pic_aktif') {
      return NextResponse.json(
        {
          error: `Akses Ditolak: Hanya PIC Arsip Aktif yang berhak mengentri dokumen baru. Akun Anda memiliki peran '${profile.role}'.`,
        },
        { status: 403 }
      )
    }

    // Ambil data unit organisasi default PIC
    let unitData = profile.unit as unknown as { id: string; nama: string; kode_perusahaan: string } | null
    if (!unitData && profile.unit_id) {
      const { data: u } = await supabase
        .from('unit_organisasi')
        .select('id, nama, kode_perusahaan')
        .eq('id', profile.unit_id)
        .single()
      unitData = u
    }

    // 3. Baca Form Data
    const formData = await request.formData()
    const requestedUnitId = (formData.get('unit_id') as string || '').trim()
    if (requestedUnitId) {
      const { data: chosenUnit } = await supabase
        .from('unit_organisasi')
        .select('id, nama, kode_perusahaan')
        .eq('id', requestedUnitId)
        .single()
      if (chosenUnit) {
        unitData = chosenUnit
      }
    }

    const unitId = unitData?.id || profile.unit_id || null
    const kodePerusahaan = unitData?.kode_perusahaan || '2000'
    const utamaPath = formData.get('utama_path')
    const judul = (formData.get('judul') as string || '').trim()
    const kategoriId = (formData.get('kategori_id') as string || '').trim()
    const tanggalDokumenRaw = (formData.get('tanggal_dokumen') as string || '').trim()
    const jumlahHalamanRaw = (formData.get('jumlah_halaman') as string || '').trim()
    const tahunDokumenInput = (formData.get('tahun_dokumen') as string || '').trim()
    const docVoucherInput = (formData.get('doc_voucher') as string || '').trim()
    const nomorPplInput = (formData.get('nomor_ppl') as string || '').trim()
    const isNonPayment = formData.get('is_non_payment') === 'true'
    const nomorDokumenNonPayment = (formData.get('nomor_dokumen_non_payment') as string || '').trim()
    const penandatangan = (formData.get('penandatangan') as string || '').trim()
    const deskripsi = (formData.get('deskripsi') as string || '').trim()
    const rakIdInput = (formData.get('rak_id') as string || '').trim()
    const boksIdInput = (formData.get('boks_id') as string || '').trim()
    const modeBoksInput = (formData.get('mode_boks') as string || '').trim().toLowerCase()
    const lokasiFisikRaw = (formData.get('lokasi_saat_ini') as string || '').trim()
    const jenisDokumen = normalisasiJenisDokumen(formData.get('jenis_dokumen'))
    // Default aman (Rekaman 1 poin 1): jenis kosong/tidak valid = hardcopy
    // (Draft • Menunggu Hardcopy), bukan digital. Klaim digital wajib lolos
    // deteksi TTE di server di bawah; flag dari klien tidak dipercaya.
    const isHardcopy = jenisDokumen === 'hardcopy'
    const isDigital = jenisDokumen === 'digital'

    const lampiranPaths = formData.getAll('lampiran_path')

    // 4. Validasi Input Wajib
    if (!judul) {
      return NextResponse.json({ error: 'Judul dokumen wajib diisi.' }, { status: 400 })
    }
    if (!kategoriId) {
      return NextResponse.json({ error: 'Kategori dokumen master wajib dipilih.' }, { status: 400 })
    }
    if (!pathSementaraSah(user.id, utamaPath)) {
      return NextResponse.json({ error: 'Berkas utama dokumen wajib diunggah.' }, { status: 400 })
    }
    if (!utamaPath.toLowerCase().endsWith('.pdf')) {
      return NextResponse.json({ error: 'Berkas utama dokumen harus berformat PDF.' }, { status: 400 })
    }
    if (lampiranPaths.length > 30 || !lampiranPaths.every((p) => pathSementaraSah(user.id, p))) {
      return NextResponse.json({ error: 'Lampiran tidak valid.' }, { status: 400 })
    }
    const lampiranList = lampiranPaths as string[]
    const semuaSementara = [utamaPath, ...lampiranList]

    const adminClient = createAdminClient()

    // Lokasi & Rak fisik:
    // - Dokumen Digital: tidak memiliki berkas fisik, lokasi otomatis "Arsip Digital (Tanpa Fisik)".
    // - Hardcopy: masuk sebagai Draft • Menunggu Hardcopy; lokasi & alokasi Box ditentukan saat
    //   penyimpanan fisik di menu Penyimpanan Dokumen (rak_id opsional saat entri awal).
    let lokasiFisikFinal = isDigital ? 'Arsip Digital (Tanpa Fisik)' : 'Menunggu Penyimpanan Fisik'

    if (rakIdInput && !isDigital) {
      const { data: rakLokasi, error: rakErr } = await adminClient
        .from('lokasi')
        .select('id, nama, tingkat, parent_id')
        .eq('id', rakIdInput)
        .eq('tingkat', 'Rak')
        .maybeSingle()

      if (rakErr || !rakLokasi) {
        return NextResponse.json(
          { error: 'Lokasi fisik tidak valid: Rak tidak ditemukan dalam Master Lokasi.' },
          { status: 400 }
        )
      }

      let namaRakHierarki = rakLokasi.nama
      if (rakLokasi.parent_id) {
        const { data: ruanganLokasi } = await adminClient
          .from('lokasi')
          .select('id, nama, parent_id')
          .eq('id', rakLokasi.parent_id)
          .maybeSingle()

        if (ruanganLokasi) {
          if (ruanganLokasi.parent_id) {
            const { data: gedungLokasi } = await adminClient
              .from('lokasi')
              .select('id, nama')
              .eq('id', ruanganLokasi.parent_id)
              .maybeSingle()

            namaRakHierarki = gedungLokasi
              ? `${gedungLokasi.nama} > ${ruanganLokasi.nama} > ${rakLokasi.nama}`
              : `${ruanganLokasi.nama} > ${rakLokasi.nama}`
          } else {
            namaRakHierarki = `${ruanganLokasi.nama} > ${rakLokasi.nama}`
          }
        }
      }
      lokasiFisikFinal = lokasiFisikRaw || namaRakHierarki
    }

    // Validasi Tanggal Dokumen
    const tanggalDokumen = tanggalDokumenRaw || new Date().toISOString().slice(0, 10)
    // Tahun dari formulir (hasil baca berkas / input manual), cadangan: tahun tanggal dokumen
    const tahunDokumen = /^(19|20)\d{2}$/.test(tahunDokumenInput) ? tahunDokumenInput : tanggalDokumen.slice(0, 4)

    // Validasi Jumlah Halaman (Wajib R.03 - untuk kapasitas boks)
    const jumlahHalaman = parseInt(jumlahHalamanRaw, 10)
    if (isNaN(jumlahHalaman) || jumlahHalaman <= 0) {
      return NextResponse.json(
        { error: 'Jumlah halaman (lembar fisik) wajib diisi dengan bilangan bulat positif minimal 1.' },
        { status: 400 }
      )
    }

    // 5. Susun Kode Arsip Otomatis (R.03 M3)
    let kodeArsipFinal = ''
    let docVoucherFinal = ''
    let nomorPplFinal: string | null = null

    if (isNonPayment) {
      // Blueprint 3.2 poin 5: Untuk kontrak/sertifikat tanpa payment
      if (!nomorDokumenNonPayment) {
        return NextResponse.json(
          { error: 'Nomor dokumen kontrak/sertifikat wajib diisi untuk dokumen non-payment.' },
          { status: 400 }
        )
      }
      kodeArsipFinal = nomorDokumenNonPayment
      docVoucherFinal = nomorDokumenNonPayment
    } else {
      // Standar SIG: TAHUN_KODEPERUSAHAAN_NOPAYMENT_DOCVOUCHER
      if (!nomorPplInput) {
        return NextResponse.json(
          { error: 'Nomor payment / PPL wajib diisi (bisa diketik, discan barcode/QR, atau voice typing).' },
          { status: 400 }
        )
      }

      // Bersihkan karakter selain alfanumerik
      nomorPplFinal = nomorPplInput.replace(/[^a-zA-Z0-9]/g, '')
      if (nomorPplFinal.length < 5) {
        return NextResponse.json(
          { error: 'Nomor payment / PPL minimal 5 karakter (standar SIG: 10 digit).' },
          { status: 400 }
        )
      }

      // Doc voucher dari formulir (hasil baca berkas / input manual); bila kosong diterbitkan sistem
      if (docVoucherInput && !/^\d{10}$/.test(docVoucherInput)) {
        return NextResponse.json({ error: 'Nomor doc voucher harus 10 digit angka.' }, { status: 400 })
      }
      docVoucherFinal = docVoucherInput || (await generateNextDocVoucher())

      // Susun kode arsip otomatis
      kodeArsipFinal = `${tahunDokumen}_${kodePerusahaan}_${nomorPplFinal}_${docVoucherFinal}`
    }

    // Validasi pola kode arsip SIG
    const kodeValidation = validateKodeArsipSIG(kodeArsipFinal)
    if (!kodeValidation.isValid) {
      return NextResponse.json({ error: kodeValidation.message }, { status: 400 })
    }

    if (lampiranList.some((l) => !POLA_LAMPIRAN.test(l))) {
      return NextResponse.json({ error: 'Lampiran harus berformat PDF, JPG, JPEG, atau PNG.' }, { status: 400 })
    }

    // Ukuran dibaca dari Storage (bukan klaim klien): utama maks 30 MB, total lampiran maks 25 MB
    const ukuranUtama = await ukuranBerkas(adminClient, utamaPath)
    if (ukuranUtama === null) {
      return NextResponse.json({ error: 'Berkas utama belum selesai diunggah. Coba unggah ulang.' }, { status: 400 })
    }
    if (ukuranUtama > MAKS_BERKAS_UTAMA) {
      await hapusSementara(adminClient, semuaSementara)
      return NextResponse.json({ error: 'Ukuran berkas utama melebihi batas maksimal 30 MB.' }, { status: 400 })
    }
    const lampiranInfo: { path: string; nama: string; ukuran: number }[] = []
    let totalLampiranSize = 0
    for (const lp of lampiranList) {
      const ukuran = await ukuranBerkas(adminClient, lp)
      if (ukuran === null) {
        return NextResponse.json({ error: 'Lampiran belum selesai diunggah. Coba unggah ulang.' }, { status: 400 })
      }
      totalLampiranSize += ukuran
      // nama asli = nama berkas tanpa awalan indeks "N_"
      lampiranInfo.push({ path: lp, nama: lp.split('/').pop()!.replace(/^\d+_/, ''), ukuran })
    }
    if (totalLampiranSize > MAKS_TOTAL_LAMPIRAN) {
      await hapusSementara(adminClient, semuaSementara)
      return NextResponse.json(
        { error: 'Total ukuran lampiran melebihi batas 25 MB sesuai ketentuan sistem.' },
        { status: 400 }
      )
    }

    // 5.5 Gerbang TTE server untuk klaim Dokumen Digital (Rekaman 1 poin 1):
    // berkas utama dibaca dari Storage dan dideteksi dari bytes-nya sendiri,
    // bukan dari flag/hasil deteksi klien. Tanpa TTE terdeteksi, klaim
    // Digital ditolak (softcopy/scan harus masuk sebagai Hardcopy).
    // Batas detektor: struktur tanda tangan/sertifikat PDF, bukan verifikasi
    // kriptografis penuh (rantai kepercayaan & status revokasi aktual).
    let hasilTte: HasilDeteksiTtePdf | null = null
    if (isDigital) {
      const { data: berkasUtama, error: dlErr } = await adminClient.storage
        .from(BUCKET_UNGGAH)
        .download(utamaPath)
      if (dlErr || !berkasUtama) {
        return NextResponse.json(
          { error: 'Berkas utama tidak dapat dibaca untuk pemeriksaan TTE. Coba unggah ulang.' },
          { status: 400 }
        )
      }
      hasilTte = deteksiTteDariBytes(new Uint8Array(await berkasUtama.arrayBuffer()))
      if (!hasilTte.terdeteksiTte) {
        await hapusSementara(adminClient, semuaSementara)
        return NextResponse.json(
          {
            error:
              'Dokumen Digital ditolak: tidak terdeteksi Tanda Tangan Elektronik (TTE) pada berkas PDF ini. ' +
              'Softcopy/scan tanpa TTE harus didaftarkan sebagai Hardcopy (Draft • Menunggu Hardcopy).',
          },
          { status: 400 }
        )
      }
    }

    // 6. Cek keunikan kode_arsip
    const { data: existingDoc } = await adminClient
      .from('dokumen')
      .select('id')
      .eq('kode_arsip', kodeArsipFinal)
      .maybeSingle()

    if (existingDoc) {
      return NextResponse.json(
        {
          error: `Kode arsip ${kodeArsipFinal} sudah terdaftar dalam sistem. Kode arsip unik dan tidak boleh dipakai ulang.`,
        },
        { status: 409 }
      )
    }

    // 7. Pindahkan Berkas Utama dari folder sementara ke lokasi tetap (bucket arsip-aktif)
    const cleanFileName = bersihkanNama(utamaPath.split('/').pop()!.replace(/^\d+_/, ''))
    const filePath = `${user.id}/${Date.now()}_${cleanFileName}`

    const { error: uploadError } = await adminClient.storage
      .from(BUCKET_UNGGAH)
      .move(utamaPath, filePath)

    if (uploadError) {
      console.error('Error memindahkan file utama:', uploadError)
      return NextResponse.json(
        { error: `Gagal menyimpan berkas ke penyimpanan: ${uploadError.message}` },
        { status: 500 }
      )
    }

    // 8. Terbitkan Gambar QR Code Label dan simpan ke bucket barcode
    let barcodeStoragePath: string | null = null
    try {
      const qrBuffer = await QRCode.toBuffer(kodeArsipFinal, {
        width: 300,
        margin: 1,
        color: { dark: '#1A1D21', light: '#FFFFFF' },
      })
      const qrFileName = `qr/${kodeArsipFinal}.png`
      const { error: qrUploadError } = await adminClient.storage
        .from('barcode')
        .upload(qrFileName, qrBuffer, {
          contentType: 'image/png',
          upsert: true,
        })
      if (!qrUploadError) {
        barcodeStoragePath = qrFileName
      }
    } catch (qrErr) {
      console.warn('Peringatan: Gagal membuat/mengunggah gambar QR ke bucket barcode:', qrErr)
    }

    // 8.5 Validasi pilihan boks eksplisit PIC sebelum dokumen dibuat:
    // boks pilihan yang penuh/tidak muat/tidak ada ditolak jelas di sini,
    // tidak pernah diam-diam diganti rekomendasi lain (Rekaman 1 poin 2).
    // Reservasi boksnya sendiri dialokasikan atomik SETELAH dokumen
    // tersimpan (langkah 9.1) agar relasi dokumen_boks satu transaksi.
    if (isHardcopy && rakIdInput && modeBoksInput === 'boks_lama' && boksIdInput) {
      try {
        await validasiPilihanBoks({
          rakId: rakIdInput,
          pilihanBoksId: boksIdInput,
          jumlahLembar: jumlahHalaman,
        })
      } catch (boksErr) {
        if (boksErr instanceof BoksPilihanError) {
          await adminClient.storage.from('arsip-aktif').remove([filePath])
          if (barcodeStoragePath) {
            await adminClient.storage.from('barcode').remove([barcodeStoragePath])
          }
          return NextResponse.json({ error: boksErr.message }, { status: 409 })
        }
        throw boksErr
      }
    }
    let allocatedBoks: Awaited<ReturnType<typeof alokasiBoks>> | null = null
    let peringatanBoks: string | null = null

    // 9. Simpan Dokumen via Authenticated Client (memvalidasi policy RLS dokumen_insert)
    const now = new Date()
    const expDate = new Date(now)
    expDate.setFullYear(expDate.getFullYear() + 3)
    const nowISO = now.toISOString()
    const expDateISO = expDate.toISOString().slice(0, 10)

    const payloadDokumen: Record<string, unknown> = {
      kode_arsip: kodeArsipFinal,
      judul,
      nomor_dokumen: docVoucherFinal || null,
      nomor_ppl: nomorPplFinal || null,
      penandatangan: penandatangan || null,
      kategori_id: kategoriId,
      unit_id: unitId,
      boks_id: null, // diisi setelah reservasi boks atomik (langkah 9.1)
      jumlah_halaman: jumlahHalaman,
      status: isHardcopy ? 'menunggu_persetujuan' : 'aktif',
      disetujui_oleh: null,
      tanggal_disetujui: isHardcopy ? null : nowISO,
      tanggal_kadaluarsa: isHardcopy ? null : expDateISO,
      bucket: 'arsip-aktif',
      file_path: filePath,
      file_tipe: 'application/pdf',
      ukuran_file: ukuranUtama,
      barcode_path: barcodeStoragePath,
      pemilik_id: user.id,
      pemegang_saat_ini: user.id,
      lokasi_saat_ini: lokasiFisikFinal,
      tanggal_dokumen: tanggalDokumen,
      deskripsi: deskripsi || null,
      // Kolom migrasi M16; dibuang dan dicoba ulang bila belum diterapkan.
      jenis_dokumen: jenisDokumen,
      tte_terdeteksi: hasilTte?.terdeteksiTte ?? false,
      tte_ringkasan: hasilTte?.ringkasan ?? null,
    }

    let insertResult = await supabase
      .from('dokumen')
      .insert(payloadDokumen)
      .select('id, kode_arsip, judul, status, unit_id, boks_id, jumlah_halaman, lokasi_saat_ini')
      .single()

    if (insertResult.error && isKolomJenisBelumAda(insertResult.error)) {
      // Migrasi M16 belum diterapkan: simpan tanpa kolom jenis/TTE.
      // Jenis tetap ditegakkan lewat status + gerbang TTE di atas, dan
      // backfill M16 akan mengklasifikasikan baris ini dari polanya.
      const payloadLama = { ...payloadDokumen }
      delete payloadLama.jenis_dokumen
      delete payloadLama.tte_terdeteksi
      delete payloadLama.tte_ringkasan
      insertResult = await supabase
        .from('dokumen')
        .insert(payloadLama)
        .select('id, kode_arsip, judul, status, unit_id, boks_id, jumlah_halaman, lokasi_saat_ini')
        .single()
    }

    const { data: newDoc, error: insertDocError } = insertResult

    if (insertDocError || !newDoc) {
      console.error('Error insert dokumen via authenticated client (RLS):', insertDocError)
      // Rollback file jika insert ditolak oleh RLS / database
      await adminClient.storage.from('arsip-aktif').remove([filePath])
      if (barcodeStoragePath) {
        await adminClient.storage.from('barcode').remove([barcodeStoragePath])
      }
      return NextResponse.json(
        { error: `Penyimpanan dokumen ditolak oleh kebijakan keamanan (RLS): ${insertDocError?.message}` },
        { status: 403 }
      )
    }

    // 9.1 Reservasi boks draft (hardcopy + rak dipilih): dialokasikan
    // atomik sekarang dokumennya sudah ada, berjenis 'reservasi' dan
    // kedaluwarsa RESERVASI_DRAFT_HARI hari bila fisik tidak kunjung
    // disimpan. Kegagalan TIDAK ditelan: dokumen tetap Draft, tetapi
    // peringatannya dikembalikan ke user agar memilih rak/boks ulang
    // saat konfirmasi simpan fisik.
    if (isHardcopy && rakIdInput) {
      try {
        allocatedBoks = await alokasiBoks(jumlahHalaman, rakIdInput, {
          pilihanBoksId: modeBoksInput === 'boks_lama' && boksIdInput ? boksIdInput : null,
          buatBoksBaru: modeBoksInput === 'boks_baru',
          dokumenId: newDoc.id,
          jenisAlokasi: 'reservasi',
        })
        const { error: updateBoksErr } = await adminClient
          .from('dokumen')
          .update({ boks_id: allocatedBoks.id })
          .eq('id', newDoc.id)
        if (updateBoksErr) {
          peringatanBoks = `Reservasi boks tersimpan, tetapi rencana boks dokumen gagal diperbarui: ${updateBoksErr.message}`
        }
      } catch (boksErr) {
        const msg = boksErr instanceof Error ? boksErr.message : 'Alokasi boks gagal.'
        console.error('Gagal reservasi boks saat upload:', boksErr)
        peringatanBoks = `Dokumen tersimpan sebagai Draft, tetapi reservasi boks gagal: ${msg} Pilih rak/boks lagi saat konfirmasi penyimpanan fisik di menu Penyimpanan Dokumen.`
      }
    }

    // 10. Lampiran diproses paralel agar upload lebih cepat
    const postInsertTasks: Promise<unknown>[] = []

    for (const lamp of lampiranInfo) {
      postInsertTasks.push(
        (async () => {
          try {
            const lampPath = `${user.id}/lampiran/${Date.now()}_${bersihkanNama(lamp.nama)}`
            const lampMime = /\.png$/i.test(lamp.nama)
              ? 'image/png'
              : /\.jpe?g$/i.test(lamp.nama)
                ? 'image/jpeg'
                : 'application/pdf'

            const { error: lampMoveError } = await adminClient.storage
              .from(BUCKET_UNGGAH)
              .move(lamp.path, lampPath)

            if (!lampMoveError) {
              await adminClient.from('lampiran').insert({
                dokumen_id: newDoc.id,
                nama_file: lamp.nama,
                file_path: lampPath,
                file_size: lamp.ukuran,
                mime_type: lampMime,
                diunggah_oleh: user.id,
              })
            }
          } catch (lampErr) {
            console.error('Gagal memproses lampiran:', lampErr)
          }
        })()
      )
    }

    await Promise.all(postInsertTasks)

    // 11 & 12. Catat log aktivitas dan kirim notifikasi secara non-blocking agar tidak menunda respons upload
    const pengunggahNama = profile.nama_lengkap || profile.nama || user.email || 'PIC Arsip Aktif'
    const daftarNomorBoks = allocatedBoks?.detailAlokasi?.length
      ? allocatedBoks.detailAlokasi.map((d) => `BOX-${d.boks.nomor_boks}`).join(', ')
      : allocatedBoks
        ? `BOX-${allocatedBoks.nomor_boks}`
        : ''
    const infoTargetBoks = allocatedBoks
      ? ` Rencana lokasi: ${lokasiFisikFinal} (${daftarNomorBoks}, reservasi ${RESERVASI_DRAFT_HARI} hari).`
      : ''
    Promise.all([
      catatLogAktivitas({
        dokumen_id: newDoc.id,
        user_id: user.id,
        aksi: 'entri',
        keterangan: isHardcopy
          ? `Entri dokumen hardcopy (${newDoc.kode_arsip} — ${newDoc.judul}) oleh ${pengunggahNama}. Status: Draft • Menunggu Hardcopy.${infoTargetBoks}`
          : `Entri Dokumen Digital (${newDoc.kode_arsip} — ${newDoc.judul}) oleh ${pengunggahNama}. Status: Aktif • Dokumen Digital.`,
      }),
      kirimNotifikasiKePeran({
        roles: ['atasan_aktif'],
        judul: isHardcopy ? 'Dokumen Baru Menunggu Penyimpanan Hardcopy' : 'Dokumen Digital Baru Aktif',
        isi: isHardcopy
          ? `${pengunggahNama} mengunggah dokumen "${newDoc.judul}" (${newDoc.kode_arsip}) dengan status Draft • Menunggu Hardcopy.${infoTargetBoks}`
          : `Dokumen Digital "${newDoc.judul}" (${newDoc.kode_arsip}) telah didaftarkan oleh ${pengunggahNama} dengan status Aktif • Dokumen Digital.`,
        dokumenId: newDoc.id,
      }),
    ]).catch((bgErr) => {
      console.error('Gagal menjalankan tugas pasca-upload (log/notifikasi):', bgErr)
    })

    return NextResponse.json({
      success: true,
      message: isHardcopy
        ? allocatedBoks
          ? `Dokumen ${newDoc.kode_arsip} masuk ke Daftar Dokumen dengan status Draft • Menunggu Hardcopy (Rencana: ${lokasiFisikFinal} • ${daftarNomorBoks}). Silakan konfirmasi penyimpanan fisiknya saat berkas dimasukkan ke boks.`
          : `Dokumen ${newDoc.kode_arsip} masuk ke Daftar Dokumen dengan status Draft • Menunggu Hardcopy. Silakan simpan berkas fisiknya ke Rak/Box melalui menu Penyimpanan Dokumen.`
        : `Dokumen Digital ${newDoc.kode_arsip} berhasil didaftarkan dengan status Aktif • Dokumen Digital.`,
      dokumen: newDoc,
      boks: allocatedBoks,
      peringatan_boks: peringatanBoks,
    })
  } catch (err: unknown) {
    console.error('Error upload route:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
