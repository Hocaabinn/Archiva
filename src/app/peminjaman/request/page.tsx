'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { AppLayout } from '@/components/layout/app-layout'
import { hitungJumlahKata, MIN_KATA_KEPERLUAN } from '@/lib/peminjaman-validasi'
import {
  Search,
  Send,
  FileText,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowLeft,
} from 'lucide-react'
import Link from 'next/link'

interface DokumenPinjam {
  id: string
  kode_arsip: string
  judul: string
  status?: string
  lokasi_saat_ini?: string | null
  tanggal_dokumen?: string | null
}

export default function RequestPeminjamanPage() {
  const router = useRouter()
  const supabase = createClient()

  const [loading, setLoading] = useState(true)
  const [docs, setDocs] = useState<DokumenPinjam[]>([])
  const [search, setSearch] = useState('')
  const [selectedDocId, setSelectedDocId] = useState('')
  const [keperluan, setKeperluan] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  useEffect(() => {
    const loadDocs = async () => {
      setLoading(true)
      try {
        const { data, error } = await supabase
          .from('dokumen')
          .select('id, kode_arsip, judul, status, lokasi_saat_ini, tanggal_dokumen')
          .in('status', ['aktif', 'inaktif'])
          .order('created_at', { ascending: false })

        if (error) throw error
        setDocs((data as DokumenPinjam[]) || [])
      } catch (err: any) {
        setErrorMsg(err?.message || 'Gagal memuat daftar dokumen inaktif.')
      } finally {
        setLoading(false)
      }
    }
    loadDocs()
  }, [supabase])

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return docs
    return docs.filter(
      (d) =>
        d.kode_arsip.toLowerCase().includes(q) ||
        d.judul.toLowerCase().includes(q) ||
        (d.lokasi_saat_ini || '').toLowerCase().includes(q)
    )
  }, [docs, search])

  const selectedDoc = useMemo(
    () => docs.find((d) => d.id === selectedDocId) || null,
    [docs, selectedDocId]
  )

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    setSuccessMsg(null)

    if (!selectedDocId) {
      setErrorMsg('Pilih dokumen inaktif yang ingin dipinjam terlebih dahulu.')
      return
    }
    if (!keperluan.trim()) {
      setErrorMsg('Keperluan peminjaman wajib diisi.')
      return
    }
    const jumlahKata = hitungJumlahKata(keperluan)
    if (jumlahKata < MIN_KATA_KEPERLUAN) {
      setErrorMsg(`Keperluan peminjaman minimal ${MIN_KATA_KEPERLUAN} kata (saat ini ${jumlahKata} kata).`)
      return
    }

    setSubmitting(true)
    try {
      const res = await fetch('/api/peminjaman/ajukan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dokumen_id: selectedDocId,
          keperluan: keperluan.trim(),
        }),
      })
      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error || 'Gagal mengajukan peminjaman arsip.')
      }

      setSuccessMsg('Permintaan peminjaman arsip berhasil dikirim ke PIC Arsip Inaktif.')
      setSelectedDocId('')
      setKeperluan('')
      setTimeout(() => {
        router.push('/peminjaman')
      }, 1200)
    } catch (err: any) {
      setErrorMsg(err?.message || 'Terjadi kesalahan saat mengirim permintaan.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AppLayout>
      <div className="max-w-4xl mx-auto space-y-5 pb-12">
        <div className="flex items-center justify-between border-b border-[#E5E8F0] pb-3.5">
          <div>
            <h1 className="text-lg font-bold text-[#1F2333]">Request Peminjaman Arsip</h1>
            <p className="text-xs text-[#6B7185] mt-0.5">
              Ajukan peminjaman dokumen berstatus Aktif maupun Inaktif. Pengajuan akan disetujui Atasan sebelum berkas diserahkan beserta Berita Acara (PDF).
            </p>
          </div>
          <Link
            href="/peminjaman"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0284C7] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Daftar Peminjaman</span>
          </Link>
        </div>

        {errorMsg && (
          <div className="p-3.5 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B] text-xs flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 text-[#DC2626]" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3.5 rounded-xl border border-[#A7F3D0] bg-[#E7F6EC] text-[#2F9E5B] text-xs flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="rounded-xl border border-[#E5E8F0] bg-white p-5 shadow-2xs space-y-5">
          {/* 1. Cari & Pilih Dokumen Inaktif */}
          <div className="space-y-2.5">
            <label className="block text-xs font-bold text-[#1F2333]">
              Pilih Dokumen Arsip (Aktif / Inaktif) <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari kode arsip, judul dokumen, atau lokasi..."
                className="w-full h-9 pl-9 pr-3 text-xs border border-[#CBD7E3] rounded-lg focus:outline-none focus:border-[#0284C7]"
              />
            </div>

            {loading ? (
              <div className="flex items-center gap-2 text-xs text-[#6B7185] py-4">
                <Loader2 className="w-4 h-4 animate-spin text-[#0284C7]" />
                <span>Memuat daftar dokumen inaktif...</span>
              </div>
            ) : filteredDocs.length === 0 ? (
              <p className="text-xs text-[#6B7185] bg-[#F8FAFC] border border-[#E5E8F0] rounded-lg p-3">
                Tidak ada dokumen berstatus Inaktif yang cocok.
              </p>
            ) : (
              <div className="max-h-60 overflow-y-auto border border-[#E5E8F0] rounded-lg divide-y divide-[#ECEEF5]">
                {filteredDocs.map((doc) => {
                  const isSelected = doc.id === selectedDocId
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => setSelectedDocId(doc.id)}
                      className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected ? 'bg-[#EFF6FF] border-l-3 border-[#0284C7]' : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        <FileText className={`w-4 h-4 shrink-0 ${isSelected ? 'text-[#0284C7]' : 'text-[#94A3B8]'}`} />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#1F2333] truncate">{doc.judul}</p>
                          <p className="text-[11px] font-mono text-[#6B7185] truncate">{doc.kode_arsip}</p>
                        </div>
                      </div>
                      <div className="shrink-0 flex items-center gap-1.5">
                        <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                          doc.status === 'aktif'
                            ? 'bg-[#E6F4EA] text-[#137333]'
                            : 'bg-[#EEF0F4] text-[#6B7185]'
                        }`}>
                          {doc.status || 'inaktif'}
                        </span>
                        <span className="text-[10px] font-medium text-[#64748B] bg-[#F1F5F9] px-2 py-0.5 rounded max-w-[140px] truncate">
                          {doc.lokasi_saat_ini || 'Ruang Arsip'}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}

            {selectedDoc && (
              <p className="text-[11px] text-[#0369A1] font-medium">
                Terpilih: <span className="font-mono font-bold">{selectedDoc.kode_arsip}</span> — {selectedDoc.judul}
              </p>
            )}
          </div>

          {/* 2. Keperluan Peminjaman */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-bold text-[#1F2333]">
                Keperluan Peminjaman <span className="text-red-500">*</span>
              </label>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ${
                  hitungJumlahKata(keperluan) >= MIN_KATA_KEPERLUAN
                    ? 'bg-[#E6F4EA] text-[#137333]'
                    : 'bg-[#FEF3C7] text-[#B45309]'
                }`}
              >
                {hitungJumlahKata(keperluan)} / {MIN_KATA_KEPERLUAN} kata
              </span>
            </div>
            <textarea
              rows={4}
              required
              value={keperluan}
              onChange={(e) => setKeperluan(e.target.value)}
              placeholder="Jelaskan keperluan peminjaman secara jelas (minimal 5 kata, misal: Untuk keperluan audit internal keuangan Q4)..."
              className="w-full p-3 text-xs border border-[#CBD7E3] rounded-lg focus:outline-none focus:border-[#0284C7]"
            />
            {(() => {
              const jumlahKata = hitungJumlahKata(keperluan)
              const sisaKata = Math.max(0, MIN_KATA_KEPERLUAN - jumlahKata)
              if (jumlahKata === 0) {
                return (
                  <p className="text-[11px] text-red-500">
                    Keperluan peminjaman wajib diisi minimal {MIN_KATA_KEPERLUAN} kata sebelum mengirim pengajuan.
                  </p>
                )
              }
              if (sisaKata > 0) {
                return (
                  <p className="text-[11px] text-[#B45309]">
                    Masih kurang <strong>{sisaKata} kata</strong> lagi untuk mencapai batas minimal {MIN_KATA_KEPERLUAN} kata.
                  </p>
                )
              }
              return (
                <p className="text-[11px] font-medium text-[#137333]">
                  ✓ Keperluan peminjaman sudah memenuhi batas minimal {MIN_KATA_KEPERLUAN} kata.
                </p>
              )
            })()}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting || !selectedDocId || hitungJumlahKata(keperluan) < MIN_KATA_KEPERLUAN}
              className="inline-flex items-center gap-2 px-4 h-9 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:cursor-not-allowed disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>{submitting ? 'Mengirim...' : 'Ajukan Peminjaman'}</span>
            </button>
          </div>
        </form>
      </div>
    </AppLayout>
  )
}

