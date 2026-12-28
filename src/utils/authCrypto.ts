import type { PermissionKey, StaffMember } from '@/types'

export const PBKDF2_ITERATIONS = 600_000
export const PBKDF2_SALT_BYTES = 16
export const PBKDF2_KEY_BITS = 256
export const PBKDF2_KDF_ID = 'pbkdf2-sha256' as const

export const PIN_MAX_ATTEMPTS = 5
export const PIN_COOLDOWN_MS = 30_000

export interface HashedPinRecord {
  pinHash: string
  pinSalt: string
  pinKdf: typeof PBKDF2_KDF_ID
  pinIterations: number
}

export interface PinCooldownState {
  failedAttempts: number
  lockedUntil: number
}

export type StaffAuthRecordStatus = 'hashed' | 'legacy_plaintext' | 'malformed'

function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) {
    throw new Error(
      'Web Crypto API (crypto.subtle) is unavailable in this context. Serve over HTTPS or localhost/127.0.0.1.'
    )
  }
  return subtle
}

function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0')
  }
  return out
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim()
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    return new Uint8Array(0)
  }
  const bytes = new Uint8Array(clean.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

/**
 * Constant-time byte comparison to avoid timing side channels during PIN verification.
 */
export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length === 0 || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i]
  }
  return diff === 0
}

/**
 * Classifies a StaffMember's authentication record strictly (fail-closed on partial/malformed records).
 * - 'hashed': valid 16-byte+ salt, 32-byte hash, pbkdf2-sha256, and iterations >= 600,000.
 * - 'legacy_plaintext': no hash/salt fields present AND valid non-empty legacy pinCode (>= 4 chars).
 * - 'malformed': partial hash fields, downgraded iterations (< 600,000), unknown KDF, or missing credentials.
 */
export function classifyStaffAuthRecord(
  member: Pick<StaffMember, 'pinHash' | 'pinSalt' | 'pinKdf' | 'pinIterations' | 'pinCode'>
): StaffAuthRecordStatus {
  const hasHash = typeof member.pinHash === 'string' && member.pinHash.trim().length > 0
  const hasSalt = typeof member.pinSalt === 'string' && member.pinSalt.trim().length > 0

  if (hasHash || hasSalt) {
    if (!hasHash || !hasSalt) return 'malformed'
    const saltBytes = hexToBytes(member.pinSalt!)
    const hashBytes = hexToBytes(member.pinHash!)
    if (saltBytes.length < PBKDF2_SALT_BYTES || hashBytes.length !== PBKDF2_KEY_BITS / 8) {
      return 'malformed'
    }
    if (member.pinKdf !== undefined && member.pinKdf !== PBKDF2_KDF_ID) {
      return 'malformed'
    }
    if (typeof member.pinIterations !== 'number' || member.pinIterations < PBKDF2_ITERATIONS) {
      return 'malformed'
    }
    return 'hashed'
  }

  if (typeof member.pinCode === 'string' && member.pinCode.trim().length >= 4) {
    return 'legacy_plaintext'
  }

  return 'malformed'
}

async function derivePbkdf2Hex(
  pin: string,
  salt: Uint8Array,
  iterations: number
): Promise<string> {
  const subtle = getSubtleCrypto()
  const encoder = new TextEncoder()
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(pin.trim()),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  )
  const saltCopy = new Uint8Array(salt)
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltCopy,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    PBKDF2_KEY_BITS
  )
  return bytesToHex(new Uint8Array(bits))
}

/**
 * Hashes a staff PIN using PBKDF2-HMAC-SHA256 (600,000 iterations, 16-byte random salt, 256-bit key).
 */
export async function hashPin(
  pin: string,
  iterations = PBKDF2_ITERATIONS
): Promise<HashedPinRecord> {
  const trimmed = pin.trim()
  if (trimmed.length < 4) {
    throw new Error('PIN / Passcode must be at least 4 characters.')
  }
  if (typeof iterations !== 'number' || iterations < PBKDF2_ITERATIONS) {
    throw new Error(`PBKDF2 iterations must be at least ${PBKDF2_ITERATIONS}.`)
  }
  const salt = new Uint8Array(PBKDF2_SALT_BYTES)
  globalThis.crypto.getRandomValues(salt)
  const pinHash = await derivePbkdf2Hex(trimmed, salt, iterations)
  return {
    pinHash,
    pinSalt: bytesToHex(salt),
    pinKdf: PBKDF2_KDF_ID,
    pinIterations: iterations,
  }
}

/**
 * Verifies a plaintext PIN against a PBKDF2 hashed record in constant time.
 * Strictly rejects malformed records and PBKDF2 iteration downgrades (< 600,000).
 */
export async function verifyPinHash(
  pin: string,
  record: { pinHash?: string; pinSalt?: string; pinKdf?: string; pinIterations?: number }
): Promise<boolean> {
  if (
    classifyStaffAuthRecord({
      pinHash: record.pinHash,
      pinSalt: record.pinSalt,
      pinKdf: record.pinKdf as StaffMember['pinKdf'],
      pinIterations: record.pinIterations,
    }) !== 'hashed'
  ) {
    return false
  }
  const salt = hexToBytes(record.pinSalt!)
  const expected = hexToBytes(record.pinHash!)
  const actualHex = await derivePbkdf2Hex(pin.trim(), salt, record.pinIterations!)
  return constantTimeEqualBytes(hexToBytes(actualHex), expected)
}

/**
 * Sanitizes a StaffMember record for backup export or legacy backup restore so plaintext `pinCode`
 * is never persisted or exported. Does NOT mutate the input object.
 * Fails closed on malformed/incomplete auth records instead of substituting a default PIN.
 */
export async function sanitizeStaffForStorageOrBackup(
  member: StaffMember,
  iterations = PBKDF2_ITERATIONS
): Promise<StaffMember> {
  const status = classifyStaffAuthRecord(member)
  if (status === 'malformed') {
    throw new Error(
      `Malformed or incomplete authentication record for staff "${member.name || member.id}". An administrator must reset this account's PIN before exporting or restoring.`
    )
  }

  const copy: StaffMember = { ...member }
  if (status === 'legacy_plaintext') {
    const hashed = await hashPin(copy.pinCode!.trim(), iterations)
    copy.pinHash = hashed.pinHash
    copy.pinSalt = hashed.pinSalt
    copy.pinKdf = hashed.pinKdf
    copy.pinIterations = hashed.pinIterations
  }
  delete copy.pinCode
  return copy
}

/**
 * Fail-closed permission evaluator shared by both UI hooks and service-layer RBAC checks.
 */
export function evaluateStaffPermission(
  member: StaffMember | null | undefined,
  permission: PermissionKey
): boolean {
  if (!member || member.status !== 'active') return false
  if (member.role === 'Super Admin' || member.role === 'Admin') return true
  return Array.isArray(member.permissions) && member.permissions.includes(permission)
}

/**
 * Pure best-effort PIN cooldown helpers.
 * Known client-side limitation (MEDIUM-04): because cooldown state is stored in browser
 * sessionStorage without a backend server, clearing sessionStorage resets client-side cooldown.
 */
export function getRemainingCooldownMs(state: PinCooldownState | null | undefined, now = Date.now()): number {
  if (!state || !state.lockedUntil) return 0
  return Math.max(0, state.lockedUntil - now)
}

export function recordFailedPinAttempt(
  prev: PinCooldownState | null | undefined,
  now = Date.now(),
  maxAttempts = PIN_MAX_ATTEMPTS,
  cooldownMs = PIN_COOLDOWN_MS
): PinCooldownState {
  const current = prev && getRemainingCooldownMs(prev, now) === 0 && prev.failedAttempts >= maxAttempts
    ? { failedAttempts: 0, lockedUntil: 0 }
    : prev || { failedAttempts: 0, lockedUntil: 0 }
  const nextAttempts = current.failedAttempts + 1
  if (nextAttempts >= maxAttempts) {
    return {
      failedAttempts: nextAttempts,
      lockedUntil: now + cooldownMs,
    }
  }
  return {
    failedAttempts: nextAttempts,
    lockedUntil: 0,
  }
}

export function resetPinCooldown(): PinCooldownState {
  return { failedAttempts: 0, lockedUntil: 0 }
}
