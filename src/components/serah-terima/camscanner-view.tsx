'use client'

import React, { useEffect, useRef, useState, useCallback } from 'react'
import {
  Camera,
  Check,
  Crop,
  Flashlight,
  Focus,
  Loader2,
  RotateCcw,
  Sparkles,
  Zap,
} from 'lucide-react'
import {
  CameraCapabilitiesInfo,
  NormalizedQuad,
  QuadTracker,
  ScanEnhanceMode,
  detectDocumentQuad,
  setCameraTorch,
  triggerCameraRefocus,
  warpAndEnhanceDocument,
} from '@/lib/camscanner'

interface CamScannerViewProps {
  videoRef: React.RefObject<HTMLVideoElement | null>
  streamRef: React.RefObject<MediaStream | null>
  capabilities: CameraCapabilitiesInfo
  isOcrReading: boolean
  capturedCount: number
  onConfirmScan: (result: {
    dataUrl: string
    ocrCanvas: HTMLCanvasElement
  }) => Promise<void> | void
}

const DEFAULT_QUAD: NormalizedQuad = [
  { x: 0.1, y: 0.1 },
  { x: 0.9, y: 0.1 },
  { x: 0.9, y: 0.9 },
  { x: 0.1, y: 0.9 },
]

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
  onConfirmScan,
}: CamScannerViewProps) {
  const [videoSize, setVideoSize] = useState<{ w: number; h: number }>({ w: 16, h: 9 })
  const [detectedQuad, setDetectedQuad] = useState<NormalizedQuad | null>(null)
  const [isLocked, setIsLocked] = useState(false)
  const [autoCapture, setAutoCapture] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [enhanceMode, setEnhanceMode] = useState<ScanEnhanceMode>('magic')

  // Post-capture review / crop state
  const [rawCaptureCanvas, setRawCaptureCanvas] = useState<HTMLCanvasElement | null>(null)
  const [rawCaptureUrl, setRawCaptureUrl] = useState<string | null>(null)
  const [editQuad, setEditQuad] = useState<NormalizedQuad>(DEFAULT_QUAD)
  const [isAdjustingCorners, setIsAdjustingCorners] = useState(false)
  const [previewResult, setPreviewResult] = useState<{
    canvas: HTMLCanvasElement
    dataUrl: string
  } | null>(null)
  const [isProcessingWarp, setIsProcessingWarp] = useState(false)

  const trackerRef = useRef(new QuadTracker())
  const stableAutoRef = useRef(0)
  const draggingCornerRef = useRef<number | null>(null)
  const cropContainerRef = useRef<HTMLDivElement | null>(null)

  // Track video dimensions once metadata loads
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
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
  }, [videoRef])

  const captureFrame = useCallback(() => {
    const video = videoRef.current
    if (!video || video.readyState < 2 || video.videoWidth === 0) return

    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)

    const initialQuad = detectedQuad
      ? ([
          { ...detectedQuad[0] },
          { ...detectedQuad[1] },
          { ...detectedQuad[2] },
          { ...detectedQuad[3] },
        ] as NormalizedQuad)
      : DEFAULT_QUAD

    setRawCaptureCanvas(canvas)
    setRawCaptureUrl(canvas.toDataURL('image/jpeg', 0.9))
    setEditQuad(initialQuad)

    if (detectedQuad && isLocked) {
      // Dokumen sudah terkunci rapi -> langsung proses warp & filter Magic Color
      setIsAdjustingCorners(false)
      setIsProcessingWarp(true)
      requestAnimationFrame(() => {
        const warped = warpAndEnhanceDocument(canvas, initialQuad, enhanceMode)
        setPreviewResult(warped)
        setIsProcessingWarp(false)
      })
    } else {
      // Belum terkunci -> beri kesempatan user geser 4 sudut dengan cepat
      setPreviewResult(null)
      setIsAdjustingCorners(true)
    }
  }, [videoRef, detectedQuad, isLocked, enhanceMode])

  // Real-time document detection loop (~12fps) when live camera is visible
  useEffect(() => {
    if (rawCaptureCanvas) return

    let active = true
    let timerId: number | null = null
    const tracker = trackerRef.current
    tracker.reset()
    stableAutoRef.current = 0

    const tick = () => {
      if (!active) return
      const video = videoRef.current
      if (video && video.readyState >= 2 && video.videoWidth > 0) {
        const res = detectDocumentQuad(video)
        const tracked = tracker.update(res)
        setDetectedQuad(tracked.quad)
        setIsLocked(tracked.isLocked)

        if (autoCapture && tracked.isLocked && tracked.quad) {
          stableAutoRef.current += 1
          if (stableAutoRef.current >= 8) {
            stableAutoRef.current = 0
            captureFrame()
            return
          }
        } else {
          stableAutoRef.current = 0
        }
      }
      timerId = window.setTimeout(tick, 85)
    }

    timerId = window.setTimeout(tick, 120)
    return () => {
      active = false
      if (timerId !== null) window.clearTimeout(timerId)
    }
  }, [rawCaptureCanvas, videoRef, autoCapture, captureFrame])

  // Re-run warp when filter mode changes in preview
  const handleChangeEnhanceMode = (mode: ScanEnhanceMode) => {
    setEnhanceMode(mode)
    if (rawCaptureCanvas && !isAdjustingCorners) {
      setIsProcessingWarp(true)
      requestAnimationFrame(() => {
        const warped = warpAndEnhanceDocument(rawCaptureCanvas, editQuad, mode)
        setPreviewResult(warped)
        setIsProcessingWarp(false)
      })
    }
  }

  const handleApplyCrop = () => {
    if (!rawCaptureCanvas) return
    setIsAdjustingCorners(false)
    setIsProcessingWarp(true)
    requestAnimationFrame(() => {
      const warped = warpAndEnhanceDocument(rawCaptureCanvas, editQuad, enhanceMode)
      setPreviewResult(warped)
      setIsProcessingWarp(false)
    })
  }

  const handleUseFullFrame = () => {
    setEditQuad(FULL_QUAD)
    if (!rawCaptureCanvas) return
    setIsAdjustingCorners(false)
    setIsProcessingWarp(true)
    requestAnimationFrame(() => {
      const warped = warpAndEnhanceDocument(rawCaptureCanvas, FULL_QUAD, enhanceMode)
      setPreviewResult(warped)
      setIsProcessingWarp(false)
    })
  }

  const handleRetake = () => {
    setRawCaptureCanvas(null)
    setRawCaptureUrl(null)
    setPreviewResult(null)
    setIsAdjustingCorners(false)
    trackerRef.current.reset()
  }

  const handleConfirm = async () => {
    if (!previewResult) return
    // Buat versi B&W kontras tinggi khusus untuk OCR jika user memilih mode 'original'
    let ocrCanvas = previewResult.canvas
    if (enhanceMode === 'original' && rawCaptureCanvas) {
      ocrCanvas = warpAndEnhanceDocument(rawCaptureCanvas, editQuad, 'bw').canvas
    }
    await onConfirmScan({
      dataUrl: previewResult.dataUrl,
      ocrCanvas,
    })
    handleRetake()
  }

  // Dragging 4 corners with Pointer Events (mouse + touch)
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
    const next = !torchOn
    const ok = await setCameraTorch(streamRef.current, next)
    if (ok) setTorchOn(next)
  }

  // ============================================================================
  // RENDER: POST-CAPTURE REVIEW / 4-CORNER ADJUSTER
  // ============================================================================
  if (rawCaptureCanvas && rawCaptureUrl) {
    return (
      <div className="space-y-3">
        <div className="rounded-xl border border-[#1E3A5F] bg-[#0F172A] p-3">
          <div className="mb-2 flex items-center justify-between text-[11px] text-white/90">
            <span className="font-semibold flex items-center gap-1.5">
              {isAdjustingCorners ? (
                <>
                  <Crop className="h-3.5 w-3.5 text-[#38BDF8]" />
                  Geser 4 Sudut Dokumen (Abaikan Benda Asing)
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5 text-[#10B981]" />
                  Pratinjau Hasil Scan ({enhanceMode === 'magic' ? 'Magic Color' : enhanceMode === 'bw' ? 'Hitam Putih' : 'Asli'})
                </>
              )}
            </span>
            {!isAdjustingCorners && (
              <button
                type="button"
                onClick={() => setIsAdjustingCorners(true)}
                className="flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] font-medium text-white hover:bg-white/20 cursor-pointer"
              >
                <Crop className="h-3 w-3" />
                Sesuaikan Sudut
              </button>
            )}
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
              style={{ aspectRatio: `${rawCaptureCanvas.width} / ${rawCaptureCanvas.height}`, maxHeight: '340px' }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={rawCaptureUrl} alt="Tangkap Dokumen" className="h-full w-full block object-contain" />

              {/* Polygon overlay */}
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

              {/* 4 Draggable Corner Handles */}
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
                  className="absolute -translate-x-1/2 -translate-y-1/2 h-7 w-7 rounded-full border-2 border-white bg-[#0284C7] shadow-md flex items-center justify-center cursor-grab active:cursor-grabbing"
                >
                  <span className="h-2 w-2 rounded-full bg-white" />
                </button>
              ))}
            </div>
          ) : (
            <div className="flex min-h-[220px] max-h-[340px] items-center justify-center overflow-hidden rounded-lg bg-black/60 p-2">
              {isProcessingWarp || !previewResult ? (
                <div className="flex flex-col items-center gap-2 py-10 text-xs text-white/80">
                  <Loader2 className="h-6 w-6 animate-spin text-[#38BDF8]" />
                  <span>Meluruskan perspektif &amp; menjernihkan dokumen...</span>
                </div>
              ) : (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={previewResult.dataUrl}
                  alt="Hasil Scan"
                  className="max-h-[320px] w-auto rounded border border-white/20 object-contain shadow-lg"
                />
              )}
            </div>
          )}
        </div>

        {/* Pilihan Filter CamScanner */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#CBD7E3] bg-[#F8FAFC] px-3 py-2 text-xs">
          <span className="font-semibold text-[#1E3A5F]">Filter Kejernihan:</span>
          <div className="flex gap-1.5">
            {(
              [
                { id: 'magic', label: 'Magic Color' },
                { id: 'bw', label: 'Hitam Putih' },
                { id: 'original', label: 'Asli' },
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

        {/* Tombol Aksi Preview */}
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
                Penuh (Tanpa Crop)
              </button>
              <button
                type="button"
                onClick={handleApplyCrop}
                className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-[#0284C7] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0369A1] cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Luruskan &amp; Jernihkan
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={isOcrReading || isProcessingWarp || !previewResult}
              onClick={handleConfirm}
              className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-[#10B981] px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-[#059669] disabled:opacity-60 cursor-pointer"
            >
              {isOcrReading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Membaca Teks Dokumen (OCR)...</span>
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  <span>
                    {capturedCount > 0
                      ? `Simpan Halaman ${capturedCount + 1} & Baca OCR`
                      : 'Gunakan Hasil Scan & Baca OCR'}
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
  // RENDER: LIVE CAMSCANNER CAMERA WITH REAL-TIME EDGE OVERLAY
  // ============================================================================
  return (
    <div className="space-y-2.5">
      {/* Toolbar Kamera HD */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0F172A] px-3 py-1.5 text-[11px] text-white">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${
              isLocked
                ? 'bg-emerald-500/20 text-emerald-300'
                : detectedQuad
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'bg-white/10 text-white/75'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isLocked ? 'bg-emerald-400 animate-ping' : detectedQuad ? 'bg-sky-400' : 'bg-amber-400'
              }`}
            />
            {isLocked
              ? 'Dokumen Terdeteksi'
              : detectedQuad
                ? 'Menstabilkan tepi...'
                : 'Arahkan ke dokumen'}
          </span>
          <span className="hidden sm:inline font-mono text-[10px] text-white/50">
            {videoSize.w}×{videoSize.h}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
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
            title="Tangkap otomatis saat dokumen stabil"
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] cursor-pointer ${
              autoCapture ? 'bg-emerald-500 text-slate-950 font-semibold' : 'bg-white/10 hover:bg-white/20'
            }`}
          >
            <Zap className="h-3 w-3" />
            <span>Auto</span>
          </button>
        </div>
      </div>

      {/* Video Container dengan Aspect Ratio Sesuai Stream Asli agar Overlay Akurat 100% */}
      <div className="relative flex justify-center overflow-hidden rounded-xl border border-[#1E3A5F] bg-black">
        <div
          className="relative w-full max-h-[360px]"
          style={{ aspectRatio: `${videoSize.w} / ${videoSize.h}` }}
        >
          <video
            ref={videoRef}
            playsInline
            muted
            className="h-full w-full block object-contain"
          />

          {/* Real-time CamScanner Document Quad Overlay */}
          <svg
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            {detectedQuad ? (
              <>
                <polygon
                  points={detectedQuad.map((p) => `${p.x * 1000},${p.y * 1000}`).join(' ')}
                  fill={isLocked ? 'rgba(16, 185, 129, 0.14)' : 'rgba(56, 189, 248, 0.10)'}
                  stroke={isLocked ? '#10B981' : '#38BDF8'}
                  strokeWidth="6"
                  strokeLinejoin="round"
                />
                {detectedQuad.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.x * 1000}
                    cy={p.y * 1000}
                    r="13"
                    fill={isLocked ? '#10B981' : '#38BDF8'}
                    stroke="#FFFFFF"
                    strokeWidth="4"
                  />
                ))}
              </>
            ) : (
              <rect
                x="80"
                y="80"
                width="840"
                height="840"
                rx="18"
                fill="none"
                stroke="rgba(56, 189, 248, 0.55)"
                strokeWidth="4"
                strokeDasharray="24 16"
              />
            )}
          </svg>
        </div>

        <div className="pointer-events-none absolute bottom-2 left-0 right-0 text-center px-2">
          <span className="inline-block rounded-md bg-black/75 px-3 py-1 text-[11px] font-mono text-white">
            {isLocked
              ? 'Tepi kertas terkunci — Klik Tangkap atau aktifkan Auto'
              : 'Mode CamScanner: Otomatis pisahkan kertas dari benda di sekitar'}
          </span>
        </div>
      </div>

      {/* Tombol Shutter */}
      <button
        type="button"
        disabled={isOcrReading}
        onClick={captureFrame}
        className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#3BA4E8] px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-[#2A92D6] disabled:opacity-60 cursor-pointer"
      >
        <Camera className="h-4 w-4" />
        <span>
          {capturedCount > 0
            ? `Tangkap Halaman ${capturedCount + 1} (Auto-Crop & Jernihkan)`
            : 'Tangkap Dokumen (Auto-Crop & Jernihkan · OCR)'}
        </span>
      </button>
    </div>
  )
}
