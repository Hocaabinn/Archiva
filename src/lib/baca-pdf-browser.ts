'use client'

const MAKS_HALAMAN_TEKS = 15

export interface HasilBacaPdfBrowser {
  teks: string
  jumlahHalaman: number
  halamanScan: number[]
}

/**
 * Membaca teks asli PDF & jumlah halaman langsung di browser (< 300ms, 0 network).
 * Halaman yang teksnya < 30 karakter ditandai sebagai halamanScan untuk diproses OCR bila perlu.
 */
export async function bacaTeksPdfDiBrowser(file: File): Promise<HasilBacaPdfBrowser | null> {
  try {
    const buffer = await file.arrayBuffer()
    const pdfjs = await import('pdfjs-dist')
    if (pdfjs.GlobalWorkerOptions) {
      pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
    }

    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
    })

    try {
      const pdf = await loadingTask.promise
      const batasHal = Math.min(pdf.numPages, MAKS_HALAMAN_TEKS)
      let teks = ''
      const halamanScan: number[] = []

      for (let i = 1; i <= batasHal; i++) {
        const page = await pdf.getPage(i)
        const content = await page.getTextContent()
        const isi = content.items.map((item) => ('str' in item ? item.str : '')).join(' ')
        if (isi.trim().length < 30) {
          halamanScan.push(i)
        } else {
          teks += isi + '\n'
        }
      }

      return {
        teks,
        jumlahHalaman: pdf.numPages,
        halamanScan,
      }
    } finally {
      await loadingTask.destroy().catch(() => {})
    }
  } catch (err) {
    console.warn('Gagal membaca teks PDF di browser, lanjut ke server:', err)
    return null
  }
}
