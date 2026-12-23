'use client'

import React, { useEffect, useState } from 'react'
import { AlarmClock, Archive, Clock, FileStack } from 'lucide-react'

function AnimatedNumber({ value, durationMs = 950 }: { value: number; durationMs?: number }) {
  const [display, setDisplay] = useState(0)

  useEffect(() => {
    let frameId = 0
    const start = performance.now()
    const target = Math.max(0, value)
    if (target === 0) {
      setDisplay(0)
      return
    }
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs)
      const eased = 1 - Math.pow(1 - progress, 3)
      setDisplay(Math.round(target * eased))
      if (progress < 1) frameId = requestAnimationFrame(step)
    }
    frameId = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frameId)
  }, [value, durationMs])

  return <>{display}</>
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function DokumenSummaryCards(props: Record<string, any>) {
  const { isRoleInaktif, role, counts, selectedStatus, defaultStatus, setSelectedStatus, setPage } = props
  return (
    <>
              {(() => {
                type SummaryCardItem = {
                  label: string
                  hint?: string
                  value: number
                  filterKey: string
                  icon: React.ComponentType<{ className?: string }>
                  color: string
                  bar: string
                  iconBox: string
                }
                const summaryCards: SummaryCardItem[] = isRoleInaktif
                  ? [
                    { label: 'Total Dokumen Arsip Inaktif', hint: 'Arsip gudang inaktif', value: counts.inaktif, filterKey: 'inaktif', icon: FileStack, color: 'text-[#1F2333]', bar: 'bg-[#3BA4E8]', iconBox: 'bg-[#EAF5FD] text-[#3BA4E8]' },
                    { label: 'Belum Masuk Boks', hint: 'Perlu penempatan rak & boks', value: counts.inaktif_belum_boks, filterKey: 'belum_masuk_boks', icon: Archive, color: 'text-[#B06000]', bar: 'bg-[#F59E0B]', iconBox: 'bg-[#FEF7E0] text-[#B06000]' },
                  ]
                  : role === 'staff'
                    ? [
                      { label: 'Total Dokumen Arsip Aktif', value: counts.aktif, filterKey: 'aktif', icon: FileStack, color: 'text-[#1F2333]', bar: 'bg-[#3BA4E8]', iconBox: 'bg-[#EAF5FD] text-[#3BA4E8]' },
                      { label: 'Akan Kadaluarsa', hint: 'Sisa masa aktif < 90 hari (dari 3 thn)', value: counts.akan_kadaluarsa, filterKey: 'akan_kadaluarsa', icon: AlarmClock, color: 'text-[#D64545]', bar: 'bg-[#EA4335]', iconBox: 'bg-[#FDECEC] text-[#D64545]' },
                    ]
                    : [
                      { label: 'Total Dokumen Arsip Aktif', value: counts.aktif, filterKey: 'aktif', icon: FileStack, color: 'text-[#1F2333]', bar: 'bg-[#3BA4E8]', iconBox: 'bg-[#EAF5FD] text-[#3BA4E8]' },
                      { label: 'Menunggu Berkas Fisik', hint: 'Dokumen digital / menunggu hardcopy', value: counts.menunggu_berkas_fisik, filterKey: 'menunggu_berkas_fisik', icon: Clock, color: 'text-[#7E3FBF]', bar: 'bg-[#8B5CF6]', iconBox: 'bg-[#F3E8FD] text-[#7E3FBF]' },
                      { label: 'Belum Masuk Boks', hint: 'Perlu penempatan rak & boks', value: counts.aktif_belum_boks, filterKey: 'belum_masuk_boks', icon: Archive, color: 'text-[#B06000]', bar: 'bg-[#F59E0B]', iconBox: 'bg-[#FEF7E0] text-[#B06000]' },
                      { label: 'Akan Kadaluarsa', hint: 'Sisa masa aktif < 90 hari (dari 3 thn)', value: counts.akan_kadaluarsa, filterKey: 'akan_kadaluarsa', icon: AlarmClock, color: 'text-[#D64545]', bar: 'bg-[#EA4335]', iconBox: 'bg-[#FDECEC] text-[#D64545]' },
                    ]
                return (
                  <div className={`grid grid-cols-2 gap-2.5 sm:gap-4 ${summaryCards.length === 4 ? 'lg:grid-cols-4' : 'sm:grid-cols-2'}`}>
                    {summaryCards.map((s) => {
                      const Icon = s.icon
                      const isActiveCard = selectedStatus === s.filterKey
                      return (
                        <button
                          type="button"
                          key={s.label}
                          onClick={() => {
                            setSelectedStatus((prev: string) => (prev === s.filterKey ? defaultStatus : s.filterKey))
                            setPage(1)
                          }}
                          title={isActiveCard ? 'Klik lagi untuk menampilkan semua dokumen' : `Klik untuk menampilkan daftar ${s.label}`}
                          className={`group relative flex w-full items-start justify-between gap-2 overflow-hidden rounded-2xl border bg-white p-3 text-left sm:p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-all duration-300 ease-out hover:-translate-y-1 hover:shadow-md cursor-pointer ${isActiveCard
                            ? 'border-[#3BA4E8] ring-2 ring-[#3BA4E8]/25'
                            : 'border-[#ECEEF5] hover:border-[#D5E6F5]'
                            }`}
                        >
                          <span className={`absolute left-0 top-0 bottom-0 transition-all duration-300 ${isActiveCard ? 'w-1.5' : 'w-1 group-hover:w-1.5'} ${s.bar}`} />
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-medium text-[#64748B] truncate">{s.label}</p>
                            {s.hint && <p className="text-[11px] text-[#9AA0B2] truncate">{s.hint}</p>}
                            <p className={`mt-1.5 sm:mt-2 text-2xl sm:text-[28px] font-bold tracking-tight tabular-nums ${s.color}`}>
                              <AnimatedNumber value={s.value} durationMs={950} />
                            </p>
                          </div>
                          <span className={`flex h-8 w-8 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl transition-transform duration-300 ease-out group-hover:scale-110 group-hover:-rotate-3 ${s.iconBox}`}>
                            <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )
              })()}

    </>
  )
}
