'use client'

import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { AppLayout } from '@/components/layout/app-layout'
import { playNotifSound } from '@/lib/notif-sound'
import { type ExtractedDocMetadata } from '@/lib/extract-doc-metadata'
import { bacaPdfDanOcrDiBrowser, buatPdfDariGambarKamera } from '@/lib/baca-pdf-browser'
import { deteksiTtePdfFile, type HasilDeteksiTtePdf } from '@/lib/deteksi-tte-pdf'
import { CamScannerView, type HasilOcrKamera } from '@/components/serah-terima/camscanner-view'
import {
  CameraCapabilitiesInfo,
  applyCameraEnhancements,
  getFallbackCameraConstraints,
  getOptimalCameraConstraints,
} from '@/lib/camscanner'
import {
  ArrowLeft,
  FileText,
  CheckCircle2,
  AlertCircle,
  Paperclip,
  Trash2,
  Loader2,
  Mic,
  MicOff,
  X,
  Camera,
  Building2,
  QrCode,
  UploadCloud,
  FileUp,
  ShieldCheck,
  ShieldAlert,
  Calendar,
  Eye,
  ExternalLink,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { KategoriDokumen, UserRole } from '@/types'
import { validateKodeArsipSIG } from '@/lib/kode-arsip'
import { openCameraStream, startQrDetectionLoop } from '@/lib/camera-qr'

type BerkasUnggah = { jenis: 'utama' | 'lampiran'; file: File }

// Minta izin ke server, lalu unggah langsung ke Supabase Storage (melewati batas body request hosting).
// Mengembalikan path sementara tiap berkas, urut sama dengan input.
async function unggahLangsung(daftar: BerkasUnggah[]): Promise<string[]> {
  const izinRes = await fetch('/api/dokumen/sesi-unggah', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      berkas: daftar.map((b) => ({ jenis: b.jenis, nama: b.file.name, ukuran: b.file.size })),
    }),
  })
  const izin = await izinRes.json().catch(() => ({}))
  if (!izinRes.ok) throw new Error(izin.error || 'Gagal menyiapkan unggahan berkas.')

  const storage = createClient().storage.from('arsip-aktif')
  const paths: string[] = []
  for (let i = 0; i < daftar.length; i++) {
    const { path, token } = izin.berkas[i] as { path: string; token: string }
    const { error } = await storage.uploadToSignedUrl(path, token, daftar[i].file, {
      contentType: daftar[i].file.type || undefined,
    })
    if (error) throw new Error(`Gagal mengunggah "${daftar[i].file.name}": ${error.message}`)
    paths.push(path)
  }
  return paths
}
import { LokasiCascadeSelect, LokasiCascadeValue } from '@/components/documents/lokasi-cascade-select'
import { RekomendasiBoksPicker, type PilihanBoksValue } from '@/components/documents/rekomendasi-boks-picker'

interface UnitInfo {
  id: string
  nama: string
  kode_perusahaan: string
}

export default function UploadDokumenPage() {
  const router = useRouter()
  const [currentUserRole, setCurrentUserRole] = useState<UserRole | null>(null)
  const [unitInfo, setUnitInfo] = useState<UnitInfo>({ id: '', nama: 'Keuangan', kode_perusahaan: '2000' })
  const [unitList, setUnitList] = useState<UnitInfo[]>([])
  const [nextDocVoucher, setNextDocVoucher] = useState('1900000001')
  const [kategoriList, setKategoriList] = useState<KategoriDokumen[]>([])
  const [loadingInitial, setLoadingInitial] = useState(true)

  // Field Form Wajib
  const [judul, setJudul] = useState('')
  const [kategoriId, setKategoriId] = useState('')
  const [tanggalDokumen, setTanggalDokumen] = useState(() => new Date().toISOString().slice(0, 10))
  const [tanggalInputText, setTanggalInputText] = useState(() => {
    const iso = new Date().toISOString().slice(0, 10)
    const [, m, d] = iso.split('-')
    return `${d}/${m}`
  })
  const [tahunDokumenInput, setTahunDokumenInput] = useState('')
  const datePickerRef = useRef<HTMLInputElement | null>(null)
  const [docVoucherInput, setDocVoucherInput] = useState('')
  const [jumlahHalaman, setJumlahHalaman] = useState<number | ''>('')

  // Nomor Payment / PPL (1 field utama untuk SIG)
  const [nomorPpl, setNomorPpl] = useState('')
  const [isNonPayment, setIsNonPayment] = useState(false)
  const [autoDetectStatus, setAutoDetectStatus] = useState<'idle' | 'reading' | 'found' | 'not_found'>('idle')
  const [kodePerusahaanBerkas, setKodePerusahaanBerkas] = useState('')
  const [nomorDokumenNonPayment, setNomorDokumenNonPayment] = useState('')

  // Jenis Dokumen (default: Hardcopy karena sebagian besar dokumen memiliki berkas fisik)
  const [jenisDokumen, setJenisDokumen] = useState<'hardcopy' | 'digital'>('hardcopy')
  const [tteResult, setTteResult] = useState<HasilDeteksiTtePdf | null>(null)
  const [isCheckingTte, setIsCheckingTte] = useState(false)
  const [tteAutoSwitched, setTteAutoSwitched] = useState(false)

  // Field Form Opsional
  const [penandatangan, setPenandatangan] = useState('')
  const [deskripsi, setDeskripsi] = useState('')
  const [selectedLokasi, setSelectedLokasi] = useState<LokasiCascadeValue | null>(null)
  const [selectedBoks, setSelectedBoks] = useState<PilihanBoksValue | null>(null)
  const [preselectedRakId, setPreselectedRakId] = useState<string>('')

  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const rakId = params.get('rak_id')
    if (rakId) {
      setPreselectedRakId(rakId)
      setJenisDokumen('hardcopy')
    }
  }, [])

  // Berkas
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [isDraggingMain, setIsDraggingMain] = useState(false)
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null)
  const [showPreviewModal, setShowPreviewModal] = useState(false)

  useEffect(() => {
    if (!selectedFile) {
      setPreviewPdfUrl(null)
      setShowPreviewModal(false)
      return
    }
    const url = URL.createObjectURL(selectedFile)
    setPreviewPdfUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [selectedFile])
  const [capturedPhotos, setCapturedPhotos] = useState<string[]>([])
  const [isOcrReading, setIsOcrReading] = useState(false)
  const [lampiranFiles, setLampiranFiles] = useState<File[]>([])

  // State Submisi & Notifikasi
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  // Scanner & CamScanner Fullscreen State
  const [isScanning, setIsScanning] = useState(false)
  const [cameraMode, setCameraMode] = useState<'qr' | 'foto'>('qr')
  const cameraModeRef = useRef<'qr' | 'foto'>('qr')
  const [vvBox, setVvBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null)
  const [cameraCapabilities, setCameraCapabilities] = useState<CameraCapabilitiesInfo>({
    hasTorch: false,
    hasFocusMode: false,
    maxZoom: null,
    minZoom: null,
  })
  const [cameraError, setCameraError] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const stopQrLoopRef = useRef<(() => void) | null>(null)
  const autoOpenedFotoRef = useRef(false)
  const utamaPathRef = useRef<string | null>(null)
  const bacaKeRef = useRef(0)
  const [formKey, setFormKey] = useState(0)
  const [peringatanBerkas, setPeringatanBerkas] = useState('')
  const [peringatanLampiran, setPeringatanLampiran] = useState('')

  const switchCameraMode = (mode: 'qr' | 'foto') => {
    cameraModeRef.current = mode
    setCameraMode(mode)
  }

  // Hitung Token Kode Arsip Otomatis (R.03)
  const tahunDokumen = tahunDokumenInput.trim()
  const displayTahun = tahunDokumen || '____'
  const kodePerusahaan = unitInfo.kode_perusahaan || '2000'
  const displayPayment = nomorPpl.trim() ? nomorPpl.trim() : '__________'
  const displayDocVoucher = docVoucherInput.trim() ? docVoucherInput.trim() : '__________'

  const compositeKodeArsip = isNonPayment
    ? nomorDokumenNonPayment.trim()
    : `${tahunDokumen}_${kodePerusahaan}_${nomorPpl.trim()}_${docVoucherInput.trim() || nextDocVoucher}`

  const kodeValidation = validateKodeArsipSIG(
    isNonPayment ? nomorDokumenNonPayment.trim() : `${tahunDokumen}_${kodePerusahaan}_${nomorPpl.trim() || '0000000000'}_${docVoucherInput.trim() || nextDocVoucher}`
  )

  // Load Info Entri (Unit, Next Doc Voucher, Kategori)
  useEffect(() => {
    async function init() {
      try {
        const supabase = createClient()
        const {
          data: { user },
        } = await supabase.auth.getUser()

        if (!user) {
          router.push('/login')
          return
        }

        // Ambil info entri dari API khusus
        const [infoRes, katsRes, unitsRes] = await Promise.all([
          fetch('/api/dokumen/info-entri'),
          supabase.from('kategori_dokumen').select('*').eq('is_active', true).order('nama'),
          supabase.from('unit_organisasi').select('id, nama, kode_perusahaan').order('nama'),
        ])

        if (unitsRes.data && unitsRes.data.length > 0) {
          setUnitList(unitsRes.data as UnitInfo[])
        }

        if (infoRes.ok) {
          const infoData = await infoRes.json()
          setCurrentUserRole(infoData.userRole)
          if (infoData.unit) {
            setUnitInfo(infoData.unit)
          }
          if (infoData.nextDocVoucher) {
            setNextDocVoucher(infoData.nextDocVoucher)
          }
        }

        if (katsRes.data && katsRes.data.length > 0) {
          setKategoriList(katsRes.data as KategoriDokumen[])
          setKategoriId(katsRes.data[0].id)
        }

      } catch (err) {
        console.error('Gagal inisialisasi form upload:', err)
        setErrorMsg('Gagal memuat parameter entri dokumen dari server.')
      } finally {
        setLoadingInitial(false)
      }
    }

    init()
  }, [router])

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

  // Pastikan stream tetap terpasang ke elemen <video> saat berganti mode QR <-> CamScanner
  useEffect(() => {
    if (!isScanning || !streamRef.current || !videoRef.current) return
    if (videoRef.current.srcObject !== streamRef.current) {
      videoRef.current.srcObject = streamRef.current
      videoRef.current.play().catch(() => { })
    }
  }, [isScanning, cameraMode])

  // Sinkronkan visualViewport saat kamera fullscreen aktif (kompatibel iOS Safari/Chrome & Android)
  useEffect(() => {
    if (!isScanning) {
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
    const blockMultiTouchPageZoom = (e: TouchEvent) => {
      if (e.touches.length > 1) e.preventDefault()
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
  }, [isScanning])

  // Camera Scanner & CamScanner Handler (MediaDevices getUserMedia + BarcodeDetector / jsQR)
  const startCamera = async (initialMode: 'qr' | 'foto' = 'qr') => {
    stopQrLoopRef.current?.()
    stopQrLoopRef.current = null
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    switchCameraMode(initialMode)
    setIsScanning(true)
    setCameraError(null)

    try {
      const stream = await openCameraStream([
        ...(initialMode === 'foto' ? [getFallbackCameraConstraints()] : [getOptimalCameraConstraints(), getFallbackCameraConstraints()]),
      ])
      streamRef.current = stream
      const caps = await applyCameraEnhancements(stream)
      setCameraCapabilities(caps)

      if (videoRef.current) {
        videoRef.current.srcObject = stream
        videoRef.current.play().catch(() => { })
      }

      stopQrLoopRef.current = startQrDetectionLoop({
        videoRef,
        streamRef,
        isPaused: () => cameraModeRef.current !== 'qr',
        onDetected: (rawValue) => {
          const val = rawValue.trim()
          const sigMatch = val.match(/^(\d{4})_(\d{4})_(\d{10})_(\d{10})$/)
          if (sigMatch) {
            setIsNonPayment(false)
            setTahunDokumenInput(sigMatch[1])
            setNomorPpl(sigMatch[3])
            setDocVoucherInput(sigMatch[4])
          } else {
            const digitsOnly = val.replace(/\D/g, '')
            if (isNonPayment) {
              setNomorDokumenNonPayment(val)
            } else if (digitsOnly.length >= 10) {
              setNomorPpl(digitsOnly.slice(0, 10))
            } else {
              setNomorPpl(digitsOnly || val)
            }
          }
          playNotifSound()
          stopCamera()
        },
      })
    } catch (err: unknown) {
      console.error('Camera error:', err)
      stopCamera()
      const msg = err instanceof Error ? err.message : 'Gagal mengakses kamera perangkat.'
      setCameraError(msg)
    }
  }

  // Buka kamera otomatis jika datang dari tombol "Scan / Foto Dokumen" (/dokumen/upload?mode=foto)
  useEffect(() => {
    if (loadingInitial || autoOpenedFotoRef.current) return
    if (currentUserRole && currentUserRole !== 'pic_aktif') return
    const mode = new URLSearchParams(window.location.search).get('mode')
    if (mode === 'foto') {
      autoOpenedFotoRef.current = true
      setJenisDokumen('hardcopy')
      startCamera('foto')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadingInitial, currentUserRole])

  // Terima hasil scan kamera (CamScanner) & isi metadata otomatis lewat OCR
  const handleConfirmCamScanner = async ({
    dataUrl,
    ocr,
  }: {
    dataUrl: string
    ocr: Promise<HasilOcrKamera>
  }) => {
    setSelectedFile(null)
    utamaPathRef.current = null
    setJenisDokumen('hardcopy')
    setErrorMsg(null)
    setPeringatanBerkas('')
    setCapturedPhotos((prev) => {
      const next = [...prev, dataUrl]
      setJumlahHalaman(next.length)
      return next
    })
    setIsOcrReading(true)
    setAutoDetectStatus('reading')

    try {
      const { metadata } = await ocr
      if (metadata.judul && !judul) setJudul(metadata.judul)
      if (metadata.nomorPpl && !nomorPpl) {
        setIsNonPayment(false)
        setNomorPpl(metadata.nomorPpl)
      }
      if (metadata.docVoucher && !docVoucherInput) {
        setDocVoucherInput(metadata.docVoucher)
      }
      if (metadata.tanggalDokumen) {
        setTanggalDokumen(metadata.tanggalDokumen)
        const [y, m, d] = metadata.tanggalDokumen.split('-')
        if (y && m && d) setTanggalInputText(`${d}/${m}`)
        setTahunDokumenInput(metadata.tanggalDokumen.slice(0, 4))
      } else if (metadata.tahun) {
        setTahunDokumenInput(metadata.tahun)
      }
      if (metadata.kodePerusahaan) {
        setKodePerusahaanBerkas(metadata.kodePerusahaan)
      }
      if (metadata.nomorPpl || metadata.docVoucher) {
        setAutoDetectStatus('found')
      } else {
        setAutoDetectStatus('not_found')
      }
    } catch (err) {
      console.warn('OCR kamera gagal membaca teks:', err)
      setAutoDetectStatus('not_found')
    } finally {
      setIsOcrReading(false)
    }
  }

  const stopCamera = () => {
    stopQrLoopRef.current?.()
    stopQrLoopRef.current = null
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    setIsScanning(false)
    setCameraError(null)
  }

  // Helper pembuat deskripsi/catatan otomatis berdasarkan metadata berkas & form
  const generateAutoDeskripsi = (file: File | null, currJudul: string, currKatId: string, currPpl: string) => {
    const parts: string[] = []
    const katName = kategoriList.find((k) => k.id === currKatId)?.nama || ''

    if (file) {
      const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ')
      parts.push(`Berkas: ${file.name}`)
    }

    if (katName) {
      parts.push(`Kategori: ${katName}`)
    }

    if (currPpl) {
      parts.push(`No. Payment/PPL: ${currPpl}`)
    }

    if (currJudul) {
      parts.push(`Perihal: ${currJudul}`)
    }

    return parts.length > 0 ? parts.join(' | ') : ''
  }

  // Kembalikan seluruh isian ke kondisi awal (tombol Kosongkan dan setelah upload berhasil)
  const resetForm = () => {
    setJudul('')
    setKategoriId(kategoriList[0]?.id || '')
    setNomorPpl('')
    setDocVoucherInput('')
    setIsNonPayment(false)
    setNomorDokumenNonPayment('')
    setAutoDetectStatus('idle')
    setKodePerusahaanBerkas('')
    setJumlahHalaman('')
    const todayIso = new Date().toISOString().slice(0, 10)
    const [, tm, td] = todayIso.split('-')
    setTanggalDokumen(todayIso)
    setTanggalInputText(`${td}/${tm}`)
    setTahunDokumenInput('')
    setPenandatangan('')
    setDeskripsi('')
    setSelectedFile(null)
    setCapturedPhotos([])
    setIsOcrReading(false)
    setLampiranFiles([])
    setSelectedLokasi(null)
    setSelectedBoks(null)
    setJenisDokumen('hardcopy')
    setErrorMsg(null)
    setPeringatanBerkas('')
    setPeringatanLampiran('')
    utamaPathRef.current = null
    bacaKeRef.current += 1 // abaikan hasil baca berkas yang masih berjalan
    setFormKey((k) => k + 1) // pasang ulang form: pilihan lokasi dan input berkas ikut kosong
  }

  // File Upload Handlers
  const processMainFile = async (file: File) => {
    setPeringatanBerkas('')
    const fileNameLower = file.name.toLowerCase()
    if (!fileNameLower.endsWith('.pdf')) {
      setErrorMsg('Berkas dokumen utama harus berformat PDF.')
      return
    }
    if (file.size > 30 * 1024 * 1024) {
      setErrorMsg('Ukuran berkas utama melebihi batas maksimal 30 MB.')
      return
    }
    // Ganti berkas: buang hasil bacaan berkas sebelumnya
    if (selectedFile) {
      setTahunDokumenInput('')
      setNomorPpl('')
      setDocVoucherInput('')
      setJudul('')
      setJumlahHalaman('')
    }
    setAutoDetectStatus('idle')
    setKodePerusahaanBerkas('')
    setCapturedPhotos([])
    setSelectedFile(file)
    setTteResult(null)
    setTteAutoSwitched(false)
    setIsCheckingTte(true)
    utamaPathRef.current = null
    setErrorMsg(null)

    // Dari isi berkas dibaca: tahun, kode perusahaan, no. payment, doc voucher, judul, jumlah halaman.
    // Field lain tetap diisi manual.
    let extracted: ExtractedDocMetadata = {}
    let gagalBaca = ''
    setAutoDetectStatus('reading')
    const bacaKe = ++bacaKeRef.current

    // Jalankan deteksi TTE kriptografis (struktur PDF + sertifikat X.509/PKCS#7) secara instan & paralel
    deteksiTtePdfFile(file)
      .then((hasilTte) => {
        if (bacaKe !== bacaKeRef.current) return
        setTteResult(hasilTte)
        setIsCheckingTte(false)
        if (hasilTte.terdeteksiTte) {
          setJenisDokumen('digital')
          setTteAutoSwitched(true)
          const signerName = hasilTte.daftarTandaTangan[0]?.penandatangan
          if (signerName) {
            setPenandatangan((prev) => (prev.trim() ? prev : signerName))
          }
        }
      })
      .catch((tteErr) => {
        console.warn('Gagal memeriksa TTE PDF:', tteErr)
        if (bacaKe === bacaKeRef.current) setIsCheckingTte(false)
      })
    try {
      // Mulai unggah ke Storage secara paralel di latar belakang agar submit nanti instan
      unggahLangsung([{ jenis: 'utama', file }])
        .then(([path]) => {
          if (bacaKe === bacaKeRef.current) utamaPathRef.current = path
        })
        .catch((e) => console.warn('Unggah awal latar belakang tertunda:', e))

      // Baca teks PDF & OCR halaman scan langsung di browser (cepat seperti localhost, 100% bebas 404/504 Vercel)
      const hasil = await bacaPdfDanOcrDiBrowser(file, () => bacaKe !== bacaKeRef.current)
      extracted = hasil.metadata
    } catch (err) {
      console.warn('Gagal membaca isi berkas:', err)
      gagalBaca = err instanceof Error ? err.message : 'Gagal membaca isi berkas PDF di browser.'
    }

    // Formulir sudah dikosongkan atau berkas diganti saat masih membaca
    if (bacaKe !== bacaKeRef.current) return
    if (gagalBaca) setErrorMsg(`${gagalBaca} Isi nomor payment dan doc voucher secara manual.`)

    // Isi judul otomatis: prioritas dari isi dokumen, cadangan dari nama berkas yang dibersihkan
    const judulDariNamaBerkas = file.name
      .replace(/\.[^/.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\b\w/g, (l) => l.toUpperCase())
    const judulOtomatis = extracted.judul || judulDariNamaBerkas
    if (judulOtomatis) setJudul(judulOtomatis)

    if (extracted.jumlahHalaman) setJumlahHalaman(extracted.jumlahHalaman)

    // Sinkronkan Tanggal Dokumen & Tahun Dokumen (agar tidak pernah bentrok/ambigu)
    if (extracted.tanggalDokumen) {
      setTanggalDokumen(extracted.tanggalDokumen)
      const [y, m, d] = extracted.tanggalDokumen.split('-')
      if (y && m && d) setTanggalInputText(`${d}/${m}`)
      setTahunDokumenInput(extracted.tanggalDokumen.slice(0, 4))
    } else if (extracted.tahun) {
      setTahunDokumenInput(extracted.tahun)
      setTanggalDokumen((prev) => {
        const suffix = prev && prev.length >= 10 ? prev.slice(4) : `-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`
        return `${extracted.tahun}${suffix}`
      })
    }

    if (extracted.nomorPpl) setNomorPpl(extracted.nomorPpl)
    if (extracted.docVoucher) setDocVoucherInput(extracted.docVoucher)
    // Kode perusahaan tetap dari Master Organisasi; hasil bacaan hanya untuk dicocokkan
    setKodePerusahaanBerkas(extracted.kodePerusahaan || '')

    if (extracted.nomorPpl || extracted.docVoucher) {
      setIsNonPayment(false)
      setAutoDetectStatus('found')
    } else {
      setAutoDetectStatus('not_found')
      if ((extracted as { terpotong?: boolean }).terpotong && !gagalBaca) {
        setErrorMsg(
          'Waktu baca server habis sebelum nomor payment / doc voucher ditemukan (berkas scan panjang). Isi secara manual.'
        )
      }
    }
  }

  const handleMainFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processMainFile(e.target.files[0])
    }
  }

  const handleLampiranChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    e.target.value = '' // supaya berkas yang sama bisa dipilih lagi
    if (files.length === 0) return

    const salah = files.find((f) => !/\.(pdf|jpe?g|png)$/i.test(f.name))
    if (salah) {
      setPeringatanLampiran(`Berkas "${salah.name}" ditolak. Lampiran harus PDF, JPG, JPEG, atau PNG.`)
      return
    }
    const total = [...lampiranFiles, ...files].reduce((acc, f) => acc + f.size, 0)
    if (total > 25 * 1024 * 1024) {
      setPeringatanLampiran(
        `Ditolak: total lampiran menjadi ${(total / (1024 * 1024)).toFixed(1)} MB, melebihi batas 25 MB.`
      )
      return
    }

    setLampiranFiles((prev) => [...prev, ...files])
    setPeringatanLampiran('')
  }

  const removeLampiran = (index: number) => {
    setLampiranFiles((prev) => prev.filter((_, i) => i !== index))
    setPeringatanLampiran('')
  }

  // Submit Handler
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    // Validasi Form Wajib
    if (!jenisDokumen) {
      setErrorMsg('Pilih jenis dokumen terlebih dahulu: Dokumen Digital (tanpa fisik) atau Hardcopy (ada berkas fisik).')
      return
    }
    if (!judul.trim()) {
      setErrorMsg('Judul dokumen arsip wajib diisi.')
      return
    }
    if (!kategoriId) {
      setErrorMsg('Pilih kategori dokumen master.')
      return
    }
    if (!selectedFile && capturedPhotos.length === 0) {
      setErrorMsg('Berkas utama dokumen wajib diunggah (PDF) atau dipindai via kamera (Scan / Foto Dokumen).')
      return
    }
    if (!jumlahHalaman || Number(jumlahHalaman) <= 0) {
      setErrorMsg('Jumlah halaman (lembar fisik) wajib diisi dengan angka minimal 1 untuk alokasi box.')
      return
    }

    if (!/^\d{4}$/.test(tahunDokumen)) {
      setErrorMsg('Tahun dokumen wajib diisi 4 digit.')
      return
    }

    if (!isNonPayment && !nomorPpl.trim()) {
      setErrorMsg('Nomor payment / PPL wajib diisi (bisa diketik atau discan barcode/QR).')
      return
    }
    if (isNonPayment && !nomorDokumenNonPayment.trim()) {
      setErrorMsg('Nomor kontrak / sertifikat wajib diisi untuk dokumen non-payment.')
      return
    }
    if (jenisDokumen === 'hardcopy' && !selectedLokasi?.rakId) {
      setErrorMsg('Pilih Lokasi Fisik (Gedung > Ruangan > Rak) agar sistem menentukan rekomendasi Boks tujuan sebelum upload.')
      return
    }

    setIsSubmitting(true)
    setErrorMsg(null)
    setSuccessMsg(null)

    try {
      let finalUtamaPath = utamaPathRef.current
      let deskripsiFile = selectedFile

      if (!selectedFile && capturedPhotos.length > 0) {
        const namaPdfKamera = `scan_dokumen_${(nomorPpl.trim() || nomorDokumenNonPayment.trim() || 'arsip').replace(/[^a-zA-Z0-9_-]/g, '')}_${Date.now()}.pdf`
        const pdfFile = await buatPdfDariGambarKamera(capturedPhotos, namaPdfKamera)
        deskripsiFile = pdfFile
        const [uploadedPath] = await unggahLangsung([{ jenis: 'utama', file: pdfFile }])
        finalUtamaPath = uploadedPath
      }

      if (!finalUtamaPath) {
        throw new Error('Berkas utama belum berhasil diunggah ke penyimpanan. Pilih ulang berkas utama.')
      }

      // Jika pengguna tidak mengisi deskripsi secara manual, buatkan otomatis dari berkas dan form saat didaftarkan
      const finalDeskripsi = deskripsi.trim() || generateAutoDeskripsi(deskripsiFile, judul, kategoriId, nomorPpl) || 'Dokumen arsip resmi instansi PT Semen Indonesia Group (SIG).'

      const lampiranPaths = lampiranFiles.length
        ? await unggahLangsung(lampiranFiles.map((file) => ({ jenis: 'lampiran' as const, file })))
        : []

      const formData = new FormData()
      formData.append('utama_path', finalUtamaPath)
      formData.append('jenis_dokumen', jenisDokumen)
      formData.append('judul', judul.trim())
      formData.append('kategori_id', kategoriId)
      if (unitInfo.id) {
        formData.append('unit_id', unitInfo.id)
      }
      formData.append('tanggal_dokumen', tanggalDokumen)
      formData.append('tahun_dokumen', tahunDokumen)
      formData.append('jumlah_halaman', String(jumlahHalaman))
      formData.append('is_non_payment', isNonPayment ? 'true' : 'false')

      if (isNonPayment) {
        formData.append('nomor_dokumen_non_payment', nomorDokumenNonPayment.trim())
      } else {
        formData.append('nomor_ppl', nomorPpl.trim())
        if (docVoucherInput.trim()) {
          formData.append('doc_voucher', docVoucherInput.trim())
        }
      }

      formData.append('deskripsi', finalDeskripsi)
      if (jenisDokumen === 'hardcopy' && selectedLokasi?.rakId) {
        formData.append('rak_id', selectedLokasi.rakId)
        formData.append('lokasi_saat_ini', selectedLokasi.lokasiString)
        if (selectedBoks) {
          formData.append('mode_boks', selectedBoks.mode)
          if (selectedBoks.boksId) {
            formData.append('boks_id', selectedBoks.boksId)
          }
        }
      }

      lampiranPaths.forEach((p) => {
        formData.append('lampiran_path', p)
      })

      const res = await fetch('/api/dokumen/upload', {
        method: 'POST',
        body: formData,
      })

      const data = await res.json()

      if (!res.ok) {
        throw new Error(data.error || 'Terjadi kesalahan saat mendaftarkan dokumen.')
      }

      resetForm()

      // Bunyikan suara notifikasi saat upload berhasil
      playNotifSound()

      // Peringatan reservasi boks (bila ada) wajib terlihat user, bukan
      // ditelan: tampilkan bersama pesan sukses dan beri waktu membaca.
      const pesanSukses = data.message || `Dokumen "${data.dokumen?.kode_arsip}" berhasil didaftarkan. Mengalihkan...`
      setSuccessMsg(data.peringatan_boks ? `${pesanSukses} Perhatian: ${data.peringatan_boks}` : pesanSukses)
      setTimeout(() => {
        router.push(`/dokumen/${data.dokumen.id}`)
      }, data.peringatan_boks ? 4000 : 500)
    } catch (err: unknown) {
      console.error('Error submit dokumen:', err)
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem yang tidak terduga.'
      setErrorMsg(msg)
    } finally {
      setIsSubmitting(false)
    }
  }

  if (loadingInitial) {
    return (
      <AppLayout>
        <div className="flex h-96 items-center justify-center">
          <div className="flex items-center gap-3 text-sm text-[#0284C7] bg-[#F0F9FF] border border-[#BAE6FD] px-5 py-3 rounded-xl shadow-xs">
            <Loader2 className="w-5 h-5 animate-spin text-[#0284C7]" />
            <span className="font-mono text-xs font-semibold tracking-wide">Menyiapkan formulir entri arsip...</span>
          </div>
        </div>
      </AppLayout>
    )
  }

  // Proteksi hak akses PIC Arsip Aktif
  if (currentUserRole && currentUserRole !== 'pic_aktif') {
    return (
      <AppLayout>
        <div className="max-w-xl mx-auto py-12">
          <div className="border border-[#FCA5A5] bg-[#FEF2F2] rounded-xl p-6 text-[#991B1B] text-xs font-mono shadow-sm">
            <div className="flex items-center gap-2 mb-2 font-bold text-sm text-[#991B1B]">
              <AlertCircle className="w-4 h-4 text-[#DC2626]" />
              <span>AKSES DITOLAK (403 FORBIDDEN)</span>
            </div>
            <p className="leading-relaxed text-[#7F1D1D]">
              Akses Terbatas: <strong>HANYA PIC Arsip Aktif</strong> yang berhak mengentri dokumen baru.
              Akun Anda memiliki peran: <span className="bg-[#FEE2E2] px-1.5 py-0.5 rounded font-bold uppercase">{currentUserRole}</span>.
            </p>
            <div className="mt-4">
              <Link
                href="/dokumen"
                className="inline-flex items-center gap-2 border border-[#CBD7E3] bg-white px-3.5 py-2 rounded-lg text-xs font-semibold text-[#0369A1] hover:bg-[#F0F9FF] transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali ke Katalog Dokumen</span>
              </Link>
            </div>
          </div>
        </div>
      </AppLayout>
    )
  }

  return (
    <AppLayout>
      <div className="space-y-6 max-w-4xl mx-auto pb-16">

        {/* Navigasi Atas & Status Cap */}
        <div className="flex items-center justify-between border-b border-[#BAE6FD]/80 pb-3.5">
          <Link
            href="/dokumen"
            className="inline-flex items-center gap-2 text-xs font-medium text-[#0284C7] hover:text-[#0369A1] transition-colors px-2.5 py-1.5 rounded-lg hover:bg-[#E0F2FE]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="font-semibold tracking-wide">KEMBALI KE KATALOG DOKUMEN</span>
          </Link>
          <div className="flex items-center gap-2">
            {jenisDokumen === 'digital' ? (
              <span className="text-[11px] font-mono px-3 py-1 border border-[#A7F3D0] bg-[#E7F6EC] text-[#2F9E5B] font-semibold tracking-wider rounded-full shadow-2xs">
                STATUS AWAL: AKTIF &bull; DOKUMEN DIGITAL
              </span>
            ) : jenisDokumen === 'hardcopy' ? (
              <span className="text-[11px] font-mono px-3 py-1 border border-[#FCD34D] bg-[#FFF4DE] text-[#B45309] font-semibold tracking-wider rounded-full shadow-2xs">
                STATUS AWAL: DRAFT &bull; MENUNGGU HARDCOPY
              </span>
            ) : (
              <span className="text-[11px] font-mono px-3 py-1 border border-[#CBD7E3] bg-[#F8FAFC] text-[#475569] font-semibold tracking-wider rounded-full shadow-2xs">
                PILIH JENIS DOKUMEN: DIGITAL / HARDCOPY
              </span>
            )}
          </div>
        </div>

        {/* Notifikasi Alert Error */}
        {errorMsg && (
          <div className="p-4 border border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B] text-xs font-mono rounded-xl flex items-start gap-3 shadow-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
            <div>
              <p className="font-bold tracking-wide">GAGAL MENDAFTARKAN DOKUMEN</p>
              <p className="mt-0.5 leading-relaxed">{errorMsg}</p>
            </div>
          </div>
        )}

        {/* Notifikasi Alert Sukses */}
        {successMsg && (
          <div className="p-4 border border-[#86EFAC] bg-[#F0FDF4] text-[#166534] text-xs font-mono rounded-xl flex items-start gap-3 shadow-xs">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#16A34A]" />
            <div>
              <p className="font-bold tracking-wide">PENGAJUAN DOKUMEN BERHASIL</p>
              <p className="mt-0.5 leading-relaxed">{successMsg}</p>
            </div>
          </div>
        )}

        {/* Tampilan Kamera Full-Screen (Scan QR & Foto Dokumen CamScanner) */}
        {isScanning &&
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
                <div className="grid flex-1 max-w-xl grid-cols-2 gap-1.5 rounded-xl bg-white/10 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => switchCameraMode('foto')}
                    className={`flex min-h-[38px] touch-manipulation items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 font-semibold transition-all cursor-pointer ${cameraMode === 'foto'
                        ? 'bg-white text-[#0284C7] shadow-xs'
                        : 'text-white/80 hover:text-white'
                      }`}
                  >
                    <Camera className="h-4 w-4 text-[#38BDF8] shrink-0" />
                    <span className="whitespace-nowrap">
                      Foto Dokumen<span className="hidden sm:inline"> (CamScanner)</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => switchCameraMode('qr')}
                    className={`flex min-h-[38px] touch-manipulation items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 font-semibold transition-all cursor-pointer ${cameraMode === 'qr'
                        ? 'bg-white text-[#1E3A5F] shadow-xs'
                        : 'text-white/80 hover:text-white'
                      }`}
                  >
                    <QrCode className="h-4 w-4 text-[#38BDF8] shrink-0" />
                    <span className="whitespace-nowrap">Scan QR</span>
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
                      Mode QR/Barcode: Arahkan kamera ke barcode / QR No. Payment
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
                  onRefreshCamera={() => startCamera('foto')}
                  onConfirmScan={handleConfirmCamScanner}
                />
              )}
            </div>,
            document.body
          )}

        {cameraError && (
          <div className="p-3.5 border border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B] text-xs font-mono rounded-xl flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
            <span>Tidak dapat mengakses kamera: {cameraError}</span>
          </div>
        )}

        {/* Kartu preview kode menempel di atas saat di-scroll (HP & laptop) */}
        <div className="sticky top-0 md:top-16 z-20 bg-[#F7F8FC] -mx-1 px-1 py-2 md:mx-0 md:px-0 md:-my-3 md:py-3">
          {/* KARTU PREVIEW KODE ARSIP OTOMATIS (SIG) - BIRU LANGIT & PUTIH */}
          <div className="border border-[#BAE6FD] bg-linear-to-b from-[#F0F9FF] to-[#E0F2FE]/50 rounded-2xl p-3 sm:p-6 shadow-xs space-y-2.5 sm:space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#BAE6FD] pb-2 sm:pb-3">
              <div className="flex items-center gap-2">
                <span className="flex items-center justify-center w-6 h-6 rounded-md bg-[#0284C7] text-white">
                  <QrCode className="w-3.5 h-3.5" />
                </span>
                <span className="font-mono text-xs font-bold text-[#0369A1] tracking-wider uppercase">
                  SUSUNAN KODE ARSIP OTOMATIS (STANDAR SIG)
                </span>
                <span className="text-[10px] font-mono px-2.5 py-0.5 border border-[#86EFAC] bg-[#F0FDF4] text-[#15803D] font-bold rounded-full">
                  SISTEM SIG
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-[#0369A1] font-mono bg-white/90 border border-[#BAE6FD] px-2.5 py-1 rounded-lg">
                <Building2 className="w-3.5 h-3.5 text-[#0284C7] shrink-0" />
                <span className="shrink-0">Unit:</span>
                {unitList.length > 0 ? (
                  <select
                    value={unitInfo.id}
                    onChange={(e) => {
                      const chosen = unitList.find((u) => u.id === e.target.value)
                      if (chosen) setUnitInfo(chosen)
                    }}
                    aria-label="Pilih Unit Organisasi"
                    className="bg-transparent font-bold text-[#0369A1] focus:outline-none cursor-pointer pr-1"
                  >
                    {unitList.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.nama}
                      </option>
                    ))}
                  </select>
                ) : (
                  <strong className="text-[#0369A1]">{unitInfo.nama}</strong>
                )}
              </div>
            </div>

            {/* Kotak Kode Arsip Monospace Besar */}
            <div className="p-2.5 sm:p-4 bg-white border border-[#BAE6FD] rounded-xl shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
              <div className="min-w-0">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#64748B] mb-1">
                  KODE ARSIP LENGKAP (PREVIEW HASIL GENERATE):
                </div>
                <div className="font-mono font-bold text-[13px] sm:text-xl text-[#0F172A] tracking-normal sm:tracking-wider break-all leading-relaxed">
                  {isNonPayment ? (
                    nomorDokumenNonPayment ? (
                      <span className="text-[#0284C7]">{nomorDokumenNonPayment}</span>
                    ) : (
                      <span className="text-[#94A3B8] italic font-normal">[Nomor Dokumen Kontrak/Sertifikat]</span>
                    )
                  ) : (
                    <>
                      <span className={tahunDokumen ? 'text-[#0284C7]' : 'text-[#E11D48] font-bold'}>{displayTahun}</span>
                      <span className="text-[#94A3B8]">_</span>
                      <span className="text-[#0369A1]">{kodePerusahaan}</span>
                      <span className="text-[#94A3B8]">_</span>
                      <span className={nomorPpl.trim() ? 'text-[#0284C7] underline decoration-[#38BDF8] decoration-2' : 'text-[#E11D48] font-bold'}>
                        {displayPayment}
                      </span>
                      <span className="text-[#94A3B8]">_</span>
                      <span className={docVoucherInput.trim() ? 'text-[#0369A1] underline decoration-[#38BDF8] decoration-2' : 'text-[#E11D48] font-bold'}>
                        {displayDocVoucher}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="hidden sm:block min-w-0 sm:text-right border-t sm:border-t-0 pt-2 sm:pt-0 border-[#F1F5F9]">
                <span className="text-[10px] font-mono text-[#64748B] block">Format Pola SIG:</span>
                <span className="inline-block max-w-full break-all text-[10px] sm:text-[11px] font-mono font-semibold text-[#0369A1] bg-[#F0F9FF] border border-[#BAE6FD] px-2 py-0.5 rounded">
                  TAHUN_KODEPERUSAHAAN_NOPAYMENT_DOCVOUCHER
                </span>
              </div>
            </div>

            {/* Breakdown Komponen Token (tampil di tablet/laptop agar preview freeze di HP tetap ringkas) */}
            {!isNonPayment && (
              <div className="hidden sm:grid sm:grid-cols-4 gap-2.5 pt-1 text-[11px] font-mono">
                <div className="border border-[#BAE6FD] bg-white rounded-lg p-2.5 shadow-2xs">
                  <span className="text-[#64748B] block text-[10px]">1. Tahun Dokumen</span>
                  <span className="font-bold text-[#0284C7] text-xs">{tahunDokumen || '(Wajib diisi)'}</span>
                  <span className="text-[9px] text-[#94A3B8] block mt-0.5">(Input Manual)</span>
                </div>
                <div className="border border-[#BAE6FD] bg-white rounded-lg p-2.5 shadow-2xs">
                  <span className="text-[#64748B] block text-[10px]">2. Kode Perusahaan</span>
                  <span className="font-bold text-[#0369A1] text-xs">{kodePerusahaan}</span>
                  <span className="text-[9px] text-[#94A3B8] block mt-0.5">(Master: {unitInfo.nama})</span>
                </div>
                <div className="border border-[#BAE6FD] bg-white rounded-lg p-2.5 shadow-2xs">
                  <span className="text-[#64748B] block text-[10px]">3. No. Payment (PPL)</span>
                  <span className="font-bold text-[#0284C7] text-xs truncate block">
                    {nomorPpl.trim() || '(Wajib diisi)'}
                  </span>
                  <span className="text-[9px] text-[#94A3B8] block mt-0.5">(Input PIC Aktif)</span>
                </div>
                <div className="border border-[#BAE6FD] bg-white rounded-lg p-2.5 shadow-2xs">
                  <span className="text-[#64748B] block text-[10px]">4. Doc Voucher</span>
                  <span className="font-bold text-[#0369A1] text-xs truncate block">
                    {docVoucherInput.trim() || '(Wajib diisi)'}
                  </span>
                  <span className="text-[9px] text-[#94A3B8] block mt-0.5">(Input Manual)</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* FORMULIR PENDAFTARAN DOKUMEN - BERSIH PUTIH & BIRU LANGIT */}
        <form
          key={formKey}
          onSubmit={handleSubmit}
          className="bg-white border border-[#BAE6FD] rounded-2xl p-6 sm:p-8 space-y-6 shadow-xs font-mono text-xs"
        >
          <div className="border-b border-[#E0F2FE] pb-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-1">
              <div className="flex items-center gap-2">
                <span className="flex items-center justify-center w-7 h-7 rounded-lg bg-[#E0F2FE] text-[#0284C7]">
                  <FileUp className="w-4 h-4" />
                </span>
                <h1 className="text-base sm:text-lg font-bold text-[#0F172A] tracking-tight">
                  FORMULIR PENDAFTARAN DOKUMEN ARSIP
                </h1>
              </div>

              {/* Tombol Kosongkan di sebelah judul formulir */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={resetForm}
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1.5 border border-[#FCA5A5] bg-white hover:bg-[#FEF2F2] px-3.5 h-9 rounded-lg text-xs font-semibold text-[#991B1B] transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Kosongkan</span>
                </button>
              </div>
            </div>
            <p className="text-[11px] text-[#64748B] font-sans leading-relaxed">
              Semua dokumen (baik upload PDF maupun scan/foto) langsung tercatat pada <strong>Daftar Dokumen</strong> sesuai unit yang dipilih (<strong className="text-[#0369A1]">{unitInfo.nama}</strong>).
            </p>
          </div>

          <div className="space-y-5">
            {/* PILIHAN WAJIB: DOKUMEN DIGITAL VS HARDCOPY (ADA FISIK) */}
            <div className="space-y-2.5 rounded-xl border border-[#BAE6FD] bg-[#F8FBFE] p-4">
              <div>
                <span className="block font-bold text-[#0F172A]">
                  JENIS DOKUMEN (WAJIB DIPILIH) <span className="text-red-500">*</span>
                </span>
                <p className="text-[11px] text-[#64748B] font-sans mt-0.5">
                  Pilih apakah dokumen ini <strong>Hardcopy</strong> (berkas fisik yang difoto/scan) atau <strong>Dokumen Digital</strong> (PDF bertanda tangan elektronik tersertifikasi provider/Kominfo — bukan sekadar foto/softcopy).
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setJenisDokumen('hardcopy')}
                  className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer ${jenisDokumen === 'hardcopy'
                      ? 'border-[#D97706] bg-[#FFFBEB] ring-2 ring-[#D97706]/20 shadow-xs'
                      : 'border-[#CBD7E3] bg-white hover:border-[#FCD34D]'
                    }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-xs text-[#0F172A]">Hardcopy (Ada Fisik)</span>
                    <span className="rounded-full bg-[#FFF4DE] border border-[#FCD34D] px-2 py-0.5 text-[10px] font-bold text-[#B45309]">
                      Draft &bull; Menunggu Hardcopy
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] font-sans text-[#475569] leading-relaxed">
                    Berkas fisik yang difoto/scan ke PDF (softcopy). Masuk sebagai <strong>Draft &bull; Menunggu Hardcopy</strong> hingga berkas fisiknya disimpan ke Rak/Box di menu Penyimpanan Dokumen.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setJenisDokumen('digital')}
                  className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer ${jenisDokumen === 'digital'
                      ? 'border-[#0284C7] bg-[#F0F9FF] ring-2 ring-[#0284C7]/20 shadow-xs'
                      : 'border-[#CBD7E3] bg-white hover:border-[#7DD3FC]'
                    }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-xs text-[#0F172A]">Dokumen Digital</span>
                    <span className="rounded-full bg-[#E7F6EC] border border-[#A7F3D0] px-2 py-0.5 text-[10px] font-bold text-[#1E6B3E]">
                      Aktif &bull; Dokumen Digital
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] font-sans text-[#475569] leading-relaxed">
                    PDF bertanda tangan elektronik tersertifikasi provider &amp; teregister Kominfo (memuat info penandatangan, waktu, &amp; status pencabutan; sah secara hukum, bukan foto/softcopy). Langsung berstatus <strong>Aktif &bull; Dokumen Digital</strong>.
                  </p>
                </button>
              </div>
              {jenisDokumen === 'digital' && !tteResult && !isCheckingTte && (
                <div className="rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-[11px] font-sans text-[#0369A1] leading-relaxed">
                  <strong>Catatan Dokumen Digital:</strong> Pastikan file PDF memiliki sertifikat elektronik resmi dengan informasi penandatangan, waktu tanda tangan, dan status pencabutan. Sistem akan memeriksa struktur TTE secara otomatis saat file PDF diunggah.
                </div>
              )}

              {/* HASIL PEMERIKSAAN KRIPTOGRAFIS TTE PDF OTOMATIS */}
              {isCheckingTte && (
                <div className="rounded-lg border border-[#BAE6FD] bg-white px-3 py-2.5 text-[11px] font-sans text-[#0369A1] flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>Memeriksa struktur Tanda Tangan Elektronik (TTE) &amp; sertifikat X.509 pada PDF...</span>
                </div>
              )}

              {!isCheckingTte && tteResult && tteResult.terdeteksiTte && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2.5 font-sans">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="text-xs font-bold text-emerald-900">
                        Tanda Tangan Elektronik (TTE) Terdeteksi
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${tteResult.terdaftarKominfo
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                            : 'bg-sky-100 text-sky-800 border-sky-300'
                          }`}
                      >
                        {tteResult.terdaftarKominfo ? 'PSrE Teregister Kominfo' : 'Sertifikat Elektronik'}
                      </span>
                    </div>
                    {tteAutoSwitched && jenisDokumen === 'digital' && (
                      <span className="text-[10px] font-semibold text-emerald-700 bg-white border border-emerald-200 px-2 py-0.5 rounded-md">
                        Otomatis dipilih: Dokumen Digital
                      </span>
                    )}
                  </div>

                  <p className="text-[11px] text-emerald-900/90 leading-relaxed">{tteResult.ringkasan}</p>

                  {tteResult.adaIndikasiModifikasi && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900 flex items-start gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        <strong>Perhatian Integritas:</strong> Cakupan ByteRange tanda tangan terakhir tidak mencapai akhir berkas PDF (ada indikasi penambahan/modifikasi setelah penandatanganan).
                      </span>
                    </div>
                  )}

                  <div className="space-y-2">
                    {tteResult.daftarTandaTangan.map((sig, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg border border-emerald-200/80 bg-white p-2.5 text-[11px] grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5"
                      >
                        <div>
                          <span className="text-[#64748B] block text-[10px]">Penandatangan</span>
                          <strong className="text-[#0F172A]">
                            {sig.penandatangan || 'Tidak tercantum'}
                            {sig.organisasiPenandatangan ? ` (${sig.organisasiPenandatangan})` : ''}
                          </strong>
                        </div>
                        <div>
                          <span className="text-[#64748B] block text-[10px]">Provider / Penerbit Sertifikat</span>
                          <strong className="text-[#0F172A]">
                            {sig.psreKominfoNama || sig.penerbit || sig.organisasiPenerbit || 'CA Elektronik'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-[#64748B] block text-[10px]">Waktu Tanda Tangan</span>
                          <span className="font-mono text-[#0F172A]">{sig.waktuTandaTangan || '-'}</span>
                        </div>
                        <div>
                          <span className="text-[#64748B] block text-[10px]">Masa Berlaku Sertifikat</span>
                          <span className={sig.sertifikatKedaluwarsa ? 'text-red-600 font-semibold' : 'text-[#0F172A]'}>
                            {sig.berlakuMulai && sig.berlakuSampai
                              ? `${sig.berlakuMulai} s.d. ${sig.berlakuSampai}`
                              : '-'}
                            {sig.sertifikatKedaluwarsa ? ' (Kedaluwarsa)' : ''}
                          </span>
                        </div>
                        <div className="sm:col-span-2 flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 border-t border-slate-100 text-[10px]">
                          <span>
                            <strong className="text-[#475569]">Info Pencabutan (Revokasi):</strong>{' '}
                            {sig.punyaInfoPencabutan ? (
                              <span className="text-emerald-700 font-semibold">
                                Tersedia ({sig.sumberPencabutan.join(', ')})
                              </span>
                            ) : (
                              <span className="text-amber-700">Tidak tertanam di sertifikat</span>
                            )}
                          </span>
                          <span>
                            <strong className="text-[#475569]">Integritas ByteRange:</strong>{' '}
                            {sig.mencakupSeluruhDokumen ? (
                              <span className="text-emerald-700 font-semibold">Utuh (100% dokumen)</span>
                            ) : (
                              <span className="text-amber-700 font-semibold">Sebagian / revisi sebelumnya</span>
                            )}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {!isCheckingTte && tteResult && !tteResult.terdeteksiTte && jenisDokumen === 'digital' && (
                <div className="rounded-xl border border-red-200 bg-red-50/90 p-3.5 space-y-2 font-sans">
                  <div className="flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <div className="flex-1 text-[11px] text-red-900 leading-relaxed">
                      <p className="font-bold text-xs text-red-800">
                        Peringatan: PDF Ini Bukan Dokumen Digital Tersertifikasi (Tidak Ada TTE)
                      </p>
                      <p className="mt-0.5">
                        Hasil pemeriksaan struktur PDF tidak menemukan Tanda Tangan Elektronik (PKCS#7 / X.509 / PSrE Kominfo). Berkas ini kemungkinan besar hanya <strong>softcopy / hasil scan biasa</strong> yang wajib disimpan fisiknya sebagai <strong>Hardcopy</strong>.
                      </p>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setJenisDokumen('hardcopy')
                        setTteAutoSwitched(false)
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#D97706] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#B45309] transition-colors cursor-pointer"
                    >
                      Ubah ke Hardcopy (Disarankan)
                    </button>
                  </div>
                </div>
              )}

              {!isCheckingTte && tteResult && !tteResult.terdeteksiTte && jenisDokumen === 'hardcopy' && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] font-sans text-amber-900 flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>
                    <strong>Verifikasi PDF:</strong> Tidak ditemukan sertifikat TTE kriptografis (softcopy / hasil scan biasa) — pilihan <strong>Hardcopy</strong> sudah sesuai.
                  </span>
                </div>
              )}
            </div>

            {/* Opsi Dokumen Non-Payment Toggle */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border border-[#BAE6FD] bg-[#F0F9FF]/70 rounded-xl p-3.5">
              <div>
                <span className="font-bold text-[#0F172A]">Jenis Penomoran Dokumen:</span>
                <p className="text-[10px] text-[#64748B] font-sans">
                  Pilih apakah dokumen memiliki nomor pembayaran SIG (PPL) atau dokumen khusus (kontrak/sertifikat).
                </p>
              </div>
              <label className="flex items-center gap-2 cursor-pointer bg-white px-3 py-1.5 border border-[#BAE6FD] rounded-lg shadow-2xs hover:bg-[#F8FAFC] transition-colors">
                <input
                  type="checkbox"
                  checked={isNonPayment}
                  onChange={(e) => setIsNonPayment(e.target.checked)}
                  className="rounded border-[#CBD7E3] text-[#0284C7] focus:ring-[#0284C7]"
                />
                <span className="text-[11px] font-semibold text-[#0369A1]">Dokumen Non-Payment (Kontrak/Sertifikat)</span>
              </label>
            </div>

            {autoDetectStatus === 'reading' && (
              <div className="px-3.5 py-2 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] text-[#0369A1] text-[11px] font-medium flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Membaca isi berkas... Berkas hasil scan bisa butuh sampai 1 menit.
              </div>
            )}
            {autoDetectStatus === 'found' && (
              <div className="px-3.5 py-2 rounded-lg border border-[#A7F3D0] bg-[#E7F6EC] text-[#2F9E5B] text-[11px] font-medium">
                Isi berkas sudah dibaca. Periksa kembali isinya.
                {!nomorPpl && (
                  <span className="block text-[#B06000]">No. Payment tidak ditemukan di berkas ini. Isi manual.</span>
                )}
                {!docVoucherInput && (
                  <span className="block text-[#B06000]">Doc Voucher tidak ditemukan di berkas ini. Isi manual.</span>
                )}
                {kodePerusahaanBerkas && kodePerusahaanBerkas !== kodePerusahaan && (
                  <span className="block text-[#B06000]">
                    Kode perusahaan di berkas ({kodePerusahaanBerkas}) berbeda dengan unit Anda ({kodePerusahaan}). Yang dipakai kode unit.
                  </span>
                )}
              </div>
            )}
            {autoDetectStatus === 'not_found' && (
              <div className="px-3.5 py-2 rounded-lg border border-[#FDE68A] bg-[#FEFCE8] text-[#B06000] text-[11px] font-medium">
                Nomor Payment / Doc Voucher tidak terbaca dari berkas ini. Isi manual, atau centang Non-Payment untuk kontrak / sertifikat.
              </div>
            )}

            {/* FIELD UTAMA: NOMOR PAYMENT / PPL & DOC VOUCHER (RESPONSIVE SEJAJAR DI MOBILE) */}
            {!isNonPayment ? (
              <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
                {/* 1. NOMOR PAYMENT */}
                <div className="space-y-1.5 border-l-3 border-[#0284C7] pl-2.5 sm:pl-3.5 py-1 bg-[#F8FBFE] rounded-r-xl min-w-0">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <label className="block text-[10px] sm:text-xs font-bold text-[#0F172A] truncate">
                      NO. PAYMENT / PPL <span className="text-red-500">*</span>
                    </label>
                  </div>

                  <div className="relative">
                    <input
                      type="text"
                      value={nomorPpl}
                      onChange={(e) => {
                        // Hanya angka dan simbol (tidak menerima huruf alfabet a-z / A-Z)
                        const filtered = e.target.value.replace(/[a-zA-Z]/g, '').slice(0, 10)
                        setNomorPpl(filtered)
                      }}
                      placeholder="Contoh: 1500013765"
                      maxLength={10}
                      required={!isNonPayment}
                      className="w-full h-10 border border-[#BAE6FD] bg-white rounded-lg px-3 text-xs font-mono font-bold tracking-wider text-[#0F172A] focus:outline-none focus:border-[#0284C7] focus:ring-1 focus:ring-[#0284C7] transition-all"
                    />
                    {nomorPpl && (
                      <button
                        type="button"
                        onClick={() => setNomorPpl('')}
                        className="absolute right-2.5 top-2.5 text-[#94A3B8] hover:text-[#334155]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <p className="text-[10px] text-[#64748B] font-sans">
                    Nomor payment/PPL 10 digit (diketik, scan, atau suara).
                  </p>
                </div>

                {/* 2. NOMOR DOC VOUCHER */}
                <div className="space-y-1.5 border-l-3 border-[#0369A1] pl-2.5 sm:pl-3.5 py-1 bg-[#F8FBFE] rounded-r-xl min-w-0">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <label className="block text-[10px] sm:text-xs font-bold text-[#0F172A] truncate">
                      NO. DOC VOUCHER <span className="text-red-500">*</span>
                    </label>
                  </div>

                  <div className="relative">
                    <input
                      type="text"
                      value={docVoucherInput}
                      onChange={(e) => {
                        // Hanya angka dan simbol (tidak menerima huruf alfabet a-z / A-Z)
                        const filtered = e.target.value.replace(/[a-zA-Z]/g, '').slice(0, 10)
                        setDocVoucherInput(filtered)
                      }}
                      placeholder={nextDocVoucher ? `Contoh: ${nextDocVoucher}` : "Contoh: 1900009386"}
                      maxLength={10}
                      required={!isNonPayment}
                      className="w-full h-10 border border-[#BAE6FD] bg-white rounded-lg px-3 text-xs font-mono font-bold tracking-wider text-[#0369A1] focus:outline-none focus:border-[#0284C7] focus:ring-1 focus:ring-[#0284C7] transition-all"
                    />
                    {docVoucherInput && (
                      <button
                        type="button"
                        onClick={() => setDocVoucherInput('')}
                        className="absolute right-2.5 top-2.5 text-[#94A3B8] hover:text-[#334155]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <p className="text-[10px] text-[#64748B] font-sans">
                    Ketik manual nomor doc voucher 10 digit (segmen ke-4 kode arsip SIG).
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-2 border-l-3 border-[#0284C7] pl-3.5 py-1 bg-[#F8FBFE] rounded-r-xl">
                <label className="block font-bold text-[#0F172A]">
                  NOMOR DOKUMEN / KONTRAK / SERTIFIKAT <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={nomorDokumenNonPayment}
                  onChange={(e) => setNomorDokumenNonPayment(e.target.value)}
                  placeholder="Contoh: KTR/2026/001 atau NO-SERT-889"
                  required={isNonPayment}
                  className="w-full h-10 border border-[#BAE6FD] bg-white rounded-lg px-3 text-xs font-mono font-bold tracking-wider text-[#0F172A] focus:outline-none focus:border-[#0284C7] focus:ring-1 focus:ring-[#0284C7] transition-all"
                />
                <p className="text-[10px] text-[#64748B] font-sans">
                  Untuk dokumen tanpa nomor payment/doc voucher, nomor dokumen ini digunakan langsung sebagai identitas kode arsip.
                </p>
              </div>
            )}

            {/* FIELD WAJIB M3: TAHUN DOKUMEN, TANGGAL & BULAN (DD/MM), & JUMLAH HALAMAN */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-4">
              {/* 1. TAHUN DOKUMEN (4 DIGIT UNTUK KODE ARSIP) */}
              <div className="space-y-1.5 border-l-3 border-[#0284C7] pl-2.5 sm:pl-3.5 py-1 bg-[#F8FBFE] rounded-r-xl min-w-0">
                <label className="block text-[10px] sm:text-xs font-bold text-[#0F172A]">
                  TAHUN DOKUMEN <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={tahunDokumenInput}
                  onChange={(e) => {
                    const y = e.target.value.replace(/\D/g, '').slice(0, 4)
                    setTahunDokumenInput(y)
                    if (y.length === 4) {
                      const [, curM, curD] = (tanggalDokumen || new Date().toISOString().slice(0, 10)).split('-')
                      if (curM && curD) setTanggalDokumen(`${y}-${curM}-${curD}`)
                    }
                  }}
                  required
                  placeholder="2026"
                  className="w-full h-10 border border-[#BAE6FD] bg-white rounded-lg px-2.5 sm:px-3 text-xs font-mono font-bold text-[#0284C7] focus:outline-none focus:border-[#0284C7] focus:ring-1 focus:ring-[#0284C7] transition-all"
                />
                <p className="text-[10px] text-[#64748B] font-sans leading-tight">
                  Tahun dari isi berkas (muncul di depan kode {kodePerusahaan}).
                </p>
              </div>

              {/* 2. TANGGAL & BULAN DOKUMEN (FORMAT DD/MM, TAHUN DARI KOLOM SAMPING) */}
              <div className="space-y-1.5 border-l-3 border-[#0369A1] pl-2.5 sm:pl-3.5 py-1 bg-[#F8FBFE] rounded-r-xl min-w-0">
                <label className="block text-[10px] sm:text-xs font-bold text-[#0F172A]">
                  TANGGAL &amp; BULAN <span className="text-red-500">*</span>
                </label>
                <div className="relative flex items-center">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={5}
                    value={tanggalInputText}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '').slice(0, 4)
                      const formatted = digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits
                      setTanggalInputText(formatted)
                      if (digits.length === 4) {
                        const dd = digits.slice(0, 2)
                        const mm = digits.slice(2, 4)
                        const yyyy = /^\d{4}$/.test(tahunDokumenInput)
                          ? tahunDokumenInput
                          : new Date().toISOString().slice(0, 4)
                        const iso = `${yyyy}-${mm}-${dd}`
                        const parsed = new Date(iso)
                        if (!Number.isNaN(parsed.getTime())) {
                          setTanggalDokumen(iso)
                        }
                      }
                    }}
                    placeholder="16/12"
                    required
                    className="w-full h-10 border border-[#BAE6FD] bg-white rounded-lg pl-2.5 sm:pl-3 pr-9 text-xs font-mono font-bold text-[#0F172A] focus:outline-none focus:border-[#0284C7] focus:ring-1 focus:ring-[#0284C7] transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => datePickerRef.current?.showPicker?.()}
                    title="Pilih dari kalender"
                    className="absolute right-2 text-[#0284C7] hover:text-[#0369A1] p-1 cursor-pointer"
                  >
                    <Calendar className="w-4 h-4" />
                  </button>
                  <input
                    ref={datePickerRef}
                    type="date"
                    value={tanggalDokumen}
                    onChange={(e) => {
                      const iso = e.target.value
                      if (!iso) return
                      setTanggalDokumen(iso)
                      const [y, m, d] = iso.split('-')
                      if (y && m && d) {
                        setTanggalInputText(`${d}/${m}`)
                        setTahunDokumenInput(y)
                      }
                    }}
                    aria-label="Pilih Tanggal & Bulan dari kalender"
                    className="sr-only"
                  />
                </div>
                <p className="text-[10px] text-[#64748B] font-sans leading-tight">
                  Tanggal &amp; bulan isi berkas (format <strong className="font-mono">DD/MM</strong>).
                </p>
              </div>

              {/* 3. JUMLAH HALAMAN FISIK */}
              <div className="col-span-2 sm:col-span-1 space-y-1.5 border-l-3 border-[#38BDF8] pl-2.5 sm:pl-3.5 py-1 bg-[#F8FBFE] rounded-r-xl min-w-0">
                <label className="block text-[10px] sm:text-xs font-bold text-[#0F172A]">
                  JUMLAH HALAMAN <span className="text-red-500">*</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={jumlahHalaman}
                    onChange={(e) => setJumlahHalaman(e.target.value === '' ? '' : parseInt(e.target.value, 10))}
                    required
                    placeholder="Contoh: 15"
                    className="w-full h-10 border border-[#BAE6FD] bg-white rounded-lg px-2.5 sm:px-3 text-xs font-mono font-bold text-[#0F172A] focus:outline-none focus:border-[#0284C7] focus:ring-1 focus:ring-[#0284C7] transition-all"
                  />
                  <span className="text-xs font-mono text-[#64748B] shrink-0 font-medium">lembar</span>
                </div>
                <p className="text-[10px] text-[#64748B] font-sans leading-tight">
                  Terisi dari PDF; sesuaikan bila fisik berbeda.
                </p>
              </div>
            </div>

            {/* KATEGORI MASTER & JUDUL DOKUMEN */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
              <div className="space-y-2">
                <label className="block font-bold text-[#0F172A]">
                  KATEGORI MASTER <span className="text-red-500">*</span>
                </label>
                <select
                  value={kategoriId}
                  onChange={(e) => setKategoriId(e.target.value)}
                  required
                  className="w-full h-10 border border-[#BAE6FD] bg-white rounded-lg px-3 text-xs font-mono font-semibold text-[#0F172A] focus:outline-none focus:border-[#0284C7] focus:ring-1 focus:ring-[#0284C7] transition-all"
                >
                  {kategoriList.map((kat) => (
                    <option key={kat.id} value={kat.id}>
                      {kat.nama}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2 sm:col-span-2">
                <label className="block font-bold text-[#0F172A]">
                  JUDUL DOKUMEN ARSIP <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={judul}
                  onChange={(e) => setJudul(e.target.value)}
                  placeholder="Contoh: Pembayaran Jasa Pengangkutan Semen Q1 2026"
                  required
                  className="w-full h-10 border border-[#BAE6FD] bg-white rounded-lg px-3 text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#0284C7] focus:ring-1 focus:ring-[#0284C7] transition-all"
                />
              </div>
            </div>

            {/* LOKASI FISIK & REKOMENDASI BOKS BERDASARKAN JENIS DOKUMEN */}
            {jenisDokumen === 'digital' ? (
              <div className="rounded-xl border border-[#BAE6FD] bg-[#F0F9FF]/70 px-4 py-3 text-[11px] font-sans text-[#0369A1]">
                <strong>Arsip Digital (Tanpa Fisik):</strong> Dokumen Digital tidak memerlukan lokasi rak/boks fisik dan langsung aktif di Daftar Dokumen.
              </div>
            ) : jenisDokumen === 'hardcopy' ? (
              <div className="space-y-3 rounded-xl border border-[#BAE6FD] bg-white p-4 shadow-2xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 border-b border-[#E0F2FE] pb-2.5">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
                      Rencana Lokasi Fisik &amp; Rekomendasi Boks
                    </h3>
                    <p className="text-[11px] font-sans text-[#64748B] mt-0.5">
                      Pilih Rak tujuan agar sistem menghitung sisa kapasitas boks untuk{' '}
                      <strong className="font-mono text-[#0F172A]">{Number(jumlahHalaman) || 1} lembar</strong>.
                    </p>
                  </div>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-sans font-semibold bg-[#FFFBEB] text-[#92400E] border border-[#FCD34D] w-fit">
                    Status awal: Draft &bull; Menunggu Hardcopy
                  </span>
                </div>

                <LokasiCascadeSelect
                  excludeInaktif
                  valueRakId={selectedLokasi?.rakId || preselectedRakId}
                  onChange={(val) => {
                    setSelectedLokasi(val)
                    if (!val) setSelectedBoks(null)
                  }}
                  required
                  label="LOKASI PENYIMPANAN FISIK (GEDUNG > RUANGAN > RAK)"
                />

                <RekomendasiBoksPicker
                  rakId={selectedLokasi?.rakId}
                  jumlahHalaman={Number(jumlahHalaman) || 1}
                  value={selectedBoks}
                  onChange={setSelectedBoks}
                />

                <p className="text-[10px] font-sans text-[#64748B]">
                  Saat berkas fisik discan di menu <strong>Penyimpanan Dokumen</strong>, sistem akan langsung mengarahkan ke{' '}
                  <strong>
                    {selectedLokasi ? selectedLokasi.lokasiString : 'Rak'}
                    {selectedBoks ? ` • BOX-${selectedBoks.nomorBoks}` : ''}
                  </strong>{' '}
                  untuk dikonfirmasi menjadi <strong>Dokumen Aktif &amp; Ada Hardcopy</strong>.
                </p>
              </div>
            ) : null}

            {/* UNGGAH BERKAS UTAMA (PDF) ATAU HASIL SCAN / FOTO KAMERA */}
            <div className="space-y-2.5 pt-2 border-t border-[#E0F2FE]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="block font-bold text-[#0F172A]">
                  BERKAS UTAMA DOKUMEN (UPLOAD PDF / SCAN KAMERA) <span className="text-red-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => startCamera('foto')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-1.5 text-[11px] font-semibold text-[#0369A1] hover:bg-[#E0F2FE] transition-colors cursor-pointer w-fit"
                >
                  <Camera className="w-3.5 h-3.5 text-[#0284C7]" />
                  <span>{capturedPhotos.length > 0 ? 'Tambah Halaman Scan' : 'Buka Kamera'}</span>
                </button>
              </div>

              {capturedPhotos.length > 0 ? (
                <div className="rounded-xl border border-[#BAE6FD] bg-[#F0F9FF]/60 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-mono">
                      <span className="font-bold text-[#0369A1]">
                        Hasil Scan / Foto Kamera ({capturedPhotos.length} halaman)
                      </span>
                      <span className="block text-[10px] text-[#64748B] font-sans mt-0.5">
                        Akan otomatis dikemas menjadi 1 berkas PDF dan masuk ke Daftar Dokumen saat disimpan.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCapturedPhotos([])
                        setJumlahHalaman('')
                      }}
                      className="text-[11px] font-semibold text-[#DC2626] hover:underline cursor-pointer shrink-0"
                    >
                      Hapus Semua Foto
                    </button>
                  </div>

                  <div className="flex gap-2.5 overflow-x-auto pb-1">
                    {capturedPhotos.map((src, i) => (
                      <div
                        key={i}
                        className="group relative h-24 w-20 shrink-0 overflow-hidden rounded-lg border border-[#BAE6FD] bg-white shadow-2xs"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={src} alt={`Halaman ${i + 1}`} className="h-full w-full object-cover" />
                        <button
                          type="button"
                          title={`Hapus halaman ${i + 1}`}
                          onClick={() =>
                            setCapturedPhotos((prev) => {
                              const next = prev.filter((_, idx) => idx !== i)
                              setJumlahHalaman(next.length > 0 ? next.length : '')
                              return next
                            })
                          }
                          className="absolute top-1 right-1 rounded-full bg-black/70 p-0.5 text-white opacity-90 hover:bg-[#D64545] cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                        <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-bold text-white">
                          Hal {i + 1}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-[#CBD7E3] bg-white shadow-2xs">
                  <div className="p-4">
                    <div
                      onDragEnter={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        setIsDraggingMain(true)
                      }}
                      onDragLeave={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        setIsDraggingMain(false)
                      }}
                      onDragOver={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        setIsDraggingMain(false)
                        const files = e.dataTransfer.files
                        if (files.length > 1) {
                          setPeringatanBerkas(
                            `Maksimal 1 berkas utama per dokumen. ${files.length} berkas yang Anda masukkan tidak diproses. Masukkan satu PDF saja; berkas pendukung diunggah di bagian Lampiran.`
                          )
                          return
                        }
                        if (files[0]) processMainFile(files[0])
                      }}
                      className={`border-2 border-dashed rounded-xl p-6 flex flex-col items-center justify-center text-center transition-colors duration-200 ${isDraggingMain
                          ? 'border-[#0284C7] bg-[#F0F9FF]'
                          : 'border-[#CBD7E3] bg-[#FAFBFD] hover:border-[#3BA4E8]/70 hover:bg-[#F0F9FF]/40'
                        }`}
                    >
                      <input
                        type="file"
                        id="main-file"
                        accept=".pdf,application/pdf"
                        onChange={handleMainFileChange}
                        className="hidden"
                      />
                      <label htmlFor="main-file" className="cursor-pointer flex flex-col items-center">
                        <div className="w-12 h-12 mb-3 flex items-center justify-center rounded-full bg-[#EAF5FD] text-[#0284C7]">
                          <UploadCloud className="w-6 h-6" />
                        </div>
                        <p className="text-sm font-semibold text-[#1F2333]">
                          Pilih Berkas PDF atau seret file ke area ini
                        </p>
                        <p className="text-[11px] text-[#64748B] mt-1 max-w-md">
                          Format file utama: 1 berkas PDF (Maks. 30 MB) — atau gunakan tombol Buka Kamera di kanan atas
                        </p>
                        <span className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[#CBD7E3] bg-white px-4 py-1.5 text-xs font-semibold text-[#1F2333] shadow-2xs hover:bg-[#F8FAFC]">
                          {selectedFile ? 'Ganti Berkas PDF' : 'Pilih Berkas PDF'}
                        </span>
                      </label>
                    </div>
                  </div>

                  {selectedFile && (
                    <div className="border-t border-[#ECEEF5] bg-[#F8FAFC]/80 rounded-b-xl px-4 py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 shrink-0 flex items-center justify-center rounded-lg bg-[#E0F2FE] text-[11px] font-bold text-[#0284C7]">
                          PDF
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#1F2333] truncate">{selectedFile.name}</p>
                          <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] mt-0.5">
                            <span className="font-mono">{(selectedFile.size / (1024 * 1024)).toFixed(2)} MB</span>
                            <span>&bull;</span>
                            <span className="font-semibold text-[#137333]">Siap diunggah</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {/* Icon Mata — Lihat Dokumen */}
                        <div className="group relative inline-flex">
                          <button
                            type="button"
                            onClick={() => setShowPreviewModal(true)}
                            aria-label="Lihat Dokumen"
                            className="rounded-full p-1.5 text-[#0284C7] hover:bg-[#E0F2FE] transition-colors cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 whitespace-nowrap rounded-md bg-[#1F2333] px-2 py-1 text-[10px] font-sans font-medium text-white opacity-0 shadow-sm transition-opacity duration-150 group-hover:opacity-100 z-30">
                            Lihat Dokumen
                          </span>
                        </div>

                        {/* Icon Centang — Berhasil diupload */}
                        <div className="group relative inline-flex items-center justify-center p-1.5">
                          <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                          <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 whitespace-nowrap rounded-md bg-[#1F2333] px-2 py-1 text-[10px] font-sans font-medium text-white opacity-0 shadow-sm transition-opacity duration-150 group-hover:opacity-100 z-30">
                            Berhasil diupload
                          </span>
                        </div>

                        {/* Icon Tempat Sampah — Hapus berkas & kosongkan isian otomatis */}
                        <div className="group relative inline-flex">
                          <button
                            type="button"
                            onClick={() => {
                              bacaKeRef.current += 1
                              utamaPathRef.current = null
                              setSelectedFile(null)
                              setShowPreviewModal(false)
                              setJudul('')
                              setNomorPpl('')
                              setDocVoucherInput('')
                              setNomorDokumenNonPayment('')
                              setIsNonPayment(false)
                              setJumlahHalaman('')
                              setTahunDokumenInput('')
                              const todayIso = new Date().toISOString().slice(0, 10)
                              const [, tm, td] = todayIso.split('-')
                              setTanggalDokumen(todayIso)
                              setTanggalInputText(`${td}/${tm}`)
                              setDeskripsi('')
                              setPenandatangan('')
                              setAutoDetectStatus('idle')
                              setKodePerusahaanBerkas('')
                              setTteResult(null)
                              setTteAutoSwitched(false)
                              setIsCheckingTte(false)
                              setPeringatanBerkas('')
                              const fileEl = document.getElementById('main-file') as HTMLInputElement | null
                              if (fileEl) fileEl.value = ''
                            }}
                            aria-label="Hapus"
                            className="rounded-full p-1.5 text-[#64748B] hover:bg-[#FDECEC] hover:text-[#D64545] transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                          <span className="pointer-events-none absolute bottom-full right-0 mb-1.5 whitespace-nowrap rounded-md bg-[#1F2333] px-2 py-1 text-[10px] font-sans font-medium text-white opacity-0 shadow-sm transition-opacity duration-150 group-hover:opacity-100 z-30">
                            Hapus
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Modal Pratinjau PDF Dokumen Utama */}
                  {showPreviewModal && previewPdfUrl && selectedFile && typeof document !== 'undefined' &&
                    createPortal(
                      <div
                        className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-6"
                        onClick={() => setShowPreviewModal(false)}
                      >
                        <div
                          className="relative flex flex-col w-full max-w-4xl h-[85vh] rounded-2xl bg-white shadow-2xl overflow-hidden border border-[#CBD7E3]"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-between gap-3 border-b border-[#ECEEF5] bg-[#F8FAFC] px-4 py-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E0F2FE] text-[10px] font-bold text-[#0284C7]">
                                PDF
                              </span>
                              <div className="min-w-0">
                                <p className="text-xs sm:text-sm font-bold text-[#1F2333] truncate">
                                  {selectedFile.name}
                                </p>
                                <p className="text-[11px] text-[#64748B] font-mono">
                                  {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <a
                                href={previewPdfUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-1.5 text-xs font-semibold text-[#0284C7] hover:bg-[#E0F2FE]"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Buka di Tab Baru</span>
                              </a>
                              <button
                                type="button"
                                onClick={() => setShowPreviewModal(false)}
                                className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#E2E8F0] hover:text-[#1F2333] cursor-pointer"
                                aria-label="Tutup pratinjau"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                          <div className="flex-1 bg-[#F1F5F9]">
                            <iframe
                              src={previewPdfUrl}
                              title={`Pratinjau ${selectedFile.name}`}
                              className="w-full h-full border-0"
                            />
                          </div>
                        </div>
                      </div>,
                      document.body
                    )}
                </div>
              )}
            </div>

            {peringatanBerkas && (
              <div role="alert" className="flex items-start gap-2 px-3.5 py-2 rounded-lg border border-[#FDE68A] bg-[#FEFCE8] text-[#B06000] text-[11px] font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{peringatanBerkas}</span>
              </div>
            )}

            {/* UNGGAH LAMPIRAN TAMBAHAN */}
            <div className="space-y-2 pt-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <label className="block font-bold text-[#0F172A]">
                  BERKAS LAMPIRAN TAMBAHAN (OPSIONAL)
                </label>
                <span className="text-[10px] text-[#64748B]">
                  Maksimal total 25 MB (PDF, JPG, JPEG, PNG)
                </span>
              </div>

              <div className="border border-[#BAE6FD] bg-[#F8FBFE] rounded-xl p-3.5 space-y-2.5">
                <input
                  type="file"
                  id="lampiran-file"
                  multiple
                  accept=".pdf,.jpg,.jpeg,.png"
                  onChange={handleLampiranChange}
                  className="hidden"
                />
                <label
                  htmlFor="lampiran-file"
                  className="inline-flex items-center gap-1.5 border border-[#BAE6FD] bg-white px-3.5 py-2 rounded-lg text-xs font-mono font-semibold text-[#0369A1] hover:bg-[#F0F9FF] cursor-pointer shadow-2xs transition-colors"
                >
                  <Paperclip className="w-3.5 h-3.5 text-[#0284C7]" />
                  <span>Tambah Berkas Lampiran</span>
                </label>

                {peringatanLampiran && (
                  <div role="alert" className="flex items-start gap-2 px-3.5 py-2 rounded-lg border border-[#FDE68A] bg-[#FEFCE8] text-[#B06000] text-[11px] font-medium">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{peringatanLampiran}</span>
                  </div>
                )}

                {lampiranFiles.length > 0 && (
                  <div className="space-y-1.5 pt-2">
                    {lampiranFiles.map((lamp, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between border border-[#BAE6FD] bg-white rounded-lg px-3 py-2 text-xs font-mono shadow-2xs"
                      >
                        <span className="truncate max-w-sm text-[#0F172A] font-medium">{lamp.name}</span>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="text-[10px] text-[#64748B] bg-[#F1F5F9] px-2 py-0.5 rounded">
                            {(lamp.size / (1024 * 1024)).toFixed(2)} MB
                          </span>
                          <button
                            type="button"
                            onClick={() => removeLampiran(idx)}
                            className="p-1 rounded text-red-500 hover:text-red-700 hover:bg-red-50 transition-colors"
                            title="Hapus berkas lampiran"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* SUBMIT BUTTON */}
          <div className="border-t border-[#E0F2FE] pt-5 flex items-center justify-between">
            <Link
              href="/dokumen"
              className="px-4 py-2.5 border border-[#CBD7E3] rounded-xl text-xs font-mono font-semibold text-[#64748B] hover:bg-[#F8FAFC] transition-colors"
            >
              Batal
            </Link>

            <button
              type="submit"
              disabled={isSubmitting || autoDetectStatus === 'reading' || isOcrReading}
              className="inline-flex items-center gap-2 border border-[#0284C7] bg-[#0284C7] text-white hover:bg-[#0369A1] px-6 py-2.5 rounded-xl text-xs font-mono font-bold tracking-wider uppercase transition-colors disabled:opacity-50 shadow-sm shadow-[#0284C7]/20"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                  <span>MEMPROSES PENDAFTARAN...</span>
                </>
              ) : (
                <span>DAFTARKAN DOKUMEN ARSIP</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </AppLayout>
  )
}
