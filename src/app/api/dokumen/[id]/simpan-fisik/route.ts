import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { alokasiBoks, simpanDokumenBoks } from '@/lib/server-boks'
import { catatLogAktivitas, kirimNotifikasiKePeran } from '@/lib/server-dokumen'

export const dynamic = 'force-dynamic'

/**
 * POST /api/dokumen/[id]/simpan-fisik
 * PIC memindai QR / barcode berkas fisik (hardcopy) di menu Penyimpanan Dokumen (Opsi 2):
 * 1. Mengalokasikan berkas ke Box pada Rak tujuan di Master Lokasi.
 * 2. Jika dokumen sudah berstatus 'aktif' (Softcopy), status TETAP 'aktif' (tanpa turun jadi Draft / tanpa approve ulang)
 *    dan langsung naik menjadi HARDCOPY.
 * 3. Jika dokumen berstatus 'menunggu_persetujuan' / 'ditolak', tetap diajukan sebagai 'menunggu_persetujuan' ke Atasan.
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

    const body = await request.json().catch(() => ({}))
    const rakId: string = typeof body.rak_id === 'string' ? body.rak_id.trim() : ''
    const lokasiLabel: string = typeof body.lokasi_label === 'string' ? body.lokasi_label.trim() : ''
    const catatan: string = typeof body.catatan === 'string' ? body.catatan.trim() : ''

    const admin = createAdminClient()

    const { data: doc, error: docErr } = await admin
      .from('dokumen')
      .select('id, kode_arsip, judul, status, unit_id, jumlah_halaman, lokasi_saat_ini, boks_id')
      .eq('id', id)
      .single()

    if (docErr || !doc) {
      return NextResponse.json({ error: 'Dokumen tidak ditemukan.' }, { status: 404 })
    }

    if (doc.status === 'inaktif' || doc.status === 'dibatalkan') {
      return NextResponse.json(
        { error: `Dokumen berstatus '${doc.status}' tidak dapat disimpan sebagai hardcopy aktif.` },
        { status: 400 }
      )
    }

    // Validasi rak tujuan jika dipilih, atau gunakan rak aktif default jika belum ada
    let targetRakId = rakId
    let targetLokasiLabel = lokasiLabel || doc.lokasi_saat_ini || 'Gedung A > Ruang Arsip Aktif > Rak 01'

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
    } else {
      const { data: defaultRak } = await admin
        .from('lokasi')
        .select('id')
        .eq('tingkat', 'Rak')
        .eq('status', 'Aktif')
        .limit(1)
        .maybeSingle()
      if (defaultRak?.id) targetRakId = defaultRak.id
    }

    let allocatedBoksId = doc.boks_id
    let allocatedNomorBoks = ''

    if (targetRakId) {
      try {
        const boksResult = await alokasiBoks(doc.jumlah_halaman || 1, targetRakId)
        if (boksResult) {
          allocatedBoksId = boksResult.id
          allocatedNomorBoks = boksResult.detailAlokasi?.map((d) => d.boks.nomor_boks).join(', ') || boksResult.nomor_boks
          if (boksResult.detailAlokasi && boksResult.detailAlokasi.length > 0) {
            await simpanDokumenBoks(doc.id, boksResult.detailAlokasi)
          }
        }
      } catch (boksErr) {
        console.warn('Peringatan alokasi box saat simpan fisik:', boksErr)
      }
    }

    const nowISO = new Date().toISOString()
    const sudahAktif = doc.status === 'aktif'

    const { error: upErr } = await admin
      .from('dokumen')
      .update({
        status: sudahAktif ? 'aktif' : 'menunggu_persetujuan',
        boks_id: allocatedBoksId,
        lokasi_saat_ini: targetLokasiLabel,
        disetujui_oleh: sudahAktif ? user.id : null,
        tanggal_disetujui: sudahAktif ? nowISO : null,
        pemegang_saat_ini: user.id,
        updated_at: nowISO,
      })
      .eq('id', doc.id)

    if (upErr) {
      return NextResponse.json({ error: upErr.message }, { status: 500 })
    }

    const picNama = profile.nama_lengkap || profile.email || 'PIC Arsip'
    const keLokasiLengkap = `${targetLokasiLabel}${allocatedNomorBoks ? ` (Box ${allocatedNomorBoks})` : ''}`

    await admin.from('serah_terima').insert({
      dokumen_id: doc.id,
      dari_user_id: user.id,
      ke_user_id: user.id,
      dari_lokasi: doc.lokasi_saat_ini || 'Softcopy (Belum Masuk Box)',
      ke_lokasi: keLokasiLengkap,
      status_serah: 'Diterima',
      tanggal_serah: nowISO,
      tanggal_terima: nowISO,
      keterangan: `PENYIMPANAN_HARDCOPY | ${catatan || 'Konfirmasi penyimpanan fisik ke Box'}`,
    })

    await catatLogAktivitas({
      dokumen_id: doc.id,
      user_id: user.id,
      aksi: 'serah_terima',
      keterangan: sudahAktif
        ? `Penyimpanan fisik (Hardcopy) dikonfirmasi oleh ${picNama} ke ${targetLokasiLabel}${allocatedNomorBoks ? ` (Box ${allocatedNomorBoks})` : ''}${catatan ? `. Catatan: ${catatan}` : ''}. Status tetap Aktif dengan label HARDCOPY.`
        : `Penyimpanan fisik (Hardcopy) dipindai oleh ${picNama} ke ${targetLokasiLabel}${allocatedNomorBoks ? ` (Box ${allocatedNomorBoks})` : ''}${catatan ? `. Catatan: ${catatan}` : ''}. Status: Draft / Menunggu Persetujuan Atasan.`,
    })

    if (!sudahAktif) {
      await kirimNotifikasiKePeran({
        roles: ['atasan_aktif'],
        judul: 'Persetujuan Penyimpanan Hardcopy Dokumen',
        isi: `${picNama} telah memindai & menyimpan berkas fisik "${doc.judul}" (${doc.kode_arsip}) di ${targetLokasiLabel}${allocatedNomorBoks ? ` Box ${allocatedNomorBoks}` : ''}. Menunggu persetujuan Atasan untuk menjadi Aktif (Hardcopy).`,
        dokumenId: doc.id,
      })
    }

    return NextResponse.json({
      success: true,
      message: sudahAktif
        ? `Hardcopy ${doc.kode_arsip} berhasil disimpan${allocatedNomorBoks ? ` di Box ${allocatedNomorBoks}` : ''}. Status tetap Aktif dengan label HARDCOPY.`
        : `Berkas fisik ${doc.kode_arsip} berhasil dicatat${allocatedNomorBoks ? ` di Box ${allocatedNomorBoks}` : ''}. Status kini Draft (Menunggu Persetujuan Atasan).`,
      boksNomor: allocatedNomorBoks || null,
      lokasi: targetLokasiLabel,
    })
  } catch (err: unknown) {
    console.error('Error simpan-fisik:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

