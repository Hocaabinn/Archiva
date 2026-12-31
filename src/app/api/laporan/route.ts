import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

export interface DokumenLaporanItem {
  id: string
  kode_arsip: string
  nomor_payment: string
  judul: string
  jumlah_halaman: number
  tanggal_dokumen: string
  status: string
  kategori_nama: string
  unit_nama: string
  lokasi_string: string
  is_dipinjam: boolean
}

export interface BoksLaporanGroup {
  boks_id: string
  nomor_boks: string
  status_boks: 'Aktif' | 'Penuh'
  persentase_terisi: number
  total_lembar?: number
  kapasitas_maks_lembar?: number
  rak_id: string
  rak_nama: string
  ruangan_nama: string
  gedung_nama: string
  dokumen_list: DokumenLaporanItem[]
}

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser()

    if (authErr || !user) {
      return NextResponse.json({ error: 'Akses Ditolak: Anda belum masuk.' }, { status: 401 })
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('id, nama_lengkap, role, unit_id')
      .eq('id', user.id)
      .single()

    if (!profile) {
      return NextResponse.json({ error: 'Profil pengguna tidak ditemukan.' }, { status: 404 })
    }

    const { searchParams } = new URL(request.url)
    const gedungId = searchParams.get('gedung_id') || ''
    const ruanganId = searchParams.get('ruangan_id') || ''
    const rakId = searchParams.get('rak_id') || ''
    const statusFilter = searchParams.get('status') || 'semua' // semua | aktif | inaktif | dipinjam
    const unitIdFilter = searchParams.get('unit_id') || ''

    const admin = createAdminClient()

    // 1. Ambil data master lokasi hierarki (Gedung, Ruangan, Rak)
    const { data: allLokasi } = await admin
      .from('lokasi')
      .select('id, nama, tingkat, parent_id, kode, status')
      .order('nama', { ascending: true })

    const lokasiList = allLokasi || []
    const lokasiMap = new Map(lokasiList.map((l) => [l.id, l]))

    // Cari seluruh Rak yang sesuai filter lokasi
    let targetRakIds: string[] = []
    if (rakId) {
      targetRakIds = [rakId]
    } else if (ruanganId) {
      targetRakIds = lokasiList
        .filter((l) => l.tingkat === 'Rak' && l.parent_id === ruanganId)
        .map((l) => l.id)
    } else if (gedungId) {
      const childRuangans = new Set(
        lokasiList.filter((l) => l.tingkat === 'Ruangan' && l.parent_id === gedungId).map((l) => l.id)
      )
      targetRakIds = lokasiList
        .filter((l) => l.tingkat === 'Rak' && l.parent_id && childRuangans.has(l.parent_id))
        .map((l) => l.id)
    } else {
      targetRakIds = lokasiList.filter((l) => l.tingkat === 'Rak').map((l) => l.id)
    }

    // 2. Ambil master box yang berada di rak terpilih
    const fetchBoks = async (withKapasitas: boolean) => {
      const cols = withKapasitas
        ? 'id, nomor_boks, status, rak_id, kapasitas_maks_lembar'
        : 'id, nomor_boks, status, rak_id'
      let q = admin
        .from('boks')
        .select(cols)
        .order('nomor_boks', { ascending: true })
      if (targetRakIds.length > 0) {
        q = q.in('rak_id', targetRakIds)
      }
      return q
    }

    const firstBoksRes = await fetchBoks(true)
    let rawBoksList: any[] | null = firstBoksRes.data as any[] | null
    let boksErr = firstBoksRes.error
    if (boksErr && boksErr.message?.includes('kapasitas_maks_lembar')) {
      const fb = await fetchBoks(false)
      rawBoksList = fb.data as any[] | null
      boksErr = fb.error
    }
    if (boksErr) throw boksErr

    const boksItems = rawBoksList || []
    const boksMap = new Map<string, any>(boksItems.map((b) => [b.id, b]))

    // 3. Query dokumen
    let docQuery = admin
      .from('dokumen')
      .select(`
        id,
        kode_arsip,
        nomor_dokumen,
        nomor_ppl,
        judul,
        jumlah_halaman,
        tanggal_dokumen,
        status,
        boks_id,
        unit_id,
        lokasi_saat_ini,
        kategori_dokumen:kategori_id ( nama ),
        unit_organisasi:unit_id ( nama ),
        dokumen_boks ( boks_id, urutan, jumlah_lembar )
      `)
      .order('created_at', { ascending: false })

    // Filter unit jika bukan superadmin (terikat unit sendiri)
    if (profile.role !== 'superadmin') {
      if (profile.unit_id) {
        docQuery = docQuery.eq('unit_id', profile.unit_id)
      }
    } else if (unitIdFilter) {
      docQuery = docQuery.eq('unit_id', unitIdFilter)
    }

    // Filter status dokumen
    if (statusFilter === 'aktif') {
      docQuery = docQuery.eq('status', 'aktif')
    } else if (statusFilter === 'inaktif') {
      docQuery = docQuery.eq('status', 'inaktif')
    }

    const { data: rawDocs, error: docErr } = await docQuery
    if (docErr) throw docErr

    // 4. Periksa peminjaman aktif untuk status 'dipinjam'
    const { data: peminjamanAktif } = await admin
      .from('peminjaman')
      .select('dokumen_id')
      .in('status_pinjam', ['Disetujui', 'Dipinjam', 'Menunggu persetujuan'])

    const dipinjamDocIds = new Set((peminjamanAktif || []).map((p) => p.dokumen_id))

    // 5. Kelompokkan dokumen ke dalam box
    const boksGroupMap = new Map<string, BoksLaporanGroup>()

    // Inisialisasi grup untuk setiap box yang masuk filter rak
    boksItems.forEach((b: any) => {
      const rak = lokasiMap.get(b.rak_id)
      const ruangan = rak?.parent_id ? lokasiMap.get(rak.parent_id) : undefined
      const gedung = ruangan?.parent_id ? lokasiMap.get(ruangan.parent_id) : undefined

      boksGroupMap.set(b.id, {
        boks_id: b.id,
        nomor_boks: b.nomor_boks || 'Tanpa Nomor',
        status_boks: (b.status as any) || 'Aktif',
        persentase_terisi: b.status === 'Penuh' ? 100 : 0,
        total_lembar: 0,
        kapasitas_maks_lembar: typeof b.kapasitas_maks_lembar === 'number' && b.kapasitas_maks_lembar > 0 ? b.kapasitas_maks_lembar : 500,
        rak_id: b.rak_id,
        rak_nama: rak?.nama || 'Rak Tidak Diketahui',
        ruangan_nama: ruangan?.nama || 'Ruangan Arsip',
        gedung_nama: gedung?.nama || 'Gedung Utama',
        dokumen_list: [],
      })
    })

    // Masukkan dokumen ke dalam box-box terkait
    let totalDokumenMatch = 0
    let totalLembarMatch = 0

    ;(rawDocs || []).forEach((doc: any) => {
      const isDipinjam = dipinjamDocIds.has(doc.id)

      // Jika filter khusus 'dipinjam', skip jika tidak sedang dipinjam
      if (statusFilter === 'dipinjam' && !isDipinjam) {
        return
      }

      const parts = (doc.kode_arsip || '').split('_')
      const paymentNumber = doc.nomor_ppl || doc.nomor_dokumen || (parts.length >= 3 ? parts[2] : '-')
      const unitNama = (doc.unit_organisasi as any)?.nama || 'Unit Kerja'
      const kategoriNama = (doc.kategori_dokumen as any)?.nama || 'Umum'
      const hal = doc.jumlah_halaman || 1

      const docItem: DokumenLaporanItem = {
        id: doc.id,
        kode_arsip: doc.kode_arsip,
        nomor_payment: paymentNumber,
        judul: doc.judul,
        jumlah_halaman: hal,
        tanggal_dokumen: doc.tanggal_dokumen,
        status: doc.status,
        kategori_nama: kategoriNama,
        unit_nama: unitNama,
        lokasi_string: doc.lokasi_saat_ini || '-',
        is_dipinjam: isDipinjam,
      }

      // Cari box dokumen (bisa lewat relasi dokumen_boks atau boks_id)
      const targetBoksIds = new Set<string>()
      if (doc.dokumen_boks && Array.isArray(doc.dokumen_boks) && doc.dokumen_boks.length > 0) {
        doc.dokumen_boks.forEach((db: any) => {
          if (db.boks_id) targetBoksIds.add(db.boks_id)
        })
      }
      if (doc.boks_id) {
        targetBoksIds.add(doc.boks_id)
      }

      // Masukkan ke grup box yang sesuai
      let inserted = false
      targetBoksIds.forEach((bid) => {
        if (boksGroupMap.has(bid)) {
          boksGroupMap.get(bid)!.dokumen_list.push(docItem)
          inserted = true
        }
      })

      // Jika dokumen belum teralokasi ke box yang ada di filter, namun filter rak/ruangan/gedung tidak ditentukan
      if (!inserted && !rakId && !ruanganId && !gedungId) {
        const unassignedKey = 'unassigned'
        if (!boksGroupMap.has(unassignedKey)) {
          boksGroupMap.set(unassignedKey, {
            boks_id: unassignedKey,
            nomor_boks: 'Belum Masuk Box',
            status_boks: 'Aktif',
            persentase_terisi: 0,
            rak_id: '',
            rak_nama: 'Belum Ditentukan',
            ruangan_nama: '-',
            gedung_nama: '-',
            dokumen_list: [],
          })
        }
        boksGroupMap.get(unassignedKey)!.dokumen_list.push(docItem)
        inserted = true
      }

      if (inserted) {
        totalDokumenMatch += 1
        totalLembarMatch += hal
      }
    })

    // Hitung total lembar & persentase terisi untuk seluruh box
    const allBoks = Array.from(boksGroupMap.values()).map((bg) => {
      const totalLembar = bg.dokumen_list.reduce((sum, d) => sum + (d.jumlah_halaman || 1), 0)
      const maks = bg.kapasitas_maks_lembar || 500
      const pct = bg.status_boks === 'Penuh' ? 100 : Math.min(100, Math.round((totalLembar / maks) * 100))
      return {
        ...bg,
        total_lembar: totalLembar,
        kapasitas_maks_lembar: maks,
        persentase_terisi: pct,
      }
    })

    // Saring boks: tampilkan box yang terdaftar dalam filter rak terpilih
    const boksGroups = allBoks.filter(
      (bg) => bg.dokumen_list.length > 0 || (rakId && bg.rak_id === rakId)
    )

    // Hitung total kapasitas & terisi
    const totalBoks = allBoks.length
    const totalKapasitas = totalBoks
    const totalTerisi = allBoks.filter((b) => b.status_boks === 'Penuh').length
    const persentaseOkupansi = totalBoks > 0 ? Math.min(100, Math.round((totalTerisi / totalBoks) * 100)) : 0

    return NextResponse.json({
      success: true,
      data: {
        filterTerpilih: {
          gedungId,
          ruanganId,
          rakId,
          statusFilter,
          unitIdFilter,
        },
        statistik: {
          totalBoks,
          totalDokumen: totalDokumenMatch,
          totalLembar: totalLembarMatch,
          totalKapasitasLembar: totalKapasitas,
          totalTerisiLembar: totalTerisi,
          persentaseOkupansi,
        },
        boksGroups,
        allBoks,
      },
    })
  } catch (err: any) {
    console.error('Error GET /api/laporan:', err)
    return NextResponse.json(
      { error: err.message || 'Gagal menyusun laporan rekapitulasi arsip.' },
      { status: 500 }
    )
  }
}

