'use client'

import { useState, useEffect, useCallback, useMemo, useRef, Suspense } from 'react'
import Link from 'next/link'
import { useSearchParams, usePathname } from 'next/navigation'
import { AppLayout, useAppUser } from '@/components/layout/app-layout'
import { inferensiJenisDokumen } from '@/lib/jenis-dokumen'
import { UserRole, PeminjamanStatus } from '@/types'
import {
  hitungJumlahKata,
  MIN_KATA_KEPERLUAN,
  isKodeScanCocok,
  normalisasiKodeScan,
} from '@/lib/peminjaman-validasi'
import { openCameraStream, startQrDetectionLoop } from '@/lib/camera-qr'
import {
  BookOpenCheck,
  Search,
  Plus,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Clock,
  User,
  MapPin,
  FileText,
  AlertCircle,
  Loader2,
  Calendar,
  ExternalLink,
  X,
  Info,
  Hourglass,
  Download,
  ShieldCheck,
  Filter,
  ArrowUpDown,
  FileSpreadsheet,
  ScanLine,
  Camera,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { KodeArsip } from '@/components/documents/kode-arsip'
import { DatePicker } from '@/components/ui/date-picker'
import { AnimatePresence, motion } from 'motion/react'

function parseLocalDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

function formatLocalIso(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const inputClass =
  'w-full rounded-lg border border-[#E3E6F0] bg-white px-3.5 py-2.5 text-sm text-[#1F2333] placeholder:text-[#A5ABBC] focus:border-[#3BA4E8] focus:outline-none focus:ring-2 focus:ring-[#3BA4E8]/15 disabled:bg-[#F7F8FC] disabled:text-[#8A90A2]'

const STATUS_STYLE: Record<string, { className: string; icon: React.ComponentType<{ className?: string }> }> = {
  Diajukan: { className: 'bg-[#FEF7E0] text-[#B06000] border-[#FEEFC3]', icon: Hourglass },
  Disetujui: { className: 'bg-[#E6F4EA] text-[#137333] border-[#A7F3D0]', icon: ShieldCheck },
  Dipinjam: { className: 'bg-[#EAF5FD] text-[#1E86C8] border-[#BCE1F9]', icon: Clock },
  Dikembalikan: { className: 'bg-[#E6F4EA] text-[#137333] border-[#CEEAD6]', icon: CheckCircle2 },
  Ditolak: { className: 'bg-[#FDECEC] text-[#D64545] border-[#F5C2C2]', icon: XCircle },
}

function initials(name: string) {
  return name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')
}

interface PeminjamanRow {
  id: string
  dokumen_id: string
  peminjam_id: string
  pic_inaktif_id?: string
  tanggal_pinjam: string
  tanggal_kembali?: string
  pengembalian_diajukan_at?: string | null
  alasan_penolakan?: string | null
  alasan_pengembalian?: string | null
  alasan_persetujuan?: string | null
  batch_id?: string | null
  is_hardcopy?: boolean | null
  nomor_ba_pinjam?: string | null
  status: PeminjamanStatus
  keperluan: string
  created_at: string
  dokumen?: {
    id: string
    kode_arsip: string
    judul: string
    status: string
    lokasi_saat_ini: string
    bucket: string
    boks_id?: string | null
    disetujui_oleh?: string | null
    kategori_dokumen?: { nama: string }
  }
  peminjam?: {
    id: string
    nama_lengkap: string
    email: string
    nomor_pegawai?: string
    jabatan?: string
  }
  pic_inaktif?: {
    id: string
    nama_lengkap: string
    email: string
  }
}

interface InactiveDocOption {
  id: string
  kode_arsip: string
  judul: string
  status: string
  lokasi_saat_ini: string
  created_at?: string
  boks_id?: string | null
  disetujui_oleh?: string | null
}

function PeminjamanContent() {
  const { role: appUserRole } = useAppUser()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const preselectedDocId = searchParams.get('dokumen_id')

  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [currentUserRole, setCurrentUserRole] = useState<UserRole>(appUserRole || 'staff')

  useEffect(() => {
    if (appUserRole) setCurrentUserRole(appUserRole)
  }, [appUserRole])

  const [loans, setLoans] = useState<PeminjamanRow[]>([])
  const [activeDocLoans, setActiveDocLoans] = useState<Record<string, string>>({})
  const [inactiveDocs, setInactiveDocs] = useState<InactiveDocOption[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const isStaffView = pathname.includes('peminjaman-saya') || (!loading && currentUserRole === 'staff')

  // Filter, Sort & Search State
  const [filterStatus, setFilterStatus] = useState<string>('semua')
  const [filterArsipStatus, setFilterArsipStatus] = useState<'semua' | 'aktif' | 'inaktif'>('semua')
  const [filterArsipBentuk, setFilterArsipBentuk] = useState<'semua' | 'hardcopy' | 'digital'>('semua')
  const [filterTahun, setFilterTahun] = useState<string>('semua')
  const [filterPeminjam, setFilterPeminjam] = useState<string>('semua')
  const [filterTanggalDari, setFilterTanggalDari] = useState<string>('')
  const [filterTanggalSampai, setFilterTanggalSampai] = useState<string>('')
  const [sortBy, setSortBy] = useState<'terbaru' | 'terlama' | 'tahun_desc' | 'tahun_asc'>('terbaru')
  const [openHeaderFilter, setOpenHeaderFilter] = useState<'tahun' | 'jenis_arsip' | 'peminjam' | 'tanggal' | 'status' | null>(null)
  const [filterPopoverPos, setFilterPopoverPos] = useState<{ top: number; left: number } | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const [searchQuery, setSearchQuery] = useState<string>('')

  const toggleHeaderFilter = (
    key: 'tahun' | 'jenis_arsip' | 'peminjam' | 'tanggal' | 'status',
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

  // Modal Ajukan Peminjaman
  const tableSectionRef = useRef<HTMLDivElement | null>(null)
  const ajukanModalRef = useRef<HTMLDivElement | null>(null)
  const [isAjukanModalOpen, setIsAjukanModalOpen] = useState(false)
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([])
  const [pinjamHardcopy, setPinjamHardcopy] = useState<boolean>(true)
  const [docPickerSearch, setDocPickerSearch] = useState<string>('')
  const [docPickerStatus, setDocPickerStatus] = useState<'semua' | 'aktif' | 'inaktif'>('semua')
  const [docPickerBentuk, setDocPickerBentuk] = useState<'semua' | 'hardcopy' | 'digital'>('semua')
  const [docPickerSort, setDocPickerSort] = useState<'terbaru' | 'terlama' | 'judul_asc'>('terbaru')
  const [tanggalPinjamInput, setTanggalPinjamInput] = useState<string>('')
  const [tanggalKembaliInput, setTanggalKembaliInput] = useState<string>('')
  const [keperluan, setKeperluan] = useState<string>('')
  const [submittingAjukan, setSubmittingAjukan] = useState(false)

  // Modal Preview Detail Dokumen (klik pada judul dokumen)
  const [previewDoc, setPreviewDoc] = useState<{
    id: string
    judul: string
    kode_arsip: string
  } | null>(null)
  const [previewLoaded, setPreviewLoaded] = useState(false)

  const openDocPreview = useCallback((doc: { id: string; judul: string; kode_arsip: string }) => {
    setPreviewLoaded(false)
    setPreviewDoc({
      id: doc.id,
      judul: doc.judul,
      kode_arsip: doc.kode_arsip,
    })
  }, [])

  // Modal Tolak Peminjaman (PIC Arsip)
  const [rejectingLoan, setRejectingLoan] = useState<PeminjamanRow | null>(null)
  const [alasanTolak, setAlasanTolak] = useState('')
  const [submittingReject, setSubmittingReject] = useState(false)

  // Modal Tolak Pengembalian (PIC Arsip)
  const [rejectingReturnLoan, setRejectingReturnLoan] = useState<PeminjamanRow | null>(null)
  const [alasanTolakKembali, setAlasanTolakKembali] = useState('')
  const [submittingRejectReturn, setSubmittingRejectReturn] = useState(false)

  // Modal Konfirmasi Aksi (pengganti window.confirm browser default)
  const [confirmAction, setConfirmAction] = useState<{
    type: 'approve_atasan' | 'handover' | 'return_borrower' | 'return_pic'
    loan: PeminjamanRow
  } | null>(null)
  const [tanggalPengembalianInput, setTanggalPengembalianInput] = useState<string>(() => new Date().toISOString().slice(0, 10))
  const [alasanPengembalianInput, setAlasanPengembalianInput] = useState<string>('')
  const [alasanSetujuiInput, setAlasanSetujuiInput] = useState<string>('')

  // State Scan Wajib untuk Serah Terima Peminjaman (PIC -> Peminjam)
  const [handoverScanInput, setHandoverScanInput] = useState('')
  const [handoverScanVerified, setHandoverScanVerified] = useState(false)
  const [handoverVerifiedCode, setHandoverVerifiedCode] = useState('')
  const [handoverScanError, setHandoverScanError] = useState<string | null>(null)
  const [isHandoverCameraActive, setIsHandoverCameraActive] = useState(false)
  const [handoverCameraError, setHandoverCameraError] = useState<string | null>(null)
  const handoverVideoRef = useRef<HTMLVideoElement | null>(null)
  const handoverStreamRef = useRef<MediaStream | null>(null)
  const handoverStopQrLoopRef = useRef<(() => void) | null>(null)

  const stopHandoverCamera = useCallback(() => {
    handoverStopQrLoopRef.current?.()
    handoverStopQrLoopRef.current = null
    if (handoverStreamRef.current) {
      handoverStreamRef.current.getTracks().forEach((t) => t.stop())
      handoverStreamRef.current = null
    }
    setIsHandoverCameraActive(false)
  }, [])

  const resetHandoverScanState = useCallback(() => {
    stopHandoverCamera()
    setHandoverScanInput('')
    setHandoverScanVerified(false)
    setHandoverVerifiedCode('')
    setHandoverScanError(null)
    setHandoverCameraError(null)
  }, [stopHandoverCamera])

  useEffect(() => {
    return () => {
      stopHandoverCamera()
    }
  }, [stopHandoverCamera])

  const handleVerifyHandoverScan = useCallback(
    (rawCode: string, targetKodeArsip?: string | null) => {
      const normalized = normalisasiKodeScan(rawCode)
      if (!normalized) {
        setHandoverScanVerified(false)
        setHandoverVerifiedCode('')
        setHandoverScanError('Masukkan atau pindai kode QR/Barcode berkas terlebih dahulu.')
        return
      }
      if (isKodeScanCocok(rawCode, targetKodeArsip)) {
        setHandoverScanVerified(true)
        setHandoverVerifiedCode(normalized)
        setHandoverScanInput(normalized)
        setHandoverScanError(null)
        stopHandoverCamera()
      } else {
        setHandoverScanVerified(false)
        setHandoverVerifiedCode('')
        setHandoverScanError(
          `Kode hasil scan (${normalized}) tidak cocok dengan dokumen target (${targetKodeArsip || '-'}). Pastikan fisik berkas yang diserahkan benar.`
        )
      }
    },
    [stopHandoverCamera]
  )

  const startHandoverCamera = async (targetKodeArsip?: string | null) => {
    stopHandoverCamera()
    setIsHandoverCameraActive(true)
    setHandoverCameraError(null)
    try {
      const stream = await openCameraStream([
        { audio: false, video: { facingMode: { ideal: 'environment' } } },
      ])
      handoverStreamRef.current = stream
      if (handoverVideoRef.current) {
        handoverVideoRef.current.srcObject = stream
        handoverVideoRef.current.play().catch(() => {})
      }
      handoverStopQrLoopRef.current = startQrDetectionLoop({
        videoRef: handoverVideoRef,
        streamRef: handoverStreamRef,
        onDetected: (value) => {
          stopHandoverCamera()
          handleVerifyHandoverScan(value, targetKodeArsip)
        },
      })
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Kamera tidak dapat diakses atau diblokir oleh izin browser.'
      stopHandoverCamera()
      setHandoverCameraError(msg)
    }
  }

  // Processing state for direct actions
  const [processingId, setProcessingId] = useState<string | null>(null)
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text })
    setTimeout(() => setToast(null), 4000)
  }

  // Load User & Data
  const loadData = useCallback(async () => {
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
        if (profile?.role) {
          setCurrentUserRole(profile.role as UserRole)
        }
      }

      // Fetch list peminjaman via API
      const res = await fetch('/api/peminjaman')
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}))
        throw new Error(errJson.error || 'Gagal memuat data peminjaman')
      }
      const json = await res.json()
      const loadedLoans: PeminjamanRow[] = json.data || []
      setLoans(loadedLoans)

      const mergedActive: Record<string, string> = { ...(json.active_doc_loans || {}) }
      for (const l of loadedLoans) {
        if (l.dokumen_id && (l.status === 'Diajukan' || l.status === 'Disetujui' || l.status === 'Dipinjam')) {
          mergedActive[l.dokumen_id] = l.status
        }
      }
      setActiveDocLoans(mergedActive)

      // Fetch dokumen aktif & inaktif untuk pilihan modal ajukan
      const { data: docs } = await supabase
        .from('dokumen')
        .select('id, kode_arsip, judul, status, lokasi_saat_ini, created_at, boks_id, disetujui_oleh')
        .in('status', ['aktif', 'inaktif'])
        .order('created_at', { ascending: false })

      setInactiveDocs(docs || [])
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem'
      setErrorMsg(msg)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  // Handle URL param preselectedDocId
  useEffect(() => {
    if (preselectedDocId && inactiveDocs.length > 0) {
      const exists = inactiveDocs.some((d) => d.id === preselectedDocId)
      if (exists && !activeDocLoans[preselectedDocId]) {
        setSelectedDocIds((prev) => (prev.includes(preselectedDocId) ? prev : [...prev, preselectedDocId]))
        setIsAjukanModalOpen(true)
      }
    }
  }, [preselectedDocId, inactiveDocs, activeDocLoans])

  const toggleSelectedDoc = useCallback((docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    )
  }, [])

  // Handle Ajukan Peminjaman
  const handleAjukanSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (selectedDocIds.length === 0) {
      showToast('error', 'Silakan cari dan pilih minimal 1 dokumen yang ingin dipinjam.')
      return
    }
    if (!keperluan.trim()) {
      showToast('error', 'Keperluan peminjaman wajib diisi.')
      return
    }
    const jumlahKataKeperluan = hitungJumlahKata(keperluan)
    if (jumlahKataKeperluan < MIN_KATA_KEPERLUAN) {
      showToast('error', `Keperluan peminjaman minimal ${MIN_KATA_KEPERLUAN} kata (saat ini ${jumlahKataKeperluan} kata).`)
      return
    }

    if (!tanggalPinjamInput) {
      showToast('error', 'Tanggal peminjaman wajib diisi.')
      return
    }
    if (!tanggalKembaliInput) {
      showToast('error', 'Tanggal pengembalian dokumen wajib diisi.')
      return
    }
    if (tanggalKembaliInput < tanggalPinjamInput) {
      showToast('error', 'Tanggal pengembalian tidak boleh lebih awal dari tanggal peminjaman.')
      return
    }

    setSubmittingAjukan(true)
    try {
      const res = await fetch('/api/peminjaman/ajukan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dokumen_ids: selectedDocIds,
          is_hardcopy: pinjamHardcopy,
          tanggal_pinjam: tanggalPinjamInput,
          tanggal_kembali: tanggalKembaliInput,
          keperluan: keperluan.trim(),
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Gagal mengajukan peminjaman')
      }

      showToast(
        'success',
        `Pengajuan peminjaman ${selectedDocIds.length} dokumen berhasil dikirim dan menunggu persetujuan Atasan.`
      )
      setIsAjukanModalOpen(false)
      setSelectedDocIds([])
      setDocPickerSearch('')
      setPinjamHardcopy(true)
      setTanggalPinjamInput('')
      setTanggalKembaliInput('')
      setKeperluan('')
      loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan'
      showToast('error', msg)
    } finally {
      setSubmittingAjukan(false)
    }
  }

  // Handle Persetujuan Atasan (Diajukan -> Disetujui)
  const executeAtasanApproveLoan = async (loanId: string, alasanPersetujuan: string) => {
    const trimmed = alasanPersetujuan.trim()
    const jumlahKata = hitungJumlahKata(trimmed)
    if (jumlahKata < MIN_KATA_KEPERLUAN) {
      showToast(
        'error',
        `Penjelasan/alasan persetujuan minimal ${MIN_KATA_KEPERLUAN} kata (saat ini ${jumlahKata} kata).`
      )
      return
    }
    setProcessingId(loanId)
    try {
      const res = await fetch(`/api/peminjaman/${loanId}/verifikasi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aksi: 'setujui_atasan', alasan: trimmed }),
      })

      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Gagal menyetujui peminjaman')

      showToast('success', data.message || 'Peminjaman disetujui Atasan. Menunggu penyerahan berkas oleh PIC Arsip.')
      setConfirmAction(null)
      setAlasanSetujuiInput('')
      loadData()
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Terjadi kesalahan')
    } finally {
      setProcessingId(null)
    }
  }

  // Handle Penyerahan Berkas oleh PIC Arsip (Wajib Scan QR/Barcode -> Status: Sedang Dipinjam + Terbit Berita Acara PDF)
  const executeHandoverLoan = async (loanId: string, scannedCode: string) => {
    if (!scannedCode) {
      showToast('error', 'Wajib memindai (scan) QR/Barcode kode arsip berkas fisik terlebih dahulu.')
      return
    }
    setProcessingId(loanId)
    try {
      const res = await fetch(`/api/peminjaman/${loanId}/verifikasi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aksi: 'serahkan',
          scanned_kode_arsip: scannedCode,
        }),
      })

      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Gagal menyerahkan berkas peminjaman')

      showToast(
        'success',
        data.message || 'Scan cocok! Berkas diserahkan (Status: Sedang Dipinjam) dan Berita Acara PDF resmi terbit.'
      )
      resetHandoverScanState()
      setConfirmAction(null)
      loadData()
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Terjadi kesalahan')
    } finally {
      setProcessingId(null)
    }
  }

  // Handle Verifikasi PIC / Atasan (Tolak)
  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!rejectingLoan) return
    if (!alasanTolak.trim()) {
      showToast('error', 'Alasan penolakan wajib diisi.')
      return
    }

    setSubmittingReject(true)
    try {
      const res = await fetch(`/api/peminjaman/${rejectingLoan.id}/verifikasi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aksi: 'tolak',
          alasan: alasanTolak.trim(),
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menolak peminjaman')
      }

      showToast('success', 'Pengajuan peminjaman telah ditolak.')
      setRejectingLoan(null)
      setAlasanTolak('')
      loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan'
      showToast('error', msg)
    } finally {
      setSubmittingReject(false)
    }
  }

  // Handle Pengembalian Dokumen (2 tahap: Peminjam ajukan kembali -> PIC scan ulang, terima & terbitkan BA Pengembalian)
  const executeReturnLoan = async (loanId: string, isBorrowerSubmitting = false, scannedCode?: string) => {
    if (isBorrowerSubmitting && !alasanPengembalianInput.trim()) {
      showToast('error', 'Alasan pengembalian wajib diisi.')
      return
    }
    if (isBorrowerSubmitting && !tanggalPengembalianInput) {
      showToast('error', 'Tanggal pengembalian wajib dipilih.')
      return
    }
    const targetLoan = loans.find((item) => item.id === loanId)
    const minPinjamDate = targetLoan?.tanggal_pinjam ? targetLoan.tanggal_pinjam.slice(0, 10) : ''
    if (isBorrowerSubmitting && minPinjamDate && tanggalPengembalianInput < minPinjamDate) {
      showToast('error', 'Tanggal pengembalian tidak boleh lebih awal dari tanggal peminjaman.')
      return
    }
    if (!isBorrowerSubmitting && !scannedCode) {
      showToast('error', 'Wajib memindai (scan) ulang QR/Barcode kode arsip berkas fisik terlebih dahulu.')
      return
    }

    setProcessingId(loanId)
    try {
      const res = await fetch(`/api/peminjaman/${loanId}/kembali`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isBorrowerSubmitting
            ? {
                tanggal_pengembalian: tanggalPengembalianInput,
                alasan_pengembalian: alasanPengembalianInput.trim(),
              }
            : {
                aksi: 'terima',
                scanned_kode_arsip: scannedCode,
              }
        ),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Gagal memproses pengembalian')
      }

      showToast('success', data.message || 'Proses pengembalian berhasil.')
      if (isBorrowerSubmitting) {
        setLoans((prev) =>
          prev.map((item) =>
            item.id === loanId
              ? {
                  ...item,
                  pengembalian_diajukan_at:
                    data?.data?.pengembalian_diajukan_at || new Date().toISOString(),
                  alasan_pengembalian: alasanPengembalianInput.trim(),
                }
              : item
          )
        )
      } else {
        resetHandoverScanState()
      }
      setConfirmAction(null)
      setAlasanPengembalianInput('')
      loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan'
      showToast('error', msg)
    } finally {
      setProcessingId(null)
    }
  }

  // Handle Tolak Pengembalian oleh PIC Arsip
  const handleRejectReturnSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!rejectingReturnLoan) return
    if (!alasanTolakKembali.trim()) {
      showToast('error', 'Alasan penolakan pengembalian wajib diisi.')
      return
    }

    setSubmittingRejectReturn(true)
    try {
      const res = await fetch(`/api/peminjaman/${rejectingReturnLoan.id}/kembali`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aksi: 'tolak_kembali',
          alasan_tolak_kembali: alasanTolakKembali.trim(),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menolak pengembalian arsip')
      }

      showToast('success', data.message || 'Pengembalian arsip ditolak. Status kembali ke Sedang Dipinjam.')
      setRejectingReturnLoan(null)
      setAlasanTolakKembali('')
      loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan'
      showToast('error', msg)
    } finally {
      setSubmittingRejectReturn(false)
    }
  }

  // Pilihan dokumen terfilter di modal Ajukan Peminjaman
  const docPickerCounts = useMemo(() => {
    let aktif = 0
    let inaktif = 0
    inactiveDocs.forEach((d) => {
      if (d.status === 'aktif') aktif += 1
      else if (d.status === 'inaktif') inaktif += 1
    })
    return { semua: inactiveDocs.length, aktif, inaktif }
  }, [inactiveDocs])

  const searchMatchCounts = useMemo(() => {
    const q = docPickerSearch.trim().toLowerCase()
    if (!q) return { semua: 0, aktif: 0, inaktif: 0 }
    let semua = 0
    let aktif = 0
    let inaktif = 0
    inactiveDocs.forEach((d) => {
      const match =
        d.kode_arsip.toLowerCase().includes(q) ||
        d.judul.toLowerCase().includes(q) ||
        (d.lokasi_saat_ini || '').toLowerCase().includes(q)
      if (!match) return
      semua += 1
      if (d.status === 'aktif') aktif += 1
      else if (d.status === 'inaktif') inaktif += 1
    })
    return { semua, aktif, inaktif }
  }, [inactiveDocs, docPickerSearch])

  const filteredPickerDocs = useMemo(() => {
    const q = docPickerSearch.trim().toLowerCase()
    if (!q) return []
    const list = inactiveDocs.filter((d) => {
      if (docPickerStatus !== 'semua' && d.status !== docPickerStatus) return false
      if (docPickerBentuk === 'hardcopy' && inferensiJenisDokumen(d) !== 'hardcopy') return false
      if (docPickerBentuk === 'digital' && inferensiJenisDokumen(d) === 'hardcopy') return false
      const match =
        d.kode_arsip.toLowerCase().includes(q) ||
        d.judul.toLowerCase().includes(q) ||
        (d.lokasi_saat_ini || '').toLowerCase().includes(q)
      return match
    })

    return [...list].sort((a, b) => {
      if (docPickerSort === 'judul_asc') return a.judul.localeCompare(b.judul, 'id')
      const ta = a.created_at ? new Date(a.created_at).getTime() : 0
      const tb = b.created_at ? new Date(b.created_at).getTime() : 0
      return docPickerSort === 'terlama' ? ta - tb : tb - ta
    })
  }, [inactiveDocs, docPickerSearch, docPickerStatus, docPickerBentuk, docPickerSort])

  const selectedPickerDocs = useMemo(
    () =>
      selectedDocIds
        .map((id) => inactiveDocs.find((d) => d.id === id))
        .filter((d): d is InactiveDocOption => Boolean(d)),
    [inactiveDocs, selectedDocIds]
  )

  const batchCounts = useMemo(() => {
    const map = new Map<string, number>()
    loans.forEach((l) => {
      if (l.batch_id) {
        map.set(l.batch_id, (map.get(l.batch_id) || 0) + 1)
      }
    })
    return map
  }, [loans])

  // Daftar peminjam unik untuk filter kolom Peminjam
  const peminjamOptions = useMemo(() => {
    const map = new Map<string, string>()
    loans.forEach((l) => {
      const nama = l.peminjam?.nama_lengkap || l.peminjam?.email
      if (l.peminjam_id && nama) map.set(l.peminjam_id, nama)
    })
    return Array.from(map.entries()).map(([id, nama]) => ({ id, nama }))
  }, [loans])

  // Filtered & Sorted Loans
  const filteredLoans = useMemo(() => {
    const list = loans.filter((item) => {
      // Filter status (dari header tabel)
      if (filterStatus !== 'semua') {
        if (filterStatus === 'menunggu_penerimaan_pic') {
          if (!(item.status === 'Dipinjam' && item.pengembalian_diajukan_at)) return false
        } else if (item.status.toLowerCase() !== filterStatus.toLowerCase()) {
          return false
        }
      }

      // Filter tahun arsip
      if (filterTahun !== 'semua') {
        const tahunItem = parseKodeArsip(item.dokumen?.kode_arsip).tahun
        if (tahunItem !== filterTahun) return false
      }

      // Filter status retensi arsip (Aktif / Inaktif) & bentuk arsip (Hardcopy / Dokumen Digital)
      if (filterArsipStatus !== 'semua') {
        if ((item.dokumen?.status || '').toLowerCase() !== filterArsipStatus) return false
      }
      if (filterArsipBentuk !== 'semua') {
        const isHardcopy = item.dokumen ? inferensiJenisDokumen(item.dokumen) === 'hardcopy' : false
        if (filterArsipBentuk === 'hardcopy' && !isHardcopy) return false
        if (filterArsipBentuk === 'digital' && isHardcopy) return false
      }

      // Filter peminjam
      if (filterPeminjam !== 'semua' && item.peminjam_id !== filterPeminjam) {
        return false
      }

      // Filter rentang tanggal pinjam
      if (filterTanggalDari || filterTanggalSampai) {
        const rawDate = item.tanggal_pinjam || item.created_at
        const ymd = rawDate ? new Date(rawDate).toISOString().slice(0, 10) : ''
        if (filterTanggalDari && ymd < filterTanggalDari) return false
        if (filterTanggalSampai && ymd > filterTanggalSampai) return false
      }

      // Filter search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const kode = item.dokumen?.kode_arsip?.toLowerCase() || ''
        const judul = item.dokumen?.judul?.toLowerCase() || ''
        const peminjam = item.peminjam?.nama_lengkap?.toLowerCase() || ''
        const keperluanStr = item.keperluan.toLowerCase()
        if (!kode.includes(q) && !judul.includes(q) && !peminjam.includes(q) && !keperluanStr.includes(q)) {
          return false
        }
      }

      return true
    })

    return [...list].sort((a, b) => {
      if (sortBy === 'tahun_desc' || sortBy === 'tahun_asc') {
        const ya = parseInt(parseKodeArsip(a.dokumen?.kode_arsip).tahun, 10) || 0
        const yb = parseInt(parseKodeArsip(b.dokumen?.kode_arsip).tahun, 10) || 0
        return sortBy === 'tahun_desc' ? yb - ya : ya - yb
      }
      const ta = new Date(a.tanggal_pinjam || a.created_at).getTime()
      const tb = new Date(b.tanggal_pinjam || b.created_at).getTime()
      return sortBy === 'terlama' ? ta - tb : tb - ta
    })
  }, [loans, filterStatus, filterArsipStatus, filterArsipBentuk, filterTahun, filterPeminjam, filterTanggalDari, filterTanggalSampai, sortBy, searchQuery])

  const exportExcel = async () => {
    try {
      const { default: writeXlsxFile } = await import('write-excel-file/browser')
      const kolom: { judul: string; lebar: number; tengah?: boolean }[] = [
        { judul: 'No.', lebar: 6, tengah: true },
        { judul: 'Tahun', lebar: 9, tengah: true },
        { judul: 'Kode Perusahaan', lebar: 16, tengah: true },
        { judul: 'No. Payment', lebar: 16, tengah: true },
        { judul: 'Doc Voucher', lebar: 16, tengah: true },
        { judul: 'Judul Dokumen', lebar: 40 },
        { judul: 'Status Arsip', lebar: 14, tengah: true },
        { judul: 'Jenis Arsip', lebar: 16, tengah: true },
        { judul: 'Lokasi Penyimpanan', lebar: 32 },
        { judul: 'Peminjam', lebar: 24 },
        { judul: 'Email Peminjam', lebar: 26 },
        { judul: 'Tanggal Pinjam', lebar: 16, tengah: true },
        { judul: 'Tanggal Kembali', lebar: 16, tengah: true },
        { judul: 'Status Peminjaman', lebar: 24, tengah: true },
        { judul: 'Alasan Meminjam', lebar: 34 },
        { judul: 'Alasan Disetujui', lebar: 32 },
        { judul: 'Alasan Pengembalian', lebar: 30 },
        { judul: 'Alasan Ditolak', lebar: 32 },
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
      const baris = filteredLoans.map((loan, i) => {
        const statusLabel =
          loan.status === 'Dipinjam' && loan.pengembalian_diajukan_at
            ? 'Menunggu Penerimaan PIC'
            : loan.status === 'Dipinjam'
              ? 'Sedang Dipinjam'
              : loan.status
        const parsed = parseKodeArsip(loan.dokumen?.kode_arsip)
        const docStatusRaw = (loan.dokumen?.status || '').toLowerCase()
        const statusArsipLabel =
          docStatusRaw === 'aktif'
            ? 'Dokumen Aktif'
            : docStatusRaw === 'inaktif'
              ? 'Dokumen Inaktif'
              : loan.dokumen?.status || '-'
        const values = [
          i + 1,
          parsed.tahun,
          parsed.kodePerusahaan,
          parsed.noPayment,
          parsed.docVoucher,
          loan.dokumen?.judul || 'Dokumen telah dihapus',
          loan.dokumen ? statusArsipLabel : '-',
          loan.dokumen ? (inferensiJenisDokumen(loan.dokumen) === 'hardcopy' ? 'Ada Hardcopy' : 'Dokumen Digital') : '-',
          loan.dokumen?.lokasi_saat_ini || '-',
          loan.peminjam?.nama_lengkap || loan.peminjam?.email || 'Pengguna',
          loan.peminjam?.email || '-',
          formatDate(loan.tanggal_pinjam) || '-',
          formatDate(loan.tanggal_kembali) || 'Belum kembali',
          statusLabel,
          loan.keperluan || '-',
          loan.alasan_persetujuan || '-',
          loan.alasan_pengembalian || '-',
          loan.status === 'Ditolak' ? (loan.alasan_penolakan || '-') : '-',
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
        sheet: 'Peminjaman Arsip',
        stickyRowsCount: 1,
        orientation: 'landscape',
      }).toFile(`peminjaman-arsip-${today}.xlsx`)
      showToast('success', `Berhasil mengunduh ${filteredLoans.length} data peminjaman ke Excel.`)
    } catch (err) {
      console.error('Gagal membuat Excel peminjaman:', err)
      showToast('error', 'Gagal mengekspor data peminjaman ke Excel.')
    }
  }

  const isPicArsip = currentUserRole === 'pic_inaktif'
  const isAtasanApprover =
    currentUserRole === 'atasan_aktif' || currentUserRole === 'atasan_inaktif' || currentUserRole === 'superadmin'

  const counts = useMemo(() => {
    const c = { semua: loans.length, diajukan: 0, disetujui: 0, dipinjam: 0, dikembalikan: 0, ditolak: 0 } as Record<string, number>
    loans.forEach((l) => {
      const key = l.status?.toLowerCase()
      if (key in c) c[key] += 1
    })
    return c
  }, [loans])

  const statusTabs = [
    { id: 'semua', label: 'Semua' },
    { id: 'diajukan', label: 'Diajukan' },
    { id: 'disetujui', label: 'Disetujui' },
    { id: 'dipinjam', label: 'Dipinjam' },
    { id: 'dikembalikan', label: 'Dikembalikan' },
    { id: 'ditolak', label: 'Ditolak' },
  ]

function parseKodeArsip(kode?: string | null) {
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

  const formatDate = (value?: string) =>
    value
      ? new Date(value).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' })
      : null

  const cardClass = 'bg-white rounded-xl border border-[#ECEEF5] shadow-[0_1px_2px_rgba(16,24,40,0.04)]'

  const renderStatusBadge = (status: PeminjamanStatus, pengembalianDiajukanAt?: string | null) => {
    if (status === 'Dipinjam' && pengembalianDiajukanAt) {
      return (
        <span
          title="Peminjam sudah mengajukan pengembalian, menunggu PIC memindai (scan) & menerima fisik berkas"
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#FCD34D] bg-[#FEF3C7] px-2.5 py-1 text-xs font-semibold text-[#B45309]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Menunggu Penerimaan PIC
        </span>
      )
    }
    const s = STATUS_STYLE[status] || STATUS_STYLE.Diajukan
    const Icon = s.icon
    const displayLabel = status === 'Dipinjam' ? 'Sedang Dipinjam' : status
    const tooltipMap: Record<string, string> = {
      Diajukan: 'Pengajuan peminjaman baru dikirim dan menunggu persetujuan Atasan',
      Disetujui: 'Sudah disetujui Atasan, peminjam dapat langsung scan QR/kode untuk mengambil berkas & menerbitkan BA',
      Dipinjam: 'Berkas fisik sedang dibawa oleh peminjam',
      Dikembalikan: 'Berkas fisik sudah dikembalikan dan diterima kembali oleh PIC',
      Ditolak: 'Pengajuan peminjaman ditolak',
    }
    return (
      <span
        title={tooltipMap[status] || displayLabel}
        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold ${s.className}`}
      >
        <Icon className="h-3.5 w-3.5" />
        {displayLabel}
      </span>
    )
  }

  const renderJenisStatusArsipBadges = (doc?: PeminjamanRow['dokumen']) => {
    if (!doc) return <span className="text-xs text-[#9AA0B2]">-</span>
    const rawStatus = (doc.status || '').toLowerCase()
    const isAktif = rawStatus === 'aktif'
    const isInaktif = rawStatus === 'inaktif'
    const statusLabel = isAktif ? 'Dokumen Aktif' : isInaktif ? 'Dokumen Inaktif' : doc.status || '-'
    const statusClass = isAktif
      ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857] font-bold'
      : isInaktif
        ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309] font-bold'
        : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]'

    const isHardcopy = inferensiJenisDokumen(doc) === 'hardcopy'
    const jenisClass = isHardcopy
      ? 'border-[#CBD5E1] bg-[#F8FAFC] text-[#334155]'
      : 'border-[#BAE6FD] bg-[#F0F9FF] text-[#0284C7]'

    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${statusClass}`}
          title={isAktif ? 'Masa retensi Arsip Aktif' : isInaktif ? 'Masa retensi Arsip Inaktif' : 'Status retensi arsip'}
        >
          {statusLabel}
        </span>
        <span
          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${jenisClass}`}
          title={
            isHardcopy
              ? 'Berkas fisik (Hardcopy) tersimpan di rak/boks'
              : 'Dokumen Digital (tersertifikasi, tanpa berkas fisik)'
          }
        >
          {isHardcopy ? 'Ada Hardcopy' : 'Dokumen Digital'}
        </span>
      </div>
    )
  }

  const renderActions = (loan: PeminjamanRow, fullWidth = false) => {
    const isBorrower = loan.peminjam_id === currentUserId
    const docStatus = loan.dokumen?.status
    const canApproveAtasan =
      currentUserRole === 'superadmin' ||
      (docStatus === 'aktif' && currentUserRole === 'atasan_aktif') ||
      (docStatus === 'inaktif' && currentUserRole === 'atasan_inaktif')
    const isPicPengelola =
      (docStatus === 'inaktif' && isPicArsip) ||
      (docStatus === 'aktif' && currentUserRole === 'pic_aktif')
    const canHandover = isBorrower || isPicPengelola || currentUserRole === 'superadmin'
    const busy = processingId === loan.id
    const w = fullWidth ? 'flex-1 justify-center' : ''

    if (loan.status === 'Diajukan' && canApproveAtasan) {
      return (
        <div className={`flex items-center gap-1.5 ${fullWidth ? 'w-full' : ''}`}>
          <button
            type="button"
            onClick={() => {
              setAlasanSetujuiInput('')
              setConfirmAction({ type: 'approve_atasan', loan })
            }}
            disabled={busy}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#2F9E5B] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#238148] disabled:opacity-50 cursor-pointer ${w}`}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
            <span>Setujui Atasan</span>
          </button>
          <button
            type="button"
            onClick={() => setRejectingLoan(loan)}
            disabled={busy}
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#F5C2C2] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#D64545] transition-colors hover:bg-[#FDECEC] disabled:opacity-50 cursor-pointer ${w}`}
          >
            <XCircle className="h-3.5 w-3.5 shrink-0" />
            <span>Tolak</span>
          </button>
        </div>
      )
    }

    if (loan.status === 'Disetujui') {
      return (
        <div className={`flex items-center justify-end gap-1.5 ${fullWidth ? 'w-full flex-wrap' : ''}`}>
          {canHandover ? (
            <button
              type="button"
              onClick={() => {
                resetHandoverScanState()
                setConfirmAction({ type: 'handover', loan })
              }}
              disabled={busy}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#3BA4E8] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#2A92D6] disabled:opacity-50 cursor-pointer ${w}`}
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <ScanLine className="h-3.5 w-3.5 shrink-0" />}
              <span>{isBorrower && !isPicPengelola ? 'Scan & Ambil' : 'Scan & Serahkan'}</span>
            </button>
          ) : (
            <span className="whitespace-nowrap text-xs text-[#137333]">Berkas siap diambil peminjam</span>
          )}
        </div>
      )
    }

    if (loan.status === 'Dipinjam') {
      const sudahAjukanKembali = Boolean(loan.pengembalian_diajukan_at)
      const canBorrowerReturn =
        isBorrower && (currentUserRole === 'staff' || currentUserRole === 'superadmin')
      const canReceiveReturn = isPicPengelola || currentUserRole === 'superadmin'
      const batchTotal = loan.batch_id ? batchCounts.get(loan.batch_id) || 1 : 1
      return (
        <div className={`flex items-center justify-end gap-1.5 ${fullWidth ? 'w-full flex-wrap' : ''}`}>
          <a
            href={`/api/peminjaman/${loan.id}/ba-pdf`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#BAE6FD] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0284C7] hover:bg-[#F0F9FF]"
            title={batchTotal > 1 ? `1 Berita Acara gabungan untuk ${batchTotal} dokumen dalam pengajuan ini` : 'Unduh Berita Acara Peminjaman'}
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>{batchTotal > 1 ? `BA Pinjam (${batchTotal} dok)` : 'BA Pinjam (PDF)'}</span>
          </a>
          {!sudahAjukanKembali && canBorrowerReturn && (
            <button
              type="button"
              onClick={() => {
                setTanggalPengembalianInput(
                  loan.tanggal_kembali ? loan.tanggal_kembali.slice(0, 10) : new Date().toISOString().slice(0, 10)
                )
                setAlasanPengembalianInput('')
                setConfirmAction({ type: 'return_borrower', loan })
              }}
              disabled={busy}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#BCE1F9] bg-[#EAF5FD] px-2.5 py-1.5 text-xs font-semibold text-[#1E86C8] transition-colors hover:bg-[#D6ECFB] disabled:opacity-50 cursor-pointer ${w}`}
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5 shrink-0" />}
              <span>Kembalikan</span>
            </button>
          )}
          {!sudahAjukanKembali && !canBorrowerReturn && (
            <span className="whitespace-nowrap text-xs text-[#64748B]">Dipinjam Staff</span>
          )}
          {canReceiveReturn && (
            <>
              <button
                type="button"
                onClick={() => {
                  resetHandoverScanState()
                  setConfirmAction({ type: 'return_pic', loan })
                }}
                disabled={busy}
                title="Scan QR/Barcode untuk mengonfirmasi pengembalian berkas"
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-[#2F9E5B] px-2.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#238148] disabled:opacity-50 cursor-pointer ${w}`}
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <ScanLine className="h-3.5 w-3.5 shrink-0" />}
                <span>Scan &amp; Terima</span>
              </button>
              {sudahAjukanKembali && (
                <button
                  type="button"
                  onClick={() => {
                    setAlasanTolakKembali('')
                    setRejectingReturnLoan(loan)
                  }}
                  disabled={busy}
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#F5C2C2] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#D64545] transition-colors hover:bg-[#FDECEC] disabled:opacity-50 cursor-pointer ${w}`}
                >
                  <XCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>Tolak</span>
                </button>
              )}
            </>
          )}
          {sudahAjukanKembali && !canReceiveReturn && (
            <span className="whitespace-nowrap text-xs font-medium text-[#B45309]">Menunggu scan pengembalian PIC</span>
          )}
        </div>
      )
    }

    if (loan.status === 'Dikembalikan') {
      return (
        <div className={`flex items-center justify-end gap-1.5 ${fullWidth ? 'w-full flex-wrap' : ''}`}>
          <a
            href={`/api/peminjaman/${loan.id}/ba-pdf`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#E3E6F0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#4B5163] hover:bg-[#F7F8FC]"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>BA Pinjam</span>
          </a>
          <a
            href={`/api/peminjaman/${loan.id}/ba-pdf?jenis=pengembalian`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#A7F3D0] bg-[#E6F4EA] px-2.5 py-1.5 text-xs font-semibold text-[#137333] hover:bg-[#D1FAE5]"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>BA Kembali</span>
          </a>
        </div>
      )
    }

    if (loan.status === 'Ditolak') {
      return <span className="text-xs text-[#9AA0B2]">Ditolak</span>
    }

    return <span className="text-xs text-[#9AA0B2]">Menunggu persetujuan Atasan</span>
  }

  return (
    <AppLayout>
      <div className="w-full space-y-6 pb-16">
        {/* Toast Notifikasi */}
        {toast && (
          <div
            className={`fixed left-4 right-4 top-20 z-50 flex items-center gap-3 rounded-xl border p-4 shadow-lg sm:left-auto sm:right-6 sm:max-w-md animate-in fade-in slide-in-from-top-2 duration-200 ${
              toast.type === 'success'
                ? 'border-[#2F9E5B]/30 bg-[#E7F6EC] text-[#1E6B3E]'
                : 'border-[#D64545]/30 bg-[#FDECEC] text-[#A82828]'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-[#2F9E5B]" />
            ) : (
              <AlertCircle className="h-5 w-5 shrink-0 text-[#D64545]" />
            )}
            <p className="flex-1 text-sm font-medium">{toast.text}</p>
            <button type="button" onClick={() => setToast(null)} className="rounded-md p-1 hover:bg-black/10">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Bagian Atas Sticky hanya di layar md+ agar tidak menutupi daftar di HP */}
        <div className="space-y-4 bg-[#F7F8FC]/95 pt-1 pb-2 md:sticky md:top-0 md:z-10 md:-mx-2 md:px-2 md:pb-3 md:backdrop-blur-xs">
          {/* Header */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-tight text-[#1F2333] sm:text-[28px]">
                {isStaffView ? 'Peminjaman Arsip' : 'Peminjaman Dokumen Arsip'}
              </h1>
              <p className="mt-1 text-sm text-[#4B5163]">
                {isStaffView
                  ? 'Ajukan peminjaman berkas fisik arsip Aktif maupun Inaktif, pantau status persetujuan, unduh Berita Acara (PDF), dan ajukan pengembalian.'
                  : 'Mengajukan peminjaman arsip Aktif maupun Inaktif, memproses persetujuan Atasan, mencatat penyerahan berkas fisik beserta Berita Acara (PDF), dan memantau status pengembalian arsip.'}
              </p>
            </div>
            <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={exportExcel}
                disabled={loading || filteredLoans.length === 0}
                className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-[#BBF7D0] bg-white px-4 py-2.5 text-sm font-semibold text-[#15803D] shadow-xs transition-all hover:bg-[#F0FDF4] disabled:opacity-50 sm:w-auto sm:py-2 cursor-pointer"
                title="Unduh tabel sesuai filter sebagai Excel (.xlsx)"
              >
                <FileSpreadsheet className="h-4 w-4 shrink-0" />
                <span>Download Excel</span>
              </button>
              {(currentUserRole === 'staff' || currentUserRole === 'superadmin') && (
                <button
                  type="button"
                  onClick={() => setIsAjukanModalOpen(true)}
                  className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-[#3BA4E8] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-[#2A92D6] active:scale-[0.98] sm:w-auto sm:py-2 cursor-pointer"
                >
                  <Plus className="h-4 w-4 shrink-0" />
                  <span>Ajukan Peminjaman</span>
                </button>
              )}
            </div>
          </div>

          {/* Kartu ringkasan (klik untuk filter & langsung arahkan ke daftar) */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
            {[
              {
                filterKey: 'semua',
                label: isStaffView ? 'Total Pengajuan Saya' : 'Total Peminjaman',
                value: counts.semua,
                color: 'text-[#1F2333]',
                bar: 'bg-[#3BA4E8]',
                sub: counts.ditolak > 0 ? `${counts.ditolak} ditolak` : undefined,
              },
              {
                filterKey: 'diajukan',
                label: pathname.includes('peminjaman-saya') || currentUserRole === 'staff' ? 'Menunggu Persetujuan' : 'Menunggu Verifikasi',
                value: counts.diajukan,
                color: 'text-[#B06000]',
                bar: 'bg-[#FBBC04]',
              },
              {
                filterKey: 'disetujui',
                label: 'Disetujui (Siap Scan)',
                value: counts.disetujui,
                color: 'text-[#15803D]',
                bar: 'bg-[#22C55E]',
              },
              {
                filterKey: 'dipinjam',
                label: pathname.includes('peminjaman-saya') || currentUserRole === 'staff' ? 'Sedang Saya Pinjam' : 'Sedang Dipinjam',
                value: counts.dipinjam,
                color: 'text-[#1E86C8]',
                bar: 'bg-[#7CC4F2]',
              },
              {
                filterKey: 'dikembalikan',
                label: 'Sudah Dikembalikan',
                value: counts.dikembalikan,
                color: 'text-[#137333]',
                bar: 'bg-[#34A853]',
              },
            ].map((s, idx) => {
              const isActive = filterStatus === s.filterKey
              return (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => {
                    setFilterStatus(s.filterKey)
                    tableSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }}
                  title={`Klik untuk menampilkan ${s.label}`}
                  className={`relative overflow-hidden rounded-2xl border p-4 text-left shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md cursor-pointer motion-reduce:transition-none motion-reduce:hover:transform-none sm:p-5 ${
                    idx === 4 ? 'col-span-2 sm:col-span-1' : ''
                  } ${
                    isActive
                      ? 'border-[#3BA4E8] bg-[#F8FCFF] ring-2 ring-[#3BA4E8]/30'
                      : 'border-[#ECEEF5] bg-white hover:border-[#BAE6FD]'
                  }`}
                >
                  <span className={`absolute bottom-0 left-0 top-0 w-1 ${s.bar}`} />
                  <p className="truncate text-xs font-medium text-[#64748B] sm:text-sm">{s.label}</p>
                  <div className="mt-1.5 flex items-baseline gap-2 sm:mt-2">
                    <p className={`text-2xl font-bold tracking-tight sm:text-[28px] ${s.color}`}>
                      {loading ? '–' : s.value}
                    </p>
                    {s.sub && !loading && (
                      <span className="text-[11px] font-medium text-[#D64545]">({s.sub})</span>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        {/* Daftar */}
        <div ref={tableSectionRef} className={cardClass}>
          {/* Toolbar pencarian */}
          <div className="flex flex-col gap-3 border-b border-[#ECEEF5] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA0B2]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari kode arsip, judul, peminjam, keperluan..."
                className={`${inputClass} pl-10 pr-9`}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9AA0B2] hover:text-[#1F2333]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            {(filterStatus !== 'semua' || filterArsipStatus !== 'semua' || filterArsipBentuk !== 'semua' || filterTahun !== 'semua' || filterPeminjam !== 'semua' || filterTanggalDari || filterTanggalSampai || sortBy !== 'terbaru') && (
              <button
                type="button"
                onClick={() => {
                  setFilterStatus('semua')
                  setFilterArsipStatus('semua')
                  setFilterArsipBentuk('semua')
                  setFilterTahun('semua')
                  setFilterPeminjam('semua')
                  setFilterTanggalDari('')
                  setFilterTanggalSampai('')
                  setSortBy('terbaru')
                  setOpenHeaderFilter(null)
                }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-2 text-xs font-semibold text-[#0284C7] hover:bg-[#E0F2FE] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                Reset Filter Tabel ({filteredLoans.length}/{loans.length})
              </button>
            )}
          </div>

          {/* Konten */}
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-20 text-[#6B7185]">
              <Loader2 className="h-8 w-8 animate-spin text-[#3BA4E8]" />
              <p className="text-sm font-medium">Memuat data peminjaman...</p>
            </div>
          ) : errorMsg ? (
            <div className="m-4 flex items-start gap-3 rounded-xl border border-[#FDECEC] bg-[#FFF5F5] px-4 py-3 text-sm text-[#D64545] sm:m-5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          ) : filteredLoans.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-4 py-20 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#EAF5FD] text-[#3BA4E8]">
                <BookOpenCheck className="h-6 w-6" />
              </span>
              <p className="mt-1 text-sm font-semibold text-[#1F2333]">Tidak ada catatan peminjaman</p>
              <p className="max-w-sm text-xs text-[#8A90A2]">
                {filterStatus !== 'semua' || searchQuery
                  ? 'Tidak ada peminjaman yang cocok dengan filter atau pencarian Anda.'
                  : 'Belum ada pengajuan peminjaman arsip inaktif yang tercatat.'}
              </p>
            </div>
          ) : (
            <>
              {/* Tabel (desktop) */}
              <div className="hidden max-h-[62vh] overflow-auto lg:block">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 z-10 bg-[#F8FAFC] shadow-[0_1px_0_#ECEEF5]">
                    <tr className="border-b border-[#ECEEF5] text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                      <th className="w-12 px-3 py-3 text-center whitespace-nowrap">No</th>
                      <th className="px-3 py-3 text-center whitespace-nowrap">
                        <button
                          type="button"
                          data-header-filter-btn="true"
                          onClick={(e) => toggleHeaderFilter('tahun', e)}
                          className="inline-flex items-center gap-1.5 hover:text-[#1E86C8] cursor-pointer"
                          title="Filter & urutkan tahun arsip"
                        >
                          <span>TAHUN</span>
                          <Filter
                            className={`h-3.5 w-3.5 ${
                              filterTahun !== 'semua' || sortBy === 'tahun_desc' || sortBy === 'tahun_asc'
                                ? 'text-[#1E86C8] fill-[#1E86C8]/20'
                                : 'text-[#94A3B8]'
                            }`}
                          />
                        </button>
                      </th>
                      <th className="px-3 py-3 text-center whitespace-nowrap">Kode Perusahaan</th>
                      <th className="px-4 py-3 whitespace-nowrap">No. Payment &amp; Doc Voucher</th>
                      <th className="px-4 py-3 whitespace-nowrap">Dokumen Arsip</th>
                      <th className="px-4 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          data-header-filter-btn="true"
                          onClick={(e) => toggleHeaderFilter('jenis_arsip', e)}
                          className="inline-flex items-center gap-1.5 hover:text-[#1E86C8] cursor-pointer"
                          title="Filter status arsip (Aktif/Inaktif) & jenis berkas (Hardcopy/Digital)"
                        >
                          <span>JENIS &amp; STATUS ARSIP</span>
                          <Filter
                            className={`h-3.5 w-3.5 ${
                              filterArsipStatus !== 'semua' || filterArsipBentuk !== 'semua'
                                ? 'text-[#1E86C8] fill-[#1E86C8]/20'
                                : 'text-[#94A3B8]'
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
                          <Filter className={`h-3.5 w-3.5 ${filterPeminjam !== 'semua' ? 'text-[#1E86C8] fill-[#1E86C8]/20' : 'text-[#94A3B8]'}`} />
                        </button>
                      </th>
                      <th className="px-4 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          data-header-filter-btn="true"
                          onClick={(e) => toggleHeaderFilter('tanggal', e)}
                          className="inline-flex items-center gap-1.5 hover:text-[#1E86C8] cursor-pointer"
                          title="Filter & urutkan tanggal pinjam"
                        >
                          <span>TANGGAL PINJAM</span>
                          <Filter className={`h-3.5 w-3.5 ${filterTanggalDari || filterTanggalSampai || sortBy === 'terlama' ? 'text-[#1E86C8] fill-[#1E86C8]/20' : 'text-[#94A3B8]'}`} />
                        </button>
                      </th>
                      <th className="px-4 py-3 whitespace-nowrap">Tanggal Kembali</th>
                      <th className="px-4 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          data-header-filter-btn="true"
                          onClick={(e) => toggleHeaderFilter('status', e)}
                          className="inline-flex items-center gap-1.5 hover:text-[#1E86C8] cursor-pointer"
                          title="Filter status tahapan proses peminjaman"
                        >
                          <span>STATUS PEMINJAMAN</span>
                          <Filter className={`h-3.5 w-3.5 ${filterStatus !== 'semua' ? 'text-[#1E86C8] fill-[#1E86C8]/20' : 'text-[#94A3B8]'}`} />
                        </button>
                      </th>
                      <th className="px-4 py-3 whitespace-nowrap">Alasan Meminjam</th>
                      <th className="px-4 py-3 whitespace-nowrap">Alasan Disetujui</th>
                      <th className="px-4 py-3 whitespace-nowrap">Alasan Pengembalian</th>
                      <th className="px-4 py-3 whitespace-nowrap">Alasan Ditolak</th>
                      <th className="px-4 py-3 text-right whitespace-nowrap">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF5]">
                    {filteredLoans.map((loan, idx) => {
                      const doc = loan.dokumen
                      return (
                        <tr key={loan.id} className="align-top transition-colors hover:bg-[#F7FBFE]">
                          <td className="px-3 py-3.5 text-center font-mono text-xs font-semibold text-[#64748B]">
                            {idx + 1}
                          </td>
                          {(() => {
                            const p = parseKodeArsip(doc?.kode_arsip)
                            return (
                              <>
                                <td className="px-3 py-3.5 text-center font-mono text-xs font-semibold text-[#4B5163] whitespace-nowrap">
                                  {p.tahun}
                                </td>
                                <td className="px-3 py-3.5 text-center font-mono text-xs font-bold text-[#1E3A5F] whitespace-nowrap">
                                  {p.kodePerusahaan}
                                </td>
                                <td className="px-4 py-3.5 whitespace-nowrap">
                                  <p className="font-mono text-xs font-bold text-[#1E3A5F]">{p.noPayment}</p>
                                  <p className="font-mono text-[11px] text-[#4B5163]">
                                    {p.isStructured ? `Voucher: ${p.docVoucher}` : '-'}
                                  </p>
                                </td>
                              </>
                            )
                          })()}
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            {doc ? (
                              <button
                                type="button"
                                onClick={() => openDocPreview(doc)}
                                title="Klik untuk melihat detail & isi dokumen"
                                className="group inline-flex items-center gap-1 font-semibold text-[#1F2333] hover:text-[#1E86C8] hover:underline underline-offset-2 cursor-pointer text-left"
                              >
                                <span>{doc.judul}</span>
                              </button>
                            ) : (
                              <span className="text-xs italic text-[#D64545]">Dokumen telah dihapus</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            {renderJenisStatusArsipBadges(doc)}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap text-xs text-[#4B5163]">
                            {doc ? (
                              <p className="inline-flex items-center gap-1.5">
                                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#3BA4E8]" />
                                <span>{doc.lokasi_saat_ini || 'Gudang Inaktif'}</span>
                              </p>
                            ) : (
                              <span className="text-[#9AA0B2]">-</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <div className="flex items-center gap-2.5">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EAF5FD] text-xs font-semibold text-[#1E86C8]">
                                {initials(loan.peminjam?.nama_lengkap || loan.peminjam?.email || 'P')}
                              </span>
                              <div className="min-w-0">
                                <p className="font-medium text-[#1F2333]">
                                  {loan.peminjam?.nama_lengkap || loan.peminjam?.email || 'Pengguna'}
                                </p>
                                {(loan.peminjam?.jabatan || loan.peminjam?.nomor_pegawai) && (
                                  <p className="text-xs text-[#6B7185]">
                                    {loan.peminjam?.jabatan}
                                    {loan.peminjam?.jabatan && loan.peminjam?.nomor_pegawai ? ' • ' : ''}
                                    {loan.peminjam?.nomor_pegawai ? `NIP ${loan.peminjam.nomor_pegawai}` : ''}
                                  </p>
                                )}
                                <p className="text-xs text-[#9AA0B2]">{loan.peminjam?.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-xs">
                            <p className="flex items-center gap-1.5 text-[#4B5163]">
                              <Calendar className="h-3.5 w-3.5 text-[#3BA4E8]" />
                              <span className="font-medium text-[#1F2333]">{formatDate(loan.tanggal_pinjam) || '-'}</span>
                            </p>
                            {loan.pic_inaktif && (
                              <p className="mt-1.5 flex items-center gap-1.5 text-[#8A90A2]">
                                <User className="h-3.5 w-3.5" />
                                PIC: {loan.pic_inaktif.nama_lengkap || loan.pic_inaktif.email}
                              </p>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-xs">
                            {loan.tanggal_kembali ? (
                              <p className="flex items-center gap-1.5">
                                <RotateCcw className="h-3.5 w-3.5 text-[#137333]" />
                                <span className="font-medium text-[#137333]">
                                  {formatDate(loan.tanggal_kembali)}
                                </span>
                              </p>
                            ) : loan.status === 'Dipinjam' && loan.pengembalian_diajukan_at ? (
                              <p className="flex items-center gap-1.5 text-[#B45309]">
                                <RotateCcw className="h-3.5 w-3.5" />
                                <span className="font-medium">
                                  Diajukan: {formatDate(loan.pengembalian_diajukan_at)}
                                </span>
                              </p>
                            ) : (
                              <p className="flex items-center gap-1.5">
                                <RotateCcw className="h-3.5 w-3.5 text-[#9AA0B2]" />
                                <span className="text-[#9AA0B2]">Belum kembali</span>
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3.5">{renderStatusBadge(loan.status, loan.pengembalian_diajukan_at)}</td>
                          <td className="px-4 py-3.5 text-xs text-[#4B5163] max-w-xs">
                            <p className="line-clamp-2 whitespace-normal" title={loan.keperluan || '-'}>
                              {loan.keperluan || '-'}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 text-xs text-[#4B5163] max-w-[220px]">
                            {loan.alasan_persetujuan ? (
                              <span className="line-clamp-2 whitespace-normal" title={loan.alasan_persetujuan}>
                                {loan.alasan_persetujuan}
                              </span>
                            ) : (
                              <span className="text-[#9AA0B2]">-</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-[#4B5163] max-w-[220px]">
                            {loan.alasan_pengembalian ? (
                              <span className="line-clamp-2 whitespace-normal" title={loan.alasan_pengembalian}>
                                {loan.alasan_pengembalian}
                              </span>
                            ) : (
                              <span className="text-[#9AA0B2]">-</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap text-xs">
                            {loan.status === 'Ditolak' ? (
                              <span className="font-medium text-[#D64545]">
                                {loan.alasan_penolakan || '-'}
                              </span>
                            ) : (
                              <span className="text-[#9AA0B2]">-</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <div className="flex justify-end">{renderActions(loan)}</div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {/* Popover Filter Header Tabel (fixed agar tidak terpotong overflow tabel) */}
              {openHeaderFilter && filterPopoverPos && (
                <div
                  ref={popoverRef}
                  style={{ top: filterPopoverPos.top, left: filterPopoverPos.left }}
                  className="fixed z-50 w-64 rounded-xl border border-[#E3E6F0] bg-white p-3 text-xs text-[#1F2333] shadow-xl"
                >
                  {openHeaderFilter === 'tahun' && (
                    <div className="space-y-2.5">
                      <div>
                        <p className="mb-1 font-semibold text-[#64748B]">Urutkan Tahun</p>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSortBy('tahun_desc')
                              setOpenHeaderFilter(null)
                            }}
                            className={`rounded-md border px-2 py-1.5 text-center cursor-pointer ${sortBy === 'tahun_desc' ? 'border-[#3BA4E8] bg-[#EAF5FD] font-semibold text-[#1E86C8]' : 'border-[#E3E6F0]'}`}
                          >
                            Terbaru
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSortBy('tahun_asc')
                              setOpenHeaderFilter(null)
                            }}
                            className={`rounded-md border px-2 py-1.5 text-center cursor-pointer ${sortBy === 'tahun_asc' ? 'border-[#3BA4E8] bg-[#EAF5FD] font-semibold text-[#1E86C8]' : 'border-[#E3E6F0]'}`}
                          >
                            Terlama
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1 border-t border-[#ECEEF5] pt-2">
                        <p className="font-semibold text-[#64748B]">Filter Tahun</p>
                        <div className="max-h-40 space-y-1 overflow-y-auto">
                          <button
                            type="button"
                            onClick={() => {
                              setFilterTahun('semua')
                              setOpenHeaderFilter(null)
                            }}
                            className={`w-full rounded-md px-2 py-1.5 text-left hover:bg-[#EEF7FD] ${filterTahun === 'semua' ? 'bg-[#EAF5FD] font-semibold text-[#1E86C8]' : ''}`}
                          >
                            Semua Tahun
                          </button>
                          {Array.from(
                            new Set(
                              loans
                                .map((l) => parseKodeArsip(l.dokumen?.kode_arsip).tahun)
                                .filter((t) => t && t !== '-')
                            )
                          )
                            .sort((a, b) => Number(b) - Number(a))
                            .map((thn) => (
                              <button
                                key={thn}
                                type="button"
                                onClick={() => {
                                  setFilterTahun(thn)
                                  setOpenHeaderFilter(null)
                                }}
                                className={`w-full rounded-md px-2 py-1.5 text-left font-mono hover:bg-[#EEF7FD] ${filterTahun === thn ? 'bg-[#EAF5FD] font-semibold text-[#1E86C8]' : ''}`}
                              >
                                {thn}
                              </button>
                            ))}
                        </div>
                      </div>
                    </div>
                  )}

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
                          className={`w-full rounded-md px-2 py-1.5 text-left hover:bg-[#EEF7FD] ${filterPeminjam === 'semua' ? 'bg-[#EAF5FD] font-semibold text-[#1E86C8]' : ''}`}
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
                            className={`w-full truncate rounded-md px-2 py-1.5 text-left hover:bg-[#EEF7FD] ${filterPeminjam === opt.id ? 'bg-[#EAF5FD] font-semibold text-[#1E86C8]' : ''}`}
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
                            className={`rounded-md border px-2 py-1.5 text-center cursor-pointer ${sortBy === 'terbaru' ? 'border-[#3BA4E8] bg-[#EAF5FD] font-semibold text-[#1E86C8]' : 'border-[#E3E6F0]'}`}
                          >
                            Terbaru
                          </button>
                          <button
                            type="button"
                            onClick={() => setSortBy('terlama')}
                            className={`rounded-md border px-2 py-1.5 text-center cursor-pointer ${sortBy === 'terlama' ? 'border-[#3BA4E8] bg-[#EAF5FD] font-semibold text-[#1E86C8]' : 'border-[#E3E6F0]'}`}
                          >
                            Terlama
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1.5 border-t border-[#ECEEF5] pt-2">
                        <p className="font-semibold text-[#64748B]">Rentang Tanggal Pinjam</p>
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

                  {openHeaderFilter === 'jenis_arsip' && (
                    <div className="space-y-3">
                      <div>
                        <p className="mb-1.5 px-1 font-semibold text-[#64748B]">Status Retensi Arsip</p>
                        <div className="space-y-0.5">
                          {(
                            [
                              { id: 'semua', label: 'Semua Status Arsip' },
                              { id: 'aktif', label: 'Aktif' },
                              { id: 'inaktif', label: 'Inaktif' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setFilterArsipStatus(opt.id)}
                              className={`w-full rounded-md px-2 py-1.5 text-left hover:bg-[#EEF7FD] cursor-pointer ${
                                filterArsipStatus === opt.id ? 'bg-[#EAF5FD] font-semibold text-[#1E86C8]' : ''
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="border-t border-[#ECEEF5] pt-2">
                        <p className="mb-1.5 px-1 font-semibold text-[#64748B]">Jenis Wujud Arsip</p>
                        <div className="space-y-0.5">
                          {(
                            [
                              { id: 'semua', label: 'Semua Jenis' },
                              { id: 'hardcopy', label: 'Hardcopy' },
                              { id: 'digital', label: 'Dokumen Digital' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setFilterArsipBentuk(opt.id)}
                              className={`w-full rounded-md px-2 py-1.5 text-left hover:bg-[#EEF7FD] cursor-pointer ${
                                filterArsipBentuk === opt.id ? 'bg-[#EAF5FD] font-semibold text-[#1E86C8]' : ''
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex justify-between border-t border-[#ECEEF5] pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setFilterArsipStatus('semua')
                            setFilterArsipBentuk('semua')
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
                      <p className="mb-1.5 px-1 font-semibold text-[#64748B]">Filter Status Peminjaman</p>
                      <div className="space-y-0.5">
                        {[
                          { id: 'semua', label: 'Semua Status Peminjaman' },
                          { id: 'diajukan', label: 'Diajukan' },
                          { id: 'disetujui', label: 'Disetujui' },
                          { id: 'dipinjam', label: 'Sedang Dipinjam' },
                          { id: 'menunggu_penerimaan_pic', label: 'Menunggu Penerimaan PIC' },
                          { id: 'dikembalikan', label: 'Dikembalikan' },
                          { id: 'ditolak', label: 'Ditolak' },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setFilterStatus(opt.id)
                              setOpenHeaderFilter(null)
                            }}
                            className={`w-full rounded-md px-2 py-1.5 text-left hover:bg-[#EEF7FD] cursor-pointer ${filterStatus === opt.id ? 'bg-[#EAF5FD] font-semibold text-[#1E86C8]' : ''}`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Kartu (mobile & tablet) */}
              <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5 lg:hidden">
                {filteredLoans.map((loan) => {
                  const doc = loan.dokumen
                  return (
                    <div key={loan.id} className="flex flex-col rounded-xl border border-[#ECEEF5] bg-white p-4 transition-shadow hover:shadow-sm">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          {doc ? (
                            <>
                              <KodeArsip kode={doc.kode_arsip} className="block font-mono text-[11px] text-[#1E86C8]" />
                              <button
                                type="button"
                                onClick={() => openDocPreview(doc)}
                                title="Klik untuk melihat detail & isi dokumen"
                                className="mt-0.5 line-clamp-2 text-left text-sm font-semibold leading-snug text-[#1F2333] hover:text-[#1E86C8] hover:underline underline-offset-2 cursor-pointer"
                              >
                                {doc.judul}
                              </button>
                              <div className="mt-1.5">{renderJenisStatusArsipBadges(doc)}</div>
                            </>
                          ) : (
                            <span className="text-xs italic text-[#D64545]">Dokumen telah dihapus</span>
                          )}
                        </div>
                        {renderStatusBadge(loan.status, loan.pengembalian_diajukan_at)}
                      </div>

                      <div className="mt-3 flex items-center gap-2.5 rounded-lg bg-[#F8FAFC] p-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EAF5FD] text-xs font-semibold text-[#1E86C8]">
                          {initials(loan.peminjam?.nama_lengkap || loan.peminjam?.email || 'P')}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[#1F2333]">
                            {loan.peminjam?.nama_lengkap || loan.peminjam?.email || 'Pengguna'}
                          </p>
                          <p className="truncate text-xs text-[#8A90A2]">
                            {loan.peminjam?.jabatan || loan.peminjam?.email}
                          </p>
                        </div>
                      </div>

                      <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-[#4B5163]">
                        <FileText className="mr-1 inline h-3.5 w-3.5 text-[#9AA0B2]" />
                        {loan.keperluan}
                      </p>

                      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <p className="text-[#9AA0B2]">Tgl Pinjam</p>
                          <p className="font-medium text-[#1F2333]">{formatDate(loan.tanggal_pinjam) || '-'}</p>
                        </div>
                        <div>
                          <p className="text-[#9AA0B2]">Tgl Kembali</p>
                          {loan.tanggal_kembali ? (
                            <p className="font-medium text-[#137333]">{formatDate(loan.tanggal_kembali)}</p>
                          ) : loan.status === 'Dipinjam' && loan.pengembalian_diajukan_at ? (
                            <p className="font-medium text-[#B45309]">
                              Diajukan: {formatDate(loan.pengembalian_diajukan_at)}
                            </p>
                          ) : (
                            <p className="text-[#9AA0B2]">Belum kembali</p>
                          )}
                        </div>
                        {doc && (
                          <div className="col-span-2 flex items-center gap-1 text-[#8A90A2]">
                            <MapPin className="h-3 w-3 text-[#3BA4E8]" />
                            {doc.lokasi_saat_ini || 'Gudang Inaktif'}
                          </div>
                        )}
                      </div>

                      <div className="mt-4 flex items-center border-t border-[#ECEEF5] pt-3">
                        {renderActions(loan, true)}
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      </div>

      {/* ================= MODAL AJUKAN PEMINJAMAN ================= */}
      {isAjukanModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => !submittingAjukan && setIsAjukanModalOpen(false)}
        >
          <div
            ref={ajukanModalRef}
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl animate-in fade-in slide-in-from-bottom-4 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#ECEEF5] p-5">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAF5FD] text-[#3BA4E8]">
                  <BookOpenCheck className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-semibold text-[#1F2333]">Ajukan Peminjaman</h3>
                  <p className="mt-0.5 text-xs text-[#6B7185]">
                    Status arsip dokumen (Aktif/Inaktif) tetap terjaga selama masa peminjaman.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !submittingAjukan && setIsAjukanModalOpen(false)}
                className="rounded-lg p-1.5 text-[#6B7185] hover:bg-[#F4F5FA] hover:text-[#1F2333]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleAjukanSubmit} className="space-y-4 p-5">
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="block text-sm font-medium text-[#1F2333]">
                    Cari &amp; Pilih Dokumen Arsip (Aktif / Inaktif) <span className="text-[#D64545]">*</span>
                  </label>
                  {selectedPickerDocs.length > 0 && (
                    <span className="rounded-full bg-[#EAF5FD] px-2.5 py-0.5 text-[11px] font-semibold text-[#0284C7]">
                      {selectedPickerDocs.length} dokumen dipilih
                    </span>
                  )}
                </div>

                {/* Kotak Pencarian (tampil pertama kali tanpa menampilkan seluruh daftar dokumen) */}
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA0B2]" />
                  <input
                    type="text"
                    value={docPickerSearch}
                    onChange={(e) => setDocPickerSearch(e.target.value)}
                    placeholder="Cari kode arsip, judul dokumen, atau lokasi untuk menampilkan dokumen..."
                    className="w-full rounded-xl border border-[#CBD7E3] bg-white py-2.5 pl-9 pr-9 text-xs text-[#1F2333] placeholder:text-[#A5ABBC] focus:border-[#3BA4E8] focus:outline-none focus:ring-2 focus:ring-[#3BA4E8]/15"
                  />
                  {docPickerSearch && (
                    <button
                      type="button"
                      onClick={() => setDocPickerSearch('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9AA0B2] hover:text-[#1F2333]"
                      title="Bersihkan pencarian"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Hasil pencarian hanya muncul setelah user mengetik kata kunci */}
                <AnimatePresence initial={false} mode="wait">
                {docPickerSearch.trim().length > 0 ? (
                  <motion.div
                    key="picker-results"
                    initial={{ opacity: 0, height: 0, y: 10 }}
                    animate={{ opacity: 1, height: 'auto', y: 0 }}
                    exit={{ opacity: 0, height: 0, y: -8 }}
                    transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                    className="mt-2.5 overflow-hidden rounded-xl border border-[#E3E6F0] bg-[#FAFBFD] p-3 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1 rounded-lg bg-white p-1 border border-[#E3E6F0]">
                        {(
                          [
                            { id: 'semua', label: `Semua (${searchMatchCounts.semua})` },
                            { id: 'aktif', label: `Aktif (${searchMatchCounts.aktif})` },
                            { id: 'inaktif', label: `Inaktif (${searchMatchCounts.inaktif})` },
                          ] as const
                        ).map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setDocPickerStatus(t.id)}
                            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                              docPickerStatus === t.id
                                ? 'bg-[#3BA4E8] text-white'
                                : 'text-[#4B5163] hover:bg-[#F4F5FA]'
                            }`}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <select
                          value={docPickerBentuk}
                          onChange={(e) => setDocPickerBentuk(e.target.value as 'semua' | 'hardcopy' | 'digital')}
                          className="rounded-lg border border-[#E3E6F0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1F2333] focus:border-[#3BA4E8] focus:outline-none cursor-pointer"
                          title="Filter bentuk arsip"
                        >
                          <option value="semua">Semua Bentuk</option>
                          <option value="hardcopy">Hardcopy</option>
                          <option value="digital">Dokumen Digital</option>
                        </select>
                        <select
                          value={docPickerSort}
                          onChange={(e) => setDocPickerSort(e.target.value as 'terbaru' | 'terlama' | 'judul_asc')}
                          className="rounded-lg border border-[#E3E6F0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1F2333] focus:border-[#3BA4E8] focus:outline-none cursor-pointer"
                          title="Urutkan dokumen"
                        >
                          <option value="terbaru">Terbaru</option>
                          <option value="terlama">Terlama</option>
                          <option value="judul_asc">Judul A–Z</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex items-center justify-between px-1 text-[11px] text-[#6B7185]">
                      <span>
                        Total dokumen ditemukan: <strong className="text-[#1F2333]">{filteredPickerDocs.length}</strong>
                      </span>
                    </div>

                    <div className="max-h-52 overflow-y-auto divide-y divide-[#ECEEF5] rounded-lg border border-[#E3E6F0] bg-white">
                      {filteredPickerDocs.length === 0 ? (
                        <p className="p-4 text-center text-xs text-[#6B7185]">
                          Tidak ada dokumen yang cocok dengan pencarian &ldquo;{docPickerSearch.trim()}&rdquo;.
                        </p>
                      ) : (
                        filteredPickerDocs.map((doc) => {
                          const activeLoanStatus = activeDocLoans[doc.id]
                          const isLocked = Boolean(activeLoanStatus)
                          const isSelected = selectedDocIds.includes(doc.id)
                          return (
                            <div
                              key={doc.id}
                              role="button"
                              tabIndex={isLocked ? -1 : 0}
                              aria-disabled={isLocked || undefined}
                              onClick={() => {
                                if (!isLocked) toggleSelectedDoc(doc.id)
                              }}
                              onKeyDown={(e) => {
                                if (!isLocked && (e.key === 'Enter' || e.key === ' ')) {
                                  e.preventDefault()
                                  toggleSelectedDoc(doc.id)
                                }
                              }}
                              className={`w-full p-3 text-left transition-colors ${
                                isLocked
                                  ? 'bg-[#F8FAFC] opacity-70 cursor-not-allowed'
                                  : isSelected
                                    ? 'bg-[#EFF6FF] cursor-pointer'
                                    : 'hover:bg-[#F0F9FF] cursor-pointer'
                              }`}
                            >
                              <div className="flex items-start gap-2.5">
                                <span
                                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold ${
                                    isLocked
                                      ? 'border-[#CBD5E1] bg-[#F1F5F9] text-[#94A3B8]'
                                      : isSelected
                                        ? 'border-[#0284C7] bg-[#0284C7] text-white'
                                        : 'border-[#CBD5E1] bg-white'
                                  }`}
                                >
                                  {isSelected ? '✓' : ''}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span
                                        className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                          doc.status === 'aktif'
                                            ? 'border-[#A7F3D0] bg-[#E6F4EA] text-[#137333]'
                                            : 'border-[#FDE68A] bg-[#FEF3C7] text-[#B45309]'
                                        }`}
                                      >
                                        {doc.status}
                                      </span>
                                      <span
                                        className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                                          inferensiJenisDokumen(doc) === 'hardcopy'
                                            ? 'border-[#A7F3D0] bg-white text-[#137333]'
                                            : 'border-[#BAE6FD] bg-[#F0F9FF] text-[#0284C7]'
                                        }`}
                                      >
                                        {inferensiJenisDokumen(doc) === 'hardcopy' ? 'Ada Hardcopy' : 'Dokumen Digital'}
                                      </span>
                                      {activeLoanStatus && (
                                        <span
                                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                                            activeLoanStatus === 'Dipinjam'
                                              ? 'border-[#FECACA] bg-[#FEF2F2] text-[#DC2626]'
                                              : 'border-[#FDE68A] bg-[#FEF3C7] text-[#B45309]'
                                          }`}
                                        >
                                          {activeLoanStatus === 'Dipinjam' ? 'Sedang Dipinjam' : 'Sedang Proses Pinjam'}
                                        </span>
                                      )}
                                      <span className="font-mono text-[11px] font-semibold text-[#1E86C8]">
                                        {doc.kode_arsip}
                                      </span>
                                    </div>
                                    <span className="text-[11px] text-[#8A90A2]">
                                      {doc.created_at ? formatDate(doc.created_at) : ''}
                                    </span>
                                  </div>
                                  <p
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      openDocPreview(doc)
                                    }}
                                    title="Klik untuk melihat isi dokumen"
                                    className="mt-1 inline-block text-xs font-semibold text-[#1F2333] line-clamp-1 hover:text-[#0284C7] hover:underline underline-offset-2 cursor-pointer"
                                  >
                                    {doc.judul}
                                  </p>
                                  <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#64748B]">
                                    <MapPin className="h-3 w-3 shrink-0 text-[#3BA4E8]" />
                                    <span className="truncate">{doc.lokasi_saat_ini || 'Ruang Arsip'}</span>
                                  </p>
                                </div>
                              </div>
                            </div>
                          )
                        })
                      )}
                    </div>
                  </motion.div>
                ) : (
                  <motion.p
                    key="picker-hint"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                    className="mt-1.5 text-[11px] text-[#6B7185]"
                  >
                    Ketik kata kunci pada kolom pencarian di atas untuk mencari dan memilih satu atau beberapa dokumen.
                  </motion.p>
                )}
                </AnimatePresence>

                {/* Daftar Dokumen Terpilih (Multi-dokumen -> 1 Berita Acara) */}
                <AnimatePresence initial={false}>
                {selectedPickerDocs.length > 0 && (
                  <motion.div
                    key="selected-docs"
                    initial={{ opacity: 0, height: 0, y: 12 }}
                    animate={{ opacity: 1, height: 'auto', y: 0 }}
                    exit={{ opacity: 0, height: 0, y: -8 }}
                    transition={{ duration: 0.48, ease: [0.16, 1, 0.3, 1] }}
                    className="mt-3 overflow-hidden space-y-2 rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#0369A1]">
                        Dokumen Dipilih ({selectedPickerDocs.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedDocIds([])}
                        className="text-[11px] font-semibold text-[#D64545] hover:underline cursor-pointer"
                      >
                        Hapus Semua
                      </button>
                    </div>
                    <div className="max-h-36 overflow-y-auto space-y-1.5">
                      {selectedPickerDocs.map((doc) => (
                        <div
                          key={doc.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[#BAE6FD] bg-white px-2.5 py-2"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center rounded border px-1 py-0.5 text-[9px] font-bold uppercase ${
                                  doc.status === 'aktif'
                                    ? 'border-[#A7F3D0] bg-[#E6F4EA] text-[#137333]'
                                    : 'border-[#FDE68A] bg-[#FEF3C7] text-[#B45309]'
                                }`}
                              >
                                {doc.status}
                              </span>
                              <span
                                className={`inline-flex items-center rounded border px-1 py-0.5 text-[9px] font-semibold ${
                                  inferensiJenisDokumen(doc) === 'hardcopy'
                                    ? 'border-[#A7F3D0] bg-white text-[#137333]'
                                    : 'border-[#BAE6FD] bg-white text-[#0284C7]'
                                }`}
                              >
                                {inferensiJenisDokumen(doc) === 'hardcopy' ? 'Ada Hardcopy' : 'Digital'}
                              </span>
                              <span className="font-mono text-[11px] font-semibold text-[#0284C7]">
                                {doc.kode_arsip}
                              </span>
                            </div>
                            <p
                              onClick={() => openDocPreview(doc)}
                              title="Klik untuk melihat isi dokumen"
                              className="mt-0.5 inline-block truncate text-xs font-medium text-[#1F2333] hover:text-[#0284C7] hover:underline underline-offset-2 cursor-pointer"
                            >
                              {doc.judul}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => toggleSelectedDoc(doc.id)}
                            className="shrink-0 rounded p-1 text-[#64748B] hover:bg-[#FEE2E2] hover:text-[#DC2626] cursor-pointer"
                            title="Hapus dari daftar pinjam"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                    {selectedPickerDocs.length > 1 && (
                      <p className="text-[11px] font-medium text-[#0369A1]">
                        Seluruh {selectedPickerDocs.length} dokumen ini akan digabung ke dalam 1 Berita Acara (BA Peminjaman).
                      </p>
                    )}
                  </motion.div>
                )}
                </AnimatePresence>
              </div>

              <AnimatePresence initial={false}>
              {selectedPickerDocs.length > 0 && (
                <motion.div
                  key="step-dates"
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  transition={{ duration: 0.55, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                  className="grid grid-cols-1 gap-4 sm:grid-cols-2"
                >
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[#1F2333]">
                      Tanggal Peminjaman <span className="text-[#D64545]">*</span>
                    </label>
                    <DatePicker
                      label="Tanggal Peminjaman"
                      placeholder="Pilih tanggal peminjaman"
                      value={tanggalPinjamInput ? parseLocalDate(tanggalPinjamInput) : null}
                      onChange={(date) => {
                        const nextPinjam = formatLocalIso(date)
                        setTanggalPinjamInput(nextPinjam)
                        if (nextPinjam && tanggalKembaliInput && tanggalKembaliInput < nextPinjam) {
                          setTanggalKembaliInput(nextPinjam)
                        }
                      }}
                      boundary={() => ajukanModalRef.current}
                      locale="id-ID"
                      weekStartsOn={1}
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[#1F2333]">
                      Tanggal Pengembalian Dokumen <span className="text-[#D64545]">*</span>
                    </label>
                    <DatePicker
                      label="Tanggal Pengembalian Dokumen"
                      placeholder="Pilih tanggal pengembalian"
                      value={tanggalKembaliInput ? parseLocalDate(tanggalKembaliInput) : null}
                      minDate={tanggalPinjamInput ? parseLocalDate(tanggalPinjamInput) : undefined}
                      onChange={(date) => setTanggalKembaliInput(formatLocalIso(date))}
                      boundary={() => ajukanModalRef.current}
                      locale="id-ID"
                      weekStartsOn={1}
                    />
                  </div>
                </motion.div>
              )}
              </AnimatePresence>

              <AnimatePresence initial={false}>
              {selectedPickerDocs.length > 0 && Boolean(tanggalPinjamInput) && Boolean(tanggalKembaliInput) && (
              <motion.div
                key="step-keperluan"
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.55, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="block text-sm font-medium text-[#1F2333]">
                    Keperluan Peminjaman <span className="text-[#D64545]">*</span>
                  </label>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ${
                      hitungJumlahKata(keperluan) >= MIN_KATA_KEPERLUAN
                        ? 'bg-[#E6F4EA] text-[#137333]'
                        : 'bg-[#FEF3C7] text-[#B45309]'
                    }`}
                  >
                    {hitungJumlahKata(keperluan)} / {MIN_KATA_KEPERLUAN} kata
                  </span>
                </div>
                <textarea
                  value={keperluan}
                  onChange={(e) => setKeperluan(e.target.value)}
                  required
                  rows={4}
                  placeholder="Jelaskan kebutuhan operasional peminjaman dokumen ini (minimal 5 kata, misal: Untuk keperluan audit internal keuangan Q4)..."
                  className={`${inputClass} resize-none`}
                />
                {(() => {
                  const jumlahKata = hitungJumlahKata(keperluan)
                  const sisaKata = Math.max(0, MIN_KATA_KEPERLUAN - jumlahKata)
                  if (jumlahKata === 0) {
                    return (
                      <p className="mt-1 text-[11px] text-[#D64545]">
                        Keperluan peminjaman wajib diisi minimal {MIN_KATA_KEPERLUAN} kata sebelum mengirim pengajuan.
                      </p>
                    )
                  }
                  if (sisaKata > 0) {
                    return (
                      <p className="mt-1 text-[11px] text-[#B45309]">
                        Masih kurang <strong>{sisaKata} kata</strong> lagi untuk mencapai batas minimal {MIN_KATA_KEPERLUAN} kata.
                      </p>
                    )
                  }
                  return (
                    <p className="mt-1 text-[11px] font-medium text-[#137333]">
                      ✓ Keperluan peminjaman sudah memenuhi batas minimal {MIN_KATA_KEPERLUAN} kata.
                    </p>
                  )
                })()}
              </motion.div>
              )}
              </AnimatePresence>

              <div className="flex flex-col-reverse gap-2 border-t border-[#ECEEF5] pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={submittingAjukan}
                  onClick={() => setIsAjukanModalOpen(false)}
                  className="rounded-lg border border-[#E3E6F0] bg-white px-4 py-2 text-sm font-medium text-[#4B5163] hover:bg-[#F7F8FC]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    submittingAjukan ||
                    selectedDocIds.length === 0 ||
                    !tanggalPinjamInput ||
                    !tanggalKembaliInput ||
                    hitungJumlahKata(keperluan) < MIN_KATA_KEPERLUAN
                  }
                  className="flex items-center justify-center gap-2 rounded-lg bg-[#3BA4E8] px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#2A92D6] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submittingAjukan ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Kirim Pengajuan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL TOLAK PEMINJAMAN ================= */}
      {rejectingLoan && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => !submittingReject && setRejectingLoan(null)}
        >
          <div
            className="w-full max-w-md rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl animate-in fade-in slide-in-from-bottom-4 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3 border-b border-[#ECEEF5] p-5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FDECEC] text-[#D64545]">
                <XCircle className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-[#1F2333]">Tolak Pengajuan Peminjaman</h3>
                <p className="mt-0.5 break-all text-xs text-[#6B7185]">
                  Dokumen: <span className="font-mono font-medium text-[#1F2333]">{rejectingLoan.dokumen?.kode_arsip}</span>
                </p>
              </div>
            </div>

            <form onSubmit={handleRejectSubmit} className="space-y-4 p-5">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-[#1F2333]">
                  Alasan Penolakan <span className="text-[#D64545]">*</span>
                </label>
                <textarea
                  value={alasanTolak}
                  onChange={(e) => setAlasanTolak(e.target.value)}
                  required
                  rows={3}
                  placeholder="Tuliskan alasan penolakan pengajuan ini..."
                  className={`${inputClass} resize-none focus:border-[#D64545] focus:ring-[#D64545]/15`}
                />
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-[#ECEEF5] pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={submittingReject}
                  onClick={() => setRejectingLoan(null)}
                  className="rounded-lg border border-[#E3E6F0] bg-white px-4 py-2 text-sm font-medium text-[#4B5163] hover:bg-[#F7F8FC]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submittingReject}
                  className="flex items-center justify-center gap-2 rounded-lg bg-[#D64545] px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#C03A3A] disabled:opacity-50"
                >
                  {submittingReject ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                  Tolak Pengajuan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* MODAL KONFIRMASI AKSI PEMINJAMAN / PENGEMBALIAN */}
      {confirmAction && (() => {
        const { type, loan } = confirmAction
        const isBusy = processingId === loan.id
        const isHardcopy = loan.dokumen ? inferensiJenisDokumen(loan.dokumen) === 'hardcopy' : false
        const bentukLabel = isHardcopy ? 'Berkas Fisik (Hardcopy)' : 'Dokumen Digital'
        const config = {
          approve_atasan: {
            title: 'Setujui Pengajuan Peminjaman?',
            desc: `Setelah disetujui, status berubah menjadi Disetujui. PIC Arsip wajib memindai (scan) QR/Barcode ${bentukLabel.toLowerCase()} saat serah terima ke peminjam agar status berubah menjadi Sedang Dipinjam dan Berita Acara (BA) Peminjaman terbit.`,
            btnLabel: 'Ya, Setujui Atasan',
            btnClass: 'bg-[#2F9E5B] hover:bg-[#238148]',
            iconBg: 'bg-[#E7F6EC] text-[#2F9E5B] border-[#A7F3D0]',
            Icon: CheckCircle2,
            onConfirm: () => executeAtasanApproveLoan(loan.id, alasanSetujuiInput),
          },
          handover: {
            title: 'Scan Serah Terima Peminjaman',
            desc: 'Pindai (scan) label QR/Barcode pada berkas fisik sebelum diserahkan ke peminjam. Status baru berubah menjadi Sedang Dipinjam dan Berita Acara (BA) Peminjaman resmi terbit setelah scan cocok.',
            btnLabel: 'Konfirmasi Serah Terima & Terbitkan BA',
            btnClass: 'bg-[#3BA4E8] hover:bg-[#2A92D6]',
            iconBg: 'bg-[#EAF5FD] text-[#1E86C8] border-[#BCE1F9]',
            Icon: ScanLine,
            onConfirm: () => executeHandoverLoan(loan.id, handoverVerifiedCode),
          },
          return_borrower: {
            title: isHardcopy ? 'Kembalikan Berkas Fisik (Hardcopy)?' : 'Kembalikan Dokumen Digital?',
            desc: `Setelah Anda mengonfirmasi pengembalian ${bentukLabel.toLowerCase()}, status akan menunggu penerimaan oleh PIC Arsip untuk verifikasi dan penerbitan Berita Acara Pengembalian.`,
            btnLabel: 'Ya, Kembalikan Arsip',
            btnClass: 'bg-[#0284C7] hover:bg-[#0369A1]',
            iconBg: 'bg-[#EAF5FD] text-[#1E86C8] border-[#BCE1F9]',
            Icon: RotateCcw,
            onConfirm: () => executeReturnLoan(loan.id, true),
          },
          return_pic: {
            title: 'Scan Ulang & Terima Pengembalian',
            desc: 'Pindai (scan) ulang label QR/Barcode pada berkas yang dikembalikan untuk memastikan dokumen cocok sebelum diterima. Status peminjaman akan selesai (Dikembalikan) dan Berita Acara Pengembalian (PDF) diterbitkan.',
            btnLabel: 'Konfirmasi Terima & Terbitkan BA',
            btnClass: 'bg-[#2F9E5B] hover:bg-[#238148]',
            iconBg: 'bg-[#E7F6EC] text-[#2F9E5B] border-[#A7F3D0]',
            Icon: ScanLine,
            onConfirm: () => executeReturnLoan(loan.id, false, handoverVerifiedCode),
          },
        }[type]
        const ActionIcon = config.Icon
        const needsScan = type === 'handover' || type === 'return_pic'
        const needsApproveReason = type === 'approve_atasan'
        const approveWordsCount = hitungJumlahKata(alasanSetujuiInput)
        const needsReturnReason = type === 'return_borrower'
        const returnWordsCount = hitungJumlahKata(alasanPengembalianInput)
        const confirmDisabled =
          isBusy ||
          (needsScan && !handoverScanVerified) ||
          (needsApproveReason && approveWordsCount < MIN_KATA_KEPERLUAN) ||
          (needsReturnReason && returnWordsCount < MIN_KATA_KEPERLUAN)

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F2333]/50 backdrop-blur-xs animate-in fade-in duration-150">
            <div
              className={`w-full ${
                needsScan ? 'max-w-lg' : 'max-w-md'
              } max-h-[90vh] overflow-y-auto rounded-2xl border border-[#E3E6F0] bg-white shadow-2xl`}
            >
              <div className="p-6 space-y-4">
                <div className="flex items-start gap-3.5">
                  <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${config.iconBg}`}>
                    <ActionIcon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-base font-bold text-[#1F2333]">{config.title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#64748B]">{config.desc}</p>
                  </div>
                </div>

                <div className="rounded-xl border border-[#ECEEF5] bg-[#F8FAFC] p-3.5 text-xs space-y-1.5">
                  {loan.dokumen ? (
                    <button
                      type="button"
                      onClick={() => openDocPreview(loan.dokumen!)}
                      title="Klik untuk melihat detail & isi dokumen"
                      className="text-left font-semibold text-[#1F2333] hover:text-[#0284C7] hover:underline underline-offset-2 cursor-pointer"
                    >
                      {loan.dokumen.judul}
                    </button>
                  ) : (
                    <p className="font-semibold text-[#1F2333]">Dokumen Arsip</p>
                  )}
                  {loan.dokumen?.kode_arsip && (
                    <p className="font-mono text-[#1E86C8]">{loan.dokumen.kode_arsip}</p>
                  )}
                  <p className="text-[#64748B]">
                    Peminjam:{' '}
                    <span className="font-medium text-[#1F2333]">
                      {loan.peminjam?.nama_lengkap || loan.peminjam?.email || 'Pengguna'}
                    </span>
                  </p>
                  {type === 'handover' && loan.dokumen?.lokasi_saat_ini && (
                    <p className="text-[#64748B]">
                      Lokasi Penyimpanan:{' '}
                      <span className="font-medium text-[#1F2333]">{loan.dokumen.lokasi_saat_ini}</span>
                    </p>
                  )}
                  {type === 'return_pic' && (
                    <div className="mt-2 border-t border-[#E3E6F0] pt-2 space-y-1">
                      <p className="text-[#64748B]">
                        Tanggal Kembali:{' '}
                        <span className="font-medium text-[#1F2333]">
                          {formatDate(loan.pengembalian_diajukan_at || undefined) || '-'}
                        </span>
                      </p>
                      <p className="text-[#64748B]">
                        Alasan Pengembalian:{' '}
                        <span className="font-medium text-[#1F2333]">
                          {loan.alasan_pengembalian || '-'}
                        </span>
                      </p>
                    </div>
                  )}
                </div>

                {needsScan && (
                  <div className="space-y-3 rounded-xl border border-[#BAE6FD] bg-[#F8FCFF] p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-[#1F2333]">
                        {type === 'return_pic'
                          ? 'Scan Ulang QR / Barcode Berkas Pengembalian'
                          : 'Verifikasi Scan QR / Barcode Berkas Fisik'}{' '}
                        <span className="text-[#D64545]">*</span>
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          isHandoverCameraActive
                            ? stopHandoverCamera()
                            : startHandoverCamera(loan.dokumen?.kode_arsip)
                        }
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                          isHandoverCameraActive
                            ? 'bg-[#D64545] text-white hover:bg-[#B91C1C]'
                            : 'border border-[#3BA4E8] bg-white text-[#1E86C8] hover:bg-[#EAF5FD]'
                        }`}
                      >
                        <Camera className="h-3.5 w-3.5" />
                        <span>{isHandoverCameraActive ? 'Tutup Kamera' : 'Pindai Kamera QR'}</span>
                      </button>
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        handleVerifyHandoverScan(handoverScanInput, loan.dokumen?.kode_arsip)
                      }}
                      className="flex items-center gap-2"
                    >
                      <div className="relative flex-1">
                        <ScanLine className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#1E86C8]" />
                        <input
                          type="text"
                          autoFocus
                          value={handoverScanInput}
                          onChange={(e) => {
                            const val = e.target.value
                            setHandoverScanInput(val)
                            if (handoverScanVerified && !isKodeScanCocok(val, loan.dokumen?.kode_arsip)) {
                              setHandoverScanVerified(false)
                              setHandoverVerifiedCode('')
                            }
                            if (handoverScanError) setHandoverScanError(null)
                          }}
                          placeholder={
                            type === 'return_pic'
                              ? 'Scan ulang QR/Barcode berkas yang dikembalikan lalu tekan Enter...'
                              : 'Scan QR/Barcode berkas fisik lalu tekan Enter...'
                          }
                          className="w-full h-9 rounded-lg border border-[#BAE6FD] bg-white pl-9 pr-3 font-mono text-xs text-[#1F2333] placeholder:text-[#94A3B8] focus:border-[#3BA4E8] focus:outline-none focus:ring-2 focus:ring-[#3BA4E8]/15"
                        />
                      </div>
                      <button
                        type="submit"
                        className="h-9 shrink-0 rounded-lg bg-[#1E86C8] px-3 text-xs font-semibold text-white hover:bg-[#176CA4] cursor-pointer"
                      >
                        Cocokkan
                      </button>
                    </form>

                    {isHandoverCameraActive && (
                      <div className="rounded-xl border border-[#3BA4E8] bg-black p-3 text-white space-y-2">
                        <div className="flex items-center justify-between text-[11px] text-white/80">
                          <span>Arahkan kamera ke label QR / Barcode pada fisik berkas</span>
                          <button
                            type="button"
                            onClick={stopHandoverCamera}
                            className="text-white/70 hover:text-white cursor-pointer"
                          >
                            Tutup
                          </button>
                        </div>
                        <div className="relative aspect-video max-h-52 w-full overflow-hidden rounded-lg bg-neutral-900 flex items-center justify-center">
                          <video
                            ref={handoverVideoRef}
                            className="h-full w-full object-cover"
                            autoPlay
                            playsInline
                            muted
                          />
                          <div className="pointer-events-none absolute inset-0 m-5 rounded-lg border-2 border-dashed border-[#3BA4E8]/70" />
                        </div>
                      </div>
                    )}

                    {handoverCameraError && (
                      <div className="rounded-lg border border-[#F5C2C2] bg-[#FDECEC] px-3 py-2 text-[11px] text-[#B91C1C]">
                        {handoverCameraError}
                      </div>
                    )}

                    {handoverScanVerified ? (
                      <div className="flex items-start gap-2 rounded-lg border border-[#A7F3D0] bg-[#E6F4EA] px-3 py-2 text-xs text-[#137333]">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2F9E5B]" />
                        <div className="min-w-0">
                          <p className="font-semibold">
                            {type === 'return_pic'
                              ? 'Scan Ulang Cocok — Berkas Siap Diterima'
                              : 'Fisik Berkas Terverifikasi via Scan'}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] break-all">{handoverVerifiedCode}</p>
                        </div>
                      </div>
                    ) : handoverScanError ? (
                      <div className="flex items-start gap-2 rounded-lg border border-[#F5C2C2] bg-[#FDECEC] px-3 py-2 text-xs text-[#B91C1C]">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span className="min-w-0 [overflow-wrap:anywhere]">{handoverScanError}</span>
                      </div>
                    ) : (
                      <div className="flex items-start gap-2 rounded-lg border border-[#FCD34D] bg-[#FEF3C7] px-3 py-2 text-[11px] text-[#92400E]">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          {type === 'return_pic' ? (
                            <>
                              Pengembalian belum dapat diterima dan BA Pengembalian belum terbit sebelum kode QR/Barcode berkas fisik <strong>dipindai ulang dan cocok</strong>.
                            </>
                          ) : (
                            <>
                              Status belum dapat diubah menjadi <strong>Sedang Dipinjam</strong> dan BA belum terbit sebelum kode QR/Barcode berkas fisik dipindai dan cocok.
                            </>
                          )}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {type === 'approve_atasan' && (
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-xs font-semibold text-[#1F2333]">
                        Penjelasan / Alasan Persetujuan <span className="text-[#D64545]">*</span>
                      </label>
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ${
                          approveWordsCount >= MIN_KATA_KEPERLUAN
                            ? 'bg-[#E6F4EA] text-[#137333]'
                            : 'bg-[#FEF3C7] text-[#B45309]'
                        }`}
                      >
                        {approveWordsCount} / {MIN_KATA_KEPERLUAN} kata
                      </span>
                    </div>
                    <textarea
                      value={alasanSetujuiInput}
                      onChange={(e) => setAlasanSetujuiInput(e.target.value)}
                      required
                      rows={3}
                      placeholder="Jelaskan alasan persetujuan peminjaman dokumen ini (minimal 5 kata, misal: Disetujui untuk keperluan audit internal keuangan)..."
                      className={`${inputClass} resize-none`}
                    />
                    {(() => {
                      const sisaKata = Math.max(0, MIN_KATA_KEPERLUAN - approveWordsCount)
                      if (approveWordsCount === 0) {
                        return (
                          <p className="text-[11px] text-[#D64545]">
                            Penjelasan/alasan persetujuan wajib diisi minimal {MIN_KATA_KEPERLUAN} kata sebelum menyetujui.
                          </p>
                        )
                      }
                      if (sisaKata > 0) {
                        return (
                          <p className="text-[11px] text-[#B45309]">
                            Masih kurang <strong>{sisaKata} kata</strong> lagi untuk mencapai batas minimal {MIN_KATA_KEPERLUAN} kata.
                          </p>
                        )
                      }
                      return (
                        <p className="text-[11px] font-medium text-[#137333]">
                          ✓ Penjelasan/alasan persetujuan sudah memenuhi batas minimal {MIN_KATA_KEPERLUAN} kata.
                        </p>
                      )
                    })()}
                  </div>
                )}

                {type === 'return_borrower' && (
                  <div className="space-y-3 pt-1">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#1F2333]">
                        Tanggal Pengembalian <span className="text-[#D64545]">*</span>
                      </label>
                      <input
                        type="date"
                        value={tanggalPengembalianInput}
                        min={loan.tanggal_pinjam ? loan.tanggal_pinjam.slice(0, 10) : undefined}
                        onChange={(e) => setTanggalPengembalianInput(e.target.value)}
                        required
                        className={inputClass}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-xs font-semibold text-[#1F2333]">
                          Alasan / Catatan Pengembalian <span className="text-[#D64545]">*</span>
                        </label>
                        <span
                          className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ${
                            returnWordsCount >= MIN_KATA_KEPERLUAN
                              ? 'bg-[#E6F4EA] text-[#137333]'
                              : 'bg-[#FEF3C7] text-[#B45309]'
                          }`}
                        >
                          {returnWordsCount} / {MIN_KATA_KEPERLUAN} kata
                        </span>
                      </div>
                      <textarea
                        value={alasanPengembalianInput}
                        onChange={(e) => setAlasanPengembalianInput(e.target.value)}
                        rows={3}
                        required
                        placeholder="Contoh: Keperluan pemeriksaan audit internal telah selesai..."
                        className={`${inputClass} resize-none`}
                      />
                      {(() => {
                        const sisaKata = Math.max(0, MIN_KATA_KEPERLUAN - returnWordsCount)
                        if (returnWordsCount === 0) {
                          return (
                            <p className="text-[11px] text-[#D64545]">
                              Alasan/catatan pengembalian wajib diisi minimal {MIN_KATA_KEPERLUAN} kata sebelum mengirim.
                            </p>
                          )
                        }
                        if (sisaKata > 0) {
                          return (
                            <p className="text-[11px] text-[#B45309]">
                              Masih kurang <strong>{sisaKata} kata</strong> lagi untuk mencapai batas minimal {MIN_KATA_KEPERLUAN} kata.
                            </p>
                          )
                        }
                        return (
                          <p className="text-[11px] font-medium text-[#137333]">
                            ✓ Alasan/catatan pengembalian sudah memenuhi batas minimal {MIN_KATA_KEPERLUAN} kata.
                          </p>
                        )
                      })()}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-[#ECEEF5] bg-[#FAFBFD] px-6 py-3.5">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    if (needsScan) resetHandoverScanState()
                    if (needsApproveReason) setAlasanSetujuiInput('')
                    setConfirmAction(null)
                  }}
                  className="rounded-lg border border-[#E3E6F0] bg-white px-4 py-2 text-xs font-semibold text-[#4B5163] hover:bg-[#F7F8FC] disabled:opacity-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={confirmDisabled}
                  onClick={config.onConfirm}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${config.btnClass}`}
                >
                  {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ActionIcon className="h-3.5 w-3.5" />}
                  <span>{isBusy ? 'Memproses...' : config.btnLabel}</span>
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* ================= MODAL TOLAK PENGEMBALIAN ================= */}
      {rejectingReturnLoan && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => !submittingRejectReturn && setRejectingReturnLoan(null)}
        >
          <div
            className="w-full max-w-md rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl animate-in fade-in slide-in-from-bottom-4 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3 border-b border-[#ECEEF5] p-5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FDECEC] text-[#D64545]">
                <XCircle className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-[#1F2333]">Tolak Pengembalian Arsip</h3>
                <p className="mt-0.5 break-all text-xs text-[#6B7185]">
                  Dokumen:{' '}
                  <span className="font-mono font-medium text-[#1F2333]">
                    {rejectingReturnLoan.dokumen?.kode_arsip}
                  </span>
                </p>
              </div>
            </div>

            <form onSubmit={handleRejectReturnSubmit} className="space-y-4 p-5">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-[#1F2333]">
                  Alasan Penolakan Pengembalian <span className="text-[#D64545]">*</span>
                </label>
                <textarea
                  value={alasanTolakKembali}
                  onChange={(e) => setAlasanTolakKembali(e.target.value)}
                  required
                  rows={3}
                  placeholder="Contoh: Berkas fisik tidak lengkap / halaman lampiran kurang..."
                  className={`${inputClass} resize-none focus:border-[#D64545] focus:ring-[#D64545]/15`}
                />
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-[#ECEEF5] pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={submittingRejectReturn}
                  onClick={() => setRejectingReturnLoan(null)}
                  className="rounded-lg border border-[#E3E6F0] bg-white px-4 py-2 text-sm font-medium text-[#4B5163] hover:bg-[#F7F8FC] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submittingRejectReturn}
                  className="flex items-center justify-center gap-2 rounded-lg bg-[#D64545] px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#C03A3A] disabled:opacity-50 cursor-pointer"
                >
                  {submittingRejectReturn ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <XCircle className="h-4 w-4" />
                  )}
                  Tolak Pengembalian
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL PRATINJAU DETAIL DOKUMEN ================= */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 backdrop-blur-xs p-3 sm:p-6"
          onClick={() => setPreviewDoc(null)}
        >
          <div
            className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#ECEEF5] px-5 py-3.5">
              <div className="min-w-0">
                <p className="font-mono text-xs font-semibold text-[#0284C7] truncate">{previewDoc.kode_arsip}</p>
                <h3 className="text-sm font-bold text-[#1F2333] truncate">{previewDoc.judul}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="rounded-lg p-1.5 text-[#6B7185] hover:bg-[#F4F5FA] hover:text-[#1F2333] cursor-pointer"
                title="Tutup detail dokumen"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="relative flex-1 bg-[#F7F8FC] overflow-hidden">
              {!previewLoaded && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[#F7F8FC] text-[#6B7185]">
                  <Loader2 className="h-7 w-7 animate-spin text-[#3BA4E8]" />
                  <p className="text-xs font-medium">Memuat detail dokumen...</p>
                </div>
              )}
              <iframe
                src={`/dokumen/${previewDoc.id}?embed=1`}
                title={`Detail ${previewDoc.judul}`}
                onLoad={() => setPreviewLoaded(true)}
                className={`h-full w-full border-0 bg-[#F7F8FC] transition-opacity duration-150 ${
                  previewLoaded ? 'opacity-100' : 'opacity-0'
                }`}
              />
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  )
}

/** Sirkulasi peminjaman berkas inaktif: status dokumen tetap inaktif */
export default function PeminjamanPage() {
  return (
    <Suspense
      fallback={
        <AppLayout>
          <div className="flex flex-col items-center justify-center gap-3 py-24 text-[#6B7185]">
            <Loader2 className="h-8 w-8 animate-spin text-[#3BA4E8]" />
            <p className="text-sm font-medium">Memuat modul peminjaman...</p>
          </div>
        </AppLayout>
      }
    >
      <PeminjamanContent />
    </Suspense>
  )
}
