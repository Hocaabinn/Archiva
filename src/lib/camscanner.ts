/**
 * CamScanner-style client-side document detection, perspective warp (homography),
 * and image enhancement (Magic Color / B&W / Original) using pure TypeScript + Canvas.
 *
 * Sensor menggunakan pendekatan hibrid:
 * 1) Quantized Hough Transform untuk mengunci 4 garis lurus tepi kertas (tahan benda asing & meja terang)
 * 2) Adaptive Local Threshold + Connected Component (tahan bayangan ruangan tidak merata)
 * Hasil tangkapan mendukung ImageCapture (sensor penuh kamera) + Unsharp Mask + Normalisasi Cahaya.
 */

export interface Point2D {
  x: number
  y: number
}

/** 4 sudut dokumen berurutan: Top-Left, Top-Right, Bottom-Right, Bottom-Left (koordinat ternormalisasi 0..1) */
export type NormalizedQuad = [Point2D, Point2D, Point2D, Point2D]

export type ScanEnhanceMode = 'magic' | 'bw' | 'original'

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
      width: { min: 1280, ideal: 1920, max: 3840 },
      height: { min: 720, ideal: 1080, max: 2160 },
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
    return false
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
    return false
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
  stream: MediaStream | null
): Promise<HTMLCanvasElement | null> {
  if (!video || video.readyState < 2 || video.videoWidth === 0) return null

  const MAX_CAPTURE_DIM = 2400

  // Coba ImageCapture.takePhoto() untuk kualitas ISP hardware penuh
  const track = stream?.getVideoTracks()[0]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ImageCaptureCtor = typeof window !== 'undefined' ? (window as any).ImageCapture : undefined
  if (track && ImageCaptureCtor) {
    try {
      const imageCapture = new ImageCaptureCtor(track)
      const blob: Blob = await imageCapture.takePhoto()
      const bitmap = await createImageBitmap(blob)
      let w = bitmap.width
      let h = bitmap.height
      if (w > MAX_CAPTURE_DIM || h > MAX_CAPTURE_DIM) {
        const s = MAX_CAPTURE_DIM / Math.max(w, h)
        w = Math.round(w * s)
        h = Math.round(h * s)
      }
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, w, h)
        bitmap.close()
        return canvas
      }
      bitmap.close()
    } catch {
      // Fallback ke video frame jika browser/perangkat menolak takePhoto()
    }
  }

  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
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

const DETECT_WIDTH = 320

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

function simplifyHullToQuad(hull: Point2D[]): Point2D[] | null {
  if (hull.length < 4) return null
  if (hull.length === 4) return hull

  const pts = [...hull]
  while (pts.length > 4) {
    let minArea = Infinity
    let minIdx = -1
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i - 1 + pts.length) % pts.length]
      const curr = pts[i]
      const next = pts[(i + 1) % pts.length]
      const triArea = Math.abs(
        (prev.x * (curr.y - next.y) + curr.x * (next.y - prev.y) + next.x * (prev.y - curr.y)) * 0.5
      )
      if (triArea < minArea) {
        minArea = triArea
        minIdx = i
      }
    }
    if (minIdx === -1) break
    pts.splice(minIdx, 1)
  }
  return pts.length === 4 ? pts : null
}

// Precomputed trig tables for fast Hough Transform (90 angle bins = 2 deg step)
const HOUGH_THETA_BINS = 90
const COS_TABLE = new Float32Array(HOUGH_THETA_BINS)
const SIN_TABLE = new Float32Array(HOUGH_THETA_BINS)
for (let t = 0; t < HOUGH_THETA_BINS; t++) {
  const rad = (t * Math.PI) / HOUGH_THETA_BINS
  COS_TABLE[t] = Math.cos(rad)
  SIN_TABLE[t] = Math.sin(rad)
}

interface HoughLine {
  thetaIdx: number
  theta: number
  rho: number
  votes: number
}

function intersectHoughLines(l1: HoughLine, l2: HoughLine): Point2D | null {
  const c1 = Math.cos(l1.theta)
  const s1 = Math.sin(l1.theta)
  const c2 = Math.cos(l2.theta)
  const s2 = Math.sin(l2.theta)
  const det = c1 * s2 - s1 * c2
  if (Math.abs(det) < 0.25) return null // terlalu sejajar (< ~14 deg)
  return {
    x: (l1.rho * s2 - l2.rho * s1) / det,
    y: (c1 * l2.rho - c2 * l1.rho) / det,
  }
}

/**
 * Generator A: Cari kandidat persegi panjang dokumen dari perpotongan garis lurus Hough.
 * Sangat akurat mengabaikan benda asing kecil/melengkung (pulpen, kabel, gelas, tangan)
 * dan tetap bekerja walau kertas berada di atas meja terang.
 */
function findHoughQuadCandidates(
  grad: Float32Array,
  edgeThresh: number,
  w: number,
  h: number
): Point2D[][] {
  const diag = Math.ceil(Math.hypot(w, h))
  const rhoStep = 3
  const numRhos = Math.ceil((2 * diag) / rhoStep) + 1
  const acc = new Uint16Array(HOUGH_THETA_BINS * numRhos)

  // Vote hanya pada piksel tepi kuat (stride 1 di tengah, abaikan 3px pinggir frame)
  for (let y = 3; y < h - 3; y++) {
    const row = y * w
    for (let x = 3; x < w - 3; x++) {
      if (grad[row + x] < edgeThresh) continue
      for (let t = 0; t < HOUGH_THETA_BINS; t++) {
        const rho = x * COS_TABLE[t] + y * SIN_TABLE[t]
        const rIdx = Math.round((rho + diag) / rhoStep)
        if (rIdx >= 0 && rIdx < numRhos) {
          acc[t * numRhos + rIdx]++
        }
      }
    }
  }

  // Non-Maximum Suppression pada accumulator Hough
  const minVotes = Math.round(Math.min(w, h) * 0.22)
  const peaks: HoughLine[] = []

  for (let t = 0; t < HOUGH_THETA_BINS; t++) {
    for (let r = 2; r < numRhos - 2; r++) {
      const v = acc[t * numRhos + r]
      if (v < minVotes) continue

      let isMax = true
      for (let dt = -3; dt <= 3 && isMax; dt++) {
        const tt = (t + dt + HOUGH_THETA_BINS) % HOUGH_THETA_BINS
        for (let dr = -4; dr <= 4; dr++) {
          if (dt === 0 && dr === 0) continue
          const rr = r + dr
          if (rr >= 0 && rr < numRhos && acc[tt * numRhos + rr] > v) {
            isMax = false
            break
          }
        }
      }
      if (isMax) {
        peaks.push({
          thetaIdx: t,
          theta: (t * Math.PI) / HOUGH_THETA_BINS,
          rho: r * rhoStep - diag,
          votes: v,
        })
      }
    }
  }

  if (peaks.length < 4) return []
  peaks.sort((a, b) => b.votes - a.votes)
  const topLines = peaks.slice(0, 14)

  // Kelompokkan garis menjadi pasangan yang hampir sejajar, lalu pasangkan dengan pasangan ortogonal
  const candidates: Point2D[][] = []
  const minParallelGap = Math.min(w, h) * 0.2

  const pairs: [HoughLine, HoughLine][] = []
  for (let i = 0; i < topLines.length; i++) {
    for (let j = i + 1; j < topLines.length; j++) {
      const l1 = topLines[i]
      const l2 = topLines[j]
      let angleDiff = Math.abs(l1.thetaIdx - l2.thetaIdx) * 2
      if (angleDiff > 90) angleDiff = 180 - angleDiff
      if (angleDiff > 18) continue // harus hampir sejajar

      // Cek jarak antar dua garis sejajar
      const sameDir = Math.abs(l1.theta - l2.theta) < 0.35
      const gap = sameDir ? Math.abs(l1.rho - l2.rho) : Math.abs(l1.rho + l2.rho)
      if (gap < minParallelGap) continue
      pairs.push([l1, l2])
    }
  }

  for (let p1 = 0; p1 < Math.min(pairs.length, 10); p1++) {
    for (let p2 = p1 + 1; p2 < Math.min(pairs.length, 10); p2++) {
      const [a1, a2] = pairs[p1]
      const [b1, b2] = pairs[p2]

      let orthoDiff = Math.abs(a1.thetaIdx - b1.thetaIdx) * 2
      if (orthoDiff > 90) orthoDiff = 180 - orthoDiff
      if (orthoDiff < 55) continue // dua pasang garis harus mendekati tegak lurus (55..90 deg)

      const c1 = intersectHoughLines(a1, b1)
      const c2 = intersectHoughLines(a1, b2)
      const c3 = intersectHoughLines(a2, b2)
      const c4 = intersectHoughLines(a2, b1)
      if (!c1 || !c2 || !c3 || !c4) continue

      // Izinkan sudut sedikit keluar frame (-15..w+15) tapi jaga tetap masuk akal
      const pts = [c1, c2, c3, c4]
      const inBounds = pts.every(
        (p) => p.x >= -w * 0.08 && p.x <= w * 1.08 && p.y >= -h * 0.08 && p.y <= h * 1.08
      )
      if (!inBounds) continue

      // Clamp ke [0..w, 0..h]
      candidates.push(
        pts.map((p) => ({
          x: Math.max(0, Math.min(w - 1, p.x)),
          y: Math.max(0, Math.min(h - 1, p.y)),
        }))
      )
    }
  }

  return candidates
}

/**
 * Generator B: Adaptive paper region + BFS + Convex Hull (tahan bayangan tidak merata)
 */
function findAdaptiveRegionCandidates(
  blurred: Float32Array,
  sat: Uint8Array,
  grad: Float32Array,
  edgeThresh: number,
  w: number,
  h: number
): Point2D[][] {
  const totalPixels = w * h

  // Integral image untuk rata-rata lokal 29x29 (tahan bayangan ruangan)
  const integral = new Float32Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) {
    let rowSum = 0
    const rowOff = y * w
    const intOff = (y + 1) * (w + 1)
    const prevOff = y * (w + 1)
    for (let x = 0; x < w; x++) {
      rowSum += blurred[rowOff + x]
      integral[intOff + x + 1] = integral[prevOff + x + 1] + rowSum
    }
  }

  const r = 14
  const paperMask = new Uint8Array(totalPixels)
  for (let y = 2; y < h - 2; y++) {
    const y0 = Math.max(0, y - r)
    const y1 = Math.min(h - 1, y + r)
    const row = y * w
    for (let x = 2; x < w - 2; x++) {
      const i = row + x
      if (grad[i] > edgeThresh * 1.15 || sat[i] > 88) continue
      const x0 = Math.max(0, x - r)
      const x1 = Math.min(w - 1, x + r)
      const count = (x1 - x0 + 1) * (y1 - y0 + 1)
      const localSum =
        integral[(y1 + 1) * (w + 1) + (x1 + 1)] -
        integral[y0 * (w + 1) + (x1 + 1)] -
        integral[(y1 + 1) * (w + 1) + x0] +
        integral[y0 * (w + 1) + x0]
      const localMean = localSum / count
      if (blurred[i] >= localMean * 0.94 && blurred[i] >= 75) {
        paperMask[i] = 1
      }
    }
  }

  const visited = new Uint8Array(totalPixels)
  const queue = new Int32Array(totalPixels)
  const candidates: Point2D[][] = []
  const minRegionPixels = Math.round(totalPixels * 0.1)

  for (let y = 4; y < h - 4; y += 2) {
    for (let x = 4; x < w - 4; x += 2) {
      const start = y * w + x
      if (paperMask[start] === 0 || visited[start] === 1) continue

      let head = 0
      let tail = 0
      queue[tail++] = start
      visited[start] = 1

      const boundaryPts: Point2D[] = []
      let count = 0

      while (head < tail) {
        const curr = queue[head++]
        count++
        const cx = curr % w
        const cy = (curr - cx) / w

        let isBoundary = false
        const neighbors = [
          cx > 1 ? curr - 1 : -1,
          cx < w - 2 ? curr + 1 : -1,
          cy > 1 ? curr - w : -1,
          cy < h - 2 ? curr + w : -1,
        ]

        for (const nb of neighbors) {
          if (nb >= 0 && paperMask[nb]) {
            if (!visited[nb]) {
              visited[nb] = 1
              queue[tail++] = nb
            }
          } else {
            isBoundary = true
          }
        }

        if (isBoundary && (cx + cy) % 2 === 0) {
          boundaryPts.push({ x: cx, y: cy })
        }
      }

      if (count >= minRegionPixels && boundaryPts.length >= 16) {
        const hull = convexHull(boundaryPts)
        const quadPts = simplifyHullToQuad(hull)
        if (quadPts) candidates.push(quadPts)
      }
    }
  }

  return candidates
}

/**
 * Mendeteksi persegi panjang dokumen dari frame video saat ini menggunakan sensor hibrid.
 */
export function detectDocumentQuad(video: HTMLVideoElement): QuadDetectionResult {
  if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return { quad: null, confidence: 0, areaRatio: 0 }
  }

  const w = DETECT_WIDTH
  const h = Math.max(120, Math.round((video.videoHeight / video.videoWidth) * w))
  const ctx = getDetectContext(w, h)
  if (!ctx) return { quad: null, confidence: 0, areaRatio: 0 }

  ctx.drawImage(video, 0, 0, w, h)
  const imgData = ctx.getImageData(0, 0, w, h)
  const data = imgData.data
  const totalPixels = w * h

  const gray = new Float32Array(totalPixels)
  const sat = new Uint8Array(totalPixels)

  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4
    const r = data[idx]
    const g = data[idx + 1]
    const b = data[idx + 2]
    gray[i] = 0.299 * r + 0.587 * g + 0.114 * b
    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b
    sat[i] = maxC > 0 ? Math.round(((maxC - minC) * 255) / maxC) : 0
  }

  // 3x3 Gaussian blur
  const blurred = new Float32Array(totalPixels)
  for (let y = 1; y < h - 1; y++) {
    const row = y * w
    for (let x = 1; x < w - 1; x++) {
      const i = row + x
      blurred[i] =
        (gray[i - w - 1] +
          2 * gray[i - w] +
          gray[i - w + 1] +
          2 * gray[i - 1] +
          4 * gray[i] +
          2 * gray[i + 1] +
          gray[i + w - 1] +
          2 * gray[i + w] +
          gray[i + w + 1]) /
        16
    }
  }

  // Sobel gradient
  const grad = new Float32Array(totalPixels)
  let gradSum = 0
  for (let y = 1; y < h - 1; y++) {
    const row = y * w
    for (let x = 1; x < w - 1; x++) {
      const i = row + x
      const gx =
        -blurred[i - w - 1] +
        blurred[i - w + 1] -
        2 * blurred[i - 1] +
        2 * blurred[i + 1] -
        blurred[i + w - 1] +
        blurred[i + w + 1]
      const gy =
        -blurred[i - w - 1] -
        2 * blurred[i - w] -
        blurred[i - w + 1] +
        blurred[i + w - 1] +
        2 * blurred[i + w] +
        blurred[i + w + 1]
      const mag = Math.hypot(gx, gy)
      grad[i] = mag
      gradSum += mag
    }
  }
  const meanGrad = gradSum / totalPixels
  const edgeThresh = Math.max(34, meanGrad * 1.95)

  // Gabungkan kandidat dari Hough Lines (presisi garis lurus) + Adaptive Region (tahan bayangan)
  const houghCandidates = findHoughQuadCandidates(grad, edgeThresh, w, h)
  const regionCandidates = findAdaptiveRegionCandidates(blurred, sat, grad, edgeThresh, w, h)
  const allCandidates = [...houghCandidates, ...regionCandidates]

  let bestQuad: NormalizedQuad | null = null
  let bestScore = 0
  let bestAreaRatio = 0

  for (const rawPts of allCandidates) {
    const ordered = orderQuadPoints(rawPts)
    if (!isConvexQuad(ordered)) continue

    const area = polygonArea(ordered)
    const areaRatio = area / totalPixels
    if (areaRatio < 0.12 || areaRatio > 0.93) continue

    let anglePenalty = 0
    let validAngles = true
    for (let i = 0; i < 4; i++) {
      const a = angleDeg(ordered[(i + 3) % 4], ordered[i], ordered[(i + 1) % 4])
      if (a < 50 || a > 130) {
        validAngles = false
        break
      }
      anglePenalty += Math.abs(90 - a) / 40
    }
    if (!validAngles) continue

    const topW = dist(ordered[0], ordered[1])
    const botW = dist(ordered[3], ordered[2])
    const leftH = dist(ordered[0], ordered[3])
    const rightH = dist(ordered[1], ordered[2])
    const minSide = Math.min(topW, botW, leftH, rightH)
    const maxSide = Math.max(topW, botW, leftH, rightH)
    if (minSide < w * 0.2 || maxSide / Math.max(1, minSide) > 2.6) continue

    // Cek dukungan gradien tepi pada MASING-MASING dari 4 sisi (wajib keempat sisi punya tepi jelas)
    let minEdgeSupport = 1
    let totalEdgeHits = 0
    const samplesPerEdge = 14
    const totalSamplesPerEdge = samplesPerEdge - 1

    for (let e = 0; e < 4; e++) {
      const p1 = ordered[e]
      const p2 = ordered[(e + 1) % 4]
      let edgeHits = 0
      for (let s = 1; s < samplesPerEdge; s++) {
        const t = s / samplesPerEdge
        const sx = Math.round(p1.x + (p2.x - p1.x) * t)
        const sy = Math.round(p1.y + (p2.y - p1.y) * t)
        let localMax = 0
        for (let dy = -2; dy <= 2; dy++) {
          const yy = sy + dy
          if (yy < 1 || yy >= h - 1) continue
          for (let dx = -2; dx <= 2; dx++) {
            const xx = sx + dx
            if (xx < 1 || xx >= w - 1) continue
            const g = grad[yy * w + xx]
            if (g > localMax) localMax = g
          }
        }
        if (localMax > edgeThresh * 0.7) {
          edgeHits++
        }
      }
      const ratio = edgeHits / totalSamplesPerEdge
      if (ratio < minEdgeSupport) minEdgeSupport = ratio
      totalEdgeHits += edgeHits
    }

    const avgEdgeSupport = totalEdgeHits / (4 * totalSamplesPerEdge)
    if (minEdgeSupport < 0.25 || avgEdgeSupport < 0.36) continue

    // Cek kontras kertas di dalam quad vs bingkai luar quad (membedakan kertas dari meja/lantai)
    const cx = (ordered[0].x + ordered[1].x + ordered[2].x + ordered[3].x) / 4
    const cy = (ordered[0].y + ordered[1].y + ordered[2].y + ordered[3].y) / 4

    let insideSatSum = 0
    let insideGraySum = 0
    let insideCnt = 0
    for (let gy = 0.2; gy <= 0.8; gy += 0.2) {
      for (let gx = 0.2; gx <= 0.8; gx += 0.2) {
        const px = Math.round(
          (1 - gy) * ((1 - gx) * ordered[0].x + gx * ordered[1].x) +
            gy * ((1 - gx) * ordered[3].x + gx * ordered[2].x)
        )
        const py = Math.round(
          (1 - gy) * ((1 - gx) * ordered[0].y + gx * ordered[1].y) +
            gy * ((1 - gx) * ordered[3].y + gx * ordered[2].y)
        )
        if (px >= 0 && px < w && py >= 0 && py < h) {
          const idx = py * w + px
          insideSatSum += sat[idx]
          insideGraySum += blurred[idx]
          insideCnt++
        }
      }
    }
    const meanInsideSat = insideCnt > 0 ? insideSatSum / insideCnt : 255
    const meanInsideGray = insideCnt > 0 ? insideGraySum / insideCnt : 0
    // Kertas dokumen umumnya saturasi rendah (< 75)
    const paperScore = meanInsideSat < 65 ? 1 : Math.max(0, 1 - (meanInsideSat - 65) / 80)
    const brightBonus = meanInsideGray > 110 ? 1 : meanInsideGray / 110

    const centerDist = Math.hypot(cx / w - 0.5, cy / h - 0.5)
    const centerScore = Math.max(0, 1 - centerDist * 1.4)
    const rectScore = Math.max(0, 1 - anglePenalty * 0.25)
    const areaScore = Math.min(1, areaRatio / 0.45)

    const totalScore =
      avgEdgeSupport * 0.38 +
      minEdgeSupport * 0.14 +
      rectScore * 0.2 +
      paperScore * 0.12 * brightBonus +
      areaScore * 0.08 +
      centerScore * 0.08

    if (totalScore > bestScore) {
      bestScore = totalScore
      bestAreaRatio = areaRatio
      bestQuad = [
        { x: ordered[0].x / w, y: ordered[0].y / h },
        { x: ordered[1].x / w, y: ordered[1].y / h },
        { x: ordered[2].x / w, y: ordered[2].y / h },
        { x: ordered[3].x / w, y: ordered[3].y / h },
      ]
    }
  }

  return {
    quad: bestQuad,
    confidence: Math.min(1, bestScore),
    areaRatio: bestAreaRatio,
  }
}

/**
 * Penstabil koordinat 4 sudut antar frame (Exponential Moving Average)
 */
export class QuadTracker {
  private smoothed: NormalizedQuad | null = null
  private stableCount = 0
  private missedCount = 0

  public update(detection: QuadDetectionResult): {
    quad: NormalizedQuad | null
    stableFrames: number
    isLocked: boolean
  } {
    if (!detection.quad || detection.confidence < 0.48) {
      this.missedCount++
      if (this.missedCount > 4) {
        this.smoothed = null
        this.stableCount = 0
      }
      return {
        quad: this.smoothed,
        stableFrames: this.stableCount,
        isLocked: this.stableCount >= 4,
      }
    }

    this.missedCount = 0
    const next = detection.quad

    if (!this.smoothed) {
      this.smoothed = next
      this.stableCount = 1
    } else {
      let maxDelta = 0
      for (let i = 0; i < 4; i++) {
        const d = Math.hypot(next[i].x - this.smoothed[i].x, next[i].y - this.smoothed[i].y)
        if (d > maxDelta) maxDelta = d
      }

      if (maxDelta > 0.22) {
        this.smoothed = next
        this.stableCount = 1
      } else {
        const alpha = maxDelta < 0.025 ? 0.26 : 0.44
        this.smoothed = [
          {
            x: this.smoothed[0].x + (next[0].x - this.smoothed[0].x) * alpha,
            y: this.smoothed[0].y + (next[0].y - this.smoothed[0].y) * alpha,
          },
          {
            x: this.smoothed[1].x + (next[1].x - this.smoothed[1].x) * alpha,
            y: this.smoothed[1].y + (next[1].y - this.smoothed[1].y) * alpha,
          },
          {
            x: this.smoothed[2].x + (next[2].x - this.smoothed[2].x) * alpha,
            y: this.smoothed[2].y + (next[2].y - this.smoothed[2].y) * alpha,
          },
          {
            x: this.smoothed[3].x + (next[3].x - this.smoothed[3].x) * alpha,
            y: this.smoothed[3].y + (next[3].y - this.smoothed[3].y) * alpha,
          },
        ]
        this.stableCount = maxDelta < 0.04 ? this.stableCount + 1 : Math.max(1, this.stableCount - 1)
      }
    }

    return {
      quad: this.smoothed,
      stableFrames: this.stableCount,
      isLocked: this.stableCount >= 4,
    }
  }

  public reset(): void {
    this.smoothed = null
    this.stableCount = 0
    this.missedCount = 0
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

/**
 * Meluruskan perspektif dokumen berdasarkan 4 sudut ternormalisasi,
 * lalu menerapkan filter penyempurna CamScanner ('magic' | 'bw' | 'original').
 */
export function warpAndEnhanceDocument(
  sourceCanvas: HTMLCanvasElement,
  quad: NormalizedQuad,
  mode: ScanEnhanceMode = 'magic'
): { canvas: HTMLCanvasElement; dataUrl: string } {
  const sw = sourceCanvas.width
  const sh = sourceCanvas.height
  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true })
  if (!srcCtx) {
    return { canvas: sourceCanvas, dataUrl: sourceCanvas.toDataURL('image/jpeg', 0.93) }
  }

  const srcQuad: [Point2D, Point2D, Point2D, Point2D] = [
    { x: quad[0].x * sw, y: quad[0].y * sh },
    { x: quad[1].x * sw, y: quad[1].y * sh },
    { x: quad[2].x * sw, y: quad[2].y * sh },
    { x: quad[3].x * sw, y: quad[3].y * sh },
  ]

  const topW = dist(srcQuad[0], srcQuad[1])
  const botW = dist(srcQuad[3], srcQuad[2])
  const leftH = dist(srcQuad[0], srcQuad[3])
  const rightH = dist(srcQuad[1], srcQuad[2])

  let dstW = Math.round(Math.max(topW, botW))
  let dstH = Math.round(Math.max(leftH, rightH))

  const MAX_DIM = 2200
  if (dstW > MAX_DIM || dstH > MAX_DIM) {
    const scale = MAX_DIM / Math.max(dstW, dstH)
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

  if (mode !== 'original') {
    applyCamScannerFilter(outData, dstW, dstH, mode)
    applyUnsharpMask(outData, dstW, dstH, mode === 'bw' ? 0.55 : 0.42)
  } else {
    applyUnsharpMask(outData, dstW, dstH, 0.28)
  }

  outCtx.putImageData(outImg, 0, 0)
  return {
    canvas: outCanvas,
    dataUrl: outCanvas.toDataURL('image/jpeg', 0.93),
  }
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
  const bg = new Float32Array(bw * bh)

  // Ambil sampel maksimal lokal per blok 10x10 agar teks tidak menurunkan estimasi warna kertas
  for (let by = 0; by < bh; by++) {
    const sy0 = by * scale
    const sy1 = Math.min(h - 1, sy0 + scale - 1)
    for (let bx = 0; bx < bw; bx++) {
      const sx0 = bx * scale
      const sx1 = Math.min(w - 1, sx0 + scale - 1)
      let blockMax = 0
      for (let sy = sy0; sy <= sy1; sy += 2) {
        for (let sx = sx0; sx <= sx1; sx += 2) {
          const idx = (sy * w + sx) * 4
          const luma = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]
          if (luma > blockMax) blockMax = luma
        }
      }
      bg[by * bw + bx] = blockMax
    }
  }

  // Haluskan peta pencahayaan dengan 2-pass blur
  const bgSmooth = new Float32Array(bw * bh)
  for (let pass = 0; pass < 2; pass++) {
    const src = pass === 0 ? bg : bgSmooth
    const dst = pass === 0 ? bgSmooth : bg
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

      // Bilinear interpolation dari peta pencahayaan kertas lokal (menghilangkan efek kotak-kotak)
      const p00 = bg[by0 * bw + bx0]
      const p10 = bg[by0 * bw + bx1]
      const p01 = bg[by1 * bw + bx0]
      const p11 = bg[by1 * bw + bx1]
      const localPaper = Math.max(
        55,
        p00 * (1 - wx) * (1 - wy) + p10 * wx * (1 - wy) + p01 * (1 - wx) * wy + p11 * wx * wy
      )

      const idx = rowOffset + x * 4
      const r = data[idx]
      const g = data[idx + 1]
      const b = data[idx + 2]

      const gain = 250 / localPaper
      let nr = r * gain
      let ng = g * gain
      let nb = b * gain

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
        if (luma > 212) {
          const push = Math.min(1, (luma - 212) / 38)
          nr = nr + (255 - nr) * push * 0.9
          ng = ng + (255 - ng) * push * 0.9
          nb = nb + (255 - nb) * push * 0.9
        } else if (luma < 165) {
          // Pertajam tinta gelap sambil mempertahankan warna stempel/tanda tangan
          const mean = (nr + ng + nb) / 3
          const satBoost = 1.15
          nr = (mean + (nr - mean) * satBoost) * 0.84
          ng = (mean + (ng - mean) * satBoost) * 0.84
          nb = (mean + (nb - mean) * satBoost) * 0.84
        }
        data[idx] = nr < 0 ? 0 : nr > 255 ? 255 : nr
        data[idx + 1] = ng < 0 ? 0 : ng > 255 ? 255 : ng
        data[idx + 2] = nb < 0 ? 0 : nb > 255 ? 255 : nb
      }
    }
  }
}
