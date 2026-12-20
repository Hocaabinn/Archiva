import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { catatLogAktivitas, kirimNotifikasiKeUser, kirimNotifikasiKePeran } from '@/lib/server-dokumen'
import { alokasiBoks, BoksPilihanError } from '@/lib/server-boks'
import { parseKeteranganTransfer } from '@/lib/transfer-ba'

export const dynamic = 'force-dynamic'

interface RouteParams {
  params: Promise<{ id: string }>
}

/**
 * POST /api/transfer-arsip/[id]/verifikasi
 * PIC Arsip Inaktif memverifikasi fisik berkas transfer:
 * - Aksi 'terima':
 *   1. Mencocokkan scan barcode/QR kode arsip
 *   2. Memindahkan berkas PDF dari bucket 'arsip-aktif' ke 'arsip-inaktif' (copy terverifikasi lalu hapus)
 *   3. Mengalokasikan box inaktif (di Rak Inaktif 01)
 *   4. Mengubah status dokumen menjadi 'inaktif', bucket 'arsip-inaktif', pemegang PIC Arsip Inaktif, lokasi Gudang Inaktif
 *   5. Mengubah status serah_terima menjadi 'Diterima' dengan tanggal_terima sekarang
 *   6. Mencatat log_aktivitas 'pindah_inaktif'
 *   7. Mengirim notifikasi ke pemilik, PIC Aktif, dan PIC Inaktif
 * - Aksi 'tolak':
 *   1. Wajib menyertakan alasan
 *   2. Status serah_terima menjadi 'Ditolak'
 *   3. Dokumen tetap berstatus 'aktif' dan pemegang tetap PIC Arsip Aktif
 *   4. Log dan notifikasi dicatat
 *
 * Gerbang Atasan (Rekaman 1 poin 5): terima DAN tolak sama-sama hanya boleh
 * setelah token DISETUJUI_ATASAN tercatat. Baris lama tanpa token dianggap
 * belum diputuskan Atasan dan tidak lolos. Terima gagal sekalian bila
 * alokasi boks inaktif atau migrasi file gagal: status tidak maju diam-diam.
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const { id: serahTerimaId } = await params
    const supabase = await createClient()
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser()

    if (authErr || !user) {
      return NextResponse.json({ error: 'Akses Ditolak: Anda belum login.' }, { status: 401 })
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('id, nama_lengkap, email, role')
      .eq('id', user.id)
      .single()

    if (!profile || (profile.role !== 'pic_inaktif' && profile.role !== 'superadmin' && profile.role !== 'atasan_inaktif')) {
      return NextResponse.json(
        { error: 'Akses Ditolak: Hanya PIC Arsip Inaktif, Atasan Inaktif, atau Superadmin yang berwenang memverifikasi penerimaan berkas inaktif.' },
        { status: 403 }
      )
    }

    const body = await request.json().catch(() => ({}))
    const aksi = body.aksi
    const alasanPenolakan = (body.alasan_penolakan || body.alasan || '').trim()
    const scannedKode = (body.scanned_kode_arsip || body.scanCodeMatch || '').trim()
    const rakIdInput = typeof body.rak_id === 'string' ? body.rak_id.trim() : ''
    const boksIdInput = typeof body.boks_id === 'string' ? body.boks_id.trim() : ''
    const modeBoksInput = typeof body.mode_boks === 'string' ? body.mode_boks.trim().toLowerCase() : ''
    const lokasiLabelInput = typeof body.lokasi_label === 'string' ? body.lokasi_label.trim() : ''
    const tanpaFoto = Boolean(body.tanpa_foto)
    const alasanTanpaFoto = typeof body.alasan_tanpa_foto === 'string' ? body.alasan_tanpa_foto.trim() : ''
    const adaFotoFisik = Boolean(body.ada_foto_fisik)

    if (!aksi || (aksi !== 'terima' && aksi !== 'tolak')) {
      return NextResponse.json({ error: "Aksi tidak valid. Pilih 'terima' atau 'tolak'." }, { status: 400 })
    }

    const admin = createAdminClient()

    // 1. Ambil data serah terima transfer
    const { data: st, error: stErr } = await admin
      .from('serah_terima')
      .select(`
        id, dokumen_id, dari_user_id, ke_user_id, status_serah, keterangan, bukti_pdf_path,
        dokumen:dokumen_id (
          id, kode_arsip, judul, status, bucket, file_path, jumlah_halaman, pemilik_id, pemegang_saat_ini
        ),
        penyerah:dari_user_id ( id, nama_lengkap, email )
      `)
      .eq('id', serahTerimaId)
      .single()

    if (stErr || !st) {
      return NextResponse.json({ error: 'Data serah terima transfer tidak ditemukan.' }, { status: 404 })
    }

    if (st.status_serah !== 'Menunggu konfirmasi') {
      return NextResponse.json(
        { error: `Permohonan transfer ini sudah diproses sebelumnya dengan status '${st.status_serah}'.` },
        { status: 400 }
      )
    }

    const doc = st.dokumen as any
    if (!doc) {
      return NextResponse.json({ error: 'Dokumen terkait tidak ditemukan.' }, { status: 404 })
    }

    const nowISO = new Date().toISOString()
    const penerimaNama = profile.nama_lengkap || profile.email

    // Gerbang persetujuan Atasan untuk terima maupun tolak. Token harus
    // DISETUJUI_ATASAN; MENUNGGU_ATASAN / tanpa token (data lama) ditolak.
    if (parseKeteranganTransfer(st.keterangan).tahapAtasan !== 'disetujui_atasan') {
      return NextResponse.json(
        {
          error:
            'Pengajuan transfer ini belum disetujui oleh Atasan Arsip Aktif, jadi belum dapat diterima maupun ditolak oleh PIC Arsip Inaktif.',
        },
        { status: 400 }
      )
    }

    // =========================================================================
    // SKENARIO A: PENOLAKAN VERIFIKASI TRANSFER
    // =========================================================================
    if (aksi === 'tolak') {
      if (!alasanPenolakan) {
        return NextResponse.json(
          { error: 'Alasan penolakan fisik wajib diisi (misal: berkas rusak, lembar kurang, kode tidak cocok).' },
          { status: 400 }
        )
      }

      // 1. Update status serah_terima menjadi 'Ditolak' (bersyarat status
      // awal, anti race terima vs tolak bersamaan)
      const { data: updatedRows, error: updateErr } = await admin
        .from('serah_terima')
        .update({
          status_serah: 'Ditolak',
          keterangan: `${st.keterangan || ''} | DITOLAK_VERIFIKASI: ${alasanPenolakan}`,
        })
        .eq('id', st.id)
        .eq('status_serah', 'Menunggu konfirmasi')
        .select('id')
      if (updateErr || !updatedRows?.length) {
        return NextResponse.json(
          { error: `Penolakan gagal dicatat: ${updateErr?.message || 'status transfer berubah saat diproses'}` },
          { status: 500 }
        )
      }

      // 2. Dokumen TETAP berstatus 'aktif' dan pemegang tetap di penyerah (PIC Aktif)
      // 3. Catat log aktivitas
      await catatLogAktivitas({
        dokumen_id: doc.id,
        user_id: user.id,
        aksi: 'tolak',
        keterangan: `Verifikasi fisik transfer berkas ${doc.kode_arsip} ke Inaktif ditolak oleh PIC Arsip Inaktif (${penerimaNama}). Alasan: ${alasanPenolakan}. Berkas tetap berstatus Aktif di bawah wewenang PIC Aktif.`,
      })

      // 4. Kirim notifikasi ke penyerah (PIC Aktif)
      if (st.dari_user_id) {
        await kirimNotifikasiKeUser({
          userId: st.dari_user_id,
          judul: 'Verifikasi Transfer Arsip Ditolak',
          isi: `Penerimaan berkas fisik "${doc.judul}" (${doc.kode_arsip}) ditolak oleh PIC Arsip Inaktif. Alasan: ${alasanPenolakan}. Dokumen tetap berstatus Aktif.`,
          dokumenId: doc.id,
        })
      }

      return NextResponse.json({
        success: true,
        message: `Verifikasi transfer berkas ${doc.kode_arsip} berhasil ditolak. Dokumen tetap berstatus Aktif.`,
      })
    }

    // =========================================================================
    // SKENARIO B: PENERIMAAN & VERIFIKASI TRANSFER (WAJIB PERSETUJUAN ATASAN + SCAN)
    // =========================================================================
    // Cek ulang status dokumen saat terima: hanya dokumen Aktif yang boleh
    // berpindah menjadi Inaktif lewat transfer ini.
    if (doc.status !== 'aktif') {
      return NextResponse.json(
        {
          error: `Dokumen tidak lagi berstatus Aktif (status saat ini: ${doc.status}), penerimaan transfer dibatalkan.`,
        },
        { status: 400 }
      )
    }

    if (!scannedKode) {
      return NextResponse.json(
        { error: 'Wajib memindai (scan) atau memasukkan Kode Arsip berkas fisik satu per satu sebelum diterima.' },
        { status: 400 }
      )
    }

    if (scannedKode.toUpperCase() !== String(doc.kode_arsip || '').trim().toUpperCase()) {
      return NextResponse.json(
        { error: `Kode arsip hasil scan (${scannedKode}) tidak cocok dengan dokumen target (${doc.kode_arsip}).` },
        { status: 400 }
      )
    }

    // 1. Tentukan Rak Inaktif tujuan (dari pilihan PIC Inaktif atau fallback Rak Inaktif default)
    let targetRakId = rakIdInput
    let lokasiInaktifStr = lokasiLabelInput || 'Gudang Inaktif > Ruang Arsip Inaktif > Rak Inaktif 01'

    if (targetRakId) {
      const { data: chosenRak } = await admin
        .from('lokasi')
        .select('id, nama, tingkat, status, parent_id')
        .eq('id', targetRakId)
        .maybeSingle()

      if (!chosenRak || chosenRak.tingkat !== 'Rak' || chosenRak.status !== 'Aktif') {
        return NextResponse.json(
          { error: 'Rak Inaktif tujuan harus terdaftar di Master Lokasi tingkat Rak dan berstatus Aktif.' },
          { status: 400 }
        )
      }

      if (!lokasiLabelInput) {
        let label = chosenRak.nama
        if (chosenRak.parent_id) {
          const { data: ruang } = await admin
            .from('lokasi')
            .select('id, nama, parent_id')
            .eq('id', chosenRak.parent_id)
            .maybeSingle()
          if (ruang) {
            if (ruang.parent_id) {
              const { data: gedung } = await admin
                .from('lokasi')
                .select('id, nama')
                .eq('id', ruang.parent_id)
                .maybeSingle()
              label = gedung ? `${gedung.nama} > ${ruang.nama} > ${chosenRak.nama}` : `${ruang.nama} > ${chosenRak.nama}`
            } else {
              label = `${ruang.nama} > ${chosenRak.nama}`
            }
          }
        }
        lokasiInaktifStr = label
      }
    } else {
      const { data: rakInaktif } = await admin
        .from('lokasi')
        .select('id, nama')
        .eq('tingkat', 'Rak')
        .eq('status', 'Aktif')
        .ilike('nama', '%inaktif%')
        .order('nama', { ascending: true })
        .limit(1)
        .maybeSingle()
      if (rakInaktif?.id) {
        targetRakId = rakInaktif.id
      }
    }

    if (!targetRakId) {
      return NextResponse.json(
        { error: 'Rak Inaktif tujuan tidak ditemukan di Master Lokasi. Penerimaan dibatalkan, status tidak berubah.' },
        { status: 400 }
      )
    }

    // 2. Klaim baris serah terima secara bersyarat (anti race terima ganda):
    // hanya satu proses yang berhasil mengubah Menunggu konfirmasi ->
    // Diterima. Bila langkah berikutnya gagal, klaim dikembalikan.
    const { data: claimedRows, error: claimErr } = await admin
      .from('serah_terima')
      .update({ status_serah: 'Diterima', tanggal_terima: nowISO })
      .eq('id', st.id)
      .eq('status_serah', 'Menunggu konfirmasi')
      .select('id')
    if (claimErr || !claimedRows?.length) {
      return NextResponse.json(
        { error: `Transfer ini sudah diproses atau statusnya berubah: ${claimErr?.message || 'muat ulang antrean'}` },
        { status: 409 }
      )
    }

    const batalkanKlaim = async () => {
      await admin
        .from('serah_terima')
        .update({ status_serah: 'Menunggu konfirmasi', tanggal_terima: null })
        .eq('id', st.id)
        .eq('status_serah', 'Diterima')
    }

    // 3. Alokasi boks inaktif + relasi dokumen_boks WAJIB berhasil.
    let inaktifBoksId: string | null = null
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let detailAlokasiInaktif: any[] = []
    try {
      const boksResult = await alokasiBoks(doc.jumlah_halaman || 1, targetRakId, {
        pilihanBoksId: modeBoksInput === 'boks_lama' && boksIdInput ? boksIdInput : null,
        buatBoksBaru: modeBoksInput === 'boks_baru',
        dokumenId: doc.id,
        jenisAlokasi: 'fisik',
      })
      if (!boksResult?.id || !boksResult.detailAlokasi?.length) {
        throw new Error('Alokasi boks inaktif tidak menghasilkan boks tujuan.')
      }
      inaktifBoksId = boksResult.id
      detailAlokasiInaktif = boksResult.detailAlokasi
    } catch (boksErr) {
      await batalkanKlaim()
      const msg = boksErr instanceof Error ? boksErr.message : 'Alokasi boks inaktif gagal.'
      return NextResponse.json(
        { error: `Penerimaan transfer gagal, status tidak berubah: ${msg}` },
        { status: boksErr instanceof BoksPilihanError ? 409 : 500 }
      )
    }

    // 4. Migrasi file storage arsip-aktif -> arsip-inaktif WAJIB berhasil:
    // copy terverifikasi, baru hapus dari bucket lama. Bila percobaan
    // sebelumnya sudah memindahkan file, salinan di bucket inaktif diterima
    // sebagai bukti migrasi selesai (retry aman).
    const currentBucket = doc.bucket || 'arsip-aktif'
    let filePathFinal = doc.file_path
    if (doc.file_path && currentBucket !== 'arsip-inaktif') {
      const inaktifPath = `inaktif/${doc.file_path.replace(/^aktif\//, '')}`
      try {
        const { data: fileBlob, error: dlErr } = await admin.storage
          .from(currentBucket)
          .download(doc.file_path)

        if (dlErr || !fileBlob) {
          const { data: sudahDiInaktif } = await admin.storage
            .from('arsip-inaktif')
            .download(inaktifPath)
          if (!sudahDiInaktif) {
            throw new Error(
              `Berkas dokumen tidak ditemukan di bucket ${currentBucket} maupun arsip-inaktif.`
            )
          }
          filePathFinal = inaktifPath
        } else {
          const fileBuffer = Buffer.from(await fileBlob.arrayBuffer())
          const { error: upErr } = await admin.storage
            .from('arsip-inaktif')
            .upload(inaktifPath, fileBuffer, {
              contentType: fileBlob.type || 'application/pdf',
              upsert: true,
            })
          if (upErr) {
            throw new Error(`Gagal mengunggah berkas ke bucket arsip-inaktif: ${upErr.message}`)
          }
          const { error: rmErr } = await admin.storage
            .from(currentBucket)
            .remove([doc.file_path])
          if (rmErr) {
            throw new Error(`Gagal menghapus berkas lama dari bucket ${currentBucket}: ${rmErr.message}`)
          }
          filePathFinal = inaktifPath
        }
      } catch (migrasiErr) {
        await batalkanKlaim()
        const msg = migrasiErr instanceof Error ? migrasiErr.message : 'Migrasi berkas gagal.'
        return NextResponse.json(
          { error: `Penerimaan transfer gagal, status tidak berubah: ${msg}` },
          { status: 500 }
        )
      }
    }

    // 5. Update dokumen menjadi Inaktif, bersyarat status masih Aktif.
    const { data: updatedDocRows, error: updateDocErr } = await admin
      .from('dokumen')
      .update({
        status: 'inaktif',
        bucket: 'arsip-inaktif',
        pemegang_saat_ini: user.id,
        boks_id: inaktifBoksId,
        lokasi_saat_ini: lokasiInaktifStr,
        file_path: filePathFinal,
        updated_at: nowISO,
      })
      .eq('id', doc.id)
      .eq('status', 'aktif')
      .select('id')

    if (updateDocErr || !updatedDocRows?.length) {
      await batalkanKlaim()
      return NextResponse.json(
        {
          error: `Penerimaan transfer gagal, status tidak berubah: ${updateDocErr?.message || 'status dokumen berubah saat diproses'}`,
        },
        { status: 500 }
      )
    }

    const boksLabel = detailAlokasiInaktif
      .map((d) => `BOX-${d.boks.nomor_boks}`)
      .join(', ')

    const catatanBuktiFisik = adaFotoFisik
      ? 'Verifikasi fisik lengkap dengan foto.'
      : tanpaFoto
        ? `Verifikasi fisik tanpa foto (Alasan: ${alasanTanpaFoto || '-'}).`
        : 'Verifikasi fisik terkonfirmasi.'

    // 6. Lengkapi baris serah terima (sudah Diterima sejak klaim) dengan
    // lokasi + boks inaktif final.
    const { error: finalStErr } = await admin
      .from('serah_terima')
      .update({
        ke_lokasi: `${lokasiInaktifStr} (${boksLabel})`,
        keterangan: `${st.keterangan || ''} | ${catatanBuktiFisik}`,
      })
      .eq('id', st.id)
      .eq('status_serah', 'Diterima')
    if (finalStErr) {
      console.error('Gagal melengkapi baris serah terima setelah penerimaan:', finalStErr)
    }


    // 7. Catat log_aktivitas 'pindah_inaktif'
    await catatLogAktivitas({
      dokumen_id: doc.id,
      user_id: user.id,
      aksi: 'pindah_inaktif',
      keterangan: `Verifikasi fisik penerimaan berkas transfer ${doc.kode_arsip} berhasil dikonfirmasi oleh PIC Arsip Inaktif (${penerimaNama}) pada ${nowISO}. ${catatanBuktiFisik} Dokumen resmi beralih ke status Inaktif, dipindahkan ke bucket arsip-inaktif, tersimpan di ${lokasiInaktifStr} (${boksLabel}).`,
    })

    // 8. Notifikasi ke pemilik dokumen, penyerah (PIC Aktif), dan PIC Inaktif
    if (doc.pemilik_id) {
      await kirimNotifikasiKeUser({
        userId: doc.pemilik_id,
        judul: 'Dokumen Resmi Berpindah ke Gudang Inaktif',
        isi: `Dokumen "${doc.judul}" (${doc.kode_arsip}) telah diverifikasi secara fisik dan resmi berpindah ke Gudang Inaktif.`,
        dokumenId: doc.id,
      })
    }

    if (st.dari_user_id && st.dari_user_id !== doc.pemilik_id) {
      await kirimNotifikasiKeUser({
        userId: st.dari_user_id,
        judul: 'Transfer Dokumen Selesai & Diterima',
        isi: `Transfer fisik berkas "${doc.judul}" (${doc.kode_arsip}) telah diverifikasi scan QR dan resmi diterima oleh PIC Arsip Inaktif.`,
        dokumenId: doc.id,
      })
    }

    await kirimNotifikasiKePeran({
      roles: ['pic_inaktif'],
      judul: 'Penerimaan Berkas Inaktif Berhasil',
      isi: `Berkas "${doc.judul}" (${doc.kode_arsip}) telah berhasil ditempatkan di Gudang Inaktif.`,
      dokumenId: doc.id,
    })

    return NextResponse.json({
      success: true,
      message: `Dokumen ${doc.kode_arsip} berhasil diverifikasi dan resmi berstatus Inaktif di ${lokasiInaktifStr} (${boksLabel}).`,
      inaktifBoksId,
      alokasiBoks: {
        boksId: inaktifBoksId,
        nomorBoks: boksLabel,
      },
      lokasi: lokasiInaktifStr,
    })
  } catch (err: unknown) {
    console.error('Error verifikasi transfer:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

