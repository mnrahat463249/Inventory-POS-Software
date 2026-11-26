import { Link, useLocation } from 'react-router-dom'
import { X } from 'lucide-react'
import { BrandLogo } from '@/components/common/BrandLogo'
import { ElasticScrollContainer } from '@/components/common/ElasticScrollContainer'
import { SIDEBAR_GROUPS, SIDEBAR_NAV_ITEMS } from '@/components/layout/navigation'
import { useActiveStaff, useNotifications } from '@/hooks/useData'
import { cn } from '@/utils/cn'

export function PosNavDrawer({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const location = useLocation()
  const { activeStaff } = useActiveStaff()
  const notifications = useNotifications()
  const unreadCount = notifications.filter((n) => !n.read).length

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="fixed inset-0 bg-[#0F172A]/35" onClick={onClose} />
      <aside className="relative z-10 w-64 max-w-[84vw] h-full bg-white border-r border-[#E5EAF0] flex flex-col shadow-xl">
        <div className="h-[56px] px-4 border-b border-[#E5EAF0] flex items-center justify-between shrink-0">
          <BrandLogo size="sm" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="p-1 rounded text-[#7B8494] hover:bg-[#F1F5F9] hover:text-[#202B3C] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <ElasticScrollContainer as="nav" className="flex-1 p-2.5" contentClassName="space-y-3">
          {SIDEBAR_GROUPS.map((group) => {
            const items = SIDEBAR_NAV_ITEMS.filter((i) => i.group === group)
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
                        onClick={onClose}
                        className={cn(
                          'flex items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs font-medium transition-colors',
                          active
                            ? 'bg-[#328CC6] text-white shadow-xs'
                            : 'text-[#202B3C] hover:bg-[#F1F5F9]'
                        )}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.showUnreadBadge && unreadCount > 0 && (
                          <span
                            className={cn(
                              'rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none',
                              active ? 'bg-white/20 text-white' : 'bg-[#D94B4B] text-white'
                            )}
                          >
                            {unreadCount}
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

        <div className="border-t border-[#E5EAF0] p-3 bg-[#F8FAFC] shrink-0">
          <div className="text-xs font-semibold text-[#202B3C] truncate">
            {activeStaff?.name || 'Dr. Mahmudul Hasan'}
          </div>
          <div className="text-[11px] text-[#7B8494]">
            {activeStaff?.role || 'Super Admin'} • BDT (৳)
          </div>
        </div>
      </aside>
    </div>
  )
}
