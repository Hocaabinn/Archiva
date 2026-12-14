'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import Image from 'next/image'
import { AppLayout } from '@/components/layout/app-layout'
import { StampBadge } from '@/components/ui/stamp-badge'
import { createClient } from '@/lib/supabase/client'
import { KodeArsip } from '@/components/documents/kode-arsip'
import { LokasiCascadeSelect, LokasiCascadeValue } from '@/components/documents/lokasi-cascade-select'
import { buatPdfDariGambarKamera } from '@/lib/baca-pdf-browser'
import { CamScannerView, type HasilOcrKamera } from '@/components/serah-terima/camscanner-view'
import {
  CameraCapabilitiesInfo,
  applyCameraEnhancements,
  getFallbackCameraConstraints,
  getOptimalCameraConstraints,
} from '@/lib/camscanner'
import { openCameraStream, startQrDetectionLoop } from '@/lib/camera-qr'
import {
  Scan,
  Camera,
  Search,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ArrowRight,
  FileText,
  MapPin,
  User,
  Clock,
  Download,
  Loader2,
  RefreshCw,
  Send,
  History,
  ShieldCheck,
  ChevronRight,
  X,
  QrCode,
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
  pemegang_id: string
  pemegang_nama: string
  pemegang_email: string
  pemegang_jabatan?: string
  tanggal_dokumen?: string
  barcode_path?: string
}

interface ProfileOption {
  id: string
  nama_lengkap: string
  email: string
  role: string
  jabatan?: string
}

interface SerahTerimaItem {
  id: string
  dokumen_id: string
  dari_user_id: string
  ke_user_id: string
  dari_lokasi: string
  ke_lokasi: string
  status_serah: 'Menunggu konfirmasi' | 'Diterima' | 'Ditolak'
  tanggal_serah: string
  tanggal_terima?: string
  keterangan?: string
  bukti_pdf_path?: string
  created_at: string
  dokumen?: {
    id: string
    kode_arsip: string
    judul: string
    status: string
    lokasi_saat_ini: string
    kategori_dokumen?: { nama: string }
  }
  penyerah?: {
    nama_lengkap: string
    email: string
    jabatan?: string
  }
  penerima?: {
    nama_lengkap: string
    email: string
    jabatan?: string
  }
}

/** Modul serah terima dokumen fisik: pemindaian QR kasir dan pencetakan BAST PDF */
export default function SerahTerimaPage() {
  const [supabase] = useState(() => createClient())

  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [currentUserRole, setCurrentUserRole] = useState<string>('staff')
  const [activeTab, setActiveTab] = useState<'scan' | 'riwayat'>('riwayat')

  // Scanner & Search State
  const [scanCode, setScanCode] = useState('')
  const [isSearching, setIsSearching] = useState(false)
  const [scannedDoc, setScannedDoc] = useState<ScannedDoc | null>(null)
  const [scanError, setScanError] = useState<string | null>(null)
  const [isCameraActive, setIsCameraActive] = useState(false)
  const [vvBox, setVvBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null)
  const [cameraMode, setCameraMode] = useState<'qr' | 'foto'>('qr')
  const cameraModeRef = useRef<'qr' | 'foto'>('qr')
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [cameraCapabilities, setCameraCapabilities] = useState<CameraCapabilitiesInfo>({
    hasTorch: false,
    hasFocusMode: false,
    maxZoom: null,
    minZoom: null,
  })

  const switchCameraMode = (mode: 'qr' | 'foto') => {
    cameraModeRef.current = mode
    setCameraMode(mode)
  }

  // Mode Penyimpanan Fisik Hardcopy
  const [isSavingHardcopy, setIsSavingHardcopy] = useState(false)

  // Tangkap Foto Berkas Fisik Baru (belum pernah upload softcopy) + OCR Kamera
  const [capturedPhotos, setCapturedPhotos] = useState<string[]>([])
  const [isOcrReading, setIsOcrReading] = useState(false)
  const [kategoriOptions, setKategoriOptions] = useState<{ id: string; nama: string }[]>([])
  const [newDocForm, setNewDocForm] = useState({
    judul: '',
    nomorPpl: '',
    docVoucher: '',
    tanggalDokumen: new Date().toISOString().slice(0, 10),
    kategoriId: '',
    deskripsi: '',
  })
  const [isSubmittingNewHardcopy, setIsSubmittingNewHardcopy] = useState(false)

  // Form Pengajuan Serah Terima
  const [profiles, setProfiles] = useState<ProfileOption[]>([])
  const [selectedPenerimaId, setSelectedPenerimaId] = useState('')
  const [selectedTargetLokasi, setSelectedTargetLokasi] = useState<LokasiCascadeValue | null>(null)
  const [keterangan, setKeterangan] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Data Tab Menunggu & Riwayat
  const [pendingTransfers, setPendingTransfers] = useState<SerahTerimaItem[]>([])
  const [historyTransfers, setHistoryTransfers] = useState<SerahTerimaItem[]>([])
  const [isLoadingList, setIsLoadingList] = useState(false)

  // Modal Konfirmasi / Tolak
  const [confirmModalItem, setConfirmModalItem] = useState<SerahTerimaItem | null>(null)
  const [rejectModalItem, setRejectModalItem] = useState<SerahTerimaItem | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [isActionLoading, setIsActionLoading] = useState(false)

  // Toast / Feedback
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string; actionUrl?: string; actionText?: string } | null>(null)

  const scanInputRef = useRef<HTMLInputElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const stopQrLoopRef = useRef<(() => void) | null>(null)

  const showToast = (type: 'success' | 'error', text: string, actionUrl?: string, actionText?: string) => {
    setToast({ type, text, actionUrl, actionText })
    setTimeout(() => setToast(null), 7000)
  }

  // 1. Inisialisasi Pengguna & Daftar Profiles
  useEffect(() => {
    async function initUser() {
      const { data: { user } } = await supabase.auth.getUser()
      if (user) {
        setCurrentUserId(user.id)
        const { data: prof } = await supabase
          .from('profiles')
          .select('id, role')
          .eq('id', user.id)
          .single()
        if (prof?.role) setCurrentUserRole(prof.role)

        // Ambil daftar pengguna untuk dropdown penerima
        const { data: profs } = await supabase
          .from('profiles')
          .select('id, nama_lengkap, email, role, jabatan')
          .order('nama_lengkap', { ascending: true })

        if (profs) {
          // Hanya pengguna yang dapat memegang fisik arsip (kecuali staff / viewer sesuai Blueprint R.03)
          setProfiles(
            profs.filter(
              (p) =>
                p.id !== user.id &&
                p.role !== 'staff' &&
                p.role !== 'user' &&
                p.email !== 'viewer@example.com'
            )
          )
        }

        const { data: kats } = await supabase
          .from('kategori_dokumen')
          .select('id, nama')
          .eq('is_active', true)
          .order('nama', { ascending: true })
        if (kats && kats.length > 0) {
          setKategoriOptions(kats)
          setNewDocForm((prev) => ({ ...prev, kategoriId: prev.kategoriId || kats[0].id }))
        }
      }
    }
    initUser()
  }, [supabase])

  // Datang dari detail dokumen (?kode=...): langsung ke tab pindai
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('kode')) setActiveTab('scan')
  }, [])

  // Fokuskan input scanner USB otomatis saat tab Scan aktif
  useEffect(() => {
    if (activeTab === 'scan' && scanInputRef.current) {
      scanInputRef.current.focus()
    }
  }, [activeTab])

  // 2. Load Data Menunggu Konfirmasi & Riwayat
  const loadLists = useCallback(async () => {
    setIsLoadingList(true)
    try {
      // Ambil yang menunggu konfirmasi saya
      const resPending = await fetch('/api/serah-terima?type=menunggu')
      const dataPending = await resPending.json()
      if (dataPending.data) setPendingTransfers(dataPending.data)

      // Ambil riwayat lengkap
      const resHistory = await fetch('/api/serah-terima?type=semua')
      const dataHistory = await resHistory.json()
      if (dataHistory.data) setHistoryTransfers(dataHistory.data)
    } catch (err) {
      console.error('Error loading serah terima lists:', err)
    } finally {
      setIsLoadingList(false)
    }
  }, [])

  useEffect(() => {
    loadLists()
  }, [loadLists])

  // 3. Cari / Scan Dokumen (Gaya Kasir Scanner USB / Input Manual)
  const handleSearchCode = async (codeToSearch?: string) => {
    const code = (codeToSearch || scanCode).trim()
    if (!code) return

    setIsSearching(true)
    setScanError(null)
    setScannedDoc(null)

    try {
      const res = await fetch(`/api/serah-terima/scan?code=${encodeURIComponent(code)}`)
      const result = await res.json()

      if (!res.ok) {
        setScanError(result.error || 'Dokumen tidak dapat diproses.')
        return
      }

      setScannedDoc(result.dokumen)
      // Default lokasi awal
      setSelectedTargetLokasi(null)
      setKeterangan('')
      if (profiles.length > 0 && !selectedPenerimaId) {
        setSelectedPenerimaId(profiles[0].id)
      }
    } catch (err) {
      setScanError('Terjadi kesalahan jaringan saat memindai kode.')
    } finally {
      setIsSearching(false)
    }
  }

  // Ref ke versi terbaru handleSearchCode, agar loop kamera tidak memakai closure lama
  const handleSearchCodeRef = useRef(handleSearchCode)
  useEffect(() => {
    handleSearchCodeRef.current = handleSearchCode
  })

  // Buka langsung dari tombol "Serah Terima" di detail dokumen: /serah-terima?kode=...
  useEffect(() => {
    const kode = new URLSearchParams(window.location.search).get('kode')?.trim()
    if (kode) {
      setScanCode(kode)
      handleSearchCodeRef.current(kode)
    }
  }, [])

  // Handle Enter Key untuk Scanner USB Gaya Kasir
  const handleKeyDownScanner = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleSearchCode()
    }
  }

  // Pastikan stream tetap terpasang ke elemen <video> saat berganti mode QR <-> CamScanner
  useEffect(() => {
    if (!isCameraActive || !streamRef.current || !videoRef.current) return
    if (videoRef.current.srcObject !== streamRef.current) {
      videoRef.current.srcObject = streamRef.current
      videoRef.current.play().catch(() => {})
    }
  }, [isCameraActive, cameraMode])

  // Ikuti ukuran & posisi layar aktif (window.visualViewport) agar di semua iPhone (XR s/d 18 Pro Max, Safari & Chrome iOS)
  // bar atas "Scan QR / Foto Dokumen" tidak pernah tergeser keluar layar saat halaman sempat di-scroll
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

    // PENTING di iOS WebKit: jangan ubah html.style.overflow atau meta viewport secara dinamis saat scroll > 0
    // karena membuat koordinat top:0 elemen fixed terdorong ke atas keluar layar di iPhone.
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
    const blockMultiTouchPageZoom = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        e.preventDefault()
      }
    }
    const blockWebkitGesture = (e: Event) => {
      e.preventDefault()
    }

    window.addEventListener('keydown', onKeyDown)
    document.addEventListener('touchmove', blockMultiTouchPageZoom, { passive: false })
    document.addEventListener('gesturestart', blockWebkitGesture, { passive: false })
    document.addEventListener('gesturechange', blockWebkitGesture, { passive: false })
    document.addEventListener('gestureend', blockWebkitGesture, { passive: false })

    return () => {
      body.style.overflow = prevBodyOverflow
      html.style.overscrollBehavior = prevHtmlOverscroll
      body.style.overscrollBehavior = prevBodyOverscroll
      html.style.backgroundColor = prevHtmlBg
      vv?.removeEventListener('resize', syncVisualViewport)
      vv?.removeEventListener('scroll', syncVisualViewport)
      window.removeEventListener('resize', syncVisualViewport)
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('touchmove', blockMultiTouchPageZoom)
      document.removeEventListener('gesturestart', blockWebkitGesture)
      document.removeEventListener('gesturechange', blockWebkitGesture)
      document.removeEventListener('gestureend', blockWebkitGesture)
    }
  }, [isCameraActive])

  // Hentikan kamera otomatis saat halaman ditinggalkan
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

  // 4. Kamera HP Pemindai Barcode / QR (Full HD + Continuous Autofocus)
  const startCamera = async () => {
    // Hentikan stream & loop deteksi lama terlebih dahulu bila sedang me-refresh kamera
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
      const caps = await applyCameraEnhancements(stream)
      setCameraCapabilities(caps)
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        videoRef.current.play().catch(() => {})
      }

      stopQrLoopRef.current = startQrDetectionLoop({
        videoRef,
        streamRef,
        isPaused: () => cameraModeRef.current !== 'qr',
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
      setCameraError(`Tidak dapat mengakses kamera: ${msg}. Anda tetap dapat memasukkan kode secara manual atau memakai alat pemindai barcode.`)
    }
  }

  const stopCamera = () => {
    stopQrLoopRef.current?.()
    stopQrLoopRef.current = null
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    setIsCameraActive(false)
  }

  // 4B. Simpan Hardcopy ke Box (Scan Kamera -> Status Draft Menunggu Persetujuan Atasan)
  const handleSubmitHardcopy = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!scannedDoc) return
    if (!selectedTargetLokasi?.rakId) {
      setScanError('Pilih lokasi penyimpanan (Gedung > Ruangan > Rak) terlebih dahulu.')
      return
    }

    setIsSavingHardcopy(true)
    setScanError(null)
    try {
      const res = await fetch(`/api/dokumen/${scannedDoc.id}/simpan-fisik`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rak_id: selectedTargetLokasi.rakId,
          lokasi_label: selectedTargetLokasi.lokasiString,
          catatan: keterangan.trim(),
        }),
      })
      const json = await res.json()
      if (!res.ok) {
        setScanError(json.error || 'Gagal mencatat penyimpanan hardcopy.')
        return
      }

      showToast(
        'success',
        json.message || 'Hardcopy dicatat & status menjadi Draft (Menunggu Persetujuan Atasan).'
      )
      setScannedDoc(null)
      setScanCode('')
      setSelectedTargetLokasi(null)
      setKeterangan('')
      loadLists()
    } catch {
      setScanError('Terjadi kesalahan jaringan saat menyimpan hardcopy.')
    } finally {
      setIsSavingHardcopy(false)
    }
  }

  // 4C. Terima Hasil Scan CamScanner (Perspektif Lurus + Filter Jernih) & Jalankan OCR Otomatis
  const handleConfirmCamScanner = async ({
    dataUrl,
    ocr,
  }: {
    dataUrl: string
    ocr: Promise<HasilOcrKamera>
  }) => {
    setScannedDoc(null)
    setScanError(null)
    setCapturedPhotos((prev) => [...prev, dataUrl])
    setIsOcrReading(true)

    try {
      // OCR sudah berjalan di latar belakang sejak foto diambil → biasanya langsung selesai
      const { metadata } = await ocr
      setNewDocForm((prev) => ({
        ...prev,
        judul: prev.judul || metadata.judul || `Berkas Fisik ${new Date().toLocaleDateString('id-ID')}`,
        nomorPpl: prev.nomorPpl || metadata.nomorPpl || '',
        docVoucher: prev.docVoucher || metadata.docVoucher || '',
        tanggalDokumen:
          metadata.tanggalDokumen ||
          (metadata.tahun ? `${metadata.tahun}-01-01` : prev.tanggalDokumen),
      }))
      if (metadata.nomorPpl || metadata.docVoucher || metadata.judul) {
        showToast('success', 'Dokumen berhasil dirapikan & teks terbaca otomatis (OCR). Silakan periksa lalu simpan.')
      } else {
        showToast('success', 'Hasil scan dokumen berhasil ditambahkan.')
      }
    } catch (err) {
      console.warn('OCR kamera gagal membaca teks:', err)
      showToast('error', 'Foto tersimpan, tetapi teks dokumen gagal dibaca otomatis. Silakan isi data secara manual.')
    } finally {
      setIsOcrReading(false)
    }
  }

  // 4D. Simpan Berkas Fisik Baru dari Foto Kamera (Status: Draft Menunggu Persetujuan Atasan)
  const handleSubmitNewHardcopy = async (e: React.FormEvent) => {
    e.preventDefault()
    if (capturedPhotos.length === 0) return
    if (!newDocForm.judul.trim()) {
      setScanError('Judul dokumen wajib diisi.')
      return
    }
    if (!newDocForm.kategoriId) {
      setScanError('Pilih kategori dokumen terlebih dahulu.')
      return
    }
    if (!/^\d{10}$/.test(newDocForm.nomorPpl.trim())) {
      setScanError('Nomor Payment / PPL wajib 10 digit angka.')
      return
    }
    if (newDocForm.docVoucher.trim() && !/^\d{10}$/.test(newDocForm.docVoucher.trim())) {
      setScanError('Nomor Doc Voucher harus 10 digit angka (atau kosongkan untuk otomatis).')
      return
    }
    if (!selectedTargetLokasi?.rakId) {
      setScanError('Pilih lokasi Rak penyimpanan hardcopy terlebih dahulu.')
      return
    }

    setIsSubmittingNewHardcopy(true)
    setScanError(null)

    try {
      let pdfFile: File
      try {
        pdfFile = await buatPdfDariGambarKamera(
          capturedPhotos,
          `hardcopy_${newDocForm.nomorPpl.trim()}_${Date.now()}.pdf`
        )
      } catch (pdfErr) {
        throw new Error(`Gagal mengemas foto ke PDF: ${pdfErr instanceof Error ? pdfErr.message : 'kesalahan browser'}`)
      }

      let sesiJson: any
      try {
        const sesiRes = await fetch('/api/dokumen/sesi-unggah', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            berkas: [{ jenis: 'utama', nama: pdfFile.name, ukuran: pdfFile.size }],
          }),
        })
        sesiJson = await sesiRes.json().catch(() => ({}))
        if (!sesiRes.ok) throw new Error(sesiJson.error || `HTTP ${sesiRes.status}`)
      } catch (sesiErr) {
        throw new Error(`Gagal menyiapkan sesi unggah: ${sesiErr instanceof Error ? sesiErr.message : 'koneksi terputus'}`)
      }

      const { path: utamaPath, token: utamaToken } = sesiJson.berkas[0] as { path: string; token: string }
      const { error: upErr } = await supabase.storage
        .from('arsip-aktif')
        .uploadToSignedUrl(utamaPath, utamaToken, pdfFile, {
          contentType: 'application/pdf',
        })
      if (upErr) throw new Error(`Gagal mengunggah PDF ke penyimpanan: ${upErr.message}`)

      const fd = new FormData()
      fd.set('utama_path', utamaPath)
      fd.set('judul', newDocForm.judul.trim())
      fd.set('kategori_id', newDocForm.kategoriId)
      fd.set('tanggal_dokumen', newDocForm.tanggalDokumen)
      fd.set('tahun_dokumen', newDocForm.tanggalDokumen.slice(0, 4))
      fd.set('jumlah_halaman', String(capturedPhotos.length))
      fd.set('nomor_ppl', newDocForm.nomorPpl.trim())
      if (newDocForm.docVoucher.trim()) fd.set('doc_voucher', newDocForm.docVoucher.trim())
      fd.set('rak_id', selectedTargetLokasi.rakId)
      fd.set('lokasi_saat_ini', selectedTargetLokasi.lokasiString)
      fd.set('deskripsi', newDocForm.deskripsi.trim() || 'Diambil langsung via kamera Penyimpanan Dokumen (Hardcopy)')
      fd.set('mode_simpan', 'hardcopy_kamera')

      let saveJson: any
      try {
        const saveRes = await fetch('/api/dokumen/upload', { method: 'POST', body: fd })
        saveJson = await saveRes.json().catch(() => ({}))
        if (!saveRes.ok) throw new Error(saveJson.error || `HTTP ${saveRes.status}`)
      } catch (saveErr) {
        throw new Error(`Gagal menyimpan data dokumen: ${saveErr instanceof Error ? saveErr.message : 'koneksi terputus'}`)
      }

      stopCamera()
      setCapturedPhotos([])
      setNewDocForm({
        judul: '',
        nomorPpl: '',
        docVoucher: '',
        tanggalDokumen: new Date().toISOString().slice(0, 10),
        kategoriId: kategoriOptions[0]?.id || '',
        deskripsi: '',
      })
      setSelectedTargetLokasi(null)
      showToast('success', saveJson.message || 'Berkas fisik tersimpan dengan status Draft (Menunggu Persetujuan Atasan).')
      loadLists()
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Gagal menyimpan berkas fisik dari kamera.')
    } finally {
      setIsSubmittingNewHardcopy(false)
    }
  }

  // 5. Ajukan Serah Terima Dokumen
  const handleSubmitTransfer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!scannedDoc) return
    if (!selectedPenerimaId) {
      showToast('error', 'Pilih penerima dokumen terlebih dahulu.')
      return
    }
    if (!selectedTargetLokasi || !selectedTargetLokasi.rakId) {
      showToast('error', 'Lokasi tujuan fisik dokumen wajib dipilih dari Master Lokasi bertingkat (Gedung > Ruangan > Rak).')
      return
    }

    setIsSubmitting(true)
    try {
      const res = await fetch('/api/serah-terima/ajukan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dokumen_id: scannedDoc.id,
          ke_user_id: selectedPenerimaId,
          ke_lokasi: selectedTargetLokasi.lokasiString,
          ke_rak_id: selectedTargetLokasi.rakId,
          keterangan: keterangan.trim(),
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        showToast('error', data.error || 'Gagal mengajukan serah terima.')
        return
      }

      showToast(
        'success',
        `Pengajuan serah terima ${scannedDoc.kode_arsip} berhasil dikirimkan. Pemegang fisik dokumen akan resmi berpindah setelah penerima mengonfirmasi.`
      )
      // Reset form
      setScannedDoc(null)
      setScanCode('')
      setSelectedTargetLokasi(null)
      setKeterangan('')
      loadLists()
      if (scanInputRef.current) scanInputRef.current.focus()
    } catch (err) {
      showToast('error', 'Terjadi kesalahan sistem saat mengajukan serah terima.')
    } finally {
      setIsSubmitting(false)
    }
  }

  // 6. Konfirmasi Terima Dokumen (Penerima)
  const handleConfirmReceive = async (item: SerahTerimaItem) => {
    setIsActionLoading(true)
    try {
      const res = await fetch(`/api/serah-terima/${item.id}/konfirmasi`, {
        method: 'POST',
      })
      const data = await res.json()

      if (!res.ok) {
        showToast('error', data.error || 'Gagal mengonfirmasi penerimaan dokumen.')
        return
      }

      setConfirmModalItem(null)
      showToast(
        'success',
        `Dokumen ${item.dokumen?.kode_arsip} resmi Anda terima. Pemegang dokumen telah diperbarui dan Berita Acara PDF telah diterbitkan.`,
        `/api/serah-terima/${item.id}/bukti-pdf`,
        'Unduh Bukti PDF (BAST)'
      )
      loadLists()
    } catch (err) {
      showToast('error', 'Terjadi kesalahan sistem saat memproses konfirmasi.')
    } finally {
      setIsActionLoading(false)
    }
  }

  // 7. Tolak Serah Terima Dokumen (Penerima)
  const handleRejectReceive = async () => {
    if (!rejectModalItem) return
    setIsActionLoading(true)
    try {
      const res = await fetch(`/api/serah-terima/${rejectModalItem.id}/tolak`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alasan: rejectReason }),
      })
      const data = await res.json()

      if (!res.ok) {
        showToast('error', data.error || 'Gagal menolak serah terima.')
        return
      }

      setRejectModalItem(null)
      setRejectReason('')
      showToast('success', `Serah terima dokumen ${rejectModalItem.dokumen?.kode_arsip} telah ditolak. Pemegang dan lokasi fisik tetap pada penyerah.`)
      loadLists()
    } catch (err) {
      showToast('error', 'Terjadi kesalahan saat menolak serah terima.')
    } finally {
      setIsActionLoading(false)
    }
  }

  return (
    <AppLayout>
      <div className="mx-auto max-w-7xl space-y-6">
        
        {/* Toast Notifikasi */}
        {toast && (
          <div
            className={`flex items-center justify-between gap-4 rounded-xl border p-4 shadow-md transition-all ${
              toast.type === 'success'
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
            <div className="flex items-center gap-2">
              {toast.actionUrl && (
                <a
                  href={toast.actionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-[#162A45]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{toast.actionText || 'Unduh'}</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => setToast(null)}
                className="rounded-md p-1 hover:bg-black/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Header Halaman */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-serif font-bold tracking-tight text-[#111827] sm:text-3xl">
              Penyimpanan Dokumen
            </h1>
            <p className="mt-1 text-sm text-[#4B5E76]">
              Mencatat dan menempatkan berkas fisik (Hardcopy) ke Rak dan Box menggunakan scan QR atau foto dokumen.
            </p>
          </div>
          <button
            type="button"
            onClick={loadLists}
            className="flex items-center gap-2 rounded-lg border border-[#CBD7E3] bg-white px-3.5 py-2 text-xs font-medium text-[#1E3A5F] shadow-2xs hover:bg-[#F8FAFC]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoadingList ? 'animate-spin' : ''}`} />
            <span>Segarkan Data</span>
          </button>
        </div>

        {/* Tab Navigasi */}
        <div className="flex border-b border-[#CBD7E3]">
          <button
            type="button"
            onClick={() => setActiveTab('riwayat')}
            className={`flex items-center gap-2 border-b-2 px-5 py-3 text-xs font-semibold uppercase tracking-wider transition-all ${
              activeTab === 'riwayat'
                ? 'border-[#1E3A5F] text-[#1E3A5F]'
                : 'border-transparent text-[#64748B] hover:text-[#1E3A5F]'
            }`}
          >
            <History className="h-4 w-4" />
            <span>Riwayat Penyimpanan</span>
            {pendingTransfers.length > 0 && (
              <span className="rounded-full bg-[#D64545] px-2 py-0.5 text-[10px] font-bold text-white" title="Menunggu konfirmasi Anda">
                {pendingTransfers.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('scan')}
            className={`flex items-center gap-2 border-b-2 px-5 py-3 text-xs font-semibold uppercase tracking-wider transition-all ${
              activeTab === 'scan'
                ? 'border-[#1E3A5F] text-[#1E3A5F]'
                : 'border-transparent text-[#64748B] hover:text-[#1E3A5F]'
            }`}
          >
            <Scan className="h-4 w-4" />
            <span>Pindai &amp; Simpan Dokumen</span>
          </button>
        </div>

        {/* ======================================================== */}
        {/* TAB 1: PINDAI & AJUKAN SERAH TERIMA                     */}
        {/* ======================================================== */}
        {activeTab === 'scan' && (
          <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
            {/* Kolom Kiri: Input Pemindaian (USB Barcode Scanner & Kamera HP) */}
            <div className="space-y-6">
              <div className="rounded-xl border border-[#CBD7E3] bg-white p-6 shadow-xs">
                <div className="flex items-center justify-between border-b border-[#CBD7E3] pb-4 mb-5">
                  <div className="flex items-center gap-2.5">
                    <Scan className="h-5 w-5 text-[#1E3A5F]" />
                    <div>
                      <h2 className="text-base font-semibold text-[#111827]">
                        Pemindaian Kode Arsip
                      </h2>
                      <p className="text-xs text-[#4B5E76]">
                        Gunakan kamera HP, alat pemindai barcode, atau ketik kode arsip secara manual
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (isCameraActive) stopCamera()
                      else startCamera()
                    }}
                    className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      isCameraActive
                        ? 'border-[#D64545] bg-[#FDECEC] text-[#D64545]'
                        : 'border-[#CBD7E3] bg-[#F8FAFC] text-[#1E3A5F] hover:bg-[#EEF7FD]'
                    }`}
                  >
                    <Camera className="h-3.5 w-3.5" />
                    <span>{isCameraActive ? 'Tutup Kamera' : 'Kamera HP'}</span>
                  </button>
                </div>

                {/* Tampilan Kamera Full-Screen via Portal ke body + visualViewport (kompatibel iPhone XR s/d iPhone 18 Pro Max & Android) */}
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
                      {/* Bar Atas Full-Screen: Switcher Mode (Scan QR | Foto Dokumen) + Tombol Tutup */}
                      <div className="relative z-40 flex items-center justify-between gap-2 bg-[#020617]/95 border-b border-white/15 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))] pb-2.5 shrink-0">
                        <div className="grid flex-1 max-w-xl grid-cols-2 gap-1.5 rounded-xl bg-white/10 p-1 text-xs">
                          <button
                            type="button"
                            onClick={() => switchCameraMode('qr')}
                            className={`flex min-h-[38px] touch-manipulation items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 font-semibold transition-all cursor-pointer ${
                              cameraMode === 'qr'
                                ? 'bg-white text-[#1E3A5F] shadow-xs'
                                : 'text-white/80 hover:text-white'
                            }`}
                          >
                            <QrCode className="h-4 w-4 text-[#38BDF8] shrink-0" />
                            <span className="whitespace-nowrap">Scan QR</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => switchCameraMode('foto')}
                            className={`flex min-h-[38px] touch-manipulation items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 font-semibold transition-all cursor-pointer ${
                              cameraMode === 'foto'
                                ? 'bg-white text-[#0284C7] shadow-xs'
                                : 'text-white/80 hover:text-white'
                            }`}
                          >
                            <Camera className="h-4 w-4 text-[#38BDF8] shrink-0" />
                            <span className="whitespace-nowrap">
                              Foto Dokumen<span className="hidden sm:inline"> (CamScanner)</span>
                            </span>
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={stopCamera}
                          aria-label="Tutup Kamera"
                          className="flex min-h-[38px] touch-manipulation items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-[#D64545] hover:border-[#D64545] transition-colors cursor-pointer shrink-0"
                        >
                          <X className="h-4 w-4" />
                          <span className="hidden sm:inline">Tutup</span>
                        </button>
                      </div>

                      {cameraMode === 'qr' ? (
                        <div className="relative flex-1 min-h-0 overflow-hidden bg-black">
                          <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
                          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                            <div className="h-56 w-56 sm:h-64 sm:w-64 animate-pulse rounded-2xl border-2 border-dashed border-[#38BDF8] bg-white/5 transition-all" />
                          </div>
                          <div className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-0 right-0 text-center px-3">
                            <span className="inline-block rounded-lg bg-black/75 px-3.5 py-1.5 text-xs font-mono text-white">
                              Mode QR/Barcode: Arahkan ke label QR dokumen (deteksi otomatis)
                            </span>
                          </div>
                        </div>
                      ) : (
                        <CamScannerView
                          videoRef={videoRef}
                          streamRef={streamRef}
                          capabilities={cameraCapabilities}
                          isOcrReading={isOcrReading}
                          capturedCount={capturedPhotos.length}
                          isFullscreen
                          onFinishCapture={stopCamera}
                          onRefreshCamera={startCamera}
                          onConfirmScan={handleConfirmCamScanner}
                        />
                      )}
                    </div>,
                    document.body
                  )}

                {cameraError && (
                  <div className="mb-4 rounded-lg bg-[#FEF3F2] p-3 text-xs text-[#B42318] flex items-start gap-2 border-l-4 border-[#B42318]">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <p>{cameraError}</p>
                  </div>
                )}

                {/* Input Scanner Utama */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    handleSearchCode()
                  }}
                  className="space-y-4"
                >
                  <div>
                    <label className="block text-xs font-medium uppercase tracking-wider text-[#1E3A5F] mb-1.5" htmlFor="barcodeInput">
                      Kode Arsip / Nomor Payment / Doc Voucher
                    </label>
                    <div className="relative">
                      <input
                        ref={scanInputRef}
                        id="barcodeInput"
                        type="text"
                        value={scanCode}
                        onChange={(e) => setScanCode(e.target.value)}
                        onKeyDown={handleKeyDownScanner}
                        placeholder="Pindai QR/barcode atau ketik kode: 2025_2000_1500013765_1900009386..."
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
                    <p className="mt-1.5 text-[11px] text-[#64748B]">
                      Arahkan pemindai barcode/QR ke label dokumen atau tekan Enter setelah mengetik kode.
                    </p>
                  </div>
                </form>

                {/* Pesan Kesalahan Scan / Simpan */}
                {scanError && (
                  <div className="mt-5 rounded-lg border-l-4 border-[#B42318] bg-[#FEF3F2] p-4 text-xs text-[#B42318] flex items-start gap-3">
                    <XCircle className="h-5 w-5 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">Gagal Memproses Penyimpanan Dokumen</p>
                      <p className="mt-0.5 leading-relaxed">{scanError}</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Ketentuan Penyimpanan Dokumen */}
              <div className="rounded-xl border border-[#CBD7E3] bg-[#F8FAFC] p-5 text-xs text-[#4B5E76] space-y-3">
                <div className="flex items-center gap-2 font-semibold text-[#1E3A5F]">
                  <ShieldCheck className="h-4 w-4" />
                  <span>Ketentuan Penyimpanan Dokumen</span>
                </div>
                <ul className="space-y-1.5 pl-5 list-disc leading-relaxed">
                  <li><strong>Mode Scan QR (Softcopy &rarr; Hardcopy):</strong> Pindai label QR dokumen yang sudah aktif untuk menempatkan berkas fisik ke Rak/Box; status tetap <strong>Aktif</strong> dan berlabel <strong>HARDCOPY</strong>.</li>
                  <li><strong>Mode Foto Fisik (Hardcopy Baru):</strong> Foto berkas fisik yang belum pernah diunggah; teks dibaca otomatis (OCR) dan masuk sebagai <strong>Draft &middot; Menunggu Atasan</strong> hingga disetujui.</li>
                  <li><strong>Lokasi Terdaftar:</strong> Penempatan fisik wajib memilih <strong>Gedung &gt; Ruangan &gt; Rak</strong> dari Master Lokasi, dan sistem mengalokasikan nomor Box secara otomatis.</li>
                </ul>
              </div>
            </div>

            {/* Kolom Kanan: Hasil Dokumen Ditemukan & Formulir Penyerahan */}
            <div>
              {scannedDoc ? (
                <div className="rounded-xl border border-[#CBD7E3] bg-white p-6 shadow-xs space-y-6 animate-in fade-in zoom-in-95 duration-150">
                  <div className="flex items-center justify-between border-b border-[#CBD7E3] pb-4">
                    <div>
                      <span className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                        Dokumen Ditemukan & Aktif
                      </span>
                      <h3 className="text-base font-serif font-bold text-[#111827] mt-0.5">
                        {scannedDoc.judul}
                      </h3>
                    </div>
                    <StampBadge status="aktif" />
                  </div>

                  {/* Detail Dokumen Terkini */}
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
                      <span className="text-[#64748B] block">Pemegang Fisik Saat Ini:</span>
                      <span className="font-medium text-[#111827]">{scannedDoc.pemegang_nama}</span>
                      <span className="text-[10px] text-[#64748B] block">{scannedDoc.pemegang_jabatan}</span>
                    </div>
                    <div>
                      <span className="text-[#64748B] block">Lokasi Fisik Saat Ini:</span>
                      <span className="font-medium text-[#111827] flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-[#1E3A5F]" />
                        {scannedDoc.lokasi_saat_ini}
                      </span>
                    </div>
                  </div>

                  <form onSubmit={handleSubmitHardcopy} className="space-y-4 pt-1">
                      <div className="rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] p-3 text-xs text-[#0369A1] space-y-1">
                        <p className="font-semibold">Konfirmasi Penyimpanan Hardcopy ke Box:</p>
                        <p>
                          Dokumen yang sudah <strong>Aktif (Softcopy)</strong> akan langsung ditempatkan ke Rak/Box pilihan Anda. Status{' '}
                          <strong>tetap Aktif</strong> (tanpa turun ke Draft) dan labelnya otomatis naik menjadi <strong>HARDCOPY</strong>.
                        </p>
                      </div>

                      <div>
                        <LokasiCascadeSelect
                          onChange={(val) => setSelectedTargetLokasi(val)}
                          required
                          label="LOKASI RAK PENYIMPANAN HARDCOPY (MASTER LOKASI)"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium uppercase tracking-wider text-[#1E3A5F] mb-1.5" htmlFor="inputKetHardcopy">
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
                          onClick={() => setScannedDoc(null)}
                          className="px-4 py-2 text-xs font-medium text-[#64748B] hover:text-[#111827]"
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
                              <span>Simpan ke Box (Konfirmasi Hardcopy)</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </>
                          )}
                        </button>
                      </div>
                    </form>
                </div>
              ) : capturedPhotos.length > 0 ? (
                <div className="rounded-xl border border-[#BAE6FD] bg-white p-6 shadow-xs space-y-5 animate-in fade-in zoom-in-95 duration-150">
                  <div className="flex items-start justify-between gap-3 border-b border-[#ECEEF5] pb-3.5">
                    <div>
                      <span className="text-[11px] uppercase tracking-wider text-[#0284C7] font-bold">
                        Hardcopy Baru dari Kamera ({capturedPhotos.length} halaman)
                      </span>
                      <h3 className="text-base font-bold text-[#111827] mt-0.5">
                        Daftarkan Berkas Fisik &rarr; Draft Menunggu Atasan
                      </h3>
                    </div>
                    <StampBadge status="menunggu_persetujuan" />
                  </div>

                  {/* Preview Thumbnail Foto */}
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {capturedPhotos.map((src, i) => (
                      <div key={i} className="group relative h-20 w-16 shrink-0 overflow-hidden rounded-lg border border-[#CBD7E3] bg-[#F8FAFC]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={src} alt={`Halaman ${i + 1}`} className="h-full w-full object-cover" />
                        <button
                          type="button"
                          title={`Hapus halaman ${i + 1}`}
                          onClick={() => setCapturedPhotos((prev) => prev.filter((_, idx) => idx !== i))}
                          className="absolute top-0.5 right-0.5 rounded-full bg-black/70 p-0.5 text-white opacity-90 hover:bg-[#D64545] cursor-pointer"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                        <span className="absolute bottom-0.5 right-0.5 rounded bg-black/70 px-1 text-[9px] font-bold text-white">
                          {i + 1}
                        </span>
                      </div>
                    ))}
                  </div>

                  <form onSubmit={handleSubmitNewHardcopy} className="space-y-3.5 text-xs">
                    <div>
                      <label className="block font-semibold text-[#1F2333] mb-1">
                        Judul Dokumen <span className="text-[#D64545]">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={newDocForm.judul}
                        onChange={(e) => setNewDocForm({ ...newDocForm, judul: e.target.value })}
                        placeholder="Terisi otomatis dari OCR atau ketik manual"
                        className="w-full h-9 px-3 rounded-lg border border-[#CBD7E3] bg-white text-[#111827]"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold text-[#1F2333] mb-1">
                          Nomor Payment / PPL (10 Digit) <span className="text-[#D64545]">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={10}
                          value={newDocForm.nomorPpl}
                          onChange={(e) =>
                            setNewDocForm({ ...newDocForm, nomorPpl: e.target.value.replace(/\D/g, '').slice(0, 10) })
                          }
                          placeholder="1500013765"
                          className="w-full h-9 px-3 rounded-lg border border-[#CBD7E3] bg-white font-mono text-[#111827]"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-[#1F2333] mb-1">
                          Nomor Doc Voucher (10 Digit)
                        </label>
                        <input
                          type="text"
                          maxLength={10}
                          value={newDocForm.docVoucher}
                          onChange={(e) =>
                            setNewDocForm({ ...newDocForm, docVoucher: e.target.value.replace(/\D/g, '').slice(0, 10) })
                          }
                          placeholder="Kosongkan = otomatis sistem"
                          className="w-full h-9 px-3 rounded-lg border border-[#CBD7E3] bg-white font-mono text-[#111827]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold text-[#1F2333] mb-1">
                          Kategori <span className="text-[#D64545]">*</span>
                        </label>
                        <select
                          required
                          value={newDocForm.kategoriId}
                          onChange={(e) => setNewDocForm({ ...newDocForm, kategoriId: e.target.value })}
                          className="w-full h-9 px-2.5 rounded-lg border border-[#CBD7E3] bg-white text-[#111827]"
                        >
                          <option value="">-- Pilih Kategori --</option>
                          {kategoriOptions.map((k) => (
                            <option key={k.id} value={k.id}>{k.nama}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-[#1F2333] mb-1">
                          Tanggal Dokumen <span className="text-[#D64545]">*</span>
                        </label>
                        <input
                          type="date"
                          required
                          value={newDocForm.tanggalDokumen}
                          onChange={(e) => setNewDocForm({ ...newDocForm, tanggalDokumen: e.target.value })}
                          className="w-full h-9 px-3 rounded-lg border border-[#CBD7E3] bg-white text-[#111827]"
                        />
                      </div>
                    </div>

                    <LokasiCascadeSelect
                      onChange={(val) => setSelectedTargetLokasi(val)}
                      required
                      label="LOKASI RAK PENYIMPANAN HARDCOPY (MASTER LOKASI)"
                    />

                    {scanError && (
                      <div className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-xs text-[#B42318] flex items-start gap-2">
                        <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
                        <span>{scanError}</span>
                      </div>
                    )}

                    <div className="pt-2 flex items-center justify-between border-t border-[#ECEEF5]">
                      <button
                        type="button"
                        onClick={() => setCapturedPhotos([])}
                        className="px-3.5 py-2 text-xs font-medium text-[#64748B] hover:text-[#111827]"
                      >
                        Hapus Foto
                      </button>
                      <button
                        type="submit"
                        disabled={isSubmittingNewHardcopy || isOcrReading}
                        className="px-4 py-2.5 bg-[#3BA4E8] hover:bg-[#2A92D6] text-white text-xs font-semibold rounded-lg flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                      >
                        {isSubmittingNewHardcopy ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Mengirim ke Daftar Dokumen...</span>
                          </>
                        ) : (
                          <>
                            <span>Simpan Hardcopy &amp; Ajukan Atasan</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[#CBD7E3] bg-white p-12 text-center text-xs text-[#64748B]">
                  <Scan className="mx-auto h-12 w-12 text-[#94A3B8] stroke-1 mb-3" />
                  <p className="font-semibold text-sm text-[#111827]">Menunggu Pemindaian QR atau Foto Berkas Fisik</p>
                  <p className="mt-1 text-[#4B5E76] max-w-sm mx-auto">
                    Nyalakan <strong>Kamera HP</strong> untuk memindai QR dokumen yang sudah ada, <strong>atau klik Foto Berkas Fisik</strong> jika berkas hardcopy belum pernah diunggah sebelumnya.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 2: RIWAYAT SERAH TERIMA                              */}
        {/* ======================================================== */}
        {activeTab === 'riwayat' && (
          <div className="rounded-xl border border-[#CBD7E3] bg-white p-6 shadow-xs space-y-4">
            <div className="border-b border-[#CBD7E3] pb-4">
              <h2 className="text-base font-semibold text-[#111827]">
                Penyimpanan Dokumen
              </h2>
              <p className="text-xs text-[#4B5E76]">
                Daftar riwayat penyimpanan berkas fisik (Hardcopy) ke Rak dan Box di Ruang Arsip.
              </p>
            </div>

            {historyTransfers.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#CBD7E3] p-10 text-center text-xs text-[#64748B]">
                <p>Belum ada rekaman penyimpanan dokumen dalam sistem.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#CBD7E3] bg-[#F8FAFC] text-[#1E3A5F] font-semibold uppercase tracking-wider text-[11px]">
                      <th className="py-3 px-3 w-12 text-center">No.</th>
                      <th className="py-3 px-3">Tanggal</th>
                      <th className="py-3 px-3">Judul Arsip Dokumen</th>
                      <th className="py-3 px-3">Petugas</th>
                      <th className="py-3 px-3">Asal / Sumber</th>
                      <th className="py-3 px-3">Lokasi Rak &amp; Box</th>
                      <th className="py-3 px-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {historyTransfers.map((item, idx) => (
                      <tr key={item.id} className="hover:bg-[#F8FAFC]">
                        <td className="py-3 px-3 text-center font-medium text-[#64748B]">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap text-[#64748B]">
                          {(() => {
                            const d = new Date(item.tanggal_serah)
                            if (Number.isNaN(d.getTime())) return '-'
                            return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
                          })()}
                        </td>
                        <td className="py-3 px-3">
                          <Link
                            href={`/dokumen/${item.dokumen_id}`}
                            className="font-mono font-bold text-[#1E3A5F] hover:underline block min-w-[120px] max-w-[200px]"
                          >
                            <KodeArsip kode={item.dokumen?.kode_arsip} />
                          </Link>
                          <span className="text-[11px] text-[#4B5E76] line-clamp-1">
                            {item.dokumen?.judul}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-[#111827]">
                          <span className="font-medium block">{item.penyerah?.nama_lengkap || '-'}</span>
                          <span className="text-[10px] text-[#64748B]">{item.penyerah?.jabatan || 'PIC Arsip'}</span>
                        </td>
                        <td className="py-3 px-3 text-[#4B5E76]">
                          <span className="block">{item.dari_lokasi || '-'}</span>
                        </td>
                        <td className="py-3 px-3 text-[#4B5E76] whitespace-nowrap">
                          {item.ke_lokasi}
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          <span
                            className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                              item.status_serah === 'Diterima'
                                ? 'bg-[#E7F6EC] text-[#2F9E5B]'
                                : item.status_serah === 'Ditolak'
                                ? 'bg-[#FDECEC] text-[#D64545]'
                                : 'bg-[#FFF4DE] text-[#C98A1B]'
                            }`}
                          >
                            {item.status_serah}
                          </span>
                          {pendingTransfers.some((p) => p.id === item.id) && (
                            <div className="mt-2 flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectModalItem(item)
                                  setRejectReason('')
                                }}
                                className="rounded-lg border border-[#D64545] bg-white px-2.5 py-1 text-[11px] font-medium text-[#D64545] hover:bg-[#FDECEC] cursor-pointer"
                              >
                                Tolak
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmModalItem(item)}
                                className="rounded-lg bg-[#1E3A5F] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#162A45] cursor-pointer"
                              >
                                Terima
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

      </div>

      {/* ======================================================== */}
      {/* MODAL KONFIRMASI TERIMA                                  */}
      {/* ======================================================== */}
      {confirmModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-xl border border-[#CBD7E3] bg-white p-6 shadow-2xl space-y-4">
            <div className="border-b border-[#CBD7E3] pb-3">
              <h3 className="text-base font-serif font-bold text-[#111827]">
                Konfirmasi Penerimaan Fisik Dokumen
              </h3>
              <p className="text-xs text-[#4B5E76] mt-0.5">
                Pastikan Anda telah memegang berkas fisik dokumen ini secara nyata.
              </p>
            </div>

            <div className="rounded-lg bg-[#F8FAFC] p-3 border border-[#E2E8F0] text-xs space-y-1.5">
              <div>
                <span className="text-[#64748B]">Kode Arsip:</span>{' '}
                <strong className="font-mono text-[#1E3A5F]">{confirmModalItem.dokumen?.kode_arsip}</strong>
              </div>
              <div>
                <span className="text-[#64748B]">Judul:</span>{' '}
                <span className="font-medium text-[#111827]">{confirmModalItem.dokumen?.judul}</span>
              </div>
              <div>
                <span className="text-[#64748B]">Penyerah:</span>{' '}
                <span>{confirmModalItem.penyerah?.nama_lengkap}</span>
              </div>
              <div>
                <span className="text-[#64748B]">Lokasi Penyimpanan Baru:</span>{' '}
                <strong className="text-[#1E3A5F]">{confirmModalItem.ke_lokasi}</strong>
              </div>
            </div>

            <p className="text-xs text-[#4B5E76] leading-relaxed">
              Setelah dikonfirmasi, Anda akan resmi tercatat sebagai <strong>Pemegang Saat Ini</strong> pada dokumen ini dan sistem akan menerbitkan lembar Berita Acara Serah Terima (BAST) PDF resmi.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#CBD7E3]">
              <button
                type="button"
                disabled={isActionLoading}
                onClick={() => setConfirmModalItem(null)}
                className="px-3.5 py-2 text-xs font-medium text-[#64748B] hover:text-[#111827]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isActionLoading}
                onClick={() => handleConfirmReceive(confirmModalItem)}
                className="px-4 py-2 bg-[#1E3A5F] hover:bg-[#162A45] text-white text-xs font-medium rounded-lg flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shadow-2xs"
              >
                {isActionLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Memproses...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Ya, Saya Terima Fisik Dokumen</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL TOLAK SERAH TERIMA                                 */}
      {/* ======================================================== */}
      {rejectModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-xl border border-[#CBD7E3] bg-white p-6 shadow-2xl space-y-4">
            <div className="border-b border-[#CBD7E3] pb-3">
              <h3 className="text-base font-serif font-bold text-[#D64545]">
                Tolak Penerimaan Fisik Dokumen
              </h3>
              <p className="text-xs text-[#4B5E76] mt-0.5">
                Pemegang fisik dan lokasi dokumen akan tetap berada pada pihak penyerah.
              </p>
            </div>

            <div className="text-xs text-[#4B5E76]">
              Dokumen: <strong className="font-mono text-[#111827]">{rejectModalItem.dokumen?.kode_arsip}</strong>
            </div>

            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-[#1E3A5F] mb-1.5" htmlFor="alasanTolak">
                Alasan Penolakan <span className="text-red-500">*</span>
              </label>
              <textarea
                id="alasanTolak"
                rows={3}
                required
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Contoh: Berkas fisik tidak lengkap / dokumen belum diserahkan ke meja saya..."
                className="w-full p-3 text-xs bg-[#F8FAFC] border border-[#CBD7E3] rounded-lg focus:outline-none focus:border-[#1E3A5F] text-[#111827]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#CBD7E3]">
              <button
                type="button"
                disabled={isActionLoading}
                onClick={() => setRejectModalItem(null)}
                className="px-3.5 py-2 text-xs font-medium text-[#64748B] hover:text-[#111827]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isActionLoading || !rejectReason.trim()}
                onClick={handleRejectReceive}
                className="px-4 py-2 bg-[#D64545] hover:bg-[#B42318] text-white text-xs font-medium rounded-lg flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shadow-2xs"
              >
                {isActionLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Menolak...</span>
                  </>
                ) : (
                  <span>Konfirmasi Penolakan</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  )
}

