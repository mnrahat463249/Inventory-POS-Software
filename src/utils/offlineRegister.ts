import { registerSW } from 'virtual:pwa-register'

export interface OfflineStatusState {
  isOnline: boolean
  offlineReady: boolean
  needRefresh: boolean
  swRegistered: boolean
  registrationError: string | null
}

type Listener = (state: OfflineStatusState) => void

let state: OfflineStatusState = {
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  offlineReady: false,
  needRefresh: false,
  swRegistered: false,
  registrationError: null,
}

const listeners = new Set<Listener>()
const watchedRegistrations = new WeakSet<ServiceWorkerRegistration>()
let activeRegistration: ServiceWorkerRegistration | null = null
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null
let updateIntervalId: number | null = null
let controllerChangeAttached = false
let reloadingAfterActivation = false
let initialized = false

function emit(patch: Partial<OfflineStatusState>) {
  state = { ...state, ...patch }
  for (const listener of listeners) {
    listener(state)
  }
}

export function getOfflineStatus(): OfflineStatusState {
  return state
}

export function subscribeOfflineStatus(listener: Listener): () => void {
  listeners.add(listener)
  listener(state)
  return () => {
    listeners.delete(listener)
  }
}

function attachRegistrationWatchers(registration: ServiceWorkerRegistration | null | undefined) {
  if (!registration) return
  activeRegistration = registration

  // 1. Immediately detect an already-waiting Service Worker (e.g., after page reload or navigation).
  if (registration.waiting) {
    emit({ needRefresh: true, swRegistered: true, registrationError: null })
  }

  // 2. Prevent duplicate listeners on the same registration object.
  if (watchedRegistrations.has(registration)) return
  watchedRegistrations.add(registration)

  const watchInstallingWorker = (worker: ServiceWorker | null) => {
    if (!worker) return
    worker.addEventListener('statechange', () => {
      // Only prompt when a new worker finishes installing while an older worker controls the page.
      if (worker.state === 'installed' && navigator.serviceWorker.controller) {
        emit({ needRefresh: true, swRegistered: true })
      }
    })
  }

  if (registration.installing) {
    watchInstallingWorker(registration.installing)
  }

  registration.addEventListener('updatefound', () => {
    watchInstallingWorker(registration.installing)
  })
}

function ensureControllerChangeListener() {
  if (controllerChangeAttached || !('serviceWorker' in navigator)) return
  controllerChangeAttached = true
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Only reload after explicit user-triggered activation — never force-reload during POS checkout.
    if (reloadingAfterActivation) {
      window.location.reload()
    }
  })
}

/**
 * Registers the static-asset-only Service Worker in production builds.
 * Never force-reloads an active POS checkout; updates wait for explicit user confirmation.
 */
export function registerOfflineSupport(): void {
  if (initialized || typeof window === 'undefined') return
  initialized = true

  window.addEventListener('online', () => emit({ isOnline: true }))
  window.addEventListener('offline', () => emit({ isOnline: false }))

  // Best-effort request for persistent storage so IndexedDB is protected from eviction.
  if (navigator.storage?.persist) {
    navigator.storage.persist().catch(() => {
      // Non-fatal if browser declines persistence prompt.
    })
  }

  // Only register the Service Worker in production builds (never interfere with Vite dev server).
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) {
    return
  }

  ensureControllerChangeListener()

  // Immediately inspect any pre-existing Service Worker registration (catches already-waiting updates on reload).
  navigator.serviceWorker
    .getRegistration()
    .then((existing) => {
      if (existing) {
        attachRegistrationWatchers(existing)
      }
    })
    .catch(() => {
      // Non-fatal; registerSW below will report any real registration error.
    })

  updateSWFn = registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      emit({ swRegistered: true, registrationError: null })
      attachRegistrationWatchers(registration)

      // Periodically check for static asset updates while online (every 60 minutes, single interval).
      if (registration && updateIntervalId === null) {
        updateIntervalId = window.setInterval(() => {
          if (navigator.onLine) {
            registration.update().catch(() => {
              // Ignore transient offline update check errors.
            })
          }
        }, 60 * 60 * 1000)
      }
    },
    onOfflineReady() {
      emit({ offlineReady: true, swRegistered: true })
    },
    onNeedRefresh() {
      emit({ needRefresh: true })
    },
    onRegisterError(error) {
      emit({
        registrationError:
          error instanceof Error ? error.message : 'Service Worker registration failed',
      })
    },
  })
}

/**
 * Applies a waiting Service Worker update ONLY when explicitly triggered by the user.
 * Sends SKIP_WAITING to the waiting worker and reloads only after controllerchange confirms activation.
 */
export async function applyOfflineUpdate(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return

  ensureControllerChangeListener()

  const registration =
    activeRegistration ?? (await navigator.serviceWorker.getRegistration().catch(() => undefined))

  if (registration?.waiting) {
    reloadingAfterActivation = true
    registration.waiting.postMessage({ type: 'SKIP_WAITING' })
    return
  }

  if (updateSWFn) {
    reloadingAfterActivation = true
    await updateSWFn(true)
  }
}

export function dismissUpdatePrompt(): void {
  emit({ needRefresh: false })
}

export function dismissOfflineReadyNotice(): void {
  emit({ offlineReady: false })
}

/**
 * Safe rollback helper: unregisters Service Workers and clears static SW caches ONLY.
 * Never touches IndexedDB (`DemoPharmacyManagementDB`) or localStorage business data.
 */
export async function unregisterOfflineSupport(): Promise<void> {
  if (updateIntervalId !== null && typeof window !== 'undefined') {
    window.clearInterval(updateIntervalId)
    updateIntervalId = null
  }
  activeRegistration = null
  reloadingAfterActivation = false

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    const regs = await navigator.serviceWorker.getRegistrations()
    await Promise.all(regs.map((r) => r.unregister()))
  }
  if (typeof caches !== 'undefined') {
    const keys = await caches.keys()
    await Promise.all(keys.map((k) => caches.delete(k)))
  }
  emit({ swRegistered: false, offlineReady: false, needRefresh: false })
}
