'use client'

import { useState, useMemo, useEffect, useCallback, Suspense } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AppLayout } from '@/components/layout/app-layout'
import { UserRole } from '@/types'
import {
  Search,
  Send,
  FileText,
  AlertTriangle,
  Clock,
  Calendar,
  CheckCircle2,
  FileCheck2,
  Download,
  Loader2,
  Layers,
  ArrowRight,
  ArrowDown,
  ArrowUp,
  ShieldAlert,
  Archive,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { KodeArsip } from '@/components/documents/kode-arsip'
import { FilterKolom } from '@/components/documents/filter-kolom'

function formatTglSlash(iso: string | null | undefined): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  return `${dd}/${mm}/${d.getFullYear()}`
}

interface TransferDoc {
  id: string
  kode_arsip: string
  nomor_dokumen: string | null
  judul: string
  kategori_nama: string
  jumlah_halaman: number | null
  tanggal_dokumen: string
  tanggal_kadaluarsa: string | null
  created_at: string
  lokasi_saat_ini: string
  sisa_hari: number
  kategori_retensi: 'H-7' | 'H-30' | 'H-90' | 'Lewat Retensi' | 'Aman'
  isPendingTransfer: boolean
}

interface RecentTransferItem {
  id: string
  nomor_ba: string
  status_serah: string
  tahap_label: string
  tanggal_serah: string
  bukti_pdf_path: string | null
  kode_arsip: string
  judul: string
}

function TransferArsipContent() {
  const router = useRouter()
  const [userRole, setUserRole] = useState<UserRole>('staff')
  const [userName, setUserName] = useState<string>('')
  const [docs, setDocs] = useState<TransferDoc[]>([])
  const [recentTransfers, setRecentTransfers] = useState<RecentTransferItem[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [filterTab, setFilterTab] = useState<'retensi' | 'semua'>('semua')

  // Filter per kolom gaya Excel
  const [filterKategori, setFilterKategori] = useState('semua')
  const [filterRetensi, setFilterRetensi] = useState('semua')
  const [filterStatusTransfer, setFilterStatusTransfer] = useState('semua')
  const [filterTglDari, setFilterTglDari] = useState('')
  const [filterTglSampai, setFilterTglSampai] = useState('')
  const [sortBy, setSortBy] = useState<'retensi' | 'lembar_banyak' | 'lembar_sedikit' | 'terbaru'>('retensi')
  const [isExportingExcel, setIsExportingExcel] = useState(false)

  // Modal Kirim Transfer
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false)
  const [catatanTransfer, setCatatanTransfer] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [successResult, setSuccessResult] = useState<{
    nomorBa: string
    totalDokumen: number
    baPdfPath: string
  } | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const fetchExpiringDocs = useCallback(async () => {
    try {
      setLoading(true)
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (!user) {
        setErrorMessage('Silakan masuk untuk mengakses fitur transfer dokumen.')
        setLoading(false)
        return
      }

      const { data: profile } = await supabase
        .from('profiles')
        .select('role, nama_lengkap, email')
        .eq('id', user.id)
        .single()

      const role = (profile?.role as UserRole) || 'staff'
      setUserRole(role)
      setUserName(profile?.nama_lengkap || profile?.email || 'PIC Arsip Aktif')

      // Query dokumen aktif
      const { data: rawDocs, error: docError } = await supabase
        .from('dokumen')
        .select(`
          id,
          kode_arsip,
          nomor_dokumen,
          judul,
          jumlah_halaman,
          tanggal_dokumen,
          tanggal_kadaluarsa,
          created_at,
          lokasi_saat_ini,
          kategori_dokumen:kategori_id(nama)
        `)
        .eq('status', 'aktif')
        .order('tanggal_kadaluarsa', { ascending: true, nullsFirst: false })

      if (docError) throw docError

      // Query serah_terima pending transfer inaktif
      const { data: pendingTransfers } = await supabase
        .from('serah_terima')
        .select('dokumen_id')
        .ilike('keterangan', '%TRANSFER_INAKTIF%')
        .eq('status_serah', 'Menunggu konfirmasi')

      const pendingSet = new Set((pendingTransfers || []).map((t) => t.dokumen_id))

      // Query riwayat pengajuan transfer terakhir
      const { data: recentSt } = await supabase
        .from('serah_terima')
        .select(`
          id,
          keterangan,
          status_serah,
          tanggal_serah,
          bukti_pdf_path,
          dokumen:dokumen_id(kode_arsip, judul)
        `)
        .ilike('keterangan', '%TRANSFER_INAKTIF%')
        .order('created_at', { ascending: false })
        .limit(10)

      if (recentSt) {
        const parsedRecent: RecentTransferItem[] = recentSt.map((st: any) => {
          let nomorBa = 'BAST-TRANSFER'
          const ket = String(st.keterangan || '')
          const parts = ket.split('|')
          if (parts.length >= 2) {
            nomorBa = parts[1].trim()
          }
          let tahapLabel = st.status_serah
          if (st.status_serah === 'Menunggu konfirmasi') {
            tahapLabel = ket.includes('MENUNGGU_ATASAN')
              ? 'Menunggu Persetujuan Atasan'
              : 'Menunggu Scan PIC Inaktif'
          }
          return {
            id: st.id,
            nomor_ba: nomorBa,
            status_serah: st.status_serah,
            tahap_label: tahapLabel,
            tanggal_serah: st.tanggal_serah,
            bukti_pdf_path: st.bukti_pdf_path,
            kode_arsip: st.dokumen?.kode_arsip || '-',
            judul: st.dokumen?.judul || '-',
          }
        })
        setRecentTransfers(parsedRecent)
      }

      const now = Date.now()
      const mapped: TransferDoc[] = (rawDocs || []).map((d: any) => {
        let sisaHari = 9999
        if (d.tanggal_kadaluarsa) {
          const expTime = new Date(d.tanggal_kadaluarsa).getTime()
          sisaHari = Math.ceil((expTime - now) / (1000 * 3600 * 24))
        }

        let kategoriRetensi: 'H-7' | 'H-30' | 'H-90' | 'Lewat Retensi' | 'Aman' = 'Aman'
        if (sisaHari <= 0) {
          kategoriRetensi = 'Lewat Retensi'
        } else if (sisaHari <= 7) {
          kategoriRetensi = 'H-7'
        } else if (sisaHari <= 30) {
          kategoriRetensi = 'H-30'
        } else if (sisaHari <= 90) {
          kategoriRetensi = 'H-90'
        }

        return {
          id: d.id,
          kode_arsip: d.kode_arsip,
          nomor_dokumen: d.nomor_dokumen || '-',
          judul: d.judul,
          kategori_nama: d.kategori_dokumen?.nama || 'Umum',
          jumlah_halaman: d.jumlah_halaman || 1,
          tanggal_dokumen: d.tanggal_dokumen,
          tanggal_kadaluarsa: d.tanggal_kadaluarsa,
          created_at: d.created_at || '',
          lokasi_saat_ini: d.lokasi_saat_ini || 'Unit Pengolah',
          sisa_hari: sisaHari,
          kategori_retensi: kategoriRetensi,
          isPendingTransfer: pendingSet.has(d.id),
        }
      })

      setDocs(mapped)
      setErrorMessage(null)
    } catch (err: any) {
      console.error('Gagal mengambil daftar dokumen transfer:', err)
      setErrorMessage(err.message || 'Terjadi kesalahan sistem saat memuat dokumen.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchExpiringDocs()
  }, [fetchExpiringDocs])

  const uniqueKategori = useMemo(() => {
    const s = new Set<string>()
    docs.forEach((d) => {
      if (d.kategori_nama) s.add(d.kategori_nama)
    })
    return Array.from(s).sort()
  }, [docs])

  const adaFilterKolom = Boolean(
    filterKategori !== 'semua' ||
      filterRetensi !== 'semua' ||
      filterStatusTransfer !== 'semua' ||
      filterTglDari ||
      filterTglSampai ||
      sortBy !== 'retensi'
  )

  const resetFilterKolom = () => {
    setFilterKategori('semua')
    setFilterRetensi('semua')
    setFilterStatusTransfer('semua')
    setFilterTglDari('')
    setFilterTglSampai('')
    setSortBy('retensi')
  }

  // Filter pencarian, tab, dan filter kolom
  const filteredDocs = useMemo(() => {
    let result = docs
    if (filterTab === 'retensi') {
      result = result.filter((d) => d.sisa_hari <= 90)
    }

    if (filterKategori !== 'semua') {
      result = result.filter((d) => d.kategori_nama === filterKategori)
    }

    if (filterRetensi !== 'semua') {
      result = result.filter((d) => d.kategori_retensi === filterRetensi)
    }

    if (filterStatusTransfer === 'siap') {
      result = result.filter((d) => !d.isPendingTransfer)
    } else if (filterStatusTransfer === 'pending') {
      result = result.filter((d) => d.isPendingTransfer)
    }

    if (filterTglDari) {
      result = result.filter((d) => d.tanggal_dokumen && d.tanggal_dokumen >= filterTglDari)
    }
    if (filterTglSampai) {
      result = result.filter((d) => d.tanggal_dokumen && d.tanggal_dokumen <= filterTglSampai)
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      result = result.filter(
        (d) =>
          d.kode_arsip.toLowerCase().includes(q) ||
          d.judul.toLowerCase().includes(q) ||
          d.nomor_dokumen?.toLowerCase().includes(q) ||
          d.kategori_nama.toLowerCase().includes(q)
      )
    }

    return [...result].sort((a, b) => {
      if (sortBy === 'lembar_banyak') return (b.jumlah_halaman || 1) - (a.jumlah_halaman || 1)
      if (sortBy === 'lembar_sedikit') return (a.jumlah_halaman || 1) - (b.jumlah_halaman || 1)
      if (sortBy === 'terbaru') return (b.created_at || b.tanggal_dokumen || '').localeCompare(a.created_at || a.tanggal_dokumen || '')
      if (filterTab === 'semua') return (b.created_at || '').localeCompare(a.created_at || '')
      return a.sisa_hari - b.sisa_hari
    })
  }, [
    docs,
    filterTab,
    filterKategori,
    filterRetensi,
    filterStatusTransfer,
    filterTglDari,
    filterTglSampai,
    searchQuery,
    sortBy,
  ])

  // Export tabel ke Excel (.xlsx) rapi & siap cetak
  const exportExcelTransfer = async () => {
    if (filteredDocs.length === 0) return
    setIsExportingExcel(true)
    try {
      const { default: writeXlsxFile } = await import('write-excel-file/browser')
      const kolom: { judul: string; lebar: number; tengah?: boolean }[] = [
        { judul: 'No.', lebar: 6, tengah: true },
        { judul: 'Judul Arsip Dokumen', lebar: 54 },
        { judul: 'Kategori & Lembar', lebar: 20, tengah: true },
        { judul: 'Tanggal Dokumen', lebar: 24, tengah: true },
        { judul: 'Sisa Retensi', lebar: 20, tengah: true },
        { judul: 'Status Dokumen', lebar: 16, tengah: true },
        { judul: 'Status Transfer', lebar: 22, tengah: true },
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
      const baris = filteredDocs.map((d, idx) =>
        [
          idx + 1,
          [
            d.kode_arsip,
            d.judul,
            d.nomor_dokumen && d.nomor_dokumen !== '-' ? `No. Dok: ${d.nomor_dokumen}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          `${d.kategori_nama}\n${d.jumlah_halaman || 1} lembar`,
          [
            formatTglSlash(d.tanggal_dokumen),
            d.tanggal_kadaluarsa ? `Kedaluwarsa: ${formatTglSlash(d.tanggal_kadaluarsa)}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          d.sisa_hari <= 0 ? 'Kedaluwarsa' : `${d.sisa_hari} hari (${d.kategori_retensi})`,
          'Aktif',
          d.isPendingTransfer ? 'Menunggu Verifikasi' : 'Siap Ditransfer',
        ].map((value, c) => {
          const gaya = {
            ...garis,
            align: kolom[c].tengah ? ('center' as const) : ('left' as const),
            alignVertical: 'top' as const,
          }
          return typeof value === 'number'
            ? { ...gaya, type: Number, value }
            : { ...gaya, type: String, value }
        })
      )
      const today = new Date().toISOString().slice(0, 10)
      await writeXlsxFile([kepala, ...baris], {
        columns: kolom.map((k) => ({ width: k.lebar })),
        sheet: 'Transfer Dokumen',
        stickyRowsCount: 1,
        orientation: 'landscape',
      }).toFile(`transfer-dokumen-${today}.xlsx`)
    } catch (err) {
      console.error('Gagal export Excel transfer:', err)
      setErrorMessage('Gagal membuat berkas Excel.')
    } finally {
      setIsExportingExcel(false)
    }
  }

  // Checkbox handlers
  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleSelectAll = () => {
    const selectableDocs = filteredDocs.filter((d) => !d.isPendingTransfer)
    if (selectedIds.size === selectableDocs.length) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(selectableDocs.map((d) => d.id)))
    }
  }

  // Submit transfer
  const handleSubmitTransfer = async () => {
    if (selectedIds.size === 0) return
    setIsSubmitting(true)
    setErrorMessage(null)

    try {
      const res = await fetch('/api/transfer-arsip/ajukan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dokumenIds: Array.from(selectedIds),
          catatan: catatanTransfer.trim() || undefined,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        setErrorMessage(data.error || 'Gagal mengajukan transfer dokumen.')
        setIsSubmitModalOpen(false)
        return
      }

      setSuccessResult({
        nomorBa: data.nomorBa || data.nomor_ba || '-',
        totalDokumen: data.totalDokumen ?? data.total_dokumen ?? selectedIds.size,
        baPdfPath: data.baPdfPath || data.ba_pdf_path || '',
      })
      setIsSubmitModalOpen(false)
      setSelectedIds(new Set())
      setCatatanTransfer('')
      await fetchExpiringDocs()
    } catch (err: any) {
      console.error('Error pengajuan transfer:', err)
      setErrorMessage(err.message || 'Gagal mengirim berkas ke Inaktif.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const isAllSelected =
    filteredDocs.filter((d) => !d.isPendingTransfer).length > 0 &&
    selectedIds.size === filteredDocs.filter((d) => !d.isPendingTransfer).length

  return (
    <div className="max-w-7xl mx-auto space-y-4">
      {/* Header Banner + Filter & Search Bar (Freeze / Sticky saat scroll) */}
      <div className="sticky top-0 md:top-16 z-20 -mx-2 px-2 pt-1 pb-2 bg-[#F8FAFC]/95 backdrop-blur-sm space-y-3">
        <div className="rounded-2xl border border-[#BCE1F9] bg-gradient-to-r from-[#F0F8FF] to-[#E6F3FD] p-4 sm:p-5 shadow-xs">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#3BA4E8]/30 bg-white/80 px-3 py-1 text-xs font-semibold text-[#1E86C8]">
                <Layers className="h-3.5 w-3.5" />
                Siklus Hidup Arsip Perusahaan
              </div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1F2333]">
                Transfer Dokumen
              </h1>
              <p className="text-xs sm:text-sm text-[#4B5163]">
                Daftar dokumen Aktif yang mendekati atau telah melampaui masa retensi aktif 3 tahun. Centang berkas yang siap diserahkan fisik beserta Berita Acara resmi.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {recentTransfers.length > 0 && (
                <button
                  type="button"
                  onClick={() => document.getElementById('riwayat-bast')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  title="Lompat ke Riwayat Pengajuan & Berita Acara (BAST)"
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#CBD7E3] bg-white px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#1E3A5F] shadow-xs hover:bg-[#F8FAFC] cursor-pointer"
                >
                  <FileText className="h-4 w-4 text-[#3BA4E8] shrink-0" />
                  <span>Riwayat BAST ({recentTransfers.length})</span>
                  <ArrowDown className="h-3.5 w-3.5 text-[#64748B] shrink-0" />
                </button>
              )}
              {filteredDocs.length > 0 && (
                <button
                  type="button"
                  disabled={isExportingExcel}
                  onClick={exportExcelTransfer}
                  title="Unduh tabel sesuai filter sebagai Excel (.xlsx)"
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#BAE6FD] bg-white px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#0284C7] shadow-xs hover:bg-[#F0F9FF] disabled:opacity-50 cursor-pointer"
                >
                  {isExportingExcel ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4 shrink-0" />}
                  Export Excel
                </button>
              )}
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => setIsSubmitModalOpen(true)}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-[#3BA4E8] px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-[#2A93D7] disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer"
              >
                <Send className="h-4 w-4 shrink-0" />
                Kirim ke Inaktif ({selectedIds.size})
              </button>
            </div>
          </div>
        </div>

        {/* Filter and Stats Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-[#ECEEF5] shadow-xs">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
            {/* Tab Filter Mode */}
            <div className="inline-flex rounded-lg bg-[#F0F2F7] p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setFilterTab('semua')}
                className={`rounded-md px-3 py-1.5 transition-all cursor-pointer ${
                  filterTab === 'semua'
                    ? 'bg-white text-[#1F2333] shadow-xs'
                    : 'text-[#6B7185] hover:text-[#1F2333]'
                }`}
              >
                Semua Dokumen Aktif
              </button>
              <button
                type="button"
                onClick={() => setFilterTab('retensi')}
                className={`rounded-md px-3 py-1.5 transition-all cursor-pointer ${
                  filterTab === 'retensi'
                    ? 'bg-white text-[#1F2333] shadow-xs'
                    : 'text-[#6B7185] hover:text-[#1F2333]'
                }`}
              >
                Mendekati Retensi (&le; 90 Hari)
              </button>
            </div>

            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8A90A2]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari kode arsip, nomor, atau judul..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#D5D9E2] rounded-lg focus:outline-none focus:border-[#3BA4E8] focus:ring-2 focus:ring-[#3BA4E8]/20"
              />
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs font-medium text-[#4B5163]">
            {adaFilterKolom && (
              <button
                type="button"
                onClick={resetFilterKolom}
                className="rounded-md border border-[#E3E6F0] bg-[#F8FAFC] px-2.5 py-1 text-xs font-semibold text-[#0284C7] hover:bg-[#EEF7FD] cursor-pointer"
              >
                Reset Filter
              </button>
            )}
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#D64545]" />
              H-7
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#E37400]" />
              H-30
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#F29900]" />
              H-90
            </span>
            <span className="text-[#8A90A2]">|</span>
            <span className="font-semibold text-[#1F2333]">
              {filteredDocs.length} berkas
            </span>
          </div>
        </div>
      </div>

      {/* Success Modal / Alert */}
      {successResult && (
        <div className="rounded-xl border border-[#CEEAD6] bg-[#E6F4EA] p-5 shadow-xs animate-in fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="h-6 w-6 text-[#137333] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-bold text-[#137333]">
                  Transfer Berhasil Diajukan!
                </h3>
                <p className="text-sm text-[#274E13]">
                  <strong>{successResult.totalDokumen}</strong> berkas berhasil diajukan dan menunggu persetujuan Atasan sebelum masuk antrean scan PIC Arsip Inaktif. Nomor Berita Acara: <span className="font-mono font-bold">{successResult.nomorBa}</span>
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {successResult.baPdfPath && (
                <a
                  href={`/api/transfer-arsip/ba-pdf?path=${encodeURIComponent(successResult.baPdfPath)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-lg border border-[#137333] bg-white px-4 py-2 text-xs font-semibold text-[#137333] hover:bg-[#F3F9F4] transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  Unduh Berita Acara (PDF)
                </a>
              )}
              <button
                type="button"
                onClick={() => setSuccessResult(null)}
                className="rounded-lg px-3 py-2 text-xs font-medium text-[#274E13] hover:bg-black/5"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="rounded-xl border border-[#FDECEC] bg-[#FFF5F5] p-4 text-sm text-[#D64545] flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Table Section */}
      <div className="bg-white rounded-xl border border-[#ECEEF5] shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-[#6B7185]">
            <Loader2 className="h-8 w-8 animate-spin text-[#3BA4E8]" />
            <p className="text-sm font-medium">Memindai arsip aktif...</p>
          </div>
        ) : filteredDocs.length === 0 ? (
          <div className="py-16 text-center text-[#6B7185] space-y-2">
            <FileCheck2 className="h-10 w-10 mx-auto text-[#8A90A2] stroke-[1.5]" />
            <p className="text-sm font-semibold text-[#1F2333]">
              Tidak Ada Berkas yang Perlu Ditransfer
            </p>
            <p className="text-xs text-[#8A90A2] max-w-md mx-auto">
              {filterTab === 'retensi'
                ? 'Seluruh dokumen aktif berada dalam masa retensi aman (> 90 hari). Anda dapat beralih ke tab "Semua Dokumen Aktif" untuk memilih dokumen.'
                : 'Tidak ada dokumen aktif yang terdaftar di unit Anda.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[56vh] overflow-y-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead className="sticky top-0 z-10 bg-[#F7F8FC] shadow-[0_1px_0_0_#ECEEF5] text-xs font-semibold text-[#4B5163] uppercase tracking-wider">
                <tr>
                  <th className="bg-[#F7F8FC] py-3 px-4 w-12 text-center">
                    <input
                      type="checkbox"
                      checked={isAllSelected}
                      onChange={handleSelectAll}
                      className="rounded border-[#D5D9E2] text-[#3BA4E8] focus:ring-[#3BA4E8] cursor-pointer"
                    />
                  </th>
                  <th className="bg-[#F7F8FC] py-3 px-4">Judul Arsip Dokumen</th>
                  <th className="bg-[#F7F8FC] py-3 px-4">
                    <FilterKolom label="Kategori & Lembar" aktif={filterKategori !== 'semua' || sortBy === 'lembar_banyak' || sortBy === 'lembar_sedikit'}>
                      <label className="block font-semibold">Kategori</label>
                      <select
                        value={filterKategori}
                        onChange={(e) => setFilterKategori(e.target.value)}
                        className="w-full h-8 rounded-md border border-[#CBD7E3] bg-white px-2 text-xs text-[#111827] cursor-pointer"
                      >
                        <option value="semua">Semua Kategori</option>
                        {uniqueKategori.map((k) => (
                          <option key={k} value={k}>{k}</option>
                        ))}
                      </select>
                      <label className="block font-semibold">Urutkan Lembar</label>
                      <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as any)}
                        className="w-full h-8 rounded-md border border-[#CBD7E3] bg-white px-2 text-xs text-[#111827] cursor-pointer"
                      >
                        <option value="retensi">Default (Sisa Retensi)</option>
                        <option value="lembar_banyak">Lembar Terbanyak</option>
                        <option value="lembar_sedikit">Lembar Tersedikit</option>
                      </select>
                    </FilterKolom>
                  </th>
                  <th className="bg-[#F7F8FC] py-3 px-4">
                    <FilterKolom label="Tanggal Dokumen" aktif={Boolean(filterTglDari || filterTglSampai || sortBy === 'terbaru')}>
                      <label className="block font-semibold">Dari Tanggal</label>
                      <input
                        type="date"
                        value={filterTglDari}
                        onChange={(e) => setFilterTglDari(e.target.value)}
                        className="w-full h-8 rounded-md border border-[#CBD7E3] bg-white px-2 text-xs text-[#111827]"
                      />
                      <label className="block font-semibold">Sampai Tanggal</label>
                      <input
                        type="date"
                        value={filterTglSampai}
                        onChange={(e) => setFilterTglSampai(e.target.value)}
                        className="w-full h-8 rounded-md border border-[#CBD7E3] bg-white px-2 text-xs text-[#111827]"
                      />
                    </FilterKolom>
                  </th>
                  <th className="bg-[#F7F8FC] py-3 px-4">
                    <FilterKolom label="Sisa Retensi" aktif={filterRetensi !== 'semua'}>
                      <select
                        value={filterRetensi}
                        onChange={(e) => setFilterRetensi(e.target.value)}
                        className="w-full h-8 rounded-md border border-[#CBD7E3] bg-white px-2 text-xs text-[#111827] cursor-pointer"
                      >
                        <option value="semua">Semua Retensi</option>
                        <option value="Lewat Retensi">Lewat Retensi</option>
                        <option value="H-7">H-7 (&le; 7 Hari)</option>
                        <option value="H-30">H-30 (8–30 Hari)</option>
                        <option value="H-90">H-90 (31–90 Hari)</option>
                        <option value="Aman">Aman (&gt; 90 Hari)</option>
                      </select>
                    </FilterKolom>
                  </th>
                  <th className="bg-[#F7F8FC] py-3 px-4 whitespace-nowrap">Status Dokumen</th>
                  <th className="bg-[#F7F8FC] py-3 px-4">
                    <FilterKolom label="Status Transfer" aktif={filterStatusTransfer !== 'semua'}>
                      <select
                        value={filterStatusTransfer}
                        onChange={(e) => setFilterStatusTransfer(e.target.value)}
                        className="w-full h-8 rounded-md border border-[#CBD7E3] bg-white px-2 text-xs text-[#111827] cursor-pointer"
                      >
                        <option value="semua">Semua Status</option>
                        <option value="siap">Siap Ditransfer</option>
                        <option value="pending">Menunggu Verifikasi</option>
                      </select>
                    </FilterKolom>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEEF5]">
                {filteredDocs.map((doc) => {
                  const isChecked = selectedIds.has(doc.id)
                  const isPending = doc.isPendingTransfer

                  // Styling badge retensi
                  let badgeClass = 'bg-[#F0F2F7] text-[#4B5163] border-[#D5D9E2]'
                  if (doc.kategori_retensi === 'Lewat Retensi' || doc.kategori_retensi === 'H-7') {
                    badgeClass = 'bg-[#FDECEC] text-[#D64545] border-[#FAD2CF]'
                  } else if (doc.kategori_retensi === 'H-30') {
                    badgeClass = 'bg-[#FEF7E0] text-[#B06000] border-[#FEEFC3]'
                  } else if (doc.kategori_retensi === 'H-90') {
                    badgeClass = 'bg-[#FFF4DE] text-[#C98A1B] border-[#FEEFC3]'
                  }

                  return (
                    <tr
                      key={doc.id}
                      className={`hover:bg-[#F7F8FC] transition-colors ${
                        isChecked ? 'bg-[#EEF7FD]/40' : ''
                      } ${isPending ? 'opacity-60 bg-gray-50' : ''}`}
                    >
                      <td className="py-3.5 px-4 text-center">
                        <input
                          type="checkbox"
                          disabled={isPending}
                          checked={isChecked}
                          onChange={() => handleToggleSelect(doc.id)}
                          className="rounded border-[#D5D9E2] text-[#3BA4E8] focus:ring-[#3BA4E8] disabled:cursor-not-allowed"
                        />
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="space-y-1">
                          <KodeArsip kode={doc.kode_arsip} className="text-xs" />
                          <p className="font-semibold text-[#1F2333] line-clamp-1">
                            {doc.judul}
                          </p>
                          <p className="text-xs text-[#6B7185]">
                            No. Dok: <span className="font-mono">{doc.nomor_dokumen}</span>
                          </p>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="space-y-1">
                          <span className="inline-block rounded-md bg-[#EEF0F4] px-2 py-0.5 text-xs font-medium text-[#4B5163]">
                            {doc.kategori_nama}
                          </span>
                          <p className="text-xs text-[#8A90A2]">
                            {doc.jumlah_halaman} lembar
                          </p>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#4B5163]">
                        <div className="flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 text-[#8A90A2]" />
                          <span>{formatTglSlash(doc.tanggal_dokumen)}</span>
                        </div>
                        {doc.tanggal_kadaluarsa && (
                          <p className="text-[11px] text-[#8A90A2] mt-0.5">
                            Kedaluwarsa: {formatTglSlash(doc.tanggal_kadaluarsa)}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider ${badgeClass}`}>
                          <Clock className="h-3 w-3 shrink-0" />
                          <span>
                            {doc.sisa_hari <= 0
                              ? 'Kedaluwarsa'
                              : `${doc.sisa_hari} hari (${doc.kategori_retensi})`}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="inline-flex items-center rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#065F46]">
                          Aktif
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        {isPending ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#FFF4DE] px-2.5 py-1 text-xs font-medium text-[#C98A1B]">
                            <Clock className="h-3 w-3 animate-pulse" />
                            Menunggu Verifikasi Inaktif
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#E7F6EC] px-2.5 py-1 text-xs font-medium text-[#2F9E5B]">
                            Siap Ditransfer
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Riwayat Pengajuan & Unduh Berita Acara (BAST) */}
      {recentTransfers.length > 0 && (
        <div id="riwayat-bast" className="scroll-mt-44 bg-white rounded-xl border border-[#ECEEF5] p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECEEF5] pb-3">
            <div className="flex items-center gap-2">
              <Archive className="h-4 w-4 text-[#3BA4E8]" />
              <h2 className="text-sm font-bold text-[#1F2333]">
                Riwayat Pengajuan &amp; Berita Acara (BAST)
              </h2>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E3E6F0] bg-[#F8FAFC] px-2.5 py-1 text-xs font-medium text-[#4B5163] hover:bg-[#EEF7FD] hover:text-[#1E86C8] cursor-pointer"
              >
                <ArrowUp className="h-3 w-3" />
                <span>Ke Atas</span>
              </button>
              <Link
                href="/verifikasi-transfer"
                className="text-xs font-semibold text-[#3BA4E8] hover:underline inline-flex items-center gap-1"
              >
                Ke Halaman Verifikasi PIC Inaktif &rarr;
              </Link>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F7F8FC] border-b border-[#ECEEF5] text-[#4B5163] font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Nomor BAST</th>
                  <th className="py-2.5 px-3">Dokumen</th>
                  <th className="py-2.5 px-3">Waktu Penyerahan</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Aksi Dokumen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEEF5]">
                {recentTransfers.map((st) => (
                  <tr key={st.id} className="hover:bg-[#F7F8FC]">
                    <td className="py-2.5 px-3 font-mono font-bold text-[#1F2333]">
                      {st.nomor_ba}
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold text-[#1F2333] line-clamp-1">{st.judul}</p>
                      <p className="text-[11px] text-[#8A90A2] font-mono">{st.kode_arsip}</p>
                    </td>
                    <td className="py-2.5 px-3 text-[#6B7185]">
                      {new Date(st.tanggal_serah).toLocaleString('id-ID')}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${
                        st.status_serah === 'Diterima'
                          ? 'bg-[#E7F6EC] text-[#2F9E5B]'
                          : st.status_serah === 'Ditolak'
                            ? 'bg-[#FDECEC] text-[#D64545]'
                            : 'bg-[#FFF4DE] text-[#C98A1B]'
                      }`}>
                        {st.tahap_label}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {st.bukti_pdf_path ? (
                        <a
                          href={`/api/transfer-arsip/ba-pdf?path=${encodeURIComponent(st.bukti_pdf_path)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#3BA4E8] text-[#3BA4E8] rounded-md hover:bg-[#F0F8FD] font-semibold"
                        >
                          <Download className="h-3 w-3" />
                          Unduh BAST (PDF)
                        </a>
                      ) : (
                        <span className="text-[#8A90A2] italic">Tidak ada berkas PDF</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Pengajuan Transfer */}
      {isSubmitModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl border border-[#ECEEF5] space-y-4">
            <div className="flex items-center justify-between border-b border-[#ECEEF5] pb-3">
              <div className="flex items-center gap-2">
                <Send className="h-5 w-5 text-[#3BA4E8]" />
                <h3 className="text-lg font-bold text-[#1F2333]">
                  Konfirmasi Penyerahan Berkas
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsSubmitModalOpen(false)}
                className="text-[#8A90A2] hover:text-[#1F2333]"
              >
                &times;
              </button>
            </div>

            <div className="space-y-3 text-sm text-[#4B5163]">
              <p>
                Anda akan mengajukan penyerahan <strong className="text-[#1F2333]">{selectedIds.size} berkas arsip</strong> ke Gudang Arsip Inaktif.
              </p>
              <div className="rounded-xl bg-[#F7F8FC] p-3 border border-[#ECEEF5] space-y-1 text-xs text-[#6B7185]">
                <p>• Sistem otomatis menerbitkan <strong>Berita Acara Penyerahan Arsip (PDF)</strong> lengkap (tahun, kode perusahaan, total box, kategori, lokasi asal &amp; tujuan).</p>
                <p>• Pengajuan terlebih dahulu menunggu <strong>persetujuan Atasan Arsip Aktif</strong>.</p>
                <p>• Setelah disetujui Atasan, masuk ke antrean <strong>PIC Arsip Inaktif</strong> untuk wajib verifikasi scan QR satu per satu sebelum status berubah menjadi Inaktif.</p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                  Catatan Tambahan Penyerahan (Opsional)
                </label>
                <textarea
                  value={catatanTransfer}
                  onChange={(e) => setCatatanTransfer(e.target.value)}
                  placeholder="Contoh: Berkas asli dibundel rapi dalam map gantung, kondisi baik..."
                  rows={3}
                  className="w-full rounded-lg border border-[#D5D9E2] p-2.5 text-sm focus:outline-none focus:border-[#3BA4E8] focus:ring-2 focus:ring-[#3BA4E8]/20"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#ECEEF5]">
              <button
                type="button"
                onClick={() => setIsSubmitModalOpen(false)}
                className="rounded-lg border border-[#D5D9E2] px-4 py-2 text-sm font-medium text-[#4B5163] hover:bg-[#F7F8FC]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleSubmitTransfer}
                className="inline-flex items-center gap-2 rounded-lg bg-[#3BA4E8] px-5 py-2 text-sm font-semibold text-white hover:bg-[#2A93D7] disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Menerbitkan Berita Acara...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    Kirim &amp; Terbitkan BA
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function TransferArsipPage() {
  return (
    <AppLayout>
      <Suspense
        fallback={
          <div className="py-20 flex justify-center items-center">
            <Loader2 className="h-8 w-8 animate-spin text-[#3BA4E8]" />
          </div>
        }
      >
        <TransferArsipContent />
      </Suspense>
    </AppLayout>
  )
}
