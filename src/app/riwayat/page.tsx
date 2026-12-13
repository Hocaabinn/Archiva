'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import { AppLayout } from '@/components/layout/app-layout'
import { createClient } from '@/lib/supabase/client'
import {
  History,
  Search,
  Filter,
  FileSpreadsheet,
  RefreshCw,
  Loader2,
  X,
} from 'lucide-react'

interface LogEntry {
  id: string
  dokumen_id?: string
  user_id?: string
  aksi: string
  keterangan: string
  created_at: string
  dokumen?: {
    id: string
    kode_arsip: string
    judul: string
    status: string
  }
  user?: {
    id: string
    nama_lengkap?: string
    email?: string
    role?: string
    jabatan?: string
  }
}

interface DocOption {
  id: string
  kode_arsip: string
  judul: string
}

interface UserOption {
  id: string
  nama_lengkap: string
  email: string
  role: string
}

type HeaderFilterCol = 'waktu' | 'dokumen' | 'aksi' | 'pelaku' | null

const aksiLabels: Record<string, { label: string; className: string }> = {
  upload: { label: 'Upload', className: 'bg-[#EEF7FD] text-[#0284C7] border-[#BAE6FD]' },
  verifikasi: { label: 'Verifikasi PIC', className: 'bg-[#FFF4DE] text-[#C98A1B] border-[#FDE68A]' },
  approve: { label: 'Approve Atasan', className: 'bg-[#E7F6EC] text-[#2F9E5B] border-[#BBF7D0]' },
  tolak: { label: 'Ditolak', className: 'bg-[#FDECEC] text-[#D64545] border-[#FECACA]' },
  download: { label: 'Download', className: 'bg-[#F0FDF4] text-[#15803D] border-[#DCFCE7]' },
  pindah_inaktif: { label: 'Pindah Inaktif', className: 'bg-[#F3F4F6] text-[#4B5563] border-[#E5E7EB]' },
  peminjaman: { label: 'Peminjaman', className: 'bg-[#FDF4FF] text-[#A21CAF] border-[#F5D0FE]' },
  serah_terima: { label: 'Serah Terima', className: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]' },
  pembatalan: { label: 'Pembatalan', className: 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]' },
  entri: { label: 'Entri', className: 'bg-[#EEF7FD] text-[#0284C7] border-[#BAE6FD]' },
  lihat: { label: 'Lihat', className: 'bg-[#F3F4F6] text-[#4B5563] border-[#E5E7EB]' },
  login: { label: 'Login', className: 'bg-[#EEF2FF] text-[#4F46E5] border-[#C7D2FE]' },
  master_data: { label: 'Master Data', className: 'bg-[#F5F3FF] text-[#7C3AED] border-[#DDD6FE]' },
}

const ROLE_OPTIONS: { value: string; label: string }[] = [
  { value: 'superadmin', label: 'Superadmin' },
  { value: 'pic_aktif', label: 'PIC Arsip Aktif' },
  { value: 'atasan_aktif', label: 'Atasan Arsip Aktif' },
  { value: 'pic_inaktif', label: 'PIC Arsip Inaktif' },
  { value: 'atasan_inaktif', label: 'Atasan Arsip Inaktif' },
  { value: 'staff', label: 'Staff' },
]

const TAMPIL_MAKS = 200
const EKSPOR_MAKS = 5000

/** Tanggal kalender WIB (YYYY-MM-DD), geser hari dari hari ini. */
function tanggalWIB(offsetHari = 0) {
  const d = new Date(Date.now() - offsetHari * 86400000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d)
}

function parseKodeParts(kode?: string | null) {
  const parts = (kode || '').split('_')
  if (parts.length === 4) {
    return {
      tahun: parts[0] || '-',
      kodePerusahaan: parts[1] || '-',
      noPayment: parts[2] || '-',
      docVoucher: parts[3] || '-',
      isStructured: true,
    }
  }
  return {
    tahun: '-',
    kodePerusahaan: '-',
    noPayment: kode || '-',
    docVoucher: '-',
    isStructured: false,
  }
}

/** Halaman log riwayat aktivitas audit kearsipan dengan filter pada tajuk kolom tabel. */
export default function RiwayatPage() {
  const [supabase] = useState(() => createClient())

  const [logs, setLogs] = useState<LogEntry[]>([])
  const [docOptions, setDocOptions] = useState<DocOption[]>([])
  const [userOptions, setUserOptions] = useState<UserOption[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isExporting, setIsExporting] = useState(false)

  // Filter State (diaktifkan lewat ikon filter di header kolom tabel)
  const [selectedDokumenId, setSelectedDokumenId] = useState<string>('semua')
  const [selectedUserId, setSelectedUserId] = useState<string>('semua')
  const [selectedAksi, setSelectedAksi] = useState<string>('semua')
  const [selectedRole, setSelectedRole] = useState<string>('semua')
  const [startDate, setStartDate] = useState<string>('')
  const [endDate, setEndDate] = useState<string>('')
  const [searchQuery, setSearchQuery] = useState<string>('')

  // Popover Filter di Header Tabel
  const [openHeaderFilter, setOpenHeaderFilter] = useState<HeaderFilterCol>(null)
  const [filterPos, setFilterPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 })
  const popoverRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('[data-header-filter-btn="true"]')) return
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setOpenHeaderFilter(null)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [])

  const toggleHeaderFilter = (col: Exclude<HeaderFilterCol, null>, e: React.MouseEvent<HTMLButtonElement>) => {
    if (openHeaderFilter === col) {
      setOpenHeaderFilter(null)
      return
    }
    const rect = e.currentTarget.getBoundingClientRect()
    const width = col === 'waktu' || col === 'dokumen' ? 270 : 230
    const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12)
    setFilterPos({ top: rect.bottom + 6, left })
    setOpenHeaderFilter(col)
  }

  // Load Pilihan Filter Dokumen & Pengguna
  useEffect(() => {
    async function loadFilterOptions() {
      try {
        const [{ data: docs }, { data: users }] = await Promise.all([
          supabase.from('dokumen').select('id, kode_arsip, judul').order('kode_arsip', { ascending: false }),
          supabase.from('profiles').select('id, nama_lengkap, email, role').order('nama_lengkap', { ascending: true }),
        ])
        if (docs) setDocOptions(docs)
        if (users) setUserOptions(users)
      } catch (err) {
        console.error('Error loading filter options:', err)
      }
    }
    loadFilterOptions()
  }, [supabase])

  const buildParams = useCallback(
    (limit: number) => {
      const params = new URLSearchParams()
      params.set('limit', String(limit))
      if (selectedDokumenId !== 'semua') params.set('dokumen_id', selectedDokumenId)
      if (selectedUserId !== 'semua') params.set('user_id', selectedUserId)
      if (selectedAksi !== 'semua') params.set('aksi', selectedAksi)
      if (selectedRole !== 'semua') params.set('role', selectedRole)
      if (startDate) params.set('start_date', startDate)
      if (endDate) params.set('end_date', endDate)
      if (searchQuery.trim()) params.set('q', searchQuery.trim())
      return params
    },
    [selectedDokumenId, selectedUserId, selectedAksi, selectedRole, startDate, endDate, searchQuery]
  )

  const fetchLogs = useCallback(async () => {
    setIsLoading(true)
    try {
      const res = await fetch(`/api/riwayat?${buildParams(TAMPIL_MAKS).toString()}`)
      const data = await res.json()
      if (data.data) setLogs(data.data)
    } catch (err) {
      console.error('Error fetching logs:', err)
    } finally {
      setIsLoading(false)
    }
  }, [buildParams])

  useEffect(() => {
    fetchLogs()
  }, [fetchLogs])

  const formatTanggalWIB = (iso: string) => {
    if (!iso) return '-'
    const d = new Date(iso)
    const tgl = d.toLocaleDateString('en-GB', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
    const jam = d.toLocaleTimeString('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
    })
    return `${tgl}, ${jam} WIB`
  }

  // Ekspor Excel (.xlsx) rapi menyamping kiri-kanan
  const handleExportExcel = async () => {
    if (logs.length === 0 || isExporting) return
    setIsExporting(true)
    try {
      const res = await fetch(`/api/riwayat?${buildParams(EKSPOR_MAKS).toString()}`)
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal mengambil data ekspor')
      const list: LogEntry[] = json.data || []

      const { default: writeXlsxFile } = await import('write-excel-file/browser')
      const kolom: { judul: string; lebar: number; tengah?: boolean }[] = [
        { judul: 'No.', lebar: 6, tengah: true },
        { judul: 'Waktu (WIB)', lebar: 24, tengah: true },
        { judul: 'Tahun', lebar: 9, tengah: true },
        { judul: 'Kode Perusahaan', lebar: 16, tengah: true },
        { judul: 'No. Payment', lebar: 16, tengah: true },
        { judul: 'Doc Voucher', lebar: 16, tengah: true },
        { judul: 'Judul Dokumen', lebar: 34 },
        { judul: 'Jenis Aksi', lebar: 16, tengah: true },
        { judul: 'Pelaku / Pengguna', lebar: 24 },
        { judul: 'Peran', lebar: 18, tengah: true },
        { judul: 'Keterangan Aktivitas', lebar: 54 },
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

      const baris = list.map((l, idx) => {
        const p = parseKodeParts(l.dokumen?.kode_arsip)
        const values: Array<string | number> = [
          idx + 1,
          formatTanggalWIB(l.created_at),
          p.tahun,
          p.kodePerusahaan,
          p.noPayment,
          p.docVoucher,
          l.dokumen?.judul || 'Aktivitas Sistem / Master',
          aksiLabels[l.aksi]?.label || l.aksi,
          l.user?.nama_lengkap || l.user?.email || 'Sistem Otomatis (Cron)',
          l.user?.role?.toUpperCase() || '-',
          l.keterangan || '-',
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

      await writeXlsxFile([kepala, ...baris], {
        columns: kolom.map((k) => ({ width: k.lebar })),
        sheet: 'Log Riwayat Audit',
        stickyRowsCount: 1,
        orientation: 'landscape',
      }).toFile(`log-riwayat-${tanggalWIB()}.xlsx`)
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Download Excel gagal')
    } finally {
      setIsExporting(false)
    }
  }

  const handleResetFilter = () => {
    setSelectedDokumenId('semua')
    setSelectedUserId('semua')
    setSelectedAksi('semua')
    setSelectedRole('semua')
    setStartDate('')
    setEndDate('')
    setSearchQuery('')
    setOpenHeaderFilter(null)
  }

  const hasActiveFilters =
    selectedDokumenId !== 'semua' ||
    selectedUserId !== 'semua' ||
    selectedAksi !== 'semua' ||
    selectedRole !== 'semua' ||
    Boolean(startDate) ||
    Boolean(endDate) ||
    searchQuery.trim() !== ''

  return (
    <AppLayout>
      <div className="mx-auto max-w-7xl space-y-4">
        {/* Header Halaman */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <History className="h-6 w-6 text-[#1E3A5F]" />
              <h1 className="text-2xl font-serif font-bold tracking-tight text-[#111827] sm:text-3xl">
                Log Riwayat &amp; Jejak Audit
              </h1>
            </div>
            <p className="text-sm text-[#4B5E76]">
              Seluruh peristiwa kearsipan tercatat permanen. Gunakan ikon filter pada tajuk kolom tabel atau unduh ke Excel.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={logs.length === 0 || isExporting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#15803D] disabled:opacity-50 cursor-pointer"
            >
              {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
              <span>Download Excel</span>
            </button>
            <button
              type="button"
              onClick={fetchLogs}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD7E3] bg-white px-3.5 py-2 text-xs font-medium text-[#1E3A5F] hover:bg-[#F8FAFC] transition-colors cursor-pointer shadow-2xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Segarkan</span>
            </button>
          </div>
        </div>

        {/* Bar Pencarian Ringkas */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-[#CBD7E3] bg-white px-3.5 py-2.5 shadow-2xs">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari keterangan, no. payment, judul dokumen, atau pelaku..."
              className="w-full h-8 pl-8 pr-3 text-xs bg-transparent focus:outline-none text-[#111827]"
            />
          </div>
          <div className="flex items-center gap-2.5 text-xs text-[#64748B] shrink-0">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilter}
                className="inline-flex items-center gap-1 rounded-md bg-[#F1F5F9] px-2.5 py-1 text-[11px] font-semibold text-[#475569] hover:bg-[#E2E8F0] cursor-pointer"
              >
                <X className="h-3 w-3" />
                <span>Reset Filter</span>
              </button>
            )}
            <span>
              Ditemukan <strong className="text-[#111827]">{logs.length}</strong> catatan
            </span>
          </div>
        </div>

        {/* Tabel Rekaman Buku Log */}
        <div className="rounded-xl border border-[#CBD7E3] bg-white shadow-xs overflow-hidden">
          {isLoading ? (
            <div className="py-16 text-center text-xs text-[#64748B] flex flex-col items-center justify-center gap-2">
              <Loader2 className="h-6 w-6 animate-spin text-[#1E3A5F]" />
              <span>Memuat log riwayat...</span>
            </div>
          ) : logs.length === 0 ? (
            <div className="p-12 text-center text-xs text-[#64748B]">
              <History className="mx-auto h-10 w-10 text-[#CBD7E3] mb-2" />
              <p className="font-semibold text-sm text-[#111827]">Tidak Ada Catatan Riwayat</p>
              <p className="mt-0.5">Tidak ada peristiwa yang cocok dengan kriteria filter yang Anda pilih.</p>
            </div>
          ) : (
            <div className="max-h-[66vh] overflow-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 z-10 bg-[#F8FAFC] shadow-[0_1px_0_#CBD7E3]">
                  <tr className="border-b border-[#CBD7E3] text-[#1E3A5F] font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-3 w-12 text-center whitespace-nowrap">No</th>
                    <th className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        data-header-filter-btn="true"
                        onClick={(e) => toggleHeaderFilter('waktu', e)}
                        className="inline-flex items-center gap-1.5 hover:text-[#0284C7] cursor-pointer"
                      >
                        <span>Waktu</span>
                        <Filter className={`h-3.5 w-3.5 ${startDate || endDate ? 'text-[#0284C7] fill-[#0284C7]/20' : 'text-[#94A3B8]'}`} />
                      </button>
                    </th>
                    <th className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        data-header-filter-btn="true"
                        onClick={(e) => toggleHeaderFilter('dokumen', e)}
                        className="inline-flex items-center gap-1.5 hover:text-[#0284C7] cursor-pointer"
                      >
                        <span>Dokumen Terkait</span>
                        <Filter className={`h-3.5 w-3.5 ${selectedDokumenId !== 'semua' ? 'text-[#0284C7] fill-[#0284C7]/20' : 'text-[#94A3B8]'}`} />
                      </button>
                    </th>
                    <th className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        data-header-filter-btn="true"
                        onClick={(e) => toggleHeaderFilter('aksi', e)}
                        className="inline-flex items-center gap-1.5 hover:text-[#0284C7] cursor-pointer"
                      >
                        <span>Jenis Aksi</span>
                        <Filter className={`h-3.5 w-3.5 ${selectedAksi !== 'semua' ? 'text-[#0284C7] fill-[#0284C7]/20' : 'text-[#94A3B8]'}`} />
                      </button>
                    </th>
                    <th className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        data-header-filter-btn="true"
                        onClick={(e) => toggleHeaderFilter('pelaku', e)}
                        className="inline-flex items-center gap-1.5 hover:text-[#0284C7] cursor-pointer"
                      >
                        <span>Pelaku / Pengguna</span>
                        <Filter
                          className={`h-3.5 w-3.5 ${
                            selectedUserId !== 'semua' || selectedRole !== 'semua'
                              ? 'text-[#0284C7] fill-[#0284C7]/20'
                              : 'text-[#94A3B8]'
                          }`}
                        />
                      </button>
                    </th>
                    <th className="py-3 px-4 whitespace-nowrap">Keterangan Aktivitas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {logs.map((log, idx) => {
                    const badge = aksiLabels[log.aksi] || {
                      label: log.aksi,
                      className: 'bg-[#F8FAFC] text-[#1E3A5F] border-[#CBD7E3]',
                    }
                    const p = parseKodeParts(log.dokumen?.kode_arsip)
                    return (
                      <tr key={log.id} className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="py-2.5 px-3 text-center font-mono text-[#64748B] whitespace-nowrap">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap font-mono text-[11px] text-[#64748B]">
                          {formatTanggalWIB(log.created_at)}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {log.dokumen ? (
                            <div className="flex items-center gap-2">
                              <Link
                                href={`/dokumen/${log.dokumen.id}`}
                                className="font-semibold text-[#1E3A5F] hover:text-[#0284C7] hover:underline"
                              >
                                {log.dokumen.judul}
                              </Link>
                              <span className="font-mono text-[11px] text-[#64748B]">
                                {p.isStructured ? `(${p.noPayment} · ${p.tahun})` : `(${log.dokumen.kode_arsip})`}
                              </span>
                            </div>
                          ) : (
                            <span className="text-[#94A3B8] italic">Aktivitas Sistem / Master</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {log.user ? (
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-[#111827]">
                                {log.user.nama_lengkap || log.user.email}
                              </span>
                              <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-semibold text-[#64748B]">
                                {log.user.jabatan || log.user.role?.toUpperCase()}
                              </span>
                            </div>
                          ) : (
                            <span className="text-[#64748B] italic">Sistem Otomatis (Cron)</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-[#334155] whitespace-nowrap">
                          {log.keterangan}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* POPOVER FILTER HEADER TABEL */}
        {openHeaderFilter && (
          <div
            ref={popoverRef}
            style={{ top: filterPos.top, left: filterPos.left }}
            className="fixed z-50 w-64 rounded-xl border border-[#CBD7E3] bg-white p-3 shadow-lg text-xs space-y-2.5"
          >
            {openHeaderFilter === 'waktu' && (
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase text-[#1E3A5F]">Filter Rentang Waktu</p>
                <div className="grid grid-cols-3 gap-1">
                  {[
                    { l: 'Hari ini', d: 0 },
                    { l: '7 hari', d: 6 },
                    { l: '30 hari', d: 29 },
                  ].map((p) => (
                    <button
                      key={p.l}
                      type="button"
                      onClick={() => {
                        setStartDate(tanggalWIB(p.d))
                        setEndDate(tanggalWIB(0))
                        setOpenHeaderFilter(null)
                      }}
                      className="rounded-md border border-[#CBD7E3] bg-[#F8FAFC] py-1 text-[11px] font-semibold text-[#1E3A5F] hover:bg-[#EEF7FD] cursor-pointer"
                    >
                      {p.l}
                    </button>
                  ))}
                </div>
                <div className="space-y-1.5 border-t border-[#ECEEF5] pt-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-[#64748B] mb-0.5">Dari</label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full h-8 px-2 text-xs border border-[#CBD7E3] rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-[#64748B] mb-0.5">Sampai</label>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full h-8 px-2 text-xs border border-[#CBD7E3] rounded-md"
                    />
                  </div>
                </div>
              </div>
            )}

            {openHeaderFilter === 'dokumen' && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase text-[#1E3A5F]">Filter Dokumen Terkait</p>
                <select
                  value={selectedDokumenId}
                  onChange={(e) => {
                    setSelectedDokumenId(e.target.value)
                    setOpenHeaderFilter(null)
                  }}
                  className="w-full h-8 px-2 text-xs border border-[#CBD7E3] rounded-md bg-white"
                >
                  <option value="semua">Semua Dokumen</option>
                  {docOptions.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.judul} ({doc.kode_arsip})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {openHeaderFilter === 'aksi' && (
              <div className="space-y-1 max-h-64 overflow-y-auto">
                <p className="text-[11px] font-bold uppercase text-[#1E3A5F] mb-1">Filter Jenis Aksi</p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAksi('semua')
                    setOpenHeaderFilter(null)
                  }}
                  className={`w-full text-left px-2 py-1.5 rounded-md cursor-pointer ${
                    selectedAksi === 'semua' ? 'bg-[#E0F2FE] font-semibold text-[#0369A1]' : 'hover:bg-[#F8FAFC]'
                  }`}
                >
                  Semua Jenis Aksi
                </button>
                {Object.entries(aksiLabels).map(([val, m]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setSelectedAksi(val)
                      setOpenHeaderFilter(null)
                    }}
                    className={`w-full text-left px-2 py-1.5 rounded-md cursor-pointer ${
                      selectedAksi === val ? 'bg-[#E0F2FE] font-semibold text-[#0369A1]' : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}

            {openHeaderFilter === 'pelaku' && (
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase text-[#1E3A5F]">Filter Pelaku &amp; Peran</p>
                <div>
                  <label className="block text-[10px] font-semibold text-[#64748B] mb-0.5">Pengguna</label>
                  <select
                    value={selectedUserId}
                    onChange={(e) => {
                      setSelectedUserId(e.target.value)
                      setOpenHeaderFilter(null)
                    }}
                    className="w-full h-8 px-2 text-xs border border-[#CBD7E3] rounded-md bg-white"
                  >
                    <option value="semua">Semua Pengguna</option>
                    {userOptions.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.nama_lengkap} ({u.role.toUpperCase()})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-[#64748B] mb-0.5">Peran Pelaku</label>
                  <select
                    value={selectedRole}
                    onChange={(e) => {
                      setSelectedRole(e.target.value)
                      setOpenHeaderFilter(null)
                    }}
                    className="w-full h-8 px-2 text-xs border border-[#CBD7E3] rounded-md bg-white"
                  >
                    <option value="semua">Semua Peran</option>
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </AppLayout>
  )
}
