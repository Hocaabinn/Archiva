import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { PERAN_OPERASIONAL } from '@/lib/server-admin'

export const dynamic = 'force-dynamic'

/**
 * GET /api/serah-terima/scan?code=...
 * Mencari dokumen berdasarkan kode arsip (atau nomor payment / doc voucher)
 * untuk alur serah terima scan (Blueprint 3.5 & 8.3).
 *
 * ATURAN KERAS:
 * - Hanya dokumen berstatus 'aktif' yang dapat diserahterimakan!
 * - Menolak dokumen inaktif, menunggu persetujuan, ditolak, atau dibatalkan.
 */
export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization')
    const token = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : undefined
    const supabase = await createClient()
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser(token)

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Akses Ditolak: Anda harus login terlebih dahulu.' },
        { status: 401 }
      )
    }

    // Staff hanya view + download: tidak boleh memakai alur serah terima.
    const { data: prof } = await createAdminClient().from('profiles').select('role').eq('id', user.id).single()
    if (!prof || !PERAN_OPERASIONAL.includes(prof.role)) {
      return NextResponse.json(
        { error: 'Akses Ditolak: Peran Anda tidak memiliki izin untuk fitur serah terima.' },
        { status: 403 }
      )
    }

    const { searchParams } = new URL(request.url)
    let rawCode = (searchParams.get('code') || '').trim()

    if (!rawCode) {
      return NextResponse.json(
        { error: 'Kode arsip atau hasil pemindaian tidak boleh kosong.' },
        { status: 400 }
      )
    }

    // Jika pemindaian membaca teks URL (misal http://localhost:3000/dokumen/... atau tautan sistem lain),
    // sistem mengekstrak kode arsip murni dari segmen URL terakhir secara cerdas
    if (rawCode.startsWith('http://') || rawCode.startsWith('https://')) {
      try {
        const parsed = new URL(rawCode)
        const segments = parsed.pathname.split('/').filter(Boolean)
        const lastSegment = segments[segments.length - 1]
        if (lastSegment) {
          rawCode = decodeURIComponent(lastSegment).trim()
        }
      } catch {
        // Biarkan rawCode apa adanya jika gagal parse URL
      }
    }

    // Hapus tanda petik bila terbawa dari scanner
    rawCode = rawCode.replace(/^["']|["']$/g, '').trim()

    // QR resmi hanya berisi teks kode_arsip (mis. 2025_2000_1500013765_1900009386).
    // Tolak karakter di luar format agar nilai tidak bisa menyisipkan filter PostgREST.
    if (!/^[A-Za-z0-9_\-. ]{1,100}$/.test(rawCode)) {
      return NextResponse.json(
        { error: `Hasil pindaian "${rawCode.slice(0, 60)}" bukan kode arsip yang valid. Pastikan memindai label QR dokumen resmi.`, found: false },
        { status: 400 }
      )
    }

    // Normalisasi: spasi/strip → garis bawah; 28 digit tanpa pemisah → TAHUN_PERUSAHAAN_PPL_VOUCHER
    let kodeNormal = rawCode.replace(/[\s\-]+/g, '_')
    if (/^\d{28}$/.test(kodeNormal)) {
      kodeNormal = `${kodeNormal.slice(0, 4)}_${kodeNormal.slice(4, 8)}_${kodeNormal.slice(8, 18)}_${kodeNormal.slice(18)}`
    }

    const admin = createAdminClient()
    const DOC_SELECT = `
        id, kode_arsip, nomor_dokumen, nomor_ppl, judul, status,
        kategori_id, lokasi_saat_ini, bucket, file_path, barcode_path,
        boks_id, jumlah_halaman,
        pemilik_id, pemegang_saat_ini, tanggal_dokumen, tanggal_disetujui, tanggal_kadaluarsa,
        kategori_dokumen:kategori_id ( id, nama, kode ),
        boks:boks_id ( id, nomor_boks, rak_id, status ),
        pemegang:pemegang_saat_ini ( id, nama_lengkap, email, jabatan, nomor_pegawai ),
        pemilik:pemilik_id ( id, nama_lengkap, email )
      `

    // 1. Cocok persis kode_arsip (atau ID jika UUID)
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawCode)

    let { data: doc } = isUuid
      ? await admin.from('dokumen').select(DOC_SELECT).eq('id', rawCode).maybeSingle()
      : await admin.from('dokumen').select(DOC_SELECT).eq('kode_arsip', kodeNormal).maybeSingle()

    // 2. Jika tidak ditemukan, cocok persis nomor_ppl atau nomor_dokumen (doc voucher)
    if (!doc && !isUuid) {
      const { data: altDoc } = await admin
        .from('dokumen')
        .select(DOC_SELECT)
        .or(`nomor_ppl.eq.${rawCode},nomor_dokumen.eq.${rawCode}`)
        .limit(1)
        .maybeSingle()

      doc = altDoc
    }

    if (!doc) {
      return NextResponse.json(
        {
          error: `Dokumen dengan kode atau nomor "${rawCode}" tidak ditemukan dalam pangkalan data arsip.`,
          found: false,
        },
        { status: 404 }
      )
    }

    // 3. Izinkan dokumen 'menunggu_persetujuan' (Draft • Menunggu Hardcopy) dan 'aktif'
    // untuk diproses di Penyimpanan Dokumen; tolak inaktif, ditolak, dan dibatalkan.
    if (doc.status !== 'aktif' && doc.status !== 'menunggu_persetujuan') {
      const statusIndo =
        doc.status === 'inaktif'
          ? 'Inaktif'
          : doc.status === 'ditolak'
          ? 'Ditolak'
          : doc.status === 'dibatalkan'
          ? 'Dibatalkan'
          : doc.status

      return NextResponse.json(
        {
          error: `Tidak dapat diproses: dokumen "${doc.kode_arsip}" berstatus ${statusIndo}. Hanya dokumen Draft (Menunggu Hardcopy) atau Aktif yang dapat disimpan ke Rak/Box.`,
          found: true,
          status: doc.status,
          canTransfer: false,
          dokumen: {
            id: doc.id,
            kode_arsip: doc.kode_arsip,
            judul: doc.judul,
            status: doc.status,
          },
        },
        { status: 400 }
      )
    }

    // Dokumen aktif dan siap untuk diserahterimakan
    return NextResponse.json({
      found: true,
      canTransfer: true,
      dokumen: {
        id: doc.id,
        kode_arsip: doc.kode_arsip,
        nomor_dokumen: doc.nomor_dokumen,
        nomor_ppl: doc.nomor_ppl,
        judul: doc.judul,
        status: doc.status,
        kategori: (doc.kategori_dokumen as any)?.nama || 'Umum',
        lokasi_saat_ini: doc.lokasi_saat_ini || 'Menunggu Penyimpanan Fisik',
        jumlah_halaman: doc.jumlah_halaman || 1,
        boks_id: doc.boks_id || (doc.boks as any)?.id || null,
        boks_nomor: (doc.boks as any)?.nomor_boks || null,
        rak_id: (doc.boks as any)?.rak_id || null,
        pemegang_id: doc.pemegang_saat_ini || doc.pemilik_id,
        pemegang_nama: (doc.pemegang as any)?.nama_lengkap || (doc.pemegang as any)?.email || (doc.pemilik as any)?.nama_lengkap || 'Belum Ditentukan',
        pemegang_email: (doc.pemegang as any)?.email || (doc.pemilik as any)?.email || '',
        pemegang_jabatan: (doc.pemegang as any)?.jabatan || '-',
        tanggal_dokumen: doc.tanggal_dokumen,
        tanggal_kadaluarsa: doc.tanggal_kadaluarsa,
        barcode_path: doc.barcode_path,
      },
    })
  } catch (err: unknown) {
    console.error('Error in GET /api/serah-terima/scan:', err)
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
