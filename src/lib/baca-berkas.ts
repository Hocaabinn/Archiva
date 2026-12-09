// Khusus server: ambil teks dari PDF, memakai OCR lokal untuk halaman hasil scan.
// Dokumen tidak dikirim ke layanan luar; data bahasa OCR dibaca dari node_modules.
import path from 'path'
import { pathToFileURL } from 'url'

const MAKS_HALAMAN = 15 // batas halaman yang dibaca isinya
const LEBAR_OCR = 2000 // piksel
const LEBAR_OCR_ULANG = 2600
const MAKS_HALAMAN_ULANG = 6
const YAKIN_MIN = 55 // di bawah ini halaman dicurigai terputar
const modul = (...bagian: string[]) => path.join(process.cwd(), 'node_modules', ...bagian)

/**
 * Baca halaman satu per satu. Berhenti begitu `cukup(teks)` bernilai true,
 * supaya OCR tidak memproses halaman yang tidak diperlukan.
 * Halaman yang terbaca buruk dicoba diputar (scan menyamping / terbalik).
 * Bila `wajib(teks)` masih false, halaman awal di-OCR ulang dengan resolusi lebih tinggi.
 * Berhenti memproses halaman baru begitu `batasMs` lewat, lalu mengembalikan teks yang sudah
 * terbaca (`terpotong: true`) supaya fungsi serverless tidak kena timeout.
 */
export async function bacaTeksPdf(
  buffer: ArrayBuffer,
  cukup: (teks: string) => boolean,
  wajib: (teks: string) => boolean,
  batasMs = Infinity
): Promise<{ teks: string; jumlahHalaman: number; terpotong: boolean }> {
  const mulai = Date.now()
  let terpotong = false
  const waktuHabis = () => {
    if (Date.now() - mulai > batasMs) terpotong = true
    return terpotong
  }
  // pdfjs di Node butuh DOMMatrix / ImageData / Path2D dari @napi-rs/canvas. Dimuat eksplisit di sini
  // (bukan lewat require dinamis di dalam pdfjs) supaya paket ini ikut dikemas saat deploy ke Vercel.
  const canvasNode = await import('@napi-rs/canvas')
  const g = globalThis as Record<string, unknown>
  g.DOMMatrix ??= canvasNode.DOMMatrix
  g.ImageData ??= canvasNode.ImageData
  g.Path2D ??= canvasNode.Path2D
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(
    modul('pdfjs-dist/legacy/build/pdf.worker.min.mjs')
  ).href
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    wasmUrl: modul('pdfjs-dist/wasm') + '/',
    standardFontDataUrl: modul('pdfjs-dist/standard_fonts') + '/',
  })
  let worker: import('tesseract.js').Worker | undefined
  let teks = ''

  try {
    const pdf = await loadingTask.promise
    const ocr = async (i: number, lebar: number, putar: number) => {
      const page = await pdf.getPage(i)
      const rotation = (page.rotate + putar) % 360
      const dasar = page.getViewport({ scale: 1, rotation })
      const viewport = page.getViewport({ scale: lebar / dasar.width, rotation })
      const factory = pdf.canvasFactory as {
        create(w: number, h: number): { canvas: HTMLCanvasElement & { toBuffer(tipe: string): Buffer } }
      }
      const { canvas } = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height))
      await page.render({ canvas, viewport }).promise

      if (!worker) {
        const { createWorker } = await import('tesseract.js')
        worker = await createWorker('eng', 1, {
          langPath: modul('@tesseract.js-data/eng/4.0.0_best_int'),
          cacheMethod: 'none',
        })
      }
      const { data } = await worker.recognize(canvas.toBuffer('image/png'))
      return { teks: data.text, yakin: data.confidence, putar }
    }

    // OCR dengan arah halaman sebelumnya; bila hasilnya buruk, coba arah lain
    let arah = 0
    let arahDiketahui = false
    const arahHalaman = new Map<number, number>()
    const ocrTegak = async (i: number) => {
      let terbaik = await ocr(i, LEBAR_OCR, arah)
      // Coba arah lain hanya sampai arah scan diketahui; halaman berikutnya biasanya searah,
      // dan memutar setiap halaman yang buram memakan waktu 4x lipat.
      for (const putar of [0, 90, 180, 270]) {
        if (arahDiketahui || terbaik.yakin >= YAKIN_MIN || waktuHabis()) break
        if (putar === arah) continue
        const hasil = await ocr(i, LEBAR_OCR, putar)
        if (hasil.yakin > terbaik.yakin) terbaik = hasil
      }
      if (terbaik.yakin >= YAKIN_MIN) {
        arah = terbaik.putar
        arahDiketahui = true
      }
      arahHalaman.set(i, terbaik.putar)
      return terbaik.teks
    }

    // Putaran pertama: teks asli PDF, OCR hanya untuk halaman hasil scan
    for (let i = 1; i <= Math.min(pdf.numPages, MAKS_HALAMAN) && !cukup(teks) && !waktuHabis(); i++) {
      const content = await (await pdf.getPage(i)).getTextContent()
      let isi = content.items.map((item) => ('str' in item ? item.str : '')).join(' ')
      if (isi.trim().length < 30) isi = await ocrTegak(i)
      teks += isi + '\n'
    }

    // Putaran kedua: hanya bila data wajib belum ketemu (juga menangkap halaman yang
    // punya sedikit teks tempelan sehingga tadi tidak di-OCR)
    for (let i = 1; i <= Math.min(pdf.numPages, MAKS_HALAMAN_ULANG) && !wajib(teks) && !waktuHabis(); i++) {
      teks += (await ocr(i, LEBAR_OCR_ULANG, arahHalaman.get(i) ?? arah)).teks + '\n'
    }
    return { teks, jumlahHalaman: pdf.numPages, terpotong }
  } finally {
    await worker?.terminate()
    await loadingTask.destroy()
  }
}

const LEBAR_OCR_CEPAT = 1500 // cukup tajam untuk angka 10 digit, 2x lebih cepat di CPU serverless

/**
 * Ekstraksi bertahap anti-timeout untuk lingkungan serverless (Vercel):
 * - mode 'teks': hanya baca teks asli PDF (tanpa OCR, selesai < 1 detik) + daftar halaman scan.
 * - mode 'ocr' : hanya OCR 1 halaman tertentu pada resolusi 1500px (selesai 2-6 detik, aman dari 504).
 */
export async function bacaHalamanPdf(
  buffer: ArrayBuffer,
  opsi: { mode: 'teks' | 'ocr'; halaman?: number; arah?: number; batasMs?: number }
): Promise<{
  teks: string
  jumlahHalaman: number
  halamanScan: number[]
  arah: number
  terpotong: boolean
}> {
  const mulai = Date.now()
  const batasMs = opsi.batasMs ?? 7_500
  let terpotong = false
  const waktuHabis = () => {
    if (Date.now() - mulai > batasMs) terpotong = true
    return terpotong
  }

  const canvasNode = await import('@napi-rs/canvas')
  const g = globalThis as Record<string, unknown>
  g.DOMMatrix ??= canvasNode.DOMMatrix
  g.ImageData ??= canvasNode.ImageData
  g.Path2D ??= canvasNode.Path2D

  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(
    modul('pdfjs-dist/legacy/build/pdf.worker.min.mjs')
  ).href

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    wasmUrl: modul('pdfjs-dist/wasm') + '/',
    standardFontDataUrl: modul('pdfjs-dist/standard_fonts') + '/',
  })

  let worker: import('tesseract.js').Worker | undefined
  try {
    const pdf = await loadingTask.promise

    if (opsi.mode === 'teks') {
      let teks = ''
      const halamanScan: number[] = []
      const batasHal = Math.min(pdf.numPages, MAKS_HALAMAN)
      for (let i = 1; i <= batasHal; i++) {
        const content = await (await pdf.getPage(i)).getTextContent()
        const isi = content.items.map((item) => ('str' in item ? item.str : '')).join(' ')
        if (isi.trim().length < 30) {
          halamanScan.push(i)
        } else {
          teks += isi + '\n'
        }
      }
      return { teks, jumlahHalaman: pdf.numPages, halamanScan, arah: 0, terpotong: false }
    }

    // mode 'ocr': proses tepat 1 halaman
    const hal = Math.min(Math.max(1, opsi.halaman ?? 1), pdf.numPages)
    const arahAwal = opsi.arah ?? 0

    const jalankanOcr = async (putar: number) => {
      const page = await pdf.getPage(hal)
      const rotation = (page.rotate + putar) % 360
      const dasar = page.getViewport({ scale: 1, rotation })
      const viewport = page.getViewport({ scale: LEBAR_OCR_CEPAT / dasar.width, rotation })
      const factory = pdf.canvasFactory as {
        create(w: number, h: number): { canvas: HTMLCanvasElement & { toBuffer(tipe: string): Buffer } }
      }
      const { canvas } = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height))
      await page.render({ canvas, viewport }).promise

      if (!worker) {
        const { createWorker } = await import('tesseract.js')
        worker = await createWorker('eng', 1, {
          langPath: modul('@tesseract.js-data/eng/4.0.0_best_int'),
          cacheMethod: 'none',
        })
      }
      const { data } = await worker.recognize(canvas.toBuffer('image/png'))
      return { teks: data.text, yakin: data.confidence, putar }
    }

    let terbaik = await jalankanOcr(arahAwal)
    if (opsi.arah === undefined && terbaik.yakin < YAKIN_MIN) {
      for (const putar of [90, 270, 180]) {
        if (terbaik.yakin >= YAKIN_MIN || waktuHabis()) break
        if (putar === arahAwal) continue
        const hasil = await jalankanOcr(putar)
        if (hasil.yakin > terbaik.yakin) terbaik = hasil
      }
    }

    return {
      teks: terbaik.teks,
      jumlahHalaman: pdf.numPages,
      halamanScan: [],
      arah: terbaik.putar,
      terpotong,
    }
  } finally {
    await worker?.terminate()
    await loadingTask.destroy()
  }
}
