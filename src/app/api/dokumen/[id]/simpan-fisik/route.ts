import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { alokasiBoks, simpanDokumenBoks, type BoksRecord } from '@/lib/server-boks'
import { catatLogAktivitas, kirimNotifikasiKePeran } from '@/lib/server-dokumen'

export const dynamic = 'force-dynamic'

/**
 * POST /api/dokumen/[id]/simpan-fisik
 * PIC memindai QR / barcode berkas fisik (hardcopy) di menu Penyimpanan Dokumen (Opsi 2):
 * 1. Mengalokasikan berkas ke Box pada Rak tujuan di Master Lokasi.
 * 2. Jika dokumen sudah berstatus 'aktif' (Dokumen Digital), status TETAP 'aktif' (tanpa turun jadi Draft / tanpa approve ulang)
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
    const boksIdInput: string = typeof body.boks_id === 'string' ? body.boks_id.trim() : ''
    const modeBoks: string = typeof body.mode_boks === 'string' ? body.mode_boks.trim().toLowerCase() : ''
    const lokasiLabel: string = typeof body.lokasi_label === 'string' ? body.lokasi_label.trim() : ''
    const catatan: string = typeof body.catatan === 'string' ? body.catatan.trim() : ''

    const admin = createAdminClient()

    const { data: doc, error: docErr } = await admin
      .from('dokumen')
      .select('id, kode_arsip, judul, status, unit_id, jumlah_halaman, lokasi_saat_ini, boks_id, tanggal_kadaluarsa')
      .eq('id', id)
      .single()

    if (docErr || !doc) {
      return NextResponse.json({ error: 'Dokumen tidak ditemukan.' }, { status: 404 })
    }

    if (doc.status === 'dibatalkan') {
      return NextResponse.json(
        { error: 'Dokumen berstatus dibatalkan tidak dapat diubah lokasi penyimpanannya.' },
        { status: 400 }
      )
    }

    const isInaktifDoc = doc.status === 'inaktif'
    if (isInaktifDoc && !['pic_inaktif', 'superadmin'].includes(profile.role)) {
      return NextResponse.json(
        { error: 'Hanya PIC Arsip Inaktif yang dapat mengatur lokasi penyimpanan arsip Inaktif.' },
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
    let targetRakId = rakId || existingBoks?.rak_id || ''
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
    let allocatedNomorBoks = existingBoks?.nomor_boks || ''

    // Cek apakah PIC mengonfirmasi langsung ke boks yang sudah direncanakan saat upload
    const tetapDiBoksRencana =
      Boolean(existingBoks) &&
      modeBoks !== 'boks_baru' &&
      (!rakId || rakId === existingBoks!.rak_id) &&
      (!boksIdInput || boksIdInput === existingBoks!.id)

    if (tetapDiBoksRencana && existingBoks) {
      // Langsung konfirmasi boks rencana dari tahap upload tanpa membuat boks baru atau menggandakan lembar
      allocatedBoksId = existingBoks.id
      allocatedNomorBoks = existingBoks.nomor_boks
      await simpanDokumenBoks(doc.id, [
        {
          boks: existingBoks,
          jumlah_lembar: Math.max(1, doc.jumlah_halaman || 1),
          urutan: 1,
        },
      ])
    } else if (targetRakId) {
      try {
        const boksResult = await alokasiBoks(doc.jumlah_halaman || 1, targetRakId, {
          pilihanBoksId: modeBoks === 'boks_lama' && boksIdInput ? boksIdInput : null,
          buatBoksBaru: modeBoks === 'boks_baru',
          excludeDokumenId: doc.id,
        })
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

    const now = new Date()
    const nowISO = now.toISOString()
    const expDate = new Date(now)
    expDate.setFullYear(expDate.getFullYear() + 3)
    const expDateISO = expDate.toISOString().slice(0, 10)

    const { error: upErr } = await admin
      .from('dokumen')
      .update(
        isInaktifDoc
          ? {
              boks_id: allocatedBoksId,
              lokasi_saat_ini: targetLokasiLabel,
              pemegang_saat_ini: user.id,
              updated_at: nowISO,
            }
          : {
              status: 'aktif',
              boks_id: allocatedBoksId,
              lokasi_saat_ini: targetLokasiLabel,
              disetujui_oleh: user.id,
              tanggal_disetujui: nowISO,
              tanggal_kadaluarsa: doc.tanggal_kadaluarsa || expDateISO,
              pemegang_saat_ini: user.id,
              updated_at: nowISO,
            }
      )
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
      dari_lokasi: doc.lokasi_saat_ini || 'Menunggu Penyimpanan Fisik',
      ke_lokasi: keLokasiLengkap,
      status_serah: 'Diterima',
      tanggal_serah: nowISO,
      tanggal_terima: nowISO,
      keterangan: `PENYIMPANAN_HARDCOPY | ${catatan || 'Konfirmasi penyimpanan fisik ke Rak/Box'}`,
    })

    const pesanSukses = isInaktifDoc
      ? `Lokasi arsip Inaktif ${doc.kode_arsip} berhasil diperbarui${allocatedNomorBoks ? ` ke Box ${allocatedNomorBoks}` : ''}.`
      : `Hardcopy ${doc.kode_arsip} berhasil disimpan${allocatedNomorBoks ? ` di Box ${allocatedNomorBoks}` : ''}. Status kini Aktif • Hardcopy.`

    await catatLogAktivitas({
      dokumen_id: doc.id,
      user_id: user.id,
      aksi: 'serah_terima',
      keterangan: isInaktifDoc
        ? `Lokasi fisik arsip Inaktif diperbarui oleh ${picNama} ke ${targetLokasiLabel}${allocatedNomorBoks ? ` (Box ${allocatedNomorBoks})` : ''}${catatan ? `. Catatan: ${catatan}` : ''}.`
        : `Penyimpanan fisik (Hardcopy) dikonfirmasi oleh ${picNama} ke ${targetLokasiLabel}${allocatedNomorBoks ? ` (Box ${allocatedNomorBoks})` : ''}${catatan ? `. Catatan: ${catatan}` : ''}. Status kini Aktif • Hardcopy.`,
    })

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

