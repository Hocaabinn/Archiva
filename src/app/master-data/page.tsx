'use client'

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AppLayout } from '@/components/layout/app-layout'
import { DocumentQR } from '@/components/documents/qr-code'
import {
  Building2,
  FolderArchive,
  MapPin,
  Archive,
  Warehouse,
  GitFork,
  List,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Filter,
  MoveRight,
  Plus,
  Edit2,
  Trash2,
  Power,
  PowerOff,
  QrCode,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ChevronRight,
  ChevronDown,
  Download,
  Search,
  X,
  FileText,
  ShieldAlert,
  ArrowUpRight,
  Activity,
  Check,
  AlertCircle,
  XCircle,
  FileSpreadsheet,
  LayoutGrid,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

interface UnitOrg {
  id: string
  nama: string
  kode_perusahaan: string
  created_at?: string
}

interface KategoriDoc {
  id: string
  nama: string
  kode: string
  deskripsi?: string
  is_active: boolean
}

export interface LokasiItem {
  id: string
  kode?: string
  nama: string
  tingkat: 'Gedung' | 'Ruangan' | 'Rak'
  status?: 'Aktif' | 'Nonaktif'
  approval_status?: 'menunggu' | 'disetujui' | 'ditolak'
  diajukan_oleh_nama?: string | null
  disetujui_oleh_nama?: string | null
  alasan_penolakan?: string | null
  parent_id: string | null
  kapasitas_boks?: number
  tingkatan_rak?: string | null
  created_at?: string
}

export interface LokasiHierarchy {
  id: string
  kode?: string
  nama: string
  tingkat: 'Gedung'
  status?: 'Aktif' | 'Nonaktif'
  ruangan: {
    id: string
    kode?: string
    nama: string
    tingkat: 'Ruangan'
    status?: 'Aktif' | 'Nonaktif'
    rak: {
      id: string
      kode?: string
      nama: string
      tingkat: 'Rak'
      status?: 'Aktif' | 'Nonaktif'
      kapasitas_boks?: number
      tingkatan_rak?: string | null
    }[]
  }[]
}

interface BoksItem {
  id: string
  nomor_boks: string
  rak_id: string
  qr_path: string | null
  status: 'Aktif' | 'Penuh'
  jumlah_lembar_terisi?: number
  kapasitas_maks_lembar?: number
  sisa_lembar?: number
  persentase_lembar?: number
  kondisi_isi?: string
  rak?: {
    id: string
    nama: string
    tingkat: string
    parent_id: string | null
  }
}

export interface OccupancyInfo {
  totalKapasitas: number
  totalTerisi: number
  persentase: number
  sisaBoks: number
  countBoks: number
  status: 'kosong' | 'tersedia' | 'hampir_penuh' | 'penuh'
  badgeLabel: string
  badgeColor: string
  badgeBg: string
  badgeBorder: string
  dotColor: string
}

type TabType = 'lokasi' | 'organisasi' | 'kategori' | 'box'

export default function MasterDataPage() {
  const router = useRouter()
  const [supabase] = useState(() => createClient())
  const [userRole, setUserRole] = useState<string | null>(null)
  const [checkingAuth, setCheckingAuth] = useState(true)

  const [activeTab, setActiveTab] = useState<TabType>('lokasi')
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // Real-time Occupancy & Recommendation State
  const [lastRealtimeUpdate, setLastRealtimeUpdate] = useState<Date | null>(null)
  const [realtimeActive, setRealtimeActive] = useState<boolean>(true)
  const [highlightedRakId, setHighlightedRakId] = useState<string | null>(null)

  // Data State
  const [organisasiList, setOrganisasiList] = useState<UnitOrg[]>([])
  const [kategoriList, setKategoriList] = useState<KategoriDoc[]>([])
  const [lokasiHierarchy, setLokasiHierarchy] = useState<LokasiHierarchy[]>([])
  const [rawLokasi, setRawLokasi] = useState<LokasiItem[]>([])
  const [boksList, setBoksList] = useState<BoksItem[]>([])

  // Modal State Box Edit
  const [editingBoks, setEditingBoks] = useState<BoksItem | null>(null)
  const [editNomorBoks, setEditNomorBoks] = useState('')
  const [editStatusBoks, setEditStatusBoks] = useState<'Aktif' | 'Penuh'>('Aktif')
  const [savingBoks, setSavingBoks] = useState(false)

  // Form Tambah/Ubah Lokasi State (Card Panel sesuai referensi)
  const [isLokasiFormOpen, setIsLokasiFormOpen] = useState(false)
  const [editingLokasiId, setEditingLokasiId] = useState<string | null>(null)
  const [formLokasiKode, setFormLokasiKode] = useState('')
  const [formLokasiNama, setFormLokasiNama] = useState('')
  const [formLokasiInduk, setFormLokasiInduk] = useState<string>('root')
  const [formRakKapasitasBoks, setFormRakKapasitasBoks] = useState<string>('')
  const [formRakTingkatan, setFormRakTingkatan] = useState<string>('')
  const [rakKapasitasBoksMap, setRakKapasitasBoksMap] = useState<Record<string, number>>({})
  const [savingLokasi, setSavingLokasi] = useState(false)
  const tabContentRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('archiva_rak_kapasitas_boks')
        if (saved) setRakKapasitasBoksMap(JSON.parse(saved))
      } catch {
        // abaikan
      }
    }
  }, [])

  // Modal Dialog Konfirmasi Hapus Lokasi
  const [deletingLokasi, setDeletingLokasi] = useState<LokasiItem | null>(null)
  const [isDeletingLokasi, setIsDeletingLokasi] = useState(false)

  // Modal & State Approval Penambahan Lokasi oleh Atasan
  const [rejectingLokasi, setRejectingLokasi] = useState<LokasiItem | null>(null)
  const [alasanTolakLokasi, setAlasanTolakLokasi] = useState('')
  const [approvingLokasiId, setApprovingLokasiId] = useState<string | null>(null)

  // State Tambah / Ubah / Hapus Kategori
  const [isKategoriFormOpen, setIsKategoriFormOpen] = useState(false)
  const [editingKategoriId, setEditingKategoriId] = useState<string | null>(null)
  const [formKatKode, setFormKatKode] = useState('')
  const [formKatNama, setFormKatNama] = useState('')
  const [formKatDeskripsi, setFormKatDeskripsi] = useState('')
  const [savingKategori, setSavingKategori] = useState(false)
  const [deletingKategori, setDeletingKategori] = useState<KategoriDoc | null>(null)
  const [isDeletingKategori, setIsDeletingKategori] = useState(false)

  // State Dropdown / Collapsible Hierarki Lokasi
  const [collapsedNodes, setCollapsedNodes] = useState<Set<string>>(new Set())

  const toggleNode = (id: string) => {
    setCollapsedNodes((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  const expandAllNodes = () => setCollapsedNodes(new Set())

  const collapseAllNodes = () => {
    const parentIds = new Set<string>()
    rawLokasi.forEach((l) => {
      if (l.tingkat === 'Gedung' || l.tingkat === 'Ruangan') {
        parentIds.add(l.id)
      }
    })
    setCollapsedNodes(parentIds)
  }

  // Mode Tampilan Hierarki Lokasi: 'tabel' atau 'diagram' (diagram percabangan kurva kurung kurawal)
  const [lokasiViewMode, setLokasiViewMode] = useState<'tabel' | 'diagram' | 'card'>('tabel')
  const [expandedCardRakIds, setExpandedCardRakIds] = useState<Set<string>>(() => new Set())
  const [cardSearch, setCardSearch] = useState('')
  const [cardGedungFilter, setCardGedungFilter] = useState<string>('semua')
  const [cardRuanganFilter, setCardRuanganFilter] = useState<string>('semua')
  const [cardKapasitasFilter, setCardKapasitasFilter] = useState<'semua' | 'tersedia' | 'terisi' | 'penuh'>('semua')
  const [cardGedungPage, setCardGedungPage] = useState(1)
  const [cardRuanganPages, setCardRuanganPages] = useState<Record<string, number>>({})
  const [cardRakPages, setCardRakPages] = useState<Record<string, number>>({})
  const [lokasiSearch, setLokasiSearch] = useState('')
  const [lokasiFilterTingkat, setLokasiFilterTingkat] = useState<'semua' | 'Gedung' | 'Ruangan' | 'Rak'>('semua')
  const [lokasiFilterStatus, setLokasiFilterStatus] = useState<'semua' | 'Aktif' | 'menunggu' | 'Nonaktif' | 'ditolak'>('semua')
  const [openLokasiFilter, setOpenLokasiFilter] = useState<'tingkat' | 'status' | null>(null)
  const [lokasiFilterPos, setLokasiFilterPos] = useState<{ top: number; left: number } | null>(null)
  const lokasiFilterRef = useRef<HTMLDivElement | null>(null)

  // Filter & Search Master Box
  const [boksSearch, setBoksSearch] = useState('')
  const [boksFilterRak, setBoksFilterRak] = useState<string>('semua')
  const [boksFilterKondisi, setBoksFilterKondisi] = useState<string>('semua')
  const [boksFilterStatus, setBoksFilterStatus] = useState<'semua' | 'Aktif' | 'Penuh'>('semua')
  const [openBoksFilter, setOpenBoksFilter] = useState<'rak' | 'kondisi' | 'status' | null>(null)
  const [boksFilterPos, setBoksFilterPos] = useState<{ top: number; left: number } | null>(null)
  const boksFilterRef = useRef<HTMLDivElement | null>(null)

  const toggleBoksFilter = (key: 'rak' | 'kondisi' | 'status', e: React.MouseEvent<HTMLButtonElement>) => {
    if (openBoksFilter === key) {
      setOpenBoksFilter(null)
      setBoksFilterPos(null)
      return
    }
    const rect = e.currentTarget.getBoundingClientRect()
    const maxLeft = typeof window !== 'undefined' ? window.innerWidth - 230 : rect.left
    setBoksFilterPos({
      top: rect.bottom + 6,
      left: Math.max(12, Math.min(rect.left, maxLeft)),
    })
    setOpenBoksFilter(key)
  }

  useEffect(() => {
    if (!openBoksFilter) return
    const onOutside = (e: MouseEvent) => {
      if (boksFilterRef.current && boksFilterRef.current.contains(e.target as Node)) return
      const target = e.target as HTMLElement | null
      if (target?.closest('[data-boks-filter-btn="true"]')) return
      setOpenBoksFilter(null)
    }
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenBoksFilter(null)
    }
    document.addEventListener('mousedown', onOutside)
    document.addEventListener('keydown', onEsc)
    return () => {
      document.removeEventListener('mousedown', onOutside)
      document.removeEventListener('keydown', onEsc)
    }
  }, [openBoksFilter])

  const toggleLokasiFilter = (key: 'tingkat' | 'status', e: React.MouseEvent<HTMLButtonElement>) => {
    if (openLokasiFilter === key) {
      setOpenLokasiFilter(null)
      setLokasiFilterPos(null)
      return
    }
    const rect = e.currentTarget.getBoundingClientRect()
    const maxLeft = typeof window !== 'undefined' ? window.innerWidth - 230 : rect.left
    setLokasiFilterPos({
      top: rect.bottom + 6,
      left: Math.max(12, Math.min(rect.left, maxLeft)),
    })
    setOpenLokasiFilter(key)
  }

  useEffect(() => {
    if (!openLokasiFilter) return
    const onOutside = (e: MouseEvent) => {
      if (lokasiFilterRef.current && lokasiFilterRef.current.contains(e.target as Node)) return
      const target = e.target as HTMLElement | null
      if (target?.closest('[data-lokasi-filter-btn="true"]')) return
      setOpenLokasiFilter(null)
    }
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenLokasiFilter(null)
    }
    document.addEventListener('mousedown', onOutside)
    document.addEventListener('keydown', onEsc)
    return () => {
      document.removeEventListener('mousedown', onOutside)
      document.removeEventListener('keydown', onEsc)
    }
  }, [openLokasiFilter])

  // Kontrol Diagram Responsif & Skala Zoom (untuk menampung data banyak)
  const [diagramScale, setDiagramScale] = useState<number>(85) // default 85% agar muat banyak
  const [selectedGedungFilter, setSelectedGedungFilter] = useState<string>('all')
  const [collapsedDiagramNodes, setCollapsedDiagramNodes] = useState<Set<string>>(new Set())

  const toggleDiagramNode = (id: string) => {
    setCollapsedDiagramNodes((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const zoomInDiagram = () => setDiagramScale((prev) => Math.min(prev + 15, 125))
  const zoomOutDiagram = () => setDiagramScale((prev) => Math.max(prev - 15, 50))
  const resetZoomDiagram = () => setDiagramScale(85)

  // Modal State Tambah Organisasi
  const [isAddOrgOpen, setIsAddOrgOpen] = useState(false)
  const [namaOrgBaru, setNamaOrgBaru] = useState('')
  const [savingOrg, setSavingOrg] = useState(false)

  // Modal QR Box
  const [qrModalBoks, setQrModalBoks] = useState<BoksItem | null>(null)

  // Modal Detail Dokumen di Box (M9)
  const [detailBoks, setDetailBoks] = useState<BoksItem | null>(null)
  const [detailDocs, setDetailDocs] = useState<any[]>([])
  const [loadingDetailDocs, setLoadingDetailDocs] = useState(false)

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message })
    setTimeout(() => setToast(null), 4500)
  }

  // 1. Otorisasi Peran (Superadmin untuk Master Statis; PIC & Atasan untuk Master Lokasi & Boks)
  useEffect(() => {
    async function checkAuth() {
      try {
        setCheckingAuth(true)
        const {
          data: { user },
          error: authErr,
        } = await supabase.auth.getUser()

        if (authErr || !user) {
          router.replace('/login')
          return
        }

        const { data: profile } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .single()

        const role = profile?.role || 'staff'
        setUserRole(role)

        if (!['superadmin', 'pic_aktif', 'atasan_aktif', 'pic_inaktif', 'atasan_inaktif'].includes(role)) {
          showToast('error', 'Akses Ditolak: Anda tidak memiliki akses ke modul Master Data.')
          return
        }

        if (role === 'superadmin') {
          setActiveTab('organisasi')
        } else {
          setActiveTab('lokasi')
        }
      } catch (err) {
        console.error('Auth check error:', err)
      } finally {
        setCheckingAuth(false)
      }
    }
    checkAuth()
  }, [supabase, router])

  const handleOpenDetailBoks = async (boks: BoksItem) => {
    setDetailBoks(boks)
    setLoadingDetailDocs(true)
    try {
      const res = await fetch(`/api/boks/${boks.id}/dokumen`)
      const json = await res.json()
      if (res.ok && json.dokumen) {
        setDetailDocs(json.dokumen)
      } else {
        setDetailDocs([])
      }
    } catch (err) {
      console.error('Gagal mengambil isi dokumen boks:', err)
      setDetailDocs([])
    } finally {
      setLoadingDetailDocs(false)
    }
  }

  const loadData = useCallback(async (isSilent = false) => {
    try {
      if (!isSilent) {
        setLoading(true)
      }
      // 1. Fetch Organisasi & Kategori
      const resMaster = await fetch('/api/master-data')
      const jsonMaster = await resMaster.json()
      if (resMaster.ok) {
        setOrganisasiList(jsonMaster.organisasi || [])
        setKategoriList(jsonMaster.kategori || [])
      }

      // 2. Fetch Lokasi
      const resLokasi = await fetch('/api/lokasi')
      const jsonLokasi = await resLokasi.json()
      if (resLokasi.ok) {
        setLokasiHierarchy(jsonLokasi.hierarchy || [])
        setRawLokasi(jsonLokasi.allRaw || jsonLokasi.raw || [])
      }

      // 3. Fetch Box
      const resBoks = await fetch('/api/boks')
      const jsonBoks = await resBoks.json()
      if (resBoks.ok) {
        setBoksList(jsonBoks.data || [])
      }
      setLastRealtimeUpdate(new Date())
    } catch (err: any) {
      if (!isSilent) {
        showToast('error', err.message || 'Gagal memuat master data.')
      }
    } finally {
      if (!isSilent) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    if (['superadmin', 'pic_aktif', 'atasan_aktif', 'pic_inaktif', 'atasan_inaktif'].includes(userRole || '')) {
      loadData(false)
    }
  }, [userRole, loadData])

  // Real-time Supabase Listener untuk Box & Dokumen & Lokasi (Silent Background Sync)
  useEffect(() => {
    if (userRole !== 'superadmin') return

    const channel = supabase
      .channel('master-realtime-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'boks' }, () => {
        loadData(true)
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lokasi' }, () => {
        loadData(true)
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dokumen' }, () => {
        loadData(true)
      })
      .subscribe((status) => {
        setRealtimeActive(status === 'SUBSCRIBED')
      })

    return () => {
      supabase.removeChannel(channel)
    }
  }, [userRole, supabase, loadData])

  // =========================================================================
  // OCCUPANCY ENGINE: Perhitungan Kapasitas & Rekomendasi Lokasi Real-Time
  // =========================================================================
  const occupancyMap = useMemo(() => {
    const map = new Map<string, OccupancyInfo>()
    const raks = rawLokasi.filter((l) => l.tingkat === 'Rak')
    const ruangans = rawLokasi.filter((l) => l.tingkat === 'Ruangan')
    const gedungs = rawLokasi.filter((l) => l.tingkat === 'Gedung')

    // 1. Hitung per Rak (berdasarkan Jumlah Box, bukan jumlah lembar)
    raks.forEach((rak) => {
      const boksInRak = boksList.filter((b) => b.rak_id === rak.id)
      const countBoks = boksInRak.length
      const customMaksBoks = rak.kapasitas_boks || rakKapasitasBoksMap[rak.id] || 5
      const totalKapasitas = Math.max(countBoks, customMaksBoks)
      const totalTerisi = countBoks
      const persentase = Math.min(100, Math.round((totalTerisi / Math.max(1, totalKapasitas)) * 100))
      const sisaBoks = Math.max(0, totalKapasitas - totalTerisi)

      let status: 'kosong' | 'tersedia' | 'hampir_penuh' | 'penuh' = 'tersedia'
      let badgeLabel = ''
      let badgeColor = ''
      let badgeBg = ''
      let badgeBorder = ''
      let dotColor = ''

      if (persentase >= 100 || sisaBoks === 0) {
        status = 'penuh'
        badgeLabel = 'Penuh'
        badgeColor = 'text-[#DC2626]'
        badgeBg = 'bg-[#FEF2F2]'
        badgeBorder = 'border-[#FECACA]'
        dotColor = 'bg-[#EF4444]'
      } else if (persentase >= 80 || (totalKapasitas >= 3 && sisaBoks <= 1)) {
        status = 'hampir_penuh'
        badgeLabel = `Hampir Penuh (${persentase}%)`
        badgeColor = 'text-[#D97706]'
        badgeBg = 'bg-[#FFFBEB]'
        badgeBorder = 'border-[#FDE68A]'
        dotColor = 'bg-[#F59E0B]'
      } else if (countBoks === 0 || persentase < 50) {
        status = 'kosong'
        badgeLabel = countBoks === 0 ? 'Kosong' : `Sisa ${sisaBoks} box`
        badgeColor = 'text-[#059669]'
        badgeBg = 'bg-[#ECFDF5]'
        badgeBorder = 'border-[#A7F3D0]'
        dotColor = 'bg-[#10B981]'
      } else {
        status = 'tersedia'
        badgeLabel = `Tersedia (Sisa ${sisaBoks} box)`
        badgeColor = 'text-[#0284C7]'
        badgeBg = 'bg-[#F0F9FF]'
        badgeBorder = 'border-[#BAE6FD]'
        dotColor = 'bg-[#0284C7]'
      }

      map.set(rak.id, {
        totalKapasitas,
        totalTerisi,
        persentase,
        sisaBoks,
        countBoks,
        status,
        badgeLabel,
        badgeColor,
        badgeBg,
        badgeBorder,
        dotColor,
      })
    })

    // 2. Agregasi per Ruangan (satuan Box)
    ruangans.forEach((ruangan) => {
      const childRaks = raks.filter((k) => k.parent_id === ruangan.id)
      let totalKapasitas = 0
      let totalTerisi = 0
      let totalBoks = 0

      childRaks.forEach((rak) => {
        const rakInfo = map.get(rak.id)
        if (rakInfo) {
          totalKapasitas += rakInfo.totalKapasitas
          totalTerisi += rakInfo.totalTerisi
          totalBoks += rakInfo.countBoks
        }
      })

      const persentase =
        totalKapasitas > 0 ? Math.min(100, Math.round((totalTerisi / totalKapasitas) * 100)) : 0
      const sisaBoks = Math.max(0, totalKapasitas - totalTerisi)

      let status: 'kosong' | 'tersedia' | 'hampir_penuh' | 'penuh' = 'tersedia'
      let badgeLabel = ''
      let badgeColor = ''
      let badgeBg = ''
      let badgeBorder = ''
      let dotColor = ''

      if (totalKapasitas > 0 && persentase >= 100) {
        status = 'penuh'
        badgeLabel = 'Penuh'
        badgeColor = 'text-[#DC2626]'
        badgeBg = 'bg-[#FEF2F2]'
        badgeBorder = 'border-[#FECACA]'
        dotColor = 'bg-[#EF4444]'
      } else if (persentase >= 80) {
        status = 'hampir_penuh'
        badgeLabel = `${persentase}% (Hampir Penuh)`
        badgeColor = 'text-[#D97706]'
        badgeBg = 'bg-[#FFFBEB]'
        badgeBorder = 'border-[#FDE68A]'
        dotColor = 'bg-[#F59E0B]'
      } else if (persentase < 50) {
        status = 'kosong'
        badgeLabel = `${persentase}% (Banyak Kosong)`
        badgeColor = 'text-[#059669]'
        badgeBg = 'bg-[#ECFDF5]'
        badgeBorder = 'border-[#A7F3D0]'
        dotColor = 'bg-[#10B981]'
      } else {
        status = 'tersedia'
        badgeLabel = `${persentase}% (Tersedia)`
        badgeColor = 'text-[#0284C7]'
        badgeBg = 'bg-[#F0F9FF]'
        badgeBorder = 'border-[#BAE6FD]'
        dotColor = 'bg-[#0284C7]'
      }

      map.set(ruangan.id, {
        totalKapasitas,
        totalTerisi,
        persentase,
        sisaBoks,
        countBoks: totalBoks,
        status,
        badgeLabel,
        badgeColor,
        badgeBg,
        badgeBorder,
        dotColor,
      })
    })

    // 3. Agregasi per Gedung (satuan Box)
    gedungs.forEach((gedung) => {
      const childRuangans = ruangans.filter((r) => r.parent_id === gedung.id)
      let totalKapasitas = 0
      let totalTerisi = 0
      let totalBoks = 0

      childRuangans.forEach((ruangan) => {
        const rInfo = map.get(ruangan.id)
        if (rInfo) {
          totalKapasitas += rInfo.totalKapasitas
          totalTerisi += rInfo.totalTerisi
          totalBoks += rInfo.countBoks
        }
      })

      const persentase =
        totalKapasitas > 0 ? Math.min(100, Math.round((totalTerisi / totalKapasitas) * 100)) : 0
      const sisaBoks = Math.max(0, totalKapasitas - totalTerisi)

      let status: 'kosong' | 'tersedia' | 'hampir_penuh' | 'penuh' = 'tersedia'
      let badgeLabel = ''
      let badgeColor = ''
      let badgeBg = ''
      let badgeBorder = ''
      let dotColor = ''

      if (totalKapasitas > 0 && persentase >= 100) {
        status = 'penuh'
        badgeLabel = 'Penuh'
        badgeColor = 'text-[#DC2626]'
        badgeBg = 'bg-[#FEF2F2]'
        badgeBorder = 'border-[#FECACA]'
        dotColor = 'bg-[#EF4444]'
      } else if (persentase >= 80) {
        status = 'hampir_penuh'
        badgeLabel = `${persentase}% (Hampir Penuh)`
        badgeColor = 'text-[#D97706]'
        badgeBg = 'bg-[#FFFBEB]'
        badgeBorder = 'border-[#FDE68A]'
        dotColor = 'bg-[#F59E0B]'
      } else if (persentase < 50) {
        status = 'kosong'
        badgeLabel = `${persentase}% (Kapasitas Lapang)`
        badgeColor = 'text-[#059669]'
        badgeBg = 'bg-[#ECFDF5]'
        badgeBorder = 'border-[#A7F3D0]'
        dotColor = 'bg-[#10B981]'
      } else {
        status = 'tersedia'
        badgeLabel = `${persentase}% (Tersedia)`
        badgeColor = 'text-[#0284C7]'
        badgeBg = 'bg-[#F0F9FF]'
        badgeBorder = 'border-[#BAE6FD]'
        dotColor = 'bg-[#0284C7]'
      }

      map.set(gedung.id, {
        totalKapasitas,
        totalTerisi,
        persentase,
        sisaBoks,
        countBoks: totalBoks,
        status,
        badgeLabel,
        badgeColor,
        badgeBg,
        badgeBorder,
        dotColor,
      })
    })

    return map
  }, [rawLokasi, boksList, rakKapasitasBoksMap])

  // Flat Tree Items untuk Tabel Hierarki Master Lokasi
  interface TreeRowItem {
    id: string
    kode: string
    nama: string
    tingkat: 'Gedung' | 'Ruangan' | 'Rak'
    status: 'Aktif' | 'Nonaktif'
    approval_status?: 'menunggu' | 'disetujui' | 'ditolak'
    alasan_penolakan?: string | null
    parent_id: string | null
    parentGedungId?: string | null
    tingkatan_rak?: string | null
    level: number // 0, 1, 2
    childCount: number
    hasChildren: boolean
  }

  const treeRows = useMemo<TreeRowItem[]>(() => {
    const rows: TreeRowItem[] = []
    const gedungs = rawLokasi.filter((l) => l.tingkat === 'Gedung')
    const ruangans = rawLokasi.filter((l) => l.tingkat === 'Ruangan')
    const raks = rawLokasi.filter((l) => l.tingkat === 'Rak')

    gedungs.forEach((g) => {
      const childR = ruangans.filter((r) => r.parent_id === g.id)
      rows.push({
        id: g.id,
        kode: g.kode || 'LOC-G',
        nama: g.nama,
        tingkat: 'Gedung',
        status: g.status || 'Aktif',
        approval_status: g.approval_status,
        alasan_penolakan: g.alasan_penolakan,
        parent_id: null,
        level: 0,
        childCount: childR.length,
        hasChildren: childR.length > 0,
      })
      childR.forEach((r) => {
        const childK = raks.filter((k) => k.parent_id === r.id)
        rows.push({
          id: r.id,
          kode: r.kode || 'LOC-R',
          nama: r.nama,
          tingkat: 'Ruangan',
          status: r.status || 'Aktif',
          approval_status: r.approval_status,
          alasan_penolakan: r.alasan_penolakan,
          parent_id: g.id,
          parentGedungId: g.id,
          level: 1,
          childCount: childK.length,
          hasChildren: childK.length > 0,
        })
        childK.forEach((k) => {
          rows.push({
            id: k.id,
            kode: k.kode || 'LOC-RAK',
            nama: k.nama,
            tingkat: 'Rak',
            status: k.status || 'Aktif',
            approval_status: k.approval_status,
            alasan_penolakan: k.alasan_penolakan,
            parent_id: r.id,
            parentGedungId: g.id,
            tingkatan_rak: k.tingkatan_rak || null,
            level: 2,
            childCount: 0,
            hasChildren: false,
          })
        })
      })
    })

    return rows
  }, [rawLokasi])

  // Baris hierarki yang tampak (memperhatikan status collapse induknya)
  const visibleTreeRows = useMemo(() => {
    return treeRows.filter((row) => {
      if (row.level === 0) return true
      if (row.level === 1) {
        return !collapsedNodes.has(row.parent_id!)
      }
      if (row.level === 2) {
        const isRuanganCollapsed = row.parent_id ? collapsedNodes.has(row.parent_id) : false
        const isGedungCollapsed = row.parentGedungId ? collapsedNodes.has(row.parentGedungId) : false
        return !isRuanganCollapsed && !isGedungCollapsed
      }
      return true
    })
  }, [treeRows, collapsedNodes])

  // Struktur Pohon Bertingkat (Nested Tree) untuk Diagram Percabangan
  const nestedLokasiTree = useMemo(() => {
    const gedungs = rawLokasi.filter((l) => l.tingkat === 'Gedung')
    const ruangans = rawLokasi.filter((l) => l.tingkat === 'Ruangan')
    const raks = rawLokasi.filter((l) => l.tingkat === 'Rak')

    return gedungs.map((g) => {
      const childRuangans = ruangans
        .filter((r) => r.parent_id === g.id)
        .map((r) => {
          const childRaks = raks.filter((k) => k.parent_id === r.id)
          return {
            ...r,
            raks: childRaks,
          }
        })
      return {
        ...g,
        ruangans: childRuangans,
      }
    })
  }, [rawLokasi])

  // Filter Gedung yang ditampilkan di Diagram (bisa fokus per gedung jika data sangat banyak)
  const displayedNestedLokasiTree = useMemo(() => {
    if (selectedGedungFilter === 'all') return nestedLokasiTree
    return nestedLokasiTree.filter((g) => g.id === selectedGedungFilter)
  }, [nestedLokasiTree, selectedGedungFilter])

  // Pilihan Induk (Parent) untuk Form Tambah/Ubah Lokasi
  // Hanya Gedung (level 1) dan Ruangan (level 2). Rak (level 3) tidak boleh jadi induk.
  const parentOptions = useMemo(() => {
    const list: { id: string; label: string; tingkat: 'Gedung' | 'Ruangan' }[] = []
    const gedungs = rawLokasi.filter((l) => l.tingkat === 'Gedung')
    const ruangans = rawLokasi.filter((l) => l.tingkat === 'Ruangan')

    gedungs.forEach((g) => {
      list.push({ id: g.id, label: g.nama, tingkat: 'Gedung' })
      const childR = ruangans.filter((r) => r.parent_id === g.id)
      childR.forEach((r) => {
        list.push({ id: r.id, label: `${g.nama} → ${r.nama}`, tingkat: 'Ruangan' })
      })
    })

    return list
  }, [rawLokasi])

  // Hitung tingkat otomatis berdasarkan induk terpilih
  const calculatedTingkat = useMemo<'Gedung' | 'Ruangan' | 'Rak'>(() => {
    if (!formLokasiInduk || formLokasiInduk === 'root') return 'Gedung'
    const parent = rawLokasi.find((l) => l.id === formLokasiInduk)
    if (parent?.tingkat === 'Gedung') return 'Ruangan'
    if (parent?.tingkat === 'Ruangan') return 'Rak'
    return 'Gedung'
  }, [formLokasiInduk, rawLokasi])

  // Generate kode lokasi otomatis berdasarkan tingkat (GD01, RG01, RK01)
  const generateAutoKodeLokasi = useCallback(
    (tingkat: 'Gedung' | 'Ruangan' | 'Rak') => {
      const prefix = tingkat === 'Gedung' ? 'GD' : tingkat === 'Ruangan' ? 'RG' : 'RK'
      const regex = new RegExp(`^${prefix}(\\d+)$`, 'i')
      let maxNum = 0
      rawLokasi.forEach((l) => {
        if (l.tingkat === tingkat && l.kode) {
          const match = l.kode.trim().match(regex)
          if (match) {
            const num = parseInt(match[1], 10)
            if (num > maxNum) maxNum = num
          }
        }
      })
      const sameTingkatCount = rawLokasi.filter((l) => l.tingkat === tingkat).length
      const nextNum = Math.max(maxNum, sameTingkatCount) + 1
      return `${prefix}${String(nextNum).padStart(2, '0')}`
    },
    [rawLokasi]
  )

  useEffect(() => {
    if (isLokasiFormOpen && !editingLokasiId) {
      setFormLokasiKode(generateAutoKodeLokasi(calculatedTingkat))
    }
  }, [isLokasiFormOpen, editingLokasiId, calculatedTingkat, generateAutoKodeLokasi])

  // Handler Buka Form Tambah Lokasi Baru
  const handleOpenAddLokasi = () => {
    setEditingLokasiId(null)
    setFormLokasiKode('')
    setFormLokasiNama('')
    setFormLokasiInduk('root')
    setFormRakKapasitasBoks('')
    setFormRakTingkatan('')
    setIsLokasiFormOpen(true)
    tabContentRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  // Handler Buka Form Ubah Lokasi
  const handleOpenEditLokasi = (item: TreeRowItem) => {
    const rawItem = rawLokasi.find((l) => l.id === item.id)
    setEditingLokasiId(item.id)
    setFormLokasiKode(item.kode || '')
    setFormLokasiNama(item.nama)
    setFormLokasiInduk(item.parent_id || 'root')
    const existingCap = rawItem?.kapasitas_boks || rakKapasitasBoksMap[item.id]
    setFormRakKapasitasBoks(existingCap ? String(existingCap) : '')
    setFormRakTingkatan(rawItem?.tingkatan_rak || '')
    setIsLokasiFormOpen(true)
    tabContentRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  // Handle Simpan (Tambah / Ubah) Lokasi
  const handleSaveLokasiSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formLokasiNama.trim()) {
      showToast('error', 'Nama lokasi wajib diisi.')
      return
    }

    const parsedCapBoks = parseInt(formRakKapasitasBoks, 10)
    if (calculatedTingkat === 'Rak' && (Number.isNaN(parsedCapBoks) || parsedCapBoks < 1)) {
      showToast('error', 'Kapasitas maksimal box wajib diisi (minimal 1) untuk tingkat Rak.')
      return
    }

    try {
      setSavingLokasi(true)
      const parentId = formLokasiInduk === 'root' ? null : formLokasiInduk

      if (editingLokasiId) {
        // Mode Ubah
        const res = await fetch(`/api/lokasi/${editingLokasiId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            kode: formLokasiKode.trim() || undefined,
            nama: formLokasiNama.trim(),
            parent_id: parentId,
            ...(calculatedTingkat === 'Rak'
              ? {
                  kapasitas_boks: parsedCapBoks,
                  tingkatan_rak: formRakTingkatan.trim() || null,
                }
              : {}),
          }),
        })
        const json = await res.json()
        if (!res.ok) throw new Error(json.error || 'Gagal mengubah lokasi.')
        if (calculatedTingkat === 'Rak') {
          const nextMap = { ...rakKapasitasBoksMap, [editingLokasiId]: parsedCapBoks }
          setRakKapasitasBoksMap(nextMap)
          try { localStorage.setItem('archiva_rak_kapasitas_boks', JSON.stringify(nextMap)) } catch {}
        }
        showToast('success', `Lokasi "${formLokasiNama}" berhasil diperbarui.`)
      } else {
        // Mode Tambah
        const res = await fetch('/api/lokasi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            kode: formLokasiKode.trim() || undefined,
            nama: formLokasiNama.trim(),
            parent_id: parentId,
            status: 'Aktif',
            ...(calculatedTingkat === 'Rak'
              ? {
                  kapasitas_boks: parsedCapBoks,
                  tingkatan_rak: formRakTingkatan.trim() || null,
                }
              : {}),
          }),
        })
        const json = await res.json()
        if (!res.ok) throw new Error(json.error || 'Gagal menambahkan lokasi.')
        const createdId = json?.data?.id || json?.lokasi?.id
        if (calculatedTingkat === 'Rak' && createdId) {
          const nextMap = { ...rakKapasitasBoksMap, [createdId]: parsedCapBoks }
          setRakKapasitasBoksMap(nextMap)
          try { localStorage.setItem('archiva_rak_kapasitas_boks', JSON.stringify(nextMap)) } catch {}
        }
        showToast('success', `Lokasi "${formLokasiNama}" berhasil ditambahkan ke Master Lokasi.`)
      }

      setIsLokasiFormOpen(false)
      setEditingLokasiId(null)
      await loadData()
    } catch (err: any) {
      showToast('error', err.message || 'Gagal memproses data lokasi.')
    } finally {
      setSavingLokasi(false)
    }
  }

  // Handle Toggle Status Aktif / Nonaktif
  const handleToggleStatusLokasi = async (item: TreeRowItem) => {
    const newStatus = item.status === 'Aktif' ? 'Nonaktif' : 'Aktif'
    try {
      const res = await fetch(`/api/lokasi/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal mengubah status lokasi.')
      showToast(
        'success',
        `Lokasi "${item.nama}" berhasil diubah menjadi ${newStatus}.`
      )
      await loadData()
    } catch (err: any) {
      showToast('error', err.message || 'Gagal mengubah status lokasi.')
    }
  }

  // Handle Hapus Lokasi Permanen
  const handleExecuteDeleteLokasi = async () => {
    if (!deletingLokasi) return
    try {
      setIsDeletingLokasi(true)
      const res = await fetch(`/api/lokasi/${deletingLokasi.id}`, {
        method: 'DELETE',
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal menghapus lokasi.')
      showToast('success', json.message || `Lokasi "${deletingLokasi.nama}" berhasil dihapus.`)
      setDeletingLokasi(null)
      await loadData()
    } catch (err: any) {
      showToast('error', err.message || 'Gagal menghapus lokasi.')
    } finally {
      setIsDeletingLokasi(false)
    }
  }

  const exportMasterExcel = async (jenis: 'lokasi' | 'boks' | 'organisasi' | 'kategori') => {
    try {
      const { default: writeXlsxFile } = await import('write-excel-file/browser')
      const garis = { borderStyle: 'thin' as const, borderColor: '#9CA3AF', wrap: true }
      const makeHead = (cols: { judul: string; lebar: number; tengah?: boolean }[]) =>
        cols.map((k) => ({
          ...garis,
          type: String,
          value: k.judul,
          fontWeight: 'bold' as const,
          backgroundColor: '#DBEAFE',
          align: 'center' as const,
          alignVertical: 'center' as const,
        }))
      const makeRow = (values: (string | number)[], cols: { lebar: number; tengah?: boolean }[]) =>
        values.map((value, c) => {
          const gaya = {
            ...garis,
            align: cols[c].tengah ? ('center' as const) : ('left' as const),
            alignVertical: 'top' as const,
          }
          return typeof value === 'number'
            ? { ...gaya, type: Number, value }
            : { ...gaya, type: String, value }
        })

      const today = new Date().toISOString().slice(0, 10)

      if (jenis === 'lokasi') {
        const cols = [
          { judul: 'No.', lebar: 6, tengah: true },
          { judul: 'Nama Lokasi', lebar: 32 },
          { judul: 'Tingkat', lebar: 14, tengah: true },
          { judul: 'Kode Lokasi', lebar: 18, tengah: true },
          { judul: 'Status', lebar: 22, tengah: true },
          { judul: 'Kapasitas (Box)', lebar: 16, tengah: true },
          { judul: 'Terpakai (Box)', lebar: 16, tengah: true },
          { judul: 'Tersedia (Box)', lebar: 16, tengah: true },
        ]
        const rows = treeRows.map((r, i) => {
          const occ = occupancyMap.get(r.id)
          const st =
            r.approval_status === 'menunggu'
              ? 'Menunggu Approval Atasan'
              : r.approval_status === 'ditolak'
                ? 'Ditolak'
                : r.status
          return makeRow(
            [
              i + 1,
              `${'  '.repeat(r.level)}${r.nama}`,
              r.tingkat,
              r.kode || '-',
              st,
              occ ? occ.totalKapasitas : 0,
              occ ? occ.totalTerisi : 0,
              occ ? Math.max(0, occ.totalKapasitas - occ.totalTerisi) : 0,
            ],
            cols
          )
        })
        await writeXlsxFile([makeHead(cols), ...rows], {
          columns: cols.map((c) => ({ width: c.lebar })),
          sheet: 'Master Lokasi',
          stickyRowsCount: 1,
          orientation: 'landscape',
        }).toFile(`master-lokasi-${today}.xlsx`)
        showToast('success', `Berhasil mengekspor ${treeRows.length} data lokasi ke Excel.`)
        return
      }

      if (jenis === 'boks') {
        const cols = [
          { judul: 'No.', lebar: 6, tengah: true },
          { judul: 'No. Box', lebar: 16, tengah: true },
          { judul: 'Lokasi Rak', lebar: 28 },
          { judul: 'Lembar Terisi', lebar: 16, tengah: true },
          { judul: 'Kapasitas Maks (Lembar)', lebar: 22, tengah: true },
          { judul: 'Kondisi Isi', lebar: 20, tengah: true },
          { judul: 'Status', lebar: 14, tengah: true },
        ]
        const rows = boksList.map((b, i) => {
          const terisi = b.jumlah_lembar_terisi ?? 0
          const maks = b.kapasitas_maks_lembar ?? 500
          const kondisi = b.kondisi_isi || (b.status === 'Penuh' ? 'Penuh' : terisi === 0 ? 'Kosong' : 'Terisi Sebagian')
          return makeRow(
            [i + 1, `BOX-${b.nomor_boks}`, b.rak?.nama || 'Rak Default', terisi, maks, kondisi, b.status || 'Aktif'],
            cols
          )
        })
        await writeXlsxFile([makeHead(cols), ...rows], {
          columns: cols.map((c) => ({ width: c.lebar })),
          sheet: 'Master Box',
          stickyRowsCount: 1,
          orientation: 'landscape',
        }).toFile(`master-box-${today}.xlsx`)
        showToast('success', `Berhasil mengekspor ${boksList.length} data box ke Excel.`)
        return
      }

      if (jenis === 'organisasi') {
        const cols = [
          { judul: 'No.', lebar: 6, tengah: true },
          { judul: 'Nama Unit Organisasi', lebar: 38 },
          { judul: 'Kode Perusahaan', lebar: 18, tengah: true },
          { judul: 'Status', lebar: 14, tengah: true },
        ]
        const rows = organisasiList.map((o, i) =>
          makeRow([i + 1, o.nama, o.kode_perusahaan || '2000', 'Aktif'], cols)
        )
        await writeXlsxFile([makeHead(cols), ...rows], {
          columns: cols.map((c) => ({ width: c.lebar })),
          sheet: 'Master Organisasi',
          stickyRowsCount: 1,
        }).toFile(`master-organisasi-${today}.xlsx`)
        showToast('success', `Berhasil mengekspor ${organisasiList.length} data organisasi ke Excel.`)
        return
      }

      const cols = [
        { judul: 'No.', lebar: 6, tengah: true },
        { judul: 'Kode', lebar: 14, tengah: true },
        { judul: 'Nama Kategori', lebar: 30 },
        { judul: 'Deskripsi', lebar: 40 },
        { judul: 'Status', lebar: 14, tengah: true },
      ]
      const rows = kategoriList.map((k, i) =>
        makeRow([i + 1, k.kode, k.nama, k.deskripsi || '-', k.is_active ? 'Aktif' : 'Nonaktif'], cols)
      )
      await writeXlsxFile([makeHead(cols), ...rows], {
        columns: cols.map((c) => ({ width: c.lebar })),
        sheet: 'Master Kategori',
        stickyRowsCount: 1,
      }).toFile(`master-kategori-${today}.xlsx`)
      showToast('success', `Berhasil mengekspor ${kategoriList.length} data kategori ke Excel.`)
    } catch (err) {
      console.error('Gagal ekspor Excel:', err)
      showToast('error', 'Gagal mengekspor data ke Excel.')
    }
  }

  // Handle Approval Penambahan Lokasi oleh Atasan
  const handleApproveLokasi = async (lok: LokasiItem) => {
    setApprovingLokasiId(lok.id)
    try {
      const res = await fetch(`/api/lokasi/${lok.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aksi: 'setujui_lokasi' }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal menyetujui lokasi.')
      showToast('success', json.message || `Lokasi "${lok.nama}" disetujui dan diaktifkan.`)
      await loadData()
    } catch (err: any) {
      showToast('error', err.message || 'Gagal menyetujui lokasi.')
    } finally {
      setApprovingLokasiId(null)
    }
  }

  const handleRejectLokasiSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!rejectingLokasi) return
    if (!alasanTolakLokasi.trim()) {
      showToast('error', 'Alasan penolakan lokasi wajib diisi.')
      return
    }
    setApprovingLokasiId(rejectingLokasi.id)
    try {
      const res = await fetch(`/api/lokasi/${rejectingLokasi.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aksi: 'tolak_lokasi',
          alasan_penolakan: alasanTolakLokasi.trim(),
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal menolak lokasi.')
      showToast('success', json.message || `Lokasi "${rejectingLokasi.nama}" ditolak.`)
      setRejectingLokasi(null)
      setAlasanTolakLokasi('')
      await loadData()
    } catch (err: any) {
      showToast('error', err.message || 'Gagal menolak lokasi.')
    } finally {
      setApprovingLokasiId(null)
    }
  }

  // Handle Edit Box
  const handleSaveBoks = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingBoks) return

    try {
      setSavingBoks(true)
      const res = await fetch(`/api/boks/${editingBoks.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nomor_boks: editNomorBoks.trim(),
          status: editStatusBoks,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal memperbarui data boks.')

      showToast('success', `Box ${editNomorBoks} berhasil diperbarui.`)
      setEditingBoks(null)
      await loadData()
    } catch (err: any) {
      showToast('error', err.message || 'Gagal menyimpan perubahan boks.')
    } finally {
      setSavingBoks(false)
    }
  }

  // Handle Tambah Organisasi
  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!namaOrgBaru.trim()) {
      showToast('error', 'Nama unit organisasi wajib diisi.')
      return
    }

    try {
      setSavingOrg(true)
      const res = await fetch('/api/master-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tipe: 'organisasi',
          nama: namaOrgBaru.trim(),
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal menambah unit organisasi.')

      showToast('success', `Unit ${namaOrgBaru} berhasil didaftarkan.`)
      setIsAddOrgOpen(false)
      setNamaOrgBaru('')
      await loadData()
    } catch (err: any) {
      showToast('error', err.message || 'Gagal menambah unit organisasi.')
    } finally {
      setSavingOrg(false)
    }
  }

  const filteredTableRows = useMemo(() => {
    const q = lokasiSearch.trim().toLowerCase()
    const hasFilter = q || lokasiFilterTingkat !== 'semua' || lokasiFilterStatus !== 'semua'
    const source = hasFilter ? treeRows : visibleTreeRows
    return source.filter((row) => {
      if (lokasiFilterTingkat !== 'semua' && row.tingkat !== lokasiFilterTingkat) return false
      if (lokasiFilterStatus !== 'semua') {
        if (lokasiFilterStatus === 'menunggu' && row.approval_status !== 'menunggu') return false
        else if (lokasiFilterStatus === 'ditolak' && row.approval_status !== 'ditolak') return false
        else if (
          (lokasiFilterStatus === 'Aktif' || lokasiFilterStatus === 'Nonaktif') &&
          (row.approval_status === 'menunggu' || row.approval_status === 'ditolak' || row.status !== lokasiFilterStatus)
        ) {
          return false
        }
      }
      if (q) {
        const match = row.nama.toLowerCase().includes(q) || (row.kode || '').toLowerCase().includes(q)
        if (!match) return false
      }
      return true
    })
  }, [treeRows, visibleTreeRows, lokasiSearch, lokasiFilterTingkat, lokasiFilterStatus])

  const boksRakOptions = useMemo(() => {
    const map = new Map<string, string>()
    boksList.forEach((b) => {
      if (b.rak_id && b.rak?.nama) map.set(b.rak_id, b.rak.nama)
    })
    return Array.from(map.entries()).map(([id, nama]) => ({ id, nama }))
  }, [boksList])

  const filteredBoksList = useMemo(() => {
    const q = boksSearch.trim().toLowerCase()
    return boksList.filter((b) => {
      if (boksFilterRak !== 'semua' && b.rak_id !== boksFilterRak) return false
      if (boksFilterStatus !== 'semua' && (b.status || 'Aktif') !== boksFilterStatus) return false
      const terisi = b.jumlah_lembar_terisi ?? 0
      const kondisi = b.kondisi_isi || (b.status === 'Penuh' ? 'Penuh' : terisi === 0 ? 'Kosong' : 'Terisi Sebagian')
      if (boksFilterKondisi !== 'semua' && kondisi !== boksFilterKondisi) return false
      if (q) {
        const match =
          `box-${b.nomor_boks}`.toLowerCase().includes(q) ||
          b.nomor_boks.toLowerCase().includes(q) ||
          (b.rak?.nama || '').toLowerCase().includes(q)
        if (!match) return false
      }
      return true
    })
  }, [boksList, boksSearch, boksFilterRak, boksFilterKondisi, boksFilterStatus])

  const isSuperadmin = userRole === 'superadmin'
  const isPic = userRole === 'pic_aktif' || userRole === 'pic_inaktif'
  const isAtasan = userRole === 'atasan_aktif' || userRole === 'atasan_inaktif'
  const pendingLokasiList = useMemo(
    () => rawLokasi.filter((l) => l.approval_status === 'menunggu'),
    [rawLokasi]
  )

  if (checkingAuth) {
    return (
      <AppLayout currentRole={(userRole as any) || 'staff'}>
        <div className="py-24 flex flex-col items-center justify-center gap-3 text-[#6B7185]">
          <Loader2 className="h-8 w-8 animate-spin text-[#1E3A5F]" />
          <p className="text-sm font-medium">Memeriksa hak akses...</p>
        </div>
      </AppLayout>
    )
  }

  if (!['superadmin', 'pic_aktif', 'atasan_aktif', 'pic_inaktif', 'atasan_inaktif'].includes(userRole || '')) {
    return (
      <AppLayout currentRole={(userRole as any) || 'staff'}>
        <div className="max-w-2xl mx-auto py-16 text-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-[#FDECEC] text-[#D64545] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-[#1F2333]">Akses Terbatas</h2>
          <p className="text-sm text-[#64748B] leading-relaxed">
            Halaman Master Data (Organisasi &amp; Kategori oleh Admin; Lokasi &amp; Boks oleh PIC/Atasan) hanya dapat diakses oleh pengguna berwenang.
          </p>
          <button
            type="button"
            onClick={() => router.push('/dashboard')}
            className="px-5 py-2.5 rounded-xl bg-[#1E3A5F] text-white text-xs font-semibold hover:bg-[#152843]"
          >
            Kembali ke Dashboard
          </button>
        </div>
      </AppLayout>
    )
  }

  return (
    <AppLayout currentRole={(userRole as any) || 'staff'}>
      <div className="w-full flex flex-col md:h-[calc(100vh-6.5rem)] lg:h-[calc(100vh-8rem)]">
        {/* Toast Notifikasi */}
        {toast && (
          <div
            className={`fixed top-5 right-5 z-50 flex items-center gap-2.5 rounded-xl px-4 py-3 text-xs font-semibold shadow-lg animate-in slide-in-from-top-2 ${
              toast.type === 'success'
                ? 'bg-[#137333] text-white'
                : 'bg-[#D64545] text-white'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
        )}

        {/* Freeze Header & Tab Navigasi */}
        <div className="shrink-0 sticky top-0 md:top-16 z-20 bg-[#F7F8FC] pt-1 space-y-4">
          {/* Header Modul Master Lokasi */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0284C7] text-white shadow-sm">
                <MapPin className="h-4 w-4 text-white" />
              </span>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-[#1F2333]">
                  {isSuperadmin ? 'Master Data Statis (Admin)' : 'Master Lokasi & Box'}
                </h1>
                <p className="text-xs text-[#6B7185] mt-0.5">
                  {isSuperadmin
                    ? 'Pengelolaan data template statis: Master Organisasi dan Master Kategori Dokumen.'
                    : 'Mengelola struktur master gedung, ruangan, rak, dan boks. Untuk rekomendasi rak saat menyimpan dokumen, gunakan langsung di Daftar Dokumen atau Upload/Penyimpanan.'}
                </p>
              </div>
            </div>
            {!isSuperadmin && (
              <Link
                href="/dokumen"
                className="inline-flex items-center gap-1.5 self-start sm:self-center rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-2 text-xs font-semibold text-[#0369A1] hover:bg-[#E0F2FE] transition-colors shrink-0"
              >
                <span>Rekomendasi Rak di Daftar Dokumen</span>
                <MoveRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>

          {/* Tab Navigasi Master Data (dipisah sesuai peran) */}
          <div className="flex border border-[#ECEEF5] overflow-x-auto bg-white rounded-t-xl px-4 pt-2 shadow-2xs">
          {!isSuperadmin && (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('lokasi')}
                className={`flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === 'lokasi'
                    ? 'border-[#0284C7] text-[#0284C7]'
                    : 'border-transparent text-[#6B7185] hover:text-[#1F2333]'
                }`}
              >
                <MapPin className="h-3.5 w-3.5 text-[#0284C7]" />
                Master Lokasi ({rawLokasi.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('box')}
                className={`flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === 'box'
                    ? 'border-[#0284C7] text-[#0284C7]'
                    : 'border-transparent text-[#6B7185] hover:text-[#1F2333]'
                }`}
              >
                <Archive className="h-3.5 w-3.5 text-[#0284C7]" />
                Master Box ({boksList.length})
              </button>
            </>
          )}
          {isSuperadmin && (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('organisasi')}
                className={`flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === 'organisasi'
                    ? 'border-[#0284C7] text-[#0284C7]'
                    : 'border-transparent text-[#6B7185] hover:text-[#1F2333]'
                }`}
              >
                <Building2 className="h-3.5 w-3.5 text-[#0284C7]" />
                Master Organisasi ({organisasiList.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('kategori')}
                className={`flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === 'kategori'
                    ? 'border-[#0284C7] text-[#0284C7]'
                    : 'border-transparent text-[#6B7185] hover:text-[#1F2333]'
                }`}
              >
                <FolderArchive className="h-3.5 w-3.5 text-[#0284C7]" />
                Master Kategori ({kategoriList.length})
              </button>
            </>
          )}
          </div>
        </div>

        {/* Tab Content */}
        <div
          ref={tabContentRef}
          onScroll={() => {
            if (openLokasiFilter) setOpenLokasiFilter(null)
            if (openBoksFilter) setOpenBoksFilter(null)
          }}
          className="flex-1 min-h-0 overflow-y-auto bg-white rounded-b-xl border border-t-0 border-[#ECEEF5] p-3 sm:p-6 shadow-xs"
        >
          {loading ? (
            <div className="py-24 flex flex-col items-center justify-center gap-3 text-[#6B7185]">
              <Loader2 className="h-8 w-8 animate-spin text-[#1E3A5F]" />
              <p className="text-sm font-medium">Memuat data master...</p>
            </div>
          ) : (
            <>
              {/* TAB 1: MASTER LOKASI (TREE VIEW TABEL & PANEL FORM) */}
              {activeTab === 'lokasi' && (
                <div className="space-y-6">
                  {/* Banner Pengajuan Lokasi Menunggu Approval Atasan */}
                  {pendingLokasiList.length > 0 && (
                    <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="h-4 w-4 text-[#D97706] shrink-0" />
                          <p className="text-xs font-bold text-[#92400E]">
                            {pendingLokasiList.length} Pengajuan Lokasi Baru Menunggu Persetujuan Atasan
                          </p>
                        </div>
                        {!isAtasan && (
                          <span className="text-[11px] font-medium text-[#B45309]">
                            Lokasi baru aktif setelah disetujui Atasan
                          </span>
                        )}
                      </div>
                      <div className="divide-y divide-[#FDE68A]/70 rounded-lg border border-[#FDE68A] bg-white">
                        {pendingLokasiList.map((lok) => (
                          <div
                            key={lok.id}
                            className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-[#1F2333]">{lok.nama}</span>
                                <span className="rounded bg-[#E0F2FE] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#0284C7]">
                                  {lok.tingkat}
                                </span>
                                {lok.kode && (
                                  <span className="font-mono text-[11px] text-[#64748B]">{lok.kode}</span>
                                )}
                              </div>
                              {lok.diajukan_oleh_nama && (
                                <p className="text-[11px] text-[#64748B] mt-0.5">
                                  Diajukan oleh: <span className="font-semibold text-[#1F2333]">{lok.diajukan_oleh_nama}</span>
                                </p>
                              )}
                            </div>
                            {isAtasan ? (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={approvingLokasiId === lok.id}
                                  onClick={() => handleApproveLokasi(lok)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#2F9E5B] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#238148] disabled:opacity-50 cursor-pointer"
                                >
                                  {approvingLokasiId === lok.id ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="h-3 w-3" />
                                  )}
                                  Setujui Lokasi
                                </button>
                                <button
                                  type="button"
                                  disabled={approvingLokasiId === lok.id}
                                  onClick={() => {
                                    setAlasanTolakLokasi('')
                                    setRejectingLokasi(lok)
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#F5C2C2] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#D64545] hover:bg-[#FDECEC] disabled:opacity-50 cursor-pointer"
                                >
                                  <XCircle className="h-3 w-3" />
                                  Tolak
                                </button>
                              </div>
                            ) : (
                              <span className="shrink-0 rounded-full bg-[#FEF3C7] px-2.5 py-1 text-[11px] font-semibold text-[#B45309]">
                                Menunggu Approval Atasan
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Form Panel Tambah / Ubah Lokasi (Card Panel sesuai referensi UI) */}
                  {isLokasiFormOpen && (
                    <div className="rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] p-5 shadow-xs space-y-4 animate-in fade-in duration-150">
                      <div className="flex items-center justify-between border-b border-[#E0F2FE] pb-3">
                        <h3 className="text-sm font-bold text-[#0369A1]">
                          {editingLokasiId ? 'Ubah Data Lokasi' : 'Tambah Lokasi Baru'}
                        </h3>
                        <span className="text-xs font-mono text-[#0284C7] bg-white border border-[#BAE6FD] px-2.5 py-0.5 rounded font-semibold">
                          Tingkat Terpilih: {calculatedTingkat}
                        </span>
                      </div>

                      <form onSubmit={handleSaveLokasiSubmit} className="space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {/* 1. Kode Lokasi */}
                          <div>
                            <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                              Kode Lokasi
                            </label>
                            <input
                              type="text"
                              placeholder="Otomatis: GD01, RG01, RK01"
                              value={formLokasiKode}
                              readOnly={!editingLokasiId}
                              onChange={(e) => setFormLokasiKode(e.target.value)}
                              className={`w-full h-10 px-3.5 text-xs font-mono border border-[#BAE6FD] rounded-lg focus:outline-none focus:border-[#0284C7] text-[#111827] ${
                                !editingLokasiId ? 'bg-[#F1F5F9] cursor-not-allowed' : 'bg-white'
                              }`}
                            />
                            <p className="text-[11px] text-[#64748B] mt-1">
                              Kode dibuat otomatis sesuai tingkatan (<span className="font-mono font-semibold">GD</span> = Gedung, <span className="font-mono font-semibold">RG</span> = Ruangan, <span className="font-mono font-semibold">RK</span> = Rak).
                            </p>
                          </div>

                          {/* 2. Nama Lokasi */}
                          <div>
                            <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                              Nama Lokasi <span className="text-[#D64545]">*</span>
                            </label>
                            <input
                              type="text"
                              required
                              placeholder="Contoh: Gedung A, Ruang Arsip Aktif, Rak 02"
                              value={formLokasiNama}
                              onChange={(e) => setFormLokasiNama(e.target.value)}
                              className="w-full h-10 px-3.5 text-xs bg-white border border-[#BAE6FD] rounded-lg focus:outline-none focus:border-[#0284C7] text-[#111827]"
                            />
                          </div>
                        </div>

                        {/* 3. Lokasi Penempatan (Berada di Dalam) Dropdown Berjenjang */}
                        <div>
                          <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                            Berada di Dalam
                          </label>
                          <select
                            value={formLokasiInduk}
                            onChange={(e) => setFormLokasiInduk(e.target.value)}
                            className="w-full h-10 px-3.5 text-xs bg-white border border-[#BAE6FD] rounded-lg focus:outline-none focus:border-[#0284C7] text-[#111827]"
                          >
                            <option value="root">— Lokasi Utama (Buat Gedung Baru)</option>
                            {parentOptions.map((opt) => {
                              const isOptGudang = opt.label.toLowerCase().includes('gudang')
                              return (
                                <option key={opt.id} value={opt.id}>
                                  {opt.tingkat === 'Gedung'
                                    ? isOptGudang
                                      ? 'Gudang: '
                                      : 'Gedung: '
                                    : 'Ruangan: '}
                                  {opt.label}
                                </option>
                              )
                            })}
                          </select>
                          <p className="text-[11px] text-[#64748B] mt-1">
                            Otomatis membuat <span className="font-semibold text-[#1F2333]">{calculatedTingkat}</span>
                            {formLokasiInduk !== 'root'
                              ? ` di dalam ${parentOptions.find((o) => o.id === formLokasiInduk)?.label || 'lokasi terpilih'}`
                              : ' baru'}.
                          </p>
                        </div>

                        {/* 4. Kapasitas Maksimal Box & Tingkatan Rak (Khusus tingkat Rak) */}
                        {calculatedTingkat === 'Rak' && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                              <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                                Kapasitas Maksimal Box (Rak Pendek / Panjang) <span className="text-[#D64545]">*</span>
                              </label>
                              <div className="flex items-center gap-3">
                                <input
                                  type="number"
                                  required
                                  min={1}
                                  max={500}
                                  placeholder="Contoh: 5"
                                  value={formRakKapasitasBoks}
                                  onChange={(e) => setFormRakKapasitasBoks(e.target.value)}
                                  className="w-32 h-10 px-3.5 text-xs font-mono bg-white border border-[#BAE6FD] rounded-lg focus:outline-none focus:border-[#0284C7] text-[#111827]"
                                />
                                {parseInt(formRakKapasitasBoks, 10) >= 1 && (
                                  <span className="text-xs text-[#0369A1] font-medium">
                                    <strong className="font-mono">{parseInt(formRakKapasitasBoks, 10)} Box</strong> maksimal di rak ini
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-[#64748B] mt-1">
                                Tidak ada kapasitas default — mengikuti jumlah box yang Anda input (baik rak pendek maupun rak panjang).
                              </p>
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                                Tingkatan / Baris Rak (Row / Lantai)
                              </label>
                              <input
                                type="text"
                                placeholder="Contoh: Lantai 1, Lantai 2, Row 1"
                                value={formRakTingkatan}
                                onChange={(e) => setFormRakTingkatan(e.target.value)}
                                className="w-full h-10 px-3.5 text-xs bg-white border border-[#BAE6FD] rounded-lg focus:outline-none focus:border-[#0284C7] text-[#111827]"
                              />
                              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                {['Lantai 1', 'Lantai 2', 'Lantai 3', 'Row 1', 'Row 2'].map((preset) => (
                                  <button
                                    key={preset}
                                    type="button"
                                    onClick={() => setFormRakTingkatan(preset)}
                                    className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                                      formRakTingkatan === preset
                                        ? 'bg-[#0284C7] text-white border-[#0284C7]'
                                        : 'bg-white text-[#475569] border-[#CBD5E1] hover:border-[#0284C7] hover:text-[#0284C7]'
                                    }`}
                                  >
                                    {preset}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Tombol Batal & Simpan */}
                        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E0F2FE]">
                          <button
                            type="button"
                            onClick={() => {
                              setIsLokasiFormOpen(false)
                              setEditingLokasiId(null)
                            }}
                            className="px-4 py-2 text-xs font-semibold text-[#64748B] hover:bg-black/5 rounded-lg transition-colors"
                          >
                            Batal
                          </button>
                          <button
                            type="submit"
                            disabled={savingLokasi}
                            className="inline-flex items-center gap-2 rounded-lg bg-[#0284C7] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#0369A1] disabled:opacity-50 transition-colors"
                          >
                            {savingLokasi && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                            Simpan Lokasi
                          </button>
                        </div>
                      </form>
                    </div>
                  )}

                  {/* Tabel Hierarki Master Lokasi (Pola Referensi Gambar dengan Dropdown Collapsible) */}
                  <div className="overflow-x-auto rounded-xl border border-[#BAE6FD]">
                    {/* Header Toolbar Hierarki Responsif HP & iPad */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3 sm:px-5 py-3 bg-[#F0F9FF] border-b border-[#BAE6FD]">
                      <div className="flex items-center justify-between sm:justify-start gap-2.5 flex-wrap">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-bold text-[#0369A1] uppercase tracking-wider">
                            Hierarki Master Lokasi
                          </span>
                          <span className="text-[11px] text-[#64748B]">
                            ({rawLokasi.length} entri)
                          </span>
                        </div>

                        {/* View Mode Toggle: Tabel (Default) vs Diagram vs Card Denah */}
                        <div className="inline-flex items-center rounded-lg border border-[#BAE6FD] bg-white p-0.5 shadow-2xs">
                          <button
                            type="button"
                            onClick={() => setLokasiViewMode('tabel')}
                            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                              lokasiViewMode === 'tabel'
                                ? 'bg-[#0284C7] text-white shadow-xs'
                                : 'text-[#64748B] hover:text-[#1F2333] hover:bg-[#F0F9FF]'
                            }`}
                            title="Tampilkan tabel hierarki (default)"
                          >
                            <List className="h-3.5 w-3.5" />
                            <span>Tabel</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setLokasiViewMode('diagram')}
                            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                              lokasiViewMode === 'diagram'
                                ? 'bg-[#0284C7] text-white shadow-xs'
                                : 'text-[#64748B] hover:text-[#1F2333] hover:bg-[#F0F9FF]'
                            }`}
                            title="Tampilkan visual diagram bercabang"
                          >
                            <GitFork className="h-3.5 w-3.5" />
                            <span>Diagram</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setLokasiViewMode('card')}
                            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                              lokasiViewMode === 'card'
                                ? 'bg-[#0284C7] text-white shadow-xs'
                                : 'text-[#64748B] hover:text-[#1F2333] hover:bg-[#F0F9FF]'
                            }`}
                            title="Tampilkan denah kartu Gedung > Ruangan > Rak > Box"
                          >
                            <LayoutGrid className="h-3.5 w-3.5" />
                            <span>Card</span>
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-2 flex-wrap">
                        {/* KONTROL DIAGRAM VIEW (FILTER & ZOOM SCALING) */}
                        {lokasiViewMode === 'diagram' && (
                          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                            {/* Filter Fokus Gedung Cepat */}
                            <div className="flex items-center gap-1 bg-white border border-[#BAE6FD] rounded-lg px-2 py-1 text-xs">
                              <Filter className="h-3 w-3 text-[#0284C7] shrink-0" />
                              <select
                                value={selectedGedungFilter}
                                onChange={(e) => setSelectedGedungFilter(e.target.value)}
                                className="bg-transparent text-xs font-semibold text-[#1F2333] focus:outline-none cursor-pointer max-w-[130px] sm:max-w-none truncate"
                              >
                                <option value="all">Semua Lokasi ({nestedLokasiTree.length})</option>
                                {nestedLokasiTree.map((g) => (
                                  <option key={g.id} value={g.id}>
                                    {g.nama}
                                  </option>
                                ))}
                              </select>
                            </div>

                            {/* Tombol Skala / Zoom Controller */}
                            <div className="inline-flex items-center rounded-lg border border-[#BAE6FD] bg-white p-0.5 shadow-2xs">
                              <button
                                type="button"
                                onClick={zoomOutDiagram}
                                className="p-1 text-[#64748B] hover:text-[#0284C7] hover:bg-[#F0F9FF] rounded transition-colors"
                                title="Kecilkan Skala (Zoom Out)"
                              >
                                <ZoomOut className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={resetZoomDiagram}
                                className="px-1.5 sm:px-2 py-0.5 text-[11px] font-mono font-semibold text-[#0369A1] hover:bg-[#E0F2FE] rounded transition-colors"
                                title="Reset Skala Tampilan (85%)"
                              >
                                {diagramScale}%
                              </button>
                              <button
                                type="button"
                                onClick={zoomInDiagram}
                                className="p-1 text-[#64748B] hover:text-[#0284C7] hover:bg-[#F0F9FF] rounded transition-colors"
                                title="Perbesar Skala (Zoom In)"
                              >
                                <ZoomIn className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        )}

                        {lokasiViewMode === 'tabel' && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={expandAllNodes}
                              className="px-2 py-1 text-[11px] font-semibold text-[#0369A1] bg-white border border-[#BAE6FD] rounded-lg hover:bg-[#E0F2FE] transition-colors shadow-2xs"
                              title="Tampilkan seluruh tingkatan Ruangan & Rak"
                            >
                              Buka Semua
                            </button>
                            <button
                              type="button"
                              onClick={collapseAllNodes}
                              className="px-2 py-1 text-[11px] font-semibold text-[#64748B] bg-white border border-[#D5D9E2] rounded-lg hover:bg-[#F4F5FA] transition-colors shadow-2xs"
                              title="Sembunyikan tingkatan anak agar tabel ringkas"
                            >
                              Tutup Semua
                            </button>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => exportMasterExcel('lokasi')}
                          disabled={treeRows.length === 0}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#BBF7D0] bg-white px-2.5 py-1 text-xs font-semibold text-[#15803D] shadow-2xs hover:bg-[#F0FDF4] disabled:opacity-50 transition-colors shrink-0 cursor-pointer"
                          title="Ekspor tabel Master Lokasi ke Excel"
                        >
                          <FileSpreadsheet className="h-3.5 w-3.5" />
                          <span>Ekspor Excel</span>
                        </button>
                        {(isPic || isSuperadmin) && (
                          <button
                            type="button"
                            onClick={handleOpenAddLokasi}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#0284C7] px-2.5 sm:px-3 py-1 text-xs font-semibold text-white shadow-xs hover:bg-[#0369A1] transition-colors shrink-0"
                          >
                            <Plus className="h-3.5 w-3.5 text-white" />
                            <span>Tambah Lokasi</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* KONTEN MODE: DIAGRAM BERCABANG ATAU TABEL HIERARKI */}
                    {lokasiViewMode === 'diagram' ? (
                      /* ================================================================ */
                      /* MODE 1: DIAGRAM POHON BERCABANG KOMPAK, RESPONSIF & ZOOMABLE      */
                      /* Ukuran ringkas, kurva kurung kurawal presisi, collapsible per node */
                      /* ================================================================ */
                      <div
                        id="diagram-canvas-container"
                        className="relative overflow-auto max-h-[720px] p-2.5 sm:p-5 bg-[#F8FAFC] bg-[radial-gradient(#CBD5E1_1px,transparent_1px)] [background-size:16px_16px] rounded-b-xl border border-t-0 border-[#BAE6FD] scroll-smooth"
                      >
                        {/* Baris Tips & Status Zoom */}
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B] mb-3 px-1">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#0369A1]">
                              {displayedNestedLokasiTree.length} Lokasi
                            </span>
                            <span>&bull;</span>
                            <span>Skala: <strong className="font-mono text-[#1F2333]">{diagramScale}%</strong></span>
                            {selectedGedungFilter !== 'all' && (
                              <button
                                type="button"
                                onClick={() => setSelectedGedungFilter('all')}
                                className="text-[10px] text-[#0284C7] underline hover:text-[#0369A1]"
                              >
                                (Reset Filter)
                              </button>
                            )}
                          </div>
                        </div>

                        {displayedNestedLokasiTree.length === 0 ? (
                          <div className="py-16 text-center text-[#8A90A2] bg-white rounded-xl border border-[#ECEEF5]">
                            Belum ada data hierarki lokasi untuk filter terpilih.
                          </div>
                        ) : (
                          /* Inner Canvas dengan Scale Transform untuk Muat Banyak Data */
                          <div
                            style={{
                              transform: diagramScale === 100 ? undefined : `scale(${diagramScale / 100})`,
                              transformOrigin: 'top left',
                              minWidth: '100%',
                            }}
                            className="space-y-4 transition-transform duration-100 ease-out"
                          >
                            {displayedNestedLokasiTree.map((gedung) => {
                              const isGudang =
                                gedung.nama.toLowerCase().includes('gudang') ||
                                gedung.kode === 'LOC-G-INAKTIF'
                              const ruangans = gedung.ruangans || []
                              const totalRuangans = ruangans.length
                              const isGedungCollapsed = collapsedDiagramNodes.has(gedung.id)

                              // Hitung tinggi masing-masing ruangan (memperhatikan rak di dalamnya) agar titik kurva pas di tengah pill
                              const ruangHeights = ruangans.map((r) => {
                                const isRCollapsed = collapsedDiagramNodes.has(r.id)
                                const raksCount = r.raks?.length || 0
                                return isRCollapsed || raksCount === 0 ? 38 : Math.max(raksCount * 32 - 6, 38)
                              })
                              const calculatedHeightRuangans = isGedungCollapsed
                                ? 0
                                : Math.max(
                                    8 +
                                      ruangHeights.reduce((acc, h) => acc + h, 0) +
                                      Math.max(0, ruangans.length - 1) * 10,
                                    50
                                  )

                              return (
                                <div
                                  key={gedung.id}
                                  className="bg-white rounded-xl border border-[#BAE6FD] p-4 sm:p-6 shadow-2xs hover:shadow-sm transition-all w-full min-w-[720px] lg:min-w-[920px]"
                                >
                                  {/* Header Mini Gedung Responsif Mobile & iPad */}
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#F0F9FF] pb-2.5 mb-2 sm:mb-3">
                                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                                      {isGudang ? (
                                        <Warehouse className="h-4 w-4 text-[#D97706] shrink-0" />
                                      ) : (
                                        <Building2 className="h-4 w-4 text-[#0284C7] shrink-0" />
                                      )}
                                      <span className="text-xs font-bold text-[#1F2333] break-words">
                                        {gedung.nama}
                                      </span>
                                      <span className="text-[10px] font-mono text-[#64748B] shrink-0">
                                        ({gedung.kode || '-'})
                                      </span>
                                      <span
                                        className={`text-[9px] px-2 py-0.2 rounded-full font-semibold shrink-0 ${
                                          gedung.status === 'Aktif'
                                            ? 'bg-[#E6F4EA] text-[#137333]'
                                            : 'bg-[#F1F5F9] text-[#64748B]'
                                        }`}
                                      >
                                        {gedung.status || 'Aktif'}
                                      </span>
                                    </div>

                                    <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => handleOpenEditLokasi(gedung as any)}
                                        className="text-[11px] text-[#0284C7] hover:underline font-semibold inline-flex items-center gap-1"
                                      >
                                        <Edit2 className="h-2.5 w-2.5" />
                                        Ubah
                                      </button>
                                    </div>
                                  </div>

                                  {/* Petunjuk Geser Horizontal di Mobile & iPad jika Memiliki Ruangan */}
                                  {totalRuangans > 0 && !isGedungCollapsed && (
                                    <div className="lg:hidden flex items-center justify-start mb-2">
                                      <span className="text-[10px] text-[#0369A1] bg-[#F0F9FF] border border-[#BAE6FD] px-2.5 py-0.5 rounded-full inline-flex items-center gap-1.5 font-medium shadow-2xs">
                                        <MoveRight className="h-3 w-3 text-[#0284C7] shrink-0" />
                                        <span>Geser ke kanan untuk melihat rak</span>
                                      </span>
                                    </div>
                                  )}

                                  {/* Area Diagram Horizontal Kompak - Swipeable & Scrollable di Mobile/iPad */}
                                  <div className="overflow-x-auto pb-3 pt-1 -mx-2 px-2 scrollbar-thin touch-pan-x">
                                    <div className="min-w-max py-1 flex items-center gap-0 pr-12">
                                      {/* 1. Node Induk (Gedung/Gudang): Pill Ramping Persis Gambar Referensi */}
                                      <div className="shrink-0 flex items-center">
                                        <div
                                          className={`relative rounded-full px-4 py-2 shadow-xs flex items-center gap-2 border transition-all hover:scale-[1.01] hover:shadow-md ${
                                            isGudang
                                              ? 'bg-[#D97706] border-[#B45309] text-white'
                                              : 'bg-[#84CC16] border-[#65A30D] text-white'
                                          }`}
                                        >
                                          {isGudang ? (
                                            <Warehouse className="h-3.5 w-3.5 text-white shrink-0" />
                                          ) : (
                                            <Building2 className="h-3.5 w-3.5 text-white shrink-0" />
                                          )}
                                          <span className="text-[11px] font-bold uppercase tracking-wider">
                                            {gedung.nama}
                                          </span>

                                          {/* Toggle Collapse Cabang Gedung */}
                                          {totalRuangans > 0 && (
                                            <button
                                              type="button"
                                              onClick={() => toggleDiagramNode(gedung.id)}
                                              className="text-[9px] bg-black/25 hover:bg-black/40 px-1.5 py-0.2 rounded-full font-mono transition-colors"
                                              title={
                                                isGedungCollapsed
                                                  ? 'Klik untuk membuka cabang ruangan'
                                                  : 'Klik untuk melipat cabang ruangan'
                                              }
                                            >
                                              {isGedungCollapsed
                                                ? `+${totalRuangans} ruangan`
                                                : `${totalRuangans} ruangan`}
                                            </button>
                                          )}

                                          {/* Indikator Okupansi Real-time Gedung */}
                                          {(() => {
                                            const gOcc = occupancyMap.get(gedung.id)
                                            if (!gOcc) return null
                                            return (
                                              <span
                                                className="text-[9px] bg-black/25 text-white px-2 py-0.2 rounded-full font-mono font-medium shrink-0"
                                                title={`Total Okupansi Gedung: ${gOcc.totalTerisi}/${gOcc.totalKapasitas} box (${gOcc.persentase}%) • Sisa ${gOcc.sisaBoks} box`}
                                              >
                                                {gOcc.persentase}% terisi
                                              </span>
                                            )
                                          })()}

                                          {/* Titik Port Keluar Cabang di Kanan */}
                                          {totalRuangans > 0 && !isGedungCollapsed && (
                                            <div
                                              className={`absolute -right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white border-2 ring-1 ring-black/10 shadow-2xs z-10 ${
                                                isGudang ? 'border-[#D97706]' : 'border-[#84CC16]'
                                              }`}
                                            />
                                          )}
                                        </div>
                                      </div>

                                      {/* Jika Gedung Tidak Memiliki Ruangan atau Sedang Dilipat */}
                                      {totalRuangans === 0 ? (
                                        <div className="ml-6 text-[11px] text-[#94A3B8] italic flex items-center gap-1">
                                          <span>(Belum ada ruangan di lokasi ini)</span>
                                        </div>
                                      ) : isGedungCollapsed ? (
                                        <div className="ml-4 text-[10px] text-[#64748B] italic">
                                          &larr; Cabang ruangan dilipat ({totalRuangans} ruangan)
                                        </div>
                                      ) : (
                                        /* Jika Memiliki Ruangan: Render Kurva Cabang ke Kolom Ruangan */
                                        <div className="flex items-center">
                                          {/* Kolom Kurva Kurung Kurawal SVG Antara Gedung & Ruangans */}
                                          <div
                                            className="relative w-14 shrink-0 self-stretch flex items-center justify-center"
                                            style={{ minHeight: `${calculatedHeightRuangans}px` }}
                                          >
                                            <svg
                                              className="w-full h-full overflow-visible pointer-events-none"
                                              viewBox={`0 0 56 ${calculatedHeightRuangans}`}
                                              preserveAspectRatio="none"
                                            >
                                              {ruangans.map((_, idx) => {
                                                const yMid = calculatedHeightRuangans / 2
                                                let yCursor = 4
                                                for (let k = 0; k < idx; k++) {
                                                  yCursor += (ruangHeights[k] || 38) + 10
                                                }
                                                const yChild =
                                                  totalRuangans === 1
                                                    ? yMid
                                                    : yCursor + (ruangHeights[idx] || 38) / 2
                                                return (
                                                  <g key={idx}>
                                                    {/* Kurva kurung kurawal halus */}
                                                    <path
                                                      d={`M 0 ${yMid} H 10 C 26 ${yMid}, 30 ${yChild}, 46 ${yChild} H 56`}
                                                      stroke="#94A3B8"
                                                      strokeWidth="1.65"
                                                      strokeLinecap="round"
                                                      fill="none"
                                                    />
                                                    {/* Dot simpul kecil di titik masuk ruangan */}
                                                    <circle cx="54" cy={yChild} r="2.5" fill="#0284C7" />
                                                  </g>
                                                )
                                              })}
                                              {/* Dot simpul keluar di titik induk */}
                                              <circle
                                                cx="2"
                                                cy={calculatedHeightRuangans / 2}
                                                r="3"
                                                fill={isGudang ? '#D97706' : '#84CC16'}
                                              />
                                            </svg>
                                          </div>

                                          {/* Kolom Ruangans */}
                                          <div className="flex flex-col gap-2.5 py-1 shrink-0">
                                            {ruangans.map((ruangan) => {
                                              const raks = ruangan.raks || []
                                              const totalRaks = raks.length
                                              const isRuanganCollapsed = collapsedDiagramNodes.has(
                                                ruangan.id
                                              )
                                              const heightRaks = Math.max(totalRaks * 30, 36)

                                              return (
                                                <div
                                                  key={ruangan.id}
                                                  className="flex items-center gap-0"
                                                >
                                                  {/* Node Ruangan: Pill Ramping Kapsul Biru */}
                                                  <div className="shrink-0 flex items-center">
                                                    <div className="relative rounded-full px-3.5 py-1.5 bg-[#0284C7] border border-[#0369A1] text-white shadow-2xs flex items-center gap-2 hover:scale-[1.01] transition-all">
                                                      <MapPin className="h-3.5 w-3.5 text-white/90 shrink-0" />
                                                      <span className="text-[11px] font-semibold">
                                                        {ruangan.nama}
                                                      </span>
                                                      <span className="text-[9px] bg-black/20 px-1.5 py-0.2 rounded font-mono font-medium">
                                                        {ruangan.kode}
                                                      </span>

                                                      {/* Indikator Okupansi Ruangan */}
                                                      {(() => {
                                                        const rOcc = occupancyMap.get(ruangan.id)
                                                        if (!rOcc) return null
                                                        return (
                                                          <span
                                                            className="text-[8.5px] bg-black/25 text-white px-1.5 py-0.2 rounded-full font-mono font-medium shrink-0"
                                                            title={`Okupansi Ruangan: ${rOcc.totalTerisi}/${rOcc.totalKapasitas} box (${rOcc.persentase}%) • Sisa ${rOcc.sisaBoks} box`}
                                                          >
                                                            {rOcc.persentase}% terisi
                                                          </span>
                                                        )
                                                      })()}

                                                      {/* Toggle Collapse Cabang Rak */}
                                                      {totalRaks > 0 && (
                                                        <button
                                                          type="button"
                                                          onClick={() => toggleDiagramNode(ruangan.id)}
                                                          className="text-[8.5px] bg-black/25 hover:bg-black/40 px-1.5 py-0.2 rounded-full font-mono transition-colors"
                                                          title={
                                                            isRuanganCollapsed
                                                              ? 'Klik untuk membuka rak'
                                                              : 'Klik untuk melipat rak'
                                                          }
                                                        >
                                                          {isRuanganCollapsed
                                                            ? `+${totalRaks} rak`
                                                            : `${totalRaks} rak`}
                                                        </button>
                                                      )}

                                                      {/* Titik Port Keluar Cabang ke Rak di Kanan */}
                                                      {totalRaks > 0 && !isRuanganCollapsed && (
                                                        <div className="absolute -right-1.5 top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-white border-2 border-[#0284C7] shadow-2xs z-10" />
                                                      )}
                                                    </div>
                                                  </div>

                                                  {/* Jika Ruangan Memiliki Rak & Tidak Dilipat */}
                                                  {totalRaks > 0 && !isRuanganCollapsed && (
                                                    <div className="flex items-center">
                                                      {/* Kurva Kurung Kurawal SVG Antara Ruangan & Raks */}
                                                      <div
                                                        className="relative w-10 shrink-0 self-stretch flex items-center justify-center"
                                                        style={{ minHeight: `${heightRaks}px` }}
                                                      >
                                                        <svg
                                                          className="w-full h-full overflow-visible pointer-events-none"
                                                          viewBox={`0 0 40 ${heightRaks}`}
                                                          preserveAspectRatio="none"
                                                        >
                                                          {raks.map((_, rkIdx) => {
                                                            const yRkMid = heightRaks / 2
                                                            const yRkChild =
                                                              totalRaks === 1
                                                                ? yRkMid
                                                                : (rkIdx + 0.5) *
                                                                  (heightRaks / totalRaks)
                                                            return (
                                                              <g key={rkIdx}>
                                                                <path
                                                                  d={`M 0 ${yRkMid} H 8 C 18 ${yRkMid}, 22 ${yRkChild}, 32 ${yRkChild} H 40`}
                                                                  stroke="#94A3B8"
                                                                  strokeWidth="1.4"
                                                                  strokeLinecap="round"
                                                                  fill="none"
                                                                />
                                                                <circle
                                                                  cx="38"
                                                                  cy={yRkChild}
                                                                  r="2.2"
                                                                  fill="#0369A1"
                                                                />
                                                              </g>
                                                            )
                                                          })}
                                                          <circle
                                                            cx="1.5"
                                                            cy={heightRaks / 2}
                                                            r="2.5"
                                                            fill="#0284C7"
                                                          />
                                                        </svg>
                                                      </div>

                                                      {/* Kolom Raks: Pill Sangat Ramping dengan Indikator Real-time */}
                                                      <div className="flex flex-col gap-1.5 py-0.5">
                                                        {raks.map((rak) => {
                                                          const occ = occupancyMap.get(rak.id)
                                                          const isHighlighted = highlightedRakId === rak.id

                                                          return (
                                                            <div
                                                              key={rak.id}
                                                              id={`rak-node-${rak.id}`}
                                                              className={`rounded-full px-3 py-1 border shadow-2xs flex items-center gap-1.5 transition-all duration-300 ${
                                                                isHighlighted
                                                                  ? 'ring-4 ring-[#1E3A5F] ring-offset-2 scale-110 shadow-md z-10 bg-white font-bold'
                                                                  : 'hover:bg-[#E0F2FE]'
                                                              } ${
                                                                occ?.status === 'hampir_penuh'
                                                                  ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                                                                  : occ?.status === 'penuh'
                                                                  ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                                                                  : 'bg-[#F0F9FF] border-[#BAE6FD] text-[#0369A1]'
                                                              }`}
                                                            >
                                                              {/* Dot Status Okupansi Real-time */}
                                                              <span className="relative flex h-2 w-2 shrink-0">
                                                                {occ?.status === 'hampir_penuh' && (
                                                                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#F59E0B] opacity-75"></span>
                                                                )}
                                                                <span
                                                                  className={`relative inline-flex rounded-full h-2 w-2 ${
                                                                    occ?.dotColor || 'bg-[#10B981]'
                                                                  }`}
                                                                />
                                                              </span>

                                                              <Archive className="h-3 w-3 text-[#0284C7] shrink-0" />
                                                              <span className="text-[10.5px] font-medium whitespace-nowrap">
                                                                {rak.nama}
                                                              </span>
                                                              {rak.tingkatan_rak && (
                                                                <span className="text-[9px] font-semibold text-[#0369A1] bg-[#E0F2FE] border border-[#BAE6FD] px-1.5 py-0.2 rounded shrink-0">
                                                                  {rak.tingkatan_rak}
                                                                </span>
                                                              )}
                                                              <span className="text-[9px] font-mono text-[#64748B] bg-white border border-[#BAE6FD] px-1.5 py-0.2 rounded font-semibold shrink-0">
                                                                {rak.kode}
                                                             </span>
                                                            </div>
                                                          )
                                                        })}
                                                      </div>
                                                    </div>
                                                  )}
                                                </div>
                                              )
                                            })}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    ) : lokasiViewMode === 'card' ? (
                      /* ================================================================ */
                      /* MODE CARD DENAH: GEDUNG -> RUANGAN -> RAK -> BOX BERNOMOR -> ISI */
                      /* ================================================================ */
                      (() => {
                        const CARD_GEDUNG_PAGE_SIZE = 3
                        const CARD_RUANGAN_PAGE_SIZE = 4
                        const CARD_RAK_PAGE_SIZE = 6
                        const q = cardSearch.trim().toLowerCase()

                        const ruanganFilterOpts =
                          cardGedungFilter === 'semua'
                            ? nestedLokasiTree.flatMap((g) => g.ruangans)
                            : (nestedLokasiTree.find((g) => g.id === cardGedungFilter)?.ruangans ?? [])

                        const filteredGedungs = nestedLokasiTree
                          .filter((g) => cardGedungFilter === 'semua' || g.id === cardGedungFilter)
                          .map((gedung) => {
                            const gedungMatch =
                              !q ||
                              gedung.nama.toLowerCase().includes(q) ||
                              (gedung.kode || '').toLowerCase().includes(q)

                            const filteredRuangans = gedung.ruangans
                              .filter((r) => cardRuanganFilter === 'semua' || r.id === cardRuanganFilter)
                              .map((ruangan) => {
                                const ruangMatch =
                                  gedungMatch ||
                                  ruangan.nama.toLowerCase().includes(q) ||
                                  (ruangan.kode || '').toLowerCase().includes(q)

                                const filteredRaks = ruangan.raks.filter((rak) => {
                                  const rakMatch =
                                    ruangMatch ||
                                    rak.nama.toLowerCase().includes(q) ||
                                    (rak.kode || '').toLowerCase().includes(q)
                                  if (!rakMatch) return false

                                  if (cardKapasitasFilter === 'semua') return true
                                  const rakOcc = occupancyMap.get(rak.id)
                                  const kapBoks = rak.kapasitas_boks || rakOcc?.totalKapasitas || 5
                                  const terisi = boksList.filter((b) => b.rak_id === rak.id).length
                                  if (cardKapasitasFilter === 'tersedia') return terisi < kapBoks
                                  if (cardKapasitasFilter === 'terisi') return terisi > 0 && terisi < kapBoks
                                  if (cardKapasitasFilter === 'penuh') return terisi >= kapBoks
                                  return true
                                })

                                return { ...ruangan, raks: filteredRaks }
                              })
                              .filter((r) => r.raks.length > 0 || (!q && cardKapasitasFilter === 'semua'))

                            return { ...gedung, ruangans: filteredRuangans }
                          })
                          .filter((g) => g.ruangans.length > 0 || (!q && cardRuanganFilter === 'semua' && cardKapasitasFilter === 'semua'))

                        const totalGedungPages = Math.max(1, Math.ceil(filteredGedungs.length / CARD_GEDUNG_PAGE_SIZE))
                        const safeGedungPage = Math.min(cardGedungPage, totalGedungPages)
                        const pagedGedungs = filteredGedungs.slice(
                          (safeGedungPage - 1) * CARD_GEDUNG_PAGE_SIZE,
                          safeGedungPage * CARD_GEDUNG_PAGE_SIZE
                        )

                        const hasCardFilter =
                          cardSearch.trim() !== '' ||
                          cardGedungFilter !== 'semua' ||
                          cardRuanganFilter !== 'semua' ||
                          cardKapasitasFilter !== 'semua'

                        return (
                          <div className="p-4 sm:p-5 bg-[#FAFBFD] space-y-4">
                            {/* Bar Filter Mode Card */}
                            <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 rounded-xl border border-[#DCE6F2] bg-white p-3">
                              <div className="relative flex-1 min-w-[200px]">
                                <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-3 top-2.5" />
                                <input
                                  type="text"
                                  value={cardSearch}
                                  onChange={(e) => {
                                    setCardSearch(e.target.value)
                                    setCardGedungPage(1)
                                    setCardRuanganPages({})
                                    setCardRakPages({})
                                  }}
                                  placeholder="Cari gedung, ruangan, rak, atau kode..."
                                  className="w-full h-8.5 pl-8 pr-3 text-xs bg-[#FAFBFD] border border-[#CBD7E3] rounded-lg focus:outline-none focus:border-[#0284C7]"
                                />
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <select
                                  value={cardGedungFilter}
                                  onChange={(e) => {
                                    setCardGedungFilter(e.target.value)
                                    setCardRuanganFilter('semua')
                                    setCardGedungPage(1)
                                    setCardRuanganPages({})
                                    setCardRakPages({})
                                  }}
                                  className="h-8.5 px-2.5 text-xs bg-white border border-[#CBD7E3] rounded-lg text-[#1F2333]"
                                >
                                  <option value="semua">Semua Gedung</option>
                                  {nestedLokasiTree.map((g) => (
                                    <option key={g.id} value={g.id}>
                                      {g.nama}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  value={cardRuanganFilter}
                                  onChange={(e) => {
                                    setCardRuanganFilter(e.target.value)
                                    setCardGedungPage(1)
                                    setCardRuanganPages({})
                                    setCardRakPages({})
                                  }}
                                  className="h-8.5 px-2.5 text-xs bg-white border border-[#CBD7E3] rounded-lg text-[#1F2333]"
                                >
                                  <option value="semua">Semua Ruangan</option>
                                  {ruanganFilterOpts.map((r) => (
                                    <option key={r.id} value={r.id}>
                                      {r.nama}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  value={cardKapasitasFilter}
                                  onChange={(e) => {
                                    setCardKapasitasFilter(e.target.value as 'semua' | 'tersedia' | 'terisi' | 'penuh')
                                    setCardGedungPage(1)
                                    setCardRuanganPages({})
                                    setCardRakPages({})
                                  }}
                                  className="h-8.5 px-2.5 text-xs bg-white border border-[#CBD7E3] rounded-lg text-[#1F2333]"
                                >
                                  <option value="semua">Semua Kapasitas</option>
                                  <option value="tersedia">Masih Tersedia</option>
                                  <option value="terisi">Terisi Sebagian</option>
                                  <option value="penuh">Sudah Penuh</option>
                                </select>
                                {hasCardFilter && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCardSearch('')
                                      setCardGedungFilter('semua')
                                      setCardRuanganFilter('semua')
                                      setCardKapasitasFilter('semua')
                                      setCardGedungPage(1)
                                      setCardRuanganPages({})
                                      setCardRakPages({})
                                    }}
                                    className="h-8.5 px-3 text-xs font-semibold text-[#475569] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-lg cursor-pointer"
                                  >
                                    Reset
                                  </button>
                                )}
                              </div>
                            </div>

                            {pagedGedungs.length === 0 ? (
                              <p className="py-10 text-center text-xs text-[#6B7185]">
                                Tidak ada lokasi yang sesuai dengan filter saat ini.
                              </p>
                            ) : (
                              pagedGedungs.map((gedung) => {
                                const gedungOcc = occupancyMap.get(gedung.id)
                                const totalRuanganPages = Math.max(1, Math.ceil(gedung.ruangans.length / CARD_RUANGAN_PAGE_SIZE))
                                const curRuanganPage = Math.min(cardRuanganPages[gedung.id] || 1, totalRuanganPages)
                                const pagedRuangans = gedung.ruangans.slice(
                                  (curRuanganPage - 1) * CARD_RUANGAN_PAGE_SIZE,
                                  curRuanganPage * CARD_RUANGAN_PAGE_SIZE
                                )

                                return (
                                  <div key={gedung.id} className="rounded-xl border border-[#DCE6F2] bg-white p-4 space-y-4 shadow-2xs">
                                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECEEF5] pb-2.5">
                                      <div className="flex items-center gap-2">
                                        <Building2 className="h-4 w-4 text-[#0284C7]" />
                                        <span className="text-sm font-bold text-[#1F2333]">{gedung.nama}</span>
                                        <span className="font-mono text-[11px] text-[#64748B] bg-[#F1F5F9] px-2 py-0.5 rounded">
                                          {gedung.kode}
                                        </span>
                                      </div>
                                      <div className="flex flex-wrap items-center gap-2">
                                        {gedungOcc && (
                                          <span className="text-xs font-semibold text-[#0284C7]">
                                            {gedungOcc.totalTerisi} / {gedungOcc.totalKapasitas} box • Tersedia {Math.max(0, gedungOcc.totalKapasitas - gedungOcc.totalTerisi)} box
                                          </span>
                                        )}
                                        {totalRuanganPages > 1 && (
                                          <div className="inline-flex items-center gap-1.5 pl-2 border-l border-[#CBD7E3]">
                                            <button
                                              type="button"
                                              disabled={curRuanganPage <= 1}
                                              onClick={() =>
                                                setCardRuanganPages((prev) => ({ ...prev, [gedung.id]: Math.max(1, curRuanganPage - 1) }))
                                              }
                                              className="rounded-md border border-[#CBD7E3] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#475569] hover:bg-[#F1F5F9] disabled:opacity-40 cursor-pointer"
                                            >
                                              Sebelumnya
                                            </button>
                                            <span className="text-[11px] font-mono text-[#64748B]">
                                              {curRuanganPage}/{totalRuanganPages}
                                            </span>
                                            <button
                                              type="button"
                                              disabled={curRuanganPage >= totalRuanganPages}
                                              onClick={() =>
                                                setCardRuanganPages((prev) => ({
                                                  ...prev,
                                                  [gedung.id]: Math.min(totalRuanganPages, curRuanganPage + 1),
                                                }))
                                              }
                                              className="rounded-md border border-[#CBD7E3] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#475569] hover:bg-[#F1F5F9] disabled:opacity-40 cursor-pointer"
                                            >
                                              Berikutnya
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    </div>

                                    {pagedRuangans.length === 0 ? (
                                      <p className="text-xs text-[#94A3B8] italic">Belum ada ruangan di gedung ini.</p>
                                    ) : (
                                      <div className="space-y-3">
                                        {pagedRuangans.map((ruangan) => {
                                          const ruangOcc = occupancyMap.get(ruangan.id)
                                          const totalRakPages = Math.max(1, Math.ceil(ruangan.raks.length / CARD_RAK_PAGE_SIZE))
                                          const curRakPage = Math.min(cardRakPages[ruangan.id] || 1, totalRakPages)
                                          const pagedRaks = ruangan.raks.slice(
                                            (curRakPage - 1) * CARD_RAK_PAGE_SIZE,
                                            curRakPage * CARD_RAK_PAGE_SIZE
                                          )

                                          return (
                                            <div key={ruangan.id} className="rounded-lg border border-[#ECEEF5] bg-[#F8FAFC] p-3.5 space-y-3">
                                              <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                  <Warehouse className="h-3.5 w-3.5 text-[#0369A1]" />
                                                  <span className="text-xs font-bold text-[#1F2333]">{ruangan.nama}</span>
                                                  <span className="font-mono text-[10px] text-[#64748B]">{ruangan.kode}</span>
                                                </div>
                                                <div className="flex flex-wrap items-center gap-2">
                                                  {ruangOcc && (
                                                    <span className="text-[11px] font-semibold text-[#475569]">
                                                      {ruangOcc.totalTerisi} / {ruangOcc.totalKapasitas} box (Tersedia {Math.max(0, ruangOcc.totalKapasitas - ruangOcc.totalTerisi)} box)
                                                    </span>
                                                  )}
                                                  {totalRakPages > 1 && (
                                                    <div className="inline-flex items-center gap-1.5 pl-2 border-l border-[#CBD7E3]">
                                                      <button
                                                        type="button"
                                                        disabled={curRakPage <= 1}
                                                        onClick={() =>
                                                          setCardRakPages((prev) => ({ ...prev, [ruangan.id]: Math.max(1, curRakPage - 1) }))
                                                        }
                                                        className="rounded-md border border-[#CBD7E3] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#475569] hover:bg-[#F1F5F9] disabled:opacity-40 cursor-pointer"
                                                      >
                                                        Sebelumnya
                                                      </button>
                                                      <span className="text-[11px] font-mono text-[#64748B]">
                                                        {curRakPage}/{totalRakPages}
                                                      </span>
                                                      <button
                                                        type="button"
                                                        disabled={curRakPage >= totalRakPages}
                                                        onClick={() =>
                                                          setCardRakPages((prev) => ({
                                                            ...prev,
                                                            [ruangan.id]: Math.min(totalRakPages, curRakPage + 1),
                                                          }))
                                                        }
                                                        className="rounded-md border border-[#CBD7E3] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#475569] hover:bg-[#F1F5F9] disabled:opacity-40 cursor-pointer"
                                                      >
                                                        Berikutnya
                                                      </button>
                                                    </div>
                                                  )}
                                                </div>
                                              </div>

                                              {pagedRaks.length === 0 ? (
                                                <p className="text-[11px] text-[#94A3B8] italic">Belum ada rak di ruangan ini.</p>
                                              ) : (
                                                <>
                                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                                    {pagedRaks.map((rak) => {
                                                      const rakOcc = occupancyMap.get(rak.id)
                                                      const kapBoks = rak.kapasitas_boks || rakOcc?.totalKapasitas || 5
                                                      const rakBoxes = boksList
                                                        .filter((b) => b.rak_id === rak.id)
                                                        .sort((a, b) => Number(a.nomor_boks) - Number(b.nomor_boks))
                                                      const isExpanded = expandedCardRakIds.has(rak.id)
                                                      const totalSlots = Math.max(kapBoks, rakBoxes.length)

                                                      return (
                                                        <div key={rak.id} className="rounded-xl border border-[#BAE6FD] bg-white overflow-hidden">
                                                          <button
                                                            type="button"
                                                            onClick={() =>
                                                              setExpandedCardRakIds((prev) => {
                                                                const next = new Set(prev)
                                                                if (next.has(rak.id)) next.delete(rak.id)
                                                                else next.add(rak.id)
                                                                return next
                                                              })
                                                            }
                                                            className="w-full p-3 flex items-center justify-between gap-2 text-left hover:bg-[#F0F9FF] transition-colors cursor-pointer"
                                                          >
                                                            <div className="min-w-0">
                                                              <div className="flex items-center gap-2 flex-wrap">
                                                                <Archive className="h-3.5 w-3.5 text-[#0284C7] shrink-0" />
                                                                <span className="text-xs font-bold text-[#1F2333] truncate">{rak.nama}</span>
                                                                {rak.tingkatan_rak && (
                                                                  <span className="text-[10px] font-semibold text-[#0369A1] bg-[#E0F2FE] border border-[#BAE6FD] px-1.5 py-0.5 rounded">
                                                                    {rak.tingkatan_rak}
                                                                  </span>
                                                                )}
                                                                <span className="font-mono text-[10px] text-[#64748B]">{rak.kode}</span>
                                                              </div>
                                                              <p className="text-[11px] text-[#64748B] mt-0.5">
                                                                {rakBoxes.length} / {kapBoks} box • Tersedia {Math.max(0, kapBoks - rakBoxes.length)} box
                                                              </p>
                                                            </div>
                                                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0284C7] shrink-0">
                                                              {isExpanded ? 'Tutup Box' : 'Lihat Box'}
                                                              {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                                                            </span>
                                                          </button>

                                                          {isExpanded && (
                                                            <div className="border-t border-[#E0F2FE] bg-[#FAFBFD] p-3">
                                                              <p className="text-[10px] font-semibold text-[#64748B] mb-2">
                                                                Klik kotak Box untuk melihat daftar dokumen di dalamnya:
                                                              </p>
                                                              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                                                                {Array.from({ length: totalSlots }).map((_, slotIdx) => {
                                                                  const boks = rakBoxes[slotIdx]
                                                                  const nomorLabel = boks ? boks.nomor_boks : String(slotIdx + 1).padStart(2, '0')
                                                                  if (!boks) {
                                                                    return (
                                                                      <div
                                                                        key={`empty-${rak.id}-${slotIdx}`}
                                                                        className="rounded-lg border border-dashed border-[#CBD5E1] bg-white p-2 text-center text-[10px] text-[#94A3B8]"
                                                                      >
                                                                        <p className="font-mono font-bold">#{nomorLabel}</p>
                                                                        <p className="mt-0.5">Kosong</p>
                                                                      </div>
                                                                    )
                                                                  }
                                                                  const terisi = boks.jumlah_lembar_terisi ?? 0
                                                                  const maks = boks.kapasitas_maks_lembar ?? 500
                                                                  const isPenuh = boks.status === 'Penuh' || terisi >= maks
                                                                  return (
                                                                    <button
                                                                      key={boks.id}
                                                                      type="button"
                                                                      onClick={() => handleOpenDetailBoks(boks)}
                                                                      className={`rounded-lg border p-2 text-center transition-all hover:shadow-xs cursor-pointer ${
                                                                        isPenuh
                                                                          ? 'border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B] hover:bg-[#FEE2E2]'
                                                                          : terisi > 0
                                                                            ? 'border-[#7DD3FC] bg-[#F0F9FF] text-[#0369A1] hover:bg-[#E0F2FE]'
                                                                            : 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534] hover:bg-[#DCFCE7]'
                                                                      }`}
                                                                      title={`BOX-${boks.nomor_boks}: ${terisi}/${maks} lembar. Klik untuk lihat isi dokumen.`}
                                                                    >
                                                                      <p className="font-mono text-[11px] font-bold">BOX-{boks.nomor_boks}</p>
                                                                      <p className="text-[10px] mt-0.5">{terisi}/{maks} lbr</p>
                                                                    </button>
                                                                  )
                                                                })}
                                                              </div>
                                                            </div>
                                                          )}
                                                        </div>
                                                      )
                                                    })}
                                                  </div>
                                                </>
                                              )}
                                            </div>
                                          )
                                        })}

                                      </div>
                                    )}
                                  </div>
                                )
                              })
                            )}

                            {totalGedungPages > 1 && (
                              <div className="flex items-center justify-between rounded-xl border border-[#DCE6F2] bg-white px-4 py-2.5 text-xs text-[#64748B]">
                                <span>
                                  Gedung Halaman <strong className="text-[#1F2333]">{safeGedungPage}</strong> dari {totalGedungPages} ({filteredGedungs.length} gedung)
                                </span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={safeGedungPage <= 1}
                                    onClick={() => setCardGedungPage((p) => Math.max(1, p - 1))}
                                    className="rounded-lg border border-[#CBD7E3] bg-white px-3 py-1.5 text-xs font-semibold text-[#475569] hover:bg-[#F1F5F9] disabled:opacity-40 cursor-pointer"
                                  >
                                    Sebelumnya
                                  </button>
                                  <button
                                    type="button"
                                    disabled={safeGedungPage >= totalGedungPages}
                                    onClick={() => setCardGedungPage((p) => Math.min(totalGedungPages, p + 1))}
                                    className="rounded-lg border border-[#CBD7E3] bg-white px-3 py-1.5 text-xs font-semibold text-[#475569] hover:bg-[#F1F5F9] disabled:opacity-40 cursor-pointer"
                                  >
                                    Berikutnya
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )
                      })()
                    ) : (
                      /* ================================================================ */
                      /* MODE 2: TABEL HIERARKI DENGAN KURVA CABANG HALUS KURUNG KURAWAL */
                      /* ================================================================ */
                      <div className="bg-white">
                        {/* Pencarian & Reset Filter di dalam Tabel Lokasi */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 border-b border-[#ECEEF5] bg-[#FAFBFD]">
                          <div className="relative flex-1">
                            <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-3 top-2.5" />
                            <input
                              type="text"
                              value={lokasiSearch}
                              onChange={(e) => setLokasiSearch(e.target.value)}
                              placeholder="Cari nama lokasi atau kode lokasi..."
                              className="w-full h-8.5 pl-8 pr-8 text-xs bg-white border border-[#DCE6F2] rounded-lg focus:outline-none focus:border-[#0284C7]"
                            />
                            {lokasiSearch && (
                              <button
                                type="button"
                                onClick={() => setLokasiSearch('')}
                                className="absolute right-2.5 top-2 text-[#94A3B8] hover:text-[#1F2333]"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                          {(lokasiSearch || lokasiFilterTingkat !== 'semua' || lokasiFilterStatus !== 'semua') && (
                            <button
                              type="button"
                              onClick={() => {
                                setLokasiSearch('')
                                setLokasiFilterTingkat('semua')
                                setLokasiFilterStatus('semua')
                                setOpenLokasiFilter(null)
                              }}
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-1.5 text-xs font-semibold text-[#0284C7] hover:bg-[#E0F2FE] cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                              Reset Filter ({filteredTableRows.length}/{treeRows.length})
                            </button>
                          )}
                        </div>

                        <div className="max-h-[60vh] overflow-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="sticky top-0 z-10 bg-[#F8FAFC] text-[11px] font-semibold text-[#475569] uppercase border-b border-[#BAE6FD] shadow-[0_1px_0_#BAE6FD]">
                              <tr>
                                <th className="w-12 px-3 py-3 text-center whitespace-nowrap">No</th>
                                <th className="px-4 py-3 whitespace-nowrap">
                                  <button
                                    type="button"
                                    data-lokasi-filter-btn="true"
                                    onClick={(e) => toggleLokasiFilter('tingkat', e)}
                                    className="inline-flex items-center gap-1.5 hover:text-[#0284C7] cursor-pointer"
                                    title="Filter tingkat lokasi"
                                  >
                                    <span>Nama / Hierarki</span>
                                    <Filter className={`h-3 w-3 ${lokasiFilterTingkat !== 'semua' ? 'text-[#0284C7] fill-[#0284C7]/20' : 'text-[#94A3B8]'}`} />
                                  </button>
                                </th>
                                <th className="px-4 py-3 font-mono whitespace-nowrap">Kode</th>
                                <th className="px-4 py-3 whitespace-nowrap">
                                  <button
                                    type="button"
                                    data-lokasi-filter-btn="true"
                                    onClick={(e) => toggleLokasiFilter('status', e)}
                                    className="inline-flex items-center gap-1.5 hover:text-[#0284C7] cursor-pointer"
                                    title="Filter status lokasi"
                                  >
                                    <span>Status</span>
                                    <Filter className={`h-3 w-3 ${lokasiFilterStatus !== 'semua' ? 'text-[#0284C7] fill-[#0284C7]/20' : 'text-[#94A3B8]'}`} />
                                  </button>
                                </th>
                                <th className="px-4 py-3 whitespace-nowrap">Kapasitas &amp; Okupansi</th>
                                <th className="px-4 py-3 text-right whitespace-nowrap">Tindakan</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#ECEEF5]">
                              {filteredTableRows.length === 0 ? (
                                <tr>
                                  <td colSpan={6} className="py-8 text-center text-[#8A90A2]">
                                    Belum ada data hierarki lokasi yang cocok.
                                  </td>
                                </tr>
                              ) : (
                                filteredTableRows.map((row, rowIdx) => {
                                  const isCollapsed = collapsedNodes.has(row.id)
                                  const isGudang =
                                    row.nama.toLowerCase().includes('gudang') ||
                                    row.kode === 'LOC-G-INAKTIF'
                                  const displayTingkat = isGudang ? 'Gudang' : row.tingkat
                                  const occ = occupancyMap.get(row.id)

                                  const isHighlighted = highlightedRakId === row.id

                                  return (
                                    <tr
                                      key={row.id}
                                      id={`rak-table-row-${row.id}`}
                                      className={`transition-colors duration-300 ${
                                        isHighlighted
                                          ? 'bg-[#EAF5FD] ring-2 ring-[#1E3A5F]'
                                          : 'hover:bg-[#F8FAFC]'
                                      }`}
                                    >
                                      <td className="px-3 py-3.5 text-center font-mono text-xs font-semibold text-[#64748B]">
                                        {rowIdx + 1}
                                      </td>
                                      {/* Nama / Hierarki */}
                                      <td className="px-4 py-3.5 whitespace-nowrap text-[#1F2333]">
                                    <div className="flex items-center gap-1.5">
                                      {/* Diagram Garis Percabangan Kurva Halus (Mindmap Bracket Curve) */}
                                      {row.level > 0 && (
                                        <div className="flex items-center shrink-0 select-none mr-0.5">
                                          {/* Garis vertikal pemandu dari tingkat atas (jika level 2 / Rak) */}
                                          {Array.from({ length: row.level - 1 }).map((_, idx) => (
                                            <div
                                              key={idx}
                                              className="w-5 h-7 flex items-center justify-center shrink-0"
                                            >
                                              <div className="w-[1.5px] h-full bg-[#CBD5E1]" />
                                            </div>
                                          ))}

                                          {/* Kurva Cabang Halus Kurung Kurawal (Smooth Bracket Curve) */}
                                          <div className="relative w-7 h-7 flex items-center shrink-0">
                                            <svg
                                              className="w-7 h-7 overflow-visible"
                                              viewBox="0 0 28 28"
                                              fill="none"
                                              xmlns="http://www.w3.org/2000/svg"
                                            >
                                              <path
                                                d="M 4 0 C 4 10, 10 14, 22 14 H 26"
                                                stroke="#94A3B8"
                                                strokeWidth="1.75"
                                                strokeLinecap="round"
                                              />
                                              <circle cx="26" cy="14" r="2.5" fill="#0284C7" />
                                            </svg>
                                          </div>
                                        </div>
                                      )}

                                      {/* Tombol Chevron Dropdown (jika memiliki turunan) atau Spacer sejajar */}
                                      {row.hasChildren ? (
                                        <button
                                          type="button"
                                          onClick={() => toggleNode(row.id)}
                                          className="p-1 text-[#0284C7] hover:bg-[#E0F2FE] rounded transition-colors shrink-0"
                                          title={
                                            isCollapsed
                                              ? 'Klik untuk membuka turunan'
                                              : 'Klik untuk menutup turunan'
                                          }
                                        >
                                          {isCollapsed ? (
                                            <ChevronRight className="h-4 w-4 text-[#64748B]" />
                                          ) : (
                                            <ChevronDown className="h-4 w-4 text-[#0284C7]" />
                                          )}
                                        </button>
                                      ) : row.level === 0 ? (
                                        <div className="w-6 shrink-0" />
                                      ) : null}

                                      {/* Ikon Tingkat Lokasi */}
                                      {row.level === 0 ? (
                                        isGudang ? (
                                          <Warehouse className="h-4 w-4 text-[#D97706] shrink-0" />
                                        ) : (
                                          <Building2 className="h-4 w-4 text-[#0284C7] shrink-0" />
                                        )
                                      ) : row.level === 1 ? (
                                        <MapPin className="h-3.5 w-3.5 text-[#0369A1] shrink-0" />
                                      ) : (
                                        <Archive className="h-3.5 w-3.5 text-[#64748B] shrink-0" />
                                      )}

                                      {/* Nama Lokasi */}
                                      <span
                                        onClick={() => row.hasChildren && toggleNode(row.id)}
                                        className={`${
                                          row.hasChildren ? 'cursor-pointer hover:underline' : ''
                                        } ${
                                          row.level === 0
                                            ? isGudang
                                              ? 'font-bold text-[13px] text-[#B45309]'
                                              : 'font-bold text-[13px] text-[#0369A1]'
                                            : row.level === 1
                                            ? 'font-semibold text-xs text-[#1F2333]'
                                            : 'font-medium text-xs text-[#475569]'
                                        }`}
                                      >
                                        {row.nama}
                                      </span>

                                      {/* Tingkat Pill (Gudang, Gedung, Ruangan, Rak) */}
                                      <span
                                        className={`text-[10px] px-1.5 py-0.2 rounded font-mono font-semibold ${
                                          isGudang
                                            ? 'text-[#B45309] bg-[#FEF3C7] border border-[#FDE68A]'
                                            : 'text-[#0284C7] bg-[#E0F2FE] border border-[#BAE6FD]'
                                        }`}
                                      >
                                        {displayTingkat}
                                      </span>

                                      {row.tingkat === 'Rak' && row.tingkatan_rak && (
                                        <span className="inline-flex items-center whitespace-nowrap text-[10px] px-2 py-0.5 rounded-md font-semibold bg-[#F1F5F9] text-[#334155] border border-[#CBD5E1]">
                                          {row.tingkatan_rak}
                                        </span>
                                      )}

                                      {/* Counter badge turunan jika punya anak (memanjang ke samping, bukan lingkaran) */}
                                      {row.hasChildren && (
                                        <button
                                          type="button"
                                          onClick={() => toggleNode(row.id)}
                                          className={`inline-flex items-center gap-1 whitespace-nowrap text-[10px] px-2 py-0.5 rounded-md font-medium transition-colors ${
                                            isCollapsed
                                              ? 'bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A] hover:bg-[#FDE68A]'
                                              : isGudang
                                              ? 'bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A] hover:bg-[#FDE68A]'
                                              : 'bg-[#F0F9FF] text-[#0369A1] border border-[#BAE6FD] hover:bg-[#E0F2FE]'
                                          }`}
                                          title={`${row.childCount} ${
                                            row.tingkat === 'Gedung' ? 'ruangan' : 'rak'
                                          } di dalamnya. Klik untuk toggle dropdown.`}
                                        >
                                          <span>
                                            {row.childCount} {row.tingkat === 'Gedung' ? 'ruangan' : 'rak'}
                                          </span>
                                          {isCollapsed && (
                                            <span className="text-[9px] font-bold uppercase">
                                              &bull; tertutup
                                            </span>
                                          )}
                                        </button>
                                      )}
                                    </div>
                                  </td>

                                  {/* Kode Lokasi */}
                                  <td className="px-4 py-3.5 whitespace-nowrap font-mono text-xs text-[#475569]">
                                    {row.kode || '-'}
                                  </td>

                                  {/* Status Badge */}
                                  <td className="px-4 py-3.5 whitespace-nowrap">
                                    {row.approval_status === 'menunggu' ? (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] border border-[#FDE68A] px-2.5 py-0.5 text-[11px] font-semibold text-[#B45309]">
                                        Menunggu Approval Atasan
                                      </span>
                                    ) : row.approval_status === 'ditolak' ? (
                                      <span
                                        className="inline-flex items-center gap-1 rounded-full bg-[#FDECEC] border border-[#F5C2C2] px-2.5 py-0.5 text-[11px] font-semibold text-[#D64545]"
                                        title={row.alasan_penolakan || 'Ditolak Atasan'}
                                      >
                                        Ditolak
                                      </span>
                                    ) : (
                                      <span
                                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                          row.status === 'Aktif'
                                            ? 'bg-[#E6F4EA] text-[#137333]'
                                            : 'bg-[#F1F5F9] text-[#64748B]'
                                        }`}
                                      >
                                        <span
                                          className={`h-1.5 w-1.5 rounded-full ${
                                            row.status === 'Aktif' ? 'bg-[#137333]' : 'bg-[#64748B]'
                                          }`}
                                        />
                                        {row.status}
                                      </span>
                                    )}
                                  </td>

                                  {/* Kapasitas & Okupansi Real-Time (memanjang ke samping) */}
                                  <td className="px-4 py-3.5 whitespace-nowrap">
                                    {occ ? (
                                      <div className="flex flex-col gap-1 min-w-[190px]">
                                        <div className="flex items-center justify-between text-[11px] gap-3 whitespace-nowrap">
                                          <span className="font-semibold text-[#1F2333] font-mono whitespace-nowrap">
                                            {occ.totalTerisi} / {occ.totalKapasitas} box
                                          </span>
                                          <span className="text-[10px] font-semibold text-[#0284C7] whitespace-nowrap">
                                            Tersedia {Math.max(0, occ.totalKapasitas - occ.totalTerisi)} box
                                          </span>
                                        </div>

                                        {/* Bar Okupansi Mini */}
                                        <div className="w-full h-1.5 bg-[#E2E8F0] rounded-full overflow-hidden">
                                          <div
                                            className={`h-full rounded-full transition-all duration-300 ${
                                              occ.status === 'penuh'
                                                ? 'bg-[#DC2626]'
                                                : occ.status === 'hampir_penuh'
                                                ? 'bg-[#D97706]'
                                                : 'bg-[#10B981]'
                                            }`}
                                            style={{ width: `${occ.persentase}%` }}
                                          />
                                        </div>
                                      </div>
                                    ) : (
                                      <span className="text-xs text-[#94A3B8]">-</span>
                                    )}
                                  </td>

                                  {/* Aksi: Approval Atasan atau Ubah/Nonaktifkan/Hapus PIC */}
                                  <td className="px-5 py-3.5 text-right">
                                    <div className="inline-flex items-center gap-1.5">
                                      {isAtasan && row.approval_status === 'menunggu' && (
                                        <>
                                          <button
                                            type="button"
                                            disabled={approvingLokasiId === row.id}
                                            onClick={() => handleApproveLokasi(row)}
                                            className="inline-flex items-center gap-1 rounded-lg bg-[#2F9E5B] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#238148] disabled:opacity-50"
                                          >
                                            <CheckCircle2 className="h-3 w-3" />
                                            Setujui
                                          </button>
                                          <button
                                            type="button"
                                            disabled={approvingLokasiId === row.id}
                                            onClick={() => {
                                              setAlasanTolakLokasi('')
                                              setRejectingLokasi(row)
                                            }}
                                            className="inline-flex items-center gap-1 rounded-lg border border-[#F5C2C2] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#D64545] hover:bg-[#FDECEC] disabled:opacity-50"
                                          >
                                            <XCircle className="h-3 w-3" />
                                            Tolak
                                          </button>
                                        </>
                                      )}
                                      {isAtasan && row.approval_status !== 'menunggu' && (
                                        <span className="text-[11px] text-[#94A3B8]">View Only</span>
                                      )}
                                      {(isPic || isSuperadmin) && (
                                        <>
                                          {/* Ubah */}
                                          <button
                                            type="button"
                                            onClick={() => handleOpenEditLokasi(row)}
                                            className="inline-flex items-center gap-1 rounded-lg border border-[#D5D9E2] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1F2333] hover:bg-[#F4F5FA] transition-colors"
                                          >
                                            <Edit2 className="h-3 w-3 text-[#64748B]" />
                                            Ubah
                                          </button>

                                          {/* Toggle Nonaktifkan / Aktifkan */}
                                          {row.approval_status !== 'menunggu' && (
                                            <button
                                              type="button"
                                              onClick={() => handleToggleStatusLokasi(row)}
                                              title={row.status === 'Aktif' ? 'Nonaktifkan' : 'Aktifkan'}
                                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                                row.status === 'Aktif'
                                                  ? 'border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]'
                                                  : 'border-[#BBEFCA] bg-[#E6F4EA] text-[#137333]'
                                              }`}
                                            >
                                              {row.status === 'Aktif' ? (
                                                <>
                                                  <PowerOff className="h-3 w-3 text-[#64748B]" />
                                                  Nonaktifkan
                                                </>
                                              ) : (
                                                <>
                                                  <Power className="h-3 w-3 text-[#137333]" />
                                                  Aktifkan
                                                </>
                                              )}
                                            </button>
                                          )}

                                          {/* Hapus */}
                                          <button
                                            type="button"
                                            onClick={() => setDeletingLokasi(row)}
                                            className="inline-flex items-center gap-1 rounded-lg border border-[#FCA5A5] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#D64545] hover:bg-[#FDECEC] transition-colors"
                                          >
                                            <Trash2 className="h-3 w-3 text-[#D64545]" />
                                            Hapus
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              )
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                    {openLokasiFilter && lokasiFilterPos && (
                      <div
                        ref={lokasiFilterRef}
                        style={{ top: lokasiFilterPos.top, left: lokasiFilterPos.left }}
                        className="fixed z-50 w-52 rounded-xl border border-[#E3E6F0] bg-white p-2 text-xs text-[#1F2333] shadow-xl flex flex-col space-y-0.5"
                      >
                        {openLokasiFilter === 'tingkat' && (
                          <>
                            <p className="px-2 py-1 font-semibold text-[#64748B]">Filter Tingkat</p>
                            {(['semua', 'Gedung', 'Ruangan', 'Rak'] as const).map((t) => (
                              <button
                                key={t}
                                type="button"
                                onClick={() => {
                                  setLokasiFilterTingkat(t)
                                  setOpenLokasiFilter(null)
                                }}
                                className={`w-full text-left px-2.5 py-1.5 rounded-md cursor-pointer ${
                                  lokasiFilterTingkat === t
                                    ? 'bg-[#EAF5FD] font-semibold text-[#0284C7]'
                                    : 'text-[#4B5163] hover:bg-[#F7F8FC]'
                                }`}
                              >
                                {t === 'semua' ? 'Semua Tingkat' : t}
                              </button>
                            ))}
                          </>
                        )}
                        {openLokasiFilter === 'status' && (
                          <>
                            <p className="px-2 py-1 font-semibold text-[#64748B]">Filter Status</p>
                            {[
                              { id: 'semua', label: 'Semua Status' },
                              { id: 'Aktif', label: 'Aktif' },
                              { id: 'menunggu', label: 'Menunggu Approval Atasan' },
                              { id: 'Nonaktif', label: 'Nonaktif' },
                              { id: 'ditolak', label: 'Ditolak' },
                            ].map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  setLokasiFilterStatus(opt.id as any)
                                  setOpenLokasiFilter(null)
                                }}
                                className={`w-full text-left px-2.5 py-1.5 rounded-md cursor-pointer ${
                                  lokasiFilterStatus === opt.id
                                    ? 'bg-[#EAF5FD] font-semibold text-[#0284C7]'
                                    : 'text-[#4B5163] hover:bg-[#F7F8FC]'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 2: MASTER BOX */}
              {activeTab === 'box' && (
                <div className="space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <h3 className="text-base font-bold text-[#1F2333]">Master Box</h3>
                      <p className="text-xs text-[#6B7185] mt-0.5">
                        Setiap box tersimpan di dalam Rak, memiliki QR unik, dan kapasitas isinya dihitung berdasarkan <strong>jumlah lembar</strong> (Kosong, Terisi Separuh/Sebagian, atau Penuh).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => exportMasterExcel('boks')}
                      disabled={boksList.length === 0}
                      className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-xl border border-[#BBF7D0] bg-white px-3.5 py-2 text-xs font-semibold text-[#15803D] shadow-2xs hover:bg-[#F0FDF4] disabled:opacity-50 cursor-pointer"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      Ekspor Excel
                    </button>
                  </div>

                  <div className="rounded-xl border border-[#ECEEF5] overflow-hidden">
                    {/* Pencarian & Reset Filter Master Box */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 border-b border-[#ECEEF5] bg-[#FAFBFD]">
                      <div className="relative flex-1">
                        <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-3 top-2.5" />
                        <input
                          type="text"
                          value={boksSearch}
                          onChange={(e) => setBoksSearch(e.target.value)}
                          placeholder="Cari No. Box atau Lokasi Rak..."
                          className="w-full h-8.5 pl-8 pr-8 text-xs bg-white border border-[#DCE6F2] rounded-lg focus:outline-none focus:border-[#0284C7]"
                        />
                        {boksSearch && (
                          <button
                            type="button"
                            onClick={() => setBoksSearch('')}
                            className="absolute right-2.5 top-2 text-[#94A3B8] hover:text-[#1F2333]"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                      {(boksSearch || boksFilterRak !== 'semua' || boksFilterKondisi !== 'semua' || boksFilterStatus !== 'semua') && (
                        <button
                          type="button"
                          onClick={() => {
                            setBoksSearch('')
                            setBoksFilterRak('semua')
                            setBoksFilterKondisi('semua')
                            setBoksFilterStatus('semua')
                            setOpenBoksFilter(null)
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-1.5 text-xs font-semibold text-[#0284C7] hover:bg-[#E0F2FE] cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                          Reset Filter ({filteredBoksList.length}/{boksList.length})
                        </button>
                      )}
                    </div>

                    <div className="max-h-[60vh] overflow-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="sticky top-0 z-10 bg-[#F8FBFE] text-xs font-semibold text-[#4B5163] uppercase border-b border-[#ECEEF5] shadow-[0_1px_0_#ECEEF5]">
                          <tr>
                            <th className="w-12 px-3 py-3 text-center whitespace-nowrap">No</th>
                            <th className="px-4 py-3 whitespace-nowrap">No. Box</th>
                            <th className="px-4 py-3 whitespace-nowrap">
                              <button
                                type="button"
                                data-boks-filter-btn="true"
                                onClick={(e) => toggleBoksFilter('rak', e)}
                                className="inline-flex items-center gap-1.5 hover:text-[#0284C7] cursor-pointer"
                              >
                                <span>Lokasi Rak</span>
                                <Filter className={`h-3 w-3 ${boksFilterRak !== 'semua' ? 'text-[#0284C7] fill-[#0284C7]/20' : 'text-[#94A3B8]'}`} />
                              </button>
                            </th>
                            <th className="px-4 py-3 whitespace-nowrap">
                              <button
                                type="button"
                                data-boks-filter-btn="true"
                                onClick={(e) => toggleBoksFilter('kondisi', e)}
                                className="inline-flex items-center gap-1.5 hover:text-[#0284C7] cursor-pointer"
                              >
                                <span>Kapasitas Lembar</span>
                                <Filter className={`h-3 w-3 ${boksFilterKondisi !== 'semua' ? 'text-[#0284C7] fill-[#0284C7]/20' : 'text-[#94A3B8]'}`} />
                              </button>
                            </th>
                            <th className="px-4 py-3 whitespace-nowrap">
                              <button
                                type="button"
                                data-boks-filter-btn="true"
                                onClick={(e) => toggleBoksFilter('status', e)}
                                className="inline-flex items-center gap-1.5 hover:text-[#0284C7] cursor-pointer"
                              >
                                <span>Status</span>
                                <Filter className={`h-3 w-3 ${boksFilterStatus !== 'semua' ? 'text-[#0284C7] fill-[#0284C7]/20' : 'text-[#94A3B8]'}`} />
                              </button>
                            </th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#ECEEF5]">
                          {filteredBoksList.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-8 text-center text-xs text-[#8A90A2]">
                                Tidak ada data box yang cocok dengan filter Anda.
                              </td>
                            </tr>
                          ) : (
                            filteredBoksList.map((boks, bIdx) => {
                              const terisi = boks.jumlah_lembar_terisi ?? 0
                              const maks = boks.kapasitas_maks_lembar ?? 500
                              const persen = boks.persentase_lembar ?? Math.min(100, Math.round((terisi / maks) * 100))
                              const kondisi = boks.kondisi_isi || (boks.status === 'Penuh' ? 'Penuh' : terisi === 0 ? 'Kosong' : 'Terisi Sebagian')
                              return (
                                <tr key={boks.id} className="hover:bg-[#F8FAFC]">
                                  <td className="px-3 py-3.5 text-center font-mono text-xs font-semibold text-[#64748B]">
                                    {bIdx + 1}
                                  </td>
                                  <td className="px-4 py-3.5 whitespace-nowrap font-bold font-mono text-[#1F2333]">
                                    BOX-{boks.nomor_boks}
                                  </td>
                                  <td className="px-4 py-3.5 whitespace-nowrap text-xs text-[#4B5163]">
                                    {boks.rak?.nama || 'Rak Default'}
                                  </td>
                                  <td className="px-4 py-3.5 whitespace-nowrap">
                                    <div className="flex flex-col gap-1 min-w-[200px]">
                                      <div className="flex items-center justify-between gap-3 text-[11px] whitespace-nowrap">
                                        <span className="font-mono font-semibold text-[#1F2333] whitespace-nowrap">
                                          {terisi} / {maks} lembar
                                        </span>
                                        <span
                                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                                            kondisi === 'Penuh'
                                              ? 'bg-[#FEF2F2] text-[#DC2626]'
                                              : kondisi === 'Kosong'
                                                ? 'bg-[#F1F5F9] text-[#64748B]'
                                                : 'bg-[#E0F2FE] text-[#0284C7]'
                                          }`}
                                        >
                                          {kondisi} ({persen}%)
                                        </span>
                                      </div>
                                      <div className="h-1.5 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
                                        <div
                                          className={`h-full rounded-full transition-all duration-300 ${
                                            kondisi === 'Penuh'
                                              ? 'bg-[#DC2626]'
                                              : kondisi === 'Kosong'
                                                ? 'bg-[#94A3B8]'
                                                : 'bg-[#0284C7]'
                                          }`}
                                          style={{ width: `${persen}%` }}
                                        />
                                      </div>
                                    </div>
                                  </td>
                                  <td className="px-4 py-3.5 whitespace-nowrap">
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                        boks.status === 'Penuh'
                                          ? 'bg-[#FDECEC] text-[#D64545]'
                                          : 'bg-[#E6F4EA] text-[#137333]'
                                      }`}
                                    >
                                      {boks.status || 'Aktif'}
                                    </span>
                                  </td>
                                  <td className="px-4 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                                    <button
                                      type="button"
                                      onClick={() => handleOpenDetailBoks(boks)}
                                      className="inline-flex items-center gap-1 rounded-lg border border-[#D5D9E2] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1F2333] hover:bg-[#F4F5FA]"
                                      title="Lihat isi dokumen box"
                                    >
                                      <Archive className="h-3.5 w-3.5 text-[#3BA4E8]" />
                                      Isi
                                    </button>
                                    {(isPic || isSuperadmin) && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingBoks(boks)
                                          setEditNomorBoks(boks.nomor_boks)
                                          setEditStatusBoks(boks.status || 'Aktif')
                                        }}
                                        className="inline-flex items-center gap-1 rounded-lg border border-[#D5D9E2] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1F2333] hover:bg-[#F4F5FA]"
                                        title="Edit Box"
                                      >
                                        <Edit2 className="h-3.5 w-3.5" />
                                        Edit
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => setQrModalBoks(boks)}
                                      className="inline-flex items-center gap-1 rounded-lg border border-[#D5D9E2] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#4B5163] hover:bg-[#F4F5FA]"
                                      title="Lihat QR Box"
                                    >
                                      <QrCode className="h-3.5 w-3.5" />
                                      QR
                                    </button>
                                  </td>
                                </tr>
                              )
                            })
                          )}
                        </tbody>
                      </table>
                    </div>

                    {openBoksFilter && boksFilterPos && (
                      <div
                        ref={boksFilterRef}
                        style={{ top: boksFilterPos.top, left: boksFilterPos.left }}
                        className="fixed z-50 w-52 rounded-xl border border-[#E3E6F0] bg-white p-2 text-xs text-[#1F2333] shadow-xl flex flex-col space-y-0.5"
                      >
                        {openBoksFilter === 'rak' && (
                          <>
                            <p className="px-2 py-1 font-semibold text-[#64748B]">Filter Lokasi Rak</p>
                            <div className="max-h-52 overflow-y-auto flex flex-col space-y-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setBoksFilterRak('semua')
                                  setOpenBoksFilter(null)
                                }}
                                className={`w-full text-left px-2.5 py-1.5 rounded-md cursor-pointer ${
                                  boksFilterRak === 'semua' ? 'bg-[#EAF5FD] font-semibold text-[#0284C7]' : 'text-[#4B5163] hover:bg-[#F7F8FC]'
                                }`}
                              >
                                Semua Rak
                              </button>
                              {boksRakOptions.map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => {
                                    setBoksFilterRak(opt.id)
                                    setOpenBoksFilter(null)
                                  }}
                                  className={`w-full truncate text-left px-2.5 py-1.5 rounded-md cursor-pointer ${
                                    boksFilterRak === opt.id ? 'bg-[#EAF5FD] font-semibold text-[#0284C7]' : 'text-[#4B5163] hover:bg-[#F7F8FC]'
                                  }`}
                                >
                                  {opt.nama}
                                </button>
                              ))}
                            </div>
                          </>
                        )}
                        {openBoksFilter === 'kondisi' && (
                          <>
                            <p className="px-2 py-1 font-semibold text-[#64748B]">Filter Kondisi Isi</p>
                            {['semua', 'Kosong', 'Terisi Separuh', 'Terisi Sebagian', 'Penuh'].map((k) => (
                              <button
                                key={k}
                                type="button"
                                onClick={() => {
                                  setBoksFilterKondisi(k)
                                  setOpenBoksFilter(null)
                                }}
                                className={`w-full text-left px-2.5 py-1.5 rounded-md cursor-pointer ${
                                  boksFilterKondisi === k ? 'bg-[#EAF5FD] font-semibold text-[#0284C7]' : 'text-[#4B5163] hover:bg-[#F7F8FC]'
                                }`}
                              >
                                {k === 'semua' ? 'Semua Kondisi' : k}
                              </button>
                            ))}
                          </>
                        )}
                        {openBoksFilter === 'status' && (
                          <>
                            <p className="px-2 py-1 font-semibold text-[#64748B]">Filter Status</p>
                            {(['semua', 'Aktif', 'Penuh'] as const).map((s) => (
                              <button
                                key={s}
                                type="button"
                                onClick={() => {
                                  setBoksFilterStatus(s)
                                  setOpenBoksFilter(null)
                                }}
                                className={`w-full text-left px-2.5 py-1.5 rounded-md cursor-pointer ${
                                  boksFilterStatus === s ? 'bg-[#EAF5FD] font-semibold text-[#0284C7]' : 'text-[#4B5163] hover:bg-[#F7F8FC]'
                                }`}
                              >
                                {s === 'semua' ? 'Semua Status' : s}
                              </button>
                            ))}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: MASTER ORGANISASI */}
              {activeTab === 'organisasi' && (
                <div className="space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <h3 className="text-base font-bold text-[#1F2333]">Daftar Unit Organisasi</h3>
                      <p className="text-xs text-[#6B7185] mt-0.5">
                        Dokumen yang dientri otomatis terikat ke unit PIC yang sedang login. Kode Perusahaan SIG: <strong>2000</strong>.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => exportMasterExcel('organisasi')}
                        disabled={organisasiList.length === 0}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#BBF7D0] bg-white px-3.5 py-2 text-xs font-semibold text-[#15803D] shadow-2xs hover:bg-[#F0FDF4] disabled:opacity-50 cursor-pointer"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        Ekspor Excel
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsAddOrgOpen(true)}
                        className="inline-flex items-center gap-2 rounded-xl bg-[#091E42] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#152843]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Tambah Unit
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-[#ECEEF5]">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-[#F8FBFE] text-xs font-semibold text-[#4B5163] uppercase border-b border-[#ECEEF5]">
                        <tr>
                          <th className="px-4 py-3">Nama Unit</th>
                          <th className="px-4 py-3">Kode Perusahaan</th>
                          <th className="px-4 py-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#ECEEF5]">
                        {organisasiList.map((org) => (
                          <tr key={org.id} className="hover:bg-[#F8FAFC]">
                            <td className="px-4 py-3.5 font-semibold text-[#1F2333] flex items-center gap-2">
                              <Building2 className="h-4 w-4 text-[#091E42]" />
                              {org.nama}
                            </td>
                            <td className="px-4 py-3.5 font-mono text-[#4B5163]">{org.kode_perusahaan || '2000'}</td>
                            <td className="px-4 py-3.5">
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F4EA] px-2.5 py-0.5 text-xs font-semibold text-[#137333]">
                                <span className="h-1.5 w-1.5 rounded-full bg-[#137333]" />
                                Aktif
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB 4: MASTER KATEGORI */}
              {activeTab === 'kategori' && (
                <div className="space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-bold text-[#1F2333]">Kategori Arsip Resmi</h3>
                      <p className="text-xs text-[#6B7185] mt-0.5">
                        Kelola kategori dokumen resmi dengan singkatan kode SIG (contoh: KEU, SDM, KTR).
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => exportMasterExcel('kategori')}
                        disabled={kategoriList.length === 0}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#BBF7D0] bg-white px-3.5 py-2 text-xs font-semibold text-[#15803D] shadow-2xs hover:bg-[#F0FDF4] disabled:opacity-50 cursor-pointer"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        Ekspor Excel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingKategoriId(null)
                          setFormKatKode('')
                        setFormKatNama('')
                        setFormKatDeskripsi('')
                        setIsKategoriFormOpen(true)
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0284C7] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0369A1] transition-colors shadow-xs"
                    >
                      <Plus className="h-4 w-4" />
                      Tambah Kategori
                    </button>
                    </div>
                  </div>

                  {isKategoriFormOpen && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault()
                        if (!formKatKode.trim() || !formKatNama.trim()) {
                          showToast('error', 'Kode dan nama kategori wajib diisi.')
                          return
                        }
                        setSavingKategori(true)
                        try {
                          const isEdit = Boolean(editingKategoriId)
                          const res = await fetch('/api/master-data', {
                            method: isEdit ? 'PATCH' : 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              tipe: 'kategori',
                              id: editingKategoriId || undefined,
                              kode: formKatKode.trim().toUpperCase(),
                              nama: formKatNama.trim(),
                              deskripsi: formKatDeskripsi.trim(),
                            }),
                          })
                          const data = await res.json()
                          if (!res.ok) throw new Error(data.error || 'Gagal menyimpan kategori.')
                          showToast('success', isEdit ? 'Kategori berhasil diperbarui.' : 'Kategori baru berhasil ditambahkan.')
                          setIsKategoriFormOpen(false)
                          setEditingKategoriId(null)
                          await loadData(true)
                        } catch (err: unknown) {
                          showToast('error', err instanceof Error ? err.message : 'Gagal menyimpan kategori.')
                        } finally {
                          setSavingKategori(false)
                        }
                      }}
                      className="rounded-xl border border-[#BAE6FD] bg-[#F8FBFE] p-5 space-y-4"
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-bold text-[#0F172A]">
                          {editingKategoriId ? 'Ubah Kategori Dokumen' : 'Tambah Kategori Baru'}
                        </h4>
                        <button
                          type="button"
                          onClick={() => {
                            setIsKategoriFormOpen(false)
                            setEditingKategoriId(null)
                          }}
                          className="text-xs text-[#64748B] hover:text-[#0F172A]"
                        >
                          Tutup
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-[#334155] mb-1">
                            Kode Kategori <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="text"
                            value={formKatKode}
                            onChange={(e) => setFormKatKode(e.target.value.toUpperCase())}
                            placeholder="Contoh: KEU"
                            maxLength={10}
                            required
                            className="w-full h-9 rounded-lg border border-[#CBD7E3] bg-white px-3 text-xs font-mono font-bold uppercase text-[#0F172A] focus:border-[#0284C7] focus:outline-none"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-[#334155] mb-1">
                            Nama Kategori <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="text"
                            value={formKatNama}
                            onChange={(e) => setFormKatNama(e.target.value)}
                            placeholder="Contoh: Keuangan"
                            required
                            className="w-full h-9 rounded-lg border border-[#CBD7E3] bg-white px-3 text-xs text-[#0F172A] focus:border-[#0284C7] focus:outline-none"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#334155] mb-1">Deskripsi</label>
                        <input
                          type="text"
                          value={formKatDeskripsi}
                          onChange={(e) => setFormKatDeskripsi(e.target.value)}
                          placeholder="Deskripsi singkat kategori dokumen..."
                          className="w-full h-9 rounded-lg border border-[#CBD7E3] bg-white px-3 text-xs text-[#0F172A] focus:border-[#0284C7] focus:outline-none"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setIsKategoriFormOpen(false)
                            setEditingKategoriId(null)
                          }}
                          className="rounded-lg border border-[#CBD7E3] bg-white px-4 py-1.5 text-xs font-semibold text-[#475569] hover:bg-[#F8FAFC]"
                        >
                          Batal
                        </button>
                        <button
                          type="submit"
                          disabled={savingKategori}
                          className="rounded-lg bg-[#0284C7] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0369A1] disabled:opacity-50"
                        >
                          {savingKategori ? 'Menyimpan...' : editingKategoriId ? 'Simpan Perubahan' : 'Simpan Kategori'}
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {kategoriList.map((kat) => (
                      <div key={kat.id} className="rounded-xl border border-[#ECEEF5] bg-[#F8FBFE] p-5 flex flex-col justify-between space-y-4">
                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-[#BCE1F9] px-2.5 py-1 font-mono text-xs font-bold text-[#091E42]">
                              {kat.kode}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F4EA] px-2 py-0.5 text-[11px] font-semibold text-[#137333]">
                              Aktif
                            </span>
                          </div>
                          <div>
                            <h4 className="text-base font-bold text-[#1F2333]">{kat.nama}</h4>
                            <p className="text-xs text-[#6B7185] mt-1 leading-relaxed">
                              {kat.deskripsi || 'Arsip resmi unit kerja perusahaan.'}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingKategoriId(kat.id)
                              setFormKatKode(kat.kode)
                              setFormKatNama(kat.nama)
                              setFormKatDeskripsi(kat.deskripsi || '')
                              setIsKategoriFormOpen(true)
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#CBD7E3] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#334155] hover:bg-[#F1F5F9]"
                          >
                            <Edit2 className="h-3 w-3" />
                            Ubah
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingKategori(kat)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3 w-3" />
                            Hapus
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* DIALOG KONFIRMASI HAPUS KATEGORI */}
        {deletingKategori && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-in fade-in">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4">
              <div className="flex items-center gap-2 text-red-600 font-bold text-base">
                <Trash2 className="h-5 w-5" />
                <span>Konfirmasi Hapus Kategori</span>
              </div>
              <p className="text-sm text-[#475569]">
                Apakah Anda yakin ingin menghapus kategori{' '}
                <strong className="text-[#0F172A]">{deletingKategori.nama}</strong> ({deletingKategori.kode})?
                Kategori yang masih digunakan oleh dokumen arsip tidak dapat dihapus.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isDeletingKategori}
                  onClick={() => setDeletingKategori(null)}
                  className="rounded-xl border border-[#CBD7E3] px-4 py-2 text-xs font-semibold text-[#475569] hover:bg-[#F8FAFC]"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isDeletingKategori}
                  onClick={async () => {
                    setIsDeletingKategori(true)
                    try {
                      const res = await fetch(
                        `/api/master-data?tipe=kategori&id=${encodeURIComponent(deletingKategori.id)}`,
                        { method: 'DELETE' }
                      )
                      const data = await res.json()
                      if (!res.ok) throw new Error(data.error || 'Gagal menghapus kategori.')
                      showToast('success', `Kategori ${deletingKategori.nama} berhasil dihapus.`)
                      setDeletingKategori(null)
                      await loadData(true)
                    } catch (err: unknown) {
                      showToast('error', err instanceof Error ? err.message : 'Gagal menghapus kategori.')
                    } finally {
                      setIsDeletingKategori(false)
                    }
                  }}
                  className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {isDeletingKategori ? 'Menghapus...' : 'Ya, Hapus Kategori'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* DIALOG KONFIRMASI HAPUS LOKASI */}
        {deletingLokasi && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-in fade-in">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between border-b border-[#ECEEF5] pb-3">
                <div className="flex items-center gap-2 text-[#D64545] font-bold">
                  <AlertTriangle className="h-5 w-5" />
                  <span>Konfirmasi Hapus Lokasi</span>
                </div>
                <button
                  type="button"
                  onClick={() => setDeletingLokasi(null)}
                  className="rounded-lg p-1 text-[#6B7185] hover:bg-black/5"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="text-xs text-[#4B5163] leading-relaxed space-y-2">
                <p>
                  Apakah Anda yakin ingin menghapus lokasi <strong>{deletingLokasi.nama}</strong> ({deletingLokasi.tingkat}) secara permanen?
                </p>
                <div className="p-3 bg-[#FEF2F2] border border-[#FCA5A5] rounded-lg text-[#991B1B]">
                  <strong>Perhatian:</strong> Penghapusan permanen akan diblokir oleh sistem bila lokasi ini masih memuat sub-lokasi, box, atau dokumen aktif/inaktif di bawahnya. Bila lokasi tidak lagi dipakai untuk entri baru, Anda disarankan menggunakan opsi <strong>Nonaktifkan</strong>.
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#ECEEF5]">
                <button
                  type="button"
                  onClick={() => setDeletingLokasi(null)}
                  className="px-4 py-2 text-xs font-semibold text-[#6B7185] hover:bg-black/5 rounded-xl"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isDeletingLokasi}
                  onClick={handleExecuteDeleteLokasi}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#D64545] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#B93838] disabled:opacity-50"
                >
                  {isDeletingLokasi && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Ya, Hapus Lokasi
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL EDIT BOX */}
        {editingBoks && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-in fade-in">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-5">
              <div className="flex items-center justify-between border-b border-[#ECEEF5] pb-3">
                <h3 className="text-base font-bold text-[#1F2333]">Edit Parameter Box Arsip</h3>
                <button
                  type="button"
                  onClick={() => setEditingBoks(null)}
                  className="rounded-lg p-1 text-[#6B7185] hover:bg-black/5"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={handleSaveBoks} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                    Nomor Box <span className="text-[#D64545]">*</span>
                  </label>
                  <input
                    type="text"
                    value={editNomorBoks}
                    onChange={(e) => setEditNomorBoks(e.target.value)}
                    required
                    className="w-full rounded-xl border border-[#D5D9E2] px-3.5 py-2 text-sm font-mono focus:border-[#091E42] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                    Status Box <span className="text-[#D64545]">*</span>
                  </label>
                  <select
                    value={editStatusBoks}
                    onChange={(e) => setEditStatusBoks(e.target.value as 'Aktif' | 'Penuh')}
                    className="w-full rounded-xl border border-[#D5D9E2] px-3.5 py-2 text-sm focus:border-[#091E42] focus:outline-none"
                  >
                    <option value="Aktif">Aktif (Tersedia untuk pengisian)</option>
                    <option value="Penuh">Penuh (Terkunci)</option>
                  </select>
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#ECEEF5]">
                  <button
                    type="button"
                    onClick={() => setEditingBoks(null)}
                    className="px-4 py-2 text-xs font-semibold text-[#6B7185] hover:bg-black/5 rounded-xl"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingBoks}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#091E42] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#152843] disabled:opacity-50"
                  >
                    {savingBoks && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Simpan Perubahan
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL QR BOX */}
        {qrModalBoks && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-in fade-in">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl text-center space-y-4">
              <div className="flex items-center justify-between border-b border-[#ECEEF5] pb-3">
                <h3 className="text-base font-bold text-[#1F2333]">Label QR Box Arsip</h3>
                <button
                  type="button"
                  onClick={() => setQrModalBoks(null)}
                  className="rounded-lg p-1 text-[#6B7185] hover:bg-black/5"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="py-2">
                <p className="font-mono font-bold text-lg text-[#1F2333]">BOX-{qrModalBoks.nomor_boks}</p>
                <p className="text-xs text-[#6B7185]">{qrModalBoks.rak?.nama || 'Rak Arsip'}</p>
              </div>

              <div className="flex justify-center p-2 bg-white rounded-xl border border-[#ECEEF5]">
                <DocumentQR
                  kodeArsip={qrModalBoks.qr_path || `BOX-${qrModalBoks.nomor_boks}`}
                  judul={qrModalBoks.rak?.nama || 'Rak Arsip'}
                  size={176}
                />
              </div>

              <button
                type="button"
                onClick={() => setQrModalBoks(null)}
                className="w-full py-2.5 rounded-xl bg-[#091E42] text-white text-xs font-semibold hover:bg-[#152843]"
              >
                Tutup
              </button>
            </div>
          </div>
        )}

        {/* MODAL TAMBAH ORGANISASI */}
        {isAddOrgOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-in fade-in">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-5">
              <div className="flex items-center justify-between border-b border-[#ECEEF5] pb-3">
                <h3 className="text-base font-bold text-[#1F2333]">Tambah Unit Organisasi</h3>
                <button
                  type="button"
                  onClick={() => setIsAddOrgOpen(false)}
                  className="rounded-lg p-1 text-[#6B7185] hover:bg-black/5"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={handleSaveOrg} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                    Nama Unit Organisasi <span className="text-[#D64545]">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Contoh: Logistik, Produksi, Pemasaran"
                    value={namaOrgBaru}
                    onChange={(e) => setNamaOrgBaru(e.target.value)}
                    required
                    className="w-full rounded-xl border border-[#D5D9E2] px-3.5 py-2 text-sm focus:border-[#091E42] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1F2333] mb-1">
                    Kode Perusahaan SIG
                  </label>
                  <input
                    type="text"
                    value="2000"
                    disabled
                    className="w-full rounded-xl border border-[#D5D9E2] bg-[#F7F8FC] px-3.5 py-2 text-sm font-mono text-[#6B7185] cursor-not-allowed"
                  />
                  <p className="text-[11px] text-[#8A90A2] mt-1">Kode perusahaan terstandarisasi 2000 untuk PT Semen Indonesia.</p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#ECEEF5]">
                  <button
                    type="button"
                    onClick={() => setIsAddOrgOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-[#6B7185] hover:bg-black/5 rounded-xl"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingOrg}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#091E42] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#152843] disabled:opacity-50"
                  >
                    {savingOrg && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Daftarkan Unit
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL DETAIL ISI DOKUMEN BOX (M9) */}
        {detailBoks && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-in fade-in">
            <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl bg-white shadow-2xl overflow-hidden">
              <div className="flex items-center justify-between border-b border-[#ECEEF5] px-6 py-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAF5FD] text-[#3BA4E8]">
                    <Archive className="h-5 w-5" />
                  </span>
                  <div>
                    <h3 className="text-base font-bold text-[#1F2333]">
                      Daftar Dokumen di BOX-{detailBoks.nomor_boks}
                    </h3>
                    <p className="text-xs text-[#6B7185]">
                      {detailBoks.rak?.nama || 'Rak Arsip'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailBoks(null)}
                  className="rounded-lg p-1 text-[#6B7185] hover:bg-black/5"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="p-6 overflow-y-auto space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F8FBFE] p-4 border border-[#ECEEF5]">
                  <div>
                    <span className="text-xs text-[#8A90A2]">Status Fisik Box</span>
                    <p className="text-sm font-bold text-[#1F2333] flex items-center gap-1.5">
                      <span
                        className={`inline-block h-2 w-2 rounded-full ${
                          detailBoks.status === 'Penuh' ? 'bg-[#D64545]' : 'bg-[#137333]'
                        }`}
                      />
                      {detailBoks.status || 'Aktif'}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-[#8A90A2]">Jumlah Entri Dokumen</span>
                    <p className="text-sm font-bold text-[#1F2333]">
                      {detailDocs.length} dokumen
                    </p>
                  </div>
                </div>

                {loadingDetailDocs ? (
                  <div className="py-12 text-center text-xs text-[#6B7185]">
                    <Loader2 className="h-5 w-5 animate-spin mx-auto mb-2 text-[#3BA4E8]" />
                    Memuat daftar dokumen di dalam boks...
                  </div>
                ) : detailDocs.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[#8A90A2]">
                    Belum ada dokumen yang dialokasikan ke box ini.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-[#ECEEF5]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FBFE] text-[#4B5163] uppercase border-b border-[#ECEEF5] font-semibold">
                        <tr>
                          <th className="px-3.5 py-2.5">Kode Arsip</th>
                          <th className="px-3.5 py-2.5">Judul Dokumen</th>
                          <th className="px-3.5 py-2.5">Total Fisik</th>
                          <th className="px-3.5 py-2.5">Status</th>
                          <th className="px-3.5 py-2.5">PIC Unit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#ECEEF5]">
                        {detailDocs.map((docItem, idx) => (
                          <tr key={docItem.id || idx} className="hover:bg-[#F8FAFC]">
                            <td className="px-3.5 py-2.5 font-mono font-bold text-[#3BA4E8]">
                              {docItem.kode_arsip}
                            </td>
                            <td className="px-3.5 py-2.5 font-medium text-[#1F2333] max-w-[200px] truncate">
                              {docItem.judul}
                            </td>
                            <td className="px-3.5 py-2.5 text-[#6B7185]">
                              {docItem.total_halaman} lbr
                            </td>
                            <td className="px-3.5 py-2.5">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold capitalize ${
                                  docItem.status === 'aktif'
                                    ? 'bg-[#E6F4EA] text-[#137333]'
                                    : docItem.status === 'inaktif'
                                    ? 'bg-[#EEF0F4] text-[#4B5163]'
                                    : 'bg-[#FEF7E0] text-[#B06000]'
                                }`}
                              >
                                {docItem.status}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-[#6B7185]">
                              {docItem.pemilik_nama}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="border-t border-[#ECEEF5] px-6 py-3 bg-[#F8FBFE] flex justify-end">
                <button
                  type="button"
                  onClick={() => setDetailBoks(null)}
                  className="px-4 py-2 text-xs font-semibold text-[#1F2333] bg-white border border-[#D5D9E2] rounded-xl hover:bg-[#F4F5FA]"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* MODAL TOLAK PENAMBAHAN LOKASI OLEH ATASAN */}
      {rejectingLokasi && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => !approvingLokasiId && setRejectingLokasi(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3 border-b border-[#ECEEF5] p-5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FDECEC] text-[#D64545]">
                <XCircle className="h-5 w-5" />
              </span>
              <div>
                <h3 className="text-base font-bold text-[#1F2333]">Tolak Penambahan Lokasi</h3>
                <p className="text-xs text-[#64748B] mt-0.5">
                  {rejectingLokasi.nama} ({rejectingLokasi.tingkat})
                </p>
              </div>
            </div>
            <form onSubmit={handleRejectLokasiSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#1F2333] mb-1.5">
                  Alasan Penolakan <span className="text-[#D64545]">*</span>
                </label>
                <textarea
                  value={alasanTolakLokasi}
                  onChange={(e) => setAlasanTolakLokasi(e.target.value)}
                  required
                  rows={3}
                  placeholder="Tuliskan alasan penolakan penambahan lokasi ini..."
                  className="w-full rounded-lg border border-[#E3E6F0] px-3 py-2 text-xs text-[#1F2333] focus:border-[#D64545] focus:outline-none resize-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-[#ECEEF5] pt-3.5">
                <button
                  type="button"
                  disabled={approvingLokasiId === rejectingLokasi.id}
                  onClick={() => setRejectingLokasi(null)}
                  className="px-4 py-2 rounded-lg border border-[#E3E6F0] bg-white text-xs font-semibold text-[#4B5163] hover:bg-[#F7F8FC] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={approvingLokasiId === rejectingLokasi.id}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D64545] hover:bg-[#C03A3A] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {approvingLokasiId === rejectingLokasi.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5" />
                  )}
                  Tolak Lokasi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppLayout>
  )
}
