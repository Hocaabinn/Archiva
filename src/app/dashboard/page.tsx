'use client'

import { useRouter } from 'next/navigation'
import { Suspense, useState, useMemo, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import { AppLayout, useAppUser } from '@/components/layout/app-layout'
import { RekomendasiRakPanel } from '@/components/documents/rekomendasi-rak-panel'
import { UserRole, DokumenStatus } from '@/types'
import { StampBadge } from '@/components/ui/stamp-badge'
import { createClient } from '@/lib/supabase/client'
import { KodeArsip } from '@/components/documents/kode-arsip'
import {
  BaseAlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from '@/components/ui/base-alert-dialog'
import { hitungJumlahKata, MIN_KATA_KEPERLUAN } from '@/lib/peminjaman-validasi'
import {
  ArrowRight,
  MoreHorizontal,
  ChevronDown,
  SlidersHorizontal,
  FileText,
  Printer,
  Upload,
  Check,
  AlertTriangle,
  Loader2,
  Package,
  Layers,
  Building,
  BarChart3,
  Calendar,
  Warehouse,
  AlarmClock,
  CheckCircle2,
  Plus,
  Send,
  RotateCcw,
  Clock,
  AlertCircle,
  FileEdit,
  ExternalLink,
  Stamp,
  ShieldCheck,
  Eye,
  X,
  Inbox,
  FileCheck,
  Users,
  Shield,
  Activity,
  BookOpenCheck,
  Search,
  History,
  Download,
  FolderArchive,
  Building2,
  Archive,
  MapPin,
  FileSpreadsheet,
  Filter,
  ArrowUpDown,
} from 'lucide-react'

type DocStatus = DokumenStatus

interface DocumentItem {
  id: string
  kode_arsip: string
  judul: string
  nomor_surat: string
  nomor_ppl: string | null
  kategori: string
  status: DocStatus
  pemegang: string
  pengentri_nama: string
  waktu: string
  sisa_hari: number | null
  ukuran_file: string
  created_at: string | null
  tanggal_dokumen: string | null
  tanggal_kadaluarsa: string | null
  lokasi_saat_ini: string
  alasan_penolakan: string | null
  unit_id: string | null
  boks_id: string | null
  boks_ids?: string[]
  jumlah_halaman: number
  file_path?: string | null
  bucket?: string | null
}

interface BoksItem {
  id: string
  nomor_boks: string
  status: string
  rak_id: string
}

interface LokasiItem {
  id: string
  nama: string
  tingkat: 'Gedung' | 'Ruangan' | 'Rak'
  parent_id: string | null
  kapasitas_boks?: number
}

interface RakOccupancy {
  rakId: string
  rakNama: string
  ruanganNama: string
  gedungNama: string
  totalBoks: number
  totalLembar: number
  kapasitasMaksLembar: number
  persenTerpakai: number
}

const statusPill: Record<DocStatus, { label: string; className: string }> = {
  aktif: { label: 'Aktif', className: 'bg-[#E7F6EC] text-[#2F9E5B]' },
  menunggu_persetujuan: { label: 'Draft • Menunggu Hardcopy', className: 'bg-[#FFF4DE] text-[#C98A1B]' },
  inaktif: { label: 'Inaktif', className: 'bg-[#EEF0F4] text-[#6B7185]' },
  ditolak: { label: 'Ditolak', className: 'bg-[#FDECEC] text-[#D64545]' },
  dibatalkan: { label: 'Dibatalkan', className: 'bg-[#FDECEC] text-[#800000]' },
}

const DONUT_COLORS = ['#3BA4E8', '#86C8F2', '#C4E4FA', '#E6F3FD']

const aksiLogBadges: Record<string, { label: string; className: string }> = {
  upload: { label: 'Upload Berkas', className: 'bg-[#EEF7FD] text-[#0284C7] border-[#BAE6FD]' },
  verifikasi: { label: 'Verifikasi PIC', className: 'bg-[#FFF4DE] text-[#C98A1B] border-[#FDE68A]' },
  approve: { label: 'Approve Atasan', className: 'bg-[#E7F6EC] text-[#2F9E5B] border-[#BBF7D0]' },
  tolak: { label: 'Ditolak', className: 'bg-[#FDECEC] text-[#D64545] border-[#FECACA]' },
  download: { label: 'Unduh Berkas', className: 'bg-[#F0FDF4] text-[#15803D] border-[#DCFCE7]' },
  pindah_inaktif: { label: 'Pindah Inaktif', className: 'bg-[#F3F4F6] text-[#4B5563] border-[#E5E7EB]' },
  peminjaman: { label: 'Peminjaman', className: 'bg-[#FDF4FF] text-[#A21CAF] border-[#F5D0FE]' },
  serah_terima: { label: 'Serah Terima', className: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]' },
  pembatalan: { label: 'Pembatalan', className: 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]' },
  login: { label: 'Login Sistem', className: 'bg-[#EEF2FF] text-[#4F46E5] border-[#C7D2FE]' },
  master_data: { label: 'Master Data', className: 'bg-[#F5F3FF] text-[#7C3AED] border-[#DDD6FE]' },
}

const HEAT_BLOCKS = ['00', '03', '06', '09', '12', '15', '18', '21']
const HEAT_LEVELS = ['bg-[#F0F9FF]', 'bg-[#BAE6FD]', 'bg-[#7DD3FC]', 'bg-[#0EA5E9]', 'bg-[#0369A1]']

const aksiTimeline: Record<string, { verb: string; dot: string }> = {
  upload: { verb: 'mengunggah berkas', dot: 'bg-[#2F9E5B]' },
  entri: { verb: 'mengentri dokumen', dot: 'bg-[#2F9E5B]' },
  approve: { verb: 'menyetujui dokumen', dot: 'bg-[#2F9E5B]' },
  verifikasi: { verb: 'memverifikasi dokumen', dot: 'bg-[#0284C7]' },
  serah_terima: { verb: 'melakukan serah terima', dot: 'bg-[#0284C7]' },
  peminjaman: { verb: 'memproses peminjaman', dot: 'bg-[#0284C7]' },
  pindah_inaktif: { verb: 'memindahkan ke Inaktif', dot: 'bg-[#0284C7]' },
  master_data: { verb: 'mengubah master data', dot: 'bg-[#0284C7]' },
  tolak: { verb: 'menolak dokumen', dot: 'bg-[#D64545]' },
  pembatalan: { verb: 'membatalkan dokumen', dot: 'bg-[#D64545]' },
  download: { verb: 'mengunduh berkas', dot: 'bg-[#D99A1E]' },
  login: { verb: 'masuk ke sistem', dot: 'bg-[#D99A1E]' },
}

const WIB_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' })
const WIB_HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', hour12: false })
const WIB_DAY = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'short' })

/** Heatmap 7 hari terakhir (WIB) x 8 blok 3 jam, dihitung dari created_at log nyata. */
function buildHeat(dates: string[]) {
  const now = Date.now()
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now - (6 - i) * 86400000)
    return { key: WIB_DATE.format(d), label: WIB_DAY.format(d).replace('.', '') }
  })
  const grid = days.map(() => Array<number>(8).fill(0))
  dates.forEach((s) => {
    const d = new Date(s)
    const di = days.findIndex((x) => x.key === WIB_DATE.format(d))
    if (di < 0) return
    const hour = parseInt(WIB_HOUR.format(d), 10) % 24
    grid[di][Math.floor(hour / 3)] += 1
  })
  return { days, grid }
}

function relTime(s?: string | null) {
  if (!s) return '-'
  const m = Math.max(0, Math.round((Date.now() - new Date(s).getTime()) / 60000))
  if (m < 1) return 'baru saja'
  if (m < 60) return `${m} menit lalu`
  if (m < 1440) return `${Math.floor(m / 60)} jam lalu`
  return `${Math.floor(m / 1440)} hari lalu`
}

function formatLogDate(dateStr?: string | null) {
  if (!dateStr) return '-'
  try {
    return new Date(dateStr).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return dateStr
  }
}

// ============================================================
// KOMPONEN KECIL
// ============================================================
/** Banner Superadmin: ilustrasi datar bergerak (admin di meja dengan kartu melayang), gaya vektor 2D. */
function BannerArtSistem() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 420 340"
      className="pointer-events-none absolute inset-y-0 right-0 z-0 hidden h-full w-auto max-w-[48%] sm:block"
      preserveAspectRatio="xMaxYMax meet"
    >
      {/* kartu melayang */}
      <g className="adm-float adm-float-a">
        <rect x="296" y="62" width="88" height="58" rx="14" fill="#fff" />
        <circle cx="314" cy="82" r="7" fill="#0EA5E9" />
        <rect x="327" y="77" width="42" height="5" rx="2.5" fill="#BAE6FD" />
        <rect x="327" y="87" width="28" height="5" rx="2.5" fill="#E0F2FE" />
        <rect x="310" y="101" width="62" height="5" rx="2.5" fill="#E0F2FE" />
      </g>
      <g className="adm-float adm-float-b">
        <rect x="34" y="78" width="104" height="42" rx="21" fill="#fff" />
        <path d="M60 90 L70 94 V102 C70 108 65 112 60 114 C55 112 50 108 50 102 V94 Z" fill="#0284C7" />
        <path d="M55.5 101 L59 104.5 L65 97.5" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="80" y="92" width="38" height="5" rx="2.5" fill="#BAE6FD" />
        <rect x="80" y="102" width="26" height="5" rx="2.5" fill="#E0F2FE" />
        <circle cx="126" cy="99" r="4" fill="#34D399" />
      </g>
      <g className="adm-float adm-float-c">
        <rect x="312" y="144" width="80" height="66" rx="14" fill="#fff" />
        <rect className="adm-bar adm-bar-1" x="326" y="180" width="10" height="16" rx="3" fill="#0EA5E9" />
        <rect className="adm-bar adm-bar-2" x="341" y="168" width="10" height="28" rx="3" fill="#0EA5E9" />
        <rect className="adm-bar adm-bar-3" x="356" y="158" width="10" height="38" rx="3" fill="#0EA5E9" />
        <rect className="adm-bar adm-bar-4" x="371" y="172" width="10" height="24" rx="3" fill="#FBBF24" />
      </g>
      <g className="adm-float adm-float-d">
        <rect x="30" y="160" width="66" height="66" rx="18" fill="#FDE68A" />
        <path d="M55 187 V181 a8 8 0 0 1 16 0 V187" fill="none" stroke="#0C4A6E" strokeWidth="3.2" strokeLinecap="round" />
        <rect x="50" y="186" width="26" height="20" rx="5" fill="#0C4A6E" />
        <circle cx="63" cy="196" r="2.6" fill="#FDE68A" />
      </g>
      {/* kilau */}
      <g fill="#fff" className="adm-twinkle">
        <path d="M150 52 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 z" />
        <path d="M268 36 l2 6 6 2 -6 2 -2 6 -2 -6 -6 -2 6 -2 z" style={{ animationDelay: '1.2s' }} />
        <circle cx="116" cy="148" r="2.5" style={{ animationDelay: '0.6s' }} />
      </g>

      {/* meja */}
      <rect x="64" y="266" width="316" height="10" rx="5" fill="#075985" />
      <rect x="80" y="276" width="284" height="70" fill="#0369A1" />

      {/* tanaman */}
      <g className="adm-plant">
        <ellipse cx="338" cy="242" rx="6" ry="17" fill="#34D399" transform="rotate(-22 338 258)" />
        <ellipse cx="350" cy="244" rx="6" ry="15" fill="#10B981" transform="rotate(20 350 258)" />
        <ellipse cx="344" cy="238" rx="5" ry="16" fill="#6EE7B7" />
      </g>
      <path d="M332 258 H356 L353 268 H335 Z" fill="#FDE68A" />

      {/* karakter */}
      <path d="M150 268 V206 Q150 164 192 160 H228 Q270 164 270 206 V268 Z" fill="#FDE68A" />
      <rect x="203" y="138" width="14" height="26" rx="6" fill="#F2B38C" />
      <g className="adm-head">
        <circle cx="210" cy="116" r="28" fill="#F2B38C" />
        <path d="M181 118 Q180 84 210 84 Q240 84 239 118 Q228 102 210 102 Q192 102 181 118 Z" fill="#0C4A6E" />
        <circle cx="200" cy="120" r="8.5" fill="none" stroke="#0C4A6E" strokeWidth="2" />
        <circle cx="220" cy="120" r="8.5" fill="none" stroke="#0C4A6E" strokeWidth="2" />
        <line x1="208.5" y1="119" x2="211.5" y2="119" stroke="#0C4A6E" strokeWidth="2" />
        <circle className="adm-eye" cx="200" cy="120" r="2.4" fill="#0C4A6E" />
        <circle className="adm-eye" cx="220" cy="120" r="2.4" fill="#0C4A6E" />
        <path d="M203 133 Q210 139 217 133" fill="none" stroke="#9A3412" strokeWidth="2" strokeLinecap="round" />
        {/* headset */}
        <path d="M180 114 Q180 80 210 80 Q240 80 240 114" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" />
        <rect x="174" y="110" width="9" height="20" rx="4.5" fill="#fff" />
        <rect x="237" y="110" width="9" height="20" rx="4.5" fill="#fff" />
        <path d="M178 128 Q180 144 198 142" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="199" cy="142" r="3" fill="#fff" />
      </g>

      {/* laptop (tampak dari belakang) */}
      <rect x="148" y="206" width="124" height="56" rx="8" fill="#E0F2FE" />
      <circle cx="210" cy="234" r="6" fill="#7DD3FC" />
      <rect x="138" y="262" width="144" height="6" rx="3" fill="#BAE6FD" />

      {/* lengan + tangan mengetik */}
      <path d="M162 186 Q136 214 154 254" fill="none" stroke="#FDE68A" strokeWidth="19" strokeLinecap="round" />
      <path d="M258 186 Q284 214 266 254" fill="none" stroke="#FDE68A" strokeWidth="19" strokeLinecap="round" />
      <circle className="adm-hand adm-hand-l" cx="156" cy="259" r="8.5" fill="#F2B38C" />
      <circle className="adm-hand adm-hand-r" cx="264" cy="259" r="8.5" fill="#F2B38C" />
    </svg>
  )
}

/**
 * Banner PIC Arsip Aktif: cerita berulang 5 detik.
 * PIC mengetik entri di laptop -> lembar dokumen terbang -> tutup box terbuka, dokumen masuk ->
 * tutup menutup -> label QR menyala + centang -> chip AKTIF muncul.
 */
function BannerArtPic() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 360 300"
      className="pointer-events-none absolute bottom-0 right-0 z-0 hidden h-[86%] w-auto max-w-[40%] lg:block"
      preserveAspectRatio="xMaxYMax meet"
    >
      {/* lantai */}
      <rect x="6" y="270" width="348" height="10" rx="5" fill="#075985" />
      <rect x="20" y="280" width="320" height="40" fill="#0369A1" />

      {/* chip AKTIF */}
      <g className="pic-chip">
        <rect x="250" y="146" width="70" height="26" rx="13" fill="#fff" />
        <circle cx="266" cy="159" r="4.5" fill="#10B981" />
        <text x="276" y="163" fontSize="10" fontWeight="700" letterSpacing="1.4" fill="#047857" fontFamily="ui-monospace, monospace">AKTIF</text>
      </g>

      {/* box arsip */}
      <rect x="236" y="216" width="92" height="54" rx="6" fill="#FDE68A" />
      <rect x="262" y="226" width="40" height="36" rx="4" fill="#fff" />
      <g fill="#0C4A6E">
        <rect x="267" y="231" width="9" height="9" rx="1.5" />
        <rect x="288" y="231" width="9" height="9" rx="1.5" />
        <rect x="267" y="248" width="9" height="9" rx="1.5" />
        <rect x="280" y="235" width="4" height="4" />
        <rect x="280" y="248" width="4" height="4" />
        <rect x="288" y="250" width="9" height="4" />
        <rect x="286" y="255" width="4" height="4" />
      </g>
      <rect className="pic-qrglow" x="262" y="226" width="40" height="36" rx="4" fill="#34D399" />
      <g className="pic-lid">
        <rect x="230" y="204" width="104" height="16" rx="6" fill="#FBBF24" />
        <rect x="270" y="209" width="24" height="5" rx="2.5" fill="#B45309" opacity="0.5" />
      </g>
      <g className="pic-badge">
        <circle cx="326" cy="222" r="11" fill="#10B981" />
        <path d="M321 222 L324.5 225.5 L331 218.5" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </g>

      {/* meja + PIC mengetik */}
      <rect x="52" y="228" width="8" height="42" fill="#075985" />
      <rect x="172" y="228" width="8" height="42" fill="#075985" />
      <path d="M78 218 V178 Q78 152 100 150 H120 Q142 152 142 178 V218 Z" fill="#A7F3D0" />
      <rect x="105" y="136" width="10" height="16" rx="5" fill="#F2B38C" />
      <g className="pic-head">
        <circle cx="110" cy="124" r="20" fill="#F2B38C" />
        <path d="M90 123 Q90 99 110 99 Q130 99 130 123 Q122 112 110 112 Q98 112 90 123 Z" fill="#7C2D12" />
        <circle className="adm-eye" cx="103" cy="126" r="2.1" fill="#0C4A6E" />
        <circle className="adm-eye" cx="117" cy="126" r="2.1" fill="#0C4A6E" />
        <path d="M104 133 Q110 138 116 133" fill="none" stroke="#9A3412" strokeWidth="1.8" strokeLinecap="round" />
      </g>
      {/* lembar dokumen yang terbang ke box */}
      <g className="pic-sheet">
        <rect x="100" y="156" width="22" height="28" rx="3" fill="#fff" />
        <rect x="104" y="162" width="14" height="3" rx="1.5" fill="#BAE6FD" />
        <rect x="104" y="168" width="10" height="3" rx="1.5" fill="#BAE6FD" />
        <rect x="104" y="174" width="14" height="3" rx="1.5" fill="#BAE6FD" />
      </g>
      <rect x="76" y="182" width="68" height="36" rx="6" fill="#E0F2FE" />
      <circle cx="110" cy="200" r="5" fill="#7DD3FC" />
      <rect x="40" y="218" width="150" height="10" rx="5" fill="#075985" />
      <path d="M84 166 Q66 190 80 214" fill="none" stroke="#A7F3D0" strokeWidth="13" strokeLinecap="round" />
      <path d="M136 166 Q154 190 140 214" fill="none" stroke="#A7F3D0" strokeWidth="13" strokeLinecap="round" />
      <circle className="adm-hand adm-hand-l" cx="82" cy="216" r="6.5" fill="#F2B38C" />
      <circle className="adm-hand adm-hand-r" cx="138" cy="216" r="6.5" fill="#F2B38C" />

      {/* kilau */}
      <g fill="#fff" className="adm-twinkle">
        <path d="M44 120 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 z" />
        <path d="M200 96 l2 6 6 2 -6 2 -2 6 -2 -6 -6 -2 6 -2 z" style={{ animationDelay: '1.2s' }} />
      </g>
    </svg>
  )
}

/**
 * Banner Atasan Arsip Aktif: cerita berulang 5 detik.
 * Dokumen antrean bergeser ke meja -> atasan mengecap -> tanda setuju muncul -> dokumen masuk baki Aktif.
 */
function BannerArtAtasan({ antrean }: { antrean: number }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 360 300"
      className="pointer-events-none absolute bottom-0 right-0 z-0 hidden h-[86%] w-auto max-w-[40%] lg:block"
      preserveAspectRatio="xMaxYMax meet"
    >
      {/* lantai */}
      <rect x="6" y="270" width="348" height="10" rx="5" fill="#075985" />
      <rect x="20" y="280" width="320" height="40" fill="#0369A1" />

      {/* kartu antrean (angka nyata) */}
      <g className="adm-float adm-float-b">
        <rect x="26" y="96" width="104" height="34" rx="17" fill="#fff" />
        <circle cx="45" cy="113" r="5" fill="#FBBF24" />
        <text x="57" y="117" fontSize="10" fontWeight="700" letterSpacing="1" fill="#0C4A6E" fontFamily="ui-monospace, monospace">ANTREAN {antrean}</text>
      </g>

      {/* kartu disetujui */}
      <g className="ats-card">
        <rect x="234" y="92" width="108" height="56" rx="14" fill="#fff" />
        <circle cx="253" cy="112" r="9" fill="#10B981" />
        <path d="M249 112 L252 115 L258 108.5" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <text x="267" y="115.5" fontSize="9" fontWeight="700" letterSpacing="0.6" fill="#047857" fontFamily="ui-monospace, monospace">DISETUJUI</text>
        <text x="253" y="136" fontSize="9" fill="#0369A1" fontFamily="ui-monospace, monospace">Aktif · 3 thn</text>
      </g>

      {/* atasan */}
      <path d="M118 220 V176 Q118 150 140 148 H160 Q182 150 182 176 V220 Z" fill="#0C4A6E" />
      <path d="M140 148 L150 176 L160 148 Z" fill="#fff" />
      <path d="M147 154 H153 L155 172 L150 178 L145 172 Z" fill="#FBBF24" />
      <rect x="145" y="134" width="10" height="16" rx="5" fill="#F2B38C" />
      <g className="ats-head">
        <circle cx="150" cy="121" r="20" fill="#F2B38C" />
        <path d="M130 120 Q128 97 152 97 Q172 98 170 120 Q164 107 146 110 Q136 111 130 120 Z" fill="#1F2937" />
        <circle cx="142" cy="123" r="7" fill="none" stroke="#1F2937" strokeWidth="1.6" />
        <circle cx="158" cy="123" r="7" fill="none" stroke="#1F2937" strokeWidth="1.6" />
        <line x1="149" y1="122" x2="151" y2="122" stroke="#1F2937" strokeWidth="1.6" />
        <circle className="adm-eye" cx="142" cy="123" r="2" fill="#1F2937" />
        <circle className="adm-eye" cx="158" cy="123" r="2" fill="#1F2937" />
        <path d="M144 133 Q150 137 156 133" fill="none" stroke="#9A3412" strokeWidth="1.8" strokeLinecap="round" />
      </g>

      {/* meja */}
      <rect x="30" y="218" width="300" height="10" rx="5" fill="#075985" />
      <rect x="46" y="228" width="8" height="42" fill="#075985" />
      <rect x="306" y="228" width="8" height="42" fill="#075985" />

      {/* tumpukan antrean */}
      <rect x="44" y="212" width="46" height="6" rx="2" fill="#E0F2FE" />
      <rect x="47" y="205" width="46" height="6" rx="2" fill="#fff" />
      <rect x="43" y="198" width="46" height="6" rx="2" fill="#E0F2FE" />

      {/* baki aktif */}
      <rect x="262" y="206" width="56" height="12" rx="3" fill="#FBBF24" />
      <rect x="267" y="200" width="46" height="5" rx="2" fill="#fff" />

      {/* dokumen yang diproses */}
      <g className="ats-doc">
        <polygon points="188,208 238,208 232,218 182,218" fill="#fff" />
        <line x1="194" y1="211" x2="214" y2="211" stroke="#BAE6FD" strokeWidth="2" />
        <ellipse className="ats-ink" cx="213" cy="213.5" rx="9" ry="3.6" fill="#10B981" />
      </g>

      {/* lengan kiri diam */}
      <path d="M124 166 Q106 190 120 213" fill="none" stroke="#0C4A6E" strokeWidth="13" strokeLinecap="round" />
      <circle cx="121" cy="214" r="6.5" fill="#F2B38C" />

      {/* lengan kanan + cap */}
      <g className="ats-stamp">
        <path d="M176 166 Q204 168 211 186" fill="none" stroke="#0C4A6E" strokeWidth="13" strokeLinecap="round" />
        <rect x="206" y="184" width="13" height="14" rx="5" fill="#FDE68A" />
        <rect x="201" y="196" width="24" height="8" rx="3" fill="#075985" />
        <circle cx="212" cy="187" r="6.5" fill="#F2B38C" />
      </g>

      {/* kilau */}
      <g fill="#fff" className="adm-twinkle">
        <path d="M80 54 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 z" />
        <path d="M206 70 l2 6 6 2 -6 2 -2 6 -2 -6 -6 -2 6 -2 z" style={{ animationDelay: '1.2s' }} />
      </g>
    </svg>
  )
}

/**
 * Banner PIC Arsip Inaktif: cerita berulang 6 detik.
 * Petugas gudang mendorong box dengan troli -> box naik ke slot rak yang kosong -> centang tersimpan.
 */
function BannerArtGudang({ masuk }: { masuk: number }) {
  const box = (x: number, y: number, fill = '#E0F2FE') => (
    <g key={`${x}-${y}`}>
      <rect x={x} y={y + 6} width="40" height="30" rx="4" fill={fill} />
      <rect x={x - 2} y={y} width="44" height="10" rx="3" fill="#fff" />
      <rect x={x + 12} y={y + 18} width="16" height="9" rx="2" fill="#0284C7" />
    </g>
  )
  return (
    <svg
      aria-hidden
      viewBox="0 0 360 300"
      className="pointer-events-none absolute bottom-0 right-0 z-0 hidden h-[86%] w-auto max-w-[40%] lg:block"
      preserveAspectRatio="xMaxYMax meet"
    >
      {/* lantai */}
      <rect x="6" y="270" width="348" height="10" rx="5" fill="#075985" />
      <rect x="20" y="280" width="320" height="40" fill="#0369A1" />

      {/* kartu transfer masuk (angka nyata) */}
      <g className="adm-float adm-float-b">
        <rect x="30" y="76" width="132" height="34" rx="17" fill="#fff" />
        <circle cx="49" cy="93" r="5" fill="#FBBF24" />
        <text x="61" y="97" fontSize="10" fontWeight="700" letterSpacing="0.8" fill="#0C4A6E" fontFamily="ui-monospace, monospace">TRANSFER {masuk}</text>
      </g>

      {/* rak gudang */}
      <rect x="226" y="108" width="6" height="162" rx="3" fill="#075985" />
      <rect x="340" y="108" width="6" height="162" rx="3" fill="#075985" />
      {[150, 204, 258].map((y) => (
        <rect key={y} x="226" y={y} width="120" height="6" rx="3" fill="#075985" />
      ))}
      {box(238, 114)}
      {box(290, 114, '#BAE6FD')}
      {box(238, 168, '#BAE6FD')}
      {box(238, 222)}
      {box(290, 222, '#BAE6FD')}
      {/* slot kosong yang akan diisi */}
      <rect x="289" y="168" width="42" height="35" rx="4" fill="none" stroke="#fff" strokeOpacity="0.6" strokeDasharray="4 4" />

      {/* petugas + troli, maju lalu mundur */}
      <g className="gdg-worker">
        <rect x="62" y="234" width="10" height="36" rx="5" fill="#0C4A6E" />
        <rect x="80" y="234" width="10" height="36" rx="5" fill="#0C4A6E" />
        <rect x="60" y="265" width="18" height="7" rx="3" fill="#1F2937" />
        <rect x="80" y="265" width="18" height="7" rx="3" fill="#1F2937" />
        <rect x="56" y="180" width="42" height="60" rx="17" fill="#FBBF24" />
        <rect x="56" y="208" width="42" height="7" fill="#fff" />
        <rect x="72" y="168" width="9" height="15" rx="4" fill="#C68A64" />
        <circle cx="76" cy="157" r="19" fill="#C68A64" />
        <path d="M55 153 Q57 133 76 133 Q96 133 98 153 Z" fill="#fff" />
        <rect x="53" y="150" width="47" height="6" rx="3" fill="#fff" />
        <circle className="adm-eye" cx="75" cy="163" r="2.1" fill="#1F2937" />
        <circle className="adm-eye" cx="87" cy="163" r="2.1" fill="#1F2937" />
        <path d="M76 170 Q81 174 86 170" fill="none" stroke="#7C2D12" strokeWidth="1.7" strokeLinecap="round" />
        <path d="M88 192 Q108 208 126 212" fill="none" stroke="#FBBF24" strokeWidth="12" strokeLinecap="round" />
        {/* troli */}
        <path d="M126 204 L136 258 H182" fill="none" stroke="#BAE6FD" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="128" cy="212" r="6" fill="#C68A64" />
        <g className="gdg-wheel" style={{ transformOrigin: '142px 263px' }}>
          <circle cx="142" cy="263" r="7" fill="#1F2937" />
          <line x1="142" y1="258" x2="142" y2="268" stroke="#fff" strokeWidth="1.6" />
        </g>
        <g className="gdg-wheel" style={{ transformOrigin: '174px 263px' }}>
          <circle cx="174" cy="263" r="7" fill="#1F2937" />
          <line x1="174" y1="258" x2="174" y2="268" stroke="#fff" strokeWidth="1.6" />
        </g>
      </g>

      {/* box yang dipindahkan dari troli ke rak */}
      <g className="gdg-box">{box(140, 218, '#FDE68A')}</g>

      {/* tanda tersimpan */}
      <g className="gdg-check">
        <circle cx="333" cy="170" r="11" fill="#10B981" />
        <path d="M328 170 L331.5 173.5 L338 166.5" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </g>

      {/* kilau */}
      <g fill="#fff" className="adm-twinkle">
        <path d="M190 100 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 z" />
        <path d="M24 146 l2 6 6 2 -6 2 -2 6 -2 -6 -6 -2 6 -2 z" style={{ animationDelay: '1.2s' }} />
      </g>
    </svg>
  )
}

/**
 * Banner Atasan Arsip Inaktif: pengawas gudang memeriksa daftar,
 * dan cincin kapasitas terisi sampai angka okupansi yang sebenarnya.
 */
function BannerArtPengawas({ persen }: { persen: number }) {
  const pct = Math.min(100, Math.max(0, persen))
  const r = 48
  const keliling = 2 * Math.PI * r
  const warna = pct >= 90 ? '#FCA5A5' : pct >= 75 ? '#FBBF24' : '#6EE7B7'
  return (
    <svg
      aria-hidden
      viewBox="0 0 360 300"
      className="pointer-events-none absolute bottom-0 right-0 z-0 hidden h-[86%] w-auto max-w-[40%] lg:block"
      preserveAspectRatio="xMaxYMax meet"
    >
      {/* lantai */}
      <rect x="6" y="270" width="348" height="10" rx="5" fill="#075985" />
      <rect x="20" y="280" width="320" height="40" fill="#0369A1" />

      {/* cincin kapasitas (angka nyata) */}
      <g className="adm-float adm-float-a">
        <circle cx="262" cy="116" r="66" fill="#fff" />
        <circle cx="262" cy="116" r={r} fill="none" stroke="#E0F2FE" strokeWidth="12" />
        <circle
          className="awi-ring"
          cx="262"
          cy="116"
          r={r}
          fill="none"
          stroke={warna}
          strokeWidth="12"
          strokeLinecap={pct > 0 ? 'round' : 'butt'}
          strokeDasharray={keliling}
          strokeDashoffset={keliling * (1 - pct / 100)}
          transform="rotate(-90 262 116)"
          style={{ '--awi-kosong': keliling, '--awi-isi': keliling * (1 - pct / 100) } as React.CSSProperties}
        />
        <text x="262" y="119" textAnchor="middle" fontSize="24" fontWeight="700" fill="#0C4A6E" fontFamily="ui-monospace, monospace">{pct}%</text>
        <text x="262" y="134" textAnchor="middle" fontSize="8" letterSpacing="1.4" fill="#0369A1" fontFamily="ui-monospace, monospace">TERISI</text>
      </g>

      {/* tumpukan box gudang */}
      {[[226, 236], [270, 236], [314, 236], [248, 202], [292, 202]].map(([x, y], i) => (
        <g key={`${x}-${y}`}>
          <rect x={x} y={y + 6} width="40" height="28" rx="4" fill={i % 2 ? '#BAE6FD' : '#E0F2FE'} />
          <rect x={x - 1} y={y} width="42" height="9" rx="3" fill="#fff" />
          <rect x={x + 12} y={y + 17} width="16" height="8" rx="2" fill="#0284C7" />
        </g>
      ))}

      {/* pengawas */}
      <g className="pic-bobbing">
        <rect x="104" y="232" width="11" height="40" rx="5" fill="#1F2937" />
        <rect x="123" y="232" width="11" height="40" rx="5" fill="#1F2937" />
        <rect x="100" y="266" width="19" height="7" rx="3" fill="#fff" />
        <rect x="122" y="266" width="19" height="7" rx="3" fill="#fff" />
        <rect x="95" y="166" width="48" height="74" rx="19" fill="#0C4A6E" />
        <path d="M109 168 L119 192 L129 168 Z" fill="#fff" />
        <rect x="114" y="154" width="10" height="16" rx="5" fill="#E8A97E" />
        <g className="awi-head">
          <circle cx="119" cy="141" r="20" fill="#E8A97E" />
          <path d="M99 142 Q96 116 119 116 Q142 116 140 150 Q134 150 134 136 Q122 128 108 133 Q106 142 99 142 Z" fill="#3F2A1D" />
          <circle className="adm-eye" cx="115" cy="143" r="2.1" fill="#1F2937" />
          <circle className="adm-eye" cx="128" cy="143" r="2.1" fill="#1F2937" />
          <path d="M116 151 Q122 155 128 151" fill="none" stroke="#7C2D12" strokeWidth="1.7" strokeLinecap="round" />
        </g>
        {/* lengan kiri memegang papan periksa */}
        <path d="M100 182 Q76 204 94 220" fill="none" stroke="#0C4A6E" strokeWidth="13" strokeLinecap="round" />
        <rect x="88" y="184" width="52" height="60" rx="6" fill="#FDE68A" />
        <rect x="93" y="192" width="42" height="47" rx="3" fill="#fff" />
        <rect x="104" y="180" width="20" height="9" rx="3" fill="#B45309" />
        {[202, 215, 228].map((y, i) => (
          <g key={y}>
            <rect x="109" y={y - 2} width="20" height="4" rx="2" fill="#BAE6FD" />
            <path
              className={`awi-tick awi-tick-${i + 1}`}
              d={`M98 ${y} L101 ${y + 3} L106 ${y - 3}`}
              fill="none"
              stroke="#10B981"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        ))}
        <circle cx="93" cy="220" r="6.5" fill="#E8A97E" />
        {/* tangan kanan menulis */}
        <g className="awi-pen">
          <path d="M138 182 Q166 204 142 214" fill="none" stroke="#0C4A6E" strokeWidth="13" strokeLinecap="round" />
          <line x1="140" y1="214" x2="126" y2="203" stroke="#1F2937" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="141" cy="214" r="6.5" fill="#E8A97E" />
        </g>
      </g>

      {/* kilau */}
      <g fill="#fff" className="adm-twinkle">
        <path d="M54 96 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 z" />
        <path d="M172 74 l2 6 6 2 -6 2 -2 6 -2 -6 -6 -2 6 -2 z" style={{ animationDelay: '1.2s' }} />
      </g>
    </svg>
  )
}

/**
 * Banner Staff (lihat + unduh): cerita berulang 6 detik.
 * Kata kunci diketik -> hasil muncul -> kaca pembesar memilih satu dokumen -> tombol unduh memantul.
 */
function BannerArtStaff({ tersedia }: { tersedia: number }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 360 300"
      className="pointer-events-none absolute bottom-0 right-0 z-0 hidden h-[86%] w-auto max-w-[40%] lg:block"
      preserveAspectRatio="xMaxYMax meet"
    >
      {/* lantai */}
      <rect x="6" y="270" width="348" height="10" rx="5" fill="#075985" />
      <rect x="20" y="280" width="320" height="40" fill="#0369A1" />

      {/* jumlah arsip tersedia (angka nyata) */}
      <g className="adm-float adm-float-b">
        <rect x="22" y="92" width="116" height="34" rx="17" fill="#fff" />
        <circle cx="41" cy="109" r="5" fill="#10B981" />
        <text x="53" y="113" fontSize="10" fontWeight="700" letterSpacing="0.8" fill="#0C4A6E" fontFamily="ui-monospace, monospace">TERSEDIA {tersedia}</text>
      </g>

      {/* kolom cari */}
      <rect x="152" y="68" width="194" height="34" rx="17" fill="#fff" />
      <circle cx="170" cy="84" r="6" fill="none" stroke="#0284C7" strokeWidth="2.4" />
      <line x1="174.5" y1="88.5" x2="179" y2="93" stroke="#0284C7" strokeWidth="2.4" strokeLinecap="round" />
      <rect className="stf-type" x="188" y="81" width="122" height="8" rx="4" fill="#7DD3FC" />

      {/* panel hasil */}
      <rect x="192" y="116" width="150" height="116" rx="14" fill="#fff" />
      <rect className="stf-pick" x="198" y="157" width="138" height="34" rx="9" fill="#BAE6FD" />
      {[128, 163, 198].map((y, i) => (
        <g key={y} className="stf-row" style={{ animationDelay: `${i * 0.25}s` }}>
          <rect x="206" y={y} width="18" height="23" rx="3" fill="#0284C7" />
          <rect x="209.5" y={y + 6} width="11" height="2.6" rx="1.3" fill="#fff" />
          <rect x="209.5" y={y + 12} width="8" height="2.6" rx="1.3" fill="#fff" />
          <rect x="232" y={y + 4} width="66" height="6" rx="3" fill="#7DD3FC" />
          <rect x="232" y={y + 14} width="44" height="5" rx="2.5" fill="#E0F2FE" />
        </g>
      ))}
      <g className="stf-dl">
        <circle cx="318" cy="174" r="12" fill="#10B981" />
        <path d="M318 167.5 V177 M313.5 173 L318 177.5 L322.5 173 M312.5 181 H323.5" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </g>

      {/* staff */}
      <g className="pic-bobbing">
        <rect x="95" y="234" width="11" height="38" rx="5" fill="#0C4A6E" />
        <rect x="113" y="234" width="11" height="38" rx="5" fill="#0C4A6E" />
        <rect x="91" y="266" width="19" height="7" rx="3" fill="#fff" />
        <rect x="112" y="266" width="19" height="7" rx="3" fill="#fff" />
        <path d="M89 194 Q76 216 82 236" fill="none" stroke="#C4B5FD" strokeWidth="13" strokeLinecap="round" />
        <circle cx="82" cy="238" r="6.5" fill="#F2B38C" />
        <rect x="86" y="178" width="46" height="64" rx="19" fill="#C4B5FD" />
        <rect x="104" y="165" width="10" height="16" rx="5" fill="#F2B38C" />
        <circle cx="109" cy="153" r="20" fill="#F2B38C" />
        <circle cx="87" cy="140" r="9" fill="#111827" />
        <path d="M89 154 Q86 130 109 130 Q132 130 129 154 Q122 139 104 142 Q96 144 89 154 Z" fill="#111827" />
        <circle className="adm-eye" cx="107" cy="156" r="2.1" fill="#111827" />
        <circle className="adm-eye" cx="120" cy="156" r="2.1" fill="#111827" />
        <path d="M108 163 Q114 168 120 163" fill="none" stroke="#9A3412" strokeWidth="1.8" strokeLinecap="round" />
      </g>

      {/* lengan + kaca pembesar menelusuri hasil */}
      <g className="stf-lens">
        <path d="M126 193 Q148 206 162 188" fill="none" stroke="#C4B5FD" strokeWidth="13" strokeLinecap="round" />
        <line x1="162" y1="188" x2="174" y2="176" stroke="#1F2937" strokeWidth="6" strokeLinecap="round" />
        <circle cx="186" cy="164" r="17" fill="#fff" fillOpacity="0.25" stroke="#FDE68A" strokeWidth="5" />
        <circle cx="163" cy="188" r="6.5" fill="#F2B38C" />
      </g>

      {/* kilau */}
      <g fill="#fff" className="adm-twinkle">
        <path d="M56 52 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 z" />
        <path d="M130 62 l2 6 6 2 -6 2 -2 6 -2 -6 -6 -2 6 -2 z" style={{ animationDelay: '1.2s' }} />
      </g>
    </svg>
  )
}

const BENTO_TONES = {
  sky: { box: 'bg-[#0284C7] border-[#0369A1] text-white', label: 'text-[#E0F2FE]', foot: 'text-[#E0F2FE]', icon: 'border-white/40 text-white', bar: 'bg-white', track: 'bg-white/25' },
  pale: { box: 'bg-[#E0F2FE] border-[#BAE6FD] text-[#0C4A6E]', label: 'text-[#0369A1]', foot: 'text-[#0369A1]', icon: 'border-[#0284C7]/40 text-[#0284C7]', bar: 'bg-[#0284C7]', track: 'bg-white' },
  deep: { box: 'bg-[#0369A1] border-[#075985] text-white', label: 'text-[#BAE6FD]', foot: 'text-[#BAE6FD]', icon: 'border-white/40 text-white', bar: 'bg-[#BAE6FD]', track: 'bg-white/20' },
  paper: { box: 'bg-white border-[#CFE3F1] text-[#1A1D21]', label: 'text-[#5B6166]', foot: 'text-[#5B6166]', icon: 'border-[#CFE3F1] text-[#0284C7]', bar: 'bg-[#0284C7]', track: 'bg-[#E0F2FE]' },
} as const

/** Ubin metrik gaya bento: isian datar bervariasi, angka serif besar, tanpa gradien. */
function BentoTile({
  tone, label, value, unit, foot, href, icon: Icon, percent,
}: {
  tone: keyof typeof BENTO_TONES
  label: string
  value: string
  unit?: string
  foot: string
  href: string
  icon: React.ComponentType<{ className?: string }>
  percent?: number
}) {
  const c = BENTO_TONES[tone]
  return (
    <Link
      href={href}
      className={`group flex min-h-[148px] flex-col justify-between rounded-3xl border p-5 transition-colors hover:brightness-[0.97] ${c.box}`}
    >
      <div className="flex items-start justify-between gap-3">
        <span className={`font-mono text-[10px] font-semibold uppercase tracking-[0.14em] ${c.label}`}>{label}</span>
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border ${c.icon}`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <div>
        <p className="font-serif text-[34px] font-bold leading-none tabular-nums">
          {value}
          {unit && <span className={`ml-1.5 font-sans text-sm font-semibold ${c.label}`}>{unit}</span>}
        </p>
        {percent !== undefined && (
          <div className={`mt-3 h-1.5 w-full overflow-hidden rounded-full ${c.track}`}>
            <div className={`h-full rounded-full ${c.bar}`} style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
          </div>
        )}
        <p className={`mt-2 text-xs ${c.foot}`}>{foot}</p>
      </div>
    </Link>
  )
}

/** Siklus dokumen: tiap tahap diberi ikon (bukan angka) dan jumlah berkas ditulis jelas dengan satuannya. */
function LifecycleStepper({
  steps, side,
}: {
  steps: { key: string; label: string; sub: string; count: number; note?: string; link?: string; href: string; icon: React.ComponentType<{ className?: string }> }[]
  side: { key: string; label: string; count: number; href: string }[]
}) {
  return (
    <div className="rounded-3xl border border-[#CFE3F1] bg-white px-6 py-5">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-[#1A1D21]">Siklus Dokumen</h2>
          <p className="mt-0.5 text-xs text-[#5B6166]">Jumlah berkas di setiap tahap, seluruh unit. Satu berkas hanya berada di satu tahap.</p>
        </div>
        <div className="flex items-center gap-2">
          {side.map((s) => (
            <Link
              key={s.key}
              href={s.href}
              className="rounded-full border border-[#B42318]/40 bg-[#FEF3F2] px-3 py-1 text-[11px] font-semibold text-[#B42318] hover:bg-[#FEE4E2]"
            >
              {s.label}: {s.count} berkas
            </Link>
          ))}
        </div>
      </div>
      <ol className="grid grid-cols-1 gap-5 md:grid-cols-3 md:gap-0">
        {steps.map((s, i) => {
          const Icon = s.icon
          return (
            <li key={s.key} className="relative md:pr-6">
              {i < steps.length - 1 && (
                <div aria-hidden className="absolute left-14 right-2 top-5 hidden items-center md:flex">
                  <span className="h-px flex-1 bg-[#7DD3FC]" />
                  {s.link && (
                    <span className="mx-2 rounded-full border border-[#BAE6FD] bg-[#F0F9FF] px-2 py-0.5 text-[10px] font-semibold text-[#0369A1]">
                      {s.link}
                    </span>
                  )}
                  <span className="h-px flex-1 bg-[#7DD3FC]" />
                  <span className="text-[#7DD3FC]">›</span>
                </div>
              )}
              <Link href={s.href} className="group block">
                <span className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-[#0284C7] bg-[#E0F2FE] text-[#0284C7]">
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <span className="mt-2.5 block text-[13px] font-semibold text-[#1A1D21] group-hover:text-[#0284C7]">{s.label}</span>
                <span className="mt-0.5 block font-serif text-[28px] font-bold leading-none tabular-nums text-[#1A1D21]">
                  {s.count}
                  <span className="ml-1.5 font-sans text-xs font-semibold text-[#5B6166]">berkas</span>
                </span>
                <span className="mt-1.5 block text-[11px] text-[#8C9399]">{s.sub}</span>
                {s.note && (
                  <span className="mt-1.5 inline-block rounded-full border border-[#D99A1E]/50 bg-[#FEF7E0] px-2 py-0.5 text-[10px] font-semibold text-[#9A6700]">
                    {s.note}
                  </span>
                )}
              </Link>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** Judul banner: tiap kata naik dari balik garis, berurutan. */
function BannerWords({ text }: { text: string }) {
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {text.split(' ').map((w, i) => (
          <span key={i} className="inline-block overflow-hidden align-bottom pb-1 -mb-1">
            <span className="banner-word inline-block" style={{ animationDelay: `${180 + i * 90}ms` }}>
              {w}
              {'\u00A0'}
            </span>
          </span>
        ))}
      </span>
    </>
  )
}

function getInitials(name: string) {
  return name
    .replace(/\(.*\)/, '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')
}

// ============================================================
// HALAMAN DASHBOARD
// ============================================================
function DashboardBody({ overrideRole }: { overrideRole?: UserRole }) {
  const { name, role: sessionRole } = useAppUser()
  const userRole = overrideRole || sessionRole
  const isSuperadmin = userRole === 'superadmin'
  const isPicAktif = userRole === 'pic_aktif'
  const isAtasanAktif = userRole === 'atasan_aktif'
  const isPicInaktif = userRole === 'pic_inaktif'
  const isAtasanInaktif = userRole === 'atasan_inaktif'
  const isStaff = userRole === 'staff'
  const isInaktifRole = isPicInaktif || isAtasanInaktif
  const firstName = name.split(' ')[0] || name
  const router = useRouter()

  const [supabase] = useState(() => createClient())
  const [documents, setDocuments] = useState<DocumentItem[]>([])
  // Agregat KPI + tren dari server (/api/dashboard/agregat): angka persis,
  // tidak terpotong batas baris PostgREST. Null = pakai hitungan klien.
  const [agregat, setAgregat] = useState<{
    kpi: Record<string, number>
    tren: { tahun: string; berkas: number; boks: number; inaktif: number; aktif: number; menunggu: number; lembar: number }[]
  } | null>(null)
  const [inaktifDocuments, setInaktifDocuments] = useState<DocumentItem[]>([])
  const [boksList, setBoksList] = useState<BoksItem[]>([])
  const [lokasiList, setLokasiList] = useState<LokasiItem[]>([])
  const [userUnitName, setUserUnitName] = useState<string>('Departemen Keuangan')
  const [userFullName, setUserFullName] = useState<string>(
    name ||
      (isSuperadmin
        ? 'Superadmin System'
        : isAtasanAktif
        ? 'Atasan Arsip'
        : isPicInaktif
        ? 'PIC Arsip Inaktif'
        : isAtasanInaktif
        ? 'Atasan Arsip Inaktif'
        : isStaff
        ? 'Staf Akuntansi'
        : 'PIC Arsip')
  )
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // State khusus Staff: Search & Modal Pinjam
  const [adminSearchQuery, setAdminSearchQuery] = useState<string>('')
  const [staffLoanModalOpen, setStaffLoanModalOpen] = useState<boolean>(false)
  const [staffLoanDocId, setStaffLoanDocId] = useState<string>('')
  const [staffLoanKeperluan, setStaffLoanKeperluan] = useState<string>('')
  const [staffLoanSubmitting, setStaffLoanSubmitting] = useState<boolean>(false)

  // State khusus Superadmin: Total User Terdaftar & Log Aktivitas Terbaru
  const [totalUsers, setTotalUsers] = useState<number>(0)
  const [recentLogs, setRecentLogs] = useState<any[]>([])
  const [logDates7d, setLogDates7d] = useState<string[]>([])

  // State khusus PIC Arsip Inaktif: Antrean Transfer Masuk & Peminjaman
  const [transferAntrean, setTransferAntrean] = useState<any[]>([])
  const [peminjamanList, setPeminjamanList] = useState<any[]>([])
  const [inaktifOpTab, setInaktifOpTab] = useState<'transfer' | 'peminjaman'>('transfer')
  const [verifikasiModal, setVerifikasiModal] = useState<any | null>(null)
  const [verifikasiScannedCode, setVerifikasiScannedCode] = useState<string>('')
  const [verifikasiAlasanTolak, setVerifikasiAlasanTolak] = useState<string>('')
  const [modeTolakTransfer, setModeTolakTransfer] = useState(false)
  const [isVerifikasiSubmitting, setIsVerifikasiSubmitting] = useState<boolean>(false)
  const [pengembalianModal, setPengembalianModal] = useState<any | null>(null)
  const [isPengembalianSubmitting, setIsPengembalianSubmitting] = useState<boolean>(false)

  // Toggle satuan metrik: berkas/lembar vs box
  const [unitMode, setUnitMode] = useState<'berkas' | 'box'>('berkas')

  // Tab Tindakan Prioritas (Priority Action Table)
  const [priorityTab, setPriorityTab] = useState<'ditolak' | 'siap_transfer'>('ditolak')

  // State Aksi Approval & Preview Cepat (Khusus Atasan Aktif)
  const [approvalModal, setApprovalModal] = useState<{
    item: DocumentItem
    type: 'approve' | 'reject' | 'preview' | 'bukti_fisik'
  } | null>(null)
  const [buktiFisikModalData, setBuktiFisikModalData] = useState<{
    loading: boolean
    files: Array<{ id: string; nama_file: string; url: string }>
  }>({ loading: false, files: [] })

  const openBuktiFisikModal = async (doc: DocumentItem) => {
    setApprovalModal({ item: doc, type: 'bukti_fisik' })
    setBuktiFisikModalData({ loading: true, files: [] })
    try {
      const res = await fetch(`/api/dokumen/${doc.id}/bukti-fisik`)
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setBuktiFisikModalData({ loading: false, files: [] })
        return
      }
      setBuktiFisikModalData({ loading: false, files: json.files || [] })
    } catch {
      setBuktiFisikModalData({ loading: false, files: [] })
    }
  }
  const [rejectAlasan, setRejectAlasan] = useState<string>('')
  const [isActionLoading, setIsActionLoading] = useState<boolean>(false)
  const [draftApprovedDialog, setDraftApprovedDialog] = useState<{
    open: boolean
    judul: string
    lokasi: string
  } | null>(null)
  const [actionToast, setActionToast] = useState<{ type: 'success' | 'reject'; text: string } | null>(null)

  const showActionToast = (type: 'success' | 'reject', text: string) => {
    setActionToast({ type, text })
    setTimeout(() => setActionToast(null), 4500)
  }

  // Filter status dokumen untuk tabel umum
  const defaultStatusFilter = useMemo<'semua' | DocStatus>(() => {
    if (userRole === 'pic_inaktif' || userRole === 'atasan_inaktif') return 'inaktif'
    if (userRole === 'pic_aktif' || userRole === 'atasan_aktif') return 'aktif'
    return 'semua'
  }, [userRole])

  const [statusFilter, setStatusFilter] = useState<'semua' | DocStatus>(defaultStatusFilter)
  const [unitDocSearch, setUnitDocSearch] = useState('')
  const [unitDocSort, setUnitDocSort] = useState<'terbaru' | 'terlama' | 'judul_asc' | 'judul_desc'>('terbaru')
  const [unitHeaderStatusOpen, setUnitHeaderStatusOpen] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [isLive, setIsLive] = useState(false)
  const [rakPage, setRakPage] = useState(1)
  const [rakSearch, setRakSearch] = useState('')
  const [rakStatusFilter, setRakStatusFilter] = useState<'semua' | 'kosong' | 'tersedia'>('semua')
  const [priorityModalOpen, setPriorityModalOpen] = useState(false)
  const [tugasTab, setTugasTab] = useState<'retensi' | 'peminjaman' | 'lengkapi'>('retensi')

  const loadData = useCallback(async () => {
    try {
      const {
        data: { user },
        error: authErr,
      } = await supabase.auth.getUser()
      if (authErr || !user) {
        setErrorMsg('Anda belum masuk. Silakan masuk terlebih dahulu untuk melihat dasbor.')
        setLoading(false)
        return
      }

      // Ambil profil pengguna & unit organisasi
      const { data: profile } = await supabase
        .from('profiles')
        .select(`
          id,
          nama_lengkap,
          email,
          role,
          unit_id,
          unit_organisasi:unit_id ( id, nama, kode_perusahaan )
        `)
        .eq('id', user.id)
        .single()

      const unitNama = (profile?.unit_organisasi as any)?.nama || 'Departemen Keuangan'
      setUserUnitName(unitNama)
      setUserFullName(profile?.nama_lengkap || profile?.email || name || 'PIC Arsip Aktif')

      // 1. Ambil dokumen milik unit PIC (atau semua jika superadmin).
      // Query dibuat ulang per halaman dan diambil sampai habis agar
      // daftar/antrean tidak terpotong batas baris PostgREST.
      const buatDocQuery = () => supabase
        .from('dokumen')
        .select(`
          id,
          kode_arsip,
          nomor_dokumen,
          nomor_ppl,
          judul,
          status,
          ukuran_file,
          created_at,
          tanggal_dokumen,
          tanggal_kadaluarsa,
          boks_id,
          unit_id,
          lokasi_saat_ini,
          alasan_penolakan,
          jumlah_halaman,
          file_path,
          bucket,
          kategori_dokumen ( nama ),
          dokumen_boks ( boks_id ),
          pemegang:profiles!dokumen_pemegang_saat_ini_fkey ( nama_lengkap, email ),
          pemilik:profiles!dokumen_pemilik_id_fkey ( nama_lengkap, email )
        `)
        .order('created_at', { ascending: false })

      // Role efektif (mendukung demo_role switcher)
      const effectiveRole = overrideRole || profile?.role || userRole

      if (effectiveRole === 'pic_inaktif' || effectiveRole === 'atasan_inaktif') {
        setUserUnitName('Gudang Sentral / Record Center')
        setUserFullName(
          profile?.nama_lengkap ||
            profile?.email ||
            name ||
            (effectiveRole === 'atasan_inaktif' ? 'Atasan Arsip Inaktif' : 'PIC Arsip Inaktif')
        )
      } else if (effectiveRole === 'staff') {
        setUserUnitName(unitNama)
        setUserFullName(profile?.nama_lengkap || profile?.email || name || 'Staf Akuntansi')
      }

      // RLS per unit organisasi: Khusus pic_aktif & atasan_aktif
      // Untuk superadmin: TIDAK difilter unit (data global agregat seluruh perusahaan)
      // Untuk pic_inaktif & atasan_inaktif: Hanya dokumen inaktif yang tersimpan di Record Center
      // Untuk staff: Dokumen berstatus aktif dan inaktif resmi (akses baca)
      const terapkanCakupan = (query: ReturnType<typeof buatDocQuery>) => {
        if (effectiveRole === 'pic_aktif' || effectiveRole === 'atasan_aktif') {
          return profile?.unit_id
            ? query.or(`unit_id.eq.${profile.unit_id},pemilik_id.eq.${user.id}`)
            : query.eq('pemilik_id', user.id)
        }
        if (effectiveRole === 'pic_inaktif' || effectiveRole === 'atasan_inaktif') {
          return query.eq('status', 'inaktif')
        }
        if (effectiveRole === 'staff') {
          return query.in('status', ['aktif', 'inaktif'])
        }
        return query
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const docData: any[] = []
      for (let dari = 0; ; dari += 1000) {
        const { data, error: docError } = await terapkanCakupan(buatDocQuery()).range(
          dari,
          dari + 999
        )
        if (docError) throw docError
        docData.push(...(data || []))
        if (!data || data.length < 1000) break
      }

      // Agregat KPI + tren persis dari server; gagal = fallback hitungan klien.
      try {
        const resAgregat = await fetch('/api/dashboard/agregat')
        if (resAgregat.ok) {
          const jsonAgregat = await resAgregat.json()
          if (jsonAgregat?.kpi && Array.isArray(jsonAgregat?.tren)) {
            setAgregat({ kpi: jsonAgregat.kpi, tren: jsonAgregat.tren })
          }
        }
      } catch (agregatErr) {
        console.error('Error load agregat dashboard:', agregatErr)
      }

      // 2. Ambil dokumen Inaktif untuk Card 4 ("Gudang Inaktif") sebagai
      // referensi peminjaman — berhalaman sampai habis.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const inaktifData: any[] = []
      for (let dari = 0; ; dari += 1000) {
        const { data, error } = await supabase
          .from('dokumen')
          .select(`
            id,
            kode_arsip,
            nomor_dokumen,
            judul,
            status,
            boks_id,
            jumlah_halaman,
            dokumen_boks ( boks_id )
          `)
          .eq('status', 'inaktif')
          .order('id', { ascending: true })
          .range(dari, dari + 999)
        if (error) {
          console.error('Error dokumen inaktif:', error)
          break
        }
        inaktifData.push(...(data || []))
        if (!data || data.length < 1000) break
      }

      // 3. Ambil box — berhalaman sampai habis (okupansi rak harus persis)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const boksData: any[] = []
      for (let dari = 0; ; dari += 1000) {
        const { data, error: boksError } = await supabase
          .from('boks')
          .select('id, nomor_boks, status, rak_id')
          .order('id', { ascending: true })
          .range(dari, dari + 999)
        if (boksError) {
          console.warn('Gagal memuat boks:', boksError?.message || 'Unknown error')
          break
        }
        boksData.push(...(data || []))
        if (!data || data.length < 1000) break
      }

      // 4. Ambil lokasi — berhalaman sampai habis
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const lokData: any[] = []
      for (let dari = 0; ; dari += 1000) {
        const { data, error: lokError } = await supabase
          .from('lokasi')
          .select('id, nama, tingkat, parent_id')
          .order('id', { ascending: true })
          .range(dari, dari + 999)
        if (lokError) {
          console.warn('Gagal memuat lokasi:', lokError?.message || 'Unknown error')
          break
        }
        lokData.push(...(data || []))
        if (!data || data.length < 1000) break
      }

      // 5. Data khusus Superadmin (Total Pengguna & Log Audit Aktivitas Terbaru)
      if (effectiveRole === 'superadmin') {
        try {
          const { count: uCount, data: uList } = await supabase
            .from('profiles')
            .select('id', { count: 'exact' })
          setTotalUsers(uCount ?? (uList?.length || 0))
        } catch (uErr) {
          console.error('Error load users count:', uErr)
        }

        try {
          const { data: logsData } = await supabase
            .from('log_aktivitas')
            .select(`
              id, aksi, keterangan, created_at,
              dokumen:dokumen_id ( id, kode_arsip, judul ),
              user:user_id ( id, nama_lengkap, email, role, jabatan )
            `)
            .order('created_at', { ascending: false })
            .limit(10)
          setRecentLogs(logsData || [])
        } catch (lErr) {
          console.error('Error load recent logs:', lErr)
        }

        try {
          const since = new Date(Date.now() - 8 * 86400000).toISOString()
          const { data: heatData } = await supabase
            .from('log_aktivitas')
            .select('created_at')
            .gte('created_at', since)
            .order('created_at', { ascending: false })
            .limit(5000)
          setLogDates7d((heatData || []).map((r: { created_at: string }) => r.created_at))
        } catch (hErr) {
          console.error('Error load log heatmap:', hErr)
        }
      }

      // 6. Data khusus PIC Arsip Inaktif, Atasan Arsip Inaktif, & Staff (Antrean Transfer Masuk & Peminjaman Berjalan)
      if (effectiveRole === 'pic_inaktif' || effectiveRole === 'atasan_inaktif' || effectiveRole === 'staff') {
        if (effectiveRole === 'pic_inaktif' || effectiveRole === 'atasan_inaktif') {
          try {
            const res = await fetch('/api/transfer-arsip/antrean')
            if (res.ok) {
              const json = await res.json()
              setTransferAntrean(json.antrean || json.data || [])
            }
          } catch (tErr) {
            console.error('Error load transfer antrean:', tErr)
          }
        }

        try {
          const res = await fetch('/api/peminjaman')
          if (res.ok) {
            const json = await res.json()
            setPeminjamanList(json.data || [])
          }
        } catch (pErr) {
          console.error('Error load peminjaman:', pErr)
        }
      }

      setBoksList(boksData)
      setLokasiList(lokData)

      const mapDocItem = (d: any): DocumentItem => {
        const diff = d.tanggal_kadaluarsa
          ? Math.max(0, Math.ceil((new Date(d.tanggal_kadaluarsa).getTime() - Date.now()) / 86_400_000))
          : null
        const bytes = d.ukuran_file
        let sizeStr = '-'
        if (bytes) {
          sizeStr = bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
        }

        let waktuStr = 'Baru saja'
        if (d.created_at) {
          const msDiff = Date.now() - new Date(d.created_at).getTime()
          const mins = Math.floor(msDiff / 60000)
          const hours = Math.floor(mins / 60)
          const days = Math.floor(hours / 24)
          if (mins < 60) waktuStr = `${Math.max(1, mins)} mnt lalu`
          else if (hours < 24) waktuStr = `${hours} jam lalu`
          else if (days === 1) waktuStr = 'Kemarin'
          else waktuStr = `${days} hari lalu`
        }

        const pemegangNama =
          d.pemegang?.nama_lengkap || d.pemegang?.email || d.pemilik?.nama_lengkap || d.pemilik?.email || 'PIC Unit'

        const boksIds: string[] = []
        if (Array.isArray(d.dokumen_boks) && d.dokumen_boks.length > 0) {
          d.dokumen_boks.forEach((item: any) => {
            if (item.boks_id) boksIds.push(item.boks_id)
          })
        }
        if (boksIds.length === 0 && d.boks_id) {
          boksIds.push(d.boks_id)
        }

        return {
          id: d.id,
          kode_arsip: d.kode_arsip,
          judul: d.judul,
          nomor_surat: d.nomor_dokumen || '-',
          nomor_ppl: d.nomor_ppl || null,
          kategori: d.kategori_dokumen?.nama || 'Keuangan',
          status: d.status as DocStatus,
          pemegang: pemegangNama,
          pengentri_nama: d.pemilik?.nama_lengkap || d.pemilik?.email || 'PIC Arsip',
          waktu: waktuStr,
          sisa_hari: diff,
          ukuran_file: sizeStr,
          created_at: d.created_at || null,
          tanggal_dokumen: d.tanggal_dokumen || null,
          tanggal_kadaluarsa: d.tanggal_kadaluarsa || null,
          lokasi_saat_ini: d.lokasi_saat_ini || 'Ruang Arsip Aktif',
          alasan_penolakan: d.alasan_penolakan || null,
          unit_id: d.unit_id || null,
          boks_id: d.boks_id || (boksIds[0] || null),
          boks_ids: boksIds,
          jumlah_halaman: d.jumlah_halaman || 1,
          file_path: d.file_path || null,
          bucket: d.bucket || null,
        }
      }

      setDocuments(docData.map(mapDocItem))
      setInaktifDocuments(inaktifData.map(mapDocItem))
      setErrorMsg(null)
    } catch (err) {
      console.error('Gagal memuat dashboard:', err)
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data dari Supabase live.')
    } finally {
      setLoading(false)
    }
  }, [supabase, name])

  useEffect(() => {
    loadData()

    let debounce: ReturnType<typeof setTimeout> | undefined
    const reloadSoon = () => {
      clearTimeout(debounce)
      debounce = setTimeout(() => loadData(), 400)
    }

    const channel = supabase
      .channel('dashboard-dokumen')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dokumen' }, reloadSoon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'boks' }, reloadSoon)
      .subscribe((status) => setIsLive(status === 'SUBSCRIBED'))

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') loadData()
    }, 30_000)

    const onVisible = () => {
      if (document.visibilityState === 'visible') loadData()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      clearTimeout(debounce)
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
      supabase.removeChannel(channel)
    }
  }, [supabase, loadData])

  // Helper box unik
  const countBoxesForDocs = useCallback(
    (docList: DocumentItem[]) => {
      const boksIds = new Set<string>()
      docList.forEach((d) => {
        if (d.boks_ids && d.boks_ids.length > 0) {
          d.boks_ids.forEach((bid) => boksIds.add(bid))
        } else if (d.boks_id) {
          boksIds.add(d.boks_id)
        }
      })
      return boksIds.size
    },
    []
  )

  // Metrik 4 Kartu Ringkasan
  const docsAktif = useMemo(() => documents.filter((d) => d.status === 'aktif'), [documents])
  const docsMenunggu = useMemo(() => documents.filter((d) => d.status === 'menunggu_persetujuan'), [documents])
  const docsAkanKadaluarsa = useMemo(
    () => documents.filter((d) => d.status === 'aktif' && d.sisa_hari !== null && d.sisa_hari <= 90),
    [documents]
  )
  const docsDitolak = useMemo(() => documents.filter((d) => d.status === 'ditolak'), [documents])
  const docsDibatalkan = useMemo(() => documents.filter((d) => d.status === 'dibatalkan'), [documents])

  const totalAktif = agregat?.kpi.totalAktif ?? docsAktif.length
  const totalAktifBoks = agregat?.kpi.totalAktifBoks ?? countBoxesForDocs(docsAktif)

  const totalMenunggu = agregat?.kpi.totalMenunggu ?? docsMenunggu.length
  const totalMenungguBoks = agregat?.kpi.totalMenungguBoks ?? countBoxesForDocs(docsMenunggu)

  const totalAkanKadaluarsa = agregat?.kpi.totalAkanKadaluarsa ?? docsAkanKadaluarsa.length
  const totalAkanKadaluarsaBoks = agregat?.kpi.totalAkanKadaluarsaBoks ?? countBoxesForDocs(docsAkanKadaluarsa)

  const totalDibatalkan = agregat?.kpi.totalDibatalkan ?? docsDibatalkan.length
  const totalDibatalkanBoks = agregat?.kpi.totalDibatalkanBoks ?? countBoxesForDocs(docsDibatalkan)

  // Card 4: Dokumen Inaktif dari Record Center
  const totalInaktif = agregat?.kpi.totalInaktif ?? (isInaktifRole ? (documents.length || inaktifDocuments.length) : inaktifDocuments.length)
  const totalInaktifBoks = agregat?.kpi.totalInaktifBoks ?? (isInaktifRole ? (countBoxesForDocs(documents) || countBoxesForDocs(inaktifDocuments)) : countBoxesForDocs(inaktifDocuments))

  // Metrik Khusus PIC Arsip Inaktif
  const totalTransferMenunggu = transferAntrean.length
  const totalDipinjam = useMemo(
    () => peminjamanList.filter((p) => p.status === 'Dipinjam').length,
    [peminjamanList]
  )
  const totalJatuhTempo = useMemo(() => {
    const now = new Date()
    return peminjamanList.filter((p) => {
      if (p.status !== 'Dipinjam') return false
      if (!p.tanggal_kembali) return false
      const d = new Date(p.tanggal_kembali)
      const diffDays = Math.ceil((d.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
      return diffDays <= 3 || d < now
    }).length
  }, [peminjamanList])

  // Metrik & Aksi Khusus Staff
  const totalArsipTersedia = useMemo(() => {
    return (
      agregat?.kpi.totalArsipTersedia ??
      documents.filter((d) => d.status === 'aktif' || d.status === 'inaktif').length
    )
  }, [documents, agregat])

  const myPinjamanAktif = useMemo(() => {
    return peminjamanList.filter((p) => p.status === 'Dipinjam')
  }, [peminjamanList])

  const myMenungguPinjam = useMemo(() => {
    return peminjamanList.filter((p) => p.status === 'Diajukan')
  }, [peminjamanList])

  const myOverdueLoans = useMemo(() => {
    const now = new Date()
    return myPinjamanAktif.filter((p) => {
      if (!p.tanggal_kembali) return false
      return new Date(p.tanggal_kembali) < now
    })
  }, [myPinjamanAktif])

  const myNearestDue = useMemo(() => {
    const withDueDate = myPinjamanAktif
      .filter((p) => p.tanggal_kembali)
      .sort((a, b) => new Date(a.tanggal_kembali).getTime() - new Date(b.tanggal_kembali).getTime())
    return withDueDate[0] || null
  }, [myPinjamanAktif])

  const staffRecentDocs = useMemo(() => {
    return documents
      .filter((d) => d.status === 'aktif' || d.status === 'inaktif')
      .slice(0, 10)
  }, [documents])

  const handleStaffLoanSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!staffLoanDocId) {
      showActionToast('reject', 'Pilih dokumen inaktif yang ingin dipinjam.')
      return
    }
    if (!staffLoanKeperluan.trim()) {
      showActionToast('reject', 'Wajib mengisi keperluan peminjaman.')
      return
    }
    const jumlahKata = hitungJumlahKata(staffLoanKeperluan)
    if (jumlahKata < MIN_KATA_KEPERLUAN) {
      showActionToast('reject', `Keperluan peminjaman minimal ${MIN_KATA_KEPERLUAN} kata (saat ini ${jumlahKata} kata).`)
      return
    }
    setStaffLoanSubmitting(true)
    try {
      const res = await fetch('/api/peminjaman/ajukan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dokumen_id: staffLoanDocId,
          keperluan: staffLoanKeperluan.trim(),
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Gagal mengajukan peminjaman.')
      showActionToast('success', 'Pengajuan peminjaman berhasil dikirim ke PIC Arsip Inaktif.')
      setStaffLoanModalOpen(false)
      setStaffLoanDocId('')
      setStaffLoanKeperluan('')
      await loadData()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal mengajukan peminjaman.'
      showActionToast('reject', msg)
    } finally {
      setStaffLoanSubmitting(false)
    }
  }

  // Handler Verifikasi Transfer Khusus PIC Inaktif
  const handleVerifikasiTransfer = async (aksi: 'terima' | 'tolak') => {
    if (!verifikasiModal) return
    setIsVerifikasiSubmitting(true)
    try {
      if (aksi === 'tolak' && !verifikasiAlasanTolak.trim()) {
        showActionToast('reject', 'Wajib mengisi alasan penolakan berkas transfer.')
        setIsVerifikasiSubmitting(false)
        return
      }

      const res = await fetch(`/api/transfer-arsip/${verifikasiModal.id}/verifikasi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aksi,
          scanned_kode_arsip: verifikasiScannedCode.trim(),
          alasan_penolakan: verifikasiAlasanTolak.trim(),
        }),
      })

      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error || 'Gagal memproses verifikasi transfer.')
      }

      if (aksi === 'terima') {
        showActionToast(
          'success',
          `Berkas ${verifikasiModal.dokumen?.kode_arsip || ''} berhasil diterima dan dialokasikan ke Rak Inaktif 01.`
        )
      } else {
        showActionToast(
          'reject',
          `Transfer berkas ditolak. Berkas tetap berstatus Aktif di unit asal.`
        )
      }

      setVerifikasiModal(null)
      setVerifikasiAlasanTolak('')
      setVerifikasiScannedCode('')
      await loadData()
    } catch (err: unknown) {
      console.error('Error verifikasi transfer:', err)
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan sistem saat verifikasi.'
      showActionToast('reject', msg)
    } finally {
      setIsVerifikasiSubmitting(false)
    }
  }

  // Handler Konfirmasi Pengembalian Peminjaman Inaktif
  const handleKembalikanPeminjaman = async (peminjamanId: string, kodeArsip: string) => {
    setIsPengembalianSubmitting(true)
    try {
      const res = await fetch(`/api/peminjaman/${peminjamanId}/kembali`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      })
      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error || 'Gagal mencatat pengembalian berkas.')
      }

      showActionToast(
        'success',
        `Pengembalian berkas ${kodeArsip} berhasil dicatat. Status dokumen tetap Inaktif di Gudang Record Center.`
      )
      setPengembalianModal(null)
      await loadData()
    } catch (err: unknown) {
      console.error('Error catat pengembalian:', err)
      const msg = err instanceof Error ? err.message : 'Gagal mencatat pengembalian berkas.'
      showActionToast('reject', msg)
    } finally {
      setIsPengembalianSubmitting(false)
    }
  }

  // Handler Approval & Reject untuk Atasan Aktif
  const handleApproveAction = async (doc: DocumentItem) => {
    setIsActionLoading(true)
    try {
      const res = await fetch(`/api/dokumen/${doc.id}/approve`, {
        method: 'POST',
      })
      const data = await res.json()
      if (!res.ok) {
        const errMsg = String(data.error || 'Gagal menyetujui dokumen.')
        if (
          errMsg.includes('Draft') ||
          errMsg.includes('Menunggu Hardcopy') ||
          errMsg.includes('Berkas fisik wajib')
        ) {
          setApprovalModal(null)
          setDraftApprovedDialog({
            open: true,
            judul: doc.judul,
            lokasi: doc.lokasi_saat_ini || 'Rak/Boks yang Anda pilih',
          })
          return
        }
        throw new Error(errMsg)
      }

      showActionToast(
        'success',
        `Dokumen ${doc.kode_arsip} berhasil disahkan menjadi Aktif (+3 Tahun) dan QR label diterbitkan.`
      )
      setApprovalModal(null)
      await loadData()
    } catch (err: unknown) {
      console.error('Error saat menyetujui dokumen:', err)
      const msg = err instanceof Error ? err.message : 'Gagal menyetujui dokumen.'
      showActionToast('reject', msg)
    } finally {
      setIsActionLoading(false)
    }
  }

  const handleRejectAction = async () => {
    if (!approvalModal?.item) return
    const doc = approvalModal.item
    const alasan = rejectAlasan.trim()
    if (!alasan) {
      showActionToast('reject', 'Alasan penolakan wajib diisi.')
      return
    }

    setIsActionLoading(true)
    try {
      const res = await fetch(`/api/dokumen/${doc.id}/tolak`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alasan }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Gagal menolak dokumen.')

      showActionToast('reject', `Dokumen ${doc.kode_arsip} telah ditolak dan dikembalikan ke PIC Arsip Aktif.`)
      setApprovalModal(null)
      setRejectAlasan('')
      await loadData()
    } catch (err: unknown) {
      console.error('Error saat menolak dokumen:', err)
      const msg = err instanceof Error ? err.message : 'Gagal menolak dokumen.'
      showActionToast('reject', msg)
    } finally {
      setIsActionLoading(false)
    }
  }

  // Hitung Okupansi / Kapasitas per Ruangan & Rak
  const rakOccupancyList: RakOccupancy[] = useMemo(() => {
    if (lokasiList.length === 0) return []

    const lokasiMap = new Map<string, LokasiItem>(lokasiList.map((l) => [l.id, l]))
    const raks = lokasiList.filter((l) => l.tingkat === 'Rak')

    return raks.map((rak) => {
      const ruangan = rak.parent_id ? lokasiMap.get(rak.parent_id) : undefined
      const gedung = ruangan?.parent_id ? lokasiMap.get(ruangan.parent_id) : undefined

      const boksDiRak = boksList.filter((b) => b.rak_id === rak.id)
      // Kapasitas dihitung dari jumlah box (bukan jumlah lembar)
      const totalLembar = boksDiRak.length
      const kapasitasMaks = Math.max(boksDiRak.length, Number(rak.kapasitas_boks) || 5)
      const persen = kapasitasMaks > 0 ? Math.min(100, Math.round((totalLembar / kapasitasMaks) * 100)) : 0

      return {
        rakId: rak.id,
        rakNama: rak.nama,
        ruanganNama: ruangan?.nama || 'Ruang Arsip Aktif',
        gedungNama: gedung?.nama || 'Gedung Utama',
        totalBoks: boksDiRak.length,
        totalLembar,
        kapasitasMaksLembar: kapasitasMaks,
        persenTerpakai: persen,
      }
    })
  }, [lokasiList, boksList])

  // Filter rak untuk tampilan widget okupansi (Superadmin melihat semua, PIC/Atasan Aktif hanya melihat rak aktif)
  const displayedRakList = useMemo(() => {
    if (isSuperadmin) return rakOccupancyList
    // Kecualikan rak inaktif / gudang inaktif / record center dari widget Ruang Arsip Aktif
    return rakOccupancyList.filter((rak) => {
      const isRecordCenter =
        rak.ruanganNama.toLowerCase().includes('inaktif') ||
        rak.gedungNama.toLowerCase().includes('inaktif') ||
        rak.rakNama.toLowerCase().includes('inaktif') ||
        rak.gedungNama.toLowerCase().includes('record')
      return !isRecordCenter
    })
  }, [rakOccupancyList, isSuperadmin])

  // Hitung Okupansi Global (Fasilitas Fisik Seluruh Perusahaan untuk Superadmin)
  const totalGlobalLembar = useMemo(() => boksList.length, [boksList])
  const totalGlobalKapasitas = useMemo(
    () => rakOccupancyList.reduce((acc, r) => acc + r.kapasitasMaksLembar, 0),
    [rakOccupancyList]
  )
  const globalOccupancyPercent = useMemo(
    () =>
      totalGlobalKapasitas > 0
        ? Math.min(100, Math.round((totalGlobalLembar / totalGlobalKapasitas) * 100))
        : 0,
    [totalGlobalLembar, totalGlobalKapasitas]
  )

  // Agregat Fasilitas Utama: Ruang Arsip Aktif (Gedung A) & Ruang Simpan Inaktif (Gedung Inaktif)
  const fasilitasUtama = useMemo(() => {
    let aktifLembar = 0
    let aktifKapasitas = 0
    let aktifBoks = 0

    let inaktifLembar = 0
    let inaktifKapasitas = 0
    let inaktifBoks = 0

    rakOccupancyList.forEach((rak) => {
      const isRecordCenter =
        rak.ruanganNama.toLowerCase().includes('inaktif') ||
        rak.gedungNama.toLowerCase().includes('inaktif') ||
        rak.gedungNama.toLowerCase().includes('record')

      if (isRecordCenter) {
        inaktifLembar += rak.totalLembar
        inaktifKapasitas += rak.kapasitasMaksLembar
        inaktifBoks += rak.totalBoks
      } else {
        aktifLembar += rak.totalLembar
        aktifKapasitas += rak.kapasitasMaksLembar
        aktifBoks += rak.totalBoks
      }
    })

    const aktifPersen =
      aktifKapasitas > 0 ? Math.min(100, Math.round((aktifLembar / aktifKapasitas) * 100)) : 0
    const inaktifPersen =
      inaktifKapasitas > 0 ? Math.min(100, Math.round((inaktifLembar / inaktifKapasitas) * 100)) : 0

    return {
      aktif: {
        nama: 'Ruang Arsip Aktif (Gedung A)',
        gedung: 'Gedung A • Lantai 1',
        totalLembar: aktifLembar,
        kapasitasMaks: aktifKapasitas || 1,
        totalBoks: aktifBoks,
        persen: aktifPersen,
      },
      inaktif: {
        nama: 'Ruang Simpan Inaktif (Gedung Inaktif)',
        gedung: 'Gedung Inaktif • Record Center',
        totalLembar: inaktifLembar,
        kapasitasMaks: inaktifKapasitas || 1,
        totalBoks: inaktifBoks,
        persen: inaktifPersen,
      },
    }
  }, [rakOccupancyList])

  // Rekap Total Rak Terdaftar untuk Superadmin
  const totalRakCount = useMemo(() => {
    const fromLokasi = lokasiList.filter((l) => l.tingkat === 'Rak').length
    if (fromLokasi > 0) return fromLokasi
    if (rakOccupancyList.length > 0) return rakOccupancyList.length
    return 14
  }, [lokasiList, rakOccupancyList])

  // Data Khusus Widget "Kapasitas & Okupansi Ruang Arsip Unit" untuk Atasan Arsip Aktif
  const okupansiRuangUnit = useMemo(() => {
    // 1. Identifikasi nama ruangan unit Atasan
    const cleanUnit = (userUnitName || '').replace(/^(departemen|divisi|unit)\s+/i, '').trim()
    const matchRoom = lokasiList.find(
      (l) => l.tingkat === 'Ruangan' && cleanUnit && l.nama.toLowerCase().includes(cleanUnit.toLowerCase())
    )

    let subjudul = 'Gedung A • Ruang Arsip Aktif'
    if (matchRoom) {
      const parentGedung = matchRoom.parent_id ? lokasiList.find((l) => l.id === matchRoom.parent_id) : undefined
      subjudul = `${parentGedung?.nama || 'Gedung A'} • ${matchRoom.nama}`
    } else if (userUnitName) {
      subjudul = `Gedung A • Ruang Arsip ${userUnitName}`
    }

    // 2. Filter rak dan box milik unit
    const unitRakIds = new Set<string>()
    if (matchRoom) {
      lokasiList.filter((l) => l.tingkat === 'Rak' && l.parent_id === matchRoom.id).forEach((r) => unitRakIds.add(r.id))
    }

    let boksUnit = boksList.filter((b) => unitRakIds.has(b.rak_id))

    // Fallback bila box belum ditautkan ke rak ruangan spesifik: kaitkan via boks_id pada dokumen unit
    if (boksUnit.length === 0) {
      const docBoksIds = new Set<string>()
      documents.forEach((d) => {
        if (d.boks_id) docBoksIds.add(d.boks_id)
        if (d.boks_ids) d.boks_ids.forEach((id) => docBoksIds.add(id))
      })
      boksUnit = boksList.filter((b) => docBoksIds.has(b.id))
    }

    // Fallback kedua bila box masih kosong: filter seluruh box aktif non-inaktif
    if (boksUnit.length === 0) {
      boksUnit = boksList.filter((b) => {
        const rak = lokasiList.find((l) => l.id === b.rak_id)
        const room = rak?.parent_id ? lokasiList.find((r) => r.id === rak.parent_id) : undefined
        return !(room?.nama || '').toLowerCase().includes('inaktif')
      })
    }

    // 3. Hitung total lembar terisi dan kapasitas standar (500 lembar per boks)
    // Kapasitas berdasarkan jumlah box (bukan lembar)
    const totalLembar = boksUnit.length
    const rakUnitIds = new Set(boksUnit.map((b) => b.rak_id))
    let totalKapasitas = lokasiList
      .filter((l) => l.tingkat === 'Rak' && rakUnitIds.has(l.id))
      .reduce((sum, l) => sum + (Number(l.kapasitas_boks) || 5), 0)
    totalKapasitas = Math.max(totalKapasitas, totalLembar)

    const persen = totalKapasitas > 0 ? Math.min(100, Math.round((totalLembar / totalKapasitas) * 100)) : 0

    // 4. Hitung rincian box aktif vs penuh
    const boksAktif = boksUnit.filter((b) => (b.status || 'Aktif').toLowerCase() === 'aktif').length
    const boksPenuh = boksUnit.filter((b) => (b.status || '').toLowerCase() === 'penuh').length

    return {
      subjudul,
      totalLembar,
      totalKapasitas,
      persen,
      boksAktif: boksAktif || Math.max(1, boksUnit.length - boksPenuh),
      boksPenuh,
    }
  }, [lokasiList, boksList, documents, userUnitName])

  // Data Khusus Widget "Okupansi Rak Gudang Inaktif" untuk PIC Arsip Inaktif
  const okupansiGudangInaktif = useMemo(() => {
    // 1. Identifikasi lokasi di tingkat Gedung/Ruangan yang merupakan Gudang Inaktif
    const gudangInaktifGedung = lokasiList.find(
      (l) => l.tingkat === 'Gedung' && l.nama.toLowerCase().includes('inaktif')
    )
    const inaktifRuanganIds = new Set(
      lokasiList
        .filter(
          (l) =>
            l.tingkat === 'Ruangan' &&
            (l.parent_id === gudangInaktifGedung?.id || l.nama.toLowerCase().includes('inaktif'))
        )
        .map((l) => l.id)
    )
    const inaktifRacks = lokasiList.filter(
      (l) =>
        l.tingkat === 'Rak' &&
        (inaktifRuanganIds.has(l.parent_id || '') || l.nama.toLowerCase().includes('inaktif'))
    )

    let totalLembarAll = 0
    let totalKapasitasAll = 0
    let boksAktifTotal = 0
    let boksPenuhTotal = 0

    const rackDetails = inaktifRacks.map((rk) => {
      const boksInRak = boksList.filter((b) => b.rak_id === rk.id)
      const lembar = boksInRak.length
      const kapasitas = Math.max(lembar, Number(rk.kapasitas_boks) || 5)

      const persen = Math.min(100, Math.round((lembar / kapasitas) * 100))
      const aktif = boksInRak.filter((b) => (b.status || 'Aktif').toLowerCase() === 'aktif').length
      const penuh = boksInRak.filter((b) => (b.status || '').toLowerCase() === 'penuh').length

      totalLembarAll += lembar
      totalKapasitasAll += kapasitas
      boksAktifTotal += aktif
      boksPenuhTotal += penuh

      return {
        id: rk.id,
        nama: rk.nama,
        boksCount: boksInRak.length,
        totalLembar: lembar,
        totalKapasitas: kapasitas,
        persen,
        boksAktif: aktif,
        boksPenuh: penuh,
      }
    })

    const aggKapasitas = Math.max(1, totalKapasitasAll)
    const aggPersen = Math.min(100, Math.round((totalLembarAll / aggKapasitas) * 100))

    return {
      subjudul: 'Gudang Inaktif • Ruang Arsip Inaktif',
      totalLembar: totalLembarAll,
      totalKapasitas: aggKapasitas,
      persen: aggPersen,
      boksAktif: boksAktifTotal,
      boksPenuh: boksPenuhTotal,
      racks: rackDetails,
    }
  }, [lokasiList, boksList, documents])

  // Ringkasan kapasitas (satuan boks). Card lengkap hanya tampil bila ada yang >= 75%.
  const kapasitasRingkas = useMemo(() => {
    let terisi = 0
    let kapasitas = 0
    let persenTertinggi = 0
    let label = 'Ruang Arsip'
    if (isSuperadmin) {
      terisi = totalGlobalLembar
      kapasitas = totalGlobalKapasitas
      persenTertinggi = rakOccupancyList.reduce((m, r) => Math.max(m, r.persenTerpakai), 0)
      label = 'Seluruh Fasilitas'
    } else if (isPicInaktif) {
      terisi = okupansiGudangInaktif.totalLembar
      kapasitas = okupansiGudangInaktif.totalKapasitas
      persenTertinggi = okupansiGudangInaktif.racks.reduce((m, r) => Math.max(m, r.persen), 0)
      label = 'Gudang Inaktif'
    } else {
      terisi = okupansiRuangUnit.totalLembar
      kapasitas = okupansiRuangUnit.totalKapasitas
      persenTertinggi = okupansiRuangUnit.persen
      label = 'Ruang Simpan Aktif'
    }
    return { terisi, kapasitas, sisa: Math.max(0, kapasitas - terisi), label, perluPerhatian: persenTertinggi >= 75 }
  }, [isSuperadmin, isPicInaktif, totalGlobalLembar, totalGlobalKapasitas, rakOccupancyList, okupansiGudangInaktif, okupansiRuangUnit])

  // Data Khusus Widget "Status Sirkulasi Peminjaman & Kapasitas Box" untuk Atasan Arsip Inaktif
  const statusSirkulasiInaktif = useMemo(() => {
    const now = new Date()
    const pinjamAktif = peminjamanList.filter((p) => p.status === 'Dipinjam')

    const overdueList: any[] = []
    let tepatWaktuCount = 0
    let mendekatiBatasCount = 0
    let lewatJatuhTempoCount = 0

    pinjamAktif.forEach((p) => {
      if (!p.tanggal_kembali) {
        tepatWaktuCount++
        return
      }
      const tglKembali = new Date(p.tanggal_kembali)
      const diffMs = tglKembali.getTime() - now.getTime()
      const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24))

      if (diffDays < 0) {
        lewatJatuhTempoCount++
        overdueList.push({
          ...p,
          hariTerlambat: Math.abs(diffDays),
        })
      } else if (diffDays <= 3) {
        mendekatiBatasCount++
      } else {
        tepatWaktuCount++
      }
    })

    const totalPinjam = pinjamAktif.length

    // Hitung status fisik box di Gudang Inaktif
    const boksInaktifList = boksList.filter((b) => {
      const rak = lokasiList.find((l) => l.id === b.rak_id)
      const ruangan = rak?.parent_id ? lokasiList.find((l) => l.id === rak.parent_id) : undefined
      const gedung = ruangan?.parent_id ? lokasiList.find((l) => l.id === ruangan.parent_id) : undefined
      const isInaktifLoc =
        (rak?.nama || '').toLowerCase().includes('inaktif') ||
        (ruangan?.nama || '').toLowerCase().includes('inaktif') ||
        (gedung?.nama || '').toLowerCase().includes('inaktif') ||
        (b.nomor_boks || '').toLowerCase().includes('inaktif')
      return isInaktifLoc
    })

    const inaktifDocs = documents.filter((d) => d.status === 'inaktif')
    const fallbackBoks = countBoxesForDocs(inaktifDocs.length > 0 ? inaktifDocs : inaktifDocuments)

    const totalBoksTerisi = boksInaktifList.length > 0 ? boksInaktifList.length : Math.max(1, fallbackBoks)
    const boksPenuh = boksInaktifList.filter((b) => (b.status || '').toLowerCase() === 'penuh').length
    const boksTerbuka = Math.max(1, totalBoksTerisi - boksPenuh)

    return {
      totalPinjam,
      tepatWaktuCount,
      mendekatiBatasCount,
      lewatJatuhTempoCount,
      overdueItemFirst: overdueList[0] || null,
      totalBoksTerisi,
      boksPenuh,
      boksTerbuka,
    }
  }, [peminjamanList, boksList, lokasiList, documents, inaktifDocuments])

  // Tren Arsip Tahunan (Responsif terhadap Berkas vs Box dan Peran PIC Inaktif)
  const trenTahunanData = useMemo(() => {
    // Tren persis dari agregat server bila tersedia.
    if (agregat?.tren?.length) return agregat.tren
    const yearsMap = new Map<
      number,
      {
        berkasMasuk: number
        boksMasuk: Set<string>
        inaktifBerkas: number
        aktifBerkas: number
        menungguBerkas: number
        totalLembar: number
      }
    >()
    const currentYr = new Date().getFullYear()
    for (let yr = currentYr - 3; yr <= currentYr; yr++) {
      yearsMap.set(yr, {
        berkasMasuk: 0,
        boksMasuk: new Set(),
        inaktifBerkas: 0,
        aktifBerkas: 0,
        menungguBerkas: 0,
        totalLembar: 0,
      })
    }

    const docSource = isInaktifRole && documents.length === 0 ? inaktifDocuments : documents

    docSource.forEach((d) => {
      const dateRef = isInaktifRole ? (d.tanggal_kadaluarsa || d.created_at) : d.created_at
      if (dateRef) {
        const y = new Date(dateRef).getFullYear()
        if (yearsMap.has(y)) {
          const entry = yearsMap.get(y)!
          entry.berkasMasuk += 1
          entry.totalLembar += Number(d.jumlah_halaman) || 0
          if (d.status === 'aktif') entry.aktifBerkas += 1
          if (d.status === 'menunggu_persetujuan') entry.menungguBerkas += 1
          if (d.boks_ids && d.boks_ids.length > 0) {
            d.boks_ids.forEach((bid) => entry.boksMasuk.add(bid))
          } else if (d.boks_id) {
            entry.boksMasuk.add(d.boks_id)
          }
        }
      }
      if (d.status === 'inaktif' && d.tanggal_kadaluarsa) {
        const y = new Date(d.tanggal_kadaluarsa).getFullYear()
        if (yearsMap.has(y)) {
          yearsMap.get(y)!.inaktifBerkas += 1
        }
      }
    })

    // Untuk PIC & Atasan Inaktif: sertakan juga catatan peminjaman
    if (isInaktifRole) {
      peminjamanList.forEach((p) => {
        if (p.tanggal_pinjam || p.created_at) {
          const y = new Date(p.tanggal_pinjam || p.created_at).getFullYear()
          if (yearsMap.has(y)) {
            yearsMap.get(y)!.inaktifBerkas += 1
          }
        }
      })
    }

    return Array.from(yearsMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([tahun, val]) => ({
        tahun: tahun.toString(),
        berkas: val.berkasMasuk,
        boks: val.boksMasuk.size,
        inaktif: val.inaktifBerkas,
        aktif: val.aktifBerkas,
        menunggu: val.menungguBerkas,
        lembar: val.totalLembar,
      }))
  }, [documents, inaktifDocuments, isInaktifRole, peminjamanList, agregat])

  const maxTren = useMemo(() => {
    const vals = trenTahunanData.map((t) => (unitMode === 'berkas' ? t.berkas : t.boks))
    const highest = Math.max(...vals, 1)
    return Math.ceil(highest * 1.3)
  }, [trenTahunanData, unitMode])

  const activities = useMemo(() => {
    const q = unitDocSearch.trim().toLowerCase()
    const list = documents.filter((d) => {
      if (statusFilter !== 'semua' && d.status !== statusFilter) return false
      if (q) {
        const match =
          d.judul.toLowerCase().includes(q) ||
          d.kode_arsip.toLowerCase().includes(q) ||
          d.pemegang.toLowerCase().includes(q) ||
          d.kategori.toLowerCase().includes(q)
        if (!match) return false
      }
      return true
    })

    return [...list].sort((a, b) => {
      if (unitDocSort === 'judul_asc') return a.judul.localeCompare(b.judul, 'id')
      if (unitDocSort === 'judul_desc') return b.judul.localeCompare(a.judul, 'id')
      const ta = a.created_at ? new Date(a.created_at).getTime() : 0
      const tb = b.created_at ? new Date(b.created_at).getTime() : 0
      return unitDocSort === 'terlama' ? ta - tb : tb - ta
    })
  }, [documents, statusFilter, unitDocSearch, unitDocSort])

  const filterOptions: { id: 'semua' | DocStatus; label: string }[] = [
    { id: 'semua', label: 'Semua Status' },
    { id: 'aktif', label: 'Aktif' },
    { id: 'menunggu_persetujuan', label: 'Menunggu Persetujuan' },
    { id: 'inaktif', label: 'Inaktif' },
    { id: 'ditolak', label: 'Ditolak' },
  ]

  const exportUnitExcel = async () => {
    try {
      const { default: writeXlsxFile } = await import('write-excel-file/browser')
      const kolom: { judul: string; lebar: number; tengah?: boolean }[] = [
        { judul: 'No.', lebar: 6, tengah: true },
        { judul: 'Judul Dokumen', lebar: 38 },
        { judul: 'Pemegang', lebar: 22 },
        { judul: 'Kategori', lebar: 16 },
        { judul: 'Status', lebar: 20, tengah: true },
        { judul: 'Tahun', lebar: 10, tengah: true },
        { judul: 'Kode Perusahaan', lebar: 16, tengah: true },
        { judul: 'Nomor Payment', lebar: 18, tengah: true },
        { judul: 'Doc Voucher', lebar: 18, tengah: true },
        { judul: 'Waktu', lebar: 16, tengah: true },
        { judul: 'Ukuran', lebar: 12, tengah: true },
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
      const parseKode = (kode?: string | null) => {
        const p = (kode || '').split('_')
        if (p.length === 4) {
          return { tahun: p[0] || '-', kodePerusahaan: p[1] || '-', noPayment: p[2] || '-', docVoucher: p[3] || '-' }
        }
        return { tahun: '-', kodePerusahaan: '-', noPayment: kode || '-', docVoucher: '-' }
      }
      const baris = activities.map((doc, i) => {
        const k = parseKode(doc.kode_arsip)
        const values = [
          i + 1,
          doc.judul,
          doc.pemegang || '-',
          doc.kategori || '-',
          statusPill[doc.status]?.label || doc.status,
          k.tahun,
          k.kodePerusahaan,
          k.noPayment,
          k.docVoucher,
          doc.waktu || '-',
          doc.ukuran_file || '-',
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
        sheet: 'Daftar Dokumen Unit',
        stickyRowsCount: 1,
        orientation: 'landscape',
      }).toFile(`daftar-dokumen-unit-${today}.xlsx`)
    } catch (err) {
      console.error('Gagal ekspor Excel dashboard:', err)
    }
  }

  const exportUnitPdf = async () => {
    try {
      const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
      const pdfDoc = await PDFDocument.create()
      const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica)
      const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold)
      const pageW = 841.89
      const pageH = 595.28
      const margin = 36
      const rowH = 22
      const trunc = (s: string, max: number) => (s.length > max ? s.slice(0, max - 2) + '..' : s)

      const cols = [
        { label: 'No', x: margin, w: 24 },
        { label: 'Judul Dokumen', x: margin + 24, w: 180 },
        { label: 'Pemegang', x: margin + 204, w: 96 },
        { label: 'Kategori', x: margin + 300, w: 72 },
        { label: 'Status', x: margin + 372, w: 84 },
        { label: 'Tahun', x: margin + 456, w: 40 },
        { label: 'Kode Perus.', x: margin + 496, w: 58 },
        { label: 'No. Payment', x: margin + 554, w: 76 },
        { label: 'Doc Voucher', x: margin + 630, w: 76 },
        { label: 'Waktu', x: margin + 706, w: 64 },
      ]

      let page = pdfDoc.addPage([pageW, pageH])
      let y = pageH - 42

      const drawHeader = (p: typeof page, startY: number) => {
        p.drawText('PT SEMEN INDONESIA (PERSERO) Tbk — ARCHIVA', {
          x: margin,
          y: startY,
          size: 11,
          font: fontBold,
          color: rgb(0.12, 0.23, 0.37),
        })
        p.drawText(`Daftar Seluruh Dokumen Unit (${activities.length} dokumen) • Dicetak ${new Date().toLocaleDateString('id-ID')}`, {
          x: margin,
          y: startY - 14,
          size: 8.5,
          font: fontRegular,
          color: rgb(0.38, 0.43, 0.49),
        })
        const hy = startY - 34
        p.drawRectangle({
          x: margin,
          y: hy - 14,
          width: pageW - margin * 2,
          height: 20,
          color: rgb(0.86, 0.92, 0.99),
        })
        cols.forEach((c) => {
          p.drawText(c.label, { x: c.x + 4, y: hy - 8, size: 8, font: fontBold, color: rgb(0.12, 0.2, 0.35) })
        })
        return hy - 22
      }

      y = drawHeader(page, y)

      activities.forEach((doc, idx) => {
        if (y < 48) {
          page = pdfDoc.addPage([pageW, pageH])
          y = drawHeader(page, pageH - 42)
        }
        const p = (doc.kode_arsip || '').split('_')
        const k = p.length === 4
          ? { tahun: p[0] || '-', kodePerusahaan: p[1] || '-', noPayment: p[2] || '-', docVoucher: p[3] || '-' }
          : { tahun: '-', kodePerusahaan: '-', noPayment: doc.kode_arsip || '-', docVoucher: '-' }
        const vals = [
          String(idx + 1),
          trunc(doc.judul || '-', 32),
          trunc(doc.pemegang || '-', 16),
          trunc(doc.kategori || '-', 12),
          trunc(statusPill[doc.status]?.label || doc.status, 15),
          k.tahun,
          k.kodePerusahaan,
          trunc(k.noPayment, 12),
          trunc(k.docVoucher, 12),
          trunc(doc.waktu || '-', 12),
        ]
        vals.forEach((v, ci) => {
          page.drawText(v, { x: cols[ci].x + 4, y: y - 4, size: 7.5, font: fontRegular, color: rgb(0.15, 0.17, 0.22) })
        })
        page.drawLine({
          start: { x: margin, y: y - 10 },
          end: { x: pageW - margin, y: y - 10 },
          thickness: 0.4,
          color: rgb(0.88, 0.9, 0.94),
        })
        y -= rowH
      })

      const bytes = await pdfDoc.save()
      const blob = new Blob([Buffer.from(bytes)], { type: 'application/pdf' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `daftar-dokumen-unit-${new Date().toISOString().slice(0, 10)}.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      console.error('Gagal ekspor PDF dashboard:', err)
    }
  }

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto py-16 flex flex-col items-center justify-center gap-3 text-[#6B7185]">
        <Loader2 className="w-8 h-8 animate-spin text-[#3BA4E8]" />
        <p className="text-sm font-medium">Memuat ringkasan dasbor kearsipan...</p>
      </div>
    )
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {errorMsg && (
        <div className="flex items-start gap-3 rounded-xl border border-[#FDECEC] bg-[#FFF5F5] px-4 py-3 text-sm text-[#D64545]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1">
            <p className="font-semibold">Koneksi Supabase Gagal / Belum Masuk</p>
            <p className="mt-0.5">{errorMsg}</p>
            <Link href="/login" className="mt-2 inline-flex items-center text-xs font-semibold text-[#1E86C8] hover:underline">
              Masuk ke Akun Anda &rarr;
            </Link>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h1 className="font-serif text-[26px] font-bold leading-tight text-[#1A1D21]">{isStaff ? 'Dashboard Staff' : isAtasanInaktif ? 'Dashboard Atasan Arsip Inaktif' : isPicInaktif ? 'Dashboard PIC Arsip Inaktif' : isPicAktif ? 'Dashboard PIC Arsip Aktif' : isAtasanAktif ? 'Dashboard Atasan Arsip Aktif' : 'Dashboard Superadmin'}</h1>
          <p className="mt-0.5 text-xs text-[#5B6166]">
            Beranda <span className="px-1 text-[#8C9399]">›</span> Dashboard <span className="px-1 text-[#8C9399]">·</span> {isPicInaktif || isAtasanInaktif ? 'Gudang Sentral / Record Center' : isStaff || isPicAktif || isAtasanAktif ? userUnitName : 'System Maintainer'}
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const q = adminSearchQuery.trim()
              router.push(q ? `/dokumen?q=${encodeURIComponent(q)}` : '/dokumen')
            }}
            className="group flex h-11 w-11 shrink-0 items-center overflow-hidden rounded-full border border-[#CFE3F1] bg-white transition-[width] duration-300 ease-out hover:w-[280px] focus-within:w-[280px]"
          >
            <button
              type="submit"
              aria-label="Cari dokumen"
              title="Cari dokumen"
              className="flex h-11 w-11 shrink-0 items-center justify-center text-[#0284C7]"
            >
              <Search className="h-[18px] w-[18px]" />
            </button>
            <input
              type="text"
              value={adminSearchQuery}
              onChange={(e) => setAdminSearchQuery(e.target.value)}
              placeholder="Cari dokumen, kode arsip..."
              aria-label="Cari dokumen"
              className="min-w-0 flex-1 bg-transparent pr-4 text-sm text-[#1A1D21] opacity-0 outline-none transition-opacity duration-200 placeholder:text-[#8C9399] group-hover:opacity-100 group-focus-within:opacity-100"
            />
          </form>
          {((isStaff
              ? [
                  { href: '/dokumen', label: 'Daftar Dokumen', icon: FileText, width: 'hover:w-[172px] focus-visible:w-[172px]', primary: false },
                  { href: '/peminjaman-saya', label: `Peminjaman Saya (${myPinjamanAktif.length})`, icon: Clock, width: 'hover:w-[206px] focus-visible:w-[206px]', primary: false },
                  { href: '#ajukan-peminjaman', label: 'Ajukan Peminjaman', icon: BookOpenCheck, width: 'hover:w-[194px] focus-visible:w-[194px]', primary: true, onClick: () => setStaffLoanModalOpen(true) },
                ]
              : isAtasanInaktif
            ? [
                { href: '/riwayat', label: 'Riwayat', icon: History, width: 'hover:w-[118px] focus-visible:w-[118px]', primary: false },
                { href: '/peminjaman', label: 'Monitoring Peminjaman', icon: Clock, width: 'hover:w-[226px] focus-visible:w-[226px]', primary: false },
                { href: '/laporan', label: 'Laporan Gudang', icon: FileText, width: 'hover:w-[176px] focus-visible:w-[176px]', primary: true },
              ]
            : isPicInaktif
            ? [
                { href: '/riwayat', label: 'Riwayat', icon: History, width: 'hover:w-[118px] focus-visible:w-[118px]', primary: false },
                { href: '/peminjaman', label: 'Kelola Peminjaman', icon: BookOpenCheck, width: 'hover:w-[190px] focus-visible:w-[190px]', primary: false },
                { href: '#antrean-operasional', label: `Terima Dokumen (${totalTransferMenunggu})`, icon: Inbox, width: 'hover:w-[208px] focus-visible:w-[208px]', primary: true },
              ]
            : isAtasanAktif
            ? [
                { href: '/riwayat', label: 'Riwayat', icon: History, width: 'hover:w-[118px] focus-visible:w-[118px]', primary: false },
                { href: '/laporan', label: 'Laporan', icon: FileText, width: 'hover:w-[118px] focus-visible:w-[118px]', primary: false },
                { href: '#antrean-persetujuan', label: `Tinjau Persetujuan (${totalMenunggu})`, icon: Stamp, width: 'hover:w-[212px] focus-visible:w-[212px]', primary: true },
              ]
            : isPicAktif
            ? [
                ...(displayedRakList.some((r) => r.persenTerpakai >= 100)
                  ? [{ href: '#tindakan-prioritas', label: 'Tugas Hari Ini', icon: AlertTriangle, width: 'hover:w-[162px] focus-visible:w-[162px]', primary: false, onClick: () => setPriorityModalOpen(true) }]
                  : []),
                { href: '/riwayat', label: 'Riwayat', icon: History, width: 'hover:w-[118px] focus-visible:w-[118px]', primary: false },
                { href: '/transfer-dokumen', label: 'Transfer Dokumen', icon: Send, width: 'hover:w-[182px] focus-visible:w-[182px]', primary: false },
                { href: '/dokumen/upload', label: 'Entri Dokumen Baru', icon: Plus, width: 'hover:w-[196px] focus-visible:w-[196px]', primary: true },
              ]
            : [
                { href: '/riwayat', label: 'Riwayat', icon: History, width: 'hover:w-[118px] focus-visible:w-[118px]', primary: false },
                { href: '/master-data', label: 'Master Lokasi', icon: Warehouse, width: 'hover:w-[162px] focus-visible:w-[162px]', primary: false },
                { href: '/pengaturan/pengguna', label: 'Kelola Pengguna', icon: Users, width: 'hover:w-[176px] focus-visible:w-[176px]', primary: true },
              ]) as { href: string; label: string; icon: React.ComponentType<{ className?: string }>; width: string; primary: boolean; onClick?: () => void }[]).map(({ href, label, icon: Icon, width, primary, onClick }) => (
            <Link
              key={href}
              href={href}
              onClick={onClick ? (e) => { e.preventDefault(); onClick() } : undefined}
              title={label}
              aria-label={label}
              className={`group flex h-11 w-11 shrink-0 items-center overflow-hidden rounded-full border transition-[width,background-color] duration-300 ease-out ${width} ${
                primary
                  ? 'border-[#0C4A6E] bg-[#0C4A6E] text-white hover:bg-[#075985]'
                  : 'border-[#CFE3F1] bg-white text-[#0284C7] hover:bg-[#E0F2FE]'
              }`}
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center">
                <Icon className="h-[18px] w-[18px]" />
              </span>
              <span
                className={`whitespace-nowrap pr-4 text-sm font-semibold opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100 ${
                  primary ? 'text-white' : 'text-[#0C4A6E]'
                }`}
              >
                {label}
              </span>
            </Link>
          ))}
        </div>
      </div>

      {/* 1. Header & Quick Actions */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-[1.15fr_1fr]">
      <div className="relative isolate h-full overflow-hidden rounded-[28px] border border-[#0369A1] bg-[#0284C7] px-6 py-7 lg:px-9">
        {isSuperadmin ? <BannerArtSistem /> : isPicAktif ? <BannerArtPic /> : isAtasanAktif ? <BannerArtAtasan antrean={totalMenunggu} /> : isPicInaktif ? <BannerArtGudang masuk={totalTransferMenunggu} /> : isAtasanInaktif ? <BannerArtPengawas persen={okupansiGudangInaktif.persen} /> : isStaff ? <BannerArtStaff tersedia={totalArsipTersedia} /> : null}
        <div className="relative z-10 flex h-full flex-col justify-between gap-6 lg:max-w-[60%]">
        <div>
          {isSuperadmin ? (
            <div className="banner-eyebrow inline-flex items-center gap-2 border-l-2 border-[#BAE6FD] pl-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E0F2FE] mb-3">
              <Shield className="h-3.5 w-3.5 text-[#BAE6FD]" />
              <span>Dashboard Sistem &amp; Infrastruktur Arsip</span>
            </div>
          ) : isAtasanInaktif ? (
            <div className="banner-eyebrow inline-flex items-center gap-2 border-l-2 border-[#BAE6FD] pl-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E0F2FE] mb-3">
              <ShieldCheck className="h-3.5 w-3.5 text-[#BAE6FD]" />
              <span>Dashboard Pengawasan Gudang Arsip Inaktif</span>
            </div>
          ) : isAtasanAktif ? (
            <div className="banner-eyebrow inline-flex items-center gap-2 border-l-2 border-[#BAE6FD] pl-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E0F2FE] mb-3">
              <ShieldCheck className="h-3.5 w-3.5 text-[#BAE6FD]" />
              <span>Dashboard Pengawasan &amp; Persetujuan Arsip</span>
            </div>
          ) : isPicInaktif ? (
            <div className="banner-eyebrow inline-flex items-center gap-2 border-l-2 border-[#BAE6FD] pl-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E0F2FE] mb-3">
              <Warehouse className="h-3.5 w-3.5 text-[#BAE6FD]" />
              <span>Dashboard Gudang Arsip Inaktif</span>
            </div>
          ) : isStaff ? (
            <div className="banner-eyebrow inline-flex items-center gap-2 border-l-2 border-[#BAE6FD] pl-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E0F2FE] mb-3">
              <Eye className="h-3.5 w-3.5 text-[#BAE6FD]" />
              <span>Pusat Layanan &amp; Penelusuran Arsip</span>
            </div>
          ) : (
            <div className="banner-eyebrow inline-flex items-center gap-2 border-l-2 border-[#BAE6FD] pl-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E0F2FE] mb-3">
              <Layers className="h-3.5 w-3.5 text-[#BAE6FD]" />
              <span>Dashboard Arsip Aktif</span>
            </div>
          )}
          <h1 className="font-serif text-3xl font-bold tracking-tight text-[#FFFFFF]">
            <BannerWords text={isStaff ? 'Pusat Layanan & Penelusuran Arsip' : `Halo, ${userFullName}!`} />
          </h1>
          <p className="banner-meta text-sm text-[#D6EEFB] mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 [&>span]:whitespace-nowrap">
            <span>
              {isSuperadmin
                ? 'Peran: Superadmin'
                : isAtasanInaktif
                ? 'Peran: Atasan Arsip Inaktif • Pengawasan Record Center'
                : isAtasanAktif
                ? `Unit Pengawasan: ${userUnitName}`
                : isPicInaktif
                ? 'Unit: Gudang Sentral / Record Center'
                : isStaff
                ? `Staf • ${userUnitName}`
                : `Unit Pengolah: ${userUnitName}`}
            </span>
            <span className="h-1 w-1 bg-[#BAE6FD]" aria-hidden />
            <span
              className={`capitalize font-semibold tracking-wide ${
                'text-[#E0F2FE]'
              }`}
            >
              {isSuperadmin
                ? 'System Maintainer'
                : isAtasanInaktif
                ? 'Supervisor Record Center'
                : isAtasanAktif
                ? 'Atasan Arsip Aktif'
                : isPicInaktif
                ? 'PIC Arsip Inaktif (Record Center)'
                : isStaff
                ? 'Staf Viewer (Read-Only)'
                : userRole.replace('_', ' ')}
            </span>
          </p>
        </div>

        <div className={`banner-actions flex flex-wrap items-center gap-3 border-t border-white/25 pt-5 [&_button]:!rounded-full [&>div]:!rounded-full ${isStaff ? 'hidden' : ''}`}>
          {/* Switcher Satuan: Berkas/Lembar vs Satuan Box Fisik (Hanya untuk Pengelola/Admin) */}
          {!isStaff && (
            <div className="flex items-center rounded-sm border border-[#FFFFFF]/25 bg-[#0369A1]/45 p-0.5">
              <button
                type="button"
                onClick={() => setUnitMode('berkas')}
                className={`flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-semibold transition-colors ${
                  unitMode === 'berkas'
                    ? 'bg-[#FFFFFF] text-[#0369A1]'
                    : 'text-[#D6EEFB] hover:text-[#FFFFFF]'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Satuan Berkas</span>
              </button>
              <button
                type="button"
                onClick={() => setUnitMode('box')}
                className={`flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-semibold transition-colors ${
                  unitMode === 'box'
                    ? 'bg-[#FFFFFF] text-[#0369A1]'
                    : 'text-[#D6EEFB] hover:text-[#FFFFFF]'
                }`}
              >
                <Package className="h-3.5 w-3.5" />
                <span>Satuan Box</span>
              </button>
            </div>
          )}

          {/* Quick Action Khusus Peran */}
        </div>
  </div>
      </div>

      {isSuperadmin || isStaff ? null : isAtasanAktif ? (
        totalMenunggu > 0 && (
          <div className="order-last flex flex-col gap-2 rounded-2xl border border-[#FEEFC3] bg-[#FEF7E0] px-4 py-2.5 text-[#B06000] sm:flex-row sm:items-center sm:justify-between sm:gap-4 lg:col-span-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <Clock className="h-4 w-4 shrink-0 text-[#E37400]" />
              <p className="min-w-0 text-[13px] leading-snug">
                <strong className="text-[#8C4600]">
                  {totalMenunggu} berkas ({totalMenungguBoks} box) menunggu persetujuan Anda.
                </strong>{' '}
                <span>Setujui untuk mengaktifkan masa retensi 3 tahun.</span>
              </p>
            </div>
            <a
              href="#antrean-persetujuan"
              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full bg-[#E37400] px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#C96400] sm:self-auto"
            >
              <span>Tinjau Sekarang</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </a>
          </div>
        )
      ) : isAtasanInaktif ? (
        totalJatuhTempo > 0 ? (
          <div className="order-last flex flex-col gap-2 rounded-2xl border border-[#FAD2CF] bg-[#FFF5F5] px-4 py-2.5 text-[#B91C1C] sm:flex-row sm:items-center sm:justify-between sm:gap-4 lg:col-span-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#DC2626]" />
              <p className="min-w-0 text-[13px] leading-snug">
                <strong className="text-[#991B1B]">{totalJatuhTempo} pinjaman melewati batas pengembalian.</strong>{' '}
                <span>Koordinasikan dengan PIC Inaktif.</span>
              </p>
            </div>
            <Link
              href="/peminjaman"
              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full bg-[#DC2626] px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#B91C1C] sm:self-auto"
            >
              <span>Monitoring</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : okupansiGudangInaktif.persen >= 90 ? (
          <div className="order-last flex flex-col gap-2 rounded-2xl border border-[#FAD2CF] bg-[#FFF5F5] px-4 py-2.5 text-[#B91C1C] sm:flex-row sm:items-center sm:justify-between sm:gap-4 lg:col-span-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#DC2626]" />
              <p className="min-w-0 text-[13px] leading-snug">
                <strong className="text-[#991B1B]">Okupansi Record Center {okupansiGudangInaktif.persen}% (kritis).</strong>{' '}
                <span>Rencanakan tambahan rak/box.</span>
              </p>
            </div>
            <Link
              href="/laporan"
              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full bg-[#DC2626] px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#B91C1C] sm:self-auto"
            >
              <span>Lihat Laporan</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : null
      ) : isPicInaktif ? (
        totalTransferMenunggu > 0 ? (
          <div className="order-last flex flex-col gap-2 rounded-2xl border border-[#BAE6FD] bg-[#F0F9FF] px-4 py-2.5 text-[#0369A1] sm:flex-row sm:items-center sm:justify-between sm:gap-4 lg:col-span-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <Clock className="h-4 w-4 shrink-0 text-[#0284C7]" />
              <p className="min-w-0 text-[13px] leading-snug">
                <strong className="text-[#075985]">{totalTransferMenunggu} berkas transfer masuk menunggu verifikasi BAST.</strong>{' '}
                <span>Cek fisik berkas lalu alokasikan ke rak/box gudang.</span>
              </p>
            </div>
            <a
              href="#antrean-operasional"
              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full bg-[#0284C7] px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#0369A1] sm:self-auto"
            >
              <span>Verifikasi Sekarang</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </a>
          </div>
        ) : totalJatuhTempo > 0 ? (
          <div className="order-last flex flex-col gap-2 rounded-2xl border border-[#FAD2CF] bg-[#FFF5F5] px-4 py-2.5 text-[#B91C1C] sm:flex-row sm:items-center sm:justify-between sm:gap-4 lg:col-span-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#DC2626]" />
              <p className="min-w-0 text-[13px] leading-snug">
                <strong className="text-[#991B1B]">{totalJatuhTempo} pinjaman melewati / mendekati batas pengembalian.</strong>{' '}
                <span>Hubungi peminjam agar berkas kembali ke Gudang Inaktif.</span>
              </p>
            </div>
            <Link
              href="/peminjaman"
              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full bg-[#DC2626] px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#B91C1C] sm:self-auto"
            >
              <span>Buka Peminjaman</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : null
      ) : (
        totalAkanKadaluarsa > 0 && (
          <div className="order-last flex flex-col gap-2 rounded-2xl border border-[#FEEFC3] bg-[#FEF7E0] px-4 py-2.5 text-[#B06000] sm:flex-row sm:items-center sm:justify-between sm:gap-4 lg:col-span-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <AlarmClock className="h-4 w-4 shrink-0 text-[#E37400]" />
              <p className="min-w-0 text-[13px] leading-snug">
                <strong className="text-[#8C4600]">
                  {totalAkanKadaluarsa} berkas ({totalAkanKadaluarsaBoks} box) mendekati / lewat masa aktif 3 tahun.
                </strong>{' '}
                <span className="text-[#B06000]">Terbitkan BAST untuk diserahkan ke Gudang Inaktif.</span>
              </p>
            </div>
            <Link
              href="/transfer-dokumen"
              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full bg-[#E37400] px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#C96400] sm:self-auto"
            >
              <span>Transfer Dokumen</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )
      )}

      {/* 2. Kartu Ringkasan (Metric Cards) 4 Kuadran */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 sm:grid-rows-2">
        {isSuperadmin ? (
          <>
            <BentoTile
              tone="sky"
              label="Arsip Aktif Global"
              value={unitMode === 'berkas' ? String(totalAktif) : String(totalAktifBoks)}
              unit={unitMode === 'berkas' ? 'berkas' : 'box'}
              foot="Seluruh unit • retensi aktif 3 tahun"
              href="/dokumen?status=aktif"
              icon={FileCheck}
            />
            <BentoTile
              tone="pale"
              label="Arsip Inaktif"
              value={unitMode === 'berkas' ? String(totalInaktif) : String(totalInaktifBoks)}
              unit={unitMode === 'berkas' ? 'berkas' : 'box'}
              foot="Record Center • siap dipinjam"
              href="/dokumen?status=inaktif"
              icon={Archive}
            />
            <BentoTile
              tone="deep"
              label="Okupansi Fasilitas"
              value={`${globalOccupancyPercent}`}
              unit="%"
              percent={globalOccupancyPercent}
              foot={`${totalGlobalLembar.toLocaleString('id-ID')} / ${totalGlobalKapasitas.toLocaleString('id-ID')} box`}
              href="/master-data"
              icon={Warehouse}
            />
            <BentoTile
              tone="paper"
              label="Pengguna Terdaftar"
              value={String(totalUsers)}
              unit="akun"
              foot="6 peran • seluruh unit kerja"
              href="/pengaturan/pengguna"
              icon={Users}
            />
          </>
        ) : isAtasanAktif ? (
          <>
            <BentoTile
              tone="sky"
              label="Butuh Persetujuan"
              value={unitMode === 'berkas' ? String(totalMenunggu) : String(totalMenungguBoks)}
              unit={unitMode === 'berkas' ? 'berkas' : 'box'}
              foot={totalMenunggu > 0 ? 'Menunggu tindakan Anda' : 'Antrean sudah selesai'}
              href="#antrean-persetujuan"
              icon={Stamp}
            />
            <BentoTile
              tone="pale"
              label="Arsip Aktif Unit"
              value={unitMode === 'berkas' ? String(totalAktif) : String(totalAktifBoks)}
              unit={unitMode === 'berkas' ? 'berkas' : 'box'}
              foot={`${userUnitName} • retensi aktif 3 tahun`}
              href="/dokumen?status=aktif"
              icon={FileCheck}
            />
            <BentoTile
              tone="deep"
              label="Akan Kedaluwarsa"
              value={unitMode === 'berkas' ? String(totalAkanKadaluarsa) : String(totalAkanKadaluarsaBoks)}
              unit={unitMode === 'berkas' ? 'berkas' : 'box'}
              foot="Kurang dari 90 hari"
              href="/dokumen?status=aktif"
              icon={AlarmClock}
            />
          </>
        ) : isAtasanInaktif ? (
          <>
            <BentoTile
              tone="sky"
              label="Total Arsip Inaktif"
              value={unitMode === 'berkas' ? String(totalInaktif) : String(totalInaktifBoks)}
              unit={unitMode === 'berkas' ? 'berkas' : 'box'}
              foot="Akumulasi seluruh departemen"
              href="/dokumen?status=inaktif"
              icon={Archive}
            />
            <BentoTile
              tone="deep"
              label="Okupansi Gudang"
              value={String(okupansiGudangInaktif.persen)}
              unit="%"
              percent={okupansiGudangInaktif.persen}
              foot={`${okupansiGudangInaktif.totalLembar.toLocaleString('id-ID')} / ${okupansiGudangInaktif.totalKapasitas.toLocaleString('id-ID')} box • ${
                okupansiGudangInaktif.persen >= 90 ? 'mendekati penuh' : okupansiGudangInaktif.persen >= 75 ? 'waspada' : 'optimal'
              }`}
              href="/laporan"
              icon={Warehouse}
            />
            <BentoTile
              tone="pale"
              label="Sedang Dipinjam"
              value={String(totalDipinjam)}
              unit="berkas"
              foot="Sirkulasi di luar gudang"
              href="/peminjaman"
              icon={BookOpenCheck}
            />
            <BentoTile
              tone="paper"
              label="Jatuh Tempo"
              value={String(totalJatuhTempo)}
              unit="berkas"
              foot={totalJatuhTempo > 0 ? 'Perlu penagihan' : 'Tidak ada keterlambatan'}
              href="/peminjaman"
              icon={AlarmClock}
            />
          </>
        ) : isPicInaktif ? (
          <>
            <BentoTile
              tone="sky"
              label="Total Arsip Inaktif"
              value={unitMode === 'berkas' ? String(totalInaktif) : String(totalInaktifBoks)}
              unit={unitMode === 'berkas' ? 'berkas' : 'box'}
              foot="Record Center • siap dipinjam"
              href="/dokumen?status=inaktif"
              icon={Archive}
            />
            <BentoTile
              tone="pale"
              label="Transfer Masuk"
              value={String(totalTransferMenunggu)}
              unit="transfer"
              foot={totalTransferMenunggu > 0 ? 'Menunggu verifikasi BAST' : 'Tidak ada antrean'}
              href="#antrean-operasional"
              icon={Inbox}
            />
            <BentoTile
              tone="deep"
              label="Sedang Dipinjam"
              value={String(totalDipinjam)}
              unit="berkas"
              foot="Status dokumen tetap Inaktif"
              href="/peminjaman"
              icon={BookOpenCheck}
            />
            <BentoTile
              tone="paper"
              label="Jatuh Tempo Kembali"
              value={String(totalJatuhTempo)}
              unit="berkas"
              foot={totalJatuhTempo > 0 ? 'Lewat batas / H-3' : 'Tidak ada keterlambatan'}
              href="/peminjaman"
              icon={AlarmClock}
            />
          </>
        ) : isStaff ? (
          <>
            <BentoTile
              tone="sky"
              label="Arsip Tersedia"
              value={String(totalArsipTersedia)}
              unit="berkas"
              foot="Aktif & Inaktif • lihat dan unduh"
              href="/dokumen"
              icon={FileText}
            />
            <BentoTile
              tone="pale"
              label="Pinjaman Aktif Saya"
              value={String(myPinjamanAktif.length)}
              unit="berkas"
              foot="Berkas fisik sedang dipinjam"
              href="/peminjaman-saya"
              icon={BookOpenCheck}
            />
            <BentoTile
              tone="deep"
              label="Menunggu Persetujuan"
              value={String(myMenungguPinjam.length)}
              unit="pengajuan"
              foot="Diproses PIC Arsip Inaktif"
              href="/peminjaman-saya"
              icon={Clock}
            />
            <BentoTile
              tone="paper"
              label="Batas Pengembalian"
              value={
                myOverdueLoans.length > 0
                  ? String(myOverdueLoans.length)
                  : myNearestDue?.tanggal_kembali
                  ? new Date(myNearestDue.tanggal_kembali).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })
                  : 'Nihil'
              }
              unit={myOverdueLoans.length > 0 ? 'berkas lewat' : undefined}
              foot={
                myOverdueLoans.length > 0
                  ? 'Segera kembalikan ke gudang'
                  : myNearestDue?.tanggal_kembali
                  ? 'Jatuh tempo terdekat'
                  : 'Tidak ada pinjaman fisik'
              }
              href="/peminjaman-saya"
              icon={AlarmClock}
            />
          </>
        ) : (
          <>
            <BentoTile
              tone="sky"
              label="Arsip Aktif Unit"
              value={unitMode === 'berkas' ? String(totalAktif) : String(totalAktifBoks)}
              unit={unitMode === 'berkas' ? 'berkas' : 'box'}
              foot={`${userUnitName} • retensi aktif 3 tahun`}
              href="/dokumen?status=aktif"
              icon={FileCheck}
            />
            <BentoTile
              tone="pale"
              label="Total Dokumen Unit"
              value={unitMode === 'berkas' ? String(documents.length) : String(totalAktifBoks + totalInaktifBoks)}
              unit={unitMode === 'berkas' ? 'berkas' : 'box'}
              foot={`${userUnitName} • langsung aktif saat unggah`}
              href="/dokumen"
              icon={FileText}
            />
            <BentoTile
              tone="deep"
              label="Akan Kedaluwarsa"
              value={unitMode === 'berkas' ? String(totalAkanKadaluarsa) : String(totalAkanKadaluarsaBoks)}
              unit={unitMode === 'berkas' ? 'berkas' : 'box'}
              foot={totalAkanKadaluarsa > 0 ? 'Kurang dari 90 hari • siap transfer Inaktif' : 'Kurang dari 90 hari • semua aman'}
              href="/transfer-dokumen"
              icon={AlarmClock}
            />
            <BentoTile
              tone="paper"
              label="Arsip Inaktif (Siap Pinjam)"
              value={unitMode === 'berkas' ? String(totalInaktif) : String(totalInaktifBoks)}
              unit={unitMode === 'berkas' ? 'berkas' : 'box'}
              foot="Klik untuk ajukan peminjaman berkas"
              href="/peminjaman"
              icon={Archive}
            />
          </>
        )}
      </div>
      </div>

      {/* Rekomendasi Lokasi Rak & Box Kosong (Gaya TAM: langsung terlihat & siap aksi) */}
      {!isStaff && (
        <RekomendasiRakPanel
          excludeInaktif={isPicAktif || isAtasanAktif}
          canUpload={isPicAktif}
          canSimpanFisik={isPicAktif || isPicInaktif || isSuperadmin}
        />
      )}

      {isSuperadmin && (
        <LifecycleStepper
          steps={[
            { key: 'menunggu', label: 'Menunggu Persetujuan', sub: 'Antrean Atasan Arsip Aktif', count: totalMenunggu, link: 'disetujui', icon: Clock, href: '/dokumen?status=menunggu_persetujuan' },
            { key: 'aktif', label: 'Aktif', sub: 'Masa retensi aktif 3 tahun', count: totalAktif, link: 'setelah 3 tahun', note: totalAkanKadaluarsa > 0 ? `${totalAkanKadaluarsa} di antaranya kurang dari 90 hari lagi` : undefined, icon: FileCheck, href: '/dokumen?status=aktif' },
            { key: 'inaktif', label: 'Inaktif', sub: 'Record Center, dapat dipinjam', count: inaktifDocuments.length || totalInaktif, icon: Archive, href: '/dokumen?status=inaktif' },
          ]}
          side={[
            { key: 'ditolak', label: 'Ditolak', count: docsDitolak.length, href: '/dokumen?status=ditolak' },
          ]}
        />
      )}

      {/* Rekomendasi Penempatan & Detail Kapasitas Rak / Box */}
      {displayedRakList.length > 0 && (() => {
        const sortedRak = [...displayedRakList].sort((a, b) => {
          const sisaA = Math.max(0, a.kapasitasMaksLembar - a.totalLembar)
          const sisaB = Math.max(0, b.kapasitasMaksLembar - b.totalLembar)
          return a.persenTerpakai - b.persenTerpakai || sisaB - sisaA
        })
        const rakSiapPakaiAll = sortedRak.filter((r) => r.persenTerpakai < 90)
        const rakSiapPakai = rakSiapPakaiAll.filter((r) => {
          if (rakStatusFilter === 'kosong' && r.totalLembar !== 0) return false
          if (rakStatusFilter === 'tersedia' && r.totalLembar === 0) return false
          const q = rakSearch.trim().toLowerCase()
          if (!q) return true
          return (
            r.rakNama.toLowerCase().includes(q) ||
            r.gedungNama.toLowerCase().includes(q) ||
            r.ruanganNama.toLowerCase().includes(q)
          )
        })
        const rakHampirPenuh = sortedRak.filter((r) => r.persenTerpakai >= 75)
        const hasWarningRak = rakHampirPenuh.length > 0

        return (
          <div className="rounded-xl border border-[#E5E8F0] bg-white p-4 sm:p-5 shadow-2xs space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECEEF5] pb-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-[#1F2333] flex items-center gap-2">
                  <Archive className="h-5 w-5 text-[#3BA4E8] shrink-0" />
                  <span className="truncate">Rekomendasi Penempatan & Detail Kapasitas Rak</span>
                </h3>
                <p className="text-xs text-[#6B7185] mt-0.5">
                  <strong className="text-[#1F2333]">Fungsi:</strong> Memilih rak paling longgar tanpa perlu membuka Master Lokasi. Rekomendasi rak juga tersedia langsung di Daftar Dokumen &amp; form Simpan.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#E7F6EC] text-[#2F9E5B] border border-[#A7F3D0]">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{rakSiapPakai.length} Rak Siap Diisi</span>
                </span>
                {!hasWarningRak && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-full bg-[#F8FAFC] text-[#6B7185] border border-[#E5E8F0]">
                    Kapasitas Aman (&lt; 75%)
                  </span>
                )}
                <Link
                  href="/dokumen"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3BA4E8] hover:underline ml-1"
                >
                  <span>Buka Daftar Dokumen</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            {/* Filter Cepat & Pencarian Rak */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="relative flex-1 min-w-[200px] max-w-xs">
                <Search className="h-3.5 w-3.5 text-[#8A90A2] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={rakSearch}
                  onChange={(e) => {
                    setRakSearch(e.target.value)
                    setRakPage(1)
                  }}
                  placeholder="Cari nama rak, gedung, atau ruangan..."
                  className="w-full h-8 pl-8 pr-3 text-xs border border-[#E5E8F0] rounded-lg bg-[#FAFBFD] focus:bg-white focus:outline-none focus:border-[#3BA4E8]"
                />
              </div>
              <div className="inline-flex rounded-lg bg-[#F0F2F7] p-0.5 text-[11px] font-semibold">
                {([
                  { id: 'semua', label: 'Semua' },
                  { id: 'kosong', label: 'Kosong' },
                  { id: 'tersedia', label: 'Terisi Sebagian' },
                ] as const).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setRakStatusFilter(tab.id)
                      setRakPage(1)
                    }}
                    className={`rounded-md px-2.5 py-1 transition-all cursor-pointer ${
                      rakStatusFilter === tab.id
                        ? 'bg-white text-[#1F2333] shadow-2xs'
                        : 'text-[#6B7185] hover:text-[#1F2333]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className={hasWarningRak ? 'grid grid-cols-1 lg:grid-cols-2 gap-4' : 'space-y-2.5'}>
              {/* Rak Siap Pakai / Kosong */}
              <div className="space-y-2">
                {hasWarningRak && (
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#2F9E5B]">
                      Rekomendasi Rak Siap Diisi ({rakSiapPakai.length})
                    </span>
                  </div>
                )}
                {rakSiapPakai.length === 0 ? (
                  <p className="text-xs text-[#6B7185] bg-[#F8FAFC] border border-[#E5E8F0] rounded-lg p-3">
                    Semua rak saat ini mendekati kapasitas maksimal.
                  </p>
                ) : (
                  <div
                    className={
                      hasWarningRak
                        ? 'grid grid-cols-1 sm:grid-cols-2 gap-2'
                        : 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5'
                    }
                  >
                    {(() => {
                      const pageSize = hasWarningRak ? 4 : 6
                      const totalPages = Math.max(1, Math.ceil(rakSiapPakai.length / pageSize))
                      const safePage = Math.min(rakPage, totalPages)
                      const start = (safePage - 1) * pageSize
                      return rakSiapPakai.slice(start, start + pageSize)
                    })().map((rak) => {
                      const boksDiRak = boksList.filter((b) => b.rak_id === rak.rakId)
                      const boksKosong = boksDiRak.filter((b) => b.status === 'Aktif').length
                      const sisaLembar = Math.max(0, rak.kapasitasMaksLembar - rak.totalLembar)
                      const isKosong = rak.totalLembar === 0

                      return (
                        <div
                          key={rak.rakId}
                          className="rounded-lg border border-[#E5E8F0] bg-[#FAFBFD] p-2.5 hover:border-[#3BA4E8]/50 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#1F2333] truncate">{rak.rakNama}</p>
                              <p className="text-[11px] text-[#6B7185] truncate">
                                {rak.gedungNama} &rarr; {rak.ruanganNama}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                                isKosong
                                  ? 'bg-[#E7F6EC] text-[#2F9E5B] border-[#A7F3D0]'
                                  : 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]'
                              }`}
                            >
                              {isKosong ? 'Kosong' : `Sisa ${sisaLembar.toLocaleString('id-ID')} box`}
                            </span>
                          </div>
                          <div className="mt-2 flex items-center justify-between text-[11px] text-[#6B7185]">
                            <span>
                              {rak.totalBoks} Box ({boksKosong} kosong)
                            </span>
                            <span className="font-mono font-semibold text-[#1F2333]">
                              {rak.totalLembar.toLocaleString('id-ID')}/{rak.kapasitasMaksLembar.toLocaleString('id-ID')} ({rak.persenTerpakai}%)
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full rounded-full bg-[#ECEEF5] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#2F9E5B] transition-all"
                              style={{ width: `${rak.persenTerpakai}%` }}
                            />
                          </div>
                          {(isPicAktif || isPicInaktif || isSuperadmin) && (
                            <div className="mt-2 pt-1.5 border-t border-[#ECEEF5] flex items-center justify-between gap-2">
                              <Link
                                href={
                                  isPicAktif || isSuperadmin
                                    ? `/dokumen/upload?rak_id=${encodeURIComponent(rak.rakId)}`
                                    : `/serah-terima?rak_id=${encodeURIComponent(rak.rakId)}`
                                }
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0284C7] hover:underline"
                              >
                                <span>{isPicAktif || isSuperadmin ? 'Upload ke Rak Ini' : 'Simpan ke Rak Ini'}</span>
                                <ArrowRight className="h-3 w-3" />
                              </Link>
                              {(isPicAktif || isSuperadmin) && (
                                <Link
                                  href={`/serah-terima?rak_id=${encodeURIComponent(rak.rakId)}`}
                                  className="text-[11px] font-medium text-[#6B7185] hover:text-[#1F2333]"
                                >
                                  Simpan Fisik
                                </Link>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
                {(() => {
                  const pageSize = hasWarningRak ? 4 : 6
                  const totalPages = Math.max(1, Math.ceil(rakSiapPakai.length / pageSize))
                  const safePage = Math.min(rakPage, totalPages)
                  if (totalPages <= 1) return null
                  return (
                    <div className="pt-1 flex items-center justify-between text-xs text-[#6B7185]">
                      <span>
                        Halaman <strong className="text-[#1F2333]">{safePage}</strong> dari {totalPages}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safePage <= 1}
                          onClick={() => setRakPage((p) => Math.max(1, p - 1))}
                          className="rounded-md border border-[#E5E8F0] bg-white px-2.5 py-1 text-xs font-medium text-[#1F2333] hover:bg-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                        >
                          Sebelumnya
                        </button>
                        <button
                          type="button"
                          disabled={safePage >= totalPages}
                          onClick={() => setRakPage((p) => Math.min(totalPages, p + 1))}
                          className="rounded-md border border-[#E5E8F0] bg-white px-2.5 py-1 text-xs font-medium text-[#1F2333] hover:bg-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                        >
                          Berikutnya
                        </button>
                      </div>
                    </div>
                  )
                })()}
              </div>

              {/* Kolom Kanan: Pengawasan Rak Hampir Penuh (hanya dirender jika ada rak >= 75%) */}
              {hasWarningRak && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#B06000]">
                      Perlu Perhatian / Hampir Penuh ({rakHampirPenuh.length})
                    </span>
                  </div>
                  <div className="max-h-[224px] overflow-y-auto pr-1 space-y-2">
                    {rakHampirPenuh.map((rak) => {
                      const isKritis = rak.persenTerpakai >= 90
                      return (
                        <div
                          key={rak.rakId}
                          className={`rounded-lg border p-2.5 ${
                            isKritis ? 'border-[#FCA5A5] bg-[#FEF2F2]' : 'border-[#FDE68A] bg-[#FEFCE8]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#1F2333] truncate">{rak.rakNama}</p>
                              <p className="text-[11px] text-[#6B7185] truncate">
                                {rak.gedungNama} &rarr; {rak.ruanganNama}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                                isKritis
                                  ? 'bg-[#FDECEC] text-[#D64545] border-[#FCA5A5]'
                                  : 'bg-[#FEF7E0] text-[#B06000] border-[#FDE68A]'
                              }`}
                            >
                              {rak.persenTerpakai}% Terisi
                            </span>
                          </div>
                          <div className="mt-2 flex items-center justify-between text-[11px] text-[#6B7185]">
                            <span>{rak.totalBoks} Box</span>
                            <span className="font-mono font-semibold text-[#1F2333]">
                              {rak.totalLembar.toLocaleString('id-ID')} / {rak.kapasitasMaksLembar.toLocaleString('id-ID')} box
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full rounded-full bg-white/80 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                isKritis ? 'bg-[#D64545]' : 'bg-[#F59E0B]'
                              }`}
                              style={{ width: `${rak.persenTerpakai}%` }}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )
      })()}

      {/* 3. Grafik Tren Arsip Tahunan + Donut Kategori / Okupansi */}
      {!isStaff && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Grafik Tren Tahunan */}
        <div className="xl:col-span-8 bg-white rounded-xl border border-[#ECEEF5] shadow-xs p-5 flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#ECEEF5] pb-3">
            <div>
              <h2 className="text-base font-bold text-[#1F2333] flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-[#3BA4E8]" />
                <span>
                  {isPicInaktif
                    ? 'Grafik Tren Arsip Inaktif Tahunan'
                    : isSuperadmin
                    ? 'Grafik Tren Arsip Agregat Tahunan'
                    : 'Grafik Tren Arsip Tahunan'}
                </span>
              </h2>
              <p className="text-xs text-[#6B7185] mt-0.5">
                <strong className="text-[#1F2333]">Fungsi:</strong>{' '}
                {isPicInaktif
                  ? `Memantau beban masuk arsip inaktif & frekuensi peminjaman per tahun untuk rencana kapasitas rak gudang (${unitMode === 'berkas' ? 'Satuan Berkas' : 'Satuan Box'}).`
                  : isSuperadmin
                  ? `Memantau pertumbuhan volume arsip perusahaan per tahun sebagai dasar evaluasi kapasitas penyimpanan (${unitMode === 'berkas' ? 'Satuan Berkas' : 'Satuan Box'}).`
                  : `Memantau tren penambahan berkas unit ${userUnitName} per tahun untuk antisipasi kepadatan rak & jadwal transfer inaktif (${unitMode === 'berkas' ? 'Satuan Berkas' : 'Satuan Box'}).`}
              </p>
            </div>
            {/* Toggle Satuan Berkas vs Box langsung di grafik (TAM: Ease of Use) */}
            <div className="inline-flex items-center rounded-lg border border-[#D5E6F5] bg-[#F4F9FD] p-0.5 text-xs font-semibold shrink-0 self-start sm:self-center">
              <button
                type="button"
                onClick={() => setUnitMode('berkas')}
                className={`rounded-md px-2.5 py-1 transition-all cursor-pointer ${
                  unitMode === 'berkas'
                    ? 'bg-[#0284C7] text-white shadow-2xs'
                    : 'text-[#4B5163] hover:text-[#0F172A]'
                }`}
              >
                Berkas
              </button>
              <button
                type="button"
                onClick={() => setUnitMode('box')}
                className={`rounded-md px-2.5 py-1 transition-all cursor-pointer ${
                  unitMode === 'box'
                    ? 'bg-[#0284C7] text-white shadow-2xs'
                    : 'text-[#4B5163] hover:text-[#0F172A]'
                }`}
              >
                Box
              </button>
            </div>
          </div>

          <div className="mt-6 flex-1 flex flex-col justify-end min-h-[220px]">
            <div className="flex items-end justify-around gap-4 h-48 border-b border-[#ECEEF5] pb-3">
              {trenTahunanData.map((item) => {
                const val = unitMode === 'berkas' ? item.berkas : item.boks
                const heightPct = val > 0 ? Math.min(100, Math.max(14, Math.round((val / maxTren) * 100))) : 0
                const inaktifPct = item.inaktif > 0 ? Math.min(100, Math.max(10, Math.round((item.inaktif / maxTren) * 100))) : 0

                return (
                  <Link
                    key={item.tahun}
                    href={`/dokumen?tahun=${encodeURIComponent(item.tahun)}`}
                    className="group relative flex flex-col items-center gap-2 flex-1 max-w-[120px] rounded-lg px-1 py-1 hover:bg-[#F8FBFE] transition-colors"
                  >
                    {/* Tooltip Informatif (TAM: Perceived Usefulness) */}
                    <div className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 -translate-y-full w-52 rounded-xl border border-[#CBD7E3] bg-white p-3 text-left shadow-lg opacity-0 group-hover:opacity-100 transition-opacity z-20">
                      <div className="flex items-center justify-between border-b border-[#ECEEF5] pb-1.5 mb-1.5">
                        <span className="text-xs font-bold text-[#0F172A]">Tahun {item.tahun}</span>
                        <span className="text-[10px] font-mono font-semibold text-[#0284C7]">
                          {item.berkas} berkas • {item.boks} box
                        </span>
                      </div>
                      <div className="space-y-1 text-[11px] text-[#475569]">
                        <div className="flex items-center justify-between">
                          <span>Aktif tersimpan</span>
                          <span className="font-mono font-semibold text-[#2F9E5B]">{item.aktif} berkas</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span>Draft / Menunggu</span>
                          <span className="font-mono font-semibold text-[#C98A1B]">{item.menunggu} berkas</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span>{isInaktifRole ? 'Peminjaman Inaktif' : 'Beralih ke Inaktif'}</span>
                          <span className="font-mono font-semibold text-[#0369A1]">{item.inaktif}</span>
                        </div>
                        {item.lembar > 0 && (
                          <div className="flex items-center justify-between">
                            <span>Total volume fisik</span>
                            <span className="font-mono font-semibold text-[#1F2333]">{item.lembar.toLocaleString('id-ID')} lbr</span>
                          </div>
                        )}
                      </div>
                      <p className="mt-2 pt-1.5 border-t border-[#ECEEF5] text-[10px] font-semibold text-[#0284C7]">
                        Klik untuk lihat daftar dokumen {item.tahun} &rarr;
                      </p>
                    </div>

                    <div className="w-full flex items-end justify-center gap-2 h-40">
                      {/* Bar Arsip Masuk Unit / Arsip Inaktif Diterima */}
                      <div className="flex flex-col items-center justify-end h-full">
                        <span
                          className={`mb-1 text-[10px] font-mono font-bold ${
                            val > 0 ? 'text-[#0F172A]' : 'text-[#94A3B8]'
                          }`}
                        >
                          {val}
                        </span>
                        <div
                          className={`w-7 sm:w-8 rounded-t-md transition-all duration-300 ${
                            val > 0
                              ? 'bg-[#3BA4E8] group-hover:bg-[#0284C7] shadow-2xs'
                              : 'bg-[#E2E8F0] h-1'
                          }`}
                          style={val > 0 ? { height: `${heightPct}%` } : undefined}
                        />
                      </div>
                      {/* Bar Inaktif / Peminjaman */}
                      <div className="flex flex-col items-center justify-end h-full">
                        {item.inaktif > 0 && (
                          <span className="mb-1 text-[10px] font-mono font-semibold text-[#64748B]">
                            {item.inaktif}
                          </span>
                        )}
                        <div
                          className={`w-4 sm:w-5 rounded-t-md transition-all duration-300 ${
                            item.inaktif > 0 ? 'bg-[#BFE2F8]' : 'bg-[#EEF2F6] h-1'
                          }`}
                          style={item.inaktif > 0 ? { height: `${inaktifPct}%` } : undefined}
                        />
                      </div>
                    </div>
                    <span className="text-xs font-bold text-[#4B5163] group-hover:text-[#0284C7] transition-colors">
                      {item.tahun}
                    </span>
                  </Link>
                )
              })}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#F1F3F8] pt-3 text-xs text-[#6B7185]">
              <div className="flex flex-wrap items-center gap-5">
                <span className="flex items-center gap-1.5 font-medium">
                  <span className="w-3 h-3 rounded-sm bg-[#3BA4E8]" /> {isInaktifRole ? 'Arsip Inaktif Tersimpan' : 'Arsip Masuk'} ({unitMode === 'berkas' ? 'Berkas' : 'Box'})
                </span>
                <span className="flex items-center gap-1.5 font-medium">
                  <span className="w-3 h-3 rounded-sm bg-[#BFE2F8]" /> {isInaktifRole ? 'Peminjaman Inaktif' : 'Beralih ke Inaktif'}
                </span>
              </div>
              <Link
                href="/laporan"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0284C7] hover:underline"
              >
                <span>Buka Laporan Rekapitulasi</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>

        {/* Kolom Kanan: Kapasitas Ruang + Tindak Lanjut Operasional (TAM) */}
        <div className="xl:col-span-4 flex flex-col gap-4">
          {(isSuperadmin || isAtasanAktif || isPicAktif || isPicInaktif) && !kapasitasRingkas.perluPerhatian ? (
            <>
              {/* Kapasitas normal: 3 baris ringkas + progress bar */}
              <div className="bg-white rounded-xl border border-[#ECEEF5] shadow-xs px-4 py-3.5 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#1F2333]">Kapasitas {kapasitasRingkas.label}</span>
                  <span className="inline-flex items-center gap-1 font-bold text-[#2F9E5B]">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Normal
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7185]">Terisi</span>
                  <span className="font-mono font-semibold text-[#1F2333]">
                    {kapasitasRingkas.terisi.toLocaleString('id-ID')} / {kapasitasRingkas.kapasitas.toLocaleString('id-ID')} box
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7185]">Sisa Ruang</span>
                  <span className="font-mono font-semibold text-[#2F9E5B]">{kapasitasRingkas.sisa.toLocaleString('id-ID')} box</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#ECEEF5] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#2F9E5B]"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((kapasitasRingkas.terisi / Math.max(1, kapasitasRingkas.kapasitas)) * 100)
                      )}%`,
                    }}
                  />
                </div>
              </div>

              {/* Kartu Prioritas Tindak Lanjut (TAM: langsung ke pekerjaan nyata sesuai peran) */}
              <div className="flex-1 bg-white rounded-xl border border-[#ECEEF5] shadow-xs p-4 flex flex-col justify-between space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-[#1F2333]">Prioritas Tindak Lanjut</h3>
                  <p className="mt-0.5 text-[11px] text-[#6B7185]">
                    <strong className="text-[#1F2333]">Fungsi:</strong> Daftar aksi operasional yang perlu dikerjakan sekarang agar tidak terlewat.
                  </p>
                </div>

                <div className="space-y-2 text-xs">
                  {isPicAktif && (
                    <>
                      <Link
                        href="/serah-terima"
                        className="flex items-center justify-between rounded-lg border border-[#E5E8F0] bg-[#FAFBFD] px-3 py-2.5 hover:border-[#3BA4E8] hover:bg-[#F0F9FF] transition-colors"
                      >
                        <div>
                          <p className="font-semibold text-[#1F2333]">Draft Menunggu Simpan Fisik</p>
                          <p className="text-[11px] text-[#6B7185]">Scan &amp; masukkan ke rak/box</p>
                        </div>
                        <span className="font-mono font-bold text-sm text-[#C98A1B]">{totalMenunggu}</span>
                      </Link>
                      <Link
                        href="/transfer-dokumen"
                        className="flex items-center justify-between rounded-lg border border-[#E5E8F0] bg-[#FAFBFD] px-3 py-2.5 hover:border-[#3BA4E8] hover:bg-[#F0F9FF] transition-colors"
                      >
                        <div>
                          <p className="font-semibold text-[#1F2333]">Akan Kedaluwarsa (&lt; 90 hari)</p>
                          <p className="text-[11px] text-[#6B7185]">Siapkan transfer ke Inaktif</p>
                        </div>
                        <span className="font-mono font-bold text-sm text-[#D64545]">{totalAkanKadaluarsa}</span>
                      </Link>
                    </>
                  )}
                  {isAtasanAktif && (
                    <>
                      <a
                        href="#antrean-persetujuan"
                        className="flex items-center justify-between rounded-lg border border-[#E5E8F0] bg-[#FAFBFD] px-3 py-2.5 hover:border-[#3BA4E8] hover:bg-[#F0F9FF] transition-colors"
                      >
                        <div>
                          <p className="font-semibold text-[#1F2333]">Menunggu Persetujuan Anda</p>
                          <p className="text-[11px] text-[#6B7185]">Tinjau entri PIC Arsip Aktif</p>
                        </div>
                        <span className="font-mono font-bold text-sm text-[#C98A1B]">{totalMenunggu}</span>
                      </a>
                      <Link
                        href="/dokumen?status=aktif"
                        className="flex items-center justify-between rounded-lg border border-[#E5E8F0] bg-[#FAFBFD] px-3 py-2.5 hover:border-[#3BA4E8] hover:bg-[#F0F9FF] transition-colors"
                      >
                        <div>
                          <p className="font-semibold text-[#1F2333]">Akan Kedaluwarsa (&lt; 90 hari)</p>
                          <p className="text-[11px] text-[#6B7185]">Pantau jadwal transfer unit</p>
                        </div>
                        <span className="font-mono font-bold text-sm text-[#D64545]">{totalAkanKadaluarsa}</span>
                      </Link>
                    </>
                  )}
                  {isPicInaktif && (
                    <>
                      <a
                        href="#antrean-operasional"
                        className="flex items-center justify-between rounded-lg border border-[#E5E8F0] bg-[#FAFBFD] px-3 py-2.5 hover:border-[#3BA4E8] hover:bg-[#F0F9FF] transition-colors"
                      >
                        <div>
                          <p className="font-semibold text-[#1F2333]">Transfer Masuk Menunggu</p>
                          <p className="text-[11px] text-[#6B7185]">Verifikasi fisik &amp; BAST</p>
                        </div>
                        <span className="font-mono font-bold text-sm text-[#0284C7]">{totalTransferMenunggu}</span>
                      </a>
                      <Link
                        href="/peminjaman"
                        className="flex items-center justify-between rounded-lg border border-[#E5E8F0] bg-[#FAFBFD] px-3 py-2.5 hover:border-[#3BA4E8] hover:bg-[#F0F9FF] transition-colors"
                      >
                        <div>
                          <p className="font-semibold text-[#1F2333]">Peminjaman Jatuh Tempo</p>
                          <p className="text-[11px] text-[#6B7185]">Tindak lanjuti pengembalian</p>
                        </div>
                        <span className="font-mono font-bold text-sm text-[#D64545]">{totalJatuhTempo}</span>
                      </Link>
                    </>
                  )}
                  {isSuperadmin && (
                    <>
                      <Link
                        href="/dokumen?status=menunggu_persetujuan"
                        className="flex items-center justify-between rounded-lg border border-[#E5E8F0] bg-[#FAFBFD] px-3 py-2.5 hover:border-[#3BA4E8] hover:bg-[#F0F9FF] transition-colors"
                      >
                        <div>
                          <p className="font-semibold text-[#1F2333]">Dokumen Menunggu Persetujuan</p>
                          <p className="text-[11px] text-[#6B7185]">Pantau antrean seluruh unit</p>
                        </div>
                        <span className="font-mono font-bold text-sm text-[#C98A1B]">{totalMenunggu}</span>
                      </Link>
                      <Link
                        href="/pengaturan/pengguna"
                        className="flex items-center justify-between rounded-lg border border-[#E5E8F0] bg-[#FAFBFD] px-3 py-2.5 hover:border-[#3BA4E8] hover:bg-[#F0F9FF] transition-colors"
                      >
                        <div>
                          <p className="font-semibold text-[#1F2333]">Pengguna Terdaftar</p>
                          <p className="text-[11px] text-[#6B7185]">Kelola peran &amp; unit kerja</p>
                        </div>
                        <span className="font-mono font-bold text-sm text-[#0284C7]">{totalUsers}</span>
                      </Link>
                    </>
                  )}
                </div>

                <Link
                  href={isPicAktif ? '/dokumen/upload' : '/dokumen'}
                  className="inline-flex items-center justify-between rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-2 text-xs font-semibold text-[#0369A1] hover:bg-[#E0F2FE] transition-colors"
                >
                  <span>{isPicAktif ? 'Upload Dokumen Baru' : 'Buka Daftar Dokumen'}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </>
          ) : isSuperadmin ? (
            /* Widget: Monitoring Fasilitas & Rak Fisik (Khusus Superadmin) */
            <div className="h-full bg-white rounded-xl border border-[#ECEEF5] shadow-xs p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-4">
                {/* Header Panel */}
                <div className="flex items-start justify-between gap-2 border-b border-[#ECEEF5] pb-3">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#1F2333] flex items-center gap-2">
                      <Warehouse className="h-5 w-5 text-[#3BA4E8] shrink-0" />
                      <span className="truncate">Monitoring Fasilitas &amp; Rak Fisik</span>
                    </h3>
                    <p className="text-xs text-[#6B7185] mt-0.5 truncate" title="Persebaran kapasitas (jumlah box) per lokasi penyimpanan">
                      Persebaran kapasitas (jumlah box) per lokasi penyimpanan
                    </p>
                  </div>
                  <span className="shrink-0 text-[11px] font-bold text-[#2F9E5B] bg-[#E7F6EC] border border-[#A7F3D0] px-2.5 py-1 rounded-full flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#2F9E5B]" />
                    <span>Kapasitas Aman (&lt; 75%)</span>
                  </span>
                </div>

                {/* Status Rekap Total Rak Terdaftar */}
                <div className="flex items-center justify-between rounded-lg bg-[#F8FAFC] border border-[#ECEEF5] px-3.5 py-2 text-xs">
                  <span className="text-[#6B7185] font-medium flex items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5 text-[#3BA4E8]" />
                    <span>Total Fasilitas Fisik:</span>
                  </span>
                  <span className="font-bold text-[#1F2333]">
                    Total {totalRakCount} Rak Aktif Terdaftar
                  </span>
                </div>

                {/* Daftar Progress Bar Fasilitas */}
                <div className="space-y-3.5 pt-1">
                  {/* Bar Fasilitas 1: Gedung A • Ruang Arsip Aktif */}
                  <div className="p-3 rounded-xl border border-[#ECEEF5] bg-white space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#1F2333] flex items-center gap-1.5">
                        <Building2 className="h-3.5 w-3.5 text-[#3BA4E8]" />
                        <span>Gedung A • Ruang Arsip Aktif</span>
                      </span>
                      <span className="font-mono font-bold text-[#1E86C8]">
                        {fasilitasUtama.aktif.totalLembar.toLocaleString('id-ID')} / {fasilitasUtama.aktif.kapasitasMaks.toLocaleString('id-ID')} box ({fasilitasUtama.aktif.totalLembar > 0 && fasilitasUtama.aktif.kapasitasMaks > 0 ? ((fasilitasUtama.aktif.totalLembar / fasilitasUtama.aktif.kapasitasMaks) * 100).toFixed(1) : '0'}%)
                      </span>
                    </div>

                    <div className="h-2 w-full rounded-full bg-[#ECEEF5] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#3BA4E8] transition-all duration-500"
                        style={{ width: `${Math.max(2.4, fasilitasUtama.aktif.persen)}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[#6B7185]">
                      <span>{fasilitasUtama.aktif.totalBoks || 1} Box Aktif</span>
                      <span>Kapasitas: jumlah box per rak</span>
                    </div>
                  </div>

                  {/* Bar Fasilitas 2: Gedung Inaktif • Record Center */}
                  <div className="p-3 rounded-xl border border-[#ECEEF5] bg-white space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#1F2333] flex items-center gap-1.5">
                        <Archive className="h-3.5 w-3.5 text-[#0284C7]" />
                        <span>Gedung Inaktif • Record Center</span>
                      </span>
                      <span className="font-mono font-bold text-[#0284C7]">
                        {fasilitasUtama.inaktif.totalLembar.toLocaleString('id-ID')} / {fasilitasUtama.inaktif.kapasitasMaks.toLocaleString('id-ID')} box ({fasilitasUtama.inaktif.totalLembar > 0 && fasilitasUtama.inaktif.kapasitasMaks > 0 ? ((fasilitasUtama.inaktif.totalLembar / fasilitasUtama.inaktif.kapasitasMaks) * 100).toFixed(1) : '0'}%)
                      </span>
                    </div>

                    <div className="h-2 w-full rounded-full bg-[#ECEEF5] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0284C7] transition-all duration-500"
                        style={{ width: `${Math.max(1.0, fasilitasUtama.inaktif.persen)}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[#6B7185]">
                      <span>{fasilitasUtama.inaktif.totalBoks || 1} Box Inaktif</span>
                      <span>Kapasitas: jumlah box per rak</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Footer / Aksi Cepat */}
              <div className="pt-3 border-t border-[#ECEEF5]">
                <Link
                  href="/master-lokasi"
                  className="w-full flex items-center justify-between rounded-lg border border-[#CBD7E3] bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-semibold text-[#1F2333] hover:bg-[#EEF7FD] hover:text-[#1E86C8] hover:border-[#3BA4E8] transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-[#1E86C8]" />
                    <span>Kelola Master Lokasi</span>
                  </span>
                  <span className="flex items-center gap-1 text-[#1E86C8] font-bold">
                    <span>&rarr;</span>
                  </span>
                </Link>
              </div>
            </div>
          ) : (isAtasanAktif || isPicAktif) ? (
            <div className="h-full bg-white rounded-xl border border-[#ECEEF5] shadow-xs p-5 flex flex-col justify-between">
              {/* Header Widget */}
              <div>
                <div className="flex items-start justify-between gap-2 border-b border-[#ECEEF5] pb-3">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#1F2333] flex items-center gap-2">
                      <Warehouse className="h-5 w-5 text-[#3BA4E8] shrink-0" />
                      <span className="truncate">Okupansi Ruang Simpan Aktif</span>
                    </h3>
                    <p className="text-xs text-[#6B7185] mt-0.5 truncate" title={okupansiRuangUnit.subjudul}>
                      {okupansiRuangUnit.subjudul}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                      okupansiRuangUnit.persen >= 90
                        ? 'bg-[#FDECEC] text-[#D64545] border-[#FCA5A5]'
                        : okupansiRuangUnit.persen >= 75
                        ? 'bg-[#FEF7E0] text-[#B06000] border-[#FDE68A]'
                        : 'bg-[#E7F6EC] text-[#2F9E5B] border-[#A7F3D0]'
                    }`}
                  >
                    {okupansiRuangUnit.persen >= 90 ? (
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                    ) : okupansiRuangUnit.persen >= 75 ? (
                      <Clock className="h-3 w-3 shrink-0" />
                    ) : (
                      <CheckCircle2 className="h-3 w-3 shrink-0" />
                    )}
                    <span>{okupansiRuangUnit.persen}%</span>
                  </span>
                </div>

                {/* Progress Bar & Keterisian Lembar */}
                <div className="mt-4 space-y-3">
                  <div className="flex items-baseline justify-between">
                    <div>
                      <span className="text-xs font-medium text-[#6B7185] block">Keterisian Box</span>
                      <p className="text-xl font-bold tracking-tight text-[#1F2333] mt-0.5">
                        {okupansiRuangUnit.totalLembar.toLocaleString('id-ID')}{' '}
                        <span className="text-xs font-semibold text-[#8A90A2]">
                          / {okupansiRuangUnit.totalKapasitas.toLocaleString('id-ID')} Box
                        </span>
                      </p>
                    </div>
                    {okupansiRuangUnit.persen >= 90 && (
                      <span className="text-[10px] font-bold text-[#D64545] bg-[#FDECEC] px-1.5 py-0.5 rounded border border-[#FECACA]">
                        Hampir Penuh
                      </span>
                    )}
                  </div>

                  {/* Bar Keterisian dengan Pewarnaan Dinamis */}
                  <div className="space-y-1.5">
                    <div className="h-3 w-full rounded-full bg-[#ECEEF5] overflow-hidden p-0.5">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          okupansiRuangUnit.persen >= 90
                            ? 'bg-[#D64545]'
                            : okupansiRuangUnit.persen >= 75
                            ? 'bg-[#E37400]'
                            : 'bg-[#2F9E5B]'
                        }`}
                        style={{ width: `${okupansiRuangUnit.persen}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#8A90A2]">
                      <span>Kapasitas dihitung per jumlah box</span>
                      <span>
                        {okupansiRuangUnit.persen >= 90
                          ? 'Peringatan Ruang Hampir Penuh'
                          : `Sisa: ${(okupansiRuangUnit.totalKapasitas - okupansiRuangUnit.totalLembar).toLocaleString('id-ID')} box`}
                      </span>
                    </div>
                  </div>

                  {/* Rincian Box: Status Aktif vs Box Penuh */}
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div className="rounded-xl border border-[#ECEEF5] bg-[#F8FAFC] p-3">
                      <div className="flex items-center gap-1.5 text-xs text-[#6B7185]">
                        <span className="h-2 w-2 rounded-full bg-[#2F9E5B]" />
                        <span className="font-medium">Box Aktif</span>
                      </div>
                      <p className="mt-1 text-lg font-bold text-[#1F2333]">
                        {okupansiRuangUnit.boksAktif}{' '}
                        <span className="text-xs font-normal text-[#8A90A2]">Box</span>
                      </p>
                      <span className="text-[10px] text-[#6B7185] block mt-0.5">Tersedia pengisian</span>
                    </div>

                    <div className="rounded-xl border border-[#ECEEF5] bg-[#F8FAFC] p-3">
                      <div className="flex items-center gap-1.5 text-xs text-[#6B7185]">
                        <span className="h-2 w-2 rounded-full bg-[#B06000]" />
                        <span className="font-medium">Box Penuh</span>
                      </div>
                      <p className="mt-1 text-lg font-bold text-[#1F2333]">
                        {okupansiRuangUnit.boksPenuh}{' '}
                        <span className="text-xs font-normal text-[#8A90A2]">Box</span>
                      </p>
                      <span className="text-[10px] text-[#6B7185] block mt-0.5">Box terisi</span>
                    </div>
                  </div>

                  {/* Rekomendasi Lokasi Box Kosong (Gedung & Rak) */}
                  {(() => {
                    const rakKosongList = [...displayedRakList]
                      .filter((r) => r.kapasitasMaksLembar - r.totalLembar > 0)
                      .sort((a, b) => {
                        const sisaA = a.kapasitasMaksLembar - a.totalLembar
                        const sisaB = b.kapasitasMaksLembar - b.totalLembar
                        return a.persenTerpakai - b.persenTerpakai || sisaB - sisaA
                      })
                      .slice(0, 3)

                    return (
                      <div className="mt-3 rounded-xl border border-[#BAE6FD] bg-[#F0F9FF]/60 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-[#0369A1] flex items-center gap-1.5">
                            <MapPin className="h-3.5 w-3.5 text-[#0284C7] shrink-0" />
                            <span>Rekomendasi Lokasi Box Kosong</span>
                          </span>
                          <span className="text-[10px] font-medium text-[#0284C7]">
                            {rakKosongList.length > 0 ? 'Siap diisi' : 'Penuh'}
                          </span>
                        </div>
                        {rakKosongList.length === 0 ? (
                          <p className="text-[11px] text-[#64748B]">
                            Semua rak aktif penuh. Tambahkan rak/box baru di{' '}
                            <Link href="/master-data" className="font-semibold text-[#0284C7] hover:underline">
                              Master Lokasi
                            </Link>
                            .
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {rakKosongList.map((r) => {
                              const sisaBox = Math.max(0, r.kapasitasMaksLembar - r.totalLembar)
                              return (
                                <Link
                                  key={r.rakId}
                                  href={`/dokumen/upload?rak_id=${r.rakId}`}
                                  className="flex items-center justify-between gap-2 rounded-lg border border-[#E0F2FE] bg-white px-2.5 py-1.5 text-[11px] hover:border-[#3BA4E8] hover:bg-[#F8FCFF] transition-colors"
                                >
                                  <div className="min-w-0">
                                    <p className="font-semibold text-[#1F2333] truncate">{r.rakNama}</p>
                                    <p className="text-[10px] text-[#64748B] truncate">
                                      {r.gedungNama} → {r.ruanganNama}
                                    </p>
                                  </div>
                                  <span className="shrink-0 rounded-md bg-[#E7F6EC] px-1.5 py-0.5 text-[10px] font-bold text-[#137333] border border-[#A7F3D0]">
                                    Sisa {sisaBox}/{r.kapasitasMaksLembar} Box
                                  </span>
                                </Link>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )
                  })()}
                </div>
              </div>

              {/* Tombol Link ke Laporan Rekapitulasi */}
              <div className="pt-4 border-t border-[#ECEEF5] mt-4">
                <Link
                  href="/laporan"
                  className="w-full flex items-center justify-between rounded-lg border border-[#CBD7E3] bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-semibold text-[#1F2333] hover:bg-[#EEF7FD] hover:text-[#1E86C8] hover:border-[#3BA4E8] transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-[#1E86C8]" />
                    <span>Lihat Detail di Laporan Rekapitulasi</span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-[#6B7185]" />
                </Link>
              </div>
            </div>
          ) : isAtasanInaktif ? (
            /* Widget: Status Sirkulasi Peminjaman & Kapasitas Box (Khusus Atasan Inaktif) */
            <div className="h-full bg-white rounded-xl border border-[#ECEEF5] shadow-xs p-5 flex flex-col justify-between space-y-4">
              <div>
                {/* Header Panel */}
                <div className="flex items-start justify-between gap-2 border-b border-[#ECEEF5] pb-3">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#1F2333] flex items-center gap-2">
                      <BookOpenCheck className="h-5 w-5 text-[#3BA4E8] shrink-0" />
                      <span className="truncate">Status Sirkulasi Peminjaman Fisik</span>
                    </h3>
                    <p className="text-xs text-[#6B7185] mt-0.5 truncate" title="Monitoring dokumen keluar & kepatuhan pengembalian ke Record Center">
                      Monitoring dokumen keluar & kepatuhan pengembalian ke Record Center
                    </p>
                  </div>
                  <span className="shrink-0 text-xs font-bold text-[#1E86C8] bg-[#EAF5FD] border border-[#BCE1F9] px-2.5 py-1 rounded-full flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    <span>{statusSirkulasiInaktif.totalPinjam} Dipinjam</span>
                  </span>
                </div>

                {/* 1. Alert Box / Status Jatuh Tempo */}
                <div className="mt-3.5">
                  {statusSirkulasiInaktif.lewatJatuhTempoCount > 0 ? (
                    <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-xs text-[#991B1B] shadow-2xs space-y-1.5 animate-in fade-in">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#B91C1C] flex items-center gap-1.5">
                          <AlertTriangle className="h-4 w-4 text-[#DC2626] shrink-0" />
                          <span>{statusSirkulasiInaktif.lewatJatuhTempoCount} Berkas Lewat Batas Waktu!</span>
                        </span>
                        <Link
                          href="/peminjaman"
                          className="text-[11px] font-semibold text-[#DC2626] hover:underline"
                        >
                          Hubungi PIC / Detail &rarr;
                        </Link>
                      </div>
                      {statusSirkulasiInaktif.overdueItemFirst && (
                        <div className="bg-white/70 rounded-lg p-2 border border-[#FECACA] text-[11px]">
                          <p className="font-semibold text-[#1F2333] truncate">
                            {statusSirkulasiInaktif.overdueItemFirst.dokumen?.judul || statusSirkulasiInaktif.overdueItemFirst.dokumen?.kode_arsip || 'Berkas Dokumen'}
                          </p>
                          <p className="text-[#64748B] mt-0.5 text-[10px]">
                            Peminjam: <strong className="text-[#1F2333]">{statusSirkulasiInaktif.overdueItemFirst.peminjam?.nama_lengkap || statusSirkulasiInaktif.overdueItemFirst.peminjam?.email || 'Pegawai'}</strong> ({statusSirkulasiInaktif.overdueItemFirst.peminjam?.unit?.nama || 'Unit Terkait'})
                          </p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[#A7F3D0] bg-[#E7F6EC] p-3 text-xs text-[#137333] flex items-center gap-2.5">
                      <CheckCircle2 className="h-4 w-4 text-[#2F9E5B] shrink-0" />
                      <div>
                        <p className="font-bold text-xs text-[#137333]">Kepatuhan Pengembalian 100%</p>
                        <p className="text-[11px] text-[#2F9E5B]">Seluruh dokumen pinjaman berada dalam batas waktu resmi.</p>
                      </div>
                    </div>
                  )}
                </div>

                {/* 2. Progress Bar / Ringkasan Sirkulasi */}
                <div className="mt-4 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#4B5163]">
                    <span>Sirkulasi Berkas Keluar</span>
                    <span className="text-[11px] text-[#6B7185] font-normal">
                      Total: <strong>{statusSirkulasiInaktif.totalPinjam} Berkas</strong>
                    </span>
                  </div>

                  {/* Multi-segment Progress Bar */}
                  <div className="h-3 w-full rounded-full bg-[#ECEEF5] overflow-hidden flex p-0.5 gap-0.5">
                    {statusSirkulasiInaktif.totalPinjam === 0 ? (
                      <div className="h-full w-full bg-[#E5E7EB] rounded-full" />
                    ) : (
                      <>
                        {statusSirkulasiInaktif.tepatWaktuCount > 0 && (
                          <div
                            className="h-full bg-[#2F9E5B] rounded-sm transition-all duration-500"
                            style={{
                              width: `${(statusSirkulasiInaktif.tepatWaktuCount / statusSirkulasiInaktif.totalPinjam) * 100}%`,
                            }}
                            title={`Tepat Waktu: ${statusSirkulasiInaktif.tepatWaktuCount}`}
                          />
                        )}
                        {statusSirkulasiInaktif.mendekatiBatasCount > 0 && (
                          <div
                            className="h-full bg-[#E37400] rounded-sm transition-all duration-500"
                            style={{
                              width: `${(statusSirkulasiInaktif.mendekatiBatasCount / statusSirkulasiInaktif.totalPinjam) * 100}%`,
                            }}
                            title={`Mendekati Batas: ${statusSirkulasiInaktif.mendekatiBatasCount}`}
                          />
                        )}
                        {statusSirkulasiInaktif.lewatJatuhTempoCount > 0 && (
                          <div
                            className="h-full bg-[#DC2626] rounded-sm transition-all duration-500"
                            style={{
                              width: `${(statusSirkulasiInaktif.lewatJatuhTempoCount / statusSirkulasiInaktif.totalPinjam) * 100}%`,
                            }}
                            title={`Lewat Jatuh Tempo: ${statusSirkulasiInaktif.lewatJatuhTempoCount}`}
                          />
                        )}
                      </>
                    )}
                  </div>

                  {/* 3 Metric Counts Sirkulasi */}
                  <div className="grid grid-cols-3 gap-2 text-center pt-1">
                    <div className="rounded-lg bg-[#F7F8FC] border border-[#ECEEF5] py-1.5 px-1">
                      <span className="text-[10px] text-[#6B7185] block">Tepat Waktu</span>
                      <span className="text-xs font-bold text-[#2F9E5B]">
                        {statusSirkulasiInaktif.tepatWaktuCount} berkas
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#F7F8FC] border border-[#ECEEF5] py-1.5 px-1">
                      <span className="text-[10px] text-[#6B7185] block">&lt; 3 Hari</span>
                      <span className="text-xs font-bold text-[#E37400]">
                        {statusSirkulasiInaktif.mendekatiBatasCount} berkas
                      </span>
                    </div>
                    <div className={`rounded-lg py-1.5 px-1 border ${
                      statusSirkulasiInaktif.lewatJatuhTempoCount > 0
                        ? 'bg-[#FEF2F2] border-[#FCA5A5]'
                        : 'bg-[#F7F8FC] border-[#ECEEF5]'
                    }`}>
                      <span className="text-[10px] text-[#6B7185] block">Jatuh Tempo</span>
                      <span className={`text-xs font-bold ${
                        statusSirkulasiInaktif.lewatJatuhTempoCount > 0 ? 'text-[#DC2626]' : 'text-[#8A90A2]'
                      }`}>
                        {statusSirkulasiInaktif.lewatJatuhTempoCount} berkas
                      </span>
                    </div>
                  </div>
                </div>

                {/* 3. Ringkasan Box Inaktif di Gudang */}
                <div className="mt-4 pt-3 border-t border-[#ECEEF5] space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#1F2333]">
                    <span className="flex items-center gap-1.5 text-[#4B5163]">
                      <Warehouse className="h-3.5 w-3.5 text-[#3BA4E8]" />
                      <span>Kapasitas Box Gudang Inaktif</span>
                    </span>
                    <span className="text-[11px] text-[#6B7185] font-mono">
                      Satuan: box
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-lg border border-[#ECEEF5] bg-[#F8FAFC] p-2 text-center">
                      <span className="text-[10px] text-[#64748B] block">Total Box</span>
                      <span className="text-sm font-bold text-[#1F2333] block mt-0.5 font-mono">
                        {statusSirkulasiInaktif.totalBoksTerisi}
                      </span>
                      <span className="text-[9px] text-[#8A90A2]">Terisi</span>
                    </div>
                    <div className="rounded-lg border border-[#ECEEF5] bg-[#F8FAFC] p-2 text-center">
                      <span className="text-[10px] text-[#64748B] block">Box Penuh</span>
                      <span className="text-sm font-bold text-[#1F2333] block mt-0.5 font-mono">
                        {statusSirkulasiInaktif.boksPenuh}
                      </span>
                      <span className="text-[9px] text-[#8A90A2]">box</span>
                    </div>
                    <div className="rounded-lg border border-[#CEEAD6] bg-[#F4FBF6] p-2 text-center">
                      <span className="text-[10px] text-[#137333] block">Box Terbuka</span>
                      <span className="text-sm font-bold text-[#2F9E5B] block mt-0.5 font-mono">
                        {statusSirkulasiInaktif.boksTerbuka}
                      </span>
                      <span className="text-[9px] text-[#137333]/80">Tersedia isi</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 4. Tombol Aksi di Bagian Bawah Kartu */}
              <div className="pt-3 border-t border-[#ECEEF5]">
                <Link
                  href="/peminjaman"
                  className="w-full flex items-center justify-between rounded-lg border border-[#CBD7E3] bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-semibold text-[#1F2333] hover:bg-[#EEF7FD] hover:text-[#1E86C8] hover:border-[#3BA4E8] transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <BookOpenCheck className="h-4 w-4 text-[#1E86C8]" />
                    <span>Buka Modul Peminjaman</span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-[#6B7185]" />
                </Link>
              </div>
            </div>
          ) : isPicInaktif ? (
            /* Widget Okupansi Rak Gudang Inaktif Khusus PIC Inaktif & Atasan Inaktif */
            <div className="h-full bg-white rounded-xl border border-[#ECEEF5] shadow-xs p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2 border-b border-[#ECEEF5] pb-3">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#1F2333] flex items-center gap-2">
                      <Warehouse className="h-5 w-5 text-[#3BA4E8] shrink-0" />
                      <span className="truncate">Okupansi Rak Gudang Inaktif</span>
                    </h3>
                    <p className="text-xs text-[#6B7185] mt-0.5 truncate" title={okupansiGudangInaktif.subjudul}>
                      {okupansiGudangInaktif.subjudul}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                      okupansiGudangInaktif.persen >= 90
                        ? 'bg-[#FDECEC] text-[#D64545] border-[#FCA5A5]'
                        : okupansiGudangInaktif.persen >= 75
                        ? 'bg-[#FEF7E0] text-[#B06000] border-[#FDE68A]'
                        : 'bg-[#E7F6EC] text-[#2F9E5B] border-[#A7F3D0]'
                    }`}
                  >
                    {okupansiGudangInaktif.persen >= 90 ? (
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                    ) : okupansiGudangInaktif.persen >= 75 ? (
                      <Clock className="h-3 w-3 shrink-0" />
                    ) : (
                      <CheckCircle2 className="h-3 w-3 shrink-0" />
                    )}
                    <span>{okupansiGudangInaktif.persen}%</span>
                  </span>
                </div>

                {/* Progress Bar & Keterisian Total */}
                <div className="mt-4 space-y-3">
                  <div className="flex items-baseline justify-between">
                    <div>
                      <span className="text-xs font-medium text-[#6B7185] block">Keterisian Box Gudang Sentral</span>
                      <p className="text-xl font-bold tracking-tight text-[#1F2333] mt-0.5">
                        {okupansiGudangInaktif.totalLembar.toLocaleString('id-ID')}{' '}
                        <span className="text-xs font-semibold text-[#8A90A2]">
                          / {okupansiGudangInaktif.totalKapasitas.toLocaleString('id-ID')} Box
                        </span>
                      </p>
                    </div>
                    {okupansiGudangInaktif.persen >= 90 && (
                      <span className="text-[10px] font-bold text-[#D64545] bg-[#FDECEC] px-1.5 py-0.5 rounded border border-[#FECACA]">
                        Mendekati Penuh
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="h-3 w-full rounded-full bg-[#ECEEF5] overflow-hidden p-0.5">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          okupansiGudangInaktif.persen >= 90
                            ? 'bg-[#D64545]'
                            : okupansiGudangInaktif.persen >= 75
                            ? 'bg-[#E37400]'
                            : 'bg-[#2F9E5B]'
                        }`}
                        style={{ width: `${okupansiGudangInaktif.persen}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#8A90A2]">
                      <span>Kapasitas dihitung per jumlah box</span>
                      <span>
                        {okupansiGudangInaktif.persen >= 90
                          ? 'Kapasitas maksimal terancam'
                          : `Sisa: ${(okupansiGudangInaktif.totalKapasitas - okupansiGudangInaktif.totalLembar).toLocaleString('id-ID')} box`}
                      </span>
                    </div>
                  </div>

                  {/* Rincian Box: Status Aktif vs Box Penuh */}
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div className="rounded-xl border border-[#ECEEF5] bg-[#F8FAFC] p-3">
                      <div className="flex items-center gap-1.5 text-xs text-[#6B7185]">
                        <span className="h-2 w-2 rounded-full bg-[#2F9E5B]" />
                        <span className="font-medium">Box Inaktif Aktif</span>
                      </div>
                      <p className="mt-1 text-lg font-bold text-[#1F2333]">
                        {okupansiGudangInaktif.boksAktif}{' '}
                        <span className="text-xs font-normal text-[#8A90A2]">Box</span>
                      </p>
                      <span className="text-[10px] text-[#6B7185] block mt-0.5">Tersedia pengisian</span>
                    </div>

                    <div className="rounded-xl border border-[#ECEEF5] bg-[#F8FAFC] p-3">
                      <div className="flex items-center gap-1.5 text-xs text-[#6B7185]">
                        <span className="h-2 w-2 rounded-full bg-[#B06000]" />
                        <span className="font-medium">Box Penuh</span>
                      </div>
                      <p className="mt-1 text-lg font-bold text-[#1F2333]">
                        {okupansiGudangInaktif.boksPenuh}{' '}
                        <span className="text-xs font-normal text-[#8A90A2]">Box</span>
                      </p>
                      <span className="text-[10px] text-[#6B7185] block mt-0.5">Box terisi</span>
                    </div>
                  </div>

                  {/* Rincian Rak Spesifik di Fasilitas Gudang Inaktif */}
                  <div className="space-y-2 pt-2 border-t border-[#ECEEF5]">
                    <span className="text-[11px] font-bold text-[#4B5163] uppercase tracking-wider block">
                      Rincian Rak Record Center:
                    </span>
                    {okupansiGudangInaktif.racks.map((rk) => (
                      <div key={rk.id} className="p-2.5 rounded-lg border border-[#ECEEF5] bg-[#F8FAFC] space-y-1.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#1F2333]">{rk.nama}</span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${
                              rk.persen >= 90
                                ? 'bg-[#FDECEC] text-[#D64545] border-[#FCA5A5]'
                                : rk.persen >= 75
                                ? 'bg-[#FEF7E0] text-[#B06000] border-[#FDE68A]'
                                : 'bg-[#E7F6EC] text-[#2F9E5B] border-[#A7F3D0]'
                            }`}
                          >
                            {rk.persen}%
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-[#6B7185]">
                          <span>{rk.boksCount} Box Tersimpan</span>
                          <span>{rk.totalLembar} / {rk.totalKapasitas} box</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              rk.persen >= 90 ? 'bg-[#D64545]' : rk.persen >= 75 ? 'bg-[#E37400]' : 'bg-[#2F9E5B]'
                            }`}
                            style={{ width: `${rk.persen}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Tombol Link ke Laporan Rekapitulasi */}
              <div className="pt-4 border-t border-[#ECEEF5] mt-4">
                <Link
                  href="/laporan"
                  className="w-full flex items-center justify-between rounded-lg border border-[#CBD7E3] bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-semibold text-[#1F2333] hover:bg-[#EEF7FD] hover:text-[#1E86C8] hover:border-[#3BA4E8] transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-[#1E86C8]" />
                    <span>Lihat Detail di Laporan Rekapitulasi</span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-[#6B7185]" />
                </Link>
              </div>
            </div>
          ) : null}
        </div>
      </div>
      )}

      {/* 5. Tindakan & Monitoring: Log Audit (Superadmin) VS Approval (Atasan) VS Prioritas (PIC) */}
      {!isStaff && (
        isSuperadmin ? (
        /* Widget Log Audit & Aktivitas Sistem Terkini (Khusus Superadmin): heatmap + timeline */
        (() => {
          const heat = buildHeat(logDates7d)
          const max = Math.max(1, ...heat.grid.flat())
          const total = heat.grid.flat().reduce((s, n) => s + n, 0)
          const level = (n: number) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4)))
          const blockTotals = HEAT_BLOCKS.map((_, c) => heat.grid.reduce((s, row) => s + row[c], 0))
          const busiest = total > 0 ? blockTotals.indexOf(Math.max(...blockTotals)) : -1
          const dini = blockTotals[0]
          return (
            <div className="overflow-hidden rounded-3xl border border-[#CFE3F1] bg-white">
              <div className="flex flex-col gap-3 border-b border-[#CFE3F1] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-bold text-[#1A1D21]">
                    <Activity className="h-4 w-4 text-[#0284C7]" />
                    <span>Log Audit &amp; Aktivitas Sistem Terkini</span>
                  </h2>
                  <p className="mt-0.5 text-xs text-[#5B6166]">
                    <strong className="text-[#1A1D21]">Fungsi:</strong> Mendeteksi jam sibuk operasional dan aktivitas mencurigakan di luar jam kerja (00:00–03:00 WIB) dari <code>log_aktivitas</code>.
                  </p>
                </div>
                <Link
                  href="/riwayat"
                  className="inline-flex items-center gap-1.5 self-start rounded-sm border border-[#0284C7] px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#0284C7] transition-colors hover:bg-[#0284C7] hover:text-white sm:self-auto"
                >
                  <span>Lihat semua log audit</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              {/* Bagian atas: heatmap jam */}
              <div className="border-b border-dashed border-[#CFE3F1] px-5 py-4">
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5B6166]">
                    Aktivitas per 3 jam (WIB)
                  </span>
                  <span className="text-xs text-[#5B6166]">
                    {total === 0
                      ? 'Belum ada aktivitas dalam 7 hari terakhir'
                      : `${total} aktivitas${busiest >= 0 ? ` • tersibuk pukul ${HEAT_BLOCKS[busiest]}–${String((busiest + 1) * 3).padStart(2, '0')}` : ''}`}
                  </span>
                </div>
                <div className="grid grid-cols-[2.5rem_repeat(8,minmax(0,1fr))] gap-1">
                  <span />
                  {HEAT_BLOCKS.map((h) => (
                    <span key={h} className="text-center font-mono text-[10px] text-[#8C9399]">{h}</span>
                  ))}
                  {heat.days.map((d, r) => (
                    <div key={d.key} className="contents">
                      <span className="self-center font-mono text-[10px] capitalize text-[#5B6166]">{d.label}</span>
                      {heat.grid[r].map((n, c) => (
                        <span
                          key={c}
                          title={`${d.label} ${HEAT_BLOCKS[c]}–${String((c + 1) * 3).padStart(2, '0')}: ${n} aktivitas`}
                          className={`h-6 rounded-[2px] border border-[#CFE3F1]/70 ${HEAT_LEVELS[level(n)]}`}
                        />
                      ))}
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#8C9399]">
                    <span>Sedikit</span>
                    {HEAT_LEVELS.map((c) => (
                      <span key={c} className={`h-3 w-3 rounded-[2px] border border-[#CFE3F1] ${c}`} />
                    ))}
                    <span>Banyak</span>
                  </div>
                  {dini > 0 ? (
                    <Link
                      href="/riwayat"
                      className="border border-[#D99A1E]/50 bg-[#FEF7E0] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#9A6700] hover:bg-[#FDE68A] transition-colors"
                    >
                      {dini} aktivitas pukul 00–03 WIB — Periksa Log &rarr;
                    </Link>
                  ) : (
                    <span className="border border-[#A7F3D0] bg-[#ECFDF5] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#047857]">
                      Aman • Tidak ada aktivitas dini hari (00–03 WIB)
                    </span>
                  )}
                </div>
              </div>

              {/* Bagian bawah: timeline 5 log terbaru */}
              <div className="px-5 py-4">
                <span className="mb-3 block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5B6166]">
                  5 kejadian terbaru
                </span>
                {recentLogs.length === 0 ? (
                  <div className="space-y-1 py-8 text-center text-xs text-[#8C9399]">
                    <CheckCircle2 className="mx-auto h-7 w-7 stroke-[1.5] text-[#2F9E5B]" />
                    <p className="font-semibold text-[#1A1D21]">Belum Ada Entri Log Aktivitas</p>
                    <p>Seluruh aktivitas sistem kearsipan akan tercatat otomatis di sini.</p>
                  </div>
                ) : (
                  <ol className="relative space-y-4 before:absolute before:bottom-1 before:left-[5px] before:top-1 before:w-px before:bg-[#CFE3F1]">
                    {recentLogs.slice(0, 5).map((log) => {
                      const meta = aksiTimeline[log.aksi] || { verb: log.aksi || 'melakukan aktivitas', dot: 'bg-[#8C9399]' }
                      const who = log.user?.nama_lengkap || log.user?.email || 'Sistem'
                      const roleStr = (log.user?.role || '').replace('_', ' ')
                      return (
                        <li key={log.id} className="relative pl-7">
                          <span className={`absolute left-0 top-1 h-[11px] w-[11px] rounded-full border-2 border-white ring-1 ring-[#CFE3F1] ${meta.dot}`} />
                          <p className="text-[13px] leading-snug text-[#1A1D21]">
                            <strong>{who}</strong> {meta.verb}
                            {log.dokumen?.kode_arsip && (
                              <>
                                {' '}
                                <KodeArsip kode={log.dokumen.kode_arsip} className="text-[11px]" />
                              </>
                            )}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#8C9399]" title={formatLogDate(log.created_at)}>
                            {relTime(log.created_at)}
                            {roleStr && <span className="capitalize"> • {roleStr}</span>}
                            {log.keterangan && <span> • {log.keterangan}</span>}
                          </p>
                        </li>
                      )
                    })}
                  </ol>
                )}
              </div>
            </div>
          )
        })()
      ) : isAtasanAktif ? (
        /* Antrean Persetujuan Cepat Khusus Atasan Aktif */
        <div id="antrean-persetujuan" className="bg-white rounded-xl border border-[#ECEEF5] shadow-xs p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#ECEEF5] pb-3">
            <div>
              <h2 className="text-base font-bold text-[#1F2333] flex items-center gap-2">
                <Stamp className="h-5 w-5 text-[#0284C7]" />
                <span>Antrean Persetujuan Cepat (Butuh Tindakan Atasan)</span>
              </h2>
              <p className="text-xs text-[#6B7185] mt-0.5">
                Daftar berkas unit {userUnitName} berstatus <strong>Menunggu Persetujuan</strong>. Atasan dapat langsung meninjau preview dokumen, menyetujui (+3 tahun retensi), atau menolak.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FEF7E0] border border-[#FEEFC3] text-[#B06000] px-3 py-1 text-xs font-bold self-start sm:self-auto">
              <Clock className="w-3.5 h-3.5" />
              <span>{docsMenunggu.length} Berkas Menunggu</span>
            </span>
          </div>

          {docsMenunggu.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#8A90A2] space-y-2">
              <CheckCircle2 className="h-9 w-9 mx-auto text-[#2F9E5B] stroke-[1.5]" />
              <p className="font-bold text-sm text-[#1F2333]">Semua Berkas Telah Diverifikasi</p>
              <p className="text-xs text-[#6B7185]">Tidak ada berkas yang menunggu persetujuan dari unit {userUnitName}.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#ECEEF5] bg-[#F7F8FC] text-[#4B5163]">
                    <th className="py-2.5 px-3 font-semibold w-12 text-center">No</th>
                    <th className="py-2.5 px-3 font-semibold">Tahun</th>
                    <th className="py-2.5 px-3 font-semibold">Kode Perusahaan</th>
                    <th className="py-2.5 px-3 font-semibold">Nomor Payment</th>
                    <th className="py-2.5 px-3 font-semibold">Doc Voucher</th>
                    <th className="py-2.5 px-3 font-semibold">Judul Dokumen</th>
                    <th className="py-2.5 px-3 font-semibold">PIC Arsip Aktif</th>
                    <th className="py-2.5 px-3 font-semibold text-center">Lembar</th>
                    <th className="py-2.5 px-3 font-semibold">Tanggal Masuk</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEEF5]">
                  {docsMenunggu.map((doc, idx) => {
                    const p = (doc.kode_arsip || '').split('_')
                    const tahun = p.length === 4 ? p[0] : '-'
                    const kodePerusahaan = p.length === 4 ? p[1] : '-'
                    const noPayment = p.length === 4 ? p[2] : (doc.nomor_ppl || doc.nomor_surat || '-')
                    const docVoucher = p.length === 4 ? p[3] : '-'
                    return (
                    <tr key={doc.id} className="hover:bg-[#F0F9FF]/40 transition-colors">
                      <td className="py-3 px-3 text-center text-[#6B7185] font-semibold">{idx + 1}</td>
                      <td className="py-3 px-3 font-mono text-[#4B5163] whitespace-nowrap">{tahun}</td>
                      <td className="py-3 px-3 font-mono text-[#4B5163] whitespace-nowrap">{kodePerusahaan}</td>
                      <td className="py-3 px-3 font-mono font-bold text-[#0284C7] whitespace-nowrap">
                        {noPayment}
                      </td>
                      <td className="py-3 px-3 font-mono text-[#1F2333] whitespace-nowrap">{docVoucher}</td>
                      <td className="py-3 px-3 max-w-xs">
                        <button
                          type="button"
                          onClick={() => setApprovalModal({ item: doc, type: 'preview' })}
                          className="font-semibold text-[#0284C7] hover:underline text-left line-clamp-1"
                          title="Klik untuk melihat isi dokumen & download"
                        >
                          {doc.judul}
                        </button>
                        <span className="text-[11px] text-[#8A90A2] block">
                          {doc.kategori} &bull; {doc.lokasi_saat_ini}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-[#4B5163] font-medium whitespace-nowrap">
                        {doc.pengentri_nama}
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <span className="inline-block rounded bg-[#E6F4EA] border border-[#CEEAD6] px-2 py-0.5 font-bold text-[#137333]">
                          {doc.jumlah_halaman} lbr
                        </span>
                      </td>
                      <td className="py-3 px-3 text-[#6B7185] whitespace-nowrap">{doc.waktu}</td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openBuktiFisikModal(doc)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-2.5 py-1.5 text-xs font-semibold text-[#0284C7] hover:bg-[#E0F2FE] transition-colors"
                            title="Lihat bukti dokumentasi berkas fisik yang sudah ditempatkan di Rak/Boks"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Lihat Bukti Fisik</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setApprovalModal({ item: doc, type: 'reject' })
                              setRejectAlasan('')
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#FAD2CF] bg-[#FFF5F5] px-2.5 py-1.5 text-xs font-semibold text-[#DC2626] hover:bg-[#FDECEC] transition-colors"
                            title="Tolak Dokumen"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Tolak</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setApprovalModal({ item: doc, type: 'approve' })}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#0284C7] px-3 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-[#0369A1] transition-all"
                            title="Setujui Dokumen"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Setujui</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : isAtasanInaktif ? (
        /* Komponen Pengawasan Operasional Khusus Atasan Arsip Inaktif (Supervisor Record Center) */
        <div className="space-y-6">
          {/* Widget 1: Monitoring Sirkulasi Peminjaman Berkas */}
          <div className="bg-white rounded-xl border border-[#ECEEF5] shadow-xs p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#ECEEF5] pb-3">
              <div>
                <h2 className="text-base font-bold text-[#1F2333] flex items-center gap-2">
                  <Clock className="h-5 w-5 text-[#0284C7]" />
                  <span>Monitoring Sirkulasi Peminjaman Berkas Inaktif</span>
                </h2>
                <p className="text-xs text-[#6B7185] mt-0.5">
                  Pengawasan berkas fisik Record Center yang sedang beredar dipinjam oleh unit kerja.
                </p>
              </div>
              <Link
                href="/peminjaman"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D5D9E2] bg-[#F8FAFC] px-3.5 py-1.5 text-xs font-semibold text-[#1F2333] hover:bg-[#EEF7FD] hover:text-[#0284C7] hover:border-[#0284C7] transition-all self-start sm:self-auto"
              >
                <span>Lihat Seluruh Peminjaman</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="overflow-x-auto">
              {peminjamanList.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#8A90A2] space-y-2">
                  <CheckCircle2 className="h-8 w-8 mx-auto text-[#2F9E5B] stroke-[1.5]" />
                  <p className="font-bold text-sm text-[#1F2333]">Tidak Ada Dokumen Inaktif Sedang Dipinjam</p>
                  <p className="text-xs text-[#6B7185]">Seluruh berkas inaktif tersimpan lengkap di fasilitas Gudang Record Center.</p>
                </div>
              ) : (
                <table className="w-full text-left text-xs min-w-[700px]">
                  <thead>
                    <tr className="border-b border-[#ECEEF5] bg-[#F7F8FC] text-[#4B5163]">
                      <th className="py-2.5 px-3 font-semibold w-12 text-center">No</th>
                      <th className="py-2.5 px-3 font-semibold">Tahun</th>
                      <th className="py-2.5 px-3 font-semibold">Kode Perusahaan</th>
                      <th className="py-2.5 px-3 font-semibold">Nomor Payment</th>
                      <th className="py-2.5 px-3 font-semibold">Doc Voucher</th>
                      <th className="py-2.5 px-3 font-semibold">Judul Dokumen</th>
                      <th className="py-2.5 px-3 font-semibold">Peminjam / Unit</th>
                      <th className="py-2.5 px-3 font-semibold">Tanggal Pinjam</th>
                      <th className="py-2.5 px-3 font-semibold">Batas Pengembalian</th>
                      <th className="py-2.5 px-3 font-semibold text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF5]">
                    {peminjamanList.slice(0, 10).map((pj, idx) => {
                      const peminjamNama = pj.peminjam?.nama_lengkap || pj.peminjam?.email || 'Pegawai'
                      const isOverdue = pj.status === 'Dipinjam' && pj.tanggal_kembali && new Date(pj.tanggal_kembali) < new Date()
                      const tglPinjam = pj.tanggal_pinjam ? formatLogDate(pj.tanggal_pinjam) : '-'
                      const tglKembali = pj.tanggal_kembali ? formatLogDate(pj.tanggal_kembali) : '-'
                      const p = (pj.dokumen?.kode_arsip || '').split('_')
                      const tahun = p.length === 4 ? p[0] : '-'
                      const kodePerusahaan = p.length === 4 ? p[1] : '-'
                      const noPayment = p.length === 4 ? p[2] : (pj.dokumen?.kode_arsip || '-')
                      const docVoucher = p.length === 4 ? p[3] : '-'

                      return (
                        <tr key={pj.id} className="hover:bg-[#F0F9FF]/40 transition-colors">
                          <td className="py-3 px-3 text-center text-[#6B7185] font-semibold">{idx + 1}</td>
                          <td className="py-3 px-3 font-mono text-[#4B5163] whitespace-nowrap">{tahun}</td>
                          <td className="py-3 px-3 font-mono text-[#4B5163] whitespace-nowrap">{kodePerusahaan}</td>
                          <td className="py-3 px-3 font-mono font-bold text-[#0284C7] whitespace-nowrap">{noPayment}</td>
                          <td className="py-3 px-3 font-mono text-[#1F2333] whitespace-nowrap">{docVoucher}</td>
                          <td className="py-3 px-3 max-w-xs">
                            <span className="font-semibold text-[#1F2333] line-clamp-1">{pj.dokumen?.judul || '-'}</span>
                            <span className="text-[11px] text-[#8A90A2]">
                              Keperluan: {pj.keperluan || 'Keperluan dinas'}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-[#4B5163] font-medium whitespace-nowrap">
                            <div>{peminjamNama}</div>
                            <div className="text-[10px] text-[#8A90A2]">{pj.peminjam?.jabatan || 'Unit Kerja'}</div>
                          </td>
                          <td className="py-3 px-3 text-[#6B7185] whitespace-nowrap">{tglPinjam}</td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className={isOverdue ? 'text-[#DC2626] font-bold' : 'text-[#6B7185]'}>
                                {tglKembali}
                              </span>
                              {isOverdue && (
                                <span className="rounded bg-[#FDECEC] border border-[#FECACA] px-1.5 py-0.2 text-[9px] font-bold text-[#DC2626]">
                                  Terlambat
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            <span
                              className={`inline-block rounded px-2.5 py-0.5 text-[11px] font-bold border ${
                                pj.status === 'Dipinjam'
                                  ? isOverdue
                                    ? 'bg-[#FDECEC] text-[#DC2626] border-[#FECACA]'
                                    : 'bg-[#F0F9FF] text-[#0284C7] border-[#BAE6FD]'
                                  : pj.status === 'Dikembalikan'
                                  ? 'bg-[#E7F6EC] text-[#2F9E5B] border-[#BBF7D0]'
                                  : 'bg-[#FEF7E0] text-[#B06000] border-[#FDE68A]'
                              }`}
                            >
                              {isOverdue ? 'Terlambat' : pj.status}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Widget 2: Riwayat Penerimaan BAST Transfer Terkini */}
          <div className="bg-white rounded-xl border border-[#ECEEF5] shadow-xs p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#ECEEF5] pb-3">
              <div>
                <h2 className="text-base font-bold text-[#1F2333] flex items-center gap-2">
                  <Inbox className="h-5 w-5 text-[#0284C7]" />
                  <span>Riwayat Penerimaan BAST Transfer Terkini</span>
                </h2>
                <p className="text-xs text-[#6B7185] mt-0.5">
                  Rekapitulasi Berita Acara Serah Terima (BAST) fisik dari unit pengolah yang dialihkan ke Record Center.
                </p>
              </div>
              <Link
                href="/laporan"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D5D9E2] bg-[#F8FAFC] px-3.5 py-1.5 text-xs font-semibold text-[#1F2333] hover:bg-[#EEF7FD] hover:text-[#0284C7] hover:border-[#0284C7] transition-all self-start sm:self-auto"
              >
                <span>Lihat Seluruh Rekapitulasi Transfer</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="overflow-x-auto">
              {transferAntrean.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#8A90A2] space-y-2">
                  <Package className="h-8 w-8 mx-auto text-[#8A90A2] stroke-[1.5]" />
                  <p className="font-bold text-sm text-[#1F2333]">Belum Ada Riwayat BAST Transfer Masuk</p>
                  <p className="text-xs text-[#6B7185]">Penerimaan berkas transfer dari unit pengolah akan otomatis tercatat di sini.</p>
                </div>
              ) : (
                <table className="w-full text-left text-xs min-w-[700px]">
                  <thead>
                    <tr className="border-b border-[#ECEEF5] bg-[#F7F8FC] text-[#4B5163]">
                      <th className="py-2.5 px-3 font-semibold w-12 text-center">No</th>
                      <th className="py-2.5 px-3 font-semibold">Nomor BAST</th>
                      <th className="py-2.5 px-3 font-semibold">Unit Asal Pengirim</th>
                      <th className="py-2.5 px-3 font-semibold">Tanggal Masuk</th>
                      <th className="py-2.5 px-3 font-semibold text-center">Total Berkas</th>
                      <th className="py-2.5 px-3 font-semibold text-center">Status</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF5]">
                    {transferAntrean.slice(0, 10).map((st, idx) => {
                      const nomorBa = st.keterangan?.includes('TRANSFER_INAKTIF')
                        ? st.keterangan.split('|')[1]?.trim() || 'BAST-TRANSFER'
                        : st.keterangan || '-'
                      const unitAsal = st.dari_lokasi?.includes('>') ? st.dari_lokasi.split('>')[0]?.trim() : 'Unit Pengolah'
                      const tglMasuk = st.tanggal_terima
                        ? formatLogDate(st.tanggal_terima)
                        : st.tanggal_serah
                        ? formatLogDate(st.tanggal_serah)
                        : formatLogDate(st.created_at)

                      const isDiterima = (st.status_serah || '').toLowerCase() === 'diterima'

                      return (
                        <tr key={st.id} className="hover:bg-[#F0F9FF]/40 transition-colors">
                          <td className="py-3 px-3 text-center text-[#6B7185] font-semibold">{idx + 1}</td>
                          <td className="py-3 px-3 font-mono font-bold text-[#0284C7] whitespace-nowrap">
                            {nomorBa}
                          </td>
                          <td className="py-3 px-3 font-medium text-[#1F2333]">
                            <div>{unitAsal}</div>
                            {st.dokumen?.judul && (
                              <div className="text-[11px] text-[#64748B] line-clamp-1 mt-0.5">
                                {st.dokumen.judul}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-[#6B7185] whitespace-nowrap">{tglMasuk}</td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            <span className="inline-block rounded bg-[#F1F5F9] border border-[#CBD5E1] px-2 py-0.5 font-bold text-[#334155]">
                              {st.dokumen?.jumlah_halaman ? `${st.dokumen.jumlah_halaman} lbr` : '1 berkas'}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            <span
                              className={`inline-block rounded px-2.5 py-0.5 text-[11px] font-bold border ${
                                isDiterima
                                  ? 'bg-[#E7F6EC] text-[#2F9E5B] border-[#BBF7D0]'
                                  : 'bg-[#F0F9FF] text-[#0284C7] border-[#BAE6FD]'
                              }`}
                            >
                              {st.status_serah || 'Diproses'}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            {st.bukti_pdf_path ? (
                              <a
                                href={`/api/transfer-arsip/ba-pdf?path=${encodeURIComponent(st.bukti_pdf_path)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg border border-[#CBD7E3] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#1F2333] hover:bg-[#EEF7FD] hover:text-[#0284C7] hover:border-[#0284C7] transition-all"
                              >
                                <FileText className="h-3.5 w-3.5 text-[#0284C7]" />
                                <span>Lihat Bukti BAST PDF</span>
                              </a>
                            ) : (
                              <span className="text-[11px] text-[#8A90A2] italic">Tidak ada berkas</span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      ) : isPicInaktif ? (
        /* Widget Antrean Operasional Cepat Khusus PIC Arsip Inaktif (2 Tab: Transfer Masuk & Peminjaman Berjalan) */
        <div id="antrean-operasional" className="bg-white rounded-xl border border-[#ECEEF5] shadow-xs p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#ECEEF5] pb-3">
            <div>
              <h2 className="text-base font-bold text-[#1F2333] flex items-center gap-2">
                <Package className="h-5 w-5 text-[#0284C7]" />
                <span>Antrean Operasional Record Center (Gudang Inaktif)</span>
              </h2>
              <p className="text-xs text-[#6B7185] mt-0.5">
                Pusat verifikasi fisik berkas transfer dari unit pengolah dan pengawasan pengembalian dokumen peminjaman.
              </p>
            </div>

            {/* 2 Tab Switcher */}
            <div className="inline-flex rounded-xl bg-[#F0F2F7] p-1 text-xs font-semibold max-w-full overflow-x-auto">
              <button
                type="button"
                onClick={() => setInaktifOpTab('transfer')}
                className={`flex items-center gap-2 rounded-lg px-3 py-1.5 transition-all whitespace-nowrap ${
                  inaktifOpTab === 'transfer'
                    ? 'bg-white text-[#0284C7] shadow-xs'
                    : 'text-[#6B7185] hover:text-[#1F2333]'
                }`}
              >
                <span>Transfer Masuk Perlu Diterima</span>
                {transferAntrean.length > 0 && (
                  <span className="rounded-full bg-[#E0F2FE] text-[#0284C7] px-1.5 py-0.2 text-[10px] font-bold">
                    {transferAntrean.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setInaktifOpTab('peminjaman')}
                className={`flex items-center gap-2 rounded-lg px-3 py-1.5 transition-all whitespace-nowrap ${
                  inaktifOpTab === 'peminjaman'
                    ? 'bg-white text-[#7C3AED] shadow-xs'
                    : 'text-[#6B7185] hover:text-[#1F2333]'
                }`}
              >
                <span>Peminjaman Berjalan</span>
                {totalDipinjam > 0 && (
                  <span className="rounded-full bg-[#F5F3FF] text-[#7C3AED] px-1.5 py-0.2 text-[10px] font-bold">
                    {totalDipinjam}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Isi Tab 1: Transfer Masuk Perlu Diterima */}
          {inaktifOpTab === 'transfer' && (
            <div className="overflow-x-auto">
              {transferAntrean.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#8A90A2] space-y-2">
                  <CheckCircle2 className="h-9 w-9 mx-auto text-[#2F9E5B] stroke-[1.5]" />
                  <p className="font-bold text-sm text-[#1F2333]">Tidak Ada Antrean Transfer Masuk</p>
                  <p className="text-xs text-[#6B7185]">Semua berkas yang dialihkan dari unit pengolah telah diverifikasi masuk ke Record Center.</p>
                </div>
              ) : (
                <table className="w-full text-left text-xs min-w-[1100px]">
                  <thead>
                    <tr className="border-b border-[#ECEEF5] bg-[#F7F8FC] text-[#4B5163]">
                      <th className="py-2.5 px-3 font-semibold w-12 text-center">No</th>
                      <th className="py-2.5 px-3 font-semibold">Nomor BAST</th>
                      <th className="py-2.5 px-3 font-semibold">Unit Asal</th>
                      <th className="py-2.5 px-3 font-semibold">Nama Dokumen</th>
                      <th className="py-2.5 px-3 font-semibold">Tahun</th>
                      <th className="py-2.5 px-3 font-semibold">No. Payment</th>
                      <th className="py-2.5 px-3 font-semibold">Doc Voucher</th>
                      <th className="py-2.5 px-3 font-semibold">PIC Pengirim</th>
                      <th className="py-2.5 px-3 font-semibold">Tanggal Serah</th>
                      <th className="py-2.5 px-3 font-semibold text-center">Jumlah Berkas</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF5]">
                    {transferAntrean.map((st, idx) => {
                      const nomorBa = st.keterangan?.includes('TRANSFER_INAKTIF')
                        ? st.keterangan.split('|')[1]?.trim() || 'BAST-TRANSFER'
                        : st.keterangan || '-'
                      const unitAsal = st.dari_lokasi?.includes('>') ? st.dari_lokasi.split('>')[0]?.trim() : 'Unit Pengolah'
                      const pengirimNama = st.penyerah?.nama_lengkap || st.penyerah?.email || 'PIC Aktif'
                      const tglSerah = st.tanggal_serah ? formatLogDate(st.tanggal_serah) : formatLogDate(st.created_at)

                      return (
                        <tr key={st.id} className="hover:bg-[#F0F9FF]/40 transition-colors">
                          <td className="py-3 px-3 text-center text-[#6B7185] font-semibold">{idx + 1}</td>
                          <td className="py-3 px-3 font-mono font-bold text-[#0284C7] whitespace-nowrap">
                            {nomorBa}
                          </td>
                          <td className="py-3 px-3 font-medium text-[#1F2333]">
                            <div>{unitAsal}</div>

                          </td>
                          <td className="py-3 px-3 font-semibold text-[#1F2333]">
                            {st.dokumen?.id ? (
                              <Link href={`/dokumen/${st.dokumen.id}`} className="hover:text-[#0284C7] hover:underline">{st.dokumen.judul || 'Lihat Dokumen'}</Link>
                            ) : '-'}
                          </td>
                          <td className="py-3 px-3 font-mono">{st.dokumen?.kode_arsip?.split('_').length === 4 ? st.dokumen.kode_arsip.split('_')[0] : '-'}</td>
                          <td className="py-3 px-3 font-mono">{st.dokumen?.nomor_ppl || (st.dokumen?.kode_arsip?.split('_').length === 4 ? st.dokumen.kode_arsip.split('_')[2] : '-')}</td>
                          <td className="py-3 px-3 font-mono">{st.dokumen?.nomor_dokumen || (st.dokumen?.kode_arsip?.split('_').length === 4 ? st.dokumen.kode_arsip.split('_')[3] : '-')}</td>
                          <td className="py-3 px-3 text-[#4B5163] whitespace-nowrap">
                            {pengirimNama}
                          </td>
                          <td className="py-3 px-3 text-[#6B7185] whitespace-nowrap">
                            {tglSerah}
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            <span className="inline-block rounded bg-[#E6F4EA] border border-[#CEEAD6] px-2 py-0.5 font-bold text-[#137333]">
                              {st.dokumen?.jumlah_halaman ? `${st.dokumen.jumlah_halaman} lembar` : '1 berkas'}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setVerifikasiModal(st)
                                setVerifikasiScannedCode(st.dokumen?.kode_arsip || '')
                                setVerifikasiAlasanTolak('')
                                setModeTolakTransfer(false)
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0284C7] px-3.5 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-[#0369A1] transition-all"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Verifikasi &amp; Terima</span>
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* Isi Tab 2: Peminjaman Berjalan */}
          {inaktifOpTab === 'peminjaman' && (
            <div className="overflow-x-auto">
              {peminjamanList.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#8A90A2] space-y-2">
                  <CheckCircle2 className="h-9 w-9 mx-auto text-[#2F9E5B] stroke-[1.5]" />
                  <p className="font-bold text-sm text-[#1F2333]">Tidak Ada Peminjaman Berjalan</p>
                  <p className="text-xs text-[#6B7185]">Seluruh berkas arsip inaktif tersimpan aman di fasilitas Gudang Record Center.</p>
                </div>
              ) : (
                <table className="w-full text-left text-xs min-w-[700px]">
                  <thead>
                    <tr className="border-b border-[#ECEEF5] bg-[#F7F8FC] text-[#4B5163]">
                      <th className="py-2.5 px-3 font-semibold w-12 text-center">No</th>
                      <th className="py-2.5 px-3 font-semibold">Tahun</th>
                      <th className="py-2.5 px-3 font-semibold">Kode Perusahaan</th>
                      <th className="py-2.5 px-3 font-semibold">Nomor Payment</th>
                      <th className="py-2.5 px-3 font-semibold">Doc Voucher</th>
                      <th className="py-2.5 px-3 font-semibold">Judul Dokumen</th>
                      <th className="py-2.5 px-3 font-semibold">Nama Peminjam</th>
                      <th className="py-2.5 px-3 font-semibold">Tanggal Pinjam</th>
                      <th className="py-2.5 px-3 font-semibold">Batas Waktu</th>
                      <th className="py-2.5 px-3 font-semibold text-center">Status</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF5]">
                    {peminjamanList.map((pj, idx) => {
                      const peminjamNama = pj.peminjam?.nama_lengkap || pj.peminjam?.email || 'Pegawai'
                      const isOverdue = pj.status === 'Dipinjam' && pj.tanggal_kembali && new Date(pj.tanggal_kembali) < new Date()
                      const tglPinjam = pj.tanggal_pinjam ? formatLogDate(pj.tanggal_pinjam) : '-'
                      const tglKembali = pj.tanggal_kembali ? formatLogDate(pj.tanggal_kembali) : '-'
                      const p = (pj.dokumen?.kode_arsip || '').split('_')
                      const tahun = p.length === 4 ? p[0] : '-'
                      const kodePerusahaan = p.length === 4 ? p[1] : '-'
                      const noPayment = p.length === 4 ? p[2] : (pj.dokumen?.kode_arsip || '-')
                      const docVoucher = p.length === 4 ? p[3] : '-'

                      return (
                        <tr key={pj.id} className="hover:bg-[#FDF4FF]/40 transition-colors">
                          <td className="py-3 px-3 text-center text-[#6B7185] font-semibold">{idx + 1}</td>
                          <td className="py-3 px-3 font-mono text-[#4B5163] whitespace-nowrap">{tahun}</td>
                          <td className="py-3 px-3 font-mono text-[#4B5163] whitespace-nowrap">{kodePerusahaan}</td>
                          <td className="py-3 px-3 font-mono font-bold text-[#0284C7] whitespace-nowrap">{noPayment}</td>
                          <td className="py-3 px-3 font-mono text-[#1F2333] whitespace-nowrap">{docVoucher}</td>
                          <td className="py-3 px-3 max-w-xs">
                            <span className="font-semibold text-[#1F2333] line-clamp-1">{pj.dokumen?.judul || '-'}</span>
                            <span className="text-[11px] text-[#8A90A2]">
                              Keperluan: {pj.keperluan || 'Keperluan dinas'}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-[#4B5163] font-medium whitespace-nowrap">
                            <div>{peminjamNama}</div>
                            <div className="text-[10px] text-[#8A90A2]">{pj.peminjam?.jabatan || '-'}</div>
                          </td>
                          <td className="py-3 px-3 text-[#6B7185] whitespace-nowrap">{tglPinjam}</td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className={isOverdue ? 'text-[#DC2626] font-bold' : 'text-[#6B7185]'}>
                                {tglKembali}
                              </span>
                              {isOverdue && (
                                <span className="rounded bg-[#FDECEC] border border-[#FECACA] px-1 py-0.2 text-[9px] font-bold text-[#DC2626]">
                                  Lewat
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            <span
                              className={`inline-block rounded px-2 py-0.5 text-[11px] font-bold border ${
                                pj.status === 'Dipinjam'
                                  ? isOverdue
                                    ? 'bg-[#FDECEC] text-[#DC2626] border-[#FECACA]'
                                    : 'bg-[#FDF4FF] text-[#A21CAF] border-[#F5D0FE]'
                                  : pj.status === 'Dikembalikan'
                                  ? 'bg-[#E7F6EC] text-[#2F9E5B] border-[#BBF7D0]'
                                  : 'bg-[#FEF7E0] text-[#B06000] border-[#FDE68A]'
                              }`}
                            >
                              {pj.status}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            {pj.status === 'Dipinjam' ? (
                              <button
                                type="button"
                                onClick={() => setPengembalianModal(pj)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#7C3AED] px-3 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-[#6D28D9] transition-all"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Catat Pengembalian</span>
                              </button>
                            ) : (
                              <span className="text-[11px] text-[#8A90A2] italic">Selesai</span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      ) : (
        null
      )
      )}

      {/* 6. Daftar Dokumen Unit & Status Umum (Disembunyikan pada Atasan Inaktif & Staff) */}
      {!isAtasanInaktif && !isStaff && (
        <div className="bg-white rounded-xl border border-[#ECEEF5] shadow-xs p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#ECEEF5] pb-3">
          <div>
            <h2 className="text-base font-bold text-[#1F2333]">
              {isSuperadmin
                ? 'Daftar Seluruh Dokumen Arsip (Global Perusahaan)'
                : isPicInaktif
                ? 'Daftar Seluruh Arsip Inaktif (Record Center)'
                : 'Daftar Seluruh Dokumen Unit'}
            </h2>
            <p className="text-xs text-[#6B7185] mt-0.5">
              {isSuperadmin
                ? 'Semua berkas arsip aktif & inaktif yang terdaftar di seluruh unit organisasi / departemen perusahaan.'
                : isPicInaktif
                ? 'Semua berkas arsip inaktif yang tersimpan dan dikelola di fasilitas Gudang Sentral Record Center.'
                : `Semua berkas arsip yang terdaftar pada unit pengolah ${userUnitName}.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Filter Status */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setFilterOpen((v) => !v)
                  setExportOpen(false)
                }}
                className="flex items-center gap-2 rounded-lg border border-[#D5D9E2] bg-white px-3 py-1.5 text-xs font-semibold text-[#1F2333] hover:bg-[#F7F8FC] transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#8A90A2]" />
                <span>Status: <strong className="capitalize">{statusFilter === 'menunggu_persetujuan' ? 'Menunggu' : statusFilter}</strong></span>
              </button>
              {filterOpen && (
                <div className="absolute right-0 mt-2 w-56 rounded-lg border border-[#ECEEF5] bg-white p-1.5 shadow-lg z-30">
                  {filterOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setStatusFilter(opt.id)
                        setFilterOpen(false)
                      }}
                      className={`w-full text-left px-3 py-2 text-xs rounded-md transition-colors cursor-pointer ${
                        statusFilter === opt.id ? 'bg-[#EEF7FD] text-[#1E86C8] font-semibold' : 'text-[#4B5163] hover:bg-[#F7F8FC]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Download Excel */}
            <button
              type="button"
              onClick={exportUnitExcel}
              disabled={activities.length === 0}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#BBF7D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#15803D] hover:bg-[#F0FDF4] disabled:opacity-50 transition-colors cursor-pointer"
              title="Unduh tabel sebagai Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Download Excel</span>
            </button>

            {/* Download PDF */}
            <button
              type="button"
              onClick={exportUnitPdf}
              disabled={activities.length === 0}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#BAE6FD] bg-white px-3 py-1.5 text-xs font-semibold text-[#0284C7] hover:bg-[#F0F9FF] disabled:opacity-50 transition-colors cursor-pointer"
              title="Unduh tabel sebagai PDF"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PDF</span>
            </button>
          </div>
        </div>

        {/* Pencarian cepat dalam tabel */}
        <div className="mt-3 relative">
          <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-2.5" />
          <input
            type="text"
            value={unitDocSearch}
            onChange={(e) => setUnitDocSearch(e.target.value)}
            placeholder="Cari judul dokumen, kode arsip SIG, pemegang, atau kategori..."
            className="w-full h-8.5 pl-8 pr-8 text-xs border border-[#E3E6F0] rounded-lg focus:outline-none focus:border-[#3BA4E8]"
          />
          {unitDocSearch && (
            <button
              type="button"
              onClick={() => setUnitDocSearch('')}
              className="absolute right-2.5 top-2 text-[#94A3B8] hover:text-[#1F2333]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs text-[#4B5163] border-b border-[#ECEEF5] bg-[#F7F8FC]">
                <th className="py-2.5 px-3 font-semibold text-center w-12">No</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Nomor Payment</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Doc Voucher</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Tanggal Dokumen</th>
                <th className="py-2.5 px-3 font-semibold">
                  <button
                    type="button"
                    onClick={() => setUnitDocSort((p) => (p === 'judul_asc' ? 'judul_desc' : 'judul_asc'))}
                    className="inline-flex items-center gap-1 hover:text-[#1E86C8] cursor-pointer"
                  >
                    <span>Dokumen</span>
                    <ArrowUpDown className="w-3 h-3 text-[#94A3B8]" />
                  </button>
                </th>
                <th className="py-2.5 px-3 font-semibold relative">
                  <button
                    type="button"
                    onClick={() => setUnitHeaderStatusOpen((v) => !v)}
                    className="inline-flex items-center gap-1 hover:text-[#1E86C8] cursor-pointer"
                  >
                    <span>Status</span>
                    <Filter className={`w-3 h-3 ${statusFilter !== 'semua' ? 'text-[#1E86C8]' : 'text-[#94A3B8]'}`} />
                  </button>
                  {unitHeaderStatusOpen && (
                    <div className="absolute left-2 top-full mt-1 w-48 rounded-lg border border-[#ECEEF5] bg-white p-1.5 shadow-lg z-30 font-normal">
                      {filterOptions.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setStatusFilter(opt.id)
                            setUnitHeaderStatusOpen(false)
                          }}
                          className={`w-full text-left px-2.5 py-1.5 text-xs rounded-md ${
                            statusFilter === opt.id ? 'bg-[#EEF7FD] text-[#1E86C8] font-semibold' : 'text-[#4B5163] hover:bg-[#F7F8FC]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </th>
                <th className="py-2.5 px-3 font-semibold">
                  <button
                    type="button"
                    onClick={() => setUnitDocSort((p) => (p === 'terlama' ? 'terbaru' : 'terlama'))}
                    className="inline-flex items-center gap-1 hover:text-[#1E86C8] cursor-pointer"
                  >
                    <span>Waktu</span>
                    <ArrowUpDown className="w-3 h-3 text-[#94A3B8]" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right font-semibold">Ukuran</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEEF5]">
              {activities.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-[#8A90A2]">
                    Tidak ada dokumen untuk filter status ini.
                  </td>
                </tr>
              ) : (
                activities.slice(0, 10).map((doc, idx) => {
                  const p = (doc.kode_arsip || '').split('_')
                  const tahun = p.length === 4 ? p[0] : '-'
                  const noPayment = p.length === 4 ? p[2] : (doc.kode_arsip || '-')
                  const docVoucher = p.length === 4 ? p[3] : '-'
                  const rawDate = doc.tanggal_dokumen || doc.created_at
                  const tanggalFormatted = rawDate
                    ? new Date(rawDate).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' })
                    : tahun
                  return (
                  <tr key={doc.id} className="align-middle hover:bg-[#F7F8FC] transition-colors">
                    <td className="py-2.5 px-3 text-center font-mono text-xs font-semibold text-[#64748B]">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-mono text-xs font-semibold text-[#0284C7]">{noPayment}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-mono text-xs text-[#1F2333]">{docVoucher}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-mono text-xs text-[#4B5163]">{tanggalFormatted}</td>
                    <td className="py-2.5 px-3">
                      <Link href={`/dokumen/${doc.id}`} className="flex items-center gap-3 group">
                        <span className="w-9 h-9 shrink-0 rounded-full bg-[#EAF5FD] text-[#1E86C8] text-xs font-semibold flex items-center justify-center">
                          {getInitials(doc.pemegang)}
                        </span>
                        <span className="min-w-0">
                          <span className="block font-semibold text-[#1F2333] group-hover:text-[#1E86C8] truncate max-w-[280px]">
                            {doc.judul}
                          </span>
                          <span className="block text-xs text-[#8A90A2] truncate max-w-[280px]">
                            {doc.pemegang} • {doc.kategori}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className={`inline-flex rounded-md px-2.5 py-1 text-xs font-medium ${statusPill[doc.status].className}`}>
                        {statusPill[doc.status].label}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-xs text-[#4B5163]">{doc.waktu}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-right text-xs text-[#4B5163]">{doc.ukuran_file}</td>
                  </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    )}

      {/* ============================================================ */}
      {/* KOMPONEN KHUSUS ROLE STAFF (MY ACTIVE LOANS & RECENT ARCHIVES) */}
      {/* ============================================================ */}

      {/* 4. Komponen Status Peminjaman Berjalan (My Active Loans) Khusus Staff */}
      {isStaff && (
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
                  onClick={() => setStaffLoanModalOpen(true)}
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
      )}

      {/* 5. Tabel Referensi Dokumen Terbaru (Recent Archives) Khusus Staff */}
      {isStaff && (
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
                                onClick={() => {
                                  setStaffLoanDocId(doc.id)
                                  setStaffLoanModalOpen(true)
                                }}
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
      )}

      {/* ============================================================ */}
      {/* MODAL & DIALOG KHUSUS TINDAKAN ATASAN ARSIP AKTIF */}
      {/* ============================================================ */}

      {/* 1. Modal Setujui Dokumen */}
      {approvalModal?.type === 'approve' && (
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
                onClick={() => handleApproveAction(approvalModal.item)}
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
      {approvalModal?.type === 'reject' && (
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
                onClick={handleRejectAction}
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
      {approvalModal?.type === 'bukti_fisik' && (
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
      {approvalModal?.type === 'preview' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6 backdrop-blur-xs">
          <div className="w-full max-w-5xl h-[90vh] rounded-2xl border border-[#ECEEF5] bg-white flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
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

            {/* Modal Body: Preview Viewer (Gambar atau PDF) */}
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

            {/* Modal Footer: Action Bar */}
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
                      onClick={() => handleApproveAction(approvalModal.item)}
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

      {/* Modal Verifikasi Transfer Masuk Khusus PIC Arsip Inaktif */}
      {verifikasiModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-5 sm:p-6 shadow-2xl border border-[#ECEEF5] space-y-4">
            <div className="flex items-center justify-between border-b border-[#ECEEF5] pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-[#E0F2FE] text-[#0284C7]">
                  <Inbox className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#1F2333]">Verifikasi Fisik Transfer Masuk</h3>
                  <p className="text-xs text-[#6B7185]">Penerimaan berkas ke Record Center (Gudang Inaktif)</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setVerifikasiModal(null); setModeTolakTransfer(false); setVerifikasiAlasanTolak('') }}
                className="text-[#8A90A2] hover:text-[#1F2333] p-1.5 rounded-lg hover:bg-[#F7F8FC]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Rincian Berkas */}
            <div className="rounded-xl border border-[#ECEEF5] bg-[#F8FAFC] p-4 space-y-2.5 text-xs">
              <div className="flex justify-between items-start">
                <span className="text-[#64748B]">Nomor BAST:</span>
                <span className="font-mono font-bold text-[#0284C7]">
                  {verifikasiModal.keterangan?.includes('TRANSFER_INAKTIF')
                    ? verifikasiModal.keterangan.split('|')[1]?.trim()
                    : verifikasiModal.keterangan || '-'}
                </span>
              </div>
              <div className="flex justify-between items-start">
                <span className="text-[#64748B]">Judul Dokumen:</span>
                <span className="font-semibold text-[#1F2333] text-right max-w-xs">
                  {verifikasiModal.dokumen?.judul || '-'}
                </span>
              </div>
              <div className="flex justify-between items-start">
                <span className="text-[#64748B]">Kode Arsip SIG:</span>
                <span className="font-mono font-semibold text-[#1F2333]">
                  {verifikasiModal.dokumen?.kode_arsip || '-'}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-[#64748B]">Unit Pengirim:</span>
                <span className="font-medium text-[#1F2333]">
                  {verifikasiModal.dari_lokasi || 'Unit Pengolah'}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-[#64748B]">PIC Pengirim:</span>
                <span className="text-[#4B5163]">
                  {verifikasiModal.penyerah?.nama_lengkap || verifikasiModal.penyerah?.email || '-'}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-[#64748B]">Jumlah Halaman Fisik:</span>
                <span className="font-bold text-[#137333]">
                  {verifikasiModal.dokumen?.jumlah_halaman || 1} Lembar
                </span>
              </div>
            </div>

            {/* Validasi Barcode/QR Kode Arsip */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-[#1F2333]">
                Validasi Scan Barcode / Kode Arsip SIG
              </label>
              <input
                type="text"
                value={verifikasiScannedCode}
                onChange={(e) => setVerifikasiScannedCode(e.target.value)}
                placeholder="Contoh: 2026_2000_1500013765_1900009386"
                className="w-full h-10 px-3 text-xs font-mono rounded-xl border border-[#CBD7E3] bg-white focus:outline-none focus:border-[#0284C7] focus:ring-1 focus:ring-[#0284C7]"
              />
              <p className="text-[11px] text-[#64748B]">
                Pastikan kode fisik dokumen sesuai dengan data BAST sebelum dialokasikan ke box inaktif.
              </p>
            </div>

            {/* Informasi Alokasi Rak & Box Inaktif */}
            <div className="p-3 rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] text-xs space-y-1">
              <p className="font-bold text-[#0369A1] flex items-center gap-1.5">
                <Warehouse className="h-4 w-4" />
                <span>Alokasi Fasilitas Record Center Otomatis:</span>
              </p>
              <p className="text-[#0369A1] font-mono text-[11px]">
                Gudang Inaktif &gt; Ruang Arsip Inaktif &gt; Rak Inaktif 01 (BOX-INAKTIF-01)
              </p>
              <p className="text-[11px] text-[#0284C7]">
                Kapasitas standar: 500 lembar per box.
              </p>
            </div>

            {modeTolakTransfer && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#64748B]">
                Alasan Penolakan (Hanya diisi jika berkas ditolak):
              </label>
              <input
                type="text"
                value={verifikasiAlasanTolak}
                onChange={(e) => setVerifikasiAlasanTolak(e.target.value)}
                placeholder="Misal: Berkas fisik tidak lengkap / barcode tidak sesuai"
                className="w-full h-9 px-3 text-xs rounded-lg border border-[#D5D9E2] bg-white focus:outline-none focus:border-[#D64545]"
              />
            </div>

            )}
            {/* Tombol Aksi */}
            <div className="flex items-center justify-between pt-3 border-t border-[#ECEEF5]">
              <button
                type="button"
                onClick={() => {
                  if (!modeTolakTransfer) {
                    setModeTolakTransfer(true)
                    return
                  }
                  handleVerifikasiTransfer('tolak')
                }}
                disabled={isVerifikasiSubmitting}
                className="rounded-xl border border-[#FAD2CF] bg-[#FFF5F5] px-4 py-2 text-xs font-bold text-[#DC2626] hover:bg-[#FDECEC] transition-colors disabled:opacity-50"
              >
                {isVerifikasiSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin inline mr-1" /> : null}
                <span>{modeTolakTransfer ? 'Konfirmasi Penolakan' : 'Tolak Transfer'}</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => { setVerifikasiModal(null); setModeTolakTransfer(false); setVerifikasiAlasanTolak('') }}
                  className="rounded-xl border border-[#D5D9E2] px-4 py-2 text-xs font-semibold text-[#4B5163] hover:bg-[#F7F8FC]"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => handleVerifikasiTransfer('terima')}
                  disabled={isVerifikasiSubmitting}
                  className="rounded-xl bg-[#0284C7] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#0369A1] transition-all disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isVerifikasiSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  <span>Konfirmasi Terima (Inaktif)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Pengembalian Peminjaman Khusus PIC Inaktif */}
      {pengembalianModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-5 sm:p-6 shadow-2xl border border-[#ECEEF5] space-y-4">
            <div className="flex items-center justify-between border-b border-[#ECEEF5] pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-[#F5F3FF] text-[#7C3AED]">
                  <RotateCcw className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#1F2333]">Catat Pengembalian Berkas</h3>
                  <p className="text-xs text-[#6B7185]">Pengembalian fisik dokumen inaktif</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPengembalianModal(null)}
                className="text-[#8A90A2] hover:text-[#1F2333] p-1.5 rounded-lg hover:bg-[#F7F8FC]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <p className="text-[#4B5163]">
                Pastikan berkas fisik arsip telah diterima kembali dari peminjam dan diperiksa kelengkapannya:
              </p>

              <div className="rounded-xl border border-[#ECEEF5] bg-[#F8FAFC] p-3.5 space-y-2 font-mono">
                <div>
                  <span className="text-[#8A90A2] block text-[10px]">KODE ARSIP:</span>
                  <span className="font-bold text-[#1F2333]">{pengembalianModal.dokumen?.kode_arsip || '-'}</span>
                </div>
                <div>
                  <span className="text-[#8A90A2] block text-[10px]">JUDUL DOKUMEN:</span>
                  <span className="font-sans font-semibold text-[#1F2333] block truncate">
                    {pengembalianModal.dokumen?.judul || '-'}
                  </span>
                </div>
                <div>
                  <span className="text-[#8A90A2] block text-[10px]">PEMINJAM:</span>
                  <span className="font-sans text-[#4B5163]">
                    {pengembalianModal.peminjam?.nama_lengkap || pengembalianModal.peminjam?.email || '-'} (
                    {pengembalianModal.peminjam?.jabatan || 'Pegawai'})
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-xl border border-[#DDD6FE] bg-[#F5F3FF] text-[#6D28D9] text-[11px] space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5" />
                  <span>Ketentuan Pengembalian Berkas Inaktif:</span>
                </p>
                <p>
                  Status dokumen <strong>TETAP Inaktif</strong> dan berkas fisik disimpan kembali di fasilitas Gudang Sentral Record Center.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#ECEEF5]">
              <button
                type="button"
                onClick={() => setPengembalianModal(null)}
                className="rounded-xl border border-[#D5D9E2] px-4 py-2 text-xs font-semibold text-[#4B5163] hover:bg-[#F7F8FC]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => handleKembalikanPeminjaman(pengembalianModal.id, pengembalianModal.dokumen?.kode_arsip || '')}
                disabled={isPengembalianSubmitting}
                className="rounded-xl bg-[#7C3AED] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#6D28D9] transition-all disabled:opacity-50 flex items-center gap-1.5"
              >
                {isPengembalianSubmitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>Konfirmasi Pengembalian</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Modal Ajukan Peminjaman Arsip Inaktif (Khusus Staff) */}
      {staffLoanModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl border border-[#ECEEF5] space-y-4">
            <div className="flex items-start justify-between border-b border-[#ECEEF5] pb-3">
              <div>
                <h3 className="text-lg font-bold text-[#0F172A] flex items-center gap-2">
                  <BookOpenCheck className="h-5 w-5 text-[#0284C7]" />
                  <span>Ajukan Peminjaman Arsip Inaktif</span>
                </h3>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Pengajuan peminjaman fisik dokumen inaktif ke pengelola Record Center.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStaffLoanModalOpen(false)
                  setStaffLoanDocId('')
                  setStaffLoanKeperluan('')
                }}
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F1F5F9] transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleStaffLoanSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#334155] uppercase tracking-wider mb-1.5">
                  PILIH DOKUMEN INAKTIF *
                </label>
                <select
                  value={staffLoanDocId}
                  onChange={(e) => setStaffLoanDocId(e.target.value)}
                  required
                  className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-xs text-[#0F172A] focus:outline-none focus:border-[#0284C7] focus:ring-1 focus:ring-[#0284C7]"
                >
                  <option value="">-- Pilih Dokumen Inaktif --</option>
                  {(documents.filter((d) => d.status === 'inaktif').length > 0
                    ? documents.filter((d) => d.status === 'inaktif')
                    : inaktifDocuments
                  ).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.kode_arsip} &bull; {d.judul}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-bold text-[#334155] uppercase tracking-wider">
                    KEPERLUAN PEMINJAMAN *
                  </label>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ${
                      hitungJumlahKata(staffLoanKeperluan) >= MIN_KATA_KEPERLUAN
                        ? 'bg-[#E6F4EA] text-[#137333]'
                        : 'bg-[#FEF3C7] text-[#B45309]'
                    }`}
                  >
                    {hitungJumlahKata(staffLoanKeperluan)} / {MIN_KATA_KEPERLUAN} kata
                  </span>
                </div>
                <textarea
                  value={staffLoanKeperluan}
                  onChange={(e) => setStaffLoanKeperluan(e.target.value)}
                  required
                  rows={4}
                  placeholder="Jelaskan keperluan peminjaman berkas (minimal 5 kata, misal: Audit keuangan tahunan untuk rekonsiliasi vendor)..."
                  className="w-full rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#0284C7] focus:ring-1 focus:ring-[#0284C7]"
                />
                {(() => {
                  const jumlahKata = hitungJumlahKata(staffLoanKeperluan)
                  const sisaKata = Math.max(0, MIN_KATA_KEPERLUAN - jumlahKata)
                  if (jumlahKata === 0) {
                    return (
                      <p className="mt-1 text-[11px] text-[#D64545]">
                        Keperluan peminjaman wajib diisi minimal {MIN_KATA_KEPERLUAN} kata sebelum mengirim pengajuan.
                      </p>
                    )
                  }
                  if (sisaKata > 0) {
                    return (
                      <p className="mt-1 text-[11px] text-[#B45309]">
                        Masih kurang <strong>{sisaKata} kata</strong> lagi untuk mencapai batas minimal {MIN_KATA_KEPERLUAN} kata.
                      </p>
                    )
                  }
                  return (
                    <p className="mt-1 text-[11px] font-medium text-[#137333]">
                      ✓ Keperluan peminjaman sudah memenuhi batas minimal {MIN_KATA_KEPERLUAN} kata.
                    </p>
                  )
                })()}
              </div>

              <div className="rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] p-3 text-xs text-[#0369A1] space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <Warehouse className="h-4 w-4 text-[#0284C7]" />
                  Ketentuan Peminjaman Record Center:
                </p>
                <ul className="list-disc pl-5 text-[11px] space-y-0.5 text-[#0284C7]">
                  <li>Pengajuan akan diverifikasi oleh PIC Arsip Inaktif (Record Center).</li>
                  <li>Dokumen fisik yang dipinjam wajib dijaga dan dikembalikan tepat waktu.</li>
                  <li>Status berkas tetap Inaktif dan tidak mengubah masa retensi.</li>
                </ul>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#ECEEF5]">
                <button
                  type="button"
                  onClick={() => {
                    setStaffLoanModalOpen(false)
                    setStaffLoanDocId('')
                    setStaffLoanKeperluan('')
                  }}
                  className="rounded-xl border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-semibold text-[#475569] hover:bg-[#F8FAFC] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={staffLoanSubmitting || hitungJumlahKata(staffLoanKeperluan) < MIN_KATA_KEPERLUAN}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0284C7] px-5 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#0369A1] disabled:opacity-50 cursor-pointer"
                >
                  {staffLoanSubmitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Mengirim...</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" />
                      <span>Kirim Pengajuan</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tugas Hari Ini (PIC Arsip Aktif) */}
      {priorityModalOpen && (() => {
        const retensiDocs = documents.filter((d) => {
          if (d.status === 'aktif' && d.tanggal_kadaluarsa) {
            const sisa = Math.ceil((new Date(d.tanggal_kadaluarsa).getTime() - Date.now()) / 86_400_000)
            return sisa <= 90
          }
          return false
        })
        const peminjamanAktif = peminjamanList.filter((p) => {
          const st = String(p.status || '').toLowerCase()
          return st === 'dipinjam' || st === 'diajukan'
        })
        const belumLengkapDocs = documents.filter(
          (d) => d.status === 'aktif' && (!d.nomor_ppl || !d.kode_arsip.includes('_'))
        )

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
            <div className="w-full max-w-3xl rounded-2xl border border-[#E5E8F0] bg-white shadow-2xl overflow-hidden">
              <div className="flex items-center justify-between border-b border-[#ECEEF5] px-5 py-4">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FEF7E0] text-[#B06000]">
                    <AlertTriangle className="h-4 w-4" />
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-[#1F2333]">Tugas Hari Ini</h3>
                    <p className="text-[11px] text-[#6B7185]">
                      Ringkasan hal yang perlu ditindaklanjuti PIC Arsip Aktif.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPriorityModalOpen(false)}
                  className="rounded-lg p-1.5 text-[#6B7185] hover:bg-[#F1F5F9] hover:text-[#1F2333] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Tab Switcher */}
              <div className="flex flex-wrap gap-1.5 border-b border-[#ECEEF5] bg-[#FAFBFD] px-5 py-2.5">
                {([
                  { id: 'retensi', label: 'Mendekati Retensi (< 90 Hari)', count: retensiDocs.length },
                  { id: 'peminjaman', label: 'Peminjaman Berjalan', count: peminjamanAktif.length },
                  { id: 'lengkapi', label: 'Data Belum Lengkap', count: belumLengkapDocs.length },
                ] as const).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTugasTab(t.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      tugasTab === t.id
                        ? 'bg-[#0284C7] text-white'
                        : 'bg-white border border-[#E5E8F0] text-[#4B5163] hover:bg-[#F1F5F9]'
                    }`}
                  >
                    <span>{t.label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                        tugasTab === t.id ? 'bg-white/20 text-white' : 'bg-[#F1F5F9] text-[#1F2333]'
                      }`}
                    >
                      {t.count}
                    </span>
                  </button>
                ))}
              </div>

              <div className="max-h-[58vh] overflow-y-auto p-5">
                {tugasTab === 'retensi' && (
                  retensiDocs.length === 0 ? (
                    <div className="rounded-xl border border-[#E5E8F0] bg-[#F8FAFC] p-6 text-center text-xs text-[#6B7185]">
                      Tidak ada dokumen aktif yang mendekati retensi (&lt; 90 hari).
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-[#ECEEF5] rounded-xl">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#F7F8FC] border-b border-[#ECEEF5] text-[#4B5163] font-semibold">
                          <tr>
                            <th className="px-3.5 py-2.5">Kode Arsip</th>
                            <th className="px-3.5 py-2.5">Judul Dokumen</th>
                            <th className="px-3.5 py-2.5">Kedaluwarsa</th>
                            <th className="px-3.5 py-2.5 text-right">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F1F2F7]">
                          {retensiDocs.map((doc) => (
                            <tr key={doc.id} className="hover:bg-[#F9FBFE]">
                              <td className="px-3.5 py-2.5 font-mono font-semibold text-[#1F2333] whitespace-nowrap">{doc.kode_arsip}</td>
                              <td className="px-3.5 py-2.5 text-[#1F2333] max-w-[240px] truncate">{doc.judul}</td>
                              <td className="px-3.5 py-2.5 text-[#B06000] font-medium whitespace-nowrap">{doc.tanggal_kadaluarsa}</td>
                              <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                                <Link href="/transfer-dokumen" onClick={() => setPriorityModalOpen(false)} className="text-[#0284C7] font-semibold hover:underline">
                                  Transfer
                                </Link>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                )}

                {tugasTab === 'peminjaman' && (
                  peminjamanAktif.length === 0 ? (
                    <div className="rounded-xl border border-[#E5E8F0] bg-[#F8FAFC] p-6 text-center text-xs text-[#6B7185]">
                      Tidak ada peminjaman berjalan atau permintaan tertunda saat ini.
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-[#ECEEF5] rounded-xl">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#F7F8FC] border-b border-[#ECEEF5] text-[#4B5163] font-semibold">
                          <tr>
                            <th className="px-3.5 py-2.5">Dokumen</th>
                            <th className="px-3.5 py-2.5">Peminjam</th>
                            <th className="px-3.5 py-2.5">Status</th>
                            <th className="px-3.5 py-2.5 text-right">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F1F2F7]">
                          {peminjamanAktif.map((p: any) => (
                            <tr key={p.id} className="hover:bg-[#F9FBFE]">
                              <td className="px-3.5 py-2.5 text-[#1F2333] max-w-[220px] truncate font-medium">
                                {p.dokumen?.judul || p.dokumen?.kode_arsip || 'Dokumen Arsip'}
                              </td>
                              <td className="px-3.5 py-2.5 text-[#4B5163] whitespace-nowrap">
                                {p.peminjam?.nama_lengkap || p.peminjam?.email || 'Pegawai'}
                              </td>
                              <td className="px-3.5 py-2.5 whitespace-nowrap">
                                <span className="inline-flex px-2 py-0.5 rounded text-[10px] font-bold bg-[#EFF6FF] text-[#1D4ED8]">
                                  {p.status}
                                </span>
                              </td>
                              <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                                <Link href="/peminjaman" onClick={() => setPriorityModalOpen(false)} className="text-[#0284C7] font-semibold hover:underline">
                                  Kelola
                                </Link>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                )}

                {tugasTab === 'lengkapi' && (
                  belumLengkapDocs.length === 0 ? (
                    <div className="rounded-xl border border-[#E5E8F0] bg-[#F8FAFC] p-6 text-center text-xs text-[#6B7185]">
                      Semua dokumen aktif sudah memiliki Nomor Payment &amp; Doc Voucher lengkap.
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-[#ECEEF5] rounded-xl">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#F7F8FC] border-b border-[#ECEEF5] text-[#4B5163] font-semibold">
                          <tr>
                            <th className="px-3.5 py-2.5">Kode Arsip</th>
                            <th className="px-3.5 py-2.5">Judul Dokumen</th>
                            <th className="px-3.5 py-2.5">Catatan</th>
                            <th className="px-3.5 py-2.5 text-right">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F1F2F7]">
                          {belumLengkapDocs.map((doc) => (
                            <tr key={doc.id} className="hover:bg-[#F9FBFE]">
                              <td className="px-3.5 py-2.5 font-mono font-semibold text-[#1F2333] whitespace-nowrap">{doc.kode_arsip}</td>
                              <td className="px-3.5 py-2.5 text-[#1F2333] max-w-[220px] truncate">{doc.judul}</td>
                              <td className="px-3.5 py-2.5 text-[#B06000] whitespace-nowrap">
                                {!doc.nomor_ppl ? 'Tanpa No. Payment' : 'Mode Non-Payment'}
                              </td>
                              <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                                <Link href={`/dokumen/${doc.id}`} onClick={() => setPriorityModalOpen(false)} className="text-[#0284C7] font-semibold hover:underline">
                                  Lengkapi
                                </Link>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
        )
      })()}

      {/* Base Alert Dialog: Berhasil Disetujui (Status Draft - Menunggu Berkas Fisik) */}
      <BaseAlertDialog
        open={Boolean(draftApprovedDialog?.open)}
        onOpenChange={(open) => {
          if (!open) setDraftApprovedDialog(null)
        }}
      >
        <AlertDialogContent className="border-[#A7F3D0] bg-white">
          <AlertDialogHeader>
            <AlertDialogMedia className="bg-[#ECFDF5] text-[#059669]">
              <Check className="h-5 w-5" />
            </AlertDialogMedia>
            <AlertDialogTitle className="text-[#065F46]">
              Berhasil Disetujui
            </AlertDialogTitle>
            <AlertDialogDescription className="text-[#334155]">
              Dokumen <strong className="text-[#0F172A]">{draftApprovedDialog?.judul}</strong> telah disetujui, namun masih berstatus{' '}
              <strong className="text-[#059669]">Draft (Menunggu Berkas Fisik)</strong> karena belum ada bukti berkas fisik yang ditempatkan di lokasi{' '}
              <strong className="text-[#0F172A]">{draftApprovedDialog?.lokasi}</strong>. Silakan unggah foto bukti berkas fisik di lokasi tersebut agar dokumen menjadi Aktif.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="bg-[#ECFDF5]/50 border-[#A7F3D0]/60">
            <AlertDialogAction
              closeOnClick
              onClick={() => setDraftApprovedDialog(null)}
              className="bg-[#059669] hover:bg-[#047857] text-white"
            >
              Mengerti
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </BaseAlertDialog>

      {/* 5. Toast Notifikasi Aksi */}
      {actionToast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-3 rounded-2xl px-5 py-3.5 text-xs font-semibold shadow-xl border animate-in slide-in-from-bottom-5 duration-200 ${
            actionToast.type === 'success'
              ? 'bg-[#E7F6EC] text-[#1E7E34] border-[#B7E4C7]'
              : 'bg-[#FDECEC] text-[#D64545] border-[#FAD2CF]'
          }`}
        >
          {actionToast.type === 'success' ? (
            <Check className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{actionToast.text}</span>
          <button
            type="button"
            onClick={() => setActionToast(null)}
            className="ml-2 text-current opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  )
}

function DashboardContent() {
  // demo_role dinonaktifkan: peran selalu dari server (profiles), bukan dari URL.
  const roleParam: UserRole | null = null

  return (
    <AppLayout currentRole={roleParam || undefined}>
      <DashboardBody overrideRole={roleParam || undefined} />
    </AppLayout>
  )
}

/** Dasbor statistik kearsipan padat informasi: antrean, retensi aktif, boks, dan okupansi ruangan/rak */
export default function DashboardPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm text-[#6B7185]">Memuat dashboard...</div>}>
      <DashboardContent />
    </Suspense>
  )
}
