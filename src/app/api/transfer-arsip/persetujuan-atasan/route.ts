import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { catatLogAktivitas, kirimNotifikasiKePeran, kirimNotifikasiKeUser } from '@/lib/server-dokumen'
import { generateBeritaAcaraTransferPDF } from '@/lib/pdf-transfer-arsip'
import { escapeLike, parseKeteranganTransfer } from '@/lib/transfer-ba'

export const dynamic = 'force-dynamic'

/**
 * POST /api/transfer-arsip/persetujuan-atasan
 * Atasan Arsip Aktif menyetujui atau menolak batch pengajuan transfer (berdasarkan nomorBa)
 * sebelum antrean diteruskan ke PIC Arsip Inaktif untuk verifikasi scan 1-per-1.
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
      .select('id, nama_lengkap, email, role')
      .eq('id', user.id)
      .single()

    if (!profile || (profile.role !== 'atasan_aktif' && profile.role !== 'superadmin')) {
      return NextResponse.json(
        { error: 'Akses Ditolak: Hanya Atasan Arsip Aktif yang berwenang menyetujui atau menolak pengajuan transfer.' },
        { status: 403 }
      )
    }

    const body = await request.json().catch(() => ({}))
    const nomorBa: string = typeof body.nomorBa === 'string' ? body.nomorBa.trim() : ''
    const aksi: string = body.aksi
    const alasan: string = typeof body.alasan === 'string' ? body.alasan.trim() : ''

    if (!nomorBa) {
      return NextResponse.json({ error: 'Nomor Berita Acara (nomorBa) wajib disertakan.' }, { status: 400 })
    }

    if (aksi !== 'setujui' && aksi !== 'tolak') {
      return NextResponse.json({ error: "Aksi tidak valid. Pilih 'setujui' atau 'tolak'." }, { status: 400 })
    }

    if (aksi === 'tolak' && !alasan) {
      return NextResponse.json({ error: 'Alasan penolakan transfer wajib diisi.' }, { status: 400 })
    }

    const admin = createAdminClient()

    const { data: rows, error: fetchErr } = await admin
      .from('serah_terima')
      .select(`
        id, dokumen_id, dari_user_id, ke_user_id, dari_lokasi, ke_lokasi,
        status_serah, keterangan, bukti_pdf_path, tanggal_serah,
        dokumen:dokumen_id (
          id, kode_arsip, nomor_dokumen, nomor_ppl, judul, jumlah_halaman, tanggal_kadaluarsa, lokasi_saat_ini,
          kategori_dokumen:kategori_id(nama),
          boks:boks_id(nomor_boks),
          dokumen_boks(urutan, jumlah_lembar, boks:boks_id(nomor_boks))
        ),
        penyerah:dari_user_id ( id, nama_lengkap, email, unit_organisasi:unit_id(nama) ),
        penerima:ke_user_id ( id, nama_lengkap, email )
      `)
      // Pencocokan nomor BA persis per token keterangan (Rekaman 1 poin 3):
      // query dibatasi pola berdelimiter, lalu difilter token nomornya sama
      // persis, supaya nomor sebagian tidak mengenai batch lain.
      .ilike('keterangan', `TRANSFER_INAKTIF | ${escapeLike(nomorBa)} |%`)
      .eq('status_serah', 'Menunggu konfirmasi')

    if (fetchErr) {
      return NextResponse.json({ error: fetchErr.message }, { status: 500 })
    }

    const pendingAtasan = (rows || []).filter((r) => {
      const parsed = parseKeteranganTransfer(r.keterangan)
      // Baris lama tanpa token tahap = belum diputuskan Atasan, tetap bisa
      // diputuskan di sini (tetapi tidak bisa diterima/ditolak PIC Inaktif
      // sebelum keputusan ini tercatat).
      return parsed.nomorBa === nomorBa && parsed.tahapAtasan === 'menunggu_atasan'
    })
    if (pendingAtasan.length === 0) {
      return NextResponse.json(
        { error: `Batch transfer ${nomorBa} tidak ditemukan atau sudah diproses sebelumnya.` },
        { status: 404 }
      )
    }

    const namaAtasan = profile.nama_lengkap || profile.email || 'Atasan Arsip Aktif'
    const nowISO = new Date().toISOString()
    const firstRow: any = pendingAtasan[0]

    if (aksi === 'tolak') {
      for (const r of pendingAtasan) {
        const nextKet =
          (r.keterangan || '').includes('MENUNGGU_ATASAN')
            ? (r.keterangan || '').replace('MENUNGGU_ATASAN', `DITOLAK_ATASAN:${namaAtasan}`)
            : `${r.keterangan || ''} | DITOLAK_ATASAN:${namaAtasan}`
        const { data: updatedRows, error: updateErr } = await admin
          .from('serah_terima')
          .update({
            status_serah: 'Ditolak',
            keterangan: `${nextKet} | Alasan: ${alasan}`,
          })
          .eq('id', r.id)
          .eq('status_serah', 'Menunggu konfirmasi')
          .select('id')
        if (updateErr || !updatedRows?.length) {
          return NextResponse.json(
            { error: `Penolakan transfer gagal dicatat: ${updateErr?.message || 'status batch berubah saat diproses'}` },
            { status: 500 }
          )
        }

        await catatLogAktivitas({
          dokumen_id: r.dokumen_id,
          user_id: user.id,
          aksi: 'tolak',
          keterangan: `Pengajuan transfer (${nomorBa}) ditolak oleh Atasan (${namaAtasan}). Alasan: ${alasan}.`,
        })
      }

      if (firstRow.dari_user_id) {
        await kirimNotifikasiKeUser({
          userId: firstRow.dari_user_id,
          judul: `Pengajuan Transfer Ditolak Atasan (${nomorBa})`,
          isi: `Atasan (${namaAtasan}) menolak pengajuan transfer ${pendingAtasan.length} berkas (${nomorBa}). Alasan: ${alasan}.`,
        })
      }

      return NextResponse.json({
        success: true,
        message: `Pengajuan transfer ${nomorBa} (${pendingAtasan.length} berkas) berhasil ditolak.`,
      })
    }

    // AKSI SETUJUI: terbitkan PDF Berita Acara resmi & perbarui keterangan + bukti_pdf_path
    const baPdfPath = firstRow.bukti_pdf_path || `berita-acara/${nomorBa.replace(/[/\\?%*:|"<>]/g, '_')}.pdf`
    try {
      const now = new Date()
      const dokumenListForPdf = pendingAtasan.map((r: any) => {
        const d = r.dokumen || {}
        const expDate = d.tanggal_kadaluarsa ? new Date(d.tanggal_kadaluarsa) : now
        const diffDays = Math.ceil((expDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))

        let nomorBoksLabel = '-'
        if (Array.isArray(d.dokumen_boks) && d.dokumen_boks.length > 0) {
          nomorBoksLabel = d.dokumen_boks
            .sort((a: any, b: any) => (a.urutan || 0) - (b.urutan || 0))
            .map((db: any) => `B.${db.boks?.nomor_boks || '?'}`)
            .join(', ')
        } else if (d.boks?.nomor_boks) {
          nomorBoksLabel = `B.${d.boks.nomor_boks}`
        }

        const parts = (d.kode_arsip || '').split('_')
        return {
          nomorPayment: d.nomor_ppl || d.nomor_dokumen || (parts.length >= 3 ? parts[2] : '-'),
          kodeArsip: d.kode_arsip || '-',
          judul: d.judul || '-',
          kategori: d.kategori_dokumen?.nama || 'Umum',
          tahun: parts[0] && /^\d{4}$/.test(parts[0]) ? parts[0] : String(now.getFullYear()),
          kodePerusahaan: parts[1] && /^\d{4}$/.test(parts[1]) ? parts[1] : '2000',
          lokasiAsal: r.dari_lokasi || d.lokasi_saat_ini || 'Rak Aktif',
          jumlahHalaman: d.jumlah_halaman || 1,
          tanggalKadaluarsa: d.tanggal_kadaluarsa || '-',
          sisaHari: diffDays,
          nomorBoks: nomorBoksLabel,
        }
      })

      const pdfBytes = await generateBeritaAcaraTransferPDF({
        nomorBa,
        tanggalBa: firstRow.tanggal_serah || nowISO,
        pengirim: {
          nama: firstRow.penyerah?.nama_lengkap || firstRow.penyerah?.email || 'PIC Arsip Aktif',
          email: firstRow.penyerah?.email || '-',
          unit: firstRow.penyerah?.unit_organisasi?.nama || 'Unit Pengolah',
        },
        penerima: {
          nama: firstRow.penerima?.nama_lengkap || firstRow.penerima?.email || 'PIC Arsip Inaktif',
          email: firstRow.penerima?.email || '-',
        },
        atasan: {
          nama: namaAtasan,
          tanggalDisetujui: nowISO,
        },
        lokasiTujuan: firstRow.ke_lokasi || 'Gudang Inaktif > Ruang Arsip Inaktif > Rak Inaktif 01',
        dokumenList: dokumenListForPdf,
      })

      const { error: uploadPdfErr } = await admin.storage
        .from('arsip-aktif')
        .upload(baPdfPath, Buffer.from(pdfBytes), {
          contentType: 'application/pdf',
          upsert: true,
        })
      if (uploadPdfErr) {
        throw new Error(uploadPdfErr.message)
      }
    } catch (pdfErr) {
      // PDF gagal terbit = persetujuan gagal sekalian. Batch tetap
      // Menunggu Persetujuan Atasan dan PDF tetap terkunci; Atasan dapat
      // mencoba menyetujui lagi. Jangan tandai disetujui tanpa PDF.
      const msg = pdfErr instanceof Error ? pdfErr.message : 'kesalahan tidak diketahui'
      return NextResponse.json(
        { error: `Persetujuan gagal: PDF Berita Acara tidak dapat diterbitkan (${msg}). Status batch tidak berubah.` },
        { status: 500 }
      )
    }

    for (const r of pendingAtasan) {
      const nextKet = (r.keterangan || '').includes('MENUNGGU_ATASAN')
        ? (r.keterangan || '').replace('MENUNGGU_ATASAN', `DISETUJUI_ATASAN:${namaAtasan}`)
        : `${r.keterangan || ''} | DISETUJUI_ATASAN:${namaAtasan}`
      const { data: updatedRows, error: updateErr } = await admin
        .from('serah_terima')
        .update({ keterangan: nextKet, bukti_pdf_path: baPdfPath })
        .eq('id', r.id)
        .eq('status_serah', 'Menunggu konfirmasi')
        .select('id')
      if (updateErr || !updatedRows?.length) {
        return NextResponse.json(
          {
            error: `Persetujuan gagal dicatat penuh: ${updateErr?.message || 'status batch berubah saat diproses'}. Periksa antrean sebelum mencoba lagi.`,
          },
          { status: 500 }
        )
      }

      await catatLogAktivitas({
        dokumen_id: r.dokumen_id,
        user_id: user.id,
        aksi: 'serah_terima',
        keterangan: `Pengajuan transfer (${nomorBa}) disetujui oleh Atasan (${namaAtasan}). Status menjadi Menunggu Penerima dan Berita Acara (PDF) resmi diterbitkan.`,
      })
    }

    // Kirim notifikasi ke PIC Arsip Inaktif & Pengirim
    await kirimNotifikasiKePeran({
      roles: ['pic_inaktif'],
      judul: `Transfer Disetujui Atasan — Siap Scan (${nomorBa})`,
      isi: `Atasan (${namaAtasan}) telah menyetujui transfer ${pendingAtasan.length} berkas (${nomorBa}). Silakan unduh Berita Acara dan lakukan verifikasi scan satu per satu.`,
    })

    if (firstRow.dari_user_id) {
      await kirimNotifikasiKeUser({
        userId: firstRow.dari_user_id,
        judul: `Pengajuan Transfer Disetujui Atasan (${nomorBa})`,
        isi: `Atasan (${namaAtasan}) menyetujui transfer ${pendingAtasan.length} berkas (${nomorBa}). Antrean kini diteruskan ke PIC Arsip Inaktif untuk verifikasi fisik.`,
      })
    }

    return NextResponse.json({
      success: true,
      message: `Batch transfer ${nomorBa} (${pendingAtasan.length} berkas) disetujui dan diteruskan ke PIC Arsip Inaktif.`,
      baPdfUrl: `/api/transfer-arsip/ba-pdf?path=${encodeURIComponent(baPdfPath)}`,
    })
  } catch (err: unknown) {
    console.error('Error persetujuan atasan transfer:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

