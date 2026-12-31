'use client'

import styles from './lokasi.module.css'
import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion } from 'motion/react'
import {
  Archive,
  ArrowLeft,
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

function LocationFacade({ warehouse, entering, onEntered }: {
  warehouse: boolean
  entering: boolean
  onEntered: () => void
}) {
  const exterior = warehouse ? '0 0 1672 941' : '0 0 1201 1309'
  // Camera frames in model coordinates, centered on each entrance.
  const approach = warehouse ? '750 425 480 270' : '272 775 335 365'
  const threshold = warehouse ? '1080 578 32 18' : '430 953 16 17.4'
  return (
    <motion.svg aria-hidden="true" initial={false} data-entering={entering} data-office={!warehouse}
      animate={{ viewBox: entering ? [exterior, approach, approach, threshold] : exterior }}
      transition={{ duration: entering ? 1.65 : 0, times: [0, 0.42, 0.65, 1], ease: 'easeInOut' }}
      onAnimationComplete={() => { if (entering) onEntered() }} className={styles.facade} style={{ display: 'block', width: '100%', height: '100%' }} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
      {warehouse ? (
        <image href="/pic/gudang.png" width="1672" height="941" />
      ) : (
        <g>
          <image href="/pic/gedung.png" width="1201" height="1309" />
          {entering && (
            <g transform="matrix(1 .54 0 1 410 923)">
              <rect width="61" height="47" fill="#202422" stroke="none" />
              <svg className={styles.photoDoor} width="61" height="47" overflow="hidden">
                <g transform="matrix(1 -.54 0 1 -410 -701.6)">
                  <image href="/pic/gedung.png" width="1201" height="1309" />
                </g>
              </svg>
            </g>
          )}
        </g>
      )}
    </motion.svg>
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
  const bgTint = isFull
    ? '#FEE2E2'
    : pct >= 80
      ? '#FEF3C7'
      : pct > 0
        ? '#EAF5FD'
        : '#F1F5F9'

  const clampedPct = Math.max(0, Math.min(100, pct))
  const maxFillHeight = 20
  const fillHeight = (clampedPct / 100) * maxFillHeight
  const fillY = 36 - fillHeight

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      className="shrink-0"
      aria-hidden="true"
    >
      {/* Badan Boks */}
      <rect
        x="8"
        y="15"
        width="32"
        height="24"
        rx="4"
        fill={bgTint}
        stroke={fillColor}
        strokeWidth="1.75"
      />
      {/* Isi berkas animasi naik dari dasar boks */}
      <clipPath id={`box-clip-${clampedPct}-${isFull ? 'f' : 'a'}`}>
        <rect x="9.5" y="16" width="29" height="21.5" rx="2.5" />
      </clipPath>
      <g clipPath={`url(#box-clip-${clampedPct}-${isFull ? 'f' : 'a'})`}>
        <motion.rect
          x="9.5"
          width="29"
          rx="2"
          fill={fillColor}
          fillOpacity={0.28}
          initial={{ y: 36, height: 0 }}
          animate={{ y: fillY, height: fillHeight }}
          transition={{ duration: 0.85, ease: EASE_OUT }}
        />
        <motion.rect
          x="9.5"
          width="29"
          height="2.5"
          fill={fillColor}
          initial={{ y: 36, opacity: 0 }}
          animate={{ y: Math.max(16, fillY), opacity: clampedPct > 0 ? 1 : 0 }}
          transition={{ duration: 0.85, ease: EASE_OUT }}
        />
      </g>
      {/* Tutup Boks dengan sedikit gerakan spring saat penuh */}
      <motion.rect
        x="6"
        y="10"
        width="36"
        height="6"
        rx="2.5"
        fill="#FFFFFF"
        stroke={fillColor}
        strokeWidth="1.75"
        initial={{ y: 8 }}
        animate={{ y: 10 }}
        transition={{ type: 'spring', stiffness: 260, damping: 18 }}
      />
      {/* Handle pegangan boks */}
      <rect x="19" y="24" width="10" height="3.5" rx="1.75" fill={fillColor} fillOpacity={0.85} />
    </svg>
  )
}

export function VisualisasiBoks({
  boksList,
  loading = false,
  userRole,
  onUpdated,
}: VisualisasiBoksProps) {
  const [layoutMode, setLayoutMode] = useState<BoxLayoutMode>('card')
  const [statusFilter, setStatusFilter] = useState<BoxStatusFilter>('semua')
  const [search, setSearch] = useState('')
  const [buildingPage, setBuildingPage] = useState(1)
  const [inside, setInside] = useState<string | null>(null)
  const [entering, setEntering] = useState<string | null>(null)
  const reduceMotion = useReducedMotion()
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

  const stats = useMemo(() => {
    let kosong = 0
    let terisi = 0
    let penuh = 0
    let totalLembar = 0
    let totalMaks = 0

    for (const b of validBoks) {
      const lbr = b.total_lembar ?? b.dokumen_list.reduce((s, d) => s + (d.jumlah_halaman || 1), 0)
      const maks = b.kapasitas_maks_lembar || 500
      totalLembar += lbr
      totalMaks += maks
      if (b.status_boks === 'Penuh') penuh += 1
      else if (lbr === 0 && b.dokumen_list.length === 0) kosong += 1
      else terisi += 1
    }

    const okupansiPct = totalMaks > 0 ? Math.min(100, Math.round((totalLembar / totalMaks) * 100)) : 0
    return { total: validBoks.length, kosong, terisi, penuh, totalLembar, totalMaks, okupansiPct }
  }, [validBoks])

  const filteredBoks = useMemo(() => {
    const q = search.trim().toLowerCase()
    return validBoks.filter((b) => {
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
  }, [validBoks, search, statusFilter])

  // Kelompokkan Gedung -> Ruangan -> Rak -> Boks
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
      ruanganList: Array.from(ruangMap.entries()).map(([ruanganNama, rakMap]) => ({
        ruanganNama,
        rakList: Array.from(rakMap.entries()).map(([rakNama, boxes]) => ({
          rakNama,
          boxes,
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

  const ringRadius = 22
  const ringCirc = 2 * Math.PI * ringRadius
  const ringOffset = ringCirc - (stats.okupansiPct / 100) * ringCirc

  const totalPages = Math.max(1, Math.ceil(tree.length / 6))
  const currentPage = Math.min(buildingPage, totalPages)
  const selectedBuilding = tree.find(building => building.gedungNama === inside)
  const visibleBuildings = selectedBuilding
    ? [selectedBuilding]
    : tree.slice((currentPage - 1) * 6, currentPage * 6)

  return (
    <div className="space-y-4">
      {/* Ringkasan Motion Graphic Okupansi Boks */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: EASE_OUT }}
        className="grid grid-cols-2 gap-3 sm:grid-cols-5"
      >
        <div className="col-span-2 sm:col-span-1 flex items-center gap-3 rounded-xl border border-[#BAE6FD] bg-white p-3.5 shadow-2xs">
          <div className="relative flex h-14 w-14 shrink-0 items-center justify-center">
            <svg className="h-14 w-14 -rotate-90" viewBox="0 0 56 56">
              <circle cx="28" cy="28" r={ringRadius} fill="none" stroke="#EAF5FD" strokeWidth="5" />
              <motion.circle
                cx="28"
                cy="28"
                r={ringRadius}
                fill="none"
                stroke="#0284C7"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={ringCirc}
                initial={{ strokeDashoffset: ringCirc }}
                animate={{ strokeDashoffset: ringOffset }}
                transition={{ duration: 0.9, ease: EASE_OUT }}
              />
            </svg>
            <span className="absolute font-mono text-xs font-bold text-[#0284C7]">
              <AnimatedNumber value={stats.okupansiPct} suffix="%" />
            </span>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[#64748B]">Okupansi</p>
            <p className="font-mono text-xs font-bold text-[#1F2333] truncate">
              {stats.totalLembar} / {stats.totalMaks} lbr
            </p>
          </div>
        </div>

        {[
          { label: 'Total Boks', val: stats.total, cls: 'text-[#1F2333]' },
          { label: 'Boks Terisi', val: stats.terisi, cls: 'text-[#0284C7]' },
          { label: 'Boks Kosong', val: stats.kosong, cls: 'text-[#64748B]' },
          { label: 'Boks Penuh', val: stats.penuh, cls: 'text-[#D64545]' },
        ].map((item, idx) => (
          <motion.div
            key={item.label}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.05 * (idx + 1), ease: EASE_OUT }}
            className="flex flex-col justify-center rounded-xl border border-[#ECEEF5] bg-white px-4 py-3 shadow-2xs"
          >
            <p className="text-[11px] font-medium text-[#64748B]">{item.label}</p>
            <p className={`mt-1 font-mono text-xl font-bold ${item.cls}`}>
              <AnimatedNumber value={item.val} />
            </p>
          </motion.div>
        ))}
      </motion.div>

      {/* Toolbar Visualisasi Boks dengan animasi pill */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#ECEEF5] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA0B2]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nomor boks, gedung, ruangan, rak, atau dokumen..."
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
                { id: 'card', label: 'Card Boks', icon: LayoutGrid },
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
      </div>

      {/* Konten Gedung -> Ruangan -> Rak -> Boks */}
      {loading ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[#ECEEF5] bg-white py-20 text-[#6B7185]">
          <Loader2 className="h-7 w-7 animate-spin text-[#3BA4E8]" />
          <p className="text-xs font-medium">Memuat visualisasi kapasitas boks...</p>
        </div>
      ) : tree.length === 0 ? (
        <div className="rounded-xl border border-[#ECEEF5] bg-white py-16 text-center text-xs text-[#6B7185]">
          Tidak ada data boks yang cocok dengan filter lokasi atau pencarian Anda.
        </div>
      ) : (
        <div className={styles.campus} style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          gap: '32px 24px',
          overflow: 'hidden',
          padding: '24px',
        }}>
          {visibleBuildings.map(gedung => {
            const name = gedung.gedungNama
            const warehouse = /gudang|warehouse/i.test(name)
            const selected = entering === name
            const totalBoxes = gedung.ruanganList.reduce((sum, room) =>
              sum + room.rakList.reduce((count, rack) => count + rack.boxes.length, 0), 0)
            return inside !== name ? (
              <button key={name} type="button" className={styles.landmark}
                style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%', minWidth: 0, padding: 0 }}
                aria-label={`Masuk ke ${name}`}
                onClick={() => {
                  if (reduceMotion) setInside(name)
                  else setEntering(name)
                }}>
                <span className={styles.model} style={{ display: 'block', width: '100%', height: 380, flexShrink: 0 }}>
                  <LocationFacade warehouse={warehouse} entering={selected} onEntered={() => {
                    setInside(name)
                    setEntering(null)
                  }} />
                </span>
                <strong className={styles.buildingName} style={{ display: 'block', marginTop: 16, textAlign: 'center', lineHeight: 1.5, overflowWrap: 'anywhere' }}>{name}</strong>
                <span className={styles.counts} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 12 }}>
                  <span style={{ padding: '4px 10px', borderRadius: 6, background: '#e0f2fe', color: '#075985', fontSize: 12 }}>{gedung.ruanganList.length} Ruangan</span>
                  <span style={{ padding: '4px 10px', borderRadius: 6, background: '#e0f2fe', color: '#075985', fontSize: 12 }}>{totalBoxes} Boks</span>
                </span>
              </button>
            ) : (
              <motion.section key={name} className="w-full" style={{ gridColumn: "1 / -1" }}
                initial={{ opacity: 0, scale: reduceMotion ? 1 : 0.97 }}
                animate={{ opacity: 1, scale: 1 }}>
                <button type="button" autoFocus onClick={() => setInside(null)}
                  className="inline-flex items-center gap-2 py-2 text-sm font-semibold text-sky-800">
                  <ArrowLeft size={16} /> Semua bangunan
                </button>
                <h3 className="mt-2 text-xl font-bold">{name}</h3>
                      <div className="space-y-5 p-4 sm:p-5">
                        {gedung.ruanganList.map((ruangan) => (
                          <div
                            key={ruangan.ruanganNama}
                            className={`${styles.room} space-y-3 rounded-xl border border-[#dce5e7] bg-[#f8faf9] p-3.5 sm:p-4`}
                          >
                            <div className="flex items-center gap-2 text-xs font-bold text-[#1E3A5F]">
                              <DoorOpen className="h-4 w-4 text-[#0284C7]" />
                              <span>{ruangan.ruanganNama}</span>
                            </div>

                            <div className="space-y-4">
                              {ruangan.rakList.map((rak) => (
                                <div key={rak.rakNama} className="space-y-2.5">
                                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#475569]">
                                    <Layers className="h-3.5 w-3.5 text-[#64748B]" />
                                    <span>{rak.rakNama}</span>
                                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#0284C7] border border-[#E2E8F0]">
                                      {rak.boxes.length} Boks
                                    </span>
                                  </div>

                                  {layoutMode === 'card' ? (
                                    <motion.div layout className={`${styles.shelves} grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4`}>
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
                                            initial={{ opacity: 0, scale: 0.94, y: 12 }}
                                            animate={{ opacity: 1, scale: 1, y: 0 }}
                                            transition={{
                                              duration: 0.42,
                                              delay: Math.min(bIdx * 0.04, 0.3),
                                              ease: EASE_OUT,
                                            }}
                                            onClick={() => openBoksModal(boks)}
                                            className="group rounded-xl border border-[#E3E6F0] bg-white p-3.5 text-left shadow-2xs transition-colors hover:border-[#3BA4E8] hover:bg-[#FAFCFF] cursor-pointer"
                                          >
                                            <div className="flex items-start justify-between gap-2">
                                              <div className="flex items-center gap-2.5">
                                                <AnimatedBoxGraphic pct={pct} status={boks.status_boks} size={42} />
                                                <div>
                                                  <p className="font-mono text-xs font-bold text-[#1F2333] group-hover:text-[#0284C7]">
                                                    BOX {boks.nomor_boks}
                                                  </p>
                                                  <p className="text-[11px] text-[#64748B]">
                                                    {boks.dokumen_list.length} dokumen
                                                  </p>
                                                </div>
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

                                            <div className="mt-3 space-y-1.5">
                                              <div className="flex items-center justify-between text-[11px]">
                                                <span className="text-[#64748B]">Kapasitas Lembar</span>
                                                <span className="font-mono font-semibold text-[#1F2333]">
                                                  <AnimatedNumber value={totalLembar} /> / {maks} ({pct}%)
                                                </span>
                                              </div>
                                              <div className="h-2 w-full overflow-hidden rounded-full bg-[#ECEEF5]">
                                                <motion.div
                                                  initial={{ width: 0 }}
                                                  animate={{ width: `${pct}%` }}
                                                  transition={{ duration: 0.75, delay: 0.1, ease: EASE_OUT }}
                                                  className={`h-full rounded-full ${getProgressColor(pct, boks.status_boks)}`}
                                                />
                                              </div>
                                            </div>
                                          </motion.button>
                                        )
                                      })}
                                    </motion.div>
                                  ) : (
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
                                              <AnimatedBoxGraphic pct={pct} status={boks.status_boks} size={30} />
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
                            </div>
                          </div>
                        ))}
                      </div>
              </motion.section>
            )
          })}
        </div>
      )}

      {!loading && !selectedBuilding && totalPages > 1 && (
        <nav aria-label="Halaman bangunan" className="flex items-center justify-center gap-4 py-4">
          <button type="button" disabled={currentPage === 1}
            onClick={() => { setBuildingPage(currentPage - 1); setEntering(null) }}
            className="rounded-lg border px-4 py-2 disabled:opacity-40">Sebelumnya</button>
          <span aria-live="polite">Halaman {currentPage} dari {totalPages}</span>
          <button type="button" disabled={currentPage === totalPages}
            onClick={() => { setBuildingPage(currentPage + 1); setEntering(null) }}
            className="rounded-lg border px-4 py-2 disabled:opacity-40">Berikutnya</button>
        </nav>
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
