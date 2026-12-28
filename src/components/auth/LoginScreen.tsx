import { useEffect, useState } from 'react'
import { KeyRound, Lock, ShieldCheck, User } from 'lucide-react'
import { toast } from 'sonner'
import { BrandLogo } from '@/components/common/BrandLogo'
import { Button, Card, Input, Label, Select } from '@/components/common/ui'
import { useSettings, useStaff } from '@/hooks/useData'
import { verifyStaffPin } from '@/services/pharmacyService'
import { useAuthStore } from '@/store/useAuthStore'

export function LoginScreen() {
  const staff = useStaff()
  const settings = useSettings()
  const unlock = useAuthStore((s) => s.unlock)

  const activeStaffList = staff.filter((s) => s.status === 'active')
  const [selectedStaffId, setSelectedStaffId] = useState('')
  const [pin, setPin] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!selectedStaffId && activeStaffList.length > 0) {
      const preferred =
        activeStaffList.find((s) => s.id === settings?.user.activeStaffId) || activeStaffList[0]
      setSelectedStaffId(preferred.id)
    }
  }, [activeStaffList, selectedStaffId, settings?.user.activeStaffId])

  const selectedMember = activeStaffList.find((s) => s.id === selectedStaffId)
  const storeName = settings?.store.storeName || 'Pharmacy POS'
  const showDemoHint = !settings?.initializedClean

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!selectedStaffId) {
      setError('Please select a staff account.')
      return
    }
    if (!pin.trim()) {
      setError('Please enter your PIN / passcode.')
      return
    }
    setSubmitting(true)
    try {
      const member = await verifyStaffPin(selectedStaffId, pin)
      unlock(member.id)
      setPin('')
      toast.success(`Signed in as ${member.name} (${member.role})`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-[100dvh] w-full bg-[#F1F5F9] flex items-center justify-center p-4">
      <Card className="w-full max-w-md p-6 sm:p-7 space-y-5 shadow-lg border-[#E2E8F0]">
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="rounded-xl border border-[#E5EAF0] bg-[#F8FAFC] p-3">
            <BrandLogo size="lg" showName={false} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-[#202B3C]">{storeName}</h1>
            <p className="text-xs text-[#7B8494] mt-0.5 flex items-center justify-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-[#328CC6]" />
              Staff Authentication Required
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor="login-staff-select">Staff Account</Label>
            <div className="relative mt-1">
              <Select
                id="login-staff-select"
                name="staffId"
                value={selectedStaffId}
                onChange={(e) => {
                  setSelectedStaffId(e.target.value)
                  setError('')
                }}
              >
                {activeStaffList.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name} — {member.role}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div>
            <Label htmlFor="login-pin-input">PIN / Passcode</Label>
            <div className="relative mt-1">
              <KeyRound className="h-4 w-4 text-[#7B8494] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                id="login-pin-input"
                name="pin"
                type="password"
                autoComplete="current-password"
                autoFocus
                placeholder="Enter staff PIN"
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value)
                  setError('')
                }}
                className="pl-9"
              />
            </div>
            {error && <p className="text-xs text-[#D94B4B] mt-1.5 font-medium">{error}</p>}
          </div>

          <Button type="submit" className="w-full" disabled={submitting || !activeStaffList.length}>
            <ShieldCheck className="h-4 w-4" />
            {submitting
              ? 'Verifying...'
              : `Sign In${selectedMember ? ` as ${selectedMember.role}` : ''}`}
          </Button>
        </form>

        {showDemoHint && activeStaffList.length > 0 && (
          <div className="rounded-lg border border-[#D4E9F7] bg-[#F4FAFE] p-3 text-[11px] text-[#3B556E] space-y-1">
            <div className="font-semibold flex items-center gap-1.5 text-[#202B3C]">
              <User className="h-3.5 w-3.5 text-[#328CC6]" />
              Default Demo PINs (Change in Settings → Security):
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 pt-0.5">
              {activeStaffList.slice(0, 4).map((m) => (
                <div key={m.id} className="truncate">
                  <span className="font-medium">{m.role}:</span>{' '}
                  <code className="font-mono font-bold text-[#202B3C]">{m.pinCode || '1234'}</code>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
