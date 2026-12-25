'use client'

import Link from 'next/link'
import {
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FolderArchive,
  Plus,
  Warehouse,
} from 'lucide-react'
import { KodeArsip } from '@/components/documents/kode-arsip'
import { StampBadge } from '@/components/ui/stamp-badge'
import { DokumenStatus } from '@/types'

export interface StaffLoanItem {
  id: string
  tanggal_pinjam?: string | null
  tanggal_kembali?: string | null
  dokumen?: {
    kode_arsip?: string | null
    judul?: string | null
  } | null
}

export interface StaffDocItem {
  id: string
  kode_arsip: string
  judul: string
  status: DokumenStatus
  nomor_ppl?: string | null
  lokasi_saat_ini?: string | null
  kategori?: string | null
}

interface DashboardStaffSectionProps {
  myPinjamanAktif: StaffLoanItem[]
  staffRecentDocs: StaffDocItem[]
  onOpenLoanModal: (docId?: string) => void
}

export default function DashboardStaffSection({
  myPinjamanAktif,
  staffRecentDocs,
  onOpenLoanModal,
}: DashboardStaffSectionProps) {
  return (
    <>
      {/* 4. Komponen Status Peminjaman Berjalan (My Active Loans) Khusus Staff */}
      <div className="bg-white rounded-xl border border-[#ECEEF5] shadow-xs p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#ECEEF5] pb-3">
          <div>
            <h2 className="text-base font-bold text-[#1F2333] flex items-center gap-2">
              <BookOpenCheck className="h-5 w-5 text-[#0284C7]" />
              <span>Status Peminjaman Berjalan</span>
            </h2>
            <p className="text-xs text-[#6B7185] mt-0.5">
              Pantau berkas fisik inaktif yang sedang Anda pinjam dari Record Center beserta batas waktu pengembaliannya.
            </p>
          </div>
          <Link
            href="/peminjaman-saya"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D5D9E2] bg-[#F8FAFC] px-3.5 py-1.5 text-xs font-semibold text-[#1F2333] hover:bg-[#EEF7FD] hover:text-[#0284C7] hover:border-[#0284C7] transition-all self-start sm:self-auto"
          >
            <span>Lihat Semua Riwayat Pinjam</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {myPinjamanAktif.length === 0 ? (
          <div className="py-12 text-center text-xs text-[#8A90A2] space-y-2">
            <CheckCircle2 className="h-9 w-9 mx-auto text-[#2F9E5B] stroke-[1.5]" />
            <p className="font-bold text-sm text-[#1F2333]">
              Anda tidak memiliki pinjaman berkas fisik yang aktif saat ini.
            </p>
            <p className="text-xs text-[#6B7185]">
              Jika memerlukan fisik dokumen inaktif untuk audit atau rekonsiliasi, ajukan pinjaman ke Record Center.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => onOpenLoanModal()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0284C7] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#0369A1] transition-all cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Ajukan Peminjaman Berkas</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {myPinjamanAktif.map((loan) => {
              const isOverdue = loan.tanggal_kembali && new Date(loan.tanggal_kembali) < new Date()
              const tglPinjam = loan.tanggal_pinjam
                ? new Date(loan.tanggal_pinjam).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
                : '-'
              const tglKembali = loan.tanggal_kembali
                ? new Date(loan.tanggal_kembali).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
                : '-'

              return (
                <div
                  key={loan.id}
                  className={`rounded-xl border p-4 transition-all ${
                    isOverdue
                      ? 'border-[#FCA5A5] bg-[#FEF2F2]/60 ring-1 ring-[#F87171]'
                      : 'border-[#BAE6FD] bg-[#F0F9FF]/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <KodeArsip kode={loan.dokumen?.kode_arsip || '-'} className="text-xs font-mono" />
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                        isOverdue
                          ? 'bg-[#FDECEC] text-[#DC2626] border-[#FECACA]'
                          : 'bg-[#EAF5FD] text-[#0284C7] border-[#BAE6FD]'
                      }`}
                    >
                      <Clock className="w-3 h-3" />
                      <span>{isOverdue ? 'Jatuh Tempo!' : 'Dipinjam'}</span>
                    </span>
                  </div>

                  <h3 className="mt-2 text-sm font-bold text-[#0F172A] line-clamp-2">
                    {loan.dokumen?.judul || 'Dokumen Arsip'}
                  </h3>

                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-[#64748B] pt-2 border-t border-[#BAE6FD]/40">
                    <div>
                      <span className="text-[10px] text-[#94A3B8] block">Tanggal Pinjam:</span>
                      <span className="font-medium text-[#1E293B]">{tglPinjam}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-[#94A3B8] block">Batas Pengembalian:</span>
                      <span className={`font-bold ${isOverdue ? 'text-[#DC2626]' : 'text-[#0284C7]'}`}>
                        {tglKembali}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 rounded-lg bg-white/90 border border-[#BAE6FD]/60 p-2 text-[11px] text-[#0369A1] flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-medium">
                      <Warehouse className="h-3.5 w-3.5 text-[#0284C7] shrink-0" />
                      <span>Kembalikan ke: Gudang Inaktif &bull; PIC Inaktif</span>
                    </span>
                    <Link
                      href="/peminjaman-saya"
                      className="font-bold text-[#0284C7] hover:underline shrink-0"
                    >
                      Detail &rarr;
                    </Link>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* 5. Tabel Referensi Dokumen Terbaru (Recent Archives) Khusus Staff */}
      <div className="bg-white rounded-xl border border-[#ECEEF5] shadow-xs p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#ECEEF5] pb-3">
          <div>
            <h2 className="text-base font-bold text-[#1F2333] flex items-center gap-2">
              <FolderArchive className="h-5 w-5 text-[#0284C7]" />
              <span>Referensi Dokumen Arsip Resmi Terbaru</span>
            </h2>
            <p className="text-xs text-[#6B7185] mt-0.5">
              Daftar berkas berstatus Aktif &amp; Inaktif yang dapat Anda telusuri secara digital dan unduh untuk kebutuhan kerja.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          {staffRecentDocs.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#8A90A2] space-y-1">
              <FolderArchive className="h-9 w-9 mx-auto text-[#CBD5E1]" />
              <p className="font-bold text-sm text-[#1F2333]">Belum Ada Dokumen Resmi</p>
              <p>Dokumen yang telah disahkan oleh Atasan akan tampil di sini.</p>
            </div>
          ) : (
            <table className="w-full text-left text-xs min-w-[760px]">
              <thead>
                <tr className="border-b border-[#ECEEF5] bg-[#F7F8FC] text-[#4B5163]">
                  <th className="py-2.5 px-3 font-semibold w-12 text-center">No</th>
                  <th className="py-2.5 px-3 font-semibold">Tahun</th>
                  <th className="py-2.5 px-3 font-semibold">Kode Perusahaan</th>
                  <th className="py-2.5 px-3 font-semibold">Nomor Payment</th>
                  <th className="py-2.5 px-3 font-semibold">Doc Voucher</th>
                  <th className="py-2.5 px-3 font-semibold">Judul Dokumen</th>
                  <th className="py-2.5 px-3 font-semibold">Kategori</th>
                  <th className="py-2.5 px-3 font-semibold text-center">Status</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEEF5]">
                {staffRecentDocs.map((doc, idx) => {
                  const isInactive = doc.status === 'inaktif'
                  const p = (doc.kode_arsip || '').split('_')
                  const tahun = p.length === 4 ? p[0] : '-'
                  const kodePerusahaan = p.length === 4 ? p[1] : '-'
                  const noPayment = p.length === 4 ? p[2] : (doc.nomor_ppl || '-')
                  const docVoucher = p.length === 4 ? p[3] : '-'
                  return (
                    <tr key={doc.id} className="hover:bg-[#F0F9FF]/40 transition-colors">
                      <td className="py-3 px-3 text-center text-[#6B7185] font-semibold">{idx + 1}</td>
                      <td className="py-3 px-3 font-mono text-[#4B5163] whitespace-nowrap">{tahun}</td>
                      <td className="py-3 px-3 font-mono text-[#4B5163] whitespace-nowrap">{kodePerusahaan}</td>
                      <td className="py-3 px-3 font-mono font-medium text-[#0F172A] whitespace-nowrap">
                        {noPayment}
                      </td>
                      <td className="py-3 px-3 font-mono text-[#1F2333] whitespace-nowrap">{docVoucher}</td>
                      <td className="py-3 px-3 max-w-xs">
                        <span className="font-semibold text-[#1F2333] line-clamp-1">{doc.judul}</span>
                        <span className="text-[10px] text-[#8A90A2]">
                          {doc.lokasi_saat_ini || 'Arsip Resmi'}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-[#4B5163]">
                        {doc.kategori || 'Keuangan'}
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <StampBadge status={doc.status} />
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <Link
                            href={`/dokumen/${doc.id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-2.5 py-1.5 text-xs font-semibold text-[#0284C7] hover:bg-[#E0F2FE] transition-colors"
                            title="Lihat Pratinjau & Metadata"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Lihat</span>
                          </Link>
                          <a
                            href={`/api/dokumen/${doc.id}/download`}
                            download
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D5D9E2] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1F2333] hover:bg-[#F7F8FC] hover:text-[#0284C7] transition-colors"
                            title="Unduh Berkas PDF"
                          >
                            <Download className="w-3.5 h-3.5 text-[#0284C7]" />
                            <span>Unduh</span>
                          </a>
                          {isInactive && (
                            <button
                              type="button"
                              onClick={() => onOpenLoanModal(doc.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#0284C7] px-2.5 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-[#0369A1] transition-all cursor-pointer"
                              title="Ajukan Pinjam Fisik ke Record Center"
                            >
                              <BookOpenCheck className="w-3.5 h-3.5" />
                              <span>Pinjam Fisik</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  )
}

