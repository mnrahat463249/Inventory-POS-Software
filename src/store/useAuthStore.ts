import { create } from 'zustand'

/**
 * Client-side POS session store.
 *
 * Security boundary note:
 * Because this offline-first SPA runs without a backend server in Phase 1, `sessionStorage`
 * is a convenience/workstation lock mechanism rather than a tamper-proof server session.
 * All staff validation still fails closed against active IndexedDB staff records, and
 * full tamper-proof session enforcement requires Phase 2 backend JWT authentication.
 */
const SESSION_KEY = 'pharmacy_pos_unlocked_staff_id'

export const IDLE_LOCK_TIMEOUT_MS = 30 * 60 * 1000 // 30 minutes standard idle timeout
export const HARD_MAX_IDLE_LOCK_MS = 2 * 60 * 60 * 1000 // 2 hours hard maximum idle ceiling

function readInitialSession(): string | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(SESSION_KEY) : null
  } catch {
    return null
  }
}

interface AuthState {
  unlockedStaffId: string | null
  lastActivityAt: number
  unlock: (staffId: string) => void
  lock: () => void
  touchActivity: () => void
}

export const useAuthStore = create<AuthState>((set) => ({
  unlockedStaffId: readInitialSession(),
  lastActivityAt: Date.now(),
  unlock: (staffId: string) => {
    try {
      sessionStorage.setItem(SESSION_KEY, staffId)
    } catch {
      // ignore storage errors in restricted contexts
    }
    set({ unlockedStaffId: staffId, lastActivityAt: Date.now() })
  },
  lock: () => {
    try {
      sessionStorage.removeItem(SESSION_KEY)
    } catch {
      // ignore
    }
    set({ unlockedStaffId: null })
  },
  touchActivity: () => {
    set({ lastActivityAt: Date.now() })
  },
}))
