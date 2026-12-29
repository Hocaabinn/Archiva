'use client'

import { parseDocMetadata, type ExtractedDocMetadata } from '@/lib/extract-doc-metadata'

const MAKS_HALAMAN_TEKS = 15
const MAKS_HALAMAN_OCR = 8
const LEBAR_OCR = 1800
const YAKIN_MIN = 55

export interface HasilBacaPdfBrowser {
  metadata: ExtractedDocMetadata
  jumlahHalaman: number
}

/**
 * Meningkatkan kontras & mengubah gambar berwarna (mis. kertas pink/kuning) menjadi grayscale
 * berkontras tinggi agar Tesseract OCR lebih akurat membaca teks dan angka.
 */
function tingkatkanKontrasOcr(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const data = imgData.data

  let minLum = 255
  let maxLum = 0
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    if (lum < minLum) minLum = lum
    if (lum > maxLum) maxLum = lum
  }

  const range = Math.max(1, maxLum - minLum)
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    let norm = ((lum - minLum) / range) * 255
    if (norm > 185) norm = 255
    else if (norm < 70) norm = Math.max(0, norm * 0.65)
    const val = Math.max(0, Math.min(255, Math.round(norm)))
    data[i] = val
    data[i + 1] = val
    data[i + 2] = val
  }

  ctx.putImageData(imgData, 0, 0)
}

function gabungFallbackNamaFile(
  meta: ExtractedDocMetadata,
  namaFile: string
): ExtractedDocMetadata {
  const dariNama = parseDocMetadata(namaFile)
  return {
    ...meta,
    tahun: meta.tahun || dariNama.tahun,
    kodePerusahaan: meta.kodePerusahaan || dariNama.kodePerusahaan,
    nomorPpl: meta.nomorPpl || dariNama.nomorPpl,
    docVoucher: meta.docVoucher || dariNama.docVoucher,
  }
}

/**
 * Membaca teks asli PDF + OCR otomatis untuk halaman scan langsung di browser user.
 * Menggunakan aset self-hosted di /tesseract/ dan /pdf.worker.min.mjs (0 CDN luar, 0 timeout Vercel).
 */
export async function bacaPdfDanOcrDiBrowser(
  file: File,
  cekBatal?: () => boolean
): Promise<HasilBacaPdfBrowser> {
  const buffer = await file.arrayBuffer()
  const pdfjs = await import('pdfjs-dist')
  if (pdfjs.GlobalWorkerOptions) {
    pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
  }

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
  })

  let worker: import('tesseract.js').Worker | undefined

  try {
    const pdf = await loadingTask.promise
    const jumlahHalaman = pdf.numPages
    const batasHal = Math.min(jumlahHalaman, MAKS_HALAMAN_TEKS)

    let teksGabungan = ''
    const halamanScan: number[] = []

    // 1. Putaran cepat: baca teks asli PDF (< 300ms)
    for (let i = 1; i <= batasHal; i++) {
      if (cekBatal?.()) return { metadata: parseDocMetadata(teksGabungan), jumlahHalaman }
      const page = await pdf.getPage(i)
      const content = await page.getTextContent()
      const isi = content.items.map((item) => ('str' in item ? item.str : '')).join(' ')
      if (isi.trim().length < 30) {
        halamanScan.push(i)
      } else {
        teksGabungan += isi + '\n'
      }
    }

    let meta = parseDocMetadata(teksGabungan)
    const sudahLengkap = (m: ExtractedDocMetadata) => Boolean(m.tahun && m.nomorPpl && m.docVoucher)
    if (sudahLengkap(meta) || halamanScan.length === 0) {
      return { metadata: { ...gabungFallbackNamaFile(meta, file.name), jumlahHalaman }, jumlahHalaman }
    }

    // 2. Putaran OCR lokal di browser untuk halaman scan (cepat & tanpa batas timeout 10 dtk Vercel)
    const ocrHalaman = async (hal: number, putar: number) => {
      const page = await pdf.getPage(hal)
      const rotation = (page.rotate + putar) % 360
      const dasar = page.getViewport({ scale: 1, rotation })
      const viewport = page.getViewport({ scale: LEBAR_OCR / dasar.width, rotation })

      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await page.render({ canvas, viewport }).promise
      tingkatkanKontrasOcr(canvas)

      if (!worker) {
        const { createWorker } = await import('tesseract.js')
        worker = await createWorker('eng', 1, {
          workerPath: '/tesseract/worker.min.js',
          corePath: '/tesseract/tesseract-core-lstm.wasm.js',
          langPath: '/tesseract',
        })
      }

      const { data } = await worker.recognize(canvas)
      // Bebaskan memori canvas segera
      canvas.width = 0
      canvas.height = 0
      return { teks: data.text, yakin: data.confidence, putar }
    }

    let arah = 0
    let arahDiketahui = false

    for (const hal of halamanScan.slice(0, MAKS_HALAMAN_OCR)) {
      if (cekBatal?.() || sudahLengkap(meta)) break

      let terbaik = await ocrHalaman(hal, arah)
      if (!arahDiketahui && terbaik.yakin < YAKIN_MIN) {
        for (const putar of [90, 270, 180]) {
          if (cekBatal?.() || terbaik.yakin >= YAKIN_MIN) break
          if (putar === arah) continue
          const hasil = await ocrHalaman(hal, putar)
          if (hasil.yakin > terbaik.yakin) terbaik = hasil
        }
      }
      if (terbaik.yakin >= YAKIN_MIN) {
        arah = terbaik.putar
        arahDiketahui = true
      }

      teksGabungan += '\n' + terbaik.teks
      meta = parseDocMetadata(teksGabungan)
    }

    return { metadata: { ...gabungFallbackNamaFile(meta, file.name), jumlahHalaman }, jumlahHalaman }
  } finally {
    await worker?.terminate().catch(() => {})
    await loadingTask.destroy().catch(() => {})
  }
}

/**
 * Membaca teks & metadata SIG dari foto kamera berkas fisik (canvas) memakai Tesseract self-hosted.
 */
export async function bacaGambarOcrDiBrowser(
  canvas: HTMLCanvasElement
): Promise<{ metadata: ExtractedDocMetadata; rawText: string }> {
  const { createWorker } = await import('tesseract.js')
  // Bahasa Indonesia + Inggris: isi dokumen berbahasa Indonesia, istilah seperti "Payment" / "Voucher" berbahasa Inggris
  const worker = await createWorker(['ind', 'eng'], 1, {
    workerPath: '/tesseract/worker.min.js',
    corePath: '/tesseract/tesseract-core-lstm.wasm.js',
    langPath: '/tesseract',
  })
  try {
    const { data } = await worker.recognize(canvas)
    const rawText = data.text || ''
    return { metadata: parseDocMetadata(rawText), rawText }
  } finally {
    await worker.terminate().catch(() => {})
  }
}

function dataUrlKeBytes(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',')
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i)
  }
  return bytes
}

/**
 * Mengemas satu atau lebih foto kamera (data URL JPEG) menjadi berkas PDF valid di browser.
 */
export async function buatPdfDariGambarKamera(
  dataUrls: string[],
  namaFile = `hardcopy_scan_${Date.now()}.pdf`
): Promise<File> {
  const { PDFDocument } = await import('pdf-lib')
  const pdfDoc = await PDFDocument.create()

  for (const url of dataUrls) {
    const bytes = dataUrlKeBytes(url)
    const img = url.startsWith('data:image/png')
      ? await pdfDoc.embedPng(bytes)
      : await pdfDoc.embedJpg(bytes)
    const page = pdfDoc.addPage([img.width, img.height])
    page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height })
  }

  const pdfBytes = await pdfDoc.save()
  const copy = new Uint8Array(pdfBytes.byteLength)
  copy.set(pdfBytes)
  return new File([copy], namaFile, { type: 'application/pdf' })
}
