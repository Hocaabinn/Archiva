/**
 * Detektor sudut dokumen berbasis AI (DocAligner PP-LCNet100 + BiFPN, ONNX Runtime Web WASM).
 * Dilatih khusus untuk mengenali 4 sudut dokumen kertas pada segala latar, meja ramai,
 * bayangan, maupun pencahayaan — dan otomatis mengembalikan null (skor ~0.00) pada non-dokumen.
 */

import type { NormalizedQuad, Point2D, QuadDetectionResult } from './camscanner'
import { orderQuadPoints } from './camscanner'

const MODEL_URL = '/models/docaligner.onnx'
const ORT_WASM_DIR = '/ort/'
const INPUT_SIZE = 256
const PAD_FRAC = 0.12

export type DocAlignerState = 'idle' | 'loading' | 'ready' | 'error'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type OrtModule = any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type OrtSession = any

let ortMod: OrtModule | null = null
let session: OrtSession | null = null
let loadingPromise: Promise<boolean> | null = null
let currentState: DocAlignerState = 'idle'
let inputCanvas: HTMLCanvasElement | null = null
let inputCtx: CanvasRenderingContext2D | null = null
let inputBuffer: Float32Array | null = null

function getInputContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null
  if (!inputCanvas) {
    inputCanvas = document.createElement('canvas')
    inputCanvas.width = INPUT_SIZE
    inputCanvas.height = INPUT_SIZE
    inputCtx = inputCanvas.getContext('2d', { willReadFrequently: true })
  }
  return inputCtx
}

export function isDocAlignerReady(): boolean {
  return Boolean(session && ortMod)
}

export function getDocAlignerState(): DocAlignerState {
  return currentState
}

/**
 * Memuat runtime ONNX Runtime Web (WASM single-thread self-hosted di /ort/ agar 100% bebas CORS/CSP
 * di iPhone Safari, Chrome iOS, dan Android) serta model DocAligner (/models/docaligner.onnx, 4.5 MB).
 */
export function ensureDocAlignerLoaded(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false)
  if (session && ortMod) {
    currentState = 'ready'
    return Promise.resolve(true)
  }
  if (loadingPromise) return loadingPromise

  currentState = 'loading'
  loadingPromise = (async () => {
    try {
      const origin = window.location.origin
      const ort = await import('onnxruntime-web/wasm')
      ort.env.wasm.numThreads = 1
      ort.env.wasm.proxy = false
      ort.env.wasm.wasmPaths = {
        mjs: `${origin}${ORT_WASM_DIR}ort-wasm-simd-threaded.mjs`,
        wasm: `${origin}${ORT_WASM_DIR}ort-wasm-simd-threaded.wasm`,
      }

      const resp = await fetch(`${origin}${MODEL_URL}`, { cache: 'force-cache' })
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} saat memuat ${MODEL_URL}`)
      }
      const modelBytes = new Uint8Array(await resp.arrayBuffer())
      const sess = await ort.InferenceSession.create(modelBytes, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      })
      ortMod = ort
      session = sess
      currentState = 'ready'
      return true
    } catch (err) {
      console.warn('Gagal memuat model AI DocAligner:', err)
      loadingPromise = null
      currentState = 'error'
      return false
    }
  })()

  return loadingPromise
}

function quadArea(pts: Point2D[]): number {
  let area = 0
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    area += pts[i].x * pts[j].y - pts[j].x * pts[i].y
  }
  return Math.abs(area) * 0.5
}

function isConvex(q: Point2D[]): boolean {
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
 * Jalankan inferensi AI DocAligner pada elemen <video> atau <canvas>.
 * Mengembalikan 4 sudut ternormalisasi (0..1) jika benar-benar ada dokumen,
 * atau { quad: null, confidence: 0, areaRatio: 0 } jika tidak ada dokumen.
 */
export async function detectDocumentWithAI(
  source: HTMLVideoElement | HTMLCanvasElement,
  options: { cropZoom?: number } = {}
): Promise<QuadDetectionResult> {
  const empty: QuadDetectionResult = { quad: null, confidence: 0, areaRatio: 0 }
  if (!session || !ortMod) return empty

  const isVideo = typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement
  const rawW = isVideo ? (source as HTMLVideoElement).videoWidth : source.width
  const rawH = isVideo ? (source as HTMLVideoElement).videoHeight : source.height
  if (!rawW || !rawH) return empty
  if (isVideo && (source as HTMLVideoElement).readyState < 2) return empty

  const ctx = getInputContext()
  if (!ctx) return empty

  const cropZoom = options.cropZoom && options.cropZoom > 1.01 ? options.cropZoom : 1
  const cropW = Math.max(40, Math.round(rawW / cropZoom))
  const cropH = Math.max(40, Math.round(rawH / cropZoom))
  const cropX = Math.round((rawW - cropW) / 2)
  const cropY = Math.round((rawH - cropH) / 2)

  // Padding 12% di sekeliling gambar (standar resmi DocAligner agar sudut kertas yang dekat tepi layar tetap akurat)
  const pad = Math.round(INPUT_SIZE * PAD_FRAC)
  const inner = INPUT_SIZE - 2 * pad
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, INPUT_SIZE, INPUT_SIZE)
  ctx.drawImage(source, cropX, cropY, cropW, cropH, pad, pad, inner, inner)

  const rgba = ctx.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE).data
  const plane = INPUT_SIZE * INPUT_SIZE
  if (!inputBuffer) inputBuffer = new Float32Array(3 * plane)
  for (let i = 0; i < plane; i++) {
    const k = i * 4
    inputBuffer[i] = rgba[k] / 255
    inputBuffer[plane + i] = rgba[k + 1] / 255
    inputBuffer[2 * plane + i] = rgba[k + 2] / 255
  }

  try {
    const inputName = session.inputNames[0]
    const outputName = session.outputNames[0]
    const tensor = new ortMod.Tensor('float32', inputBuffer, [1, 3, INPUT_SIZE, INPUT_SIZE])
    const results = await session.run({ [inputName]: tensor })
    const heat = results[outputName]
    const dims = heat.dims as number[]
    const C = dims[1]
    const H = dims[2]
    const W = dims[3]
    const data = heat.data as Float32Array
    if (C < 4) return empty

    const pts: Point2D[] = []
    const scores: number[] = []
    for (let ch = 0; ch < 4; ch++) {
      const off = ch * H * W
      let maxV = -Infinity
      let maxIdx = 0
      for (let j = 0; j < H * W; j++) {
        const v = data[off + j]
        if (v > maxV) {
          maxV = v
          maxIdx = j
        }
      }
      const peakY = Math.floor(maxIdx / W)
      const peakX = maxIdx % W

      // Sub-piksel centroid 3×3 di sekitar puncak heatmap agar garis kotak biru mulus tidak goyang
      let sumW = 0
      let sumX = 0
      let sumY = 0
      for (let dy = -1; dy <= 1; dy++) {
        const yy = peakY + dy
        if (yy < 0 || yy >= H) continue
        for (let dx = -1; dx <= 1; dx++) {
          const xx = peakX + dx
          if (xx < 0 || xx >= W) continue
          const wv = Math.max(0, data[off + yy * W + xx])
          sumW += wv
          sumX += (xx + 0.5) * wv
          sumY += (yy + 0.5) * wv
        }
      }
      const hx = (sumW > 0 ? sumX / sumW : peakX + 0.5) / W
      const hy = (sumW > 0 ? sumY / sumW : peakY + 0.5) / H

      // Kembalikan dari koordinat ber-padding ke koordinat ternormalisasi (0..1) frame asli
      const nx = Math.max(0.004, Math.min(0.996, (hx * INPUT_SIZE - pad) / inner))
      const ny = Math.max(0.004, Math.min(0.996, (hy * INPUT_SIZE - pad) / inner))
      pts.push({ x: nx, y: ny })
      scores.push(Math.max(0, Math.min(1, maxV)))
    }

    const avgScore = (scores[0] + scores[1] + scores[2] + scores[3]) / 4
    const strongCorners = scores.filter((s) => s >= 0.25).length
    // Non-dokumen (meja, botol, tembok, dsb.) menghasilkan skor ~0.00–0.05; dokumen asli 0.55–0.95
    if (avgScore < 0.34 || strongCorners < 3) return empty

    const ordered = orderQuadPoints(pts)
    if (!isConvex(ordered)) return empty
    const areaRatio = quadArea(ordered)
    if (areaRatio < 0.03 || areaRatio > 0.995) return empty

    return {
      quad: ordered as NormalizedQuad,
      confidence: Math.min(1, avgScore),
      areaRatio,
    }
  } catch {
    return empty
  }
}

