import { NextRequest, NextResponse } from 'next/server'
import { requireLogin, PERAN_OPERASIONAL } from '@/lib/server-admin'
import { createAdminClient } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

function parseKeteranganTransfer(ket: string | null | undefined) {
  const rawParts = (ket || '').split('|').map((s) => s.trim())
  const scanToken = rawParts.find((p) => p.startsWith('SCAN_VERIFIED:'))
  let scanVerifikasi: {
    lengkap: boolean
    tanpaFoto: boolean
    alasanTanpaFoto: string
    adaFoto: boolean
  } | null = null

  if (scanToken) {
    try {
      const parsedJson = JSON.parse(scanToken.slice('SCAN_VERIFIED:'.length))
      scanVerifikasi = {
        lengkap: Boolean(parsedJson.lengkap),
        tanpaFoto: Boolean(parsedJson.tanpaFoto),
        alasanTanpaFoto: String(parsedJson.alasanTanpaFoto || ''),
        adaFoto: Boolean(parsedJson.adaFoto),
      }
    } catch {
      scanVerifikasi = null
    }
  }

  const parts = rawParts.filter((p) => !p.startsWith('SCAN_VERIFIED:'))
  const nomorBa = parts[1] || 'BAST-TRANSFER'
  let tahapAtasan: 'menunggu_atasan' | 'disetujui_atasan' | 'ditolak_atasan' = 'disetujui_atasan'
  let disetujuiAtasanOleh: string | null = null
  let catatan = ''

  if ((ket || '').includes('MENUNGGU_ATASAN')) {
    tahapAtasan = 'menunggu_atasan'
    catatan = parts.slice(3).join(' | ')
  } else if ((ket || '').includes('DISETUJUI_ATASAN:')) {
    tahapAtasan = 'disetujui_atasan'
    const token = parts.find((p) => p.startsWith('DISETUJUI_ATASAN:'))
    disetujuiAtasanOleh = token ? token.replace('DISETUJUI_ATASAN:', '').trim() : null
    catatan = parts.slice(3).join(' | ')
  } else if ((ket || '').includes('DITOLAK_ATASAN:')) {
    tahapAtasan = 'ditolak_atasan'
    const token = parts.find((p) => p.startsWith('DITOLAK_ATASAN:'))
    disetujuiAtasanOleh = token ? token.replace('DITOLAK_ATASAN:', '').trim() : null
    catatan = parts.slice(3).join(' | ')
  } else {
    catatan = parts.slice(2).join(' | ')
  }

  return { nomorBa, tahapAtasan, disetujuiAtasanOleh, catatan, scanVerifikasi }
}

/**
 * GET /api/transfer-arsip/antrean
 * Mengambil daftar antrean transfer arsip aktif -> inaktif yang terstruktur.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireLogin(PERAN_OPERASIONAL)
    if ('error' in auth) return auth.error

    const admin = createAdminClient()

    const { data: list, error: listErr } = await admin
      .from('serah_terima')
      .select(`
        id, dokumen_id, dari_user_id, ke_user_id, dari_lokasi, ke_lokasi,
        status_serah, tanggal_serah, tanggal_terima, keterangan, bukti_pdf_path, created_at,
        dokumen:dokumen_id (
          id, kode_arsip, nomor_dokumen, nomor_ppl, judul, status, jumlah_halaman,
          tanggal_dokumen, tanggal_kadaluarsa, lokasi_saat_ini,
          kategori_dokumen:kategori_id ( nama )
        ),
        penyerah:dari_user_id ( id, nama_lengkap, email, jabatan )
      `)
      .ilike('keterangan', '%TRANSFER_INAKTIF%')
      .order('created_at', { ascending: false })

    if (listErr) throw listErr

    const normalized = (list || [])
      .filter((st: any) => Boolean(st.dokumen))
      .map((st: any) => {
        const parsed = parseKeteranganTransfer(st.keterangan)
        let tahap: 'menunggu_atasan' | 'siap_verifikasi_inaktif' | 'diterima' | 'ditolak' = 'siap_verifikasi_inaktif'
        if (st.status_serah === 'Diterima') {
          tahap = 'diterima'
        } else if (st.status_serah === 'Ditolak') {
          tahap = 'ditolak'
        } else if (parsed.tahapAtasan === 'menunggu_atasan') {
          tahap = 'menunggu_atasan'
        }

        return {
          id: st.id,
          nomor_ba: parsed.nomorBa,
          status_serah: st.status_serah,
          tahap,
          disetujui_atasan_oleh: parsed.disetujuiAtasanOleh,
          catatan: parsed.catatan,
          scan_verifikasi: parsed.scanVerifikasi,
          // PDF BA hanya tersedia untuk diunduh setelah disetujui Atasan
          bukti_pdf_path: tahap === 'menunggu_atasan' ? null : (st.bukti_pdf_path || null),
          dari_lokasi: st.dari_lokasi || st.dokumen?.lokasi_saat_ini || '-',
          ke_lokasi: st.ke_lokasi || 'Gudang Inaktif > Ruang Arsip Inaktif > Rak Inaktif 01',
          tanggal_pengajuan: st.tanggal_serah || st.created_at,
          tanggal_terima: st.tanggal_terima || null,
          penyerah: {
            id: st.penyerah?.id || st.dari_user_id,
            nama_lengkap: st.penyerah?.nama_lengkap || st.penyerah?.email || 'PIC Arsip Aktif',
            email: st.penyerah?.email || '-',
            jabatan: st.penyerah?.jabatan || 'PIC Arsip Aktif',
          },
          dokumen: {
            id: st.dokumen.id,
            kode_arsip: st.dokumen.kode_arsip,
            nomor_dokumen: st.dokumen.nomor_dokumen || null,
            nomor_ppl: st.dokumen.nomor_ppl || null,
            judul: st.dokumen.judul,
            status: st.dokumen.status,
            jumlah_halaman: st.dokumen.jumlah_halaman || 1,
            tanggal_dokumen: st.dokumen.tanggal_dokumen || '',
            tanggal_kadaluarsa: st.dokumen.tanggal_kadaluarsa || null,
            lokasi_saat_ini: st.dokumen.lokasi_saat_ini || '-',
            kategori_nama: st.dokumen.kategori_dokumen?.nama || 'Umum',
          },
        }
      })

    return NextResponse.json({
      success: true,
      antrean: normalized,
      data: normalized,
    })
  } catch (err: unknown) {
    console.error('Error get antrean transfer:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
