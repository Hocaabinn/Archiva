'use client'

import React from 'react'
import {
  AlertTriangle,
  Ban,
  Check,
  Download,
  Eye,
  Pencil,
  QrCode,
  Trash2,
  X,
} from 'lucide-react'
import type { DocRow } from '@/lib/dokumen-register'
import { formatTanggal, sisaHari } from '@/components/documents/dokumen-helpers'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createDokumenRowRenderers(params: Record<string, any>) {
  const {
    openPreview, setQrDoc, openEdit, canEdit, canDelete, setDeleting,
    isAtasanAktif, setApproveDoc, setRejectDoc, setBatalDoc, setAlasanInput,
    approvalHapusMap, role, setSuperadminDeletingDoc, setSuperadminDeleteReason,
  } = params

  const RetensiCell = ({ doc }: { doc: DocRow }) => {
    const sisa = sisaHari(doc.tanggal_kadaluarsa)
    if (sisa === null) return <span className="text-[#A5ABBC]">-</span>
    if (sisa === 0) return <span className="text-[#8A90A2]">Kedaluwarsa</span>
    const akanKadaluarsa = doc.status === 'aktif' && sisa < 90
    return (
      <div>
        <span className={`font-medium ${akanKadaluarsa ? 'text-[#D64545]' : 'text-[#1F2333]'}`}>
          {akanKadaluarsa && <AlertTriangle className="mr-1 inline h-3.5 w-3.5 -translate-y-px" />}
          {sisa} hari
        </span>
        <span className="block text-xs text-[#8A90A2]">s.d. {formatTanggal(doc.tanggal_kadaluarsa)}</span>
      </div>
    )
  }

  const ActionButtons = ({ doc }: { doc: DocRow }) => {
    const approvalNote = approvalHapusMap[doc.id]
    const hasApprovalHapus = Boolean(approvalNote)

    // Khusus Role: Atasan Arsip Aktif
    if (isAtasanAktif) {
      return (
        <div className="flex items-center justify-end gap-1.5">
          {/* Tombol Lihat (Drawer / Modal Preview PDF & Detail) */}
          <button
            type="button"
            onClick={() => openPreview(doc)}
            title="Pratinjau Berkas & Metadata"
            className="flex items-center gap-1 rounded-md border border-[#CBD7E3] bg-white px-2 py-1 text-xs font-semibold text-[#1F2333] hover:bg-[#EEF7FD] hover:text-[#1E86C8] transition-colors"
          >
            <Eye className="h-3.5 w-3.5 text-[#1E86C8]" />
            <span>Lihat</span>
          </button>

          {/* Status: menunggu_persetujuan -> Tombol Setujui & Tombol Tolak */}
          {doc.status === 'menunggu_persetujuan' && (
            <>
              <button
                type="button"
                onClick={() => setApproveDoc(doc)}
                title="Setujui Dokumen (Aktif 3 Tahun)"
                className="flex items-center gap-1 rounded-md bg-[#2F9E5B] px-2.5 py-1 text-xs font-semibold text-white shadow-xs hover:bg-[#238148] transition-colors"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Setujui</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setRejectDoc(doc)
                  setAlasanInput('')
                }}
                title="Tolak Dokumen (Kembalikan ke PIC)"
                className="flex items-center gap-1 rounded-md bg-[#D64545] px-2 py-1 text-xs font-semibold text-white shadow-xs hover:bg-[#B91C1C] transition-colors"
              >
                <X className="h-3.5 w-3.5" />
                <span>Tolak</span>
              </button>
            </>
          )}

          {/* Status: aktif -> Tombol Unduh */}
          {doc.status === 'aktif' && (
            <a
              href={`/api/dokumen/${doc.id}/download`}
              target="_blank"
              rel="noopener noreferrer"
              title="Unduh Berkas PDF"
              className="flex items-center gap-1 rounded-md border border-[#CBD7E3] bg-white px-2 py-1 text-xs font-semibold text-[#4B5163] hover:bg-[#F4F5FA] hover:text-[#1F2333] transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Unduh</span>
            </a>
          )}

          {/* Status lainnya (ditolak, inaktif, dibatalkan) -> Tombol Unduh PDF */}
          {(doc.status === 'ditolak' || doc.status === 'inaktif' || doc.status === 'dibatalkan') && (
            <a
              href={`/api/dokumen/${doc.id}/download`}
              target="_blank"
              rel="noopener noreferrer"
              title="Unduh Berkas PDF"
              className="flex items-center gap-1 rounded-md border border-[#CBD7E3] bg-white px-2 py-1 text-xs font-semibold text-[#4B5163] hover:bg-[#F4F5FA] hover:text-[#1F2333] transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Unduh</span>
            </a>
          )}
        </div>
      )
    }

    // Role selain atasan_aktif (Superadmin, PIC, Staff)
    return (
      <div className="flex items-center justify-end gap-0.5">
        {/* Tombol QR Label (Kecuali Staff) */}
        {role !== 'staff' && (
          <button
            type="button"
            onClick={() => setQrDoc(doc)}
            title="Label QR"
            className="rounded-md p-1.5 text-[#6B7185] hover:bg-[#EEF7FD] hover:text-[#1E86C8] transition-colors"
          >
            <QrCode className="h-3.5 w-3.5" />
          </button>
        )}

        {/* Tombol Unduh / Download File PDF Dokumen */}
        <a
          href={`/api/dokumen/${doc.id}/download`}
          target="_blank"
          rel="noopener noreferrer"
          title="Unduh Berkas"
          className="rounded-md p-1.5 text-[#6B7185] hover:bg-[#EEF7FD] hover:text-[#1E86C8] transition-colors"
        >
          <Download className="h-3.5 w-3.5" />
        </a>

        {/* Tombol Hapus Dokumen (PIC, Atasan, Superadmin sesuai lingkup) */}
        {canDelete(doc) && (
          <button
            type="button"
            onClick={() => {
              setSuperadminDeletingDoc(doc)
              setSuperadminDeleteReason('')
            }}
            title="Hapus Dokumen"
            className="rounded-md p-1.5 transition-colors text-[#D64545] hover:bg-[#FDECEC] hover:text-[#991B1B] cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    )
  }


  return { RetensiCell, ActionButtons }
}
