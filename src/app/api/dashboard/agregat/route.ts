import { NextResponse } from 'next/server'
import { requireLogin } from '@/lib/server-admin'

export const dynamic = 'force-dynamic'

/**
 * GET /api/dashboard/agregat
 *
 * Agregasi KPI + tren tahunan dashboard di server (Rekaman 1 poin 6).
 * Sebelumnya angka dihitung klien dari query dokumen tanpa limit, yang
 * terpotong diam-diam oleh batas baris PostgREST saat data membesar.
 * Di sini baris ringan diambil berhalaman sampai habis di server, lalu
 * dihitung persis: total per status, akan kadaluarsa <= 90 hari, jumlah
 * boks unik per kelompok status, total inaktif global, dan tren 4 tahun.
 *
 * Cakupan data sama persis dengan query dashboard sebelumnya:
 * - pic_aktif / atasan_aktif: dokumen unitnya atau miliknya sendiri
 * - pic_inaktif / atasan_inaktif: dokumen inaktif
 * - staff: dokumen aktif + inaktif
 * - superadmin: semua
 */

const UKURAN_HALAMAN = 1000

interface BarisDokumen {
  id: string
  status: string
  boks_id: string | null
  jumlah_halaman: number | null
  created_at: string | null
  tanggal_kadaluarsa: string | null
}

async function ambilSemua<T>(
  buatQuery: (
    dari: number,
    sampai: number
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const hasil: T[] = []
  for (let dari = 0; ; dari += UKURAN_HALAMAN) {
    const { data, error } = await buatQuery(dari, dari + UKURAN_HALAMAN - 1)
    if (error) throw new Error(error.message)
    hasil.push(...(data || []))
    if (!data || data.length < UKURAN_HALAMAN) break
  }
  return hasil
}

export async function GET() {
  try {
    const auth = await requireLogin()
    if ('error' in auth) return auth.error
    const { user, profile, admin } = auth
    const role = profile?.role || 'staff'
    const isInaktifRole = role === 'pic_inaktif' || role === 'atasan_inaktif'

    // Dokumen dalam cakupan peran (kolom ringan saja).
    const dokumen = await ambilSemua<BarisDokumen>((dari, sampai) => {
      let query = admin
        .from('dokumen')
        .select('id, status, boks_id, jumlah_halaman, created_at, tanggal_kadaluarsa')
        .order('id', { ascending: true })
        .range(dari, sampai)
      if (role === 'pic_aktif' || role === 'atasan_aktif') {
        query = profile?.unit_id
          ? query.or(`unit_id.eq.${profile.unit_id},pemilik_id.eq.${user.id}`)
          : query.eq('pemilik_id', user.id)
      } else if (isInaktifRole) {
        query = query.eq('status', 'inaktif')
      } else if (role === 'staff') {
        query = query.in('status', ['aktif', 'inaktif'])
      }
      return query as PromiseLike<{
        data: BarisDokumen[] | null
        error: { message: string } | null
      }>
    })

    // Dokumen inaktif global untuk kartu Gudang Inaktif.
    const inaktifGlobal = await ambilSemua<BarisDokumen>((dari, sampai) =>
      admin
        .from('dokumen')
        .select('id, status, boks_id, jumlah_halaman, created_at, tanggal_kadaluarsa')
        .eq('status', 'inaktif')
        .order('id', { ascending: true })
        .range(dari, sampai) as PromiseLike<{
        data: BarisDokumen[] | null
        error: { message: string } | null
      }>
    )

    // Relasi dokumen_boks untuk menghitung boks unik per kelompok.
    const relasi = await ambilSemua<{ dokumen_id: string; boks_id: string }>((dari, sampai) =>
      admin
        .from('dokumen_boks')
        .select('dokumen_id, boks_id')
        .order('id', { ascending: true })
        .range(dari, sampai) as PromiseLike<{
        data: { dokumen_id: string; boks_id: string }[] | null
        error: { message: string } | null
      }>
    )
    const boksPerDokumen = new Map<string, Set<string>>()
    for (const r of relasi) {
      if (!boksPerDokumen.has(r.dokumen_id)) boksPerDokumen.set(r.dokumen_id, new Set())
      boksPerDokumen.get(r.dokumen_id)!.add(r.boks_id)
    }
    const hitungBoksUnik = (docs: BarisDokumen[]) => {
      const set = new Set<string>()
      for (const d of docs) {
        const dariRelasi = boksPerDokumen.get(d.id)
        if (dariRelasi && dariRelasi.size > 0) {
          dariRelasi.forEach((id) => set.add(id))
        } else if (d.boks_id) {
          set.add(d.boks_id)
        }
      }
      return set.size
    }

    const batasKadaluarsa = Date.now() + 90 * 86_400_000
    const perStatus = (status: string) => dokumen.filter((d) => d.status === status)
    const aktif = perStatus('aktif')
    const menunggu = perStatus('menunggu_persetujuan')
    const dibatalkan = perStatus('dibatalkan')
    const akanKadaluarsa = aktif.filter(
      (d) => d.tanggal_kadaluarsa && new Date(d.tanggal_kadaluarsa).getTime() <= batasKadaluarsa
    )

    // Tren tahunan 4 tahun terakhir, dasar tanggal sama seperti klien:
    // peran inaktif memakai tanggal_kadaluarsa (jatuh tempo inaktif),
    // peran lain memakai created_at (berkas masuk).
    const tahunIni = new Date().getFullYear()
    const trenMap = new Map<
      number,
      {
        berkas: number
        boks: Set<string>
        inaktif: number
        aktif: number
        menunggu: number
        lembar: number
      }
    >()
    for (let y = tahunIni - 3; y <= tahunIni; y++) {
      trenMap.set(y, { berkas: 0, boks: new Set(), inaktif: 0, aktif: 0, menunggu: 0, lembar: 0 })
    }
    for (const d of dokumen) {
      const acuan = isInaktifRole ? d.tanggal_kadaluarsa || d.created_at : d.created_at
      if (acuan) {
        const y = new Date(acuan).getFullYear()
        const entry = trenMap.get(y)
        if (entry) {
          entry.berkas += 1
          entry.lembar += Number(d.jumlah_halaman) || 0
          if (d.status === 'aktif') entry.aktif += 1
          if (d.status === 'menunggu_persetujuan') entry.menunggu += 1
          const dariRelasi = boksPerDokumen.get(d.id)
          if (dariRelasi && dariRelasi.size > 0) {
            dariRelasi.forEach((id) => entry.boks.add(id))
          } else if (d.boks_id) {
            entry.boks.add(d.boks_id)
          }
        }
      }
      if (d.status === 'inaktif' && d.tanggal_kadaluarsa) {
        const entry = trenMap.get(new Date(d.tanggal_kadaluarsa).getFullYear())
        if (entry) entry.inaktif += 1
      }
    }

    // Peran inaktif: tren inaktif juga menghitung catatan peminjaman,
    // sama seperti perhitungan klien sebelumnya.
    if (isInaktifRole) {
      const peminjaman = await ambilSemua<{
        tanggal_pinjam: string | null
        created_at: string | null
      }>((dari, sampai) =>
        admin
          .from('peminjaman')
          .select('tanggal_pinjam, created_at')
          .order('id', { ascending: true })
          .range(dari, sampai) as PromiseLike<{
          data: { tanggal_pinjam: string | null; created_at: string | null }[] | null
          error: { message: string } | null
        }>
      )
      for (const p of peminjaman) {
        const acuan = p.tanggal_pinjam || p.created_at
        if (!acuan) continue
        const entry = trenMap.get(new Date(acuan).getFullYear())
        if (entry) entry.inaktif += 1
      }
    }

    return NextResponse.json({
      success: true,
      kpi: {
        totalAktif: aktif.length,
        totalAktifBoks: hitungBoksUnik(aktif),
        totalMenunggu: menunggu.length,
        totalMenungguBoks: hitungBoksUnik(menunggu),
        totalAkanKadaluarsa: akanKadaluarsa.length,
        totalAkanKadaluarsaBoks: hitungBoksUnik(akanKadaluarsa),
        totalDibatalkan: dibatalkan.length,
        totalDibatalkanBoks: hitungBoksUnik(dibatalkan),
        totalInaktif: isInaktifRole ? dokumen.length || inaktifGlobal.length : inaktifGlobal.length,
        totalInaktifBoks: isInaktifRole
          ? hitungBoksUnik(dokumen) || hitungBoksUnik(inaktifGlobal)
          : hitungBoksUnik(inaktifGlobal),
        totalArsipTersedia: dokumen.filter((d) => d.status === 'aktif' || d.status === 'inaktif')
          .length,
      },
      tren: Array.from(trenMap.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([tahun, v]) => ({
          tahun: tahun.toString(),
          berkas: v.berkas,
          boks: v.boks.size,
          inaktif: v.inaktif,
          aktif: v.aktif,
          menunggu: v.menunggu,
          lembar: v.lembar,
        })),
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
