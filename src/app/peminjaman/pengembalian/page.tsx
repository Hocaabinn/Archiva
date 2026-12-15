'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { AppLayout } from '@/components/layout/app-layout'
import { createClient } from '@/lib/supabase/client'
import {
  RotateCcw,
  Search,
  FileText,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Loader2,
  ArrowLeft,
  Eye,
  X,
  Filter,
  ArrowUpDown,
  MapPin,
  Calendar,
  FileSpreadsheet,
} from 'lucide-react'

interface PeminjamanItem {
  id: string
  peminjam_id: string
  status: string
  pengembalian_diajukan_at?: string | null
  alasan_pengembalian?: string | null
  keperluan?: string | null
  tanggal_pinjam?: string | null
  dokumen?: {
    id: string
    kode_arsip: string
    judul: string
    status?: string
    lokasi_saat_ini?: string | null
    disetujui_oleh?: string | null
  } | null
  peminjam?: {
    nama_lengkap?: string | null
    email?: string | null
  } | null
}

const formatDate = (value?: string | null) =>
  value
    ? new Date(value).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' })
    : null

export default function PengembalianArsipPage() {
  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState<PeminjamanItem[]>([])
  const [search, setSearch] = useState('')
  const [processingId, setProcessingId] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [currentUserId, setCurrentUserId] = useState<string>('')
  const [currentUserRole, setCurrentUserRole] = useState<string>('staff')
  const [detailItem, setDetailItem] = useState<PeminjamanItem | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [rejectItem, setRejectItem] = useState<PeminjamanItem | null>(null)
  const [alasanTolakKembali, setAlasanTolakKembali] = useState('')

  // Filter & Sort Header Tabel
  const [filterPeminjam, setFilterPeminjam] = useState<string>('semua')
  const [filterStatusKembali, setFilterStatusKembali] = useState<'semua' | 'menunggu_pic' | 'menunggu_peminjam'>('semua')
  const [filterTanggalDari, setFilterTanggalDari] = useState<string>('')
  const [filterTanggalSampai, setFilterTanggalSampai] = useState<string>('')
  const [sortBy, setSortBy] = useState<'terbaru' | 'terlama' | 'judul_asc' | 'judul_desc'>('terbaru')
  const [openHeaderFilter, setOpenHeaderFilter] = useState<'peminjam' | 'tanggal' | 'status' | null>(null)
  const [filterPopoverPos, setFilterPopoverPos] = useState<{ top: number; left: number } | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)

  const toggleHeaderFilter = (
    key: 'peminjam' | 'tanggal' | 'status',
    e: React.MouseEvent<HTMLButtonElement>
  ) => {
    if (openHeaderFilter === key) {
      setOpenHeaderFilter(null)
      setFilterPopoverPos(null)
      return
    }
    const rect = e.currentTarget.getBoundingClientRect()
    const maxLeft = typeof window !== 'undefined' ? window.innerWidth - 280 : rect.left
    setFilterPopoverPos({
      top: rect.bottom + 6,
      left: Math.max(12, Math.min(rect.left, maxLeft)),
    })
    setOpenHeaderFilter(key)
  }

  useEffect(() => {
    if (!openHeaderFilter) return
    const handleOutside = (e: MouseEvent) => {
      if (popoverRef.current && popoverRef.current.contains(e.target as Node)) return
      const target = e.target as HTMLElement | null
      if (target?.closest('[data-header-filter-btn="true"]')) return
      setOpenHeaderFilter(null)
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenHeaderFilter(null)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [openHeaderFilter])

  const handleOpenDetail = (item: PeminjamanItem) => {
    setPreviewUrl(null)
    setPreviewLoading(false)
    setDetailItem(item)
  }

  const handlePreviewFile = async (dokumenId: string) => {
    if (previewUrl) {
      setPreviewUrl(null)
      return
    }
    setPreviewLoading(true)
    try {
      const res = await fetch(`/api/dokumen/${dokumenId}/download?json=true&preview=true`)
      const json = await res.json()
      if (!res.ok || !json.signedUrl) {
        throw new Error(json.error || 'Gagal memuat pratinjau file.')
      }
      setPreviewUrl(json.signedUrl)
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal membuka pratinjau file.')
    } finally {
      setPreviewLoading(false)
    }
  }

  const loadData = useCallback(async () => {
    setLoading(true)
    setErrorMsg(null)
    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (user) {
        setCurrentUserId(user.id)
        const { data: profile } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .single()
        if (profile?.role) setCurrentUserRole(profile.role)
      }

      const res = await fetch('/api/peminjaman')
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal memuat daftar peminjaman.')
      const list: PeminjamanItem[] = json.data || json.peminjaman || []
      setItems(list.filter((i) => i.status?.toLowerCase() === 'dipinjam'))
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal memuat data pengembalian arsip.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  const peminjamOptions = useMemo(() => {
    const map = new Map<string, string>()
    items.forEach((i) => {
      const nama = i.peminjam?.nama_lengkap || i.peminjam?.email
      if (i.peminjam_id && nama) map.set(i.peminjam_id, nama)
    })
    return Array.from(map.entries()).map(([id, nama]) => ({ id, nama }))
  }, [items])

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = items.filter((item) => {
      const sudahAjukan = Boolean(item.pengembalian_diajukan_at)
      if (filterStatusKembali === 'menunggu_pic' && !sudahAjukan) return false
      if (filterStatusKembali === 'menunggu_peminjam' && sudahAjukan) return false
      if (filterPeminjam !== 'semua' && item.peminjam_id !== filterPeminjam) return false

      if (filterTanggalDari || filterTanggalSampai) {
        const rawDate = item.pengembalian_diajukan_at || item.tanggal_pinjam
        const ymd = rawDate ? new Date(rawDate).toISOString().slice(0, 10) : ''
        if (filterTanggalDari && ymd < filterTanggalDari) return false
        if (filterTanggalSampai && ymd > filterTanggalSampai) return false
      }

      if (q) {
        const kode = item.dokumen?.kode_arsip?.toLowerCase() || ''
        const judul = item.dokumen?.judul?.toLowerCase() || ''
        const peminjam = (item.peminjam?.nama_lengkap || item.peminjam?.email || '').toLowerCase()
        const keperluan = (item.keperluan || '').toLowerCase()
        if (!kode.includes(q) && !judul.includes(q) && !peminjam.includes(q) && !keperluan.includes(q)) {
          return false
        }
      }
      return true
    })

    return [...list].sort((a, b) => {
      if (sortBy === 'judul_asc') return (a.dokumen?.judul || '').localeCompare(b.dokumen?.judul || '', 'id')
      if (sortBy === 'judul_desc') return (b.dokumen?.judul || '').localeCompare(a.dokumen?.judul || '', 'id')
      const ta = new Date(a.pengembalian_diajukan_at || a.tanggal_pinjam || 0).getTime()
      const tb = new Date(b.pengembalian_diajukan_at || b.tanggal_pinjam || 0).getTime()
      return sortBy === 'terlama' ? ta - tb : tb - ta
    })
  }, [items, search, filterPeminjam, filterStatusKembali, filterTanggalDari, filterTanggalSampai, sortBy])

  const handleKembalikan = async (
    id: string,
    judul?: string,
    payload?: { aksi?: 'terima' | 'tolak_kembali'; alasan_tolak_kembali?: string }
  ) => {
    setErrorMsg(null)
    setSuccessMsg(null)
    setProcessingId(id)
    try {
      const res = await fetch(`/api/peminjaman/${id}/kembali`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload || {}),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal memproses pengembalian arsip.')

      setSuccessMsg(json.message || `Arsip "${judul || id}" berhasil diproses.`)
      setDetailItem(null)
      setRejectItem(null)
      setAlasanTolakKembali('')
      await loadData()
    } catch (err: any) {
      setErrorMsg(err?.message || 'Terjadi kesalahan saat memproses arsip.')
    } finally {
      setProcessingId(null)
    }
  }

  const exportExcel = async () => {
    try {
      const { default: writeXlsxFile } = await import('write-excel-file/browser')
      const kolom: { judul: string; lebar: number; tengah?: boolean }[] = [
        { judul: 'No.', lebar: 6, tengah: true },
        { judul: 'Kode Arsip', lebar: 28, tengah: true },
        { judul: 'Judul Dokumen', lebar: 40 },
        { judul: 'Bentuk Arsip', lebar: 14, tengah: true },
        { judul: 'Lokasi Penyimpanan', lebar: 32 },
        { judul: 'Peminjam', lebar: 24 },
        { judul: 'Email Peminjam', lebar: 26 },
        { judul: 'Keperluan', lebar: 32 },
        { judul: 'Tanggal Pinjam', lebar: 16, tengah: true },
        { judul: 'Tanggal Kembali', lebar: 16, tengah: true },
        { judul: 'Catatan Kembali', lebar: 34 },
        { judul: 'Status', lebar: 26, tengah: true },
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
      const baris = filteredItems.map((item, i) => {
        const statusLabel = item.pengembalian_diajukan_at
          ? 'Menunggu Penerimaan PIC'
          : 'Dipinjam (Belum Dikembalikan)'
        const values = [
          i + 1,
          item.dokumen?.kode_arsip || '-',
          item.dokumen?.judul || 'Dokumen Arsip',
          item.dokumen?.disetujui_oleh ? 'Hardcopy' : 'Dokumen Digital',
          item.dokumen?.lokasi_saat_ini || '-',
          item.peminjam?.nama_lengkap || item.peminjam?.email || 'Pegawai',
          item.peminjam?.email || '-',
          item.keperluan || '-',
          formatDate(item.tanggal_pinjam) || '-',
          formatDate(item.pengembalian_diajukan_at) || 'Belum diajukan',
          item.alasan_pengembalian || '-',
          statusLabel,
        ]
        return values.map((value, c) => {
          const gaya = {
            ...garis,
            align: kolom[c].tengah ? ('center' as const) : ('left' as const),
            alignVertical: 'top' as const,
          }
          return typeof value === 'number'
            ? { ...gaya, type: Number, value }
            : { ...gaya, type: String, value }
        })
      })
      const today = new Date().toISOString().slice(0, 10)
      await writeXlsxFile([kepala, ...baris], {
        columns: kolom.map((k) => ({ width: k.lebar })),
        sheet: 'Pengembalian Arsip',
        stickyRowsCount: 1,
        orientation: 'landscape',
      }).toFile(`pengembalian-arsip-${today}.xlsx`)
      setSuccessMsg(`Berhasil mengunduh ${filteredItems.length} data pengembalian ke Excel.`)
    } catch (err) {
      console.error('Gagal membuat Excel pengembalian:', err)
      setErrorMsg('Gagal mengekspor data pengembalian ke Excel.')
    }
  }

  const hasActiveFilter =
    filterPeminjam !== 'semua' ||
    filterStatusKembali !== 'semua' ||
    Boolean(filterTanggalDari) ||
    Boolean(filterTanggalSampai) ||
    sortBy !== 'terbaru'

  return (
    <AppLayout>
      <div className="w-full space-y-5 pb-12">
        <div className="sticky top-0 z-10 -mx-2 bg-[#F7F8FC]/95 px-2 pt-1 pb-3 backdrop-blur-xs">
          <div className="flex items-center justify-between border-b border-[#E5E8F0] pb-3.5">
            <div>
              <h1 className="text-xl font-bold text-[#1F2333] sm:text-2xl">Pengembalian Arsip</h1>
              <p className="text-xs text-[#6B7185] mt-0.5 sm:text-sm">
                Daftar arsip yang sedang dipinjam dan siap diproses penerimaan atau penolakan pengembaliannya.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={exportExcel}
                disabled={loading || filteredItems.length === 0}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#BBF7D0] bg-white px-3 py-2 text-xs font-semibold text-[#15803D] shadow-xs transition-colors hover:bg-[#F0FDF4] disabled:opacity-50 cursor-pointer"
                title="Unduh tabel sesuai filter sebagai Excel (.xlsx)"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                <span>Download Excel</span>
              </button>
              <Link
                href="/peminjaman"
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-xs font-semibold text-[#0284C7] hover:bg-[#F0F9FF]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Daftar Peminjaman</span>
              </Link>
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3.5 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B] text-xs flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 text-[#DC2626]" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3.5 rounded-xl border border-[#A7F3D0] bg-[#E7F6EC] text-[#2F9E5B] text-xs flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <div className="rounded-xl border border-[#ECEEF5] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          {/* Toolbar Pencarian */}
          <div className="flex flex-col gap-3 border-b border-[#ECEEF5] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari kode arsip, judul dokumen, peminjam, atau keperluan..."
                className="w-full h-9 pl-9 pr-8 text-xs border border-[#CBD7E3] rounded-lg focus:outline-none focus:border-[#0284C7]"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-2.5 text-[#94A3B8] hover:text-[#1F2333]"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setFilterPeminjam('semua')
                  setFilterStatusKembali('semua')
                  setFilterTanggalDari('')
                  setFilterTanggalSampai('')
                  setSortBy('terbaru')
                  setOpenHeaderFilter(null)
                }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-2 text-xs font-semibold text-[#0284C7] hover:bg-[#E0F2FE] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Reset Filter ({filteredItems.length}/{items.length})</span>
              </button>
            )}
          </div>

          {loading ? (
            <div className="flex items-center gap-2 text-xs text-[#6B7185] py-16 justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-[#0284C7]" />
              <span>Memuat daftar arsip yang sedang dipinjam...</span>
            </div>
          ) : filteredItems.length === 0 ? (
            <p className="text-xs text-[#6B7185] p-12 text-center">
              {hasActiveFilter || search
                ? 'Tidak ada arsip yang cocok dengan filter atau pencarian Anda.'
                : 'Tidak ada arsip berstatus sedang dipinjam saat ini.'}
            </p>
          ) : (
            <div className="max-h-[65vh] overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 z-10 bg-[#F8FAFC] shadow-[0_1px_0_#ECEEF5]">
                  <tr className="border-b border-[#ECEEF5] text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                    <th className="w-12 px-3 py-3 text-center whitespace-nowrap">No</th>
                    <th className="px-4 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSortBy((prev) => (prev === 'judul_asc' ? 'judul_desc' : 'judul_asc'))}
                        className="inline-flex items-center gap-1.5 hover:text-[#1E86C8] cursor-pointer"
                        title="Urutkan berdasarkan judul dokumen"
                      >
                        <span>DOKUMEN ARSIP</span>
                        <ArrowUpDown
                          className={`h-3.5 w-3.5 ${
                            sortBy === 'judul_asc' || sortBy === 'judul_desc' ? 'text-[#1E86C8]' : 'text-[#94A3B8]'
                          }`}
                        />
                      </button>
                    </th>
                    <th className="px-4 py-3 whitespace-nowrap">Lokasi</th>
                    <th className="px-4 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        data-header-filter-btn="true"
                        onClick={(e) => toggleHeaderFilter('peminjam', e)}
                        className="inline-flex items-center gap-1.5 hover:text-[#1E86C8] cursor-pointer"
                        title="Filter peminjam"
                      >
                        <span>PEMINJAM</span>
                        <Filter
                          className={`h-3.5 w-3.5 ${
                            filterPeminjam !== 'semua' ? 'text-[#1E86C8] fill-[#1E86C8]/20' : 'text-[#94A3B8]'
                          }`}
                        />
                      </button>
                    </th>
                    <th className="px-4 py-3 whitespace-nowrap">Keperluan</th>
                    <th className="px-4 py-3 whitespace-nowrap">Tanggal Pinjam</th>
                    <th className="px-4 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        data-header-filter-btn="true"
                        onClick={(e) => toggleHeaderFilter('tanggal', e)}
                        className="inline-flex items-center gap-1.5 hover:text-[#1E86C8] cursor-pointer"
                        title="Filter & urutkan tanggal kembali"
                      >
                        <span>TANGGAL KEMBALI</span>
                        <Filter
                          className={`h-3.5 w-3.5 ${
                            filterTanggalDari || filterTanggalSampai || sortBy === 'terlama'
                              ? 'text-[#1E86C8] fill-[#1E86C8]/20'
                              : 'text-[#94A3B8]'
                          }`}
                        />
                      </button>
                    </th>
                    <th className="px-4 py-3 whitespace-nowrap">Catatan Kembali</th>
                    <th className="px-4 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        data-header-filter-btn="true"
                        onClick={(e) => toggleHeaderFilter('status', e)}
                        className="inline-flex items-center gap-1.5 hover:text-[#1E86C8] cursor-pointer"
                        title="Filter status pengembalian"
                      >
                        <span>STATUS</span>
                        <Filter
                          className={`h-3.5 w-3.5 ${
                            filterStatusKembali !== 'semua' ? 'text-[#1E86C8] fill-[#1E86C8]/20' : 'text-[#94A3B8]'
                          }`}
                        />
                      </button>
                    </th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEEF5]">
                  {filteredItems.map((item, idx) => {
                    const isBorrower = item.peminjam_id === currentUserId
                    const isPicPengelola =
                      (item.dokumen?.status === 'inaktif' && currentUserRole === 'pic_inaktif') ||
                      (item.dokumen?.status === 'aktif' && currentUserRole === 'pic_aktif')
                    const sudahAjukanKembali = Boolean(item.pengembalian_diajukan_at)

                    return (
                      <tr key={item.id} className="align-top transition-colors hover:bg-[#F7FBFE]">
                        <td className="px-3 py-3.5 text-center font-mono text-xs font-semibold text-[#64748B]">
                          {idx + 1}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <p className="font-semibold text-[#1F2333]">
                            {item.dokumen?.judul || 'Dokumen Arsip'}
                          </p>
                          <div className="mt-1 flex items-center gap-2">
                            <span className="font-mono text-xs text-[#1E86C8]">
                              {item.dokumen?.kode_arsip || '-'}
                            </span>
                            <span
                              className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                                item.dokumen?.disetujui_oleh
                                  ? 'border-[#A7F3D0] bg-[#E6F4EA] text-[#137333]'
                                  : 'border-[#BAE6FD] bg-[#F0F9FF] text-[#0284C7]'
                              }`}
                            >
                              {item.dokumen?.disetujui_oleh ? 'Hardcopy' : 'Dokumen Digital'}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap text-xs text-[#4B5163]">
                          <p className="inline-flex items-center gap-1.5">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#3BA4E8]" />
                            <span>{item.dokumen?.lokasi_saat_ini || '-'}</span>
                          </p>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap text-xs">
                          <p className="font-medium text-[#1F2333]">
                            {item.peminjam?.nama_lengkap || item.peminjam?.email || 'Pegawai'}
                          </p>
                          {item.peminjam?.email && (
                            <p className="text-[#9AA0B2]">{item.peminjam.email}</p>
                          )}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap text-xs text-[#4B5163]">
                          {item.keperluan || '-'}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap text-xs text-[#4B5163]">
                          <p className="inline-flex items-center gap-1.5">
                            <Calendar className="h-3.5 w-3.5 text-[#3BA4E8]" />
                            <span className="font-medium text-[#1F2333]">{formatDate(item.tanggal_pinjam) || '-'}</span>
                          </p>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap text-xs">
                          {item.pengembalian_diajukan_at ? (
                            <span className="inline-flex items-center gap-1.5 font-medium text-[#0284C7]">
                              <RotateCcw className="h-3.5 w-3.5" />
                              {formatDate(item.pengembalian_diajukan_at)}
                            </span>
                          ) : (
                            <span className="text-[#9AA0B2]">Belum diajukan</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap text-xs text-[#4B5163]">
                          {item.alasan_pengembalian || <span className="text-[#9AA0B2]">-</span>}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          {sudahAjukanKembali ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FCD34D] bg-[#FEF3C7] px-2.5 py-1 text-xs font-semibold text-[#B45309]">
                              <RotateCcw className="h-3.5 w-3.5" />
                              Menunggu Penerimaan PIC
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#BCE1F9] bg-[#EAF5FD] px-2.5 py-1 text-xs font-semibold text-[#1E86C8]">
                              Dipinjam
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            {!sudahAjukanKembali && isBorrower && currentUserRole === 'staff' && (
                              <button
                                type="button"
                                disabled={processingId === item.id}
                                onClick={() => handleKembalikan(item.id, item.dokumen?.judul)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                              >
                                {processingId === item.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <RotateCcw className="w-3.5 h-3.5" />
                                )}
                                <span>Kembalikan Arsip</span>
                              </button>
                            )}
                            {sudahAjukanKembali && isPicPengelola && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenDetail(item)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E3E6F0] bg-white hover:bg-[#F7F8FC] text-[#4B5163] text-xs font-semibold transition-colors cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>Lihat</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={processingId === item.id}
                                  onClick={() => handleKembalikan(item.id, item.dokumen?.judul)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2F9E5B] hover:bg-[#238148] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                                >
                                  {processingId === item.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                  )}
                                  <span>Terima &amp; Simpan Kembali</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={processingId === item.id}
                                  onClick={() => {
                                    setAlasanTolakKembali('')
                                    setRejectItem(item)
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#F5C2C2] bg-white hover:bg-[#FDECEC] disabled:opacity-50 text-[#D64545] text-xs font-semibold transition-colors cursor-pointer"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>Tolak</span>
                                </button>
                              </>
                            )}
                            {!sudahAjukanKembali && !(isBorrower && currentUserRole === 'staff') && (
                              <span className="text-xs text-[#64748B]">Menunggu pengembalian peminjam</span>
                            )}
                            {sudahAjukanKembali && !isPicPengelola && (
                              <span className="text-xs font-medium text-[#B45309]">Menunggu penerimaan PIC</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Popover Filter Header Tabel (fixed agar tidak terpotong overflow) */}
      {openHeaderFilter && filterPopoverPos && (
        <div
          ref={popoverRef}
          style={{ top: filterPopoverPos.top, left: filterPopoverPos.left }}
          className="fixed z-50 w-64 rounded-xl border border-[#E3E6F0] bg-white p-3 text-xs text-[#1F2333] shadow-xl"
        >
          {openHeaderFilter === 'peminjam' && (
            <div>
              <p className="mb-1.5 px-1 font-semibold text-[#64748B]">Filter Peminjam</p>
              <div className="max-h-52 overflow-y-auto space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setFilterPeminjam('semua')
                    setOpenHeaderFilter(null)
                  }}
                  className={`w-full rounded-md px-2 py-1.5 text-left hover:bg-[#EEF7FD] ${
                    filterPeminjam === 'semua' ? 'bg-[#EAF5FD] font-semibold text-[#1E86C8]' : ''
                  }`}
                >
                  Semua Peminjam
                </button>
                {peminjamOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setFilterPeminjam(opt.id)
                      setOpenHeaderFilter(null)
                    }}
                    className={`w-full truncate rounded-md px-2 py-1.5 text-left hover:bg-[#EEF7FD] ${
                      filterPeminjam === opt.id ? 'bg-[#EAF5FD] font-semibold text-[#1E86C8]' : ''
                    }`}
                  >
                    {opt.nama}
                  </button>
                ))}
              </div>
            </div>
          )}

          {openHeaderFilter === 'tanggal' && (
            <div className="space-y-2.5">
              <div>
                <p className="mb-1 font-semibold text-[#64748B]">Urutkan Tanggal</p>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSortBy('terbaru')}
                    className={`rounded-md border px-2 py-1.5 text-center cursor-pointer ${
                      sortBy === 'terbaru' ? 'border-[#3BA4E8] bg-[#EAF5FD] font-semibold text-[#1E86C8]' : 'border-[#E3E6F0]'
                    }`}
                  >
                    Terbaru
                  </button>
                  <button
                    type="button"
                    onClick={() => setSortBy('terlama')}
                    className={`rounded-md border px-2 py-1.5 text-center cursor-pointer ${
                      sortBy === 'terlama' ? 'border-[#3BA4E8] bg-[#EAF5FD] font-semibold text-[#1E86C8]' : 'border-[#E3E6F0]'
                    }`}
                  >
                    Terlama
                  </button>
                </div>
              </div>
              <div className="space-y-1.5 border-t border-[#ECEEF5] pt-2">
                <p className="font-semibold text-[#64748B]">Rentang Tanggal</p>
                <div className="space-y-1">
                  <label className="block text-[11px] text-[#64748B]">Dari</label>
                  <input
                    type="date"
                    value={filterTanggalDari}
                    onChange={(e) => setFilterTanggalDari(e.target.value)}
                    className="w-full rounded-md border border-[#CBD7E3] px-2 py-1 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] text-[#64748B]">Sampai</label>
                  <input
                    type="date"
                    value={filterTanggalSampai}
                    onChange={(e) => setFilterTanggalSampai(e.target.value)}
                    className="w-full rounded-md border border-[#CBD7E3] px-2 py-1 text-xs"
                  />
                </div>
              </div>
              <div className="flex justify-between pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setFilterTanggalDari('')
                    setFilterTanggalSampai('')
                    setSortBy('terbaru')
                  }}
                  className="text-[#64748B] hover:text-[#1F2333] cursor-pointer"
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={() => setOpenHeaderFilter(null)}
                  className="rounded-md bg-[#3BA4E8] px-3 py-1 font-semibold text-white cursor-pointer"
                >
                  Terapkan
                </button>
              </div>
            </div>
          )}

          {openHeaderFilter === 'status' && (
            <div>
              <p className="mb-1.5 px-1 font-semibold text-[#64748B]">Filter Status</p>
              <div className="space-y-0.5">
                {[
                  { id: 'semua', label: 'Semua Status' },
                  { id: 'menunggu_pic', label: 'Menunggu Penerimaan PIC' },
                  { id: 'menunggu_peminjam', label: 'Dipinjam (Belum Dikembalikan)' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setFilterStatusKembali(opt.id as 'semua' | 'menunggu_pic' | 'menunggu_peminjam')
                      setOpenHeaderFilter(null)
                    }}
                    className={`w-full rounded-md px-2 py-1.5 text-left hover:bg-[#EEF7FD] cursor-pointer ${
                      filterStatusKembali === opt.id ? 'bg-[#EAF5FD] font-semibold text-[#1E86C8]' : ''
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal Lihat Detail Pengembalian */}
      {detailItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F2333]/50 backdrop-blur-xs"
          onClick={() => {
            setDetailItem(null)
            setPreviewUrl(null)
          }}
        >
          <div
            className={`w-full ${previewUrl ? 'max-w-3xl' : 'max-w-md'} rounded-2xl border border-[#E3E6F0] bg-white shadow-2xl overflow-hidden transition-all`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-[#ECEEF5] flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1F2333]">Detail Pengembalian Arsip</h3>
              <button
                type="button"
                onClick={() => {
                  setDetailItem(null)
                  setPreviewUrl(null)
                }}
                title="Tutup"
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F4F5FA] hover:text-[#1F2333] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs max-h-[75vh] overflow-y-auto">
              <div className="rounded-xl border border-[#ECEEF5] bg-[#F8FAFC] p-3.5 space-y-2">
                <div>
                  <p className="font-bold text-sm text-[#1F2333]">{detailItem.dokumen?.judul || 'Dokumen Arsip'}</p>
                  <p className="font-mono text-[#1E86C8] mt-0.5">{detailItem.dokumen?.kode_arsip || '-'}</p>
                  <p className="text-[#64748B] mt-0.5">Lokasi: {detailItem.dokumen?.lokasi_saat_ini || '-'}</p>
                </div>
                {detailItem.dokumen?.id && (
                  <div className="pt-1">
                    <button
                      type="button"
                      disabled={previewLoading}
                      onClick={() => handlePreviewFile(detailItem.dokumen!.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#0284C7] hover:bg-[#F0F9FF] disabled:opacity-50 cursor-pointer"
                    >
                      {previewLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
                      <span>{previewUrl ? 'Tutup Pratinjau File' : 'Lihat Isi File'}</span>
                    </button>
                  </div>
                )}
              </div>
              {previewUrl && (
                <div className="rounded-xl border border-[#E3E6F0] overflow-hidden bg-[#F8FAFC]">
                  <iframe
                    src={previewUrl}
                    title="Pratinjau Isi File"
                    className="w-full h-80 border-0"
                  />
                </div>
              )}
              <div className="space-y-1.5 text-[#4B5163]">
                <p><span className="font-semibold text-[#1F2333]">Peminjam:</span> {detailItem.peminjam?.nama_lengkap || detailItem.peminjam?.email || '-'}</p>
                <p><span className="font-semibold text-[#1F2333]">Keperluan Pinjam:</span> {detailItem.keperluan || '-'}</p>
                <p>
                  <span className="font-semibold text-[#1F2333]">Tanggal Pengembalian:</span>{' '}
                  {formatDate(detailItem.pengembalian_diajukan_at) || '-'}
                </p>
                <p><span className="font-semibold text-[#1F2333]">Alasan / Catatan Kembali:</span> {detailItem.alasan_pengembalian || '-'}</p>
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-[#ECEEF5] bg-[#FAFBFD] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = detailItem
                  setDetailItem(null)
                  setPreviewUrl(null)
                  setAlasanTolakKembali('')
                  setRejectItem(target)
                }}
                className="px-3.5 py-2 rounded-lg border border-[#F5C2C2] bg-white hover:bg-[#FDECEC] text-[#D64545] text-xs font-semibold cursor-pointer"
              >
                Tolak Pengembalian
              </button>
              <button
                type="button"
                disabled={processingId === detailItem.id}
                onClick={() => handleKembalikan(detailItem.id, detailItem.dokumen?.judul)}
                className="px-3.5 py-2 rounded-lg bg-[#2F9E5B] hover:bg-[#238148] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                Terima &amp; Simpan Kembali
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tolak Pengembalian */}
      {rejectItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F2333]/50 backdrop-blur-xs"
          onClick={() => !processingId && setRejectItem(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[#E3E6F0] bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-[#ECEEF5] flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FDECEC] text-[#D64545]">
                <XCircle className="h-5 w-5" />
              </span>
              <div>
                <h3 className="text-base font-bold text-[#1F2333]">Tolak Pengembalian Arsip</h3>
                <p className="text-xs text-[#64748B] mt-0.5">{rejectItem.dokumen?.judul}</p>
              </div>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!alasanTolakKembali.trim()) {
                  setErrorMsg('Alasan penolakan pengembalian wajib diisi.')
                  return
                }
                handleKembalikan(rejectItem.id, rejectItem.dokumen?.judul, {
                  aksi: 'tolak_kembali',
                  alasan_tolak_kembali: alasanTolakKembali.trim(),
                })
              }}
              className="p-5 space-y-4"
            >
              <div>
                <label className="block text-xs font-semibold text-[#1F2333] mb-1.5">
                  Alasan Penolakan <span className="text-[#D64545]">*</span>
                </label>
                <textarea
                  value={alasanTolakKembali}
                  onChange={(e) => setAlasanTolakKembali(e.target.value)}
                  required
                  rows={3}
                  placeholder="Contoh: Berkas fisik belum lengkap / halaman kurang..."
                  className="w-full rounded-lg border border-[#E3E6F0] px-3 py-2 text-xs text-[#1F2333] focus:border-[#D64545] focus:outline-none resize-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-[#ECEEF5] pt-3.5">
                <button
                  type="button"
                  disabled={processingId === rejectItem.id}
                  onClick={() => setRejectItem(null)}
                  className="px-4 py-2 rounded-lg border border-[#E3E6F0] bg-white text-xs font-semibold text-[#4B5163] hover:bg-[#F7F8FC] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={processingId === rejectItem.id}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D64545] hover:bg-[#C03A3A] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {processingId === rejectItem.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
                  <span>Tolak Pengembalian</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppLayout>
  )
}
