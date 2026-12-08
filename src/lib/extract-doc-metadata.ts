/** Mengambil komponen kode arsip SIG dan judul dari ISI berkas (nama berkas sengaja tidak dipakai). */
export interface ExtractedDocMetadata {
  tahun?: string
  kodePerusahaan?: string
  nomorPpl?: string
  docVoucher?: string
  judul?: string
  jumlahHalaman?: number
}

export function parseDocMetadata(text: string): ExtractedDocMetadata {
  // 1. Kode arsip SIG lengkap tertulis di isi berkas
  const sig = text.match(/(20\d{2})_(\d{4})_(\d{10})_(\d{10})/)
  if (sig) {
    return { tahun: sig[1], kodePerusahaan: sig[2], nomorPpl: sig[3], docVoucher: sig[4] }
  }

  // 2. No. Payment: berlabel "No. Payment" (10 digit apa pun), berlabel PPL, atau berawalan 15.
  // Di berkas SIG, "No PPL" kadang berisi doc voucher (19...), jadi label PPL hanya menerima 15...
  const nomorPpl =
    paymentBerlabel(text) ||
    text.match(/(?:no|nomor)\s*[.,]?\s*payment[^\d]{0,25}(\d{10})\b/i)?.[1] ||
    text.match(/(?:payment\s*\/?\s*ppl|(?:no|nomor)\s*\.?\s*ppl)[^\d]{0,25}(15\d{8})/i)?.[1] ||
    text.match(/\b(15\d{8})\b/)?.[1]

  // 3. Doc Voucher: berlabel, atau 10 digit berawalan 19
  const docVoucher =
    text.match(/(?:doc\.?\s*voucher|doc\.?\s*no\.?|voucher)[^\d]{0,25}(19\d{8})/i)?.[1] ||
    text.match(/\b(19\d{8})\b/)?.[1]

  // 4. "BILL No : 2000 2025 00000002088" memuat kode perusahaan dan tahun
  const bill = text.match(/bill\s*no\.?\s*[:;]?\s*(\d{4})(20\d{2})\d{6,}/i)
  const kodePerusahaan =
    text.match(/(?:kode\s*perusahaan|company\s*code)[^\d]{0,15}(\d{4})/i)?.[1] || bill?.[1]

  const tahun =
    text.match(/tahun(?:\s*dokumen)?\s*[:;]\s*(20\d{2})/i)?.[1] ||
    text.match(/tanggal\s*bayar[^\d]{0,10}\d{1,2}[-./]\d{1,2}[-./](20\d{2})/i)?.[1] ||
    bill?.[2] ||
    text.match(/\b\d{1,2}[-./]\d{1,2}[-./](20\d{2})\b/)?.[1]

  return { tahun, kodePerusahaan, nomorPpl, docVoucher, judul: cariJudul(text) }
}

/** Angka setelah label "No. Payment", toleran salah baca OCR (O=0, I/l=1, S=5, B=8) dan spasi. */
function paymentBerlabel(text: string): string | undefined {
  const mentah = text.match(
    /(?:no|nomor|n0)\s*[.,]?\s*payment\s*[:;.=\-]*\s*([0-9OoQDIl|SB](?:[ .]?[0-9OoQDIl|SB]){9})(?![0-9])/i
  )?.[1]
  if (!mentah || mentah.replace(/\D/g, '').length < 5) return undefined
  const angka = mentah
    .replace(/[ .]/g, '')
    .replace(/[OoQD]/g, '0')
    .replace(/[Il|]/g, '1')
    .replace(/S/gi, '5')
    .replace(/B/gi, '8')
  return /^\d{10}$/.test(angka) ? angka : undefined
}

/** Judul: uraian pada baris Payment Approval; cadangan: baris "Perihal :". */
function cariJudul(text: string): string | undefined {
  const approval = text.match(
    /\b19\d{8}\b[^\n]*?\d{2}\.\d{2}\.\d{4}\s+(.+?)\s+\d[\d.,]*-?\s+IDR[^\n]*\n([\s\S]{0,200}?)TOTAL/
  )
  const judul = approval
    ? `${approval[1]} ${approval[2]}`
    : text.match(/perihal\s*[:;]\s*([^\n]+)/i)?.[1]
  return judul?.replace(/\s+/g, ' ').trim().slice(0, 200) || undefined
}
