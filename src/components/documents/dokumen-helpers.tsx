'use client'

import React, { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { UserRole, DokumenStatus } from '@/types'
import type { DocRow } from '@/lib/dokumen-register'

export interface Kategori {
  id: string
  nama: string
}

export interface FormState {
  judul: string
  nomor_dokumen: string
  kategori_id: string
  deskripsi: string
  status: DokumenStatus
  lokasi_saat_ini: string
  tanggal_dokumen: string
  file: File | null
}

export const PRIVILEGED: UserRole[] = ['superadmin', 'pic_aktif', 'atasan_aktif', 'pic_inaktif', 'atasan_inaktif']
export const DEFAULT_PAGE_SIZE = 25
export const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const

// 3 Kategori resmi arsip (Keuangan, SDM, Kontrak)
export const blueprintKategori: Kategori[] = [
  { id: 'keu', nama: 'Keuangan' },
  { id: 'sdm', nama: 'SDM' },
  { id: 'ktr', nama: 'Kontrak' },
]

export const statusPill: Record<DokumenStatus, { label: string; className: string }> = {
  aktif: { label: 'Dokumen Aktif', className: 'border border-[#A7F3D0] bg-[#E7F6EC] text-[#137333] font-bold shadow-2xs' },
  menunggu_persetujuan: { label: 'Draft • Menunggu Hardcopy', className: 'border border-[#FDE68A] bg-[#FFF4DE] text-[#B45309] font-semibold' },
  inaktif: { label: 'Dokumen Inaktif', className: 'border border-[#FDE68A] bg-[#FEF3C7] text-[#B45309] font-bold shadow-2xs' },
  ditolak: { label: 'Ditolak', className: 'border border-[#F5C2C2] bg-[#FDECEC] text-[#D64545] font-semibold' },
  dibatalkan: { label: 'Dibatalkan', className: 'border border-[#F5C2C2] bg-[#FDECEC] text-[#800000] font-semibold' },
}

export const roleHeaderConfig: Record<
  UserRole,
  {
    badge: string
    badgeClass: string
    subtitle: string
  }
> = {
  superadmin: {
    badge: 'SUPERADMIN',
    badgeClass: 'bg-[#F3F4F6] text-[#374151] border-[#D1D5DB]',
    subtitle: 'Pusat kendali, pengelolaan master data, pengguna, dan administrasi seluruh arsip instansi',
  },
  pic_aktif: {
    badge: 'PIC ARSIP AKTIF',
    badgeClass: 'bg-[#E6F4EA] text-[#137333] border-[#CEEAD6]',
    subtitle: 'Mengunggah dokumen unit, memperbarui metadata, menyimpan fisik ke box, dan mengelola QR dokumen',
  },
  atasan_aktif: {
    badge: 'ATASAN ARSIP AKTIF',
    badgeClass: 'bg-[#FEF7E0] text-[#B06000] border-[#FEEFC3]',
    subtitle: 'Persetujuan akhir dokumen unit, pembatalan dokumen aktif, dan pengawasan retensi',
  },
  pic_inaktif: {
    badge: 'PIC ARSIP INAKTIF',
    badgeClass: 'bg-[#EAF5FD] text-[#1E86C8] border-[#BCE1F9]',
    subtitle: 'Pengelolaan arsip inaktif, pelayanan peminjaman, dan kapasitas gudang inaktif',
  },
  atasan_inaktif: {
    badge: 'ATASAN ARSIP INAKTIF',
    badgeClass: 'bg-[#F3E8FD] text-[#7E3FBF] border-[#E2CCF9]',
    subtitle: 'Memantau penerimaan berkas arsip Inaktif, mencatat penempatan berkas berdasarkan lokasi penyimpanan, dan mengawasi kapasitas gudang arsip Inaktif.',
  },
  staff: {
    badge: 'STAFF',
    badgeClass: 'bg-[#F1F3F4] text-[#5F6368] border-[#DADCE0]',
    subtitle: 'Katalog penelusuran dan pengunduhan arsip resmi perusahaan',
  },
}

// ============================================================
// HELPER
// ============================================================
export function todayISO() {
  return new Date().toISOString().slice(0, 10)
}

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
      if (progress < 1) {
        frameId = requestAnimationFrame(step)
      }
    }

    frameId = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frameId)
  }, [value, durationMs])

  return <>{display}</>
}

export function formatTanggal(iso: string | null) {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  return `${dd}/${mm}/${yyyy}`
}

export function formatWaktuUpload(iso: string | null): { tanggal: string; jam: string; lengkap: string } {
  if (!iso) return { tanggal: '-', jam: '', lengkap: '-' }
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return { tanggal: '-', jam: '', lengkap: '-' }
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  const tanggal = `${dd}/${mm}/${yyyy}`
  const jam = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false }).replace('.', ':')
  return { tanggal, jam: `${jam} WIB`, lengkap: `${tanggal} ${jam} WIB` }
}

export function formatSize(bytes: number | null) {
  if (!bytes) return '-'
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function sisaHari(iso: string | null) {
  if (!iso) return null
  const diff = new Date(iso).getTime() - Date.now()
  return Math.max(0, Math.ceil(diff / 86_400_000))
}

export const emptyForm = (kategoriId = ''): FormState => ({
  judul: '',
  nomor_dokumen: '',
  kategori_id: kategoriId,
  tanggal_dokumen: todayISO(),
  lokasi_saat_ini: 'Ruang PIC Arsip Aktif',
  deskripsi: '',
  status: 'menunggu_persetujuan',
  file: null,
})

// ============================================================
// KOMPONEN UI KECIL
// ============================================================
export function Modal({
  title,
  subtitle,
  onClose,
  children,
  maxWidth = 'max-w-lg',
}: {
  title: string
  subtitle?: string
  onClose: () => void
  children: React.ReactNode
  maxWidth?: string
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F2333]/40 p-4 backdrop-blur-[2px]" onClick={onClose}>
      <div
        className={`w-full ${maxWidth} max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#ECEEF5] px-6 py-4">
          <div>
            <h3 className="text-lg font-semibold text-[#1F2333]">{title}</h3>
            {subtitle && <p className="mt-0.5 text-sm text-[#6B7185]">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-[#8A90A2] hover:bg-[#F4F5FA] hover:text-[#1F2333]">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export const inputClass =
  'w-full rounded-lg border border-[#E3E6F0] bg-white px-3.5 py-2.5 text-sm text-[#1F2333] placeholder:text-[#A5ABBC] focus:border-[#3BA4E8] focus:outline-none focus:ring-2 focus:ring-[#3BA4E8]/15 disabled:bg-[#F7F8FC] disabled:text-[#8A90A2]'

export function Field({ label, required, children, hint }: { label: string; required?: boolean; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-[#1F2333]">
        {label} {required && <span className="text-[#D64545]">*</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-[#8A90A2]">{hint}</span>}
    </label>
  )
}

// ============================================================
// HALAMAN
// ============================================================
