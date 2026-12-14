/**
 * Helper akses kamera (getUserMedia) dan pemindaian QR/Barcode (BarcodeDetector + fallback jsQR).
 */

const DESIRED_BARCODE_FORMATS = ['qr_code', 'code_128', 'code_39', 'ean_13'] as const

/**
 * Menerjemahkan error DOMException kamera menjadi pesan bahasa Indonesia yang jelas.
 */
export function formatCameraErrorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: string }).name || '')
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return 'Izin kamera ditolak oleh browser. Aktifkan izin kamera pada pengaturan situs lalu coba lagi.'
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'Kamera tidak ditemukan pada perangkat ini.'
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'Kamera sedang digunakan oleh aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.'
    }
    if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
      return 'Resolusi kamera perangkat tidak mendukung pengaturan yang diminta.'
    }
    if (name === 'SecurityError') {
      return 'Akses kamera diblokir karena koneksi tidak aman. Gunakan HTTPS atau localhost.'
    }
  }
  if (err instanceof Error && err.message) {
    return err.message
  }
  return 'Kamera tidak dapat diakses.'
}

/**
 * Membuka MediaStream kamera dengan daftar constraint bertahap dan fallback aman `{ video: true }`.
 */
export async function openCameraStream(
  constraintsList?: MediaStreamConstraints[]
): Promise<MediaStream> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    throw new Error(
      'Browser tidak mendukung akses kamera pada koneksi ini (pastikan halaman dibuka lewat HTTPS atau localhost).'
    )
  }

  const candidates: MediaStreamConstraints[] = [
    ...(constraintsList && constraintsList.length > 0
      ? constraintsList
      : [{ audio: false, video: { facingMode: { ideal: 'environment' } } }]),
    { audio: false, video: true },
  ]

  let lastError: unknown = null
  for (const constraints of candidates) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints)
    } catch (err) {
      lastError = err
      // Jika izin ditolak atau error keamanan, hentikan percobaan fallback
      if (err && typeof err === 'object' && 'name' in err) {
        const name = String((err as { name?: string }).name || '')
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
          throw new Error(formatCameraErrorMessage(err))
        }
      }
    }
  }

  throw new Error(formatCameraErrorMessage(lastError))
}

interface StartQrDetectionOptions {
  videoRef: React.RefObject<HTMLVideoElement | null>
  streamRef: React.RefObject<MediaStream | null>
  isPaused?: () => boolean
  onDetected: (value: string) => void
}

/**
 * Memulai loop deteksi QR/Barcode menggunakan BarcodeDetector native dengan fallback otomatis ke jsQR.
 * Mengembalikan fungsi cleanup untuk menghentikan loop.
 */
export function startQrDetectionLoop({
  videoRef,
  streamRef,
  isPaused,
  onDetected,
}: StartQrDetectionOptions): () => void {
  let cancelled = false
  let rafId: number | null = null

  const stop = () => {
    cancelled = true
    if (rafId !== null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
  }

  const runJsQrLoop = async () => {
    const jsQR = (await import('jsqr')).default
    if (cancelled) return
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return

    let lastDecode = 0
    const decodeLoop = () => {
      if (cancelled || !streamRef.current) return
      const video = videoRef.current
      // Throttle ±8fps dan perkecil frame: jsQR resolusi penuh tiap rAF
      // menyaturasi main thread iPhone (sentuhan & video ikut tersendat).
      const now = performance.now()
      if (
        video &&
        !isPaused?.() &&
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        now - lastDecode >= 120
      ) {
        lastDecode = now
        const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight))
        canvas.width = Math.round(video.videoWidth * scale)
        canvas.height = Math.round(video.videoHeight * scale)
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const result = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })
        if (result?.data) {
          stop()
          onDetected(result.data)
          return
        }
      }
      rafId = requestAnimationFrame(decodeLoop)
    }

    rafId = requestAnimationFrame(decodeLoop)
  }

  const start = async () => {
    if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const DetectorCtor = (window as any).BarcodeDetector
        let formats: string[] = [...DESIRED_BARCODE_FORMATS]
        if (typeof DetectorCtor.getSupportedFormats === 'function') {
          const supported: string[] = await DetectorCtor.getSupportedFormats()
          const filtered = formats.filter((f) => supported.includes(f))
          if (filtered.length > 0) formats = filtered
        }
        const barcodeDetector = new DetectorCtor({ formats })
        if (cancelled) return

        let lastDetect = 0
        const detectLoop = async () => {
          if (cancelled || !streamRef.current) return
          const video = videoRef.current
          const now = performance.now()
          if (
            video &&
            !isPaused?.() &&
            video.readyState >= 2 &&
            video.videoWidth > 0 &&
            now - lastDetect >= 120
          ) {
            lastDetect = now
            try {
              const barcodes = await barcodeDetector.detect(video)
              if (cancelled) return
              if (barcodes.length > 0 && barcodes[0]?.rawValue) {
                stop()
                onDetected(barcodes[0].rawValue)
                return
              }
            } catch {
              // Abaikan kegagalan deteksi satu frame
            }
          }
          if (!cancelled && streamRef.current) {
            rafId = requestAnimationFrame(detectLoop)
          }
        }

        rafId = requestAnimationFrame(detectLoop)
        return
      } catch {
        // Fallback ke jsQR jika BarcodeDetector gagal diinisialisasi
      }
    }

    await runJsQrLoop()
  }

  void start()
  return stop
}

