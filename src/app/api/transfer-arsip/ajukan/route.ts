import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { catatLogAktivitas, kirimNotifikasiKePeran } from '@/lib/server-dokumen'
import { inferensiJenisDokumen, isKolomJenisBelumAda } from '@/lib/jenis-dokumen'
import { terbitkanNomorBaTransfer } from '@/lib/server-nomor-ba'

export const dynamic = 'force-dynamic'

/**
 * POST /api/transfer-arsip/ajukan
 * PIC Arsip Aktif mengajukan transfer berkas aktif (mendekati/sudah kedaluwarsa) ke Inaktif.
 * Menerbitkan Berita Acara Penyerahan Arsip (PDF) dan mencatat transaksi ke serah_terima dengan flag TRANSFER_INAKTIF.
 */
export async function POST(request: NextRequest) {
  try {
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
      .select('id, nama_lengkap, email, role, unit_id, unit_organisasi:unit_id(nama)')
      .eq('id', user.id)
      .single()

    if (!profile || (profile.role !== 'pic_aktif' && profile.role !== 'superadmin')) {
      return NextResponse.json(
        { error: 'Akses Ditolak: Hanya PIC Arsip Aktif yang dapat mengajukan transfer berkas ke inaktif.' },
        { status: 403 }
      )
    }

    const body = await request.json().catch(() => ({}))
    const dokumen_ids = body.dokumen_ids || body.dokumenIds
    const catatan = body.catatan

    if (!Array.isArray(dokumen_ids) || dokumen_ids.length === 0) {
      return NextResponse.json({ error: 'Pilih minimal 1 dokumen untuk ditransfer ke Inaktif.' }, { status: 400 })
    }

    const admin = createAdminClient()

    // 1. Ambil data PIC Arsip Inaktif sebagai penerima transfer
    const { data: picInaktifUser } = await admin
      .from('profiles')
      .select('id, nama_lengkap, email')
      .eq('role', 'pic_inaktif')
      .limit(1)
      .maybeSingle()

    if (!picInaktifUser) {
      return NextResponse.json(
        { error: 'Petugas PIC Arsip Inaktif belum terdaftar dalam sistem.' },
        { status: 404 }
      )
    }

    // Pastikan caller memiliki hak peran pengajuan transfer (pic_aktif atau superadmin)
    if (profile.role !== 'pic_aktif' && profile.role !== 'superadmin') {
      return NextResponse.json(
        { error: 'Akses Ditolak: Hanya PIC Arsip Aktif atau Superadmin yang dapat mengajukan transfer dokumen.' },
        { status: 403 }
      )
    }

    // 2. Ambil dokumen-dokumen yang dipilih beserta relasi box (M9)
    const kolomDokumen = `
        id, kode_arsip, nomor_dokumen, nomor_ppl, judul, status, disetujui_oleh, jumlah_halaman, tanggal_kadaluarsa, lokasi_saat_ini, boks_id,
        kategori_dokumen:kategori_id(nama),
        boks:boks_id(nomor_boks),
        dokumen_boks(urutan, jumlah_lembar, boks:boks_id(nomor_boks))
      `
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let docsResult: any = await admin
      .from('dokumen')
      .select(`${kolomDokumen}, jenis_dokumen`)
      .in('id', dokumen_ids)
    if (docsResult.error && isKolomJenisBelumAda(docsResult.error)) {
      docsResult = await admin.from('dokumen').select(kolomDokumen).in('id', dokumen_ids)
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const docs: any[] | null = docsResult.data
    const docErr = docsResult.error

    if (docErr || !docs || docs.length === 0) {
      return NextResponse.json({ error: 'Dokumen tidak ditemukan.' }, { status: 404 })
    }

    // Pastikan semua dokumen berstatus 'aktif'
    const nonActive = docs.filter((d) => d.status !== 'aktif')
    if (nonActive.length > 0) {
      return NextResponse.json(
        { error: `Terdapat dokumen yang tidak berstatus Aktif: ${nonActive.map((d) => d.kode_arsip).join(', ')}` },
        { status: 400 }
      )
    }

    // Pastikan semua dokumen adalah Hardcopy (kolom jenis_dokumen M16, atau
    // inferensi lama sebelum migrasi), bukan Dokumen Digital
    const digitalDocs = docs.filter((d) => inferensiJenisDokumen(d) !== 'hardcopy')
    if (digitalDocs.length > 0) {
      return NextResponse.json(
        {
          error: `Hanya dokumen berstatus Hardcopy yang dapat ditransfer ke Inaktif. Dokumen Digital tidak dapat ditransfer: ${digitalDocs.map((d) => d.kode_arsip).join(', ')}`,
        },
        { status: 400 }
      )
    }

    // Cek apakah ada yang sedang menunggu konfirmasi serah terima sebelumnya
    const { data: pendingSt } = await admin
      .from('serah_terima')
      .select('dokumen_id')
      .in('dokumen_id', dokumen_ids)
      .eq('status_serah', 'Menunggu konfirmasi')

    if (pendingSt && pendingSt.length > 0) {
      return NextResponse.json(
        { error: 'Terdapat dokumen yang sedang dalam proses serah terima/transfer sebelumnya.' },
        { status: 400 }
      )
    }

    // Nomor BA/BST BST/YYYY/MM/0001 menurut WIB, unik & atomik via RPC M16
    // (fallback pra-migrasi di dalam helper). Lihat server-nomor-ba.ts.
    const now = new Date()
    const nomorBa = await terbitkanNomorBaTransfer(admin, user.id)

    // PDF Berita Acara baru diterbitkan & dapat diunduh setelah disetujui Atasan
    // 3. Buat record serah_terima untuk masing-masing dokumen dengan penanda TRANSFER_INAKTIF + MENUNGGU_ATASAN
    const createdStIds: string[] = []
    for (const d of docs) {
      const { data: st, error: stErr } = await admin
        .from('serah_terima')
        .insert({
          dokumen_id: d.id,
          dari_user_id: user.id,
          ke_user_id: picInaktifUser.id,
          dari_lokasi: d.lokasi_saat_ini || 'Rak Aktif',
          ke_lokasi: 'Gudang Inaktif > Ruang Arsip Inaktif > Rak Inaktif 01',
          status_serah: 'Menunggu konfirmasi',
          keterangan: `TRANSFER_INAKTIF | ${nomorBa} | MENUNGGU_ATASAN | ${catatan || 'Penyerahan berkas ke Gudang Inaktif'}`,
          bukti_pdf_path: null,
          tanggal_serah: now.toISOString(),
        })
        .select('id')
        .single()

      if (stErr || !st) {
        // Batch tidak boleh parsial diam-diam: bersihkan baris yang terlanjur
        // dibuat. Nomor BA yang sudah diterbitkan hangus (celah urutan),
        // tidak dipakai ulang.
        if (createdStIds.length > 0) {
          await admin.from('serah_terima').delete().in('id', createdStIds)
        }
        return NextResponse.json(
          { error: `Pengajuan transfer gagal dicatat: ${stErr?.message || 'baris serah terima tidak terbentuk'}` },
          { status: 500 }
        )
      }
      createdStIds.push(st.id)

      // Catat log aktivitas pengajuan transfer
      await catatLogAktivitas({
        dokumen_id: d.id,
        user_id: user.id,
        aksi: 'serah_terima',
        keterangan: `Pengajuan transfer berkas fisik ke Gudang Inaktif (${nomorBa}) oleh PIC Arsip Aktif. Status: Menunggu Persetujuan Atasan.`,
      })
    }

    // 4. Kirim notifikasi ke Atasan Arsip Aktif untuk persetujuan batch transfer
    await kirimNotifikasiKePeran({
      roles: ['atasan_aktif'],
      judul: `Persetujuan Transfer Arsip (${nomorBa})`,
      isi: `PIC Arsip Aktif (${profile.nama_lengkap || profile.email}) mengajukan transfer ${docs.length} berkas dokumen (${nomorBa}) ke Gudang Inaktif. Silakan tinjau dan berikan persetujuan agar Berita Acara (PDF) dapat diterbitkan.`,
    })

    return NextResponse.json({
      success: true,
      message: `${docs.length} berkas berhasil diajukan dengan nomor ${nomorBa}. Status: Menunggu Persetujuan Atasan (PDF Berita Acara tersedia setelah disetujui).`,
      nomorBa,
      nomor_ba: nomorBa,
      baPdfPath: null,
      ba_pdf_path: null,
      baPdfUrl: null,
      totalDokumen: docs.length,
      total_dokumen: docs.length,
      serahTerimaIds: createdStIds,
    })
  } catch (err: unknown) {
    console.error('Error ajukan transfer:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

