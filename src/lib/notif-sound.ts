const STORAGE_KEY = 'archiva_notif_sound_settings'

export interface NotifSoundSettings {
  muted: boolean
  volume: number // 0.0 - 1.0
}

const DEFAULT_SETTINGS: NotifSoundSettings = {
  muted: false,
  volume: 0.6,
}

export function getNotifSoundSettings(): NotifSoundSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_SETTINGS
    const parsed = JSON.parse(raw)
    return {
      muted: Boolean(parsed.muted),
      volume:
        typeof parsed.volume === 'number' && !Number.isNaN(parsed.volume)
          ? Math.min(1, Math.max(0, parsed.volume))
          : DEFAULT_SETTINGS.volume,
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function saveNotifSoundSettings(settings: NotifSoundSettings): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        muted: Boolean(settings.muted),
        volume: Math.min(1, Math.max(0, settings.volume)),
      })
    )
  } catch {
    // Abaikan jika localStorage tidak tersedia
  }
}

/**
 * Memainkan suara notifikasi 2-nada lembut menggunakan Web Audio API.
 * Tidak membutuhkan file audio eksternal.
 */
export function playNotifSound(options?: { force?: boolean; volumeOverride?: number }): void {
  if (typeof window === 'undefined') return

  const settings = getNotifSoundSettings()
  if (settings.muted && !options?.force) return

  const vol =
    typeof options?.volumeOverride === 'number'
      ? Math.min(1, Math.max(0, options.volumeOverride))
      : settings.volume

  if (vol <= 0) return

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return

    const ctx = new AudioCtx()
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {})
    }

    const now = ctx.currentTime
    const maxGain = Math.max(0.01, vol * 0.25)

    // Nada 1 (C6 = 1046.5 Hz)
    const osc1 = ctx.createOscillator()
    const gain1 = ctx.createGain()
    osc1.type = 'sine'
    osc1.frequency.setValueAtTime(1046.5, now)
    gain1.gain.setValueAtTime(0.0001, now)
    gain1.gain.exponentialRampToValueAtTime(maxGain, now + 0.02)
    gain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.22)
    osc1.connect(gain1)
    gain1.connect(ctx.destination)
    osc1.start(now)
    osc1.stop(now + 0.24)

    // Nada 2 (E6 = 1318.5 Hz)
    const osc2 = ctx.createOscillator()
    const gain2 = ctx.createGain()
    osc2.type = 'sine'
    osc2.frequency.setValueAtTime(1318.5, now + 0.11)
    gain2.gain.setValueAtTime(0.0001, now + 0.11)
    gain2.gain.exponentialRampToValueAtTime(maxGain, now + 0.13)
    gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.42)
    osc2.connect(gain2)
    gain2.connect(ctx.destination)
    osc2.start(now + 0.11)
    osc2.stop(now + 0.45)

    setTimeout(() => {
      ctx.close().catch(() => {})
    }, 600)
  } catch {
    // Abaikan jika browser memblokir autoplay audio sebelum interaksi user
  }
}

