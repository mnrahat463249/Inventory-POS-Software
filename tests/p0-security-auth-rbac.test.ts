import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  PBKDF2_ITERATIONS,
  PBKDF2_KDF_ID,
  PIN_COOLDOWN_MS,
  PIN_MAX_ATTEMPTS,
  classifyStaffAuthRecord,
  constantTimeEqualBytes,
  evaluateStaffPermission,
  getRemainingCooldownMs,
  hashPin,
  recordFailedPinAttempt,
  resetPinCooldown,
  sanitizeStaffForStorageOrBackup,
  verifyPinHash,
} from '../src/utils/authCrypto'
import { usePosStore } from '../src/store/usePosStore'
import type { StaffMember } from '../src/types'

test('1. PBKDF2-HMAC-SHA256 uses 600,000 iterations, 16-byte random salt, 256-bit key and verifies accurately', async () => {
  const hashed1 = await hashPin('1234')
  const hashed2 = await hashPin('1234')

  assert.equal(hashed1.pinKdf, PBKDF2_KDF_ID)
  assert.equal(hashed1.pinIterations, PBKDF2_ITERATIONS)
  assert.equal(PBKDF2_ITERATIONS, 600_000)
  assert.equal(hashed1.pinSalt.length, 32) // 16 bytes
  assert.equal(hashed1.pinHash.length, 64) // 256 bits
  assert.notEqual(hashed1.pinSalt, hashed2.pinSalt)
  assert.notEqual(hashed1.pinHash, hashed2.pinHash)
  assert.ok(!hashed1.pinHash.includes('1234'))

  assert.equal(await verifyPinHash('1234', hashed1), true)
  assert.equal(await verifyPinHash('9999', hashed1), false)
  assert.equal(await verifyPinHash('', hashed1), false)
  await assert.rejects(() => hashPin('123'), /at least 4 characters/)
})

test('2. constantTimeEqualBytes rejects mismatched lengths and differing bytes', () => {
  const a = new Uint8Array([1, 2, 3, 4])
  const b = new Uint8Array([1, 2, 3, 4])
  const c = new Uint8Array([1, 2, 3, 5])
  const d = new Uint8Array([1, 2, 3])
  assert.equal(constantTimeEqualBytes(a, b), true)
  assert.equal(constantTimeEqualBytes(a, c), false)
  assert.equal(constantTimeEqualBytes(a, d), false)
  assert.equal(constantTimeEqualBytes(new Uint8Array(0), new Uint8Array(0)), false)
})

test('3. HIGH-02 & MEDIUM-01: Reject malformed/partial hash records and PBKDF2 iteration downgrades (no 1234 fallback)', async () => {
  const valid = await hashPin('4321')

  // Valid hashed record
  assert.equal(classifyStaffAuthRecord(valid), 'hashed')

  // Partial hash records must be classified as malformed
  assert.equal(classifyStaffAuthRecord({ pinHash: valid.pinHash }), 'malformed')
  assert.equal(classifyStaffAuthRecord({ pinSalt: valid.pinSalt }), 'malformed')
  assert.equal(classifyStaffAuthRecord({ pinHash: 'not-hex', pinSalt: valid.pinSalt, pinIterations: 600_000 }), 'malformed')
  assert.equal(classifyStaffAuthRecord({}), 'malformed')
  assert.equal(classifyStaffAuthRecord({ pinCode: '' }), 'malformed')
  assert.equal(classifyStaffAuthRecord({ pinCode: '12' }), 'malformed')

  // Iteration downgrade (< 600,000) must be rejected by both classifyStaffAuthRecord, verifyPinHash, and hashPin
  assert.equal(classifyStaffAuthRecord({ ...valid, pinIterations: 10_000 }), 'malformed')
  assert.equal(classifyStaffAuthRecord({ ...valid, pinIterations: 599_999 }), 'malformed')
  assert.equal(await verifyPinHash('4321', { ...valid, pinIterations: 10_000 }), false)
  assert.equal(await verifyPinHash('4321', { ...valid, pinIterations: 599_999 }), false)
  await assert.rejects(() => hashPin('4321', 10_000), /at least 600000/)

  // Valid legacy plaintext record is recognized for migration
  assert.equal(classifyStaffAuthRecord({ pinCode: '5678' }), 'legacy_plaintext')

  // Malformed record fails closed in backup sanitization instead of inventing '1234'
  const corruptedStaff: StaffMember = {
    id: 'staff-corrupt',
    name: 'Corrupted User',
    email: 'corrupt@example.com',
    phone: '01700-000099',
    role: 'Cashier',
    status: 'active',
    permissions: ['pos.access'],
    pinHash: valid.pinHash, // missing pinSalt!
    joinedAt: '2026-01-01',
  }
  await assert.rejects(() => sanitizeStaffForStorageOrBackup(corruptedStaff), /Malformed or incomplete/)
})

test('4. Backup sanitization hashes valid legacy plaintext PINs without mutating live StaffMember records', async () => {
  const legacyStaff: StaffMember = {
    id: 'staff-legacy',
    name: 'Legacy Cashier',
    email: 'legacy@example.com',
    phone: '01700-000001',
    role: 'Cashier',
    status: 'active',
    permissions: ['pos.access', 'products.view', 'sales.view', 'customers.manage'],
    pinCode: '5678',
    joinedAt: '2026-01-01',
  }

  const sanitized = await sanitizeStaffForStorageOrBackup(legacyStaff)

  // Live object must NOT be mutated
  assert.equal(legacyStaff.pinCode, '5678')
  assert.equal(legacyStaff.pinHash, undefined)

  // Exported/restored object must have zero plaintext pinCode and a valid 600k PBKDF2 hash
  assert.equal('pinCode' in sanitized, false)
  assert.equal(sanitized.pinKdf, 'pbkdf2-sha256')
  assert.equal(sanitized.pinIterations, 600_000)
  assert.equal(await verifyPinHash('5678', sanitized), true)
  assert.equal(await verifyPinHash('1234', sanitized), false)

  // Already-hashed staff records pass through with pinCode stripped and existing hash intact
  const reSanitized = await sanitizeStaffForStorageOrBackup({ ...sanitized, pinCode: 'LEAK' })
  assert.equal('pinCode' in reSanitized, false)
  assert.equal(reSanitized.pinHash, sanitized.pinHash)
  assert.equal(reSanitized.pinSalt, sanitized.pinSalt)
})

test('5. Fail-closed RBAC evaluation rejects missing, inactive, and unauthorized staff', () => {
  assert.equal(evaluateStaffPermission(undefined, 'pos.access'), false)
  assert.equal(evaluateStaffPermission(null, 'settings.manage'), false)

  const inactiveAdmin: StaffMember = {
    id: 'staff-inactive',
    name: 'Former Admin',
    email: 'old@example.com',
    phone: '01700-000002',
    role: 'Super Admin',
    status: 'inactive',
    permissions: ['settings.manage'],
    joinedAt: '2026-01-01',
  }
  assert.equal(evaluateStaffPermission(inactiveAdmin, 'settings.manage'), false)

  const cashier: StaffMember = {
    id: 'staff-cashier',
    name: 'Cashier',
    email: 'cashier@example.com',
    phone: '01700-000003',
    role: 'Cashier',
    status: 'active',
    permissions: ['pos.access', 'products.view', 'sales.view', 'customers.manage'],
    joinedAt: '2026-01-01',
  }
  assert.equal(evaluateStaffPermission(cashier, 'pos.access'), true)
  assert.equal(evaluateStaffPermission(cashier, 'products.view'), true)
  assert.equal(evaluateStaffPermission(cashier, 'pos.discount'), false)
  assert.equal(evaluateStaffPermission(cashier, 'products.manage'), false)
  assert.equal(evaluateStaffPermission(cashier, 'sales.return'), false)
  assert.equal(evaluateStaffPermission(cashier, 'settings.manage'), false)
  assert.equal(evaluateStaffPermission(cashier, 'staff.manage'), false)
  assert.equal(evaluateStaffPermission(cashier, 'reports.view'), false)
})

test('6. MEDIUM-04: Best-effort PIN cooldown enforces 30s lockout after 5 consecutive failures and resets cleanly', () => {
  const t0 = 1_000_000
  let state = resetPinCooldown()

  for (let i = 1; i < PIN_MAX_ATTEMPTS; i++) {
    state = recordFailedPinAttempt(state, t0 + i * 1000)
    assert.equal(state.failedAttempts, i)
    assert.equal(getRemainingCooldownMs(state, t0 + i * 1000), 0)
  }

  const lockStart = t0 + 10_000
  state = recordFailedPinAttempt(state, lockStart)
  assert.equal(state.failedAttempts, PIN_MAX_ATTEMPTS)
  assert.equal(getRemainingCooldownMs(state, lockStart), PIN_COOLDOWN_MS)
  assert.equal(getRemainingCooldownMs(state, lockStart + PIN_COOLDOWN_MS), 0)

  const afterExpiry = recordFailedPinAttempt(state, lockStart + PIN_COOLDOWN_MS + 100)
  assert.equal(afterExpiry.failedAttempts, 1)
  assert.equal(afterExpiry.lockedUntil, 0)
})

test('7. HIGH-01 & HIGH-03: Session-bound actor identity, no exported switchActiveStaff, and complete service-level RBAC', () => {
  const svc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/pharmacyService.ts'), 'utf8')

  // HIGH-01: switchActiveStaff must NOT be exported, and getActiveStaffRecord must use useAuthStore.getState().unlockedStaffId
  assert.ok(!svc.includes('export async function switchActiveStaff'), 'switchActiveStaff must not be publicly exported')
  assert.ok(svc.includes('useAuthStore.getState().unlockedStaffId'), 'getActiveStaffRecord must bind to authenticated unlockedStaffId')

  // HIGH-02: No silent '1234' fallback in verifyStaffPin / updateStaffPin / createStaffMember
  assert.ok(!svc.includes("member.pinCode || '1234'"), 'Must not fall back to default 1234 PIN')
  assert.ok(!svc.includes("data.pinCode || '1234'"), 'Must not silently default new staff PIN to 1234')

  // HIGH-03: Every mutating domain enforces assertActorPermission
  const requiredPermissions = [
    "assertActorPermission('products.manage')",
    "assertActorPermission('inventory.manage')",
    "assertActorPermission('pos.access')",
    "assertActorPermission('pos.discount')",
    "assertActorPermission('sales.return')",
    "assertActorPermission('purchases.manage')",
    "assertActorPermission('customers.manage')",
    "assertActorPermission('patients.view_medical')",
    "assertActorPermission('suppliers.manage')",
    "assertActorPermission('expenses.manage')",
    "assertActorPermission('reports.view')",
    "assertActorPermission('staff.manage')",
    "assertActorPermission('settings.manage')",
  ]
  for (const perm of requiredPermissions) {
    assert.ok(svc.includes(perm), `Expected service-level guard: ${perm}`)
  }

  // HIGH-03: updateStaffPin verifies actor.id === staffId or staff.manage
  assert.ok(svc.includes("actor.id !== staffId && !evaluateStaffPermission(actor, 'staff.manage')"))
})

test('8. MEDIUM-02 & MEDIUM-03: Checkout-specific idle lock with hard cap + POS discount clearing on staff switch', () => {
  const router = fs.readFileSync(path.resolve(process.cwd(), 'src/routes/AppRouter.tsx'), 'utf8')
  assert.ok(router.includes('HARD_MAX_IDLE_LOCK_MS'), 'AppRouter must enforce hard maximum idle lock ceiling')
  assert.ok(router.includes('data-pos-checkout-active="true"'), 'Auto-lock suppression must be checkout-specific')
  assert.ok(!router.includes('querySelector(\'[role="dialog"]\')'), 'Arbitrary dialogs must not suppress auto-lock')

  // MEDIUM-03: clearAllDiscounts clears both invoice and item-level discounts
  usePosStore.getState().clearCart()
  usePosStore.getState().addItem('prod-01', 10)
  usePosStore.getState().setItemDiscount('prod-01', 'fixed', 25)
  usePosStore.getState().setDiscount('percent', 10)
  assert.equal(usePosStore.getState().discountValue, 10)
  assert.equal(usePosStore.getState().cart[0].discountValue, 25)

  usePosStore.getState().clearAllDiscounts()
  assert.equal(usePosStore.getState().discountValue, 0)
  assert.equal(usePosStore.getState().cart[0].discountValue, 0)
  usePosStore.getState().clearCart()
})
