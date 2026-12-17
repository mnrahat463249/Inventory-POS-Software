import { useEffect, useState } from 'react'
import { Toaster } from 'sonner'
import { AppRouter } from '@/routes/AppRouter'
import { OfflineStatusBanner } from '@/components/common/OfflineStatusBanner'
import { seedDatabaseIfEmpty } from '@/database/seed'

export default function App() {
  const [ready, setReady] = useState(false)
  const [initError, setInitError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    seedDatabaseIfEmpty()
      .then(() => {
        if (active) setReady(true)
      })
      .catch((err) => {
        console.error('Database init failed:', err)
        if (active) {
          setInitError(err instanceof Error ? err.message : 'Failed to initialize local database')
        }
      })
    return () => {
      active = false
    }
  }, [])

  if (initError) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-[#F8FAFC] p-6">
        <div className="max-w-md rounded-lg border border-[#F3C6C6] bg-white p-6 text-center shadow-sm">
          <h1 className="text-base font-bold text-[#D94B4B]">Database Initialization Error</h1>
          <p className="text-xs text-[#7B8494] mt-2">{initError}</p>
        </div>
      </div>
    )
  }

  if (!ready) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-[#F8FAFC] gap-2">
        <div className="h-8 w-8 rounded-full border-2 border-[#328CC6] border-t-transparent animate-spin" />
        <div className="text-xs font-medium text-[#7B8494]">
          Loading Demo Pharmacy Management...
        </div>
      </div>
    )
  }

  return (
    <>
      <AppRouter />
      <OfflineStatusBanner />
      <Toaster position="top-right" richColors closeButton />
    </>
  )
}
