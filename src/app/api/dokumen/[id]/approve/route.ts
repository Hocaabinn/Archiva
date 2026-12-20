import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import QRCode from 'qrcode'
import { catatLogAktivitas, kirimNotifikasiKeUser } from '@/lib/server-dokumen'
import { inferensiJenisDokumen, isKolomJenisBelumAda } from '@/lib/jenis-dokumen'

export const dynamic = 'force-dynamic'

/**
 * Persetujuan dokumen oleh Atasan Arsip Aktif: terbitkan retensi 3 tahun dan alokasi box
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    if (!id) {
      return NextResponse.json({ error: 'ID dokumen wajib disertakan.' }, { status: 400 })
    }

    // 1. Verifikasi pengguna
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

    // 2. Cek peran pengguna: Hanya Atasan Arsip Aktif yang berhak memberikan persetujuan (Blueprint Bab 5)
    const { data: profile } = await supabase
      .from('profiles')
      .select('id, nama, nama_lengkap, role, unit_id')
      .eq('id', user.id)
      .single()

    if (!profile || profile.role !== 'atasan_aktif') {
      return NextResponse.json(
        { error: 'Akses Ditolak: Hanya Atasan Arsip Aktif (atasan_aktif) yang berhak memberikan persetujuan penerbitan arsip.' },
        { status: 403 }
      )
    }

    // 3. Ambil data dokumen
    const admin = createAdminClient()
    // Jalur approve Atasan dipertahankan untuk data lama menunggu_persetujuan
    // yang fisiknya sudah tersimpan; aktivasi hardcopy baru terjadi lewat
    // konfirmasi simpan fisik (Rekaman 1). Dokumen Digital tidak lewat sini.
    const kolomDokumen =
      'id, kode_arsip, judul, status, pemilik_id, unit_id, boks_id, lokasi_saat_ini, disetujui_oleh'
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let docResult: any = await admin
      .from('dokumen')
      .select(`${kolomDokumen}, jenis_dokumen`)
      .eq('id', id)
      .single()
    if (docResult.error && isKolomJenisBelumAda(docResult.error)) {
      docResult = await admin.from('dokumen').select(kolomDokumen).eq('id', id).single()
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const doc: any = docResult.data
    const docError = docResult.error

    if (docError || !doc) {
      return NextResponse.json({ error: 'Dokumen tidak ditemukan.' }, { status: 404 })
    }

    if (inferensiJenisDokumen(doc) !== 'hardcopy') {
      return NextResponse.json(
        { error: 'Dokumen Digital tidak memerlukan persetujuan penyimpanan hardcopy.' },
        { status: 400 }
      )
    }

    if (doc.status !== 'menunggu_persetujuan') {
      return NextResponse.json(
        { error: `Dokumen tidak dalam status menunggu persetujuan (status saat ini: ${doc.status}).` },
        { status: 400 }
      )
    }

    // Pastikan berkas fisik (Hardcopy) sudah dikonfirmasi penyimpanannya di menu Penyimpanan Dokumen
    const { data: fisikLog } = await admin
      .from('serah_terima')
      .select('id')
      .eq('dokumen_id', doc.id)
      .ilike('keterangan', '%PENYIMPANAN_HARDCOPY%')
      .limit(1)
      .maybeSingle()

    if (!fisikLog || !doc.boks_id || doc.lokasi_saat_ini === 'Menunggu Penyimpanan Fisik') {
      return NextResponse.json(
        {
          error:
            'Dokumen masih berstatus Draft • Menunggu Hardcopy. Berkas fisik wajib dikonfirmasi penyimpanannya ke Rak/Box oleh PIC Arsip Aktif melalui menu Penyimpanan Dokumen terlebih dahulu.',
        },
        { status: 400 }
      )
    }

    // Blueprint 3.3 poin 2: Meminta persetujuan dari Atasan Arsip Aktif unit yang sama
    if (profile.unit_id && doc.unit_id && profile.unit_id !== doc.unit_id) {
      return NextResponse.json(
        { error: 'Akses Ditolak: Anda hanya berhak menyetujui dokumen dari unit organisasi Anda sendiri.' },
        { status: 403 }
      )
    }

    // 4. Hitung masa aktif: persis 3 tahun dari tanggal disetujui (Blueprint 3.3 poin 4)
    const now = new Date()
    const expDate = new Date(now)
    expDate.setFullYear(expDate.getFullYear() + 3)

    const nowISO = now.toISOString()
    const expDateISO = expDate.toISOString().slice(0, 10) // format YYYY-MM-DD

    // 5. Terbitkan QR Code ke bucket barcode bila belum ada
    let barcodeStoragePath: string | null = null
    try {
      const qrBuffer = await QRCode.toBuffer(doc.kode_arsip, {
        width: 300,
        margin: 1,
        color: { dark: '#1A1D21', light: '#FFFFFF' },
      })
      const qrFileName = `qr/${doc.kode_arsip}.png`
      const { error: qrErr } = await admin.storage
        .from('barcode')
        .upload(qrFileName, qrBuffer, {
          contentType: 'image/png',
          upsert: true,
        })
      if (!qrErr) barcodeStoragePath = qrFileName
    } catch (e) {
      console.warn('Peringatan: Gagal menerbitkan file QR di storage barcode:', e)
    }

    // 6. Update data: ubah status menjadi aktif, isi tanggal disetujui, tanggal kadaluarsa, barcode_path, dan disetujui_oleh
    const updatePayload: Record<string, unknown> = {
      status: 'aktif',
      disetujui_oleh: user.id,
      tanggal_disetujui: nowISO,
      tanggal_kadaluarsa: expDateISO,
      updated_at: nowISO,
    }
    if (barcodeStoragePath) {
      updatePayload.barcode_path = barcodeStoragePath
    }

    let updateResult = await admin
      .from('dokumen')
      .update({ ...updatePayload, jenis_dokumen: 'hardcopy' })
      .eq('id', doc.id)
      .eq('status', 'menunggu_persetujuan')
      .select('id')
    if (updateResult.error && isKolomJenisBelumAda(updateResult.error)) {
      updateResult = await admin
        .from('dokumen')
        .update(updatePayload)
        .eq('id', doc.id)
        .eq('status', 'menunggu_persetujuan')
        .select('id')
    }

    if (updateResult.error) {
      return NextResponse.json(
        { error: `Gagal menyetujui dokumen: ${updateResult.error.message}` },
        { status: 500 }
      )
    }
    if (!updateResult.data || updateResult.data.length === 0) {
      return NextResponse.json(
        { error: 'Status dokumen berubah saat diproses. Muat ulang lalu coba lagi.' },
        { status: 409 }
      )
    }

    // 7. Catat log aktivitas (aksi: 'persetujuan Atasan Arsip Aktif')
    const approverNama = profile.nama_lengkap || profile.nama || user.email || 'Atasan Arsip Aktif'
    await catatLogAktivitas({
      dokumen_id: doc.id,
      user_id: user.id,
      aksi: 'persetujuan Atasan Arsip Aktif',
      keterangan: `Persetujuan akhir disahkan oleh Atasan Arsip Aktif (${approverNama}). Dokumen resmi Aktif selama 3 tahun (berlaku s.d. ${expDateISO}).`,
    })

    // 8. Kirim notifikasi ke PIC Arsip Aktif pengentri (pemilik_id)
    if (doc.pemilik_id) {
      await kirimNotifikasiKeUser({
        userId: doc.pemilik_id,
        judul: 'Dokumen Disetujui (Aktif 3 Tahun)',
        isi: `Dokumen Anda "${doc.judul}" (${doc.kode_arsip}) telah disahkan oleh Atasan Arsip Aktif dan resmi berstatus Aktif hingga ${expDateISO}.`,
        dokumenId: doc.id,
      })
    }

    return NextResponse.json({
      success: true,
      message: `Dokumen ${doc.kode_arsip} berhasil disahkan menjadi Arsip Aktif selama 3 tahun.`,
      tanggal_disetujui: nowISO,
      tanggal_kadaluarsa: expDateISO,
    })
  } catch (err: unknown) {
    console.error('Error approval:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
