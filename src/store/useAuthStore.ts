import { create } from 'zustand'

const SESSION_KEY = 'pharmacy_pos_unlocked_staff_id'

function readInitialSession(): string | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(SESSION_KEY) : null
  } catch {
    return null
  }
}

interface AuthState {
  unlockedStaffId: string | null
  unlock: (staffId: string) => void
  lock: () => void
}

export const useAuthStore = create<AuthState>((set) => ({
  unlockedStaffId: readInitialSession(),
  unlock: (staffId: string) => {
    try {
      sessionStorage.setItem(SESSION_KEY, staffId)
    } catch {
      // ignore storage errors in restricted contexts
    }
    set({ unlockedStaffId: staffId })
  },
  lock: () => {
    try {
      sessionStorage.removeItem(SESSION_KEY)
    } catch {
      // ignore
    }
    set({ unlockedStaffId: null })
  },
}))
