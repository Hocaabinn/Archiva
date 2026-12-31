'use client'

import { useState, useEffect, createContext, useContext } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { usePathname, useRouter } from 'next/navigation'
import {
  LayoutDashboard,
  FolderArchive,
  BookOpenCheck,
  History,
  Settings,
  LogOut,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  ShieldCheck,
  ClipboardCheck,
  BadgeCheck,
  UserRound,
  Calculator,
  Eye,
  Archive,
  Building2,
  FileSpreadsheet,
  Clock,
} from 'lucide-react'
import { UserRole } from '@/types'
import { createClient } from '@/lib/supabase/client'
import { NotificationBell } from './notification-bell'
import { RoleAvatar } from './role-avatar'
import { FotoProfilDialog } from './foto-profil-dialog'
import { bolehAksesRute } from '@/lib/akses-rute'

interface SubNavItem {
  label: string
  href: string
  roles: UserRole[]
}

interface NavItem {
  label: string
  href?: string
  icon: React.ComponentType<{ className?: string }>
  roles: UserRole[]
  children?: SubNavItem[]
}

interface AppLayoutProps {
  children: React.ReactNode
  currentRole?: UserRole
}

interface AppUser {
  name: string
  role: UserRole
  roleTitle: string
}

/** Mapping judul resmi 6 peran kearsipan kedinasan R.03 */
const roleTitles: Record<UserRole, string> = {
  superadmin: 'Superadmin',
  pic_aktif: 'PIC Arsip Aktif',
  atasan_aktif: 'Atasan Arsip Aktif',
  pic_inaktif: 'PIC Arsip Inaktif',
  atasan_inaktif: 'Atasan Arsip Inaktif',
  staff: 'Staff',
}

const roleBadgeStyles: Record<UserRole, { icon: React.ComponentType<{ className?: string }>; pill: string; iconBox: string }> = {
  superadmin: { icon: ShieldCheck, pill: 'bg-[#EEF0F4] text-[#374151] border-[#D1D5DB]', iconBox: 'bg-[#374151] text-white' },
  pic_aktif: { icon: ClipboardCheck, pill: 'bg-[#E6F4EA] text-[#137333] border-[#CEEAD6]', iconBox: 'bg-[#34A853] text-white' },
  atasan_aktif: { icon: BadgeCheck, pill: 'bg-[#FEF7E0] text-[#B06000] border-[#FEEFC3]', iconBox: 'bg-[#F29900] text-white' },
  pic_inaktif: { icon: Archive, pill: 'bg-[#EAF5FD] text-[#1E86C8] border-[#BCE1F9]', iconBox: 'bg-[#3BA4E8] text-white' },
  atasan_inaktif: { icon: Building2, pill: 'bg-[#F3E8FD] text-[#7E3FBF] border-[#E2CCF9]', iconBox: 'bg-[#9D5CE0] text-white' },
  staff: { icon: Eye, pill: 'bg-[#F1F3F4] text-[#5F6368] border-[#DADCE0]', iconBox: 'bg-[#80868B] text-white' },
}

/** Kartu identitas workspace + lencana peran aktif di sidebar. */
function RoleCard({ role, roleTitle, compact = false, fotoUrl, initials = '', onEditFoto }: { role: UserRole; roleTitle: string; compact?: boolean; fotoUrl?: string | null; initials?: string; onEditFoto?: () => void }) {
  const style = roleBadgeStyles[role] || roleBadgeStyles.staff
  if (compact) {
    return (
      <div className="flex justify-center pt-4" title={`Arsip Instansi — ${roleTitle}`}>
        <button type="button" onClick={onEditFoto} title="Ubah foto profil" className="rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4E8]"><RoleAvatar role={role} initials={initials} size={48} fotoUrl={fotoUrl} /></button>
      </div>
    )
  }
  return (
    <div className="flex items-center gap-3.5 rounded-xl border border-[#ECEEF5] bg-[#F8FBFE] p-3.5">
      <button type="button" onClick={onEditFoto} title="Ubah foto profil" className="shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4E8]"><RoleAvatar role={role} initials={initials} size={56} fotoUrl={fotoUrl} /></button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold leading-tight text-[#1F2333]">Arsip Instansi</p>
        <span
          className={`mt-1 inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${style.pill}`}
          suppressHydrationWarning
        >
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
          <span className="truncate">{roleTitle}</span>
        </span>
      </div>
    </div>
  )
}

const AppUserContext = createContext<AppUser>({
  name: 'Pengguna',
  role: 'staff',
  roleTitle: roleTitles.staff,
})

/** Data pengguna yang sedang login, tersedia untuk semua halaman di dalam AppLayout. */
export function useAppUser() {
  return useContext(AppUserContext)
}

function getInitials(name: string) {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')
}

export function AppLayout({ children, currentRole: initialRole }: AppLayoutProps) {
  const pathname = usePathname()
  const router = useRouter()
  const [supabase] = useState(() => createClient())

  const [profileRole, setProfileRole] = useState<UserRole>('staff')
  const [fotoUrl, setFotoUrl] = useState<string | null>(null)
  const [fotoOpen, setFotoOpen] = useState(false)
  // Peran dari server (profiles) selalu menang. Prop/cache hanya dipakai sampai terverifikasi.
  const [roleVerified, setRoleVerified] = useState(false)
  const currentRole: UserRole = roleVerified ? profileRole : initialRole || profileRole
  const [userName, setUserName] = useState<string>('Memuat...')
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [openMenus, setOpenMenus] = useState<Record<string, boolean>>({
    'Katalog Dokumen': true,
    Peminjam: true,
  })
  const toggleMenu = (label: string) =>
    setOpenMenus((prev) => ({ ...prev, [label]: !prev[label] }))
  const [isCollapsed, setIsCollapsed] = useState(false)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)

  // Otomatis tutup menu mobile saat rute berpindah
  useEffect(() => {
    setIsMobileMenuOpen(false)
  }, [pathname])

  // Baca cache dari localStorage setelah mount di client agar tidak menyebabkan hydration mismatch SSR
  useEffect(() => {
    const savedRole = localStorage.getItem('archiva_user_role') as UserRole | null
    if (savedRole) setProfileRole(savedRole)
    const savedName = localStorage.getItem('archiva_user_name')
    if (savedName) setUserName(savedName)
    const savedAvatar = localStorage.getItem('archiva_user_avatar')
    if (savedAvatar) setFotoUrl(savedAvatar)
  }, [])

  useEffect(() => {
    async function loadUser() {
      try {
        const { data: { user } } = await supabase.auth.getUser()
        if (user) {
          const { data: profile } = await supabase
            .from('profiles')
            .select('nama_lengkap, role')
            .eq('id', user.id)
            .single()

          if (profile) {
            const role = (profile.role as UserRole) || 'staff'
            const name = profile.nama_lengkap || user.email?.split('@')[0] || 'Pengguna'
            setProfileRole(role)
            setRoleVerified(true)
            setUserName(name)
            // Query terpisah: kegagalan kolom foto tidak boleh memengaruhi pembacaan role.
            supabase.from('profiles').select('avatar_url').eq('id', user.id).single()
              .then(({ data, error }) => {
                if (error) return
                const url = data?.avatar_url || null
                setFotoUrl(url)
                if (typeof window !== 'undefined') {
                  if (url) localStorage.setItem('archiva_user_avatar', url)
                  else localStorage.removeItem('archiva_user_avatar')
                }
              }, () => {})
            if (typeof window !== 'undefined') {
              localStorage.setItem('archiva_user_role', role)
              localStorage.setItem('archiva_user_name', name)
            }
          } else {
            const name = user.email?.split('@')[0] || 'Pengguna'
            setProfileRole('staff')
            setRoleVerified(true)
            setUserName(name)
            if (typeof window !== 'undefined') {
              localStorage.setItem('archiva_user_name', name)
            }
          }
        } else {
          setUserName('Staff')
          setRoleVerified(true)
        }
      } catch (err) {
        console.error('Error fetching user profile:', err)
        setRoleVerified(true)
      }
    }

    loadUser()
  }, [initialRole, supabase])

  const handleLogout = async () => {
    if (isLoggingOut) return
    setIsLoggingOut(true)
    try {
      await supabase.auth.signOut()
    } catch (err) {
      console.error('Logout error:', err)
    } finally {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('archiva_user_role')
        localStorage.removeItem('archiva_user_name')
        localStorage.removeItem('archiva_user_avatar')
      }
      window.location.href = '/login'
    }
  }

  const superadminNavItems: NavItem[] = [
    {
      label: 'Dashboard',
      href: '/dashboard',
      icon: LayoutDashboard,
      roles: ['superadmin'],
    },
    {
      label: 'Daftar Dokumen',
      href: '/dokumen',
      icon: FolderArchive,
      roles: ['superadmin'],
    },
    {
      label: 'Laporan Rekapitulasi',
      href: '/laporan',
      icon: FileSpreadsheet,
      roles: ['superadmin'],
    },
    {
      label: 'Kelola Pengguna',
      href: '/pengaturan/pengguna',
      icon: UserRound,
      roles: ['superadmin'],
    },
    {
      label: 'Master Data',
      href: '/master-data',
      icon: Building2,
      roles: ['superadmin'],
    },
    {
      label: 'Log Aktivitas',
      href: '/riwayat',
      icon: History,
      roles: ['superadmin'],
    },
    {
      label: 'Pengaturan Sistem',
      href: '/pengaturan/sistem',
      icon: Settings,
      roles: ['superadmin'],
    },
  ]

  const normalNavItems: NavItem[] = [
    {
      label: 'Dashboard',
      href: '/dashboard',
      icon: LayoutDashboard,
      roles: ['pic_aktif', 'atasan_aktif', 'pic_inaktif', 'atasan_inaktif', 'staff'],
    },
    {
      label: 'Katalog Dokumen',
      icon: FolderArchive,
      roles: ['pic_aktif', 'atasan_aktif', 'pic_inaktif', 'atasan_inaktif'],
      children: [
        { label: 'Daftar Dokumen', href: '/dokumen', roles: ['pic_aktif', 'atasan_aktif', 'pic_inaktif', 'atasan_inaktif'] },
        { label: 'Transfer Dokumen', href: '/transfer-dokumen', roles: ['pic_aktif', 'atasan_aktif'] },
        { label: 'Terima Dokumen', href: '/verifikasi-transfer', roles: ['pic_inaktif', 'atasan_inaktif'] },
        { label: 'Persetujuan Entri', href: '/persetujuan', roles: ['atasan_aktif'] },
        { label: 'Penyimpanan Dokumen', href: '/serah-terima', roles: ['pic_aktif', 'pic_inaktif'] },
      ],
    },
    {
      label: 'Peminjaman Arsip',
      href: '/peminjaman',
      icon: BookOpenCheck,
      roles: ['pic_inaktif', 'atasan_inaktif', 'atasan_aktif'],
    },
    {
      label: 'Peminjam',
      icon: BookOpenCheck,
      roles: ['pic_aktif'],
      children: [
        { label: 'Daftar Peminjaman Arsip', href: '/peminjaman', roles: ['pic_aktif'] },
        { label: 'Request Peminjaman Arsip', href: '/peminjaman/request', roles: ['pic_aktif'] },
      ],
    },
    {
      label: 'Peminjaman Dokumen',
      href: '/peminjaman-saya',
      icon: Clock,
      roles: ['staff'],
    },
    {
      label: 'Laporan Rekapitulasi',
      href: '/laporan',
      icon: FileSpreadsheet,
      roles: ['pic_aktif', 'atasan_aktif', 'pic_inaktif', 'atasan_inaktif'],
    },
    {
      label: 'Log Riwayat',
      href: '/riwayat',
      icon: History,
      roles: ['pic_aktif', 'atasan_aktif', 'pic_inaktif', 'atasan_inaktif'],
    },
    {
      label: 'Master Lokasi & Box',
      href: '/master-data',
      icon: Building2,
      roles: ['pic_aktif', 'atasan_aktif', 'pic_inaktif', 'atasan_inaktif'],
    },
  ]

  const accessibleNavs = currentRole === 'superadmin'
    ? superadminNavItems
    : normalNavItems
        .map((item) => {
          if (item.children) {
            const filteredChildren = item.children.filter((child) => child.roles.includes(currentRole))
            if (filteredChildren.length === 0) return null
            return { ...item, children: filteredChildren }
          }
          return item.roles.includes(currentRole) ? item : null
        })
        .filter(Boolean) as NavItem[]

  const roleTitle = roleTitles[currentRole] || currentRole

  // Penjaga halaman: peran yang tidak berhak dialihkan ke /dashboard setelah peran terverifikasi.
  const diizinkan = bolehAksesRute(pathname, currentRole)
  useEffect(() => {
    if (roleVerified && !diizinkan) router.replace('/dashboard')
  }, [roleVerified, diizinkan, router])

  const navLinkClass = (active: boolean) =>
    `${isCollapsed ? 'sidebar-nav-item-collapsed md:justify-center md:px-0' : 'sidebar-nav-item'} flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
      active
        ? 'bg-[#3BA4E8] text-white shadow-sm shadow-[#3BA4E8]/30'
        : 'text-[#4B5163] hover:bg-[#EEF7FD] hover:text-[#1F2333]'
    }`

  const [isEmbed, setIsEmbed] = useState(false)

  useEffect(() => {
    setIsEmbed(new URLSearchParams(window.location.search).get('embed') === '1')
  }, [])

  if (isEmbed) {
    return (
      <AppUserContext.Provider value={{ name: userName, role: currentRole, roleTitle }}>
        <div className="min-h-dvh bg-[#F7F8FC] text-[#1F2333] p-4 sm:p-6">
          {diizinkan ? (
            children
          ) : (
            <p className="py-24 text-center text-sm text-[#6B7185]">
              {roleVerified ? 'Anda tidak memiliki akses ke halaman ini.' : 'Memeriksa hak akses...'}
            </p>
          )}
        </div>
      </AppUserContext.Provider>
    )
  }

  return (
    <AppUserContext.Provider value={{ name: userName, role: currentRole, roleTitle }}>
      <div className="min-h-dvh flex flex-col lg:flex-row bg-[#F7F8FC] text-[#1F2333]">
        {/* ================= DRAWER MOBILE ================= */}
        {isMobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex animate-in fade-in duration-200">
            <div
              className="fixed inset-0 bg-black/40 backdrop-blur-xs"
              onClick={() => setIsMobileMenuOpen(false)}
            />
            <div className="relative w-80 max-w-[88vw] bg-white h-dvh [&_.sidebar-nav-item]:min-h-11 flex flex-col z-10 shadow-2xl">
              <div className="h-16 px-5 flex items-center justify-between border-b border-[#ECEEF5]">
                <Image
                  src="/pic/Logo-gabungan-gelap.png"
                  alt="Archiva"
                  width={838}
                  height={132}
                  priority
                  className="h-6 w-auto object-contain"
                />
                <button
                  type="button"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="p-2.5 rounded-lg border border-[#E3E6F0] text-[#6B7185] hover:text-[#1F2333] hover:bg-[#EEF7FD]"
                  title="Tutup menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="px-4 pt-4 pb-3">
                <RoleCard fotoUrl={fotoUrl} initials={getInitials(userName)} onEditFoto={() => setFotoOpen(true)} role={currentRole} roleTitle={roleTitle} />
              </div>

              <nav className="px-3 pb-4 space-y-1 min-h-0 flex-1 overflow-y-auto overscroll-contain overflow-x-hidden">
                {accessibleNavs.map((item) => {
                  const Icon = item.icon
                  if (item.children) {
                    const isChildActive = item.children.some((child) => pathname === child.href)
                    return (
                      <div key={item.label} className="space-y-1">
                        <button
                          type="button"
                          onClick={() => toggleMenu(item.label)}
                          className={`sidebar-nav-item w-full flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium cursor-pointer ${
                            isChildActive
                              ? 'text-[#1E86C8] bg-[#EAF5FD]'
                              : 'text-[#4B5163] hover:bg-[#EEF7FD] hover:text-[#1F2333]'
                          }`}
                        >
                          <span className="flex items-center gap-3">
                            <Icon className="sidebar-nav-icon w-[18px] h-[18px] shrink-0" />
                            <span>{item.label}</span>
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 transition-transform duration-200 ${openMenus[item.label] ? 'rotate-180' : ''}`}
                          />
                        </button>
                        {openMenus[item.label] && (
                          <div className="ml-[22px] pl-4 border-l border-[#E3E6F0] space-y-0.5 py-1">
                            {item.children.map((subItem) => {
                              const isSubActive = pathname === subItem.href
                              return (
                                <Link
                                  key={subItem.href}
                                  href={subItem.href}
                                  onClick={() => setIsMobileMenuOpen(false)}
                                  className={`sidebar-nav-item flex items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium ${
                                    isSubActive
                                      ? 'bg-[#3BA4E8] text-white'
                                      : 'text-[#6B7185] hover:text-[#1F2333] hover:bg-[#EEF7FD]'
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                      isSubActive ? 'bg-white' : 'bg-[#C3C8D8]'
                                    }`}
                                  />
                                  <span>{subItem.label}</span>
                                </Link>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )
                  }
                  const isActive = pathname === item.href
                  return (
                    <Link
                      key={item.href}
                      href={item.href!}
                      onClick={() => setIsMobileMenuOpen(false)}
                      className={`sidebar-nav-item flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                        isActive
                          ? 'bg-[#3BA4E8] text-white shadow-sm shadow-[#3BA4E8]/30'
                          : 'text-[#4B5163] hover:bg-[#EEF7FD] hover:text-[#1F2333]'
                      }`}
                    >
                      <Icon className="sidebar-nav-icon w-[18px] h-[18px] shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  )
                })}
              </nav>

              <div className="px-3 py-4 border-t border-[#ECEEF5] space-y-1 overflow-x-hidden">
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={isLoggingOut}
                  className="sidebar-nav-item w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-[#4B5163] hover:bg-[#EEF7FD] hover:text-[#1F2333] disabled:opacity-50 cursor-pointer"
                >
                  <LogOut className="sidebar-nav-icon w-[18px] h-[18px] shrink-0" />
                  <span>{isLoggingOut ? 'Mengakhiri Sesi...' : 'Keluar'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ================= SIDEBAR DESKTOP ================= */}
        <aside
          className={`hidden lg:flex lg:flex-col ${isCollapsed ? 'md:w-20' : 'md:w-64'} bg-white shrink-0 border-r border-[#ECEEF5] md:sticky md:top-0 md:h-dvh transition-[width] duration-200`}
        >
          {/* Brand */}
          <div className="h-16 px-5 flex items-center justify-between border-b border-[#ECEEF5]">
            {!isCollapsed && (
              <Image
                src="/pic/Logo-gabungan-gelap.png"
                alt="Archiva"
                width={838}
                height={132}
                priority
                className="h-6 w-auto object-contain"
              />
            )}
            <button
              type="button"
              onClick={() => setIsCollapsed((v) => !v)}
              className="hidden md:inline-flex p-1.5 rounded-md border border-[#E3E6F0] text-[#6B7185] hover:text-[#1F2333] hover:bg-[#EEF7FD] transition-colors mx-auto md:mx-0"
              title={isCollapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
            >
              {isCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
          </div>

          {/* Workspace / Peran aktif */}
          {isCollapsed ? (
            <RoleCard fotoUrl={fotoUrl} initials={getInitials(userName)} onEditFoto={() => setFotoOpen(true)} role={currentRole} roleTitle={roleTitle} compact />
          ) : (
            <div className="px-4 pt-4 pb-3">
              <RoleCard fotoUrl={fotoUrl} initials={getInitials(userName)} onEditFoto={() => setFotoOpen(true)} role={currentRole} roleTitle={roleTitle} />
            </div>
          )}

          {/* Navigasi utama */}
          <nav className={`px-3 pb-4 space-y-1 flex-1 overflow-y-auto overflow-x-hidden ${isCollapsed ? 'pt-4' : ''}`}>
            {accessibleNavs.map((item) => {
              const Icon = item.icon

              if (item.children) {
                const isChildActive = item.children.some((child) => pathname === child.href)
                return (
                  <div key={item.label} className="space-y-1">
                    <button
                      type="button"
                      onClick={() => toggleMenu(item.label)}
                      title={item.label}
                      className={`${isCollapsed ? 'sidebar-nav-item-collapsed md:justify-center md:px-0' : 'sidebar-nav-item'} w-full flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium cursor-pointer ${
                        isChildActive
                          ? 'text-[#1E86C8] bg-[#EAF5FD]'
                          : 'text-[#4B5163] hover:bg-[#EEF7FD] hover:text-[#1F2333]'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="sidebar-nav-icon w-[18px] h-[18px] shrink-0" />
                        {!isCollapsed && <span>{item.label}</span>}
                      </span>
                      {!isCollapsed && (
                        <ChevronDown
                          className={`w-4 h-4 transition-transform duration-200 ${openMenus[item.label] ? 'rotate-180' : ''}`}
                        />
                      )}
                    </button>
                    {openMenus[item.label] && !isCollapsed && (
                      <div className="ml-[22px] pl-4 border-l border-[#E3E6F0] space-y-0.5 py-1">
                        {item.children.map((subItem) => {
                          const isSubActive = pathname === subItem.href
                          return (
                            <Link
                              key={subItem.href}
                              href={subItem.href}
                              className={`sidebar-nav-item flex items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2 text-[13px] font-medium ${
                                isSubActive
                                  ? 'bg-[#3BA4E8] text-white'
                                  : 'text-[#6B7185] hover:text-[#1F2333] hover:bg-[#EEF7FD]'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                  isSubActive ? 'bg-white' : 'bg-[#C3C8D8]'
                                }`}
                              />
                              <span>{subItem.label}</span>
                            </Link>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              }

              const isActive = pathname === item.href
              return (
                <Link key={item.href} href={item.href!} title={item.label} className={navLinkClass(isActive)}>
                  <Icon className="sidebar-nav-icon w-[18px] h-[18px] shrink-0" />
                  {!isCollapsed && <span>{item.label}</span>}
                </Link>
              )
            })}
          </nav>

          {/* Bagian bawah sidebar */}
          <div className="px-3 py-4 border-t border-[#ECEEF5] space-y-1 overflow-x-hidden">
            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              title="Keluar"
              className={`w-full ${navLinkClass(false)} disabled:opacity-50 cursor-pointer`}
            >
              <LogOut className="sidebar-nav-icon w-[18px] h-[18px] shrink-0" />
              {!isCollapsed && <span>{isLoggingOut ? 'Mengakhiri Sesi...' : 'Keluar'}</span>}
            </button>
          </div>
        </aside>

        {/* ================= KONTEN ================= */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Topbar */}
          <header className="h-16 bg-white border-b border-[#ECEEF5] px-4 sm:px-8 flex items-center justify-between gap-3 sticky top-0 z-40">
            {/* Pencarian hanya ada di halaman Daftar Dokumen (Blueprint 3.7), bukan di bar atas */}
            <div className="flex items-center gap-2.5 min-w-0 lg:hidden">
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(true)}
                className="p-3 -ml-3 rounded-lg text-[#4B5163] hover:text-[#1F2333] hover:bg-[#EEF7FD]"
                title="Buka menu navigasi"
              >
                <Menu className="w-5 h-5" />
              </button>
              <Image
                src="/pic/Logo-gabungan-gelap.png"
                alt="Archiva"
                width={838}
                height={132}
                className="h-5 w-auto object-contain"
              />
            </div>
            <div className="hidden lg:block" />

            <div className="flex items-center gap-2 sm:gap-4 shrink-0">
              <NotificationBell supabase={supabase} />
              <span className="hidden sm:block w-px h-7 bg-[#E3E6F0]" />
              <div className="flex items-center gap-3">
                <button type="button" onClick={() => setFotoOpen(true)} title="Ubah foto profil" className="max-lg:p-1 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4E8]"><RoleAvatar role={currentRole} initials={getInitials(userName)} size={36} fotoUrl={fotoUrl} /></button>
                <div className="hidden sm:block leading-tight" suppressHydrationWarning>
                  <p className="text-sm font-semibold text-[#1F2333] max-w-[200px] truncate" suppressHydrationWarning>{userName}</p>
                  <p className="text-xs text-[#8A90A2]" suppressHydrationWarning>{roleTitle}</p>
                </div>
              </div>
            </div>
          </header>

          <main className="p-3 sm:p-5 lg:p-8 flex-1 overflow-x-clip">
          {diizinkan ? (
            children
          ) : (
            <p className="py-24 text-center text-sm text-[#6B7185]">
              {roleVerified ? 'Anda tidak memiliki akses ke halaman ini. Mengalihkan ke Dashboard...' : 'Memeriksa hak akses...'}
            </p>
          )}
        </main>
        </div>
      </div>
      {fotoOpen && (
        <FotoProfilDialog
          role={currentRole}
          initials={getInitials(userName)}
          userName={userName}
          fotoUrl={fotoUrl}
          onClose={() => setFotoOpen(false)}
          onChanged={(url) => {
            setFotoUrl(url)
            if (typeof window !== 'undefined') {
              if (url) localStorage.setItem('archiva_user_avatar', url)
              else localStorage.removeItem('archiva_user_avatar')
            }
          }}
        />
      )}
    </AppUserContext.Provider>
  )
}
