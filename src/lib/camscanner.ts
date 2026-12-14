/**
 * CamScanner-style client-side document detection, perspective warp (homography),
 * and image enhancement (Dokumen Asli / Pertajam) using pure TypeScript + Canvas.
 *
 * Sensor mengikuti alur CamScanner: Gaussian blur → Canny edge → kontur → segi empat luas maksimum
 * → sudut diperhalus dengan line-fitting tiap sisi, ditambah segmentasi kertas (Otsu) sebagai cadangan.
 * Hasil tangkapan mendukung ImageCapture (sensor penuh kamera) + Unsharp Mask + Normalisasi Cahaya.
 */

export interface Point2D {
  x: number
  y: number
}

/** 4 sudut dokumen berurutan: Top-Left, Top-Right, Bottom-Right, Bottom-Left (koordinat ternormalisasi 0..1) */
export type NormalizedQuad = [Point2D, Point2D, Point2D, Point2D]

/**
 * Mode hasil yang dipilih pengguna (2 mode):
 * - 'original': warna asli dokumen, diluruskan + dipoles jernih HD
 * - 'sharpen' : Magic Print Ultra-HD (kertas putih bersih siap print + teks hitam/warna super tajam & halus anti-burik)
 */
export type ScanEnhanceMode = 'original' | 'sharpen'
/** Mode internal; 'ocr' = hitam-putih kontras tinggi khusus untuk pembacaan teks (tidak tampil di UI) */
type WarpMode = ScanEnhanceMode | 'ocr'

export interface QuadDetectionResult {
  quad: NormalizedQuad | null
  confidence: number // 0..1
  areaRatio: number
}

// ============================================================================
// 1. CAMERA CLARITY & HARDWARE CONTROLS (Full HD + Continuous Autofocus + Torch)
// ============================================================================

export function getOptimalCameraConstraints(): MediaStreamConstraints {
  return {
    audio: false,
    video: {
      facingMode: { ideal: 'environment' },
      // Minta stream 4K (8.3 MP) bila kamera HP mendukung (iPhone XR–18 Pro Max & Android modern);
      // karena memakai `ideal`, browser otomatis menyesuaikan ke resolusi tertinggi perangkat tanpa gagal.
      width: { min: 1280, ideal: 3840, max: 4096 },
      height: { min: 720, ideal: 2160, max: 3024 },
      frameRate: { ideal: 30, max: 60 },
    },
  }
}

export function getFallbackCameraConstraints(): MediaStreamConstraints {
  return {
    audio: false,
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
  }
}

export interface CameraCapabilitiesInfo {
  hasTorch: boolean
  hasFocusMode: boolean
  maxZoom: number | null
  minZoom: number | null
}

/**
 * Menerapkan pengaturan fokus kontinu, eksposur, dan white balance otomatis jika didukung hardware.
 */
export async function applyCameraEnhancements(
  stream: MediaStream
): Promise<CameraCapabilitiesInfo> {
  const track = stream.getVideoTracks()[0]
  if (!track || typeof track.getCapabilities !== 'function') {
    return { hasTorch: false, hasFocusMode: false, maxZoom: null, minZoom: null }
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const caps = track.getCapabilities() as any
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const advanced: Record<string, any>[] = []

    const hasFocusMode = Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')
    if (hasFocusMode) {
      advanced.push({ focusMode: 'continuous' })
    }
    if (Array.isArray(caps.exposureMode) && caps.exposureMode.includes('continuous')) {
      advanced.push({ exposureMode: 'continuous' })
    }
    if (Array.isArray(caps.whiteBalanceMode) && caps.whiteBalanceMode.includes('continuous')) {
      advanced.push({ whiteBalanceMode: 'continuous' })
    }

    if (advanced.length > 0) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await track.applyConstraints({ advanced } as any)
    }

    return {
      hasTorch: Boolean(caps.torch),
      hasFocusMode,
      maxZoom: typeof caps.zoom?.max === 'number' ? caps.zoom.max : null,
      minZoom: typeof caps.zoom?.min === 'number' ? caps.zoom.min : null,
    }
  } catch {
    return { hasTorch: false, hasFocusMode: false, maxZoom: null, minZoom: null }
  }
}

export async function setCameraTorch(stream: MediaStream | null, enabled: boolean): Promise<boolean> {
  if (!stream) return false
  const track = stream.getVideoTracks()[0]
  if (!track) return false
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await track.applyConstraints({ advanced: [{ torch: enabled }] } as any)
    return true
  } catch {
    try {
      // Fallback untuk sebagian browser Android yang menerima constraint torch langsung
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await track.applyConstraints({ torch: enabled } as any)
      return true
    } catch {
      return false
    }
  }
}

export async function setCameraZoom(stream: MediaStream | null, zoom: number): Promise<boolean> {
  if (!stream) return false
  const track = stream.getVideoTracks()[0]
  if (!track) return false
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await track.applyConstraints({ advanced: [{ zoom }] } as any)
    return true
  } catch {
    try {
      // Fallback untuk browser yang menerima constraint zoom tingkat atas
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await track.applyConstraints({ zoom } as any)
      return true
    } catch {
      return false
    }
  }
}

/**
 * Memicu fokus ulang kamera (berguna saat kamera sempat blur).
 */
export async function triggerCameraRefocus(stream: MediaStream | null): Promise<void> {
  if (!stream) return
  const track = stream.getVideoTracks()[0]
  if (!track || typeof track.getCapabilities !== 'function') return
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const caps = track.getCapabilities() as any
    if (Array.isArray(caps.focusMode)) {
      if (caps.focusMode.includes('single-shot')) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await track.applyConstraints({ advanced: [{ focusMode: 'single-shot' }] } as any)
      }
      if (caps.focusMode.includes('continuous')) {
        setTimeout(() => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] } as any).catch(() => {})
        }, 350)
      }
    }
  } catch {
    // Ignore if device doesn't support manual refocus
  }
}

/**
 * Mengambil foto resolusi penuh menggunakan ImageCapture API (sensor kamera asli) jika didukung,
 * atau fallback ke frame <video> resolusi penuh.
 */
export async function captureHighResCanvas(
  video: HTMLVideoElement,
  stream: MediaStream | null,
  cropZoom = 1
): Promise<HTMLCanvasElement | null> {
  if (!video || video.readyState < 2 || video.videoWidth === 0) return null

  // Pertahankan detail 4K/Ultra-HD (±3200 px) agar dokumen yang difoto dari jauh tetap super tajam
  const MAX_CAPTURE_DIM = 3200
  const z = cropZoom > 1.01 ? cropZoom : 1

  // Coba ImageCapture.takePhoto() dengan batas waktu singkat agar tidak pernah hang di browser HP
  const track = stream?.getVideoTracks()[0]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ImageCaptureCtor = typeof window !== 'undefined' ? (window as any).ImageCapture : undefined
  if (track && ImageCaptureCtor) {
    try {
      const imageCapture = new ImageCaptureCtor(track)
      const blob = await Promise.race<Blob>([
        imageCapture.takePhoto(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('takePhoto timeout')), 1200)
        ),
      ])
      const bitmap = await createImageBitmap(blob)
      // Foto sensor penuh sering 4:3 sedangkan video 16:9 (video = potongan tengah sensor).
      // Potong tengah foto ke rasio video agar bidang pandang & koordinat 4 sudut tetap cocok,
      // tanpa kehilangan resolusi sensor penuh.
      const photoRatio = bitmap.width / bitmap.height
      const videoRatio = video.videoWidth / video.videoHeight
      let sx = 0
      let sy = 0
      let sWidth = bitmap.width
      let sHeight = bitmap.height
      if (Math.abs(photoRatio - videoRatio) / videoRatio > 0.02) {
        if (photoRatio > videoRatio) {
          sWidth = Math.round(bitmap.height * videoRatio)
          sx = Math.round((bitmap.width - sWidth) / 2)
        } else {
          sHeight = Math.round(bitmap.width / videoRatio)
          sy = Math.round((bitmap.height - sHeight) / 2)
        }
      }
      if (z > 1) {
        const zw = Math.round(sWidth / z)
        const zh = Math.round(sHeight / z)
        sx += Math.round((sWidth - zw) / 2)
        sy += Math.round((sHeight - zh) / 2)
        sWidth = zw
        sHeight = zh
      }
      let w = sWidth
      let h = sHeight
      if (w > MAX_CAPTURE_DIM || h > MAX_CAPTURE_DIM) {
        const s = MAX_CAPTURE_DIM / Math.max(w, h)
        w = Math.round(w * s)
        h = Math.round(h * s)
      }
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      try {
        if (ctx) {
          ctx.imageSmoothingQuality = 'high'
          ctx.drawImage(bitmap, sx, sy, sWidth, sHeight, 0, 0, w, h)
          return canvas
        }
      } finally {
        bitmap.close()
      }
    } catch {
      // Fallback ke video frame jika browser/perangkat menolak takePhoto()
      // (di iPhone Safari/Chrome iOS ImageCapture memang tidak tersedia,
      //  jadi jalur video frame di bawah adalah jalur utama di iOS)
    }
  }

  // Fallback frame video — WAJIB dibatasi MAX_CAPTURE_DIM juga.
  // Tanpa batas ini canvas bisa 3840×2160 (±33 MB) lalu warp membaca
  // getImageData penuh lagi → tab iOS kehabisan memori dan hasil scan
  // tidak pernah tampil (klik terasa tidak merespons).
  const cropW = Math.max(2, Math.round(video.videoWidth / z))
  const cropH = Math.max(2, Math.round(video.videoHeight / z))
  const cropX = Math.round((video.videoWidth - cropW) / 2)
  const cropY = Math.round((video.videoHeight - cropH) / 2)
  const scale = Math.min(1, MAX_CAPTURE_DIM / Math.max(cropW, cropH))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(2, Math.round(cropW * scale))
  canvas.height = Math.max(2, Math.round(cropH * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  try {
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(video, cropX, cropY, cropW, cropH, 0, 0, canvas.width, canvas.height)
  } catch {
    return null
  }
  return canvas
}

/**
 * Putar canvas 90 derajat searah jarum jam
 */
export function rotateCanvas90(source: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas')
  out.width = source.height
  out.height = source.width
  const ctx = out.getContext('2d')
  if (ctx) {
    ctx.translate(out.width / 2, out.height / 2)
    ctx.rotate(Math.PI / 2)
    ctx.drawImage(source, -source.width / 2, -source.height / 2)
  }
  return out
}

// ============================================================================
// 2. DOCUMENT QUAD DETECTOR (gaya CamScanner)
//    Gaussian blur → Canny edge → kontur → quad luas maksimum → line-fit sudut
//    + kandidat kedua dari segmentasi kertas (Otsu) untuk kertas di meja polos.
// ============================================================================

const DETECT_WIDTH = 288

let detectCanvas: HTMLCanvasElement | null = null
let detectCtx: CanvasRenderingContext2D | null = null

function getDetectContext(w: number, h: number): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null
  if (!detectCanvas) {
    detectCanvas = document.createElement('canvas')
    detectCtx = detectCanvas.getContext('2d', { willReadFrequently: true })
  }
  if (detectCanvas.width !== w || detectCanvas.height !== h) {
    detectCanvas.width = w
    detectCanvas.height = h
  }
  return detectCtx
}

/**
 * Urutkan 4 titik menjadi [TopLeft, TopRight, BottomRight, BottomLeft]
 * berdasarkan sudut terhadap titik pusat (tahan untuk kertas yang miring ~45°).
 */
export function orderQuadPoints(pts: Point2D[]): NormalizedQuad {
  const cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) / 4
  const cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) / 4
  const sorted = [...pts].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx)
  )
  // sorted searah jarum jam (sumbu y ke bawah); mulai dari titik dengan x+y terkecil (kiri-atas)
  let start = 0
  for (let i = 1; i < 4; i++) {
    if (sorted[i].x + sorted[i].y < sorted[start].x + sorted[start].y) start = i
  }
  return [sorted[start], sorted[(start + 1) % 4], sorted[(start + 2) % 4], sorted[(start + 3) % 4]]
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function polygonArea(pts: Point2D[]): number {
  let area = 0
  const n = pts.length
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    area += pts[i].x * pts[j].y - pts[j].x * pts[i].y
  }
  return Math.abs(area) * 0.5
}

function angleDeg(p1: Point2D, vertex: Point2D, p2: Point2D): number {
  const v1x = p1.x - vertex.x
  const v1y = p1.y - vertex.y
  const v2x = p2.x - vertex.x
  const v2y = p2.y - vertex.y
  const mag = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y)
  if (mag < 1e-6) return 0
  const cosA = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / mag))
  return (Math.acos(cosA) * 180) / Math.PI
}

function isConvexQuad(q: Point2D[]): boolean {
  if (q.length !== 4) return false
  let sign = 0
  for (let i = 0; i < 4; i++) {
    const p0 = q[i]
    const p1 = q[(i + 1) % 4]
    const p2 = q[(i + 2) % 4]
    const cross = (p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x)
    if (Math.abs(cross) < 1e-6) return false
    const s = cross > 0 ? 1 : -1
    if (sign === 0) sign = s
    else if (s !== sign) return false
  }
  return true
}

function convexHull(points: Point2D[]): Point2D[] {
  if (points.length <= 3) return points
  const pts = [...points].sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y))
  const cross = (o: Point2D, a: Point2D, b: Point2D) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)

  const lower: Point2D[] = []
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop()
    }
    lower.push(p)
  }
  const upper: Point2D[] = []
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop()
    }
    upper.push(p)
  }
  lower.pop()
  upper.pop()
  return lower.concat(upper)
}

function triArea(a: Point2D, b: Point2D, c: Point2D): number {
  return Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) * 0.5
}

/** Kurangi titik hull dengan membuang titik yang paling sedikit menyumbang luas. */
function decimateHull(hull: Point2D[], target: number): Point2D[] {
  const pts = [...hull]
  while (pts.length > target) {
    let minA = Infinity
    let minIdx = -1
    for (let i = 0; i < pts.length; i++) {
      const a = triArea(pts[(i - 1 + pts.length) % pts.length], pts[i], pts[(i + 1) % pts.length])
      if (a < minA) {
        minA = a
        minIdx = i
      }
    }
    if (minIdx < 0) break
    pts.splice(minIdx, 1)
  }
  return pts
}

/**
 * Segi empat dengan luas maksimum yang titiknya diambil dari hull konveks (O(n²) dengan rotating pointer).
 * Ini cara CamScanner "mengunci" 4 sudut kertas walau kontur tepinya bergerigi.
 */
function maxAreaQuadFromHull(hullIn: Point2D[]): Point2D[] | null {
  if (hullIn.length < 4) return null
  const hull = hullIn.length > 40 ? decimateHull(hullIn, 40) : hullIn
  const n = hull.length
  if (n === 4) return hull
  const P = (i: number) => hull[i % n]

  let best = 0
  let bestIdx: [number, number, number, number] | null = null
  for (let i = 0; i < n; i++) {
    let k = i + 1
    let l = i + 3
    for (let j = i + 2; j <= i + n - 2; j++) {
      while (k + 1 < j && triArea(P(i), P(k + 1), P(j)) >= triArea(P(i), P(k), P(j))) k++
      if (l <= j) l = j + 1
      while (l + 1 < i + n && triArea(P(j), P(l + 1), P(i)) >= triArea(P(j), P(l), P(i))) l++
      if (l >= i + n) continue
      const area = triArea(P(i), P(k), P(j)) + triArea(P(j), P(l), P(i))
      if (area > best) {
        best = area
        bestIdx = [i, k, j, l]
      }
    }
  }
  return bestIdx ? bestIdx.map((idx) => P(idx)) : null
}

function gaussianBlur5(src: Float32Array, w: number, h: number): Float32Array {
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const row = y * w
    for (let x = 0; x < w; x++) {
      const x0 = x < 2 ? 0 : x - 2
      const x1 = x < 1 ? 0 : x - 1
      const x3 = x > w - 2 ? w - 1 : x + 1
      const x4 = x > w - 3 ? w - 1 : x + 2
      tmp[row + x] =
        (src[row + x0] + 4 * src[row + x1] + 6 * src[row + x] + 4 * src[row + x3] + src[row + x4]) / 16
    }
  }
  for (let y = 0; y < h; y++) {
    const y0 = (y < 2 ? 0 : y - 2) * w
    const y1 = (y < 1 ? 0 : y - 1) * w
    const y2 = y * w
    const y3 = (y > h - 2 ? h - 1 : y + 1) * w
    const y4 = (y > h - 3 ? h - 1 : y + 2) * w
    for (let x = 0; x < w; x++) {
      out[y2 + x] =
        (tmp[y0 + x] + 4 * tmp[y1 + x] + 6 * tmp[y2 + x] + 4 * tmp[y3 + x] + tmp[y4 + x]) / 16
    }
  }
  return out
}

/** Canny edge detector: Sobel → non-maximum suppression → hysteresis (ambang adaptif). */
function cannyEdges(
  img: Float32Array,
  w: number,
  h: number,
  percentile = 0.9,
  minHigh = 40
): Uint8Array {
  const n = w * h
  const mag = new Float32Array(n)
  const dir = new Uint8Array(n)
  const HIST_BINS = 1024
  const hist = new Uint32Array(HIST_BINS)
  let interior = 0

  for (let y = 1; y < h - 1; y++) {
    const row = y * w
    for (let x = 1; x < w - 1; x++) {
      const i = row + x
      const gx =
        -img[i - w - 1] + img[i - w + 1] - 2 * img[i - 1] + 2 * img[i + 1] - img[i + w - 1] + img[i + w + 1]
      const gy =
        -img[i - w - 1] - 2 * img[i - w] - img[i - w + 1] + img[i + w - 1] + 2 * img[i + w] + img[i + w + 1]
      const m = Math.hypot(gx, gy)
      mag[i] = m
      const ax = gx < 0 ? -gx : gx
      const ay = gy < 0 ? -gy : gy
      if (ay <= ax * 0.4142) dir[i] = 0
      else if (ay >= ax * 2.4142) dir[i] = 2
      else dir[i] = gx * gy > 0 ? 1 : 3
      hist[m >= HIST_BINS ? HIST_BINS - 1 : m | 0]++
      interior++
    }
  }

  // Ambang tinggi = persentil magnitudo gradien, ambang rendah = 40% dari itu
  let acc = 0
  let pVal = 0
  const target = interior * percentile
  for (let b = 0; b < HIST_BINS; b++) {
    acc += hist[b]
    if (acc >= target) {
      pVal = b
      break
    }
  }
  const high = Math.max(minHigh, pVal)
  const low = high * 0.4

  const nms = new Uint8Array(n) // 0 = bukan tepi, 1 = lemah, 2 = kuat
  const stack = new Int32Array(n)
  let sp = 0
  for (let y = 1; y < h - 1; y++) {
    const row = y * w
    for (let x = 1; x < w - 1; x++) {
      const i = row + x
      const m = mag[i]
      if (m < low) continue
      let n1: number
      let n2: number
      switch (dir[i]) {
        case 0:
          n1 = mag[i - 1]
          n2 = mag[i + 1]
          break
        case 2:
          n1 = mag[i - w]
          n2 = mag[i + w]
          break
        case 1:
          n1 = mag[i - w - 1]
          n2 = mag[i + w + 1]
          break
        default:
          n1 = mag[i - w + 1]
          n2 = mag[i + w - 1]
      }
      if (m < n1 || m <= n2) continue
      if (m >= high) {
        nms[i] = 2
        stack[sp++] = i
      } else {
        nms[i] = 1
      }
    }
  }

  // Hysteresis: tepi lemah dipertahankan hanya bila tersambung ke tepi kuat
  const edges = new Uint8Array(n)
  while (sp > 0) {
    const i = stack[--sp]
    if (edges[i]) continue
    edges[i] = 1
    const x = i % w
    const y = (i - x) / w
    if (x < 1 || x >= w - 1 || y < 1 || y >= h - 1) continue
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const j = i + dy * w + dx
        if (!edges[j] && nms[j] >= 1) stack[sp++] = j
      }
    }
  }
  return edges
}

function dilate3(src: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h)
  for (let y = 1; y < h - 1; y++) {
    const row = y * w
    for (let x = 1; x < w - 1; x++) {
      const i = row + x
      if (
        src[i] ||
        src[i - 1] ||
        src[i + 1] ||
        src[i - w] ||
        src[i + w] ||
        src[i - w - 1] ||
        src[i - w + 1] ||
        src[i + w - 1] ||
        src[i + w + 1]
      ) {
        out[i] = 1
      }
    }
  }
  return out
}

function erode3(src: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h)
  for (let y = 1; y < h - 1; y++) {
    const row = y * w
    for (let x = 1; x < w - 1; x++) {
      const i = row + x
      if (
        src[i] &&
        src[i - 1] &&
        src[i + 1] &&
        src[i - w] &&
        src[i + w] &&
        src[i - w - 1] &&
        src[i - w + 1] &&
        src[i + w - 1] &&
        src[i + w + 1]
      ) {
        out[i] = 1
      }
    }
  }
  return out
}

function percentileThreshold(arr: Float32Array, p: number): number {
  const hist = new Uint32Array(256)
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i]
    hist[v < 0 ? 0 : v > 255 ? 255 : v | 0]++
  }
  const target = arr.length * p
  let acc = 0
  for (let b = 0; b < 256; b++) {
    acc += hist[b]
    if (acc >= target) return b
  }
  return 200
}

function otsuThreshold(gray: Float32Array): number {
  const hist = new Uint32Array(256)
  for (let i = 0; i < gray.length; i++) {
    const v = gray[i]
    hist[v < 0 ? 0 : v > 255 ? 255 : v | 0]++
  }
  const total = gray.length
  let sumAll = 0
  for (let t = 0; t < 256; t++) sumAll += t * hist[t]
  let sumB = 0
  let wB = 0
  let bestVar = 0
  let bestT = 127
  for (let t = 0; t < 256; t++) {
    wB += hist[t]
    if (wB === 0) continue
    const wF = total - wB
    if (wF === 0) break
    sumB += t * hist[t]
    const mB = sumB / wB
    const mF = (sumAll - sumB) / wF
    const between = wB * wF * (mB - mF) * (mB - mF)
    if (between > bestVar) {
      bestVar = between
      bestT = t
    }
  }
  return bestT
}

/**
 * Cari komponen terhubung pada mask lalu kembalikan hull konveks tiap komponen yang cukup besar.
 * Hull dihitung dari titik ekstrem kiri/kanan per baris (setara hull seluruh piksel, jauh lebih ringan).
 */
function componentHulls(
  mask: Uint8Array,
  w: number,
  h: number,
  minBoxW: number,
  minBoxH: number,
  minPixels: number
): Point2D[][] {
  const n = w * h
  const visited = new Uint8Array(n)
  const queue = new Int32Array(n)
  const rowMin = new Int16Array(h).fill(32767)
  const rowMax = new Int16Array(h).fill(-1)
  const hulls: Point2D[][] = []

  for (let start = 0; start < n; start++) {
    if (!mask[start] || visited[start]) continue
    let head = 0
    let tail = 0
    queue[tail++] = start
    visited[start] = 1
    let minX = w
    let maxX = -1
    let minY = h
    let maxY = -1

    while (head < tail) {
      const cur = queue[head++]
      const cx = cur % w
      const cy = (cur - cx) / w
      if (cx < minX) minX = cx
      if (cx > maxX) maxX = cx
      if (cy < minY) minY = cy
      if (cy > maxY) maxY = cy
      if (cx < rowMin[cy]) rowMin[cy] = cx
      if (cx > rowMax[cy]) rowMax[cy] = cx

      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy
        if (ny < 0 || ny >= h) continue
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx
          if (nx < 0 || nx >= w) continue
          const j = ny * w + nx
          if (mask[j] && !visited[j]) {
            visited[j] = 1
            queue[tail++] = j
          }
        }
      }
    }

    if (maxX - minX + 1 >= minBoxW && maxY - minY + 1 >= minBoxH && tail >= minPixels) {
      const pts: Point2D[] = []
      for (let y = minY; y <= maxY; y++) {
        if (rowMax[y] >= 0) {
          pts.push({ x: rowMin[y], y })
          if (rowMax[y] !== rowMin[y]) pts.push({ x: rowMax[y], y })
        }
      }
      const hull = convexHull(pts)
      if (hull.length >= 4) hulls.push(hull)
    }
    for (let y = minY; y <= maxY; y++) {
      rowMin[y] = 32767
      rowMax[y] = -1
    }
  }
  return hulls
}

/** Rasio sampel di sepanjang sisi p1→p2 yang menempel pada piksel tepi (cek ±2px tegak lurus sisi). */
function sideEdgeSupport(p1: Point2D, p2: Point2D, edges: Uint8Array, w: number, h: number): number {
  const len = dist(p1, p2)
  if (len < 4) return 0
  const nx = -(p2.y - p1.y) / len
  const ny = (p2.x - p1.x) / len
  const samples = Math.max(12, Math.round(len / 4))
  let hits = 0
  let total = 0
  for (let s = 0; s <= samples; s++) {
    const t = 0.06 + (0.88 * s) / samples
    const bx = p1.x + (p2.x - p1.x) * t
    const by = p1.y + (p2.y - p1.y) * t
    total++
    for (let o = -2; o <= 2; o++) {
      const xx = Math.round(bx + nx * o)
      const yy = Math.round(by + ny * o)
      if (xx >= 0 && xx < w && yy >= 0 && yy < h && edges[yy * w + xx]) {
        hits++
        break
      }
    }
  }
  return total > 0 ? hits / total : 0
}

interface FitLine {
  px: number
  py: number
  dx: number
  dy: number
}

function intersectLines(a: FitLine, b: FitLine): Point2D | null {
  const det = a.dx * b.dy - a.dy * b.dx
  if (Math.abs(det) < 1e-6) return null
  const t = ((b.px - a.px) * b.dy - (b.py - a.py) * b.dx) / det
  return { x: a.px + a.dx * t, y: a.py + a.dy * t }
}

/**
 * Perhalus 4 sudut: tiap sisi di-fit ulang (total least squares) ke piksel tepi Canny terdekat,
 * lalu sudut = perpotongan garis sisi bertetangga. Hasilnya presisi sub-piksel & tidak "goyang".
 */
function refineQuadWithEdges(quad: Point2D[], edges: Uint8Array, w: number, h: number): Point2D[] {
  const lines: FitLine[] = []
  for (let e = 0; e < 4; e++) {
    const p1 = quad[e]
    const p2 = quad[(e + 1) % 4]
    const len = dist(p1, p2)
    const ux = (p2.x - p1.x) / len
    const uy = (p2.y - p1.y) / len
    const fallback: FitLine = { px: p1.x, py: p1.y, dx: ux, dy: uy }
    if (len < 12) {
      lines.push(fallback)
      continue
    }
    const nx = -uy
    const ny = ux
    const pad = 5
    const x0 = Math.max(1, Math.floor(Math.min(p1.x, p2.x) - pad))
    const x1 = Math.min(w - 2, Math.ceil(Math.max(p1.x, p2.x) + pad))
    const y0 = Math.max(1, Math.floor(Math.min(p1.y, p2.y) - pad))
    const y1 = Math.min(h - 2, Math.ceil(Math.max(p1.y, p2.y) + pad))

    let cnt = 0
    let sx = 0
    let sy = 0
    let sxx = 0
    let syy = 0
    let sxy = 0
    for (let y = y0; y <= y1; y++) {
      const row = y * w
      for (let x = x0; x <= x1; x++) {
        if (!edges[row + x]) continue
        const rx = x - p1.x
        const ry = y - p1.y
        const t = (rx * ux + ry * uy) / len
        if (t < 0.1 || t > 0.9) continue
        const d = rx * nx + ry * ny
        if (d > 4 || d < -4) continue
        cnt++
        sx += x
        sy += y
        sxx += x * x
        syy += y * y
        sxy += x * y
      }
    }
    if (cnt < len * 0.35) {
      lines.push(fallback)
      continue
    }
    const mx = sx / cnt
    const my = sy / cnt
    const cxx = sxx / cnt - mx * mx
    const cyy = syy / cnt - my * my
    const cxy = sxy / cnt - mx * my
    const theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy)
    let dx = Math.cos(theta)
    let dy = Math.sin(theta)
    // Arah garis hasil fit tidak boleh menyimpang jauh dari sisi awal (> ~10°)
    if (Math.abs(dx * ux + dy * uy) < 0.985) {
      lines.push(fallback)
      continue
    }
    if (dx * ux + dy * uy < 0) {
      dx = -dx
      dy = -dy
    }
    lines.push({ px: mx, py: my, dx, dy })
  }

  const maxShift = Math.hypot(w, h) * 0.025
  const out: Point2D[] = []
  for (let i = 0; i < 4; i++) {
    // sudut i = perpotongan sisi (i-1) dan sisi i
    const p = intersectLines(lines[(i + 3) % 4], lines[i])
    if (p && dist(p, quad[i]) <= maxShift) {
      out.push({ x: Math.max(0, Math.min(w - 1, p.x)), y: Math.max(0, Math.min(h - 1, p.y)) })
    } else {
      out.push(quad[i])
    }
  }
  return out
}

/**
 * Rasio sampel di sepanjang sisi p1→p2 di mana sisi dalam kertas lebih putih/terang dibanding
 * sisi luar (membantu saat kertas putih berada di atas lantai/meja krem atau terkena bayangan).
 */
function sideBorderContrast(
  p1: Point2D,
  p2: Point2D,
  center: Point2D,
  whiteBlur: Float32Array,
  sat: Uint8Array,
  gray: Float32Array,
  w: number,
  h: number
): number {
  const len = dist(p1, p2)
  if (len < 6) return 0
  let nx = -(p2.y - p1.y) / len
  let ny = (p2.x - p1.x) / len
  const mx = (p1.x + p2.x) * 0.5
  const my = (p1.y + p2.y) * 0.5
  // Pastikan (nx, ny) mengarah ke DALAM quad (menuju titik pusat)
  if ((center.x - mx) * nx + (center.y - my) * ny < 0) {
    nx = -nx
    ny = -ny
  }
  const samples = Math.max(12, Math.round(len / 5))
  let hits = 0
  let total = 0
  const OFFSETS = [3, 7, 12]
  for (let s = 0; s <= samples; s++) {
    const t = 0.08 + (0.84 * s) / samples
    const bx = p1.x + (p2.x - p1.x) * t
    const by = p1.y + (p2.y - p1.y) * t
    let inSum = 0
    let outSum = 0
    let inSat = 0
    let outSat = 0
    let inGray = 0
    let outGray = 0
    let cnt = 0
    for (const o of OFFSETS) {
      const ix = Math.round(bx + nx * o)
      const iy = Math.round(by + ny * o)
      const ox = Math.round(bx - nx * o)
      const oy = Math.round(by - ny * o)
      if (ix < 0 || ix >= w || iy < 0 || iy >= h || ox < 0 || ox >= w || oy < 0 || oy >= h) {
        continue
      }
      const ii = iy * w + ix
      const oi = oy * w + ox
      inSum += whiteBlur[ii]
      outSum += whiteBlur[oi]
      inSat += sat[ii]
      outSat += sat[oi]
      inGray += gray[ii]
      outGray += gray[oi]
      cnt++
    }
    if (cnt === 0) continue
    total++
    const diff = inSum / cnt - outSum / cnt
    const satDiff = outSat / cnt - inSat / cnt
    const grayDiff = inGray / cnt - outGray / cnt
    // Tahan bayangan gelap: di bawah bayangan HP/tangan, selisih terang mengecil tetapi
    // kertas putih tetap jauh lebih netral (saturasi lebih rendah) dibanding lantai/meja berbayang.
    if (
      diff >= 5.5 ||
      diff <= -15 ||
      (satDiff >= 8 && grayDiff >= -12)
    ) {
      hits++
    }
  }
  if (total < samples * 0.3) return -1
  return hits / total
}

/**
 * Mengubah 4 sudut kandidat menjadi PERSEGI atau PERSEGI PANJANG murni (4 sudut 90° siku-siku sempurna,
 * sisi berhadapan sejajar & sama panjang) yang ukurannya otomatis menyesuaikan dokumen.
 * Mencegah bentuk jajar genjang / trapesium aneh pada deteksi default (pengguna tetap bebas menggeser
 * sudut ke bentuk apa pun saat menekan tombol "Atur Sudut" / Crop).
 */
function regularizeToRectangle(pts: Point2D[], w: number, h: number): NormalizedQuad {
  const ordered = orderQuadPoints(pts)
  let cx = (ordered[0].x + ordered[1].x + ordered[2].x + ordered[3].x) * 0.25
  let cy = (ordered[0].y + ordered[1].y + ordered[2].y + ordered[3].y) * 0.25

  // Hitung arah rata-rata sumbu horizontal dokumen dari ke-4 sisinya
  const addUnit = (dx: number, dy: number, acc: { x: number; y: number }) => {
    const L = Math.hypot(dx, dy)
    if (L > 1e-3) {
      acc.x += dx / L
      acc.y += dy / L
    }
  }
  const dir = { x: 0, y: 0 }
  // Sisi atas (TL->TR) & bawah (BL->BR)
  addUnit(ordered[1].x - ordered[0].x, ordered[1].y - ordered[0].y, dir)
  addUnit(ordered[2].x - ordered[3].x, ordered[2].y - ordered[3].y, dir)
  // Sisi kiri (TL->BL) & kanan (TR->BR) diputar -90° (dy, -dx) agar searah sumbu horizontal
  addUnit(ordered[3].y - ordered[0].y, -(ordered[3].x - ordered[0].x), dir)
  addUnit(ordered[2].y - ordered[1].y, -(ordered[2].x - ordered[1].x), dir)

  let theta = Math.atan2(dir.y, dir.x)
  // Kunci tegak lurus sempurna bila kemiringan kecil (<= 10°) agar kotak biru benar-benar rapi persegi/persegi panjang
  const SNAP_RAD = (10 * Math.PI) / 180
  if (Math.abs(theta) <= SNAP_RAD) {
    theta = 0
  } else if (Math.abs(Math.abs(theta) - Math.PI / 2) <= SNAP_RAD) {
    theta = theta > 0 ? Math.PI / 2 : -Math.PI / 2
  }

  const ux = Math.cos(theta)
  const uy = Math.sin(theta)
  const vx = -uy
  const vy = ux

  let sumU = 0
  let sumV = 0
  for (let i = 0; i < 4; i++) {
    const dx = ordered[i].x - cx
    const dy = ordered[i].y - cy
    sumU += Math.abs(dx * ux + dy * uy)
    sumV += Math.abs(dx * vx + dy * vy)
  }
  let halfW = Math.max(8, sumU * 0.25)
  let halfH = Math.max(8, sumV * 0.25)

  // Jika sangat mendekati bujur sangkar (±6%), rapikan menjadi persegi sempurna
  const ratio = Math.max(halfW, halfH) / Math.max(1, Math.min(halfW, halfH))
  if (ratio <= 1.06) {
    const avg = (halfW + halfH) * 0.5
    halfW = avg
    halfH = avg
  }

  // Pastikan ke-4 sudut persegi panjang tetap berada di dalam batas gambar tanpa merusak sudut 90°
  const pad = 1.5
  const reachX = Math.abs(ux) * halfW + Math.abs(vx) * halfH
  const reachY = Math.abs(uy) * halfW + Math.abs(vy) * halfH
  if (reachX > (w - 2 * pad) * 0.5) {
    const s = ((w - 2 * pad) * 0.5) / reachX
    halfW *= s
    halfH *= s
  }
  if (reachY > (h - 2 * pad) * 0.5) {
    const s = ((h - 2 * pad) * 0.5) / reachY
    halfW *= s
    halfH *= s
  }
  const finalReachX = Math.abs(ux) * halfW + Math.abs(vx) * halfH
  const finalReachY = Math.abs(uy) * halfW + Math.abs(vy) * halfH
  cx = Math.max(pad + finalReachX, Math.min(w - 1 - pad - finalReachX, cx))
  cy = Math.max(pad + finalReachY, Math.min(h - 1 - pad - finalReachY, cy))

  const corners: Point2D[] = [
    { x: cx - ux * halfW - vx * halfH, y: cy - uy * halfW - vy * halfH },
    { x: cx + ux * halfW - vx * halfH, y: cy + uy * halfW - vy * halfH },
    { x: cx + ux * halfW + vx * halfH, y: cy + uy * halfW + vy * halfH },
    { x: cx - ux * halfW + vx * halfH, y: cy - uy * halfW + vy * halfH },
  ]
  return orderQuadPoints(corners)
}

interface PaperStats {
  gray: Float32Array
  /** Luminans mentah tanpa blur untuk mendeteksi goresan teks / garis cetak dokumen */
  rawGray: Float32Array
  whiteBlur: Float32Array
  sat: Uint8Array
  /** kecerahan persentil-95 frame (acuan "putih kertas") */
  refBright: number
}

/**
 * Seberapa mirip isi quad dengan kertas hardcopy: terang & saturasi rendah.
 * Dipakai supaya laptop, buku sampul berwarna, HP, dll tidak dipilih walau bentuknya kotak.
 */
function paperLikeness(q: Point2D[], st: PaperStats, w: number, h: number, lowLight = false): number {
  const sats: number[] = []
  const grays: number[] = []
  for (let gy = 0.15; gy <= 0.86; gy += 0.1) {
    for (let gx = 0.15; gx <= 0.86; gx += 0.1) {
      const px = Math.round(
        (1 - gy) * ((1 - gx) * q[0].x + gx * q[1].x) + gy * ((1 - gx) * q[3].x + gx * q[2].x)
      )
      const py = Math.round(
        (1 - gy) * ((1 - gx) * q[0].y + gx * q[1].y) + gy * ((1 - gx) * q[3].y + gx * q[2].y)
      )
      if (px < 0 || px >= w || py < 0 || py >= h) continue
      const i = py * w + px
      sats.push(st.sat[i])
      grays.push(st.gray[i])
    }
  }
  if (grays.length === 0) return 0
  // Persentil, bukan rata-rata: bayangan HP + teks/tabel tidak boleh
  // menjatuhkan kertas asli. Ambil terang persentil-70 & saturasi median.
  grays.sort((a, b) => a - b)
  sats.sort((a, b) => a - b)
  const bright = grays[Math.min(grays.length - 1, Math.floor(grays.length * 0.7))]
  const medianSat = sats[Math.floor(sats.length / 2)]
  // Saat senter nyala / ruangan gelap / lampu ruangan hangat, toleransi saturasi lebih longgar
  const maxSat = lowLight ? 72 : 62
  const minBrightRatio = lowLight ? 0.3 : 0.42
  const satScore = medianSat <= maxSat ? 1 : Math.max(0, 1 - (medianSat - maxSat) / 55)
  const brightScore = Math.max(
    0,
    Math.min(1, (bright / Math.max(55, st.refBright) - minBrightRatio) / 0.35)
  )
  return satScore * brightScore
}

/**
 * Verifikasi bahwa isi quad benar-benar DOKUMEN (kertas terang netral yang berisi teks/tabel/tulisan),
 * bukan objek lain seperti keramik lantai, meja, tembok polos, laptop, monitor, keyboard, atau kotak warna.
 * Menggunakan acuan kecerahan per baris agar tetap akurat saat senter menyala (ada hotspot terang di tengah).
 * Mengembalikan 0 jika bukan dokumen, atau 0.45..1.0 jika cocok dengan ciri dokumen.
 */
function documentContentScore(
  q: Point2D[],
  st: PaperStats,
  w: number,
  h: number,
  lenient: boolean,
  lowLight = false
): number {
  const ROWS = 26
  const COLS = 22
  const rawVals = new Float32Array(ROWS * COLS)
  const satVals = new Uint8Array(ROWS * COLS)
  const xs = new Int16Array(ROWS * COLS)
  const ys = new Int16Array(ROWS * COLS)
  const rowStarts = new Int16Array(ROWS)
  const rowCounts = new Int16Array(ROWS)
  let total = 0

  for (let r = 0; r < ROWS; r++) {
    rowStarts[r] = total
    let rCnt = 0
    const gy = 0.1 + (0.8 * r) / (ROWS - 1)
    for (let c = 0; c < COLS; c++) {
      const gx = 0.1 + (0.8 * c) / (COLS - 1)
      const px = Math.round(
        (1 - gy) * ((1 - gx) * q[0].x + gx * q[1].x) + gy * ((1 - gx) * q[3].x + gx * q[2].x)
      )
      const py = Math.round(
        (1 - gy) * ((1 - gx) * q[0].y + gx * q[1].y) + gy * ((1 - gx) * q[3].y + gx * q[2].y)
      )
      if (px < 1 || px >= w - 1 || py < 1 || py >= h - 1) continue
      const idx = py * w + px
      rawVals[total] = st.rawGray[idx]
      satVals[total] = st.sat[idx]
      xs[total] = px
      ys[total] = py
      total++
      rCnt++
    }
    rowCounts[r] = rCnt
  }
  if (total < 60) return 0

  // Hitung p75 kecerahan (warna kertas) & median saturasi
  const sortedGray = Array.from(rawVals.subarray(0, total)).sort((a, b) => a - b)
  const sortedSat = Array.from(satVals.subarray(0, total)).sort((a, b) => a - b)
  const p75Gray = sortedGray[Math.min(total - 1, Math.floor(total * 0.75))]
  const medianSat = sortedSat[Math.floor(total * 0.5)]

  // 1. Tolak benda gelap & benda berwarna pekat (beri ruang untuk lampu ruangan hangat & bayangan HP)
  const minPaperBright = lowLight ? (lenient ? 52 : 62) : lenient ? 82 : 96
  const maxPaperSat = lowLight ? 76 : lenient ? 74 : 64
  if (p75Gray < minPaperBright) return 0
  if (medianSat > maxPaperSat) return 0

  // 2. Hitung rasio piksel latar kertas terang-netral & piksel tinta/teks tajam
  // Memakai acuan p75 PER BARIS supaya hotspot senter / bayangan miring tidak mengacaukan tepi kertas
  const globalPaperFloor = lowLight ? Math.max(46, p75Gray * 0.42) : Math.max(72, p75Gray * 0.62)
  const inkDelta = lowLight ? 14 : lenient ? 16 : 20
  const edgeJump = lowLight ? 9 : lenient ? 11 : 13
  const maxPixelSat = lowLight ? 80 : lenient ? 80 : 72
  let paperCount = 0
  let inkCount = 0
  let textRows = 0

  for (let r = 0; r < ROWS; r++) {
    const start = rowStarts[r]
    const cnt = rowCounts[r]
    if (cnt === 0) continue

    // Acuan kertas lokal pada baris ini (tahan hotspot senter / pencahayaan miring)
    const rowSlice = Array.from(rawVals.subarray(start, start + cnt)).sort((a, b) => a - b)
    const rowPaperRef = Math.max(
      globalPaperFloor,
      rowSlice[Math.min(cnt - 1, Math.floor(cnt * 0.78))]
    )
    const rowFloor = Math.max(globalPaperFloor, rowPaperRef * (lowLight ? 0.65 : 0.74))

    let rowTransitions = 0
    for (let j = 0; j < cnt; j++) {
      const si = start + j
      const px = xs[si]
      const py = ys[si]
      const v = rawVals[si]
      const s = satVals[si]

      if (v >= rowFloor && s <= maxPixelSat) {
        paperCount++
      }
      if (rowPaperRef - v >= inkDelta) {
        const idx = py * w + px
        const gL = Math.abs(v - st.rawGray[idx - 1])
        const gR = Math.abs(v - st.rawGray[idx + 1])
        const gU = Math.abs(v - st.rawGray[idx - w])
        const gD = Math.abs(v - st.rawGray[idx + w])
        if (gL >= edgeJump || gR >= edgeJump || gU >= edgeJump || gD >= edgeJump) {
          inkCount++
          rowTransitions++
        }
      }
    }
    if (rowTransitions >= 2) textRows++
  }

  const paperRatio = paperCount / total
  const inkRatio = inkCount / total

  // Harus didominasi permukaan kertas terang netral (minimal >= 52% agar kotak meja+kertas ditolak)
  if (paperRatio < (lowLight ? 0.36 : lenient ? 0.44 : 0.54)) return 0
  // Harus ada isi teks/garis cetak (tolak tembok polos, keramik polos, meja kosong)
  const minInk = lowLight || lenient ? 0.004 : 0.008
  const maxInk = lenient ? 0.55 : 0.48
  const minTextRows = lowLight || lenient ? 1 : 2
  if (inkRatio < minInk || inkRatio > maxInk || textRows < minTextRows) return 0

  // Cek kemurnian 4 sisi pinggir (kiri, kanan, atas, bawah) terhadap pusat kertas:
  // Jika kotak ikut melebar keluar ke meja/lantai/objek sekitar, strip pinggirnya memiliki
  // whiteness (v - 2.2*chroma) jauh lebih rendah & saturasi lebih tinggi dibanding pusat kertas.
  const centerWhites: number[] = []
  const centerSats: number[] = []
  for (let ry = 0; ry < 4; ry++) {
    const gy = 0.3 + (0.4 * ry) / 3
    for (let rx = 0; rx < 4; rx++) {
      const gx = 0.3 + (0.4 * rx) / 3
      const px = Math.round(
        (1 - gy) * ((1 - gx) * q[0].x + gx * q[1].x) + gy * ((1 - gx) * q[3].x + gx * q[2].x)
      )
      const py = Math.round(
        (1 - gy) * ((1 - gx) * q[0].y + gx * q[1].y) + gy * ((1 - gx) * q[3].y + gx * q[2].y)
      )
      if (px < 0 || px >= w || py < 0 || py >= h) continue
      const idx = py * w + px
      centerWhites.push(st.whiteBlur[idx])
      centerSats.push(st.sat[idx])
    }
  }
  centerWhites.sort((a, b) => a - b)
  centerSats.sort((a, b) => a - b)
  const centerWhiteRef =
    centerWhites.length > 0 ? centerWhites[Math.floor(centerWhites.length * 0.7)] : 120
  const centerSatRef =
    centerSats.length > 0 ? centerSats[Math.floor(centerSats.length * 0.5)] : 25
  const stripMinWhite = lowLight ? centerWhiteRef * 0.45 : centerWhiteRef * 0.58
  const stripMaxSat = Math.min(maxPixelSat, Math.max(40, centerSatRef + (lowLight ? 24 : 18)))

  const stripPaperRatio = (gx0: number, gx1: number, gy0: number, gy1: number): number => {
    let ok = 0
    let cnt = 0
    for (let ry = 0; ry < 4; ry++) {
      const gy = gy0 + ((gy1 - gy0) * ry) / 3
      for (let rx = 0; rx < 4; rx++) {
        const gx = gx0 + ((gx1 - gx0) * rx) / 3
        const px = Math.round(
          (1 - gy) * ((1 - gx) * q[0].x + gx * q[1].x) + gy * ((1 - gx) * q[3].x + gx * q[2].x)
        )
        const py = Math.round(
          (1 - gy) * ((1 - gx) * q[0].y + gx * q[1].y) + gy * ((1 - gx) * q[3].y + gx * q[2].y)
        )
        if (px < 0 || px >= w || py < 0 || py >= h) continue
        const idx = py * w + px
        cnt++
        if (
          st.rawGray[idx] >= Math.max(52, globalPaperFloor * 0.68) &&
          st.whiteBlur[idx] >= stripMinWhite &&
          st.sat[idx] <= stripMaxSat
        ) {
          ok++
        }
      }
    }
    return cnt > 0 ? ok / cnt : 1
  }
  const stripScores = [
    stripPaperRatio(0.05, 0.14, 0.2, 0.8), // kiri
    stripPaperRatio(0.86, 0.95, 0.2, 0.8), // kanan
    stripPaperRatio(0.2, 0.8, 0.05, 0.14), // atas
    stripPaperRatio(0.2, 0.8, 0.86, 0.95), // bawah
  ]
  const avgStrip = (stripScores[0] + stripScores[1] + stripScores[2] + stripScores[3]) * 0.25
  const weakStrips = stripScores.filter((sr) => sr < (lowLight ? 0.35 : 0.48)).length
  if (weakStrips >= 1) return 0

  const rowScore = Math.min(1, textRows / 7)
  const bgScore = Math.min(1, (paperRatio - 0.35) / 0.5)
  return (0.4 + 0.32 * rowScore + 0.28 * bgScore) * (0.7 + 0.3 * avgStrip)
}

function scoreQuad(
  ordered: Point2D[],
  dilated: Uint8Array,
  w: number,
  h: number,
  st: PaperStats,
  lenient: boolean,
  lowLight = false,
  zoomed = false
): { score: number; areaRatio: number; avgContrast: number; paper: number } | null {
  if (!isConvexQuad(ordered)) return null
  const areaRatio = polygonArea(ordered) / (w * h)
  // Saat kamera di-zoom, dokumen bisa memenuhi hampir seluruh layar (hingga 99.4%)
  if (areaRatio < (lenient ? 0.032 : 0.05) || areaRatio > (zoomed ? 0.994 : 0.985)) return null

  let anglePenalty = 0
  for (let i = 0; i < 4; i++) {
    const a = angleDeg(ordered[(i + 3) % 4], ordered[i], ordered[(i + 1) % 4])
    // Izinkan perspektif wajar (54°–126°) sebelum dirapikan oleh regularizeToRectangle
    if (a < 54 || a > 126) return null
    anglePenalty += Math.abs(90 - a) / 36
  }

  const sides = [0, 1, 2, 3].map((i) => dist(ordered[i], ordered[(i + 1) % 4]))
  const minSide = Math.min(...sides)
  const maxSide = Math.max(...sides)
  if (minSide < Math.min(w, h) * (lenient ? 0.08 : 0.11) || maxSide / minSide > 3.2) return null
  // Sisi berhadapan wajar (izinkan perspektif sedang, tapi tolak trapesium ekstrem)
  const oppHoriz = Math.max(sides[0], sides[2]) / Math.max(1, Math.min(sides[0], sides[2]))
  const oppVert = Math.max(sides[1], sides[3]) / Math.max(1, Math.min(sides[1], sides[3]))
  if (oppHoriz > 1.65 || oppVert > 1.65) return null

  const center: Point2D = {
    x: (ordered[0].x + ordered[1].x + ordered[2].x + ordered[3].x) * 0.25,
    y: (ordered[0].y + ordered[1].y + ordered[2].y + ordered[3].y) * 0.25,
  }
  let minSup = 1
  let sumSup = 0
  let sumContrast = 0
  let weakContrastSides = 0
  let neutralSides = 0
  for (let e = 0; e < 4; e++) {
    const p1 = ordered[e]
    const p2 = ordered[(e + 1) % 4]
    const edgeSup = sideEdgeSupport(p1, p2, dilated, w, h)
    const rawContrast = sideBorderContrast(p1, p2, center, st.whiteBlur, st.sat, st.gray, w, h)
    // -1 = sisi menempel tepi frame, perlakukan netral (saat di-zoom dokumen sering menyentuh tepi layar)
    const contrastSup = rawContrast < 0 ? (zoomed ? 0.68 : 0.55) : rawContrast
    if (rawContrast < 0) neutralSides++
    if (rawContrast >= 0 && rawContrast < (lenient ? 0.1 : 0.14)) weakContrastSides++
    const s = Math.max(edgeSup, contrastSup * 0.92)
    if (s < minSup) minSup = s
    sumSup += s
    sumContrast += contrastSup
  }
  const avgSup = sumSup / 4
  const avgContrast = sumContrast / 4
  if (lenient || zoomed ? minSup < 0.18 || avgSup < 0.34 : minSup < 0.24 || avgSup < 0.44) return null
  // Izinkan maks 1 sisi berbayangan pekat; bila >=2 sisi tanpa kontras (kotak tabel di dalam kertas), tolak
  if (weakContrastSides >= 2) return null
  // Saat tidak di-zoom, hanya tolak quad yang benar-benar memenuhi seluruh frame (>= 94% + >= 3 sisi menempel tepi).
  // Dokumen close-up (mis. 70-92% frame, 3 sisi dekat tepi) tetap diterima karena berisi teks dokumen!
  if (!zoomed) {
    if (neutralSides >= 3 && areaRatio > 0.94) return null
    if (neutralSides >= 4 && areaRatio > 0.9) return null
  }
  if (avgContrast < (lenient || zoomed ? 0.18 : 0.24)) return null

  const paper = paperLikeness(ordered, st, w, h, lowLight)
  if (paper < (lowLight ? 0.22 : lenient ? 0.24 : 0.34)) return null

  const docContent = documentContentScore(ordered, st, w, h, lenient, lowLight)
  if (docContent <= 0) return null

  const rectScore = Math.max(0, 1 - anglePenalty * 0.25)
  // Prioritaskan selembar dokumen penuh (luas besar) dibanding potongan kecil di dalam dokumen
  const areaScore = Math.min(1, areaRatio / 0.62)
  // Prior lembut rasio kertas standar (Letter 1,29 / A4 1,41 / F4 1,53).
  // Lembut karena perspektif miring mengubah rasio tampak; ini hanya
  // membedakan kertas penuh dari kotak tabel yang rasionya acak.
  const avgW = (sides[0] + sides[2]) / 2
  const avgH = (sides[1] + sides[3]) / 2
  const apparentRatio = Math.max(avgW, avgH) / Math.max(1, Math.min(avgW, avgH))
  let aspectScore = 0
  for (const pr of [279.4 / 215.9, Math.SQRT2, 330 / 215]) {
    const d = Math.log(apparentRatio / pr)
    aspectScore = Math.max(aspectScore, Math.exp(-(d * d) / (2 * 0.32 * 0.32)))
  }
  // Sisi yang menempel tepi frame bukan bukti tepi kertas: komponen lantai
  // selebar frame dan pita nat keramik selalu punya sisi seperti ini,
  // sedangkan kertas asli umumnya terlihat utuh di dalam frame.
  let frameSides = 0
  for (let e = 0; e < 4; e++) {
    const a = ordered[e]
    const b = ordered[(e + 1) % 4]
    if (
      (a.x <= 7 && b.x <= 7) ||
      (a.x >= w - 8 && b.x >= w - 8) ||
      (a.y <= 7 && b.y <= 7) ||
      (a.y >= h - 8 && b.y >= h - 8)
    ) {
      frameSides++
    }
  }
  const framePenalty = zoomed ? frameSides * 0.02 : frameSides * 0.14
  // Keseimbangan ketepatan tepi (avgSup + avgContrast), luas lembar penuh (areaScore), & kemurnian kertas (paper + docContent)
  const score =
    avgSup * 0.22 +
    avgContrast * 0.22 +
    minSup * 0.09 +
    rectScore * 0.06 +
    areaScore * 0.16 +
    paper * 0.09 +
    docContent * 0.12 +
    aspectScore * 0.04 -
    framePenalty
  return { score, areaRatio, avgContrast, paper }
}

/**
 * Mendeteksi 4 sudut dokumen pada frame video (live) atau canvas foto (hasil tangkapan).
 */
export function detectDocumentQuad(
  source: HTMLVideoElement | HTMLCanvasElement,
  options: { lenient?: boolean; lowLight?: boolean; zoomed?: boolean; cropZoom?: number } = {}
): QuadDetectionResult {
  const lenient = Boolean(options.lenient)
  const forceLowLight = Boolean(options.lowLight)
  const cropZoom = options.cropZoom && options.cropZoom > 1.01 ? options.cropZoom : 1
  const zoomed = Boolean(options.zoomed) || cropZoom > 1.01
  const empty: QuadDetectionResult = { quad: null, confidence: 0, areaRatio: 0 }
  const isVideo = typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement
  const rawW = isVideo ? (source as HTMLVideoElement).videoWidth : source.width
  const rawH = isVideo ? (source as HTMLVideoElement).videoHeight : source.height
  if (!rawW || !rawH) return empty
  if (isVideo && (source as HTMLVideoElement).readyState < 2) return empty

  const cropW = Math.max(40, Math.round(rawW / cropZoom))
  const cropH = Math.max(40, Math.round(rawH / cropZoom))
  const cropX = Math.round((rawW - cropW) / 2)
  const cropY = Math.round((rawH - cropH) / 2)

  // Pada foto tangkapan (!isVideo), pakai resolusi deteksi lebih tinggi (560×720) agar dokumen
  // yang difoto dari jauh tetap terbaca tajam tepi & baris tulisannya, lalu langsung di-crop dekat siap print.
  const targetShort = isVideo ? 350 : 560
  const targetLong = isVideo ? 460 : 720
  const detectScale = Math.min(targetShort / Math.min(cropW, cropH), targetLong / Math.max(cropW, cropH))
  const w = Math.max(120, Math.round(cropW * detectScale))
  const h = Math.max(120, Math.round(cropH * detectScale))
  const ctx = getDetectContext(w, h)
  if (!ctx) return empty

  ctx.drawImage(source, cropX, cropY, cropW, cropH, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h).data
  const n = w * h
  const gray = new Float32Array(n)
  const whiteness = new Float32Array(n)
  const sat = new Uint8Array(n)
  const brightHist = new Uint32Array(256)
  for (let i = 0; i < n; i++) {
    const idx = i * 4
    const r = data[idx]
    const g = data[idx + 1]
    const b = data[idx + 2]
    const v = 0.299 * r + 0.587 * g + 0.114 * b
    gray[i] = v
    brightHist[v | 0]++
    const maxC = Math.max(r, g, b)
    const minC = Math.min(r, g, b)
    const chroma = maxC - minC
    // Kertas putih (netral, chroma rendah) menonjol terhadap keramik krem.
    // Koefisien besar penting saat kertas terbayang HP: terang kertas turun
    // tetapi chroma-nya tetap kecil, sedangkan keramik krem terang tetap
    // ber-chroma besar sehingga kalah dari kertas terbayang sekalipun.
    const wv = v - 2.2 * chroma
    whiteness[i] = wv < 0 ? 0 : wv > 255 ? 255 : wv
    sat[i] = maxC > 0 ? Math.round((chroma * 255) / maxC) : 0
  }
  let refBright = 255
  for (let b = 255, acc = 0; b >= 0; b--) {
    acc += brightHist[b]
    if (acc >= n * 0.05) {
      refBright = b
      break
    }
  }
  let medianBright = 128
  for (let b = 0, acc = 0; b < 256; b++) {
    acc += brightHist[b]
    if (acc >= n * 0.5) {
      medianBright = b
      break
    }
  }
  // Aktifkan mode redup otomatis bila senter menyala atau suasana ruangan gelap (median < 105)
  const lowLight = forceLowLight || medianBright < 105

  const blurred = gaussianBlur5(gray, w, h)
  const whiteBlur = gaussianBlur5(whiteness, w, h)
  const edgesGray = cannyEdges(blurred, w, h, lowLight ? 0.84 : 0.86, lowLight ? 18 : 26)
  const edgesWhite = cannyEdges(whiteBlur, w, h, lowLight ? 0.86 : 0.88, lowLight ? 16 : 22)
  const edges = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    if (edgesGray[i] || edgesWhite[i]) edges[i] = 1
  }
  const dilated = dilate3(edges, w, h)

  // Kandidat A: kontur dari peta tepi (kertas dengan tepi jelas, termasuk di atas meja bermotif)
  const minBox = lenient ? 0.07 : 0.1
  const hulls = componentHulls(dilated, w, h, w * minBox, h * minBox, Math.min(w, h) * 0.3)

  const addMaskCandidates = (src: Float32Array, thresh: number, useOpening: boolean) => {
    const mask = new Uint8Array(n)
    for (let i = 0; i < n; i++) if (src[i] > thresh) mask[i] = 1
    const clean = useOpening ? dilate3(erode3(mask, w, h), w, h) : mask
    hulls.push(...componentHulls(clean, w, h, w * minBox, h * minBox, n * (lenient ? 0.018 : 0.028)))
  }

  // Kandidat B: area putih netral hasil Otsu & beberapa persentil atas
  // (membantu saat kertas putih hanya 12-25% dari meja luas yang agak terang).
  addMaskCandidates(whiteBlur, otsuThreshold(whiteBlur), true)
  addMaskCandidates(whiteBlur, percentileThreshold(whiteBlur, 0.58), true)
  addMaskCandidates(whiteBlur, percentileThreshold(whiteBlur, 0.74), true)
  addMaskCandidates(whiteBlur, percentileThreshold(whiteBlur, 0.84), true)

  // Kandidat C (khusus ruangan gelap / senter menyala):
  // Saat senter menyala di ruang gelap, latar sekitar gelap pekat sementara kertas terang
  // (dengan hotspot di tengah & tepi lebih redup). Ambil ambang luminans yang lebih rendah
  // agar SELURUH lembar kertas (termasuk 4 sudut di luar hotspot senter) ikut terdeteksi utuh.
  if (lowLight) {
    const otsuLum = otsuThreshold(blurred)
    addMaskCandidates(blurred, Math.max(38, otsuLum * 0.65), true)
    addMaskCandidates(blurred, otsuLum, true)
  }

  // Kandidat D: area netral tahan bayangan (bayangan HP/tangan menurunkan terang kertas tetapi
  // saturasinya tetap rendah). Tambah ambang hingga sat <= 66 & terang > 40 dengan closing+opening
  // agar kertas yang separuhnya tertutup bayangan gelap tetap utuh menjadi satu persegi panjang.
  for (const satMax of [34, 52, 66]) {
    const mask = new Uint8Array(n)
    const minLum = satMax >= 66 ? 40 : 48
    for (let i = 0; i < n; i++) {
      if (sat[i] <= satMax && blurred[i] > minLum) mask[i] = 1
    }
    const bridged = satMax >= 66 ? erode3(dilate3(mask, w, h), w, h) : mask
    const clean = dilate3(erode3(bridged, w, h), w, h)
    hulls.push(...componentHulls(clean, w, h, w * minBox, h * minBox, n * (lenient ? 0.02 : 0.032)))
  }

  // Kandidat E: normalisasi pencahayaan lokal kasar (menghapus bayangan miring HP/tangan di atas kertas)
  {
    const gScale = 20
    const gw = Math.max(4, Math.ceil(w / gScale))
    const gh = Math.max(4, Math.ceil(h / gScale))
    const ill = new Float32Array(gw * gh)
    for (let gy = 0; gy < gh; gy++) {
      const y0 = gy * gScale
      const y1 = Math.min(h - 1, y0 + gScale - 1)
      for (let gx = 0; gx < gw; gx++) {
        const x0 = gx * gScale
        const x1 = Math.min(w - 1, x0 + gScale - 1)
        let m = 45
        for (let yy = y0; yy <= y1; yy += 2) {
          for (let xx = x0; xx <= x1; xx += 2) {
            const v = blurred[yy * w + xx]
            if (v > m) m = v
          }
        }
        ill[gy * gw + gx] = m
      }
    }
    const shadowFree = new Float32Array(n)
    for (let y = 0; y < h; y++) {
      const gy = Math.min(gh - 1, (y / gScale) | 0)
      for (let x = 0; x < w; x++) {
        const gx = Math.min(gw - 1, (x / gScale) | 0)
        const i = y * w + x
        const loc = ill[gy * gw + gx]
        const normV = Math.min(255, (blurred[i] * 235) / loc)
        // Kurangi saturasi agar hanya kertas putih berbayang yang terangkat, bukan lantai krem berbayang
        shadowFree[i] = Math.max(0, normV - sat[i] * 1.55)
      }
    }
    addMaskCandidates(shadowFree, Math.max(135, otsuThreshold(shadowFree)), true)
  }

  const stats: PaperStats = { gray: blurred, rawGray: gray, whiteBlur, sat, refBright }

  // Kumpulkan semua kandidat yang lolos, bukan hanya skor tertinggi mentah:
  // kotak tabel bisa berskor tinggi, jadi perlu penekanan kandidat yang
  // termuat di dalam kandidat kertas yang lebih besar (containment).
  interface Candidate {
    pts: Point2D[]
    score: number
    areaRatio: number
    avgContrast: number
    paper: number
  }
  const candidates: Candidate[] = []
  const seen = new Set<string>()
  const consider = (ordered: Point2D[]) => {
    const key = ordered.map((p) => `${Math.round(p.x / 4)},${Math.round(p.y / 4)}`).join('|')
    if (seen.has(key)) return
    seen.add(key)
    const res = scoreQuad(ordered, dilated, w, h, stats, lenient, lowLight, zoomed)
    if (res) {
      candidates.push({
        pts: ordered,
        score: res.score,
        areaRatio: res.areaRatio,
        avgContrast: res.avgContrast,
        paper: res.paper,
      })
    }
  }

  // Hull terbesar dulu (saring hull yang memenuhi >98% layar bila tidak zoom agar meja tidak menggeser kertas)
  const filteredHulls = zoomed
    ? hulls
    : hulls.filter((hull) => polygonArea(hull) < w * h * 0.96)
  filteredHulls.sort((a, b) => polygonArea(b) - polygonArea(a))
  for (const hull of filteredHulls.slice(0, 48)) {
    const q = maxAreaQuadFromHull(hull)
    if (!q) continue
    const ordered = orderQuadPoints(q)
    consider(ordered)
    // Juga uji versi persegi panjang rapi-nya (mencegah hull miring/berbayang ditolak sebelum dirapikan)
    consider(regularizeToRectangle(ordered, w, h))
    // Ekspansi keluar: bila yang terdeteksi kotak tabel di dalam formulir,
    // kertas penuhnya ada di luar kotak itu. Coba perbesar dari pusat.
    const cx = (ordered[0].x + ordered[1].x + ordered[2].x + ordered[3].x) / 4
    const cy = (ordered[0].y + ordered[1].y + ordered[2].y + ordered[3].y) / 4
    for (const f of [1.3, 1.6]) {
      const raw = ordered.map((p) => ({ x: cx + (p.x - cx) * f, y: cy + (p.y - cy) * f }))
      // Ekspansi yang menabrak tepi frame bukan bukti kertas penuh, lewati
      if (raw.some((p) => p.x < 2 || p.x > w - 3 || p.y < 2 || p.y > h - 3)) continue
      consider(orderQuadPoints(raw))
    }
  }
  if (candidates.length === 0) return empty

  const pointInQuad = (p: Point2D, q: Point2D[]): boolean => {
    let sign = 0
    for (let i = 0; i < 4; i++) {
      const a = q[i]
      const b = q[(i + 1) % 4]
      const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
      const s = cross > 0 ? 1 : cross < 0 ? -1 : 0
      if (s !== 0) {
        if (sign === 0) sign = s
        else if (s !== sign) return false
      }
    }
    return true
  }
  for (const cand of candidates) {
    const center = {
      x: (cand.pts[0].x + cand.pts[1].x + cand.pts[2].x + cand.pts[3].x) / 4,
      y: (cand.pts[0].y + cand.pts[1].y + cand.pts[2].y + cand.pts[3].y) / 4,
    }
    for (const other of candidates) {
      if (other === cand) continue
      // Kandidat lain jauh lebih besar dan memuat kandidat ini → yang ini
      // kemungkinan tabel/kolom di dalam kertas, tekan skornya.
      if (
        other.areaRatio >= cand.areaRatio * 1.3 &&
        other.score >= cand.score - 0.1 &&
        other.paper >= cand.paper - 0.05 &&
        other.avgContrast >= cand.avgContrast - 0.05 &&
        pointInQuad(center, other.pts)
      ) {
        cand.score *= 0.55
        break
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score)
  const best = candidates[0]
  const bestPts = best.pts
  const bestScore = best.score
  const bestArea = best.areaRatio

  // Perhalus sudut ke tepi Canny, lalu kunci menjadi PERSEGI / PERSEGI PANJANG murni (90° siku-siku)
  // agar deteksi default tidak pernah menghasilkan jajar genjang atau poligon miring aneh.
  const refined = orderQuadPoints(refineQuadWithEdges(bestPts, edges, w, h))
  let finalPts = bestPts
  if (isConvexQuad(refined)) {
    const refinedScore = scoreQuad(refined, dilated, w, h, stats, lenient, lowLight, zoomed)
    if (refinedScore && refinedScore.score >= bestScore - 0.03) finalPts = refined
  }
  const rectPts = regularizeToRectangle(finalPts, w, h)
  const rectArea = polygonArea(rectPts) / (w * h)

  return {
    quad: rectPts.map((p) => ({ x: p.x / w, y: p.y / h })) as NormalizedQuad,
    confidence: Math.min(1, bestScore),
    areaRatio: rectArea,
  }
}

export interface QuadTrackState {
  quad: NormalizedQuad | null
  stableFrames: number
  isLocked: boolean
  /** 0..1 menuju status terkunci */
  progress: number
  /** Luas quad relatif terhadap frame (0..1) */
  areaRatio: number
}

/**
 * Penstabil 4 sudut antar frame: EMA + histeresis.
 * - Garis tidak langsung hilang bila 1–2 frame gagal deteksi (tidak berkedip).
 * - "Terkunci" hanya setelah posisi stabil beberapa frame berturut-turut.
 */
export class QuadTracker {
  static readonly LOCK_FRAMES = 3
  private smoothed: NormalizedQuad | null = null
  private stableCount = 0
  private missedCount = 0
  private pendingJump: NormalizedQuad | null = null

  private state(): QuadTrackState {
    const locked = this.smoothed !== null && this.stableCount >= QuadTracker.LOCK_FRAMES
    return {
      quad: this.smoothed,
      stableFrames: this.stableCount,
      isLocked: locked,
      progress: this.smoothed ? Math.min(1, this.stableCount / QuadTracker.LOCK_FRAMES) : 0,
      areaRatio: this.smoothed ? polygonArea(this.smoothed) : 0,
    }
  }

  public update(detection: QuadDetectionResult): QuadTrackState {
    if (!detection.quad || detection.confidence < 0.48) {
      this.missedCount++
      this.pendingJump = null
      // Toleransi frame gagal (blur sesaat / autofokus) agar garis tidak
      // hilang-muncul, tetapi quad basi tidak boleh lama dipakai jepret.
      if (this.missedCount > 3) this.stableCount = 0
      if (this.missedCount > 6) this.smoothed = null
      return this.state()
    }

    this.missedCount = 0
    const next = detection.quad
    // Deteksi yang sangat yakin langsung dihitung 2 frame → garis hijau muncul hampir seketika
    const gain = detection.confidence >= 0.8 ? 2 : 1
    if (!this.smoothed) {
      this.smoothed = next
      this.stableCount = gain
      return this.state()
    }

    let maxDelta = 0
    for (let i = 0; i < 4; i++) {
      const d = Math.hypot(next[i].x - this.smoothed[i].x, next[i].y - this.smoothed[i].y)
      if (d > maxDelta) maxDelta = d
    }

    if (maxDelta > 0.12) {
      // Lompatan besar butuh 2 frame konsisten: satu deteksi bising
      // (mis. kunci kotak tabel sesaat) tidak boleh langsung mengambil alih.
      const pending = this.pendingJump
      const consistent =
        pending !== null &&
        next.every((p, i) => Math.hypot(p.x - pending[i].x, p.y - pending[i].y) < 0.04)
      if (!consistent) {
        this.pendingJump = next
        this.stableCount = Math.max(0, this.stableCount - 1)
        return this.state()
      }
      this.pendingJump = null
      this.smoothed = next
      this.stableCount = gain
      return this.state()
    }
    this.pendingJump = null

    const alpha = maxDelta < 0.012 ? 0.3 : 0.55
    this.smoothed = this.smoothed.map((p, i) => ({
      x: p.x + (next[i].x - p.x) * alpha,
      y: p.y + (next[i].y - p.y) * alpha,
    })) as NormalizedQuad
    // Terkunci hanya bila benar-benar diam (< 2,5% frame per frame deteksi)
    this.stableCount = maxDelta < 0.025 ? this.stableCount + gain : Math.max(1, this.stableCount - 1)
    return this.state()
  }

  public reset(): void {
    this.smoothed = null
    this.stableCount = 0
    this.missedCount = 0
    this.pendingJump = null
  }
}

// ============================================================================
// 3. PERSPECTIVE WARP (HOMOGRAPHY) & CAMSCANNER ENHANCEMENT + SHARPENING
// ============================================================================

function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]])

  for (let col = 0; col < n; col++) {
    let maxRow = col
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[maxRow][col])) maxRow = r
    }
    const tmp = M[col]
    M[col] = M[maxRow]
    M[maxRow] = tmp

    const pivot = M[col][col]
    if (Math.abs(pivot) < 1e-10) continue

    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / pivot
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c]
      }
    }
  }

  const x = new Array<number>(n).fill(0)
  for (let i = n - 1; i >= 0; i--) {
    let sum = M[i][n]
    for (let j = i + 1; j < n; j++) {
      sum -= M[i][j] * x[j]
    }
    x[i] = Math.abs(M[i][i]) > 1e-10 ? sum / M[i][i] : 0
  }
  return x
}

function computeInverseHomography(
  dstW: number,
  dstH: number,
  srcQuad: [Point2D, Point2D, Point2D, Point2D]
): number[] {
  const dstPts: Point2D[] = [
    { x: 0, y: 0 },
    { x: dstW, y: 0 },
    { x: dstW, y: dstH },
    { x: 0, y: dstH },
  ]

  const A: number[][] = []
  const b: number[] = []

  for (let i = 0; i < 4; i++) {
    const sx = dstPts[i].x
    const sy = dstPts[i].y
    const dx = srcQuad[i].x
    const dy = srcQuad[i].y

    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy])
    b.push(dx)
    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy])
    b.push(dy)
  }

  const h = solveLinearSystem(A, b)
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1]
}

/** Bobot interpolasi Bicubic tajam (a = -0.65) untuk 4 piksel tetangga pada pecahan t (0..1). */
function cubicWeights(t: number, out: Float32Array): void {
  const a = -0.65
  const t2 = t * t
  const t3 = t2 * t
  out[0] = a * t3 - 2 * a * t2 + a * t
  out[1] = (a + 2) * t3 - (a + 3) * t2 + 1
  out[2] = -(a + 2) * t3 + (2 * a + 3) * t2 - a * t
  out[3] = -a * t3 + a * t2
}

/** Box blur terpisah (horizontal + vertikal) radius r pada kanal tunggal. */
function boxBlurChannel(
  src: Float32Array,
  w: number,
  h: number,
  r: number,
  tmpIn?: Float32Array,
  outIn?: Float32Array
): Float32Array {
  const tmp = tmpIn ?? new Float32Array(w * h)
  const out = outIn ?? new Float32Array(w * h)
  const win = 2 * r + 1
  for (let y = 0; y < h; y++) {
    const row = y * w
    let acc = 0
    for (let k = -r; k <= r; k++) acc += src[row + Math.min(w - 1, Math.max(0, k))]
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / win
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)]
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0
    for (let k = -r; k <= r; k++) acc += tmp[Math.min(h - 1, Math.max(0, k)) * w + x]
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / win
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]
    }
  }
  return out
}

/**
 * Mode "Pertajam" — Magic Print Ultra-HD (gaya CamScanner Magic Color HD, siap print & anti-burik):
 * 1) Dilasi 3×3 + 3-pass blur pada peta kertas per kanal RGB: huruf tebal/tabel tidak menurunkan
 *    estimasi putih kertas → latar kertas menjadi PUTIH BERSIH RATA (#FFFFFF) bebas bayangan & kuning.
 * 2) Kurva Hermite halus (smoothstep, BUKAN threshold patah) menjaga anti-aliasing tepi huruf 256 level
 *    sehingga teks hitam super tajam & mulus seperti cetakan laser 600 DPI (tidak gerigi/burik),
 *    sementara warna stempel, tanda tangan pena biru, & logo berwarna tetap hidup & tajam.
 * 3) Penajaman luminans 2 skala bebas halo (maks 3 buffer Float32 agar ringan di iOS/Android).
 */
function applyMagicPrintHd(data: Uint8ClampedArray, w: number, h: number): void {
  const n = w * h
  const scale = 14
  const bw = Math.max(8, Math.ceil(w / scale))
  const bh = Math.max(8, Math.ceil(h / scale))
  const rawR = new Float32Array(bw * bh)
  const rawG = new Float32Array(bw * bh)
  const rawB = new Float32Array(bw * bh)

  for (let by = 0; by < bh; by++) {
    const sy0 = by * scale
    const sy1 = Math.min(h - 1, sy0 + scale - 1)
    for (let bx = 0; bx < bw; bx++) {
      const sx0 = bx * scale
      const sx1 = Math.min(w - 1, sx0 + scale - 1)
      let maxR = 0
      let maxG = 0
      let maxB = 0
      for (let sy = sy0; sy <= sy1; sy += 2) {
        for (let sx = sx0; sx <= sx1; sx += 2) {
          const idx = (sy * w + sx) * 4
          if (data[idx] > maxR) maxR = data[idx]
          if (data[idx + 1] > maxG) maxG = data[idx + 1]
          if (data[idx + 2] > maxB) maxB = data[idx + 2]
        }
      }
      const bi = by * bw + bx
      rawR[bi] = maxR
      rawG[bi] = maxG
      rawB[bi] = maxB
    }
  }

  // Dilasi maksimum 3×3 diikuti 3-pass penghalusan agar garis tabel tebal tidak menimbulkan halo abu-abu
  const dilateAndSmooth = (srcGrid: Float32Array): Float32Array => {
    const dil = new Float32Array(bw * bh)
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        let m = 0
        for (let dy = -1; dy <= 1; dy++) {
          const yy = Math.max(0, Math.min(bh - 1, y + dy))
          for (let dx = -1; dx <= 1; dx++) {
            const xx = Math.max(0, Math.min(bw - 1, x + dx))
            const v = srcGrid[yy * bw + xx]
            if (v > m) m = v
          }
        }
        dil[y * bw + x] = m
      }
    }
    const tmpG = new Float32Array(bw * bh)
    for (let pass = 0; pass < 3; pass++) {
      const s = pass % 2 === 0 ? dil : tmpG
      const d = pass % 2 === 0 ? tmpG : dil
      for (let y = 0; y < bh; y++) {
        for (let x = 0; x < bw; x++) {
          let sum = 0
          let cnt = 0
          for (let dy = -2; dy <= 2; dy++) {
            const yy = Math.max(0, Math.min(bh - 1, y + dy))
            for (let dx = -2; dx <= 2; dx++) {
              const xx = Math.max(0, Math.min(bw - 1, x + dx))
              sum += s[yy * bw + xx]
              cnt++
            }
          }
          d[y * bw + x] = sum / cnt
        }
      }
    }
    return tmpG
  }

  const bgR = dilateAndSmooth(rawR)
  const bgG = dilateAndSmooth(rawG)
  const bgB = dilateAndSmooth(rawB)

  const sampleGrid = (
    grid: Float32Array,
    bx0: number,
    bx1: number,
    by0: number,
    by1: number,
    wx: number,
    wy: number
  ) =>
    Math.max(
      60,
      grid[by0 * bw + bx0] * (1 - wx) * (1 - wy) +
        grid[by0 * bw + bx1] * wx * (1 - wy) +
        grid[by1 * bw + bx0] * (1 - wx) * wy +
        grid[by1 * bw + bx1] * wx * wy
    )

  const luma = new Float32Array(n)
  for (let y = 0; y < h; y++) {
    const fy = y / scale
    const by0 = Math.min(bh - 1, fy | 0)
    const by1 = Math.min(bh - 1, by0 + 1)
    const wy = fy - by0
    const rowOffset = y * w * 4

    for (let x = 0; x < w; x++) {
      const fx = x / scale
      const bx0 = Math.min(bw - 1, fx | 0)
      const bx1 = Math.min(bw - 1, bx0 + 1)
      const wx = fx - bx0

      const locR = sampleGrid(bgR, bx0, bx1, by0, by1, wx, wy)
      const locG = sampleGrid(bgG, bx0, bx1, by0, by1, wx, wy)
      const locB = sampleGrid(bgB, bx0, bx1, by0, by1, wx, wy)

      const idx = rowOffset + x * 4
      // Tahap 1: Normalisasi pencahayaan per kanal ke putih kertas (255) tanpa memotong kontras dulu
      const nr = Math.min(255, (data[idx] * 255) / locR)
      const ng = Math.min(255, (data[idx + 1] * 255) / locG)
      const nb = Math.min(255, (data[idx + 2] * 255) / locB)
      data[idx] = nr
      data[idx + 1] = ng
      data[idx + 2] = nb
      luma[y * w + x] = 0.299 * nr + 0.587 * ng + 0.114 * nb
    }
  }

  // Tahap 2: penajaman 2 skala (halus + sedang) pada luminans SEBELUM kurva tinta (gaya CamScanner "Mempertajam").
  // Skala mengikuti resolusi hasil agar foto dari jauh yang teksnya agak lembut tetap pulih tajam seperti cetak laser.
  const tmp = new Float32Array(n)
  const longSide = Math.max(w, h)
  const r1 = Math.max(1, Math.round(longSide / 1600))
  const r2 = Math.max(2, Math.round(longSide / 480))
  const blur1 = boxBlurChannel(luma, w, h, r1, tmp, new Float32Array(n))
  const blur2 = boxBlurChannel(luma, w, h, r2, tmp, new Float32Array(n))
  const sharpArr = new Float32Array(n)
  const hist = new Uint32Array(256)
  for (let i = 0; i < n; i++) {
    const L = luma[i]
    let d1 = L - blur1[i]
    if (d1 > -1.3 && d1 < 1.3) d1 = 0
    let d2 = L - blur2[i]
    if (d2 > -2.2 && d2 < 2.2) d2 = 0
    const s = Math.max(0, Math.min(255, L + 1.85 * d1 + 1.25 * d2))
    sharpArr[i] = s
    hist[s | 0]++
  }

  // Titik tinta adaptif: persentil gelap (0,35%) dari gambar itu sendiri.
  // Teks tipis / lembut (abu-abu 150-190) tetap dipetakan jadi hitam pekat, bukan hilang jadi putih.
  let acc = 0
  let inkLevel = 40
  const inkTarget = n * 0.0035
  for (let b = 0; b < 256; b++) {
    acc += hist[b]
    if (acc >= inkTarget) {
      inkLevel = b
      break
    }
  }
  inkLevel = Math.max(12, Math.min(152, inkLevel))
  const paperLevel = 236
  const range = Math.max(60, paperLevel - inkLevel)

  // Tahap 3: kurva tinta adaptif (latar putih #FFFFFF, tinta hitam pekat 600 DPI, warna stempel/pena tetap hidup)
  for (let i = 0; i < n; i++) {
    const k = i * 4
    const L = luma[i]
    const s = sharpArr[i]
    const t = Math.max(0, Math.min(1, (s - inkLevel) / range))

    let nr = data[k]
    let ng = data[k + 1]
    let nb = data[k + 2]
    const chroma = Math.max(nr, ng, nb) - Math.min(nr, ng, nb)

    if (t >= 0.87 && chroma < 38) {
      nr = 255
      ng = 255
      nb = 255
    } else {
      // gamma 1.8 menggelapkan teks tipis agar setajam cetak laser; zona 0.72-0.87 dihaluskan ke putih tanpa gerigi
      let u = Math.pow(t, 1.8)
      if (t > 0.72) {
        const q = (t - 0.72) / 0.15
        const sm = q * q * (3 - 2 * q)
        u = u + (1 - u) * sm
      }
      const targetL = u * 255
      const satK = chroma >= 14 ? 1.35 : 1
      nr = targetL + (nr - L) * satK
      ng = targetL + (ng - L) * satK
      nb = targetL + (nb - L) * satK
    }

    data[k] = nr < 0 ? 0 : nr > 255 ? 255 : nr
    data[k + 1] = ng < 0 ? 0 : ng > 255 ? 255 : ng
    data[k + 2] = nb < 0 ? 0 : nb > 255 ? 255 : nb
  }
}

/**
 * Poles HD untuk mode "Dokumen Asli":
 * 1) Koreksi white-balance & kontras halus (hilangkan bias kekuningan/kusam lampu ruangan tanpa merusak warna asli).
 * 2) Penajaman mikro pada luminans saja agar huruf kecil tajam HD tanpa color fringing.
 */
function applyOriginalHdPolish(data: Uint8ClampedArray, w: number, h: number): void {
  const n = w * h
  const histR = new Uint32Array(256)
  const histG = new Uint32Array(256)
  const histB = new Uint32Array(256)
  const step = Math.max(1, Math.floor(n / 60000))
  let samples = 0
  for (let i = 0; i < n; i += step) {
    const k = i * 4
    histR[data[k]]++
    histG[data[k + 1]]++
    histB[data[k + 2]]++
    samples++
  }

  const pct = (hist: Uint32Array, p: number) => {
    const target = samples * p
    let acc = 0
    for (let v = 0; v < 256; v++) {
      acc += hist[v]
      if (acc >= target) return v
    }
    return 255
  }

  // Titik gelap & titik putih per kanal (dibatasi agar tidak over-expose)
  const loR = Math.min(55, pct(histR, 0.015))
  const loG = Math.min(55, pct(histG, 0.015))
  const loB = Math.min(55, pct(histB, 0.015))
  const hiR = Math.max(175, pct(histR, 0.96))
  const hiG = Math.max(175, pct(histG, 0.96))
  const hiB = Math.max(175, pct(histB, 0.96))

  // Koreksi halus 72% menuju putih netral (250) + perataan bayangan lokal ringan agar warna kertas & stempel tetap natural tapi jauh lebih jernih HD
  const sR = 250 / Math.max(80, hiR - loR)
  const sG = 250 / Math.max(80, hiG - loG)
  const sB = 250 / Math.max(80, hiB - loB)
  const blend = 0.72

  // Peta pencahayaan kasar (perataan bayangan ringan 42% agar sudut/bayangan HP tidak tampak kusam pada Dokumen Asli)
  const gScale = 24
  const gw = Math.max(6, Math.ceil(w / gScale))
  const gh = Math.max(6, Math.ceil(h / gScale))
  const illGrid = new Float32Array(gw * gh)
  for (let gy = 0; gy < gh; gy++) {
    const sy0 = gy * gScale
    const sy1 = Math.min(h - 1, sy0 + gScale - 1)
    for (let gx = 0; gx < gw; gx++) {
      const sx0 = gx * gScale
      const sx1 = Math.min(w - 1, sx0 + gScale - 1)
      let maxL = 60
      for (let sy = sy0; sy <= sy1; sy += 3) {
        for (let sx = sx0; sx <= sx1; sx += 3) {
          const k = (sy * w + sx) * 4
          const lv = 0.299 * data[k] + 0.587 * data[k + 1] + 0.114 * data[k + 2]
          if (lv > maxL) maxL = lv
        }
      }
      illGrid[gy * gw + gx] = maxL
    }
  }
  const illSmooth = new Float32Array(gw * gh)
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      let sum = 0
      let cnt = 0
      for (let dy = -2; dy <= 2; dy++) {
        const yy = Math.max(0, Math.min(gh - 1, y + dy))
        for (let dx = -2; dx <= 2; dx++) {
          const xx = Math.max(0, Math.min(gw - 1, x + dx))
          sum += illGrid[yy * gw + xx]
          cnt++
        }
      }
      illSmooth[y * gw + x] = sum / cnt
    }
  }

  const luma = new Float32Array(n)
  for (let y = 0; y < h; y++) {
    const fy = y / gScale
    const gy0 = Math.min(gh - 1, fy | 0)
    const gy1 = Math.min(gh - 1, gy0 + 1)
    const wy = fy - gy0
    for (let x = 0; x < w; x++) {
      const fx = x / gScale
      const gx0 = Math.min(gw - 1, fx | 0)
      const gx1 = Math.min(gw - 1, gx0 + 1)
      const wx = fx - gx0
      const locL = Math.max(
        70,
        illSmooth[gy0 * gw + gx0] * (1 - wx) * (1 - wy) +
          illSmooth[gy0 * gw + gx1] * wx * (1 - wy) +
          illSmooth[gy1 * gw + gx0] * (1 - wx) * wy +
          illSmooth[gy1 * gw + gx1] * wx * wy
      )
      const lift = 1 + (Math.min(1.85, 244 / locL) - 1) * 0.42
      const i = y * w + x
      const k = i * 4
      const or = Math.min(255, data[k] * lift)
      const og = Math.min(255, data[k + 1] * lift)
      const ob = Math.min(255, data[k + 2] * lift)
      const cr = Math.max(0, Math.min(255, (or - loR) * sR))
      const cg = Math.max(0, Math.min(255, (og - loG) * sG))
      const cb = Math.max(0, Math.min(255, (ob - loB) * sB))
      const nr = or + (cr - or) * blend
      const ng = og + (cg - og) * blend
      const nb = ob + (cb - ob) * blend
      data[k] = nr
      data[k + 1] = ng
      data[k + 2] = nb
      luma[i] = 0.299 * nr + 0.587 * ng + 0.114 * nb
    }
  }

  // Penajaman luminans 2 skala HD (micro-detail + ketegasan huruf) tanpa pinggiran warna
  const tmp = new Float32Array(n)
  const blur1 = boxBlurChannel(luma, w, h, 1, tmp, new Float32Array(n))
  const blur2 = boxBlurChannel(blur1, w, h, 2, tmp, new Float32Array(n))
  for (let i = 0; i < n; i++) {
    const L = luma[i]
    let fine = L - blur1[i]
    if (fine > -1.4 && fine < 1.4) fine = 0
    let med = blur1[i] - blur2[i]
    if (med > -2 && med < 2) med = 0
    const delta = fine * 1.45 + med * 0.95
    const k = i * 4
    const r = data[k] + delta
    const g = data[k + 1] + delta
    const b = data[k + 2] + delta
    data[k] = r < 0 ? 0 : r > 255 ? 255 : r
    data[k + 1] = g < 0 ? 0 : g > 255 ? 255 : g
    data[k + 2] = b < 0 ? 0 : b > 255 ? 255 : b
  }
}

/**
 * Unsharp mask 3x3 ringan untuk mempertajam teks & angka dokumen
 */
function applyUnsharpMask(data: Uint8ClampedArray, w: number, h: number, amount = 0.45): void {
  const copy = new Uint8ClampedArray(data)
  const stride = w * 4
  for (let y = 1; y < h - 1; y++) {
    const row = y * stride
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x * 4
      for (let c = 0; c < 3; c++) {
        const center = copy[idx + c]
        const blur =
          (copy[idx - stride - 4 + c] +
            copy[idx - stride + c] +
            copy[idx - stride + 4 + c] +
            copy[idx - 4 + c] +
            center +
            copy[idx + 4 + c] +
            copy[idx + stride - 4 + c] +
            copy[idx + stride + c] +
            copy[idx + stride + 4 + c]) /
          9
        const sharp = center + amount * (center - blur)
        data[idx + c] = sharp < 0 ? 0 : sharp > 255 ? 255 : sharp
      }
    }
  }
}

/** Rasio sisi panjang/pendek kertas standar: Letter, A4, F4/Folio (215×330) */
const PAPER_RATIOS = [279.4 / 215.9, Math.SQRT2, 330 / 215]

/**
 * Estimasi rasio lebar/tinggi ASLI kertas dari 4 sudut foto (rektifikasi Zhang & He).
 * Mengoreksi efek "gepeng" saat difoto dari jauh / miring, lalu dikunci ke ukuran kertas standar
 * bila hasilnya dekat (±6%) sehingga keluarannya proporsional seperti hasil print/scan.
 */
function estimateTrueAspect(q: [Point2D, Point2D, Point2D, Point2D], sw: number, sh: number): number {
  const u0 = sw / 2
  const v0 = sh / 2
  const m = (p: Point2D) => [p.x - u0, p.y - v0, 1]
  const m1 = m(q[0]) // TL
  const m2 = m(q[1]) // TR
  const m3 = m(q[3]) // BL
  const m4 = m(q[2]) // BR
  const cross = (a: number[], b: number[]) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ]
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

  const sideRatio =
    (dist(q[0], q[1]) + dist(q[3], q[2])) / Math.max(1, dist(q[0], q[3]) + dist(q[1], q[2]))

  let ratio = sideRatio
  const d2 = dot(cross(m2, m4), m3)
  const d3 = dot(cross(m3, m4), m2)
  if (Math.abs(d2) > 1e-9 && Math.abs(d3) > 1e-9) {
    const k2 = dot(cross(m1, m4), m3) / d2
    const k3 = dot(cross(m1, m4), m2) / d3
    const n2 = [k2 * m2[0] - m1[0], k2 * m2[1] - m1[1], k2 * m2[2] - m1[2]]
    const n3 = [k3 * m3[0] - m1[0], k3 * m3[1] - m1[1], k3 * m3[2] - m1[2]]
    const nz = n2[2] * n3[2]
    const maxDim = Math.max(sw, sh)
    // Fokus dari geometri hanya valid bila kertas miring di dua sumbu; saat HP hanya dimiringkan
    // ke depan (kasus paling umum) nilainya tak terdefinisi → pakai fokus tipikal kamera belakang HP
    // (FOV horizontal ±65–70° ≈ 0,85 × sisi terpanjang gambar).
    let f2 =
      Math.abs(n2[2]) > 0.08 && Math.abs(n3[2]) > 0.08 ? -(n2[0] * n3[0] + n2[1] * n3[1]) / nz : -1
    if (!(f2 > 0) || Math.sqrt(f2) < maxDim * 0.6 || Math.sqrt(f2) > maxDim * 1.6) {
      f2 = (maxDim * 0.85) ** 2
    }
    const num = (n2[0] * n2[0] + n2[1] * n2[1]) / f2 + n2[2] * n2[2]
    const den = (n3[0] * n3[0] + n3[1] * n3[1]) / f2 + n3[2] * n3[2]
    if (num > 0 && den > 0) {
      const r = Math.sqrt(num / den)
      if (r > 0.2 && r < 5) ratio = r
    }
  }

  // Kunci ke ukuran kertas standar bila dekat
  const long = ratio >= 1 ? ratio : 1 / ratio
  for (const pr of PAPER_RATIOS) {
    if (Math.abs(long - pr) / pr <= 0.06) return ratio >= 1 ? pr : 1 / pr
  }
  return ratio
}

/**
 * Deteksi arah teks pada hasil scan: 0 = sudah tegak, 1 = putar 90° CW, 2 = 180°, 3 = 270° CW.
 * - Baris teks horizontal → profil baris (row) jauh lebih "bergelombang" dibanding profil kolom.
 * - Teks rata kiri → titik awal baris lebih seragam daripada titik akhir (untuk deteksi terbalik).
 */
function detectTextOrientation(canvas: HTMLCanvasElement): 0 | 1 | 2 | 3 {
  // 600 px: huruf kecil tetap terbaca sebagai tinta (360 px terlalu kecil untuk dokumen jarang teks)
  const S = 600
  const scale = S / Math.max(canvas.width, canvas.height)
  const w = Math.max(40, Math.round(canvas.width * scale))
  const h = Math.max(40, Math.round(canvas.height * scale))
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) return 0
  ctx.drawImage(canvas, 0, 0, w, h)
  const d = ctx.getImageData(0, 0, w, h).data
  const ink = new Uint8Array(w * h)
  let inkCount = 0
  const mx = Math.round(w * 0.05)
  const my = Math.round(h * 0.05)
  for (let y = my; y < h - my; y++) {
    for (let x = mx; x < w - mx; x++) {
      const i = (y * w + x) * 4
      if (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] < 140) {
        ink[y * w + x] = 1
        inkCount++
      }
    }
  }
  const area = (w - 2 * mx) * (h - 2 * my)
  if (inkCount < area * 0.001 || inkCount > area * 0.4) return 0 // tidak cukup teks untuk menilai

  // Teks horizontal: di dalam blok teks banyak BARIS kosong (spasi antar baris) tetapi hampir
  // tidak ada KOLOM kosong (huruf antar baris saling menutupi). Teks menyamping kebalikannya.
  // Cara ini tetap andal untuk dokumen yang barisnya sedikit.
  let bx0 = w
  let bx1 = -1
  let by0 = h
  let by1 = -1
  const rowCnt = new Uint32Array(h)
  const colCnt = new Uint32Array(w)
  for (let y = my; y < h - my; y++) {
    for (let x = mx; x < w - mx; x++) {
      if (!ink[y * w + x]) continue
      rowCnt[y]++
      colCnt[x]++
      if (x < bx0) bx0 = x
      if (x > bx1) bx1 = x
      if (y < by0) by0 = y
      if (y > by1) by1 = y
    }
  }
  if (bx1 - bx0 < 20 || by1 - by0 < 20) return 0
  let blankRows = 0
  for (let y = by0; y <= by1; y++) if (rowCnt[y] === 0) blankRows++
  let blankCols = 0
  for (let x = bx0; x <= bx1; x++) if (colCnt[x] === 0) blankCols++
  const rowBlank = blankRows / (by1 - by0 + 1)
  const colBlank = blankCols / (bx1 - bx0 + 1)
  // Ragu (mis. tabel penuh garis) → anggap sudah tegak
  const sideways = colBlank > 0.2 && colBlank > rowBlank + 0.12

  // Rata kiri vs rata kanan pada sumbu baris teks
  const alignStd = (fromStart: boolean) => {
    const vals: number[] = []
    const lines = sideways ? w : h
    const along = sideways ? h : w
    for (let l = 0; l < lines; l++) {
      let first = -1
      let last = -1
      let cnt = 0
      for (let a = 0; a < along; a++) {
        const x = sideways ? l : a
        const y = sideways ? a : l
        if (ink[y * w + x]) {
          if (first < 0) first = a
          last = a
          cnt++
        }
      }
      if (cnt >= 4) vals.push(fromStart ? first : along - 1 - last)
    }
    if (vals.length < 5) return 0
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length
    return Math.sqrt(vals.reduce((a, b) => a + (b - mean) * (b - mean), 0) / vals.length)
  }
  const startStd = alignStd(true)
  const endStd = alignStd(false)
  // Pada teks tegak, sisi "awal" (kiri / atas) lebih rata. Bila sisi akhir jauh lebih rata → terbalik.
  const flipped = endStd > 0 && startStd > endStd * 1.6

  if (!sideways) return flipped ? 2 : 0
  // Menyamping: baris teks berjalan vertikal. Awal baris di atas → putar 270° CW (= 90° CCW).
  return flipped ? 1 : 3
}

function rotateCanvasTimes(source: HTMLCanvasElement, times: number): HTMLCanvasElement {
  let out = source
  for (let i = 0; i < times; i++) out = rotateCanvas90(out)
  return out
}

/**
 * Meluruskan perspektif dokumen berdasarkan 4 sudut ternormalisasi,
 * mengoreksi proporsi kertas & arah teks (tegak seperti hasil print),
 * lalu menerapkan filter hasil ('original' | 'sharpen', atau 'ocr' untuk pembacaan teks).
 */
/**
 * Pratinjau cepat dokumen yang sudah diluruskan (~820 px, < 25 ms) tanpa filter pemutih,
 * untuk menampilkan animasi Tahap-2 CamScanner (dokumen jauh langsung ter-zoom tegak di layar
 * sambil disapu garis penjernih HD) sekaligus untuk tombol "Bandingkan" (Sebelum vs Sesudah).
 */
export function quickWarpRawPreview(
  sourceCanvas: HTMLCanvasElement,
  quad: NormalizedQuad,
  options: { autoOrient?: boolean } = {}
): string {
  const autoOrient = options.autoOrient ?? true
  const sw = sourceCanvas.width
  const sh = sourceCanvas.height
  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true })
  if (!srcCtx) return sourceCanvas.toDataURL('image/jpeg', 0.85)

  const quadValid =
    quad.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) &&
    polygonArea(quad.map((p) => ({ x: p.x * sw, y: p.y * sh }))) > sw * sh * 0.02
  const safeQuad: NormalizedQuad = quadValid
    ? quad
    : [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ]
  const qcx = (safeQuad[0].x + safeQuad[1].x + safeQuad[2].x + safeQuad[3].x) / 4
  const qcy = (safeQuad[0].y + safeQuad[1].y + safeQuad[2].y + safeQuad[3].y) / 4
  const INSET = 0.012
  const srcQuad = safeQuad.map((p) => ({
    x: (p.x + (qcx - p.x) * INSET) * sw,
    y: (p.y + (qcy - p.y) * INSET) * sh,
  })) as [Point2D, Point2D, Point2D, Point2D]

  const aspect = estimateTrueAspect(srcQuad, sw, sh)
  const PREVIEW_LONG = 820
  const dstW = Math.max(180, Math.round(aspect >= 1 ? PREVIEW_LONG : PREVIEW_LONG * aspect))
  const dstH = Math.max(180, Math.round(aspect >= 1 ? PREVIEW_LONG / aspect : PREVIEW_LONG))

  const H = computeInverseHomography(dstW, dstH, srcQuad)
  const srcData = srcCtx.getImageData(0, 0, sw, sh).data
  const outCanvas = document.createElement('canvas')
  outCanvas.width = dstW
  outCanvas.height = dstH
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true })
  if (!outCtx) return sourceCanvas.toDataURL('image/jpeg', 0.85)
  const outImg = outCtx.createImageData(dstW, dstH)
  const outData = outImg.data

  const h0 = H[0], h1 = H[1], h2 = H[2]
  const h3 = H[3], h4 = H[4], h5 = H[5]
  const h6 = H[6], h7 = H[7]

  for (let y = 0; y < dstH; y++) {
    const y1 = h1 * y + h2
    const y4 = h4 * y + h5
    const y7 = h7 * y + 1
    const rowOffset = y * dstW * 4
    for (let x = 0; x < dstW; x++) {
      const denom = h6 * x + y7
      const sx = (h0 * x + y1) / denom
      const sy = (h3 * x + y4) / denom
      const x0 = sx | 0
      const y0 = sy | 0
      const outIdx = rowOffset + x * 4
      if (x0 >= 0 && x0 < sw - 1 && y0 >= 0 && y0 < sh - 1) {
        const fx = sx - x0
        const fy = sy - y0
        const i00 = (y0 * sw + x0) * 4
        const i10 = i00 + 4
        const i01 = i00 + sw * 4
        const i11 = i10 + sw * 4
        const w00 = (1 - fx) * (1 - fy)
        const w10 = fx * (1 - fy)
        const w01 = (1 - fx) * fy
        const w11 = fx * fy
        outData[outIdx] = srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11
        outData[outIdx + 1] =
          srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11
        outData[outIdx + 2] =
          srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11
        outData[outIdx + 3] = 255
      } else {
        outData[outIdx] = 255
        outData[outIdx + 1] = 255
        outData[outIdx + 2] = 255
        outData[outIdx + 3] = 255
      }
    }
  }
  outCtx.putImageData(outImg, 0, 0)
  let finalCanvas = outCanvas
  if (autoOrient) {
    const turns = detectTextOrientation(outCanvas)
    if (turns) finalCanvas = rotateCanvasTimes(outCanvas, turns)
  }
  return finalCanvas.toDataURL('image/jpeg', 0.86)
}

export interface WarpedBaseDocument {
  width: number
  height: number
  rawData: Uint8ClampedArray
}

/**
 * Jalankan pelurusan perspektif (homography bicubic) + koreksi orientasi teks SEKALI SAJA.
 * Hasilnya di-cache agar perpindahan mode "Dokumen Asli" ↔ "Pertajam" berlangsung instan (0 ms)
 * tanpa mengulang homography berat di ponsel.
 */
export function warpDocumentBase(
  sourceCanvas: HTMLCanvasElement,
  quad: NormalizedQuad,
  options: { autoOrient?: boolean; forOcr?: boolean } = {}
): WarpedBaseDocument | null {
  const autoOrient = options.autoOrient ?? true
  const forOcr = options.forOcr ?? false
  const sw = sourceCanvas.width
  const sh = sourceCanvas.height
  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true })
  if (!srcCtx) return null

  // Quad tidak valid (NaN / degenerat) → pakai seluruh frame, jangan crash
  const quadValid =
    quad.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) &&
    polygonArea(quad.map((p) => ({ x: p.x * sw, y: p.y * sh }))) > sw * sh * 0.02
  const safeQuad: NormalizedQuad = quadValid
    ? quad
    : [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ]
  // Geser tiap sudut 2% ke arah pusat agar sisa tepi meja/lantai di luar kertas terpotong bersih 100%
  const qcx = (safeQuad[0].x + safeQuad[1].x + safeQuad[2].x + safeQuad[3].x) / 4
  const qcy = (safeQuad[0].y + safeQuad[1].y + safeQuad[2].y + safeQuad[3].y) / 4
  const INSET = 0.02
  const srcQuad = safeQuad.map((p) => ({
    x: (p.x + (qcx - p.x) * INSET) * sw,
    y: (p.y + (qcy - p.y) * INSET) * sh,
  })) as [Point2D, Point2D, Point2D, Point2D]

  const topW = dist(srcQuad[0], srcQuad[1])
  const botW = dist(srcQuad[3], srcQuad[2])
  const leftH = dist(srcQuad[0], srcQuad[3])
  const rightH = dist(srcQuad[1], srcQuad[2])

  // Resolusi 300 DPI A4 siap print (2000–2400 px sisi panjang): tetap super tajam HD, namun 2× lebih ringan & cepat di HP
  const aspect = estimateTrueAspect(srcQuad, sw, sh)
  const longest = Math.max(topW, botW, leftH, rightH)
  let dstW = Math.round(aspect >= 1 ? longest : longest * aspect)
  let dstH = Math.round(aspect >= 1 ? longest / aspect : longest)

  const MAX_DIM = forOcr ? 2000 : 2400
  const MIN_LONG = forOcr
    ? Math.min(1650, Math.round(longest * 1.4))
    : Math.min(2200, Math.max(1900, Math.round(longest * 2.2)))
  const longOut = Math.max(dstW, dstH)
  if (longOut > MAX_DIM || longOut < MIN_LONG) {
    const scale = (longOut > MAX_DIM ? MAX_DIM : MIN_LONG) / longOut
    dstW = Math.round(dstW * scale)
    dstH = Math.round(dstH * scale)
  }
  dstW = Math.max(240, dstW)
  dstH = Math.max(240, dstH)

  const H = computeInverseHomography(dstW, dstH, srcQuad)
  const srcImg = srcCtx.getImageData(0, 0, sw, sh)
  const srcData = srcImg.data

  const outCanvas = document.createElement('canvas')
  outCanvas.width = dstW
  outCanvas.height = dstH
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true })!
  const outImg = outCtx.createImageData(dstW, dstH)
  const outData = outImg.data

  const h0 = H[0], h1 = H[1], h2 = H[2]
  const h3 = H[3], h4 = H[4], h5 = H[5]
  const h6 = H[6], h7 = H[7]

  const wx = new Float32Array(4)
  const wy = new Float32Array(4)
  for (let y = 0; y < dstH; y++) {
    const y1 = h1 * y + h2
    const y4 = h4 * y + h5
    const y7 = h7 * y + 1
    const rowOffset = y * dstW * 4

    for (let x = 0; x < dstW; x++) {
      const denom = h6 * x + y7
      const sx = (h0 * x + y1) / denom
      const sy = (h3 * x + y4) / denom

      const x0 = Math.floor(sx)
      const y0 = Math.floor(sy)
      const outIdx = rowOffset + x * 4

      if (x0 >= 1 && x0 < sw - 2 && y0 >= 1 && y0 < sh - 2) {
        // Bicubic (Catmull-Rom) 4×4: tepi huruf jauh lebih tegas dibanding bilinear
        const fx = sx - x0
        const fy = sy - y0
        cubicWeights(fx, wx)
        cubicWeights(fy, wy)
        let r = 0
        let g = 0
        let b = 0
        for (let j = 0; j < 4; j++) {
          const rowBase = ((y0 - 1 + j) * sw + (x0 - 1)) * 4
          const wyj = wy[j]
          for (let i = 0; i < 4; i++) {
            const k = rowBase + i * 4
            const wgt = wx[i] * wyj
            r += srcData[k] * wgt
            g += srcData[k + 1] * wgt
            b += srcData[k + 2] * wgt
          }
        }
        outData[outIdx] = r
        outData[outIdx + 1] = g
        outData[outIdx + 2] = b
        outData[outIdx + 3] = 255
      } else if (x0 >= 0 && x0 < sw - 1 && y0 >= 0 && y0 < sh - 1) {
        const fx = sx - x0
        const fy = sy - y0
        const w00 = (1 - fx) * (1 - fy)
        const w10 = fx * (1 - fy)
        const w01 = (1 - fx) * fy
        const w11 = fx * fy

        const i00 = (y0 * sw + x0) * 4
        const i10 = i00 + 4
        const i01 = i00 + sw * 4
        const i11 = i10 + sw * 4

        outData[outIdx] = srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11
        outData[outIdx + 1] =
          srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11
        outData[outIdx + 2] =
          srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11
        outData[outIdx + 3] = 255
      } else {
        outData[outIdx] = 255
        outData[outIdx + 1] = 255
        outData[outIdx + 2] = 255
        outData[outIdx + 3] = 255
      }
    }
  }

  outCtx.putImageData(outImg, 0, 0)

  let finalCanvas = outCanvas
  if (autoOrient) {
    const turns = detectTextOrientation(outCanvas)
    if (turns) finalCanvas = rotateCanvasTimes(outCanvas, turns)
  }
  const fCtx = finalCanvas.getContext('2d', { willReadFrequently: true })!
  const finalImg = fCtx.getImageData(0, 0, finalCanvas.width, finalCanvas.height)
  return {
    width: finalCanvas.width,
    height: finalCanvas.height,
    rawData: new Uint8ClampedArray(finalImg.data),
  }
}

/**
 * Terapkan filter HD ('original' / 'sharpen' / 'ocr') pada dokumen yang SUDAH diluruskan.
 * Jauh lebih ringan karena tidak mengulang homography & orientasi teks.
 */
export function enhanceWarpedDocument(
  base: WarpedBaseDocument,
  mode: WarpMode = 'sharpen'
): { canvas: HTMLCanvasElement; dataUrl: string } {
  const outCanvas = document.createElement('canvas')
  outCanvas.width = base.width
  outCanvas.height = base.height
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true })!
  const outImg = outCtx.createImageData(base.width, base.height)
  outImg.data.set(base.rawData)

  if (mode === 'sharpen') {
    applyMagicPrintHd(outImg.data, base.width, base.height)
  } else if (mode === 'ocr') {
    applyCamScannerFilter(outImg.data, base.width, base.height, 'bw')
    applyUnsharpMask(outImg.data, base.width, base.height, 0.55)
  } else {
    applyOriginalHdPolish(outImg.data, base.width, base.height)
  }

  outCtx.putImageData(outImg, 0, 0)
  return {
    canvas: outCanvas,
    dataUrl: outCanvas.toDataURL('image/jpeg', 0.94),
  }
}

export function warpAndEnhanceDocument(
  sourceCanvas: HTMLCanvasElement,
  quad: NormalizedQuad,
  mode: WarpMode = 'sharpen',
  options: { autoOrient?: boolean } = {}
): { canvas: HTMLCanvasElement; dataUrl: string } {
  const base = warpDocumentBase(sourceCanvas, quad, {
    autoOrient: options.autoOrient ?? true,
    forOcr: mode === 'ocr',
  })
  if (!base) {
    return { canvas: sourceCanvas, dataUrl: sourceCanvas.toDataURL('image/jpeg', 0.93) }
  }
  return enhanceWarpedDocument(base, mode)
}

/**
 * Filter CamScanner:
 * - 'magic': Normalisasi pencahayaan lokal + kertas putih bersih + warna stempel/tanda tangan hidup
 * - 'bw': Hitam putih kontras tinggi + anti-aliasing halus untuk keterbacaan teks & OCR maksimal
 */
function applyCamScannerFilter(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  mode: 'magic' | 'bw'
): void {
  const scale = 10
  const bw = Math.max(8, Math.ceil(w / scale))
  const bh = Math.max(8, Math.ceil(h / scale))
  const bgR = new Float32Array(bw * bh)
  const bgG = new Float32Array(bw * bh)
  const bgB = new Float32Array(bw * bh)

  // Ambil sampel maksimal lokal per kanal RGB (blok 10x10) agar normalisasi cahaya
  // sekaligus menghilangkan bias kekuningan/kebiruan lampu ruangan
  for (let by = 0; by < bh; by++) {
    const sy0 = by * scale
    const sy1 = Math.min(h - 1, sy0 + scale - 1)
    for (let bx = 0; bx < bw; bx++) {
      const sx0 = bx * scale
      const sx1 = Math.min(w - 1, sx0 + scale - 1)
      let maxR = 0
      let maxG = 0
      let maxB = 0
      for (let sy = sy0; sy <= sy1; sy += 2) {
        for (let sx = sx0; sx <= sx1; sx += 2) {
          const idx = (sy * w + sx) * 4
          if (data[idx] > maxR) maxR = data[idx]
          if (data[idx + 1] > maxG) maxG = data[idx + 1]
          if (data[idx + 2] > maxB) maxB = data[idx + 2]
        }
      }
      const bi = by * bw + bx
      bgR[bi] = maxR
      bgG[bi] = maxG
      bgB[bi] = maxB
    }
  }

  // Haluskan peta pencahayaan per kanal dengan 2-pass blur
  const smoothGrid = (grid: Float32Array) => {
    const tmp = new Float32Array(bw * bh)
    for (let pass = 0; pass < 2; pass++) {
      const src = pass === 0 ? grid : tmp
      const dst = pass === 0 ? tmp : grid
      for (let y = 0; y < bh; y++) {
        for (let x = 0; x < bw; x++) {
          let sum = 0
          let cnt = 0
          for (let dy = -2; dy <= 2; dy++) {
            const yy = Math.max(0, Math.min(bh - 1, y + dy))
            for (let dx = -2; dx <= 2; dx++) {
              const xx = Math.max(0, Math.min(bw - 1, x + dx))
              sum += src[yy * bw + xx]
              cnt++
            }
          }
          dst[y * bw + x] = sum / cnt
        }
      }
    }
  }
  smoothGrid(bgR)
  smoothGrid(bgG)
  smoothGrid(bgB)

  const sampleGrid = (grid: Float32Array, bx0: number, bx1: number, by0: number, by1: number, wx: number, wy: number) =>
    Math.max(
      55,
      grid[by0 * bw + bx0] * (1 - wx) * (1 - wy) +
        grid[by0 * bw + bx1] * wx * (1 - wy) +
        grid[by1 * bw + bx0] * (1 - wx) * wy +
        grid[by1 * bw + bx1] * wx * wy
    )

  for (let y = 0; y < h; y++) {
    const fy = y / scale
    const by0 = Math.min(bh - 1, fy | 0)
    const by1 = Math.min(bh - 1, by0 + 1)
    const wy = fy - by0
    const rowOffset = y * w * 4

    for (let x = 0; x < w; x++) {
      const fx = x / scale
      const bx0 = Math.min(bw - 1, fx | 0)
      const bx1 = Math.min(bw - 1, bx0 + 1)
      const wx = fx - bx0

      const localR = sampleGrid(bgR, bx0, bx1, by0, by1, wx, wy)
      const localG = sampleGrid(bgG, bx0, bx1, by0, by1, wx, wy)
      const localB = sampleGrid(bgB, bx0, bx1, by0, by1, wx, wy)

      const idx = rowOffset + x * 4
      let nr = (data[idx] * 252) / localR
      let ng = (data[idx + 1] * 252) / localG
      let nb = (data[idx + 2] * 252) / localB

      if (mode === 'bw') {
        const luma = 0.299 * nr + 0.587 * ng + 0.114 * nb
        let v: number
        if (luma >= 205) v = 255
        else if (luma <= 110) v = Math.max(0, luma * 0.35)
        else v = ((luma - 110) / 95) * 255
        data[idx] = v
        data[idx + 1] = v
        data[idx + 2] = v
      } else {
        const luma = 0.299 * nr + 0.587 * ng + 0.114 * nb
        if (luma > 214) {
          const push = Math.min(1, (luma - 214) / 36)
          nr = nr + (255 - nr) * push * 0.92
          ng = ng + (255 - ng) * push * 0.92
          nb = nb + (255 - nb) * push * 0.92
        } else if (luma < 168) {
          // Pertajam tinta gelap sambil mempertahankan warna stempel/tanda tangan hidup
          const mean = (nr + ng + nb) / 3
          const satBoost = 1.18
          nr = (mean + (nr - mean) * satBoost) * 0.82
          ng = (mean + (ng - mean) * satBoost) * 0.82
          nb = (mean + (nb - mean) * satBoost) * 0.82
        }
        data[idx] = nr < 0 ? 0 : nr > 255 ? 255 : nr
        data[idx + 1] = ng < 0 ? 0 : ng > 255 ? 255 : ng
        data[idx + 2] = nb < 0 ? 0 : nb > 255 ? 255 : nb
      }
    }
  }
}
