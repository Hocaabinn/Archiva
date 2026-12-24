import { PDFDocument, rgb, StandardFonts, PDFPage } from 'pdf-lib'
import QRCode from 'qrcode'

export interface ItemDokumenTransfer {
  nomorPayment?: string
  kodeArsip: string
  judul: string
  kategori: string
  tahun?: string
  kodePerusahaan?: string
  lokasiAsal?: string
  jumlahHalaman: number
  tanggalKadaluarsa: string
  sisaHari: number
  nomorBoks?: string
}

export interface BeritaAcaraTransferData {
  nomorBa: string
  tanggalBa: string
  pengirim: {
    nama: string
    email: string
    jabatan?: string
    unit: string
  }
  penerima: {
    nama: string
    email: string
    jabatan?: string
    unit?: string
  }
  atasan?: {
    nama: string
    tanggalDisetujui?: string
  }
  lokasiAsalRingkas?: string
  lokasiTujuan?: string
  dokumenList: ItemDokumenTransfer[]
  catatan?: string
}

/**
 * Membuat dokumen PDF Berita Acara Serah Terima Arsip (BAST) Transfer Aktif -> Inaktif.
 * Mendukung banyak berkas (multi-halaman) serta memuat ringkasan tahun, kode perusahaan,
 * total jumlah box, kategori, lokasi asal & lokasi tujuan, serta kolom persetujuan Atasan.
 */
function teksAmanPdf(text?: string | null): string {
  return (text || '-')
    .replace(/[→➜➝➞]/g, '->')
    .replace(/[–—]/g, '-')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '?')
}

export async function generateBeritaAcaraTransferPDF(data: BeritaAcaraTransferData): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create()
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica)
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold)
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier)
  const fontMonoBold = await pdfDoc.embedFont(StandardFonts.CourierBold)

  const navyColor = rgb(0.12, 0.23, 0.37) // #1E3A5F
  const skyAccent = rgb(0.01, 0.52, 0.78) // #0284C7
  const darkGray = rgb(0.1, 0.1, 0.1)
  const mediumGray = rgb(0.35, 0.4, 0.45)
  const lightBorder = rgb(0.75, 0.85, 0.95)

  const A4: [number, number] = [595.28, 841.89]
  let page: PDFPage = pdfDoc.addPage(A4)
  const { width, height } = page.getSize()
  let y = height - 46

  // Hitung ringkasan sesuai kebutuhan client
  const tahunSet = new Set<string>()
  const kodePerusahaanSet = new Set<string>()
  const kategoriSet = new Set<string>()
  const boksSet = new Set<string>()
  const lokasiAsalSet = new Set<string>()
  let totalLembar = 0

  for (const d of data.dokumenList) {
    const parts = (d.kodeArsip || '').split('_')
    const thn = d.tahun || (parts[0] && /^\d{4}$/.test(parts[0]) ? parts[0] : '')
    const kpr = d.kodePerusahaan || (parts[1] && /^\d{4}$/.test(parts[1]) ? parts[1] : '2000')
    if (thn) tahunSet.add(thn)
    if (kpr) kodePerusahaanSet.add(kpr)
    if (d.kategori) kategoriSet.add(d.kategori)
    if (d.lokasiAsal) lokasiAsalSet.add(d.lokasiAsal)
    if (d.nomorBoks && d.nomorBoks !== '-') {
      d.nomorBoks.split(',').forEach((b) => {
        const clean = b.trim()
        if (clean && clean !== '-') boksSet.add(clean)
      })
    }
    totalLembar += d.jumlahHalaman || 1
  }

  const ringkasTahun = Array.from(tahunSet).sort().join(', ') || String(new Date(data.tanggalBa).getFullYear())
  const ringkasKodePerusahaan = Array.from(kodePerusahaanSet).sort().join(', ') || '2000'
  const ringkasKategori = Array.from(kategoriSet).sort().join(', ') || 'Umum'
  const totalBox = boksSet.size > 0 ? `${boksSet.size} Box (${Array.from(boksSet).slice(0, 4).join(', ')}${boksSet.size > 4 ? ', ...' : ''})` : '-'
  const lokasiAsalLabel =
    teksAmanPdf(data.lokasiAsalRingkas) !== '-' ? teksAmanPdf(data.lokasiAsalRingkas) :
    (lokasiAsalSet.size === 1
      ? teksAmanPdf(Array.from(lokasiAsalSet)[0])
      : lokasiAsalSet.size > 1
        ? `${teksAmanPdf(Array.from(lokasiAsalSet)[0])} (+${lokasiAsalSet.size - 1} rak lainnya)`
        : 'Ruang Arsip Aktif')
  const lokasiTujuanLabel = teksAmanPdf(data.lokasiTujuan || 'Gudang Inaktif > Ruang Arsip Inaktif > Rak Inaktif 01')

  const drawFooter = (p: PDFPage, pageNum: number, totalPages: number) => {
    p.drawText(
      `Archiva — Berita Acara Serah Terima Arsip (BAST) | ${data.nomorBa} | Hal. ${pageNum}/${totalPages}`,
      {
        x: 50,
        y: 20,
        size: 6.5,
        font: fontRegular,
        color: rgb(0.55, 0.55, 0.55),
      }
    )
  }

  // 1. KOP RESMI
  page.drawText('PT SEMEN INDONESIA (PERSERO) Tbk', { x: 50, y, size: 13, font: fontBold, color: navyColor })
  y -= 15
  page.drawText('UNIT KERJA KEARSIPAN & TATA KELOLA DOKUMEN', { x: 50, y, size: 9.5, font: fontBold, color: navyColor })
  y -= 12
  page.drawText('Sistem Informasi Manajemen Arsip Dokumen — Archiva (Standar SIG)', {
    x: 50,
    y,
    size: 8,
    font: fontRegular,
    color: mediumGray,
  })

  y -= 9
  page.drawLine({ start: { x: 50, y }, end: { x: width - 50, y }, thickness: 1.5, color: navyColor })
  y -= 18

  // 2. JUDUL BERITA ACARA
  page.drawText('BERITA ACARA SERAH TERIMA ARSIP (BAST) — TRANSFER INAKTIF', {
    x: 50,
    y,
    size: 11.5,
    font: fontBold,
    color: darkGray,
  })
  y -= 13
  page.drawText(`Nomor BAST: ${data.nomorBa}`, { x: 50, y, size: 9, font: fontMonoBold, color: navyColor })
  if (data.atasan?.nama) {
    page.drawText(`STATUS: DISETUJUI ATASAN (${data.atasan.nama})`, {
      x: width - 255,
      y,
      size: 7.5,
      font: fontBold,
      color: rgb(0.08, 0.48, 0.25),
    })
  } else {
    page.drawText('STATUS: MENUNGGU PERSETUJUAN ATASAN', {
      x: width - 230,
      y,
      size: 7.5,
      font: fontBold,
      color: rgb(0.75, 0.45, 0.05),
    })
  }
  y -= 18

  // 3. PARAGRAF PEMBUKA
  const tglFormatted = new Date(data.tanggalBa).toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
  const introText = `Pada hari ini, ${tglFormatted}, dilakukan penyerahan fisik berkas arsip aktif dari Unit Pengolah ke Unit Arsip Inaktif (Gudang Inaktif) dengan rincian sebagai berikut:`
  page.drawText(introText, {
    x: 50,
    y,
    size: 8.2,
    font: fontRegular,
    color: darkGray,
    maxWidth: width - 100,
    lineHeight: 11,
  })
  y -= 28

  // 4. KOTAK RINGKASAN METADATA TRANSFER (TAHUN, KODE PERUSAHAAN, TOTAL BOX, KATEGORI, LOKASI)
  const summaryH = 66
  page.drawRectangle({
    x: 50,
    y: y - summaryH,
    width: width - 100,
    height: summaryH,
    borderColor: lightBorder,
    borderWidth: 1,
    color: rgb(0.95, 0.98, 1),
  })
  page.drawText('RINGKASAN TRANSFER ARSIP', { x: 58, y: y - 13, size: 7.8, font: fontBold, color: skyAccent })
  page.drawText(`Tahun Dokumen   : ${ringkasTahun}`, { x: 58, y: y - 26, size: 7.6, font: fontRegular, color: darkGray })
  page.drawText(`Kode Perusahaan : ${ringkasKodePerusahaan}`, { x: 58, y: y - 38, size: 7.6, font: fontRegular, color: darkGray })
  page.drawText(`Kategori Arsip  : ${ringkasKategori}`, { x: 58, y: y - 50, size: 7.6, font: fontRegular, color: darkGray })

  const col2X = 290
  const trunc = (s: string, max: number) => (s.length > max ? s.slice(0, max - 2) + '..' : s)
  page.drawText(`Total Berkas / Box : ${data.dokumenList.length} berkas (${totalLembar} lbr) | ${trunc(totalBox, 26)}`, {
    x: col2X,
    y: y - 26,
    size: 7.6,
    font: fontRegular,
    color: darkGray,
  })
  page.drawText(`Lokasi Asal        : ${trunc(lokasiAsalLabel, 38)}`, {
    x: col2X,
    y: y - 38,
    size: 7.6,
    font: fontRegular,
    color: darkGray,
  })
  page.drawText(`Lokasi Tujuan      : ${trunc(lokasiTujuanLabel, 38)}`, {
    x: col2X,
    y: y - 50,
    size: 7.6,
    font: fontRegular,
    color: darkGray,
  })
  y -= summaryH + 12

  // 5. KOTAK PIHAK PENYERAH & PENERIMA
  const boxWidth = (width - 110) / 2
  const boxHeight = 64

  page.drawRectangle({
    x: 50,
    y: y - boxHeight,
    width: boxWidth,
    height: boxHeight,
    borderColor: lightBorder,
    borderWidth: 1,
    color: rgb(0.98, 0.99, 1),
  })
  page.drawText('PIHAK PERTAMA (PENYERAH):', { x: 58, y: y - 13, size: 7.8, font: fontBold, color: navyColor })
  page.drawText(`Nama : ${trunc(data.pengirim.nama, 30)}`, { x: 58, y: y - 26, size: 7.6, font: fontRegular, color: darkGray })
  page.drawText(`Peran: PIC Arsip Aktif (${trunc(data.pengirim.unit, 18)})`, { x: 58, y: y - 38, size: 7.6, font: fontRegular, color: darkGray })
  page.drawText(`Surel: ${trunc(data.pengirim.email, 32)}`, { x: 58, y: y - 50, size: 7.2, font: fontRegular, color: mediumGray })

  page.drawRectangle({
    x: 60 + boxWidth,
    y: y - boxHeight,
    width: boxWidth,
    height: boxHeight,
    borderColor: lightBorder,
    borderWidth: 1,
    color: rgb(0.98, 0.99, 1),
  })
  page.drawText('PIHAK KEDUA (PENERIMA):', { x: 68 + boxWidth, y: y - 13, size: 7.8, font: fontBold, color: navyColor })
  page.drawText(`Nama : ${trunc(data.penerima.nama, 30)}`, { x: 68 + boxWidth, y: y - 26, size: 7.6, font: fontRegular, color: darkGray })
  page.drawText(`Peran: PIC Arsip Inaktif (${trunc(data.penerima.unit || 'Gudang Inaktif', 18)})`, {
    x: 68 + boxWidth,
    y: y - 38,
    size: 7.6,
    font: fontRegular,
    color: darkGray,
  })
  page.drawText(`Surel: ${trunc(data.penerima.email, 32)}`, { x: 68 + boxWidth, y: y - 50, size: 7.2, font: fontRegular, color: mediumGray })

  y -= boxHeight + 16

  // 6. TABEL DAFTAR BERKAS (MULTI-HALAMAN)
  const drawTableHeader = (p: PDFPage, startY: number) => {
    p.drawRectangle({
      x: 50,
      y: startY - 17,
      width: width - 100,
      height: 17,
      color: rgb(0.92, 0.95, 0.98),
      borderColor: lightBorder,
      borderWidth: 1,
    })
    p.drawText('NO', { x: 54, y: startY - 11.5, size: 6.8, font: fontBold, color: navyColor })
    p.drawText('NO. PAYMENT', { x: 74, y: startY - 11.5, size: 6.8, font: fontBold, color: navyColor })
    p.drawText('KODE ARSIP (SIG)', { x: 144, y: startY - 11.5, size: 6.8, font: fontBold, color: navyColor })
    p.drawText('JUDUL / PERIHAL', { x: 278, y: startY - 11.5, size: 6.8, font: fontBold, color: navyColor })
    p.drawText('KAT', { x: 405, y: startY - 11.5, size: 6.8, font: fontBold, color: navyColor })
    p.drawText('BOX', { x: 452, y: startY - 11.5, size: 6.8, font: fontBold, color: navyColor })
    p.drawText('JML LEMBAR', { x: 494, y: startY - 11.5, size: 6.4, font: fontBold, color: navyColor })
    return startY - 17
  }

  page.drawText(`DAFTAR BERKAS ARSIP YANG DISERAHKAN (${data.dokumenList.length} BERKAS):`, {
    x: 50,
    y,
    size: 8.5,
    font: fontBold,
    color: darkGray,
  })
  y -= 12
  y = drawTableHeader(page, y)

  const rowH = 16.5
  for (let idx = 0; idx < data.dokumenList.length; idx++) {
    const doc = data.dokumenList[idx]
    if (y - rowH < 60) {
      page = pdfDoc.addPage(A4)
      y = height - 46
      page.drawText(`LAMPIRAN DAFTAR BERKAS — ${data.nomorBa} (Lanjutan)`, {
        x: 50,
        y,
        size: 8.5,
        font: fontBold,
        color: navyColor,
      })
      y -= 14
      y = drawTableHeader(page, y)
    }

    const isEven = idx % 2 === 0
    page.drawRectangle({
      x: 50,
      y: y - rowH,
      width: width - 100,
      height: rowH,
      color: isEven ? rgb(1, 1, 1) : rgb(0.98, 0.99, 1),
      borderColor: lightBorder,
      borderWidth: 0.5,
    })

    page.drawText(String(idx + 1), { x: 54, y: y - 11, size: 6.8, font: fontRegular, color: darkGray })
    page.drawText(trunc(doc.nomorPayment || '-', 14), { x: 74, y: y - 11, size: 6.3, font: fontMonoBold, color: navyColor })
    page.drawText(trunc(doc.kodeArsip || '-', 24), { x: 144, y: y - 11, size: 6.3, font: fontMono, color: navyColor })
    page.drawText(trunc(doc.judul || '-', 26), { x: 278, y: y - 11, size: 6.8, font: fontRegular, color: darkGray })
    page.drawText(trunc(doc.kategori || '-', 10), { x: 405, y: y - 11, size: 6.6, font: fontRegular, color: darkGray })
    page.drawText(trunc(doc.nomorBoks || '-', 10), { x: 452, y: y - 11, size: 6.3, font: fontMono, color: navyColor })
    page.drawText(`${doc.jumlahHalaman || 1}`, { x: 512, y: y - 11, size: 6.8, font: fontRegular, color: darkGray })

    y -= rowH
  }

  // Pastikan ruang cukup untuk catatan & 3 kolom tanda tangan (Penyerah, Mengetahui Atasan, Penerima)
  if (y < 165) {
    page = pdfDoc.addPage(A4)
    y = height - 60
  }

  y -= 14
  const catatanKetentuan =
    data.catatan
      ? `Catatan Pengirim: ${data.catatan}. Wajib disetujui Atasan dan diverifikasi scan QR satu per satu oleh PIC Arsip Inaktif.`
      : 'Ketentuan: Penyerahan berkas fisik wajib disetujui Atasan dan diverifikasi pemindaian QR satu per satu oleh PIC Arsip Inaktif sebelum resmi beralih ke status Inaktif.'
  page.drawText(catatanKetentuan, {
    x: 50,
    y,
    size: 7.2,
    font: fontRegular,
    color: mediumGray,
    maxWidth: width - 100,
    lineHeight: 10,
  })

  // 7. FOOTER TANDA TANGAN 3 PIHAK + QR CODE
  const ttdY = Math.min(y - 48, 108)

  // Pihak I: Penyerah
  page.drawText('Pihak Pertama (Penyerah),', { x: 50, y: ttdY + 24, size: 7.6, font: fontRegular, color: darkGray })
  page.drawText('PIC Arsip Aktif', { x: 50, y: ttdY + 13, size: 7.2, font: fontBold, color: navyColor })
  page.drawLine({ start: { x: 50, y: ttdY - 22 }, end: { x: 175, y: ttdY - 22 }, thickness: 0.9, color: darkGray })
  page.drawText(trunc(data.pengirim.nama, 22), { x: 50, y: ttdY - 33, size: 7.5, font: fontBold, color: darkGray })

  // Mengetahui / Menyetujui: Atasan
  page.drawText('Menyetujui,', { x: 225, y: ttdY + 24, size: 7.6, font: fontRegular, color: darkGray })
  page.drawText('Atasan Arsip Aktif', { x: 225, y: ttdY + 13, size: 7.2, font: fontBold, color: navyColor })
  if (data.atasan?.nama) {
    page.drawText('DISETUJUI SECARA DIGITAL', { x: 225, y: ttdY - 8, size: 6.4, font: fontBold, color: rgb(0.08, 0.48, 0.25) })
  }
  page.drawLine({ start: { x: 225, y: ttdY - 22 }, end: { x: 350, y: ttdY - 22 }, thickness: 0.9, color: darkGray })
  page.drawText(trunc(data.atasan?.nama || '(Menunggu Persetujuan)', 24), {
    x: 225,
    y: ttdY - 33,
    size: 7.5,
    font: fontBold,
    color: darkGray,
  })

  // Pihak II: Penerima
  page.drawText('Pihak Kedua (Penerima),', { x: 395, y: ttdY + 24, size: 7.6, font: fontRegular, color: darkGray })
  page.drawText('PIC Arsip Inaktif', { x: 395, y: ttdY + 13, size: 7.2, font: fontBold, color: navyColor })
  page.drawLine({ start: { x: 395, y: ttdY - 22 }, end: { x: 520, y: ttdY - 22 }, thickness: 0.9, color: darkGray })
  page.drawText(trunc(data.penerima.nama, 22), { x: 395, y: ttdY - 33, size: 7.5, font: fontBold, color: darkGray })

  // QR Code Validasi BAST (pojok kanan atas halaman 1)
  try {
    const firstPage = pdfDoc.getPages()[0]
    const qrDataUrl = await QRCode.toDataURL(data.nomorBa, {
      margin: 1,
      width: 110,
      color: { dark: '#1E3A5F', light: '#FFFFFF' },
    })
    const qrImageBytes = Buffer.from(qrDataUrl.split(',')[1], 'base64')
    const qrImage = await pdfDoc.embedPng(qrImageBytes)
    const qrSize = 44
    firstPage.drawImage(qrImage, {
      x: width - 50 - qrSize,
      y: height - 46 - qrSize + 10,
      width: qrSize,
      height: qrSize,
    })
  } catch (qrErr) {
    console.error('Gagal generate QR Code PDF:', qrErr)
  }

  const allPages = pdfDoc.getPages()
  allPages.forEach((p, i) => drawFooter(p, i + 1, allPages.length))

  return await pdfDoc.save()
}
