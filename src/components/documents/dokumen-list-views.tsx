'use client'

import React from 'react'
import Link from 'next/link'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileStack,
  FolderOpen,
  MapPin,
  QrCode,
  Trash2,
} from 'lucide-react'
import GlassFolder, { MiniGlassFolder } from '@/components/ui/glass-folder-cards'
import { FilterKolom } from '@/components/documents/filter-kolom'
import { StampBadge } from '@/components/ui/stamp-badge'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function DokumenListViews(props: Record<string, any>) {
  const {
    viewMode, canBulkDelete, allOnPageSelected, someOnPageSelected, toggleSelectPage,
    filterPayment, setFilterPayment, filterJudul, setFilterJudul,
    selectedKategori, setSelectedKategori, kategoriList,
    sortBy, setSortBy, selectedPemegang, setSelectedPemegang, uniquePemegang,
    selectedLokasi, setSelectedLokasi, uniqueLokasi,
    selectedTahun, setSelectedTahun,
    startDateFilter, setStartDateFilter, endDateFilter, setEndDateFilter,
    selectedStatus, setSelectedStatus, defaultStatus, isRoleInaktif, isAtasanAktif, counts, bolehLihatInaktif,
    isianCari, pilihan, pagedDocs, currentPage, pageSize, selectedIds, toggleSelectRow, selectAllFiltered, clearSelection,
    setShowBulkDeleteModal, setBulkDeleteReason, userId, statusPill, formatTanggal, formatWaktuUpload, formatSize,
    canDelete, canUpload, router, isLoading, RetensiCell, ActionButtons,
    folderGroups, openPreview, setQrDoc,
    filteredDocs, setViewMode, setPage, pageSizeOptions, setPageSize, totalPages,
    transferBastMap,
  } = props

  return (
    <>
      {filteredDocs.length === 0 && viewMode !== 'table' ? (
                <div className="flex flex-col items-center justify-center gap-2 py-20 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#EAF5FD] text-[#3BA4E8]">
                    <FolderOpen className="h-6 w-6" />
                  </span>
                  <p className="mt-1 font-semibold text-[#1F2333]">Belum ada dokumen yang cocok</p>
                  <p className="text-sm text-[#6B7185]">Ubah kata kunci atau filter, atau tambahkan dokumen baru.</p>
                </div>
              ) : viewMode === 'folder' ? (
                <div className="relative flex w-full flex-col items-center justify-center overflow-hidden rounded-b-xl bg-[#091528] px-4 py-16 sm:px-8 border-t border-[#1E3A5F]">
                  {/* Meja berkas dengan pola titik halus */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 text-white opacity-[0.08]"
                    style={{
                      backgroundImage: 'radial-gradient(currentColor 1.1px, transparent 1.4px)',
                      backgroundSize: '24px 24px',
                    }}
                  />

                  {/* Grid Folder Kaca Interaktif */}
                  <div className="relative grid max-w-[1240px] w-full grid-cols-1 items-end justify-items-center gap-x-12 gap-y-16 md:grid-cols-2 xl:grid-cols-3">
                    {folderGroups.map((group: any, idx: number) => (
                      <div key={group.id} className="flex flex-col items-center">
                        <GlassFolder
                          label={group.label}
                          meta={`${group.docs.length} berkas arsip`}
                          tone={group.tone}
                          art={group.art}
                          seed={idx * 7 + 3}
                          action={canUpload ? 'add' : 'more'}
                          onAdd={() => router.push('/dokumen/upload')}
                          menu={[
                            {
                              label: 'Buka di Tabel',
                              onSelect: () => {
                                if (group.kategoriNama) setSelectedKategori(group.kategoriNama)
                                setViewMode('table')
                              },
                            },
                          ]}
                          files={group.files}
                          appearDelay={idx * 120}
                          onFileSelect={(file) => {
                            if (file.href) router.push(file.href)
                          }}
                        />
                      </div>
                    ))}
                  </div>

                  {/* Petunjuk Interaksi */}
                  <div className="relative mt-16 flex flex-col items-center gap-1.5 text-center">
                    <p className="font-mono text-[11px] tracking-[0.18em] text-[#94A3B8] uppercase">
                      Arahkan kursor untuk memiringkan folder · Klik folder untuk membuka berkas · Klik lembar berkas untuk membuka rincian
                    </p>
                    <p className="text-xs text-[#64748B]">
                      Menampilkan {filteredDocs.length} berkas dalam {folderGroups.length} map arsip interaktif
                    </p>
                  </div>
                </div>
              ) : viewMode === 'table' ? (
                <>
                  {canBulkDelete && selectedIds.size > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#BAE6FD] bg-[#F0F9FF] px-4 py-2.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2 text-[#0369A1]">
                        <span className="font-semibold">{selectedIds.size} dokumen dipilih</span>
                        {allOnPageSelected && filteredDocs.length > selectedIds.size && (
                          <button
                            type="button"
                            onClick={selectAllFiltered}
                            className="font-semibold text-[#0284C7] underline underline-offset-2 hover:text-[#0369A1] cursor-pointer"
                          >
                            Pilih semua {filteredDocs.length} dokumen hasil filter
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={clearSelection}
                          className="rounded-md border border-[#BAE6FD] bg-white px-2.5 py-1 text-xs font-medium text-[#4B5163] hover:bg-[#F8FAFC] cursor-pointer"
                        >
                          Batal Pilih
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setBulkDeleteReason('')
                            setShowBulkDeleteModal(true)
                          }}
                          className="inline-flex items-center gap-1.5 rounded-md bg-[#D64545] px-3 py-1 text-xs font-semibold text-white hover:bg-[#B91C1C] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Hapus Terpilih ({selectedIds.size})</span>
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="overflow-x-auto max-h-[48vh] overflow-y-auto">
                    <table className="w-full text-left text-sm border-collapse">
                      <thead className="sticky top-0 z-10 bg-[#F7F8FC] shadow-[0_1px_0_0_#ECEEF5]">
                        <tr className="bg-[#F7F8FC] text-xs font-semibold text-[#4B5163]">
                          {canBulkDelete && (
                            <th className="w-10 bg-[#F7F8FC] px-3 py-2.5 text-center">
                              <input
                                type="checkbox"
                                checked={allOnPageSelected}
                                ref={(el) => {
                                  if (el) el.indeterminate = someOnPageSelected && !allOnPageSelected
                                }}
                                onChange={toggleSelectPage}
                                aria-label="Centang semua dokumen di halaman ini"
                                title="Centang semua di halaman ini"
                                className="h-4 w-4 rounded border-[#CBD7E3] text-[#3BA4E8] focus:ring-[#3BA4E8] cursor-pointer"
                              />
                            </th>
                          )}
                          <th className="w-12 bg-[#F7F8FC] px-3 py-2.5 text-center">No.</th>
                          <th className="bg-[#F7F8FC] px-4 py-2.5 whitespace-nowrap">
                            <FilterKolom label="Nomor Payment" aktif={Boolean(filterPayment)}>
                              {isianCari(filterPayment, setFilterPayment, 'No. payment / doc voucher')}
                            </FilterKolom>
                          </th>
                          <th className="bg-[#F7F8FC] px-4 py-2.5 whitespace-nowrap">
                            Doc Voucher
                          </th>
                          <th className="bg-[#F7F8FC] px-4 py-2.5">
                            Kode Perusahaan SIG
                          </th>
                          <th className="bg-[#F7F8FC] px-4 py-2.5">
                            <FilterKolom label="Judul Dokumen" aktif={Boolean(filterJudul)}>
                              {isianCari(filterJudul, setFilterJudul, 'Cari judul')}
                            </FilterKolom>
                          </th>
                          <th className="bg-[#F7F8FC] px-4 py-2.5">
                            <FilterKolom label="Kategori" aktif={selectedKategori !== 'semua'}>
                              {pilihan(selectedKategori, setSelectedKategori, [
                                ['semua', 'Semua Kategori'], ...kategoriList.map((k: any): [string, string] => [k.nama, k.nama]),
                              ])}
                            </FilterKolom>
                          </th>
                          <th className="bg-[#F7F8FC] px-3 py-2.5 text-center">
                            <FilterKolom label="Lembar" aktif={sortBy === 'lembar_banyak' || sortBy === 'lembar_sedikit'}>
                              <label className="block font-semibold">Urutkan Jumlah Lembar</label>
                              {pilihan(sortBy === 'lembar_banyak' || sortBy === 'lembar_sedikit' ? sortBy : 'terbaru', setSortBy, [
                                ['terbaru', 'Default'],
                                ['lembar_banyak', 'Lembar Terbanyak'],
                                ['lembar_sedikit', 'Lembar Tersedikit'],
                              ])}
                            </FilterKolom>
                          </th>
                          <th className="bg-[#F7F8FC] px-4 py-2.5 whitespace-nowrap">
                            Pemegang Dokumen Saat Ini
                          </th>
                          <th className="bg-[#F7F8FC] px-4 py-2.5 whitespace-nowrap">Berita Acara</th>
                          <th className="bg-[#F7F8FC] px-4 py-2.5 whitespace-nowrap">Status Penerimaan</th>
                          <th className="bg-[#F7F8FC] px-4 py-2.5">
                            <FilterKolom label="Lokasi & Box" aktif={selectedLokasi !== 'semua'}>
                              {pilihan(selectedLokasi, setSelectedLokasi, [
                                ['semua', 'Semua Lokasi'], ...uniqueLokasi.map((l: any): [string, string] => [String(l), String(l)]),
                              ])}
                            </FilterKolom>
                          </th>
                          <th className="bg-[#F7F8FC] px-4 py-2.5 whitespace-nowrap">
                            <FilterKolom label="Waktu Upload" aktif={sortBy === 'terlama'}>
                              <label className="block font-semibold">Urutkan Waktu Upload</label>
                              {pilihan(sortBy, setSortBy, [
                                ['terbaru', 'Upload Terbaru'],
                                ['terlama', 'Upload Terlama'],
                              ])}
                            </FilterKolom>
                          </th>
                          <th className="bg-[#F7F8FC] px-4 py-2.5">
                            <FilterKolom label="Status" aktif={selectedStatus !== defaultStatus}>
                              {pilihan(selectedStatus, setSelectedStatus, [
                                ['semua', 'Semua Status'],
                                ...(!isRoleInaktif
                                  ? ([
                                    ['aktif_dan_draft', 'Aktif & Draft'],
                                    ...((isAtasanAktif || counts.menunggu_persetujuan > 0)
                                      ? [['menunggu_persetujuan', 'Draft • Menunggu Hardcopy'] as [string, string]]
                                      : []),
                                    ['aktif', 'Arsip Aktif'],
                                    ['akan_kadaluarsa', 'Akan Kadaluarsa (< 90 Hari)'],
                                  ] as [string, string][])
                                  : []),
                                ...(bolehLihatInaktif ? [['inaktif', 'Inaktif'] as [string, string]] : []),
                                ...(!isRoleInaktif && counts.ditolak > 0 ? [['ditolak', 'Ditolak'] as [string, string]] : []),
                              ])}
                            </FilterKolom>
                          </th>
                          <th className="bg-[#F7F8FC] px-4 py-2.5 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F2F7]">
                        {pagedDocs.length === 0 && (
                          <tr>
                            <td colSpan={canBulkDelete ? 15 : 14} className="px-4 py-16 text-center text-sm text-[#6B7185]">
                              Belum ada dokumen yang cocok. Ubah kata kunci atau filter.
                            </td>
                          </tr>
                        )}
                        {pagedDocs.map((doc: any, idx: number) => {
                          const rowNumber = (currentPage - 1) * pageSize + idx + 1
                          const waktuUpload = formatWaktuUpload(doc.created_at)
                          const isChecked = selectedIds.has(doc.id)
                          return (
                            <tr key={doc.id} className={`group transition-colors ${isChecked ? 'bg-[#F0F9FF]' : 'hover:bg-[#F9FBFE]'}`}>
                              {canBulkDelete && (
                                <td className="w-10 px-3 py-2.5 text-center">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    disabled={!canDelete(doc)}
                                    onChange={() => toggleSelectRow(doc.id)}
                                    aria-label={`Pilih dokumen ${doc.judul}`}
                                    className="h-4 w-4 rounded border-[#CBD7E3] text-[#3BA4E8] focus:ring-[#3BA4E8] cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                  />
                                </td>
                              )}
                              <td className="w-12 px-3 py-2.5 text-center text-xs font-mono font-medium text-[#6B7185]">
                                {rowNumber}
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5">
                                {doc.nomor_ppl ? (
                                  <span className="font-mono text-xs font-bold text-[#1E3A5F]">
                                    {doc.nomor_ppl}
                                  </span>
                                ) : (
                                  <span className="font-mono text-xs text-[#9AA0B2]">-</span>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5">
                                {doc.nomor_dokumen ? (
                                  <span className="font-mono text-xs text-[#4B5163]">
                                    {doc.nomor_dokumen}
                                  </span>
                                ) : (
                                  <span className="font-mono text-xs text-[#9AA0B2]">-</span>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5">
                                <span
                                  className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#F1F5F9] border border-[#E2E8F0] font-mono text-[11px] text-[#1F2333] font-semibold select-all"
                                  title={`Kode Arsip Lengkap: ${doc.kode_arsip}`}
                                >
                                  {doc.kode_sig}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 min-w-[220px] max-w-[340px]">
                                <div className="flex items-center gap-2.5">
                                  <MiniGlassFolder kategori={doc.kategori} status={doc.status} />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <Link href={`/dokumen/${doc.id}`} className="block truncate text-sm font-semibold text-[#1F2333] hover:text-[#1E86C8]" title={doc.judul}>
                                        {doc.judul}
                                      </Link>
                                      {doc.pemilik_id === userId && (
                                        <span className="inline-flex shrink-0 items-center rounded-full bg-[#EBF5FB] px-1.5 py-0.5 text-[10px] font-semibold text-[#1E86C8] border border-[#3BA4E8]/20">
                                          Milik Anda
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5 text-xs text-[#4B5163]">
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-[#F1F5F9] text-[#475569]">
                                  {doc.kategori}
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-center text-xs font-mono font-semibold text-[#1F2333]">
                                {doc.jumlah_halaman || 1} lbr
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5 text-xs text-[#4B5163]">
                                <span className="font-medium text-[#111827] block">{doc.pemegang_nama || doc.pemilik_nama || 'PIC Unit'}</span>
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5 text-xs">
                                {transferBastMap?.[doc.id] ? (
                                  <a
                                    href={transferBastMap[doc.id].path
                                      ? `/api/transfer-arsip/ba-pdf?path=${encodeURIComponent(transferBastMap[doc.id].path)}`
                                      : `/api/serah-terima/${transferBastMap[doc.id].id}/bukti-pdf`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="font-semibold text-[#0284C7] hover:underline"
                                    title="Buka Berita Acara Serah Terima"
                                  >
                                    {transferBastMap[doc.id].nomorBa}
                                  </a>
                                ) : <span className="text-[#9AA0B2]">-</span>}
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5 text-xs">
                                {transferBastMap?.[doc.id] ? (
                                  <span className="inline-flex rounded-full bg-[#E6F4EA] px-2.5 py-1 font-semibold text-[#137333]">Sudah Diterima</span>
                                ) : <span className="text-[#9AA0B2]">-</span>}
                              </td>
                              <td className="px-4 py-2.5 text-xs text-[#4B5163] min-w-[220px]">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[#475569] flex items-start gap-1 leading-snug" title={doc.lokasi_saat_ini}>
                                    <MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#0284C7]" />
                                    <span className="font-medium">{doc.lokasi_saat_ini}</span>
                                  </span>
                                  {doc.boks_nomor && (
                                    <span className="inline-flex items-center px-1.5 py-0.5 font-mono text-[10px] font-bold bg-[#E8F0FE] text-[#1A73E8] border border-[#BFDBFE] rounded whitespace-nowrap">
                                      Box {doc.boks_nomor}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5 text-xs text-[#4B5163]" title={waktuUpload.lengkap}>
                                <span className="font-medium text-[#1F2333] block">{waktuUpload.tanggal}</span>
                                {waktuUpload.jam && (
                                  <span className="font-mono text-[11px] text-[#8A90A2] block mt-0.5">{waktuUpload.jam}</span>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5">
                                <div className="flex flex-wrap items-center gap-1">
                                  <StampBadge status={doc.status} className="!text-[10px] !px-2 !py-0.5" />
                                  {(doc.status === 'aktif' || doc.status === 'inaktif') && (
                                    <span
                                      className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${doc.isHardcopy
                                        ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                                        : 'border-[#BAE6FD] bg-[#F0F9FF] text-[#0284C7]'
                                        }`}
                                      title={
                                        doc.isHardcopy
                                          ? 'Ada Hardcopy: berkas fisik tersedia di rak/boks'
                                          : 'Aktif • Dokumen Digital: murni digital/tersertifikasi (tidak ada wujud fisik)'
                                      }
                                    >
                                      {doc.isHardcopy ? '& Ada Hardcopy' : 'Dokumen Digital'}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                <ActionButtons doc={doc} />
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-1 gap-4 p-4 sm:p-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                  {pagedDocs.map((doc: any) => (
                    <div
                      key={doc.id}
                      className="group flex flex-col justify-between rounded-2xl border border-[#ECEEF5] bg-white p-4.5 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-[#3BA4E8]/40 hover:shadow-md"
                    >
                      <div>
                        {/* Header kartu: icon di kiri, badge status & kepemilikan di kanan */}
                        <div className="flex items-start justify-between gap-2">
                          <MiniGlassFolder kategori={doc.kategori} status={doc.status} />
                          <div className="flex flex-wrap items-center justify-end gap-1.5 max-w-[70%]">
                            {doc.pemilik_id === userId && (
                              <span className="inline-flex shrink-0 items-center rounded-full bg-[#EBF5FB] px-2 py-0.5 text-[10px] font-semibold text-[#1E86C8] border border-[#3BA4E8]/20">
                                Milik Anda
                              </span>
                            )}
                            <span className="flex flex-wrap items-center gap-1">
                              <StampBadge status={doc.status} />
                              {(doc.status === 'aktif' || doc.status === 'inaktif') && doc.isHardcopy && (
                                <span className="text-xs font-semibold text-[#4B5163]">&amp; Ada Hardcopy</span>
                              )}
                            </span>
                          </div>
                        </div>

                        {/* Judul & Kode Arsip */}
                        <div className="mt-3 min-w-0">
                          <Link
                            href={`/dokumen/${doc.id}`}
                            className="line-clamp-2 font-semibold text-sm leading-snug text-[#1F2333] hover:text-[#3BA4E8] transition-colors"
                            title={doc.judul}
                          >
                            {doc.judul}
                          </Link>
                          <div className="mt-1.5 min-w-0">
                            <span
                              className="inline-block font-mono text-[11px] font-semibold text-[#1F2333] bg-[#F1F5F9] border border-[#E2E8F0] px-1.5 py-0.5 rounded select-all"
                              title={`Kode Arsip Lengkap: ${doc.kode_arsip}`}
                            >
                              SIG: {doc.kode_sig}
                            </span>
                            {(doc.nomor_ppl || doc.nomor_dokumen) && (
                              <p className="font-mono text-[10px] text-[#94A3B8] truncate mt-0.5">
                                {doc.nomor_ppl && `PPL: ${doc.nomor_ppl}`}
                                {doc.nomor_ppl && doc.nomor_dokumen && ` • `}
                                {doc.nomor_dokumen && `Doc: ${doc.nomor_dokumen}`}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Kategori & Lokasi Fisik */}
                        <div className="mt-3.5 space-y-1.5 text-xs text-[#4B5163] min-w-0">
                          <p className="flex items-center gap-1.5 truncate text-[#4B5163]">
                            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
                            <span className="truncate">{doc.kategori}</span>
                          </p>
                          <p className="flex items-center gap-1.5 truncate text-[#4B5163]">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
                            <span className="truncate">{doc.lokasi_saat_ini || 'Ruang Arsip'}</span>
                          </p>
                        </div>
                      </div>

                      {/* Footer kartu: ukuran berkas & tombol aksi */}
                      <div className="mt-4 flex items-center justify-between border-t border-[#F1F2F7] pt-3 text-xs">
                        <span className="text-[#8A90A2] font-medium">{formatSize(doc.file_size)}</span>
                        <ActionButtons doc={doc} />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Pagination */}
              {!isLoading && filteredDocs.length > 0 && viewMode !== 'folder' && (
                <div className="flex flex-col gap-3 border-t border-[#ECEEF5] px-5 py-3 text-xs text-[#6B7185] sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-3">
                    <span>
                      Menampilkan {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filteredDocs.length)} dari {filteredDocs.length} dokumen
                    </span>
                    <label className="inline-flex items-center gap-1.5">
                      <span>Baris:</span>
                      <select
                        value={pageSize}
                        onChange={(e) => {
                          setPageSize(Number(e.target.value))
                          setPage(1)
                        }}
                        className="h-7 rounded-md border border-[#E3E6F0] bg-white px-2 text-xs text-[#1F2333] cursor-pointer"
                      >
                        {pageSizeOptions.map((n: number) => (
                          <option key={n} value={n}>{n}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={currentPage === 1}
                      onClick={() => setPage(currentPage - 1)}
                      className="rounded-md border border-[#E3E6F0] p-1.5 hover:bg-[#F4F5FA] disabled:opacity-40"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setPage(n)}
                        className={`h-7 min-w-7 rounded-md px-2 text-xs font-medium ${n === currentPage ? 'bg-[#3BA4E8] text-white' : 'hover:bg-[#F4F5FA]'}`}
                      >
                        {n}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={currentPage === totalPages}
                      onClick={() => setPage(currentPage + 1)}
                      className="rounded-md border border-[#E3E6F0] p-1.5 hover:bg-[#F4F5FA] disabled:opacity-40"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
    </>
  )
}
