import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  StatCard,
} from '@/components/common/ui'
import { useNotifications } from '@/hooks/useData'
import {
  deleteNotification,
  markAllNotificationsRead,
  refreshSystemNotifications,
  toggleNotificationRead,
} from '@/services/pharmacyService'
import { formatDateTime } from '@/utils/date'
import type { NotificationItem } from '@/types'

export function NotificationsPage() {
  const notifications = useNotifications()
  const navigate = useNavigate()
  const [filter, setFilter] = useState<'all' | 'unread' | 'expiry' | 'stock'>('all')
  const [refreshing, setRefreshing] = useState(false)

  const filtered = useMemo(() => {
    return notifications.filter((n) => {
      if (filter === 'unread') return !n.read
      if (filter === 'expiry') return n.type === 'expired' || n.type === 'expiry_warning'
      if (filter === 'stock') return n.type === 'low_stock' || n.type === 'out_of_stock'
      return true
    })
  }, [notifications, filter])

  const stats = useMemo(() => {
    const unread = notifications.filter((n) => !n.read).length
    const danger = notifications.filter((n) => n.severity === 'danger').length
    const warning = notifications.filter((n) => n.severity === 'warning').length
    return { total: notifications.length, unread, danger, warning }
  }, [notifications])

  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      await refreshSystemNotifications()
      toast.success('Alerts refreshed against live inventory and batches')
    } finally {
      setRefreshing(false)
    }
  }

  const getTargetRoute = (n: NotificationItem) => {
    if (n.type === 'expired' || n.type === 'expiry_warning') return '/inventory/batches'
    if (n.type === 'low_stock' || n.type === 'out_of_stock') return '/inventory'
    return '/dashboard'
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Notification Center"
        subtitle="Monitor real-time low stock, out-of-stock, near-expiry, and expired batch quarantine alerts."
        breadcrumbs={[{ label: 'System' }, { label: 'Notifications' }]}
        actions={
          <>
            <Button variant="secondary" onClick={handleRefresh} disabled={refreshing}>
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Scan Live Alerts
            </Button>
            <Button
              onClick={async () => {
                await markAllNotificationsRead()
                toast.success('All notifications marked as read')
              }}
              disabled={stats.unread === 0}
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark All Read
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Total Alerts" value={stats.total} icon={<Bell className="h-4 w-4" />} />
        <StatCard label="Unread" value={stats.unread} tone="primary" />
        <StatCard label="Critical (Expired / OOS)" value={stats.danger} tone="danger" />
        <StatCard label="Warnings (Low / Soon)" value={stats.warning} tone="warning" />
      </div>

      <div className="flex flex-wrap gap-1.5 border-b border-[#E5EAF0] pb-2">
        {(
          [
            ['all', `All (${notifications.length})`],
            ['unread', `Unread (${stats.unread})`],
            ['expiry', 'Expiry Alerts'],
            ['stock', 'Stock Alerts'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              filter === k
                ? 'bg-[#328CC6] text-white'
                : 'bg-white border border-[#E5EAF0] text-[#202B3C]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<CheckCircle2 className="h-5 w-5 text-[#299D50]" />}
            title="All caught up"
            description="No alerts match the selected filter."
          />
        </Card>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((n) => (
            <Card
              key={n.id}
              className={`p-3.5 flex flex-wrap items-start justify-between gap-3 ${
                !n.read ? 'border-l-4 border-l-[#328CC6]' : 'opacity-85'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <div
                  className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${
                    n.severity === 'danger'
                      ? 'bg-[#FDECEC] text-[#D94B4B]'
                      : 'bg-[#FEF6E7] text-[#E6A23C]'
                  }`}
                >
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-[#202B3C]">{n.title}</span>
                    <Badge variant={n.severity === 'danger' ? 'danger' : 'warning'}>
                      {n.type.replace('_', ' ').toUpperCase()}
                    </Badge>
                    {!n.read && <Badge variant="primary">Unread</Badge>}
                  </div>
                  <p className="text-xs text-[#5A6577] mt-0.5">{n.message}</p>
                  <div className="text-[10px] text-[#94A3B8] mt-1">{formatDateTime(n.createdAt)}</div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => navigate(getTargetRoute(n))}
                >
                  <ExternalLink className="h-3 w-3" />
                  Inspect
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => toggleNotificationRead(n.id, !n.read)}
                >
                  {n.read ? 'Mark Unread' : 'Mark Read'}
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="text-[#D94B4B]"
                  title="Dismiss"
                  onClick={async () => {
                    await deleteNotification(n.id)
                    toast.info('Notification dismissed')
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
