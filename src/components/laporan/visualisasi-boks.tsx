'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion } from 'motion/react'
import {
  Archive,
  ArrowLeft,
  Building2,
  DoorOpen,
  FileText,
  Layers,
  LayoutGrid,
  List,
  Loader2,
  PackageCheck,
  Search,
  Settings2,
  X,
} from 'lucide-react'
import type { BoksLaporanGroup } from '@/app/api/laporan/route'
import { UserRole } from '@/types'

function BuildingEntrance({ warehouse, entering, onEntered }: {
  warehouse: boolean
  entering: boolean
  onEntered: () => void
}) {
  const image = warehouse ? '/pic/gudang.png' : '/pic/gedung.png'
  const width = warehouse ? 1672 : 1201
  const height = warehouse ? 941 : 1309
  const exterior = `0 0 ${width} ${height}`
  return (
    <motion.svg aria-hidden="true" initial={false}
      style={{ width: '100%', height: '100%', overflow: 'hidden' }}
      animate={{ viewBox: entering
        ? [exterior, warehouse ? '750 425 480 270' : '272 775 335 365',
          warehouse ? '750 425 480 270' : '272 775 335 365',
          warehouse ? '1080 578 32 18' : '430 953 16 17.4']
        : exterior }}
      transition={{ duration: entering ? 2.8 : 0, times: [0, .48, .76, 1], ease: [0.4, 0, 0.2, 1] }}
      onAnimationComplete={() => { if (entering) onEntered() }}>
      <image href={image} width={width} height={height} />
      {entering && !warehouse && (
        <g transform="matrix(1 .54 0 1 410 923)">
          <rect width="61" height="47" fill="#202422" />
          <motion.g style={{ transformOrigin: '0% 50%', transformBox: 'fill-box' }}
            initial={{ scaleX: 1 }} animate={{ scaleX: .05 }}
            transition={{ delay: 1.25, duration: .85, ease: [0.4, 0, 0.2, 1] }}>
            <svg width="61" height="47" overflow="hidden">
              <g transform="matrix(1 -.54 0 1 -410 -701.6)">
                <image href={image} width={width} height={height} />
              </g>
            </svg>
          </motion.g>
        </g>
      )}
    </motion.svg>
  )
}

function locationFloor(name: string): number | null {
  const match = name.match(/\b(?:lantai|lt\.?|l)\s*0*(\d+)\b/i)
  return match ? Number(match[1]) : null
}

function ArchiveRoom({ racks, roomName, onOpen }: {
  roomName: string
  racks: { rakNama: string; boxes: BoksLaporanGroup[] }[]
  onOpen: (box: BoksLaporanGroup) => void
}) {
  const [floor, setFloor] = useState<number | null>(null)
  const [activeRack, setActiveRack] = useState<string | null>(null)
  const [boxQuery, setBoxQuery] = useState('')
  const [boxPage, setBoxPage] = useState(1)
  const floors = Array.from(new Set(racks.map(item => locationFloor(item.rakNama) ?? locationFloor(roomName))))
    .sort((a, b) => (a ?? Infinity) - (b ?? Infinity))
  const selectedFloor = floors.includes(floor) ? floor : floors[0]
  const floorRacks = racks
    .filter(item => (locationFloor(item.rakNama) ?? locationFloor(roomName)) === selectedFloor)
    .sort((a, b) => a.rakNama.localeCompare(b.rakNama, 'id', { numeric: true, sensitivity: 'base' }))
  const rack = floorRacks.find(item => item.rakNama === activeRack)
  const matchingBoxes = useMemo(() => {
    const query = boxQuery.trim().toLocaleLowerCase('id')
    return (rack?.boxes ?? []).filter(box =>
      String(box.nomor_boks).toLocaleLowerCase('id').includes(query))
  }, [rack, boxQuery])
  const pageCount = Math.max(1, Math.ceil(matchingBoxes.length / 12))
  const currentPage = Math.min(boxPage, pageCount)
  const visibleBoxes = matchingBoxes.slice((currentPage - 1) * 12, currentPage * 12)
  return (
    <div style={{ position: 'relative', width: '100%', maxWidth: 1000, margin: 'auto' }}>
      <div className="mb-3 flex flex-wrap gap-2" aria-label="Pilih lantai">
        {floors.map(level => (
          <button key={level ?? 'unknown'} type="button" aria-pressed={level === selectedFloor}
            onClick={() => { setFloor(level); setActiveRack(null); setBoxPage(1) }}
            className={`rounded-md border px-3 py-1 text-xs ${level === selectedFloor ? 'bg-sky-700 text-white' : 'bg-white text-slate-700'}`}>
            {level === null ? 'Lantai belum tercatat' : `Lantai ${level}`}
          </button>
        ))}
      </div>
      <img src="/pic/ruang-arsip.png" alt="Ruang arsip dengan rak yang dapat dipilih"
        width={1536} height={1024} style={{ display: 'block', width: '100%', height: 'auto' }} />
      {floorRacks.map((item, idx) => {
        const spot =
          idx === 0
            ? { left: '44%', top: '29%' }
            : idx === 1
              ? { left: '44%', top: '38.5%' }
              : idx === 2
                ? { left: '44%', top: '48%' }
                : idx === 3
                  ? { left: '44%', top: '57.5%' }
                  : { left: `${44 + Math.floor(idx / 4) * 14}%`, top: `${29 + (idx % 4) * 9.5}%` }
        return (
          <button
            key={item.rakNama}
            type="button"
            onClick={() => {
              setActiveRack(item.rakNama)
              setBoxQuery('')
              setBoxPage(1)
            }}
            aria-expanded={activeRack === item.rakNama}
            title={`${item.rakNama} · ${item.boxes.length} Boks`}
            style={{
              position: 'absolute',
              left: spot.left,
              top: spot.top,
              transform: 'translate(-50%, -50%) skewY(16deg)',
              width: '2.8%',
              fontSize: 4.5,
              padding: '1px 1.5px',
              lineHeight: 1.05,
              borderRadius: 1.5,
            }}
            className={`text-center break-words border font-bold shadow-2xs cursor-pointer transition-colors ${
              activeRack === item.rakNama
                ? 'border-sky-700 bg-sky-600 text-white'
                : 'border-[#CBD5E1] bg-[#FFFDF7]/95 text-[#1E293B] hover:border-sky-500 hover:bg-sky-50'
            }`}
          >
            {item.rakNama}
          </button>
        )
      })}
      {rack && (
        <div className="absolute bottom-2 left-2 right-2 max-h-[45%] overflow-auto rounded-lg border border-sky-200 bg-white/95 p-3 shadow-lg">
          <div className="mb-2 flex items-center justify-between gap-2">
            <strong className="text-xs">{rack.rakNama}</strong>
            <button type="button" aria-label="Tutup pilihan boks" onClick={() => setActiveRack(null)}><X size={18} /></button>
          </div>
          <input type="search" aria-label="Cari nomor boks di rak"
            placeholder="Cari nomor boks…" value={boxQuery}
            onChange={event => { setBoxQuery(event.target.value); setBoxPage(1) }}
            className="mb-3 w-full rounded-md border px-3 py-2 text-xs" />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {visibleBoxes.map(box => (
              <button key={box.boks_id} type="button" onClick={() => onOpen(box)}
                className="flex items-center gap-2 rounded-md border px-3 py-2 text-xs hover:bg-sky-50">
                <img src="/pic/boks-arsip.png" alt="" width={48} height={32} />
                <span>BOX {box.nomor_boks} · {box.dokumen_list.length} dokumen</span>
              </button>
            ))}
          </div>
          {matchingBoxes.length === 0 && <p className="py-3 text-xs text-slate-500">Boks tidak ditemukan.</p>}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span aria-live="polite">{matchingBoxes.length.toLocaleString('id')} boks · Halaman {currentPage} dari {pageCount}</span>
            <div className="flex gap-2">
              <button type="button" disabled={currentPage === 1} onClick={() => setBoxPage(currentPage - 1)}
                className="rounded border px-2 py-1 disabled:opacity-40">Sebelumnya</button>
              <button type="button" disabled={currentPage === pageCount} onClick={() => setBoxPage(currentPage + 1)}
                className="rounded border px-2 py-1 disabled:opacity-40">Berikutnya</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

interface VisualisasiBoksProps {
  boksList: BoksLaporanGroup[]
  loading?: boolean
  userRole: UserRole
  onUpdated: () => void
}

type BoxLayoutMode = 'card' | 'list'
type BoxStatusFilter = 'semua' | 'kosong' | 'terisi' | 'penuh'

const EASE_OUT = [0.16, 1, 0.3, 1] as const

function AnimatedNumber({ value, suffix = '' }: { value: number; suffix?: string }) {
  const mv = useMotionValue(0)
  const [display, setDisplay] = useState(0)

  useEffect(() => {
    const controls = animate(mv, value, {
      duration: 0.75,
      ease: EASE_OUT,
      onUpdate: (latest) => setDisplay(Math.round(latest)),
    })
    return () => controls.stop()
  }, [mv, value])

  return (
    <span>
      {display}
      {suffix}
    </span>
  )
}

/** Motion graphic SVG boks arsip dengan tumpukan berkas di dalam boks yang naik sesuai persentase terisi */
function AnimatedBoxGraphic({
  pct,
  status,
  size = 44,
}: {
  pct: number
  status: 'Aktif' | 'Penuh'
  size?: number
}) {
  const isFull = status === 'Penuh' || pct >= 100
  const fillColor = isFull
    ? '#EF4444'
    : pct >= 80
      ? '#F59E0B'
      : pct > 0
        ? '#3BA4E8'
        : '#CBD5E1'

  return (
    <span aria-hidden="true" style={{ display: 'inline-block', position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <img src="/pic/boks-arsip.png" alt="" width={size} height={size}
        style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
      <span style={{ position: 'absolute', right: 2, bottom: 2, width: 8, height: 8,
        borderRadius: '50%', background: fillColor, border: '1px solid white' }} />
    </span>
  )
}

export function VisualisasiBoks({
  boksList,
  loading = false,
  userRole,
  onUpdated,
}: VisualisasiBoksProps) {
  const reduceMotion = useReducedMotion()
  const [entering, setEntering] = useState<string | null>(null)
  const [selectedGedung, setSelectedGedung] = useState<string | null>(null)
  const [layoutMode, setLayoutMode] = useState<BoxLayoutMode>('card')
  const [statusFilter, setStatusFilter] = useState<BoxStatusFilter>('semua')
  const [search, setSearch] = useState('')
  const [selectedBoks, setSelectedBoks] = useState<BoksLaporanGroup | null>(null)

  // State update kapasitas / status boks
  const [editStatus, setEditStatus] = useState<'Aktif' | 'Penuh'>('Aktif')
  const [editKapasitas, setEditKapasitas] = useState<string>('500')
  const [savingBoks, setSavingBoks] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null)

  const canEditBoks = ['pic_aktif', 'pic_inaktif', 'superadmin'].includes(userRole)

  const validBoks = useMemo(
    () => boksList.filter((b) => b.boks_id !== 'unassigned'),
    [boksList]
  )

  const filteredBoks = useMemo(() => {
    const q = search.trim().toLowerCase()
    return validBoks.filter((b) => {
      if (selectedGedung && b.gedung_nama !== selectedGedung) return false
      const totalLembar = b.total_lembar ?? b.dokumen_list.reduce((s, d) => s + (d.jumlah_halaman || 1), 0)
      const isPenuh = b.status_boks === 'Penuh'
      const isKosong = !isPenuh && totalLembar === 0 && b.dokumen_list.length === 0
      const isTerisi = !isPenuh && !isKosong

      if (statusFilter === 'kosong' && !isKosong) return false
      if (statusFilter === 'terisi' && !isTerisi) return false
      if (statusFilter === 'penuh' && !isPenuh) return false

      if (q) {
        const match =
          b.nomor_boks.toLowerCase().includes(q) ||
          b.rak_nama.toLowerCase().includes(q) ||
          b.ruangan_nama.toLowerCase().includes(q) ||
          b.gedung_nama.toLowerCase().includes(q) ||
          b.dokumen_list.some(
            (d) =>
              d.kode_arsip.toLowerCase().includes(q) ||
              d.judul.toLowerCase().includes(q)
          )
        if (!match) return false
      }
      return true
    })
  }, [validBoks, selectedGedung, search, statusFilter])

  // Ringkasan per Gedung untuk tampilan awal Isometrik
  const gedungCards = useMemo(() => {
    const map = new Map<
      string,
      {
        gedungNama: string
        ruanganSet: Set<string>
        totalBoks: number
        totalLembar: number
        totalMaks: number
      }
    >()

    const q = search.trim().toLowerCase()
    for (const b of validBoks) {
      if (q) {
        const match =
          b.gedung_nama.toLowerCase().includes(q) ||
          b.ruangan_nama.toLowerCase().includes(q) ||
          b.rak_nama.toLowerCase().includes(q) ||
          b.nomor_boks.toLowerCase().includes(q)
        if (!match) continue
      }
      const gName = b.gedung_nama || 'Gedung Utama'
      if (!map.has(gName)) {
        map.set(gName, {
          gedungNama: gName,
          ruanganSet: new Set(),
          totalBoks: 0,
          totalLembar: 0,
          totalMaks: 0,
        })
      }
      const entry = map.get(gName)!
      entry.ruanganSet.add(b.ruangan_nama || 'Ruangan Arsip')
      entry.totalBoks += 1
      entry.totalLembar += b.total_lembar ?? b.dokumen_list.reduce((s, d) => s + (d.jumlah_halaman || 1), 0)
      entry.totalMaks += b.kapasitas_maks_lembar || 500
    }

    return Array.from(map.values()).map((g) => ({
      gedungNama: g.gedungNama,
      jumlahRuangan: g.ruanganSet.size,
      jumlahBoks: g.totalBoks,
      okupansiPct: g.totalMaks > 0 ? Math.min(100, Math.round((g.totalLembar / g.totalMaks) * 100)) : 0,
    }))
  }, [validBoks, search])

  // Kelompokkan Ruangan -> Rak -> Boks saat di dalam Gedung
  const tree = useMemo(() => {
    const gedungMap = new Map<
      string,
      Map<string, Map<string, BoksLaporanGroup[]>>
    >()

    for (const b of filteredBoks) {
      const gName = b.gedung_nama || 'Gedung Utama'
      const rName = b.ruangan_nama || 'Ruangan Arsip'
      const rkName = b.rak_nama || 'Rak'

      if (!gedungMap.has(gName)) gedungMap.set(gName, new Map())
      const ruangMap = gedungMap.get(gName)!
      if (!ruangMap.has(rName)) ruangMap.set(rName, new Map())
      const rakMap = ruangMap.get(rName)!
      if (!rakMap.has(rkName)) rakMap.set(rkName, [])
      rakMap.get(rkName)!.push(b)
    }

    return Array.from(gedungMap.entries()).map(([gedungNama, ruangMap]) => ({
      gedungNama,
      ruanganList: Array.from(ruangMap.entries())
        .sort(([a], [b]) => a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' }))
        .map(([ruanganNama, rakMap]) => ({
          ruanganNama,
          rakList: Array.from(rakMap.entries())
            .sort(([a], [b]) => a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' }))
            .map(([rakNama, boxes]) => ({
              rakNama,
              boxes: [...boxes].sort((a, b) =>
                String(a.nomor_boks).localeCompare(String(b.nomor_boks), 'id', { numeric: true, sensitivity: 'base' })
              ),
            })),
        })),
    }))
  }, [filteredBoks])

  const openBoksModal = (boks: BoksLaporanGroup) => {
    setSelectedBoks(boks)
    setEditStatus(boks.status_boks || 'Aktif')
    setEditKapasitas(String(boks.kapasitas_maks_lembar || 500))
    setSaveError(null)
    setSaveSuccess(null)
  }

  const handleSaveBoks = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedBoks || !canEditBoks) return
    setSavingBoks(true)
    setSaveError(null)
    setSaveSuccess(null)
    try {
      const res = await fetch(`/api/boks/${selectedBoks.boks_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: editStatus,
          kapasitas_maks_lembar: Number(editKapasitas) || 500,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal memperbarui kapasitas boks.')
      setSaveSuccess('Kapasitas dan status boks berhasil diperbarui.')
      onUpdated()
      setTimeout(() => {
        setSelectedBoks(null)
      }, 650)
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan.')
    } finally {
      setSavingBoks(false)
    }
  }

  const getProgressColor = (pct: number, status: 'Aktif' | 'Penuh') => {
    if (status === 'Penuh' || pct >= 100) return 'bg-[#D64545]'
    if (pct >= 80) return 'bg-[#F59E0B]'
    if (pct > 0) return 'bg-[#3BA4E8]'
    return 'bg-[#CBD5E1]'
  }

  return (
    <div className="space-y-4">
      {/* Toolbar Atas */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#ECEEF5] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          {selectedGedung && (
            <button
              type="button"
              onClick={() => {
                setSelectedGedung(null)
                setStatusFilter('semua')
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3 text-xs font-semibold text-[#0284C7] hover:bg-[#EAF5FD] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Semua Gedung</span>
            </button>
          )}
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA0B2]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                selectedGedung
                  ? `Cari boks, rak, atau dokumen di ${selectedGedung}...`
                  : 'Cari gedung, ruangan, rak, atau nomor boks...'
              }
              className="h-9 w-full rounded-lg border border-[#E3E6F0] bg-[#FAFBFD] pl-9 pr-8 text-xs text-[#1F2333] placeholder:text-[#9AA0B2] focus:border-[#3BA4E8] focus:bg-white focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9AA0B2] hover:text-[#1F2333]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {selectedGedung && (
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Filter Status Boks */}
            <div className="relative inline-flex items-center rounded-lg border border-[#E3E6F0] bg-[#F8FAFC] p-0.5">
              {(
                [
                  { id: 'semua', label: 'Semua' },
                  { id: 'kosong', label: 'Kosong' },
                  { id: 'terisi', label: 'Terisi' },
                  { id: 'penuh', label: 'Penuh' },
                ] as const
              ).map((f) => {
                const active = statusFilter === f.id
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStatusFilter(f.id)}
                    className={`relative z-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      active ? 'text-[#0284C7]' : 'text-[#64748B] hover:text-[#1F2333]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="boks-status-pill"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 -z-1 rounded-md bg-white shadow-xs"
                      />
                    )}
                    {f.label}
                  </button>
                )
              })}
            </div>

            {/* Toggle Card vs List */}
            <div className="relative inline-flex items-center rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] p-0.5">
              {(
                [
                  { id: 'card', label: 'Rak & Boks', icon: LayoutGrid },
                  { id: 'list', label: 'List Boks', icon: List },
                ] as const
              ).map((m) => {
                const Icon = m.icon
                const active = layoutMode === m.id
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setLayoutMode(m.id)}
                    className={`relative z-1 inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      active ? 'text-white' : 'text-[#0369A1] hover:text-[#1E3A5F]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="boks-layout-pill"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 -z-1 rounded-md bg-[#0284C7] shadow-xs"
                      />
                    )}
                    <Icon className="h-3.5 w-3.5" />
                    <span>{m.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* Konten Utama */}
      {loading ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[#ECEEF5] bg-white py-20 text-[#6B7185]">
          <Loader2 className="h-7 w-7 animate-spin text-[#3BA4E8]" />
          <p className="text-xs font-medium">Memuat visualisasi kapasitas boks...</p>
        </div>
      ) : (
        <AnimatePresence mode="wait" initial={false}>
          {!selectedGedung ? (
            /* LEVEL 1: GRID GEDUNG ISOMETRIK */
            <motion.div
              key="level-gedung"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.35, ease: EASE_OUT }}
              className="rounded-2xl border border-[#ECEEF5] bg-white p-6 shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
            >
              {gedungCards.length === 0 ? (
                <p className="py-12 text-center text-xs text-[#6B7185]">
                  Belum ada data gedung atau boks yang terdaftar.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3">
                  {gedungCards.map((g, idx) => {
                    const isGudang = /\b(gudang|warehouse)\b/i.test(g.gedungNama)
                    return (
                      <motion.button
                        key={g.gedungNama}
                        type="button"
                        initial={{ opacity: 0, y: 20, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        whileHover={{ y: -6, scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                        transition={{
                          duration: 0.45,
                          delay: idx * 0.07,
                          ease: EASE_OUT,
                        }}
                        disabled={entering !== null}
                        onClick={() => {
                          if (reduceMotion) setSelectedGedung(g.gedungNama)
                          else setEntering(g.gedungNama)
                        }}
                        className="group flex flex-col items-center rounded-2xl p-4 text-center transition-colors hover:bg-[#F8FCFF] cursor-pointer"
                      >
                        <div className="relative mb-3 flex h-56 w-full items-center justify-center">
                          <BuildingEntrance warehouse={isGudang} entering={entering === g.gedungNama}
                            onEntered={() => {
                              setSelectedGedung(g.gedungNama)
                              setEntering(null)
                            }} />
                        </div>
                        <h3 className="text-sm font-bold text-[#1F2333] group-hover:text-[#0284C7]">
                          {g.gedungNama}
                        </h3>
                        <div className="mt-2 flex items-center justify-center gap-2">
                          <span className="rounded-md bg-[#EAF5FD] px-2.5 py-1 text-[11px] font-semibold text-[#0284C7]">
                            {g.jumlahRuangan} Ruangan
                          </span>
                          <span className="rounded-md bg-[#EAF5FD] px-2.5 py-1 text-[11px] font-semibold text-[#0284C7]">
                            {g.jumlahBoks} Boks
                          </span>
                        </div>
                      </motion.button>
                    )
                  })}
                </div>
              )}
            </motion.div>
          ) : (
            /* LEVEL 2: RUANGAN -> RAK -> CARD / LIST BOKS */
            <motion.div
              key={`level-detail-${selectedGedung}`}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.35, ease: EASE_OUT }}
              className="space-y-4"
            >
              {tree.length === 0 ? (
                <div className="rounded-xl border border-[#ECEEF5] bg-white py-16 text-center text-xs text-[#6B7185]">
                  Tidak ada boks yang cocok dengan filter Anda di gedung ini.
                </div>
              ) : (
                tree.map((gedung) => (
                  <div
                    key={gedung.gedungNama}
                    className="overflow-hidden rounded-2xl border border-[#E3E6F0] bg-white shadow-[0_1px_3px_rgba(16,24,40,0.04)]"
                  >
                    <div className="flex items-center justify-between gap-3 border-b border-[#ECEEF5] bg-[#FAFBFD] px-5 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EAF5FD] text-[#0284C7]">
                          <Building2 className="h-4 w-4" />
                        </span>
                        <div>
                          <h3 className="text-sm font-bold text-[#1F2333]">{gedung.gedungNama}</h3>
                          <p className="text-[11px] text-[#64748B]">
                            {gedung.ruanganList.length} Ruangan • {filteredBoks.length} Boks ditampilkan
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-5 p-4 sm:p-5">
                      {gedung.ruanganList.map((ruangan) => (
                        <div
                          key={ruangan.ruanganNama}
                          className="space-y-3 rounded-xl border border-[#ECEEF5] bg-[#F8FAFC]/60 p-3.5 sm:p-4"
                        >
                          <ArchiveRoom roomName={ruangan.ruanganNama} racks={ruangan.rakList} onOpen={openBoksModal} />
                          <div className="flex items-center gap-2 text-xs font-bold text-[#1E3A5F]">
                            <DoorOpen className="h-4 w-4 text-[#0284C7]" />
                            <span>{ruangan.ruanganNama}</span>
                          </div>

                          {layoutMode === 'list' && <div className="space-y-4">
                            {ruangan.rakList.map((rak) => (
                              <div key={rak.rakNama} className="space-y-2.5">
                                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#475569]">
                                  <Layers className="h-3.5 w-3.5 text-[#64748B]" />
                                  <span>{rak.rakNama}</span>
                                  <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#0284C7] border border-[#E2E8F0]">
                                    {rak.boxes.length} Boks
                                  </span>
                                </div>

                                {(
                                  <motion.div layout className="divide-y divide-[#ECEEF5] overflow-hidden rounded-xl border border-[#E3E6F0] bg-white">
                                    {rak.boxes.map((boks, bIdx) => {
                                      const totalLembar =
                                        boks.total_lembar ??
                                        boks.dokumen_list.reduce((s, d) => s + (d.jumlah_halaman || 1), 0)
                                      const maks = boks.kapasitas_maks_lembar || 500
                                      const pct =
                                        boks.status_boks === 'Penuh'
                                          ? 100
                                          : Math.min(100, Math.round((totalLembar / maks) * 100))

                                      return (
                                        <motion.button
                                          key={boks.boks_id}
                                          type="button"
                                          layout
                                          initial={{ opacity: 0, x: -12 }}
                                          animate={{ opacity: 1, x: 0 }}
                                          transition={{
                                            duration: 0.35,
                                            delay: Math.min(bIdx * 0.03, 0.25),
                                            ease: EASE_OUT,
                                          }}
                                          onClick={() => openBoksModal(boks)}
                                          className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[#F0F9FF]/60 cursor-pointer"
                                        >
                                          <div className="flex items-center gap-2.5">
                                            <AnimatedBoxGraphic pct={pct} status={boks.status_boks} size={48} />
                                            <span className="font-mono text-xs font-bold text-[#1F2333]">
                                              BOX {boks.nomor_boks}
                                            </span>
                                            <span className="text-[11px] text-[#64748B]">
                                              • {boks.dokumen_list.length} dokumen
                                            </span>
                                          </div>
                                          <div className="flex items-center gap-3">
                                            <div className="flex items-center gap-2">
                                              <div className="h-2 w-24 overflow-hidden rounded-full bg-[#ECEEF5]">
                                                <motion.div
                                                  initial={{ width: 0 }}
                                                  animate={{ width: `${pct}%` }}
                                                  transition={{ duration: 0.7, ease: EASE_OUT }}
                                                  className={`h-full rounded-full ${getProgressColor(pct, boks.status_boks)}`}
                                                />
                                              </div>
                                              <span className="font-mono text-[11px] font-semibold text-[#1F2333]">
                                                {totalLembar}/{maks}
                                              </span>
                                            </div>
                                            <span
                                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                                boks.status_boks === 'Penuh'
                                                  ? 'bg-[#FDECEC] text-[#D64545]'
                                                  : totalLembar === 0
                                                    ? 'bg-[#F1F5F9] text-[#64748B]'
                                                    : 'bg-[#E6F4EA] text-[#137333]'
                                              }`}
                                            >
                                              {boks.status_boks === 'Penuh'
                                                ? 'Penuh'
                                                : totalLembar === 0
                                                  ? 'Kosong'
                                                  : 'Aktif'}
                                            </span>
                                          </div>
                                        </motion.button>
                                      )
                                    })}
                                  </motion.div>
                                )}
                              </div>
                            ))}
                          </div>}
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </motion.div>
          )}
        </AnimatePresence>
      )}

      {/* Modal Detail & Update Kapasitas Boks */}
      <AnimatePresence>
        {selectedBoks && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
            onClick={() => !savingBoks && setSelectedBoks(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.26, ease: EASE_OUT }}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3 border-b border-[#ECEEF5] p-5">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EAF5FD] text-[#0284C7]">
                    <Archive className="h-5 w-5" />
                  </span>
                  <div>
                    <h3 className="font-mono text-base font-bold text-[#1F2333]">
                      BOX {selectedBoks.nomor_boks}
                    </h3>
                    <p className="text-xs text-[#64748B]">
                      {selectedBoks.gedung_nama} &rsaquo; {selectedBoks.ruangan_nama} &rsaquo; {selectedBoks.rak_nama}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => !savingBoks && setSelectedBoks(null)}
                  className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F4F5FA] cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="space-y-4 p-5">
                {canEditBoks && (
                  <form onSubmit={handleSaveBoks} className="space-y-3 rounded-xl border border-[#BAE6FD] bg-[#F8FCFF] p-4">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#0369A1]">
                      <Settings2 className="h-4 w-4" />
                      <span>Update Kapasitas &amp; Status Boks</span>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-[#334155]">
                          Status Boks
                        </label>
                        <select
                          value={editStatus}
                          onChange={(e) => setEditStatus(e.target.value as 'Aktif' | 'Penuh')}
                          className="h-9 w-full rounded-lg border border-[#CBD7E3] bg-white px-3 text-xs text-[#1F2333] focus:border-[#0284C7] focus:outline-none"
                        >
                          <option value="Aktif">Aktif (Masih Tersedia)</option>
                          <option value="Penuh">Penuh</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-[#334155]">
                          Kapasitas Maks. Lembar
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={10000}
                          value={editKapasitas}
                          onChange={(e) => setEditKapasitas(e.target.value)}
                          className="h-9 w-full rounded-lg border border-[#CBD7E3] bg-white px-3 text-xs text-[#1F2333] focus:border-[#0284C7] focus:outline-none"
                        />
                      </div>
                    </div>
                    {saveError && <p className="text-xs font-medium text-[#D64545]">{saveError}</p>}
                    {saveSuccess && <p className="text-xs font-medium text-[#137333]">{saveSuccess}</p>}
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={savingBoks}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0369A1] disabled:opacity-50 cursor-pointer"
                      >
                        {savingBoks ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PackageCheck className="h-3.5 w-3.5" />}
                        <span>Simpan Kapasitas</span>
                      </button>
                    </div>
                  </form>
                )}

                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#1F2333]">
                    Dokumen di dalam Boks ({selectedBoks.dokumen_list.length})
                  </p>
                  {selectedBoks.dokumen_list.length === 0 ? (
                    <p className="rounded-lg border border-[#ECEEF5] bg-[#FAFBFD] p-4 text-center text-xs text-[#64748B]">
                      Boks ini masih kosong.
                    </p>
                  ) : (
                    <div className="max-h-56 divide-y divide-[#ECEEF5] overflow-y-auto rounded-xl border border-[#ECEEF5]">
                      {selectedBoks.dokumen_list.map((d) => (
                        <Link
                          key={d.id}
                          href={`/dokumen/${d.id}`}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-[#F0F9FF]"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="h-4 w-4 shrink-0 text-[#0284C7]" />
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-[#1F2333]">{d.judul}</p>
                              <p className="truncate font-mono text-[11px] text-[#64748B]">{d.kode_arsip}</p>
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] font-semibold text-[#475569]">
                            {d.jumlah_halaman || 1} lbr
                          </span>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
