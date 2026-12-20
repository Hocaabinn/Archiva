'use client'

import React, { useEffect, useState, useRef } from 'react'
import { Box, CheckCircle2, Loader2, PlusCircle, AlertCircle, Sparkles } from 'lucide-react'

export interface BoksItemAPI {
  id: string
  nomor_boks: string
  rak_id: string
  status: 'Aktif' | 'Penuh'
  jumlah_lembar_terisi: number
  kapasitas_maks_lembar: number
  sisa_lembar: number
  persentase_lembar: number
  kondisi_isi: string
  cukup_untuk_dokumen: boolean
}

export interface RekomendasiBoksAPI {
  mode: 'boks_lama' | 'boks_baru'
  boks: BoksItemAPI | null
  nomor_boks_baru: string
  kapasitas_maks_lembar: number
  jumlah_halaman: number
  sisa_setelah_simpan: number
  jumlah_boks_dibutuhkan?: number
  alasan: string
}

export interface PilihanBoksValue {
  mode: 'boks_lama' | 'boks_baru'
  boksId: string | null
  nomorBoks: string
  sisaLembar: number
  kapasitasMaks: number
  isRekomendasi: boolean
}

interface RekomendasiBoksPickerProps {
  rakId?: string | null
  jumlahHalaman: number
  excludeDokumenId?: string | null
  initialBoksId?: string | null
  value: PilihanBoksValue | null
  onChange: (val: PilihanBoksValue | null) => void
  disabled?: boolean
}

export function RekomendasiBoksPicker({
  rakId,
  jumlahHalaman,
  excludeDokumenId,
  initialBoksId,
  value,
  onChange,
  disabled = false,
}: RekomendasiBoksPickerProps) {
  const [boksList, setBoksList] = useState<BoksItemAPI[]>([])
  const [rekomendasi, setRekomendasi] = useState<RekomendasiBoksAPI | null>(null)
  const [kapasitasMaks, setKapasitasMaks] = useState<number>(500)
  const [nomorBoksBaru, setNomorBoksBaru] = useState<string>('01')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  const lembarEfektif = Math.max(1, Number.isFinite(jumlahHalaman) && jumlahHalaman > 0 ? Math.floor(jumlahHalaman) : 1)

  useEffect(() => {
    if (!rakId) {
      setBoksList([])
      setRekomendasi(null)
      setError(null)
      onChangeRef.current(null)
      return
    }

    let active = true
    const controller = new AbortController()

    async function loadRekomendasi() {
      setLoading(true)
      setError(null)
      try {
        const params = new URLSearchParams({
          rak_id: rakId!,
          jumlah_halaman: String(lembarEfektif),
        })
        if (excludeDokumenId) {
          params.set('exclude_dokumen_id', excludeDokumenId)
        }
        const res = await fetch(`/api/boks?${params.toString()}`, { signal: controller.signal })
        const json = await res.json()
        if (!res.ok) throw new Error(json.error || 'Gagal memuat rekomendasi boks')

        if (!active) return
        const list: BoksItemAPI[] = Array.isArray(json.data) ? json.data : []
        const rek: RekomendasiBoksAPI | null = json.rekomendasi || null
        const kap = Number(json.kapasitas_maks_lembar) || 500
        const nextNo = json.nomor_boks_baru || '01'

        setBoksList(list)
        setRekomendasi(rek)
        setKapasitasMaks(kap)
        setNomorBoksBaru(nextNo)

        // Prioritaskan initialBoksId jika ada di rak ini & masih muat; jika tidak pakai rekomendasi sistem
        if (initialBoksId) {
          const existing = list.find((b) => b.id === initialBoksId && b.cukup_untuk_dokumen)
          if (existing) {
            onChangeRef.current({
              mode: 'boks_lama',
              boksId: existing.id,
              nomorBoks: existing.nomor_boks,
              sisaLembar: existing.sisa_lembar,
              kapasitasMaks: kap,
              isRekomendasi: rek?.mode === 'boks_lama' && rek.boks?.id === existing.id,
            })
            return
          }
        }

        if (rek) {
          if (rek.mode === 'boks_lama' && rek.boks) {
            onChangeRef.current({
              mode: 'boks_lama',
              boksId: rek.boks.id,
              nomorBoks: rek.boks.nomor_boks,
              sisaLembar: rek.boks.sisa_lembar,
              kapasitasMaks: kap,
              isRekomendasi: true,
            })
          } else {
            onChangeRef.current({
              mode: 'boks_baru',
              boksId: null,
              nomorBoks: rek.nomor_boks_baru || nextNo,
              sisaLembar: kap,
              kapasitasMaks: kap,
              isRekomendasi: true,
            })
          }
        }
      } catch (err: unknown) {
        if (!active || (err instanceof DOMException && err.name === 'AbortError')) return
        setError(err instanceof Error ? err.message : 'Gagal memuat rekomendasi boks')
      } finally {
        if (active) setLoading(false)
      }
    }

    loadRekomendasi()
    return () => {
      active = false
      controller.abort()
    }
  }, [rakId, lembarEfektif, excludeDokumenId, initialBoksId])

  if (!rakId) {
    return (
      <div className="rounded-xl border border-dashed border-[#BAE6FD] bg-[#F8FBFE] px-4 py-3 text-[11px] font-sans text-[#64748B] flex items-center gap-2.5">
        <Box className="w-4 h-4 text-[#0284C7] shrink-0" />
        <span>
          Pilih <strong>Gedung &gt; Ruangan &gt; Rak</strong> di atas untuk melihat <strong>Rekomendasi Boks</strong> otomatis berdasarkan jumlah halaman fisik (<strong>{lembarEfektif} lembar</strong>).
        </span>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-[#BAE6FD] bg-[#F0F9FF]/60 px-4 py-3 text-xs font-sans text-[#0369A1] flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-[#0284C7]" />
        <span>Menghitung kapasitas boks di rak untuk {lembarEfektif} lembar...</span>
      </div>
    )
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-sans text-red-700 flex items-center gap-2">
        <AlertCircle className="w-4 h-4 shrink-0" />
        <span>{error}</span>
      </div>
    )
  }

  const pilihBoksLama = (b: BoksItemAPI) => {
    if (disabled || !b.cukup_untuk_dokumen) return
    onChange({
      mode: 'boks_lama',
      boksId: b.id,
      nomorBoks: b.nomor_boks,
      sisaLembar: b.sisa_lembar,
      kapasitasMaks: kapasitasMaks,
      isRekomendasi: rekomendasi?.mode === 'boks_lama' && rekomendasi.boks?.id === b.id,
    })
  }

  const pilihBoksBaru = () => {
    if (disabled) return
    onChange({
      mode: 'boks_baru',
      boksId: null,
      nomorBoks: nomorBoksBaru,
      sisaLembar: kapasitasMaks,
      kapasitasMaks: kapasitasMaks,
      isRekomendasi: rekomendasi?.mode === 'boks_baru',
    })
  }

  return (
    <div className="rounded-xl border border-[#BAE6FD] bg-[#F8FBFE] p-3.5 space-y-3 font-sans">
      {/* Header & Ringkasan Rekomendasi */}
      {rekomendasi && (
        <div
          className={`rounded-lg border px-3.5 py-2.5 flex items-start gap-2.5 ${
            rekomendasi.mode === 'boks_lama'
              ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900'
              : 'border-amber-200 bg-amber-50/80 text-amber-900'
          }`}
        >
          <Sparkles
            className={`w-4 h-4 mt-0.5 shrink-0 ${
              rekomendasi.mode === 'boks_lama' ? 'text-emerald-600' : 'text-amber-600'
            }`}
          />
          <div className="text-[11px] leading-relaxed flex-1">
            <div className="flex flex-wrap items-center gap-1.5 font-bold">
              <span>
                Rekomendasi Boks:{' '}
                <span className="font-mono">
                  BOX-{rekomendasi.mode === 'boks_lama' && rekomendasi.boks ? rekomendasi.boks.nomor_boks : rekomendasi.nomor_boks_baru}
                </span>
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide ${
                  rekomendasi.mode === 'boks_lama'
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                    : 'bg-amber-100 text-amber-800 border border-amber-200'
                }`}
              >
                {rekomendasi.mode === 'boks_lama' ? 'Boks Lama (Muat)' : 'Boks Baru'}
              </span>
            </div>
            <p className="mt-0.5 opacity-90">{rekomendasi.alasan}</p>
          </div>
        </div>
      )}

      {/* Pilihan Boks pada Rak Terpilih */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-bold uppercase tracking-wider text-[#0F172A]">
            Pilih Boks Tujuan (Kebutuhan: {lembarEfektif} lembar)
          </span>
          <span className="text-[10px] font-mono text-[#64748B]">
            Maks {kapasitasMaks} lembar/boks
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {boksList.map((b) => {
            const isSelected = value?.mode === 'boks_lama' && value.boksId === b.id
            const isRek = rekomendasi?.mode === 'boks_lama' && rekomendasi.boks?.id === b.id
            const tidakCukup = !b.cukup_untuk_dokumen
            const sisaSetelah = Math.max(0, b.sisa_lembar - lembarEfektif)

            return (
              <button
                key={b.id}
                type="button"
                disabled={disabled || tidakCukup}
                onClick={() => pilihBoksLama(b)}
                className={`text-left rounded-lg border p-2.5 transition-all ${
                  isSelected
                    ? 'border-[#0284C7] bg-white ring-1 ring-[#0284C7] shadow-2xs'
                    : tidakCukup
                      ? 'border-slate-200 bg-slate-100/70 opacity-60 cursor-not-allowed'
                      : 'border-[#CBD7E3] bg-white hover:border-[#38BDF8] cursor-pointer'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <Box className={`w-3.5 h-3.5 ${isSelected ? 'text-[#0284C7]' : 'text-[#64748B]'}`} />
                    <span className="font-mono font-bold text-xs text-[#0F172A]">BOX-{b.nomor_boks}</span>
                    {isRek && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-bold uppercase">
                        Rekomendasi
                      </span>
                    )}
                  </div>
                  {isSelected ? (
                    <CheckCircle2 className="w-4 h-4 text-[#0284C7] shrink-0" />
                  ) : tidakCukup ? (
                    <span className="text-[10px] font-semibold text-red-600">
                      {b.status === 'Penuh' || b.sisa_lembar === 0 ? 'Penuh' : 'Tidak cukup'}
                    </span>
                  ) : (
                    <span className="text-[10px] font-semibold text-emerald-700">Muat</span>
                  )}
                </div>

                <div className="mt-1.5 w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      b.persentase_lembar >= 90
                        ? 'bg-red-500'
                        : b.persentase_lembar >= 65
                          ? 'bg-amber-500'
                          : 'bg-[#0284C7]'
                    }`}
                    style={{ width: `${Math.min(100, b.persentase_lembar)}%` }}
                  />
                </div>

                <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-[#64748B]">
                  <span>
                    Terisi {b.jumlah_lembar_terisi}/{b.kapasitas_maks_lembar}
                  </span>
                  <span>
                    {tidakCukup ? `Sisa ${b.sisa_lembar} lbr` : `Sisa ${b.sisa_lembar} → ${sisaSetelah} lbr`}
                  </span>
                </div>
              </button>
            )
          })}

          {/* Opsi Buat Boks Baru */}
          <button
            type="button"
            disabled={disabled}
            onClick={pilihBoksBaru}
            className={`text-left rounded-lg border p-2.5 transition-all ${
              value?.mode === 'boks_baru'
                ? 'border-[#0284C7] bg-white ring-1 ring-[#0284C7] shadow-2xs'
                : 'border-dashed border-[#94A3B8] bg-white/80 hover:border-[#0284C7] cursor-pointer'
            }`}
          >
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                <PlusCircle
                  className={`w-3.5 h-3.5 ${
                    value?.mode === 'boks_baru' ? 'text-[#0284C7]' : 'text-[#64748B]'
                  }`}
                />
                <span className="font-mono font-bold text-xs text-[#0F172A]">
                  BOX-{nomorBoksBaru} (Boks Baru)
                </span>
                {rekomendasi?.mode === 'boks_baru' && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-bold uppercase">
                    Rekomendasi
                  </span>
                )}
              </div>
              {value?.mode === 'boks_baru' && (
                <CheckCircle2 className="w-4 h-4 text-[#0284C7] shrink-0" />
              )}
            </div>
            <p className="mt-1 text-[10px] text-[#64748B]">
              {lembarEfektif > kapasitasMaks
                ? `Dokumen dipecah berurutan ke ${Math.ceil(lembarEfektif / kapasitasMaks)} boks baru mulai boks ini (maks ${kapasitasMaks} lembar/boks).`
                : `Buat boks baru kosong (${kapasitasMaks} lembar) di rak ini. Sisa setelah simpan: ${Math.max(0, kapasitasMaks - lembarEfektif)} lbr.`}
            </p>
          </button>
        </div>
      </div>
    </div>
  )
}

