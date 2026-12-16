'use client'

import { useState, useMemo, useEffect, useCallback, useRef, Suspense } from 'react'
import { AppLayout } from '@/components/layout/app-layout'
import { UserRole } from '@/types'
import {
  Scan,
  Camera,
  CheckCircle2,
  XCircle,
  User,
  Inbox,
  Loader2,
  Clock,
  Download,
  Archive,
  ShieldCheck,
  Lock,
  Check,
  RefreshCw,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { KodeArsip } from '@/components/documents/kode-arsip'
import { LokasiCascadeSelect, type LokasiCascadeValue } from '@/components/documents/lokasi-cascade-select'
import { RekomendasiBoksPicker, type PilihanBoksValue } from '@/components/documents/rekomendasi-boks-picker'
import { openCameraStream, startQrDetectionLoop } from '@/lib/camera-qr'

interface TransferQueueItem {
  id: string
  nomor_ba: string
  status_serah: string
  tahap: 'menunggu_atasan' | 'siap_verifikasi_inaktif' | 'diterima' | 'ditolak'
  disetujui_atasan_oleh: string | null
  catatan: string
  bukti_pdf_path: string | null
  dari_lokasi: string
  ke_lokasi: string
  tanggal_pengajuan: string
  tanggal_terima: string | null
  penyerah: {
    id: string
    nama_lengkap: string
    email: string
    jabatan: string
  }
  dokumen: {
    id: string
    kode_arsip: string
    nomor_dokumen: string | null
    nomor_ppl: string | null
    judul: string
    jumlah_halaman: number
    tanggal_dokumen: string
    tanggal_kadaluarsa: string | null
    lokasi_saat_ini: string
    kategori_nama: string
  }
}

interface TransferBatch {
  nomor_ba: string
  tahap: 'menunggu_atasan' | 'siap_verifikasi_inaktif' | 'diterima' | 'ditolak'
  disetujui_atasan_oleh: string | null
  bukti_pdf_path: string | null
  tanggal_pengajuan: string
  penyerah: TransferQueueItem['penyerah']
  items: TransferQueueItem[]
}

function VerifikasiTransferContent() {
  const [currentUserRole, setCurrentUserRole] = useState<UserRole>('staff')
  const [currentUserName, setCurrentUserName] = useState<string>('')
  const [items, setItems] = useState<TransferQueueItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [scanInput, setScanInput] = useState('')
  const [filterStatus, setFilterStatus] = useState<'aktif' | 'riwayat'>('aktif')

  // Daftar kode arsip yang sudah berhasil di-scan satu per satu oleh PIC Inaktif
  const [verifiedScans, setVerifiedScans] = useState<Set<string>>(new Set())

  // Camera Scanner
  const [isCameraActive, setIsCameraActive] = useState(false)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const stopQrLoopRef = useRef<(() => void) | null>(null)

  // Modal Terima Fisik (PIC Inaktif)
  const [acceptItem, setAcceptItem] = useState<TransferQueueItem | null>(null)
  const [acceptLokasi, setAcceptLokasi] = useState<LokasiCascadeValue | null>(null)
  const [acceptBoks, setAcceptBoks] = useState<PilihanBoksValue | null>(null)
  const [tandaTanganNama, setTandaTanganNama] = useState('')
  const [isAccepting, setIsAccepting] = useState(false)

  // Modal Tolak Fisik (PIC Inaktif)
  const [rejectItem, setRejectItem] = useState<TransferQueueItem | null>(null)
  const [alasanTolak, setAlasanTolak] = useState('')
  const [isRejecting, setIsRejecting] = useState(false)

  // Persetujuan / Penolakan Batch oleh Atasan Aktif
  const [approvingBa, setApprovingBa] = useState<string | null>(null)
  const [rejectBatchBa, setRejectBatchBa] = useState<string | null>(null)
  const [alasanTolakBatch, setAlasanTolakBatch] = useState('')
  const [isRejectingBatch, setIsRejectingBatch] = useState(false)

  const [toast, setToast] = useState<{ type: 'success' | 'reject'; text: string; detail?: string } | null>(null)
  const showToast = (type: 'success' | 'reject', text: string, detail?: string) => {
    setToast({ type, text, detail })
    setTimeout(() => setToast(null), 5500)
  }

  const fetchTransferQueue = useCallback(async () => {
    try {
      setIsLoading(true)
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (user) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('role, nama_lengkap, email')
          .eq('id', user.id)
          .single()
        const role = (profile?.role as UserRole) || 'staff'
        setCurrentUserRole(role)
        const name = profile?.nama_lengkap || profile?.email || 'Petugas'
        setCurrentUserName(name)
        setTandaTanganNama(name)
      }

      const res = await fetch('/api/transfer-arsip/antrean')
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Gagal memuat antrean transfer.')
      setItems(data.antrean || data.data || [])
    } catch (err: any) {
      showToast('reject', err.message || 'Gagal memuat antrean berkas.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchTransferQueue()
  }, [fetchTransferQueue])

  const isAtasanAktif = currentUserRole === 'atasan_aktif'
  const isPicInaktif = currentUserRole === 'pic_inaktif'
  const isAtasanInaktif = currentUserRole === 'atasan_inaktif'
  const isSuperadmin = currentUserRole === 'superadmin'
  const canApproveAtasan = isAtasanAktif || isSuperadmin
  const canVerifyInaktif = isPicInaktif || isAtasanInaktif || isSuperadmin

  // Proses hasil scan (dari kamera QR atau scanner USB / ketik manual + Enter)
  const handleProcessScan = useCallback(
    (rawCode: string) => {
      const code = rawCode.trim()
      if (!code) return
      const match = items.find(
        (it) =>
          it.tahap === 'siap_verifikasi_inaktif' &&
          it.dokumen.kode_arsip.toUpperCase() === code.toUpperCase()
      )
      if (match) {
        setVerifiedScans((prev) => {
          const next = new Set(prev)
          next.add(match.dokumen.kode_arsip.toUpperCase())
          return next
        })
        showToast(
          'success',
          `Scan Cocok: ${match.dokumen.kode_arsip}`,
          `Berkas "${match.dokumen.judul}" terverifikasi. Klik "Terima Fisik" untuk menyelesaikan penerimaan.`
        )
        setScanInput('')
      } else {
        const waitingAtasan = items.find(
          (it) =>
            it.tahap === 'menunggu_atasan' &&
            it.dokumen.kode_arsip.toUpperCase() === code.toUpperCase()
        )
        if (waitingAtasan) {
          showToast(
            'reject',
            'Belum Disetujui Atasan',
            `Berkas ${code} masih menunggu persetujuan Atasan Arsip Aktif sebelum bisa di-scan PIC Inaktif.`
          )
        } else {
          showToast(
            'reject',
            'Kode Tidak Ditemukan di Antrean Aktif',
            `Kode "${code}" tidak cocok dengan berkas yang siap diverifikasi.`
          )
        }
      }
    },
    [items]
  )

  useEffect(() => {
    return () => {
      stopQrLoopRef.current?.()
      stopQrLoopRef.current = null
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop())
        streamRef.current = null
      }
    }
  }, [])

  const stopCamera = () => {
    stopQrLoopRef.current?.()
    stopQrLoopRef.current = null
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    setIsCameraActive(false)
  }

  const startCamera = async () => {
    stopQrLoopRef.current?.()
    stopQrLoopRef.current = null
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    setIsCameraActive(true)
    setCameraError(null)
    try {
      const stream = await openCameraStream([
        { audio: false, video: { facingMode: { ideal: 'environment' } } },
      ])
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        videoRef.current.play().catch(() => {})
      }

      stopQrLoopRef.current = startQrDetectionLoop({
        videoRef,
        streamRef,
        onDetected: (value) => {
          stopCamera()
          handleProcessScan(value)
        },
      })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Kamera tidak dapat diakses atau diblokir oleh izin peramban.'
      stopCamera()
      setCameraError(msg)
    }
  }

  // Kelompokkan antrean berdasarkan Nomor Berita Acara
  const batches = useMemo<TransferBatch[]>(() => {
    const relevant = items.filter((it) => {
      if (filterStatus === 'aktif') {
        if (isAtasanAktif) return it.tahap === 'menunggu_atasan'
        if (isPicInaktif || isAtasanInaktif) return it.tahap === 'siap_verifikasi_inaktif'
        return it.tahap === 'menunggu_atasan' || it.tahap === 'siap_verifikasi_inaktif'
      }
      return it.tahap === 'diterima' || it.tahap === 'ditolak'
    })

    const map = new Map<string, TransferBatch>()
    for (const it of relevant) {
      const existing = map.get(it.nomor_ba)
      if (!existing) {
        map.set(it.nomor_ba, {
          nomor_ba: it.nomor_ba,
          tahap: it.tahap,
          disetujui_atasan_oleh: it.disetujui_atasan_oleh,
          bukti_pdf_path: it.bukti_pdf_path,
          tanggal_pengajuan: it.tanggal_pengajuan,
          penyerah: it.penyerah,
          items: [it],
        })
      } else {
        existing.items.push(it)
      }
    }
    return Array.from(map.values())
  }, [items, filterStatus, isAtasanAktif, isPicInaktif, isAtasanInaktif])

  // Aksi Setujui Batch oleh Atasan Aktif
  const handleApproveBatchAtasan = async (nomorBa: string) => {
    setApprovingBa(nomorBa)
    try {
      const res = await fetch('/api/transfer-arsip/persetujuan-atasan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nomorBa, aksi: 'setujui' }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal menyetujui batch transfer.')
      showToast('success', `Batch ${nomorBa} Disetujui`, json.message)
      await fetchTransferQueue()
    } catch (err: any) {
      showToast('reject', err.message || 'Gagal menyetujui batch transfer.')
    } finally {
      setApprovingBa(null)
    }
  }

  // Aksi Tolak Batch oleh Atasan Aktif
  const handleRejectBatchAtasan = async () => {
    if (!rejectBatchBa || !alasanTolakBatch.trim()) {
      showToast('reject', 'Alasan penolakan batch wajib diisi.')
      return
    }
    setIsRejectingBatch(true)
    try {
      const res = await fetch('/api/transfer-arsip/persetujuan-atasan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nomorBa: rejectBatchBa,
          aksi: 'tolak',
          alasan: alasanTolakBatch.trim(),
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal menolak batch transfer.')
      showToast('reject', `Batch ${rejectBatchBa} Ditolak`, json.message)
      setRejectBatchBa(null)
      setAlasanTolakBatch('')
      await fetchTransferQueue()
    } catch (err: any) {
      showToast('reject', err.message || 'Gagal menolak batch transfer.')
    } finally {
      setIsRejectingBatch(false)
    }
  }

  // Aksi Terima Fisik 1-per-1 (PIC Inaktif — wajib sudah di-scan)
  const handleConfirmTerima = async () => {
    if (!acceptItem) return
    setIsAccepting(true)
    try {
      const res = await fetch(`/api/transfer-arsip/${acceptItem.id}/verifikasi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aksi: 'terima',
          tandaTanganNama: tandaTanganNama.trim() || currentUserName,
          scanned_kode_arsip: acceptItem.dokumen.kode_arsip,
          rak_id: acceptLokasi?.rakId || '',
          lokasi_label: acceptLokasi?.lokasiString || '',
          boks_id: acceptBoks?.mode === 'boks_lama' ? acceptBoks.boksId || '' : '',
          mode_boks: acceptBoks?.mode || '',
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Gagal menerima berkas.')
      showToast(
        'success',
        `Berkas ${acceptItem.dokumen.kode_arsip} Diterima!`,
        `Status menjadi Inaktif di ${data.lokasi || 'Gudang Inaktif'} (${data.alokasiBoks?.nomorBoks || 'Box Inaktif'}).`
      )
      setAcceptItem(null)
      setAcceptLokasi(null)
      setAcceptBoks(null)
      await fetchTransferQueue()
    } catch (err: any) {
      showToast('reject', err.message || 'Gagal menerima berkas.')
    } finally {
      setIsAccepting(false)
    }
  }

  // Aksi Tolak Fisik (PIC Inaktif)
  const handleConfirmTolak = async () => {
    if (!rejectItem || !alasanTolak.trim()) {
      showToast('reject', 'Alasan penolakan fisik wajib diisi.')
      return
    }
    setIsRejecting(true)
    try {
      const res = await fetch(`/api/transfer-arsip/${rejectItem.id}/verifikasi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aksi: 'tolak',
          alasan_penolakan: alasanTolak.trim(),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Gagal menolak berkas.')
      showToast('reject', `Berkas ${rejectItem.dokumen.kode_arsip} Ditolak`, data.message)
      setRejectItem(null)
      setAlasanTolak('')
      await fetchTransferQueue()
    } catch (err: any) {
      showToast('reject', err.message || 'Gagal menolak berkas.')
    } finally {
      setIsRejecting(false)
    }
  }

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-50 flex items-start gap-3 rounded-xl border p-4 shadow-xl max-w-md ${
            toast.type === 'success'
              ? 'border-[#CEEAD6] bg-[#E6F4EA] text-[#137333]'
              : 'border-[#FAD2CF] bg-[#FDECEC] text-[#D64545]'
          }`}
        >
          {toast.type === 'success' ? <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" /> : <XCircle className="h-5 w-5 shrink-0 mt-0.5" />}
          <div className="flex-1 space-y-0.5">
            <p className="font-bold text-sm">{toast.text}</p>
            {toast.detail && <p className="text-xs opacity-90">{toast.detail}</p>}
          </div>
          <button type="button" onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">&times;</button>
        </div>
      )}

      {/* Header */}
      <div className="rounded-2xl border border-[#BCE1F9] bg-gradient-to-r from-[#F0F8FF] to-[#E6F3FD] p-5 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#3BA4E8]/30 bg-white/80 px-3 py-0.5 text-xs font-semibold text-[#1E86C8]">
              <Archive className="h-3.5 w-3.5" />
              {isAtasanAktif ? 'Persetujuan Transfer Dokumen' : 'Penerimaan Fisik Transfer Dokumen'}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1F2333]">
              {isAtasanAktif ? 'Persetujuan Transfer Dokumen (Atasan)' : 'Terima Dokumen'}
            </h1>
            <p className="text-xs sm:text-sm text-[#4B5163]">
              {isAtasanAktif
                ? 'Tinjau Berita Acara (BST/BA) pengajuan transfer dari PIC Arsip Aktif sebelum status berubah menjadi Menunggu Penerima dan PDF dapat diunduh.'
                : 'Unduh Berita Acara (PDF) yang telah disetujui Atasan, lalu wajib pindai (scan) Kode Arsip setiap berkas satu per satu untuk mengonfirmasi penerimaan ke Gudang Inaktif.'}
            </p>
          </div>

          {canVerifyInaktif && (
            <button
              type="button"
              onClick={isCameraActive ? stopCamera : startCamera}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold shadow-xs transition-all cursor-pointer ${
                isCameraActive
                  ? 'bg-[#D64545] text-white hover:bg-[#B91C1C]'
                  : 'bg-white border border-[#3BA4E8] text-[#1E86C8] hover:bg-[#EEF7FD]'
              }`}
            >
              <Camera className="h-4 w-4" />
              {isCameraActive ? 'Tutup Kamera' : 'Pindai Kamera QR'}
            </button>
          )}
        </div>
      </div>

      {/* Live Camera */}
      {isCameraActive && (
        <div className="rounded-xl border border-[#3BA4E8] bg-black p-4 text-white space-y-3">
          <div className="flex items-center justify-between text-xs text-white/80">
            <span>Arahkan kamera ke label QR / Barcode pada fisik berkas</span>
            <button type="button" onClick={stopCamera} className="text-white/70 hover:text-white">Tutup</button>
          </div>
          <div className="relative aspect-video max-h-64 w-full overflow-hidden rounded-lg bg-neutral-900 flex items-center justify-center">
            <video ref={videoRef} className="h-full w-full object-cover" autoPlay playsInline muted />
            <div className="absolute inset-0 border-2 border-dashed border-[#3BA4E8]/60 pointer-events-none rounded-lg m-6" />
          </div>
        </div>
      )}

      {cameraError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {cameraError}
        </div>
      )}

      {/* Scanner Bar + Tab */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-[#ECEEF5] shadow-xs">
        {canVerifyInaktif ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              handleProcessScan(scanInput)
            }}
            className="flex flex-1 max-w-xl items-center gap-2"
          >
            <div className="relative flex-1">
              <Scan className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#1E86C8]" />
              <input
                type="text"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="Scan QR / ketik Kode Arsip berkas lalu tekan Enter..."
                className="w-full h-9 pl-9 pr-3 text-xs border border-[#BAE6FD] rounded-lg focus:outline-none focus:border-[#3BA4E8] font-mono bg-[#F8FCFF]"
              />
            </div>
            <button
              type="submit"
              className="h-9 px-3.5 rounded-lg bg-[#3BA4E8] text-white text-xs font-semibold hover:bg-[#2A92D6] cursor-pointer"
            >
              Verifikasi Scan
            </button>
          </form>
        ) : (
          <p className="text-xs text-[#6B7185]">
            Daftar batch pengajuan transfer berdasarkan Nomor Berita Acara (BAST).
          </p>
        )}

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-[#F4F5FA] p-1 text-xs">
            <button
              type="button"
              onClick={() => setFilterStatus('aktif')}
              className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                filterStatus === 'aktif' ? 'bg-white text-[#1E86C8] shadow-xs' : 'text-[#6B7185]'
              }`}
            >
              Antrean Aktif
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus('riwayat')}
              className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                filterStatus === 'riwayat' ? 'bg-white text-[#1E86C8] shadow-xs' : 'text-[#6B7185]'
              }`}
            >
              Riwayat Selesai
            </button>
          </div>
          <button
            type="button"
            onClick={fetchTransferQueue}
            title="Segarkan"
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#ECEEF5] hover:bg-[#F7F8FC] text-[#6B7185] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Daftar Batch per Berita Acara */}
      {isLoading ? (
        <div className="bg-white rounded-xl border border-[#ECEEF5] py-20 flex flex-col items-center justify-center gap-3 text-[#6B7185]">
          <Loader2 className="h-7 w-7 animate-spin text-[#3BA4E8]" />
          <p className="text-sm font-medium">Memuat antrean transfer...</p>
        </div>
      ) : batches.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#ECEEF5] py-16 text-center text-[#6B7185] space-y-2">
          <Inbox className="h-10 w-10 mx-auto text-[#8A90A2] stroke-[1.5]" />
          <p className="text-sm font-semibold text-[#1F2333]">
            {filterStatus === 'aktif' ? 'Tidak Ada Antrean Transfer' : 'Belum Ada Riwayat Transfer'}
          </p>
          <p className="text-xs text-[#8A90A2]">
            {isAtasanAktif
              ? 'Belum ada pengajuan transfer dari PIC Arsip Aktif yang menunggu persetujuan.'
              : 'Belum ada batch transfer yang disetujui Atasan untuk diverifikasi.'}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {batches.map((batch) => {
            const scannedCount = batch.items.filter((it) =>
              verifiedScans.has(it.dokumen.kode_arsip.toUpperCase())
            ).length

            return (
              <div key={batch.nomor_ba} className="bg-white rounded-xl border border-[#ECEEF5] shadow-xs overflow-hidden">
                {/* Header Batch BAST */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-[#F8FAFC] border-b border-[#ECEEF5] px-5 py-3.5">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#1E86C8] bg-[#EEF7FD] px-2.5 py-0.5 rounded border border-[#BCE1F9]">
                        {batch.nomor_ba}
                      </span>
                      <span className="text-xs font-semibold text-[#1F2333]">
                        {batch.items.length} berkas
                      </span>
                      {batch.tahap === 'menunggu_atasan' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF7E0] border border-[#FEEFC3] px-2.5 py-0.5 text-[11px] font-semibold text-[#B06000]">
                          <Clock className="h-3 w-3" /> Menunggu Persetujuan
                        </span>
                      )}
                      {batch.tahap === 'siap_verifikasi_inaktif' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF5FD] border border-[#BCE1F9] px-2.5 py-0.5 text-[11px] font-semibold text-[#1E86C8]">
                          <Scan className="h-3 w-3" /> Menunggu Penerima &bull; Ter-scan: {scannedCount} / {batch.items.length}
                        </span>
                      )}
                      {batch.tahap === 'diterima' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F4EA] border border-[#CEEAD6] px-2.5 py-0.5 text-[11px] font-semibold text-[#137333]">
                          <CheckCircle2 className="h-3 w-3" /> Diterima (Inaktif)
                        </span>
                      )}
                      {batch.tahap === 'ditolak' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#FDECEC] border border-[#FAD2CF] px-2.5 py-0.5 text-[11px] font-semibold text-[#D64545]">
                          <XCircle className="h-3 w-3" /> Ditolak
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#6B7185] flex flex-wrap items-center gap-x-3 gap-y-0.5">
                      <span className="inline-flex items-center gap-1">
                        <User className="h-3 w-3" /> Penyerah: <strong className="text-[#1F2333]">{batch.penyerah.nama_lengkap}</strong>
                      </span>
                      <span>Tgl: {new Date(batch.tanggal_pengajuan).toLocaleDateString('id-ID')}</span>
                      {batch.disetujui_atasan_oleh && (
                        <span className="text-[#137333] font-medium">
                          Disetujui Atasan: {batch.disetujui_atasan_oleh}
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {batch.tahap !== 'menunggu_atasan' && batch.tahap !== 'ditolak' && batch.bukti_pdf_path && (
                      <a
                        href={`/api/transfer-arsip/ba-pdf?path=${encodeURIComponent(batch.bukti_pdf_path)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-white px-3 py-1.5 text-xs font-semibold text-[#0284C7] hover:bg-[#F0F9FF]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Unduh Berita Acara (PDF)
                      </a>
                    )}

                    {batch.tahap === 'menunggu_atasan' && canApproveAtasan && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectBatchBa(batch.nomor_ba)
                            setAlasanTolakBatch('')
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#FAD2CF] bg-[#FFF5F5] px-3 py-1.5 text-xs font-semibold text-[#D64545] hover:bg-[#FDECEC] cursor-pointer"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Tolak Batch
                        </button>
                        <button
                          type="button"
                          disabled={approvingBa === batch.nomor_ba}
                          onClick={() => handleApproveBatchAtasan(batch.nomor_ba)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2F9E5B] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#238148] disabled:opacity-50 cursor-pointer"
                        >
                          {approvingBa === batch.nomor_ba ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                          Setujui Batch Transfer
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Tabel Berkas dalam Batch */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#FCFDFF] border-b border-[#ECEEF5] text-[#64748B] font-semibold">
                      <tr>
                        <th className="py-2.5 px-3 text-center w-12">NO</th>
                        <th className="py-2.5 px-4">Dokumen &amp; Kode Arsip</th>
                        <th className="py-2.5 px-4 whitespace-nowrap">Kategori &amp; Lembar</th>
                        <th className="py-2.5 px-4">Lokasi Asal</th>
                        <th className="py-2.5 px-4 text-center whitespace-nowrap">Status Scan</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F2F7]">
                      {batch.items.map((item, idx) => {
                        const isScanned = verifiedScans.has(item.dokumen.kode_arsip.toUpperCase())
                        return (
                          <tr
                            key={item.id}
                            className={`transition-colors ${isScanned ? 'bg-[#F0FDF4]' : 'hover:bg-[#F9FBFE]'}`}
                          >
                            <td className="py-3 px-3 text-center font-mono text-[#64748B] font-semibold">
                              {idx + 1}
                            </td>
                            <td className="py-3 px-4">
                              <KodeArsip kode={item.dokumen.kode_arsip} className="text-xs" />
                              <p className="font-semibold text-[#1F2333] mt-0.5 line-clamp-1">{item.dokumen.judul}</p>
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span className="inline-block rounded bg-[#EEF0F4] px-2 py-0.5 font-medium text-[#4B5163]">
                                {item.dokumen.kategori_nama}
                              </span>
                              <span className="ml-2 text-[#6B7185]">{item.dokumen.jumlah_halaman} lbr</span>
                            </td>
                            <td className="py-3 px-4 text-[#6B7185]">{item.dari_lokasi}</td>
                            <td className="py-3 px-4 text-center whitespace-nowrap">
                              {item.tahap === 'diterima' ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F4EA] px-2.5 py-0.5 font-semibold text-[#137333] whitespace-nowrap">
                                  <CheckCircle2 className="h-3 w-3 shrink-0" /> Selesai
                                </span>
                              ) : item.tahap === 'menunggu_atasan' ? (
                                <span className="text-[#B06000] whitespace-nowrap">Menunggu Atasan</span>
                              ) : isScanned ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F4EA] border border-[#A7F3D0] px-2.5 py-0.5 font-semibold text-[#137333] whitespace-nowrap">
                                  <CheckCircle2 className="h-3 w-3 shrink-0" /> Ter-scan
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[#F1F5F9] px-2.5 py-0.5 font-medium text-[#64748B] whitespace-nowrap">
                                  <Lock className="h-3 w-3 shrink-0" /> Belum di-scan
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              {item.tahap === 'siap_verifikasi_inaktif' && canVerifyInaktif ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRejectItem(item)
                                      setAlasanTolak('')
                                    }}
                                    className="inline-flex items-center gap-1 rounded-md border border-[#FAD2CF] bg-[#FFF5F5] px-2.5 py-1 font-semibold text-[#D64545] hover:bg-[#FDECEC] cursor-pointer"
                                  >
                                    <XCircle className="h-3.5 w-3.5" /> Tolak
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!isScanned}
                                    onClick={() => setAcceptItem(item)}
                                    title={isScanned ? 'Konfirmasi penerimaan fisik' : 'Scan kode arsip berkas ini terlebih dahulu'}
                                    className={`inline-flex items-center gap-1 rounded-md px-3 py-1 font-semibold transition-colors ${
                                      isScanned
                                        ? 'bg-[#2F9E5B] text-white hover:bg-[#238148] cursor-pointer'
                                        : 'bg-[#E2E8F0] text-[#94A3B8] cursor-not-allowed'
                                    }`}
                                  >
                                    {isScanned ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Lock className="h-3 w-3" />}
                                    {isScanned ? 'Terima Fisik' : 'Wajib Scan Dulu'}
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[#94A3B8]">—</span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Modal Konfirmasi Terima Fisik */}
      {acceptItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl border border-[#ECEEF5] space-y-4">
            <div className="flex items-center justify-between border-b border-[#ECEEF5] pb-3">
              <h3 className="text-base font-bold text-[#1F2333] flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#2F9E5B]" /> Konfirmasi Penerimaan &amp; Penempatan Fisik Inaktif
              </h3>
              <button
                type="button"
                onClick={() => {
                  setAcceptItem(null)
                  setAcceptLokasi(null)
                  setAcceptBoks(null)
                }}
                className="text-lg text-[#64748B] hover:text-[#1F2333] cursor-pointer"
              >
                &times;
              </button>
            </div>
            <div className="rounded-xl bg-[#F7F8FC] border border-[#ECEEF5] p-3 text-xs space-y-1">
              <p><strong>Kode Arsip (Ter-scan):</strong> <span className="font-mono text-[#137333] font-bold">{acceptItem.dokumen.kode_arsip}</span></p>
              <p><strong>Judul:</strong> {acceptItem.dokumen.judul}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <p><strong>No. BAST:</strong> <span className="font-mono">{acceptItem.nomor_ba}</span></p>
                <p><strong>Jumlah Halaman:</strong> <span className="font-mono font-semibold">{acceptItem.dokumen.jumlah_halaman || 1} lembar</span></p>
              </div>
            </div>
            <div className="space-y-3 rounded-xl border border-[#BAE6FD] bg-[#F8FBFE]/70 p-3.5">
              <LokasiCascadeSelect
                onlyInaktif
                valueRakId={acceptLokasi?.rakId}
                onChange={(val) => {
                  setAcceptLokasi(val)
                  if (!val) setAcceptBoks(null)
                }}
                required
                label="LOKASI GUDANG INAKTIF (GEDUNG > RUANGAN > RAK INAKTIF)"
              />
              <RekomendasiBoksPicker
                rakId={acceptLokasi?.rakId}
                jumlahHalaman={acceptItem.dokumen.jumlah_halaman || 1}
                excludeDokumenId={acceptItem.dokumen.id}
                value={acceptBoks}
                onChange={setAcceptBoks}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1F2333] mb-1">Nama Penerima (PIC Inaktif)</label>
              <input
                type="text"
                value={tandaTanganNama}
                onChange={(e) => setTandaTanganNama(e.target.value)}
                className="w-full rounded-lg border border-[#D5D9E2] px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#ECEEF5]">
              <button
                type="button"
                onClick={() => {
                  setAcceptItem(null)
                  setAcceptLokasi(null)
                  setAcceptBoks(null)
                }}
                className="px-3.5 py-2 text-xs rounded-lg border border-[#D5D9E2] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isAccepting || !acceptLokasi?.rakId}
                onClick={handleConfirmTerima}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#2F9E5B] text-white hover:bg-[#238148] disabled:opacity-50 cursor-pointer"
              >
                {isAccepting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Terima &amp; Pindahkan ke Inaktif
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tolak Fisik (PIC Inaktif) */}
      {rejectItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-[#ECEEF5] space-y-4">
            <h3 className="text-base font-bold text-[#D64545]">Tolak Penerimaan Fisik</h3>
            <p className="text-xs text-[#4B5163]">
              Berkas <strong>{rejectItem.dokumen.kode_arsip}</strong> akan tetap berstatus Aktif di unit pengolah.
            </p>
            <textarea
              rows={3}
              value={alasanTolak}
              onChange={(e) => setAlasanTolak(e.target.value)}
              placeholder="Tuliskan alasan penolakan fisik (wajib)..."
              className="w-full rounded-lg border border-[#D5D9E2] p-2.5 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectItem(null)} className="px-3.5 py-2 text-xs rounded-lg border border-[#D5D9E2]">Batal</button>
              <button
                type="button"
                disabled={isRejecting || !alasanTolak.trim()}
                onClick={handleConfirmTolak}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#D64545] text-white hover:bg-[#B91C1C] disabled:opacity-50"
              >
                {isRejecting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Tolak Berkas
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tolak Batch (Atasan Aktif) */}
      {rejectBatchBa && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-[#ECEEF5] space-y-4">
            <h3 className="text-base font-bold text-[#D64545]">Tolak Batch Transfer ({rejectBatchBa})</h3>
            <textarea
              rows={3}
              value={alasanTolakBatch}
              onChange={(e) => setAlasanTolakBatch(e.target.value)}
              placeholder="Tuliskan alasan penolakan batch transfer oleh Atasan (wajib)..."
              className="w-full rounded-lg border border-[#D5D9E2] p-2.5 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectBatchBa(null)} className="px-3.5 py-2 text-xs rounded-lg border border-[#D5D9E2]">Batal</button>
              <button
                type="button"
                disabled={isRejectingBatch || !alasanTolakBatch.trim()}
                onClick={handleRejectBatchAtasan}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#D64545] text-white hover:bg-[#B91C1C] disabled:opacity-50"
              >
                {isRejectingBatch && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Tolak Batch
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function VerifikasiTransferPage() {
  return (
    <AppLayout>
      <Suspense fallback={<div className="py-20 flex justify-center"><Loader2 className="h-8 w-8 animate-spin text-[#3BA4E8]" /></div>}>
        <VerifikasiTransferContent />
      </Suspense>
    </AppLayout>
  )
}
