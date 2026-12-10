/**
 * CamScanner-style client-side document detection, perspective warp (homography),
 * and image enhancement (Magic Color / B&W / Original) using pure TypeScript + Canvas.
 *
 * Dirancang agar tetap akurat mendeteksi kertas dokumen di ruangan yang ramai benda asing,
 * tanpa dependensi WASM eksternal atau CDN.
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
}

/**
 * Menerapkan pengaturan fokus kontinu, eksposur, dan white balance otomatis jika didukung hardware.
 */
export async function applyCameraEnhancements(
  stream: MediaStream
): Promise<CameraCapabilitiesInfo> {
  const track = stream.getVideoTracks()[0]
  if (!track || typeof track.getCapabilities !== 'function') {
    return { hasTorch: false, hasFocusMode: false, maxZoom: null }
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
    }
  } catch {
    return { hasTorch: false, hasFocusMode: false, maxZoom: null }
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

// ============================================================================
// 2. REAL-TIME DOCUMENT QUAD DETECTOR (Tahan Banyak Benda Asing)
// ============================================================================

const DETECT_WIDTH = 320

// Reusable buffers to avoid GC pressure on 10-15fps loop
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
 */
export function orderQuadPoints(pts: Point2D[]): NormalizedQuad {
  const sortedBySum = [...pts].sort((a, b) => a.x + a.y - (b.x + b.y))
  const tl = sortedBySum[0]
  const br = sortedBySum[3]

  const remaining = [sortedBySum[1], sortedBySum[2]]
  // Diff = y - x: Top-Right has smallest (y - x), Bottom-Left has largest (y - x)
  remaining.sort((a, b) => a.y - a.x - (b.y - b.x))
  const tr = remaining[0]
  const bl = remaining[1]

  return [tl, tr, br, bl]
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

/**
 * Convex Hull (Andrew's monotone chain)
 */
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

/**
 * Reduksi poligon konveks menjadi tepat 4 titik sudut paling dominan
 */
function simplifyHullToQuad(hull: Point2D[]): Point2D[] | null {
  if (hull.length < 4) return null
  if (hull.length === 4) return hull

  // Iteratively remove the vertex that causes the smallest area loss (Visvalingam-Whyatt)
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

/**
 * Mendeteksi persegi panjang dokumen dari frame video saat ini.
 * Menggabungkan:
 * 1) Masker area kertas terang + saturasi rendah (tahan benda asing berwarna)
 * 2) Gradien tepi Sobel untuk memisahkan kertas dari meja terang
 * 3) Connected-component + Convex Hull + Reduksi 4 sudut + Scoring geometris & tepi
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

  // 1. Grayscale & Saturation map
  const gray = new Float32Array(totalPixels)
  const sat = new Uint8Array(totalPixels)
  let sumGray = 0

  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4
    const r = data[idx]
    const g = data[idx + 1]
    const b = data[idx + 2]
    const luma = 0.299 * r + 0.587 * g + 0.114 * b
    gray[i] = luma
    sumGray += luma
    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b
    sat[i] = maxC > 0 ? Math.round(((maxC - minC) * 255) / maxC) : 0
  }

  // 2. 3x3 Box/Gaussian Blur untuk menekan noise & tekstur ruangan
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

  // 3. Sobel Edge Magnitude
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
  const edgeThresh = Math.max(38, meanGrad * 2.1)

  // 4. Buat 2 kandidat binary mask untuk dicari komponen terhubungnya:
  //    Mask A: Kertas terang & saturasi rendah, dipotong oleh garis tepi kuat (memisahkan kertas dari meja terang)
  //    Mask B: Komponen tepi tertutup (edge-only flood/bbox)
  const meanGray = sumGray / totalPixels
  const paperBrightThresh = Math.max(95, Math.min(185, meanGray * 1.03))

  const paperMask = new Uint8Array(totalPixels)
  for (let y = 2; y < h - 2; y++) {
    const row = y * w
    for (let x = 2; x < w - 2; x++) {
      const i = row + x
      const isPaperLike = blurred[i] >= paperBrightThresh && sat[i] < 95
      const isStrongBoundary = grad[i] > edgeThresh * 1.25
      if (isPaperLike && !isStrongBoundary) {
        paperMask[i] = 1
      }
    }
  }

  // Connected Component Analysis (BFS) pada paperMask untuk mencari kandidat region kertas terbesar
  const visited = new Uint8Array(totalPixels)
  const queue = new Int32Array(totalPixels)
  const candidates: Point2D[][] = []

  const minRegionPixels = Math.round(totalPixels * 0.08)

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
        // 4-neighbors
        const n1 = curr - 1
        const n2 = curr + 1
        const n3 = curr - w
        const n4 = curr + w

        if (cx > 1 && paperMask[n1]) {
          if (!visited[n1]) {
            visited[n1] = 1
            queue[tail++] = n1
          }
        } else {
          isBoundary = true
        }

        if (cx < w - 2 && paperMask[n2]) {
          if (!visited[n2]) {
            visited[n2] = 1
            queue[tail++] = n2
          }
        } else {
          isBoundary = true
        }

        if (cy > 1 && paperMask[n3]) {
          if (!visited[n3]) {
            visited[n3] = 1
            queue[tail++] = n3
          }
        } else {
          isBoundary = true
        }

        if (cy < h - 2 && paperMask[n4]) {
          if (!visited[n4]) {
            visited[n4] = 1
            queue[tail++] = n4
          }
        } else {
          isBoundary = true
        }

        if (isBoundary && (cx + cy) % 2 === 0) {
          boundaryPts.push({ x: cx, y: cy })
        }
      }

      if (count >= minRegionPixels && boundaryPts.length >= 16) {
        candidates.push(boundaryPts)
      }
    }
  }

  // Evaluasi setiap kandidat poligon 4 sudut
  let bestQuad: NormalizedQuad | null = null
  let bestScore = 0
  let bestAreaRatio = 0

  for (const pts of candidates) {
    const hull = convexHull(pts)
    const quadPts = simplifyHullToQuad(hull)
    if (!quadPts) continue

    const ordered = orderQuadPoints(quadPts)
    if (!isConvexQuad(ordered)) continue

    const area = polygonArea(ordered)
    const areaRatio = area / totalPixels
    if (areaRatio < 0.1 || areaRatio > 0.94) continue

    // Cek 4 sudut interior: harus masuk akal untuk proyeksi perspektif kertas (50..130 derajat)
    let anglePenalty = 0
    let validAngles = true
    for (let i = 0; i < 4; i++) {
      const a = angleDeg(ordered[(i + 3) % 4], ordered[i], ordered[(i + 1) % 4])
      if (a < 48 || a > 132) {
        validAngles = false
        break
      }
      anglePenalty += Math.abs(90 - a) / 40
    }
    if (!validAngles) continue

    // Cek rasio sisi (hindari strip terlalu tipis)
    const topW = dist(ordered[0], ordered[1])
    const botW = dist(ordered[3], ordered[2])
    const leftH = dist(ordered[0], ordered[3])
    const rightH = dist(ordered[1], ordered[2])
    const minSide = Math.min(topW, botW, leftH, rightH)
    const maxSide = Math.max(topW, botW, leftH, rightH)
    if (minSide < w * 0.18 || maxSide / Math.max(1, minSide) > 3.2) continue

    // Hitung dukungan gradien tepi di sepanjang 4 sisi quad
    let edgeHits = 0
    const samplesPerEdge = 14
    for (let e = 0; e < 4; e++) {
      const p1 = ordered[e]
      const p2 = ordered[(e + 1) % 4]
      for (let s = 1; s < samplesPerEdge; s++) {
        const t = s / samplesPerEdge
        const sx = Math.round(p1.x + (p2.x - p1.x) * t)
        const sy = Math.round(p1.y + (p2.y - p1.y) * t)
        // Cek window 3x3 di sekitar titik sisi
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
        if (localMax > edgeThresh * 0.75) {
          edgeHits++
        }
      }
    }
    const edgeSupport = edgeHits / (4 * (samplesPerEdge - 1))

    // Bonus kedekatan pusat frame (pengguna mengarahkan kamera ke dokumen)
    const cx = (ordered[0].x + ordered[1].x + ordered[2].x + ordered[3].x) / (4 * w)
    const cy = (ordered[0].y + ordered[1].y + ordered[2].y + ordered[3].y) / (4 * h)
    const centerDist = Math.hypot(cx - 0.5, cy - 0.5)
    const centerScore = Math.max(0, 1 - centerDist * 1.4)

    const rectScore = Math.max(0, 1 - anglePenalty * 0.25)
    const areaScore = Math.min(1, areaRatio / 0.45)

    const totalScore = edgeSupport * 0.42 + rectScore * 0.28 + areaScore * 0.18 + centerScore * 0.12

    if (totalScore > bestScore && edgeSupport >= 0.28) {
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
 * agar kotak deteksi CamScanner tidak bergetar.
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
    if (!detection.quad || detection.confidence < 0.42) {
      this.missedCount++
      if (this.missedCount > 5) {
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
      // Cek seberapa jauh perpindahan sudut dari frame sebelumnya
      let maxDelta = 0
      for (let i = 0; i < 4; i++) {
        const d = Math.hypot(next[i].x - this.smoothed[i].x, next[i].y - this.smoothed[i].y)
        if (d > maxDelta) maxDelta = d
      }

      if (maxDelta > 0.25) {
        // Lompatan besar: reset ke posisi baru
        this.smoothed = next
        this.stableCount = 1
      } else {
        const alpha = maxDelta < 0.03 ? 0.28 : 0.45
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
        this.stableCount = maxDelta < 0.045 ? this.stableCount + 1 : Math.max(1, this.stableCount - 1)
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
// 3. PERSPECTIVE WARP (HOMOGRAPHY) & CAMSCANNER ENHANCEMENT
// ============================================================================

/**
 * Menyelesaikan sistem persamaan linear Ax = b dengan Gaussian Elimination (partial pivoting)
 */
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

/**
 * Hitung matriks Homography 3x3 dari koordinat tujuan (persegi panjang datar)
 * ke koordinat sumber (4 sudut miring pada foto asli).
 */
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
    return { canvas: sourceCanvas, dataUrl: sourceCanvas.toDataURL('image/jpeg', 0.92) }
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

  // Jaga ukuran maksimal agar proses di browser tetap cepat (<150ms) namun tetap sangat tajam
  const MAX_DIM = 1800
  if (dstW > MAX_DIM || dstH > MAX_DIM) {
    const scale = MAX_DIM / Math.max(dstW, dstH)
    dstW = Math.round(dstW * scale)
    dstH = Math.round(dstH * scale)
  }
  dstW = Math.max(200, dstW)
  dstH = Math.max(200, dstH)

  const H = computeInverseHomography(dstW, dstH, srcQuad)
  const srcImg = srcCtx.getImageData(0, 0, sw, sh)
  const srcData = srcImg.data

  const outCanvas = document.createElement('canvas')
  outCanvas.width = dstW
  outCanvas.height = dstH
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true })!
  const outImg = outCtx.createImageData(dstW, dstH)
  const outData = outImg.data

  // Bilinear inverse perspective warp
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
        const i11 = i01 + 4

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
  }

  outCtx.putImageData(outImg, 0, 0)
  return {
    canvas: outCanvas,
    dataUrl: outCanvas.toDataURL('image/jpeg', 0.92),
  }
}

/**
 * Terapkan filter CamScanner:
 * - 'magic': Normalisasi pencahayaan lokal (menghilangkan bayangan ruangan) + kertas putih bersih + teks tajam + cap/tanda tangan tetap berwarna
 * - 'bw': Hitam putih kontras tinggi untuk teks dokumen & akurasi OCR maksimal
 */
function applyCamScannerFilter(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  mode: 'magic' | 'bw'
): void {
  // Hitung background illumination map pada resolusi 1/8 menggunakan integral image / box blur cepat
  const scale = 8
  const bw = Math.max(8, Math.ceil(w / scale))
  const bh = Math.max(8, Math.ceil(h / scale))
  const bg = new Float32Array(bw * bh)

  for (let by = 0; by < bh; by++) {
    const sy = Math.min(h - 1, by * scale + (scale >> 1))
    for (let bx = 0; bx < bw; bx++) {
      const sx = Math.min(w - 1, bx * scale + (scale >> 1))
      const idx = (sy * w + sx) * 4
      bg[by * bw + bx] = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]
    }
  }

  // Blur background map 2 pass (radius ~3 pada grid 1/8 = ~24px di gambar asli) untuk estimasi cahaya ruangan
  const bgSmooth = new Float32Array(bw * bh)
  for (let pass = 0; pass < 2; pass++) {
    const src = pass === 0 ? bg : bgSmooth
    const dst = pass === 0 ? bgSmooth : bg
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        let sum = 0
        let maxVal = 0
        let cnt = 0
        for (let dy = -3; dy <= 3; dy++) {
          const yy = Math.max(0, Math.min(bh - 1, y + dy))
          for (let dx = -3; dx <= 3; dx++) {
            const xx = Math.max(0, Math.min(bw - 1, x + dx))
            const v = src[yy * bw + xx]
            sum += v
            if (v > maxVal) maxVal = v
            cnt++
          }
        }
        // Gunakan campuran rata-rata dan max lokal agar teks gelap tidak menurunkan estimasi warna kertas
        dst[y * bw + x] = (sum / cnt) * 0.45 + maxVal * 0.55
      }
    }
  }

  // bg sekarang berisi estimasi pencahayaan kertas lokal
  for (let y = 0; y < h; y++) {
    const by = Math.min(bh - 1, (y / scale) | 0)
    const rowOffset = y * w * 4
    for (let x = 0; x < w; x++) {
      const bx = Math.min(bw - 1, (x / scale) | 0)
      const localPaper = Math.max(60, bg[by * bw + bx])
      const idx = rowOffset + x * 4

      const r = data[idx]
      const g = data[idx + 1]
      const b = data[idx + 2]

      // Normalisasi terhadap warna kertas lokal -> kertas jadi ~255, bayangan hilang
      const gain = 248 / localPaper
      let nr = r * gain
      let ng = g * gain
      let nb = b * gain

      if (mode === 'bw') {
        const luma = 0.299 * nr + 0.587 * ng + 0.114 * nb
        // S-curve kontras tajam untuk dokumen hitam-putih
        let v: number
        if (luma > 205) v = 255
        else if (luma < 115) v = Math.max(0, luma * 0.45)
        else v = ((luma - 115) / 90) * 255
        data[idx] = v
        data[idx + 1] = v
        data[idx + 2] = v
      } else {
        // Magic Color: jaga teks tetap gelap tajam, kertas putih bersih, warna stempel/tanda tangan hidup
        const luma = 0.299 * nr + 0.587 * ng + 0.114 * nb
        if (luma > 218) {
          // Area kertas: tarik ke putih bersih
          const push = (luma - 218) / 37
          nr = nr + (255 - nr) * Math.min(1, push * 0.85)
          ng = ng + (255 - ng) * Math.min(1, push * 0.85)
          nb = nb + (255 - nb) * Math.min(1, push * 0.85)
        } else if (luma < 155) {
          // Area tinta/teks: pertegas kontras tanpa merusak warna
          const darken = 0.82
          nr *= darken
          ng *= darken
          nb *= darken
        }
        data[idx] = nr < 0 ? 0 : nr > 255 ? 255 : nr
        data[idx + 1] = ng < 0 ? 0 : ng > 255 ? 255 : ng
        data[idx + 2] = nb < 0 ? 0 : nb > 255 ? 255 : nb
      }
    }
  }
}
