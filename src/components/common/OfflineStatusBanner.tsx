import { useEffect, useState } from 'react'
import { CheckCircle2, RefreshCw, WifiOff, X } from 'lucide-react'
import {
  applyOfflineUpdate,
  dismissOfflineReadyNotice,
  dismissUpdatePrompt,
  getOfflineStatus,
  subscribeOfflineStatus,
  type OfflineStatusState,
} from '@/utils/offlineRegister'

export function OfflineStatusBanner() {
  const [status, setStatus] = useState<OfflineStatusState>(() => getOfflineStatus())
  const [updating, setUpdating] = useState(false)

  useEffect(() => subscribeOfflineStatus(setStatus), [])

  useEffect(() => {
    if (!status.offlineReady) return
    const timer = window.setTimeout(() => {
      dismissOfflineReadyNotice()
    }, 5000)
    return () => window.clearTimeout(timer)
  }, [status.offlineReady])

  const handleApplyUpdate = async () => {
    setUpdating(true)
    try {
      await applyOfflineUpdate()
    } catch {
      setUpdating(false)
    }
  }

  if (status.isOnline && !status.needRefresh && !status.offlineReady) {
    return null
  }

  return (
    <div
      className="pointer-events-none fixed top-[60px] left-1/2 -translate-x-1/2 z-50 flex w-[calc(100vw-1.5rem)] max-w-md flex-col items-center gap-2 md:top-auto md:bottom-3 md:left-60 md:w-auto md:translate-x-0 md:items-start print:hidden"
      role="status"
      aria-live="polite"
    >
      {!status.isOnline && (
        <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#F5D6A7] bg-[#FFFBEB] px-3 py-1.5 text-xs font-medium text-[#92400E] shadow-md">
          <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
          <span>Offline Mode — Local POS &amp; IndexedDB active</span>
        </div>
      )}

      {status.needRefresh && (
        <div className="pointer-events-auto flex items-center gap-2.5 rounded-lg border border-[#BFDBFE] bg-white px-3.5 py-2 text-xs text-[#202B3C] shadow-lg">
          <RefreshCw className="h-4 w-4 shrink-0 text-[#328CC6]" />
          <div>
            <div className="font-semibold">App update ready</div>
            <div className="text-[11px] text-[#7B8494]">
              Finish any active checkout before reloading.
            </div>
          </div>
          <button
            type="button"
            onClick={handleApplyUpdate}
            disabled={updating}
            className="rounded bg-[#328CC6] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#2776A8] disabled:opacity-60"
          >
            {updating ? 'Updating...' : 'Reload'}
          </button>
          <button
            type="button"
            onClick={dismissUpdatePrompt}
            aria-label="Dismiss update notification"
            className="rounded p-1 text-[#7B8494] hover:bg-[#F1F5F9] hover:text-[#202B3C]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {status.offlineReady && status.isOnline && !status.needRefresh && (
        <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-1.5 text-xs font-medium text-[#166534] shadow-md">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#299D50]" />
          <span>Offline cache ready</span>
          <button
            type="button"
            onClick={dismissOfflineReadyNotice}
            aria-label="Dismiss offline ready notice"
            className="rounded p-0.5 text-[#166534]/70 hover:text-[#166534]"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
    </div>
  )
}
