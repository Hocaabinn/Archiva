'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AppLayout } from '@/components/layout/app-layout'
import { createClient } from '@/lib/supabase/client'
import {
  RotateCcw,
  Search,
  FileText,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Loader2,
  ArrowLeft,
  Eye,
} from 'lucide-react'

interface PeminjamanItem {
  id: string
  peminjam_id: string
  status: string
  pengembalian_diajukan_at?: string | null
  alasan_pengembalian?: string | null
  keperluan?: string | null
  tanggal_pinjam?: string | null
  dokumen?: {
    id: string
    kode_arsip: string
    judul: string
    status?: string
    lokasi_saat_ini?: string | null
    disetujui_oleh?: string | null
  } | null
  peminjam?: {
    nama_lengkap?: string | null
    email?: string | null
  } | null
}

export default function PengembalianArsipPage() {
  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState<PeminjamanItem[]>([])
  const [search, setSearch] = useState('')
  const [processingId, setProcessingId] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [currentUserId, setCurrentUserId] = useState<string>('')
  const [currentUserRole, setCurrentUserRole] = useState<string>('staff')
  const [detailItem, setDetailItem] = useState<PeminjamanItem | null>(null)
  const [rejectItem, setRejectItem] = useState<PeminjamanItem | null>(null)
  const [alasanTolakKembali, setAlasanTolakKembali] = useState('')

  const loadData = useCallback(async () => {
    setLoading(true)
    setErrorMsg(null)
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (user) {
        setCurrentUserId(user.id)
        const { data: profile } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .single()
        if (profile?.role) setCurrentUserRole(profile.role)
      }

      const res = await fetch('/api/peminjaman')
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal memuat daftar peminjaman.')
      const list: PeminjamanItem[] = json.data || json.peminjaman || []
      setItems(list.filter((i) => i.status?.toLowerCase() === 'dipinjam'))
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal memuat data pengembalian arsip.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return items
    return items.filter((item) => {
      const kode = item.dokumen?.kode_arsip?.toLowerCase() || ''
      const judul = item.dokumen?.judul?.toLowerCase() || ''
      const peminjam = (item.peminjam?.nama_lengkap || item.peminjam?.email || '').toLowerCase()
      return kode.includes(q) || judul.includes(q) || peminjam.includes(q)
    })
  }, [items, search])

  const handleKembalikan = async (
    id: string,
    judul?: string,
    payload?: { aksi?: 'terima' | 'tolak_kembali'; alasan_tolak_kembali?: string }
  ) => {
    setErrorMsg(null)
    setSuccessMsg(null)
    setProcessingId(id)
    try {
      const res = await fetch(`/api/peminjaman/${id}/kembali`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload || {}),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal memproses pengembalian arsip.')

      setSuccessMsg(json.message || `Arsip "${judul || id}" berhasil diproses.`)
      setDetailItem(null)
      setRejectItem(null)
      setAlasanTolakKembali('')
      await loadData()
    } catch (err: any) {
      setErrorMsg(err?.message || 'Terjadi kesalahan saat memproses arsip.')
    } finally {
      setProcessingId(null)
    }
  }

  return (
    <AppLayout>
      <div className="max-w-5xl mx-auto space-y-5 pb-12">
        <div className="flex items-center justify-between border-b border-[#E5E8F0] pb-3.5">
          <div>
            <h1 className="text-lg font-bold text-[#1F2333]">Pengembalian Arsip</h1>
            <p className="text-xs text-[#6B7185] mt-0.5">
              Daftar arsip yang sedang dipinjam dan siap diproses pengembaliannya.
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

        <div className="rounded-xl border border-[#E5E8F0] bg-white p-5 shadow-2xs space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode arsip, judul dokumen, atau nama peminjam..."
              className="w-full h-9 pl-9 pr-3 text-xs border border-[#CBD7E3] rounded-lg focus:outline-none focus:border-[#0284C7]"
            />
          </div>

          {loading ? (
            <div className="flex items-center gap-2 text-xs text-[#6B7185] py-6 justify-center">
              <Loader2 className="w-4 h-4 animate-spin text-[#0284C7]" />
              <span>Memuat daftar arsip yang sedang dipinjam...</span>
            </div>
          ) : filteredItems.length === 0 ? (
            <p className="text-xs text-[#6B7185] bg-[#F8FAFC] border border-[#E5E8F0] rounded-lg p-4 text-center">
              Tidak ada arsip berstatus sedang dipinjam saat ini.
            </p>
          ) : (
            <div className="divide-y divide-[#ECEEF5] border border-[#E5E8F0] rounded-lg">
              {filteredItems.map((item) => (
                <div
                  key={item.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#FAFBFD]"
                >
                  <div className="min-w-0 flex items-start gap-3">
                    <FileText className="w-4 h-4 text-[#0284C7] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#1F2333] truncate">
                        {item.dokumen?.judul || 'Dokumen Arsip'}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <p className="text-[11px] font-mono text-[#6B7185]">
                          {item.dokumen?.kode_arsip || '-'}
                        </p>
                        <span
                          className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                            item.dokumen?.disetujui_oleh
                              ? 'border-[#A7F3D0] bg-[#E6F4EA] text-[#137333]'
                              : 'border-[#BAE6FD] bg-[#F0F9FF] text-[#0284C7]'
                          }`}
                        >
                          {item.dokumen?.disetujui_oleh ? 'Hardcopy' : 'Softcopy'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#64748B] mt-1">
                        Peminjam:{' '}
                        <span className="font-semibold text-[#1F2333]">
                          {item.peminjam?.nama_lengkap || item.peminjam?.email || 'Pegawai'}
                        </span>
                        {item.keperluan ? ` • Keperluan: ${item.keperluan}` : ''}
                      </p>
                      {item.pengembalian_diajukan_at && (
                        <p className="text-[11px] text-[#0284C7] mt-1">
                          Tgl Kembali:{' '}
                          <span className="font-semibold">
                            {new Date(item.pengembalian_diajukan_at).toLocaleDateString('id-ID', {
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric',
                            })}
                          </span>
                          {item.alasan_pengembalian ? ` • Catatan: "${item.alasan_pengembalian}"` : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  {(() => {
                    const isBorrower = item.peminjam_id === currentUserId
                    const isPicPengelola =
                      (item.dokumen?.status === 'inaktif' && currentUserRole === 'pic_inaktif') ||
                      (item.dokumen?.status === 'aktif' && currentUserRole === 'pic_aktif')
                    const sudahAjukanKembali = Boolean(item.pengembalian_diajukan_at)

                    if (!sudahAjukanKembali && isBorrower && currentUserRole === 'staff') {
                      return (
                        <button
                          type="button"
                          disabled={processingId === item.id}
                          onClick={() => handleKembalikan(item.id, item.dokumen?.judul)}
                          className="shrink-0 inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                        >
                          {processingId === item.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5" />
                          )}
                          <span>{processingId === item.id ? 'Memproses...' : 'Kembalikan Arsip'}</span>
                        </button>
                      )
                    }

                    if (sudahAjukanKembali && isPicPengelola) {
                      return (
                        <div className="shrink-0 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setDetailItem(item)}
                            className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg border border-[#E3E6F0] bg-white hover:bg-[#F7F8FC] text-[#4B5163] text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Lihat</span>
                          </button>
                          <button
                            type="button"
                            disabled={processingId === item.id}
                            onClick={() => handleKembalikan(item.id, item.dokumen?.judul)}
                            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg bg-[#2F9E5B] hover:bg-[#238148] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                          >
                            {processingId === item.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            )}
                            <span>{processingId === item.id ? 'Memproses...' : 'Terima & Simpan Kembali'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={processingId === item.id}
                            onClick={() => {
                              setAlasanTolakKembali('')
                              setRejectItem(item)
                            }}
                            className="inline-flex items-center gap-1 px-3 h-9 rounded-lg border border-[#F5C2C2] bg-white hover:bg-[#FDECEC] disabled:opacity-50 text-[#D64545] text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Tolak</span>
                          </button>
                        </div>
                      )
                    }

                    if (sudahAjukanKembali) {
                      return (
                        <span className="shrink-0 rounded-full border border-[#FCD34D] bg-[#FEF3C7] px-3 py-1.5 text-xs font-semibold text-[#B45309]">
                          Menunggu Penerimaan PIC
                        </span>
                      )
                    }

                    return (
                      <span className="shrink-0 text-xs text-[#64748B]">
                        Menunggu pengembalian dari peminjam
                      </span>
                    )
                  })()}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {/* Modal Lihat Detail Pengembalian */}
      {detailItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F2333]/50 backdrop-blur-xs"
          onClick={() => setDetailItem(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[#E3E6F0] bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-[#ECEEF5] flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1F2333]">Detail Pengembalian Arsip</h3>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="text-xs font-semibold text-[#64748B] hover:text-[#1F2333] cursor-pointer"
              >
                Tutup
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="rounded-xl border border-[#ECEEF5] bg-[#F8FAFC] p-3.5 space-y-1">
                <p className="font-bold text-sm text-[#1F2333]">{detailItem.dokumen?.judul || 'Dokumen Arsip'}</p>
                <p className="font-mono text-[#1E86C8]">{detailItem.dokumen?.kode_arsip || '-'}</p>
                <p className="text-[#64748B]">Lokasi: {detailItem.dokumen?.lokasi_saat_ini || '-'}</p>
              </div>
              <div className="space-y-1.5 text-[#4B5163]">
                <p><span className="font-semibold text-[#1F2333]">Peminjam:</span> {detailItem.peminjam?.nama_lengkap || detailItem.peminjam?.email || '-'}</p>
                <p><span className="font-semibold text-[#1F2333]">Keperluan Pinjam:</span> {detailItem.keperluan || '-'}</p>
                <p>
                  <span className="font-semibold text-[#1F2333]">Tanggal Pengembalian:</span>{' '}
                  {detailItem.pengembalian_diajukan_at
                    ? new Date(detailItem.pengembalian_diajukan_at).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' })
                    : '-'}
                </p>
                <p><span className="font-semibold text-[#1F2333]">Alasan / Catatan Kembali:</span> {detailItem.alasan_pengembalian || '-'}</p>
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-[#ECEEF5] bg-[#FAFBFD] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = detailItem
                  setDetailItem(null)
                  setAlasanTolakKembali('')
                  setRejectItem(target)
                }}
                className="px-3.5 py-2 rounded-lg border border-[#F5C2C2] bg-white hover:bg-[#FDECEC] text-[#D64545] text-xs font-semibold cursor-pointer"
              >
                Tolak Pengembalian
              </button>
              <button
                type="button"
                disabled={processingId === detailItem.id}
                onClick={() => handleKembalikan(detailItem.id, detailItem.dokumen?.judul)}
                className="px-3.5 py-2 rounded-lg bg-[#2F9E5B] hover:bg-[#238148] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                Terima &amp; Simpan Kembali
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tolak Pengembalian */}
      {rejectItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F2333]/50 backdrop-blur-xs"
          onClick={() => !processingId && setRejectItem(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[#E3E6F0] bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-[#ECEEF5] flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FDECEC] text-[#D64545]">
                <XCircle className="h-5 w-5" />
              </span>
              <div>
                <h3 className="text-base font-bold text-[#1F2333]">Tolak Pengembalian Arsip</h3>
                <p className="text-xs text-[#64748B] mt-0.5">{rejectItem.dokumen?.judul}</p>
              </div>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!alasanTolakKembali.trim()) {
                  setErrorMsg('Alasan penolakan pengembalian wajib diisi.')
                  return
                }
                handleKembalikan(rejectItem.id, rejectItem.dokumen?.judul, {
                  aksi: 'tolak_kembali',
                  alasan_tolak_kembali: alasanTolakKembali.trim(),
                })
              }}
              className="p-5 space-y-4"
            >
              <div>
                <label className="block text-xs font-semibold text-[#1F2333] mb-1.5">
                  Alasan Penolakan <span className="text-[#D64545]">*</span>
                </label>
                <textarea
                  value={alasanTolakKembali}
                  onChange={(e) => setAlasanTolakKembali(e.target.value)}
                  required
                  rows={3}
                  placeholder="Contoh: Berkas fisik belum lengkap / halaman kurang..."
                  className="w-full rounded-lg border border-[#E3E6F0] px-3 py-2 text-xs text-[#1F2333] focus:border-[#D64545] focus:outline-none resize-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-[#ECEEF5] pt-3.5">
                <button
                  type="button"
                  disabled={processingId === rejectItem.id}
                  onClick={() => setRejectItem(null)}
                  className="px-4 py-2 rounded-lg border border-[#E3E6F0] bg-white text-xs font-semibold text-[#4B5163] hover:bg-[#F7F8FC] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={processingId === rejectItem.id}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D64545] hover:bg-[#C03A3A] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {processingId === rejectItem.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
                  <span>Tolak Pengembalian</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppLayout>
  )
}

