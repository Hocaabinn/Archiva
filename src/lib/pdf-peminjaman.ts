import { PDFDocument, rgb, StandardFonts } from 'pdf-lib'
import QRCode from 'qrcode'

export interface BeritaAcaraDokumenItem {
  kodeArsip: string
  judul: string
  kategori: string
  statusArsip: string
  lokasi: string
}

export interface BeritaAcaraPeminjamanData {
  nomorBa: string
  tanggalPenyerahan: string
  peminjam: {
    nama: string
    email: string
    jabatan?: string
    nomorPegawai?: string
  }
  penyerah: {
    nama: string
    email: string
    peran?: string
  }
  atasanNama?: string
  dokumen?: BeritaAcaraDokumenItem
  dokumenList?: BeritaAcaraDokumenItem[]
  isHardcopy?: boolean
  keperluan: string
  statusPeminjaman: string
  tanggalKembali?: string | null
}

/**
 * Menormalkan teks agar aman di-encode oleh font standar WinAnsi pada pdf-lib
 * (misal mengganti panah Unicode "→" menjadi "->" dan membuang karakter non-WinAnsi/emoji).
 */
function toWinAnsi(text?: string | null): string {
  return (text || '')
    .replace(/[\u2192\u2794\u279C\u21D2]/g, '->')
    .replace(/[\u2190\u21D0]/g, '<-')
    .replace(/[\u2194]/g, '<->')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E\xA1-\xFF]/g, '')
}

/**
 * Membuat PDF Berita Acara Penyerahan Peminjaman Arsip (Aktif / Inaktif)
 */
export async function generateBeritaAcaraPeminjamanPDF(data: BeritaAcaraPeminjamanData): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create()
  let page = pdfDoc.addPage([595.28, 841.89])
  const { width, height } = page.getSize()

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica)
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold)
  const fontMonoBold = await pdfDoc.embedFont(StandardFonts.CourierBold)

  const navy = rgb(0.12, 0.23, 0.37)
  const sky = rgb(0.01, 0.52, 0.78)
  const dark = rgb(0.1, 0.1, 0.1)
  const muted = rgb(0.38, 0.43, 0.49)
  const border = rgb(0.75, 0.85, 0.95)

  const daftarDokumen: BeritaAcaraDokumenItem[] =
    data.dokumenList && data.dokumenList.length > 0
      ? data.dokumenList
      : data.dokumen
        ? [data.dokumen]
        : []

  let y = height - 48
  const trunc = (s: string, max: number) => {
    const clean = toWinAnsi(s)
    return clean.length > max ? clean.slice(0, max - 2) + '..' : clean
  }

  // Kop
  page.drawText('PT SEMEN INDONESIA (PERSERO) Tbk', { x: 50, y, size: 13, font: fontBold, color: navy })
  y -= 15
  page.drawText('UNIT KERJA KEARSIPAN & TATA KELOLA DOKUMEN', { x: 50, y, size: 9.5, font: fontBold, color: navy })
  y -= 12
  page.drawText('Sistem Informasi Manajemen Arsip Dokumen — Archiva', { x: 50, y, size: 8, font: fontRegular, color: muted })
  y -= 10
  page.drawLine({ start: { x: 50, y }, end: { x: width - 50, y }, thickness: 1.5, color: navy })
  y -= 22

  // Judul
  page.drawText('BERITA ACARA PENYERAHAN PEMINJAMAN ARSIP', { x: 50, y, size: 12.5, font: fontBold, color: dark })
  y -= 14
  page.drawText(`Nomor Berita Acara: ${data.nomorBa}`, { x: 50, y, size: 9, font: fontMonoBold, color: sky })
  y -= 22

  const tglFormatted = new Date(data.tanggalPenyerahan).toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  page.drawText(
    `Pada hari ini, ${tglFormatted}, berdasarkan persetujuan Atasan dan hasil verifikasi pindai (scan) QR/Barcode pada fisik berkas, telah diserahterimakan ${daftarDokumen.length} berkas arsip untuk keperluan peminjaman resmi dengan rincian sebagai berikut:`,
    { x: 50, y, size: 8.5, font: fontRegular, color: dark, maxWidth: width - 100, lineHeight: 12 }
  )
  y -= 34

  // Kotak Info Peminjaman Umum
  const detailH = 92
  page.drawRectangle({
    x: 50,
    y: y - detailH,
    width: width - 100,
    height: detailH,
    borderColor: border,
    borderWidth: 1,
    color: rgb(0.97, 0.99, 1),
  })

  page.drawText('INFORMASI PEMINJAMAN', { x: 60, y: y - 16, size: 8.5, font: fontBold, color: sky })

  const bentukLabel = data.isHardcopy === false ? 'Non-Hardcopy (Digital / Softcopy)' : 'Berkas Fisik (Hardcopy)'
  const infoRows: [string, string][] = [
    ['Peminjam', trunc(`${data.peminjam.nama} (${data.peminjam.email})${data.peminjam.jabatan ? ` - ${data.peminjam.jabatan}` : ''}`, 60)],
    ['Bentuk / Penanda', toWinAnsi(bentukLabel)],
    ['Keperluan Peminjaman', trunc(data.keperluan, 60)],
    ['Status & Jumlah', toWinAnsi(`${data.statusPeminjaman} (${daftarDokumen.length} dokumen)${data.tanggalKembali ? ` | Kembali: ${new Date(data.tanggalKembali).toLocaleDateString('id-ID')}` : ''}`)],
  ]

  let ry = y - 34
  for (const [label, val] of infoRows) {
    page.drawText(label, { x: 60, y: ry, size: 8, font: fontBold, color: muted })
    page.drawText(':', { x: 170, y: ry, size: 8, font: fontBold, color: muted })
    page.drawText(toWinAnsi(val), { x: 180, y: ry, size: 8, font: fontRegular, color: dark })
    ry -= 15
  }

  y -= detailH + 16

  // Tabel Daftar Dokumen yang Dipinjam
  page.drawText(`DAFTAR DOKUMEN YANG DIPINJAM (${daftarDokumen.length} BERKAS)`, { x: 50, y, size: 8.5, font: fontBold, color: navy })
  y -= 10

  const drawTableHeader = (currPage: typeof page, currY: number) => {
    currPage.drawRectangle({
      x: 50,
      y: currY - 18,
      width: width - 100,
      height: 18,
      color: navy,
    })
    currPage.drawText('No', { x: 56, y: currY - 12, size: 7.5, font: fontBold, color: rgb(1, 1, 1) })
    currPage.drawText('Kode Arsip (SIG)', { x: 80, y: currY - 12, size: 7.5, font: fontBold, color: rgb(1, 1, 1) })
    currPage.drawText('Judul Dokumen', { x: 225, y: currY - 12, size: 7.5, font: fontBold, color: rgb(1, 1, 1) })
    currPage.drawText('Status', { x: 395, y: currY - 12, size: 7.5, font: fontBold, color: rgb(1, 1, 1) })
    currPage.drawText('Lokasi', { x: 445, y: currY - 12, size: 7.5, font: fontBold, color: rgb(1, 1, 1) })
    return currY - 18
  }

  y = drawTableHeader(page, y)

  daftarDokumen.forEach((docItem, idx) => {
    if (y < 140) {
      page.drawText(`Archiva — Berita Acara Penyerahan Peminjaman Arsip | ${data.nomorBa}`, {
        x: 50,
        y: 22,
        size: 6.8,
        font: fontRegular,
        color: muted,
      })
      page = pdfDoc.addPage([595.28, 841.89])
      y = height - 48
      y = drawTableHeader(page, y)
    }

    const rowH = 20
    if (idx % 2 === 1) {
      page.drawRectangle({
        x: 50,
        y: y - rowH,
        width: width - 100,
        height: rowH,
        color: rgb(0.97, 0.98, 1),
      })
    }
    page.drawRectangle({
      x: 50,
      y: y - rowH,
      width: width - 100,
      height: rowH,
      borderColor: border,
      borderWidth: 0.5,
    })

    const textY = y - 13
    page.drawText(String(idx + 1), { x: 56, y: textY, size: 7.5, font: fontRegular, color: dark })
    page.drawText(trunc(docItem.kodeArsip, 26), { x: 80, y: textY, size: 7.2, font: fontMonoBold, color: sky })
    page.drawText(trunc(docItem.judul, 32), { x: 225, y: textY, size: 7.5, font: fontRegular, color: dark })
    page.drawText(toWinAnsi(docItem.statusArsip.toUpperCase()), { x: 395, y: textY, size: 7, font: fontBold, color: navy })
    page.drawText(trunc(docItem.lokasi || '-', 19), { x: 445, y: textY, size: 7, font: fontRegular, color: muted })

    y -= rowH
  })

  y -= 18
  if (y < 150) {
    page.drawText(`Archiva — Berita Acara Penyerahan Peminjaman Arsip | ${data.nomorBa}`, {
      x: 50,
      y: 22,
      size: 6.8,
      font: fontRegular,
      color: muted,
    })
    page = pdfDoc.addPage([595.28, 841.89])
    y = height - 48
  }

  // Ketentuan
  page.drawText('KETENTUAN PEMINJAMAN:', { x: 50, y, size: 8.5, font: fontBold, color: navy })
  y -= 13
  const rules = [
    '1. Peminjam bertanggung jawab penuh atas keutuhan, kerahasiaan, dan keamanan berkas fisik selama masa peminjaman.',
    '2. Status kearsipan dokumen di sistem tidak berubah selama masa peminjaman.',
    '3. Setelah selesai digunakan, berkas fisik wajib dikembalikan dan dikonfirmasi di sistem Archiva.',
  ]
  for (const r of rules) {
    page.drawText(r, { x: 50, y, size: 8, font: fontRegular, color: dark, maxWidth: width - 100, lineHeight: 11 })
    y -= 14
  }

  // Tanda tangan 3 pihak
  const ttdY = y - 48
  page.drawText('Pihak Penerima (Peminjam),', { x: 50, y: ttdY + 24, size: 8, font: fontRegular, color: dark })
  page.drawLine({ start: { x: 50, y: ttdY - 24 }, end: { x: 175, y: ttdY - 24 }, thickness: 0.9, color: dark })
  page.drawText(trunc(data.peminjam.nama, 24), { x: 50, y: ttdY - 36, size: 8, font: fontBold, color: dark })

  page.drawText('Menyetujui,', { x: 225, y: ttdY + 24, size: 8, font: fontRegular, color: dark })
  page.drawText('Atasan Arsip', { x: 225, y: ttdY + 13, size: 7.5, font: fontBold, color: navy })
  page.drawText('DISETUJUI SECARA DIGITAL', { x: 225, y: ttdY - 10, size: 6.5, font: fontBold, color: rgb(0.08, 0.48, 0.25) })
  page.drawLine({ start: { x: 225, y: ttdY - 24 }, end: { x: 350, y: ttdY - 24 }, thickness: 0.9, color: dark })
  page.drawText(trunc(data.atasanNama || 'Atasan Arsip', 24), { x: 225, y: ttdY - 36, size: 8, font: fontBold, color: dark })

  page.drawText('Pihak Penyerah,', { x: 395, y: ttdY + 24, size: 8, font: fontRegular, color: dark })
  page.drawText(data.penyerah.peran || 'PIC Arsip Inaktif', { x: 395, y: ttdY + 13, size: 7.5, font: fontBold, color: navy })
  page.drawLine({ start: { x: 395, y: ttdY - 24 }, end: { x: 520, y: ttdY - 24 }, thickness: 0.9, color: dark })
  page.drawText(trunc(data.penyerah.nama, 24), { x: 395, y: ttdY - 36, size: 8, font: fontBold, color: dark })

  // QR Validasi di pojok kanan atas halaman pertama
  try {
    const firstPage = pdfDoc.getPage(0)
    const qrPayload = `${data.nomorBa}|${daftarDokumen.map((d) => d.kodeArsip).slice(0, 5).join(',')}`
    const qrDataUrl = await QRCode.toDataURL(qrPayload, {
      margin: 1,
      width: 110,
      color: { dark: '#1E3A5F', light: '#FFFFFF' },
    })
    const qrBytes = Buffer.from(qrDataUrl.split(',')[1], 'base64')
    const qrImg = await pdfDoc.embedPng(qrBytes)
    firstPage.drawImage(qrImg, { x: width - 50 - 46, y: height - 48 - 36, width: 46, height: 46 })
  } catch (err) {
    console.warn('Gagal generate QR BA Peminjaman:', err)
  }

  page.drawText(`Archiva — Berita Acara Penyerahan Peminjaman Arsip | ${data.nomorBa}`, {
    x: 50,
    y: 22,
    size: 6.8,
    font: fontRegular,
    color: muted,
  })

  return await pdfDoc.save()
}

export interface BeritaAcaraPengembalianData {
  nomorBa: string
  tanggalPengembalian: string
  tanggalPinjam?: string | null
  peminjam: {
    nama: string
    email: string
    jabatan?: string
    nomorPegawai?: string
  }
  penerima: {
    nama: string
    email: string
    peran?: string
  }
  dokumen: {
    kodeArsip: string
    judul: string
    kategori: string
    statusArsip: string
    lokasi: string
  }
  keperluan: string
  alasanPengembalian?: string | null
}

/**
 * Membuat PDF Berita Acara Penyerahan Pengembalian Arsip (Aktif / Inaktif)
 */
export async function generateBeritaAcaraPengembalianPDF(
  data: BeritaAcaraPengembalianData
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create()
  const page = pdfDoc.addPage([595.28, 841.89])
  const { width, height } = page.getSize()

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica)
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold)
  const fontMonoBold = await pdfDoc.embedFont(StandardFonts.CourierBold)

  const navy = rgb(0.12, 0.23, 0.37)
  const sky = rgb(0.01, 0.52, 0.78)
  const dark = rgb(0.1, 0.1, 0.1)
  const muted = rgb(0.38, 0.43, 0.49)
  const border = rgb(0.75, 0.85, 0.95)

  let y = height - 48
  const trunc = (s: string, max: number) => {
    const clean = toWinAnsi(s)
    return clean.length > max ? clean.slice(0, max - 2) + '..' : clean
  }

  // Kop
  page.drawText('PT SEMEN INDONESIA (PERSERO) Tbk', { x: 50, y, size: 13, font: fontBold, color: navy })
  y -= 15
  page.drawText('UNIT KERJA KEARSIPAN & TATA KELOLA DOKUMEN', { x: 50, y, size: 9.5, font: fontBold, color: navy })
  y -= 12
  page.drawText('Sistem Informasi Manajemen Arsip Dokumen — Archiva', { x: 50, y, size: 8, font: fontRegular, color: muted })
  y -= 10
  page.drawLine({ start: { x: 50, y }, end: { x: width - 50, y }, thickness: 1.5, color: navy })
  y -= 22

  // Judul
  page.drawText('BERITA ACARA PENYERAHAN PENGEMBALIAN ARSIP', { x: 50, y, size: 12.5, font: fontBold, color: dark })
  y -= 14
  page.drawText(`Nomor Berita Acara: ${data.nomorBa}`, { x: 50, y, size: 9, font: fontMonoBold, color: sky })
  y -= 22

  const tglFormatted = new Date(data.tanggalPengembalian).toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  page.drawText(
    `Pada hari ini, ${tglFormatted}, telah diserahkan kembali oleh peminjam dan diterima dalam kondisi baik oleh PIC Arsip berkas fisik arsip untuk disimpan kembali ke lokasi penyimpanan resmi dengan rincian sebagai berikut:`,
    { x: 50, y, size: 8.5, font: fontRegular, color: dark, maxWidth: width - 100, lineHeight: 12 }
  )
  y -= 34

  // Kotak Detail Pengembalian & Dokumen
  const detailH = 180
  page.drawRectangle({
    x: 50,
    y: y - detailH,
    width: width - 100,
    height: detailH,
    borderColor: border,
    borderWidth: 1,
    color: rgb(0.97, 0.99, 1),
  })

  page.drawText('RINCIAN BERKAS & PENGEMBALIAN', { x: 60, y: y - 16, size: 8.5, font: fontBold, color: sky })

  const rows: [string, string][] = [
    ['Kode Arsip (SIG)', toWinAnsi(data.dokumen.kodeArsip)],
    ['Judul Dokumen', trunc(data.dokumen.judul, 58)],
    ['Kategori / Status Arsip', toWinAnsi(`${data.dokumen.kategori} - Status Arsip: ${data.dokumen.statusArsip.toUpperCase()}`)],
    ['Lokasi Penyimpanan', trunc(data.dokumen.lokasi || '-', 58)],
    ['Pihak Pengembali', trunc(`${data.peminjam.nama} (${data.peminjam.email})${data.peminjam.jabatan ? ` - ${data.peminjam.jabatan}` : ''}`, 58)],
    ['Keperluan Sebelumnya', trunc(data.keperluan, 58)],
    ['Tanggal Pinjam', data.tanggalPinjam ? new Date(data.tanggalPinjam).toLocaleDateString('id-ID') : '-'],
    ['Tanggal Kembali', new Date(data.tanggalPengembalian).toLocaleDateString('id-ID')],
    ['Alasan Pengembalian', trunc(data.alasanPengembalian || '-', 58)],
  ]

  let ry = y - 34
  for (const [label, val] of rows) {
    page.drawText(label, { x: 60, y: ry, size: 8, font: fontBold, color: muted })
    page.drawText(':', { x: 175, y: ry, size: 8, font: fontBold, color: muted })
    page.drawText(toWinAnsi(val), { x: 185, y: ry, size: 8, font: label.includes('Kode') ? fontMonoBold : fontRegular, color: dark })
    ry -= 16
  }

  y -= detailH + 22

  // Ketentuan
  page.drawText('KETERANGAN PENGEMBALIAN:', { x: 50, y, size: 8.5, font: fontBold, color: navy })
  y -= 13
  const rules = [
    '1. Berkas fisik arsip telah diperiksa kelengkapannya dan diterima kembali oleh PIC Arsip.',
    '2. Dokumen dikembalikan ke lokasi penyimpanan resmi dan status peminjaman dinyatakan selesai (Dikembalikan).',
    '3. Status kearsipan dokumen di sistem tetap terjaga sesuai siklus retensinya.',
  ]
  for (const r of rules) {
    page.drawText(r, { x: 50, y, size: 8, font: fontRegular, color: dark, maxWidth: width - 100, lineHeight: 11 })
    y -= 14
  }

  // Tanda tangan 2 pihak
  const ttdY = y - 48
  page.drawText('Pihak yang Mengembalikan (Peminjam),', { x: 50, y: ttdY + 24, size: 8, font: fontRegular, color: dark })
  page.drawText('DIKEMBALIKAN SECARA DIGITAL', { x: 50, y: ttdY - 10, size: 6.5, font: fontBold, color: sky })
  page.drawLine({ start: { x: 50, y: ttdY - 24 }, end: { x: 215, y: ttdY - 24 }, thickness: 0.9, color: dark })
  page.drawText(trunc(data.peminjam.nama, 28), { x: 50, y: ttdY - 36, size: 8, font: fontBold, color: dark })

  page.drawText('Pihak Penerima (Penyimpan Arsip),', { x: 350, y: ttdY + 24, size: 8, font: fontRegular, color: dark })
  page.drawText(data.penerima.peran || 'PIC Arsip Inaktif', { x: 350, y: ttdY + 13, size: 7.5, font: fontBold, color: navy })
  page.drawText('DITERIMA SECARA DIGITAL', { x: 350, y: ttdY - 10, size: 6.5, font: fontBold, color: rgb(0.08, 0.48, 0.25) })
  page.drawLine({ start: { x: 350, y: ttdY - 24 }, end: { x: 520, y: ttdY - 24 }, thickness: 0.9, color: dark })
  page.drawText(trunc(data.penerima.nama, 28), { x: 350, y: ttdY - 36, size: 8, font: fontBold, color: dark })

  // QR Validasi di pojok kanan atas
  try {
    const qrDataUrl = await QRCode.toDataURL(`${data.nomorBa}|${data.dokumen.kodeArsip}`, {
      margin: 1,
      width: 110,
      color: { dark: '#1E3A5F', light: '#FFFFFF' },
    })
    const qrBytes = Buffer.from(qrDataUrl.split(',')[1], 'base64')
    const qrImg = await pdfDoc.embedPng(qrBytes)
    page.drawImage(qrImg, { x: width - 50 - 46, y: height - 48 - 36, width: 46, height: 46 })
  } catch (err) {
    console.warn('Gagal generate QR BA Pengembalian:', err)
  }

  page.drawText(`Archiva — Berita Acara Penyerahan Pengembalian Arsip | ${data.nomorBa}`, {
    x: 50,
    y: 22,
    size: 6.8,
    font: fontRegular,
    color: muted,
  })

  return await pdfDoc.save()
}

