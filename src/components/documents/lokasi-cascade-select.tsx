'use client'

import React, { useState, useEffect, useMemo } from 'react'
import { MapPin, Loader2, AlertCircle, Sparkles, Check } from 'lucide-react'

export interface LokasiItem {
  id: string
  kode?: string
  nama: string
  tingkat: 'Gedung' | 'Ruangan' | 'Rak'
  status?: 'Aktif' | 'Nonaktif'
  parent_id: string | null
  kapasitas_boks?: number
}

export interface LokasiCascadeValue {
  rakId: string
  lokasiString: string
  gedungNama: string
  ruanganNama: string
  rakNama: string
}

interface LokasiCascadeSelectProps {
  valueRakId?: string
  onChange: (val: LokasiCascadeValue | null) => void
  disabled?: boolean
  required?: boolean
  className?: string
  label?: string
  excludeInaktif?: boolean
  onlyInaktif?: boolean
}

export function LokasiCascadeSelect({
  valueRakId = '',
  onChange,
  disabled = false,
  required = true,
  className = '',
  label = 'LOKASI FISIK DARI MASTER LOKASI (GEDUNG > RUANGAN > RAK)',
  excludeInaktif = false,
  onlyInaktif = false,
}: LokasiCascadeSelectProps) {
  const [allLokasi, setAllLokasi] = useState<LokasiItem[]>([])
  const [boksCountByRak, setBoksCountByRak] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)

  const [selectedGedungId, setSelectedGedungId] = useState<string>('')
  const [selectedRuanganId, setSelectedRuanganId] = useState<string>('')
  const [selectedRakId, setSelectedRakId] = useState<string>(valueRakId)

  // 1. Fetch data Master Lokasi (hanya yang status Aktif) + jumlah boks per rak untuk Rekomendasi Rak
  useEffect(() => {
    let active = true
    async function load() {
      try {
        setLoading(true)
        const [res, boksRes] = await Promise.all([
          fetch('/api/lokasi?status=Aktif'),
          fetch('/api/boks').catch(() => null),
        ])
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Gagal memuat Master Lokasi')
        const counts: Record<string, number> = {}
        if (boksRes && boksRes.ok) {
          const boksJson = await boksRes.json()
          const boksArr = Array.isArray(boksJson.data) ? boksJson.data : []
          for (const b of boksArr) {
            if (b?.rak_id) counts[b.rak_id] = (counts[b.rak_id] || 0) + 1
          }
        }
        if (active) {
          // Pastikan hanya lokasi berstatus Aktif
          const activeOnly = (data.raw || []).filter(
            (l: LokasiItem) => !l.status || l.status === 'Aktif'
          )
          setAllLokasi(activeOnly)
          setBoksCountByRak(counts)
          setFetchError(null)
        }
      } catch (err: unknown) {
        if (active) {
          setFetchError(err instanceof Error ? err.message : 'Gagal memuat lokasi')
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [])

  // Helper deteksi lokasi inaktif
  const isInaktifName = (nama: string) => {
    const lower = nama.toLowerCase()
    return lower.includes('inaktif') || lower.includes('record')
  }

  // Pisahkan berdasarkan tingkat (hanya yang aktif)
  const gedungOptions = useMemo(() => {
    const aktifGedungs = allLokasi.filter(
      (l) => l.tingkat === 'Gedung' && l.status !== 'Nonaktif'
    )
    if (onlyInaktif) {
      const inaktifGedungs = aktifGedungs.filter((g) => {
        if (isInaktifName(g.nama)) return true
        const ruangans = allLokasi.filter(
          (r) => r.tingkat === 'Ruangan' && r.parent_id === g.id && r.status !== 'Nonaktif'
        )
        return ruangans.some((r) => {
          if (isInaktifName(r.nama)) return true
          return allLokasi.some(
            (k) => k.tingkat === 'Rak' && k.parent_id === r.id && k.status !== 'Nonaktif' && isInaktifName(k.nama)
          )
        })
      })
      return inaktifGedungs.length > 0 ? inaktifGedungs : aktifGedungs
    }
    if (excludeInaktif) {
      return aktifGedungs.filter((l) => !isInaktifName(l.nama))
    }
    return aktifGedungs
  }, [allLokasi, excludeInaktif, onlyInaktif])

  const ruanganOptions = useMemo(() => {
    if (!selectedGedungId) return []
    const aktifRuangans = allLokasi.filter(
      (l) => l.tingkat === 'Ruangan' && l.parent_id === selectedGedungId && l.status !== 'Nonaktif'
    )
    if (onlyInaktif) {
      const selectedGedung = allLokasi.find((l) => l.id === selectedGedungId)
      if (selectedGedung && isInaktifName(selectedGedung.nama)) {
        return aktifRuangans
      }
      const inaktifRuangans = aktifRuangans.filter((r) => {
        if (isInaktifName(r.nama)) return true
        return allLokasi.some(
          (k) => k.tingkat === 'Rak' && k.parent_id === r.id && k.status !== 'Nonaktif' && isInaktifName(k.nama)
        )
      })
      return inaktifRuangans.length > 0 ? inaktifRuangans : aktifRuangans
    }
    if (excludeInaktif) {
      return aktifRuangans.filter((l) => !l.nama.toLowerCase().includes('inaktif'))
    }
    return aktifRuangans
  }, [allLokasi, selectedGedungId, excludeInaktif, onlyInaktif])

  const rakOptions = useMemo(() => {
    if (!selectedRuanganId) return []
    const aktifRaks = allLokasi.filter(
      (l) => l.tingkat === 'Rak' && l.parent_id === selectedRuanganId && l.status !== 'Nonaktif'
    )
    if (onlyInaktif) {
      const selectedGedung = allLokasi.find((l) => l.id === selectedGedungId)
      const selectedRuangan = allLokasi.find((l) => l.id === selectedRuanganId)
      if (
        (selectedGedung && isInaktifName(selectedGedung.nama)) ||
        (selectedRuangan && isInaktifName(selectedRuangan.nama))
      ) {
        return aktifRaks
      }
      const inaktifRaks = aktifRaks.filter((k) => isInaktifName(k.nama))
      return inaktifRaks.length > 0 ? inaktifRaks : aktifRaks
    }
    if (excludeInaktif) {
      return aktifRaks.filter((l) => !l.nama.toLowerCase().includes('inaktif'))
    }
    return aktifRaks
  }, [allLokasi, selectedGedungId, selectedRuanganId, excludeInaktif, onlyInaktif])

  // Inisialisasi awal bila valueRakId sudah ada
  useEffect(() => {
    if (valueRakId && allLokasi.length > 0) {
      const rak = allLokasi.find((l) => l.id === valueRakId && l.tingkat === 'Rak')
      if (rak && rak.parent_id) {
        const ruangan = allLokasi.find((l) => l.id === rak.parent_id && l.tingkat === 'Ruangan')
        if (ruangan && ruangan.parent_id) {
          const gedung = allLokasi.find((l) => l.id === ruangan.parent_id && l.tingkat === 'Gedung')
          if (gedung) {
            setSelectedGedungId(gedung.id)
            setSelectedRuanganId(ruangan.id)
            setSelectedRakId(rak.id)
            onChange({
              rakId: rak.id,
              lokasiString: `${gedung.nama} > ${ruangan.nama} > ${rak.nama}`,
              gedungNama: gedung.nama,
              ruanganNama: ruangan.nama,
              rakNama: rak.nama,
            })
            return
          }
        }
      }
    }
    // Default: jika belum ada pilihan, pilih otomatis tingkat pertama bila tersedia
    if (!selectedGedungId && gedungOptions.length > 0) {
      const firstG = gedungOptions[0]
      setSelectedGedungId(firstG.id)
      const firstR = allLokasi.find(
        (l) => l.tingkat === 'Ruangan' && l.parent_id === firstG.id && l.status !== 'Nonaktif'
      )
      if (firstR) {
        setSelectedRuanganId(firstR.id)
        const firstK = allLokasi.find(
          (l) => l.tingkat === 'Rak' && l.parent_id === firstR.id && l.status !== 'Nonaktif'
        )
        if (firstK) {
          setSelectedRakId(firstK.id)
          const locStr = `${firstG.nama} > ${firstR.nama} > ${firstK.nama}`
          onChange({
            rakId: firstK.id,
            lokasiString: locStr,
            gedungNama: firstG.nama,
            ruanganNama: firstR.nama,
            rakNama: firstK.nama,
          })
        }
      }
    }
  }, [allLokasi, valueRakId, gedungOptions])

  // Handler pergantian Gedung
  const handleGedungChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const gid = e.target.value
    setSelectedGedungId(gid)
    setSelectedRuanganId('')
    setSelectedRakId('')

    // Reset pilihan anak
    const availableR = allLokasi.filter(
      (l) => l.tingkat === 'Ruangan' && l.parent_id === gid && l.status !== 'Nonaktif'
    )
    if (availableR.length > 0) {
      const firstR = availableR[0]
      setSelectedRuanganId(firstR.id)
      const availableK = allLokasi.filter(
        (l) => l.tingkat === 'Rak' && l.parent_id === firstR.id && l.status !== 'Nonaktif'
      )
      if (availableK.length > 0) {
        const firstK = availableK[0]
        setSelectedRakId(firstK.id)
        const g = allLokasi.find((l) => l.id === gid)
        const locStr = `${g?.nama || ''} > ${firstR.nama} > ${firstK.nama}`
        onChange({
          rakId: firstK.id,
          lokasiString: locStr,
          gedungNama: g?.nama || '',
          ruanganNama: firstR.nama,
          rakNama: firstK.nama,
        })
        return
      }
    }
    onChange(null)
  }

  // Handler pergantian Ruangan
  const handleRuanganChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const rid = e.target.value
    setSelectedRuanganId(rid)
    setSelectedRakId('')

    const availableK = allLokasi.filter(
      (l) => l.tingkat === 'Rak' && l.parent_id === rid && l.status !== 'Nonaktif'
    )
    if (availableK.length > 0) {
      const firstK = availableK[0]
      setSelectedRakId(firstK.id)
      const g = allLokasi.find((l) => l.id === selectedGedungId)
      const r = allLokasi.find((l) => l.id === rid)
      const locStr = `${g?.nama || ''} > ${r?.nama || ''} > ${firstK.nama}`
      onChange({
        rakId: firstK.id,
        lokasiString: locStr,
        gedungNama: g?.nama || '',
        ruanganNama: r?.nama || '',
        rakNama: firstK.nama,
      })
      return
    }
    onChange(null)
  }

  // Handler pergantian Rak
  const handleRakChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const kid = e.target.value
    setSelectedRakId(kid)

    if (!kid) {
      onChange(null)
      return
    }

    const g = allLokasi.find((l) => l.id === selectedGedungId)
    const r = allLokasi.find((l) => l.id === selectedRuanganId)
    const k = allLokasi.find((l) => l.id === kid)

    if (g && r && k) {
      const locStr = `${g.nama} > ${r.nama} > ${k.nama}`
      onChange({
        rakId: k.id,
        lokasiString: locStr,
        gedungNama: g.nama,
        ruanganNama: r.nama,
        rakNama: k.nama,
      })
    } else {
      onChange(null)
    }
  }

  const rekomendasiRaks = useMemo(() => {
    const byId = new Map<string, LokasiItem>()
    for (const l of allLokasi) byId.set(l.id, l)
    const list: {
      rakId: string
      rakNama: string
      ruanganId: string
      ruanganNama: string
      gedungId: string
      gedungNama: string
      lokasiString: string
      terisiBoks: number
      kapasitasBoks: number
      sisaBoks: number
      persen: number
    }[] = []

    for (const rak of allLokasi) {
      if (rak.tingkat !== 'Rak' || rak.status === 'Nonaktif') continue
      const ruangan = rak.parent_id ? byId.get(rak.parent_id) : undefined
      const gedung = ruangan?.parent_id ? byId.get(ruangan.parent_id) : undefined
      if (!ruangan || !gedung || ruangan.status === 'Nonaktif' || gedung.status === 'Nonaktif') continue
      if (excludeInaktif) {
        const gabungan = `${gedung.nama} ${ruangan.nama} ${rak.nama}`.toLowerCase()
        if (gabungan.includes('inaktif') || gabungan.includes('record')) continue
      }
      const terisiBoks = boksCountByRak[rak.id] || 0
      const kapasitasBoks = Math.max(terisiBoks, Number(rak.kapasitas_boks) || 5)
      const sisaBoks = Math.max(0, kapasitasBoks - terisiBoks)
      if (sisaBoks <= 0) continue
      const persen = Math.min(100, Math.round((terisiBoks / Math.max(1, kapasitasBoks)) * 100))
      list.push({
        rakId: rak.id,
        rakNama: rak.nama,
        ruanganId: ruangan.id,
        ruanganNama: ruangan.nama,
        gedungId: gedung.id,
        gedungNama: gedung.nama,
        lokasiString: `${gedung.nama} > ${ruangan.nama} > ${rak.nama}`,
        terisiBoks,
        kapasitasBoks,
        sisaBoks,
        persen,
      })
    }

    list.sort((a, b) => a.persen - b.persen || b.sisaBoks - a.sisaBoks || a.rakNama.localeCompare(b.rakNama, 'id'))
    return list.slice(0, 3)
  }, [allLokasi, boksCountByRak, excludeInaktif])

  const handleSelectRekomendasiRak = (item: (typeof rekomendasiRaks)[number]) => {
    if (disabled) return
    setSelectedGedungId(item.gedungId)
    setSelectedRuanganId(item.ruanganId)
    setSelectedRakId(item.rakId)
    onChange({
      rakId: item.rakId,
      lokasiString: item.lokasiString,
      gedungNama: item.gedungNama,
      ruanganNama: item.ruanganNama,
      rakNama: item.rakNama,
    })
  }

  const selectedLocString = useMemo(() => {
    if (!selectedGedungId || !selectedRuanganId || !selectedRakId) return ''
    const g = allLokasi.find((l) => l.id === selectedGedungId)
    const r = allLokasi.find((l) => l.id === selectedRuanganId)
    const k = allLokasi.find((l) => l.id === selectedRakId)
    if (g && r && k) {
      return `${g.nama} > ${r.nama} > ${k.nama}`
    }
    return ''
  }, [allLokasi, selectedGedungId, selectedRuanganId, selectedRakId])

  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex items-center justify-between">
        <label className="block text-xs font-bold text-[#1A1A1A] uppercase tracking-wider flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-[#1E3A5F]" />
          <span>{label}</span>
          {required && <span className="text-red-500">*</span>}
        </label>
        {loading && (
          <span className="text-[11px] text-[#64748B] flex items-center gap-1">
            <Loader2 className="w-3 h-3 animate-spin" /> Memuat master lokasi...
          </span>
        )}
      </div>

      {fetchError ? (
        <div className="p-2.5 bg-[#FEF2F2] border border-[#FCA5A5] rounded text-xs text-[#991B1B] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{fetchError}</span>
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* Rekomendasi Rak 1-Klik agar tidak perlu buka Master Lokasi */}
          {!loading && rekomendasiRaks.length > 0 && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-sans">
                <span className="font-bold text-emerald-900 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Rekomendasi Rak Siap Diisi (klik langsung):</span>
                </span>
                <span className="text-[10px] text-emerald-700 hidden sm:inline">
                  Urut dari paling longgar
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                {rekomendasiRaks.map((rek, idx) => {
                  const isActive = selectedRakId === rek.rakId
                  return (
                    <button
                      key={rek.rakId}
                      type="button"
                      disabled={disabled}
                      onClick={() => handleSelectRekomendasiRak(rek)}
                      className={`text-left rounded-md border px-2.5 py-1.5 transition-all cursor-pointer font-sans ${
                        isActive
                          ? 'border-[#0284C7] bg-white ring-1 ring-[#0284C7]'
                          : 'border-emerald-200/90 bg-white/90 hover:border-emerald-400'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold text-[#0F172A] truncate">
                          {rek.rakNama}
                        </span>
                        {isActive ? (
                          <Check className="w-3.5 h-3.5 text-[#0284C7] shrink-0" />
                        ) : idx === 0 ? (
                          <span className="text-[9px] font-bold uppercase px-1 py-0.5 rounded bg-emerald-100 text-emerald-800 shrink-0">
                            Utama
                          </span>
                        ) : null}
                      </div>
                      <p className="text-[10px] text-[#64748B] truncate">
                        {rek.gedungNama} &gt; {rek.ruanganNama}
                      </p>
                      <p className="text-[10px] font-mono font-semibold text-emerald-700 mt-0.5">
                        Sisa {rek.sisaBoks}/{rek.kapasitasBoks} box
                      </p>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Grid 3 Dropdown Bertingkat */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {/* 1. GEDUNG */}
            <div>
              <span className="flex items-end h-7 text-[10px] font-mono text-[#64748B] mb-1 leading-tight">
                1. TINGKAT GEDUNG
              </span>
              <select
                required={required}
                disabled={disabled || loading}
                value={selectedGedungId}
                onChange={handleGedungChange}
                className="w-full h-10 px-2.5 text-xs font-mono bg-white border border-[#CBD7E3] rounded-md focus:outline-none focus:border-[#1E3A5F] text-[#111827] disabled:bg-[#F1F5F9]"
              >
                <option value="">-- Pilih Gedung --</option>
                {gedungOptions.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.nama} {g.kode ? `(${g.kode})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* 2. RUANGAN */}
            <div>
              <span className="flex items-end h-7 text-[10px] font-mono text-[#64748B] mb-1 leading-tight">
                2. TINGKAT RUANGAN
              </span>
              <select
                required={required}
                disabled={disabled || loading || !selectedGedungId}
                value={selectedRuanganId}
                onChange={handleRuanganChange}
                className="w-full h-10 px-2.5 text-xs font-mono bg-white border border-[#CBD7E3] rounded-md focus:outline-none focus:border-[#1E3A5F] text-[#111827] disabled:bg-[#F1F5F9]"
              >
                <option value="">-- Pilih Ruangan --</option>
                {ruanganOptions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nama} {r.kode ? `(${r.kode})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* 3. RAK */}
            <div>
              <span className="flex items-end h-7 text-[10px] font-mono text-[#64748B] mb-1 leading-tight">
                3. TINGKAT RAK (WADAH BOX)
              </span>
              <select
                required={required}
                disabled={disabled || loading || !selectedRuanganId}
                value={selectedRakId}
                onChange={handleRakChange}
                className="w-full h-10 px-2.5 text-xs font-mono bg-white border border-[#CBD7E3] rounded-md focus:outline-none focus:border-[#1E3A5F] text-[#111827] disabled:bg-[#F1F5F9]"
              >
                <option value="">-- Pilih Rak --</option>
                {rakOptions.map((k) => {
                  const terisi = boksCountByRak[k.id] || 0
                  const kap = Math.max(terisi, Number(k.kapasitas_boks) || 5)
                  const sisa = Math.max(0, kap - terisi)
                  return (
                    <option key={k.id} value={k.id}>
                      {k.nama} {k.kode ? `(${k.kode})` : ''} — Sisa {sisa}/{kap} box
                    </option>
                  )
                })}
              </select>
            </div>
          </div>

          {/* Konfirmasi Hirarki Lokasi Resmi */}
          {selectedLocString ? (
            <div className="p-2.5 bg-[#F0F7FF] border border-[#BAE6FD] rounded-md flex items-center justify-between text-xs font-mono">
              <span className="text-[#0369A1] font-semibold flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#0284C7] shrink-0" />
                <span>{selectedLocString}</span>
              </span>
              <span className="text-[10px] bg-[#E0F2FE] text-[#0369A1] px-2 py-0.5 rounded font-bold border border-[#BAE6FD]">
                TERDAFTAR DI MASTER
              </span>
            </div>
          ) : (
            <p className="text-[11px] text-[#E11D48] italic font-mono">
              * Wajib memilih hingga tingkat Rak dari Master Lokasi (bukan ketik bebas).
            </p>
          )}
        </div>
      )}
    </div>
  )
}
