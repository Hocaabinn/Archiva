import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  alokasiBoks,
  ambilDetailDokumenBoks,
  tandaiReservasiJadiFisik,
  BoksPilihanError,
  type BoksRecord,
} from '@/lib/server-boks'
import { catatLogAktivitas, kirimNotifikasiKePeran } from '@/lib/server-dokumen'
import { inferensiJenisDokumen, isKolomJenisBelumAda } from '@/lib/jenis-dokumen'

export const dynamic = 'force-dynamic'

/**
 * POST /api/dokumen/[id]/simpan-fisik
 * PIC memindai QR / barcode berkas fisik (hardcopy) di menu Penyimpanan Dokumen.
 *
 * Aturan Rekaman 1 poin 1:
 * 1. Aktivasi HANYA dari status 'menunggu_persetujuan' (Draft • Menunggu
 *    Hardcopy) berjenis hardcopy, dan hanya bila alokasi boks berhasil.
 *    Gagal alokasi = error, status tidak maju.
 * 2. Dokumen ditolak/dibatalkan/digital tidak bisa dihidupkan/diubah jenis
 *    lewat jalur ini. Dokumen aktif/inaktif hardcopy hanya boleh relokasi
 *    (status tidak berubah).
 * 3. Aktivasi hardcopy terjadi saat konfirmasi simpan fisik ini (sesuai
 *    Rekaman 1: fisik disimpan -> Aktif Hardcopy), jadi disetujui_oleh TIDAK
 *    diisi PIC sendiri. Jalur approve Atasan (/approve) dipertahankan untuk
 *    data lama menunggu_persetujuan yang sudah punya log fisik; jalur itu
 *    tidak dihapus/dimatikan di sini.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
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
      .select('id, nama_lengkap, email, role, unit_id')
      .eq('id', user.id)
      .single()

    if (!profile || !['pic_aktif', 'pic_inaktif', 'superadmin'].includes(profile.role)) {
      return NextResponse.json(
        { error: 'Akses Ditolak: Hanya PIC Arsip yang dapat mencatat penyimpanan berkas fisik.' },
        { status: 403 }
      )
    }

    let rakId = ''
    let boksIdInput = ''
    let modeBoks = ''
    let lokasiLabel = ''
    let catatan = ''
    let berkasBaru: File | null = null
    let jumlahHalamanBaru: number | null = null

    const contentType = request.headers.get('content-type') || ''
    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData()
      rakId = typeof form.get('rak_id') === 'string' ? String(form.get('rak_id')).trim() : ''
      boksIdInput = typeof form.get('boks_id') === 'string' ? String(form.get('boks_id')).trim() : ''
      modeBoks = typeof form.get('mode_boks') === 'string' ? String(form.get('mode_boks')).trim().toLowerCase() : ''
      lokasiLabel = typeof form.get('lokasi_label') === 'string' ? String(form.get('lokasi_label')).trim() : ''
      catatan = typeof form.get('catatan') === 'string' ? String(form.get('catatan')).trim() : ''
      const jmlRaw = form.get('jumlah_halaman')
      if (typeof jmlRaw === 'string') {
        const parsed = parseInt(jmlRaw, 10)
        if (!isNaN(parsed) && parsed > 0) jumlahHalamanBaru = parsed
      }
      const f = form.get('file')
      if (f && typeof f !== 'string' && f.size > 0) berkasBaru = f
    } else {
      const body = await request.json().catch(() => ({}))
      rakId = typeof body.rak_id === 'string' ? body.rak_id.trim() : ''
      boksIdInput = typeof body.boks_id === 'string' ? body.boks_id.trim() : ''
      modeBoks = typeof body.mode_boks === 'string' ? body.mode_boks.trim().toLowerCase() : ''
      lokasiLabel = typeof body.lokasi_label === 'string' ? body.lokasi_label.trim() : ''
      catatan = typeof body.catatan === 'string' ? body.catatan.trim() : ''
    }

    if (berkasBaru && berkasBaru.type.startsWith('image/') && berkasBaru.size > 5 * 1024 * 1024) {
      return NextResponse.json({ error: 'Ukuran foto maksimal 5 MB.' }, { status: 400 })
    }

    const admin = createAdminClient()

    const kolomDokumen =
      'id, kode_arsip, judul, status, pemilik_id, unit_id, jumlah_halaman, lokasi_saat_ini, boks_id, tanggal_kadaluarsa, disetujui_oleh, file_path, bucket'
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let docResult: any = await admin
      .from('dokumen')
      .select(`${kolomDokumen}, jenis_dokumen`)
      .eq('id', id)
      .single()
    if (docResult.error && isKolomJenisBelumAda(docResult.error)) {
      // Migrasi M16 belum diterapkan: baca tanpa kolom jenis, inferensi lama.
      docResult = await admin.from('dokumen').select(kolomDokumen).eq('id', id).single()
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const doc: any = docResult.data

    if (docResult.error || !doc) {
      return NextResponse.json({ error: 'Dokumen tidak ditemukan.' }, { status: 404 })
    }

    const jenisDokumen = inferensiJenisDokumen(doc)
    if (jenisDokumen !== 'hardcopy') {
      return NextResponse.json(
        { error: 'Dokumen Digital tidak memiliki berkas fisik dan tidak dapat disimpan ke rak/boks.' },
        { status: 400 }
      )
    }
    if (doc.status === 'dibatalkan' || doc.status === 'ditolak') {
      return NextResponse.json(
        {
          error: `Dokumen berstatus ${doc.status} tidak dapat diaktifkan/diubah lewat penyimpanan fisik.`,
        },
        { status: 400 }
      )
    }
    const aktivasiDariDraft = doc.status === 'menunggu_persetujuan'
    if (!aktivasiDariDraft && doc.status !== 'aktif' && doc.status !== 'inaktif') {
      return NextResponse.json(
        { error: `Status dokumen ${doc.status} tidak dapat diproses penyimpanan fisik.` },
        { status: 400 }
      )
    }

    const isInaktifDoc = doc.status === 'inaktif'
    if (isInaktifDoc && !['pic_inaktif', 'atasan_inaktif', 'superadmin'].includes(profile.role)) {
      return NextResponse.json(
        { error: 'Hanya PIC/Atasan Arsip Inaktif yang dapat mengatur lokasi penyimpanan arsip Inaktif.' },
        { status: 403 }
      )
    }
    if (!isInaktifDoc && profile.role === 'pic_inaktif') {
      return NextResponse.json(
        { error: 'PIC Arsip Inaktif hanya dapat mengatur lokasi penyimpanan dokumen berstatus Inaktif hasil transfer.' },
        { status: 403 }
      )
    }

    // Ambil boks existing bila dokumen sudah memiliki rencana boks dari tahap upload
    let existingBoks: BoksRecord | null = null
    if (doc.boks_id) {
      const { data: eb } = await admin
        .from('boks')
        .select('id, nomor_boks, rak_id, status, qr_path')
        .eq('id', doc.boks_id)
        .maybeSingle()
      if (eb) {
        existingBoks = eb as BoksRecord
      }
    }

    // Validasi rak tujuan jika dipilih, atau gunakan rak dari rencana boks upload / rak aktif default
    const targetRakId = rakId || existingBoks?.rak_id || ''
    const targetLokasiLabel = lokasiLabel || doc.lokasi_saat_ini || 'Gedung A > Ruang Arsip Aktif > Rak 01'

    if (targetRakId) {
      const { data: rakData } = await admin
        .from('lokasi')
        .select('id, nama, tingkat, status')
        .eq('id', targetRakId)
        .single()

      if (!rakData || rakData.tingkat !== 'Rak' || rakData.status !== 'Aktif') {
        return NextResponse.json(
          { error: 'Rak tujuan harus terdaftar di Master Lokasi tingkat Rak dan berstatus Aktif.' },
          { status: 400 }
        )
      }
    } else if (!existingBoks) {
      // Tidak ada rak pilihan dan tidak ada rencana boks dari upload:
      // jangan menebak rak aktif pertama. PIC wajib memilih rak tujuan.
      return NextResponse.json(
        { error: 'Pilih rak tujuan penyimpanan fisik terlebih dahulu.' },
        { status: 400 }
      )
    }

    let allocatedBoksId = doc.boks_id
    let allocatedNomorBoks = existingBoks?.nomor_boks || ''

    // Cek apakah PIC mengonfirmasi langsung ke boks yang sudah direncanakan saat upload
    const tetapDiBoksRencana =
      Boolean(existingBoks) &&
      modeBoks !== 'boks_baru' &&
      (!rakId || rakId === existingBoks!.rak_id) &&
      (!boksIdInput || boksIdInput === existingBoks!.id)

    // Alokasi boks WAJIB berhasil sebelum status boleh maju (Rekaman 1 poin 1).
    try {
      if (tetapDiBoksRencana && existingBoks) {
        // Konfirmasi boks rencana dari tahap upload tanpa membuat boks
        // baru: pakai detail reservasi tersimpan apa adanya (termasuk
        // dokumen besar yang terpecah ke beberapa boks), lalu tandai
        // reservasinya menjadi alokasi fisik.
        const detailRencana = await ambilDetailDokumenBoks(doc.id)
        const totalRencana = detailRencana.reduce((acc, d) => acc + d.jumlah_lembar, 0)
        if (detailRencana.length > 0 && totalRencana >= Math.max(1, doc.jumlah_halaman || 1)) {
          allocatedBoksId = detailRencana[0].boks.id
          allocatedNomorBoks = detailRencana.map((d) => d.boks.nomor_boks).join(', ')
          await tandaiReservasiJadiFisik(doc.id)
        } else {
          // Reservasi tidak ada/kurang (mis. sudah kedaluwarsa dilepas
          // cron): alokasikan ulang atomik ke rak rencana.
          const boksResult = await alokasiBoks(doc.jumlah_halaman || 1, targetRakId, {
            dokumenId: doc.id,
            jenisAlokasi: 'fisik',
          })
          allocatedBoksId = boksResult.id
          allocatedNomorBoks =
            boksResult.detailAlokasi?.map((d) => d.boks.nomor_boks).join(', ') || boksResult.nomor_boks
        }
      } else {
        const boksResult = await alokasiBoks(doc.jumlah_halaman || 1, targetRakId, {
          pilihanBoksId: modeBoks === 'boks_lama' && boksIdInput ? boksIdInput : null,
          buatBoksBaru: modeBoks === 'boks_baru',
          dokumenId: doc.id,
          jenisAlokasi: 'fisik',
        })
        if (!boksResult?.id || !boksResult.detailAlokasi?.length) {
          throw new Error('Alokasi boks tidak menghasilkan boks tujuan.')
        }
        allocatedBoksId = boksResult.id
        allocatedNomorBoks =
          boksResult.detailAlokasi.map((d) => d.boks.nomor_boks).join(', ') || boksResult.nomor_boks
      }
    } catch (boksErr) {
      const msg = boksErr instanceof Error ? boksErr.message : 'Alokasi boks gagal.'
      return NextResponse.json(
        { error: `Penyimpanan fisik gagal, status dokumen tidak berubah: ${msg}` },
        { status: boksErr instanceof BoksPilihanError ? 409 : 500 }
      )
    }

    if (!allocatedBoksId) {
      return NextResponse.json(
        { error: 'Penyimpanan fisik gagal: boks tujuan tidak teralokasi. Status dokumen tidak berubah.' },
        { status: 500 }
      )
    }

    const now = new Date()
    const nowISO = now.toISOString()
    const expDate = new Date(now)
    expDate.setFullYear(expDate.getFullYear() + 3)
    const expDateISO = expDate.toISOString().slice(0, 10)

    let fileUpdate: Record<string, unknown> = {}
    if (berkasBaru) {
      const cleanName = berkasBaru.name.replace(/[^a-zA-Z0-9._-]/g, '_')
      const filePath = `${doc.pemilik_id || user.id}/${Date.now()}_${cleanName}`
      const { error: uploadErr } = await admin.storage
        .from(doc.bucket || (isInaktifDoc ? 'arsip-inaktif' : 'arsip-aktif'))
        .upload(filePath, Buffer.from(await berkasBaru.arrayBuffer()), {
          contentType: berkasBaru.type || 'image/jpeg',
          upsert: false,
        })
      if (uploadErr) {
        return NextResponse.json(
          { error: `Gagal mengunggah foto berkas fisik: ${uploadErr.message}` },
          { status: 500 }
        )
      }
      if (!doc.file_path) {
        fileUpdate = {
          bucket: 'arsip-aktif',
          file_path: filePath,
          file_tipe: 'application/pdf',
          ukuran_file: berkasBaru.size,
          ...(jumlahHalamanBaru ? { jumlah_halaman: jumlahHalamanBaru } : {}),
        }
      } else {
        // Dokumen asli sudah ada: simpan foto berkas fisik sebagai lampiran bukti fisik
        // agar file_path dokumen asli tidak tertimpa saat Simpan Fisik.
        const { error: lampInsertErr } = await admin.from('lampiran').insert({
          dokumen_id: doc.id,
          nama_file: `Bukti_Berkas_Fisik_${cleanName}`,
          file_path: filePath,
          file_size: berkasBaru.size,
          mime_type: berkasBaru.type || 'image/jpeg',
          diunggah_oleh: user.id,
        })
        if (lampInsertErr) {
          return NextResponse.json(
            { error: `Gagal menyimpan catatan foto bukti fisik: ${lampInsertErr.message}` },
            { status: 500 }
          )
        }
        if (jumlahHalamanBaru) {
          fileUpdate = { jumlah_halaman: jumlahHalamanBaru }
        }
      }
    }

    // Update bersyarat status awal (anti race): aktivasi dari Draft/Menunggu Berkas Fisik
    // masuk ke status menunggu_persetujuan agar Atasan Arsip Aktif memverifikasi foto bukti fisik & rak/boks.
    const payloadUpdate: Record<string, unknown> = aktivasiDariDraft
      ? {
          status: 'menunggu_persetujuan',
          boks_id: allocatedBoksId,
          lokasi_saat_ini: targetLokasiLabel,
          pemegang_saat_ini: user.id,
          updated_at: nowISO,
          ...fileUpdate,
        }
      : {
          boks_id: allocatedBoksId,
          lokasi_saat_ini: targetLokasiLabel,
          pemegang_saat_ini: user.id,
          updated_at: nowISO,
          ...fileUpdate,
        }

    let updateResult = await admin
      .from('dokumen')
      .update({ ...payloadUpdate, jenis_dokumen: 'hardcopy' })
      .eq('id', doc.id)
      .eq('status', doc.status)
      .select('id')
    if (updateResult.error && isKolomJenisBelumAda(updateResult.error)) {
      updateResult = await admin
        .from('dokumen')
        .update(payloadUpdate)
        .eq('id', doc.id)
        .eq('status', doc.status)
        .select('id')
    }

    if (updateResult.error) {
      return NextResponse.json({ error: updateResult.error.message }, { status: 500 })
    }
    if (!updateResult.data || updateResult.data.length === 0) {
      return NextResponse.json(
        { error: 'Status dokumen berubah saat diproses. Muat ulang lalu coba lagi.' },
        { status: 409 }
      )
    }

    const picNama = profile.nama_lengkap || profile.email || 'PIC Arsip'
    const keLokasiLengkap = `${targetLokasiLabel}${allocatedNomorBoks ? ` (Box ${allocatedNomorBoks})` : ''}`

    await admin.from('serah_terima').insert({
      dokumen_id: doc.id,
      dari_user_id: user.id,
      ke_user_id: user.id,
      dari_lokasi: doc.lokasi_saat_ini || 'Menunggu Penyimpanan Fisik',
      ke_lokasi: keLokasiLengkap,
      status_serah: 'Diterima',
      tanggal_serah: nowISO,
      tanggal_terima: nowISO,
      keterangan: `PENYIMPANAN_HARDCOPY | ${catatan || 'Konfirmasi penyimpanan fisik ke Rak/Box'}`,
    })

    const pesanSukses = isInaktifDoc
      ? `Lokasi arsip Inaktif ${doc.kode_arsip} berhasil diperbarui${allocatedNomorBoks ? ` ke Box ${allocatedNomorBoks}` : ''}.`
      : aktivasiDariDraft
        ? `Hardcopy ${doc.kode_arsip} berhasil disimpan${allocatedNomorBoks ? ` di Box ${allocatedNomorBoks}` : ''}. Status kini Dokumen Aktif & Ada Hardcopy.`
        : `Lokasi hardcopy ${doc.kode_arsip} berhasil diperbarui${allocatedNomorBoks ? ` ke Box ${allocatedNomorBoks}` : ''}. Status tetap Dokumen Aktif & Ada Hardcopy.`

    await catatLogAktivitas({
      dokumen_id: doc.id,
      user_id: user.id,
      aksi: 'serah_terima',
      keterangan: isInaktifDoc
        ? `Lokasi fisik arsip Inaktif diperbarui oleh ${picNama} ke ${targetLokasiLabel}${allocatedNomorBoks ? ` (Box ${allocatedNomorBoks})` : ''}${catatan ? `. Catatan: ${catatan}` : ''}.`
        : aktivasiDariDraft
          ? `Penyimpanan fisik (Hardcopy) dikonfirmasi oleh ${picNama} ke ${targetLokasiLabel}${allocatedNomorBoks ? ` (Box ${allocatedNomorBoks})` : ''}${catatan ? `. Catatan: ${catatan}` : ''}. Status kini Dokumen Aktif & Ada Hardcopy.`
          : `Relokasi fisik (Hardcopy) oleh ${picNama} ke ${targetLokasiLabel}${allocatedNomorBoks ? ` (Box ${allocatedNomorBoks})` : ''}${catatan ? `. Catatan: ${catatan}` : ''}. Status tetap Dokumen Aktif & Ada Hardcopy.`,
    })

    if (berkasBaru && isInaktifDoc) {
      await kirimNotifikasiKePeran({
        roles: ['atasan_inaktif'],
        judul: 'Foto bukti fisik tersedia',
        isi: `Foto bukti fisik dokumen "${doc.judul}" (${doc.kode_arsip}) telah ditambahkan.`,
        dokumenId: doc.id,
      })
    }

    return NextResponse.json({
      success: true,
      message: pesanSukses,
      boksNomor: allocatedNomorBoks || null,
      lokasi: targetLokasiLabel,
    })
  } catch (err: unknown) {
    console.error('Error simpan-fisik:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

