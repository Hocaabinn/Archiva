import type { DocRow } from '@/lib/dokumen-register'

export async function exportDokumenToExcel(
  filteredDocs: DocRow[],
  formatTanggal: (iso: string | null) => string,
  formatWaktuUpload: (iso: string | null) => { tanggal: string; jam: string; lengkap: string },
  formatSize: (bytes: number | null) => string,
  sisaHari: (iso: string | null) => number | null,
  statusPill: Record<string, { label: string; className: string }>,
  showToast: (type: 'success' | 'error', text: string) => void
) {
  try {
    const { default: writeXlsxFile } = await import('write-excel-file/browser')
    const kolom: { judul: string; lebar: number; tengah?: boolean }[] = [
      { judul: 'No.', lebar: 6, tengah: true },
      { judul: 'Nomor Payment', lebar: 18, tengah: true },
      { judul: 'Doc Voucher', lebar: 18, tengah: true },
      { judul: 'Kode Perusahaan SIG', lebar: 18, tengah: true },
      { judul: 'Judul Dokumen', lebar: 40 },
      { judul: 'Kategori', lebar: 16, tengah: true },
      { judul: 'Lembar', lebar: 10, tengah: true },
      { judul: 'Pemegang Saat Ini', lebar: 22 },
      { judul: 'Lokasi Penyimpanan', lebar: 32 },
      { judul: 'Tanggal Dokumen', lebar: 16, tengah: true },
      { judul: 'Retensi (Sisa)', lebar: 16, tengah: true },
      { judul: 'Ukuran', lebar: 12, tengah: true },
      { judul: 'Waktu Upload', lebar: 20, tengah: true },
      { judul: 'Status', lebar: 22, tengah: true },
    ]
    const garis = { borderStyle: 'thin' as const, borderColor: '#9CA3AF', wrap: true }
    const kepala = kolom.map((k) => ({
      ...garis,
      type: String,
      value: k.judul,
      fontWeight: 'bold' as const,
      backgroundColor: '#DBEAFE',
      align: 'center' as const,
      alignVertical: 'center' as const,
    }))
    const baris = filteredDocs.map((d, i) => {
      const sisa = sisaHari(d.tanggal_kadaluarsa)
      const retensiText = sisa === null ? '-' : sisa === 0 ? 'Kedaluwarsa' : `${sisa} hari`
      const values: (string | number)[] = [
        i + 1,
        d.nomor_ppl || '-',
        d.nomor_dokumen || '-',
        d.kode_sig || '-',
        d.judul || '-',
        d.kategori || '-',
        d.jumlah_halaman || 1,
        d.pemegang_nama || '-',
        d.lokasi_saat_ini || '-',
        formatTanggal(d.tanggal_dokumen),
        retensiText,
        formatSize(d.file_size),
        formatWaktuUpload(d.created_at).lengkap,
        statusPill[d.status]?.label || d.status,
      ]
      return values.map((value, c) => {
        const gaya = {
          ...garis,
          align: kolom[c].tengah ? ('center' as const) : ('left' as const),
          alignVertical: 'top' as const,
        }
        return typeof value === 'number'
          ? { ...gaya, type: Number, value }
          : { ...gaya, type: String, value }
      })
    })
    const today = new Date().toISOString().slice(0, 10)
    await writeXlsxFile([kepala, ...baris], {
      columns: kolom.map((k) => ({ width: k.lebar })),
      sheet: 'Daftar Dokumen',
      stickyRowsCount: 1,
      orientation: 'landscape',
    }).toFile(`daftar-dokumen-${today}.xlsx`)
    showToast('success', `Berhasil mengunduh ${filteredDocs.length} data dokumen ke Excel.`)
  } catch (err) {
    console.error('Gagal ekspor Excel:', err)
    showToast('error', 'Gagal mengekspor daftar dokumen ke Excel.')
  }
}
