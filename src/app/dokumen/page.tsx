'use client'

import { useState, useMemo, useEffect, useCallback, Suspense } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { AppLayout } from '@/components/layout/app-layout'
import { StampBadge } from '@/components/ui/stamp-badge'
import { FilterKolom } from '@/components/documents/filter-kolom'
import { DocumentQR } from '@/components/documents/qr-code'
import { RekomendasiRakPanel } from '@/components/documents/rekomendasi-rak-panel'
import GlassFolder, { FolderFile, ArtPreset, MiniGlassFolder } from '@/components/ui/glass-folder-cards'
import { UserRole, DokumenStatus } from '@/types'
import {
  Search,
  X,
  Trash2,
  Eye,
  Check,
  Ban,
  QrCode,
  FileText,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  FolderArchive,
  Download,
  Printer,
  AlertTriangle,
  Loader2,
  UploadCloud,
  CheckCircle2,
  Info,
  MapPin,
  FolderOpen,
  FileStack,
  AlarmClock,
  Archive,
  ArrowRight,
  Clock,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { KodeArsip } from '@/components/documents/kode-arsip'
import { skorPencarian, SKOR } from '@/lib/pencarian-kode-arsip'
import { DOC_SELECT, mapDocRow, type DocRow, type LokasiNode } from '@/lib/dokumen-register'

// ============================================================
// TIPE & DATA
// ============================================================
interface Kategori {
  id: string
  nama: string
}

interface FormState {
  judul: string
  nomor_dokumen: string
  kategori_id: string
  tanggal_dokumen: string
  lokasi_saat_ini: string
  deskripsi: string
  status: DokumenStatus
  file: File | null
}

const PRIVILEGED: UserRole[] = ['superadmin', 'pic_aktif', 'atasan_aktif', 'pic_inaktif', 'atasan_inaktif']
const DEFAULT_PAGE_SIZE = 25
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const

// 3 Kategori resmi arsip (Keuangan, SDM, Kontrak)
const blueprintKategori: Kategori[] = [
  { id: 'keu', nama: 'Keuangan' },
  { id: 'sdm', nama: 'SDM' },
  { id: 'ktr', nama: 'Kontrak' },
]

const statusPill: Record<DokumenStatus, { label: string; className: string }> = {
  aktif: { label: 'Dokumen Aktif', className: 'border border-[#A7F3D0] bg-[#E7F6EC] text-[#137333] font-bold shadow-2xs' },
  menunggu_persetujuan: { label: 'Draft • Menunggu Hardcopy', className: 'border border-[#FDE68A] bg-[#FFF4DE] text-[#B45309] font-semibold' },
  inaktif: { label: 'Dokumen Inaktif', className: 'border border-[#FDE68A] bg-[#FEF3C7] text-[#B45309] font-bold shadow-2xs' },
  ditolak: { label: 'Ditolak', className: 'border border-[#F5C2C2] bg-[#FDECEC] text-[#D64545] font-semibold' },
  dibatalkan: { label: 'Dibatalkan', className: 'border border-[#F5C2C2] bg-[#FDECEC] text-[#800000] font-semibold' },
}

const roleHeaderConfig: Record<
  UserRole,
  {
    badge: string
    badgeClass: string
    subtitle: string
  }
> = {
  superadmin: {
    badge: 'SUPERADMIN',
    badgeClass: 'bg-[#F3F4F6] text-[#374151] border-[#D1D5DB]',
    subtitle: 'Pusat kendali, pengelolaan master data, pengguna, dan administrasi seluruh arsip instansi',
  },
  pic_aktif: {
    badge: 'PIC ARSIP AKTIF',
    badgeClass: 'bg-[#E6F4EA] text-[#137333] border-[#CEEAD6]',
    subtitle: 'Mengunggah dokumen unit, memperbarui metadata, menyimpan fisik ke box, dan mengelola QR dokumen',
  },
  atasan_aktif: {
    badge: 'ATASAN ARSIP AKTIF',
    badgeClass: 'bg-[#FEF7E0] text-[#B06000] border-[#FEEFC3]',
    subtitle: 'Persetujuan akhir dokumen unit, pembatalan dokumen aktif, dan pengawasan retensi',
  },
  pic_inaktif: {
    badge: 'PIC ARSIP INAKTIF',
    badgeClass: 'bg-[#EAF5FD] text-[#1E86C8] border-[#BCE1F9]',
    subtitle: 'Pengelolaan arsip inaktif, pelayanan peminjaman, dan kapasitas gudang inaktif',
  },
  atasan_inaktif: {
    badge: 'ATASAN ARSIP INAKTIF',
    badgeClass: 'bg-[#F3E8FD] text-[#7E3FBF] border-[#E2CCF9]',
    subtitle: 'Memantau penerimaan berkas arsip Inaktif, mencatat penempatan berkas berdasarkan lokasi penyimpanan, dan mengawasi kapasitas gudang arsip Inaktif.',
  },
  staff: {
    badge: 'STAFF',
    badgeClass: 'bg-[#F1F3F4] text-[#5F6368] border-[#DADCE0]',
    subtitle: 'Katalog penelusuran dan pengunduhan arsip resmi perusahaan',
  },
}

// ============================================================
// HELPER
// ============================================================
function todayISO() {
  return new Date().toISOString().slice(0, 10)
}

function AnimatedNumber({ value, durationMs = 950 }: { value: number; durationMs?: number }) {
  const [display, setDisplay] = useState(0)

  useEffect(() => {
    let frameId = 0
    const start = performance.now()
    const target = Math.max(0, value)

    if (target === 0) {
      setDisplay(0)
      return
    }

    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs)
      const eased = 1 - Math.pow(1 - progress, 3)
      setDisplay(Math.round(target * eased))
      if (progress < 1) {
        frameId = requestAnimationFrame(step)
      }
    }

    frameId = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frameId)
  }, [value, durationMs])

  return <>{display}</>
}

function formatTanggal(iso: string | null) {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  return `${dd}/${mm}/${yyyy}`
}

function formatWaktuUpload(iso: string | null): { tanggal: string; jam: string; lengkap: string } {
  if (!iso) return { tanggal: '-', jam: '', lengkap: '-' }
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return { tanggal: '-', jam: '', lengkap: '-' }
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  const tanggal = `${dd}/${mm}/${yyyy}`
  const jam = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false }).replace('.', ':')
  return { tanggal, jam: `${jam} WIB`, lengkap: `${tanggal} ${jam} WIB` }
}

function formatSize(bytes: number | null) {
  if (!bytes) return '-'
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function sisaHari(iso: string | null) {
  if (!iso) return null
  const diff = new Date(iso).getTime() - Date.now()
  return Math.max(0, Math.ceil(diff / 86_400_000))
}

const emptyForm = (kategoriId = ''): FormState => ({
  judul: '',
  nomor_dokumen: '',
  kategori_id: kategoriId,
  tanggal_dokumen: todayISO(),
  lokasi_saat_ini: 'Ruang PIC Arsip Aktif',
  deskripsi: '',
  status: 'menunggu_persetujuan',
  file: null,
})

// ============================================================
// KOMPONEN UI KECIL
// ============================================================
function Modal({
  title,
  subtitle,
  onClose,
  children,
  maxWidth = 'max-w-lg',
}: {
  title: string
  subtitle?: string
  onClose: () => void
  children: React.ReactNode
  maxWidth?: string
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F2333]/40 p-4 backdrop-blur-[2px]" onClick={onClose}>
      <div
        className={`w-full ${maxWidth} max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#ECEEF5] px-6 py-4">
          <div>
            <h3 className="text-lg font-semibold text-[#1F2333]">{title}</h3>
            {subtitle && <p className="mt-0.5 text-sm text-[#6B7185]">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-[#8A90A2] hover:bg-[#F4F5FA] hover:text-[#1F2333]">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

const inputClass =
  'w-full rounded-lg border border-[#E3E6F0] bg-white px-3.5 py-2.5 text-sm text-[#1F2333] placeholder:text-[#A5ABBC] focus:border-[#3BA4E8] focus:outline-none focus:ring-2 focus:ring-[#3BA4E8]/15 disabled:bg-[#F7F8FC] disabled:text-[#8A90A2]'

function Field({ label, required, children, hint }: { label: string; required?: boolean; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-[#1F2333]">
        {label} {required && <span className="text-[#D64545]">*</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-[#8A90A2]">{hint}</span>}
    </label>
  )
}

// ============================================================
// HALAMAN
// ============================================================
function DaftarDokumenContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  // demo_role dinonaktifkan: peran selalu dari server (profiles), bukan dari URL.
  const roleParam: UserRole | null = null
  const statusParam = searchParams.get('status')
  const kategoriParam = searchParams.get('kategori')
  const queryParam = searchParams.get('q')
  // Filter tahun persis dari grafik tren dashboard (?tahun=2026): tahun
  // berkas masuk (created_at), bukan pencarian teks bebas.
  const tahunParam = searchParams.get('tahun')
  const [supabase] = useState(() => createClient())

  // Data
  const [semuaDokumen, setDocuments] = useState<DocRow[]>([])
  const [kategoriList, setKategoriList] = useState<Kategori[]>(blueprintKategori)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const [profileRole, setProfileRole] = useState<UserRole>('staff')
  const [userUnitId, setUserUnitId] = useState<string | null>(null)
  const [userUnitName, setUserUnitName] = useState<string>('')
  const role: UserRole = roleParam || profileRole
  // Arsip inaktif dikelola di sisi Inaktif; superadmin tetap melihat semua (akses darurat).
  // Role Inaktif (PIC / Atasan Inaktif) hanya melihat arsip Inaktif; role Aktif/Staff tidak melihat Inaktif.
  const isRoleInaktif = role === 'pic_inaktif' || role === 'atasan_inaktif'
  const bolehLihatInaktif = isRoleInaktif || role === 'superadmin'
  const documents = useMemo(() => {
    if (isRoleInaktif) return semuaDokumen.filter((d) => d.status === 'inaktif')
    if (bolehLihatInaktif) return semuaDokumen
    return semuaDokumen.filter((d) => d.status !== 'inaktif')
  }, [semuaDokumen, isRoleInaktif, bolehLihatInaktif])
  const isAtasanAktif = role === 'atasan_aktif'
  const defaultStatus = role === 'pic_aktif' ? 'aktif_dan_draft' : 'semua'

  // Baca cache dari localStorage setelah mount agar konsisten dengan SSR
  useEffect(() => {
    const saved = localStorage.getItem('archiva_user_role') as UserRole | null
    if (saved) {
      setProfileRole(saved)
      if (!statusParam && saved === 'pic_aktif') {
        setSelectedStatus('aktif_dan_draft')
      }
    }
  }, [statusParam])

  // Filter & tampilan
  const [searchQuery, setSearchQuery] = useState(queryParam || '')
  const [selectedStatus, setSelectedStatus] = useState(statusParam || 'semua')
  const [selectedKategori, setSelectedKategori] = useState(kategoriParam || 'semua')
  const [selectedPemegang, setSelectedPemegang] = useState('semua')
  const [selectedLokasi, setSelectedLokasi] = useState('semua')
  const [startDateFilter, setStartDateFilter] = useState('')
  const [selectedTahun, setSelectedTahun] = useState(tahunParam || '')
  const [endDateFilter, setEndDateFilter] = useState('')
  const [showFilterLanjutan, setShowFilterLanjutan] = useState(false)
  const [sortBy, setSortBy] = useState('terbaru')
  const [viewMode, setViewMode] = useState<'table' | 'folder' | 'grid'>('table')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE)
  const [filterPayment, setFilterPayment] = useState('')
  const [filterJudul, setFilterJudul] = useState('')

  // Sinkronkan filter status bila URL parameter berubah
  useEffect(() => {
    if (statusParam) setSelectedStatus(statusParam)
  }, [statusParam])

  // Sinkronkan filter tahun bila parameter URL berubah (navigasi dari
  // grafik tren dashboard) tanpa effect.
  const [tahunParamTerakhir, setTahunParamTerakhir] = useState(tahunParam)
  if (tahunParam !== tahunParamTerakhir) {
    setTahunParamTerakhir(tahunParam)
    if (tahunParam) setSelectedTahun(tahunParam)
  }

  // Modal & form
  const [formMode, setFormMode] = useState<'edit' | null>(null)
  const [editing, setEditing] = useState<DocRow | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm())
  const [formError, setFormError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [deleting, setDeleting] = useState<DocRow | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [qrDoc, setQrDoc] = useState<DocRow | null>(null)
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // Superadmin Permanent Delete & Approval Note State
  const [approvalHapusMap, setApprovalHapusMap] = useState<Record<string, { id: string; keterangan: string; created_at: string }>>({})
  const [superadminDeletingDoc, setSuperadminDeletingDoc] = useState<DocRow | null>(null)
  const [superadminDeleteReason, setSuperadminDeleteReason] = useState('')
  const [isSuperadminDeleting, setIsSuperadminDeleting] = useState(false)

  // Seleksi Centang All & Hapus Massal (Khusus Superadmin)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false)
  const [bulkDeleteReason, setBulkDeleteReason] = useState('')
  const [isBulkDeleting, setIsBulkDeleting] = useState(false)

  // Atasan Aktif Action & Modal States
  const [previewDoc, setPreviewDoc] = useState<DocRow | null>(null)
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [approveDoc, setApproveDoc] = useState<DocRow | null>(null)
  const [rejectDoc, setRejectDoc] = useState<DocRow | null>(null)
  const [batalDoc, setBatalDoc] = useState<DocRow | null>(null)
  const [alasanInput, setAlasanInput] = useState('')
  const [isActionSubmitting, setIsActionSubmitting] = useState(false)

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text })
    setTimeout(() => setToast(null), 3500)
  }, [])

  // ---------------- READ ----------------
  const loadDocuments = useCallback(async (unitIdParam?: string | null, effectiveRoleParam?: UserRole, currentUserId?: string | null) => {
    setErrorMessage(null)
    const activeRole = effectiveRoleParam || role
    const activeUnitId = unitIdParam !== undefined ? unitIdParam : userUnitId
    const activeUserId = currentUserId !== undefined ? currentUserId : userId

    const buatQuery = () => {
      let query = supabase.from('dokumen').select(DOC_SELECT).order('created_at', { ascending: false })
      // Blueprint 3.3 & 5.2: Atasan Arsip Aktif dan PIC Arsip Aktif hanya mengelola/melihat dokumen unit organisasinya
      if ((activeRole === 'atasan_aktif' || activeRole === 'pic_aktif') && activeUnitId) {
        if (activeUserId) {
          query = query.or(`unit_id.eq.${activeUnitId},pemilik_id.eq.${activeUserId}`)
        } else {
          query = query.eq('unit_id', activeUnitId)
        }
      } else if (activeRole === 'pic_inaktif' || activeRole === 'atasan_inaktif') {
        // Role Inaktif hanya melihat & mengelola dokumen berstatus inaktif
        query = query.eq('status', 'inaktif')
      }
      return query
    }

    // Berhalaman sampai habis agar daftar tidak terpotong batas PostgREST.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any[] = []
    const lokasiPromise = fetch('/api/lokasi').then((r) => (r.ok ? r.json() : null)).catch(() => null)
    for (let dari = 0; ; dari += 1000) {
      const { data: halaman, error } = await buatQuery().range(dari, dari + 999)
      if (error) throw error
      data.push(...(halaman || []))
      if (!halaman || halaman.length < 1000) break
    }
    const lokasiRes = await lokasiPromise
    const lokasiMap = new Map<string, LokasiNode>()
    const rawLok: LokasiNode[] = lokasiRes?.allRaw || lokasiRes?.raw || []
    rawLok.forEach((l) => {
      if (l?.id) lokasiMap.set(l.id, l)
    })
    const rows = data.map((row) => mapDocRow(row, lokasiMap))
    setDocuments(rows)

    // Load persetujuan_hapus logs untuk audit & hak hapus Superadmin
    try {
      const { data: logs } = await supabase
        .from('log_aktivitas')
        .select('id, dokumen_id, keterangan, created_at')
        .eq('aksi', 'persetujuan_hapus')
        .not('dokumen_id', 'is', null)

      if (logs && logs.length > 0) {
        const map: Record<string, { id: string; keterangan: string; created_at: string }> = {}
        logs.forEach((l) => {
          if (l.dokumen_id) {
            map[l.dokumen_id] = { id: l.id, keterangan: l.keterangan, created_at: l.created_at }
          }
        })
        setApprovalHapusMap(map)
      } else {
        setApprovalHapusMap({})
      }
    } catch (logErr) {
      console.warn('Gagal memuat log persetujuan_hapus:', logErr)
    }
  }, [supabase, role, userUnitId, userId])

  useEffect(() => {
    async function init() {
      try {
        const { data: { user }, error: authErr } = await supabase.auth.getUser()
        if (authErr || !user) {
          setErrorMessage('Anda belum masuk atau sesi telah berakhir. Silakan masuk terlebih dahulu untuk mengakses daftar dokumen.')
          setDocuments([])
          return
        }
        setUserId(user.id)

        const [{ data: profile }, { data: kats }] = await Promise.all([
          supabase.from('profiles').select('role, unit_id, unit_organisasi(id, nama)').eq('id', user.id).single(),
          supabase.from('kategori_dokumen').select('id, nama').eq('is_active', true).order('nama'),
        ])
        let loadedUnitId: string | null = null
        if (profile?.role) {
          const r = profile.role as UserRole
          setProfileRole(r)
          if (!statusParam && r === 'pic_aktif') {
            setSelectedStatus('aktif_dan_draft')
          }
          if (typeof window !== 'undefined') {
            localStorage.setItem('archiva_user_role', r)
          }
        }
        if (profile?.unit_id) {
          loadedUnitId = profile.unit_id
          setUserUnitId(profile.unit_id)
          const unitName = (profile.unit_organisasi as any)?.nama || 'Departemen'
          setUserUnitName(unitName)
        }
        if (kats && kats.length > 0) setKategoriList(kats)

        const effectiveRole = roleParam || (profile?.role as UserRole) || 'staff'
        await loadDocuments(loadedUnitId, effectiveRole, user.id)
      } catch (err) {
        console.error('Gagal memuat dokumen dari Supabase:', err)
        setErrorMessage(err instanceof Error ? err.message : 'Gagal terhubung ke Supabase live.')
        setDocuments([])
      } finally {
        setIsLoading(false)
      }
    }
    init()
  }, [supabase, roleParam, loadDocuments])

  // ---------------- PERMISSION SESUAI ROLE ----------------
  const isPrivileged = PRIVILEGED.includes(role)
  const isOwnerPending = (doc: DocRow) => doc.pemilik_id === userId && doc.status === 'menunggu_persetujuan'

  // PIC Arsip Aktif: boleh ubah metadata dokumen miliknya yang berstatus menunggu_persetujuan atau ditolak
  // Superadmin: mode audit/view (ikon pensil ditiadakan untuk admin)
  const canEdit = (doc: DocRow) => {
    return role === 'pic_aktif' && (doc.status === 'menunggu_persetujuan' || doc.status === 'ditolak')
  }

  // Tombol hapus ditiadakan di halaman daftar dokumen (hanya di halaman detail dokumen sesuai aturan kedinasan)
  const canDelete = (_doc: DocRow) => {
    return false
  }

  // PIC Arsip Aktif — boleh entri / upload (dokumen unitnya)
  const canUpload = role === 'pic_aktif'

  // Seluruh peran berhak mengunduh/ekspor
  const canExport = true
  // Hapus massal hanya untuk Superadmin
  const canBulkDelete = role === 'superadmin'

  const roleHeader = roleHeaderConfig[role] || roleHeaderConfig.staff

  // ---------------- DAFTAR PILIHAN FILTER UNIK ----------------
  const uniquePemegang = useMemo(() => {
    const set = new Set<string>()
    documents.forEach((d) => {
      if (d.pemegang_nama) set.add(d.pemegang_nama)
    })
    return Array.from(set).sort()
  }, [documents])

  const uniqueLokasi = useMemo(() => {
    const set = new Set<string>()
    documents.forEach((d) => {
      if (d.lokasi_saat_ini && d.lokasi_saat_ini !== '-') set.add(d.lokasi_saat_ini)
    })
    return Array.from(set).sort()
  }, [documents])

  // ---------------- FILTER & PENCARIAN ----------------
  // Blueprint 3.7:
  // "Pencarian utama berdasarkan kode arsip (termasuk nomor payment / PPL dan doc voucher di dalamnya),
  // serta pencarian tambahan berdasarkan judul.
  // Filter: status, kategori, tanggal, pemegang, dan lokasi."
  //
  // Pencarian cerdas: kata kunci dicocokkan ke tiap bagian kode arsip
  // (TAHUN_KODEPERUSAHAAN_NOPAYMENT_DOCVOUCHER) & judul, pemisah diabaikan,
  // dan hasil diurutkan berdasarkan kekuatan kecocokan. Data `documents` sudah
  // dibatasi RLS sesuai peran, jadi pencarian tidak memperluas hak akses.
  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim()
    const skorMap = new Map<string, number>()
    return documents
      .filter((doc) => {
        // 1. Pencarian utama (bagian kode arsip) & tambahan (judul)
        let matchSearch = true
        if (q) {
          const skor = skorPencarian(q, doc)
          skorMap.set(doc.id, skor)
          matchSearch = skor > SKOR.TIDAK_COCOK
        }

        // 2. Filter Kategori
        const matchKategori = selectedKategori === 'semua' || doc.kategori === selectedKategori

        // 3. Filter Status
        const sisa = sisaHari(doc.tanggal_kadaluarsa)
        const matchStatus =
          selectedStatus === 'semua' ||
          (selectedStatus === 'aktif_dan_draft'
            ? doc.status === 'aktif' || doc.status === 'menunggu_persetujuan'
            : selectedStatus === 'menunggu_berkas_fisik'
              ? doc.status === 'menunggu_persetujuan' || (doc.status === 'aktif' && !doc.isHardcopy)
              : selectedStatus === 'belum_masuk_boks'
                ? !doc.boks_id &&
                  doc.lokasi_saat_ini !== 'Arsip Digital (Tanpa Fisik)' &&
                  doc.status !== 'ditolak' &&
                  doc.status !== 'dibatalkan' &&
                  (isRoleInaktif ? doc.status === 'inaktif' : doc.status !== 'inaktif')
                : selectedStatus === 'akan_kadaluarsa'
                  ? doc.status === 'aktif' && sisa !== null && sisa < 90
                  : doc.status === selectedStatus)

        // 4. Filter Pemegang
        const matchPemegang = selectedPemegang === 'semua' || doc.pemegang_nama === selectedPemegang

        // 5. Filter Lokasi
        const matchLokasi = selectedLokasi === 'semua' || doc.lokasi_saat_ini === selectedLokasi

        // 6. Filter Rentang Tanggal Dokumen
        let matchTanggal = true
        if (startDateFilter && doc.tanggal_dokumen) {
          matchTanggal = matchTanggal && doc.tanggal_dokumen >= startDateFilter
        }
        if (endDateFilter && doc.tanggal_dokumen) {
          matchTanggal = matchTanggal && doc.tanggal_dokumen <= endDateFilter
        }

        // 6b. Filter tahun persis (?tahun= dari grafik tren dashboard):
        // tahun berkas masuk (created_at), sama dengan dasar tren.
        const matchTahun =
          !selectedTahun ||
          (doc.created_at ? String(new Date(doc.created_at).getFullYear()) === selectedTahun : false)

        // 7. Filter teks per kolom (ikon di judul kolom tabel)
        const memuat = (nilai: string, cari: string) => (nilai || '').toLowerCase().includes(cari.trim().toLowerCase())
        const matchKolom =
          memuat(`${doc.nomor_ppl || ''} ${doc.nomor_dokumen || ''}`, filterPayment) &&
          memuat(doc.judul, filterJudul)

        return matchSearch && matchKategori && matchStatus && matchPemegang && matchLokasi && matchTanggal && matchTahun && matchKolom
      })
      .sort((a, b) => {
        // Saat mencari: urutkan berdasarkan kecocokan dulu, pilihan urutan jadi penentu seri
        if (q) {
          const selisih = (skorMap.get(b.id) ?? 0) - (skorMap.get(a.id) ?? 0)
          if (selisih !== 0) return selisih
        }
        if (sortBy === 'terlama') return (a.created_at || a.kode_arsip).localeCompare(b.created_at || b.kode_arsip)
        if (sortBy === 'lembar_sedikit') return (a.jumlah_halaman || 1) - (b.jumlah_halaman || 1)
        if (sortBy === 'lembar_banyak') return (b.jumlah_halaman || 1) - (a.jumlah_halaman || 1)
        if (sortBy === 'judul_az') return a.judul.localeCompare(b.judul)
        if (sortBy === 'kadaluarsa') return (sisaHari(a.tanggal_kadaluarsa) ?? 99999) - (sisaHari(b.tanggal_kadaluarsa) ?? 99999)
        return (b.created_at || b.kode_arsip).localeCompare(a.created_at || a.kode_arsip)
      })
  }, [documents, searchQuery, selectedStatus, selectedKategori, selectedPemegang, selectedLokasi, startDateFilter, endDateFilter, selectedTahun, sortBy, filterPayment, filterJudul])

  const totalPages = Math.max(1, Math.ceil(filteredDocs.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const pagedDocs = filteredDocs.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  const allOnPageSelected = pagedDocs.length > 0 && pagedDocs.every((d) => selectedIds.has(d.id))
  const someOnPageSelected = pagedDocs.some((d) => selectedIds.has(d.id))

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleSelectPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (allOnPageSelected) {
        pagedDocs.forEach((d) => next.delete(d.id))
      } else {
        pagedDocs.forEach((d) => next.add(d.id))
      }
      return next
    })
  }

  const selectAllFiltered = () => {
    setSelectedIds(new Set(filteredDocs.map((d) => d.id)))
  }

  const clearSelection = () => setSelectedIds(new Set())

  const handleBulkDeleteConfirm = async () => {
    if (selectedIds.size === 0) return
    if (!bulkDeleteReason.trim()) {
      showToast('error', 'Alasan penghapusan massal wajib diisi.')
      return
    }
    setIsBulkDeleting(true)
    try {
      const res = await fetch('/api/dokumen/hapus-massal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ids: Array.from(selectedIds),
          alasan: bulkDeleteReason.trim(),
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal menghapus dokumen terpilih.')
      showToast('success', json.message || `${selectedIds.size} dokumen berhasil dihapus permanen.`)
      setShowBulkDeleteModal(false)
      setBulkDeleteReason('')
      clearSelection()
      await loadDocuments()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal menghapus dokumen terpilih.')
    } finally {
      setIsBulkDeleting(false)
    }
  }

  const folderGroups = useMemo(() => {
    if (selectedKategori === 'semua') {
      const standardCats: { id: string; nama: string; art: ArtPreset; tone: 'light' | 'dark' }[] = [
        { id: 'keuangan', nama: 'Keuangan', art: 'aurora', tone: 'light' },
        { id: 'sdm', nama: 'SDM', art: 'aurora', tone: 'light' },
        { id: 'kontrak', nama: 'Kontrak', art: 'aurora', tone: 'light' },
      ]

      const dynamicCats = new Set<string>()
      filteredDocs.forEach((d) => {
        if (d.kategori && !standardCats.some((c) => c.nama.toLowerCase() === d.kategori.toLowerCase())) {
          dynamicCats.add(d.kategori)
        }
      })

      const allCatConfigs = [
        ...standardCats,
        ...Array.from(dynamicCats).map((name) => ({
          id: name.toLowerCase().replace(/\s+/g, '-'),
          nama: name,
          art: 'aurora' as ArtPreset,
          tone: 'light' as const,
        })),
      ]

      return allCatConfigs.map((cat) => {
        const docs = filteredDocs.filter((d) => (d.kategori || '').toLowerCase() === cat.nama.toLowerCase())
        const files: FolderFile[] = docs.slice(0, 8).map((d, i) => ({
          name: d.judul,
          meta: `${d.kode_arsip || d.nomor_dokumen || 'ARSIP'} · ${d.status.toUpperCase()}`,
          href: `/dokumen/${d.id}`,
          art: (['aurora', 'ember', 'dusk', 'glacier', 'verdant'] as ArtPreset[])[i % 5],
        }))

        return {
          id: cat.id,
          label: `Arsip ${cat.nama}`,
          kategoriId: cat.id,
          kategoriNama: cat.nama,
          tone: cat.tone,
          art: cat.art,
          docs,
          files,
        }
      })
    } else {
      const statuses: { id: DokumenStatus; label: string; art: ArtPreset; tone: 'light' | 'dark' }[] = [
        { id: 'aktif', label: 'Arsip Aktif', art: 'glacier', tone: 'light' },
        { id: 'menunggu_persetujuan', label: 'Menunggu Persetujuan', art: 'ember', tone: 'light' },
        ...(bolehLihatInaktif ? [{ id: 'inaktif' as DokumenStatus, label: 'Arsip Inaktif', art: 'dusk' as ArtPreset, tone: 'dark' as const }] : []),
        ...(filteredDocs.some((d) => d.status === 'ditolak')
          ? [{ id: 'ditolak' as DokumenStatus, label: 'Ditolak / Perbaikan', art: 'verdant' as ArtPreset, tone: 'light' as const }]
          : []),
      ]

      return statuses.map((st) => {
        const docs = filteredDocs.filter((d) => d.status === st.id)
        const files: FolderFile[] = docs.slice(0, 8).map((d, i) => ({
          name: d.judul,
          meta: `${d.kode_arsip || d.nomor_dokumen || 'ARSIP'} · ${formatTanggal(d.tanggal_dokumen)}`,
          href: `/dokumen/${d.id}`,
          art: (['aurora', 'ember', 'dusk', 'glacier', 'verdant'] as ArtPreset[])[i % 5],
        }))

        return {
          id: st.id,
          label: st.label,
          kategoriId: selectedKategori,
          kategoriNama: selectedKategori,
          tone: st.tone,
          art: st.art,
          docs,
          files,
        }
      })
    }
  }, [filteredDocs, selectedKategori])

  const counts = {
    semua: documents.length,
    aktif: documents.filter((d) => d.status === 'aktif').length,
    menunggu_persetujuan: documents.filter((d) => d.status === 'menunggu_persetujuan').length,
    menunggu_berkas_fisik: documents.filter(
      (d) => d.status === 'menunggu_persetujuan' || (d.status === 'aktif' && !d.isHardcopy)
    ).length,
    akan_kadaluarsa: documents.filter((d) => {
      const s = sisaHari(d.tanggal_kadaluarsa)
      return d.status === 'aktif' && s !== null && s < 90
    }).length,
    inaktif: documents.filter((d) => d.status === 'inaktif').length,
    inaktif_belum_boks: documents.filter((d) => d.status === 'inaktif' && !d.boks_id).length,
    aktif_belum_boks: documents.filter(
      (d) =>
        !d.boks_id &&
        d.lokasi_saat_ini !== 'Arsip Digital (Tanpa Fisik)' &&
        d.status !== 'inaktif' &&
        d.status !== 'ditolak' &&
        d.status !== 'dibatalkan'
    ).length,
    ditolak: documents.filter((d) => d.status === 'ditolak').length,
    dibatalkan: documents.filter((d) => d.status === 'dibatalkan').length,
  }

  // ---------------- HANDLER AKSI KHUSUS ATASAN AKTIF ----------------
  const openPreview = async (doc: DocRow) => {
    setPreviewDoc(doc)
    setPreviewPdfUrl(null)
    setPreviewLoading(true)
    try {
      const res = await fetch(`/api/dokumen/${doc.id}/download?json=true&preview=true`)
      const json = await res.json()
      if (json?.signedUrl) {
        setPreviewPdfUrl(json.signedUrl)
      }
    } catch (e) {
      console.warn('Gagal memuat pratinjau PDF:', e)
    } finally {
      setPreviewLoading(false)
    }
  }

  const handleApproveConfirm = async () => {
    if (!approveDoc) return
    setIsActionSubmitting(true)
    try {
      const res = await fetch(`/api/dokumen/${approveDoc.id}/approve`, {
        method: 'POST',
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal menyetujui dokumen.')
      showToast('success', json.message || `Dokumen ${approveDoc.kode_arsip} berhasil disetujui & berstatus Aktif.`)
      setApproveDoc(null)
      if (previewDoc?.id === approveDoc.id) setPreviewDoc(null)
      await loadDocuments()
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Terjadi kesalahan sistem saat persetujuan.')
    } finally {
      setIsActionSubmitting(false)
    }
  }

  const handleRejectConfirm = async () => {
    if (!rejectDoc) return
    if (!alasanInput.trim()) {
      showToast('error', 'Alasan penolakan wajib diisi.')
      return
    }
    setIsActionSubmitting(true)
    try {
      const res = await fetch(`/api/dokumen/${rejectDoc.id}/tolak`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alasan: alasanInput.trim() }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal menolak dokumen.')
      showToast('success', json.message || `Dokumen ${rejectDoc.kode_arsip} telah ditolak dengan catatan.`)
      setRejectDoc(null)
      setAlasanInput('')
      if (previewDoc?.id === rejectDoc.id) setPreviewDoc(null)
      await loadDocuments()
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Terjadi kesalahan sistem saat penolakan.')
    } finally {
      setIsActionSubmitting(false)
    }
  }

  const handleBatalConfirm = async () => {
    if (!batalDoc) return
    if (!alasanInput.trim()) {
      showToast('error', 'Alasan pembatalan wajib diisi.')
      return
    }
    setIsActionSubmitting(true)
    try {
      const res = await fetch(`/api/dokumen/${batalDoc.id}/batal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alasan: alasanInput.trim() }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal membatalkan dokumen.')
      showToast('success', json.message || `Dokumen ${batalDoc.kode_arsip} resmi dibatalkan.`)
      setBatalDoc(null)
      setAlasanInput('')
      await loadDocuments()
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Terjadi kesalahan sistem saat pembatalan.')
    } finally {
      setIsActionSubmitting(false)
    }
  }

  // ---------------- FORM HANDLER ----------------
  const openEdit = (doc: DocRow) => {
    setForm({
      judul: doc.judul,
      nomor_dokumen: doc.nomor_dokumen,
      kategori_id: doc.kategori_id,
      tanggal_dokumen: doc.tanggal_dokumen || todayISO(),
      lokasi_saat_ini: doc.lokasi_saat_ini,
      deskripsi: doc.deskripsi,
      status: doc.status,
      file: null,
    })
    setEditing(doc)
    setFormError(null)
    setFormMode('edit')
  }

  const closeForm = () => {
    if (isSaving) return
    setFormMode(null)
    setEditing(null)
  }

  const kategoriName = (id: string) => kategoriList.find((k) => k.id === id)?.nama || 'Umum'

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.judul.trim()) return setFormError('Judul dokumen wajib diisi.')
    if (!form.kategori_id) return setFormError('Pilih kategori dokumen.')

    setIsSaving(true)
    setFormError(null)

    // Mode live: Supabase
    try {
      if (formMode === 'edit' && editing) {
        const payload: Record<string, unknown> = {
          judul: form.judul.trim(),
          nomor_dokumen: form.nomor_dokumen || null,
          kategori_id: form.kategori_id,
          deskripsi: form.deskripsi || null,
          tanggal_dokumen: form.tanggal_dokumen,
        }
        if (isPrivileged) {
          payload.lokasi_saat_ini = form.lokasi_saat_ini
          payload.status = form.status
        }
        const { data, error } = await supabase.from('dokumen').update(payload).eq('id', editing.id).select('id')
        if (error) throw error
        if (!data || data.length === 0) throw new Error('Perubahan ditolak: Anda tidak memiliki izin mengubah dokumen ini.')
        showToast('success', `Dokumen ${editing.kode_arsip} berhasil diperbarui.`)
      }

      await loadDocuments()
      setFormMode(null)
      setEditing(null)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan dokumen.')
    } finally {
      setIsSaving(false)
    }
  }

  // ---------------- DELETE ----------------
  const handleDelete = async () => {
    if (!deleting) return
    setIsDeleting(true)

    try {
      const { data, error } = await supabase.from('dokumen').delete().eq('id', deleting.id).select('id')
      if (error) throw error
      if (!data || data.length === 0) {
        throw new Error('Penghapusan ditolak: Anda tidak memiliki izin, atau policy DELETE belum dipasang di Supabase.')
      }
      if (deleting.file_path) {
        await supabase.storage.from(deleting.bucket).remove([deleting.file_path])
      }
      showToast('success', `Dokumen ${deleting.kode_arsip} berhasil dihapus.`)
      await loadDocuments()
      setDeleting(null)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal menghapus dokumen.')
    } finally {
      setIsDeleting(false)
    }
  }

  // ---------------- EKSPOR EXCEL ----------------
  // Mengikuti pencarian, filter, dan urutan yang sedang dipakai (semua halaman).
  const exportExcel = async () => {
    try {
      const { default: writeXlsxFile } = await import('write-excel-file/browser')
      const kolom: { judul: string; lebar: number; tengah?: boolean }[] = [
        { judul: 'No.', lebar: 6, tengah: true },
        { judul: 'Nomor Payment', lebar: 20 },
        { judul: 'Kode Perusahaan SIG', lebar: 22, tengah: true },
        { judul: 'Judul Dokumen', lebar: 50 },
        { judul: 'Kategori', lebar: 16 },
        { judul: 'Lembar', lebar: 10, tengah: true },
        { judul: 'Pemegang Dokumen Saat Ini', lebar: 26 },
        { judul: 'Lokasi & Box', lebar: 44 },
        { judul: 'Waktu Upload', lebar: 22, tengah: true },
        { judul: 'Status', lebar: 14, tengah: true },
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
      const baris = filteredDocs.map((d, i) =>
        [
          i + 1,
          // Nomor disimpan sebagai teks agar Excel tidak mengubahnya
          [d.nomor_ppl || '-', d.nomor_dokumen && `Doc: ${d.nomor_dokumen}`].filter(Boolean).join('\n'),
          d.kode_sig,
          d.judul,
          d.kategori,
          d.jumlah_halaman || 1,
          d.pemegang_nama || d.pemilik_nama || 'PIC Unit',
          [d.lokasi_saat_ini, d.boks_nomor && `Box ${d.boks_nomor}`].filter(Boolean).join('\n'),
          formatWaktuUpload(d.created_at).lengkap,
          `${statusPill[d.status].label}${d.status === 'aktif' ? (d.isHardcopy ? ' • Hardcopy' : ' • Dokumen Digital') : ''}`,
        ].map((value, c) => {
          const gaya = {
            ...garis,
            align: kolom[c].tengah ? ('center' as const) : ('left' as const),
            alignVertical: 'top' as const,
          }
          return typeof value === 'number'
            ? { ...gaya, type: Number, value }
            : { ...gaya, type: String, value }
        })
      )
      await writeXlsxFile([kepala, ...baris], {
        columns: kolom.map((k) => ({ width: k.lebar })),
        sheet: 'Daftar Dokumen',
        stickyRowsCount: 1,
        orientation: 'landscape',
      }).toFile(`daftar-dokumen-${todayISO()}.xlsx`)
      showToast('success', `Berhasil diunduh: ${filteredDocs.length} dokumen (daftar-dokumen-${todayISO()}.xlsx).`)
    } catch (err) {
      console.error('Gagal membuat Excel:', err)
      showToast('error', 'Gagal membuat berkas Excel.')
    }
  }

  const adaFilter = Boolean(
    filterPayment || filterJudul || startDateFilter || endDateFilter || selectedTahun ||
    selectedStatus !== defaultStatus || selectedKategori !== 'semua' || selectedPemegang !== 'semua' ||
    selectedLokasi !== 'semua' || sortBy !== 'terbaru'
  )
  const resetFilter = () => {
    setFilterPayment('')
    setFilterJudul('')
    setStartDateFilter('')
    setEndDateFilter('')
    setSelectedTahun('')
    setSelectedStatus(defaultStatus)
    setSelectedKategori('semua')
    setSelectedPemegang('semua')
    setSelectedLokasi('semua')
    setSortBy('terbaru')
    setPage(1)
  }

  // Kontrol di dalam panel filter kolom
  const kelasIsian = 'w-full h-8 rounded-md border border-[#CBD7E3] bg-white px-2 text-xs text-[#111827]'
  const ubah = (setter: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setter(e.target.value)
    setPage(1)
  }
  const isianCari = (nilai: string, setter: (v: string) => void, contoh: string) => (
    <input autoFocus type="text" value={nilai} onChange={ubah(setter)} placeholder={contoh} className={kelasIsian} />
  )
  const pilihan = (nilai: string, setter: (v: string) => void, opsi: [string, string][]) => (
    <select value={nilai} onChange={ubah(setter)} className={`${kelasIsian} cursor-pointer`}>
      {opsi.map(([v, label]) => (
        <option key={v} value={v}>{label}</option>
      ))}
    </select>
  )

  // ---------------- RENDER HELPERS ----------------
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

        {/* Opsi Khusus Superadmin: Hapus Permanen */}
        {role === 'superadmin' && (
          <button
            type="button"
            onClick={() => {
              setSuperadminDeletingDoc(doc)
              setSuperadminDeleteReason('')
            }}
            title="Hapus Permanen Dokumen"
            className="rounded-md p-1.5 transition-colors text-[#D64545] hover:bg-[#FDECEC] hover:text-[#991B1B] cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}

        {/* Tombol Hapus Biasa untuk peran lain yang berhak (bila ada) */}
        {role !== 'superadmin' && canDelete(doc) && (
          <button
            type="button"
            onClick={() => setDeleting(doc)}
            title="Hapus"
            className="rounded-md p-1.5 text-[#6B7185] hover:bg-[#FDECEC] hover:text-[#D64545] transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    )
  }

  const cardClass = 'bg-white rounded-xl border border-[#ECEEF5] shadow-[0_1px_2px_rgba(16,24,40,0.04)]'

  return (
    <AppLayout currentRole={role}>
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Bagian Atas Sticky (Freeze hanya di desktop agar tidak menutupi daftar di HP) */}
        <div className="lg:sticky lg:top-16 lg:z-30 -mx-2 space-y-3 bg-[#F7F8FC] px-2 pt-2 pb-3">
          {/* Header */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-[#1F2333]">Daftar Dokumen</h1>
                <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${roleHeader.badgeClass}`} suppressHydrationWarning>
                  {roleHeader.badge}
                </span>
              </div>
              <p className="mt-1 text-sm text-[#4B5163]" suppressHydrationWarning>{roleHeader.subtitle}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {filteredDocs.length > 0 && (
                <button
                  type="button"
                  onClick={exportExcel}
                  title="Unduh tabel sesuai filter sebagai Excel (.xlsx)"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3 text-xs font-semibold text-[#0284C7] transition-colors hover:bg-[#E0F2FE] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export Excel</span>
                </button>
              )}
              {canUpload && (
                <Link
                  href="/dokumen/upload"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#3BA4E8] px-3.5 text-xs font-semibold text-white shadow-xs transition-all hover:bg-[#2A92D6] active:scale-[0.98]"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  <span>Upload Dokumen</span>
                </Link>
              )}
            </div>
          </div>

          {!isLoading && (
            <>
              {/* Kartu ringkasan */}
              {(() => {
                type SummaryCardItem = {
                  label: string
                  hint?: string
                  value: number
                  filterKey: string
                  icon: React.ComponentType<{ className?: string }>
                  color: string
                  bar: string
                  iconBox: string
                }
                const summaryCards: SummaryCardItem[] = isRoleInaktif
                  ? [
                      { label: 'Total Dokumen Arsip Inaktif', hint: 'Arsip gudang inaktif', value: counts.inaktif, filterKey: 'inaktif', icon: FileStack, color: 'text-[#1F2333]', bar: 'bg-[#3BA4E8]', iconBox: 'bg-[#EAF5FD] text-[#3BA4E8]' },
                      { label: 'Belum Masuk Boks', hint: 'Perlu penempatan rak & boks', value: counts.inaktif_belum_boks, filterKey: 'belum_masuk_boks', icon: Archive, color: 'text-[#B06000]', bar: 'bg-[#F59E0B]', iconBox: 'bg-[#FEF7E0] text-[#B06000]' },
                    ]
                  : role === 'staff'
                    ? [
                        { label: 'Total Dokumen Arsip Aktif', value: counts.aktif, filterKey: 'aktif', icon: FileStack, color: 'text-[#1F2333]', bar: 'bg-[#3BA4E8]', iconBox: 'bg-[#EAF5FD] text-[#3BA4E8]' },
                        { label: 'Akan Kadaluarsa', hint: 'Sisa masa aktif < 90 hari (dari 3 thn)', value: counts.akan_kadaluarsa, filterKey: 'akan_kadaluarsa', icon: AlarmClock, color: 'text-[#D64545]', bar: 'bg-[#EA4335]', iconBox: 'bg-[#FDECEC] text-[#D64545]' },
                      ]
                    : [
                        { label: 'Total Dokumen Arsip Aktif', value: counts.aktif, filterKey: 'aktif', icon: FileStack, color: 'text-[#1F2333]', bar: 'bg-[#3BA4E8]', iconBox: 'bg-[#EAF5FD] text-[#3BA4E8]' },
                        { label: 'Menunggu Berkas Fisik', hint: 'Dokumen digital / menunggu hardcopy', value: counts.menunggu_berkas_fisik, filterKey: 'menunggu_berkas_fisik', icon: Clock, color: 'text-[#7E3FBF]', bar: 'bg-[#8B5CF6]', iconBox: 'bg-[#F3E8FD] text-[#7E3FBF]' },
                        { label: 'Belum Masuk Boks', hint: 'Perlu penempatan rak & boks', value: counts.aktif_belum_boks, filterKey: 'belum_masuk_boks', icon: Archive, color: 'text-[#B06000]', bar: 'bg-[#F59E0B]', iconBox: 'bg-[#FEF7E0] text-[#B06000]' },
                        { label: 'Akan Kadaluarsa', hint: 'Sisa masa aktif < 90 hari (dari 3 thn)', value: counts.akan_kadaluarsa, filterKey: 'akan_kadaluarsa', icon: AlarmClock, color: 'text-[#D64545]', bar: 'bg-[#EA4335]', iconBox: 'bg-[#FDECEC] text-[#D64545]' },
                      ]
                return (
                  <div className={`grid grid-cols-2 gap-2.5 sm:gap-4 ${summaryCards.length === 4 ? 'lg:grid-cols-4' : 'sm:grid-cols-2'}`}>
                    {summaryCards.map((s) => {
                      const Icon = s.icon
                      const isActiveCard = selectedStatus === s.filterKey
                      return (
                        <button
                          type="button"
                          key={s.label}
                          onClick={() => {
                            setSelectedStatus((prev) => (prev === s.filterKey ? defaultStatus : s.filterKey))
                            setPage(1)
                          }}
                          title={isActiveCard ? 'Klik lagi untuk menampilkan semua dokumen' : `Klik untuk menampilkan daftar ${s.label}`}
                          className={`group relative flex w-full items-start justify-between gap-2 overflow-hidden rounded-2xl border bg-white p-3 text-left sm:p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-all duration-300 ease-out hover:-translate-y-1 hover:shadow-md cursor-pointer ${
                            isActiveCard
                              ? 'border-[#3BA4E8] ring-2 ring-[#3BA4E8]/25'
                              : 'border-[#ECEEF5] hover:border-[#D5E6F5]'
                          }`}
                        >
                          <span className={`absolute left-0 top-0 bottom-0 transition-all duration-300 ${isActiveCard ? 'w-1.5' : 'w-1 group-hover:w-1.5'} ${s.bar}`} />
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-medium text-[#64748B] truncate">{s.label}</p>
                            {s.hint && <p className="text-[11px] text-[#9AA0B2] truncate">{s.hint}</p>}
                            <p className={`mt-1.5 sm:mt-2 text-2xl sm:text-[28px] font-bold tracking-tight tabular-nums ${s.color}`}>
                              <AnimatedNumber value={s.value} durationMs={950} />
                            </p>
                          </div>
                          <span className={`flex h-8 w-8 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl transition-transform duration-300 ease-out group-hover:scale-110 group-hover:-rotate-3 ${s.iconBox}`}>
                            <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )
              })()}

              {/* Rekomendasi Rak Penyimpanan (dipindah dari Master Lokasi agar langsung terlihat saat mengelola/menyimpan dokumen) */}
              {role !== 'staff' && (
                <RekomendasiRakPanel
                  excludeInaktif={role === 'pic_aktif' || role === 'atasan_aktif'}
                  canUpload={canUpload}
                  canSimpanFisik={role === 'pic_aktif' || role === 'pic_inaktif' || role === 'superadmin'}
                />
              )}
            </>
          )}
        </div>

        {errorMessage && !isLoading && (
          <div className="flex items-start gap-3 rounded-xl border border-[#FDECEC] bg-[#FFF5F5] px-4 py-3 text-sm text-[#D64545]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="flex-1">
              <p className="font-semibold">Koneksi Supabase Gagal / Belum Masuk</p>
              <p className="mt-0.5">{errorMessage}</p>
              {!userId && (
                <Link href="/login" className="mt-2 inline-flex items-center text-xs font-semibold text-[#1E86C8] hover:underline">
                  Masuk ke Akun Anda &rarr;
                </Link>
              )}
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-3 py-24 text-[#6B7185]">
            <Loader2 className="h-8 w-8 animate-spin text-[#3BA4E8]" />
            <p className="text-sm font-medium">Memuat daftar dokumen...</p>
          </div>
        ) : (
          <>

        {/* Daftar */}
        <div className={cardClass}>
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
                  {kategoriList.map((k) => (
                    <option key={k.id} value={k.nama}>
                      {k.nama}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setShowFilterLanjutan((v) => !v)}
                  className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                    showFilterLanjutan || selectedPemegang !== 'semua' || selectedLokasi !== 'semua' || startDateFilter || endDateFilter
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
                    {uniquePemegang.map((p) => (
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
                    {uniqueLokasi.map((l) => (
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

          {/* Konten */}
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
                {folderGroups.map((group, idx) => (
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
                    <th className="bg-[#F7F8FC] px-4 py-2.5">
                      <FilterKolom label="Nomor Payment" aktif={Boolean(filterPayment)}>
                        {isianCari(filterPayment, setFilterPayment, 'No. payment / doc voucher')}
                      </FilterKolom>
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
                          ['semua', 'Semua Kategori'], ...kategoriList.map((k): [string, string] => [k.nama, k.nama]),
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
                    <th className="bg-[#F7F8FC] px-4 py-2.5">
                      <FilterKolom label="Lokasi & Box" aktif={selectedLokasi !== 'semua'}>
                        {pilihan(selectedLokasi, setSelectedLokasi, [
                          ['semua', 'Semua Lokasi'], ...uniqueLokasi.map((l): [string, string] => [String(l), String(l)]),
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
                      <td colSpan={canBulkDelete ? 12 : 11} className="px-4 py-16 text-center text-sm text-[#6B7185]">
                        Belum ada dokumen yang cocok. Ubah kata kunci atau filter.
                      </td>
                    </tr>
                  )}
                  {pagedDocs.map((doc, idx) => {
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
                              onChange={() => toggleSelectRow(doc.id)}
                              aria-label={`Pilih dokumen ${doc.judul}`}
                              className="h-4 w-4 rounded border-[#CBD7E3] text-[#3BA4E8] focus:ring-[#3BA4E8] cursor-pointer"
                            />
                          </td>
                        )}
                        <td className="w-12 px-3 py-2.5 text-center text-xs font-mono font-medium text-[#6B7185]">
                          {rowNumber}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5">
                          {doc.nomor_ppl ? (
                            <span className="font-mono text-xs font-bold text-[#1E3A5F] block">
                              {doc.nomor_ppl}
                            </span>
                          ) : (
                            <span className="font-mono text-xs text-[#9AA0B2] block">-</span>
                          )}
                          {doc.nomor_dokumen && (
                            <span className="font-mono text-[11px] text-[#64748B] block mt-0.5">
                              Doc: {doc.nomor_dokumen}
                            </span>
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
                            {doc.status === 'aktif' && (
                              <span
                                className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                  doc.isHardcopy
                                    ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                                    : 'border-[#BAE6FD] bg-[#F0F9FF] text-[#0284C7]'
                                }`}
                                title={
                                  doc.isHardcopy
                                    ? 'Aktif • Hardcopy: hasil scan ada dan berkas fisik sudah tersimpan di rak/boks'
                                    : 'Aktif • Dokumen Digital: murni digital/tersertifikasi (tidak ada wujud fisik)'
                                }
                              >
                                {doc.isHardcopy ? 'Hardcopy' : 'Dokumen Digital'}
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
              {pagedDocs.map((doc) => (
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
                        <StampBadge status={doc.status} />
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
                    {PAGE_SIZE_OPTIONS.map((n) => (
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
        </div>
      </>
    )}
  </div>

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
                {kategoriList.map((k) => (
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

      {/* ================= MODAL HAPUS PERMANEN (SUPERADMIN) ================= */}
      {superadminDeletingDoc && (
        <Modal
          title="Eksekusi Hapus Permanen Dokumen"
          subtitle={`Kode Arsip: #${superadminDeletingDoc.kode_arsip}`}
          onClose={() => !isSuperadminDeleting && setSuperadminDeletingDoc(null)}
          maxWidth="max-w-lg"
        >
          <div className="space-y-4 px-6 py-5 text-xs text-[#4B5163]">
            <div className="p-3.5 bg-[#FEF2F2] border border-[#FCA5A5] rounded-xl space-y-2">
              <div className="flex items-center gap-2 text-[#991B1B] font-bold text-sm">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Peringatan Audit Pemusnahan Arsip</span>
              </div>
              <p className="leading-relaxed text-[#7F1D1D]">
                Penghapusan ini bersifat <strong>PERMANEN</strong>. Berkas PDF/lampiran pada Supabase Storage akan dimusnahkan dan baris database dihapus. Dokumen: <strong>{superadminDeletingDoc.judul}</strong>.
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

            {/* Input Alasan Eksekusi Superadmin */}
            <div>
              <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                Alasan Penghapusan Permanen oleh Superadmin <span className="text-[#D64545]">*</span>
              </label>
              <textarea
                required
                rows={3}
                value={superadminDeleteReason}
                onChange={(e) => setSuperadminDeleteReason(e.target.value)}
                placeholder="Tuliskan dasar/nomor surat atau alasan eksekusi penghapusan permanen untuk audit..."
                className="w-full rounded-lg border border-[#CBD7E3] p-2.5 text-xs text-[#111827] focus:outline-none focus:border-[#091E42]"
              />
              <p className="text-[11px] text-[#64748B] mt-1">
                Alasan ini akan dicatat ke dalam tabel <code>log_aktivitas</code> sebagai rekam jejak audit independen.
              </p>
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
              disabled={isSuperadminDeleting || !superadminDeleteReason.trim()}
              onClick={async () => {
                if (!superadminDeletingDoc || !superadminDeleteReason.trim()) return
                try {
                  setIsSuperadminDeleting(true)
                  const res = await fetch(`/api/dokumen/${superadminDeletingDoc.id}/hapus-permanen`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ alasan: superadminDeleteReason.trim() }),
                  })
                  const json = await res.json()
                  if (!res.ok) throw new Error(json.error || 'Gagal menghapus permanen dokumen.')
                  showToast('success', json.message || 'Dokumen berhasil dihapus permanen.')
                  setSuperadminDeletingDoc(null)
                  await loadDocuments()
                } catch (delErr: any) {
                  showToast('error', delErr.message || 'Gagal memproses penghapusan.')
                } finally {
                  setIsSuperadminDeleting(false)
                }
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-[#D64545] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50"
            >
              {isSuperadminDeleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Eksekusi Hapus Permanen
            </button>
          </div>
        </Modal>
      )}

      {/* ================= MODAL HAPUS MASSAL (SUPERADMIN) ================= */}
      {showBulkDeleteModal && selectedIds.size > 0 && (
        <Modal
          title={`Hapus Permanen ${selectedIds.size} Dokumen Terpilih`}
          subtitle="Penghapusan massal oleh Superadmin"
          onClose={() => !isBulkDeleting && setShowBulkDeleteModal(false)}
          maxWidth="max-w-lg"
        >
          <div className="space-y-4 px-6 py-5 text-xs text-[#4B5163]">
            <div className="p-3.5 bg-[#FEF2F2] border border-[#FCA5A5] rounded-xl space-y-2">
              <div className="flex items-center gap-2 text-[#991B1B] font-bold text-sm">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Peringatan Penghapusan Massal Permanen</span>
              </div>
              <p className="leading-relaxed text-[#7F1D1D]">
                Anda akan menghapus <strong>{selectedIds.size} dokumen</strong> secara <strong>PERMANEN</strong> beserta berkasnya dari database dan penyimpanan. Tindakan ini tidak dapat dibatalkan.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                Alasan Penghapusan Permanen <span className="text-[#D64545]">*</span>
              </label>
              <textarea
                required
                rows={3}
                value={bulkDeleteReason}
                onChange={(e) => setBulkDeleteReason(e.target.value)}
                placeholder="Contoh: Pembersihan data demo pengujian / pemusnahan arsip sesuai berita acara..."
                className="w-full rounded-lg border border-[#CBD7E3] p-2.5 text-xs text-[#111827] focus:outline-none focus:border-[#3BA4E8]"
              />
              <p className="text-[11px] text-[#64748B] mt-1">
                Alasan akan dicatat pada <code>log_aktivitas</code> sebagai jejak audit.
              </p>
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
              disabled={isBulkDeleting || !bulkDeleteReason.trim()}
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
                  <iframe
                    src={previewPdfUrl}
                    title={`PDF-${previewDoc.kode_arsip}`}
                    className="w-full h-full min-h-[460px] border-0"
                  />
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

      {/* ================= TOAST ================= */}
      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-[60] flex max-w-sm items-start gap-2.5 rounded-xl px-4 py-3 text-sm text-white shadow-lg ${
            toast.type === 'success' ? 'bg-[#1F2333]' : 'bg-[#D64545]'
          }`}
        >
          {toast.type === 'success' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#6FD39A]" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
          {toast.text}
        </div>
      )}
    </AppLayout>
  )
}

/** Halaman katalog dokumen terpadu: pencarian nomor payment/voucher dan filter multi-kriteria */
export default function DaftarDokumenPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm text-[#6B7185]">Memuat daftar dokumen...</div>}>
      <DaftarDokumenContent />
    </Suspense>
  )
}
