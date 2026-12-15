'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  Archive,
  ArrowRight,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Search,
  Sparkles,
  UploadCloud,
} from 'lucide-react'

interface LokasiRow {
  id: string
  kode?: string
  nama: string
  tingkat: 'Gedung' | 'Ruangan' | 'Rak'
  status?: 'Aktif' | 'Nonaktif'
  parent_id: string | null
  kapasitas_boks?: number
}

interface BoksRow {
  id: string
  nomor_boks: string
  rak_id: string
  status?: string
  jumlah_lembar_terisi?: number
  kapasitas_maks_lembar?: number
}

export interface RekomendasiRakItem {
  rakId: string
  rakNama: string
  ruanganId: string
  ruanganNama: string
  gedungId: string
  gedungNama: string
  lokasiString: string
  terisiBoks: number
  kapasitasBoks: number
  sisaBoks: number
  persenTerpakai: number
  status: 'kosong' | 'tersedia' | 'hampir_penuh' | 'penuh'
  isInaktif: boolean
}

function hitungRekomendasiRak(
  lokasiList: LokasiRow[],
  boksList: BoksRow[],
  excludeInaktif: boolean
): RekomendasiRakItem[] {
  const byId = new Map<string, LokasiRow>()
  for (const l of lokasiList) byId.set(l.id, l)

  const boksCountByRak = new Map<string, number>()
  for (const b of boksList) {
    if (!b.rak_id) continue
    boksCountByRak.set(b.rak_id, (boksCountByRak.get(b.rak_id) || 0) + 1)
  }

  const raks = lokasiList.filter((l) => l.tingkat === 'Rak' && l.status !== 'Nonaktif')
  const items: RekomendasiRakItem[] = []

  for (const rak of raks) {
    const ruangan = rak.parent_id ? byId.get(rak.parent_id) : undefined
    const gedung = ruangan?.parent_id ? byId.get(ruangan.parent_id) : undefined
    if (!ruangan || !gedung) continue
    if (ruangan.status === 'Nonaktif' || gedung.status === 'Nonaktif') continue

    const gabungan = `${gedung.nama} ${ruangan.nama} ${rak.nama}`.toLowerCase()
    const isInaktif = gabungan.includes('inaktif') || gabungan.includes('record')
    if (excludeInaktif && isInaktif) continue

    const terisiBoks = boksCountByRak.get(rak.id) || 0
    const kapasitasBoks = Math.max(terisiBoks, Number(rak.kapasitas_boks) || 5)
    const sisaBoks = Math.max(0, kapasitasBoks - terisiBoks)
    const persenTerpakai = Math.min(100, Math.round((terisiBoks / Math.max(1, kapasitasBoks)) * 100))

    let status: RekomendasiRakItem['status'] = 'tersedia'
    if (persenTerpakai >= 100 || sisaBoks === 0) status = 'penuh'
    else if (persenTerpakai >= 80 || (kapasitasBoks >= 3 && sisaBoks <= 1)) status = 'hampir_penuh'
    else if (terisiBoks === 0) status = 'kosong'

    items.push({
      rakId: rak.id,
      rakNama: rak.nama,
      ruanganId: ruangan.id,
      ruanganNama: ruangan.nama,
      gedungId: gedung.id,
      gedungNama: gedung.nama,
      lokasiString: `${gedung.nama} > ${ruangan.nama} > ${rak.nama}`,
      terisiBoks,
      kapasitasBoks,
      sisaBoks,
      persenTerpakai,
      status,
      isInaktif,
    })
  }

  // Urutkan: rak siap pakai paling longgar dulu (persen terpakai terkecil, sisa box terbanyak)
  items.sort((a, b) => {
    if (a.persenTerpakai !== b.persenTerpakai) return a.persenTerpakai - b.persenTerpakai
    if (a.sisaBoks !== b.sisaBoks) return b.sisaBoks - a.sisaBoks
    return a.rakNama.localeCompare(b.rakNama, 'id')
  })

  return items
}

interface RekomendasiRakPanelProps {
  /** Sembunyikan gedung/ruangan Inaktif (mis. untuk PIC Aktif) */
  excludeInaktif?: boolean
  /** Tampilkan tombol Upload langsung ke rak ini */
  canUpload?: boolean
  /** Tampilkan tombol Penyimpanan Fisik langsung ke rak ini */
  canSimpanFisik?: boolean
  /** Default terbuka atau ringkas */
  defaultExpanded?: boolean
}

export function RekomendasiRakPanel({
  excludeInaktif = false,
  canUpload = false,
  canSimpanFisik = false,
  defaultExpanded = false,
}: RekomendasiRakPanelProps) {
  const [items, setItems] = useState<RekomendasiRakItem[]>([])
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [search, setSearch] = useState('')
  const [filterStatus, setFilterStatus] = useState<'semua' | 'kosong' | 'tersedia'>('semua')

  useEffect(() => {
    let active = true
    async function load() {
      try {
        setLoading(true)
        const [lokRes, boksRes] = await Promise.all([
          fetch('/api/lokasi?status=Aktif'),
          fetch('/api/boks'),
        ])
        const lokJson = await lokRes.json()
        const boksJson = await boksRes.json()
        if (!active) return
        const rawLokasi: LokasiRow[] = Array.isArray(lokJson.raw) ? lokJson.raw : []
        const rawBoks: BoksRow[] = Array.isArray(boksJson.data) ? boksJson.data : []
        setItems(hitungRekomendasiRak(rawLokasi, rawBoks, excludeInaktif))
      } catch {
        if (active) setItems([])
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [excludeInaktif])

  const rakSiap = useMemo(() => items.filter((r) => r.status !== 'penuh'), [items])
  const rakUtama = rakSiap[0] || null

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rakSiap.filter((r) => {
      if (filterStatus === 'kosong' && r.terisiBoks !== 0) return false
      if (filterStatus === 'tersedia' && r.terisiBoks === 0) return false
      if (!q) return true
      return (
        r.rakNama.toLowerCase().includes(q) ||
        r.ruanganNama.toLowerCase().includes(q) ||
        r.gedungNama.toLowerCase().includes(q)
      )
    })
  }, [rakSiap, search, filterStatus])

  if (!loading && items.length === 0) return null

  return (
    <div className="rounded-xl border border-[#BAE6FD] bg-[#F8FBFE] shadow-2xs overflow-hidden">
      {/* Bar Ringkas: langsung kelihatan rekomendasi teratas tanpa perlu buka Master Lokasi */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between px-4 py-3.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E0F2FE] text-[#0284C7]">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-[#0F172A]">Rekomendasi Rak Penyimpanan</h2>
              {!loading && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3 w-3" />
                  {rakSiap.length} Rak Siap Diisi
                </span>
              )}
            </div>
            {loading ? (
              <p className="mt-0.5 text-xs text-[#64748B] flex items-center gap-1.5">
                <Loader2 className="h-3 w-3 animate-spin text-[#0284C7]" />
                Menghitung ketersediaan rak fisik...
              </p>
            ) : rakUtama ? (
              <p className="mt-0.5 text-xs text-[#475569]">
                Prioritas saat ini:{' '}
                <strong className="text-[#0F172A]">{rakUtama.lokasiString}</strong>{' '}
                <span className="font-mono text-[11px] text-emerald-700 font-semibold">
                  (Sisa {rakUtama.sisaBoks} dari {rakUtama.kapasitasBoks} box)
                </span>
                {' '}— tidak perlu membuka Master Lokasi sebelum menyimpan.
              </p>
            ) : (
              <p className="mt-0.5 text-xs text-amber-700">
                Seluruh rak saat ini penuh. Ajukan penambahan rak baru atau hubungi Superadmin.
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {rakUtama && canUpload && (
            <Link
              href={`/dokumen/upload?rak_id=${encodeURIComponent(rakUtama.rakId)}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0284C7] px-3 text-xs font-semibold text-white hover:bg-[#0369A1] transition-colors"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              <span>Upload ke {rakUtama.rakNama}</span>
            </Link>
          )}
          {rakUtama && canSimpanFisik && (
            <Link
              href={`/serah-terima?rak_id=${encodeURIComponent(rakUtama.rakId)}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-white px-3 text-xs font-semibold text-[#0369A1] hover:bg-[#E0F2FE] transition-colors"
            >
              <Archive className="h-3.5 w-3.5" />
              <span>Simpan Fisik</span>
            </Link>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold text-[#334155] hover:bg-[#F1F5F9] cursor-pointer transition-colors"
          >
            <span>{expanded ? 'Tutup Daftar Rak' : 'Lihat Semua Rak'}</span>
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Daftar Detail Rak Siap Diisi (Collapsible) */}
      {expanded && !loading && (
        <div className="border-t border-[#BAE6FD]/80 bg-white px-4 py-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari gedung, ruangan, atau rak..."
                className="w-full h-8 pl-8 pr-3 text-xs border border-[#CBD5E1] rounded-lg bg-[#F8FAFC] focus:bg-white focus:outline-none focus:border-[#0284C7]"
              />
            </div>
            <div className="inline-flex rounded-lg bg-[#F1F5F9] p-0.5 text-[11px] font-semibold">
              {(
                [
                  { id: 'semua', label: `Semua (${rakSiap.length})` },
                  { id: 'kosong', label: 'Kosong' },
                  { id: 'tersedia', label: 'Terisi Sebagian' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterStatus(tab.id)}
                  className={`rounded-md px-2.5 py-1 transition-all cursor-pointer ${
                    filterStatus === tab.id
                      ? 'bg-white text-[#0F172A] shadow-2xs'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <p className="text-xs text-[#64748B] py-3 text-center bg-[#F8FAFC] rounded-lg border border-[#E2E8F0]">
              Tidak ada rak yang cocok dengan filter tersebut.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {filtered.slice(0, 9).map((rak, idx) => (
                <div
                  key={rak.rakId}
                  className={`rounded-lg border p-3 transition-colors ${
                    idx === 0 && !search && filterStatus === 'semua'
                      ? 'border-emerald-300 bg-emerald-50/40'
                      : 'border-[#E2E8F0] bg-[#FAFBFD] hover:border-[#38BDF8]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-[#0F172A] truncate">{rak.rakNama}</span>
                        {idx === 0 && !search && filterStatus === 'semua' && (
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-800">
                            Utama
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#64748B] truncate mt-0.5">
                        {rak.gedungNama} &rarr; {rak.ruanganNama}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        rak.status === 'kosong'
                          ? 'bg-emerald-100 text-emerald-800'
                          : rak.status === 'hampir_penuh'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-sky-100 text-sky-800'
                      }`}
                    >
                      {rak.status === 'kosong' ? 'Kosong' : `Sisa ${rak.sisaBoks} box`}
                    </span>
                  </div>

                  {/* Progress kapasitas box */}
                  <div className="mt-2.5 space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-[#475569] font-mono">
                      <span className="flex items-center gap-1">
                        <Box className="h-3 w-3 text-[#0284C7]" />
                        {rak.terisiBoks}/{rak.kapasitasBoks} box
                      </span>
                      <span>{rak.persenTerpakai}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          rak.persenTerpakai >= 80
                            ? 'bg-amber-500'
                            : rak.persenTerpakai > 0
                              ? 'bg-[#0284C7]'
                              : 'bg-emerald-500'
                        }`}
                        style={{ width: `${Math.max(rak.terisiBoks > 0 ? 8 : 0, rak.persenTerpakai)}%` }}
                      />
                    </div>
                  </div>

                  {(canUpload || canSimpanFisik) && (
                    <div className="mt-2.5 pt-2 border-t border-[#E2E8F0]/80 flex items-center justify-between gap-2">
                      {canUpload ? (
                        <Link
                          href={`/dokumen/upload?rak_id=${encodeURIComponent(rak.rakId)}`}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0284C7] hover:underline"
                        >
                          <span>Upload ke Rak Ini</span>
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                      ) : (
                        <span />
                      )}
                      {canSimpanFisik && (
                        <Link
                          href={`/serah-terima?rak_id=${encodeURIComponent(rak.rakId)}`}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#475569] hover:text-[#0F172A]"
                        >
                          <span>Simpan Fisik</span>
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

