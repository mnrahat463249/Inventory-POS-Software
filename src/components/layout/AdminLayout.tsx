import { useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Bell,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ShoppingCart,
  X,
} from 'lucide-react'
import { BrandLogo } from '@/components/common/BrandLogo'
import { ElasticScrollContainer } from '@/components/common/ElasticScrollContainer'
import { Button } from '@/components/common/ui'
import { SIDEBAR_GROUPS, SIDEBAR_NAV_ITEMS } from '@/components/layout/navigation'
import { useActiveStaff, useNotifications, useSettings } from '@/hooks/useData'
import { useAuthStore } from '@/store/useAuthStore'
import { useSidebarStore } from '@/store/useSidebarStore'
import { cn } from '@/utils/cn'

export function AdminLayout() {
  const location = useLocation()
  const navigate = useNavigate()
  const { activeStaff, hasPermission } = useActiveStaff()
  const settings = useSettings()
  const notifications = useNotifications()
  const { collapsed, toggleCollapsed } = useSidebarStore()
  const lockSession = useAuthStore((s) => s.lock)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  const unread = notifications.filter((n) => !n.read).length
  const isPosRoute = location.pathname === '/pos'
  const storeName = settings?.store.storeName || 'Pharmacy POS'
  const visibleNavItems = SIDEBAR_NAV_ITEMS.filter(
    (item) => !item.requiredPermission || hasPermission(item.requiredPermission)
  )

  return (
    <div className="h-[100dvh] w-full max-w-full overflow-hidden flex bg-[#F8FAFC] text-[#202B3C]">
      {/* Persistent Desktop Collapsible Left Sidebar — Never Unmounts Between Routes */}
      <aside
        aria-label="Primary Navigation"
        className={cn(
          'hidden md:flex shrink-0 h-full bg-white border-r border-[#E5EAF0] flex-col transition-[width] duration-200 ease-out',
          collapsed ? 'w-[66px]' : 'w-60'
        )}
      >
        <div
          className={cn(
            'h-[56px] border-b border-[#E5EAF0] flex items-center shrink-0',
            collapsed ? 'justify-center px-2' : 'justify-between px-3.5'
          )}
        >
          <Link to="/pos" title="Open POS Terminal">
            <BrandLogo size={collapsed ? 'sm' : 'md'} showName={!collapsed} />
          </Link>
        </div>

        <ElasticScrollContainer
          as="nav"
          className={cn('flex-1 min-h-0', collapsed ? 'px-2 py-2.5' : 'p-2.5')}
          contentClassName={collapsed ? 'space-y-1' : 'space-y-3'}
        >
          {SIDEBAR_GROUPS.map((group) => {
            const items = visibleNavItems.filter((i) => i.group === group)
            if (!items.length) return null
            return (
              <div key={group}>
                {!collapsed && (
                  <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#94A3B8]">
                    {group}
                  </div>
                )}
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon
                    const active = location.pathname === item.to
                    return (
                      <Link
                        key={item.to}
                        to={item.to}
                        title={collapsed ? item.label : undefined}
                        aria-label={item.label}
                        className={cn(
                          'relative group flex items-center rounded-md text-xs font-medium transition-colors',
                          collapsed
                            ? 'justify-center h-9 w-full px-0'
                            : 'justify-between gap-2 px-2.5 py-2',
                          active
                            ? 'bg-[#328CC6] text-white shadow-xs'
                            : 'text-[#202B3C] hover:bg-[#F1F5F9]'
                        )}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon className="h-4 w-4 shrink-0" />
                          {!collapsed && <span className="truncate">{item.label}</span>}
                        </span>

                        {item.showUnreadBadge && unread > 0 && (
                          <span
                            className={cn(
                              'rounded-full text-[9.5px] font-bold leading-none',
                              collapsed
                                ? 'absolute top-1 right-1 h-4 min-w-4 px-1 flex items-center justify-center bg-[#D94B4B] text-white'
                                : active
                                  ? 'bg-white/20 text-white px-1.5 py-0.5'
                                  : 'bg-[#D94B4B] text-white px-1.5 py-0.5'
                            )}
                          >
                            {unread}
                          </span>
                        )}
                      </Link>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </ElasticScrollContainer>

        <div className="border-t border-[#E5EAF0] p-2.5 bg-[#F8FAFC] shrink-0">
          {collapsed ? (
            <button
              type="button"
              onClick={lockSession}
              title="Lock / Sign Out"
              aria-label="Lock / Sign Out"
              className="w-full h-8 rounded-md border border-[#E5EAF0] bg-white hover:bg-[#FEF2F2] hover:text-[#D94B4B] hover:border-[#F3C6C6] text-[#5A6577] flex items-center justify-center cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          ) : (
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#202B3C] truncate">
                  {activeStaff?.name || 'Administrator'}
                </div>
                <div className="text-[11px] text-[#7B8494] truncate">
                  {activeStaff?.role || 'Admin'} • BDT (৳)
                </div>
              </div>
              <button
                type="button"
                onClick={lockSession}
                title="Lock / Sign Out"
                aria-label="Lock / Sign Out"
                className="h-7 w-7 shrink-0 rounded-md border border-[#E5EAF0] bg-white hover:bg-[#FEF2F2] hover:text-[#D94B4B] hover:border-[#F3C6C6] text-[#5A6577] flex items-center justify-center cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-[#0F172A]/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[84vw] h-full bg-white border-r border-[#E5EAF0] flex flex-col shadow-xl">
            <div className="h-[56px] px-4 border-b border-[#E5EAF0] flex items-center justify-between shrink-0">
              <BrandLogo size="sm" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close mobile menu"
                className="p-1 text-[#7B8494] hover:text-[#202B3C]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ElasticScrollContainer as="nav" className="flex-1 min-h-0 p-2.5" contentClassName="space-y-3">
              {SIDEBAR_GROUPS.map((group) => {
                const items = visibleNavItems.filter((i) => i.group === group)
                if (!items.length) return null
                return (
                  <div key={group}>
                    <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#94A3B8]">
                      {group}
                    </div>
                    <div className="space-y-0.5">
                      {items.map((item) => {
                        const Icon = item.icon
                        const active = location.pathname === item.to
                        return (
                          <Link
                            key={item.to}
                            to={item.to}
                            onClick={() => setMobileMenuOpen(false)}
                            className={cn(
                              'flex items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs font-medium',
                              active ? 'bg-[#328CC6] text-white' : 'text-[#202B3C] hover:bg-[#F1F5F9]'
                            )}
                          >
                            <span className="flex items-center gap-2.5">
                              <Icon className="h-4 w-4 shrink-0" />
                              <span>{item.label}</span>
                            </span>
                            {item.showUnreadBadge && unread > 0 && (
                              <span className="rounded-full bg-[#D94B4B] px-1.5 py-0.5 text-[10px] font-bold text-white">
                                {unread}
                              </span>
                            )}
                          </Link>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </ElasticScrollContainer>
          </aside>
        </div>
      )}

      {/* Persistent Main Shell Column — Full Remaining Viewport Width */}
      <div className="flex-1 min-w-0 w-full h-full flex flex-col overflow-hidden">
        {/* Persistent Shared Top Header — Fixed 56px Height Across ALL Routes (Including POS) */}
        <header className="h-[56px] shrink-0 w-full bg-white border-b border-[#E5EAF0] px-3 lg:px-4 flex items-center gap-2 lg:gap-3">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open menu"
            className="md:hidden h-8 w-8 rounded border border-[#E5EAF0] flex items-center justify-center text-[#202B3C] shrink-0 cursor-pointer"
          >
            <Menu className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={toggleCollapsed}
            title={collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            aria-label={collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            className="hidden md:flex h-8 w-8 rounded border border-[#E5EAF0] bg-white hover:bg-[#F8FAFC] items-center justify-center text-[#5A6577] cursor-pointer shrink-0"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>

          {/* Portal Slot for POS Header Search & Quick Tools */}
          <div
            id="pos-header-slot"
            className={cn('flex-1 min-w-0 flex items-center gap-2', !isPosRoute && 'hidden')}
          />

          {/* Standard Admin Header Content (Hidden cleanly when on /pos without unmounting shell) */}
          {!isPosRoute && (
            <>
              <div className="flex-1 min-w-0 text-xs text-[#7B8494] truncate">
                <span className="font-semibold text-[#202B3C]">{storeName}</span>
                <span className="hidden sm:inline"> • Pharmacy POS &amp; Inventory (BDT ৳)</span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => navigate('/notifications')}
                  className="relative h-8 w-8 rounded-md border border-[#E5EAF0] bg-white hover:bg-[#F8FAFC] flex items-center justify-center text-[#202B3C] cursor-pointer"
                  title="Open Notification Center"
                  aria-label="Open Notification Center"
                >
                  <Bell className="h-4 w-4" />
                  {unread > 0 && (
                    <span className="absolute -top-1 -right-1 rounded-full bg-[#D94B4B] px-1.5 py-0.2 text-[9px] font-bold text-white">
                      {unread}
                    </span>
                  )}
                </button>
                {hasPermission('pos.access') && (
                  <Button size="sm" onClick={() => navigate('/pos')}>
                    <ShoppingCart className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Open POS Terminal</span>
                    <span className="sm:hidden">POS</span>
                  </Button>
                )}
                <button
                  type="button"
                  onClick={lockSession}
                  className="h-8 w-8 rounded-md border border-[#E5EAF0] bg-white hover:bg-[#FEF2F2] hover:text-[#D94B4B] hover:border-[#F3C6C6] flex items-center justify-center text-[#5A6577] cursor-pointer"
                  title="Lock / Sign Out"
                  aria-label="Lock / Sign Out"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </>
          )}
        </header>

        {/* Main Content Slot — Only Inner Route Content Swaps, Shell Never Jumps */}
        {isPosRoute ? (
          <div className="flex-1 min-h-0 min-w-0 w-full overflow-hidden flex route-content-fade">
            <Outlet />
          </div>
        ) : (
          <ElasticScrollContainer as="main" className="flex-1 min-h-0 min-w-0 w-full p-4 lg:p-5">
            <div className="w-full route-content-fade">
              <Outlet />
            </div>
          </ElasticScrollContainer>
        )}
      </div>
    </div>
  )
}
