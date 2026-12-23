'use client'

import React from 'react'
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  QrCode,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import type { DokumenStatus } from '@/types'
import { DocumentQR } from '@/components/documents/qr-code'
import { StampBadge } from '@/components/ui/stamp-badge'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function DokumenModals(props: Record<string, any>) {
  const {
    formMode, editing, closeForm, handleSave, formError, form, setForm, inputClass, kategoriList, isPrivileged, isSaving,
    deleting, setDeleting, isDeleting, handleDelete,
    superadminDeletingDoc, setSuperadminDeletingDoc, isSuperadminDeleting, setIsSuperadminDeleting,
    approvalHapusMap, formatTanggal, superadminDeleteReason, setSuperadminDeleteReason, showToast, loadDocuments,
    showBulkDeleteModal, selectedIds, isBulkDeleting, setShowBulkDeleteModal, bulkDeleteReason, setBulkDeleteReason, handleBulkDeleteConfirm,
    qrDoc, setQrDoc,
    previewDoc, setPreviewDoc, previewLoading, previewPdfUrl, setPreviewPdfUrl, isAtasanAktif, setApproveDoc, setRejectDoc, setAlasanInput,
    approveDoc, isActionSubmitting, handleApproveConfirm,
    rejectDoc, alasanInput, handleRejectConfirm,
    batalDoc, setBatalDoc, handleBatalConfirm,
    Modal, Field,
  } = props

  return (
    <>
      {/* ================= MODAL UBAH DOKUMEN ================= */}
      {formMode === 'edit' && editing && (
        <Modal
          title="Ubah Dokumen"
          subtitle={`#${editing.kode_arsip}`}
          onClose={closeForm}
        >
          <form onSubmit={handleSave}>
            <div className="space-y-4 px-6 py-5">
              {formError && (
                <div className="flex items-start gap-2 rounded-lg border border-[#F5C2C2] bg-[#FDECEC] px-3.5 py-2.5 text-sm text-[#B42318]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {formError}
                </div>
              )}

              <Field label="Judul Dokumen" required>
                <input
                  className={inputClass}
                  value={form.judul}
                  onChange={(e) => setForm({ ...form, judul: e.target.value })}
                  placeholder="Contoh: Kontrak Kerja Sama Vendor 2026"
                  autoFocus
                />
              </Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Nomor Dokumen">
                  <input
                    className={inputClass}
                    value={form.nomor_dokumen}
                    onChange={(e) => setForm({ ...form, nomor_dokumen: e.target.value })}
                    placeholder="042/LEG/2026"
                  />
                </Field>
                <Field label="Kategori" required>
                  <select className={`${inputClass} cursor-pointer`} value={form.kategori_id} onChange={(e) => setForm({ ...form, kategori_id: e.target.value })}>
                    <option value="" disabled>
                      Pilih kategori
                    </option>
                    {kategoriList.map((k: { id: string; nama: string }) => (
                      <option key={k.id} value={k.id}>
                        {k.nama}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Tanggal Dokumen" required>
                  <input
                    type="date"
                    className={inputClass}
                    value={form.tanggal_dokumen}
                    onChange={(e) => setForm({ ...form, tanggal_dokumen: e.target.value })}
                  />
                </Field>
                <Field label="Lokasi Fisik Terdaftar" hint="Lokasi fisik dokumen terikat pada Master Lokasi dan hanya berpindah melalui proses Serah Terima resmi.">
                  <input
                    className={`${inputClass} bg-[#F4F5FA] text-[#4B5163] cursor-not-allowed`}
                    value={form.lokasi_saat_ini}
                    disabled
                    placeholder="Lokasi Master"
                  />
                </Field>
              </div>

              {isPrivileged && (
                <Field label="Status">
                  <select
                    className={`${inputClass} cursor-pointer`}
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as DokumenStatus })}
                  >
                    <option value="menunggu_persetujuan">Menunggu Persetujuan</option>
                    <option value="aktif">Aktif</option>
                    <option value="inaktif">Inaktif</option>
                    <option value="ditolak">Ditolak</option>
                  </select>
                </Field>
              )}

              <Field label="Deskripsi">
                <textarea
                  rows={3}
                  className={`${inputClass} resize-none`}
                  value={form.deskripsi}
                  onChange={(e) => setForm({ ...form, deskripsi: e.target.value })}
                  placeholder="Ringkasan isi dokumen (opsional)"
                />
              </Field>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-[#ECEEF5] px-6 py-4">
              <button
                type="button"
                onClick={closeForm}
                disabled={isSaving}
                className="rounded-lg border border-[#E3E6F0] px-4 py-2 text-sm font-medium text-[#4B5163] hover:bg-[#F4F5FA] disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="flex items-center gap-2 rounded-lg bg-[#3BA4E8] px-4 py-2 text-sm font-medium text-white hover:bg-[#2A92D6] disabled:opacity-60"
              >
                {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
                Simpan Perubahan
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ================= MODAL HAPUS ================= */}
      {deleting && (
        <Modal title="Hapus Dokumen?" onClose={() => !isDeleting && setDeleting(null)} maxWidth="max-w-md">
          <div className="space-y-3 px-6 py-5 text-sm text-[#4B5163]">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FDECEC] text-[#D64545]">
                <Trash2 className="h-5 w-5" />
              </span>
              <p>
                Dokumen <span className="font-semibold text-[#1F2333]">{deleting.judul}</span> (#{deleting.kode_arsip}) beserta berkasnya akan dihapus
                permanen. Tindakan ini tidak dapat dibatalkan.
              </p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-3 border-t border-[#ECEEF5] px-6 py-4">
            <button
              type="button"
              onClick={() => setDeleting(null)}
              disabled={isDeleting}
              className="rounded-lg border border-[#E3E6F0] px-4 py-2 text-sm font-medium text-[#4B5163] hover:bg-[#F4F5FA] disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleDelete}
              disabled={isDeleting}
              className="flex items-center gap-2 rounded-lg bg-[#D64545] px-4 py-2 text-sm font-medium text-white hover:bg-[#C03535] disabled:opacity-60"
            >
              {isDeleting && <Loader2 className="h-4 w-4 animate-spin" />}
              Ya, Hapus
            </button>
          </div>
        </Modal>
      )}

      {/* ================= MODAL HAPUS PERMANEN ================= */}
      {superadminDeletingDoc && (
        <Modal
          title="Hapus Dokumen"
          subtitle={`Kode Arsip: #${superadminDeletingDoc.kode_arsip}`}
          onClose={() => !isSuperadminDeleting && setSuperadminDeletingDoc(null)}
          maxWidth="max-w-lg"
        >
          <div className="space-y-4 px-6 py-5 text-xs text-[#4B5163]">
            <div className="p-3.5 bg-[#FEF2F2] border border-[#FCA5A5] rounded-xl space-y-2">
              <div className="flex items-center gap-2 text-[#991B1B] font-bold text-sm">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Konfirmasi Hapus Permanen</span>
              </div>
              <p className="leading-relaxed text-[#7F1D1D]">
                Dokumen <strong>{superadminDeletingDoc.judul}</strong> beserta berkas PDF/lampirannya di storage akan <strong>dihapus permanen</strong>.
              </p>
            </div>

            {/* Bukti Catatan Persetujuan Atasan jika ada */}
            {approvalHapusMap[superadminDeletingDoc.id] && (
              <div className="p-3 bg-[#F0FDF4] border border-[#BBF7D0] rounded-xl space-y-1">
                <span className="text-[11px] font-bold text-[#166534] flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Catatan Persetujuan Atasan Terverifikasi di Log:
                </span>
                <p className="text-xs text-[#14532D] font-mono bg-white/80 p-2 rounded border border-[#DCFCE7]">
                  {approvalHapusMap[superadminDeletingDoc.id]?.keterangan ||
                    'Atasan Arsip telah menyetujui permohonan penghapusan dokumen ini.'}
                </p>
                <span className="text-[10px] text-[#15803D] block">
                  Tanggal persetujuan: {formatTanggal(approvalHapusMap[superadminDeletingDoc.id]?.created_at)}
                </span>
              </div>
            )}

            {/* Input Alasan Penghapusan (Opsional) */}
            <div>
              <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                Alasan Penghapusan <span className="text-[#64748B] font-normal">(opsional)</span>
              </label>
              <textarea
                rows={2}
                value={superadminDeleteReason}
                onChange={(e) => setSuperadminDeleteReason(e.target.value)}
                placeholder="Catatan alasan penghapusan (jika perlu)..."
                className="w-full rounded-lg border border-[#CBD7E3] p-2.5 text-xs text-[#111827] focus:outline-none focus:border-[#091E42]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-[#ECEEF5] px-6 py-4">
            <button
              type="button"
              onClick={() => setSuperadminDeletingDoc(null)}
              disabled={isSuperadminDeleting}
              className="rounded-lg border border-[#E3E6F0] px-4 py-2 text-xs font-semibold text-[#4B5163] hover:bg-[#F4F5FA] disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={isSuperadminDeleting}
              onClick={async () => {
                if (!superadminDeletingDoc) return
                try {
                  setIsSuperadminDeleting(true)
                  const res = await fetch(`/api/dokumen/${superadminDeletingDoc.id}/hapus-permanen`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ alasan: superadminDeleteReason.trim() }),
                  })
                  const json = await res.json()
                  if (!res.ok) throw new Error(json.error || 'Gagal menghapus dokumen.')
                  showToast('success', json.message || 'Dokumen berhasil dihapus.')
                  setSuperadminDeletingDoc(null)
                  await loadDocuments()
                } catch (delErr: any) {
                  showToast('error', delErr.message || 'Gagal memproses penghapusan.')
                } finally {
                  setIsSuperadminDeleting(false)
                }
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-[#D64545] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50 cursor-pointer"
            >
              {isSuperadminDeleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Hapus Dokumen
            </button>
          </div>
        </Modal>
      )}

      {/* ================= MODAL HAPUS MASSAL ================= */}
      {showBulkDeleteModal && selectedIds.size > 0 && (
        <Modal
          title={`Hapus ${selectedIds.size} Dokumen Terpilih`}
          subtitle="Penghapusan massal dokumen"
          onClose={() => !isBulkDeleting && setShowBulkDeleteModal(false)}
          maxWidth="max-w-lg"
        >
          <div className="space-y-4 px-6 py-5 text-xs text-[#4B5163]">
            <div className="p-3.5 bg-[#FEF2F2] border border-[#FCA5A5] rounded-xl space-y-2">
              <div className="flex items-center gap-2 text-[#991B1B] font-bold text-sm">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Konfirmasi Hapus Massal</span>
              </div>
              <p className="leading-relaxed text-[#7F1D1D]">
                Anda akan menghapus <strong>{selectedIds.size} dokumen</strong> secara <strong>PERMANEN</strong> beserta berkasnya dari database dan penyimpanan. Tindakan ini tidak dapat dibatalkan.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                Alasan Penghapusan <span className="text-[#64748B] font-normal">(opsional)</span>
              </label>
              <textarea
                rows={2}
                value={bulkDeleteReason}
                onChange={(e) => setBulkDeleteReason(e.target.value)}
                placeholder="Catatan alasan penghapusan (jika perlu)..."
                className="w-full rounded-lg border border-[#CBD7E3] p-2.5 text-xs text-[#111827] focus:outline-none focus:border-[#3BA4E8]"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-3 border-t border-[#ECEEF5] px-6 py-4">
            <button
              type="button"
              onClick={() => setShowBulkDeleteModal(false)}
              disabled={isBulkDeleting}
              className="rounded-lg border border-[#E3E6F0] px-4 py-2 text-xs font-medium text-[#4B5163] hover:bg-[#F4F5FA] disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={isBulkDeleting}
              onClick={handleBulkDeleteConfirm}
              className="inline-flex items-center gap-2 rounded-lg bg-[#D64545] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50 cursor-pointer"
            >
              {isBulkDeleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Hapus {selectedIds.size} Dokumen
            </button>
          </div>
        </Modal>
      )}

      {/* ================= MODAL QR ================= */}
      {qrDoc && (
        <Modal title="Label QR Code" subtitle={`#${qrDoc.kode_arsip}`} onClose={() => setQrDoc(null)} maxWidth="max-w-md">
          <div className="p-6">
            <DocumentQR
              kodeArsip={qrDoc.kode_arsip}
              judul={qrDoc.judul}
              nomorDokumen={qrDoc.nomor_dokumen || undefined}
              size={180}
            />
          </div>
        </Modal>
      )}

      {/* ================= MODAL PRATINJAU DOKUMEN & METADATA (DRAWER PREVIEW PDF) ================= */}
      {previewDoc && (
        <Modal
          title="Pratinjau Berkas & Metadata Arsip"
          subtitle={`Kode Arsip: #${previewDoc.kode_arsip}`}
          onClose={() => {
            setPreviewDoc(null)
            setPreviewPdfUrl(null)
          }}
          maxWidth="max-w-4xl"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 p-6">
            {/* Viewer Berkas PDF */}
            <div className="lg:col-span-7 flex flex-col">
              <div className="flex items-center justify-between pb-2 border-b border-[#ECEEF5]">
                <span className="text-xs font-semibold text-[#1F2333] flex items-center gap-1.5">
                  <FileText className="h-4 w-4 text-[#1E86C8]" />
                  Pratinjau Berkas Fisik (PDF)
                </span>
                <a
                  href={`/api/dokumen/${previewDoc.id}/download`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-[#1E86C8] hover:underline flex items-center gap-1 font-medium"
                >
                  <Download className="h-3.5 w-3.5" />
                  Buka di Tab Baru
                </a>
              </div>
              <div className="mt-3 flex-1 min-h-[380px] lg:min-h-[460px] bg-[#F8FAFC] border border-[#CBD7E3] rounded-xl overflow-hidden flex items-center justify-center">
                {previewLoading ? (
                  <div className="flex flex-col items-center gap-2 text-xs text-[#64748B]">
                    <Loader2 className="h-6 w-6 animate-spin text-[#1E86C8]" />
                    <span>Memuat pratinjau berkas PDF...</span>
                  </div>
                ) : previewPdfUrl ? (
                  <div className="w-full h-full flex flex-col">
                    <div className="flex md:hidden items-center justify-between bg-[#E0F2FE] px-3 py-2 text-[11px] text-[#0369A1] border-b border-[#BAE6FD]">
                      <span>Jika PDF ter-zoom di HP, buka layar penuh:</span>
                      <a
                        href={previewPdfUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold underline shrink-0 ml-2"
                      >
                        Buka PDF ↗
                      </a>
                    </div>
                    <iframe
                      src={`${previewPdfUrl}#view=FitH`}
                      title={`PDF-${previewDoc.kode_arsip}`}
                      className="w-full flex-1 min-h-[420px] border-0"
                    />
                  </div>
                ) : (
                  <div className="text-center p-6 text-xs text-[#64748B] space-y-2">
                    <FileText className="h-10 w-10 text-[#94A3B8] mx-auto" />
                    <p>Pratinjau langsung tidak tersedia atau berkas tersimpan privat.</p>
                    <a
                      href={`/api/dokumen/${previewDoc.id}/download`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#091E42] text-white px-3 py-1.5 text-xs font-semibold"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Unduh Berkas PDF
                    </a>
                  </div>
                )}
              </div>
            </div>

            {/* Panel Metadata Dokumen */}
            <div className="lg:col-span-5 flex flex-col justify-between space-y-4 text-xs">
              <div className="space-y-3">
                <div className="pb-2 border-b border-[#ECEEF5] flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#1F2333]">Metadata Arsip</span>
                  <StampBadge status={previewDoc.status} />
                </div>

                <div className="bg-[#F8FAFC] rounded-lg p-3 space-y-2 border border-[#E2E8F0]">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-[#64748B] block">Judul Dokumen</span>
                    <p className="font-semibold text-sm text-[#1F2333] mt-0.5">{previewDoc.judul}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#E2E8F0]/60">
                    <div>
                      <span className="text-[10px] uppercase font-bold text-[#64748B] block">No. Payment (PPL)</span>
                      <p className="font-mono font-semibold text-xs text-[#1E3A5F]">{previewDoc.nomor_ppl || '-'}</p>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-[#64748B] block">Doc Voucher</span>
                      <p className="font-mono font-semibold text-xs text-[#64748B]">{previewDoc.nomor_dokumen || '-'}</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#E2E8F0]/60">
                    <div>
                      <span className="text-[10px] uppercase font-bold text-[#64748B] block">Kategori</span>
                      <p className="font-medium text-xs text-[#1F2333]">{previewDoc.kategori}</p>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-[#64748B] block">Jumlah Lembar</span>
                      <p className="font-mono font-bold text-xs text-[#1F2333]">{previewDoc.jumlah_halaman || 1} Lembar</p>
                    </div>
                  </div>
                  <div className="pt-1 border-t border-[#E2E8F0]/60">
                    <span className="text-[10px] uppercase font-bold text-[#64748B] block">PIC Arsip Aktif</span>
                    <p className="text-xs text-[#1F2333]">{previewDoc.pemilik_nama || 'PIC Unit'}</p>
                  </div>
                  <div className="pt-1 border-t border-[#E2E8F0]/60">
                    <span className="text-[10px] uppercase font-bold text-[#64748B] block">Lokasi & Box Fisik</span>
                    <p className="text-xs text-[#1F2333]">{previewDoc.lokasi_saat_ini} {previewDoc.boks_nomor ? `(Box ${previewDoc.boks_nomor})` : ''}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#E2E8F0]/60">
                    <div>
                      <span className="text-[10px] uppercase font-bold text-[#64748B] block">Tgl Dokumen</span>
                      <p className="text-xs text-[#1F2333]">{formatTanggal(previewDoc.tanggal_dokumen)}</p>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-[#64748B] block">Tgl Kedaluwarsa</span>
                      <p className="text-xs text-[#1F2333]">{formatTanggal(previewDoc.tanggal_kadaluarsa)}</p>
                    </div>
                  </div>
                  {previewDoc.deskripsi && (
                    <div className="pt-1 border-t border-[#E2E8F0]/60">
                      <span className="text-[10px] uppercase font-bold text-[#64748B] block">Deskripsi / Uraian</span>
                      <p className="text-xs text-[#475569]">{previewDoc.deskripsi}</p>
                    </div>
                  )}
                </div>

                {previewDoc.status === 'ditolak' && previewDoc.alasan_penolakan && (
                  <div className="p-3 bg-[#FEF2F2] border border-[#FCA5A5] rounded-lg">
                    <span className="text-[11px] font-bold text-[#991B1B] block">Catatan Alasan Penolakan:</span>
                    <p className="text-xs text-[#7F1D1D] mt-1">{previewDoc.alasan_penolakan}</p>
                  </div>
                )}
              </div>

              {/* Aksi Cepat Atasan di Bawah Modal Preview */}
              {isAtasanAktif && previewDoc.status === 'menunggu_persetujuan' && (
                <div className="pt-3 border-t border-[#ECEEF5] space-y-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block">Tindakan Atasan:</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRejectDoc(previewDoc)
                        setAlasanInput('')
                      }}
                      className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#991B1B] hover:bg-[#FEE2E2] transition-colors"
                    >
                      <X className="h-4 w-4" />
                      Tolak Berkas
                    </button>
                    <button
                      type="button"
                      onClick={() => setApproveDoc(previewDoc)}
                      className="flex-1 flex items-center justify-center gap-1.5 rounded-lg bg-[#2F9E5B] px-3 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#238148] transition-colors"
                    >
                      <Check className="h-4 w-4" />
                      Setujui Dokumen
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* ================= MODAL PERSETUJUAN (ATASAN ARSIP AKTIF) ================= */}
      {approveDoc && (
        <Modal
          title="Pengesahan & Persetujuan Arsip"
          subtitle={`Verifikasi dokumen #${approveDoc.kode_arsip}`}
          onClose={() => !isActionSubmitting && setApproveDoc(null)}
          maxWidth="max-w-lg"
        >
          <div className="space-y-4 px-6 py-5 text-xs text-[#4B5163]">
            <div className="p-4 bg-[#F0FDF4] border border-[#BBF7D0] rounded-xl space-y-2">
              <div className="flex items-center gap-2 text-[#166534] font-bold text-sm">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#16A34A]" />
                <span>Pengesahan Menjadi Arsip Aktif</span>
              </div>
              <p className="leading-relaxed text-[#14532D]">
                Apakah Anda yakin menyetujui dokumen <strong>&ldquo;{approveDoc.judul}&rdquo;</strong>?
              </p>
              <ul className="list-disc list-inside text-xs text-[#166534] space-y-1 pt-1">
                <li>Status dokumen otomatis berubah menjadi <strong>AKTIF</strong>.</li>
                <li>Masa retensi aktif berlaku <strong>3 Tahun</strong> (hingga {(() => {
                  const d = new Date()
                  d.setFullYear(d.getFullYear() + 3)
                  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })
                })()}).</li>
                <li>Label QR Code SIG resmi akan otomatis digenerate untuk pelabelan fisik berkas.</li>
                <li>Persetujuan ini akan tercatat dalam <code>log_aktivitas</code> sebagai jejak audit resmi sistem.</li>
              </ul>
            </div>
          </div>
          <div className="flex items-center justify-end gap-3 border-t border-[#ECEEF5] px-6 py-4">
            <button
              type="button"
              disabled={isActionSubmitting}
              onClick={() => setApproveDoc(null)}
              className="rounded-lg border border-[#E3E6F0] px-4 py-2 text-xs font-semibold text-[#4B5163] hover:bg-[#F4F5FA] disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={isActionSubmitting}
              onClick={handleApproveConfirm}
              className="inline-flex items-center gap-2 rounded-lg bg-[#2F9E5B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#238148] disabled:opacity-50 shadow-xs"
            >
              {isActionSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Konfirmasi &amp; Setujui Dokumen
            </button>
          </div>
        </Modal>
      )}

      {/* ================= MODAL PENOLAKAN DOKUMEN (ATASAN ARSIP AKTIF) ================= */}
      {rejectDoc && (
        <Modal
          title="Tolak Dokumen Arsip"
          subtitle={`Kembalikan #${rejectDoc.kode_arsip} ke PIC Arsip Aktif`}
          onClose={() => !isActionSubmitting && setRejectDoc(null)}
          maxWidth="max-w-lg"
        >
          <div className="space-y-4 px-6 py-5 text-xs text-[#4B5163]">
            <div className="p-3.5 bg-[#FEF2F2] border border-[#FCA5A5] rounded-xl space-y-1.5">
              <div className="flex items-center gap-2 text-[#991B1B] font-bold text-sm">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#DC2626]" />
                <span>Pengembalian Berkas ke PIC Unit</span>
              </div>
              <p className="leading-relaxed text-[#7F1D1D]">
                Dokumen <strong>&ldquo;{rejectDoc.judul}&rdquo;</strong> akan ditolak dan dikembalikan kepada PIC Arsip Aktif ({rejectDoc.pemilik_nama || 'PIC Unit'}) untuk direvisi metadatanya.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                Alasan Penolakan / Catatan Koreksi <span className="text-[#D64545]">*</span>
              </label>
              <textarea
                required
                rows={3}
                value={alasanInput}
                onChange={(e) => setAlasanInput(e.target.value)}
                placeholder="Tuliskan alasan penolakan secara spesifik (misal: nomor voucher tidak cocok, lampiran kurang lengkap)..."
                className="w-full rounded-lg border border-[#CBD7E3] p-2.5 text-xs text-[#111827] focus:outline-none focus:border-[#D64545] focus:ring-1 focus:ring-[#D64545]"
              />
              <p className="text-[11px] text-[#64748B] mt-1">
                Catatan ini akan dikirimkan kepada PIC Arsip Aktif dan dicatat ke dalam log aktivitas sistem.
              </p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-3 border-t border-[#ECEEF5] px-6 py-4">
            <button
              type="button"
              disabled={isActionSubmitting}
              onClick={() => setRejectDoc(null)}
              className="rounded-lg border border-[#E3E6F0] px-4 py-2 text-xs font-semibold text-[#4B5163] hover:bg-[#F4F5FA] disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={isActionSubmitting || !alasanInput.trim()}
              onClick={handleRejectConfirm}
              className="inline-flex items-center gap-2 rounded-lg bg-[#D64545] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50 shadow-xs"
            >
              {isActionSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Kirim Penolakan
            </button>
          </div>
        </Modal>
      )}

      {/* ================= MODAL PEMBATALAN DOKUMEN AKTIF (ATASAN ARSIP AKTIF) ================= */}
      {batalDoc && (
        <Modal
          title="Pembatalan Dokumen Arsip Aktif"
          subtitle={`Pembatalan resmi arsip #${batalDoc.kode_arsip}`}
          onClose={() => !isActionSubmitting && setBatalDoc(null)}
          maxWidth="max-w-lg"
        >
          <div className="space-y-4 px-6 py-5 text-xs text-[#4B5163]">
            <div className="p-3.5 bg-[#FEF2F2] border border-[#FCA5A5] rounded-xl space-y-1.5">
              <div className="flex items-center gap-2 text-[#991B1B] font-bold text-sm">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#DC2626]" />
                <span>Aturan Pembatalan Dokumen</span>
              </div>
              <p className="leading-relaxed text-[#7F1D1D]">
                Pembatalan arsip hanya dapat disahkan oleh Atasan Arsip Aktif dengan menyertakan alasan penarikan resmi. Status dokumen akan diubah permanen menjadi <strong>DIBATALKAN</strong> dan kode arsip SIG <strong>tidak dapat dipakai ulang</strong>.
              </p>
            </div>

            <div className="p-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg">
              <span className="text-[10px] uppercase font-bold text-[#64748B] block">Dokumen yang akan dibatalkan:</span>
              <p className="font-semibold text-xs text-[#1F2333] mt-0.5">{batalDoc.judul}</p>
              <p className="font-mono text-[11px] text-[#64748B]">Kode: #{batalDoc.kode_arsip}</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                Alasan Pembatalan Resmi <span className="text-[#D64545]">*</span>
              </label>
              <textarea
                required
                rows={3}
                value={alasanInput}
                onChange={(e) => setAlasanInput(e.target.value)}
                placeholder="Tuliskan alasan pembatalan dokumen secara lengkap untuk audit..."
                className="w-full rounded-lg border border-[#CBD7E3] p-2.5 text-xs text-[#111827] focus:outline-none focus:border-[#991B1B] focus:ring-1 focus:ring-[#991B1B]"
              />
              <p className="text-[11px] text-[#64748B] mt-1">
                Alasan ini akan dicatat ke dalam <code>log_aktivitas</code> sebagai bukti pertanggungjawaban penarikan berkas.
              </p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-3 border-t border-[#ECEEF5] px-6 py-4">
            <button
              type="button"
              disabled={isActionSubmitting}
              onClick={() => setBatalDoc(null)}
              className="rounded-lg border border-[#E3E6F0] px-4 py-2 text-xs font-semibold text-[#4B5163] hover:bg-[#F4F5FA] disabled:opacity-50"
            >
              Kembali
            </button>
            <button
              type="button"
              disabled={isActionSubmitting || !alasanInput.trim()}
              onClick={handleBatalConfirm}
              className="inline-flex items-center gap-2 rounded-lg bg-[#991B1B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7F1D1D] disabled:opacity-50 shadow-xs"
            >
              {isActionSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Konfirmasi Batalkan Dokumen
            </button>
          </div>
        </Modal>
      )}

    </>
  )
}
