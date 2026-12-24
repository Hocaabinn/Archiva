'use client'

import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { AppLayout } from '@/components/layout/app-layout'
import { MiniGlassFolder } from '@/components/ui/glass-folder-cards'
import { FilterKolom } from '@/components/documents/filter-kolom'
import { StampBadge } from '@/components/ui/stamp-badge'
import { createClient } from '@/lib/supabase/client'
import { KodeArsip } from '@/components/documents/kode-arsip'
import { LokasiCascadeSelect, LokasiCascadeValue } from '@/components/documents/lokasi-cascade-select'
import { RekomendasiBoksPicker, type PilihanBoksValue } from '@/components/documents/rekomendasi-boks-picker'
import { DOC_SELECT, mapDocRow, type DocRow, type LokasiNode } from '@/lib/dokumen-register'
import { skorPencarian, SKOR } from '@/lib/pencarian-kode-arsip'
import {
  applyCameraEnhancements,
  getFallbackCameraConstraints,
  getOptimalCameraConstraints,
} from '@/lib/camscanner'
import { openCameraStream, startQrDetectionLoop } from '@/lib/camera-qr'
import { buatPdfDariGambarKamera } from '@/lib/baca-pdf-browser'
import type { DokumenStatus, UserRole } from '@/types'
import {
  Scan,
  Camera,
  Search,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ArrowRight,
  MapPin,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
  QrCode,
  FolderArchive,
  Box,
  Eye,
  UploadCloud,
  FileCheck2,
  FileText,
  FileSpreadsheet,
} from 'lucide-react'

interface ScannedDoc {
  id: string
  kode_arsip: string
  nomor_dokumen?: string
  nomor_ppl?: string
  judul: string
  status: string
  kategori: string
  lokasi_saat_ini: string
  jumlah_halaman?: number
  boks_id?: string | null
  boks_nomor?: string | null
  rak_id?: string | null
  pemegang_id: string
  pemegang_nama: string
  pemegang_email: string
  pemegang_jabatan?: string
  tanggal_dokumen?: string
  barcode_path?: string
}

function formatTanggal(iso: string | null | undefined) {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}

const kolomPenyimpanan = ['Nama Dokumen', 'Lembar', 'Kategori', 'Lokasi Rak', 'Box', 'Status'] as const

function nilaiKolomPenyimpanan(doc: DocRow, kolom: string): string {
  switch (kolom) {
    case 'Nama Dokumen': return doc.judul
    case 'Lembar': return String(doc.jumlah_halaman || 1)
    case 'Kategori': return doc.kategori
    case 'Lokasi Rak': return doc.lokasi_saat_ini || '-'
    case 'Box': return doc.boks_nomor ? `BOX-${doc.boks_nomor}` : '-'
    case 'Status': return doc.status === 'aktif' ? 'Dokumen Aktif' : doc.status === 'inaktif' ? 'Dokumen Inaktif' : doc.status
    default: return ''
  }
}

/**
 * Modul Penyimpanan Dokumen (Terpadu dengan Daftar Dokumen)
 * - Menggunakan satu sumber data/register yang sama (`dokumen`) dengan Daftar Dokumen.
 * - Berfungsi untuk me-browse dokumen yang sudah di-input di Daftar Dokumen serta
 *   menempatkan / memperbarui lokasi fisik Rak & Box (tidak membuat data dokumen baru).
 */
export default function PenyimpananDokumenPage() {
  const [supabase] = useState(() => createClient())

  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [currentUserRole, setCurrentUserRole] = useState<UserRole>('staff')
  const [currentUserUnitId, setCurrentUserUnitId] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'browse' | 'scan'>('browse')

  // Register Dokumen Terpadu (satu sumber data dengan Daftar Dokumen)
  const [documents, setDocuments] = useState<DocRow[]>([])
  const [isLoadingList, setIsLoadingList] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Filter Browse Penyimpanan Dokumen (default: antrean Draft • Menunggu Hardcopy)
  const [searchQuery, setSearchQuery] = useState('')
  const [filterAntrean, setFilterAntrean] = useState<
    'menunggu_hardcopy' | 'hardcopy_tersimpan' | 'semua_fisik' | 'semua_register' | 'digital'
  >('menunggu_hardcopy')
  const [filterTabel, setFilterTabel] = useState<Record<string, string>>({})
  const [urutanTabel, setUrutanTabel] = useState<{ kolom: 'Nama Dokumen' | 'Lembar'; arah: 'asc' | 'desc' } | null>(null)

  // Scanner QR & Penempatan Fisik (Rak & Box) untuk dokumen yang sudah ada
  const [scanCode, setScanCode] = useState('')
  const [showScanBrowse, setShowScanBrowse] = useState(false)
  const [isSearching, setIsSearching] = useState(false)
  const [scannedDoc, setScannedDoc] = useState<ScannedDoc | null>(null)
  const [scanError, setScanError] = useState<string | null>(null)
  const [isCameraActive, setIsCameraActive] = useState(false)
  const [vvBox, setVvBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null)
  const [cameraError, setCameraError] = useState<string | null>(null)

  const [selectedTargetLokasi, setSelectedTargetLokasi] = useState<LokasiCascadeValue | null>(null)
  const [selectedTargetBoks, setSelectedTargetBoks] = useState<PilihanBoksValue | null>(null)
  const [preselectedRakId, setPreselectedRakId] = useState<string>('')
  const [isEditingTargetLokasi, setIsEditingTargetLokasi] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const rakId = params.get('rak_id')
    if (rakId) {
      setPreselectedRakId(rakId)
      setIsEditingTargetLokasi(true)
    }
  }, [])
  const [keterangan, setKeterangan] = useState('')
  const [isSavingHardcopy, setIsSavingHardcopy] = useState(false)
  const [hardcopyPhotos, setHardcopyPhotos] = useState<string[]>([])
  const [isPhotoCamOpen, setIsPhotoCamOpen] = useState(false)
  const [photoCamError, setPhotoCamError] = useState<string | null>(null)
  const photoVideoRef = useRef<HTMLVideoElement | null>(null)
  const photoStreamRef = useRef<MediaStream | null>(null)

  const stopPhotoCamera = useCallback(() => {
    if (photoStreamRef.current) {
      photoStreamRef.current.getTracks().forEach((track) => track.stop())
      photoStreamRef.current = null
    }
    setIsPhotoCamOpen(false)
    setPhotoCamError(null)
  }, [])

  const startPhotoCamera = useCallback(async () => {
    if (photoStreamRef.current) {
      photoStreamRef.current.getTracks().forEach((track) => track.stop())
      photoStreamRef.current = null
    }
    setIsPhotoCamOpen(true)
    setPhotoCamError(null)
    try {
      const stream = await openCameraStream([
        getOptimalCameraConstraints(),
        getFallbackCameraConstraints(),
      ])
      photoStreamRef.current = stream
      await applyCameraEnhancements(stream)
      if (photoVideoRef.current) {
        photoVideoRef.current.srcObject = stream
        photoVideoRef.current.play().catch(() => { })
      }
    } catch (err: unknown) {
      stopPhotoCamera()
      setPhotoCamError(err instanceof Error ? err.message : 'Gagal mengakses kamera perangkat.')
    }
  }, [stopPhotoCamera])

  const MAX_HARDCOPY_PHOTOS = 3

  const capture4kPhoto = () => {
    if (hardcopyPhotos.length >= MAX_HARDCOPY_PHOTOS) return
    const video = photoVideoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92)
    setHardcopyPhotos((prev) => (prev.length >= MAX_HARDCOPY_PHOTOS ? prev : [...prev, dataUrl]))
  }

  useEffect(() => {
    return () => {
      if (photoStreamRef.current) {
        photoStreamRef.current.getTracks().forEach((track) => track.stop())
      }
    }
  }, [])

  // Toast / Feedback
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const scanInputRef = useRef<HTMLInputElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const stopQrLoopRef = useRef<(() => void) | null>(null)

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text })
    setTimeout(() => setToast(null), 6000)
  }, [])

  const isPicInaktif = currentUserRole === 'pic_inaktif'

  const bolehLihatInaktif =
    currentUserRole === 'pic_inaktif' ||
    currentUserRole === 'atasan_inaktif' ||
    currentUserRole === 'superadmin'

  // 1. Muat register dokumen terpadu (sumber data tunggal yang sama dengan Daftar Dokumen)
  const loadDocuments = useCallback(
    async (roleParam?: UserRole, unitIdParam?: string | null, userIdParam?: string | null) => {
      setIsLoadingList(true)
      setLoadError(null)
      try {
        const activeRole = roleParam || currentUserRole
        const activeUnitId = unitIdParam !== undefined ? unitIdParam : currentUserUnitId
        const activeUserId = userIdParam !== undefined ? userIdParam : currentUserId

        let query = supabase
          .from('dokumen')
          .select(DOC_SELECT)
          .order('created_at', { ascending: false })

        if ((activeRole === 'atasan_aktif' || activeRole === 'pic_aktif') && activeUnitId) {
          if (activeUserId) {
            query = query.or(`unit_id.eq.${activeUnitId},pemilik_id.eq.${activeUserId}`)
          } else {
            query = query.eq('unit_id', activeUnitId)
          }
        }

        const [{ data, error }, lokasiRes] = await Promise.all([
          query,
          fetch('/api/lokasi')
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
        ])

        if (error) throw error

        const lokasiMap = new Map<string, LokasiNode>()
        const rawLok: LokasiNode[] = lokasiRes?.allRaw || lokasiRes?.raw || []
        rawLok.forEach((l) => {
          if (l?.id) lokasiMap.set(l.id, l)
        })

        const rows = (data || []).map((row) => mapDocRow(row, lokasiMap))
        setDocuments(rows)
      } catch (err) {
        console.error('Gagal memuat register penyimpanan dokumen:', err)
        setLoadError(err instanceof Error ? err.message : 'Gagal memuat daftar dokumen.')
      } finally {
        setIsLoadingList(false)
      }
    },
    [supabase, currentUserRole, currentUserUnitId, currentUserId]
  )

  // Inisialisasi user & langsung muat register dokumen
  useEffect(() => {
    let active = true
    async function init() {
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!active) return

      if (!user) {
        setIsLoadingList(false)
        setLoadError('Sesi tidak ditemukan. Silakan masuk terlebih dahulu.')
        return
      }

      setCurrentUserId(user.id)
      const { data: prof } = await supabase
        .from('profiles')
        .select('id, role, unit_id')
        .eq('id', user.id)
        .single()

      if (!active) return

      const resolvedRole = (prof?.role as UserRole) || 'staff'
      const resolvedUnitId = prof?.unit_id || null
      setCurrentUserRole(resolvedRole)
      setCurrentUserUnitId(resolvedUnitId)
      if (resolvedRole === 'pic_inaktif') {
        setFilterAntrean('semua_register')
      }

      await loadDocuments(resolvedRole, resolvedUnitId, user.id)
    }

    init()
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase])

  // Datang dari detail dokumen (?kode=...): langsung ke tab pindai
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('kode')) {
      setActiveTab('scan')
    }
  }, [])

  // Fokuskan input scanner USB otomatis saat tab Pindai aktif
  useEffect(() => {
    if (activeTab === 'scan' && scanInputRef.current) {
      scanInputRef.current.focus()
    }
  }, [activeTab])

  // 2. Cari / Scan Dokumen yang sudah terdaftar di Daftar Dokumen
  const handleSearchCode = useCallback(
    async (codeToSearch?: string) => {
      const code = (codeToSearch || scanCode).trim()
      if (!code) return

      setIsSearching(true)
      setScanError(null)
      setScannedDoc(null)

      try {
        const res = await fetch(`/api/serah-terima/scan?code=${encodeURIComponent(code)}`)
        const result = await res.json()

        if (!res.ok) {
          setScanError(result.error || 'Dokumen tidak ditemukan atau belum berstatus Aktif.')
          return
        }

        const docScanned: ScannedDoc = result.dokumen
        setScannedDoc(docScanned)
        setSelectedTargetLokasi(null)
        setSelectedTargetBoks(null)
        // Jika saat upload sudah ditetapkan Rak & Boks, langsung tampilkan target boks tanpa perlu pilih ulang
        setIsEditingTargetLokasi(!(docScanned.rak_id && docScanned.boks_id))
        setKeterangan('')
      } catch {
        setScanError('Terjadi kesalahan jaringan saat memindai kode dokumen.')
      } finally {
        setIsSearching(false)
      }
    },
    [scanCode]
  )

  const handleSearchCodeRef = useRef(handleSearchCode)
  useEffect(() => {
    handleSearchCodeRef.current = handleSearchCode
  }, [handleSearchCode])

  // Deep-link /serah-terima?kode=...
  useEffect(() => {
    const kode = new URLSearchParams(window.location.search).get('kode')?.trim()
    if (kode) {
      setScanCode(kode)
      handleSearchCodeRef.current(kode)
    }
  }, [])

  // Pilih langsung dokumen dari tabel Browse untuk diatur / dikonfirmasi penyimpanan fisiknya
  const handleSelectDocForStorage = (doc: DocRow) => {
    setScanError(null)
    setScanCode(doc.kode_arsip)
    setShowScanBrowse(false)
    setSelectedTargetLokasi(null)
    setSelectedTargetBoks(null)
    setIsEditingTargetLokasi(!(doc.rak_id && doc.boks_id))
    setKeterangan('')
    setScannedDoc({
      id: doc.id,
      kode_arsip: doc.kode_arsip,
      nomor_dokumen: doc.nomor_dokumen,
      nomor_ppl: doc.nomor_ppl,
      judul: doc.judul,
      status: doc.status,
      kategori: doc.kategori,
      lokasi_saat_ini: doc.lokasi_saat_ini,
      jumlah_halaman: doc.jumlah_halaman || 1,
      boks_id: doc.boks_id || null,
      boks_nomor: doc.boks_nomor || null,
      rak_id: doc.rak_id || null,
      pemegang_id: doc.pemegang_saat_ini || doc.pemilik_id,
      pemegang_nama: doc.pemegang_nama || 'PIC Unit',
      pemegang_email: '',
      tanggal_dokumen: doc.tanggal_dokumen,
    })
    setActiveTab('scan')
  }

  // Kamera Full-Screen khusus Scan QR (tanpa mode buat dokumen baru)
  useEffect(() => {
    if (!isCameraActive) {
      setVvBox(null)
      return
    }
    const html = document.documentElement
    const body = document.body
    const prevBodyOverflow = body.style.overflow
    const prevHtmlOverscroll = html.style.overscrollBehavior
    const prevBodyOverscroll = body.style.overscrollBehavior
    const prevHtmlBg = html.style.backgroundColor

    body.style.overflow = 'hidden'
    html.style.overscrollBehavior = 'none'
    body.style.overscrollBehavior = 'none'
    html.style.backgroundColor = '#020617'

    const syncVisualViewport = () => {
      const vv = window.visualViewport
      if (vv) {
        setVvBox({
          top: Math.round(vv.offsetTop),
          left: Math.round(vv.offsetLeft),
          width: Math.round(vv.width),
          height: Math.round(vv.height),
        })
      } else {
        setVvBox({
          top: 0,
          left: 0,
          width: window.innerWidth,
          height: window.innerHeight,
        })
      }
    }
    syncVisualViewport()

    const vv = window.visualViewport
    vv?.addEventListener('resize', syncVisualViewport)
    vv?.addEventListener('scroll', syncVisualViewport)
    window.addEventListener('resize', syncVisualViewport)

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') stopCamera()
    }
    window.addEventListener('keydown', onKeyDown)

    return () => {
      body.style.overflow = prevBodyOverflow
      html.style.overscrollBehavior = prevHtmlOverscroll
      body.style.overscrollBehavior = prevBodyOverscroll
      html.style.backgroundColor = prevHtmlBg
      vv?.removeEventListener('resize', syncVisualViewport)
      vv?.removeEventListener('scroll', syncVisualViewport)
      window.removeEventListener('resize', syncVisualViewport)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [isCameraActive])

  useEffect(() => {
    return () => {
      stopQrLoopRef.current?.()
      stopQrLoopRef.current = null
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop())
        streamRef.current = null
      }
    }
  }, [])

  const stopCamera = () => {
    stopQrLoopRef.current?.()
    stopQrLoopRef.current = null
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    setIsCameraActive(false)
  }

  const startCamera = async () => {
    stopQrLoopRef.current?.()
    stopQrLoopRef.current = null
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    setIsCameraActive(true)
    setCameraError(null)
    try {
      const stream = await openCameraStream([
        getOptimalCameraConstraints(),
        getFallbackCameraConstraints(),
      ])
      streamRef.current = stream
      await applyCameraEnhancements(stream)
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        videoRef.current.play().catch(() => { })
      }

      stopQrLoopRef.current = startQrDetectionLoop({
        videoRef,
        streamRef,
        onDetected: (value) => {
          stopCamera()
          setScanCode(value)
          handleSearchCodeRef.current(value)
        },
      })
    } catch (err: unknown) {
      console.warn('Gagal membuka kamera:', err)
      stopCamera()
      const msg = err instanceof Error ? err.message : 'Kamera tidak dapat diakses'
      setCameraError(
        `Tidak dapat mengakses kamera: ${msg}. Anda tetap dapat memasukkan kode secara manual atau memakai alat pemindai barcode.`
      )
    }
  }

  // Simpan / perbarui penempatan fisik (Hardcopy ke Rak & Box) untuk dokumen yang sudah ada
  const handleSubmitHardcopy = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!scannedDoc) return

    const pakaiRencanaUpload = !isEditingTargetLokasi && Boolean(scannedDoc.rak_id && scannedDoc.boks_id)

    if (!pakaiRencanaUpload && !selectedTargetLokasi?.rakId) {
      setScanError('Pilih lokasi penyimpanan (Gedung > Ruangan > Rak) terlebih dahulu.')
      return
    }

    setIsSavingHardcopy(true)
    setScanError(null)
    try {
      const payload = pakaiRencanaUpload
        ? {
          rak_id: scannedDoc.rak_id,
          boks_id: scannedDoc.boks_id,
          mode_boks: 'boks_lama',
          lokasi_label: scannedDoc.lokasi_saat_ini,
          catatan: keterangan.trim(),
        }
        : {
          rak_id: selectedTargetLokasi!.rakId,
          lokasi_label: selectedTargetLokasi!.lokasiString,
          boks_id: selectedTargetBoks?.boksId || '',
          mode_boks: selectedTargetBoks?.mode || 'otomatis',
          catatan: keterangan.trim(),
        }

      let res: Response
      if (!isPicInaktif && hardcopyPhotos.length > 0) {
        const namaPdf = `hardcopy_${scannedDoc.kode_arsip.replace(/[^a-zA-Z0-9_-]/g, '')}_${Date.now()}.pdf`
        const pdfFile = await buatPdfDariGambarKamera(hardcopyPhotos, namaPdf)
        const fd = new FormData()
        fd.append('rak_id', String(payload.rak_id || ''))
        fd.append('boks_id', String(payload.boks_id || ''))
        fd.append('mode_boks', String(payload.mode_boks || 'otomatis'))
        fd.append('lokasi_label', String(payload.lokasi_label || ''))
        fd.append('catatan', String(payload.catatan || ''))
        fd.append('jumlah_halaman', String(hardcopyPhotos.length))
        fd.append('file', pdfFile)
        res = await fetch(`/api/dokumen/${scannedDoc.id}/simpan-fisik`, {
          method: 'POST',
          body: fd,
        })
      } else {
        res = await fetch(`/api/dokumen/${scannedDoc.id}/simpan-fisik`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
      }
      const json = await res.json()
      if (!res.ok) {
        setScanError(json.error || 'Gagal mencatat penyimpanan hardcopy.')
        return
      }

      showToast(
        'success',
        json.message || 'Lokasi penyimpanan fisik (Hardcopy) berhasil diperbarui pada register dokumen.'
      )
      setScannedDoc(null)
      setScanCode('')
      setHardcopyPhotos([])
      setSelectedTargetLokasi(null)
      setSelectedTargetBoks(null)
      setIsEditingTargetLokasi(false)
      setKeterangan('')
      await loadDocuments()
      setActiveTab('browse')
    } catch {
      setScanError('Terjadi kesalahan jaringan saat menyimpan lokasi fisik dokumen.')
    } finally {
      setIsSavingHardcopy(false)
    }
  }

  // Filter daftar dokumen terpadu
  const visibleDocuments = useMemo(
    () =>
      isPicInaktif
        ? documents.filter((d) => d.status === 'inaktif')
        : bolehLihatInaktif
          ? documents
          : documents.filter((d) => d.status !== 'inaktif'),
    [documents, bolehLihatInaktif, isPicInaktif]
  )

  const counts = useMemo(() => {
    const menungguHardcopy = visibleDocuments.filter((d) => d.status === 'menunggu_persetujuan').length
    const hardcopyTersimpan = visibleDocuments.filter((d) => d.status === 'aktif' && d.isHardcopy).length
    const dokumenDigital = visibleDocuments.filter((d) => d.status === 'aktif' && !d.isHardcopy).length
    const inaktifTotal = visibleDocuments.filter((d) => d.status === 'inaktif').length
    const inaktifBerbox = visibleDocuments.filter((d) => d.status === 'inaktif' && Boolean(d.boks_id)).length
    const inaktifTanpaBox = inaktifTotal - inaktifBerbox
    return { menungguHardcopy, hardcopyTersimpan, dokumenDigital, inaktifTotal, inaktifBerbox, inaktifTanpaBox }
  }, [visibleDocuments])

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim()
    const hasil = visibleDocuments.filter((doc) => {
      if (isPicInaktif) {
        if (filterAntrean === 'hardcopy_tersimpan' && !doc.boks_id) return false
        if (filterAntrean === 'menunggu_hardcopy' && Boolean(doc.boks_id)) return false
      } else {
        if (filterAntrean === 'menunggu_hardcopy' && doc.status !== 'menunggu_persetujuan') return false
        if (filterAntrean === 'hardcopy_tersimpan' && !(doc.status === 'aktif' && doc.isHardcopy)) return false
        if (filterAntrean === 'digital' && !(doc.status === 'aktif' && !doc.isHardcopy)) return false
        if (
          filterAntrean === 'semua_fisik' &&
          doc.status !== 'menunggu_persetujuan' &&
          !(doc.status === 'aktif' && doc.isHardcopy)
        ) {
          return false
        }
      }
      if (Object.entries(filterTabel).some(([kolom, nilai]) => nilai && nilaiKolomPenyimpanan(doc, kolom) !== nilai)) return false
      if (q) {
        const skor = skorPencarian(q, doc)
        const qLower = q.toLowerCase()
        const cocokLokasiAtauBox =
          doc.lokasi_saat_ini.toLowerCase().includes(qLower) ||
          (doc.boks_nomor ? `box-${doc.boks_nomor}`.toLowerCase().includes(qLower) : false) ||
          doc.kategori.toLowerCase().includes(qLower)
        if (skor === SKOR.TIDAK_COCOK && !cocokLokasiAtauBox) return false
      }
      return true
    })
    if (urutanTabel) {
      const { kolom, arah } = urutanTabel
      hasil.sort((a, b) => {
        const perbandingan = kolom === 'Lembar'
          ? (a.jumlah_halaman || 1) - (b.jumlah_halaman || 1)
          : a.judul.localeCompare(b.judul, 'id', { sensitivity: 'base' })
        return arah === 'asc' ? perbandingan : -perbandingan
      })
    }
    return hasil
  }, [visibleDocuments, searchQuery, filterAntrean, filterTabel, urutanTabel, isPicInaktif])

  // Live browse Daftar Dokumen saat user mengetik di kotak cari/pilih dokumen
  const scanBrowseResults = useMemo(() => {
    const kandidat = visibleDocuments.filter((doc) =>
      isPicInaktif
        ? doc.status === 'inaktif'
        : doc.status !== 'inaktif' && doc.status !== 'dibatalkan'
    )
    const q = scanCode.trim()
    const cocok = q
      ? kandidat.filter((doc) => {
        const skor = skorPencarian(q, doc)
        const qLower = q.toLowerCase()
        const cocokLain =
          doc.lokasi_saat_ini.toLowerCase().includes(qLower) ||
          (doc.boks_nomor ? `box-${doc.boks_nomor}`.toLowerCase().includes(qLower) : false)
        return skor !== SKOR.TIDAK_COCOK || cocokLain
      })
      : kandidat.filter((doc) => doc.status === 'menunggu_persetujuan')

    return [...cocok]
      .sort((a, b) => {
        const aDraft = a.status === 'menunggu_persetujuan' ? 0 : 1
        const bDraft = b.status === 'menunggu_persetujuan' ? 0 : 1
        return aDraft - bDraft
      })
      .slice(0, 6)
  }, [visibleDocuments, scanCode])

  const canPlacePhysical = ['pic_aktif', 'pic_inaktif', 'superadmin'].includes(currentUserRole)

  return (
    <AppLayout>
      <div className="mx-auto max-w-7xl flex flex-col gap-4 lg:h-[calc(100vh-7.5rem)]">
        <div className="shrink-0 space-y-4">
          {/* Toast Notifikasi */}
          {toast && (
            <div
              className={`flex items-center justify-between gap-4 rounded-xl border p-4 shadow-md transition-all ${toast.type === 'success'
                  ? 'border-[#2F9E5B]/30 bg-[#E7F6EC] text-[#1E6B3E]'
                  : 'border-[#D64545]/30 bg-[#FDECEC] text-[#A82828]'
                }`}
            >
              <div className="flex items-center gap-3">
                {toast.type === 'success' ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-[#2F9E5B]" />
                ) : (
                  <AlertTriangle className="h-5 w-5 shrink-0 text-[#D64545]" />
                )}
                <p className="text-sm font-medium">{toast.text}</p>
              </div>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="rounded-md p-1 hover:bg-black/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Header Halaman */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-serif font-bold tracking-tight text-[#111827] sm:text-3xl">
                Penyimpanan Dokumen
              </h1>
              <p className="mt-1 text-sm text-[#4B5E76]">
                {isPicInaktif ? (
                  <>
                    Mengelola penempatan lokasi <strong>Rak &amp; Box</strong> untuk arsip <strong>Inaktif</strong> hasil transfer dari Unit Pengolah (tanpa upload atau pindai dokumen baru).
                  </>
                ) : (
                  <>
                    Mengambil langsung dari register <strong>Daftar Dokumen</strong> untuk menyimpan berkas fisik yang berstatus <strong>Draft &bull; Menunggu Hardcopy</strong> ke Rak &amp; Box.
                  </>
                )}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
              {currentUserRole === 'pic_aktif' && (
                <Link
                  href="/dokumen/upload"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3.5 py-2 text-xs font-semibold text-[#0284C7] hover:bg-[#E0F2FE] transition-colors"
                >
                  <UploadCloud className="h-3.5 w-3.5 shrink-0" />
                  <span>Input di Daftar Dokumen</span>
                </Link>
              )}
              <button
                type="button"
                onClick={() => loadDocuments()}
                className="inline-flex items-center gap-2 rounded-lg border border-[#CBD7E3] bg-white px-3.5 py-2 text-xs font-medium text-[#1E3A5F] shadow-2xs hover:bg-[#F8FAFC] cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${isLoadingList ? 'animate-spin' : ''}`} />
                <span>Segarkan Data</span>
              </button>
            </div>
          </div>

          {/* Kartu Ringkasan 3 Kondisi Dokumen (Klik untuk filter cepat) */}
          {isPicInaktif ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => {
                  setFilterAntrean('semua_register')
                  setActiveTab('browse')
                }}
                className={`text-left rounded-xl border p-4 shadow-2xs flex items-center justify-between transition-all cursor-pointer ${filterAntrean === 'semua_register'
                    ? 'border-[#0284C7] bg-[#F0F9FF] ring-1 ring-[#0284C7]/30'
                    : 'border-[#CBD7E3] bg-white hover:bg-[#F0F9FF]/40'
                  }`}
              >
                <div>
                  <p className="text-xs font-medium text-[#0369A1]">Total Arsip Inaktif</p>
                  <p className="text-[11px] text-[#0284C7]/80">Hasil transfer dari Unit Pengolah</p>
                  <p className="mt-1 text-2xl font-bold text-[#0369A1]">{counts.inaktifTotal}</p>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E0F2FE] text-[#0284C7]">
                  <FolderArchive className="h-5 w-5" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setFilterAntrean('hardcopy_tersimpan')
                  setActiveTab('browse')
                }}
                className={`text-left rounded-xl border p-4 shadow-2xs flex items-center justify-between transition-all cursor-pointer ${filterAntrean === 'hardcopy_tersimpan'
                    ? 'border-[#2F9E5B] bg-[#ECFDF5] ring-1 ring-[#2F9E5B]/30'
                    : 'border-[#CBD7E3] bg-white hover:bg-[#ECFDF5]/40'
                  }`}
              >
                <div>
                  <p className="text-xs font-medium text-[#065F46]">Sudah di Rak &amp; Box</p>
                  <p className="text-[11px] text-[#1E6B3E]/80">Tersimpan di Gudang Inaktif</p>
                  <p className="mt-1 text-2xl font-bold text-[#1E6B3E]">{counts.inaktifBerbox}</p>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E7F6EC] text-[#2F9E5B]">
                  <FileCheck2 className="h-5 w-5" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setFilterAntrean('menunggu_hardcopy')
                  setActiveTab('browse')
                }}
                className={`text-left rounded-xl border p-4 shadow-2xs flex items-center justify-between transition-all cursor-pointer ${filterAntrean === 'menunggu_hardcopy'
                    ? 'border-[#D97706] bg-[#FFFBEB] ring-1 ring-[#D97706]/30'
                    : 'border-[#CBD7E3] bg-white hover:bg-[#FFFBEB]/40'
                  }`}
              >
                <div>
                  <p className="text-xs font-medium text-[#92400E]">Belum Ada Box</p>
                  <p className="text-[11px] text-[#B45309]/80">Perlu penempatan Rak/Box</p>
                  <p className="mt-1 text-2xl font-bold text-[#B45309]">{counts.inaktifTanpaBox}</p>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFF4DE] text-[#D97706]">
                  <Box className="h-5 w-5" />
                </span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => {
                  setFilterAntrean('menunggu_hardcopy')
                  setActiveTab('browse')
                }}
                className={`text-left rounded-xl border p-4 shadow-2xs flex items-center justify-between transition-all cursor-pointer ${filterAntrean === 'menunggu_hardcopy'
                    ? 'border-[#7E3FBF] bg-[#F8F4FE] ring-1 ring-[#7E3FBF]/30'
                    : 'border-[#CBD7E3] bg-white hover:bg-[#F8F4FE]/50'
                  }`}
              >
                <div>
                  <p className="text-xs font-medium text-[#6B21A8]">Draft &bull; Menunggu Hardcopy</p>
                  <p className="text-[11px] text-[#7E3FBF]/80">Antrean fisik belum masuk Rak/Box</p>
                  <p className="mt-1 text-2xl font-bold text-[#7E3FBF]">{counts.menungguHardcopy}</p>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F3E8FD] text-[#7E3FBF]">
                  <Box className="h-5 w-5" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setFilterAntrean('hardcopy_tersimpan')
                  setActiveTab('browse')
                }}
                className={`text-left rounded-xl border p-4 shadow-2xs flex items-center justify-between transition-all cursor-pointer ${filterAntrean === 'hardcopy_tersimpan'
                    ? 'border-[#2F9E5B] bg-[#ECFDF5] ring-1 ring-[#2F9E5B]/30'
                    : 'border-[#CBD7E3] bg-white hover:bg-[#ECFDF5]/40'
                  }`}
              >
                <div>
                  <p className="text-xs font-medium text-[#065F46]">Dokumen Aktif &amp; Ada Hardcopy</p>
                  <p className="text-[11px] text-[#1E6B3E]/80">Fisik sudah tersimpan di Rak/Box</p>
                  <p className="mt-1 text-2xl font-bold text-[#1E6B3E]">{counts.hardcopyTersimpan}</p>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E7F6EC] text-[#2F9E5B]">
                  <FileCheck2 className="h-5 w-5" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setFilterAntrean('digital')
                  setActiveTab('browse')
                }}
                className={`text-left rounded-xl border p-4 shadow-2xs flex items-center justify-between transition-all cursor-pointer ${filterAntrean === 'digital'
                    ? 'border-[#0284C7] bg-[#F0F9FF] ring-1 ring-[#0284C7]/30'
                    : 'border-[#CBD7E3] bg-white hover:bg-[#F0F9FF]/40'
                  }`}
              >
                <div>
                  <p className="text-xs font-medium text-[#0369A1]">Dokumen Aktif • Digital</p>
                  <p className="text-[11px] text-[#0284C7]/80">PDF digital tanpa berkas fisik</p>
                  <p className="mt-1 text-2xl font-bold text-[#0369A1]">{counts.dokumenDigital}</p>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E0F2FE] text-[#0284C7]">
                  <FileText className="h-5 w-5" />
                </span>
              </button>
            </div>
          )}

          {/* Tab Navigasi */}
          <div className="flex border-b border-[#CBD7E3]">
            <button
              type="button"
              onClick={() => setActiveTab('browse')}
              className={`flex flex-1 sm:flex-none items-center justify-center sm:justify-start gap-2 border-b-2 px-3 py-2.5 sm:px-5 sm:py-3 text-[11px] sm:text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer ${activeTab === 'browse'
                  ? 'border-[#1E3A5F] text-[#1E3A5F]'
                  : 'border-transparent text-[#64748B] hover:text-[#1E3A5F]'
                }`}
            >
              <FolderArchive className="h-4 w-4" />
              <span>{isPicInaktif ? 'Browse Penyimpanan Arsip Inaktif' : 'Browse Penyimpanan Dokumen'}</span>
              {(isPicInaktif ? counts.inaktifTanpaBox : counts.menungguHardcopy) > 0 && (
                <span
                  className="rounded-full bg-[#D97706] px-2 py-0.5 text-[10px] font-bold text-white"
                  title={isPicInaktif ? 'Arsip Inaktif Belum Ada Box' : 'Antrean Draft • Menunggu Hardcopy'}
                >
                  {isPicInaktif ? counts.inaktifTanpaBox : counts.menungguHardcopy}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('scan')}
              className={`flex flex-1 sm:flex-none items-center justify-center sm:justify-start gap-2 border-b-2 px-3 py-2.5 sm:px-5 sm:py-3 text-[11px] sm:text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer ${activeTab === 'scan'
                  ? 'border-[#1E3A5F] text-[#1E3A5F]'
                  : 'border-transparent text-[#64748B] hover:text-[#1E3A5F]'
                }`}
            >
              <Box className="h-4 w-4" />
              <span>{isPicInaktif ? 'Atur Lokasi Rak & Box Inaktif' : 'Konfirmasi Simpan Fisik & Lokasi Box'}</span>
            </button>
          </div>
        </div>

        {/* Konten Tab (scroll independen hanya di desktop agar tidak terjepit di HP) */}
        <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:pr-0.5 space-y-4">
          {/* ======================================================== */}
          {/* TAB 1: BROWSE PENYIMPANAN DOKUMEN (SUMBER DATA TUNGGAL)  */}
          {/* ======================================================== */}
          {activeTab === 'browse' && (
            <div className="rounded-xl border border-[#CBD7E3] bg-white shadow-xs overflow-hidden">
              {/* Toolbar Pencarian & Filter */}
              <div className="border-b border-[#E2E8F0] p-4 sm:p-5 space-y-3 bg-[#F8FAFC]/60">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari kode arsip, no. payment (PPL), judul, lokasi rak, atau nomor box..."
                      className="w-full h-10 rounded-lg border border-[#CBD7E3] bg-white pl-10 pr-9 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#1E3A5F] focus:outline-none focus:ring-1 focus:ring-[#1E3A5F]"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#111827]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <button type="button" onClick={async () => {
                    try {
                      const { default: writeXlsxFile } = await import('write-excel-file/browser')
                      const judul = ['No.', 'Nomor Payment', 'Doc Voucher', 'Tanggal Dokumen', 'Nama Dokumen', 'Lembar', 'Kategori', 'Lokasi Rak', 'Box', 'Status']
                      const lebar = [6, 18, 18, 18, 40, 10, 18, 48, 16, 24]
                      const garis = { borderStyle: 'thin' as const, borderColor: '#CBD5E1', wrap: true }
                      const baris = filteredDocuments.map((doc, index) => {
                        const bagian = doc.kode_arsip.split('_')
                        return [
                          index + 1, bagian.length === 4 ? bagian[2] : (doc.nomor_ppl || doc.kode_arsip),
                          bagian.length === 4 ? bagian[3] : (doc.nomor_dokumen || '-'),
                          formatTanggal(doc.tanggal_dokumen), doc.judul, doc.jumlah_halaman || 1,
                          doc.kategori, doc.lokasi_saat_ini || '-', doc.boks_nomor ? `BOX-${doc.boks_nomor}` : '-',
                          doc.status === 'aktif' ? 'Dokumen Aktif' : doc.status === 'inaktif' ? 'Dokumen Inaktif' : doc.status,
                        ].map((value) => ({ ...garis, type: typeof value === 'number' ? Number : String, value, alignVertical: 'top' as const }))
                      })
                      await writeXlsxFile([
                        judul.map((value) => ({ ...garis, type: String, value, fontWeight: 'bold' as const, backgroundColor: '#DBEAFE', align: 'center' as const })),
                        ...baris,
                      ], { columns: lebar.map((width) => ({ width })), sheet: 'Penyimpanan Dokumen', stickyRowsCount: 1, orientation: 'landscape' })
                        .toFile(`penyimpanan-dokumen-${new Date().toISOString().slice(0, 10)}.xlsx`)
                      showToast('success', `Berhasil mengunduh ${filteredDocuments.length} dokumen.`)
                    } catch {
                      showToast('error', 'Gagal mengunduh Excel penyimpanan dokumen.')
                    }
                  }} disabled={filteredDocuments.length === 0} className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#A7E8C2] bg-[#E8F8EF] px-3 text-xs font-semibold text-[#137333] hover:bg-[#D7F3E3] disabled:opacity-50">
                    <FileSpreadsheet className="h-4 w-4" /> Download Excel
                  </button>
                </div>
              </div>

              {loadError ? (
                <div className="p-6">
                  <div className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] p-4 text-xs text-[#B42318] flex items-start gap-2.5">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{loadError}</span>
                  </div>
                </div>
              ) : isLoadingList ? (
                <div className="flex flex-col items-center justify-center gap-2.5 py-16 text-xs text-[#64748B]">
                  <Loader2 className="h-7 w-7 animate-spin text-[#3BA4E8]" />
                  <span>Memuat register dokumen...</span>
                </div>
              ) : filteredDocuments.length === 0 ? (
                <div className="p-12 text-center text-xs text-[#64748B] space-y-2">
                  <FolderArchive className="mx-auto h-10 w-10 text-[#94A3B8] stroke-1" />
                  <p className="font-semibold text-[#111827]">
                    {filterAntrean === 'digital'
                      ? 'Tidak ada dokumen aktif digital.'
                      : filterAntrean === 'menunggu_hardcopy'
                        ? 'Tidak ada dokumen yang menunggu penyimpanan fisik.'
                        : 'Tidak ada dokumen yang cocok dengan pencarian atau filter.'}
                  </p>
                  <p>
                    {filterAntrean === 'digital'
                      ? 'Dokumen digital yang aktif akan muncul di sini setelah diunggah.'
                      : 'Coba ubah pencarian atau filter untuk melihat dokumen lain.'}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[#CBD7E3] bg-[#F8FAFC] text-[#1E3A5F] font-semibold uppercase tracking-wider text-[11px]">
                        <th className="py-3 px-3 w-12 text-center whitespace-nowrap">No.</th>
                        <th className="py-3 px-3 whitespace-nowrap">Nomor Payment</th>
                        <th className="py-3 px-3 whitespace-nowrap">Doc Voucher</th>
                        <th className="py-3 px-3 whitespace-nowrap">Tanggal Dokumen</th>
                        {kolomPenyimpanan.map((kolom) => (
                          <th key={kolom} className="py-3 px-3 whitespace-nowrap">
                            <FilterKolom label={kolom} aktif={Boolean(filterTabel[kolom]) || urutanTabel?.kolom === kolom}>
                              {(kolom === 'Nama Dokumen' || kolom === 'Lembar') && (
                                <select aria-label={`Urutkan ${kolom}`} value={urutanTabel?.kolom === kolom ? urutanTabel.arah : ''} onChange={(event) => setUrutanTabel(event.target.value ? { kolom, arah: event.target.value as 'asc' | 'desc' } : null)} className="mb-2 w-full rounded border border-[#CBD7E3] bg-white p-2 text-sm normal-case tracking-normal">
                                  <option value="">Urutan awal</option>
                                  <option value="asc">{kolom === 'Nama Dokumen' ? 'A–Z' : 'Lembar tersedikit'}</option>
                                  <option value="desc">{kolom === 'Nama Dokumen' ? 'Z–A' : 'Lembar terbanyak'}</option>
                                </select>
                              )}
                              <select aria-label={`Filter ${kolom}`} value={filterTabel[kolom] || ''} onChange={(event) => setFilterTabel((prev) => ({ ...prev, [kolom]: event.target.value }))} className="w-full rounded border border-[#CBD7E3] bg-white p-2 text-sm normal-case tracking-normal">
                                <option value="">Semua</option>
                                {Array.from(new Set(visibleDocuments.map((doc) => nilaiKolomPenyimpanan(doc, kolom)))).sort((a, b) => a.localeCompare(b, 'id', { numeric: true })).map((nilai) => <option key={nilai} value={nilai}>{nilai}</option>)}
                              </select>
                            </FilterKolom>
                          </th>
                        ))}
                        <th className="py-3 px-3 text-right whitespace-nowrap">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {filteredDocuments.map((doc, idx) => {
                        const parts = (doc.kode_arsip || '').split('_')
                        const noPayment = parts.length === 4 ? parts[2] : (doc.nomor_ppl || doc.kode_arsip || '-')
                        const docVoucher = parts.length === 4 ? parts[3] : (doc.nomor_dokumen || '-')
                        return (
                        <tr key={doc.id} className="group hover:bg-[#F8FAFC]">
                          <td className="py-3 px-3 text-center font-medium text-[#64748B] whitespace-nowrap">
                            {idx + 1}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap font-mono font-bold text-[#1E3A5F]">
                            {noPayment}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap font-mono text-[#4B5E76]">
                            {docVoucher}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap font-mono text-[#4B5E76]">
                            {formatTanggal(doc.tanggal_dokumen)}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-2.5">
                              <MiniGlassFolder kategori={doc.kategori} status={doc.status} />
                              <Link href={`/dokumen/${doc.id}`} className="font-semibold text-[#1E3A5F] hover:text-[#0284C7] hover:underline block max-w-[260px] truncate" title={doc.judul}>{doc.judul}</Link>
                            </div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap text-[#4B5E76]">{doc.jumlah_halaman || 1} lbr</td>
                          <td className="py-3 px-3 text-[#334155] whitespace-nowrap">
                            {doc.kategori}
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex items-start gap-1.5 text-[#334155]">
                              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#0284C7] mt-0.5" />
                              <span>{doc.lokasi_saat_ini || '-'}</span>
                            </div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {doc.boks_nomor ? <span className="inline-flex items-center gap-1 rounded bg-[#EEF7FD] border border-[#BAE6FD] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0369A1]"><Box className="h-2.5 w-2.5" />BOX-{doc.boks_nomor}</span> : '-'}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <StampBadge status={doc.status} />
                              {(doc.status === 'aktif' || doc.status === 'inaktif') && (
                                <span
                                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${doc.isHardcopy
                                      ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                                      : 'border-[#BAE6FD] bg-[#F0F9FF] text-[#0284C7]'
                                    }`}
                                >
                                  {doc.isHardcopy ? '& Ada Hardcopy' : 'Dokumen Digital'}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {canPlacePhysical && doc.status === 'menunggu_persetujuan' && (
                                <button
                                  type="button"
                                  onClick={() => handleSelectDocForStorage(doc)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#D97706] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#B45309] cursor-pointer shadow-2xs"
                                >
                                  <Box className="h-3 w-3" />
                                  <span>Simpan ke Rak/Box</span>
                                </button>
                              )}
                              {canPlacePhysical && doc.status === 'aktif' && doc.isHardcopy && (
                                <button
                                  type="button"
                                  onClick={() => handleSelectDocForStorage(doc)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#1E3A5F] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#162A45] cursor-pointer"
                                >
                                  <Box className="h-3 w-3" />
                                  <span>Ubah Box</span>
                                </button>
                              )}
                              {canPlacePhysical && isPicInaktif && doc.status === 'inaktif' && (
                                <button
                                  type="button"
                                  onClick={() => handleSelectDocForStorage(doc)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#1E3A5F] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#162A45] cursor-pointer"
                                >
                                  <Box className="h-3 w-3" />
                                  <span>{doc.boks_id ? 'Ubah Box' : 'Atur Box'}</span>
                                </button>
                              )}
                              {doc.status === 'aktif' && !doc.isHardcopy && (
                                <span className="text-[11px] text-[#64748B] italic px-1.5">
                                  Tanpa Fisik
                                </span>
                              )}
                              <Link
                                href={`/dokumen/${doc.id}`}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#CBD7E3] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#334155] hover:bg-[#F8FAFC]"
                              >
                                <Eye className="h-3 w-3" />
                                <span>Detail</span>
                              </Link>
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
          )}

          {/* ======================================================== */}
          {/* TAB 2: PINDAI QR & ATUR LOKASI BOX (DOKUMEN EXISTING)    */}
          {/* ======================================================== */}
          {activeTab === 'scan' && (
            <div className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
              {/* Kolom Kiri: Pemindaian Kode Arsip Existing */}
              <div className="space-y-6">
                <div className="rounded-xl border border-[#CBD7E3] bg-white p-6 shadow-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#CBD7E3] pb-4 mb-5">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <Search className="h-5 w-5 text-[#1E3A5F] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <h2 className="text-base font-semibold text-[#111827]">
                          {isPicInaktif ? 'Cari / Pilih Arsip Inaktif' : 'Cari / Pilih Dokumen Terdaftar'}
                        </h2>
                        <p className="text-xs text-[#4B5E76] leading-relaxed mt-0.5">
                          {isPicInaktif ? (
                            <>
                              Ketik kode atau judul arsip Inaktif hasil transfer yang ingin diatur atau dipindahkan lokasi Rak &amp; Box-nya.
                            </>
                          ) : (
                            <>
                              Ketik kode atau judul dokumen dari Daftar Dokumen. <strong>Scan QR bersifat opsional</strong> (untuk mempercepat bila label QR sudah ditempel di kertas fisik).
                            </>
                          )}
                        </p>
                      </div>
                    </div>
                    {!isPicInaktif && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isCameraActive) stopCamera()
                          else startCamera()
                        }}
                        className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${isCameraActive
                            ? 'border-[#D64545] bg-[#FDECEC] text-[#D64545]'
                            : 'border-[#CBD7E3] bg-[#F8FAFC] text-[#1E3A5F] hover:bg-[#EEF7FD]'
                          }`}
                      >
                        <Camera className="h-3.5 w-3.5 shrink-0" />
                        <span>{isCameraActive ? 'Tutup Kamera' : 'Scan QR (Opsional)'}</span>
                      </button>
                    )}
                  </div>

                  {/* Kamera Full-Screen Khusus Scan QR */}
                  {isCameraActive &&
                    typeof document !== 'undefined' &&
                    createPortal(
                      <div
                        style={
                          vvBox
                            ? {
                              position: 'fixed',
                              top: `${vvBox.top}px`,
                              left: `${vvBox.left}px`,
                              width: `${vvBox.width}px`,
                              height: `${vvBox.height}px`,
                            }
                            : {
                              position: 'fixed',
                              inset: 0,
                              width: '100vw',
                              height: '100dvh',
                            }
                        }
                        className="z-[9999] flex flex-col bg-black text-white touch-none overscroll-none select-none overflow-hidden"
                      >
                        <div className="relative z-40 flex items-center justify-between gap-2 bg-[#020617]/95 border-b border-white/15 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))] pb-2.5 shrink-0">
                          <div className="flex items-center gap-2 text-xs font-semibold text-white">
                            <QrCode className="h-4 w-4 text-[#38BDF8]" />
                            <span>Scan QR Label Dokumen Terdaftar</span>
                          </div>
                          <button
                            type="button"
                            onClick={stopCamera}
                            aria-label="Tutup Kamera"
                            className="flex min-h-[38px] touch-manipulation items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-[#D64545] hover:border-[#D64545] transition-colors cursor-pointer shrink-0"
                          >
                            <X className="h-4 w-4" />
                            <span>Tutup</span>
                          </button>
                        </div>

                        <div className="relative flex-1 min-h-0 overflow-hidden bg-black">
                          <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
                          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                            <div className="h-56 w-56 sm:h-64 sm:w-64 animate-pulse rounded-2xl border-2 border-dashed border-[#38BDF8] bg-white/5 transition-all" />
                          </div>
                          <div className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-0 right-0 text-center px-3">
                            <span className="inline-block rounded-lg bg-black/75 px-3.5 py-1.5 text-xs font-mono text-white">
                              Arahkan kamera ke label QR dokumen dari Daftar Dokumen
                            </span>
                          </div>
                        </div>
                      </div>,
                      document.body
                    )}

                  {cameraError && (
                    <div className="mb-4 rounded-lg bg-[#FEF3F2] p-3 text-xs text-[#B42318] flex items-start gap-2 border-l-4 border-[#B42318]">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <p>{cameraError}</p>
                    </div>
                  )}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      handleSearchCode()
                    }}
                    className="space-y-4"
                  >
                    <div>
                      <label
                        className="block text-xs font-medium uppercase tracking-wider text-[#1E3A5F] mb-1.5"
                        htmlFor="barcodeInput"
                      >
                        {isPicInaktif ? 'Cari Kode / Judul Arsip Inaktif' : 'Cari Kode / Judul Dokumen (atau Scan QR Opsional)'}
                      </label>
                      <div className="relative">
                        <input
                          ref={scanInputRef}
                          id="barcodeInput"
                          type="text"
                          value={scanCode}
                          onFocus={() => setShowScanBrowse(true)}
                          onBlur={() => setTimeout(() => setShowScanBrowse(false), 180)}
                          onChange={(e) => {
                            setScanCode(e.target.value)
                            setShowScanBrowse(true)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              setShowScanBrowse(false)
                              handleSearchCode()
                            } else if (e.key === 'Escape') {
                              setShowScanBrowse(false)
                            }
                          }}
                          placeholder={isPicInaktif ? 'Ketik kode arsip atau judul arsip Inaktif...' : 'Ketik kode arsip / judul dokumen, atau scan label QR...'}
                          className="w-full h-12 pl-4 pr-24 font-mono text-sm bg-[#F8FAFC] border border-[#CBD7E3] rounded-lg focus:outline-none focus:border-[#1E3A5F] focus:ring-1 focus:ring-[#1E3A5F] text-[#111827] placeholder-[#94A3B8]"
                        />
                        <button
                          type="submit"
                          disabled={isSearching || !scanCode.trim()}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 px-3.5 bg-[#1E3A5F] hover:bg-[#162A45] text-white text-xs font-medium rounded-md flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shadow-2xs"
                        >
                          {isSearching ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <>
                              <Search className="h-3.5 w-3.5" />
                              <span>Cari</span>
                            </>
                          )}
                        </button>
                      </div>

                      {/* Live Browse Daftar Dokumen saat mengetik */}
                      {showScanBrowse && scanBrowseResults.length > 0 && (
                        <div className="mt-2 rounded-xl border border-[#CBD7E3] bg-white shadow-md overflow-hidden divide-y divide-[#EEF2F6]">
                          <div className="flex items-center justify-between bg-[#F8FAFC] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                            <span>
                              {scanCode.trim()
                                ? `Hasil Browse Daftar Dokumen (${scanBrowseResults.length})`
                                : `Antrean Draft • Menunggu Hardcopy (${scanBrowseResults.length})`}
                            </span>
                            <span>Klik untuk pilih &amp; lihat Rak</span>
                          </div>
                          {scanBrowseResults.map((doc) => (
                            <button
                              key={doc.id}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault()
                                handleSelectDocForStorage(doc)
                              }}
                              className="w-full text-left px-3.5 py-2.5 hover:bg-[#F0F9FF] transition-colors cursor-pointer flex flex-col gap-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-xs font-bold text-[#1E3A5F] truncate">
                                  {doc.kode_arsip}
                                </span>
                                <StampBadge status={doc.status} className="!text-[9px] !px-1.5 !py-0.5 shrink-0" />
                              </div>
                              <span className="text-xs font-medium text-[#111827] truncate">
                                {doc.judul}
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#475569]">
                                <span className="inline-flex items-center gap-1 text-[#0369A1] font-medium">
                                  <MapPin className="h-3 w-3 shrink-0" />
                                  {doc.lokasi_saat_ini}
                                </span>
                                {doc.boks_nomor && (
                                  <span className="rounded bg-[#E8F0FE] border border-[#BFDBFE] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1A73E8]">
                                    BOX-{doc.boks_nomor}
                                  </span>
                                )}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </form>

                  {scanError && (
                    <div className="mt-5 rounded-lg border-l-4 border-[#B42318] bg-[#FEF3F2] p-4 text-xs text-[#B42318] flex items-start gap-3">
                      <XCircle className="h-5 w-5 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">Dokumen Tidak Dapat Diproses</p>
                        <p className="mt-0.5 leading-relaxed">{scanError}</p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Ketentuan Penyimpanan Dokumen */}
                <div className="rounded-xl border border-[#CBD7E3] bg-[#F8FAFC] p-5 text-xs text-[#4B5E76] space-y-3">
                  <div className="flex items-center gap-2 font-semibold text-[#1E3A5F]">
                    <ShieldCheck className="h-4 w-4" />
                    <span>{isPicInaktif ? 'Ketentuan Penyimpanan Arsip Inaktif' : 'Ketentuan Penyimpanan Dokumen'}</span>
                  </div>
                  {isPicInaktif ? (
                    <ul className="space-y-1.5 pl-5 list-disc leading-relaxed">
                      <li>
                        <strong>Hanya Hasil Transfer:</strong> PIC Arsip Inaktif tidak meng-upload atau memindai dokumen baru. Semua arsip masuk melalui menu{' '}
                        <Link href="/verifikasi-transfer" className="font-semibold text-[#0284C7] hover:underline">
                          Terima Dokumen
                        </Link>
                        .
                      </li>
                      <li>
                        <strong>Penataan Gudang Inaktif:</strong> Pilih arsip dari tab Browse untuk menempatkan atau memindahkan lokasi{' '}
                        <strong>Gedung &gt; Ruangan &gt; Rak</strong> dan <strong>Box</strong> di Record Center.
                      </li>
                    </ul>
                  ) : (
                    <ul className="space-y-1.5 pl-5 list-disc leading-relaxed">
                      <li>
                        <strong>Satu Sumber Data:</strong> Penyimpanan Dokumen me-<em>browse</em> dokumen yang sudah masuk di{' '}
                        <strong>Daftar Dokumen</strong> dan tidak membuat data dokumen baru.
                      </li>
                      <li>
                        <strong>Input Dokumen Baru:</strong> Baik hasil <em>scan/foto kamera</em> maupun <em>upload PDF</em> dilakukan melalui menu{' '}
                        <Link href="/dokumen/upload" className="font-semibold text-[#0284C7] hover:underline">
                          Daftar Dokumen &rarr; Upload / Scan Dokumen
                        </Link>
                        .
                      </li>
                      <li>
                        <strong>Penempatan Fisik:</strong> Pilih dokumen dari tab Browse atau pindai QR-nya untuk menempatkan/memperbarui lokasi{' '}
                        <strong>Gedung &gt; Ruangan &gt; Rak</strong> dan alokasi <strong>Box</strong>.
                      </li>
                    </ul>
                  )}
                </div>
              </div>

              {/* Kolom Kanan: Formulir Penempatan Fisik untuk Dokumen Terpilih */}
              <div>
                {scannedDoc ? (
                  <div className="rounded-xl border border-[#CBD7E3] bg-white p-6 shadow-xs space-y-6">
                    <div className="flex items-center justify-between border-b border-[#CBD7E3] pb-4">
                      <div>
                        <span className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                          {scannedDoc.status === 'menunggu_persetujuan'
                            ? 'Antrean Penyimpanan Fisik'
                            : 'Dokumen Terdaftar & Aktif'}
                        </span>
                        <h3 className="text-base font-serif font-bold text-[#111827] mt-0.5">
                          {scannedDoc.judul}
                        </h3>
                      </div>
                      <StampBadge status={(scannedDoc.status as DokumenStatus) || 'menunggu_persetujuan'} />
                    </div>

                    <div className="grid grid-cols-2 gap-3 rounded-lg bg-[#F8FAFC] p-3.5 border border-[#E2E8F0] text-xs">
                      <div>
                        <span className="text-[#64748B] block">Kode Arsip SIG:</span>
                        <KodeArsip kode={scannedDoc.kode_arsip} className="block font-mono font-bold text-[#1E3A5F]" />
                      </div>
                      <div>
                        <span className="text-[#64748B] block">Kategori:</span>
                        <span className="font-medium text-[#111827]">{scannedDoc.kategori}</span>
                      </div>
                      <div>
                        <span className="text-[#64748B] block">Pemegang Saat Ini:</span>
                        <span className="font-medium text-[#111827]">{scannedDoc.pemegang_nama}</span>
                      </div>
                      <div>
                        <span className="text-[#64748B] block">Lokasi Fisik Saat Ini:</span>
                        <span className="font-medium text-[#111827] flex items-center gap-1">
                          <MapPin className="h-3 w-3 text-[#1E3A5F] shrink-0" />
                          <span>{scannedDoc.lokasi_saat_ini}</span>
                        </span>
                      </div>
                    </div>

                    <form onSubmit={handleSubmitHardcopy} className="space-y-4 pt-1">
                      {!isEditingTargetLokasi && scannedDoc.rak_id && scannedDoc.boks_id ? (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-0.5">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                                Lokasi &amp; Boks Tujuan (Dari Tahap Upload)
                              </span>
                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-700 text-white px-2.5 py-1 text-xs font-mono font-bold">
                                  <Box className="w-3.5 h-3.5" />
                                  BOX-{scannedDoc.boks_nomor || '-'}
                                </span>
                                <span className="text-xs font-semibold text-[#0F172A]">
                                  {scannedDoc.lokasi_saat_ini}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setIsEditingTargetLokasi(true)}
                              className="text-[11px] font-semibold text-[#0284C7] hover:underline shrink-0 cursor-pointer"
                            >
                              Ubah Rak / Boks
                            </button>
                          </div>
                          <p className="text-[11px] text-emerald-900/90 leading-relaxed">
                            Berkas fisik (<strong>{scannedDoc.jumlah_halaman || 1} lembar</strong>) langsung diarahkan ke{' '}
                            <strong>BOX-{scannedDoc.boks_nomor || '-'}</strong>. Klik konfirmasi di bawah setelah berkas dimasukkan ke boks agar status menjadi{' '}
                            <strong>Dokumen Aktif &amp; Ada Hardcopy</strong>.
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className="rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] p-3 text-xs text-[#0369A1] space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-semibold">Penempatan Fisik (Hardcopy) ke Rak &amp; Rekomendasi Boks:</p>
                              {scannedDoc.rak_id && scannedDoc.boks_id && (
                                <button
                                  type="button"
                                  onClick={() => setIsEditingTargetLokasi(false)}
                                  className="text-[11px] font-semibold text-[#0284C7] hover:underline shrink-0 cursor-pointer"
                                >
                                  Pakai Boks Upload (BOX-{scannedDoc.boks_nomor})
                                </button>
                              )}
                            </div>
                            <p>
                              Pilih Rak tujuan untuk melihat rekomendasi boks otomatis bagi{' '}
                              <strong>{scannedDoc.jumlah_halaman || 1} lembar</strong>. Setelah disimpan, status register menjadi{' '}
                              <strong>Dokumen Aktif &amp; Ada Hardcopy</strong>.
                            </p>
                          </div>

                          <LokasiCascadeSelect
                            excludeInaktif
                            valueRakId={selectedTargetLokasi?.rakId || preselectedRakId || scannedDoc.rak_id || ''}
                            onChange={(val) => {
                              setSelectedTargetLokasi(val)
                              if (!val) setSelectedTargetBoks(null)
                            }}
                            required
                            label="LOKASI RAK PENYIMPANAN HARDCOPY (GEDUNG > RUANGAN > RAK)"
                          />

                          <RekomendasiBoksPicker
                            rakId={selectedTargetLokasi?.rakId || scannedDoc.rak_id || null}
                            jumlahHalaman={scannedDoc.jumlah_halaman || 1}
                            excludeDokumenId={scannedDoc.id}
                            initialBoksId={scannedDoc.boks_id || null}
                            value={selectedTargetBoks}
                            onChange={setSelectedTargetBoks}
                          />
                        </div>
                      )}

                    {!isPicInaktif && (
                      <div className="space-y-2 rounded-lg border border-[#BAE6FD] bg-[#F8FBFE] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-[#1E3A5F]">
                              Foto Dokumen Fisik (Maks. {MAX_HARDCOPY_PHOTOS} Foto)
                            </p>
                            <p className="text-[11px] text-[#64748B]">
                              Mengambil foto berkas fisik menggunakan kamera perangkat saat menerima penyerahan berkas baru sebagai dokumentasi kondisi fisik arsip.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={startPhotoCamera}
                            disabled={hardcopyPhotos.length >= MAX_HARDCOPY_PHOTOS}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#0369A1] hover:bg-[#E0F2FE] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                          >
                            <Camera className="h-3.5 w-3.5 text-[#0284C7]" />
                            <span>
                              {hardcopyPhotos.length >= MAX_HARDCOPY_PHOTOS
                                ? `Maks. ${MAX_HARDCOPY_PHOTOS}/${MAX_HARDCOPY_PHOTOS} Foto`
                                : hardcopyPhotos.length > 0
                                  ? `Tambah Foto (${hardcopyPhotos.length}/${MAX_HARDCOPY_PHOTOS})`
                                  : 'Buka Kamera 4K'}
                            </span>
                          </button>
                        </div>
                        {photoCamError && (
                          <div className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                            {photoCamError}
                          </div>
                        )}
                          {hardcopyPhotos.length > 0 && (
                            <div className="space-y-2 pt-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold text-[#0369A1]">
                                  {hardcopyPhotos.length} foto siap digabung menjadi PDF
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setHardcopyPhotos([])}
                                  className="text-[11px] font-semibold text-[#DC2626] hover:underline cursor-pointer"
                                >
                                  Hapus Semua
                                </button>
                              </div>
                              <div className="flex gap-2 overflow-x-auto pb-1">
                                {hardcopyPhotos.map((src, idx) => (
                                  <div key={idx} className="relative h-20 w-16 shrink-0 overflow-hidden rounded-lg border border-[#BAE6FD] bg-white">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={src} alt={`Foto ${idx + 1}`} className="h-full w-full object-cover" />
                                    <button
                                      type="button"
                                      onClick={() => setHardcopyPhotos((prev) => prev.filter((_, i) => i !== idx))}
                                      className="absolute right-0.5 top-0.5 rounded-full bg-black/65 p-0.5 text-white hover:bg-[#DC2626]"
                                      title="Hapus foto ini"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      <div>
                        <label
                          className="block text-xs font-medium uppercase tracking-wider text-[#1E3A5F] mb-1.5"
                          htmlFor="inputKetHardcopy"
                        >
                          Catatan Penempatan Fisik (Opsional)
                        </label>
                        <textarea
                          id="inputKetHardcopy"
                          rows={2}
                          value={keterangan}
                          onChange={(e) => setKeterangan(e.target.value)}
                          placeholder="Contoh: Berkas fisik lengkap & dimasukkan ke dalam map arsip..."
                          className="w-full p-3 text-xs bg-[#F8FAFC] border border-[#CBD7E3] rounded-lg focus:outline-none focus:border-[#3BA4E8] text-[#111827]"
                        />
                      </div>

                      <div className="pt-2 flex items-center justify-between border-t border-[#CBD7E3]">
                        <button
                          type="button"
                          onClick={() => {
                            setScannedDoc(null)
                            setIsEditingTargetLokasi(false)
                            setSelectedTargetBoks(null)
                          }}
                          className="px-4 py-2 text-xs font-medium text-[#64748B] hover:text-[#111827] cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          type="submit"
                          disabled={isSavingHardcopy}
                          className="px-5 py-2.5 bg-[#3BA4E8] hover:bg-[#2A92D6] text-white text-xs font-semibold rounded-lg flex items-center gap-2 disabled:opacity-50 cursor-pointer shadow-2xs"
                        >
                          {isSavingHardcopy ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              <span>Menyimpan...</span>
                            </>
                          ) : (
                            <>
                              <span>
                                {isPicInaktif
                                  ? selectedTargetBoks
                                    ? `Simpan ke BOX-${selectedTargetBoks.nomorBoks} (Gudang Inaktif)`
                                    : 'Simpan Lokasi Rak & Box Inaktif'
                                  : !isEditingTargetLokasi && scannedDoc.boks_nomor
                                    ? `Konfirmasi Simpan ke BOX-${scannedDoc.boks_nomor} (Dokumen Aktif & Ada Hardcopy)`
                                    : selectedTargetBoks
                                      ? `Simpan ke BOX-${selectedTargetBoks.nomorBoks} (Dokumen Aktif & Ada Hardcopy)`
                                      : 'Simpan ke Box (Dokumen Aktif & Ada Hardcopy)'}
                              </span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </>
                          )}
                        </button>
                      </div>
                    </form>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-[#CBD7E3] bg-white p-12 text-center text-xs text-[#64748B] space-y-2">
                    <QrCode className="mx-auto h-12 w-12 text-[#94A3B8] stroke-1" />
                    <p className="font-semibold text-sm text-[#111827]">
                      {isPicInaktif ? 'Pilih Arsip Inaktif dari Tab Browse' : 'Pilih Dokumen dari Tab Browse atau Pindai QR'}
                    </p>
                    <p className="text-[#4B5E76] max-w-sm mx-auto">
                      {isPicInaktif
                        ? 'Gunakan tombol Atur Box / Ubah Box pada tab Browse Penyimpanan Arsip Inaktif, atau cari kode/judul arsip di sisi kiri.'
                        : (
                          <>
                            Gunakan tombol <strong>Simpan Fisik / Ubah Box</strong> pada tab Browse Penyimpanan Dokumen, atau pindai label QR dokumen di sisi kiri.
                          </>
                        )}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
      {/* ================= OVERLAY KAMERA FOTO 4K BIASA ================= */}
      {isPhotoCamOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[120] flex flex-col bg-black">
            <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#091E42] px-4 py-3 text-white">
              <div className="flex items-center gap-2 text-xs font-mono font-bold">
                <Camera className="h-4 w-4 text-[#38BDF8]" />
                <span>Kamera Foto Dokumen Fisik (4K)</span>
                {hardcopyPhotos.length > 0 && (
                  <span className="rounded-full bg-[#3BA4E8] px-2 py-0.5 text-[10px] text-white">
                    {hardcopyPhotos.length}/{MAX_HARDCOPY_PHOTOS} foto
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={stopPhotoCamera}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="h-4 w-4" />
                <span>Selesai</span>
              </button>
            </div>
            <div className="relative flex-1 min-h-0 bg-black flex items-center justify-center overflow-hidden">
              <video ref={photoVideoRef} autoPlay playsInline muted className="h-full w-full object-contain" />
            </div>
            <div className="flex shrink-0 items-center justify-center gap-4 border-t border-white/10 bg-[#091E42] px-4 py-4">
              <button
                type="button"
                onClick={capture4kPhoto}
                disabled={hardcopyPhotos.length >= MAX_HARDCOPY_PHOTOS}
                className="inline-flex items-center gap-2 rounded-full bg-[#3BA4E8] px-6 py-3 text-sm font-semibold text-white shadow-lg hover:bg-[#2A92D6] active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
              >
                <Camera className="h-4 w-4" />
                <span>
                  {hardcopyPhotos.length >= MAX_HARDCOPY_PHOTOS
                    ? `Maksimal ${MAX_HARDCOPY_PHOTOS} Foto`
                    : 'Ambil Foto 4K'}
                </span>
              </button>
              {hardcopyPhotos.length > 0 && (
                <button
                  type="button"
                  onClick={stopPhotoCamera}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#2F9E5B] px-5 py-3 text-sm font-semibold text-white hover:bg-[#238148] cursor-pointer"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Gunakan ({hardcopyPhotos.length})</span>
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </AppLayout>
  )
}
