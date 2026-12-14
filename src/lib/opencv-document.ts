/**
 * Integrasi OpenCV.js (WebAssembly) secara lazy-load untuk deteksi kontur dokumen
 * secara umum (CLAHE + Canny + Adaptive Threshold + approxPolyDP + minAreaRect)
 * pada berbagai kondisi meja ramai, bayangan, maupun pencahayaan di Android & iOS.
 */

export interface OpenCvPoint {
  x: number
  y: number
}

const OPENCV_CDN_URL =
  'https://cdn.jsdelivr.net/npm/@techstark/opencv-js@4.10.0-release.1/dist/opencv.js'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CvModule = any

let cvReady = false
let cvLoadingPromise: Promise<boolean> | null = null

function getGlobalCv(): CvModule | null {
  if (typeof window === 'undefined') return null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cv = (window as any).cv
  if (cv && typeof cv.Mat === 'function' && typeof cv.findContours === 'function') {
    cvReady = true
    return cv
  }
  return null
}

/** Cek sinkron apakah runtime OpenCV.js WASM sudah siap dipakai. */
export function isOpenCvReady(): boolean {
  if (cvReady && getGlobalCv()) return true
  return Boolean(getGlobalCv())
}

/**
 * Memuat OpenCV.js WASM sekali secara asinkron di latar belakang.
 * Tidak memblokir UI kamera; selama belum selesai, detektor TS bawaan tetap berjalan.
 */
export function ensureOpenCvLoaded(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(false)
  }
  if (getGlobalCv()) return Promise.resolve(true)
  if (cvLoadingPromise) return cvLoadingPromise

  cvLoadingPromise = new Promise<boolean>((resolve) => {
    const finish = (ok: boolean) => {
      cvReady = ok
      if (!ok) cvLoadingPromise = null
      resolve(ok)
    }

    const waitUntilReady = () => {
      const start = Date.now()
      const poll = () => {
        if (getGlobalCv()) {
          finish(true)
          return
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const cv = (window as any).cv
        if (cv && typeof cv.then === 'function') {
          cv.then(() => finish(Boolean(getGlobalCv()))).catch(() => finish(false))
          return
        }
        if (Date.now() - start > 15000) {
          finish(false)
          return
        }
        window.setTimeout(poll, 120)
      }
      poll()
    }

    const existing = document.querySelector<HTMLScriptElement>('script[data-opencv-js="1"]')
    if (existing) {
      waitUntilReady()
      return
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(window as any).Module = {
      onRuntimeInitialized: () => {
        finish(Boolean(getGlobalCv()))
      },
    }

    const script = document.createElement('script')
    script.src = OPENCV_CDN_URL
    script.async = true
    script.crossOrigin = 'anonymous'
    script.dataset.opencvJs = '1'
    script.onload = () => waitUntilReady()
    script.onerror = () => finish(false)
    document.head.appendChild(script)
  })

  return cvLoadingPromise
}

/**
 * Mengekstrak kandidat segi empat dokumen dari canvas memakai OpenCV.js (WASM):
 * 1) CLAHE (penyeimbang kontras adaptif tahan bayangan/lampu) + Canny + Morphological Close + approxPolyDP
 * 2) Adaptive Gaussian Threshold + approxPolyDP + minAreaRect (tahan meja terang & kontras rendah)
 * Seluruh objek Mat/MatVector dibebaskan di blok finally agar bebas kebocoran memori di iOS/Android.
 */
export function extractOpenCvQuadCandidates(canvas: HTMLCanvasElement): OpenCvPoint[][] {
  const cv = getGlobalCv()
  if (!cv) return []

  const w = canvas.width
  const h = canvas.height
  if (w < 40 || h < 40) return []

  const minArea = w * h * 0.03
  const maxArea = w * h * 0.98
  const quads: OpenCvPoint[][] = []

  const collectFromBinary = (binMat: CvModule) => {
    const contours = new cv.MatVector()
    const hierarchy = new cv.Mat()
    try {
      cv.findContours(binMat, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE)
      const count = contours.size()
      // Ambil kontur yang luasnya masuk akal, urutkan dari terbesar
      const ranked: { idx: number; area: number }[] = []
      for (let i = 0; i < count; i++) {
        const cnt = contours.get(i)
        const area = cv.contourArea(cnt)
        cnt.delete()
        if (area >= minArea && area <= maxArea) {
          ranked.push({ idx: i, area })
        }
      }
      ranked.sort((a, b) => b.area - a.area)

      for (const item of ranked.slice(0, 14)) {
        const cnt = contours.get(item.idx)
        try {
          const peri = cv.arcLength(cnt, true)
          let foundPoly = false
          for (const eps of [0.02, 0.032, 0.048]) {
            const approx = new cv.Mat()
            try {
              cv.approxPolyDP(cnt, approx, eps * peri, true)
              if (approx.rows === 4 && cv.isContourConvex(approx)) {
                const pts: OpenCvPoint[] = []
                for (let k = 0; k < 4; k++) {
                  pts.push({
                    x: approx.data32S[k * 2],
                    y: approx.data32S[k * 2 + 1],
                  })
                }
                quads.push(pts)
                foundPoly = true
                break
              }
            } finally {
              approx.delete()
            }
          }
          // Jika tepi kontur terpotong sedikit oleh bayangan/objek, tambahkan kotak pembatas miring minimum (minAreaRect)
          if (!foundPoly && typeof cv.minAreaRect === 'function' && cv.RotatedRect?.points) {
            const rRect = cv.minAreaRect(cnt)
            const vertices = cv.RotatedRect.points(rRect)
            if (Array.isArray(vertices) && vertices.length === 4) {
              quads.push(
                vertices.map((v: { x: number; y: number }) => ({
                  x: Math.max(0, Math.min(w - 1, v.x)),
                  y: Math.max(0, Math.min(h - 1, v.y)),
                }))
              )
            }
          }
        } finally {
          cnt.delete()
        }
      }
    } finally {
      contours.delete()
      hierarchy.delete()
    }
  }

  let src: CvModule = null
  let gray: CvModule = null
  let blurred: CvModule = null
  let claheOut: CvModule = null
  let edges: CvModule = null
  let closed: CvModule = null
  let adapt: CvModule = null
  let kernel: CvModule = null
  let clahe: CvModule = null

  try {
    src = cv.imread(canvas)
    gray = new cv.Mat()
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY)

    blurred = new cv.Mat()
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0)

    // Pipeline 1: CLAHE + Canny + Close (adaptif segala pencahayaan & bayangan)
    claheOut = new cv.Mat()
    if (typeof cv.createCLAHE === 'function') {
      clahe = cv.createCLAHE(2.4, new cv.Size(8, 8))
      clahe.apply(blurred, claheOut)
    } else if (typeof cv.CLAHE === 'function') {
      clahe = new cv.CLAHE(2.4, new cv.Size(8, 8))
      clahe.apply(blurred, claheOut)
    } else {
      blurred.copyTo(claheOut)
    }

    edges = new cv.Mat()
    cv.Canny(claheOut, edges, 32, 105)
    kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5))
    closed = new cv.Mat()
    cv.morphologyEx(edges, closed, cv.MORPH_CLOSE, kernel)
    collectFromBinary(closed)

    // Pipeline 2: Adaptive Threshold (tahan kontras rendah kertas putih di meja terang)
    adapt = new cv.Mat()
    cv.adaptiveThreshold(
      blurred,
      adapt,
      255,
      cv.ADAPTIVE_THRESH_GAUSSIAN_C,
      cv.THRESH_BINARY,
      21,
      5
    )
    collectFromBinary(adapt)
  } catch {
    // Abaikan error WASM lokal; detektor TS tetap berjalan
  } finally {
    src?.delete()
    gray?.delete()
    blurred?.delete()
    claheOut?.delete()
    edges?.delete()
    closed?.delete()
    adapt?.delete()
    kernel?.delete()
    clahe?.delete()
  }

  return quads
}

