import crypto from 'crypto'

const SECRET =
  process.env.QR_TOKEN_SECRET ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'archiva-qr-verification-secret-2026'

/**
 * Menghasilkan token verifikasi 8 karakter (huruf besar + angka) berbasis HMAC-SHA256
 * untuk disematkan ke dalam QR stiker fisik: `KODE_ARSIP|TOKEN`.
 */
export function generateQrToken(kodeArsip: string): string {
  const normalized = kodeArsip.trim().toUpperCase()
  return crypto
    .createHmac('sha256', SECRET)
    .update(normalized)
    .digest('hex')
    .slice(0, 8)
    .toUpperCase()
}

export function buildQrPayload(kodeArsip: string): string {
  const normalized = kodeArsip.trim().toUpperCase()
  return `${normalized}|${generateQrToken(normalized)}`
}

export function parseQrPayload(raw: string): { kodeArsip: string; token: string | null } {
  const trimmed = raw.trim()
  const sepIdx = trimmed.indexOf('|')
  if (sepIdx === -1) {
    return { kodeArsip: trimmed.toUpperCase(), token: null }
  }
  const kodeArsip = trimmed.slice(0, sepIdx).trim().toUpperCase()
  const token = trimmed.slice(sepIdx + 1).trim().toUpperCase()
  return { kodeArsip, token: token || null }
}

export function verifyQrPayload(raw: string): {
  valid: boolean
  kodeArsip: string
  reason?: string
} {
  const { kodeArsip, token } = parseQrPayload(raw)
  if (!kodeArsip) {
    return { valid: false, kodeArsip: '', reason: 'Kode QR kosong.' }
  }
  if (!token) {
    return {
      valid: false,
      kodeArsip,
      reason: 'Token verifikasi fisik tidak ditemukan. Wajib scan stiker QR asli pada berkas fisik.',
    }
  }
  const expected = generateQrToken(kodeArsip)
  if (token.length !== expected.length) {
    return {
      valid: false,
      kodeArsip,
      reason: 'Token verifikasi QR tidak valid.',
    }
  }
  const isMatch = crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected))
  if (!isMatch) {
    return {
      valid: false,
      kodeArsip,
      reason: 'Token verifikasi QR tidak cocok dengan stiker fisik resmi.',
    }
  }
  return { valid: true, kodeArsip }
}

