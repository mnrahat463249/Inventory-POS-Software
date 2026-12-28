import { useEffect, useState } from 'react'
import { Clock, KeyRound, Lock, ShieldCheck, User } from 'lucide-react'
import { toast } from 'sonner'
import { BrandLogo } from '@/components/common/BrandLogo'
import { Button, Card, Input, Label, Select } from '@/components/common/ui'
import { useSettings, useStaff } from '@/hooks/useData'
import { verifyStaffPin } from '@/services/pharmacyService'
import { useAuthStore } from '@/store/useAuthStore'
import {
  getRemainingCooldownMs,
  PIN_MAX_ATTEMPTS,
  recordFailedPinAttempt,
  resetPinCooldown,
  type PinCooldownState,
} from '@/utils/authCrypto'

const COOLDOWN_STORAGE_PREFIX = 'pharmacy_pos_pin_cooldown_'

/**
 * Best-effort client-side PIN attempt cooldown persistence.
 * Note: Clearing browser sessionStorage can reset client-side cooldown until Phase 2 backend auth.
 */
function readCooldown(staffId: string): PinCooldownState {
  if (!staffId || typeof sessionStorage === 'undefined') return resetPinCooldown()
  try {
    const raw = sessionStorage.getItem(`${COOLDOWN_STORAGE_PREFIX}${staffId}`)
    if (!raw) return resetPinCooldown()
    const parsed = JSON.parse(raw) as Partial<PinCooldownState>
    return {
      failedAttempts: typeof parsed.failedAttempts === 'number' ? parsed.failedAttempts : 0,
      lockedUntil: typeof parsed.lockedUntil === 'number' ? parsed.lockedUntil : 0,
    }
  } catch {
    return resetPinCooldown()
  }
}

function writeCooldown(staffId: string, state: PinCooldownState): void {
  if (!staffId || typeof sessionStorage === 'undefined') return
  try {
    if (state.failedAttempts === 0 && state.lockedUntil === 0) {
      sessionStorage.removeItem(`${COOLDOWN_STORAGE_PREFIX}${staffId}`)
    } else {
      sessionStorage.setItem(`${COOLDOWN_STORAGE_PREFIX}${staffId}`, JSON.stringify(state))
    }
  } catch {
    // ignore storage errors
  }
}

export function LoginScreen() {
  const staff = useStaff()
  const settings = useSettings()
  const unlock = useAuthStore((s) => s.unlock)

  const activeStaffList = staff.filter((s) => s.status === 'active')
  const [selectedStaffId, setSelectedStaffId] = useState('')
  const [pin, setPin] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [cooldown, setCooldown] = useState<PinCooldownState>(resetPinCooldown())
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    if (!selectedStaffId && activeStaffList.length > 0) {
      const preferred =
        activeStaffList.find((s) => s.id === settings?.user.activeStaffId) || activeStaffList[0]
      setSelectedStaffId(preferred.id)
    }
  }, [activeStaffList, selectedStaffId, settings?.user.activeStaffId])

  useEffect(() => {
    if (selectedStaffId) {
      setCooldown(readCooldown(selectedStaffId))
      setNowMs(Date.now())
    }
  }, [selectedStaffId])

  const remainingMs = getRemainingCooldownMs(cooldown, nowMs)
  const remainingSec = Math.ceil(remainingMs / 1000)

  useEffect(() => {
    if (remainingMs <= 0) return
    const timer = window.setInterval(() => {
      setNowMs(Date.now())
    }, 500)
    return () => window.clearInterval(timer)
  }, [remainingMs])

  const selectedMember = activeStaffList.find((s) => s.id === selectedStaffId)
  const storeName = settings?.store.storeName || 'Pharmacy POS'
  const showDemoHint =
    !settings?.initializedClean &&
    activeStaffList.some((m) => m.email?.endsWith('@demopharmacy.bd'))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!selectedStaffId) {
      setError('Please select a staff account.')
      return
    }
    const currentNow = Date.now()
    const currentCooldown = readCooldown(selectedStaffId)
    const lockRemaining = getRemainingCooldownMs(currentCooldown, currentNow)
    if (lockRemaining > 0) {
      setCooldown(currentCooldown)
      setNowMs(currentNow)
      setError(`Too many failed attempts. Try again in ${Math.ceil(lockRemaining / 1000)}s.`)
      return
    }
    if (!pin.trim()) {
      setError('Please enter your PIN / passcode.')
      return
    }
    setSubmitting(true)
    try {
      const member = await verifyStaffPin(selectedStaffId, pin)
      const cleared = resetPinCooldown()
      writeCooldown(selectedStaffId, cleared)
      setCooldown(cleared)
      unlock(member.id)
      setPin('')
      toast.success(`Signed in as ${member.name} (${member.role})`)
    } catch (err) {
      const failNow = Date.now()
      const nextCooldown = recordFailedPinAttempt(currentCooldown, failNow)
      writeCooldown(selectedStaffId, nextCooldown)
      setCooldown(nextCooldown)
      setNowMs(failNow)

      const nextRem = getRemainingCooldownMs(nextCooldown, failNow)
      if (nextRem > 0) {
        setError(
          `Too many incorrect PIN attempts (${PIN_MAX_ATTEMPTS}/${PIN_MAX_ATTEMPTS}). Please wait ${Math.ceil(nextRem / 1000)}s before retrying.`
        )
      } else {
        const attemptsLeft = Math.max(0, PIN_MAX_ATTEMPTS - nextCooldown.failedAttempts)
        setError(
          `${err instanceof Error ? err.message : 'Login failed'} (${attemptsLeft} attempt${attemptsLeft === 1 ? '' : 's'} remaining)`
        )
      }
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
                disabled={remainingSec > 0 || submitting}
                placeholder={
                  remainingSec > 0 ? `Locked for ${remainingSec}s...` : 'Enter staff PIN'
                }
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value)
                  setError('')
                }}
                className="pl-9"
              />
            </div>
            {remainingSec > 0 && (
              <p className="text-xs text-[#B45309] mt-1.5 font-medium flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 shrink-0" />
                Cooldown active: try again in {remainingSec}s
              </p>
            )}
            {error && <p className="text-xs text-[#D94B4B] mt-1.5 font-medium">{error}</p>}
          </div>

          <Button
            type="submit"
            className="w-full"
            disabled={submitting || remainingSec > 0 || !activeStaffList.length}
          >
            <ShieldCheck className="h-4 w-4" />
            {submitting
              ? 'Verifying...'
              : remainingSec > 0
                ? `Locked (${remainingSec}s)`
                : `Sign In${selectedMember ? ` as ${selectedMember.role}` : ''}`}
          </Button>
        </form>

        {showDemoHint && activeStaffList.length > 0 && (
          <div className="rounded-lg border border-[#D4E9F7] bg-[#F4FAFE] p-3 text-[11px] text-[#3B556E] space-y-1">
            <div className="font-semibold flex items-center gap-1.5 text-[#202B3C]">
              <User className="h-3.5 w-3.5 text-[#328CC6]" />
              Demo Mode Active (Change PINs in Settings → Security or run Start Clean)
            </div>
            <div className="text-[10.5px] text-[#5A6577]">
              Seeded defaults: Super Admin <code className="font-mono font-bold">1234</code> •
              Pharmacist <code className="font-mono font-bold">2345</code> • Cashier{' '}
              <code className="font-mono font-bold">3456</code> • Inventory Manager{' '}
              <code className="font-mono font-bold">4567</code>
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
