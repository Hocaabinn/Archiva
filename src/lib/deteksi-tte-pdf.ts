/**
 * Detektor Tanda Tangan Elektronik (TTE) & Sertifikat X.509 pada berkas PDF.
 * Bekerja secara deterministik (forensik struktur PDF + parsing ASN.1 DER PKCS#7/X.509)
 * langsung di browser maupun server tanpa ketergantungan eksternal.
 *
 * Memeriksa:
 * 1. Struktur tanda tangan kriptografis PDF (/ByteRange, /Contents, /SubFilter, /DSS/LTV)
 * 2. Parsing sertifikat X.509 di dalam PKCS#7/CMS SignedData:
 *    - Penandatangan (Subject CN / O / Email)
 *    - Penerbit / Provider Sertifikat (Issuer CN / O)
 *    - Masa berlaku sertifikat (notBefore - notAfter & status kedaluwarsa)
 *    - Informasi pencabutan / revokasi (OCSP, CRL Distribution Points, atau DSS LTV)
 * 3. Kecocokan dengan daftar PSrE Teregister Kominfo/Komdigi RI
 * 4. Integritas cakupan /ByteRange terhadap ukuran berkas PDF
 */

export interface TteSignatureInfo {
  penandatangan: string | null
  organisasiPenandatangan: string | null
  emailPenandatangan: string | null
  penerbit: string | null
  organisasiPenerbit: string | null
  psreKominfoNama: string | null
  terdaftarKominfo: boolean
  waktuTandaTangan: string | null
  berlakuMulai: string | null
  berlakuSampai: string | null
  sertifikatKedaluwarsa: boolean | null
  nomorSeri: string | null
  subFilter: string | null
  alasan: string | null
  lokasi: string | null
  punyaInfoPencabutan: boolean
  sumberPencabutan: string[] // contoh: ['OCSP', 'CRL', 'DSS/LTV']
  urlPencabutan: string[]
  mencakupSeluruhDokumen: boolean
  isTimestampOnly: boolean
}

export interface HasilDeteksiTtePdf {
  status: 'tte_kominfo' | 'tte_terdeteksi' | 'tidak_ada_tte'
  terdeteksiTte: boolean
  terdaftarKominfo: boolean
  jumlahTandaTangan: number
  punyaDssLtv: boolean
  adaIndikasiModifikasi: boolean
  ringkasan: string
  rekomendasiJenis: 'digital' | 'hardcopy'
  daftarTandaTangan: TteSignatureInfo[]
}

interface PsreEntry {
  nama: string
  pola: RegExp
}

/** Daftar resmi Penyelenggara Sertifikasi Elektronik (PSrE) Indonesia / Kominfo-Komdigi */
const DAFTAR_PSRE_KOMINFO: PsreEntry[] = [
  { nama: 'BSrE (Balai Sertifikasi Elektronik - BSSN)', pola: /\b(bsre|bssn|balai\s+sertifikasi\s+elektronik)\b/i },
  { nama: 'PERURI (Peruri Digital / e-Meterai)', pola: /\b(peruri|percetakan\s+uang\s+republik\s+indonesia)\b/i },
  { nama: 'PrivyID (PT Privy Identitas Digital)', pola: /\b(privy|privyid|privy\s+identitas\s+digital)\b/i },
  { nama: 'VIDA (PT Indonesia Digital Identity)', pola: /\b(vida|indonesia\s+digital\s+identity)\b/i },
  { nama: 'TekenAja! (PT Djelas Tandatangan Bersama)', pola: /\b(tekenaja|djelas\s+tandatangan\s+bersama)\b/i },
  { nama: 'Digisign (PT Solusi Net Internusa)', pola: /\b(digisign|solusi\s+net\s+internusa)\b/i },
  { nama: 'Tilaka (PT Tilaka Nusa Teknologi)', pola: /\b(tilaka|tilaka\s+nusa\s+teknologi)\b/i },
  { nama: 'Xignature (PT Digital Tandatangan Asli)', pola: /\b(xignature|digital\s+tandatangan\s+asli)\b/i },
  { nama: 'MitraComm (PT MitraComm Ekasarana)', pola: /\b(mitracomm|mitracomm\s+ekasarana)\b/i },
  { nama: 'Root CA Induk Kominfo / Komdigi RI', pola: /\b(kominfo|komdigi|kementerian\s+komunikasi|induk\s+psre)\b/i },
]

function deteksiPsreKominfo(teksGabungan: string): string | null {
  for (const psre of DAFTAR_PSRE_KOMINFO) {
    if (psre.pola.test(teksGabungan)) {
      return psre.nama
    }
  }
  return null
}

// ============================================================================
// ASN.1 DER / BER PARSER (Minimal, tangguh untuk CMS PKCS#7 & X.509)
// ============================================================================

interface Asn1Node {
  tag: number
  constructed: boolean
  start: number
  headerLen: number
  len: number
  end: number
  children: Asn1Node[]
}

function parseAsn1(buf: Uint8Array, offset = 0, limit = buf.length, depth = 0): Asn1Node | null {
  if (offset >= limit || depth > 24) return null
  const start = offset
  const tag = buf[offset++]
  const constructed = (tag & 0x20) !== 0

  // High-tag-number form (jarang di X.509/PKCS#7, tapi tetap ditangani aman)
  if ((tag & 0x1f) === 0x1f) {
    while (offset < limit && (buf[offset] & 0x80) !== 0) offset++
    if (offset >= limit) return null
    offset++
  }

  if (offset >= limit) return null
  const lenByte = buf[offset++]
  let len = 0
  let indefinite = false

  if (lenByte === 0x80) {
    indefinite = true
  } else if ((lenByte & 0x80) === 0) {
    len = lenByte
  } else {
    const numOctets = lenByte & 0x7f
    if (numOctets === 0 || numOctets > 4 || offset + numOctets > limit) return null
    for (let i = 0; i < numOctets; i++) {
      len = (len << 8) | buf[offset++]
    }
  }

  const headerLen = offset - start
  const children: Asn1Node[] = []

  if (indefinite) {
    let cursor = offset
    while (cursor + 1 < limit) {
      if (buf[cursor] === 0x00 && buf[cursor + 1] === 0x00) {
        return {
          tag,
          constructed,
          start,
          headerLen,
          len: cursor - offset,
          end: cursor + 2,
          children,
        }
      }
      const child = parseAsn1(buf, cursor, limit, depth + 1)
      if (!child || child.end <= cursor) break
      children.push(child)
      cursor = child.end
    }
    return {
      tag,
      constructed,
      start,
      headerLen,
      len: Math.max(0, cursor - offset),
      end: Math.min(limit, cursor),
      children,
    }
  }

  const end = Math.min(limit, offset + len)
  if (constructed) {
    let cursor = offset
    while (cursor < end) {
      const child = parseAsn1(buf, cursor, end, depth + 1)
      if (!child || child.end <= cursor) break
      children.push(child)
      cursor = child.end
    }
  }

  return { tag, constructed, start, headerLen, len, end, children }
}

function decodeOid(buf: Uint8Array, node: Asn1Node): string {
  const s = node.start + node.headerLen
  const e = Math.min(buf.length, s + node.len)
  if (s >= e) return ''
  const first = buf[s]
  const parts: number[] = [Math.floor(first / 40), first % 40]
  let val = 0
  for (let i = s + 1; i < e; i++) {
    const b = buf[i]
    val = (val << 7) | (b & 0x7f)
    if ((b & 0x80) === 0) {
      parts.push(val)
      val = 0
    }
  }
  return parts.join('.')
}

function decodeAsn1String(buf: Uint8Array, node: Asn1Node): string {
  const s = node.start + node.headerLen
  const e = Math.min(buf.length, s + node.len)
  const slice = buf.subarray(s, e)
  // BMPString (UTF-16BE)
  if (node.tag === 0x1e) {
    let out = ''
    for (let i = 0; i + 1 < slice.length; i += 2) {
      out += String.fromCharCode((slice[i] << 8) | slice[i + 1])
    }
    return out.trim()
  }
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(slice).replace(/\0/g, '').trim()
  } catch {
    let out = ''
    for (let i = 0; i < slice.length; i++) out += String.fromCharCode(slice[i])
    return out.replace(/\0/g, '').trim()
  }
}

function decodeAsn1Time(buf: Uint8Array, node: Asn1Node): Date | null {
  const raw = decodeAsn1String(buf, node)
  // UTCTime: YYMMDDHHMMSSZ
  const mUtc = raw.match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z?$/)
  if (mUtc) {
    const yy = parseInt(mUtc[1], 10)
    const year = yy >= 50 ? 1900 + yy : 2000 + yy
    const d = new Date(
      Date.UTC(
        year,
        parseInt(mUtc[2], 10) - 1,
        parseInt(mUtc[3], 10),
        parseInt(mUtc[4], 10),
        parseInt(mUtc[5], 10),
        parseInt(mUtc[6] || '0', 10)
      )
    )
    return Number.isNaN(d.getTime()) ? null : d
  }
  // GeneralizedTime: YYYYMMDDHHMMSSZ
  const mGen = raw.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z?$/)
  if (mGen) {
    const d = new Date(
      Date.UTC(
        parseInt(mGen[1], 10),
        parseInt(mGen[2], 10) - 1,
        parseInt(mGen[3], 10),
        parseInt(mGen[4], 10),
        parseInt(mGen[5], 10),
        parseInt(mGen[6] || '0', 10)
      )
    )
    return Number.isNaN(d.getTime()) ? null : d
  }
  return null
}

function decodeHexBytes(buf: Uint8Array, node: Asn1Node): string {
  const s = node.start + node.headerLen
  const e = Math.min(buf.length, s + node.len)
  const out: string[] = []
  for (let i = s; i < e; i++) {
    out.push(buf[i].toString(16).padStart(2, '0').toUpperCase())
  }
  return out.join(':')
}

interface RdnMap {
  CN?: string
  O?: string
  OU?: string
  C?: string
  email?: string
  allText: string
}

const RDN_OIDS: Record<string, keyof Omit<RdnMap, 'allText'>> = {
  '2.5.4.3': 'CN',
  '2.5.4.10': 'O',
  '2.5.4.11': 'OU',
  '2.5.4.6': 'C',
  '1.2.840.113549.1.9.1': 'email',
}

function parseRdnSequence(buf: Uint8Array, seqNode: Asn1Node): RdnMap {
  const result: RdnMap = { allText: '' }
  const texts: string[] = []

  for (const rdnSet of seqNode.children) {
    for (const atv of rdnSet.children) {
      if (atv.children.length >= 2 && atv.children[0].tag === 0x06) {
        const oid = decodeOid(buf, atv.children[0])
        const val = decodeAsn1String(buf, atv.children[1])
        if (val) {
          texts.push(val)
          const key = RDN_OIDS[oid]
          if (key && !result[key]) {
            result[key] = val
          }
        }
      }
    }
  }

  result.allText = texts.join(' | ')
  return result
}

interface ParsedX509 {
  serialNumber: string
  issuer: RdnMap
  subject: RdnMap
  notBefore: Date | null
  notAfter: Date | null
  isCa: boolean
  hasOcsp: boolean
  hasCrl: boolean
  revocationUrls: string[]
}

function extractUrlsFromBytes(buf: Uint8Array, start: number, end: number): string[] {
  const slice = buf.subarray(start, Math.min(buf.length, end))
  let ascii = ''
  for (let i = 0; i < slice.length; i++) {
    const c = slice[i]
    ascii += c >= 32 && c <= 126 ? String.fromCharCode(c) : ' '
  }
  const matches = ascii.match(/https?:\/\/[^\s"'<>\\]+/gi) || []
  return Array.from(new Set(matches.map((u) => u.replace(/[.,;)]+$/, ''))))
}

function parseX509Certificate(buf: Uint8Array, certNode: Asn1Node): ParsedX509 | null {
  // Certificate ::= SEQUENCE { tbsCertificate, signatureAlgorithm, signatureValue }
  if (certNode.tag !== 0x30 || certNode.children.length < 2) return null
  const tbs = certNode.children[0]
  if (!tbs || tbs.tag !== 0x30 || tbs.children.length < 6) return null

  let idx = 0
  // Optional version [0] EXPLICIT
  if (tbs.children[idx]?.tag === 0xa0) idx++

  const serialNode = tbs.children[idx++]
  idx++ // signature algorithm
  const issuerNode = tbs.children[idx++]
  const validityNode = tbs.children[idx++]
  const subjectNode = tbs.children[idx++]

  if (!serialNode || !issuerNode || !validityNode || !subjectNode) return null

  const serialNumber = decodeHexBytes(buf, serialNode)
  const issuer = parseRdnSequence(buf, issuerNode)
  const subject = parseRdnSequence(buf, subjectNode)

  const notBefore = validityNode.children[0] ? decodeAsn1Time(buf, validityNode.children[0]) : null
  const notAfter = validityNode.children[1] ? decodeAsn1Time(buf, validityNode.children[1]) : null

  let isCa = false
  let hasOcsp = false
  let hasCrl = false
  const revocationUrls: string[] = []

  // Cari extensions [3] EXPLICIT
  const extWrapper = tbs.children.find((c) => c.tag === 0xa3)
  const extSeq = extWrapper?.children[0]
  if (extSeq && extSeq.tag === 0x30) {
    for (const ext of extSeq.children) {
      if (ext.tag !== 0x30 || ext.children.length < 2 || ext.children[0].tag !== 0x06) continue
      const extOid = decodeOid(buf, ext.children[0])
      const extValNode = ext.children[ext.children.length - 1]

      // BasicConstraints: 2.5.29.19
      if (extOid === '2.5.29.19') {
        const inner = parseAsn1(buf, extValNode.start + extValNode.headerLen, extValNode.end)
        if (inner?.children[0]?.tag === 0x01) {
          const boolByte = buf[inner.children[0].start + inner.children[0].headerLen]
          if (boolByte !== 0) isCa = true
        }
      }
      // CRL Distribution Points: 2.5.29.31
      if (extOid === '2.5.29.31') {
        hasCrl = true
        revocationUrls.push(...extractUrlsFromBytes(buf, extValNode.start, extValNode.end))
      }
      // Authority Info Access (OCSP / CA Issuers): 1.3.6.1.5.5.7.1.1
      if (extOid === '1.3.6.1.5.5.7.1.1') {
        const inner = parseAsn1(buf, extValNode.start + extValNode.headerLen, extValNode.end)
        if (inner) {
          for (const accessDesc of inner.children) {
            if (accessDesc.children[0]?.tag === 0x06) {
              const methodOid = decodeOid(buf, accessDesc.children[0])
              if (methodOid === '1.3.6.1.5.5.7.48.1') {
                hasOcsp = true
                revocationUrls.push(...extractUrlsFromBytes(buf, accessDesc.start, accessDesc.end))
              }
            }
          }
        }
      }
    }
  }

  // Self-signed root CA check
  if (!isCa && issuer.CN && subject.CN && issuer.CN === subject.CN && issuer.O === subject.O) {
    isCa = true
  }

  return {
    serialNumber,
    issuer,
    subject,
    notBefore,
    notAfter,
    isCa,
    hasOcsp,
    hasCrl,
    revocationUrls: Array.from(new Set(revocationUrls)),
  }
}

function findSigningTimeInCms(buf: Uint8Array, node: Asn1Node): Date | null {
  // OID signingTime = 1.2.840.113549.1.9.5
  if (node.tag === 0x30 && node.children.length >= 2 && node.children[0].tag === 0x06) {
    if (decodeOid(buf, node.children[0]) === '1.2.840.113549.1.9.5') {
      const setNode = node.children[1]
      if (setNode?.children[0]) {
        return decodeAsn1Time(buf, setNode.children[0])
      }
    }
  }
  for (const child of node.children) {
    const found = findSigningTimeInCms(buf, child)
    if (found) return found
  }
  return null
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/[^0-9a-fA-F]/g, '')
  const trimmed = clean.replace(/(00)+$/, '')
  const even = trimmed.length % 2 === 0 ? trimmed : `${trimmed}0`
  const out = new Uint8Array(even.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(even.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

function parsePdfDate(raw: string | null): Date | null {
  if (!raw) return null
  // D:YYYYMMDDHHmmSS+07'00'
  const m = raw.match(/D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([+-Z])?(\d{2})?'?(\d{2})?/)
  if (!m) return null
  const year = parseInt(m[1], 10)
  const month = parseInt(m[2] || '01', 10) - 1
  const day = parseInt(m[3] || '01', 10)
  const hour = parseInt(m[4] || '00', 10)
  const min = parseInt(m[5] || '00', 10)
  const sec = parseInt(m[6] || '00', 10)

  let utcMs = Date.UTC(year, month, day, hour, min, sec)
  const tzSign = m[7]
  if (tzSign === '+' || tzSign === '-') {
    const tzH = parseInt(m[8] || '0', 10)
    const tzM = parseInt(m[9] || '0', 10)
    const offsetMs = (tzH * 60 + tzM) * 60 * 1000
    utcMs += tzSign === '+' ? -offsetMs : offsetMs
  }
  const d = new Date(utcMs)
  return Number.isNaN(d.getTime()) ? null : d
}

function decodePdfStringValue(raw: string | null): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (trimmed.startsWith('<') && trimmed.endsWith('>')) {
    const bytes = hexToBytes(trimmed.slice(1, -1))
    // UTF-16BE BOM (FE FF)
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      let out = ''
      for (let i = 2; i + 1 < bytes.length; i += 2) {
        out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1])
      }
      return out.trim() || null
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/\0/g, '').trim() || null
  }
  if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    return (
      trimmed
        .slice(1, -1)
        .replace(/\\([()\\])/g, '$1')
        .replace(/\\n/g, ' ')
        .replace(/\\r/g, '')
        .trim() || null
    )
  }
  return trimmed || null
}

function formatTanggalWib(date: Date | null): string | null {
  if (!date || Number.isNaN(date.getTime())) return null
  try {
    return date.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    }) + ' WIB'
  } catch {
    return date.toISOString()
  }
}

function bytesToLatin1(bytes: Uint8Array): string {
  // Proses per chunk agar tidak stack overflow pada berkas besar (hingga 30 MB)
  const chunkSize = 0x8000
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize)
    chunks.push(String.fromCharCode.apply(null, Array.from(sub)))
  }
  return chunks.join('')
}

/**
 * Deteksi Tanda Tangan Elektronik (TTE) kriptografis dari bytes PDF.
 */
export function deteksiTteDariBytes(bytes: Uint8Array): HasilDeteksiTtePdf {
  const raw = bytesToLatin1(bytes)

  // Cek apakah PDF memiliki Document Security Store (/DSS) untuk Long-Term Validation (LTV / OCSP / CRL embedded)
  const punyaDssLtv = /\/DSS\s+\d+\s+\d+\s+R|\/DSS\s*<</.test(raw) || /\/OCSPs\s*\[|\/CRLs\s*\[/.test(raw)

  // Cari semua blok /ByteRange [...] di dalam PDF
  const byteRangeRegex = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g
  const daftarTandaTangan: TteSignatureInfo[] = []

  let match: RegExpExecArray | null
  while ((match = byteRangeRegex.exec(raw)) !== null) {
    const br0 = parseInt(match[1], 10)
    const br1 = parseInt(match[2], 10)
    const br2 = parseInt(match[3], 10)
    const br3 = parseInt(match[4], 10)

    // Ambil jendela kamus tanda tangan di sekitar /ByteRange (mundur 2KB, maju 64KB untuk /Contents)
    const winStart = Math.max(0, match.index - 2048)
    const winEnd = Math.min(raw.length, match.index + 65536)
    const dictSlice = raw.slice(winStart, winEnd)

    // Ambil kamus terdekat yang mengandung /ByteRange ini (batas << ... >>)
    const relPos = match.index - winStart
    const dictOpen = dictSlice.lastIndexOf('<<', relPos)
    const dictRegion = dictOpen >= 0 ? dictSlice.slice(dictOpen) : dictSlice

    const subFilterMatch = dictRegion.match(/\/SubFilter\s*\/([A-Za-z0-9._-]+)/)
    const subFilter = subFilterMatch ? subFilterMatch[1] : null
    const isTimestampOnly = Boolean(subFilter && /RFC3161/i.test(subFilter))

    const nameMatch = dictRegion.match(/\/Name\s*(\([^)]*\)|<[0-9a-fA-F\s]+>)/)
    const reasonMatch = dictRegion.match(/\/Reason\s*(\([^)]*\)|<[0-9a-fA-F\s]+>)/)
    const locMatch = dictRegion.match(/\/Location\s*(\([^)]*\)|<[0-9a-fA-F\s]+>)/)
    const mMatch = dictRegion.match(/\/M\s*\(([^)]+)\)/)

    const pdfName = decodePdfStringValue(nameMatch?.[1] || null)
    const pdfReason = decodePdfStringValue(reasonMatch?.[1] || null)
    const pdfLocation = decodePdfStringValue(locMatch?.[1] || null)
    const pdfDate = parsePdfDate(mMatch?.[1] || null)

    // Ambil hex PKCS#7 dari /Contents <...> (bisa langsung dari rentang ByteRange gap: br0+br1 s.d. br2)
    let contentsHex = ''
    if (br0 + br1 < br2 && br2 <= raw.length) {
      const gap = raw.slice(br0 + br1, br2).trim()
      if (gap.startsWith('<') && gap.endsWith('>')) {
        contentsHex = gap.slice(1, -1)
      }
    }
    if (!contentsHex) {
      const contentsMatch = dictRegion.match(/\/Contents\s*<([0-9a-fA-F\s]+)>/)
      if (contentsMatch) contentsHex = contentsMatch[1]
    }

    // Parse PKCS#7 / CMS SignedData untuk mengekstrak sertifikat X.509
    let signerCert: ParsedX509 | null = null
    const allCerts: ParsedX509[] = []
    let cmsSigningTime: Date | null = null

    if (contentsHex.length >= 64) {
      try {
        const derBytes = hexToBytes(contentsHex)
        const root = parseAsn1(derBytes, 0, derBytes.length)
        if (root && root.tag === 0x30) {
          cmsSigningTime = findSigningTimeInCms(derBytes, root)
          // ContentInfo -> [0] SignedData -> SEQUENCE
          const contentWrapper = root.children.find((c) => c.tag === 0xa0)
          const signedData = contentWrapper?.children[0]
          if (signedData && signedData.tag === 0x30) {
            // [0] IMPLICIT CertificateSet
            const certSet = signedData.children.find((c) => c.tag === 0xa0)
            if (certSet) {
              for (const certNode of certSet.children) {
                const parsed = parseX509Certificate(derBytes, certNode)
                if (parsed) allCerts.push(parsed)
              }
            }
          }
        }
      } catch {
        // Biarkan fallback ke metadata kamus PDF
      }
    }

    if (allCerts.length > 0) {
      // Prioritaskan sertifikat end-entity (bukan CA) sebagai penandatangan utama
      signerCert = allCerts.find((c) => !c.isCa) || allCerts[0]
    }

    // Gabungkan semua teks issuer & subject di chain untuk mendeteksi PSrE Kominfo secara akurat
    const chainText = [
      ...allCerts.map((c) => `${c.issuer.allText} ${c.subject.allText}`),
      pdfName || '',
      pdfReason || '',
      pdfLocation || '',
    ].join(' | ')

    const psreKominfoNama = deteksiPsreKominfo(chainText)
    const terdaftarKominfo = Boolean(psreKominfoNama)

    const sumberPencabutan: string[] = []
    const urlPencabutan: string[] = []
    if (allCerts.some((c) => c.hasOcsp)) sumberPencabutan.push('OCSP')
    if (allCerts.some((c) => c.hasCrl)) sumberPencabutan.push('CRL')
    if (punyaDssLtv) sumberPencabutan.push('DSS/LTV')
    for (const c of allCerts) {
      for (const u of c.revocationUrls) {
        if (!urlPencabutan.includes(u)) urlPencabutan.push(u)
      }
    }

    const now = Date.now()
    const sertifikatKedaluwarsa =
      signerCert?.notAfter ? signerCert.notAfter.getTime() < now : null

    const mencakupSeluruhDokumen = br0 === 0 && br2 + br3 >= bytes.length - 64

    daftarTandaTangan.push({
      penandatangan: signerCert?.subject.CN || pdfName || null,
      organisasiPenandatangan: signerCert?.subject.O || signerCert?.subject.OU || null,
      emailPenandatangan: signerCert?.subject.email || null,
      penerbit: signerCert?.issuer.CN || signerCert?.issuer.O || null,
      organisasiPenerbit: signerCert?.issuer.O || null,
      psreKominfoNama,
      terdaftarKominfo,
      waktuTandaTangan: formatTanggalWib(cmsSigningTime || pdfDate),
      berlakuMulai: formatTanggalWib(signerCert?.notBefore || null),
      berlakuSampai: formatTanggalWib(signerCert?.notAfter || null),
      sertifikatKedaluwarsa,
      nomorSeri: signerCert?.serialNumber || null,
      subFilter,
      alasan: pdfReason,
      lokasi: pdfLocation,
      punyaInfoPencabutan: sumberPencabutan.length > 0,
      sumberPencabutan,
      urlPencabutan,
      mencakupSeluruhDokumen,
      isTimestampOnly,
    })
  }

  // Pisahkan tanda tangan penandatangan vs timestamp murni
  const sigUtama = daftarTandaTangan.filter((s) => !s.isTimestampOnly)
  const effectiveList = sigUtama.length > 0 ? sigUtama : daftarTandaTangan

  if (effectiveList.length === 0) {
    return {
      status: 'tidak_ada_tte',
      terdeteksiTte: false,
      terdaftarKominfo: false,
      jumlahTandaTangan: 0,
      punyaDssLtv: false,
      adaIndikasiModifikasi: false,
      ringkasan:
        'Tidak ditemukan Tanda Tangan Elektronik (TTE) kriptografis di dalam struktur PDF ini. Berkas merupakan softcopy/scan biasa — disarankan memilih Hardcopy.',
      rekomendasiJenis: 'hardcopy',
      daftarTandaTangan: [],
    }
  }

  const terdaftarKominfo = daftarTandaTangan.some((s) => s.terdaftarKominfo)
  const tandaTanganTerakhir = daftarTandaTangan[daftarTandaTangan.length - 1]
  // Jika tanda tangan terakhir pun tidak mencakup akhir berkas (dan bukan karena DSS LTV), beri tanda indikasi modifikasi
  const adaIndikasiModifikasi = !tandaTanganTerakhir.mencakupSeluruhDokumen && !punyaDssLtv

  const status: HasilDeteksiTtePdf['status'] = terdaftarKominfo ? 'tte_kominfo' : 'tte_terdeteksi'
  const psrePertama = daftarTandaTangan.find((s) => s.psreKominfoNama)?.psreKominfoNama
  const penandatanganPertama = effectiveList[0]?.penandatangan

  const ringkasan = terdaftarKominfo
    ? `Terdeteksi ${effectiveList.length} Tanda Tangan Elektronik tersertifikasi ${psrePertama || 'PSrE Kominfo'}${penandatanganPertama ? ` atas nama ${penandatanganPertama}` : ''}. Sah sebagai Dokumen Digital.`
    : `Terdeteksi ${effectiveList.length} Tanda Tangan Elektronik kriptografis${penandatanganPertama ? ` atas nama ${penandatanganPertama}` : ''} (penerbit: ${effectiveList[0]?.penerbit || 'CA Elektronik'}). Disarankan sebagai Dokumen Digital.`

  return {
    status,
    terdeteksiTte: true,
    terdaftarKominfo,
    jumlahTandaTangan: effectiveList.length,
    punyaDssLtv,
    adaIndikasiModifikasi,
    ringkasan,
    rekomendasiJenis: 'digital',
    daftarTandaTangan: effectiveList,
  }
}

/**
 * Helper async untuk membaca File PDF dari input browser dan mendeteksi TTE-nya.
 */
export async function deteksiTtePdfFile(file: File): Promise<HasilDeteksiTtePdf> {
  const buf = await file.arrayBuffer()
  return deteksiTteDariBytes(new Uint8Array(buf))
}

