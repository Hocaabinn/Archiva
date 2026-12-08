'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ListFilter } from 'lucide-react'

const LEBAR = 240

/** Judul kolom tabel dengan tombol ikon yang membuka panel filter / urutan. */
export function FilterKolom({
  label,
  aktif,
  children,
}: {
  label: string
  aktif: boolean
  children: React.ReactNode
}) {
  const [posisi, setPosisi] = useState<{ top: number; left: number } | null>(null)
  const tombolRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!posisi) return
    const tutup = (e: Event) => {
      const target = e.target as Node
      if (panelRef.current?.contains(target) || tombolRef.current?.contains(target)) return
      setPosisi(null)
    }
    const tombolEsc = (e: KeyboardEvent) => e.key === 'Escape' && setPosisi(null)
    document.addEventListener('mousedown', tutup)
    document.addEventListener('keydown', tombolEsc)
    window.addEventListener('scroll', tutup, true)
    window.addEventListener('resize', tutup)
    return () => {
      document.removeEventListener('mousedown', tutup)
      document.removeEventListener('keydown', tombolEsc)
      window.removeEventListener('scroll', tutup, true)
      window.removeEventListener('resize', tutup)
    }
  }, [posisi])

  const buka = () => {
    if (posisi) return setPosisi(null)
    const r = tombolRef.current!.getBoundingClientRect()
    setPosisi({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - LEBAR - 8)) })
  }

  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      {label}
      <button
        ref={tombolRef}
        type="button"
        onClick={buka}
        title={`Filter ${label}`}
        aria-label={`Filter ${label}`}
        aria-expanded={Boolean(posisi)}
        className={`rounded p-0.5 cursor-pointer ${aktif ? 'bg-[#3BA4E8] text-white' : 'text-[#9AA0B2] hover:bg-[#E0F2FE] hover:text-[#1E86C8]'}`}
      >
        <ListFilter className="h-3.5 w-3.5" />
      </button>
      {posisi &&
        createPortal(
          <div
            ref={panelRef}
            style={{ top: posisi.top, left: posisi.left, width: LEBAR }}
            className="fixed z-50 space-y-2 rounded-lg border border-[#E3E6F0] bg-white p-3 text-left text-xs font-normal text-[#111827] shadow-lg"
          >
            {children}
          </div>,
          document.body
        )}
    </span>
  )
}
