'use client'

import React from 'react'
import {
  ChevronDown,
  FolderArchive,
  FolderOpen,
  LayoutGrid,
  List,
  Search,
  X,
} from 'lucide-react'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function DokumenToolbar(props: Record<string, any>) {
  const {
    searchQuery, setSearchQuery, setPage, inputClass,
    viewMode, setViewMode, adaFilter, resetFilter,
    selectedStatus, setSelectedStatus, isRoleInaktif, isAtasanAktif, counts, bolehLihatInaktif,
    selectedKategori, setSelectedKategori, kategoriList,
    selectedTahun, setSelectedTahun, sortBy, setSortBy,
    showFilterLanjutan, setShowFilterLanjutan,
    selectedPemegang, setSelectedPemegang, uniquePemegang,
    selectedLokasi, setSelectedLokasi, uniqueLokasi,
    startDateFilter, setStartDateFilter, endDateFilter, setEndDateFilter,
  } = props

  return (
    <>
              {/* Toolbar */}
              <div className="space-y-4 border-b border-[#ECEEF5] p-5">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                  <div className="relative flex-1">
                    <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA0B2]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value)
                        setPage(1)
                      }}
                      placeholder="Cari kode arsip, no. payment (PPL), doc voucher, judul dokumen..."
                      className={`${inputClass} pl-10 pr-9`}
                    />
                    {searchQuery && (
                      <button type="button" onClick={() => setSearchQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9AA0B2] hover:text-[#1F2333]">
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5">
                    {viewMode === 'table' && adaFilter && (
                      <button type="button" onClick={resetFilter} className="whitespace-nowrap rounded-lg border border-[#E3E6F0] bg-white px-3 py-2 text-sm font-medium text-[#4B5163] hover:bg-[#F7F8FC] cursor-pointer">
                        Reset Filter
                      </button>
                    )}
                    {viewMode !== 'table' && (
                      <>
                        {/* Filter Dropdown Status */}
                        <select
                          value={selectedStatus}
                          onChange={(e) => {
                            setSelectedStatus(e.target.value)
                            setPage(1)
                          }}
                          className={`${inputClass} w-auto cursor-pointer`}
                        >
                          <option value="semua">Semua Status</option>
                          {!isRoleInaktif && (
                            <>
                              <option value="aktif_dan_draft">Aktif &amp; Draft</option>
                              {(isAtasanAktif || counts.menunggu_persetujuan > 0) && (
                                <option value="menunggu_persetujuan">Draft • Menunggu Hardcopy</option>
                              )}
                              <option value="aktif">Arsip Aktif</option>
                              <option value="akan_kadaluarsa">Akan Kadaluarsa (&lt; 90 Hari)</option>
                            </>
                          )}
                          {bolehLihatInaktif && <option value="inaktif">Inaktif</option>}
                          {!isRoleInaktif && counts.ditolak > 0 && <option value="ditolak">Ditolak</option>}
                        </select>

                        {/* Filter Dropdown Kategori */}
                        <select
                          value={selectedKategori}
                          onChange={(e) => {
                            setSelectedKategori(e.target.value)
                            setPage(1)
                          }}
                          className={`${inputClass} w-auto cursor-pointer`}
                        >
                          <option value="semua">Semua Kategori</option>
                          {kategoriList.map((k: any) => (
                            <option key={k.id} value={k.nama}>
                              {k.nama}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => setShowFilterLanjutan((v: boolean) => !v)}
                          className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${showFilterLanjutan || selectedPemegang !== 'semua' || selectedLokasi !== 'semua' || startDateFilter || endDateFilter
                            ? 'border-[#1E3A5F] bg-[#EEF7FD] text-[#1E3A5F]'
                            : 'border-[#E3E6F0] bg-white text-[#4B5163] hover:bg-[#F7F8FC]'
                            }`}
                        >
                          <span>Filter</span>
                          {(selectedPemegang !== 'semua' || selectedLokasi !== 'semua' || startDateFilter || endDateFilter) && (
                            <span className="h-2 w-2 rounded-full bg-[#1E3A5F]" />
                          )}
                        </button>
                        {selectedTahun && (
                          <button
                            type="button"
                            onClick={() => { setSelectedTahun(''); setPage(1) }}
                            title="Hapus filter tahun"
                            className="flex items-center gap-1.5 rounded-lg border border-[#1E3A5F] bg-[#EEF7FD] px-3 py-2 text-sm font-medium text-[#1E3A5F]"
                          >
                            <span>Tahun {selectedTahun}</span>
                            <span aria-hidden>×</span>
                          </button>
                        )}
                        <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className={`${inputClass} w-auto cursor-pointer`}>
                          <option value="terbaru">Terbaru</option>
                          <option value="terlama">Terlama</option>
                          <option value="kadaluarsa">Kedaluwarsa Terdekat</option>
                          <option value="judul_az">Judul A–Z</option>
                        </select>
                      </>
                    )}
                    <div className="flex shrink-0 rounded-lg bg-[#F4F5FA] p-1">
                      {(['table', 'folder', 'grid'] as const).map((mode) => {
                        const Icon = mode === 'table' ? List : mode === 'folder' ? FolderArchive : LayoutGrid
                        const title = mode === 'table' ? 'Tampilan Tabel' : mode === 'folder' ? 'Tampilan Folder Kaca' : 'Tampilan Kartu'
                        return (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setViewMode(mode)}
                            title={title}
                            className={`rounded-md p-1.5 transition-colors ${viewMode === mode ? 'bg-white text-[#1E86C8] shadow-sm font-semibold' : 'text-[#6B7185] hover:text-[#1F2333]'}`}
                          >
                            <Icon className="h-4 w-4" />
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </div>

                {/* Filter Lanjutan (Pemegang, Lokasi, dan Rentang Tanggal) - Blueprint 3.7 */}
                {showFilterLanjutan && viewMode !== 'table' && (
                  <div className="grid gap-3 rounded-lg border border-[#E3E6F0] bg-[#F8FAFC] p-4 text-xs sm:grid-cols-2 lg:grid-cols-4 animate-in fade-in duration-150">
                    <div>
                      <label className="block text-[11px] font-medium uppercase tracking-wider text-[#64748B] mb-1">
                        Pemegang Dokumen
                      </label>
                      <select
                        value={selectedPemegang}
                        onChange={(e) => {
                          setSelectedPemegang(e.target.value)
                          setPage(1)
                        }}
                        className="w-full h-9 rounded-md border border-[#CBD7E3] bg-white px-2.5 text-xs text-[#111827]"
                      >
                        <option value="semua">Semua Pemegang</option>
                        {uniquePemegang.map((p: any) => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium uppercase tracking-wider text-[#64748B] mb-1">
                        Lokasi Fisik
                      </label>
                      <select
                        value={selectedLokasi}
                        onChange={(e) => {
                          setSelectedLokasi(e.target.value)
                          setPage(1)
                        }}
                        className="w-full h-9 rounded-md border border-[#CBD7E3] bg-white px-2.5 text-xs text-[#111827]"
                      >
                        <option value="semua">Semua Lokasi</option>
                        {uniqueLokasi.map((l: any) => (
                          <option key={l} value={l}>{l}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium uppercase tracking-wider text-[#64748B] mb-1">
                        Tanggal Dokumen Dari
                      </label>
                      <input
                        type="date"
                        value={startDateFilter}
                        onChange={(e) => {
                          setStartDateFilter(e.target.value)
                          setPage(1)
                        }}
                        className="w-full h-9 rounded-md border border-[#CBD7E3] bg-white px-2.5 text-xs text-[#111827]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium uppercase tracking-wider text-[#64748B] mb-1">
                        Sampai Tanggal
                      </label>
                      <input
                        type="date"
                        value={endDateFilter}
                        onChange={(e) => {
                          setEndDateFilter(e.target.value)
                          setPage(1)
                        }}
                        className="w-full h-9 rounded-md border border-[#CBD7E3] bg-white px-2.5 text-xs text-[#111827]"
                      />
                    </div>
                  </div>
                )}
              </div>

    </>
  )
}
