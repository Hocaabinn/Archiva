'use client'

import React, { useEffect, useRef, useState, useCallback } from 'react'
import {
  Camera,
  Check,
  Columns2,
  Crop,
  Flashlight,
  Focus,
  Loader2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Sparkles,
  Zap,
  ZoomIn,
} from 'lucide-react'
import {
  CameraCapabilitiesInfo,
  NormalizedQuad,
  QuadTracker,
  ScanEnhanceMode,
  WarpedBaseDocument,
  captureHighResCanvas,
  detectDocumentQuad,
  enhanceWarpedDocument,
  quickWarpRawPreview,
  rotateCanvas90,
  setCameraTorch,
  setCameraZoom,
  triggerCameraRefocus,
  warpAndEnhanceDocument,
  warpDocumentBase,
} from '@/lib/camscanner'
import { bacaGambarOcrDiBrowser } from '@/lib/baca-pdf-browser'
import {
  detectDocumentWithAI,
  ensureDocAlignerLoaded,
  getDocAlignerState,
  isDocAlignerReady,
} from '@/lib/docaligner-ai'

export type HasilOcrKamera = Awaited<ReturnType<typeof bacaGambarOcrDiBrowser>>

interface CamScannerViewProps {
  videoRef: React.RefObject<HTMLVideoElement | null>
  streamRef: React.RefObject<MediaStream | null>
  capabilities: CameraCapabilitiesInfo
  isOcrReading: boolean
  capturedCount: number
  isFullscreen?: boolean
  onFinishCapture?: () => void
  onRefreshCamera?: () => Promise<void> | void
  onConfirmScan: (result: {
    dataUrl: string
    /** OCR yang sudah berjalan di latar belakang sejak foto diambil */
    ocr: Promise<HasilOcrKamera>
  }) => Promise<void> | void
}

const DEFAULT_QUAD: NormalizedQuad = [
  { x: 0.08, y: 0.08 },
  { x: 0.92, y: 0.08 },
  { x: 0.92, y: 0.92 },
  { x: 0.08, y: 0.92 },
]

/** Jumlah frame terkunci berturut-turut sebelum jepret otomatis (~0,9 detik, cepat & tetap stabil) */
const AUTO_CAPTURE_FRAMES = 3
/** Luas minimum dokumen (relatif frame) agar objek jauh tetap auto-detect & auto-capture seperti CamScanner */
const AUTO_MIN_AREA = 0.055

const FULL_QUAD: NormalizedQuad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
]

export function CamScannerView({
  videoRef,
  streamRef,
  capabilities,
  isOcrReading,
  capturedCount,
  isFullscreen = false,
  onFinishCapture,
  onRefreshCamera,
  onConfirmScan,
}: CamScannerViewProps) {
  const [videoSize, setVideoSize] = useState<{ w: number; h: number }>({ w: 16, h: 9 })
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 })
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const [detectedQuad, setDetectedQuad] = useState<NormalizedQuad | null>(null)
  const [isLocked, setIsLocked] = useState(false)
  const [autoCapture, setAutoCapture] = useState(true)
  const [lockProgress, setLockProgress] = useState(0)
  const [autoProgress, setAutoProgress] = useState(0)
  const [quadArea, setQuadArea] = useState(0)
  const [torchOn, setTorchOn] = useState(false)
  const [zoomLevel, setZoomLevel] = useState<number>(1)
  // Bila browser (mis. iPhone WebKit) tidak membuka API zoom hardware, gunakan crop tengah sensor 4K
  const [digitalZoom, setDigitalZoom] = useState<number>(1)
  const zoomStateRef = useRef<{ zoomLevel: number; digitalZoom: number }>({
    zoomLevel: 1,
    digitalZoom: 1,
  })
  const livePinchRef = useRef<{ startDist: number; startZoom: number }>({
    startDist: 0,
    startZoom: 1,
  })
  const [enhanceMode, setEnhanceMode] = useState<ScanEnhanceMode>('sharpen')
  const [isCapturing, setIsCapturing] = useState(false)
  const [captureError, setCaptureError] = useState<string | null>(null)
  const capturingRef = useRef(false)
  const [isRefreshingCam, setIsRefreshingCam] = useState(false)

  // Post-capture review / crop state
  const [rawCaptureCanvas, setRawCaptureCanvas] = useState<HTMLCanvasElement | null>(null)
  const [rawCaptureUrl, setRawCaptureUrl] = useState<string | null>(null)
  const [editQuad, setEditQuad] = useState<NormalizedQuad>(DEFAULT_QUAD)
  const [isAdjustingCorners, setIsAdjustingCorners] = useState(false)
  const [previewResult, setPreviewResult] = useState<{
    canvas: HTMLCanvasElement
    dataUrl: string
  } | null>(null)
  // Cache hasil pelurusan (base) + kedua mode (Dokumen Asli & Pertajam) agar ganti mode 0 ms instan tanpa lag
  const warpedBaseRef = useRef<WarpedBaseDocument | null>(null)
  const modeCacheRef = useRef<
    Partial<Record<ScanEnhanceMode, { canvas: HTMLCanvasElement; dataUrl: string }>>
  >({})
  const prewarmTimerRef = useRef<number | null>(null)
  // Jeda singkat deteksi AI saat user mengetuk tombol kontrol (Zoom/Senter/Refresh) agar tombol merespons instan
  const pauseDetectUntilRef = useRef<number>(0)

  const clearWarpCache = useCallback(() => {
    warpedBaseRef.current = null
    modeCacheRef.current = {}
    if (prewarmTimerRef.current !== null) {
      window.clearTimeout(prewarmTimerRef.current)
      prewarmTimerRef.current = null
    }
  }, [])

  const renderWarpedWithCache = useCallback(
    (
      canvas: HTMLCanvasElement,
      quad: NormalizedQuad,
      mode: ScanEnhanceMode,
      autoOrient: boolean
    ) => {
      clearWarpCache()
      const base = warpDocumentBase(canvas, quad, { autoOrient })
      if (!base) {
        return warpAndEnhanceDocument(canvas, quad, mode, { autoOrient })
      }
      warpedBaseRef.current = base
      const res = enhanceWarpedDocument(base, mode)
      modeCacheRef.current[mode] = res
      // Siapkan mode pasangan di latar belakang setelah jeda singkat agar perpindahan mode instan (0 ms)
      const otherMode: ScanEnhanceMode = mode === 'sharpen' ? 'original' : 'sharpen'
      prewarmTimerRef.current = window.setTimeout(() => {
        if (warpedBaseRef.current === base && !modeCacheRef.current[otherMode]) {
          try {
            modeCacheRef.current[otherMode] = enhanceWarpedDocument(base, otherMode)
          } catch {
            // abaikan bila memori terbatas
          }
        }
      }, 380)
      return res
    },
    [clearWarpCache]
  )
  // Pratinjau cepat dokumen tegak sebelum dipertajam: dipakai untuk animasi Tahap-2
  // (sapuan penjernih HD gaya CamScanner) & tombol "Bandingkan" (Sebelum vs Sesudah)
  const [rawStraightUrl, setRawStraightUrl] = useState<string | null>(null)
  const [isClarifyingSweep, setIsClarifyingSweep] = useState(false)
  const [isComparing, setIsComparing] = useState(false)
  const [isProcessingWarp, setIsProcessingWarp] = useState(false)
  // true setelah pengguna menekan "Putar" → hentikan putar otomatis untuk foto ini
  const [manualRotated, setManualRotated] = useState(false)
  // Zoom & geser pratinjau hasil scan: 120fps GPU direct-DOM saat cubit/geser + render ulang Retina HD dari kanvas lossless saat berhenti
  const [previewZoom, setPreviewZoom] = useState(1)
  const [hdZoomReady, setHdZoomReady] = useState(false)
  const zoomTransformRef = useRef<{ zoom: number; x: number; y: number }>({ zoom: 1, x: 0, y: 0 })
  const previewBoxRef = useRef<HTMLDivElement | null>(null)
  const previewImgRef = useRef<HTMLImageElement | null>(null)
  const hdZoomCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const zoomRafRef = useRef<number | null>(null)
  const hdRedrawTimerRef = useRef<number | null>(null)
  const pinchStateRef = useRef<{
    startDist: number
    startZoom: number
    startPanX: number
    startPanY: number
    startMidX: number
    startMidY: number
    lastPanX: number
    lastPanY: number
    isPanning: boolean
    lastTap: number
  }>({
    startDist: 0,
    startZoom: 1,
    startPanX: 0,
    startPanY: 0,
    startMidX: 0,
    startMidY: 0,
    lastPanX: 0,
    lastPanY: 0,
    isPanning: false,
    lastTap: 0,
  })

  const clampPanForZoom = useCallback((x: number, y: number, zoom: number) => {
    const box = previewBoxRef.current
    const cw = box?.clientWidth ?? 360
    const ch = box?.clientHeight ?? 500
    const maxPanX = Math.max(0, (cw * (zoom - 1)) / 2)
    const maxPanY = Math.max(0, (ch * (zoom - 1)) / 2)
    return {
      x: Math.max(-maxPanX, Math.min(maxPanX, x)),
      y: Math.max(-maxPanY, Math.min(maxPanY, y)),
    }
  }, [])

  const flushPreviewTransform = useCallback((animate = false) => {
    const img = previewImgRef.current
    if (!img) return
    const { zoom, x, y } = zoomTransformRef.current
    img.style.transition = animate ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none'
    img.style.transform =
      zoom > 1.005 ? `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${zoom.toFixed(4)})` : 'translate3d(0, 0, 0) scale(1)'
  }, [])

  const schedulePreviewTransform = useCallback(() => {
    if (zoomRafRef.current !== null) return
    zoomRafRef.current = requestAnimationFrame(() => {
      zoomRafRef.current = null
      flushPreviewTransform(false)
    })
  }, [flushPreviewTransform])

  const renderHdZoomCanvas = useCallback(
    (srcCanvas: HTMLCanvasElement | null | undefined) => {
      const { zoom, x, y } = zoomTransformRef.current
      const box = previewBoxRef.current
      const hdCanvas = hdZoomCanvasRef.current
      if (!srcCanvas || !box || !hdCanvas || zoom <= 1.04) {
        setHdZoomReady(false)
        return
      }
      const cw = hdCanvas.clientWidth
      const ch = hdCanvas.clientHeight
      if (cw <= 0 || ch <= 0) return

      const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1))
      const bw = Math.round(cw * dpr)
      const bh = Math.round(ch * dpr)
      if (hdCanvas.width !== bw || hdCanvas.height !== bh) {
        hdCanvas.width = bw
        hdCanvas.height = bh
      }
      const ctx = hdCanvas.getContext('2d')
      if (!ctx) return

      const iw = srcCanvas.width
      const ih = srcCanvas.height
      const fitScale = Math.min(cw / iw, ch / ih)
      const dispW = iw * fitScale
      const dispH = ih * fitScale

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, cw, ch)
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.translate(cw / 2 + x, ch / 2 + y)
      ctx.scale(zoom, zoom)
      ctx.drawImage(srcCanvas, -dispW / 2, -dispH / 2, dispW, dispH)
      setHdZoomReady(true)
    },
    []
  )

  const resetPreviewZoom = useCallback(
    (animate = false) => {
      if (hdRedrawTimerRef.current !== null) {
        window.clearTimeout(hdRedrawTimerRef.current)
        hdRedrawTimerRef.current = null
      }
      zoomTransformRef.current = { zoom: 1, x: 0, y: 0 }
      setHdZoomReady(false)
      setPreviewZoom(1)
      flushPreviewTransform(animate)
    },
    [flushPreviewTransform]
  )

  // Jika pengguna mengganti mode (Dokumen Asli ↔ Pertajam) saat sedang zoom, perbarui kanvas Retina HD secara instan
  useEffect(() => {
    if (previewZoom > 1.04 && previewResult?.canvas && !isComparing) {
      renderHdZoomCanvas(previewResult.canvas)
    } else if (previewZoom <= 1.04) {
      setHdZoomReady(false)
    }
  }, [previewResult, previewZoom, isComparing, renderHdZoomCanvas])
  // OCR latar belakang: mulai membaca teks begitu hasil scan tampil
  const [ocrStatus, setOcrStatus] = useState<'idle' | 'reading' | 'done' | 'failed'>('idle')
  const ocrJobRef = useRef<Promise<HasilOcrKamera> | null>(null)
  const ocrJobIdRef = useRef(0)

  const startBackgroundOcr = useCallback(
    (src: HTMLCanvasElement, quad: NormalizedQuad, autoOrient: boolean) => {
      const id = ++ocrJobIdRef.current
      setOcrStatus('reading')
      const job = new Promise<HasilOcrKamera>((resolve, reject) => {
        // Jeda singkat agar pratinjau hasil scan tampil lebih dulu sebelum OCR memakai CPU
        window.setTimeout(() => {
          let ocrCanvas: HTMLCanvasElement | null = null
          try {
            // Versi hitam-putih kontras tinggi (internal) paling akurat untuk dibaca mesin
            ocrCanvas = warpAndEnhanceDocument(src, quad, 'ocr', { autoOrient }).canvas
          } catch (err) {
            reject(err)
            return
          }
          const c = ocrCanvas
          bacaGambarOcrDiBrowser(c)
            .then(resolve, reject)
            .finally(() => {
              c.width = 0
              c.height = 0
            })
        }, 700)
      })
      job.then(
        () => {
          if (ocrJobIdRef.current === id) setOcrStatus('done')
        },
        () => {
          if (ocrJobIdRef.current === id) setOcrStatus('failed')
        }
      )
      ocrJobRef.current = job
    },
    []
  )

  const trackerRef = useRef(new QuadTracker())

  const [aiState, setAiState] = useState<'loading' | 'ready' | 'error'>(() =>
    isDocAlignerReady() ? 'ready' : 'loading'
  )

  // Muat model AI DocAligner (ONNX WASM self-hosted di /ort/ + /models/docaligner.onnx) begitu kamera dibuka
  useEffect(() => {
    let cancelled = false
    if (isDocAlignerReady()) {
      setAiState('ready')
      return
    }
    setAiState('loading')
    void ensureDocAlignerLoaded().then((ok) => {
      if (!cancelled) setAiState(ok ? 'ready' : 'error')
    })
    return () => {
      cancelled = true
    }
  }, [])
  const stableAutoRef = useRef(0)
  const draggingCornerRef = useRef<number | null>(null)
  const cropContainerRef = useRef<HTMLDivElement | null>(null)

  // Ukur ukuran viewport kamera agar tampilan fullscreen benar-benar penuh (object-cover) tanpa bar hitam
  useEffect(() => {
    if (!isFullscreen || rawCaptureCanvas) return
    const el = viewportRef.current
    if (!el) return
    const update = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ w: rect.width, h: rect.height })
      }
    }
    update()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => window.removeEventListener('resize', update)
    }
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [isFullscreen, rawCaptureCanvas])

  // Pastikan stream terpasang ke <video> setiap kali live view aktif (termasuk setelah Foto Ulang / Refresh)
  useEffect(() => {
    if (rawCaptureCanvas) return
    const video = videoRef.current
    if (!video) return

    if (streamRef.current && video.srcObject !== streamRef.current) {
      video.srcObject = streamRef.current
      video.play().catch(() => {})
    }

    const syncSize = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setVideoSize({ w: video.videoWidth, h: video.videoHeight })
      }
    }
    syncSize()
    video.addEventListener('loadedmetadata', syncSize)
    video.addEventListener('resize', syncSize)
    return () => {
      video.removeEventListener('loadedmetadata', syncSize)
      video.removeEventListener('resize', syncSize)
    }
  }, [videoRef, streamRef, rawCaptureCanvas, isRefreshingCam])

  const captureFrame = useCallback(async () => {
    if (capturingRef.current) return
    // Umpan balik SEGERA: tombol berubah jadi "Mengambil Foto" pada ketukan
    // yang sama, apa pun yang terjadi sesudahnya. Sebelumnya kegagalan
    // awal (video belum siap / ref kosong saat pindah tab) kembali diam
    // tanpa pesan sehingga di iPhone terasa tombol tidak merespons.
    capturingRef.current = true
    setIsCapturing(true)
    setCaptureError(null)
    const snapshotQuad = detectedQuad
      ? ([
          { ...detectedQuad[0] },
          { ...detectedQuad[1] },
          { ...detectedQuad[2] },
          { ...detectedQuad[3] },
        ] as NormalizedQuad)
      : null

    try {
      // Video bisa baru terpasang setelah pindah tab Scan QR -> Foto
      // Dokumen: pasang ulang stream dan tunggu frame pertama siap,
      // jangan langsung menyerah pada readyState < 2.
      let video = videoRef.current
      const deadline = Date.now() + 1800
      while ((!video || video.readyState < 2 || video.videoWidth === 0) && Date.now() < deadline) {
        video = videoRef.current
        if (video && streamRef.current && video.srcObject !== streamRef.current) {
          video.srcObject = streamRef.current
        }
        if (video) video.play().catch(() => {})
        await new Promise((r) => setTimeout(r, 60))
      }
      if (!video || video.readyState < 2 || video.videoWidth === 0) {
        setCaptureError('Kamera belum siap. Tunggu gambar muncul lalu ketuk Tangkap Dokumen lagi.')
        return
      }

      const canvas = await captureHighResCanvas(
        video,
        streamRef.current,
        zoomStateRef.current.digitalZoom
      )
      if (!canvas) {
        setCaptureError('Gagal mengambil gambar dari kamera. Coba ketuk Refresh lalu Tangkap lagi.')
        return
      }

      // Pindah ke layar hasil SEKARANG, sebelum deteksi ulang & warp yang
      // berat di main thread iOS. Urutan lama (deteksi -> toDataURL ->
      // warp, semua sebelum pindah layar) membuat ketukan terasa hang
      // dan di memori iOS hasil scan kadang tidak pernah tampil.
      setRawCaptureCanvas(canvas)
      setRawCaptureUrl(null)
      setPreviewResult(null)
      setRawStraightUrl(null)
      setIsComparing(false)
      resetPreviewZoom(false)
      setEditQuad(snapshotQuad ?? FULL_QUAD)
      setManualRotated(false)
      setIsAdjustingCorners(false)
      setIsProcessingWarp(true)
      setIsClarifyingSweep(true)

      // Beri kesempatan browser menggambar frame pertama
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 20)))

      // Deteksi ulang 4 sudut dokumen pada foto resolusi tinggi memakai AI DocAligner (utama).
      // Jika pengguna menjepret cepat saat model AI masih dimuat, tunggu dulu (maks 6 detik) agar
      // hasil jepretan SELALU dipotong presisi mengikuti 4 sudut kertas tanpa latar meja/objek luar.
      let finalQuad: NormalizedQuad = snapshotQuad ?? FULL_QUAD
      try {
        if (!isDocAlignerReady()) {
          const loaded = await Promise.race([
            ensureDocAlignerLoaded(),
            new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 6000)),
          ])
          if (loaded) setAiState('ready')
        }
        const aiStill = isDocAlignerReady() ? await detectDocumentWithAI(canvas) : null
        if (aiStill?.quad && aiStill.confidence >= 0.32) {
          finalQuad = aiStill.quad
        } else if (!isDocAlignerReady()) {
          const still = detectDocumentQuad(canvas, {
            lenient: true,
            lowLight: torchOnRef.current,
            zoomed: zoomStateRef.current.zoomLevel > 1.05,
          })
          if (still.quad && still.confidence >= 0.28) {
            finalQuad = still.quad
          }
        }
      } catch {
        // Fallback aman ke quad live / seluruh frame
      }
      setEditQuad(finalQuad)

      // Tahap 2 (gaya CamScanner): tampilkan SEGERA dokumen yang sudah ter-zoom dekat & tegak (< 25 ms),
      // sambil garis sapuan penjernih memproses versi Ultra-HD 3200 px di belakangnya
      const sweepStartedAt = Date.now()
      try {
        const fastRaw = quickWarpRawPreview(canvas, finalQuad, { autoOrient: true })
        setRawStraightUrl(fastRaw)
      } catch {
        // Lanjut ke warp penuh jika pratinjau cepat gagal
      }

      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 25)))
      try {
        const warped = renderWarpedWithCache(canvas, finalQuad, enhanceMode, true)
        setPreviewResult(warped)
        startBackgroundOcr(canvas, finalQuad, true)
      } catch (err) {
        console.warn('Gagal memproses warp dokumen, menampilkan foto asli:', err)
        const rawUrl = canvas.toDataURL('image/jpeg', 0.9)
        setRawCaptureUrl(rawUrl)
        setPreviewResult({ canvas, dataUrl: rawUrl })
      } finally {
        setIsProcessingWarp(false)
        // Pastikan animasi sapuan penjernih tampil mulus ±550 ms seperti CamScanner
        const elapsed = Date.now() - sweepStartedAt
        const remain = Math.max(0, 560 - elapsed)
        if (remain > 0) {
          window.setTimeout(() => setIsClarifyingSweep(false), remain)
        } else {
          setIsClarifyingSweep(false)
        }
      }
    } catch (err) {
      console.warn('Gagal menangkap foto dokumen:', err)
      setCaptureError('Gagal menangkap foto. Coba ketuk Tangkap Dokumen lagi.')
    } finally {
      capturingRef.current = false
      setIsCapturing(false)
    }
  }, [videoRef, streamRef, detectedQuad, enhanceMode, startBackgroundOcr, renderWarpedWithCache, resetPreviewZoom])

  const captureFrameRef = useRef(captureFrame)
  useEffect(() => {
    captureFrameRef.current = captureFrame
  }, [captureFrame])

  const autoCaptureRef = useRef(autoCapture)
  useEffect(() => {
    autoCaptureRef.current = autoCapture
  }, [autoCapture])

  const torchOnRef = useRef(torchOn)
  useEffect(() => {
    torchOnRef.current = torchOn
  }, [torchOn])

  useEffect(() => {
    zoomStateRef.current = { zoomLevel, digitalZoom }
  }, [zoomLevel, digitalZoom])

  // Real-time document detection loop (~10fps) — stabil tanpa reset tracker di setiap frame
  useEffect(() => {
    if (rawCaptureCanvas || isCapturing || isRefreshingCam) return

    let active = true
    let timerId: number | null = null
    const tracker = trackerRef.current
    const liveCanvas = document.createElement('canvas')
    const liveContext = liveCanvas.getContext('2d', { alpha: false })
    tracker.reset()
    stableAutoRef.current = 0

    const tick = async () => {
      if (!active) return
      // Beri prioritas penuh ke interaksi tombol (Zoom/Senter/Refresh) agar selalu terasa ringan & instan
      if (Date.now() < pauseDetectUntilRef.current) {
        if (active) {
          timerId = window.setTimeout(() => {
            void tick()
          }, 120)
        }
        return
      }
      const video = videoRef.current
      let nextDelay = 200
      if (video && video.readyState >= 2 && video.videoWidth > 0) {
        // Pastikan stream masih aktif sebelum deteksi
        if (streamRef.current && video.srcObject !== streamRef.current) {
          video.srcObject = streamRef.current
          video.play().catch(() => {})
        }
        // Saat AI DocAligner masih dimuat, jangan jalankan detektor klasik agar kotak biru tidak salah mengunci meja/objek lain
        const docAiReady = isDocAlignerReady()
        if (!docAiReady && getDocAlignerState() === 'loading') {
          if (active) {
            timerId = window.setTimeout(() => {
              void tick()
            }, 120)
          }
          return
        }
        const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()
        // Deteksi pada salinan kecil; frame asli kamera tetap resolusi penuh untuk foto.
        const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight))
        const sampleWidth = Math.max(1, Math.round(video.videoWidth * scale))
        const sampleHeight = Math.max(1, Math.round(video.videoHeight * scale))
        if (liveCanvas.width !== sampleWidth) liveCanvas.width = sampleWidth
        if (liveCanvas.height !== sampleHeight) liveCanvas.height = sampleHeight
        liveContext?.drawImage(video, 0, 0, liveCanvas.width, liveCanvas.height)
        const source = liveContext ? liveCanvas : video
        const res = docAiReady
          ? await detectDocumentWithAI(source, {
              cropZoom: zoomStateRef.current.digitalZoom,
            })
          : detectDocumentQuad(source, {
              lowLight: torchOnRef.current,
              zoomed: zoomStateRef.current.zoomLevel > 1.05,
              cropZoom: zoomStateRef.current.digitalZoom,
            })
        const inferMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0
        if (!active) return
        const tracked = tracker.update(res)
        setDetectedQuad(tracked.quad)
        setIsLocked(tracked.isLocked)
        setLockProgress(tracked.progress)
        setQuadArea(tracked.areaRatio)
        // Beri napas proporsional ke main thread agar pratinjau kamera & tombol tetap mulus 60fps
        const baseDelay = tracked.isLocked ? 700 : 550
        nextDelay = Math.max(baseDelay, Math.min(1100, Math.round(inferMs * 2)))

        // Auto-capture seperti CamScanner: dokumen cukup besar + terkunci stabil
        if (
          autoCaptureRef.current &&
          tracked.isLocked &&
          tracked.quad &&
          tracked.areaRatio >= AUTO_MIN_AREA
        ) {
          stableAutoRef.current += 1
          setAutoProgress(Math.min(1, stableAutoRef.current / AUTO_CAPTURE_FRAMES))
          if (stableAutoRef.current >= AUTO_CAPTURE_FRAMES) {
            stableAutoRef.current = 0
            setAutoProgress(0)
            captureFrameRef.current()
            return
          }
        } else if (stableAutoRef.current !== 0) {
          stableAutoRef.current = 0
          setAutoProgress(0)
        }
      }
      if (active) {
        timerId = window.setTimeout(() => {
          void tick()
        }, nextDelay)
      }
    }

    timerId = window.setTimeout(() => {
      void tick()
    }, 100)
    return () => {
      active = false
      if (timerId !== null) window.clearTimeout(timerId)
    }
  }, [rawCaptureCanvas, videoRef, streamRef, isCapturing, isRefreshingCam])

  const handleChangeEnhanceMode = (mode: ScanEnhanceMode) => {
    setEnhanceMode(mode)
    if (!rawCaptureCanvas || isAdjustingCorners) return
    // Cache hit: perpindahan Dokumen Asli ↔ Pertajam instan 0 ms tanpa mengulang homography
    const cached = modeCacheRef.current[mode]
    if (cached) {
      setPreviewResult(cached)
      return
    }
    setIsProcessingWarp(true)
    requestAnimationFrame(() => {
      try {
        const base = warpedBaseRef.current
        const warped = base
          ? enhanceWarpedDocument(base, mode)
          : renderWarpedWithCache(rawCaptureCanvas, editQuad, mode, !manualRotated)
        modeCacheRef.current[mode] = warped
        setPreviewResult(warped)
      } finally {
        setIsProcessingWarp(false)
      }
    })
  }

  const handleRotate90 = () => {
    if (!rawCaptureCanvas) return
    const rotated = rotateCanvas90(rawCaptureCanvas)
    // Putar koordinat 4 sudut 90 derajat searah jarum jam: (x, y) -> (1 - y, x)
    const rotatedQuad: NormalizedQuad = [
      { x: 1 - editQuad[3].y, y: editQuad[3].x },
      { x: 1 - editQuad[0].y, y: editQuad[0].x },
      { x: 1 - editQuad[1].y, y: editQuad[1].x },
      { x: 1 - editQuad[2].y, y: editQuad[2].x },
    ]
    clearWarpCache()
    setManualRotated(true)
    setRawCaptureCanvas(rotated)
    setRawCaptureUrl(rotated.toDataURL('image/jpeg', 0.92))
    setEditQuad(rotatedQuad)
    if (!isAdjustingCorners) {
      setIsProcessingWarp(true)
      setIsClarifyingSweep(true)
      requestAnimationFrame(() => {
        try {
          setRawStraightUrl(quickWarpRawPreview(rotated, rotatedQuad, { autoOrient: false }))
        } catch {
          // ignore
        }
        const warped = renderWarpedWithCache(rotated, rotatedQuad, enhanceMode, false)
        setPreviewResult(warped)
        setIsProcessingWarp(false)
        window.setTimeout(() => setIsClarifyingSweep(false), 360)
        startBackgroundOcr(rotated, rotatedQuad, false)
      })
    }
  }

  const handleApplyCrop = () => {
    if (!rawCaptureCanvas) return
    setIsAdjustingCorners(false)
    setIsProcessingWarp(true)
    setIsClarifyingSweep(true)
    requestAnimationFrame(() => {
      try {
        setRawStraightUrl(
          quickWarpRawPreview(rawCaptureCanvas, editQuad, { autoOrient: !manualRotated })
        )
      } catch {
        // ignore
      }
      const warped = renderWarpedWithCache(rawCaptureCanvas, editQuad, enhanceMode, !manualRotated)
      setPreviewResult(warped)
      setIsProcessingWarp(false)
      window.setTimeout(() => setIsClarifyingSweep(false), 420)
      startBackgroundOcr(rawCaptureCanvas, editQuad, !manualRotated)
    })
  }

  const handleUseFullFrame = () => {
    setEditQuad(FULL_QUAD)
    if (!rawCaptureCanvas) return
    setIsAdjustingCorners(false)
    setIsProcessingWarp(true)
    setIsClarifyingSweep(true)
    requestAnimationFrame(() => {
      try {
        setRawStraightUrl(
          quickWarpRawPreview(rawCaptureCanvas, FULL_QUAD, { autoOrient: !manualRotated })
        )
      } catch {
        // ignore
      }
      const warped = renderWarpedWithCache(rawCaptureCanvas, FULL_QUAD, enhanceMode, !manualRotated)
      setPreviewResult(warped)
      setIsProcessingWarp(false)
      window.setTimeout(() => setIsClarifyingSweep(false), 420)
      startBackgroundOcr(rawCaptureCanvas, FULL_QUAD, !manualRotated)
    })
  }

  const handleRetake = () => {
    clearWarpCache()
    setRawCaptureCanvas(null)
    setRawCaptureUrl(null)
    setPreviewResult(null)
    setRawStraightUrl(null)
    setIsClarifyingSweep(false)
    setIsComparing(false)
    resetPreviewZoom(false)
    setIsAdjustingCorners(false)
    setEnhanceMode('sharpen')
    trackerRef.current.reset()
    setDetectedQuad(null)
    setIsLocked(false)
    stableAutoRef.current = 0
    setAutoProgress(0)
    setLockProgress(0)
    // Abaikan hasil OCR foto sebelumnya
    ocrJobIdRef.current++
    ocrJobRef.current = null
    setOcrStatus('idle')
  }

  const handleConfirm = async () => {
    if (!previewResult) return
    // Pakai OCR yang sudah berjalan di latar belakang; bila belum ada (mis. sudut baru diubah), mulai sekarang
    if (!ocrJobRef.current && rawCaptureCanvas) {
      startBackgroundOcr(rawCaptureCanvas, editQuad, !manualRotated)
    }
    const ocr = ocrJobRef.current ?? Promise.reject(new Error('Tidak ada gambar untuk OCR'))
    await onConfirmScan({
      dataUrl: previewResult.dataUrl,
      ocr,
    })
    handleRetake()
  }

  const updateCornerFromPointer = (clientX: number, clientY: number) => {
    const idx = draggingCornerRef.current
    const container = cropContainerRef.current
    if (idx === null || !container) return
    const rect = container.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return

    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height))

    setEditQuad((prev) => {
      const next = [...prev] as NormalizedQuad
      next[idx] = { x: nx, y: ny }
      return next
    })
  }

  const handleToggleTorch = async () => {
    pauseDetectUntilRef.current = Date.now() + 280
    const next = !torchOn
    const ok = await setCameraTorch(streamRef.current, next)
    if (ok) {
      setTorchOn(next)
      torchOnRef.current = next
      // Reset tracker & fokus ulang agar sensor segera menyesuaikan eksposur senter dan mengunci dokumen
      trackerRef.current.reset()
      stableAutoRef.current = 0
      setAutoProgress(0)
      window.setTimeout(() => {
        triggerCameraRefocus(streamRef.current)
      }, 250)
    }
  }

  const applyLiveZoom = useCallback(
    async (rawTarget: number, shouldRefocus = true) => {
      pauseDetectUntilRef.current = Date.now() + 280
      const target = Math.max(1, Math.min(2.5, Math.round(rawTarget * 10) / 10))
      if (target <= 1.02) {
        await setCameraZoom(streamRef.current, 1).catch(() => false)
        setDigitalZoom(1)
        setZoomLevel(1)
        zoomStateRef.current = { zoomLevel: 1, digitalZoom: 1 }
      } else {
        const canHw = Boolean(capabilities.maxZoom && capabilities.maxZoom >= target)
        const hwOk = canHw ? await setCameraZoom(streamRef.current, target) : false
        if (hwOk) {
          setDigitalZoom(1)
          setZoomLevel(target)
          zoomStateRef.current = { zoomLevel: target, digitalZoom: 1 }
        } else {
          // Fallback zoom crop sensor 4K (bekerja di semua iPhone & Android yang menolak zoom constraint)
          if (capabilities.maxZoom && capabilities.maxZoom > 1.05) {
            await setCameraZoom(streamRef.current, 1).catch(() => false)
          }
          setDigitalZoom(target)
          setZoomLevel(target)
          zoomStateRef.current = { zoomLevel: target, digitalZoom: target }
        }
      }
      if (shouldRefocus) {
        trackerRef.current.reset()
        stableAutoRef.current = 0
        setAutoProgress(0)
        window.setTimeout(() => {
          triggerCameraRefocus(streamRef.current)
        }, 200)
      }
    },
    [capabilities.maxZoom, streamRef]
  )

  const handleToggleZoom = async () => {
    const next = zoomLevel < 1.3 ? 1.5 : zoomLevel < 1.85 ? 2 : 1
    await applyLiveZoom(next, true)
  }

  const handleRefreshCamera = async () => {
    if (isRefreshingCam) return
    pauseDetectUntilRef.current = Date.now() + 350
    setIsRefreshingCam(true)
    setDetectedQuad(null)
    setIsLocked(false)
    setLockProgress(0)
    setAutoProgress(0)
    setTorchOn(false)
    setZoomLevel(1)
    setDigitalZoom(1)
    zoomStateRef.current = { zoomLevel: 1, digitalZoom: 1 }
    trackerRef.current.reset()
    stableAutoRef.current = 0
    try {
      if (onRefreshCamera) {
        await onRefreshCamera()
      } else {
        await triggerCameraRefocus(streamRef.current)
      }
    } finally {
      setIsRefreshingCam(false)
    }
  }

  // ============================================================================
  // RENDER: POST-CAPTURE REVIEW / 4-CORNER ADJUSTER
  // ============================================================================
  if (rawCaptureCanvas) {
    return (
      <div
        className={
          isFullscreen
            ? 'flex flex-1 min-h-0 flex-col gap-2 bg-[#020617] pt-2.5 pl-[max(0.625rem,env(safe-area-inset-left))] pr-[max(0.625rem,env(safe-area-inset-right))] pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:p-4 touch-none select-none'
            : 'space-y-3'
        }
      >
        <div
          className={`rounded-xl border border-[#1E3A5F] bg-[#0F172A] p-2 sm:p-3 ${
            isFullscreen ? 'flex flex-1 min-h-0 flex-col' : ''
          }`}
        >
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/90 px-0.5">
            <span className="font-semibold flex items-center gap-1.5">
              {isAdjustingCorners ? (
                <>
                  <Crop className="h-3.5 w-3.5 text-[#38BDF8]" />
                  Geser 4 Sudut Kertas
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5 text-[#38BDF8]" />
                  Hasil Scan ({enhanceMode === 'sharpen' ? 'Pertajam' : 'Dokumen Asli'})
                  {ocrStatus !== 'idle' && (
                    <span
                      className={`ml-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        ocrStatus === 'reading'
                          ? 'bg-white/10 text-white/80'
                          : ocrStatus === 'done'
                            ? 'bg-sky-500/25 text-sky-200'
                            : 'bg-amber-500/20 text-amber-200'
                      }`}
                    >
                      {ocrStatus === 'reading' && <Loader2 className="h-3 w-3 animate-spin" />}
                      {ocrStatus === 'reading'
                        ? 'Membaca teks…'
                        : ocrStatus === 'done'
                          ? 'Teks terbaca'
                          : 'Teks gagal dibaca'}
                    </span>
                  )}
                </>
              )}
            </span>

            <div className="flex items-center gap-1.5">
              {!isAdjustingCorners && enhanceMode === 'sharpen' && rawStraightUrl && previewResult && !isClarifyingSweep && (
                <button
                  type="button"
                  onPointerDown={() => setIsComparing(true)}
                  onPointerUp={() => setIsComparing(false)}
                  onPointerLeave={() => setIsComparing(false)}
                  onPointerCancel={() => setIsComparing(false)}
                  title="Tahan untuk membandingkan sebelum & sesudah dipertajam"
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer select-none ${
                    isComparing
                      ? 'bg-[#38BDF8] text-slate-950'
                      : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  <Columns2 className="h-3 w-3" />
                  Bandingkan
                </button>
              )}
              <button
                type="button"
                onClick={handleRotate90}
                title="Putar 90°"
                className="flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] font-medium text-white hover:bg-white/20 cursor-pointer"
              >
                <RotateCw className="h-3 w-3" />
                Putar
              </button>
              {!isAdjustingCorners && (
                <button
                  type="button"
                  onClick={() => {
                    // URL foto mentah dibuat malas (lazy) di sini saja,
                    // bukan saat jepret, agar layar hasil tampil seketika
                    if (!rawCaptureUrl) {
                      setRawCaptureUrl(rawCaptureCanvas.toDataURL('image/jpeg', 0.9))
                    }
                    setIsAdjustingCorners(true)
                    // Sudut akan diubah → hasil OCR lama tidak berlaku
                    ocrJobIdRef.current++
                    ocrJobRef.current = null
                    setOcrStatus('idle')
                  }}
                  className="flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] font-medium text-white hover:bg-white/20 cursor-pointer"
                >
                  <Crop className="h-3 w-3" />
                  Atur Sudut
                </button>
              )}
            </div>
          </div>

          {isAdjustingCorners ? (
            <div
              ref={cropContainerRef}
              onPointerMove={(e) => {
                if (draggingCornerRef.current !== null) {
                  e.preventDefault()
                  updateCornerFromPointer(e.clientX, e.clientY)
                }
              }}
              onPointerUp={() => {
                draggingCornerRef.current = null
              }}
              onPointerCancel={() => {
                draggingCornerRef.current = null
              }}
              className="relative mx-auto overflow-hidden rounded-lg bg-black touch-none select-none"
              style={{
                aspectRatio: `${rawCaptureCanvas.width} / ${rawCaptureCanvas.height}`,
                maxHeight: isFullscreen ? 'calc(100dvh - 240px)' : '360px',
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={rawCaptureUrl ?? undefined} alt="Tangkap Dokumen" className="h-full w-full block object-contain" />

              <svg
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 h-full w-full"
              >
                <polygon
                  points={editQuad.map((p) => `${p.x * 1000},${p.y * 1000}`).join(' ')}
                  fill="rgba(56, 189, 248, 0.14)"
                  stroke="#38BDF8"
                  strokeWidth="6"
                />
              </svg>

              {editQuad.map((pt, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Sudut ${idx + 1}`}
                  onPointerDown={(e) => {
                    e.preventDefault()
                    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
                    draggingCornerRef.current = idx
                  }}
                  onPointerMove={(e) => {
                    if (draggingCornerRef.current === idx) {
                      updateCornerFromPointer(e.clientX, e.clientY)
                    }
                  }}
                  onPointerUp={() => {
                    draggingCornerRef.current = null
                  }}
                  style={{
                    left: `${pt.x * 100}%`,
                    top: `${pt.y * 100}%`,
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 h-8 w-8 rounded-full border-2 border-white bg-[#0284C7] shadow-lg flex items-center justify-center cursor-grab active:cursor-grabbing"
                >
                  <span className="h-2.5 w-2.5 rounded-full bg-white" />
                </button>
              ))}
            </div>
          ) : (
            <div
              ref={previewBoxRef}
              onTouchStart={(e) => {
                if (hdRedrawTimerRef.current !== null) {
                  window.clearTimeout(hdRedrawTimerRef.current)
                  hdRedrawTimerRef.current = null
                }
                if (e.touches.length === 2) {
                  e.preventDefault()
                  setHdZoomReady(false)
                  const t0 = e.touches[0]
                  const t1 = e.touches[1]
                  const dx = t0.clientX - t1.clientX
                  const dy = t0.clientY - t1.clientY
                  const rect = previewBoxRef.current?.getBoundingClientRect()
                  const cx = rect ? rect.left + rect.width / 2 : 0
                  const cy = rect ? rect.top + rect.height / 2 : 0
                  pinchStateRef.current.startDist = Math.hypot(dx, dy)
                  pinchStateRef.current.startZoom = zoomTransformRef.current.zoom
                  pinchStateRef.current.startPanX = zoomTransformRef.current.x
                  pinchStateRef.current.startPanY = zoomTransformRef.current.y
                  pinchStateRef.current.startMidX = (t0.clientX + t1.clientX) / 2 - cx
                  pinchStateRef.current.startMidY = (t0.clientY + t1.clientY) / 2 - cy
                  pinchStateRef.current.isPanning = false
                } else if (e.touches.length === 1) {
                  const now = Date.now()
                  const t0 = e.touches[0]
                  if (now - pinchStateRef.current.lastTap < 280) {
                    pinchStateRef.current.lastTap = 0
                    if (zoomTransformRef.current.zoom > 1.05) {
                      resetPreviewZoom(true)
                    } else {
                      const targetZoom = 2.6
                      const rect = previewBoxRef.current?.getBoundingClientRect()
                      const relX = rect ? t0.clientX - (rect.left + rect.width / 2) : 0
                      const relY = rect ? t0.clientY - (rect.top + rect.height / 2) : 0
                      const clamped = clampPanForZoom(
                        -relX * (targetZoom - 1),
                        -relY * (targetZoom - 1),
                        targetZoom
                      )
                      setHdZoomReady(false)
                      zoomTransformRef.current = { zoom: targetZoom, x: clamped.x, y: clamped.y }
                      flushPreviewTransform(true)
                      setPreviewZoom(targetZoom)
                      hdRedrawTimerRef.current = window.setTimeout(() => {
                        renderHdZoomCanvas(previewResult?.canvas)
                      }, 240)
                    }
                    return
                  }
                  pinchStateRef.current.lastTap = now
                  if (zoomTransformRef.current.zoom > 1.02) {
                    setHdZoomReady(false)
                    pinchStateRef.current.isPanning = true
                    pinchStateRef.current.lastPanX = t0.clientX
                    pinchStateRef.current.lastPanY = t0.clientY
                  }
                }
              }}
              onTouchMove={(e) => {
                if (e.touches.length === 2 && pinchStateRef.current.startDist > 10) {
                  e.preventDefault()
                  const t0 = e.touches[0]
                  const t1 = e.touches[1]
                  const dist = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY)
                  const nextZoom = Math.max(
                    1,
                    Math.min(5, (pinchStateRef.current.startZoom * dist) / pinchStateRef.current.startDist)
                  )
                  const rect = previewBoxRef.current?.getBoundingClientRect()
                  const cx = rect ? rect.left + rect.width / 2 : 0
                  const cy = rect ? rect.top + rect.height / 2 : 0
                  const curMidX = (t0.clientX + t1.clientX) / 2 - cx
                  const curMidY = (t0.clientY + t1.clientY) / 2 - cy
                  const ratio = nextZoom / Math.max(1, pinchStateRef.current.startZoom)
                  const rawX =
                    curMidX - (pinchStateRef.current.startMidX - pinchStateRef.current.startPanX) * ratio
                  const rawY =
                    curMidY - (pinchStateRef.current.startMidY - pinchStateRef.current.startPanY) * ratio
                  const clamped = nextZoom <= 1.02 ? { x: 0, y: 0 } : clampPanForZoom(rawX, rawY, nextZoom)
                  zoomTransformRef.current = { zoom: nextZoom, x: clamped.x, y: clamped.y }
                  schedulePreviewTransform()
                } else if (
                  e.touches.length === 1 &&
                  pinchStateRef.current.isPanning &&
                  zoomTransformRef.current.zoom > 1.02
                ) {
                  e.preventDefault()
                  const t0 = e.touches[0]
                  const dx = t0.clientX - pinchStateRef.current.lastPanX
                  const dy = t0.clientY - pinchStateRef.current.lastPanY
                  pinchStateRef.current.lastPanX = t0.clientX
                  pinchStateRef.current.lastPanY = t0.clientY
                  const cur = zoomTransformRef.current
                  const clamped = clampPanForZoom(cur.x + dx, cur.y + dy, cur.zoom)
                  zoomTransformRef.current = { zoom: cur.zoom, x: clamped.x, y: clamped.y }
                  schedulePreviewTransform()
                }
              }}
              onTouchEnd={(e) => {
                if (e.touches.length < 2) {
                  pinchStateRef.current.startDist = 0
                }
                if (e.touches.length === 1 && zoomTransformRef.current.zoom > 1.02) {
                  pinchStateRef.current.isPanning = true
                  pinchStateRef.current.lastPanX = e.touches[0].clientX
                  pinchStateRef.current.lastPanY = e.touches[0].clientY
                }
                if (e.touches.length === 0) {
                  pinchStateRef.current.isPanning = false
                  const cur = zoomTransformRef.current
                  if (cur.zoom <= 1.04) {
                    resetPreviewZoom(true)
                  } else {
                    const clamped = clampPanForZoom(cur.x, cur.y, cur.zoom)
                    zoomTransformRef.current = { zoom: cur.zoom, x: clamped.x, y: clamped.y }
                    flushPreviewTransform(false)
                    setPreviewZoom(cur.zoom)
                    // Render ulang langsung dari kanvas lossless 2800px di resolusi Retina penuh agar teks makin tajam saat di-zoom
                    hdRedrawTimerRef.current = window.setTimeout(() => {
                      renderHdZoomCanvas(previewResult?.canvas)
                    }, 35)
                  }
                }
              }}
              className={`relative flex items-center justify-center overflow-hidden rounded-lg bg-black/75 p-1 touch-none ${
                isFullscreen ? 'flex-1 min-h-0' : 'min-h-[260px] max-h-[400px]'
              }`}
            >
              {!previewResult && !rawStraightUrl ? (
                <div className="flex flex-col items-center gap-2 py-10 text-xs text-white/80">
                  <Loader2 className="h-6 w-6 animate-spin text-[#38BDF8]" />
                  <span>Mendeteksi &amp; menarik dokumen ke dekat...</span>
                </div>
              ) : (
                <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
                  <style>{`
                    @keyframes archivaScanSweep {
                      0% { top: 0%; opacity: 0.95; }
                      88% { top: 96%; opacity: 0.95; }
                      100% { top: 100%; opacity: 0; }
                    }
                    @keyframes archivaDocZoomIn {
                      0% { transform: scale(0.9); opacity: 0.72; }
                      100% { transform: scale(1); opacity: 1; }
                    }
                  `}</style>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    ref={previewImgRef}
                    src={
                      isComparing && rawStraightUrl
                        ? rawStraightUrl
                        : (isClarifyingSweep && !previewResult && rawStraightUrl)
                          ? rawStraightUrl
                          : (previewResult?.dataUrl ?? rawStraightUrl ?? '')
                    }
                    alt="Hasil Scan"
                    draggable={false}
                    style={{
                      transformOrigin: 'center center',
                      willChange: 'transform',
                      backfaceVisibility: 'hidden',
                      ...(isClarifyingSweep && previewZoom <= 1.01
                        ? { animation: 'archivaDocZoomIn 260ms cubic-bezier(0.2, 0.9, 0.3, 1) both' }
                        : {}),
                    }}
                    className={`${
                      isFullscreen ? 'h-full w-full' : 'max-h-[380px] w-auto'
                    } rounded object-contain shadow-lg select-none`}
                  />

                  {/* Lapisan Retina HD saat zoom berhenti: menggambar langsung dari kanvas 2800px lossless agar semakin di-zoom semakin tajam tanpa pecah */}
                  <canvas
                    ref={hdZoomCanvasRef}
                    className={`pointer-events-none absolute inset-0 h-full w-full transition-opacity duration-100 ${
                      hdZoomReady && !isComparing && !isClarifyingSweep ? 'opacity-100' : 'opacity-0'
                    }`}
                  />

                  {/* Tahap 2 Gaya CamScanner: Garis Laser Sapuan Penjernih HD di atas dokumen yang sudah ter-zoom tegak */}
                  {(isProcessingWarp || isClarifyingSweep) && (
                    <div className="pointer-events-none absolute inset-0 overflow-hidden">
                      <div
                        style={{ animation: 'archivaScanSweep 580ms ease-in-out infinite' }}
                        className="absolute left-2 right-2 h-1.5 rounded-full bg-gradient-to-r from-transparent via-[#38BDF8] to-transparent shadow-[0_0_22px_5px_rgba(56,189,248,0.85)]"
                      />
                      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 rounded-full bg-black/80 backdrop-blur-md border border-[#38BDF8]/40 px-3.5 py-1.5 text-[11px] font-semibold text-sky-200 shadow-lg whitespace-nowrap">
                        <Sparkles className="h-3.5 w-3.5 animate-pulse text-[#38BDF8]" />
                        <span>Mempertajam &amp; menjernihkan HD...</span>
                      </div>
                    </div>
                  )}

                  {isComparing && (
                    <span className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 rounded-full bg-black/80 border border-white/20 px-3 py-1 text-[10px] font-semibold text-amber-200">
                      Sebelum Dipertajam
                    </span>
                  )}

                  {previewZoom > 1.05 && (
                    <button
                      type="button"
                      onClick={() => resetPreviewZoom(true)}
                      className="absolute bottom-2 right-2 rounded-full bg-black/75 border border-white/20 px-2.5 py-1 text-[10px] font-semibold text-white cursor-pointer"
                    >
                      {previewZoom.toFixed(1)}× (Reset)
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Pilihan Filter (2 Mode: Dokumen Asli & Pertajam) */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#CBD7E3] bg-[#F8FAFC] px-3 py-2 text-xs">
          <span className="font-semibold text-[#1E3A5F]">Mode Hasil:</span>
          <div className="flex gap-1.5">
            {(
              [
                { id: 'original', label: 'Dokumen Asli' },
                { id: 'sharpen', label: 'Pertajam' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleChangeEnhanceMode(opt.id)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                  enhanceMode === opt.id
                    ? 'bg-[#1E3A5F] text-white'
                    : 'bg-white text-[#4B5E76] border border-[#CBD7E3] hover:bg-[#EEF7FD]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tombol Aksi */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleRetake}
            disabled={isOcrReading}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-[#CBD7E3] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#4B5E76] hover:bg-[#F8FAFC] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Foto Ulang
          </button>

          {isAdjustingCorners ? (
            <>
              <button
                type="button"
                onClick={handleUseFullFrame}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-[#CBD7E3] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#1E3A5F] hover:bg-[#EEF7FD] cursor-pointer"
              >
                Tanpa Crop
              </button>
              <button
                type="button"
                onClick={handleApplyCrop}
                className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-[#0284C7] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0369A1] cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Proses &amp; Jernihkan
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={isOcrReading || isProcessingWarp || !previewResult}
              onClick={handleConfirm}
              className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-[#0284C7] px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-[#0369A1] disabled:opacity-60 cursor-pointer"
            >
              {isOcrReading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Membaca Teks (OCR)...</span>
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  <span>
                    {capturedCount > 0
                      ? `Simpan Halaman ${capturedCount + 1}`
                      : 'Gunakan Hasil Scan'}
                  </span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    )
  }

  // ============================================================================
  // RENDER: LIVE CAMSCANNER CAMERA WITH EDGE SENSOR
  // ============================================================================
  const liveHint = !detectedQuad
    ? 'Mencari dokumen… atau tekan Tangkap, hasil dirapikan otomatis'
    : quadArea < AUTO_MIN_AREA
      ? 'Dekatkan kamera ke dokumen'
      : !isLocked
        ? 'Tahan kamera tetap stabil…'
        : autoCapture
          ? 'Jangan bergerak — memotret otomatis'
          : 'Dokumen terdeteksi — tekan Tangkap'

  const hasCoverBox =
    isFullscreen &&
    viewportSize.w > 0 &&
    viewportSize.h > 0 &&
    videoSize.w > 0 &&
    videoSize.h > 0
  const coverScale = hasCoverBox
    ? Math.max(viewportSize.w / videoSize.w, viewportSize.h / videoSize.h)
    : 1
  // Kotak video sebesar "cover" yang diposisikan absolut tepat di tengah:
  // video memenuhi layar tanpa bar hitam kiri-kanan, dan overlay quad tetap
  // sejajar karena kotak ini memakai rasio video yang sebenarnya (bagian
  // yang terpotong layar memang di luar viewport). Cara flex-center lama
  // di Safari bisa menyisakan bar hitam saat kotak lebih lebar dari layar.
  const coverStyle: React.CSSProperties = hasCoverBox
    ? {
        position: 'absolute',
        left: '50%',
        top: '50%',
        width: `${Math.ceil(videoSize.w * coverScale)}px`,
        height: `${Math.ceil(videoSize.h * coverScale)}px`,
        transform: 'translate(-50%, -50%)',
      }
    : isFullscreen
      ? { position: 'absolute', inset: 0 }
      : { aspectRatio: `${videoSize.w} / ${videoSize.h}` }

  return (
    <div className={isFullscreen ? 'relative flex-1 min-h-0 overflow-hidden bg-black' : 'space-y-2.5'}>
      {/* Toolbar Kamera HD (mengambang transparan saat fullscreen agar kamera 100% penuh) */}
      <div
        className={
          isFullscreen
            ? 'absolute top-2.5 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/55 backdrop-blur-md border border-white/10 px-3 py-1.5 text-[11px] text-white'
            : 'flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0F172A] px-3 py-1.5 text-[11px] text-white'
        }
      >
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium ${
              isLocked
                ? 'bg-sky-500/25 text-sky-200'
                : detectedQuad
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'bg-white/10 text-white/80'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isLocked ? 'bg-sky-300 animate-ping' : detectedQuad ? 'bg-sky-400' : 'bg-amber-400'
              }`}
            />
            {isLocked
              ? 'Dokumen Terdeteksi'
              : detectedQuad
                ? `Menstabilkan ${Math.round(lockProgress * 100)}%`
                : aiState === 'loading'
                  ? 'Menyiapkan AI...'
                  : 'Mencari Dokumen'}
          </span>
          <span className="hidden sm:inline font-mono text-[10px] text-white/50">
            {videoSize.w}×{videoSize.h}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleZoom}
            title="Perbesar / Perkecil (1× / 1.5× / 2×)"
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] cursor-pointer ${
              zoomLevel > 1.02 ? 'bg-sky-500 text-slate-950 font-semibold' : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            <ZoomIn className="h-3 w-3" />
            <span>{zoomLevel > 1.02 ? `${zoomLevel.toFixed(1)}×` : '1×'}</span>
          </button>

          <button
            type="button"
            onClick={handleRefreshCamera}
            disabled={isRefreshingCam}
            title="Refresh Kamera & Reset Sensor"
            className="flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] hover:bg-white/20 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3 w-3 ${isRefreshingCam ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => triggerCameraRefocus(streamRef.current)}
            title="Fokus Ulang Kamera"
            className="flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] hover:bg-white/20 cursor-pointer"
          >
            <Focus className="h-3 w-3" />
            <span className="hidden sm:inline">Fokus</span>
          </button>

          {capabilities.hasTorch && (
            <button
              type="button"
              onClick={handleToggleTorch}
              title="Nyalakan / Matikan Senter"
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] cursor-pointer ${
                torchOn ? 'bg-amber-500 text-slate-950 font-semibold' : 'bg-white/10 hover:bg-white/20'
              }`}
            >
              <Flashlight className="h-3 w-3" />
              <span>Senter</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setAutoCapture((v) => !v)}
            title="Tangkap otomatis saat dokumen terkunci"
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] cursor-pointer ${
              autoCapture ? 'bg-sky-500 text-slate-950 font-semibold' : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            <Zap className="h-3 w-3" />
            <span>Auto</span>
          </button>
        </div>
      </div>

      {/* Video Container (mendukung cubit 2 jari untuk zoom kamera langsung + deteksi tetap jalan) */}
      <div
        ref={viewportRef}
        onTouchStart={(e) => {
          if (e.touches.length === 2) {
            const dx = e.touches[0].clientX - e.touches[1].clientX
            const dy = e.touches[0].clientY - e.touches[1].clientY
            livePinchRef.current = {
              startDist: Math.hypot(dx, dy),
              startZoom: zoomLevel,
            }
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && livePinchRef.current.startDist > 12) {
            const dx = e.touches[0].clientX - e.touches[1].clientX
            const dy = e.touches[0].clientY - e.touches[1].clientY
            const dist = Math.hypot(dx, dy)
            const next = (livePinchRef.current.startZoom * dist) / livePinchRef.current.startDist
            void applyLiveZoom(next, false)
          }
        }}
        onTouchEnd={(e) => {
          if (e.touches.length < 2 && livePinchRef.current.startDist > 0) {
            livePinchRef.current.startDist = 0
            trackerRef.current.reset()
            triggerCameraRefocus(streamRef.current)
          }
        }}
        className={
          isFullscreen
            ? 'absolute inset-0 overflow-hidden bg-black'
            : 'relative overflow-hidden rounded-xl border border-[#1E3A5F] bg-black'
        }
      >
        <div
          className={isFullscreen ? 'overflow-hidden' : 'relative w-full max-h-[380px] overflow-hidden'}
          style={coverStyle}
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            style={
              digitalZoom > 1.01
                ? {
                    transform: `scale(${digitalZoom})`,
                    transformOrigin: 'center center',
                  }
                : undefined
            }
            className={`h-full w-full block ${isFullscreen && !hasCoverBox ? 'object-cover' : 'object-fill'}`}
          />

          <svg
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            {detectedQuad ? (
              <>
                <polygon
                  points={detectedQuad.map((p) => `${p.x * 1000},${p.y * 1000}`).join(' ')}
                  fill={isLocked ? 'rgba(14, 165, 233, 0.26)' : 'rgba(56, 189, 248, 0.14)'}
                  stroke={isLocked ? '#38BDF8' : '#0284C7'}
                  strokeWidth="5"
                  strokeLinejoin="round"
                />
                {detectedQuad.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.x * 1000}
                    cy={p.y * 1000}
                    r="7"
                    fill="#38BDF8"
                    stroke="#FFFFFF"
                    strokeWidth="2.5"
                  />
                ))}
              </>
            ) : (
              <rect
                x="70"
                y="70"
                width="860"
                height="860"
                rx="18"
                fill="none"
                stroke="rgba(56, 189, 248, 0.5)"
                strokeWidth="4"
                strokeDasharray="24 16"
              />
            )}
          </svg>
        </div>

        {!isFullscreen && (
          <div className="pointer-events-none absolute bottom-2 left-0 right-0 flex flex-col items-center gap-1.5 px-2">
            <span className="inline-block rounded-md bg-black/75 px-3 py-1 text-[11px] font-mono text-white">
              {liveHint}
            </span>
            {autoCapture && autoProgress > 0 && (
              <span className="block h-1 w-40 overflow-hidden rounded-full bg-white/25">
                <span
                  className="block h-full bg-sky-400 transition-[width] duration-75"
                  style={{ width: `${Math.round(autoProgress * 100)}%` }}
                />
              </span>
            )}
          </div>
        )}
      </div>

      {/* Tombol Shutter & Selesai (mengambang di bawah saat fullscreen) */}
      <div
        className={
          isFullscreen
            ? 'pointer-events-none absolute bottom-0 left-0 right-0 z-30 flex flex-col gap-2.5 bg-gradient-to-t from-black/85 via-black/50 to-transparent px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-8'
            : ''
        }
      >
        {isFullscreen && (
          <div className="pointer-events-none flex flex-col items-center gap-1.5">
            {captureError ? (
              <span className="inline-block rounded-full bg-red-600/90 px-3.5 py-1 text-[11px] font-medium text-white text-center">
                {captureError}
              </span>
            ) : (
              <span className="inline-block rounded-full bg-black/70 backdrop-blur-xs px-3.5 py-1 text-[11px] font-mono text-white text-center">
                {liveHint}
              </span>
            )}
            {autoCapture && autoProgress > 0 && !captureError && (
              <span className="block h-1 w-40 overflow-hidden rounded-full bg-white/25">
                <span
                  className="block h-full bg-sky-400 transition-[width] duration-75"
                  style={{ width: `${Math.round(autoProgress * 100)}%` }}
                />
              </span>
            )}
          </div>
        )}

        <div className="pointer-events-auto flex gap-2">
          <button
            type="button"
            disabled={isCapturing}
            onClick={captureFrame}
            className="flex-1 flex min-h-[54px] touch-manipulation select-none items-center justify-center gap-2 rounded-xl bg-[#3BA4E8] px-4 py-3 text-sm font-semibold text-white shadow-xs hover:bg-[#2A92D6] active:bg-[#1D7FB8] disabled:opacity-60 cursor-pointer"
          >
            {isCapturing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Mengambil Foto HD...</span>
              </>
            ) : (
              <>
                <Camera className="h-4 w-4" />
                <span>
                  {capturedCount > 0
                    ? `Tangkap Halaman ${capturedCount + 1}`
                    : 'Tangkap Dokumen'}
                </span>
              </>
            )}
          </button>

          {isFullscreen && capturedCount > 0 && onFinishCapture && (
            <button
              type="button"
              disabled={isOcrReading}
              onClick={onFinishCapture}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-[#0284C7] px-4 py-3 text-xs font-semibold text-white shadow-xs hover:bg-[#0369A1] disabled:opacity-60 cursor-pointer"
            >
              <Check className="h-4 w-4" />
              <span>Selesai ({capturedCount})</span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
