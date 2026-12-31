'use client'

import React, { useState, useEffect, useCallback, useMemo, useRef, Suspense } from 'react'
import { AppLayout, useAppUser } from '@/components/layout/app-layout'
import {
  FileSpreadsheet,
  Filter,
  Archive,
  Loader2,
  AlertTriangle,
  Search,
  RefreshCw,
  ArrowUpDown,
  X,
  LayoutGrid,
  Table2,
} from 'lucide-react'
import { BoksLaporanGroup, DokumenLaporanItem } from '@/app/api/laporan/route'
import { StampBadge } from '@/components/ui/stamp-badge'
import { VisualisasiBoks } from '@/components/laporan/visualisasi-boks'
import { AnimatePresence, motion } from 'motion/react'

interface LokasiRawItem {
  id: string
  nama: string
  tingkat: 'Gedung' | 'Ruangan' | 'Rak'
  parent_id: string | null
  status?: string
}

interface FlatLaporanRow extends DokumenLaporanItem {
  boks_id: string
  nomor_boks: string
  status_boks: 'Aktif' | 'Penuh'
  rak_nama: string
  ruangan_nama: string
  gedung_nama: string
}

function parseKodeParts(kodeArsip: string, nomorPaymentFallback: string) {
  const parts = (kodeArsip || '').split('_')
  if (parts.length === 4) {
    return {
      tahun: parts[0],
      kodePerusahaan: parts[1],
      noPayment: parts[2] || nomorPaymentFallback || '-',
      docVoucher: parts[3] || '-',
      isStructured: true,
    }
  }
  return {
    tahun: '-',
    kodePerusahaan: '-',
    noPayment: nomorPaymentFallback || kodeArsip || '-',
    docVoucher: '-',
    isStructured: false,
  }
}

type HeaderFilterCol = 'lokasi' | 'kategori' | 'status' | null

function LaporanContent() {
  const { role } = useAppUser()
  const [laporanView, setLaporanView] = useState<'tabel' | 'visualisasi'>('tabel')

  // Master Data Lokasi
  const [allLokasi, setAllLokasi] = useState<LokasiRawItem[]>([])

  // Filter Berjenjang Lokasi & Status
  const [selectedGedungId, setSelectedGedungId] = useState<string>('')
  const [selectedRuanganId, setSelectedRuanganId] = useState<string>('')
  const [selectedRakId, setSelectedRakId] = useState<string>('')
  const [selectedBox, setSelectedBox] = useState<string>('semua')
  const [selectedKategori, setSelectedKategori] = useState<string>('semua')
  const [selectedStatus, setSelectedStatus] = useState<'semua' | 'aktif' | 'inaktif' | 'dipinjam'>('semua')
  const [sortLembar, setSortLembar] = useState<'none' | 'desc' | 'asc'>('none')
  const [searchDocQuery, setSearchDocQuery] = useState<string>('')

  // Dropdown filter di header tabel
  const [openFilterCol, setOpenFilterCol] = useState<HeaderFilterCol>(null)
  const [filterPos, setFilterPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 })
  const filterPopoverRef = useRef<HTMLDivElement | null>(null)

  // Data Laporan State
  const [boksGroups, setBoksGroups] = useState<BoksLaporanGroup[]>([])
  const [allBoks, setAllBoks] = useState<BoksLaporanGroup[]>([])
  const [loadingData, setLoadingData] = useState(false)
  const [exportingExcel, setExportingExcel] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)

  // Tutup popover filter saat klik di luar
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('[data-header-filter-btn="true"]')) return
      if (filterPopoverRef.current && !filterPopoverRef.current.contains(e.target as Node)) {
        setOpenFilterCol(null)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [])

  const toggleHeaderFilter = (col: Exclude<HeaderFilterCol, null>, e: React.MouseEvent<HTMLButtonElement>) => {
    if (openFilterCol === col) {
      setOpenFilterCol(null)
      return
    }
    const rect = e.currentTarget.getBoundingClientRect()
    const popoverWidth = col === 'lokasi' ? 270 : 210
    const left = Math.min(Math.max(12, rect.left), window.innerWidth - popoverWidth - 12)
    setFilterPos({ top: rect.bottom + 6, left })
    setOpenFilterCol(col)
  }

  // Load Master Lokasi
  useEffect(() => {
    async function loadMaster() {
      try {
        const resLokasi = await fetch('/api/lokasi?status=Aktif')
        const jsonLokasi = await resLokasi.json()
        if (resLokasi.ok) {
          const raw = jsonLokasi.allRaw || jsonLokasi.raw || []
          setAllLokasi(raw.filter((l: LokasiRawItem) => !l.status || l.status === 'Aktif'))
        }
      } catch (err) {
        console.error('Gagal memuat master lokasi:', err)
      }
    }
    loadMaster()
  }, [])

  const gedungOptions = useMemo(() => allLokasi.filter((l) => l.tingkat === 'Gedung'), [allLokasi])
  const ruanganOptions = useMemo(
    () => (selectedGedungId ? allLokasi.filter((l) => l.tingkat === 'Ruangan' && l.parent_id === selectedGedungId) : []),
    [allLokasi, selectedGedungId]
  )
  const rakOptions = useMemo(
    () => (selectedRuanganId ? allLokasi.filter((l) => l.tingkat === 'Rak' && l.parent_id === selectedRuanganId) : []),
    [allLokasi, selectedRuanganId]
  )

  const lokasiLabel = useMemo(() => {
    const g = allLokasi.find((l) => l.id === selectedGedungId)
    const r = allLokasi.find((l) => l.id === selectedRuanganId)
    const k = allLokasi.find((l) => l.id === selectedRakId)
    if (g && r && k) return `${g.nama} > ${r.nama} > ${k.nama}`
    if (g && r) return `${g.nama} > ${r.nama}`
    if (g) return g.nama
    return 'Semua Lokasi'
  }, [allLokasi, selectedGedungId, selectedRuanganId, selectedRakId])

  // Fetch Data Laporan dari Server
  const fetchLaporanData = useCallback(async () => {
    try {
      setLoadingData(true)
      setFetchError(null)
      const params = new URLSearchParams()
      if (selectedGedungId) params.set('gedung_id', selectedGedungId)
      if (selectedRuanganId) params.set('ruangan_id', selectedRuanganId)
      if (selectedRakId) params.set('rak_id', selectedRakId)
      if (selectedStatus !== 'semua') params.set('status', selectedStatus)

      const res = await fetch(`/api/laporan?${params.toString()}`)
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal memuat rekapitulasi arsip.')
      setBoksGroups(json.data?.boksGroups || [])
      setAllBoks(json.data?.allBoks || json.data?.boksGroups || [])
    } catch (err: any) {
      console.error('Error load laporan:', err)
      setFetchError(err.message || 'Terjadi kesalahan sistem saat memuat laporan.')
    } finally {
      setLoadingData(false)
    }
  }, [selectedGedungId, selectedRuanganId, selectedRakId, selectedStatus])

  useEffect(() => {
    fetchLaporanData()
  }, [fetchLaporanData])

  // Ratakan dokumen per box menjadi baris tabel horizontal
  const allRows = useMemo<FlatLaporanRow[]>(() => {
    const rows: FlatLaporanRow[] = []
    for (const boks of boksGroups) {
      for (const doc of boks.dokumen_list) {
        rows.push({
          ...doc,
          boks_id: boks.boks_id,
          nomor_boks: boks.nomor_boks,
          status_boks: boks.status_boks,
          rak_nama: boks.rak_nama,
          ruangan_nama: boks.ruangan_nama,
          gedung_nama: boks.gedung_nama,
        })
      }
    }
    return rows
  }, [boksGroups])

  const boxOptions = useMemo(() => {
    const set = new Set<string>()
    for (const r of allRows) set.add(r.nomor_boks)
    return Array.from(set).sort()
  }, [allRows])

  const kategoriOptions = useMemo(() => {
    const set = new Set<string>()
    for (const r of allRows) {
      if (r.kategori_nama) set.add(r.kategori_nama)
    }
    return Array.from(set).sort()
  }, [allRows])

  // Terapkan filter lokal (box, kategori, pencarian, dan urut lembar)
  const filteredRows = useMemo(() => {
    const q = searchDocQuery.trim().toLowerCase()
    const list = allRows.filter((r) => {
      if (selectedBox !== 'semua' && r.nomor_boks !== selectedBox) return false
      if (selectedKategori !== 'semua' && r.kategori_nama !== selectedKategori) return false
      if (q) {
        const hit =
          r.kode_arsip.toLowerCase().includes(q) ||
          r.nomor_payment.toLowerCase().includes(q) ||
          r.judul.toLowerCase().includes(q) ||
          r.nomor_boks.toLowerCase().includes(q) ||
          r.kategori_nama.toLowerCase().includes(q)
        if (!hit) return false
      }
      return true
    })

    if (sortLembar === 'desc') {
      return [...list].sort((a, b) => (b.jumlah_halaman || 0) - (a.jumlah_halaman || 0))
    }
    if (sortLembar === 'asc') {
      return [...list].sort((a, b) => (a.jumlah_halaman || 0) - (b.jumlah_halaman || 0))
    }
    return list
  }, [allRows, selectedBox, selectedKategori, searchDocQuery, sortLembar])

  // Statistik ringkas mengikuti hasil filter tabel
  const summary = useMemo(() => {
    const boxSet = new Set<string>()
    let totalLembar = 0
    for (const r of filteredRows) {
      boxSet.add(r.boks_id)
      totalLembar += r.jumlah_halaman || 0
    }
    return {
      totalBox: boxSet.size,
      totalBerkas: filteredRows.length,
      totalLembar,
    }
  }, [filteredRows])

  const resetAllFilters = () => {
    setSelectedGedungId('')
    setSelectedRuanganId('')
    setSelectedRakId('')
    setSelectedBox('semua')
    setSelectedKategori('semua')
    setSelectedStatus('semua')
    setSortLembar('none')
    setSearchDocQuery('')
    setOpenFilterCol(null)
  }

  const hasActiveFilters =
    Boolean(selectedGedungId || selectedRuanganId || selectedRakId) ||
    selectedBox !== 'semua' ||
    selectedKategori !== 'semua' ||
    selectedStatus !== 'semua' ||
    sortLembar !== 'none' ||
    searchDocQuery.trim() !== ''

  // Ekspor Excel (.xlsx) rapi menyamping kiri-kanan
  const handleExportExcel = async () => {
    if (filteredRows.length === 0 || exportingExcel) return
    setExportingExcel(true)
    try {
      const { default: writeXlsxFile } = await import('write-excel-file/browser')
      const kolom: { judul: string; lebar: number; tengah?: boolean }[] = [
        { judul: 'No.', lebar: 6, tengah: true },
        { judul: 'Gedung', lebar: 16 },
        { judul: 'Ruangan', lebar: 24 },
        { judul: 'Rak', lebar: 16 },
        { judul: 'No. Box', lebar: 11, tengah: true },
        { judul: 'Status Box', lebar: 12, tengah: true },
        { judul: 'Tahun', lebar: 9, tengah: true },
        { judul: 'Kode Perusahaan', lebar: 16, tengah: true },
        { judul: 'No. Payment', lebar: 16, tengah: true },
        { judul: 'Doc Voucher', lebar: 16, tengah: true },
        { judul: 'Judul Dokumen', lebar: 40 },
        { judul: 'Kategori', lebar: 18 },
        { judul: 'Unit', lebar: 18 },
        { judul: 'Jumlah Lembar', lebar: 14, tengah: true },
        { judul: 'Tanggal Dokumen', lebar: 16, tengah: true },
        { judul: 'Status Arsip', lebar: 14, tengah: true },
      ]
      const garis = { borderStyle: 'thin' as const, borderColor: '#9CA3AF', wrap: true }
      const kepala = kolom.map((k) => ({
        ...garis,
        type: String,
        value: k.judul,
        fontWeight: 'bold' as const,
        backgroundColor: '#DBEAFE',
        align: 'center' as const,
        alignVertical: 'center' as const,
      }))

      const baris = filteredRows.map((row, idx) => {
        const tgl = row.tanggal_dokumen
          ? new Date(row.tanggal_dokumen).toLocaleDateString('en-GB', {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
            })
          : '-'
        const statusLabel = row.is_dipinjam
          ? 'Dipinjam'
          : row.status === 'aktif'
          ? 'Aktif'
          : row.status === 'inaktif'
          ? 'Inaktif'
          : row.status

        const parsed = parseKodeParts(row.kode_arsip, row.nomor_payment)
        const values: Array<string | number> = [
          idx + 1,
          row.gedung_nama || '-',
          row.ruangan_nama || '-',
          row.rak_nama || '-',
          `BOX ${row.nomor_boks}`,
          row.status_boks || 'Aktif',
          parsed.tahun,
          parsed.kodePerusahaan,
          parsed.noPayment,
          parsed.docVoucher,
          row.judul || '-',
          row.kategori_nama || '-',
          row.unit_nama || '-',
          row.jumlah_halaman || 0,
          tgl,
          statusLabel,
        ]

        return values.map((val, c) => {
          const gaya = {
            ...garis,
            align: kolom[c].tengah ? ('center' as const) : ('left' as const),
            alignVertical: 'top' as const,
          }
          return typeof val === 'number'
            ? { ...gaya, type: Number, value: val }
            : { ...gaya, type: String, value: val }
        })
      })

      const today = new Date().toISOString().slice(0, 10)
      await writeXlsxFile([kepala, ...baris], {
        columns: kolom.map((k) => ({ width: k.lebar })),
        sheet: 'Rekapitulasi Arsip',
        stickyRowsCount: 1,
        orientation: 'landscape',
      }).toFile(`rekapitulasi-arsip-${today}.xlsx`)
    } catch (err) {
      console.error('Gagal ekspor Excel laporan:', err)
    } finally {
      setExportingExcel(false)
    }
  }

  return (
    <div className="max-w-7xl mx-auto flex flex-col gap-4 lg:h-[calc(100vh-7.5rem)]">
      {/* Bagian Atas Freeze: Header + Pencarian + Kartu Ringkasan */}
      <div className="shrink-0 space-y-3">
        {/* Header & Tombol Ekspor Excel */}
        <div className="flex flex-col gap-3 rounded-2xl border border-[#CBD7E3] bg-white px-5 py-4 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-0.5">
            <h1 className="text-xl font-bold tracking-tight text-[#1F2333] sm:text-2xl">
              Laporan Rekapitulasi Arsip per Lokasi
            </h1>
            <p className="text-xs text-[#4B5163] sm:text-sm">
              Menampilkan rekapitulasi jumlah dan data arsip berdasarkan nomor boks serta lokasi penyimpanan fisik. Gunakan ikon filter pada tajuk kolom tabel untuk menyaring data atau ekspor laporan ke Excel.
            </p>
          </div>
          <div className="flex flex-wrap shrink-0 items-center gap-2">
            {/* Switcher Tabel Rekapitulasi vs Visualisasi Boks */}
            <div className="relative inline-flex items-center rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] p-0.5">
              {(
                [
                  { id: 'tabel', label: 'Tabel Rekapitulasi', icon: Table2 },
                  { id: 'visualisasi', label: 'Visualisasi Boks', icon: LayoutGrid },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon
                const active = laporanView === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setLaporanView(tab.id)}
                    className={`relative z-1 inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors cursor-pointer ${
                      active ? 'text-white' : 'text-[#0369A1] hover:text-[#1E3A5F]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="laporan-view-tab"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 -z-1 rounded-md bg-[#0284C7] shadow-xs"
                      />
                    )}
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              onClick={fetchLaporanData}
              disabled={loadingData}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD7E3] bg-white px-3 text-xs font-semibold text-[#4B5163] hover:bg-[#F7F8FC] disabled:opacity-50 cursor-pointer"
              title="Segarkan data"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span>Segarkan</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={loadingData || exportingExcel || filteredRows.length === 0}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#BBF7D0] bg-white px-4 text-xs font-semibold text-[#15803D] shadow-2xs transition-colors hover:bg-[#F0FDF4] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              title="Unduh tabel rapi menyamping kiri-kanan dalam format Excel (.xlsx)"
            >
              {exportingExcel ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
              <span>Ekspor Excel</span>
            </button>
          </div>
        </div>

        {/* Bar Pencarian + Kartu Ringkasan */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="lg:col-span-5 flex items-center gap-2 rounded-xl border border-[#CBD7E3] bg-white px-3 py-2 shadow-2xs">
            <Search className="h-4 w-4 shrink-0 text-[#8A90A2]" />
            <input
              type="text"
              placeholder="Cari No. Payment, Kode Arsip, Judul, atau Box..."
              value={searchDocQuery}
              onChange={(e) => setSearchDocQuery(e.target.value)}
              className="w-full bg-transparent text-xs text-[#1F2333] placeholder:text-[#8A90A2] focus:outline-none"
            />
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#F1F5F9] px-2 py-1 text-[11px] font-semibold text-[#475569] hover:bg-[#E2E8F0] cursor-pointer"
                title="Reset semua filter"
              >
                <X className="h-3 w-3" />
                <span>Reset</span>
              </button>
            )}
          </div>

          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-[#CBD7E3] bg-white px-3.5 py-2 shadow-2xs">
              <span className="block text-[10px] font-bold uppercase text-[#6B7185]">Lokasi Terpilih</span>
              <p className="truncate text-xs font-bold text-[#1E3A5F]" title={lokasiLabel}>
                {lokasiLabel}
              </p>
            </div>
            <div className="rounded-xl border border-[#CBD7E3] bg-white px-3.5 py-2 shadow-2xs">
              <span className="block text-[10px] font-bold uppercase text-[#6B7185]">Total Box</span>
              <p className="font-mono text-sm font-bold text-[#1F2333]">{summary.totalBox} Box</p>
            </div>
            <div className="rounded-xl border border-[#CBD7E3] bg-white px-3.5 py-2 shadow-2xs">
              <span className="block text-[10px] font-bold uppercase text-[#6B7185]">Total Berkas</span>
              <p className="font-mono text-sm font-bold text-[#0284C7]">{summary.totalBerkas} Berkas</p>
            </div>
            <div className="rounded-xl border border-[#CBD7E3] bg-white px-3.5 py-2 shadow-2xs">
              <span className="block text-[10px] font-bold uppercase text-[#6B7185]">Total Lembar</span>
              <p className="font-mono text-sm font-bold text-[#1F2333]">{summary.totalLembar} Lembar</p>
            </div>
          </div>
        </div>
      </div>

      {/* FEEDBACK ERROR */}
      {fetchError && (
        <div className="flex items-center gap-2.5 p-4 rounded-xl border border-[#FDECEC] bg-[#FFF5F5] text-xs text-[#D64545]">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{fetchError}</span>
        </div>
      )}

      {/* KONTEN UTAMA: TABEL REKAPITULASI ATAU VISUALISASI BOKS */}
      <AnimatePresence mode="wait" initial={false}>
      {laporanView === 'visualisasi' ? (
        <motion.div
          key="view-visualisasi"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto pb-6"
        >
          <VisualisasiBoks
            boksList={allBoks}
            loading={loadingData}
            userRole={role}
            onUpdated={fetchLaporanData}
          />
        </motion.div>
      ) : (
      <motion.div
        key="view-tabel"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -10 }}
        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        className="lg:flex-1 lg:min-h-0 rounded-xl border border-[#CBD7E3] bg-white shadow-2xs overflow-hidden flex flex-col"
      >
        {loadingData ? (
          <div className="py-24 flex flex-col items-center justify-center gap-3 text-[#6B7185]">
            <Loader2 className="h-8 w-8 animate-spin text-[#0284C7]" />
            <p className="text-xs font-semibold">Menyusun rekapitulasi inventarisasi arsip...</p>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="py-20 text-center text-[#8A90A2] space-y-2">
            <Archive className="h-10 w-10 mx-auto text-[#CBD5E1]" />
            <p className="text-sm font-semibold text-[#1F2333]">Tidak Ditemukan Arsip</p>
            <p className="text-xs text-[#6B7185] max-w-md mx-auto">
              Tidak ada berkas yang sesuai dengan filter saat ini. Klik ikon filter di header kolom atau tombol Reset.
            </p>
          </div>
        ) : (
          <div className="flex-1 overflow-x-auto lg:overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="lg:sticky lg:top-0 z-10 bg-[#F8FAFC] text-[11px] font-semibold text-[#475569] uppercase border-b border-[#ECEEF5] shadow-[0_1px_0_0_#ECEEF5]">
                <tr>
                  <th className="px-3 py-3 w-12 text-center">No</th>
                  <th className="px-4 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      data-header-filter-btn="true"
                      onClick={(e) => toggleHeaderFilter('lokasi', e)}
                      className="inline-flex items-center gap-1.5 hover:text-[#1E86C8] cursor-pointer"
                      title="Filter Gedung, Ruangan, Rak, dan Box"
                    >
                      <span>Lokasi &amp; Box</span>
                      <Filter
                        className={`h-3.5 w-3.5 ${
                          selectedGedungId || selectedBox !== 'semua'
                            ? 'text-[#1E86C8] fill-[#1E86C8]/20'
                            : 'text-[#94A3B8]'
                        }`}
                      />
                    </button>
                  </th>
                  <th className="px-3 py-3 text-center whitespace-nowrap">Tahun</th>
                  <th className="px-3 py-3 text-center whitespace-nowrap">Kode SIG</th>
                  <th className="px-4 py-3 whitespace-nowrap">No. Payment &amp; Doc Voucher</th>
                  <th className="px-4 py-3 whitespace-nowrap">Judul Dokumen</th>
                  <th className="px-4 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      data-header-filter-btn="true"
                      onClick={(e) => toggleHeaderFilter('kategori', e)}
                      className="inline-flex items-center gap-1.5 hover:text-[#1E86C8] cursor-pointer"
                      title="Filter kategori dokumen"
                    >
                      <span>Kategori</span>
                      <Filter
                        className={`h-3.5 w-3.5 ${
                          selectedKategori !== 'semua'
                            ? 'text-[#1E86C8] fill-[#1E86C8]/20'
                            : 'text-[#94A3B8]'
                        }`}
                      />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() =>
                        setSortLembar((prev) => (prev === 'none' ? 'desc' : prev === 'desc' ? 'asc' : 'none'))
                      }
                      className="inline-flex items-center gap-1 hover:text-[#1E86C8] cursor-pointer"
                      title="Urutkan jumlah lembar"
                    >
                      <span>Jumlah Hal</span>
                      <ArrowUpDown
                        className={`h-3.5 w-3.5 ${sortLembar !== 'none' ? 'text-[#1E86C8]' : 'text-[#94A3B8]'}`}
                      />
                    </button>
                  </th>
                  <th className="px-4 py-3 whitespace-nowrap">Tanggal Dokumen</th>
                  <th className="px-4 py-3 text-center whitespace-nowrap">
                    <button
                      type="button"
                      data-header-filter-btn="true"
                      onClick={(e) => toggleHeaderFilter('status', e)}
                      className="inline-flex items-center gap-1.5 hover:text-[#1E86C8] cursor-pointer"
                      title="Filter status dokumen"
                    >
                      <span>Status</span>
                      <Filter
                        className={`h-3.5 w-3.5 ${
                          selectedStatus !== 'semua'
                            ? 'text-[#1E86C8] fill-[#1E86C8]/20'
                            : 'text-[#94A3B8]'
                        }`}
                      />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEEF5]">
                {filteredRows.map((doc, idx) => {
                  const tglFormatted = doc.tanggal_dokumen
                    ? new Date(doc.tanggal_dokumen).toLocaleDateString('en-GB', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                      })
                    : '-'

                  return (
                    <tr key={`${doc.boks_id}-${doc.id}`} className="hover:bg-[#F9FAFB] transition-colors">
                      <td className="px-3 py-3 text-center text-[#6B7185] font-mono">{idx + 1}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-[#1E3A5F]">BOX {doc.nomor_boks}</span>
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                              doc.status_boks === 'Penuh'
                                ? 'bg-[#FDECEC] text-[#D64545]'
                                : 'bg-[#ECFDF5] text-[#059669]'
                            }`}
                          >
                            {doc.status_boks}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#6B7185]">
                          {doc.gedung_nama} &rsaquo; {doc.ruangan_nama} &rsaquo; {doc.rak_nama}
                        </p>
                      </td>
                      {(() => {
                        const p = parseKodeParts(doc.kode_arsip, doc.nomor_payment)
                        return (
                          <>
                            <td className="px-3 py-3 text-center font-mono font-semibold text-[#4B5163] whitespace-nowrap">
                              {p.tahun}
                            </td>
                            <td className="px-3 py-3 text-center font-mono font-bold text-[#1E3A5F] whitespace-nowrap">
                              {p.kodePerusahaan}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <p className="font-mono font-bold text-[#1E3A5F]">{p.noPayment}</p>
                              <p className="font-mono text-[11px] text-[#4B5163]">
                                {p.isStructured ? `Voucher: ${p.docVoucher}` : doc.kode_arsip || '-'}
                              </p>
                            </td>
                          </>
                        )
                      })()}
                      <td className="px-4 py-3 text-[#1F2333] font-medium max-w-xs truncate" title={doc.judul}>
                        {doc.judul}
                      </td>
                      <td className="px-4 py-3 text-[#4B5163] whitespace-nowrap">{doc.kategori_nama}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-[#1F2333] whitespace-nowrap">
                        {doc.jumlah_halaman} lbr
                      </td>
                      <td className="px-4 py-3 text-[#6B7185] whitespace-nowrap">{tglFormatted}</td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        {doc.is_dipinjam ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]">
                            Dipinjam
                          </span>
                        ) : (
                          <StampBadge status={doc.status as any} />
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </motion.div>
      )}
      </AnimatePresence>

      {/* POPOVER FILTER HEADER KOLOM (EXCEL-STYLE) */}
      {openFilterCol && (
        <div
          ref={filterPopoverRef}
          style={{ top: filterPos.top, left: filterPos.left }}
          className="fixed z-50 w-64 rounded-xl border border-[#CBD7E3] bg-white p-3 shadow-lg space-y-2.5 text-xs"
        >
          {openFilterCol === 'lokasi' && (
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase text-[#1E3A5F]">Filter Lokasi &amp; Box</p>
              <div>
                <label className="block text-[10px] font-semibold text-[#6B7185] mb-1">Gedung</label>
                <select
                  value={selectedGedungId}
                  onChange={(e) => {
                    setSelectedGedungId(e.target.value)
                    setSelectedRuanganId('')
                    setSelectedRakId('')
                    setSelectedBox('semua')
                  }}
                  className="w-full h-8 px-2 text-xs bg-white border border-[#CBD7E3] rounded-lg"
                >
                  <option value="">Semua Gedung</option>
                  {gedungOptions.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.nama}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#6B7185] mb-1">Ruangan</label>
                <select
                  value={selectedRuanganId}
                  disabled={!selectedGedungId}
                  onChange={(e) => {
                    setSelectedRuanganId(e.target.value)
                    setSelectedRakId('')
                    setSelectedBox('semua')
                  }}
                  className="w-full h-8 px-2 text-xs bg-white border border-[#CBD7E3] rounded-lg disabled:bg-[#F1F5F9]"
                >
                  <option value="">Semua Ruangan</option>
                  {ruanganOptions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.nama}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#6B7185] mb-1">Rak</label>
                <select
                  value={selectedRakId}
                  disabled={!selectedRuanganId}
                  onChange={(e) => {
                    setSelectedRakId(e.target.value)
                    setSelectedBox('semua')
                  }}
                  className="w-full h-8 px-2 text-xs bg-white border border-[#CBD7E3] rounded-lg disabled:bg-[#F1F5F9]"
                >
                  <option value="">Semua Rak</option>
                  {rakOptions.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.nama}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[#6B7185] mb-1">Nomor Box</label>
                <select
                  value={selectedBox}
                  onChange={(e) => setSelectedBox(e.target.value)}
                  className="w-full h-8 px-2 text-xs bg-white border border-[#CBD7E3] rounded-lg"
                >
                  <option value="semua">Semua Box</option>
                  {boxOptions.map((b) => (
                    <option key={b} value={b}>
                      BOX {b}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {openFilterCol === 'kategori' && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase text-[#1E3A5F]">Filter Kategori</p>
              <button
                type="button"
                onClick={() => {
                  setSelectedKategori('semua')
                  setOpenFilterCol(null)
                }}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg cursor-pointer ${
                  selectedKategori === 'semua' ? 'bg-[#E0F2FE] font-semibold text-[#0369A1]' : 'hover:bg-[#F8FAFC]'
                }`}
              >
                Semua Kategori
              </button>
              {kategoriOptions.map((kat) => (
                <button
                  key={kat}
                  type="button"
                  onClick={() => {
                    setSelectedKategori(kat)
                    setOpenFilterCol(null)
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg cursor-pointer ${
                    selectedKategori === kat ? 'bg-[#E0F2FE] font-semibold text-[#0369A1]' : 'hover:bg-[#F8FAFC]'
                  }`}
                >
                  {kat}
                </button>
              ))}
            </div>
          )}

          {openFilterCol === 'status' && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase text-[#1E3A5F]">Filter Status Arsip</p>
              {[
                { id: 'semua', label: 'Semua Status' },
                { id: 'aktif', label: 'Aktif' },
                { id: 'inaktif', label: 'Inaktif' },
                { id: 'dipinjam', label: 'Sedang Dipinjam' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setSelectedStatus(opt.id as any)
                    setOpenFilterCol(null)
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg cursor-pointer ${
                    selectedStatus === opt.id ? 'bg-[#E0F2FE] font-semibold text-[#0369A1]' : 'hover:bg-[#F8FAFC]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default function LaporanPage() {
  return (
    <AppLayout>
      <Suspense
        fallback={
          <div className="py-20 flex justify-center items-center">
            <Loader2 className="h-8 w-8 animate-spin text-[#0284C7]" />
          </div>
        }
      >
        <LaporanContent />
      </Suspense>
    </AppLayout>
  )
}
