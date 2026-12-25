'use client'

import Link from 'next/link'
import { Check, Download, ExternalLink, FileText, Loader2, ShieldCheck, X } from 'lucide-react'
import { KodeArsip } from '@/components/documents/kode-arsip'

export interface ApprovalModalDoc {
  id: string
  kode_arsip: string
  judul: string
  status: string
  nomor_ppl?: string | null
  nomor_surat?: string | null
  pengentri_nama?: string
  jumlah_halaman: number
  lokasi_saat_ini?: string
  file_path?: string | null
}

interface DashboardApprovalModalsProps {
  approvalModal: {
    item: ApprovalModalDoc
    type: 'approve' | 'reject' | 'preview' | 'bukti_fisik'
  } | null
  setApprovalModal: (
    val: { item: ApprovalModalDoc; type: 'approve' | 'reject' | 'preview' | 'bukti_fisik' } | null
  ) => void
  isActionLoading: boolean
  isAtasanAktif: boolean
  rejectAlasan: string
  setRejectAlasan: (val: string) => void
  buktiFisikModalData: {
    loading: boolean
    files: Array<{ id: string; nama_file: string; url: string }>
  }
  onApprove: (item: ApprovalModalDoc) => void
  onReject: () => void
}

export default function DashboardApprovalModals({
  approvalModal,
  setApprovalModal,
  isActionLoading,
  isAtasanAktif,
  rejectAlasan,
  setRejectAlasan,
  buktiFisikModalData,
  onApprove,
  onReject,
}: DashboardApprovalModalsProps) {
  if (!approvalModal) return null

  return (
    <>
      {/* 1. Modal Setujui Dokumen */}
      {approvalModal.type === 'approve' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-[#BAE6FD] bg-white p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-[#ECEEF5] pb-3">
              <div className="flex items-center gap-2">
                <span className="p-2 rounded-xl bg-[#E0F2FE] text-[#0284C7]">
                  <Check className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-[#1F2333]">Pengesahan Penerbitan Arsip</h3>
                  <p className="text-xs text-[#6B7185]">Verifikasi &amp; aktifkan retensi 3 tahun</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setApprovalModal(null)}
                disabled={isActionLoading}
                className="text-[#8A90A2] hover:text-[#1F2333] p-1.5 rounded-lg hover:bg-[#F7F8FC]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] p-3.5 space-y-2 text-[#0369A1]">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#0284C7]">KODE ARSIP SIG:</span>
                  <span className="font-mono text-xs font-bold text-[#0369A1] bg-white px-2 py-0.5 rounded border border-[#BAE6FD]">
                    {approvalModal.item.kode_arsip?.split('_')[1] || '2000'}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] font-semibold text-[#0284C7] block">JUDUL DOKUMEN:</span>
                  <p className="font-bold text-[#0F172A] mt-0.5">{approvalModal.item.judul}</p>
                </div>
                <div className="flex items-center justify-between text-[11px] pt-1 border-t border-[#BAE6FD]/60">
                  <span>No. Payment: <strong>{approvalModal.item.nomor_ppl || approvalModal.item.nomor_surat || '-'}</strong></span>
                  <span>PIC Arsip Aktif: <strong>{approvalModal.item.pengentri_nama}</strong></span>
                  <span>Halaman: <strong>{approvalModal.item.jumlah_halaman} Lembar</strong></span>
                </div>
              </div>

              <div className="rounded-xl border border-[#ECEEF5] bg-[#F7F8FC] p-3 space-y-1.5 text-[#4B5163]">
                <p className="font-semibold text-[#1F2333] flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-[#0284C7]" />
                  <span>Ketentuan Siklus Hidup Arsip:</span>
                </p>
                <ul className="list-disc list-inside space-y-0.5 text-[11px] text-[#6B7185]">
                  <li>Status berkas beralih menjadi <strong>AKTIF</strong>.</li>
                  <li>Masa retensi aktif berlaku selama <strong>3 tahun</strong> sejak tanggal disetujui.</li>
                  <li>Sistem otomatis menerbitkan label stempel QR resmi untuk ditempel pada berkas fisik.</li>
                  <li>Persetujuan ini dicatat permanen dalam buku log aktivitas audit trail.</li>
                </ul>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#ECEEF5]">
              <button
                type="button"
                onClick={() => setApprovalModal(null)}
                disabled={isActionLoading}
                className="rounded-xl border border-[#D5D9E2] px-4 py-2 text-xs font-semibold text-[#4B5163] hover:bg-[#F7F8FC]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => onApprove(approvalModal.item)}
                disabled={isActionLoading}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0284C7] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#0369A1] transition-all disabled:opacity-50"
              >
                {isActionLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Mengesahkan...</span>
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5 shrink-0" />
                    <span className="flex flex-col items-center leading-tight sm:inline">
                      <span>Konfirmasi Setujui</span>
                      <span className="sm:ml-1">(Aktif 3 Thn)</span>
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Modal Tolak Dokumen */}
      {approvalModal.type === 'reject' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-[#FAD2CF] bg-white p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-[#ECEEF5] pb-3">
              <div className="flex items-center gap-2">
                <span className="p-2 rounded-xl bg-[#FDECEC] text-[#DC2626]">
                  <X className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-[#1F2333]">Tolak Pengajuan Dokumen</h3>
                  <p className="text-xs text-[#6B7185]">Kembalikan ke PIC Arsip Aktif untuk perbaikan</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setApprovalModal(null)}
                disabled={isActionLoading}
                className="text-[#8A90A2] hover:text-[#1F2333] p-1.5 rounded-lg hover:bg-[#F7F8FC]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-[#FAD2CF] bg-[#FFF5F5] p-3 text-[#991B1B] space-y-1">
                <p className="font-semibold">{approvalModal.item.judul}</p>
                <p className="text-[11px] text-[#B91C1C]">
                  Kode: <span className="font-mono">{approvalModal.item.kode_arsip}</span> &bull; PIC Arsip Aktif: {approvalModal.item.pengentri_nama}
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1F2333] mb-1.5">
                  Alasan Penolakan <span className="text-[#DC2626]">* (Wajib Diisi)</span>
                </label>
                <textarea
                  value={rejectAlasan}
                  onChange={(e) => setRejectAlasan(e.target.value)}
                  placeholder="Jelaskan kekurangan berkas, kesalahan nomor payment, atau lampiran yang belum sesuai..."
                  rows={4}
                  className="w-full rounded-xl border border-[#D5D9E2] p-3 text-xs text-[#1F2333] focus:border-[#DC2626] focus:ring-1 focus:ring-[#DC2626] outline-hidden placeholder:text-[#8A90A2]"
                />
                <p className="text-[11px] text-[#6B7185] mt-1">
                  Catatan ini akan langsung tampil pada dasbor PIC Arsip Aktif agar dapat direvisi dan diajukan ulang.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#ECEEF5]">
              <button
                type="button"
                onClick={() => setApprovalModal(null)}
                disabled={isActionLoading}
                className="rounded-xl border border-[#D5D9E2] px-4 py-2 text-xs font-semibold text-[#4B5163] hover:bg-[#F7F8FC]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={onReject}
                disabled={isActionLoading || !rejectAlasan.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#DC2626] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#B91C1C] transition-all disabled:opacity-50"
              >
                {isActionLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Mengirim Penolakan...</span>
                  </>
                ) : (
                  <>
                    <X className="h-3.5 w-3.5" />
                    <span>Tolak &amp; Kembalikan</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3b. Modal Lihat Bukti Dokumentasi Berkas Fisik */}
      {approvalModal.type === 'bukti_fisik' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6 backdrop-blur-xs">
          <div className="w-full max-w-3xl max-h-[90vh] rounded-2xl border border-[#ECEEF5] bg-white flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-[#ECEEF5] px-5 py-3.5 bg-[#F7F8FC]">
              <div>
                <h3 className="text-sm font-bold text-[#1F2333]">
                  Bukti Dokumentasi Berkas Fisik
                </h3>
                <p className="text-xs text-[#6B7185] mt-0.5">
                  {approvalModal.item.judul} &bull; {approvalModal.item.lokasi_saat_ini}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setApprovalModal(null)}
                className="text-[#8A90A2] hover:text-[#1F2333] p-1.5 rounded-lg hover:bg-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 bg-[#F8FAFC]">
              {buktiFisikModalData.loading ? (
                <div className="flex flex-col items-center justify-center py-12 text-[#64748B]">
                  <Loader2 className="h-6 w-6 animate-spin text-[#0284C7]" />
                  <p className="mt-2 text-xs font-medium">Memuat foto bukti berkas fisik...</p>
                </div>
              ) : buktiFisikModalData.files.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#CBD7E3] bg-white p-8 text-center">
                  <p className="text-sm font-semibold text-[#475569]">
                    Belum ada foto bukti berkas fisik
                  </p>
                  <p className="mt-1 text-xs text-[#94A3B8]">
                    PIC Arsip Aktif belum mengunggah foto bukti penempatan berkas fisik di Rak/Boks ({approvalModal.item.lokasi_saat_ini}).
                  </p>
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  {buktiFisikModalData.files.map((f, idx) => (
                    <div key={f.id} className="rounded-xl border border-[#E2E8F0] bg-white p-3 space-y-2">
                      <div className="text-xs font-semibold text-[#1F2333] truncate">
                        Foto {idx + 1}: {f.nama_file}
                      </div>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={f.url}
                        alt={f.nama_file}
                        className="max-h-72 w-full rounded-lg object-contain bg-[#F8FAFC]"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[#ECEEF5] px-5 py-3 bg-white">
              <button
                type="button"
                onClick={() => setApprovalModal(null)}
                className="rounded-xl border border-[#D5D9E2] px-4 py-2 text-xs font-semibold text-[#4B5163] hover:bg-[#F7F8FC]"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Modal Preview Dokumen PDF/Gambar */}
      {approvalModal.type === 'preview' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6 backdrop-blur-xs">
          <div className="w-full max-w-5xl h-[90vh] rounded-2xl border border-[#ECEEF5] bg-white flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#ECEEF5] px-4 py-3 sm:px-5 sm:py-3.5 bg-[#F7F8FC]">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <span className="p-2 rounded-xl bg-[#E0F2FE] text-[#0284C7] shrink-0">
                  <FileText className="h-4 w-4 sm:h-5 sm:w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold text-[#1F2333] truncate max-w-[200px] sm:max-w-md">
                      {approvalModal.item.judul}
                    </h3>
                    <KodeArsip kode={approvalModal.item.kode_arsip} className="text-[11px] sm:text-xs" />
                  </div>
                  <div className="text-[11px] sm:text-xs text-[#6B7185] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>No. Payment: <strong className="font-mono text-[#0284C7]">{approvalModal.item.nomor_ppl || approvalModal.item.nomor_surat || '-'}</strong></span>
                    <span className="hidden sm:inline">&bull;</span>
                    <span>PIC: <strong>{approvalModal.item.pengentri_nama}</strong></span>
                    <span className="hidden sm:inline">&bull;</span>
                    <span><strong>{approvalModal.item.jumlah_halaman} Lembar</strong></span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={`/api/dokumen/${approvalModal.item.id}/download`}
                  download
                  className="inline-flex items-center gap-1 rounded-lg bg-[#3BA4E8] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#2A92D6]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Download</span>
                </a>
                <Link
                  href={`/dokumen/${approvalModal.item.id}`}
                  className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-[#D5D9E2] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#4B5163] hover:bg-[#F7F8FC]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Detail Lengkap</span>
                </Link>
                <button
                  type="button"
                  onClick={() => setApprovalModal(null)}
                  className="text-[#8A90A2] hover:text-[#1F2333] p-1.5 rounded-lg hover:bg-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 bg-[#475569]/10 relative p-2 overflow-auto flex flex-col items-center justify-center min-h-[260px]">
              {/\.(jpe?g|png|webp|gif)$/i.test(approvalModal.item.file_path || '') ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={`/api/dokumen/${approvalModal.item.id}/download?preview=true`}
                  alt={`Preview ${approvalModal.item.judul}`}
                  className="max-w-full max-h-[60vh] sm:max-h-full rounded-xl border border-[#D5D9E2] bg-white object-contain shadow-inner"
                />
              ) : (
                <div className="w-full h-full flex flex-col gap-2">
                  <div className="flex md:hidden items-center justify-between rounded-lg bg-[#E0F2FE] px-3 py-2 text-[11px] text-[#0369A1]">
                    <span>Jika PDF ter-zoom di HP, buka layar penuh:</span>
                    <a
                      href={`/api/dokumen/${approvalModal.item.id}/download?preview=true`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold underline shrink-0 ml-2"
                    >
                      Buka PDF ↗
                    </a>
                  </div>
                  <iframe
                    src={`/api/dokumen/${approvalModal.item.id}/download?preview=true#view=FitH`}
                    className="w-full flex-1 min-h-[320px] rounded-xl border border-[#D5D9E2] bg-white shadow-inner"
                    title={`Preview ${approvalModal.item.judul}`}
                  />
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between border-t border-[#ECEEF5] px-4 py-3 sm:px-5 bg-white">
              <div className="text-[11px] sm:text-xs text-[#6B7185] flex flex-wrap items-center gap-1">
                <span className="font-semibold text-[#1F2333]">Lokasi Fisik:</span>
                <span className="break-words">{approvalModal.item.lokasi_saat_ini}</span>
              </div>

              <div className="grid grid-cols-3 gap-2 sm:flex sm:items-center shrink-0">
                <button
                  type="button"
                  onClick={() => setApprovalModal(null)}
                  className="rounded-xl border border-[#D5D9E2] px-2.5 py-2 sm:px-4 text-xs font-semibold text-[#4B5163] hover:bg-[#F7F8FC] text-center"
                >
                  Tutup
                </button>

                {approvalModal.item.status === 'menunggu_persetujuan' && isAtasanAktif && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const it = approvalModal.item
                        setApprovalModal({ item: it, type: 'reject' })
                        setRejectAlasan('')
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#FAD2CF] bg-[#FFF5F5] px-2.5 py-2 sm:px-4 text-xs font-bold text-[#DC2626] hover:bg-[#FDECEC]"
                    >
                      <X className="h-3.5 w-3.5 shrink-0" />
                      <span>Tolak</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onApprove(approvalModal.item)}
                      disabled={isActionLoading}
                      className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#0284C7] px-2.5 py-2 sm:px-4 text-xs font-bold text-white shadow-xs hover:bg-[#0369A1] transition-all disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5 shrink-0" />
                      <span>Setujui</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

