'use client'

import { useState, useMemo, useEffect, useCallback, useRef, Suspense } from 'react'
import Link from 'next/link'
import { FilterKolom } from '@/components/documents/filter-kolom'
import { MiniGlassFolder } from '@/components/ui/glass-folder-cards'
import { AppLayout } from '@/components/layout/app-layout'
import { RoleAvatar } from '@/components/layout/role-avatar'
import { UserRole } from '@/types'
import {
  Search,
  Send,
  FileText,
  AlertTriangle,
  Clock,
  Calendar,
  CheckCircle2,
  XCircle,
  FileCheck2,
  Download,
  Loader2,
  Layers,
  Eye,
  Plus,
  X,
  Scan,
  Camera,
  Lock,
  ShieldCheck,
  Check,
  RefreshCw,
  Inbox,
  User,
  PackageCheck,
  Filter,
  FileSpreadsheet,
  ChevronDown,
  ImagePlus,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { inferensiJenisDokumen, isKolomJenisBelumAda } from '@/lib/jenis-dokumen'
import { KodeArsip } from '@/components/documents/kode-arsip'
import { DocumentQR } from '@/components/documents/qr-code'
import { LokasiCascadeSelect, type LokasiCascadeValue } from '@/components/documents/lokasi-cascade-select'
import { RekomendasiBoksPicker, type PilihanBoksValue } from '@/components/documents/rekomendasi-boks-picker'
import { openCameraStream, startQrDetectionLoop } from '@/lib/camera-qr'

const kolomTransfer = ['Dokumen', 'Kategori', 'Lembar', 'Tanggal', 'Retensi', 'Status'] as const
type KolomTransfer = typeof kolomTransfer[number]

function nilaiKolomTransfer(doc: { judul: string; kategori_nama: string; jumlah_halaman: number; tanggal_dokumen?: string | null; sisa_hari: number; isPendingTransfer?: boolean }, kolom: KolomTransfer): string {
  switch (kolom) {
    case 'Dokumen': return doc.judul
    case 'Kategori': return doc.kategori_nama
    case 'Lembar': return String(doc.jumlah_halaman)
    case 'Tanggal': return formatTglSlash(doc.tanggal_dokumen)
    case 'Retensi': return doc.sisa_hari <= 0 ? 'Lewat Retensi' : doc.sisa_hari <= 90 ? 'Mendekati Retensi (≤ 90 Hari)' : 'Lebih dari 90 Hari'
    case 'Status': return doc.isPendingTransfer ? 'Sedang Proses Transfer' : 'Dokumen Aktif & Ada Hardcopy'
  }
}

function formatTglSlash(iso: string | null | undefined): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  return `${dd}/${mm}/${d.getFullYear()}`
}

function formatTglWaktu(iso: string | null | undefined): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

interface ScanVerificationRecord {
  lengkap: boolean
  tanpaFoto: boolean
  alasanTanpaFoto: string
  fotoDataUrl?: string
  fotoFileName?: string
}

interface HardcopyDoc {
  id: string
  kode_arsip: string
  nomor_dokumen: string | null
  judul: string
  kategori_nama: string
  jumlah_halaman: number
  tanggal_dokumen: string
  tanggal_kadaluarsa: string | null
  created_at: string
  lokasi_saat_ini: string
  sisa_hari: number
  kategori_retensi: 'H-7' | 'H-30' | 'H-90' | 'Lewat Retensi' | 'Aman'
  isPendingTransfer: boolean
}

interface TransferQueueItem {
  id: string
  nomor_ba: string
  status_serah: string
  tahap: 'menunggu_atasan' | 'siap_verifikasi_inaktif' | 'diterima' | 'ditolak'
  disetujui_atasan_oleh: string | null
  disetujui_atasan_avatar_url?: string | null
  catatan: string
  scan_verifikasi?: {
    lengkap: boolean
    tanpaFoto: boolean
    alasanTanpaFoto: string
    adaFoto: boolean
  } | null
  bukti_pdf_path: string | null
  dari_lokasi: string
  ke_lokasi: string
  tanggal_pengajuan: string
  tanggal_terima: string | null
  penyerah: {
    id: string
    nama_lengkap: string
    email: string
    jabatan: string
  }
  dokumen: {
    id: string
    kode_arsip: string
    nomor_dokumen: string | null
    nomor_ppl: string | null
    judul: string
    jumlah_halaman: number
    tanggal_dokumen: string
    tanggal_kadaluarsa: string | null
    lokasi_saat_ini: string
    kategori_nama: string
    boks_nomor?: string | null
  }
}

type BatchStatusKey = 'menunggu_persetujuan' | 'menunggu_penerima' | 'diterima' | 'ditolak'

interface TransferBatch {
  nomor_ba: string
  status: BatchStatusKey
  diterima_count: number
  ditolak_count: number
  pending_penerima_count: number
  total_lembar: number
  disetujui_atasan_oleh: string | null
  disetujui_atasan_avatar_url: string | null
  bukti_pdf_path: string | null
  tanggal_pengajuan: string
  catatan: string
  penyerah: TransferQueueItem['penyerah']
  items: TransferQueueItem[]
}

function deriveBatchStatus(items: TransferQueueItem[]): BatchStatusKey {
  if (items.some((i) => i.tahap === 'menunggu_atasan')) return 'menunggu_persetujuan'
  if (items.some((i) => i.tahap === 'siap_verifikasi_inaktif')) return 'menunggu_penerima'
  if (items.some((i) => i.tahap === 'diterima')) return 'diterima'
  return 'ditolak'
}

function TransferArsipContent({ mode = 'ba' }: { mode?: 'ba' | 'terima' }) {
  const [userRole, setUserRole] = useState<UserRole>('staff')
  const [userName, setUserName] = useState<string>('')
  const activeTab: 'ba' | 'terima' = mode

  // Data Berita Acara (semua batch transfer)
  const [queueItems, setQueueItems] = useState<TransferQueueItem[]>([])
  // Data Dokumen Aktif Hardcopy untuk Modal Proses Transfer
  const [hardcopyDocs, setHardcopyDocs] = useState<HardcopyDoc[]>([])
  const [loading, setLoading] = useState(true)

  // Filter & Search Daftar BA
  const [baSearch, setBaSearch] = useState('')
  const [baStatusFilter, setBaStatusFilter] = useState<'semua' | BatchStatusKey>('semua')
  const [baPenyerahFilter, setBaPenyerahFilter] = useState<string>('semua')
  const [baSortOrder, setBaSortOrder] = useState<'terbaru' | 'terlama'>('terbaru')
  const [openHeaderFilter, setOpenHeaderFilter] = useState<'tanggal' | 'penyerah' | 'status' | null>(null)
  const [filterPopoverPos, setFilterPopoverPos] = useState<{ top: number; left: number } | null>(null)
  const filterPopoverRef = useRef<HTMLDivElement | null>(null)
  const [exportingExcel, setExportingExcel] = useState(false)

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('[data-header-filter-btn="true"]')) return
      if (filterPopoverRef.current && !filterPopoverRef.current.contains(e.target as Node)) {
        setOpenHeaderFilter(null)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [])

  const toggleHeaderFilter = (
    col: 'tanggal' | 'penyerah' | 'status',
    e: React.MouseEvent<HTMLButtonElement>
  ) => {
    if (openHeaderFilter === col) {
      setOpenHeaderFilter(null)
      return
    }
    const rect = e.currentTarget.getBoundingClientRect()
    const left = Math.min(Math.max(12, rect.left), window.innerWidth - 240)
    setFilterPopoverPos({ top: rect.bottom + 6, left })
    setOpenHeaderFilter(col)
  }

  // Modal Detail / View BA
  const [viewBatchNo, setViewBatchNo] = useState<string | null>(null)

  // Modal Proses Transfer (Keranjang Pilih Dokumen Hardcopy)
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false)
  const [urutanTransfer, setUrutanTransfer] = useState<{ kolom: KolomTransfer; arah: 'asc' | 'desc' } | null>(null)
  const [filterKolomTransfer, setFilterKolomTransfer] = useState<Partial<Record<KolomTransfer, string>>>({})
  const [docSearch, setDocSearch] = useState('')
  const [docTab, setDocTab] = useState<'semua' | 'retensi'>('semua')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [catatanTransfer, setCatatanTransfer] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Persetujuan / Penolakan Batch (Atasan Aktif)
  const [approvingBa, setApprovingBa] = useState<string | null>(null)
  const [rejectBatchBa, setRejectBatchBa] = useState<string | null>(null)
  const [alasanTolakBatch, setAlasanTolakBatch] = useState('')
  const [isRejectingBatch, setIsRejectingBatch] = useState(false)

  // Terima Dokumen (PIC Inaktif) — Scan, Filter & Konfirmasi
  const [verifiedScans, setVerifiedScans] = useState<Record<string, ScanVerificationRecord>>({})
  const [terimaSearch, setTerimaSearch] = useState('')
  const [urutanBeritaAcara, setUrutanBeritaAcara] = useState<'terbaru' | 'terlama'>('terbaru')
  const [terimaKategoriFilter, setTerimaKategoriFilter] = useState('semua')
  const [terimaUrutanTanggal, setTerimaUrutanTanggal] = useState<'terbaru' | 'terlama'>('terbaru')
  const [terimaUrutanLembar, setTerimaUrutanLembar] = useState<'terbanyak' | 'tersedikit' | 'semua'>('semua')
  const [terimaScanFilter, setTerimaScanFilter] = useState<'semua' | 'belum_scan' | 'ter_scan' | 'selesai'>('semua')
  const [isCameraActive, setIsCameraActive] = useState(false)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const stopQrLoopRef = useRef<(() => void) | null>(null)

  const [acceptItem, setAcceptItem] = useState<TransferQueueItem | null>(null)
  const [acceptLokasi, setAcceptLokasi] = useState<LokasiCascadeValue | null>(null)
  const [acceptBoks, setAcceptBoks] = useState<PilihanBoksValue | null>(null)
  const [tandaTanganNama, setTandaTanganNama] = useState('')
  const [isAccepting, setIsAccepting] = useState(false)

  const [rejectItem, setRejectItem] = useState<TransferQueueItem | null>(null)
  const [alasanTolak, setAlasanTolak] = useState('')
  const [isRejecting, setIsRejecting] = useState(false)
  const [previewItem, setPreviewItem] = useState<TransferQueueItem | null>(null)
  const [openModalSections, setOpenModalSections] = useState<{
    detail: boolean
    qr: boolean
    verifikasi: boolean
  }>({ detail: true, qr: false, verifikasi: false })
  const [draftLengkap, setDraftLengkap] = useState(false)
  const [draftTanpaFoto, setDraftTanpaFoto] = useState(false)
  const [draftAlasanTanpaFoto, setDraftAlasanTanpaFoto] = useState('')
  const [draftFotoDataUrl, setDraftFotoDataUrl] = useState<string | undefined>(undefined)
  const [draftFotoFileName, setDraftFotoFileName] = useState<string | undefined>(undefined)
  const [scanMatchedKode, setScanMatchedKode] = useState<string | null>(null)

  // Feedback & Toast
  const [successBanner, setSuccessBanner] = useState<{
    nomorBa: string
    totalDokumen: number
  } | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [toast, setToast] = useState<{ type: 'success' | 'reject'; text: string; detail?: string } | null>(null)

  const showToast = (type: 'success' | 'reject', text: string, detail?: string) => {
    setToast({ type, text, detail })
    setTimeout(() => setToast(null), 5500)
  }

  const isPicAktif = userRole === 'pic_aktif'
  const isAtasanAktif = userRole === 'atasan_aktif'
  const isPicInaktif = userRole === 'pic_inaktif'
  const isAtasanInaktif = userRole === 'atasan_inaktif'
  const isSuperadmin = userRole === 'superadmin'

  const canCreateTransfer = isPicAktif || isSuperadmin
  const canApproveAtasan = isAtasanAktif || isSuperadmin
  const canReceiveTransfer = isPicInaktif || isAtasanInaktif || isSuperadmin
  const canOperateTerima = isPicInaktif || isSuperadmin

  const fetchAllData = useCallback(async () => {
    try {
      setLoading(true)
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (!user) {
        setErrorMessage('Silakan masuk untuk mengakses fitur Transfer Dokumen.')
        setLoading(false)
        return
      }

      const { data: profile } = await supabase
        .from('profiles')
        .select('role, nama_lengkap, email')
        .eq('id', user.id)
        .single()

      const role = (profile?.role as UserRole) || 'staff'
      const displayName = profile?.nama_lengkap || profile?.email || 'Petugas'
      setUserRole(role)
      setUserName(displayName)
      setTandaTanganNama(displayName)

      // 1. Ambil seluruh daftar antrean / BA transfer dari API
      const antreanRes = await fetch('/api/transfer-arsip/antrean')
      const antreanJson = await antreanRes.json()
      if (!antreanRes.ok) {
        throw new Error(antreanJson.error || 'Gagal memuat daftar Berita Acara transfer.')
      }
      const loadedQueue: TransferQueueItem[] = antreanJson.antrean || antreanJson.data || []
      setQueueItems(loadedQueue)
      setVerifiedScans((prev) => {
        const next: Record<string, ScanVerificationRecord> = { ...prev }
        for (const item of loadedQueue) {
          if (item.scan_verifikasi?.lengkap) {
            const key = item.dokumen.kode_arsip.toUpperCase()
            next[key] = {
              lengkap: item.scan_verifikasi.lengkap,
              tanpaFoto: item.scan_verifikasi.tanpaFoto,
              alasanTanpaFoto: item.scan_verifikasi.alasanTanpaFoto,
              fotoDataUrl: prev[key]?.fotoDataUrl,
              fotoFileName: prev[key]?.fotoFileName,
            }
          }
        }
        return next
      })

      // 2. Ambil daftar dokumen Aktif berstatus HARDCOPY (menggunakan inferensiJenisDokumen)
      if (role === 'pic_aktif' || role === 'superadmin') {
        const baseCols = `
            id,
            kode_arsip,
            nomor_dokumen,
            judul,
            status,
            jumlah_halaman,
            tanggal_dokumen,
            tanggal_kadaluarsa,
            created_at,
            lokasi_saat_ini,
            boks_id,
            disetujui_oleh,
            kategori_dokumen:kategori_id(nama)
          `
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let docRes: any = await supabase
          .from('dokumen')
          .select(`${baseCols}, jenis_dokumen`)
          .eq('status', 'aktif')
          .order('tanggal_kadaluarsa', { ascending: true, nullsFirst: false })
        if (docRes.error && isKolomJenisBelumAda(docRes.error)) {
          docRes = await supabase
            .from('dokumen')
            .select(baseCols)
            .eq('status', 'aktif')
            .order('tanggal_kadaluarsa', { ascending: true, nullsFirst: false })
        }

        if (docRes.error) throw docRes.error
        const rawDocs = (docRes.data || []).filter((d: any) => inferensiJenisDokumen(d) === 'hardcopy')

        const pendingSet = new Set(
          loadedQueue
            .filter((it) => it.status_serah === 'Menunggu konfirmasi')
            .map((it) => it.dokumen.id)
        )

        const now = Date.now()
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const mapped: HardcopyDoc[] = (rawDocs || []).map((d: any) => {
          let sisaHari = 9999
          if (d.tanggal_kadaluarsa) {
            const expTime = new Date(d.tanggal_kadaluarsa).getTime()
            sisaHari = Math.ceil((expTime - now) / (1000 * 3600 * 24))
          }

          let kategoriRetensi: HardcopyDoc['kategori_retensi'] = 'Aman'
          if (sisaHari <= 0) kategoriRetensi = 'Lewat Retensi'
          else if (sisaHari <= 7) kategoriRetensi = 'H-7'
          else if (sisaHari <= 30) kategoriRetensi = 'H-30'
          else if (sisaHari <= 90) kategoriRetensi = 'H-90'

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

        setHardcopyDocs(mapped)
      }

      setErrorMessage(null)
    } catch (err: unknown) {
      console.error('Gagal memuat data transfer dokumen:', err)
      setErrorMessage(err instanceof Error ? err.message : 'Terjadi kesalahan saat memuat data.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchAllData()
  }, [fetchAllData])

  // Sinkronisasi realtime antar perangkat (mis. scan di HP langsung update di Laptop)
  useEffect(() => {
    const supabase = createClient()
    const syncQueueOnly = async () => {
      try {
        const res = await fetch('/api/transfer-arsip/antrean')
        if (!res.ok) return
        const json = await res.json()
        const loadedQueue: TransferQueueItem[] = json.antrean || json.data || []
        setQueueItems(loadedQueue)
        setVerifiedScans((prev) => {
          const next: Record<string, ScanVerificationRecord> = { ...prev }
          for (const item of loadedQueue) {
            if (item.scan_verifikasi?.lengkap) {
              const key = item.dokumen.kode_arsip.toUpperCase()
              next[key] = {
                lengkap: item.scan_verifikasi.lengkap,
                tanpaFoto: item.scan_verifikasi.tanpaFoto,
                alasanTanpaFoto: item.scan_verifikasi.alasanTanpaFoto,
                fotoDataUrl: prev[key]?.fotoDataUrl,
                fotoFileName: prev[key]?.fotoFileName,
              }
            }
          }
          return next
        })
      } catch {
        // Abaikan error polling latar belakang
      }
    }

    const channel = supabase
      .channel('transfer-serah-terima-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'serah_terima' },
        () => {
          void syncQueueOnly()
        }
      )
      .subscribe()

    const intervalId = setInterval(() => {
      if (mode === 'terima') {
        void syncQueueOnly()
      }
    }, 5000)

    return () => {
      clearInterval(intervalId)
      supabase.removeChannel(channel)
    }
  }, [mode])

  // Kelompokkan seluruh item menjadi Daftar Berita Acara (per Nomor BA)
  const allBatches = useMemo<TransferBatch[]>(() => {
    const map = new Map<string, TransferQueueItem[]>()
    for (const it of queueItems) {
      const list = map.get(it.nomor_ba)
      if (!list) map.set(it.nomor_ba, [it])
      else list.push(it)
    }

    const result: TransferBatch[] = []
    for (const [nomor_ba, items] of map.entries()) {
      const first = items[0]
      const status = deriveBatchStatus(items)
      const diterima_count = items.filter((i) => i.tahap === 'diterima').length
      const ditolak_count = items.filter((i) => i.tahap === 'ditolak').length
      const pending_penerima_count = items.filter((i) => i.tahap === 'siap_verifikasi_inaktif').length
      const total_lembar = items.reduce((sum, i) => sum + (i.dokumen.jumlah_halaman || 1), 0)
      // PDF hanya tersedia jika sudah disetujui Atasan (bukan menunggu_persetujuan)
      const pdfPath =
        status === 'menunggu_persetujuan'
          ? null
          : items.find((i) => i.bukti_pdf_path)?.bukti_pdf_path || null

      result.push({
        nomor_ba,
        status,
        diterima_count,
        ditolak_count,
        pending_penerima_count,
        total_lembar,
        disetujui_atasan_oleh: items.find((i) => i.disetujui_atasan_oleh)?.disetujui_atasan_oleh || null,
        disetujui_atasan_avatar_url: items.find((i) => i.disetujui_atasan_avatar_url)?.disetujui_atasan_avatar_url || null,
        bukti_pdf_path: pdfPath,
        tanggal_pengajuan: first.tanggal_pengajuan,
        catatan: first.catatan || '',
        penyerah: first.penyerah,
        items,
      })
    }

    return result.sort((a, b) => (b.tanggal_pengajuan || '').localeCompare(a.tanggal_pengajuan || ''))
  }, [queueItems])

  // Daftar penyerah unik untuk filter tabel
  const penyerahOptions = useMemo(() => {
    const map = new Map<string, string>()
    for (const b of allBatches) {
      if (b.penyerah?.nama_lengkap) map.set(b.penyerah.nama_lengkap, b.penyerah.nama_lengkap)
    }
    return Array.from(map.values()).sort()
  }, [allBatches])

  // Filter daftar BA untuk tabel utama
  const filteredBatches = useMemo(() => {
    let list = allBatches
    if (baStatusFilter !== 'semua') {
      list = list.filter((b) => b.status === baStatusFilter)
    }
    if (baPenyerahFilter !== 'semua') {
      list = list.filter((b) => b.penyerah.nama_lengkap === baPenyerahFilter)
    }
    if (baSearch.trim()) {
      const q = baSearch.trim().toLowerCase()
      list = list.filter(
        (b) =>
          b.nomor_ba.toLowerCase().includes(q) ||
          b.penyerah.nama_lengkap.toLowerCase().includes(q) ||
          b.items.some(
            (it) =>
              it.dokumen.kode_arsip.toLowerCase().includes(q) ||
              it.dokumen.judul.toLowerCase().includes(q) ||
              (it.dokumen.nomor_dokumen || '').toLowerCase().includes(q)
          )
      )
    }
    if (baSortOrder === 'terlama') {
      return [...list].sort((a, b) => (a.tanggal_pengajuan || '').localeCompare(b.tanggal_pengajuan || ''))
    }
    return list
  }, [allBatches, baStatusFilter, baPenyerahFilter, baSortOrder, baSearch])

  const handleExportExcel = async () => {
    if (filteredBatches.length === 0 || exportingExcel) return
    setExportingExcel(true)
    try {
      const { default: writeXlsxFile } = await import('write-excel-file/browser')
      const kolom: { judul: string; lebar: number; tengah?: boolean }[] = [
        { judul: 'No.', lebar: 6, tengah: true },
        { judul: 'Nomor BA / BST', lebar: 28, tengah: true },
        { judul: 'Tanggal Pengajuan', lebar: 20, tengah: true },
        { judul: 'Penyerah', lebar: 22 },
        { judul: 'Jabatan', lebar: 22 },
        { judul: 'Jumlah Berkas', lebar: 14, tengah: true },
        { judul: 'Total Lembar', lebar: 14, tengah: true },
        { judul: 'Status', lebar: 22, tengah: true },
        { judul: 'Disetujui Atasan', lebar: 22 },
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
      const statusTextMap: Record<BatchStatusKey, string> = {
        menunggu_persetujuan: 'Menunggu Persetujuan',
        menunggu_penerima: 'Menunggu Penerima',
        diterima: 'Diterima',
        ditolak: 'Ditolak',
      }
      const baris = filteredBatches.map((b, idx) => {
        const values: Array<string | number> = [
          idx + 1,
          b.nomor_ba,
          formatTglWaktu(b.tanggal_pengajuan),
          b.penyerah?.nama_lengkap || '-',
          b.penyerah?.jabatan || '-',
          b.items.length,
          b.total_lembar,
          statusTextMap[b.status] || b.status,
          b.disetujui_atasan_oleh || '-',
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
        sheet: 'Transfer Dokumen',
        stickyRowsCount: 1,
        orientation: 'landscape',
      }).toFile(`transfer-dokumen-${today}.xlsx`)
    } catch (err) {
      console.error('Gagal ekspor Excel transfer dokumen:', err)
    } finally {
      setExportingExcel(false)
    }
  }

  // Riwayat penerimaan tetap menampilkan berkas selesai bersama antrean.
  const pendingReceiveBatches = useMemo(
    () => allBatches.filter((b) => b.status === 'menunggu_penerima' || b.status === 'diterima'),
    [allBatches]
  )

  const receiveTableRows = useMemo(() => {
    const q = terimaSearch.trim().toLowerCase()
    const rows = pendingReceiveBatches.flatMap((batch) =>
      batch.items
        .filter((item) => {
          const isScanned = Boolean(verifiedScans[item.dokumen.kode_arsip.toUpperCase()])
          if (terimaKategoriFilter !== 'semua' && item.dokumen.kategori_nama !== terimaKategoriFilter) return false
          if (terimaScanFilter === 'belum_scan' && (item.tahap !== 'siap_verifikasi_inaktif' || isScanned)) return false
          if (terimaScanFilter === 'ter_scan' && (item.tahap !== 'siap_verifikasi_inaktif' || !isScanned)) return false
          if (terimaScanFilter === 'selesai' && item.tahap !== 'diterima' && item.tahap !== 'ditolak') return false
          if (q && ![
            batch.nomor_ba,
            item.dokumen.kode_arsip,
            item.dokumen.judul,
            item.dokumen.kategori_nama,
            item.dari_lokasi,
          ].some((value) => value.toLowerCase().includes(q))) return false
          return true
        })
        .map((item) => ({ batch, item }))
    )
    rows.sort((a, b) => {
      if (terimaUrutanLembar !== 'semua') {
        const diff = (a.item.dokumen.jumlah_halaman || 0) - (b.item.dokumen.jumlah_halaman || 0)
        if (diff) return terimaUrutanLembar === 'terbanyak' ? -diff : diff
      }
      const tanggalA = a.batch.tanggal_pengajuan || ''
      const tanggalB = b.batch.tanggal_pengajuan || ''
      return terimaUrutanTanggal === 'terbaru' ? tanggalB.localeCompare(tanggalA) : tanggalA.localeCompare(tanggalB)
    })
    return rows
  }, [pendingReceiveBatches, terimaKategoriFilter, terimaScanFilter, terimaSearch, terimaUrutanTanggal, terimaUrutanLembar, verifiedScans])

  const receiveKategoriList = useMemo(
    () => Array.from(new Set(pendingReceiveBatches.flatMap((batch) => batch.items.map((item) => item.dokumen.kategori_nama).filter(Boolean)))).sort(),
    [pendingReceiveBatches]
  )

  const totalReceivePending = pendingReceiveBatches.reduce(
    (total, batch) => total + batch.items.filter((item) => item.tahap === 'siap_verifikasi_inaktif').length,
    0
  )
  const totalReceiveScanned = pendingReceiveBatches.reduce(
    (total, batch) => total + batch.items.filter((item) => item.tahap === 'siap_verifikasi_inaktif' && Boolean(verifiedScans[item.dokumen.kode_arsip.toUpperCase()])).length,
    0
  )

  const pendingAtasanCount = useMemo(
    () => allBatches.filter((b) => b.status === 'menunggu_persetujuan').length,
    [allBatches]
  )

  // Batch yang sedang dibuka di Modal Detail BA
  const viewedBatch = useMemo(
    () => (viewBatchNo ? allBatches.find((b) => b.nomor_ba === viewBatchNo) || null : null),
    [allBatches, viewBatchNo]
  )

  // Dokumen Hardcopy yang bisa dipilih di Modal Proses Transfer
  const filteredHardcopyDocs = useMemo(() => {
    let result = hardcopyDocs.filter((doc) => kolomTransfer.every((kolom) =>
      !filterKolomTransfer[kolom] || nilaiKolomTransfer(doc, kolom) === filterKolomTransfer[kolom]
    ))
    if (docTab === 'retensi') {
      result = result.filter((d) => d.sisa_hari <= 90)
    }
    if (docSearch.trim()) {
      const q = docSearch.trim().toLowerCase()
      result = result.filter(
        (d) =>
          d.kode_arsip.toLowerCase().includes(q) ||
          d.judul.toLowerCase().includes(q) ||
          (d.nomor_dokumen || '').toLowerCase().includes(q) ||
          d.kategori_nama.toLowerCase().includes(q)
      )
    }
    if (urutanTransfer) {
      const { kolom, arah } = urutanTransfer
      result.sort((a, b) => {
        let selisih = 0
        if (kolom === 'Dokumen' || kolom === 'Tanggal') {
          const waktuA = Date.parse(a.tanggal_dokumen || '')
          const waktuB = Date.parse(b.tanggal_dokumen || '')
          if (!Number.isFinite(waktuA)) return Number.isFinite(waktuB) ? 1 : 0
          if (!Number.isFinite(waktuB)) return -1
          selisih = waktuA - waktuB
        } else if (kolom === 'Lembar') {
          selisih = a.jumlah_halaman - b.jumlah_halaman
        } else if (kolom === 'Retensi') {
          selisih = a.sisa_hari - b.sisa_hari
        } else {
          selisih = nilaiKolomTransfer(a, kolom).localeCompare(nilaiKolomTransfer(b, kolom), 'id')
        }
        return arah === 'asc' ? selisih : -selisih
      })
    }
    return result
  }, [hardcopyDocs, docTab, docSearch, filterKolomTransfer, urutanTransfer])

  const selectableHardcopyDocs = useMemo(
    () => filteredHardcopyDocs.filter((d) => !d.isPendingTransfer),
    [filteredHardcopyDocs]
  )

  const isAllSelectableChecked =
    selectableHardcopyDocs.length > 0 &&
    selectableHardcopyDocs.every((d) => selectedIds.has(d.id))

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleSelectAll = () => {
    if (isAllSelectableChecked) {
      setSelectedIds((prev) => {
        const next = new Set(prev)
        selectableHardcopyDocs.forEach((d) => next.delete(d.id))
        return next
      })
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev)
        selectableHardcopyDocs.forEach((d) => next.add(d.id))
        return next
      })
    }
  }

  // Submit Proses Transfer (buat BA baru -> status Menunggu Persetujuan)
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
        showToast('reject', 'Gagal Mengajukan Transfer', data.error || 'Terjadi kesalahan.')
        return
      }

      setSuccessBanner({
        nomorBa: data.nomorBa || data.nomor_ba || '-',
        totalDokumen: data.totalDokumen ?? data.total_dokumen ?? selectedIds.size,
      })
      setIsTransferModalOpen(false)
      setSelectedIds(new Set())
      setCatatanTransfer('')
      setDocSearch('')
      await fetchAllData()
    } catch (err: unknown) {
      showToast('reject', 'Gagal Mengajukan Transfer', err instanceof Error ? err.message : 'Kesalahan jaringan.')
    } finally {
      setIsSubmitting(false)
    }
  }

  // Persetujuan Batch oleh Atasan Aktif
  const handleApproveBatchAtasan = async (nomorBa: string) => {
    setApprovingBa(nomorBa)
    try {
      const res = await fetch('/api/transfer-arsip/persetujuan-atasan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nomorBa, aksi: 'setujui' }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal menyetujui Berita Acara.')
      showToast(
        'success',
        `Berita Acara ${nomorBa} Disetujui`,
        'Status menjadi Menunggu Penerima dan PDF Berita Acara kini dapat diunduh.'
      )
      await fetchAllData()
    } catch (err: unknown) {
      showToast('reject', err instanceof Error ? err.message : 'Gagal menyetujui Berita Acara.')
    } finally {
      setApprovingBa(null)
    }
  }

  // Penolakan Batch oleh Atasan Aktif
  const handleRejectBatchAtasan = async () => {
    if (!rejectBatchBa || !alasanTolakBatch.trim()) {
      showToast('reject', 'Alasan penolakan wajib diisi.')
      return
    }
    setIsRejectingBatch(true)
    try {
      const res = await fetch('/api/transfer-arsip/persetujuan-atasan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nomorBa: rejectBatchBa,
          aksi: 'tolak',
          alasan: alasanTolakBatch.trim(),
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal menolak Berita Acara.')
      showToast('reject', `Berita Acara ${rejectBatchBa} Ditolak`, json.message)
      setRejectBatchBa(null)
      setAlasanTolakBatch('')
      await fetchAllData()
    } catch (err: unknown) {
      showToast('reject', err instanceof Error ? err.message : 'Gagal menolak Berita Acara.')
    } finally {
      setIsRejectingBatch(false)
    }
  }

  const openPreviewModal = useCallback(
    (item: TransferQueueItem, focusSection: 'detail' | 'verifikasi' = 'detail', fromScan = false) => {
      const existing = verifiedScans[item.dokumen.kode_arsip.toUpperCase()]
      setPreviewItem(item)
      setScanMatchedKode(fromScan || existing ? item.dokumen.kode_arsip.toUpperCase() : null)
      setDraftLengkap(existing?.lengkap ?? false)
      setDraftTanpaFoto(existing?.tanpaFoto ?? false)
      setDraftAlasanTanpaFoto(existing?.alasanTanpaFoto ?? '')
      setDraftFotoDataUrl(existing?.fotoDataUrl)
      setDraftFotoFileName(existing?.fotoFileName)
      setOpenModalSections({
        detail: focusSection === 'detail',
        qr: false,
        verifikasi: focusSection === 'verifikasi',
      })
      if (item.scan_verifikasi?.adaFoto && !existing?.fotoDataUrl) {
        fetch(`/api/transfer-arsip/${item.id}/scan-verifikasi`)
          .then((r) => (r.ok ? r.json() : null))
          .then((json) => {
            if (json?.fotoUrl) {
              setDraftFotoDataUrl(json.fotoUrl)
              setDraftFotoFileName('Foto berkas fisik tersimpan')
            }
          })
          .catch(() => {})
      }
    },
    [verifiedScans]
  )

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      showToast('reject', 'Format Tidak Didukung', 'Pilih file foto/gambar (JPG, PNG, WEBP).')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      setDraftFotoDataUrl(typeof reader.result === 'string' ? reader.result : undefined)
      setDraftFotoFileName(file.name)
      setDraftTanpaFoto(false)
      setDraftAlasanTanpaFoto('')
    }
    reader.readAsDataURL(file)
  }

  const [isSavingScan, setIsSavingScan] = useState(false)

  const handleSaveScanVerification = async () => {
    if (!previewItem) return
    const kodeKey = previewItem.dokumen.kode_arsip.toUpperCase()
    if (!draftLengkap) {
      showToast('reject', 'Ceklis Kelengkapan Wajib', 'Centang konfirmasi kelengkapan berkas fisik terlebih dahulu.')
      return
    }
    if (!draftFotoDataUrl && (!draftTanpaFoto || !draftAlasanTanpaFoto.trim())) {
      showToast(
        'reject',
        'Bukti Fisik Wajib Diisi',
        'Unggah foto berkas fisik atau centang "Lanjut tanpa foto" beserta alasannya.'
      )
      return
    }

    setIsSavingScan(true)
    try {
      const res = await fetch(`/api/transfer-arsip/${previewItem.id}/scan-verifikasi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lengkap: draftLengkap,
          tanpaFoto: draftTanpaFoto,
          alasanTanpaFoto: draftTanpaFoto ? draftAlasanTanpaFoto.trim() : '',
          adaFoto: Boolean(draftFotoDataUrl),
          fotoDataUrl: draftTanpaFoto ? '' : (draftFotoDataUrl || ''),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menyimpan verifikasi scan.')
      }

      setVerifiedScans((prev) => ({
        ...prev,
        [kodeKey]: {
          lengkap: draftLengkap,
          tanpaFoto: draftTanpaFoto,
          alasanTanpaFoto: draftTanpaFoto ? draftAlasanTanpaFoto.trim() : '',
          fotoDataUrl: draftTanpaFoto ? undefined : draftFotoDataUrl,
          fotoFileName: draftTanpaFoto ? undefined : draftFotoFileName,
        },
      }))
      const isSusulan = previewItem.tahap === 'diterima'
      showToast(
        'success',
        isSusulan
          ? `Foto Susulan Tersimpan: ${previewItem.dokumen.kode_arsip}`
          : `Verifikasi Scan Tersimpan: ${previewItem.dokumen.kode_arsip}`,
        isSusulan
          ? 'Bukti foto berkas fisik berhasil dilengkapi.'
          : draftTanpaFoto
            ? `Status menjadi Ter-scan (Tanpa Foto). Alasan: ${draftAlasanTanpaFoto.trim()}`
            : 'Berkas fisik terverifikasi dengan foto. Klik "Terima Fisik" untuk menyelesaikan penerimaan.'
      )
      if (isSusulan) {
        await fetchAllData()
      }
      setPreviewItem(null)
    } catch (err: unknown) {
      showToast(
        'reject',
        'Gagal Menyimpan Verifikasi',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan ke server.'
      )
    } finally {
      setIsSavingScan(false)
    }
  }

  // Scanner QR (Kamera / Alat Scanner USB) untuk Terima Dokumen (PIC Inaktif)
  const handleProcessScan = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim()
      if (!code) return

      try {
        const res = await fetch('/api/transfer-arsip/verify-qr', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ qrPayload: code }),
        })
        const data = await res.json()
        if (!res.ok || !data.valid) {
          showToast(
            'reject',
            'QR Verifikasi Tidak Valid',
            data.error || 'Token verifikasi fisik tidak ditemukan. Wajib scan stiker QR asli pada berkas fisik.'
          )
          return
        }

        const verifiedKode = String(data.kodeArsip || '').toUpperCase()
        const match = queueItems.find(
          (it) =>
            it.tahap === 'siap_verifikasi_inaktif' &&
            it.dokumen.kode_arsip.toUpperCase() === verifiedKode
        )
        if (match) {
          openPreviewModal(match, 'verifikasi', true)
        } else {
          const waitingAtasan = queueItems.find(
            (it) =>
              it.tahap === 'menunggu_atasan' &&
              it.dokumen.kode_arsip.toUpperCase() === verifiedKode
          )
          if (waitingAtasan) {
            showToast(
              'reject',
              'Belum Disetujui Atasan',
              `Berkas ${verifiedKode} masih berstatus Menunggu Persetujuan Atasan.`
            )
          } else {
            showToast(
              'reject',
              'Kode Tidak Ditemukan di Antrean Terima',
              `Kode "${verifiedKode}" tidak cocok dengan berkas berstatus Menunggu Penerima.`
            )
          }
        }
      } catch {
        showToast('reject', 'Gagal Memverifikasi QR', 'Terjadi gangguan jaringan saat memeriksa token QR.')
      }
    },
    [queueItems, openPreviewModal]
  )

  // Dukungan Alat Scanner QR USB (membaca input kilat dari scanner fisik saat tidak mengetik di input)
  useEffect(() => {
    if (activeTab !== 'terima' || !canOperateTerima) return
    let buffer = ''
    let lastTime = 0

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return
      }
      const now = Date.now()
      if (now - lastTime > 120) {
        buffer = ''
      }
      lastTime = now

      if (e.key === 'Enter') {
        if (buffer.length >= 10) {
          const scanned = buffer
          buffer = ''
          void handleProcessScan(scanned)
        } else {
          buffer = ''
        }
        return
      }

      if (e.key.length === 1) {
        buffer += e.key
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeTab, canOperateTerima, handleProcessScan])

  const stopCamera = () => {
    stopQrLoopRef.current?.()
    stopQrLoopRef.current = null
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    setIsCameraActive(false)
  }

  useEffect(() => {
    return () => {
      stopQrLoopRef.current?.()
      stopQrLoopRef.current = null
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop())
        streamRef.current = null
      }
    }
  }, [])

  const startCamera = async () => {
    stopCamera()
    setIsCameraActive(true)
    setCameraError(null)
    try {
      const stream = await openCameraStream([
        { audio: false, video: { facingMode: { ideal: 'environment' } } },
      ])
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        videoRef.current.play().catch(() => { })
      }

      stopQrLoopRef.current = startQrDetectionLoop({
        videoRef,
        streamRef,
        onDetected: (value) => {
          stopCamera()
          void handleProcessScan(value)
        },
      })
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Kamera tidak dapat diakses atau diblokir oleh izin peramban.'
      stopCamera()
      setCameraError(msg)
    }
  }

  // Konfirmasi Terima Fisik (PIC Inaktif)
  const handleConfirmTerima = async () => {
    if (!acceptItem) return
    const scanRecord = verifiedScans[acceptItem.dokumen.kode_arsip.toUpperCase()]
    setIsAccepting(true)
    try {
      const res = await fetch(`/api/transfer-arsip/${acceptItem.id}/verifikasi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aksi: 'terima',
          tandaTanganNama: tandaTanganNama.trim() || userName,
          scanned_kode_arsip: acceptItem.dokumen.kode_arsip,
          rak_id: acceptLokasi?.rakId || '',
          lokasi_label: acceptLokasi?.lokasiString || '',
          boks_id: acceptBoks?.mode === 'boks_lama' ? acceptBoks.boksId || '' : '',
          mode_boks: acceptBoks?.mode || '',
          tanpa_foto: scanRecord?.tanpaFoto ?? false,
          alasan_tanpa_foto: scanRecord?.alasanTanpaFoto ?? '',
          ada_foto_fisik: Boolean(scanRecord?.fotoDataUrl),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Gagal menerima berkas.')
      showToast(
        'success',
        `Berkas ${acceptItem.dokumen.kode_arsip} Diterima`,
        `Status berubah menjadi Inaktif di ${data.lokasi || 'Gudang Inaktif'} (${data.alokasiBoks?.nomorBoks || 'Box Inaktif'}).`
      )
      setAcceptItem(null)
      setAcceptLokasi(null)
      setAcceptBoks(null)
      await fetchAllData()
    } catch (err: unknown) {
      showToast('reject', err instanceof Error ? err.message : 'Gagal menerima berkas.')
    } finally {
      setIsAccepting(false)
    }
  }

  // Tolak Fisik (PIC Inaktif)
  const handleConfirmTolak = async () => {
    if (!rejectItem || !alasanTolak.trim()) {
      showToast('reject', 'Alasan penolakan fisik wajib diisi.')
      return
    }
    setIsRejecting(true)
    try {
      const res = await fetch(`/api/transfer-arsip/${rejectItem.id}/verifikasi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aksi: 'tolak',
          alasan_penolakan: alasanTolak.trim(),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Gagal menolak berkas.')
      showToast('reject', `Berkas ${rejectItem.dokumen.kode_arsip} Ditolak`, data.message)
      setRejectItem(null)
      setAlasanTolak('')
      await fetchAllData()
    } catch (err: unknown) {
      showToast('reject', err instanceof Error ? err.message : 'Gagal menolak berkas.')
    } finally {
      setIsRejecting(false)
    }
  }

  const renderBatchStatusBadge = (batch: TransferBatch) => {
    if (batch.status === 'menunggu_persetujuan') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-[#FEEFC3] bg-[#FEF7E0] px-2.5 py-0.5 text-[11px] font-semibold text-[#B06000] whitespace-nowrap">
          <Clock className="h-3 w-3" />
          Menunggu Persetujuan
        </span>
      )
    }
    if (batch.status === 'menunggu_penerima') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-[#BCE1F9] bg-[#EAF5FD] px-2.5 py-0.5 text-[11px] font-semibold text-[#1E86C8] whitespace-nowrap">
          <PackageCheck className="h-3 w-3" />
          {batch.diterima_count > 0
            ? `Menunggu Penerima (${batch.diterima_count}/${batch.items.length} diterima)`
            : 'Menunggu Penerima'}
        </span>
      )
    }
    if (batch.status === 'diterima') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-[#CEEAD6] bg-[#E6F4EA] px-2.5 py-0.5 text-[11px] font-semibold text-[#137333] whitespace-nowrap">
          <CheckCircle2 className="h-3 w-3" />
          Diterima (Inaktif)
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#FAD2CF] bg-[#FDECEC] px-2.5 py-0.5 text-[11px] font-semibold text-[#D64545] whitespace-nowrap">
        <XCircle className="h-3 w-3" />
        Ditolak
      </span>
    )
  }

  return (
    <div className="max-w-7xl mx-auto space-y-4">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-[60] flex items-start gap-3 rounded-xl border p-4 shadow-xl max-w-md ${toast.type === 'success'
              ? 'border-[#CEEAD6] bg-[#E6F4EA] text-[#137333]'
              : 'border-[#FAD2CF] bg-[#FDECEC] text-[#D64545]'
            }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" />
          ) : (
            <XCircle className="h-5 w-5 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 space-y-0.5">
            <p className="font-bold text-sm">{toast.text}</p>
            {toast.detail && <p className="text-xs opacity-90">{toast.detail}</p>}
          </div>
          <button type="button" onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">
            &times;
          </button>
        </div>
      )}

      {/* Header */}
      <div className="rounded-2xl border border-[#BCE1F9] bg-gradient-to-r from-[#F0F8FF] to-[#E6F3FD] p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#3BA4E8]/30 bg-white/80 px-3 py-1 text-xs font-semibold text-[#1E86C8]">
              <Layers className="h-3.5 w-3.5" />
              {mode === 'terima'
                ? 'Penerimaan Arsip Inaktif — Verifikasi Fisik & Penempatan Boks'
                : 'Pemindahan Arsip Aktif ke Gudang Inaktif'}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1F2333]">
              {mode === 'terima' ? 'Terima Dokumen' : 'Transfer Dokumen'}
            </h1>
            <p className="text-xs sm:text-sm text-[#4B5163]">
              {mode === 'terima'
                ? 'Memverifikasi berkas transfer dengan memindai kode arsip dan memilih rak serta boks inaktif.'
                : 'Menampilkan daftar Berita Acara Serah Terima (BST/BA) untuk pemindahan dokumen fisik (Hardcopy) dari arsip Aktif ke Gudang Inaktif.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={fetchAllData}
              title="Segarkan data"
              className="inline-flex items-center justify-center rounded-xl border border-[#CBD7E3] bg-white p-2.5 text-[#4B5163] hover:bg-[#F8FAFC] cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
            </button>

            {mode === 'ba' && (
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={loading || exportingExcel || filteredBatches.length === 0}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-[#16A34A] px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-[#15803D] disabled:opacity-50 transition-all cursor-pointer"
                title="Ekspor daftar transfer ke Excel (.xlsx)"
              >
                {exportingExcel ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4 shrink-0" />}
                Download Excel
              </button>
            )}

            {mode === 'ba' && canCreateTransfer && (
              <button
                type="button"
                onClick={() => {
                  setIsTransferModalOpen(true)
                  setSelectedIds(new Set())
                  setCatatanTransfer('')
                  setDocSearch('')
                  setDocTab('semua')
                  setFilterKolomTransfer({})
                  setUrutanTransfer(null)
                }}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-[#3BA4E8] px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-[#2A93D7] transition-all cursor-pointer"
              >
                <Plus className="h-4 w-4 shrink-0" />
                Ajukan Transfer
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Banner Sukses Pengajuan Transfer (Tanpa tombol PDF karena masih Menunggu Persetujuan) */}
      {successBanner && (
        <div className="rounded-xl border border-[#FEEFC3] bg-[#FEF7E0] p-4 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <Clock className="h-5 w-5 text-[#B06000] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-[#92400E]">
                  Berita Acara {successBanner.nomorBa} Berhasil Dibuat — Menunggu Persetujuan
                </h3>
                <p className="text-xs text-[#92400E]/90 mt-0.5">
                  <strong>{successBanner.totalDokumen}</strong> berkas Hardcopy telah masuk ke daftar Berita Acara dengan status <strong>Menunggu Persetujuan</strong>. PDF Berita Acara akan tersedia untuk diunduh setelah disetujui oleh Atasan Arsip Aktif.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSuccessBanner(null)}
              className="self-end sm:self-center rounded-lg px-3 py-1.5 text-xs font-semibold text-[#92400E] hover:bg-black/5 cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="rounded-xl border border-[#FAD2CF] bg-[#FFF5F5] p-4 text-sm text-[#D64545] flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 1: DAFTAR BERITA ACARA (LIST NOMOR BA / BST)                       */}
      {/* ===================================================================== */}
      {activeTab === 'ba' && (
        <div className="space-y-3">
          {/* Bar Pencarian Ringkas */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white p-3.5 rounded-xl border border-[#ECEEF5] shadow-xs">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8A90A2]" />
              <input
                type="text"
                value={baSearch}
                onChange={(e) => setBaSearch(e.target.value)}
                placeholder="Cari nomor BST/BA, penyerah, atau kode arsip..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#D5D9E2] rounded-lg focus:outline-none focus:border-[#3BA4E8] focus:ring-2 focus:ring-[#3BA4E8]/20"
              />
            </div>
            {(baStatusFilter !== 'semua' || baPenyerahFilter !== 'semua' || baSortOrder !== 'terbaru' || baSearch.trim() !== '') && (
              <button
                type="button"
                onClick={() => {
                  setBaStatusFilter('semua')
                  setBaPenyerahFilter('semua')
                  setBaSortOrder('terbaru')
                  setBaSearch('')
                  setOpenHeaderFilter(null)
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#F1F5F9] px-3 py-1.5 text-xs font-semibold text-[#475569] hover:bg-[#E2E8F0] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                Reset Filter ({filteredBatches.length}/{allBatches.length})
              </button>
            )}
          </div>

          {/* Tabel Daftar BA */}
          <div className="bg-white rounded-xl border border-[#ECEEF5] shadow-xs overflow-hidden">
            {loading ? (
              <div className="py-20 flex flex-col items-center justify-center gap-3 text-[#6B7185]">
                <Loader2 className="h-8 w-8 animate-spin text-[#3BA4E8]" />
                <p className="text-sm font-medium">Memuat daftar Berita Acara...</p>
              </div>
            ) : filteredBatches.length === 0 ? (
              <div className="py-16 text-center text-[#6B7185] space-y-2">
                <FileCheck2 className="h-10 w-10 mx-auto text-[#8A90A2] stroke-[1.5]" />
                <p className="text-sm font-semibold text-[#1F2333]">
                  Belum Ada Berita Acara Transfer
                </p>
                <p className="text-xs text-[#8A90A2] max-w-md mx-auto">
                  {canCreateTransfer
                    ? 'Klik tombol "Ajukan Transfer" di kanan atas untuk memilih dokumen Hardcopy aktif dan membuat Berita Acara baru.'
                    : 'Belum ada Berita Acara transfer dokumen yang sesuai dengan filter ini.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[#F7F8FC] border-b border-[#ECEEF5] text-[#4B5163] font-semibold uppercase tracking-wider">
                    <tr>
                      <th className="py-3 px-3 w-12 text-center whitespace-nowrap">No</th>
                      <th className="py-3 px-4 whitespace-nowrap">Nomor BA / BST</th>
                      <th className="py-3 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          data-header-filter-btn="true"
                          onClick={(e) => toggleHeaderFilter('tanggal', e)}
                          className="inline-flex items-center gap-1.5 hover:text-[#1E86C8] cursor-pointer"
                          title="Urutkan tanggal pengajuan"
                        >
                          <span>Tanggal Pengajuan</span>
                          <Filter className={`h-3.5 w-3.5 ${baSortOrder === 'terlama' ? 'text-[#1E86C8] fill-[#1E86C8]/20' : 'text-[#94A3B8]'}`} />
                        </button>
                      </th>
                      <th className="py-3 px-4 whitespace-nowrap">Waktu</th>
                      <th className="py-3 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          data-header-filter-btn="true"
                          onClick={(e) => toggleHeaderFilter('penyerah', e)}
                          className="inline-flex items-center gap-1.5 hover:text-[#1E86C8] cursor-pointer"
                          title="Filter penyerah"
                        >
                          <span>Penyerah</span>
                          <Filter className={`h-3.5 w-3.5 ${baPenyerahFilter !== 'semua' ? 'text-[#1E86C8] fill-[#1E86C8]/20' : 'text-[#94A3B8]'}`} />
                        </button>
                      </th>
                      <th className="py-3 px-4 text-center whitespace-nowrap">Jumlah Dokumen</th>
                      <th className="py-3 px-4 text-center whitespace-nowrap">Jumlah Lembar</th>
                      <th className="py-3 px-4 whitespace-nowrap">Disetujui Oleh</th>
                      <th className="py-3 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          data-header-filter-btn="true"
                          onClick={(e) => toggleHeaderFilter('status', e)}
                          className="inline-flex items-center gap-1.5 hover:text-[#1E86C8] cursor-pointer"
                          title="Filter status transfer"
                        >
                          <span>Status</span>
                          <Filter className={`h-3.5 w-3.5 ${baStatusFilter !== 'semua' ? 'text-[#1E86C8] fill-[#1E86C8]/20' : 'text-[#94A3B8]'}`} />
                        </button>
                      </th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF5]">
                    {filteredBatches.map((batch, idx) => (
                      <tr key={batch.nomor_ba} className="hover:bg-[#F9FBFE] transition-colors">
                        <td className="py-3.5 px-3 text-center font-mono text-[#6B7185] whitespace-nowrap">
                          {idx + 1}
                        </td>
                        <td className="py-3.5 px-4">
                          <button
                            type="button"
                            onClick={() => setViewBatchNo(batch.nomor_ba)}
                            className="font-mono font-bold text-[#1E86C8] hover:underline cursor-pointer text-left"
                          >
                            {batch.nomor_ba}
                          </button>

                        </td>
                        <td className="py-3.5 px-4 text-[#4B5163] whitespace-nowrap font-mono text-xs">
                          {formatTglWaktu(batch.tanggal_pengajuan).split(',')[0] || '-'}
                        </td>
                        <td className="py-3.5 px-4 text-[#6B7185] whitespace-nowrap font-mono text-xs">
                          {(() => {
                            const jam = (formatTglWaktu(batch.tanggal_pengajuan).split(',')[1] || '').trim().replace('.', ':')
                            return jam ? `${jam} WIB` : '-'
                          })()}
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-[#1F2333]">{batch.penyerah.nama_lengkap}</p>
                          <p className="text-[11px] text-[#8A90A2]">{batch.penyerah.jabatan}</p>
                        </td>
                        <td className="py-3.5 px-4 text-center whitespace-nowrap">
                          <span className="inline-flex items-center rounded-md bg-[#EEF0F4] px-2.5 py-1 font-semibold text-[#1F2333]">
                            {batch.items.length} berkas
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-center whitespace-nowrap">{batch.total_lembar} lembar</td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {batch.disetujui_atasan_oleh ? (
                            <div className="inline-flex items-center gap-2 text-[#137333]">
                              <RoleAvatar
                                role="atasan_aktif"
                                initials={batch.disetujui_atasan_oleh.split(/\s+/).map((bagian) => bagian[0]).join('').slice(0, 2).toUpperCase()}
                                size={22}
                                fotoUrl={batch.disetujui_atasan_avatar_url}
                              />
                              {batch.disetujui_atasan_oleh}
                            </div>
                          ) : '-'}
                        </td>
                        <td className="py-3.5 px-4">{renderBatchStatusBadge(batch)}</td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setViewBatchNo(batch.nomor_ba)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#D5D9E2] bg-white px-2.5 py-1.5 font-semibold text-[#1F2333] hover:bg-[#F7F8FC] cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5 text-[#3BA4E8]" />
                              Lihat
                            </button>

                            {/* PDF BA di sebelah Lihat (ikon PDF) */}
                            {batch.status !== 'menunggu_persetujuan' &&
                              batch.status !== 'ditolak' &&
                              batch.bukti_pdf_path ? (
                              <a
                                href={`/api/transfer-arsip/ba-pdf?path=${encodeURIComponent(batch.bukti_pdf_path)}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1.5 font-semibold text-[#DC2626] hover:bg-[#FEE2E2]"
                                title="Unduh Berita Acara PDF"
                              >
                                <FileText className="h-3.5 w-3.5" />
                                PDF
                              </a>
                            ) : (
                              <button
                                type="button"
                                disabled
                                className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 font-semibold text-[#94A3B8] cursor-not-allowed"
                                title={
                                  batch.status === 'menunggu_persetujuan'
                                    ? 'PDF tersedia setelah disetujui Atasan'
                                    : 'PDF tidak tersedia'
                                }
                              >
                                <FileText className="h-3.5 w-3.5" />
                                PDF
                              </button>
                            )}

                            {/* Aksi Atasan: Setujui / Tolak saat Menunggu Persetujuan */}
                            {batch.status === 'menunggu_persetujuan' && canApproveAtasan && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRejectBatchBa(batch.nomor_ba)
                                    setAlasanTolakBatch('')
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#FAD2CF] bg-[#FFF5F5] px-2.5 py-1.5 font-semibold text-[#D64545] hover:bg-[#FDECEC] cursor-pointer"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  Tolak
                                </button>
                                <button
                                  type="button"
                                  disabled={approvingBa === batch.nomor_ba}
                                  onClick={() => handleApproveBatchAtasan(batch.nomor_ba)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#2F9E5B] px-3 py-1.5 font-semibold text-white hover:bg-[#238148] disabled:opacity-50 cursor-pointer"
                                >
                                  {approvingBa === batch.nomor_ba ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Check className="h-3.5 w-3.5" />
                                  )}
                                  Setujui
                                </button>
                              </>
                            )}

                            {/* Aksi PIC Inaktif: Arahkan ke menu sidebar Terima Dokumen (/verifikasi-transfer) */}
                            {batch.status === 'menunggu_penerima' && canReceiveTransfer && (
                              <Link
                                href="/verifikasi-transfer"
                                className="inline-flex items-center gap-1 rounded-lg bg-[#2F9E5B] px-3 py-1.5 font-semibold text-white hover:bg-[#238148] cursor-pointer whitespace-nowrap"
                              >
                                <Scan className="h-3.5 w-3.5" />
                                Terima Dokumen
                              </Link>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: TERIMA DOKUMEN (KHUSUS PIC INAKTIF / ATASAN INAKTIF)           */}
      {/* ===================================================================== */}
      {activeTab === 'terima' && canReceiveTransfer && (
        <div className="space-y-4">
          {canOperateTerima ? (
            <>
              {/* Panduan Step-by-Step Penerimaan Fisik untuk PIC Inaktif */}
              <div className="rounded-xl border border-[#BAE6FD] bg-[#F0F9FF]/80 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0369A1]">
                  <ShieldCheck className="h-4 w-4 text-[#0284C7] shrink-0" />
                  <span>Cara Terima Dokumen (3 Langkah Mudah)</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11px] text-[#334155]">
                  <div className="flex items-start gap-2 rounded-lg bg-white/90 border border-[#E0F2FE] px-3 py-2">
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0284C7] text-[10px] font-bold text-white">
                      1
                    </span>
                    <p className="leading-relaxed">
                      Menggunakan kamera untuk memindai QR pada stiker dokumen agar dokumen dapat diverifikasi.
                    </p>
                  </div>
                  <div className="flex items-start gap-2 rounded-lg bg-white/90 border border-[#E0F2FE] px-3 py-2">
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0284C7] text-[10px] font-bold text-white">
                      2
                    </span>
                    <p className="leading-relaxed">
                      Setelah status berubah jadi <strong>Ter-scan</strong>, klik tombol hijau <strong>Terima Fisik</strong> pada baris dokumen.
                    </p>
                  </div>
                  <div className="flex items-start gap-2 rounded-lg bg-white/90 border border-[#E0F2FE] px-3 py-2">
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0284C7] text-[10px] font-bold text-white">
                      3
                    </span>
                    <p className="leading-relaxed">
                      Pilih <strong>Rak Inaktif &amp; Rekomendasi Boks</strong>, lalu konfirmasi <strong>Terima &amp; Pindahkan ke Inaktif</strong>.
                    </p>
                  </div>
                </div>
              </div>

              {/* Info Scan QR & Tombol Kamera */}
              <div className="bg-white rounded-xl border border-[#ECEEF5] p-4 shadow-xs space-y-3">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-xs text-[#475569]">
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1E86C8]">
                      <Scan className="h-4 w-4" />
                    </div>
                    <div className="space-y-0.5">
                      <p className="font-semibold text-[#1F2333]">
                        Verifikasi Hanya melalui Pemindaian QR
                      </p>
                      <p className="text-[11px] text-[#64748B]">
                        Menggunakan <strong>Kamera QR</strong> untuk memindai stiker pada berkas. Kode tidak dapat diketik atau ditempel secara manual.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={isCameraActive ? stopCamera : startCamera}
                    className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold shadow-xs transition-all cursor-pointer shrink-0 ${isCameraActive
                        ? 'bg-[#D64545] text-white hover:bg-[#B91C1C]'
                        : 'bg-white border border-[#3BA4E8] text-[#1E86C8] hover:bg-[#EEF7FD]'
                      }`}
                  >
                    <Camera className="h-4 w-4" />
                    {isCameraActive ? 'Tutup Kamera' : 'Pindai Kamera QR'}
                  </button>
                </div>

                {isCameraActive && (
                  <div className="rounded-xl border border-[#3BA4E8] bg-black p-4 text-white space-y-2">
                    <div className="flex items-center justify-between text-xs text-white/80">
                      <span>Arahkan kamera ke label QR / Barcode pada fisik berkas yang diserahterimakan</span>
                      <button type="button" onClick={stopCamera} className="text-white/70 hover:text-white">
                        Tutup
                      </button>
                    </div>
                    <div className="relative aspect-video max-h-64 w-full overflow-hidden rounded-lg bg-neutral-900 flex items-center justify-center">
                      <video ref={videoRef} className="h-full w-full object-cover" autoPlay playsInline muted />
                      <div className="absolute inset-0 border-2 border-dashed border-[#3BA4E8]/60 pointer-events-none rounded-lg m-6" />
                    </div>
                  </div>
                )}

                {cameraError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                    {cameraError}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-[#DCE3EE] bg-[#F8FAFC] p-4 flex items-start gap-3 text-xs">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1E86C8]">
                <Eye className="h-4 w-4" />
              </div>
              <div className="space-y-0.5">
                <p className="font-semibold text-[#1F2333]">
                  Mode Pantau — Atasan Arsip Inaktif
                </p>
                <p className="text-[11px] text-[#64748B]">
                  Anda dapat memantau daftar Berita Acara, progres verifikasi scan, detail dokumen, dan mengunduh BA (PDF). Proses scan QR, penerimaan fisik, dan penolakan dilakukan oleh <strong>PIC Arsip Inaktif</strong>.
                </p>
              </div>
            </div>
          )}

          {/* Daftar BA Penerimaan */}
          {pendingReceiveBatches.length === 0 ? (
            <div className="bg-white rounded-xl border border-[#ECEEF5] py-16 text-center text-[#6B7185] space-y-2">
              <Inbox className="h-10 w-10 mx-auto text-[#8A90A2] stroke-[1.5]" />
              <p className="text-sm font-semibold text-[#1F2333]">
                Belum Ada Dokumen Penerimaan
              </p>
              <p className="text-xs text-[#8A90A2]">
                Belum ada Berita Acara yang disetujui Atasan untuk ditampilkan.
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-[#ECEEF5] bg-white shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEEF5] bg-[#F8FAFC] px-5 py-3.5">
                <div>
                  <p className="text-sm font-semibold text-[#1F2333]">Penerimaan dokumen</p>
                  <p className="mt-0.5 text-xs text-[#6B7185]">
                    {pendingReceiveBatches.length} Berita Acara · {totalReceivePending} berkas menunggu penerimaan · Ter-scan {totalReceiveScanned}/{totalReceivePending}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 border-b border-[#ECEEF5] bg-[#FCFDFF] px-5 py-3">
                <div className="relative min-w-[200px] flex-1">
                  <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
                  <input
                    type="text"
                    value={terimaSearch}
                    onChange={(e) => setTerimaSearch(e.target.value)}
                    placeholder="Cari nomor BST/BA, arsip, judul, atau lokasi..."
                    className="h-8 w-full rounded-lg border border-[#DCE3EE] bg-white pl-8 pr-3 text-xs text-[#1F2333] focus:border-[#3BA4E8] focus:outline-none"
                  />
                </div>
                <select
                  value={terimaKategoriFilter}
                  onChange={(e) => setTerimaKategoriFilter(e.target.value)}
                  className="h-8 rounded-lg border border-[#DCE3EE] bg-white px-2.5 text-xs text-[#334155] focus:border-[#3BA4E8] focus:outline-none"
                >
                  <option value="semua">Semua Kategori</option>
                  {receiveKategoriList.map((kat) => <option key={kat} value={kat}>{kat}</option>)}
                </select>
                <select
                  value={terimaScanFilter}
                  onChange={(e) => setTerimaScanFilter(e.target.value as 'semua' | 'belum_scan' | 'ter_scan' | 'selesai')}
                  className="h-8 rounded-lg border border-[#DCE3EE] bg-white px-2.5 text-xs text-[#334155] focus:border-[#3BA4E8] focus:outline-none"
                >
                  <option value="semua">Semua Status Scan</option>
                  <option value="belum_scan">Belum di-scan</option>
                  <option value="ter_scan">Ter-scan (Siap Terima)</option>
                  <option value="selesai">Sudah Diterima / Ditolak</option>
                </select>
                {(terimaSearch || terimaKategoriFilter !== 'semua' || terimaScanFilter !== 'semua') && (
                  <button
                    type="button"
                    onClick={() => { setTerimaSearch(''); setTerimaKategoriFilter('semua'); setTerimaScanFilter('semua') }}
                    className="h-8 rounded-lg border border-[#DCE3EE] bg-white px-2.5 text-xs font-medium text-[#64748B] hover:text-[#1F2333]"
                  >Reset</button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-[2028px] w-full table-fixed text-left text-xs">
                  <colgroup>
                    <col className="w-12" /><col className="w-[90px]" />
                    <col className="w-[130px]" /><col className="w-[145px]" /><col className="w-[145px]" />
                    <col className="w-[240px]" /><col className="w-[130px]" /><col className="w-[100px]" />
                    <col className="w-[310px]" /><col className="w-[220px]" /><col className="w-[310px]" />
                  </colgroup>
                  <thead className="border-b border-[#ECEEF5] bg-[#FCFDFF] font-bold text-[#64748B] [&_th]:font-bold">
                    <tr>
                      <th className="whitespace-nowrap px-3 py-2.5 text-center">No.</th>
                      <th className="whitespace-nowrap px-4 py-2.5"><FilterKolom label="Tahun" aktif={terimaUrutanTanggal === 'terlama'}><label className="block font-semibold" htmlFor="terima-urutan-tanggal">Urutkan dokumen</label><select id="terima-urutan-tanggal" value={terimaUrutanTanggal} onChange={(e) => setTerimaUrutanTanggal(e.target.value as 'terbaru' | 'terlama')} className="mt-2 w-full rounded border border-[#DCE3EE] bg-white px-2 py-1.5 text-[#334155]"><option value="terbaru">Terbaru</option><option value="terlama">Terlama</option></select></FilterKolom></th>
                      <th className="whitespace-nowrap px-4 py-2.5">Kode Perusahaan</th>
                      <th className="whitespace-nowrap px-4 py-2.5">Nomor Payment</th>
                      <th className="whitespace-nowrap px-4 py-2.5">Doc Voucher</th>
                      <th className="px-4 py-2.5">Dokumen</th>
                      <th className="whitespace-nowrap px-4 py-2.5"><FilterKolom label="Kategori" aktif={terimaKategoriFilter !== 'semua'}><label className="block font-semibold" htmlFor="terima-filter-kategori">Pilih kategori</label><select id="terima-filter-kategori" value={terimaKategoriFilter} onChange={(e) => setTerimaKategoriFilter(e.target.value)} className="mt-2 w-full rounded border border-[#DCE3EE] bg-white px-2 py-1.5 text-[#334155]"><option value="semua">Semua kategori</option>{receiveKategoriList.map((kat) => <option key={kat} value={kat}>{kat}</option>)}</select></FilterKolom></th>
                      <th className="whitespace-nowrap px-4 py-2.5"><FilterKolom label="Lembar" aktif={terimaUrutanLembar !== 'semua'}><label className="block font-semibold" htmlFor="terima-urutan-lembar">Urutkan jumlah lembar</label><select id="terima-urutan-lembar" value={terimaUrutanLembar} onChange={(e) => setTerimaUrutanLembar(e.target.value as 'terbanyak' | 'tersedikit' | 'semua')} className="mt-2 w-full rounded border border-[#DCE3EE] bg-white px-2 py-1.5 text-[#334155]"><option value="semua">Default</option><option value="terbanyak">Terbanyak</option><option value="tersedikit">Tersedikit</option></select></FilterKolom></th>
                      <th className="px-4 py-2.5">Lokasi Asal</th>
                      <th className="whitespace-nowrap px-4 py-2.5 text-center">Status Scan</th>
                      <th className="whitespace-nowrap px-4 py-2.5">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F2F7]">
                    {receiveTableRows.length === 0 ? (
                      <tr><td colSpan={11} className="py-8 text-center text-xs text-[#64748B]">Tidak ada berkas yang sesuai dengan filter saat ini.</td></tr>
                    ) : receiveTableRows.map(({ batch, item }, idx) => {
                      const scanRecord = verifiedScans[item.dokumen.kode_arsip.toUpperCase()]
                      const isScanned = Boolean(scanRecord)
                      const bagianKode = item.dokumen.kode_arsip.split('_')
                      const tahun = bagianKode[0] || '-'
                      const kodePerusahaan = bagianKode[1] || '-'
                      const nomorPayment = bagianKode[2] || item.dokumen.nomor_ppl || '-'
                      const docVoucher = bagianKode[3] || item.dokumen.nomor_dokumen || '-'
                      return (
                        <tr key={item.id} className={item.tahap === 'diterima' ? 'bg-[#F8FAFC] opacity-75' : isScanned ? (scanRecord.tanpaFoto ? 'bg-[#FFFBEB]' : 'bg-[#F0FDF4]') : 'hover:bg-[#F9FBFE]'}>
                          <td className="px-3 py-3 text-center font-mono font-semibold text-[#64748B]">{idx + 1}</td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-[#4B5163]">{tahun}</td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-[#4B5163]">{kodePerusahaan}</td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono font-semibold text-[#1E86C8]">{nomorPayment}</td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-[#4B5163]">{docVoucher}</td>
                          <td className="px-4 py-3"><p className="line-clamp-2 font-normal text-[#1F2333]">{item.dokumen.judul}</p></td>
                          <td className="px-4 py-3"><span className="inline-block rounded bg-[#EEF0F4] px-2 py-0.5 font-medium text-[#4B5163]">{item.dokumen.kategori_nama}</span></td>
                          <td className="whitespace-nowrap px-4 py-3 text-[#4B5163]">{item.dokumen.jumlah_halaman} lembar</td>
                          <td className="px-4 py-3 text-[#6B7185]">{item.dari_lokasi}</td>
                          <td className="px-4 py-3 text-center">
                            {item.tahap === 'diterima' ? <span className="whitespace-nowrap rounded-full bg-[#E6F4EA] px-2.5 py-0.5 font-semibold text-[#137333]">Sudah Diterima</span>
                              : item.tahap === 'ditolak' ? <span className="whitespace-nowrap rounded-full bg-[#FDECEC] px-2.5 py-0.5 font-semibold text-[#D64545]">Ditolak</span>
                                : isScanned ? <span className="whitespace-nowrap rounded-full bg-[#E6F4EA] px-2.5 py-0.5 font-semibold text-[#137333]">Ter-scan{scanRecord.tanpaFoto ? ' · Tanpa Foto' : ' · Ada Foto'}</span>
                                  : <span className="whitespace-nowrap rounded-full bg-[#F1F5F9] px-2.5 py-0.5 font-medium text-[#64748B]">Belum di-scan</span>}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <div className="inline-flex items-center gap-1.5">
                              <button type="button" onClick={() => openPreviewModal(item, 'detail', false)} className="inline-flex items-center gap-1 rounded-md border border-[#DCE3EE] bg-white px-2.5 py-1 font-semibold text-[#334155] hover:bg-[#F8FAFC] hover:text-[#1E86C8]">
                                <Eye className="h-3.5 w-3.5 text-[#3BA4E8]" /> Lihat
                              </button>
                              {item.tahap === 'siap_verifikasi_inaktif' && canOperateTerima && <>
                                <button type="button" onClick={() => { setRejectItem(item); setAlasanTolak('') }} className="inline-flex items-center gap-1 rounded-md border border-[#FAD2CF] bg-[#FFF5F5] px-2.5 py-1 font-semibold text-[#D64545] hover:bg-[#FDECEC]">
                                  <XCircle className="h-3.5 w-3.5" /> Tolak
                                </button>
                                <button type="button" disabled={!isScanned} onClick={() => setAcceptItem(item)} title={isScanned ? 'Konfirmasi penerimaan fisik' : 'Scan kode arsip berkas ini terlebih dahulu'} className={isScanned ? 'inline-flex min-w-[118px] items-center justify-center gap-1 rounded-md bg-[#2F9E5B] px-3 py-1 font-semibold text-white hover:bg-[#238148]' : 'inline-flex min-w-[118px] items-center justify-center gap-1 rounded-md bg-[#E2E8F0] px-3 py-1 font-semibold text-[#94A3B8]'}>
                                  {isScanned ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}{isScanned ? 'Terima Fisik' : 'Wajib Scan Dulu'}
                                </button>
                              </>}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {pendingReceiveBatches.length > 0 && (
            <section className="mt-5 overflow-hidden rounded-xl border border-[#ECEEF5] bg-white shadow-xs">
              <div className="border-b border-[#ECEEF5] px-5 py-4">
                <h2 className="text-base font-semibold text-[#1F2333]">Berita Acara</h2>
                <p className="mt-1 text-xs text-[#64748B]">Daftar berita acara penerimaan dokumen</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-xs">
                  <thead className="bg-[#F8FAFC] font-bold text-[#64748B] [&_th]:font-bold"><tr>
                    <th className="px-4 py-3">No.</th><th className="px-4 py-3">Nomor Berita Acara</th><th className="px-4 py-3">Penyerah</th>
                    <th className="px-4 py-3"><FilterKolom label="Tanggal" aktif={urutanBeritaAcara === 'terlama'}><label className="block font-semibold" htmlFor="urutan-ba-terima">Urutan tanggal</label><select id="urutan-ba-terima" value={urutanBeritaAcara} onChange={(e) => setUrutanBeritaAcara(e.target.value as 'terbaru' | 'terlama')} className="mt-2 w-full rounded border border-[#DCE3EE] bg-white px-2 py-1.5 text-[#334155]"><option value="terbaru">Terbaru</option><option value="terlama">Terlama</option></select></FilterKolom></th>
                    <th className="px-4 py-3">Penerimaan</th><th className="px-4 py-3">Aksi</th>
                  </tr></thead>
                  <tbody className="divide-y divide-[#ECEEF5]">
                    {[...pendingReceiveBatches].sort((a, b) => urutanBeritaAcara === 'terbaru' ? b.tanggal_pengajuan.localeCompare(a.tanggal_pengajuan) : a.tanggal_pengajuan.localeCompare(b.tanggal_pengajuan)).map((batch, index) => (
                      <tr key={batch.nomor_ba} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3 text-[#64748B]">{index + 1}</td>
                        <td className="px-4 py-3 font-mono font-semibold text-[#1E86C8]">{batch.nomor_ba}</td>
                        <td className="px-4 py-3 text-[#334155]">{batch.penyerah.nama_lengkap}</td>
                        <td className="px-4 py-3 text-[#64748B]">{formatTglSlash(batch.tanggal_pengajuan)}</td>
                        <td className="px-4 py-3 text-[#334155]">{batch.diterima_count}/{batch.items.length} diterima</td>
                        <td className="px-4 py-3"><div className="flex flex-wrap gap-2">
                          <button type="button" onClick={() => setViewBatchNo(batch.nomor_ba)} className="inline-flex items-center gap-1 rounded-md border border-[#CBD7E3] bg-white px-2 py-1 text-[11px] font-semibold text-[#334155] hover:bg-[#EEF7FD]"><Eye className="h-3.5 w-3.5 text-[#1E86C8]" /> Lihat</button>
                          {batch.bukti_pdf_path ? <a href={`/api/transfer-arsip/ba-pdf?path=${encodeURIComponent(batch.bukti_pdf_path)}&download=1`} className="inline-flex items-center gap-1 rounded-md bg-[#0784C9] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[#036DA8]"><Download className="h-3.5 w-3.5" /> Unduh PDF</a> : <span className="inline-flex items-center rounded-lg bg-[#F1F5F9] px-3 py-2 text-[#94A3B8]">PDF belum tersedia</span>}
                        </div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL PROSES TRANSFER (BROWSE & PILIH DOKUMEN AKTIF HARDCOPY)         */}
      {/* ===================================================================== */}
      {isTransferModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-5">
          <div className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-[#ECEEF5] overflow-hidden">
            {/* Header Modal */}
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#ECEEF5] bg-[#F8FBFE]">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-[#1F2333] flex items-center gap-2">
                  <Send className="h-5 w-5 text-[#3BA4E8]" />
                  Proses Transfer Dokumen
                </h2>
                <p className="text-xs text-[#6B7185] mt-0.5">
                  Memilih dokumen fisik (Hardcopy) berstatus Aktif untuk diajukan pemindahannya ke Gudang Inaktif melalui Berita Acara Serah Terima (BST/BA).
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const { default: writeXlsxFile } = await import('write-excel-file/browser')
                      const kolom = [
                        { judul: 'No.', lebar: 6, tengah: true },
                        { judul: 'Nomor Payment', lebar: 18, tengah: true },
                        { judul: 'Doc Voucher', lebar: 18, tengah: true },
                        { judul: 'Dokumen', lebar: 38 },
                        { judul: 'Kategori', lebar: 16, tengah: true },
                        { judul: 'Lembar', lebar: 10, tengah: true },
                        { judul: 'Tanggal Dokumen', lebar: 16, tengah: true },
                        { judul: 'Sisa Retensi', lebar: 16, tengah: true },
                        { judul: 'Status', lebar: 22, tengah: true },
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
                      const baris = filteredHardcopyDocs.map((doc, idx) => {
                        const parts = (doc.kode_arsip || '').split('_')
                        const noPay = parts.length === 4 ? parts[2] : (doc.kode_arsip || '-')
                        const docVouch = parts.length === 4 ? parts[3] : (doc.nomor_dokumen || '-')
                        const sisaH = doc.tanggal_kadaluarsa
                          ? Math.ceil((new Date(doc.tanggal_kadaluarsa).getTime() - Date.now()) / 86400000)
                          : null
                        const vals: (string | number)[] = [
                          idx + 1,
                          noPay,
                          docVouch,
                          doc.judul || '-',
                          doc.kategori_nama || '-',
                          doc.jumlah_halaman || 1,
                          formatTglSlash(doc.tanggal_dokumen),
                          sisaH !== null ? `${sisaH} hari` : '-',
                          doc.isPendingTransfer ? 'Sedang Proses Transfer' : 'Dokumen Aktif & Ada Hardcopy',
                        ]
                        return vals.map((value, c) => {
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
                        sheet: 'Proses Transfer',
                        stickyRowsCount: 1,
                        orientation: 'landscape',
                      }).toFile(`proses-transfer-dokumen-${today}.xlsx`)
                    } catch (err) {
                      console.error('Gagal ekspor Excel modal transfer:', err)
                    }
                  }}
                  disabled={filteredHardcopyDocs.length === 0}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3 text-xs font-semibold text-[#15803D] hover:bg-[#DCFCE7] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  title="Unduh daftar dokumen ke Excel (.xlsx)"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
                  <span>Download Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsTransferModalOpen(false)}
                  className="rounded-lg p-1.5 text-[#6B7185] hover:bg-[#EEF2F6] hover:text-[#1F2333] cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Filter Bar di Modal */}
            <div className="px-5 py-3 border-b border-[#ECEEF5] bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="inline-flex rounded-lg bg-[#F0F2F7] p-0.5 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setDocTab('semua')}
                    className={`rounded-md px-2.5 py-1 transition-all cursor-pointer ${docTab === 'semua'
                        ? 'bg-white text-[#1F2333] shadow-xs'
                        : 'text-[#6B7185] hover:text-[#1F2333]'
                      }`}
                  >
                    Semua Hardcopy Aktif ({hardcopyDocs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocTab('retensi')}
                    className={`rounded-md px-2.5 py-1 transition-all cursor-pointer ${docTab === 'retensi'
                        ? 'bg-white text-[#1F2333] shadow-xs'
                        : 'text-[#6B7185] hover:text-[#1F2333]'
                      }`}
                  >
                    Mendekati Retensi (&le; 90 Hari)
                  </button>
                </div>



                <div className="relative flex-1 min-w-[200px]">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8A90A2]" />
                  <input
                    type="text"
                    value={docSearch}
                    onChange={(e) => setDocSearch(e.target.value)}
                    placeholder="Cari kode arsip, nomor dokumen, atau judul..."
                    className="w-full h-8 pl-8 pr-3 text-xs border border-[#D5D9E2] rounded-lg focus:outline-none focus:border-[#3BA4E8]"
                  />
                </div>
              </div>

              <span className="text-xs font-semibold text-[#1E86C8] whitespace-nowrap">
                {selectedIds.size} dipilih dari {selectableHardcopyDocs.length} siap transfer
              </span>
            </div>

            {/* Tabel Pilihan Dokumen Hardcopy */}
            <div className="flex-1 overflow-auto">
              {filteredHardcopyDocs.length === 0 ? (
                <div className="py-14 text-center text-[#6B7185] space-y-1.5">
                  <FileCheck2 className="h-9 w-9 mx-auto text-[#8A90A2] stroke-[1.5]" />
                  <p className="text-sm font-semibold text-[#1F2333]">
                    Tidak Ada Dokumen Hardcopy Aktif
                  </p>
                  <button type="button" className="text-sm text-[#1E86C8] underline" onClick={() => {
                    setFilterKolomTransfer({})
                    setDocSearch('')
                    setDocTab('semua')
                  }}>Hapus semua filter</button>
                  <p className="text-xs text-[#8A90A2] max-w-md mx-auto">
                    Hanya dokumen berstatus <strong>Dokumen Aktif & Ada Hardcopy</strong> yang dapat ditransfer ke Gudang Inaktif (dokumen Digital dan Draft tidak termasuk).
                  </p>
                </div>
              ) : (
                <table className="w-full min-w-[780px] text-left text-xs border-collapse">
                  <thead className="sticky top-0 z-10 bg-[#F7F8FC] shadow-[0_1px_0_0_#ECEEF5] text-[#4B5163] font-semibold uppercase tracking-wider">
                    <tr>
                      <th className="py-2.5 px-3 w-10 text-center">
                        <input
                          type="checkbox"
                          checked={isAllSelectableChecked}
                          onChange={handleSelectAll}
                          className="rounded border-[#D5D9E2] text-[#3BA4E8] focus:ring-[#3BA4E8] cursor-pointer"
                        />
                      </th>
                      <th className="py-2.5 px-3 w-12 text-center whitespace-nowrap">No.</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Nomor Payment</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Doc Voucher</th>
                      {kolomTransfer.map((kolom) => (
                        <th key={kolom} className="py-2.5 px-4 whitespace-nowrap">
                          <FilterKolom label={kolom} aktif={Boolean(filterKolomTransfer[kolom]) || urutanTransfer?.kolom === kolom}>
                            <select
                              aria-label={`Urutkan ${kolom}`}
                              value={urutanTransfer?.kolom === kolom ? urutanTransfer.arah : ''}
                              onChange={(event) => setUrutanTransfer(event.target.value ? { kolom, arah: event.target.value as 'asc' | 'desc' } : null)}
                              className="w-full rounded border border-[#D5D9E2] bg-white p-2 text-sm normal-case tracking-normal"
                            >
                              <option value="">Urutan awal</option>
                              <option value="asc">{kolom === 'Dokumen' || kolom === 'Tanggal' ? 'Terlama' : kolom === 'Lembar' ? 'Tersedikit' : kolom === 'Retensi' ? 'Sisa hari paling sedikit' : 'A–Z'}</option>
                              <option value="desc">{kolom === 'Dokumen' || kolom === 'Tanggal' ? 'Terbaru' : kolom === 'Lembar' ? 'Terbanyak' : kolom === 'Retensi' ? 'Sisa hari paling banyak' : 'Z–A'}</option>
                            </select>
                            {(kolom === 'Dokumen' || kolom === 'Tanggal') && <p className="normal-case tracking-normal text-[#6B7185]">Berdasarkan tanggal dokumen.</p>}
                            {(kolom === 'Kategori' || kolom === 'Status') && <select
                              aria-label={`Filter ${kolom}`}
                              value={filterKolomTransfer[kolom] || ''}
                              onChange={(event) => setFilterKolomTransfer((prev) => ({ ...prev, [kolom]: event.target.value }))}
                              className="w-full rounded border border-[#D5D9E2] bg-white p-2 text-sm normal-case tracking-normal"
                            >
                              <option value="">Semua</option>
                              {Array.from(new Set(hardcopyDocs.map((doc) => nilaiKolomTransfer(doc, kolom)))).sort((a, b) => a.localeCompare(b, 'id', { numeric: true })).map((nilai) => (
                                <option key={nilai} value={nilai}>{nilai}</option>
                              ))}
                            </select>}
                          </FilterKolom>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF5]">
                    {filteredHardcopyDocs.map((doc, idx) => {
                      const isChecked = selectedIds.has(doc.id)
                      const isPending = doc.isPendingTransfer
                      const parts = (doc.kode_arsip || '').split('_')
                      const noPayment = parts.length === 4 ? parts[2] : (doc.kode_arsip || '-')
                      const docVoucher = parts.length === 4 ? parts[3] : (doc.nomor_dokumen || '-')
                      return (
                        <tr
                          key={doc.id}
                          onClick={() => {
                            if (!isPending) handleToggleSelect(doc.id)
                          }}
                          className={`group transition-colors ${isPending
                              ? 'opacity-55 bg-gray-50 cursor-not-allowed'
                              : isChecked
                                ? 'bg-[#EEF7FD]/60 cursor-pointer'
                                : 'hover:bg-[#F7F8FC] cursor-pointer'
                            }`}
                        >
                          <td className="py-3 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              disabled={isPending}
                              checked={isChecked}
                              onChange={() => handleToggleSelect(doc.id)}
                              className="rounded border-[#D5D9E2] text-[#3BA4E8] focus:ring-[#3BA4E8] disabled:cursor-not-allowed cursor-pointer"
                            />
                          </td>
                          <td className="py-3 px-3 text-center font-mono font-semibold text-[#64748B] whitespace-nowrap">
                            {idx + 1}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap font-mono text-xs font-semibold text-[#0284C7]">
                            {noPayment}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap font-mono text-xs text-[#4B5163]">
                            {docVoucher}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="flex items-center gap-2.5">
                              <MiniGlassFolder kategori={doc.kategori_nama} status="aktif" />
                              <p className="font-semibold text-[#1F2333] max-w-[260px] truncate" title={doc.judul}>
                                {doc.judul}
                              </p>
                            </div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="inline-block rounded bg-[#EEF0F4] px-2 py-0.5 font-medium text-[#4B5163]">
                              {doc.kategori_nama}
                            </span>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="text-[11px] text-[#8A90A2]">
                              {doc.jumlah_halaman} lbr
                            </span>
                          </td>
                          <td className="py-3 px-4 text-[#4B5163]">
                            <div className="flex items-center gap-1">
                              <Calendar className="h-3 w-3 text-[#8A90A2]" />
                              <span>{formatTglSlash(doc.tanggal_dokumen)}</span>
                            </div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <p className="text-[11px] text-[#8A90A2]">
                              {doc.sisa_hari <= 0
                                ? 'Lewat Retensi'
                                : doc.sisa_hari < 9999
                                  ? `Sisa ${doc.sisa_hari} hari`
                                  : 'Aktif'}
                            </p>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {isPending ? (
                              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#FEF7E0] border border-[#FEEFC3] px-2.5 py-0.5 text-[11px] font-semibold text-[#B06000]">
                                <Clock className="h-3 w-3 shrink-0" /> Sedang Proses Transfer
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#E6F4EA] border border-[#CEEAD6] px-2.5 py-0.5 text-[11px] font-semibold text-[#137333]">
                                Dokumen Aktif & Ada Hardcopy
                              </span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* Footer Modal Proses Transfer */}
            <div className="px-5 py-3.5 border-t border-[#ECEEF5] bg-[#F8FAFC] space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                  Catatan Berita Acara (Opsional)
                </label>
                <input
                  type="text"
                  value={catatanTransfer}
                  onChange={(e) => setCatatanTransfer(e.target.value)}
                  placeholder="Contoh: Berkas fisik sudah dibundel rapi dalam boks, siap dipindah ke Gudang Inaktif..."
                  className="w-full rounded-lg border border-[#D5D9E2] bg-white px-3 py-2 text-xs focus:outline-none focus:border-[#3BA4E8]"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <p className="text-[11px] text-[#6B7185]">
                  Nomor BST/BA akan dibuat urut otomatis (<span className="font-mono">BST/YYYY/MM/XXXX</span>) dengan status awal <strong>Menunggu Persetujuan</strong>. PDF dapat diunduh setelah disetujui Atasan.
                </p>
                <div className="flex items-center justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsTransferModalOpen(false)}
                    className="rounded-lg border border-[#D5D9E2] bg-white px-4 py-2 text-xs font-semibold text-[#4B5163] hover:bg-[#F7F8FC] cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={selectedIds.size === 0 || isSubmitting}
                    onClick={handleSubmitTransfer}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#3BA4E8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2A93D7] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Membuat Berita Acara...
                      </>
                    ) : (
                      <>
                        <Send className="h-3.5 w-3.5" />
                        Ajukan Transfer ({selectedIds.size} Berkas)
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL VIEW DETAIL BERITA ACARA (DAFTAR DOKUMEN DI DALAM BA)           */}
      {/* ===================================================================== */}
      {viewedBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-5">
          <div className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-[#ECEEF5] overflow-hidden">
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#ECEEF5] bg-[#F8FBFE]">
              <div className="min-w-0 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-bold text-[#1E86C8] bg-[#EEF7FD] px-2.5 py-0.5 rounded border border-[#BCE1F9]">
                    {viewedBatch.nomor_ba}
                  </span>
                  {renderBatchStatusBadge(viewedBatch)}
                </div>
                <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-black">Penyerah</p>
                    <p className="mt-0.5 text-[#6B7185]">{viewedBatch.penyerah.nama_lengkap}</p>
                  </div>
                  <div className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-black">Waktu pengajuan</p>
                    <p className="mt-0.5 text-[#4B5163]">{formatTglWaktu(viewedBatch.tanggal_pengajuan)} WIB</p>
                  </div>
                  <div className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-black">Jumlah dokumen</p>
                    <p className="mt-0.5 text-[#4B5163]">{viewedBatch.items.length} berkas</p>
                  </div>
                  <div className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-black">Jumlah lembar</p>
                    <p className="mt-0.5 text-[#4B5163]">{viewedBatch.total_lembar} lembar</p>
                  </div>
                  {viewedBatch.disetujui_atasan_oleh && (
                    <div className="rounded-lg border border-[#CEEAD6] bg-[#F0F9F2] px-3 py-2">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-black">Disetujui oleh</p>
                      <div className="mt-1 flex items-center gap-2">
                        <RoleAvatar
                          role="atasan_aktif"
                          initials={viewedBatch.disetujui_atasan_oleh.split(/\s+/).map((bagian) => bagian[0]).join('').slice(0, 2).toUpperCase()}
                          size={24}
                          fotoUrl={viewedBatch.disetujui_atasan_avatar_url}
                        />
                        <p className="font-semibold text-[#137333]">{viewedBatch.disetujui_atasan_oleh}</p>
                      </div>
                    </div>
                  )}
                  {viewedBatch.catatan && (
                    <div className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 sm:col-span-2 xl:col-span-3">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-black">Catatan</p>
                      <p className="mt-0.5 text-[#6B7185]">{viewedBatch.catatan}</p>
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewBatchNo(null)}
                className="rounded-lg p-1.5 text-[#6B7185] hover:bg-[#EEF2F6] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto">
              <table className="min-w-[1350px] w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-[#F7F8FC] border-b border-[#ECEEF5] text-[#4B5163] font-semibold">
                  <tr>
                    <th className="py-2.5 px-3 w-10 text-center whitespace-nowrap">No.</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Kode Perusahaan</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Nomor Payment</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Doc Voucher</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Nama Dokumen</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Kategori</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Jumlah Lembar</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Lokasi</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Rak/Box</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Status Berkas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEEF5]">
                  {viewedBatch.items.map((item, idx) => {
                    const bagianKode = (item.dokumen.kode_arsip || '').split('_')
                    const kodePerusahaan = bagianKode[1] || '2000'
                    const nomorPayment = bagianKode[2] || '-'
                    const docVoucher = bagianKode[3] || item.dokumen.nomor_dokumen || '-'
                    const rak = item.dari_lokasi.match(/Rak\s*[^>→]+/i)?.[0]?.trim() || '-'
                    const box = item.dokumen.boks_nomor ? `BOX-${item.dokumen.boks_nomor}` : '-'
                    return (
                    <tr key={item.id} className="hover:bg-[#F9FBFE]">
                      <td className="py-3 px-3 text-center text-[#8A90A2]">{idx + 1}</td>
                      <td className="py-3 px-3 font-mono text-[#1F2333] whitespace-nowrap">{kodePerusahaan}</td>
                      <td className="py-3 px-3 font-mono font-semibold text-[#1E86C8] whitespace-nowrap">{nomorPayment}</td>
                      <td className="py-3 px-3 font-mono text-[#4B5163] whitespace-nowrap">{docVoucher}</td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#1F2333]">{item.dokumen.judul}</p>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="inline-block rounded bg-[#EEF0F4] px-2 py-0.5 font-medium text-[#4B5163]">
                          {item.dokumen.kategori_nama}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-[#4B5163]">{item.dokumen.jumlah_halaman} lembar</td>
                      <td className="py-3 px-3 whitespace-nowrap text-[#6B7185]">{item.dari_lokasi}</td>
                      <td className="py-3 px-3 whitespace-nowrap text-[#4B5163]">{rak} / {box}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {item.tahap === 'menunggu_atasan' && (
                          <span className="rounded-full bg-[#FEF7E0] px-2.5 py-0.5 font-semibold text-[#B06000]">
                            Menunggu Persetujuan
                          </span>
                        )}
                        {item.tahap === 'siap_verifikasi_inaktif' && (
                          <span className="rounded-full bg-[#EAF5FD] px-2.5 py-0.5 font-semibold text-[#1E86C8]">
                            Menunggu Penerima
                          </span>
                        )}
                        {item.tahap === 'diterima' && (
                          <span className="rounded-full bg-[#E6F4EA] px-2.5 py-0.5 font-semibold text-[#137333]">
                            Diterima (Inaktif)
                          </span>
                        )}
                        {item.tahap === 'ditolak' && (
                          <span className="rounded-full bg-[#FDECEC] px-2.5 py-0.5 font-semibold text-[#D64545]">
                            Ditolak
                          </span>
                        )}
                      </td>
                    </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="px-5 py-3.5 border-t border-[#ECEEF5] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-[#6B7185]">
                {viewedBatch.status === 'menunggu_persetujuan'
                  ? 'PDF Berita Acara belum tersedia sebelum disetujui oleh Atasan Arsip Aktif.'
                  : viewedBatch.status === 'menunggu_penerima'
                    ? 'Berita Acara sudah disetujui. Bawa fisik berkas beserta BA ke PIC Arsip Inaktif untuk proses Terima Dokumen.'
                    : 'Berita Acara telah selesai diproses.'}
              </div>

              <div className="flex items-center gap-2">
                {viewedBatch.status !== 'menunggu_persetujuan' &&
                  viewedBatch.status !== 'ditolak' &&
                  viewedBatch.bukti_pdf_path && (
                    <a
                      href={`/api/transfer-arsip/ba-pdf?path=${encodeURIComponent(viewedBatch.bukti_pdf_path)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-white px-3.5 py-2 text-xs font-semibold text-[#0284C7] hover:bg-[#F0F9FF]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Unduh Berita Acara (PDF)
                    </a>
                  )}

                {viewedBatch.status === 'menunggu_persetujuan' && canApproveAtasan && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setRejectBatchBa(viewedBatch.nomor_ba)
                        setAlasanTolakBatch('')
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#FAD2CF] bg-[#FFF5F5] px-3 py-2 text-xs font-semibold text-[#D64545] hover:bg-[#FDECEC] cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Tolak BA
                    </button>
                    <button
                      type="button"
                      disabled={approvingBa === viewedBatch.nomor_ba}
                      onClick={() => handleApproveBatchAtasan(viewedBatch.nomor_ba)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2F9E5B] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#238148] disabled:opacity-50 cursor-pointer"
                    >
                      {approvingBa === viewedBatch.nomor_ba ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                      Setujui BA
                    </button>
                  </>
                )}

                {viewedBatch.status === 'menunggu_penerima' && canReceiveTransfer && (
                  <Link
                    href="/verifikasi-transfer"
                    onClick={() => setViewBatchNo(null)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2F9E5B] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#238148] cursor-pointer"
                  >
                    <Scan className="h-3.5 w-3.5" />
                    Buka Menu Terima Dokumen
                  </Link>
                )}

              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tolak Batch oleh Atasan Aktif */}
      {rejectBatchBa && (
        <div className="fixed inset-0 z-[55] flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-[#ECEEF5] space-y-4">
            <h3 className="text-base font-bold text-[#D64545]">Tolak Berita Acara Transfer</h3>
            <p className="text-xs text-[#4B5163]">
              Seluruh dokumen dalam Berita Acara <strong className="font-mono">{rejectBatchBa}</strong> akan tetap berstatus Aktif di unit pengolah.
            </p>
            <textarea
              rows={3}
              value={alasanTolakBatch}
              onChange={(e) => setAlasanTolakBatch(e.target.value)}
              placeholder="Tuliskan alasan penolakan (wajib)..."
              className="w-full rounded-lg border border-[#D5D9E2] p-2.5 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectBatchBa(null)}
                className="px-3.5 py-2 text-xs rounded-lg border border-[#D5D9E2] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isRejectingBatch || !alasanTolakBatch.trim()}
                onClick={handleRejectBatchAtasan}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#D64545] text-white hover:bg-[#B91C1C] disabled:opacity-50 cursor-pointer"
              >
                {isRejectingBatch && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Konfirmasi Tolak
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Terima Fisik (PIC Inaktif) */}
      {acceptItem && (
        <div className="fixed inset-0 z-[55] flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl border border-[#ECEEF5] space-y-4">
            <div className="flex items-center justify-between border-b border-[#ECEEF5] pb-3">
              <h3 className="text-base font-bold text-[#1F2333] flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#2F9E5B]" /> Konfirmasi Penerimaan &amp; Penempatan Fisik Inaktif
              </h3>
              <button
                type="button"
                onClick={() => {
                  setAcceptItem(null)
                  setAcceptLokasi(null)
                  setAcceptBoks(null)
                }}
                className="text-lg text-[#64748B] hover:text-[#1F2333] cursor-pointer"
              >
                &times;
              </button>
            </div>
            <div className="rounded-xl bg-[#F7F8FC] border border-[#ECEEF5] p-3 text-xs space-y-1">
              <p>
                <strong>Kode Arsip (Ter-scan):</strong>{' '}
                <span className="font-mono text-[#137333] font-bold">{acceptItem.dokumen.kode_arsip}</span>
              </p>
              <p>
                <strong>Judul:</strong> {acceptItem.dokumen.judul}
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <p>
                  <strong>No. BA/BST:</strong> <span className="font-mono">{acceptItem.nomor_ba}</span>
                </p>
                <p>
                  <strong>Jumlah Halaman:</strong>{' '}
                  <span className="font-mono font-semibold">{acceptItem.dokumen.jumlah_halaman || 1} lembar</span>
                </p>
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-[#BAE6FD] bg-[#F8FBFE]/70 p-3.5">
              <LokasiCascadeSelect
                onlyInaktif
                valueRakId={acceptLokasi?.rakId}
                onChange={(val) => {
                  setAcceptLokasi(val)
                  if (!val) setAcceptBoks(null)
                }}
                required
                label="LOKASI GUDANG INAKTIF (GEDUNG > RUANGAN > RAK INAKTIF)"
              />
              <RekomendasiBoksPicker
                rakId={acceptLokasi?.rakId}
                jumlahHalaman={acceptItem.dokumen.jumlah_halaman || 1}
                excludeDokumenId={acceptItem.dokumen.id}
                value={acceptBoks}
                onChange={setAcceptBoks}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                Nama Penerima (PIC Inaktif)
              </label>
              <input
                type="text"
                value={tandaTanganNama}
                onChange={(e) => setTandaTanganNama(e.target.value)}
                className="w-full rounded-lg border border-[#D5D9E2] px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#ECEEF5]">
              <button
                type="button"
                onClick={() => {
                  setAcceptItem(null)
                  setAcceptLokasi(null)
                  setAcceptBoks(null)
                }}
                className="px-3.5 py-2 text-xs rounded-lg border border-[#D5D9E2] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isAccepting || !acceptLokasi?.rakId}
                onClick={handleConfirmTerima}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#2F9E5B] text-white hover:bg-[#238148] disabled:opacity-50 cursor-pointer"
              >
                {isAccepting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Terima &amp; Pindahkan ke Inaktif
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tolak Fisik (PIC Inaktif) */}
      {rejectItem && (
        <div className="fixed inset-0 z-[55] flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-[#ECEEF5] space-y-4">
            <h3 className="text-base font-bold text-[#D64545]">Tolak Penerimaan Fisik</h3>
            <p className="text-xs text-[#4B5163]">
              Berkas <strong>{rejectItem.dokumen.kode_arsip}</strong> akan tetap berstatus Aktif di unit pengolah.
            </p>
            <textarea
              rows={3}
              value={alasanTolak}
              onChange={(e) => setAlasanTolak(e.target.value)}
              placeholder="Tuliskan alasan penolakan fisik (wajib)..."
              className="w-full rounded-lg border border-[#D5D9E2] p-2.5 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectItem(null)}
                className="px-3.5 py-2 text-xs rounded-lg border border-[#D5D9E2] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isRejecting || !alasanTolak.trim()}
                onClick={handleConfirmTolak}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#D64545] text-white hover:bg-[#B91C1C] disabled:opacity-50 cursor-pointer"
              >
                {isRejecting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Tolak Berkas
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Pratinjau & Detail Dokumen (Tetap di halaman Terima Dokumen) */}
      {previewItem && (
        <div
          className="fixed inset-0 z-[55] flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="w-full max-w-5xl h-[calc(100dvh-2rem)] max-h-[calc(100dvh-2rem)] flex flex-col rounded-2xl bg-white shadow-2xl border border-[#ECEEF5] overflow-hidden lg:h-[86vh] lg:max-h-[86vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 px-5 py-3.5 bg-[#F8FAFC] border-b border-[#ECEEF5]">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <KodeArsip kode={previewItem.dokumen.kode_arsip} className="text-xs" />
                  <span className="rounded bg-[#EEF0F4] px-2 py-0.5 text-[11px] font-medium text-[#4B5163]">
                    {previewItem.dokumen.kategori_nama}
                  </span>
                  <span className="text-[11px] text-[#64748B] font-medium">
                    {previewItem.dokumen.jumlah_halaman || 1} lembar
                  </span>
                </div>
                <h3 className="text-sm font-bold text-[#1F2333] truncate">
                  {previewItem.dokumen.judul}
                </h3>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={`/api/dokumen/${previewItem.dokumen.id}/download`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE3EE] bg-white px-3 py-1.5 text-xs font-semibold text-[#1E86C8] hover:bg-[#EEF7FD]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Unduh PDF
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewItem(null)}
                  className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-[#DCE3EE] bg-white text-[#64748B] hover:text-[#1F2333] cursor-pointer"
                  aria-label="Tutup pratinjau"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
              <div className="max-h-[52%] shrink-0 border-b lg:max-h-none lg:w-80 lg:border-b-0 lg:border-r border-[#ECEEF5] bg-[#FCFDFF] p-3 overflow-y-auto space-y-2.5 text-xs">
                {/* Dropdown 1: Detail Dokumen */}
                <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenModalSections((prev) => ({ ...prev, detail: !prev.detail }))
                    }
                    className="w-full flex items-center justify-between px-3.5 py-2.5 text-left hover:bg-[#F8FAFC] cursor-pointer"
                  >
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#334155]">
                      Detail Dokumen
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 text-[#64748B] transition-transform ${
                        openModalSections.detail ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {openModalSections.detail && (
                    <div className="px-3.5 pb-3.5 pt-1 border-t border-[#F1F5F9] space-y-2.5">
                      <div>
                        <span className="text-[11px] text-[#64748B] block">No. Payment (PPL)</span>
                        <span className="font-mono font-semibold text-[#1F2333]">
                          {previewItem.dokumen.nomor_ppl || '-'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-[#64748B] block">Doc Voucher / No. Dokumen</span>
                        <span className="font-mono font-semibold text-[#1F2333]">
                          {previewItem.dokumen.nomor_dokumen || '-'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-[#64748B] block">Tanggal Dokumen</span>
                        <span className="font-semibold text-[#1F2333]">
                          {formatTglSlash(previewItem.dokumen.tanggal_dokumen)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-[#64748B] block">Batas Retensi Aktif</span>
                        <span className="font-semibold text-[#1F2333]">
                          {formatTglSlash(previewItem.dokumen.tanggal_kadaluarsa)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-[#64748B] block">Lokasi Asal</span>
                        <span className="font-medium text-[#1F2333]">{previewItem.dari_lokasi}</span>
                      </div>
                      <div className="pt-2 border-t border-[#ECEEF5]">
                        <span className="text-[11px] text-[#64748B] block">Nomor BA / BST</span>
                        <span className="font-mono font-semibold text-[#1E86C8]">{previewItem.nomor_ba}</span>
                      </div>
                      <div>
                        <span className="text-[11px] text-[#64748B] block">Penyerah (PIC Aktif)</span>
                        <span className="font-semibold text-[#1F2333]">{previewItem.penyerah.nama_lengkap}</span>
                      </div>
                      {previewItem.disetujui_atasan_oleh && (
                        <div>
                          <span className="text-[11px] text-[#64748B] block">Disetujui Oleh</span>
                          <span className="font-semibold text-[#137333]">
                            Atasan Arsip Aktif
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Dropdown 2: Kode QR Dokumen */}
                <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenModalSections((prev) => ({ ...prev, qr: !prev.qr }))
                    }
                    className="w-full flex items-center justify-between px-3.5 py-2.5 text-left hover:bg-[#F8FAFC] cursor-pointer"
                  >
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#334155]">
                      Kode QR Dokumen
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 text-[#64748B] transition-transform ${
                        openModalSections.qr ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {openModalSections.qr && (
                    <div className="px-3.5 pb-3.5 pt-2 border-t border-[#F1F5F9]">
                      <DocumentQR
                        kodeArsip={previewItem.dokumen.kode_arsip}
                        judul={previewItem.dokumen.judul}
                        nomorDokumen={previewItem.dokumen.nomor_dokumen || undefined}
                        nomorPpl={previewItem.dokumen.nomor_ppl || undefined}
                        size={132}
                        showActions={true}
                      />
                    </div>
                  )}
                </div>

                {/* Dropdown 3: Verifikasi Fisik */}
                <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenModalSections((prev) => ({ ...prev, verifikasi: !prev.verifikasi }))
                    }
                    className="w-full flex items-center justify-between px-3.5 py-2.5 text-left hover:bg-[#F8FAFC] cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#334155]">
                        Verifikasi Fisik
                      </span>
                      {verifiedScans[previewItem.dokumen.kode_arsip.toUpperCase()] && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            verifiedScans[previewItem.dokumen.kode_arsip.toUpperCase()].tanpaFoto
                              ? 'bg-[#FEF3C7] text-[#B45309]'
                              : 'bg-[#E6F4EA] text-[#137333]'
                          }`}
                        >
                          {verifiedScans[previewItem.dokumen.kode_arsip.toUpperCase()].tanpaFoto
                            ? 'Tanpa Foto'
                            : 'Terverifikasi'}
                        </span>
                      )}
                    </div>
                    <ChevronDown
                      className={`h-4 w-4 text-[#64748B] transition-transform ${
                        openModalSections.verifikasi ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {openModalSections.verifikasi && (() => {
                    const isVerificationLocked =
                      previewItem.tahap !== 'siap_verifikasi_inaktif' || !canOperateTerima
                    const canUploadFollowUpPhoto =
                      isVerificationLocked &&
                      previewItem.tahap === 'diterima' &&
                      canOperateTerima &&
                      (draftTanpaFoto || !previewItem.scan_verifikasi?.adaFoto)
                    const hasNewFollowUpPhoto = Boolean(canUploadFollowUpPhoto && draftFotoDataUrl && !draftTanpaFoto)
                    return (
                      <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[#F1F5F9] space-y-3">
                        {!scanMatchedKode && previewItem.tahap === 'siap_verifikasi_inaktif' ? (
                          <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-3 text-[11px] text-[#64748B] space-y-1.5">
                            <p className="font-semibold text-[#334155]">
                              {canOperateTerima
                                ? 'Wajib Scan QR Terlebih Dahulu'
                                : 'Menunggu Verifikasi PIC Arsip Inaktif'}
                            </p>
                            <p>
                              {canOperateTerima ? (
                                <>
                                  Menggunakan <strong>Kamera QR</strong> di halaman Terima Dokumen untuk memindai stiker dan membuka formulir verifikasi berkas ini.
                                </>
                              ) : (
                                'Berkas ini belum dipindai dan diverifikasi oleh PIC Arsip Inaktif.'
                              )}
                            </p>
                          </div>
                        ) : (
                          <>
                            <label
                              className={`flex items-start gap-2 rounded-lg border border-[#DCE3EE] bg-[#F8FAFC] p-2.5 ${
                                isVerificationLocked ? 'cursor-default opacity-85' : 'cursor-pointer'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={draftLengkap}
                                disabled={isVerificationLocked}
                                onChange={(e) => setDraftLengkap(e.target.checked)}
                                className="mt-0.5 h-3.5 w-3.5 accent-[#137333] disabled:cursor-default cursor-pointer"
                              />
                              <span className="text-[11px] font-medium text-[#1F2333] leading-snug">
                                Berkas fisik lengkap ({previewItem.dokumen.jumlah_halaman || 1} lembar) &amp; sesuai isi PDF
                              </span>
                            </label>

                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold text-[#334155]">
                                  Foto Bukti Berkas Fisik
                                </span>
                                {!isVerificationLocked && (
                                  <span className="rounded-full bg-[#FEF2F2] border border-[#FECACA] px-2 py-0.5 text-[10px] font-semibold text-[#DC2626]">
                                    Wajib
                                  </span>
                                )}
                              </div>
                              {(!draftTanpaFoto || canUploadFollowUpPhoto) && (
                                <div className="space-y-2">
                                  {(!isVerificationLocked || canUploadFollowUpPhoto) && (
                                    <div className="grid grid-cols-2 gap-2">
                                      <label className="flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#93C5FD] bg-[#EFF6FF] px-2 py-2 text-[11px] font-semibold text-[#1D4ED8] hover:bg-[#DBEAFE] cursor-pointer">
                                        <ImagePlus className="h-4 w-4 shrink-0" />
                                        <span>{draftFotoDataUrl ? 'Unggah Ulang' : 'Unggah Foto'}</span>
                                        <input
                                          type="file"
                                          accept="image/*"
                                          onChange={(e) => {
                                            if (canUploadFollowUpPhoto) setDraftLengkap(true)
                                            handlePhotoUpload(e)
                                          }}
                                          className="hidden"
                                        />
                                      </label>
                                      <label className="flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-[#93C5FD] bg-[#EFF6FF] px-2 py-2 text-[11px] font-semibold text-[#1D4ED8] hover:bg-[#DBEAFE] cursor-pointer">
                                        <Camera className="h-4 w-4 shrink-0" />
                                        <span>{draftFotoDataUrl ? 'Ambil Ulang' : 'Ambil Foto'}</span>
                                        <span className="rounded bg-white/80 px-1 py-0.5 text-[9px] font-bold text-[#0369A1]">HD · 4K</span>
                                        <input
                                          type="file"
                                          accept="image/*"
                                          capture="environment"
                                          onChange={(e) => {
                                            if (canUploadFollowUpPhoto) setDraftLengkap(true)
                                            handlePhotoUpload(e)
                                          }}
                                          className="hidden"
                                        />
                                      </label>
                                    </div>
                                  )}
                                  {draftFotoDataUrl && (
                                    <div className="relative rounded-lg border border-[#DCE3EE] overflow-hidden bg-white">
                                      <img
                                        src={draftFotoDataUrl}
                                        alt="Bukti foto berkas fisik"
                                        className="w-full h-28 object-cover"
                                      />
                                      <div className="flex items-center justify-between px-2 py-1 bg-[#F8FAFC] border-t border-[#ECEEF5] text-[10px] text-[#475569]">
                                        <span className="truncate">{draftFotoFileName || 'Foto berkas fisik'}</span>
                                        {(!isVerificationLocked || canUploadFollowUpPhoto) && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setDraftFotoDataUrl(undefined)
                                              setDraftFotoFileName(undefined)
                                            }}
                                            className="text-[#D64545] font-semibold hover:underline cursor-pointer"
                                          >
                                            Hapus
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}

                              <label
                                className={`flex items-center gap-2 text-[11px] text-[#92400E] font-medium pt-1 ${
                                  isVerificationLocked ? 'cursor-default opacity-85' : 'cursor-pointer'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={draftTanpaFoto}
                                  disabled={isVerificationLocked}
                                  onChange={(e) => {
                                    const checked = e.target.checked
                                    setDraftTanpaFoto(checked)
                                    if (checked) {
                                      setDraftFotoDataUrl(undefined)
                                      setDraftFotoFileName(undefined)
                                    }
                                  }}
                                  className="h-3.5 w-3.5 accent-[#D97706] disabled:cursor-default cursor-pointer"
                                />
                                <span>Lanjut tanpa foto fisik</span>
                              </label>

                              {draftTanpaFoto && (
                                <div className="rounded-lg border border-[#DCE3EE] bg-white p-2.5 space-y-2">
                                  <span className="text-[11px] font-semibold text-[#334155] block">
                                    Alasan Tanpa Foto
                                  </span>
                                  <textarea
                                    rows={2}
                                    value={draftAlasanTanpaFoto}
                                    readOnly={isVerificationLocked}
                                    disabled={isVerificationLocked}
                                    onChange={(e) => setDraftAlasanTanpaFoto(e.target.value)}
                                    placeholder="Tuliskan alasan tidak menyertakan foto fisik..."
                                    className={`w-full rounded-md border border-[#DCE3EE] p-2 text-[11px] focus:outline-none ${
                                      isVerificationLocked
                                        ? 'bg-[#F8FAFC] text-[#475569] cursor-default'
                                        : 'bg-white text-[#1F2333] focus:border-[#3BA4E8]'
                                    }`}
                                  />
                                  {!isVerificationLocked && (
                                    <p className="text-[10px] text-[#64748B] leading-snug">
                                      Catatan: Jika dokumen fisik tidak ada/hilang, bisa klik <strong>Tolak</strong> / bisa <strong>Simpan</strong>.
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>

                            {isVerificationLocked ? (
                              previewItem.tahap === 'diterima' ? (
                                hasNewFollowUpPhoto ? (
                                  <button
                                    type="button"
                                    disabled={isSavingScan}
                                    onClick={handleSaveScanVerification}
                                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#137333] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0F5C29] disabled:opacity-60 cursor-pointer"
                                  >
                                    {isSavingScan && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                    Simpan Perubahan Foto
                                  </button>
                                ) : (
                                  <div className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#A7F3D0] bg-[#E6F4EA] px-3 py-2 text-xs font-semibold text-[#137333]">
                                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                                    <span>Sudah Diterima &amp; Terverifikasi</span>
                                  </div>
                                )
                              ) : previewItem.tahap === 'ditolak' ? (
                                <div className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FDECEC] px-3 py-2 text-xs font-semibold text-[#D64545]">
                                  <XCircle className="h-4 w-4 shrink-0" />
                                  <span>Berkas Ditolak</span>
                                </div>
                              ) : (
                                <div className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-2 text-xs font-semibold text-[#0369A1]">
                                  <Scan className="h-4 w-4 shrink-0" />
                                  <span>Ter-scan • Menunggu Terima Fisik PIC</span>
                                </div>
                              )
                            ) : (
                              <button
                                type="button"
                                disabled={isSavingScan}
                                onClick={handleSaveScanVerification}
                                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#137333] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0F5C29] disabled:opacity-60 cursor-pointer"
                              >
                                {isSavingScan && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                Simpan Verifikasi Scan
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    )
                  })()}
                </div>
              </div>

              <div className="flex-1 min-h-[220px] bg-[#F1F5F9] p-3 lg:min-h-[360px]">
                <div className="flex h-full flex-col items-center justify-center gap-3 rounded-lg border border-[#DCE3EE] bg-white p-4 text-center lg:hidden">
                  <FileText className="h-8 w-8 text-[#3BA4E8]" />
                  <p className="max-w-xs text-xs text-[#64748B]">
                    Buka dokumen asli di penampil iPhone agar halaman dapat digeser dan diperbesar dengan nyaman.
                  </p>
                  <a
                    href={`/api/dokumen/${previewItem.dokumen.id}/download?preview=true`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3.5 py-2 text-xs font-semibold text-[#0284C7]"
                  >
                    <Eye className="h-4 w-4" /> Buka Dokumen Asli
                  </a>
                </div>
                <iframe
                  src={`/api/dokumen/${previewItem.dokumen.id}/download?preview=true`}
                  title={`Pratinjau ${previewItem.dokumen.judul}`}
                  className="hidden h-full w-full rounded-lg border border-[#DCE3EE] bg-white lg:block"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* POPOVER FILTER HEADER TABEL */}
      {openHeaderFilter && filterPopoverPos && (
        <div
          ref={filterPopoverRef}
          style={{ top: filterPopoverPos.top, left: filterPopoverPos.left }}
          className="fixed z-50 w-56 rounded-xl border border-[#CBD7E3] bg-white p-3 shadow-lg text-xs space-y-2"
        >
          {openHeaderFilter === 'tanggal' && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase text-[#1E3A5F]">Urutkan Tanggal</p>
              <button
                type="button"
                onClick={() => {
                  setBaSortOrder('terbaru')
                  setOpenHeaderFilter(null)
                }}
                className={`w-full text-left px-2.5 py-1.5 rounded-md cursor-pointer ${baSortOrder === 'terbaru' ? 'bg-[#E0F2FE] font-semibold text-[#0369A1]' : 'hover:bg-[#F8FAFC]'
                  }`}
              >
                Terbaru
              </button>
              <button
                type="button"
                onClick={() => {
                  setBaSortOrder('terlama')
                  setOpenHeaderFilter(null)
                }}
                className={`w-full text-left px-2.5 py-1.5 rounded-md cursor-pointer ${baSortOrder === 'terlama' ? 'bg-[#E0F2FE] font-semibold text-[#0369A1]' : 'hover:bg-[#F8FAFC]'
                  }`}
              >
                Terlama
              </button>
            </div>
          )}

          {openHeaderFilter === 'penyerah' && (
            <div className="space-y-1 max-h-60 overflow-y-auto">
              <p className="text-[11px] font-bold uppercase text-[#1E3A5F] mb-1">Filter Penyerah</p>
              <button
                type="button"
                onClick={() => {
                  setBaPenyerahFilter('semua')
                  setOpenHeaderFilter(null)
                }}
                className={`w-full text-left px-2.5 py-1.5 rounded-md cursor-pointer ${baPenyerahFilter === 'semua' ? 'bg-[#E0F2FE] font-semibold text-[#0369A1]' : 'hover:bg-[#F8FAFC]'
                  }`}
              >
                Semua Penyerah
              </button>
              {penyerahOptions.map((nama) => (
                <button
                  key={nama}
                  type="button"
                  onClick={() => {
                    setBaPenyerahFilter(nama)
                    setOpenHeaderFilter(null)
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-md cursor-pointer truncate ${baPenyerahFilter === nama ? 'bg-[#E0F2FE] font-semibold text-[#0369A1]' : 'hover:bg-[#F8FAFC]'
                    }`}
                >
                  {nama}
                </button>
              ))}
            </div>
          )}

          {openHeaderFilter === 'status' && (
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase text-[#1E3A5F] mb-1">Filter Status</p>
              {(
                [
                  { key: 'semua', label: 'Semua Status' },
                  { key: 'menunggu_persetujuan', label: 'Menunggu Persetujuan' },
                  { key: 'menunggu_penerima', label: 'Menunggu Penerima' },
                  { key: 'diterima', label: 'Diterima' },
                  { key: 'ditolak', label: 'Ditolak' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    setBaStatusFilter(opt.key)
                    setOpenHeaderFilter(null)
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-md cursor-pointer ${baStatusFilter === opt.key ? 'bg-[#E0F2FE] font-semibold text-[#0369A1]' : 'hover:bg-[#F8FAFC]'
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

export function TransferArsipView({ mode = 'ba' }: { mode?: 'ba' | 'terima' }) {
  return (
    <AppLayout>
      <Suspense
        fallback={
          <div className="py-20 flex justify-center items-center">
            <Loader2 className="h-8 w-8 animate-spin text-[#3BA4E8]" />
          </div>
        }
      >
        <TransferArsipContent mode={mode} />
      </Suspense>
    </AppLayout>
  )
}

export default function TransferArsipPage() {
  return <TransferArsipView mode="ba" />
}
