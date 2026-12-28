import { db, repositories } from '@/repositories'
import {
  allocateFefoBatches,
  buildLasaAuditPayload,
  buildStockPositionSummary,
  calculateDailyCashDrawerSummary,
  calculateEmployeeMonthlyPayroll,
  calculateLoyaltyPointsEarned,
  calculateLoyaltyPointsToReverse,
  calculateOrderTotals,
  calculateReturnLineBreakdown,
  calculateSaleTotals,
  calculateSimpleBalanceSheet,
  calculateWeightedBatchUnitCost,
  computeMultiBatchRestockPlan,
  DEFAULT_CHART_OF_ACCOUNTS,
  DEFAULT_SETUP_MASTERS,
  findMatchingBatch,
  formatNextGrnNumber,
  formatNextJournalNumber,
  formatNextOrderNumber,
  formatNextPayrollNumber,
  formatNextSnapshotNumber,
  getPurchaseItemProgress,
  isProductDeleted,
  isPurchaseReturnCreditApplied,
  roundBdt,
  toLocalDateKey,
  validateDeliveryDispatch,
  validateGrnReceiveLines,
  validateJournalEntryLines,
  validateProductUniqueness,
  type GrnLineInput,
} from '@/utils/calculations'
import { roundMoney } from '@/utils/currency'
import { isExpiredDate, isExpiringSoonDate } from '@/utils/date'
import { createMedicineSvg } from '@/utils/image'
import {
  classifyStaffAuthRecord,
  evaluateStaffPermission,
  hashPin,
  PBKDF2_ITERATIONS,
  sanitizeStaffForStorageOrBackup,
  verifyPinHash,
} from '@/utils/authCrypto'
import { useAuthStore } from '@/store/useAuthStore'
import type {
  Account,
  AccountType,
  ActivityLog,
  AppSettings,
  AttendanceStatus,
  Batch,
  BatchAllocation,
  Brand,
  CashDrawerSession,
  Category,
  Customer,
  DeliveryHistoryEntry,
  DeliveryStatus,
  Doctor,
  DraftSale,
  Expense,
  ExpenseCategory,
  FiscalYear,
  FixedAsset,
  GoodsReceivedNote,
  GrnLineItem,
  JournalEntry,
  JournalLine,
  LoyaltyTransaction,
  MasterRecord,
  MasterRecordKind,
  NotificationItem,
  Order,
  OrderItem,
  OrderStatus,
  OrderType,
  Patient,
  Payment,
  PaymentMethod,
  PayrollRecord,
  PermissionKey,
  Prescription,
  Product,
  ProductClassification,
  Purchase,
  PurchaseItem,
  RequiredItem,
  RequiredItemWorkflowStatus,
  ReturnRecord,
  Sale,
  SaleItem,
  SplitPaymentEntry,
  StaffAttendance,
  StaffMember,
  StaffRole,
  StockMovement,
  StockMovementType,
  StockSnapshot,
  Supplier,
  SupplierCreditNoteStatus,
} from '@/types'

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

/**
 * Resolves the authenticated active staff member STRICTLY from the unlocked session
 * (`useAuthStore.getState().unlockedStaffId`) — NEVER from `settings.user.activeStaffId` alone.
 * Fails closed (`undefined`) when the terminal is locked, or when the staff record is missing/inactive.
 */
async function getActiveStaffRecord(): Promise<StaffMember | undefined> {
  const unlockedStaffId = useAuthStore.getState().unlockedStaffId
  if (!unlockedStaffId) return undefined
  const member = await repositories.staff.getById(unlockedStaffId)
  if (!member || member.status !== 'active') return undefined
  return member
}

/**
 * Service-level RBAC enforcement (fail-closed).
 * Rejects operation if session is locked, staff is missing/inactive, or lacks the required permission.
 */
export async function assertActorPermission(permission: PermissionKey): Promise<StaffMember> {
  const member = await getActiveStaffRecord()
  if (!evaluateStaffPermission(member, permission)) {
    throw new Error(
      `Permission denied: active staff (${member?.role || 'Unauthenticated'}) lacks '${permission}'.`
    )
  }
  return member!
}

async function getActiveActor(): Promise<{ id: string; name: string; role: StaffRole }> {
  const member = await getActiveStaffRecord()
  if (member) {
    return {
      id: member.id,
      name: member.name,
      role: member.role,
    }
  }
  return {
    id: 'system',
    name: 'System',
    role: 'Super Admin',
  }
}

export async function logActivity(
  module: string,
  action: string,
  details: string,
  metadata?: Record<string, unknown>
): Promise<ActivityLog> {
  const actor = await getActiveActor()
  const entry: ActivityLog = {
    id: uid('log'),
    staffId: actor.id,
    staffName: actor.name,
    staffRole: actor.role,
    module,
    action,
    details,
    metadata,
    createdAt: new Date().toISOString(),
  }
  await repositories.activityLogs.create(entry)
  return entry
}

/**
 * Persists an immutable LASA (Look-Alike, Sound-Alike) clinical safety confirmation
 * into IndexedDB `activityLogs` with staff identity, product, SKU/barcode, LASA pair,
 * shelf location, trigger source, and exact timestamp.
 */
export async function recordLasaSafetyConfirmation(params: {
  product: Product
  triggerSource: 'click' | 'barcode' | 'search_enter'
}): Promise<ActivityLog> {
  const actor = await getActiveActor()
  const confirmedAt = new Date().toISOString()
  const audit = buildLasaAuditPayload({
    product: params.product,
    staffName: actor.name,
    triggerSource: params.triggerSource,
    confirmedAt,
  })
  const entry: ActivityLog = {
    id: uid('lasa'),
    staffId: actor.id,
    staffName: actor.name,
    staffRole: actor.role,
    module: audit.module,
    action: audit.action,
    details: audit.details,
    metadata: audit.metadata,
    createdAt: confirmedAt,
  }
  await repositories.activityLogs.create(entry)
  return entry
}

/**
 * Recomputes a product's total active (non-expired) stock & nearest FEFO expiry/batch.
 */
export async function syncProductFromBatches(productId: string): Promise<void> {
  const product = await repositories.products.getById(productId)
  if (!product || product.isService) return

  const allBatches = await db.batches.where('productId').equals(productId).toArray()
  const now = new Date().toISOString()

  let sellableStock = 0
  let earliestActiveBatch: Batch | null = null

  for (const b of allBatches) {
    const expired = isExpiredDate(b.expiryDate)
    if (expired && b.status === 'active') {
      await db.batches.update(b.id, { status: 'expired', updatedAt: now })
      b.status = 'expired'
    } else if (!expired && b.quantity <= 0 && b.status === 'active') {
      await db.batches.update(b.id, { status: 'depleted', updatedAt: now })
      b.status = 'depleted'
    } else if (!expired && b.quantity > 0 && b.status === 'depleted') {
      await db.batches.update(b.id, { status: 'active', updatedAt: now })
      b.status = 'active'
    }

    if (b.status === 'active' && !expired && b.quantity > 0) {
      sellableStock += b.quantity
      if (!earliestActiveBatch || b.expiryDate < earliestActiveBatch.expiryDate) {
        earliestActiveBatch = b
      }
    }
  }

  await repositories.products.update(productId, {
    stock: sellableStock,
    batchNumber: earliestActiveBatch?.batchNumber ?? product.batchNumber,
    expiryDate: earliestActiveBatch?.expiryDate ?? product.expiryDate,
    updatedAt: now,
  })
}

export async function refreshSystemNotifications(): Promise<void> {
  const [products, batches, settings] = await Promise.all([
    repositories.products.getAll(),
    repositories.batches.getAll(),
    repositories.settings.getById('app_settings'),
  ])

  const expiryAlertDays = settings?.inventory.expiryAlertDays ?? 90
  const now = new Date().toISOString()
  const alerts: NotificationItem[] = []

  for (const p of products) {
    if (p.isService || p.status !== 'active') continue
    if (p.stock <= 0) {
      alerts.push({
        id: `notif-oos-${p.id}`,
        type: 'out_of_stock',
        title: `Out of Stock: ${p.name}`,
        message: `${p.sku} has 0 sellable units remaining. Restock immediately.`,
        severity: 'danger',
        read: false,
        relatedId: p.id,
        createdAt: now,
      })
    } else if (p.stock <= p.minStock) {
      alerts.push({
        id: `notif-low-${p.id}`,
        type: 'low_stock',
        title: `Low Stock: ${p.name}`,
        message: `${p.stock} ${p.unit} remaining (threshold: ${p.minStock}).`,
        severity: 'warning',
        read: false,
        relatedId: p.id,
        createdAt: now,
      })
    }
  }

  for (const b of batches) {
    if (b.quantity <= 0) continue
    if (isExpiredDate(b.expiryDate) || b.status === 'expired') {
      alerts.push({
        id: `notif-exp-${b.id}`,
        type: 'expired',
        title: `Expired Batch: ${b.productName}`,
        message: `Batch ${b.batchNumber} (${b.quantity} units) expired on ${b.expiryDate} and is blocked from POS sales.`,
        severity: 'danger',
        read: false,
        relatedId: b.id,
        createdAt: now,
      })
    } else if (isExpiringSoonDate(b.expiryDate, expiryAlertDays)) {
      alerts.push({
        id: `notif-soon-${b.id}`,
        type: 'expiry_warning',
        title: `Expiring Soon: ${b.productName}`,
        message: `Batch ${b.batchNumber} (${b.quantity} units) expires on ${b.expiryDate}.`,
        severity: 'warning',
        read: false,
        relatedId: b.id,
        createdAt: now,
      })
    }
  }

  await db.transaction('rw', db.notifications, async () => {
    const existing = await db.notifications.toArray()
    const readMap = new Map(existing.map((n) => [n.id, n.read]))
    await db.notifications.clear()
    await db.notifications.bulkPut(
      alerts.map((a) => ({ ...a, read: readMap.get(a.id) ?? false }))
    )
  })
}

/* ============================================================================
 * PRODUCT SERVICES
 * ========================================================================== */

function validateNonNegativePrices(input: {
  purchasePrice?: number
  sellingPrice?: number
  wholesalePrice?: number
  mrp?: number
}): void {
  if (input.purchasePrice !== undefined && input.purchasePrice < 0) {
    throw new Error('Purchase price cannot be negative.')
  }
  if (input.sellingPrice !== undefined && input.sellingPrice < 0) {
    throw new Error('Selling price cannot be negative.')
  }
  if (input.wholesalePrice !== undefined && input.wholesalePrice < 0) {
    throw new Error('Wholesale price cannot be negative.')
  }
  if (input.mrp !== undefined && input.mrp < 0) {
    throw new Error('MRP cannot be negative.')
  }
}

export async function createProduct(
  input: Omit<Product, 'id' | 'categoryName' | 'createdAt' | 'updatedAt'>
): Promise<Product> {
  await assertActorPermission('products.manage')
  const now = new Date().toISOString()
  const cat = await repositories.categories.getById(input.categoryId)
  const actor = await getActiveActor()

  const trimmedSku = input.sku.trim()
  const trimmedBarcode = (input.barcode || '').trim()

  validateNonNegativePrices(input)

  // Enforce unique SKU and unique non-empty barcode across all products
  const allProducts = await db.products.toArray()
  const uniq = validateProductUniqueness({
    sku: trimmedSku,
    barcode: trimmedBarcode,
    existingProducts: allProducts,
  })
  if (!uniq.valid) {
    throw new Error(uniq.error || 'Duplicate SKU or barcode.')
  }

  const product: Product = {
    ...input,
    sku: trimmedSku,
    barcode: trimmedBarcode,
    purchasePrice: roundBdt(input.purchasePrice),
    sellingPrice: roundBdt(input.sellingPrice),
    wholesalePrice: roundBdt(input.wholesalePrice),
    mrp: input.mrp !== undefined && !Number.isNaN(input.mrp) ? roundBdt(input.mrp) : undefined,
    maxStock: input.maxStock !== undefined && input.maxStock > 0 ? Math.floor(input.maxStock) : undefined,
    productType: input.productType ?? 'pharmacy',
    id: uid('prod'),
    categoryName: cat?.name || 'General',
    imageUrl: input.imageUrl || createMedicineSvg('default-rx', input.name, input.genericName),
    deletedAt: undefined,
    createdAt: now,
    updatedAt: now,
  }

  const batch: Batch = {
    id: uid('batch'),
    productId: product.id,
    productName: product.name,
    sku: product.sku,
    manufacturer: product.manufacturer,
    batchNumber: product.batchNumber,
    shelfLocation: product.shelfLocation,
    manufacturingDate: product.manufacturingDate,
    expiryDate: product.expiryDate,
    quantity: product.stock,
    initialQuantity: product.stock,
    purchasePrice: product.purchasePrice,
    sellingPrice: product.sellingPrice,
    mrp: product.mrp,
    status: isExpiredDate(product.expiryDate)
      ? 'expired'
      : product.stock > 0
        ? 'active'
        : 'depleted',
    createdAt: now,
    updatedAt: now,
  }

  await db.transaction('rw', [db.products, db.batches, db.stockMovements], async () => {
    await db.products.add(product)
    if (!product.isService) {
      await db.batches.add(batch)
      if (product.stock > 0) {
        await db.stockMovements.add({
          id: uid('mov'),
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          batchId: batch.id,
          batchNumber: batch.batchNumber,
          type: 'opening',
          quantityChange: product.stock,
          previousStock: 0,
          newStock: product.stock,
          unitCost: product.purchasePrice,
          totalValue: roundMoney(product.stock * product.purchasePrice),
          referenceType: 'manual',
          referenceNo: 'OPENING',
          reason: 'Opening stock created with product',
          performedBy: actor.name,
          createdAt: now,
        })
      }
    }
  })

  if (!product.isService && isExpiredDate(product.expiryDate)) {
    await syncProductFromBatches(product.id)
  }
  await logActivity('Products', 'Created Product', `${product.name} (${product.sku}) — Stock: ${product.stock}`)
  await refreshSystemNotifications()
  return product
}

export async function updateProduct(
  id: string,
  patch: Partial<Omit<Product, 'id' | 'createdAt'>>
): Promise<Product> {
  await assertActorPermission('products.manage')
  const existing = await repositories.products.getById(id)
  if (!existing) throw new Error('Product not found.')

  const now = new Date().toISOString()
  const nextSku = (patch.sku ?? existing.sku).trim()
  const nextBarcode = (patch.barcode ?? existing.barcode ?? '').trim()

  validateNonNegativePrices({
    purchasePrice: patch.purchasePrice,
    sellingPrice: patch.sellingPrice,
    wholesalePrice: patch.wholesalePrice,
    mrp: patch.mrp,
  })

  // Enforce unique SKU and unique non-empty barcode on edit (excluding current product)
  const allProducts = await db.products.toArray()
  const uniq = validateProductUniqueness({
    sku: nextSku,
    barcode: nextBarcode,
    existingProducts: allProducts,
    excludeProductId: id,
  })
  if (!uniq.valid) {
    throw new Error(uniq.error || 'Duplicate SKU or barcode.')
  }

  let categoryName = existing.categoryName
  if (patch.categoryId && patch.categoryId !== existing.categoryId) {
    const cat = await repositories.categories.getById(patch.categoryId)
    categoryName = cat?.name || existing.categoryName
  }

  const existingBatches = await db.batches.where('productId').equals(id).toArray()
  const hasAuthoritativeBatches = !existing.isService && existingBatches.length > 0

  // Preserve batch-level inventory authority: editing product catalog details MUST NOT
  // overwrite existing batch costs, expiry dates, or quantities.
  const updated: Product = {
    ...existing,
    ...patch,
    sku: nextSku,
    barcode: nextBarcode,
    purchasePrice:
      patch.purchasePrice !== undefined ? roundBdt(patch.purchasePrice) : existing.purchasePrice,
    sellingPrice:
      patch.sellingPrice !== undefined ? roundBdt(patch.sellingPrice) : existing.sellingPrice,
    wholesalePrice:
      patch.wholesalePrice !== undefined ? roundBdt(patch.wholesalePrice) : existing.wholesalePrice,
    mrp:
      'mrp' in patch
        ? patch.mrp !== undefined && !Number.isNaN(patch.mrp)
          ? roundBdt(patch.mrp)
          : undefined
        : existing.mrp,
    maxStock:
      'maxStock' in patch
        ? patch.maxStock !== undefined && patch.maxStock > 0
          ? Math.floor(patch.maxStock)
          : undefined
        : existing.maxStock,
    productType: patch.productType ?? existing.productType ?? 'pharmacy',
    // When batches exist, keep batch-managed stock/batchNumber/expiryDate authoritative
    stock: hasAuthoritativeBatches ? existing.stock : (patch.stock ?? existing.stock),
    batchNumber: hasAuthoritativeBatches
      ? existing.batchNumber
      : (patch.batchNumber ?? existing.batchNumber),
    expiryDate: hasAuthoritativeBatches
      ? existing.expiryDate
      : (patch.expiryDate ?? existing.expiryDate),
    manufacturingDate: hasAuthoritativeBatches
      ? existing.manufacturingDate
      : (patch.manufacturingDate ?? existing.manufacturingDate),
    categoryName,
    updatedAt: now,
  }

  await db.transaction('rw', [db.products, db.batches], async () => {
    await db.products.put(updated)

    // Only sync non-financial display labels (productName / sku) to existing batches;
    // NEVER overwrite batch purchasePrice, sellingPrice, expiryDate, manufacturingDate, or quantity.
    if (
      hasAuthoritativeBatches &&
      (updated.name !== existing.name || updated.sku !== existing.sku)
    ) {
      for (const b of existingBatches) {
        await db.batches.update(b.id, {
          productName: updated.name,
          sku: updated.sku,
          updatedAt: now,
        })
      }
    }
  })

  if (hasAuthoritativeBatches) {
    await syncProductFromBatches(id)
  }

  await logActivity('Products', 'Updated Product', `${updated.name} (${updated.sku})`)
  await refreshSystemNotifications()
  return (await repositories.products.getById(id)) ?? updated
}

/**
 * Soft-deletes a product while preserving all batches, sales, purchases, and audit history.
 */
export async function deleteProduct(id: string): Promise<void> {
  await assertActorPermission('products.manage')
  const existing = await repositories.products.getById(id)
  if (!existing || isProductDeleted(existing)) return
  const now = new Date().toISOString()
  await repositories.products.update(id, {
    status: 'deleted',
    deletedAt: now,
    updatedAt: now,
  })
  await logActivity('Products', 'Soft Deleted Product', `${existing.name} (${existing.sku})`)
  await refreshSystemNotifications()
}

/**
 * Restores a previously soft-deleted product and re-syncs stock from its intact batches.
 */
export async function restoreProduct(id: string): Promise<Product> {
  await assertActorPermission('products.manage')
  const existing = await repositories.products.getById(id)
  if (!existing) throw new Error('Product not found.')
  const now = new Date().toISOString()
  await repositories.products.update(id, {
    status: 'active',
    deletedAt: undefined,
    updatedAt: now,
  })
  if (!existing.isService) {
    await syncProductFromBatches(id)
  }
  await logActivity('Products', 'Restored Product', `${existing.name} (${existing.sku})`)
  await refreshSystemNotifications()
  return (await repositories.products.getById(id)) ?? { ...existing, status: 'active', deletedAt: undefined }
}

export async function updateOverstockMultiplier(multiplier: number): Promise<void> {
  await assertActorPermission('products.manage')
  const safe = Math.max(1, Math.min(50, Math.round(multiplier)))
  const settings = await repositories.settings.getById('app_settings')
  if (!settings) return
  await repositories.settings.upsert({
    ...settings,
    inventory: {
      ...settings.inventory,
      overstockMultiplier: safe,
    },
    updatedAt: new Date().toISOString(),
  })
}

/* ============================================================================
 * INVENTORY & BATCH SERVICES (FEFO + NEGATIVE STOCK PROTECTION)
 * ========================================================================== */

export async function recordStockAdjustment(params: {
  productId: string
  batchId?: string
  batchNumber?: string
  manufacturingDate?: string
  expiryDate?: string
  shelfLocation?: string
  type: StockMovementType
  quantity: number // positive magnitude (or exact counted quantity when physicalCount is provided)
  physicalCount?: number // optional exact physical count for 'adjustment' on a specific batch
  unitCost?: number
  sellingPrice?: number
  mrp?: number
  reason: string
}): Promise<void> {
  await assertActorPermission('inventory.manage')
  const product = await repositories.products.getById(params.productId)
  if (!product) throw new Error('Product not found.')
  if (product.isService) throw new Error('Services do not hold physical inventory.')

  const actor = await getActiveActor()
  const now = new Date().toISOString()

  let targetBatch: Batch | undefined
  if (params.batchId) {
    targetBatch = await repositories.batches.getById(params.batchId)
    if (!targetBatch) throw new Error('Selected batch not found.')
    if (targetBatch.productId !== product.id) {
      throw new Error('Selected batch does not belong to this product.')
    }
  }

  let isInbound =
    params.type === 'stock_in' ||
    params.type === 'opening' ||
    params.type === 'purchase' ||
    params.type === 'sale_return'
  let magnitude = params.quantity

  // Support exact Physical Stock Correction on a selected batch
  if (params.type === 'adjustment' && typeof params.physicalCount === 'number') {
    if (!targetBatch) {
      throw new Error('Select a specific batch for physical stock correction.')
    }
    if (!Number.isInteger(params.physicalCount) || params.physicalCount < 0) {
      throw new Error('Physical count must be a non-negative whole number.')
    }
    const diff = params.physicalCount - targetBatch.quantity
    if (diff === 0) {
      throw new Error('Physical count matches current batch quantity; no adjustment needed.')
    }
    isInbound = diff > 0
    magnitude = Math.abs(diff)
  }

  if (!Number.isFinite(magnitude) || magnitude <= 0) {
    throw new Error('Quantity must be greater than zero.')
  }

  const delta = isInbound ? magnitude : -magnitude
  const previousStock = product.stock

  if (!isInbound && !targetBatch && product.stock + delta < 0) {
    throw new Error(
      `Insufficient stock for ${product.name}. Available: ${product.stock}, requested removal: ${magnitude}. Negative stock is not allowed.`
    )
  }

  const effectiveUnitCost =
    params.unitCost !== undefined && params.unitCost >= 0
      ? roundBdt(params.unitCost)
      : (targetBatch?.purchasePrice ?? product.purchasePrice)

  if (isInbound) {
    if (targetBatch) {
      if (isExpiredDate(targetBatch.expiryDate) || targetBatch.status === 'expired') {
        throw new Error(
          `Batch ${targetBatch.batchNumber} is expired and cannot be restored as sellable stock without an authorized workflow.`
        )
      }
      if (targetBatch.status === 'damaged') {
        throw new Error(
          `Batch ${targetBatch.batchNumber} is marked damaged. Add a new active batch instead.`
        )
      }
      await db.batches.update(targetBatch.id, {
        quantity: targetBatch.quantity + magnitude,
        status: 'active',
        updatedAt: now,
      })
    } else {
      const batchNo =
        params.batchNumber?.trim() || `${product.sku.slice(0, 3)}-${Date.now().toString().slice(-4)}`
      const expDate = params.expiryDate || product.expiryDate
      const mfgDate = params.manufacturingDate || product.manufacturingDate
      const existingBatches = await db.batches.where('productId').equals(product.id).toArray()
      const matched = findMatchingBatch(existingBatches, {
        batchNumber: batchNo,
        expiryDate: expDate,
        unitCost: effectiveUnitCost,
      })

      if (matched) {
        targetBatch = matched
        await db.batches.update(matched.id, {
          quantity: matched.quantity + magnitude,
          initialQuantity: matched.initialQuantity + magnitude,
          status: isExpiredDate(matched.expiryDate) ? 'expired' : 'active',
          updatedAt: now,
        })
      } else {
        targetBatch = {
          id: uid('batch'),
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          manufacturer: product.manufacturer,
          batchNumber: batchNo,
          shelfLocation: params.shelfLocation || product.shelfLocation,
          manufacturingDate: mfgDate,
          expiryDate: expDate,
          quantity: magnitude,
          initialQuantity: magnitude,
          purchasePrice: effectiveUnitCost,
          sellingPrice:
            params.sellingPrice !== undefined && params.sellingPrice >= 0
              ? roundBdt(params.sellingPrice)
              : product.sellingPrice,
          mrp:
            params.mrp !== undefined && params.mrp >= 0
              ? roundBdt(params.mrp)
              : product.mrp,
          status: isExpiredDate(expDate) ? 'expired' : 'active',
          createdAt: now,
          updatedAt: now,
        }
        await db.batches.add(targetBatch)
      }
    }
  } else {
    // Outbound: deduct from specific batch or FEFO active batches (strict negative-stock prevention)
    if (targetBatch) {
      if (targetBatch.quantity < magnitude) {
        throw new Error(
          `Batch ${targetBatch.batchNumber} only has ${targetBatch.quantity} units available. Negative batch stock is not allowed.`
        )
      }
      const nextQty = targetBatch.quantity - magnitude
      await db.batches.update(targetBatch.id, {
        quantity: nextQty,
        status:
          params.type === 'damaged' && nextQty === 0
            ? 'damaged'
            : params.type === 'expired' && nextQty === 0
              ? 'expired'
              : nextQty === 0
                ? 'depleted'
                : targetBatch.status,
        updatedAt: now,
      })
    } else {
      const batches = (await db.batches.where('productId').equals(product.id).toArray())
        .filter((b) => b.quantity > 0 && b.status !== 'damaged')
        .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))

      const totalBatchAvail = batches.reduce((s, b) => s + b.quantity, 0)
      if (totalBatchAvail < magnitude) {
        throw new Error(
          `Not enough batch quantity for ${product.name}. Available: ${totalBatchAvail}, requested: ${magnitude}.`
        )
      }

      let remaining = magnitude
      for (const b of batches) {
        if (remaining <= 0) break
        const take = Math.min(b.quantity, remaining)
        const nextQty = b.quantity - take
        await db.batches.update(b.id, {
          quantity: nextQty,
          status: nextQty === 0 ? (params.type === 'damaged' ? 'damaged' : 'depleted') : b.status,
          updatedAt: now,
        })
        if (!targetBatch) targetBatch = b
        remaining -= take
      }
    }
  }

  await syncProductFromBatches(product.id)
  const updatedProduct = await repositories.products.getById(product.id)

  const movementUnitCost = targetBatch?.purchasePrice ?? effectiveUnitCost
  await db.stockMovements.add({
    id: uid('mov'),
    productId: product.id,
    productName: product.name,
    sku: product.sku,
    batchId: targetBatch?.id,
    batchNumber: targetBatch?.batchNumber,
    type: params.type,
    quantityChange: delta,
    previousStock,
    newStock: updatedProduct?.stock ?? Math.max(0, previousStock + delta),
    unitCost: movementUnitCost,
    totalValue: roundBdt(magnitude * movementUnitCost),
    referenceType: 'adjustment',
    referenceNo: params.type.toUpperCase(),
    reason: params.reason,
    performedBy: actor.name,
    createdAt: now,
  })

  await logActivity(
    'Inventory',
    `Stock ${params.type.replace('_', ' ')}`,
    `${product.name}${targetBatch ? ` [Batch ${targetBatch.batchNumber}]` : ''}: ${delta > 0 ? '+' : ''}${delta} ${product.unit} (${params.reason})`
  )
  await refreshSystemNotifications()
}

/**
 * Updates a batch's operational status (e.g., Active <-> Inactive, Quarantine Damaged/Expired)
 * while strictly blocking expired batches from being restored to active sellable status.
 */
export async function updateBatchStatus(
  batchId: string,
  nextStatus: Batch['status'],
  reason?: string
): Promise<Batch> {
  await assertActorPermission('inventory.manage')
  const batch = await repositories.batches.getById(batchId)
  if (!batch) throw new Error('Batch not found.')

  if (
    nextStatus === 'active' &&
    (isExpiredDate(batch.expiryDate) || batch.status === 'expired')
  ) {
    throw new Error(
      `Batch ${batch.batchNumber} is expired and cannot be restored as active sellable stock.`
    )
  }
  if (nextStatus === 'active' && batch.quantity <= 0) {
    throw new Error(`Batch ${batch.batchNumber} has 0 remaining quantity and cannot be activated.`)
  }

  const now = new Date().toISOString()
  await db.batches.update(batch.id, {
    status: nextStatus,
    updatedAt: now,
  })
  await syncProductFromBatches(batch.productId)
  await logActivity(
    'Inventory',
    'Batch Status Updated',
    `Batch ${batch.batchNumber} (${batch.productName}) status changed ${batch.status} → ${nextStatus}${reason ? `: ${reason}` : ''}`
  )
  await refreshSystemNotifications()
  return (await repositories.batches.getById(batch.id)) ?? { ...batch, status: nextStatus }
}

/**
 * Computes strict FEFO batch allocation for a product without mutating state.
 * Excludes expired, damaged, inactive, and depleted batches; preserves actual batch purchase costs.
 */
export async function computeFefoAllocation(
  productId: string,
  requestedQty: number,
  blockExpired = true
): Promise<{
  allocations: BatchAllocation[]
  availableSellable: number
}> {
  const product = await repositories.products.getById(productId)
  if (!product) throw new Error('Product not found.')
  if (product.isService) {
    return {
      allocations: [
        {
          batchId: 'service',
          batchNumber: product.batchNumber || 'SVC',
          expiryDate: product.expiryDate,
          quantity: requestedQty,
          purchasePrice: product.purchasePrice,
          sellingPrice: product.sellingPrice,
          returnedQuantity: 0,
        },
      ],
      availableSellable: 999999,
    }
  }

  const allBatches = await db.batches.where('productId').equals(productId).toArray()
  return allocateFefoBatches({
    productName: product.name,
    batches: allBatches,
    requestedQty,
    blockExpired,
  })
}

function parseTrailingSequence(code: string): number {
  const match = code.match(/(\d+)$/)
  if (!match) return 0
  const parsed = Number.parseInt(match[1], 10)
  return Number.isFinite(parsed) ? parsed : 0
}

/* ============================================================================
 * POS CHECKOUT & SALES SERVICES
 * ========================================================================== */

export interface CheckoutPayload {
  customerId: string
  patientId?: string | null
  prescriptionId?: string | null
  doctorId?: string | null
  prescriptionRef?: string
  doctorName?: string
  counterId?: string
  counterName?: string
  items: { productId: string; quantity: number; itemDiscountAmount?: number }[]
  discountType: 'fixed' | 'percent'
  discountValue: number
  insuranceProvider?: string
  insuranceAmount: number
  deliveryCharge: number
  vatRate: number
  paymentMethod: PaymentMethod
  paidAmount: number
  splitPayments?: SplitPaymentEntry[]
  transactionRef?: string
  notes?: string
}

export async function completePosCheckout(
  payload: CheckoutPayload
): Promise<{ sale: Sale; items: SaleItem[] }> {
  await assertActorPermission('pos.access')
  const hasAnyDiscount =
    payload.discountValue > 0 ||
    payload.items.some((i) => (i.itemDiscountAmount ?? 0) > 0)
  if (hasAnyDiscount) {
    await assertActorPermission('pos.discount')
  }
  if (!payload.items.length) {
    throw new Error('Cart is empty. Add at least one product to checkout.')
  }

  const [settings, customer, patient, doctor, actor] = await Promise.all([
    repositories.settings.getById('app_settings'),
    repositories.customers.getById(payload.customerId),
    payload.patientId ? repositories.patients.getById(payload.patientId) : Promise.resolve(undefined),
    payload.doctorId ? repositories.doctors.getById(payload.doctorId) : Promise.resolve(undefined),
    getActiveActor(),
  ])

  const blockExpired = settings?.inventory.blockExpiredSales ?? true
  const invoicePrefix = settings?.store.invoicePrefix || 'INV'
  const now = new Date().toISOString()
  const year = new Date().getFullYear()
  const saleId = uid('sale')

  // Validate stock & pre-compute FEFO allocations with per-batch purchase/selling prices
  const preparedLines: {
    product: Product
    quantity: number
    itemDiscountAmount: number
    allocations: BatchAllocation[]
    weightedBatchCost: number
  }[] = []

  if (payload.discountValue < 0) {
    throw new Error('Invoice discount cannot be negative.')
  }

  for (const item of payload.items) {
    const product = await repositories.products.getById(item.productId)
    if (!product) throw new Error('One of the cart products no longer exists.')
    if (item.quantity <= 0) throw new Error(`Invalid quantity for ${product.name}.`)
    if (item.itemDiscountAmount !== undefined && item.itemDiscountAmount < 0) {
      throw new Error(`Item discount for ${product.name} cannot be negative.`)
    }

    const { allocations } = await computeFefoAllocation(product.id, item.quantity, blockExpired)
    const weightedBatchCost = calculateWeightedBatchUnitCost(allocations, product.purchasePrice)
    const lineGross = roundBdt(product.sellingPrice * item.quantity)
    const safeItemDiscount = roundBdt(Math.min(lineGross, Math.max(0, item.itemDiscountAmount ?? 0)))
    preparedLines.push({
      product,
      quantity: item.quantity,
      itemDiscountAmount: safeItemDiscount,
      allocations,
      weightedBatchCost,
    })
  }

  const totals = calculateSaleTotals({
    lines: preparedLines.map((l) => ({
      quantity: l.quantity,
      unitPrice: l.product.sellingPrice,
      itemDiscountAmount: l.itemDiscountAmount,
    })),
    discountType: payload.discountType,
    discountValue: payload.discountValue,
    insuranceAmount: payload.insuranceAmount,
    deliveryCharge: payload.deliveryCharge,
    vatRate: payload.vatRate,
    paidAmount: payload.paidAmount,
  })

  if (totals.dueAmount > 0 && customer?.isDefaultWalkIn) {
    throw new Error(
      'Walk-in customers cannot carry a due balance. Collect full payment or select a registered customer.'
    )
  }

  const paymentStatus =
    totals.dueAmount <= 0 ? 'paid' : totals.effectivePaid > 0 ? 'partial' : 'due'

  let finalizedSale!: Sale
  let finalizedItems!: SaleItem[]

  await db.transaction(
    'rw',
    [db.sales, db.saleItems, db.batches, db.products, db.stockMovements, db.customers, db.payments, db.settings],
    async () => {
      // Allocate persistent monotonic invoice sequence atomically (never collides on delete/cancel)
      const currentSettings = await db.settings.get('app_settings')
      const existingSales = await db.sales.toArray()
      const maxExistingSeq = existingSales.reduce(
        (max, s) => Math.max(max, parseTrailingSequence(s.invoiceNumber)),
        1000
      )
      const storedSeq = currentSettings?.sequences?.lastInvoiceSeq ?? 1000
      const nextInvoiceSeq = Math.max(maxExistingSeq, storedSeq) + 1
      const invoiceNumber = `${invoicePrefix}-${year}-${String(nextInvoiceSeq).padStart(4, '0')}`

      if (currentSettings) {
        await db.settings.update('app_settings', {
          sequences: {
            ...(currentSettings.sequences ?? {}),
            lastInvoiceSeq: nextInvoiceSeq,
          },
          updatedAt: now,
        })
      }

      const sale: Sale = {
        id: saleId,
        invoiceNumber,
        customerId: customer?.id || 'cust-walkin',
        customerName: customer?.name || 'Walk-in Customer',
        customerPhone: customer?.phone,
        patientId: patient?.id || undefined,
        patientName: patient?.name || undefined,
        prescriptionId: payload.prescriptionId || undefined,
        prescriptionRef: payload.prescriptionRef?.trim() || undefined,
        doctorId: doctor?.id || payload.doctorId || undefined,
        doctorName: payload.doctorName?.trim() || doctor?.name || undefined,
        counterId: payload.counterId || undefined,
        counterName: payload.counterName || undefined,
        itemsCount: payload.items.reduce((sum, i) => sum + i.quantity, 0),
        subtotal: totals.subtotal,
        discountType: payload.discountType,
        discountValue: payload.discountValue,
        discountAmount: totals.totalDiscountAmount,
        insuranceProvider: payload.insuranceProvider?.trim() || undefined,
        insuranceAmount: totals.insuranceAmount,
        deliveryCharge: totals.deliveryCharge,
        vatRate: totals.vatRate,
        vatAmount: totals.vatAmount,
        grandTotal: totals.grandTotal,
        paidAmount: totals.effectivePaid,
        dueAmount: totals.dueAmount,
        changeAmount: totals.changeAmount,
        paymentMethod: payload.paymentMethod,
        splitPayments: payload.splitPayments,
        transactionRef: payload.transactionRef?.trim() || undefined,
        paymentStatus,
        status: 'completed',
        deliveryStatus: totals.deliveryCharge > 0 ? 'pending' : 'delivered',
        returnedSubtotal: 0,
        returnedVatAmount: 0,
        returnedTotal: 0,
        notes: payload.notes?.trim() || undefined,
        cashierId: actor.id,
        cashierName: actor.name,
        createdAt: now,
      }

      const saleItems: SaleItem[] = preparedLines.map(
        ({ product, quantity, itemDiscountAmount, allocations, weightedBatchCost }) => {
          const lineGross = roundBdt(product.sellingPrice * quantity)
          const netLine = roundBdt(Math.max(0, lineGross - itemDiscountAmount))
          const lineVat = roundBdt((netLine * totals.vatRate) / 100)
          return {
            id: uid('si'),
            saleId,
            productId: product.id,
            productName: product.name,
            genericName: product.genericName,
            sku: product.sku,
            unit: product.unit,
            quantity,
            unitPrice: product.sellingPrice,
            purchasePrice: weightedBatchCost,
            discountAmount: itemDiscountAmount,
            vatRate: totals.vatRate,
            vatAmount: lineVat,
            lineTotal: netLine,
            batchAllocations: allocations,
            returnedQuantity: 0,
            deliveredQuantity: totals.deliveryCharge > 0 ? 0 : quantity,
          }
        }
      )

      await db.sales.add(sale)
      await db.saleItems.bulkAdd(saleItems)

      // Deduct stock per FEFO batch allocation and record batch-accurate cost in movements
      for (const { product, quantity, allocations, weightedBatchCost } of preparedLines) {
        if (product.isService) continue
        const prevStock = product.stock
        for (const alloc of allocations) {
          const batch = await db.batches.get(alloc.batchId)
          if (!batch) continue
          const nextQty = Math.max(0, batch.quantity - alloc.quantity)
          await db.batches.update(batch.id, {
            quantity: nextQty,
            status: nextQty === 0 ? 'depleted' : 'active',
            updatedAt: now,
          })
        }
        const nextStock = Math.max(0, prevStock - quantity)
        const totalBatchCogs = allocations.reduce(
          (sum, a) => roundBdt(sum + a.quantity * (a.purchasePrice ?? weightedBatchCost)),
          0
        )
        await db.stockMovements.add({
          id: uid('mov'),
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          batchId: allocations[0]?.batchId,
          batchNumber: allocations.map((a) => a.batchNumber).join(', '),
          type: 'sale',
          quantityChange: -quantity,
          previousStock: prevStock,
          newStock: nextStock,
          unitCost: weightedBatchCost,
          totalValue: totalBatchCogs,
          referenceType: 'sale',
          referenceId: saleId,
          referenceNo: invoiceNumber,
          reason: `POS Sale ${invoiceNumber}`,
          performedBy: actor.name,
          createdAt: now,
        })
      }

      // Update customer ledger & stats
      if (customer) {
        await db.customers.update(customer.id, {
          outstandingBalance: roundBdt(customer.outstandingBalance + totals.dueAmount),
          totalPurchases: roundBdt(customer.totalPurchases + totals.grandTotal),
          totalOrders: customer.totalOrders + 1,
          updatedAt: now,
        })
      }

      // Record payment entry/entries
      const existingPayCount = await db.payments.count()
      if (payload.paymentMethod === 'split' && payload.splitPayments?.length) {
        let idx = 1
        for (const sp of payload.splitPayments) {
          if (sp.amount <= 0) continue
          await db.payments.add({
            id: uid('pay'),
            paymentNumber: `PAY-${year}-${String(existingPayCount + idx).padStart(4, '0')}`,
            entityType: 'sale',
            entityId: sale.customerId,
            entityName: sale.customerName,
            referenceId: saleId,
            referenceNo: invoiceNumber,
            direction: 'in',
            amount: roundBdt(sp.amount),
            method: sp.method,
            transactionRef: sp.transactionRef,
            notes: `Split payment for ${invoiceNumber}`,
            recordedBy: actor.name,
            createdAt: now,
          })
          idx++
        }
      } else if (totals.effectivePaid > 0) {
        await db.payments.add({
          id: uid('pay'),
          paymentNumber: `PAY-${year}-${String(existingPayCount + 1).padStart(4, '0')}`,
          entityType: 'sale',
          entityId: sale.customerId,
          entityName: sale.customerName,
          referenceId: saleId,
          referenceNo: invoiceNumber,
          direction: 'in',
          amount: totals.effectivePaid,
          method: payload.paymentMethod,
          transactionRef: payload.transactionRef,
          notes: `POS Payment for ${invoiceNumber}`,
          recordedBy: actor.name,
          createdAt: now,
        })
      }

      finalizedSale = sale
      finalizedItems = saleItems
    }
  )

  for (const { product } of preparedLines) {
    if (!product.isService) {
      await syncProductFromBatches(product.id)
    }
  }

  await logActivity(
    'POS',
    'Completed Sale',
    `Invoice ${finalizedSale.invoiceNumber} for ${finalizedSale.customerName} — Total ৳ ${finalizedSale.grandTotal.toFixed(2)} (${finalizedSale.paymentMethod})`
  )

  // Award loyalty points automatically for registered (non-walk-in) customers
  const saleCustomer = await repositories.customers.getById(finalizedSale.customerId)
  if (saleCustomer && !saleCustomer.isDefaultWalkIn) {
    const earnedPts = calculateLoyaltyPointsEarned(finalizedSale.grandTotal)
    if (earnedPts > 0) {
      await adjustCustomerLoyaltyPoints({
        customerId: saleCustomer.id,
        type: 'earn',
        points: earnedPts,
        referenceId: finalizedSale.id,
        referenceNo: finalizedSale.invoiceNumber,
        notes: `Earned from invoice ${finalizedSale.invoiceNumber}`,
      })
    }
  }

  await refreshSystemNotifications()

  return { sale: finalizedSale, items: finalizedItems }
}

/**
 * Updates Sales Delivery tracking & dispatches partial or full item deliveries
 * without EVER mutating invoice financial totals, discounts, VAT, or payment history.
 */
export async function updateSaleDelivery(params: {
  saleId: string
  deliveryAddress?: string
  deliveryDate?: string
  deliveryNotes?: string
  deliveryAssignedTo?: string
  requestedStatus?: DeliveryStatus
  dispatchLines?: { saleItemId: string; quantityToDeliver: number }[]
}): Promise<Sale> {
  await assertActorPermission('pos.access')
  const sale = await repositories.sales.getById(params.saleId)
  if (!sale) throw new Error('Sale invoice not found.')

  const saleItems = await db.saleItems.where('saleId').equals(params.saleId).toArray()
  const validated = validateDeliveryDispatch({
    sale,
    saleItems,
    dispatchLines: params.dispatchLines ?? [],
    requestedStatus: params.requestedStatus,
  })

  const actor = await getActiveActor()
  const now = new Date().toISOString()

  const historyEntry: DeliveryHistoryEntry = {
    id: uid('dlv'),
    status: validated.nextStatus,
    deliveredAt: now,
    assignedPerson: params.deliveryAssignedTo?.trim() || sale.deliveryAssignedTo,
    address: params.deliveryAddress?.trim() || sale.deliveryAddress,
    notes: params.deliveryNotes?.trim() || undefined,
    items:
      validated.updates.length > 0
        ? validated.updates.map((u) => ({
            saleItemId: u.saleItemId,
            productName: u.productName,
            quantityDelivered: u.quantityDeliveredNow,
          }))
        : undefined,
    recordedBy: actor.name,
  }

  const nextHistory = [historyEntry, ...(sale.deliveryHistory ?? [])]

  await db.transaction('rw', [db.sales, db.saleItems], async () => {
    for (const u of validated.updates) {
      await db.saleItems.update(u.saleItemId, {
        deliveredQuantity: u.nextDeliveredTotal,
      })
    }

    // Strictly update ONLY delivery metadata — never touch subtotal, discount, VAT, grandTotal, or paidAmount
    await db.sales.update(sale.id, {
      deliveryStatus: validated.nextStatus,
      deliveryAddress:
        params.deliveryAddress !== undefined ? params.deliveryAddress.trim() : sale.deliveryAddress,
      deliveryDate: params.deliveryDate || sale.deliveryDate || now.slice(0, 10),
      deliveryNotes:
        params.deliveryNotes !== undefined ? params.deliveryNotes.trim() : sale.deliveryNotes,
      deliveryAssignedTo:
        params.deliveryAssignedTo !== undefined
          ? params.deliveryAssignedTo.trim()
          : sale.deliveryAssignedTo,
      deliveryHistory: nextHistory,
    })
  })

  await logActivity(
    'Delivery',
    `Delivery ${validated.nextStatus.replace('_', ' ')}`,
    `Invoice ${sale.invoiceNumber} (${sale.customerName}) — Dispatched ${validated.totalDeliveredNow} unit(s), status: ${validated.nextStatus}${params.deliveryAssignedTo ? `, rider: ${params.deliveryAssignedTo}` : ''}`
  )

  return (await repositories.sales.getById(sale.id)) ?? sale
}

export async function processSaleReturn(params: {
  saleId: string
  items: { saleItemId: string; quantity: number }[]
  refundMethod: Exclude<PaymentMethod, 'split'>
  reason: string
}): Promise<ReturnRecord> {
  await assertActorPermission('sales.return')
  const sale = await repositories.sales.getById(params.saleId)
  if (!sale) throw new Error('Sale invoice not found.')
  if (sale.status === 'cancelled') throw new Error('Cannot process a return for a cancelled invoice.')

  const saleItems = await db.saleItems.where('saleId').equals(params.saleId).toArray()
  const actor = await getActiveActor()
  const now = new Date().toISOString()

  const validLines = params.items.filter((i) => i.quantity > 0)
  if (!validLines.length) throw new Error('Select at least one item quantity to return.')

  let totalRefundSubtotal = 0
  let totalRefundVat = 0
  let totalDiscountProrated = 0
  let totalRefund = 0
  const returnItems: ReturnRecord['items'] = []
  const affectedProductIds = new Set<string>()
  const plannedLines: {
    saleItem: SaleItem
    quantity: number
    restockPlan: ReturnType<typeof computeMultiBatchRestockPlan>
  }[] = []

  for (const req of validLines) {
    const si = saleItems.find((x) => x.id === req.saleItemId)
    if (!si) continue
    const returnable = si.quantity - si.returnedQuantity
    if (req.quantity > returnable) {
      throw new Error(`Cannot return more than ${returnable} units of ${si.productName}.`)
    }

    const breakdown = calculateReturnLineBreakdown(sale, si, req.quantity)
    const restockPlan = computeMultiBatchRestockPlan(si.batchAllocations, req.quantity)

    totalRefundSubtotal = roundBdt(totalRefundSubtotal + breakdown.netSubtotalRefund)
    totalRefundVat = roundBdt(totalRefundVat + breakdown.vatRefund)
    totalDiscountProrated = roundBdt(totalDiscountProrated + breakdown.totalDiscountProrated)
    totalRefund = roundBdt(totalRefund + breakdown.totalRefund)

    returnItems.push({
      productId: si.productId,
      productName: si.productName,
      sku: si.sku,
      batchNumber: restockPlan.restocks.map((r) => r.batchNumber).join(', ') || si.batchAllocations[0]?.batchNumber,
      quantity: req.quantity,
      unitAmount: si.unitPrice,
      lineTotal: breakdown.totalRefund,
      subtotalAmount: breakdown.netSubtotalRefund,
      vatAmount: breakdown.vatRefund,
      discountProrated: breakdown.totalDiscountProrated,
      restockedBatches: restockPlan.restocks.map((r) => ({
        batchId: r.batchId,
        batchNumber: r.batchNumber,
        quantity: r.quantity,
      })),
    })
    plannedLines.push({ saleItem: si, quantity: req.quantity, restockPlan })
    affectedProductIds.add(si.productId)
  }

  if (!plannedLines.length) {
    throw new Error('No matching sale line items found to return.')
  }

  const existingRetCount = await repositories.returns.count()
  const returnRecord: ReturnRecord = {
    id: uid('ret'),
    returnNumber: `SRT-${new Date().getFullYear()}-${String(existingRetCount + 1).padStart(4, '0')}`,
    returnType: 'sale_return',
    referenceId: sale.id,
    referenceNo: sale.invoiceNumber,
    partyId: sale.customerId,
    partyName: sale.customerName,
    items: returnItems,
    subtotalAmount: totalRefundSubtotal,
    vatAmount: totalRefundVat,
    discountProrated: totalDiscountProrated,
    totalAmount: totalRefund,
    refundMethod: params.refundMethod,
    reason: params.reason || 'Customer sales return',
    processedBy: actor.name,
    createdAt: now,
  }

  let loyaltyPointsReversed = 0

  await db.transaction(
    'rw',
    [
      db.returns,
      db.sales,
      db.saleItems,
      db.batches,
      db.products,
      db.stockMovements,
      db.customers,
      db.payments,
      db.loyaltyTransactions,
    ],
    async () => {
      await db.returns.add(returnRecord)

      for (const { saleItem: si, quantity, restockPlan } of plannedLines) {
        await db.saleItems.update(si.id, {
          returnedQuantity: si.returnedQuantity + quantity,
          batchAllocations: restockPlan.updatedAllocations,
        })

        const prod = await db.products.get(si.productId)
        if (prod && !prod.isService) {
          let runningStock = prod.stock
          for (const restock of restockPlan.restocks) {
            if (restock.batchId === 'service' || restock.quantity <= 0) continue
            const batch = await db.batches.get(restock.batchId)
            const unitCost = batch?.purchasePrice ?? restock.purchasePrice ?? si.purchasePrice
            if (batch) {
              await db.batches.update(batch.id, {
                quantity: batch.quantity + restock.quantity,
                status: isExpiredDate(batch.expiryDate) ? 'expired' : 'active',
                updatedAt: now,
              })
            }
            const nextRunningStock = runningStock + restock.quantity
            await db.stockMovements.add({
              id: uid('mov'),
              productId: prod.id,
              productName: prod.name,
              sku: prod.sku,
              batchId: batch?.id ?? restock.batchId,
              batchNumber: batch?.batchNumber ?? restock.batchNumber,
              type: 'sale_return',
              quantityChange: restock.quantity,
              previousStock: runningStock,
              newStock: nextRunningStock,
              unitCost,
              totalValue: roundBdt(restock.quantity * unitCost),
              referenceType: 'return',
              referenceId: returnRecord.id,
              referenceNo: returnRecord.returnNumber,
              reason: `Sales Return (${sale.invoiceNumber}): ${params.reason}`,
              performedBy: actor.name,
              createdAt: now,
            })
            runningStock = nextRunningStock
          }
        }
      }

      const refreshedItems = await db.saleItems.where('saleId').equals(sale.id).toArray()
      const allReturned = refreshedItems.every((i) => i.returnedQuantity >= i.quantity)
      await db.sales.update(sale.id, {
        status: allReturned ? 'returned' : 'partial_return',
        paymentStatus: allReturned ? 'refunded' : sale.paymentStatus,
        returnedSubtotal: roundBdt((sale.returnedSubtotal ?? 0) + totalRefundSubtotal),
        returnedVatAmount: roundBdt((sale.returnedVatAmount ?? 0) + totalRefundVat),
        returnedTotal: roundBdt((sale.returnedTotal ?? 0) + totalRefund),
      })

      const cust = await db.customers.get(sale.customerId)
      if (cust) {
        const creditApplied = cust.outstandingBalance > 0 ? Math.min(cust.outstandingBalance, totalRefund) : 0
        const saleLoyaltyTxns = await db.loyaltyTransactions
          .where('referenceId')
          .equals(sale.id)
          .toArray()
        const loyaltyReversal = calculateLoyaltyPointsToReverse({
          saleId: sale.id,
          saleGrandTotal: sale.grandTotal,
          priorReturnedTotal: sale.returnedTotal ?? 0,
          currentReturnTotal: totalRefund,
          isFullReturn: allReturned,
          isDefaultWalkIn: cust.isDefaultWalkIn,
          customerCurrentBalance: cust.loyaltyPoints ?? 0,
          loyaltyTransactions: saleLoyaltyTxns,
        })

        const customerPatch: Partial<Customer> = {
          outstandingBalance: roundBdt(Math.max(0, cust.outstandingBalance - creditApplied)),
          totalPurchases: roundBdt(Math.max(0, cust.totalPurchases - totalRefund)),
          updatedAt: now,
        }
        if (loyaltyReversal.pointsToReverse > 0) {
          customerPatch.loyaltyPoints = loyaltyReversal.nextCustomerBalance
          loyaltyPointsReversed = loyaltyReversal.pointsToReverse
          await db.loyaltyTransactions.add({
            id: uid('loy'),
            customerId: cust.id,
            customerName: cust.name,
            type: 'return_reversal',
            points: -loyaltyReversal.pointsToReverse,
            balanceAfter: loyaltyReversal.nextCustomerBalance,
            referenceId: sale.id,
            referenceNo: returnRecord.returnNumber,
            notes: `Loyalty reversal for ${returnRecord.returnNumber} (${sale.invoiceNumber})`,
            recordedBy: actor.name,
            createdAt: now,
          })
        }
        await db.customers.update(cust.id, customerPatch)
      }

      const payCount = await db.payments.count()
      await db.payments.add({
        id: uid('pay'),
        paymentNumber: `REF-${new Date().getFullYear()}-${String(payCount + 1).padStart(4, '0')}`,
        entityType: 'refund',
        entityId: sale.customerId,
        entityName: sale.customerName,
        referenceId: sale.id,
        referenceNo: returnRecord.returnNumber,
        direction: 'out',
        amount: totalRefund,
        method: params.refundMethod,
        notes: `Refund for ${sale.invoiceNumber}: ${params.reason}`,
        recordedBy: actor.name,
        createdAt: now,
      })
    }
  )

  for (const pid of affectedProductIds) {
    await syncProductFromBatches(pid)
  }

  await logActivity(
    'Sales',
    'Processed Sales Return',
    `${returnRecord.returnNumber} for ${sale.invoiceNumber} — ৳ ${totalRefund.toFixed(2)} (Net ৳ ${totalRefundSubtotal.toFixed(2)} + VAT ৳ ${totalRefundVat.toFixed(2)})${loyaltyPointsReversed > 0 ? ` • Reversed ${loyaltyPointsReversed} loyalty pts` : ''}`
  )
  await refreshSystemNotifications()
  return returnRecord
}

/* ============================================================================
 * DRAFT SALES
 * ========================================================================== */

export async function saveDraftSale(draft: Omit<DraftSale, 'id' | 'createdAt' | 'updatedAt'>): Promise<DraftSale> {
  await assertActorPermission('pos.access')
  const now = new Date().toISOString()
  const record: DraftSale = {
    ...draft,
    id: uid('draft'),
    createdAt: now,
    updatedAt: now,
  }
  await repositories.draftSales.create(record)
  return record
}

export async function deleteDraftSale(id: string): Promise<void> {
  await assertActorPermission('pos.access')
  await repositories.draftSales.delete(id)
}

/* ============================================================================
 * PURCHASE MANAGEMENT (WITH DUPLICATE RECEIVE PROTECTION)
 * ========================================================================== */

export interface CreatePurchasePayload {
  supplierId: string
  supplierInvoiceNo: string
  purchaseDate: string
  items: {
    productId: string
    batchNumber: string
    manufacturingDate: string
    expiryDate: string
    quantity: number
    unitCost: number
    sellingPrice: number
  }[]
  discountAmount: number
  vatAmount: number
  shippingCost: number
  paidAmount: number
  paymentMethod: Exclude<PaymentMethod, 'split'>
  receiveImmediately: boolean
  initialStatus?: 'draft' | 'ordered' | 'pending'
  sourceRequiredItemIds?: string[]
  notes?: string
}

export async function createPurchase(payload: CreatePurchasePayload): Promise<Purchase> {
  await assertActorPermission('purchases.manage')
  if (!payload.items.length) throw new Error('Add at least one item to the purchase order.')

  const [supplier, settings, actor, existingCount] = await Promise.all([
    repositories.suppliers.getById(payload.supplierId),
    repositories.settings.getById('app_settings'),
    getActiveActor(),
    repositories.purchases.count(),
  ])
  if (!supplier) throw new Error('Selected supplier not found.')

  const now = new Date().toISOString()
  const prefix = settings?.store.purchasePrefix || 'PUR'
  const year = new Date().getFullYear()
  const purchaseNumber = `${prefix}-${year}-${String(existingCount + 1).padStart(4, '0')}`
  const purchaseId = uid('pur')

  let subtotal = 0
  const purchaseItems: PurchaseItem[] = []
  for (const item of payload.items) {
    const product = await repositories.products.getById(item.productId)
    if (!product) throw new Error('Product in purchase order not found.')
    if (item.quantity <= 0) throw new Error(`Quantity must be positive for ${product.name}.`)
    const lineTotal = roundBdt(item.quantity * item.unitCost)
    subtotal = roundBdt(subtotal + lineTotal)
    purchaseItems.push({
      id: uid('pi'),
      purchaseId,
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      batchNumber: item.batchNumber.trim(),
      manufacturingDate: item.manufacturingDate,
      expiryDate: item.expiryDate,
      quantity: item.quantity,
      receivedQuantity: 0,
      damagedQuantity: 0,
      unitCost: roundBdt(item.unitCost),
      sellingPrice: roundBdt(item.sellingPrice),
      discountAmount: 0,
      vatAmount: 0,
      lineTotal,
      returnedQuantity: 0,
    })
  }

  const grandTotal = roundBdt(
    Math.max(0, subtotal - payload.discountAmount + payload.vatAmount + payload.shippingCost)
  )
  const paidAmount = roundBdt(Math.min(grandTotal, Math.max(0, payload.paidAmount)))
  const dueAmount = roundBdt(Math.max(0, grandTotal - paidAmount))
  const paymentStatus = dueAmount <= 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'due'
  const initialStatus = payload.receiveImmediately
    ? 'ordered'
    : (payload.initialStatus ?? 'ordered')

  const purchase: Purchase = {
    id: purchaseId,
    purchaseNumber,
    supplierInvoiceNo: payload.supplierInvoiceNo.trim() || purchaseNumber,
    supplierId: supplier.id,
    supplierName: supplier.name,
    purchaseDate: payload.purchaseDate,
    itemsCount: purchaseItems.reduce((sum, i) => sum + i.quantity, 0),
    subtotal,
    discountAmount: roundBdt(payload.discountAmount),
    vatAmount: roundBdt(payload.vatAmount),
    shippingCost: roundBdt(payload.shippingCost),
    grandTotal,
    paidAmount,
    dueAmount,
    paymentMethod: payload.paymentMethod,
    paymentStatus,
    stockReceived: false,
    grnCount: 0,
    sourceRequiredItemIds: payload.sourceRequiredItemIds,
    status: initialStatus,
    notes: payload.notes?.trim() || undefined,
    createdBy: actor.name,
    createdAt: now,
  }

  await db.transaction(
    'rw',
    [db.purchases, db.purchaseItems, db.suppliers, db.payments],
    async () => {
      await db.purchases.add(purchase)
      await db.purchaseItems.bulkAdd(purchaseItems)
      await db.suppliers.update(supplier.id, {
        outstandingDue: roundBdt(supplier.outstandingDue + dueAmount),
        totalSupplied: roundBdt(supplier.totalSupplied + grandTotal),
        totalOrders: supplier.totalOrders + 1,
        updatedAt: now,
      })
      if (paidAmount > 0) {
        const payCount = await db.payments.count()
        await db.payments.add({
          id: uid('pay'),
          paymentNumber: `PAY-${year}-${String(payCount + 1).padStart(4, '0')}`,
          entityType: 'purchase',
          entityId: supplier.id,
          entityName: supplier.name,
          referenceId: purchaseId,
          referenceNo: purchaseNumber,
          direction: 'out',
          amount: paidAmount,
          method: payload.paymentMethod,
          notes: `Purchase payment for ${purchaseNumber}`,
          recordedBy: actor.name,
          createdAt: now,
        })
      }
    }
  )

  if (payload.receiveImmediately) {
    await receivePurchaseStock(purchaseId)
  }

  await logActivity(
    'Purchases',
    initialStatus === 'draft' ? 'Created Draft Purchase Order' : 'Created Purchase Order',
    `${purchaseNumber} (${initialStatus}) from ${supplier.name} — Total ৳ ${grandTotal.toFixed(2)}`
  )
  return (await repositories.purchases.getById(purchaseId)) ?? purchase
}

export async function confirmDraftPurchaseOrder(purchaseId: string): Promise<Purchase> {
  await assertActorPermission('purchases.manage')
  const purchase = await repositories.purchases.getById(purchaseId)
  if (!purchase) throw new Error('Purchase order not found.')
  if (purchase.status !== 'draft') {
    throw new Error(`Purchase order ${purchase.purchaseNumber} is not in draft status.`)
  }
  await db.purchases.update(purchaseId, { status: 'ordered' })
  await logActivity(
    'Purchases',
    'Confirmed Purchase Order',
    `Promoted ${purchase.purchaseNumber} from draft to ordered`
  )
  return (await repositories.purchases.getById(purchaseId)) ?? { ...purchase, status: 'ordered' }
}

/**
 * Records a Goods Received Note (GRN) supporting full or partial receiving against a Purchase Order.
 * - Generates a unique monotonic GRN number (GRN-YYYY-XXXX)
 * - Blocks duplicate GRN submission via idempotencyKey and over-receipt checks
 * - Preserves historical batch TP costs via findMatchingBatch
 * - Quarantines damaged-on-arrival units in a 'damaged' batch so they NEVER enter sellable stock
 */
export async function createGoodsReceivedNote(params: {
  purchaseId: string
  receivedDate?: string
  supplierInvoiceNo?: string
  lines: GrnLineInput[]
  notes?: string
  idempotencyKey?: string
}): Promise<GoodsReceivedNote> {
  await assertActorPermission('purchases.manage')
  const purchase = await repositories.purchases.getById(params.purchaseId)
  if (!purchase) throw new Error('Purchase record not found.')

  const purchaseItems = await db.purchaseItems.where('purchaseId').equals(params.purchaseId).toArray()
  const validated = validateGrnReceiveLines({
    purchase,
    purchaseItems,
    lines: params.lines,
  })

  const actor = await getActiveActor()
  const now = new Date().toISOString()
  const receivedDate = params.receivedDate || now.slice(0, 10)
  const year = new Date().getFullYear()
  const affectedProductIds = new Set<string>()
  let createdGrn!: GoodsReceivedNote

  await db.transaction(
    'rw',
    [
      db.purchases,
      db.purchaseItems,
      db.goodsReceivedNotes,
      db.batches,
      db.products,
      db.stockMovements,
      db.settings,
    ],
    async () => {
      // Atomic duplicate GRN guard
      if (params.idempotencyKey) {
        const allExistingGrns = await db.goodsReceivedNotes
          .where('purchaseId')
          .equals(params.purchaseId)
          .toArray()
        const dup = allExistingGrns.find((g) => g.idempotencyKey === params.idempotencyKey)
        if (dup) {
          throw new Error(`Duplicate GRN submission blocked (${dup.grnNumber} already recorded).`)
        }
      }

      const freshPurchase = await db.purchases.get(params.purchaseId)
      if (!freshPurchase) throw new Error('Purchase record not found.')
      const freshItems = await db.purchaseItems.where('purchaseId').equals(params.purchaseId).toArray()

      // Re-validate inside atomic transaction to eliminate race-condition over-receipt
      const freshValidated = validateGrnReceiveLines({
        purchase: freshPurchase,
        purchaseItems: freshItems,
        lines: params.lines,
      })

      const [currentSettings, allGrns] = await Promise.all([
        db.settings.get('app_settings'),
        db.goodsReceivedNotes.toArray(),
      ])
      const { grnNumber, nextSeq } = formatNextGrnNumber(
        year,
        currentSettings?.sequences?.lastGrnSeq ?? 0,
        allGrns.map((g) => g.grnNumber)
      )
      if (currentSettings) {
        await db.settings.update('app_settings', {
          sequences: {
            ...currentSettings.sequences,
            lastGrnSeq: nextSeq,
          },
          updatedAt: now,
        })
      }

      const grnId = uid('grn')
      const grnLines: GrnLineItem[] = []

      for (const line of freshValidated.validatedLines) {
        const pi = line.purchaseItem
        const product = await db.products.get(pi.productId)
        if (!product || product.isService) continue

        let acceptedBatchId: string | undefined
        let damagedBatchId: string | undefined
        let runningStock = product.stock

        // 1. Accepted (sellable) quantity -> active FEFO batch preserving historical TP cost
        if (line.acceptedQuantity > 0) {
          const existingBatches = await db.batches.where('productId').equals(product.id).toArray()
          const matchingBatch = findMatchingBatch(existingBatches, {
            batchNumber: line.batchNumber,
            expiryDate: line.expiryDate,
            unitCost: line.unitCost,
          })

          if (matchingBatch) {
            acceptedBatchId = matchingBatch.id
            await db.batches.update(matchingBatch.id, {
              quantity: matchingBatch.quantity + line.acceptedQuantity,
              initialQuantity: matchingBatch.initialQuantity + line.acceptedQuantity,
              sellingPrice: line.sellingPrice,
              status: isExpiredDate(line.expiryDate) ? 'expired' : 'active',
              updatedAt: now,
            })
          } else {
            acceptedBatchId = uid('batch')
            await db.batches.add({
              id: acceptedBatchId,
              productId: product.id,
              productName: product.name,
              sku: product.sku,
              manufacturer: product.manufacturer,
              batchNumber: line.batchNumber,
              shelfLocation: product.shelfLocation,
              manufacturingDate: line.manufacturingDate,
              expiryDate: line.expiryDate,
              quantity: line.acceptedQuantity,
              initialQuantity: line.acceptedQuantity,
              purchasePrice: line.unitCost,
              sellingPrice: line.sellingPrice,
              mrp: product.mrp,
              supplierId: freshPurchase.supplierId,
              supplierName: freshPurchase.supplierName,
              purchaseId: freshPurchase.id,
              purchaseNumber: freshPurchase.purchaseNumber,
              status: isExpiredDate(line.expiryDate) ? 'expired' : 'active',
              createdAt: now,
              updatedAt: now,
            })
          }

          const nextRunning = runningStock + line.acceptedQuantity
          await db.stockMovements.add({
            id: uid('mov'),
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            batchId: acceptedBatchId,
            batchNumber: line.batchNumber,
            type: 'purchase',
            quantityChange: line.acceptedQuantity,
            previousStock: runningStock,
            newStock: nextRunning,
            unitCost: line.unitCost,
            totalValue: line.acceptedCostTotal,
            referenceType: 'purchase',
            referenceId: grnId,
            referenceNo: grnNumber,
            reason: `GRN ${grnNumber} (${freshPurchase.purchaseNumber}) from ${freshPurchase.supplierName}`,
            performedBy: actor.name,
            createdAt: now,
          })
          runningStock = nextRunning
        }

        // 2. Damaged-on-arrival quantity -> quarantined 'damaged' batch (NEVER enters sellable stock!)
        if (line.damagedQuantity > 0) {
          damagedBatchId = uid('batch')
          await db.batches.add({
            id: damagedBatchId,
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            manufacturer: product.manufacturer,
            batchNumber: `${line.batchNumber}-DMG`,
            shelfLocation: 'QUARANTINE',
            manufacturingDate: line.manufacturingDate,
            expiryDate: line.expiryDate,
            quantity: line.damagedQuantity,
            initialQuantity: line.damagedQuantity,
            purchasePrice: line.unitCost,
            sellingPrice: line.sellingPrice,
            mrp: product.mrp,
            supplierId: freshPurchase.supplierId,
            supplierName: freshPurchase.supplierName,
            purchaseId: freshPurchase.id,
            purchaseNumber: freshPurchase.purchaseNumber,
            status: 'damaged',
            createdAt: now,
            updatedAt: now,
          })

          await db.stockMovements.add({
            id: uid('mov'),
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            batchId: damagedBatchId,
            batchNumber: `${line.batchNumber}-DMG`,
            type: 'damaged',
            quantityChange: 0, // Sellable stock unchanged; quarantined on arrival
            previousStock: runningStock,
            newStock: runningStock,
            unitCost: line.unitCost,
            totalValue: line.damagedCostTotal,
            referenceType: 'purchase',
            referenceId: grnId,
            referenceNo: grnNumber,
            reason: `Damaged on arrival (${line.damagedQuantity} u) — GRN ${grnNumber} (${freshPurchase.purchaseNumber})`,
            performedBy: actor.name,
            createdAt: now,
          })
        }

        const prevProgress = getPurchaseItemProgress(freshPurchase, pi)
        await db.purchaseItems.update(pi.id, {
          receivedQuantity: prevProgress.received + line.acceptedQuantity,
          damagedQuantity: prevProgress.damaged + line.damagedQuantity,
        })

        // Update catalog default prices only when sellable stock was accepted
        if (line.acceptedQuantity > 0) {
          await db.products.update(product.id, {
            purchasePrice: line.unitCost,
            sellingPrice: line.sellingPrice,
            updatedAt: now,
          })
        }

        affectedProductIds.add(product.id)
        grnLines.push({
          purchaseItemId: pi.id,
          productId: pi.productId,
          productName: pi.productName,
          sku: pi.sku,
          batchNumber: line.batchNumber,
          manufacturingDate: line.manufacturingDate,
          expiryDate: line.expiryDate,
          orderedQuantity: line.orderedQuantity,
          previouslyReceivedQuantity: line.previouslyReceivedQuantity,
          acceptedQuantity: line.acceptedQuantity,
          damagedQuantity: line.damagedQuantity,
          varianceQuantity: line.varianceQuantity,
          unitCost: line.unitCost,
          sellingPrice: line.sellingPrice,
          acceptedBatchId,
          damagedBatchId,
          acceptedCostTotal: line.acceptedCostTotal,
          damagedCostTotal: line.damagedCostTotal,
          notes: line.notes,
        })
      }

      createdGrn = {
        id: grnId,
        grnNumber,
        purchaseId: freshPurchase.id,
        purchaseNumber: freshPurchase.purchaseNumber,
        supplierId: freshPurchase.supplierId,
        supplierName: freshPurchase.supplierName,
        supplierInvoiceNo: params.supplierInvoiceNo?.trim() || freshPurchase.supplierInvoiceNo,
        receivedDate,
        items: grnLines,
        totalAcceptedUnits: freshValidated.totalAcceptedUnits,
        totalDamagedUnits: freshValidated.totalDamagedUnits,
        totalAcceptedCost: freshValidated.totalAcceptedCost,
        totalDamagedCost: freshValidated.totalDamagedCost,
        notes: params.notes?.trim() || undefined,
        idempotencyKey: params.idempotencyKey,
        receivedBy: actor.name,
        createdAt: now,
      }
      await db.goodsReceivedNotes.add(createdGrn)

      const updatedItems = await db.purchaseItems.where('purchaseId').equals(params.purchaseId).toArray()
      const allAccounted = updatedItems.every((i) => {
        const received = i.receivedQuantity ?? 0
        const damaged = i.damagedQuantity ?? 0
        return received + damaged >= i.quantity
      })

      await db.purchases.update(params.purchaseId, {
        stockReceived: allAccounted,
        receivedAt: now,
        grnCount: (freshPurchase.grnCount ?? 0) + 1,
        status: allAccounted ? 'received' : 'partial_received',
      })
    }
  )

  for (const productId of affectedProductIds) {
    await syncProductFromBatches(productId)
  }

  await logActivity(
    'Purchases',
    'Recorded GRN',
    `${createdGrn.grnNumber} for ${purchase.purchaseNumber} — Accepted: ${createdGrn.totalAcceptedUnits}, Damaged: ${createdGrn.totalDamagedUnits}`
  )
  await refreshSystemNotifications()
  return createdGrn
}

export async function receivePurchaseStock(purchaseId: string): Promise<GoodsReceivedNote> {
  await assertActorPermission('purchases.manage')
  const purchase = await repositories.purchases.getById(purchaseId)
  if (!purchase) throw new Error('Purchase record not found.')
  if (purchase.stockReceived) {
    throw new Error(
      `Stock for purchase ${purchase.purchaseNumber} has already been fully received. Duplicate receiving is blocked.`
    )
  }
  const items = await db.purchaseItems.where('purchaseId').equals(purchaseId).toArray()
  const lines: GrnLineInput[] = items
    .map((item) => {
      const progress = getPurchaseItemProgress(purchase, item)
      return {
        purchaseItemId: item.id,
        acceptedQuantity: progress.outstanding,
        damagedQuantity: 0,
        batchNumber: item.batchNumber,
        manufacturingDate: item.manufacturingDate,
        expiryDate: item.expiryDate,
        unitCost: item.unitCost,
        sellingPrice: item.sellingPrice,
      }
    })
    .filter((l) => l.acceptedQuantity > 0)

  return createGoodsReceivedNote({
    purchaseId,
    lines,
    notes: `Full receipt for ${purchase.purchaseNumber}`,
  })
}

/* ============================================================================
 * REQUIRED ITEMS / SHORT-SUPPLY REQUISITION SERVICES
 * ========================================================================== */

export async function saveRequiredItem(input: {
  id?: string
  productId?: string
  productName: string
  sku?: string
  barcode?: string
  manufacturer?: string
  supplierId?: string
  supplierName?: string
  productType: ProductClassification
  source: 'manual' | 'market_short'
  requestedQuantity: number
  unit?: string
  estimatedUnitCost?: number
  notes?: string
}): Promise<RequiredItem> {
  await assertActorPermission('inventory.manage')
  const cleanName = input.productName.trim()
  if (!cleanName) throw new Error('Item name is required.')
  const qty = Math.max(1, Math.floor(Number(input.requestedQuantity) || 1))
  const actor = await getActiveActor()
  const now = new Date().toISOString()

  // Prevent duplicate active manual entries for the same catalog product or identical non-catalog name
  const existing = await db.requiredItems.toArray()
  const dup = existing.find(
    (r) =>
      r.status !== 'resolved' &&
      r.id !== input.id &&
      ((input.productId && r.productId === input.productId) ||
        (!input.productId && !r.productId && r.productName.trim().toLowerCase() === cleanName.toLowerCase()))
  )

  if (dup) {
    const updated: RequiredItem = {
      ...dup,
      requestedQuantity: qty,
      source: input.source,
      manufacturer: input.manufacturer?.trim() || dup.manufacturer,
      supplierId: input.supplierId || dup.supplierId,
      supplierName: input.supplierName || dup.supplierName,
      estimatedUnitCost:
        input.estimatedUnitCost !== undefined ? roundBdt(Math.max(0, input.estimatedUnitCost)) : dup.estimatedUnitCost,
      notes: input.notes?.trim() || dup.notes,
      updatedAt: now,
    }
    await db.requiredItems.put(updated)
    return updated
  }

  const record: RequiredItem = {
    id: input.id || uid('req'),
    productId: input.productId || undefined,
    productName: cleanName,
    sku: input.sku?.trim() || undefined,
    barcode: input.barcode?.trim() || undefined,
    manufacturer: input.manufacturer?.trim() || undefined,
    supplierId: input.supplierId || undefined,
    supplierName: input.supplierName || undefined,
    productType: input.productType,
    source: input.source,
    requestedQuantity: qty,
    unit: input.unit?.trim() || 'pcs',
    estimatedUnitCost:
      input.estimatedUnitCost !== undefined ? roundBdt(Math.max(0, input.estimatedUnitCost)) : undefined,
    status: 'pending',
    notes: input.notes?.trim() || undefined,
    requestedBy: actor.name,
    createdAt: now,
    updatedAt: now,
  }
  await db.requiredItems.put(record)
  await logActivity(
    'Required Items',
    record.source === 'market_short' ? 'Flagged Market Short' : 'Added Required Item',
    `${record.productName} (Qty: ${record.requestedQuantity})`
  )
  return record
}

export async function updateRequiredItemStatus(
  id: string,
  status: RequiredItemWorkflowStatus
): Promise<void> {
  await assertActorPermission('inventory.manage')
  await db.requiredItems.update(id, { status, updatedAt: new Date().toISOString() })
}

export async function deleteRequiredItem(id: string): Promise<void> {
  await assertActorPermission('inventory.manage')
  await db.requiredItems.delete(id)
}

export async function generatePurchaseOrderFromRequiredItems(params: {
  supplierId: string
  initialStatus?: 'draft' | 'ordered'
  notes?: string
  items: {
    productId: string
    manualRecordId?: string
    quantity: number
    unitCost?: number
  }[]
}): Promise<Purchase> {
  await assertActorPermission('purchases.manage')
  const catalogLines = params.items.filter((i) => i.productId && i.quantity > 0)
  if (!catalogLines.length) {
    throw new Error('Select at least one catalog product with a positive quantity to generate a Purchase Order.')
  }

  const today = toLocalDateKey(new Date().toISOString())
  const nextYear = toLocalDateKey(new Date(Date.now() + 365 * 86400000).toISOString())

  const poItems: CreatePurchasePayload['items'] = []
  const manualIds: string[] = []
  for (const req of catalogLines) {
    const prod = await repositories.products.getById(req.productId)
    if (!prod) continue
    if (req.manualRecordId) manualIds.push(req.manualRecordId)
    poItems.push({
      productId: prod.id,
      batchNumber: `PO-${Date.now().toString().slice(-4)}-${poItems.length + 1}`,
      manufacturingDate: today,
      expiryDate: nextYear,
      quantity: Math.floor(req.quantity),
      unitCost: req.unitCost !== undefined && req.unitCost >= 0 ? req.unitCost : prod.purchasePrice,
      sellingPrice: prod.sellingPrice,
    })
  }

  const purchase = await createPurchase({
    supplierId: params.supplierId,
    supplierInvoiceNo: '',
    purchaseDate: today,
    items: poItems,
    discountAmount: 0,
    vatAmount: 0,
    shippingCost: 0,
    paidAmount: 0,
    paymentMethod: 'bank_transfer',
    receiveImmediately: false,
    initialStatus: params.initialStatus ?? 'ordered',
    sourceRequiredItemIds: manualIds,
    notes: params.notes?.trim() || 'Generated from Required Items / Short-Supply workspace',
  })

  const now = new Date().toISOString()
  for (const mid of manualIds) {
    await db.requiredItems.update(mid, {
      status: 'ordered',
      linkedPurchaseId: purchase.id,
      linkedPurchaseNumber: purchase.purchaseNumber,
      updatedAt: now,
    })
  }

  return purchase
}

export async function processPurchaseReturn(params: {
  purchaseId: string
  items: { purchaseItemId: string; quantity: number }[]
  refundMethod: Exclude<PaymentMethod, 'split'>
  reason: string
  settlementMode?: 'pending_credit' | 'immediate'
  creditNoteNumber?: string
}): Promise<ReturnRecord> {
  await assertActorPermission('purchases.manage')
  const purchase = await repositories.purchases.getById(params.purchaseId)
  if (!purchase) throw new Error('Purchase not found.')
  if (!purchase.stockReceived && purchase.status !== 'partial_received' && purchase.status !== 'partial_return') {
    throw new Error('Cannot return stock for an unreceived purchase.')
  }

  const pItems = await db.purchaseItems.where('purchaseId').equals(params.purchaseId).toArray()
  const validLines = params.items.filter((i) => i.quantity > 0)
  if (!validLines.length) throw new Error('Enter at least one quantity to return.')

  const settlementMode = params.settlementMode ?? 'immediate'
  const actor = await getActiveActor()
  const now = new Date().toISOString()

  let totalAmount = 0
  const returnItems: ReturnRecord['items'] = []
  const affectedProducts = new Set<string>()

  for (const req of validLines) {
    const pi = pItems.find((x) => x.id === req.purchaseItemId)
    if (!pi) continue
    const progress = getPurchaseItemProgress(purchase, pi)
    const receivedQty = progress.received > 0 ? progress.received : pi.quantity
    const returnable = Math.max(0, receivedQty - pi.returnedQuantity)
    if (req.quantity > returnable) {
      throw new Error(`Cannot return more than ${returnable} units of ${pi.productName}.`)
    }
    const prod = await repositories.products.getById(pi.productId)
    if (prod && prod.stock < req.quantity) {
      throw new Error(`Only ${prod.stock} units of ${pi.productName} remain in stock.`)
    }
    const lineTotal = roundBdt(req.quantity * pi.unitCost)
    totalAmount = roundBdt(totalAmount + lineTotal)
    returnItems.push({
      productId: pi.productId,
      productName: pi.productName,
      sku: pi.sku,
      batchNumber: pi.batchNumber,
      quantity: req.quantity,
      unitAmount: pi.unitCost,
      lineTotal,
    })
    affectedProducts.add(pi.productId)
  }

  const retCount = await repositories.returns.count()
  const isImmediate = settlementMode === 'immediate'
  const returnRecord: ReturnRecord = {
    id: uid('ret'),
    returnNumber: `PRT-${new Date().getFullYear()}-${String(retCount + 1).padStart(4, '0')}`,
    returnType: 'purchase_return',
    referenceId: purchase.id,
    referenceNo: purchase.purchaseNumber,
    partyId: purchase.supplierId,
    partyName: purchase.supplierName,
    items: returnItems,
    totalAmount,
    refundMethod: params.refundMethod,
    reason: params.reason || 'Supplier purchase return',
    creditNoteStatus: isImmediate ? 'credit_note_received' : 'sent_to_supplier',
    creditNoteNumber: params.creditNoteNumber?.trim() || undefined,
    creditNoteApplied: isImmediate,
    creditNoteConfirmedAt: isImmediate ? now : undefined,
    creditNoteConfirmedBy: isImmediate ? actor.name : undefined,
    processedBy: actor.name,
    createdAt: now,
  }

  await db.transaction(
    'rw',
    [db.returns, db.purchases, db.purchaseItems, db.batches, db.products, db.stockMovements, db.suppliers, db.payments],
    async () => {
      await db.returns.add(returnRecord)

      for (const req of validLines) {
        const pi = pItems.find((x) => x.id === req.purchaseItemId)
        if (!pi) continue
        await db.purchaseItems.update(pi.id, {
          returnedQuantity: pi.returnedQuantity + req.quantity,
        })

        const prod = await db.products.get(pi.productId)
        if (prod && !prod.isService) {
          const batches = await db.batches.where('productId').equals(prod.id).toArray()
          const target =
            batches.find((b) => b.batchNumber === pi.batchNumber && b.quantity >= req.quantity) ||
            batches.find((b) => b.quantity >= req.quantity)
          if (target) {
            const nextQty = Math.max(0, target.quantity - req.quantity)
            await db.batches.update(target.id, {
              quantity: nextQty,
              status: nextQty === 0 ? 'depleted' : target.status,
              updatedAt: now,
            })
          }
          await db.stockMovements.add({
            id: uid('mov'),
            productId: prod.id,
            productName: prod.name,
            sku: prod.sku,
            batchId: target?.id,
            batchNumber: pi.batchNumber,
            type: 'purchase_return',
            quantityChange: -req.quantity,
            previousStock: prod.stock,
            newStock: Math.max(0, prod.stock - req.quantity),
            unitCost: pi.unitCost,
            totalValue: roundBdt(req.quantity * pi.unitCost),
            referenceType: 'return',
            referenceId: returnRecord.id,
            referenceNo: returnRecord.returnNumber,
            reason: `Purchase Return (${purchase.purchaseNumber}): ${params.reason}`,
            performedBy: actor.name,
            createdAt: now,
          })
        }
      }

      const refreshed = await db.purchaseItems.where('purchaseId').equals(purchase.id).toArray()
      const allReturned = refreshed.every((i) => i.returnedQuantity >= i.quantity)
      await db.purchases.update(purchase.id, {
        status: allReturned ? 'returned' : 'partial_return',
      })

      if (isImmediate) {
        const sup = await db.suppliers.get(purchase.supplierId)
        if (sup) {
          await db.suppliers.update(sup.id, {
            outstandingDue: roundBdt(Math.max(0, sup.outstandingDue - totalAmount)),
            updatedAt: now,
          })
        }

        const payCount = await db.payments.count()
        await db.payments.add({
          id: uid('pay'),
          paymentNumber: `PREF-${new Date().getFullYear()}-${String(payCount + 1).padStart(4, '0')}`,
          entityType: 'supplier',
          entityId: purchase.supplierId,
          entityName: purchase.supplierName,
          referenceId: purchase.id,
          referenceNo: returnRecord.returnNumber,
          direction: 'in',
          amount: totalAmount,
          method: params.refundMethod,
          notes: `Purchase return credit for ${purchase.purchaseNumber}`,
          recordedBy: actor.name,
          createdAt: now,
        })
      }
    }
  )

  for (const pid of affectedProducts) {
    await syncProductFromBatches(pid)
  }

  await logActivity(
    'Purchases',
    isImmediate ? 'Purchase Return (Credit Applied)' : 'Purchase Return Dispatched (Pending Credit Note)',
    `${returnRecord.returnNumber} for ${purchase.purchaseNumber} — ৳ ${totalAmount.toFixed(2)}`
  )
  await refreshSystemNotifications()
  return returnRecord
}

/**
 * Confirms receipt of a Supplier Return Credit Note / Refund / Replacement
 * and atomically applies the credit to Supplier Outstanding Due exactly once.
 */
export async function confirmSupplierReturnCreditNote(params: {
  returnId: string
  settlementStatus: Extract<
    SupplierCreditNoteStatus,
    'credit_note_received' | 'cash_refunded' | 'replacement_received'
  >
  creditNoteNumber?: string
  notes?: string
}): Promise<ReturnRecord> {
  await assertActorPermission('purchases.manage')
  const actor = await getActiveActor()
  const now = new Date().toISOString()
  let updatedRecord!: ReturnRecord

  await db.transaction('rw', [db.returns, db.suppliers, db.payments], async () => {
    const ret = await db.returns.get(params.returnId)
    if (!ret) throw new Error('Purchase return record not found.')
    if (ret.returnType !== 'purchase_return') {
      throw new Error('Only supplier purchase returns can confirm a supplier credit note.')
    }
    if (isPurchaseReturnCreditApplied(ret)) {
      throw new Error(
        `Credit note for ${ret.returnNumber} has already been confirmed and applied to supplier due.`
      )
    }

    const creditNoteNo = params.creditNoteNumber?.trim() || `CN-${ret.returnNumber}`
    await db.returns.update(ret.id, {
      creditNoteStatus: params.settlementStatus,
      creditNoteNumber: creditNoteNo,
      creditNoteApplied: true,
      creditNoteConfirmedAt: now,
      creditNoteConfirmedBy: actor.name,
      creditNoteNotes: params.notes?.trim() || undefined,
    })

    const sup = await db.suppliers.get(ret.partyId)
    if (sup) {
      await db.suppliers.update(sup.id, {
        outstandingDue: roundBdt(Math.max(0, sup.outstandingDue - ret.totalAmount)),
        updatedAt: now,
      })
    }

    const payCount = await db.payments.count()
    await db.payments.add({
      id: uid('pay'),
      paymentNumber: `PREF-${new Date().getFullYear()}-${String(payCount + 1).padStart(4, '0')}`,
      entityType: 'supplier',
      entityId: ret.partyId,
      entityName: ret.partyName,
      referenceId: ret.referenceId,
      referenceNo: ret.returnNumber,
      direction: 'in',
      amount: roundBdt(ret.totalAmount),
      method: ret.refundMethod,
      transactionRef: creditNoteNo,
      notes: `Supplier credit note (${creditNoteNo}) confirmed for ${ret.referenceNo}${params.notes ? ` — ${params.notes}` : ''}`,
      recordedBy: actor.name,
      createdAt: now,
    })

    updatedRecord = (await db.returns.get(ret.id))!
  })

  await logActivity(
    'Suppliers',
    'Confirmed Supplier Credit Note',
    `${updatedRecord.creditNoteNumber} (${updatedRecord.returnNumber}) for ${updatedRecord.partyName} — ৳ ${updatedRecord.totalAmount.toFixed(2)}`
  )
  return updatedRecord
}

/* ============================================================================
 * CUSTOMERS, SUPPLIERS, PAYMENTS, CATEGORIES, EXPENSES, STAFF, SETTINGS
 * ========================================================================== */

export async function createCustomer(
  data: Omit<
    Customer,
    'id' | 'customerCode' | 'outstandingBalance' | 'totalPurchases' | 'totalOrders' | 'status' | 'createdAt' | 'updatedAt'
  > & { status?: Customer['status'] }
): Promise<Customer> {
  await assertActorPermission('customers.manage')
  const now = new Date().toISOString()
  const count = await repositories.customers.count()
  const customer: Customer = {
    ...data,
    id: uid('cust'),
    customerCode: `CUS-${String(count).padStart(4, '0')}`,
    status: data.status || 'active',
    outstandingBalance: roundMoney(data.openingBalance || 0),
    totalPurchases: 0,
    totalOrders: 0,
    createdAt: now,
    updatedAt: now,
  }
  await repositories.customers.create(customer)
  await logActivity('Customers', 'Added Customer', `${customer.name} (${customer.customerCode})`)
  return customer
}

export async function updateCustomer(id: string, patch: Partial<Customer>): Promise<void> {
  await assertActorPermission('customers.manage')
  const now = new Date().toISOString()
  await repositories.customers.update(id, { ...patch, updatedAt: now })
  if (patch.name) {
    const linkedPatients = await db.patients.where('linkedCustomerId').equals(id).toArray()
    for (const pt of linkedPatients) {
      await db.patients.update(pt.id, { linkedCustomerName: patch.name, updatedAt: now })
    }
  }
  await logActivity('Customers', 'Updated Customer', `${patch.name || id}`)
}

export async function deleteCustomer(id: string): Promise<{ archived: boolean }> {
  await assertActorPermission('customers.manage')
  const cust = await repositories.customers.getById(id)
  if (cust?.isDefaultWalkIn) throw new Error('Default Walk-in Customer cannot be deleted.')
  const [salesCount, patientsCount] = await Promise.all([
    db.sales.where('customerId').equals(id).count(),
    db.patients.where('linkedCustomerId').equals(id).count(),
  ])
  if (salesCount > 0 || patientsCount > 0) {
    await repositories.customers.update(id, {
      status: 'archived',
      updatedAt: new Date().toISOString(),
    })
    await logActivity(
      'Customers',
      'Archived Customer',
      `${cust?.name || id} archived (linked to ${salesCount} sale(s) / ${patientsCount} patient(s))`
    )
    return { archived: true }
  }
  await repositories.customers.delete(id)
  await logActivity('Customers', 'Deleted Customer', cust?.name || id)
  return { archived: false }
}

/* ============================================================================
 * PATIENTS, DOCTORS, PRESCRIPTIONS & BRANDS SERVICES
 * ========================================================================== */

export async function createPatient(
  data: Omit<Patient, 'id' | 'patientCode' | 'linkedCustomerName' | 'status' | 'createdAt' | 'updatedAt'>
): Promise<Patient> {
  await assertActorPermission('patients.view_medical')
  const customer = await repositories.customers.getById(data.linkedCustomerId)
  if (!customer) throw new Error('Selected linked customer not found.')
  const now = new Date().toISOString()
  const count = await repositories.patients.count()
  const patient: Patient = {
    ...data,
    id: uid('pat'),
    patientCode: `PAT-${String(count + 1).padStart(4, '0')}`,
    linkedCustomerName: customer.name,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  }
  await repositories.patients.create(patient)
  await logActivity('Patients', 'Added Patient', `${patient.name} (${patient.patientCode}) linked to ${customer.name}`)
  return patient
}

export async function updatePatient(id: string, patch: Partial<Patient>): Promise<void> {
  await assertActorPermission('patients.view_medical')
  const nextPatch: Partial<Patient> = { ...patch, updatedAt: new Date().toISOString() }
  if (patch.linkedCustomerId) {
    const cust = await repositories.customers.getById(patch.linkedCustomerId)
    if (cust) nextPatch.linkedCustomerName = cust.name
  }
  await repositories.patients.update(id, nextPatch)
  await logActivity('Patients', 'Updated Patient', patch.name || id)
}

export async function deleteOrArchivePatient(id: string): Promise<{ archived: boolean }> {
  await assertActorPermission('patients.view_medical')
  const pat = await repositories.patients.getById(id)
  if (!pat) return { archived: false }
  const [salesCount, rxCount] = await Promise.all([
    db.sales.where('patientId').equals(id).count(),
    db.prescriptions.where('patientId').equals(id).count(),
  ])
  if (salesCount > 0 || rxCount > 0) {
    await repositories.patients.update(id, {
      status: 'archived',
      updatedAt: new Date().toISOString(),
    })
    await logActivity(
      'Patients',
      'Archived Patient',
      `${pat.name} archived to preserve ${salesCount} sale(s) and ${rxCount} prescription(s)`
    )
    return { archived: true }
  }
  await repositories.patients.delete(id)
  await logActivity('Patients', 'Deleted Patient', pat.name)
  return { archived: false }
}

export async function createDoctor(
  data: Omit<Doctor, 'id' | 'doctorCode' | 'createdAt' | 'updatedAt'>
): Promise<Doctor> {
  await assertActorPermission('patients.view_medical')
  const now = new Date().toISOString()
  const count = await repositories.doctors.count()
  const doctor: Doctor = {
    ...data,
    id: uid('doc'),
    doctorCode: `DOC-${String(count + 1).padStart(4, '0')}`,
    createdAt: now,
    updatedAt: now,
  }
  await repositories.doctors.create(doctor)
  await logActivity('Doctors', 'Added Doctor', `${doctor.name} (${doctor.specialization})`)
  return doctor
}

export async function updateDoctor(id: string, patch: Partial<Doctor>): Promise<void> {
  await assertActorPermission('patients.view_medical')
  await repositories.doctors.update(id, { ...patch, updatedAt: new Date().toISOString() })
  await logActivity('Doctors', 'Updated Doctor', patch.name || id)
}

export async function deleteDoctor(id: string): Promise<void> {
  await assertActorPermission('patients.view_medical')
  const doc = await repositories.doctors.getById(id)
  await repositories.doctors.delete(id)
  await logActivity('Doctors', 'Deleted Doctor', doc?.name || id)
}

export async function createPrescription(
  data: Omit<
    Prescription,
    'id' | 'prescriptionCode' | 'customerName' | 'patientName' | 'createdAt' | 'updatedAt'
  >
): Promise<Prescription> {
  await assertActorPermission('patients.view_medical')
  const [cust, pat, count] = await Promise.all([
    repositories.customers.getById(data.customerId),
    data.patientId ? repositories.patients.getById(data.patientId) : Promise.resolve(undefined),
    repositories.prescriptions.count(),
  ])
  const now = new Date().toISOString()
  const year = new Date().getFullYear()
  const rx: Prescription = {
    ...data,
    id: uid('rx'),
    prescriptionCode: `RX-${year}-${String(count + 1).padStart(4, '0')}`,
    customerName: cust?.name || 'Walk-in Customer',
    patientName: pat?.name || undefined,
    createdAt: now,
    updatedAt: now,
  }
  await repositories.prescriptions.create(rx)
  await logActivity(
    'Prescriptions',
    'Saved Prescription',
    `${rx.prescriptionCode} (${rx.referenceNumber}) for ${rx.patientName || rx.customerName}`
  )
  return rx
}

export async function updatePrescription(id: string, patch: Partial<Prescription>): Promise<void> {
  await assertActorPermission('patients.view_medical')
  const next: Partial<Prescription> = { ...patch, updatedAt: new Date().toISOString() }
  if (patch.customerId) {
    const cust = await repositories.customers.getById(patch.customerId)
    if (cust) next.customerName = cust.name
  }
  if (patch.patientId !== undefined) {
    const pat = patch.patientId ? await repositories.patients.getById(patch.patientId) : undefined
    next.patientName = pat?.name || undefined
  }
  await repositories.prescriptions.update(id, next)
  await logActivity('Prescriptions', 'Updated Prescription', patch.referenceNumber || id)
}

export async function deletePrescription(id: string): Promise<void> {
  await assertActorPermission('patients.view_medical')
  const rx = await repositories.prescriptions.getById(id)
  await repositories.prescriptions.delete(id)
  await logActivity('Prescriptions', 'Deleted Prescription', rx?.prescriptionCode || id)
}

export async function createBrand(
  data: Omit<Brand, 'id' | 'createdAt'>
): Promise<Brand> {
  await assertActorPermission('products.manage')
  const dup = (await repositories.brands.getAll()).find(
    (b) => b.name.toLowerCase() === data.name.trim().toLowerCase()
  )
  if (dup) throw new Error(`Brand "${data.name}" already exists.`)
  const brand: Brand = {
    ...data,
    id: uid('br'),
    name: data.name.trim(),
    createdAt: new Date().toISOString(),
  }
  await repositories.brands.create(brand)
  await logActivity('Brands', 'Created Brand', brand.name)
  return brand
}

export async function updateBrand(id: string, patch: Partial<Brand>): Promise<void> {
  await assertActorPermission('products.manage')
  const existing = await repositories.brands.getById(id)
  await repositories.brands.update(id, patch)
  if (existing && patch.name && patch.name !== existing.name) {
    const prods = await db.products.where('brand').equals(existing.name).toArray()
    for (const p of prods) {
      await db.products.update(p.id, { brand: patch.name })
    }
  }
  await logActivity('Brands', 'Updated Brand', patch.name || id)
}

export async function deleteBrand(id: string): Promise<void> {
  await assertActorPermission('products.manage')
  const brand = await repositories.brands.getById(id)
  if (!brand) return
  const linked = await db.products.where('brand').equals(brand.name).count()
  if (linked > 0) {
    throw new Error(`Cannot delete brand "${brand.name}" while ${linked} product(s) use it.`)
  }
  await repositories.brands.delete(id)
  await logActivity('Brands', 'Deleted Brand', brand.name)
}

export async function toggleNotificationRead(id: string, read: boolean): Promise<void> {
  await repositories.notifications.update(id, { read })
}

export async function deleteNotification(id: string): Promise<void> {
  await repositories.notifications.delete(id)
}

export async function recordCustomerDuePayment(params: {
  customerId: string
  amount: number
  method: Exclude<PaymentMethod, 'split'>
  transactionRef?: string
  notes?: string
}): Promise<void> {
  await assertActorPermission('customers.manage')
  const cust = await repositories.customers.getById(params.customerId)
  if (!cust) throw new Error('Customer not found.')
  if (params.amount <= 0) throw new Error('Payment amount must be greater than 0.')
  const actor = await getActiveActor()
  const now = new Date().toISOString()
  const payCount = await repositories.payments.count()

  await db.transaction('rw', [db.customers, db.payments], async () => {
    await db.customers.update(cust.id, {
      outstandingBalance: roundMoney(Math.max(0, cust.outstandingBalance - params.amount)),
      updatedAt: now,
    })
    await db.payments.add({
      id: uid('pay'),
      paymentNumber: `CPAY-${new Date().getFullYear()}-${String(payCount + 1).padStart(4, '0')}`,
      entityType: 'customer',
      entityId: cust.id,
      entityName: cust.name,
      direction: 'in',
      amount: roundMoney(params.amount),
      method: params.method,
      transactionRef: params.transactionRef,
      notes: params.notes || 'Customer due settlement',
      recordedBy: actor.name,
      createdAt: now,
    })
  })
  await logActivity('Customers', 'Due Collected', `Collected ৳ ${params.amount.toFixed(2)} from ${cust.name}`)
}

export async function createSupplier(
  data: Omit<Supplier, 'id' | 'outstandingDue' | 'totalSupplied' | 'totalOrders' | 'createdAt' | 'updatedAt'>
): Promise<Supplier> {
  await assertActorPermission('suppliers.manage')
  const now = new Date().toISOString()
  const supplier: Supplier = {
    ...data,
    id: uid('sup'),
    outstandingDue: roundMoney(data.openingBalance || 0),
    totalSupplied: 0,
    totalOrders: 0,
    createdAt: now,
    updatedAt: now,
  }
  await repositories.suppliers.create(supplier)
  await logActivity('Suppliers', 'Added Supplier', `${supplier.name} (${supplier.phone})`)
  return supplier
}

export async function updateSupplier(id: string, patch: Partial<Supplier>): Promise<void> {
  await assertActorPermission('suppliers.manage')
  await repositories.suppliers.update(id, { ...patch, updatedAt: new Date().toISOString() })
  await logActivity('Suppliers', 'Updated Supplier', `${patch.name || id}`)
}

export async function deleteSupplier(id: string): Promise<void> {
  await assertActorPermission('suppliers.manage')
  const sup = await repositories.suppliers.getById(id)
  await repositories.suppliers.delete(id)
  await logActivity('Suppliers', 'Deleted Supplier', sup?.name || id)
}

export async function recordSupplierDuePayment(params: {
  supplierId: string
  amount: number
  method: Exclude<PaymentMethod, 'split'>
  transactionRef?: string
  notes?: string
  allowAdvance?: boolean
}): Promise<Payment> {
  await assertActorPermission('suppliers.manage')
  const sup = await repositories.suppliers.getById(params.supplierId)
  if (!sup) throw new Error('Supplier not found.')
  const cleanAmount = roundBdt(Number(params.amount) || 0)
  if (cleanAmount <= 0) throw new Error('Payment amount must be greater than 0.')
  if (!params.allowAdvance && cleanAmount > roundBdt(sup.outstandingDue)) {
    throw new Error(
      `Payment amount (৳ ${cleanAmount.toFixed(2)}) exceeds outstanding payable due (৳ ${roundBdt(sup.outstandingDue).toFixed(2)}).`
    )
  }

  const actor = await getActiveActor()
  const now = new Date().toISOString()
  const year = new Date().getFullYear()
  let createdPayment!: Payment

  await db.transaction('rw', [db.suppliers, db.payments, db.settings], async () => {
    const freshSup = await db.suppliers.get(params.supplierId)
    if (!freshSup) throw new Error('Supplier not found.')
    if (!params.allowAdvance && cleanAmount > roundBdt(freshSup.outstandingDue)) {
      throw new Error(
        `Payment amount (৳ ${cleanAmount.toFixed(2)}) exceeds outstanding payable due (৳ ${roundBdt(freshSup.outstandingDue).toFixed(2)}).`
      )
    }

    const [currentSettings, existingPayments] = await Promise.all([
      db.settings.get('app_settings'),
      db.payments.toArray(),
    ])
    const regex = new RegExp(`^SPAY-${year}-(\\d+)$`)
    let maxSeq = Math.max(0, currentSettings?.sequences?.lastPaymentSeq ?? 0)
    for (const p of existingPayments) {
      const m = p.paymentNumber.match(regex)
      if (m) {
        const parsed = Number.parseInt(m[1], 10)
        if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed
      }
    }
    const nextSeq = maxSeq + 1
    if (currentSettings) {
      await db.settings.update('app_settings', {
        sequences: { ...currentSettings.sequences, lastPaymentSeq: nextSeq },
        updatedAt: now,
      })
    }

    await db.suppliers.update(freshSup.id, {
      outstandingDue: roundBdt(Math.max(0, freshSup.outstandingDue - cleanAmount)),
      updatedAt: now,
    })

    createdPayment = {
      id: uid('pay'),
      paymentNumber: `SPAY-${year}-${String(nextSeq).padStart(4, '0')}`,
      entityType: 'supplier',
      entityId: freshSup.id,
      entityName: freshSup.name,
      direction: 'out',
      amount: cleanAmount,
      method: params.method,
      transactionRef: params.transactionRef?.trim() || undefined,
      notes: params.notes?.trim() || 'Supplier due settlement',
      recordedBy: actor.name,
      createdAt: now,
    }
    await db.payments.add(createdPayment)
  })

  await logActivity(
    'Suppliers',
    'Supplier Paid',
    `${createdPayment.paymentNumber} — Paid ৳ ${cleanAmount.toFixed(2)} to ${sup.name} (${params.method})`
  )
  return createdPayment
}

/* ============================================================================
 * STEP 8 — STOCK POSITION SNAPSHOTS (IMMUTABLE SAVE & COMPARE)
 * ========================================================================== */

export async function createStockSnapshot(params?: {
  label?: string
  notes?: string
}): Promise<StockSnapshot> {
  await assertActorPermission('inventory.manage')
  const [products, batches, actor] = await Promise.all([
    repositories.products.getAll(),
    repositories.batches.getAll(),
    getActiveActor(),
  ])
  const now = new Date().toISOString()
  const snapshotDate = toLocalDateKey(now)
  const year = new Date().getFullYear()
  const summary = buildStockPositionSummary({ products, batches })

  let snapshot!: StockSnapshot
  await db.transaction('rw', [db.stockSnapshots, db.settings], async () => {
    const [currentSettings, existing] = await Promise.all([
      db.settings.get('app_settings'),
      db.stockSnapshots.toArray(),
    ])
    const { snapshotNumber, nextSeq } = formatNextSnapshotNumber(
      year,
      currentSettings?.sequences?.lastSnapshotSeq ?? 0,
      existing.map((s) => s.snapshotNumber)
    )
    if (currentSettings) {
      await db.settings.update('app_settings', {
        sequences: { ...currentSettings.sequences, lastSnapshotSeq: nextSeq },
        updatedAt: now,
      })
    }

    snapshot = {
      id: uid('snp'),
      snapshotNumber,
      label: params?.label?.trim() || `Stock Snapshot (${snapshotDate})`,
      snapshotDate,
      totalProducts: summary.totalProducts,
      totalSellableUnits: summary.totalSellableUnits,
      totalExpiredUnits: summary.totalExpiredUnits,
      totalDamagedUnits: summary.totalDamagedUnits,
      totalCostValue: summary.totalCostValue,
      totalRetailValue: summary.totalRetailValue,
      totalMrpValue: summary.totalMrpValue,
      pharmacyUnits: summary.pharmacyUnits,
      pharmacyCostValue: summary.pharmacyCostValue,
      nonPharmacyUnits: summary.nonPharmacyUnits,
      nonPharmacyCostValue: summary.nonPharmacyCostValue,
      items: summary.items,
      notes: params?.notes?.trim() || undefined,
      createdBy: actor.name,
      createdAt: now,
    }
    await db.stockSnapshots.add(snapshot)
  })

  await logActivity(
    'Inventory',
    'Saved Stock Snapshot',
    `${snapshot.snapshotNumber} "${snapshot.label}" — ${snapshot.totalSellableUnits} units, TP Cost ৳ ${snapshot.totalCostValue.toFixed(2)}`
  )
  return snapshot
}

export async function deleteStockSnapshot(id: string): Promise<void> {
  await assertActorPermission('inventory.manage')
  const existing = await repositories.stockSnapshots.getById(id)
  if (!existing) return
  await repositories.stockSnapshots.delete(id)
  await logActivity('Inventory', 'Deleted Stock Snapshot', `${existing.snapshotNumber} (${existing.label})`)
}

/* ============================================================================
 * STEP 9 — ORDERS (WHOLESALE, INSTITUTIONAL, ADVANCE RX) & LOYALTY LEDGER
 * ========================================================================== */

export async function createOrder(params: {
  orderType: OrderType
  customerId: string
  patientId?: string
  prescriptionRef?: string
  expectedDate: string
  items: { productId: string; quantity: number; unitPrice?: number }[]
  discountAmount?: number
  advancePaid?: number
  paymentMethod?: Exclude<PaymentMethod, 'split'>
  notes?: string
}): Promise<Order> {
  await assertActorPermission('pos.access')
  if (!params.items.length) throw new Error('Add at least one product to the order.')
  const [customer, patient, actor] = await Promise.all([
    repositories.customers.getById(params.customerId),
    params.patientId ? repositories.patients.getById(params.patientId) : Promise.resolve(undefined),
    getActiveActor(),
  ])
  if (!customer) throw new Error('Selected customer not found.')

  const orderItems: OrderItem[] = []
  for (const line of params.items) {
    const product = await repositories.products.getById(line.productId)
    if (!product) throw new Error('Product in order not found.')
    const qty = Math.floor(Number(line.quantity) || 0)
    if (qty <= 0) throw new Error(`Quantity must be positive for ${product.name}.`)
    const defaultPrice =
      params.orderType === 'wholesale' && product.wholesalePrice > 0
        ? product.wholesalePrice
        : product.sellingPrice
    const unitPrice = roundBdt(
      line.unitPrice !== undefined && line.unitPrice >= 0 ? line.unitPrice : defaultPrice
    )
    orderItems.push({
      id: uid('oi'),
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      unit: product.unit,
      quantity: qty,
      unitPrice,
      lineTotal: roundBdt(qty * unitPrice),
    })
  }

  const totals = calculateOrderTotals({
    items: orderItems,
    discountAmount: params.discountAmount,
    advancePaid: params.advancePaid,
  })

  const now = new Date().toISOString()
  const year = new Date().getFullYear()
  let created!: Order

  await db.transaction('rw', [db.orders, db.settings], async () => {
    const [currentSettings, existingOrders] = await Promise.all([
      db.settings.get('app_settings'),
      db.orders.toArray(),
    ])
    const { orderNumber, nextSeq } = formatNextOrderNumber(
      year,
      currentSettings?.sequences?.lastOrderSeq ?? 0,
      existingOrders.map((o) => o.orderNumber)
    )
    if (currentSettings) {
      await db.settings.update('app_settings', {
        sequences: { ...currentSettings.sequences, lastOrderSeq: nextSeq },
        updatedAt: now,
      })
    }

    created = {
      id: uid('ord'),
      orderNumber,
      orderType: params.orderType,
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      patientId: patient?.id,
      patientName: patient?.name,
      prescriptionRef: params.prescriptionRef?.trim() || undefined,
      expectedDate: params.expectedDate || toLocalDateKey(now),
      items: orderItems,
      itemsCount: totals.itemsCount,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      grandTotal: totals.grandTotal,
      advancePaid: totals.advancePaid,
      balanceDue: totals.balanceDue,
      paymentMethod: params.paymentMethod || 'cash',
      status: 'pending',
      notes: params.notes?.trim() || undefined,
      createdBy: actor.name,
      createdAt: now,
      updatedAt: now,
    }
    await db.orders.add(created)
  })

  await logActivity(
    'Orders',
    'Created Order',
    `${created.orderNumber} (${created.orderType}) for ${customer.name} — ৳ ${created.grandTotal.toFixed(2)}`
  )
  return created
}

export async function updateOrderStatus(orderId: string, nextStatus: OrderStatus): Promise<Order> {
  await assertActorPermission('pos.access')
  const order = await repositories.orders.getById(orderId)
  if (!order) throw new Error('Order not found.')
  if (order.status === 'converted_to_sale') {
    throw new Error(`Order ${order.orderNumber} has already been converted to invoice ${order.convertedInvoiceNumber}.`)
  }
  const now = new Date().toISOString()
  await db.orders.update(order.id, { status: nextStatus, updatedAt: now })
  await logActivity(
    'Orders',
    'Updated Order Status',
    `${order.orderNumber} status changed: ${order.status} -> ${nextStatus}`
  )
  return (await repositories.orders.getById(order.id))!
}

/**
 * Converts a confirmed/ready Order into an authoritative POS Sale Invoice using strict FEFO
 * batch allocation, preventing double-conversion and applying any advance deposit.
 */
export async function convertOrderToSale(params: {
  orderId: string
  paymentMethod?: Exclude<PaymentMethod, 'split'>
  additionalPaidAmount?: number
}): Promise<{ order: Order; sale: Sale }> {
  await assertActorPermission('pos.access')
  const order = await repositories.orders.getById(params.orderId)
  if (!order) throw new Error('Order not found.')
  if (order.status === 'converted_to_sale') {
    throw new Error(`Order ${order.orderNumber} was already converted to invoice ${order.convertedInvoiceNumber}.`)
  }
  if (order.status === 'cancelled') {
    throw new Error(`Cancelled order ${order.orderNumber} cannot be converted to a sale.`)
  }

  const paidTotal = roundBdt(
    order.advancePaid + Math.max(0, Number(params.additionalPaidAmount ?? order.balanceDue) || 0)
  )

  const { sale } = await completePosCheckout({
    customerId: order.customerId,
    patientId: order.patientId,
    prescriptionRef: order.prescriptionRef,
    items: order.items.map((i) => ({
      productId: i.productId,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
    })),
    discountType: 'fixed',
    discountValue: order.discountAmount,
    insuranceAmount: 0,
    deliveryCharge: 0,
    vatRate: 0,
    paymentMethod: params.paymentMethod || order.paymentMethod || 'cash',
    paidAmount: paidTotal,
    notes: `Converted from ${order.orderNumber} (${order.orderType})${order.notes ? ` — ${order.notes}` : ''}`,
  })

  const now = new Date().toISOString()
  await db.orders.update(order.id, {
    status: 'converted_to_sale',
    convertedSaleId: sale.id,
    convertedInvoiceNumber: sale.invoiceNumber,
    updatedAt: now,
  })

  await logActivity(
    'Orders',
    'Converted Order to Sale',
    `${order.orderNumber} -> Invoice ${sale.invoiceNumber} (৳ ${sale.grandTotal.toFixed(2)})`
  )
  const updatedOrder = (await repositories.orders.getById(order.id))!
  return { order: updatedOrder, sale }
}

export async function adjustCustomerLoyaltyPoints(params: {
  customerId: string
  type: LoyaltyTransaction['type']
  points: number // positive magnitude for earn/redeem/reversal; signed for manual_adjust
  referenceId?: string
  referenceNo?: string
  notes?: string
}): Promise<LoyaltyTransaction> {
  await assertActorPermission('customers.manage')
  const actor = await getActiveActor()
  const now = new Date().toISOString()
  let txn!: LoyaltyTransaction

  await db.transaction('rw', [db.customers, db.loyaltyTransactions], async () => {
    const cust = await db.customers.get(params.customerId)
    if (!cust) throw new Error('Customer not found.')

    const currentBalance = Math.max(0, Math.floor(cust.loyaltyPoints ?? 0))
    const rawPts = Math.trunc(Number(params.points) || 0)
    if (rawPts === 0) throw new Error('Points value must be non-zero.')

    let signedDelta = rawPts
    if (params.type === 'earn') signedDelta = Math.abs(rawPts)
    else if (params.type === 'redeem' || params.type === 'return_reversal') {
      signedDelta = -Math.abs(rawPts)
    }

    const nextBalance = currentBalance + signedDelta
    if (nextBalance < 0) {
      throw new Error(
        `Cannot redeem ${Math.abs(signedDelta)} points — ${cust.name} only has ${currentBalance} loyalty points.`
      )
    }

    await db.customers.update(cust.id, {
      loyaltyPoints: nextBalance,
      updatedAt: now,
    })

    txn = {
      id: uid('loy'),
      customerId: cust.id,
      customerName: cust.name,
      type: params.type,
      points: signedDelta,
      balanceAfter: nextBalance,
      referenceId: params.referenceId,
      referenceNo: params.referenceNo,
      notes: params.notes?.trim() || undefined,
      recordedBy: actor.name,
      createdAt: now,
    }
    await db.loyaltyTransactions.add(txn)
  })

  await logActivity(
    'Customers',
    'Loyalty Points Updated',
    `${txn.customerName}: ${txn.points > 0 ? '+' : ''}${txn.points} pts (${txn.type}) -> Balance: ${txn.balanceAfter}`
  )
  return txn
}

/* ============================================================================
 * STEP 10 — MASTER SETUP CONFIGURATION & EMPLOYEE HR / PAYROLL SERVICES
 * ========================================================================== */

export async function seedDefaultMasterRecords(kind?: MasterRecordKind): Promise<number> {
  await assertActorPermission('settings.manage')
  const kinds: MasterRecordKind[] = kind
    ? [kind]
    : ['unit_type', 'counter', 'designation', 'company']
  const now = new Date().toISOString()
  let inserted = 0

  for (const k of kinds) {
    const existing = await db.masterRecords.where('kind').equals(k).count()
    if (existing > 0) continue
    const defaults = DEFAULT_SETUP_MASTERS[k]
    const records: MasterRecord[] = defaults.map((d) => ({
      id: uid(`m_${k}`),
      kind: k,
      name: d.name,
      code: d.code,
      description: d.description,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    }))
    await db.masterRecords.bulkAdd(records)
    inserted += records.length
  }

  if (inserted > 0) {
    await logActivity('SetUp', 'Loaded Default Master Records', `Added ${inserted} default master record(s)`)
  }
  return inserted
}

export async function saveMasterRecord(input: {
  id?: string
  kind: MasterRecordKind
  name: string
  code?: string
  description?: string
  isActive?: boolean
}): Promise<MasterRecord> {
  await assertActorPermission('settings.manage')
  const cleanName = input.name.trim()
  if (!cleanName) throw new Error('Master record name is required.')
  const now = new Date().toISOString()

  const sameKind = await db.masterRecords.where('kind').equals(input.kind).toArray()
  const dup = sameKind.find(
    (r) => r.id !== input.id && r.name.trim().toLowerCase() === cleanName.toLowerCase()
  )
  if (dup) {
    throw new Error(`"${cleanName}" already exists under ${input.kind.replace('_', ' ')}.`)
  }

  const existing = input.id ? await repositories.masterRecords.getById(input.id) : undefined
  const record: MasterRecord = {
    id: existing?.id || uid(`m_${input.kind}`),
    kind: input.kind,
    name: cleanName,
    code: input.code?.trim().toUpperCase() || existing?.code,
    description: input.description?.trim() || undefined,
    isActive: input.isActive ?? existing?.isActive ?? true,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  }
  await repositories.masterRecords.upsert(record)
  await logActivity(
    'SetUp',
    existing ? 'Updated Master Record' : 'Created Master Record',
    `${record.kind}: ${record.name}${record.code ? ` (${record.code})` : ''}`
  )
  return record
}

export async function deleteMasterRecord(id: string): Promise<void> {
  await assertActorPermission('settings.manage')
  const existing = await repositories.masterRecords.getById(id)
  if (!existing) return
  await repositories.masterRecords.delete(id)
  await logActivity('SetUp', 'Deleted Master Record', `${existing.kind}: ${existing.name}`)
}

export async function recordStaffAttendance(params: {
  staffId: string
  date: string
  status: AttendanceStatus
  shift?: string
  notes?: string
}): Promise<StaffAttendance> {
  await assertActorPermission('staff.manage')
  const [member, actor] = await Promise.all([
    repositories.staff.getById(params.staffId),
    getActiveActor(),
  ])
  if (!member) throw new Error('Staff member not found.')
  const now = new Date().toISOString()

  // Upsert by staffId + date so there is strictly one attendance entry per staff per day
  const existingList = await db.staffAttendance.where('staffId').equals(member.id).toArray()
  const existing = existingList.find((a) => a.date === params.date)

  const record: StaffAttendance = {
    id: existing?.id || uid('att'),
    staffId: member.id,
    staffName: member.name,
    date: params.date,
    status: params.status,
    shift: params.shift?.trim() || member.defaultShift || 'Full Day (9 AM - 9 PM)',
    notes: params.notes?.trim() || undefined,
    recordedBy: actor.name,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  }
  await repositories.staffAttendance.upsert(record)
  await logActivity(
    'HR',
    'Recorded Attendance',
    `${member.name} (${params.date}): ${params.status.replace('_', ' ')}`
  )
  return record
}

export async function generateEmployeePayroll(params: {
  staffId: string
  monthKey: string // YYYY-MM
  bonusAmount?: number
  deductions?: number
  notes?: string
}): Promise<PayrollRecord> {
  await assertActorPermission('staff.manage')
  const [member, sales, attendance, existingPayrolls, actor] = await Promise.all([
    repositories.staff.getById(params.staffId),
    repositories.sales.getAll(),
    repositories.staffAttendance.getAll(),
    db.payrollRecords.where('monthKey').equals(params.monthKey).toArray(),
    getActiveActor(),
  ])
  if (!member) throw new Error('Staff member not found.')

  const existing = existingPayrolls.find((p) => p.staffId === member.id)
  if (existing?.status === 'paid') {
    throw new Error(
      `Payroll ${existing.payrollNumber} for ${member.name} (${params.monthKey}) has already been disbursed.`
    )
  }

  const computed = calculateEmployeeMonthlyPayroll({
    staff: member,
    sales,
    attendance,
    monthKey: params.monthKey,
    bonusAmount: params.bonusAmount,
    deductions: params.deductions,
  })

  const now = new Date().toISOString()
  const year = new Date().getFullYear()
  let saved!: PayrollRecord

  await db.transaction('rw', [db.payrollRecords, db.settings], async () => {
    let payrollNumber = existing?.payrollNumber
    if (!payrollNumber) {
      const [currentSettings, allPayrolls] = await Promise.all([
        db.settings.get('app_settings'),
        db.payrollRecords.toArray(),
      ])
      const seq = formatNextPayrollNumber(
        year,
        currentSettings?.sequences?.lastPayrollSeq ?? 0,
        allPayrolls.map((p) => p.payrollNumber)
      )
      payrollNumber = seq.payrollNumber
      if (currentSettings) {
        await db.settings.update('app_settings', {
          sequences: { ...currentSettings.sequences, lastPayrollSeq: seq.nextSeq },
          updatedAt: now,
        })
      }
    }

    saved = {
      id: existing?.id || uid('payr'),
      payrollNumber,
      staffId: member.id,
      staffName: member.name,
      staffRole: member.role,
      designation: member.designation || member.role,
      monthKey: params.monthKey,
      baseSalary: computed.baseSalary,
      commissionRatePct: computed.commissionRatePct,
      salesVolume: computed.salesVolume,
      commissionAmount: computed.commissionAmount,
      bonusAmount: computed.bonusAmount,
      deductions: computed.deductions,
      netPayable: computed.netPayable,
      presentDays: computed.presentDays,
      absentDays: computed.absentDays,
      leaveDays: computed.leaveDays,
      weekendOffDays: computed.weekendOffDays,
      status: 'draft',
      notes: params.notes?.trim() || existing?.notes,
      processedBy: actor.name,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    }
    await db.payrollRecords.put(saved)
  })

  await logActivity(
    'HR',
    'Generated Monthly Payroll',
    `${saved.payrollNumber} for ${member.name} (${params.monthKey}) — Net ৳ ${saved.netPayable.toFixed(2)}`
  )
  return saved
}

export async function disburseEmployeePayroll(params: {
  payrollId: string
  paymentMethod: Exclude<PaymentMethod, 'split'>
  postToExpense?: boolean
  notes?: string
}): Promise<PayrollRecord> {
  await assertActorPermission('staff.manage')
  const actor = await getActiveActor()
  const now = new Date().toISOString()
  let updated!: PayrollRecord

  await db.transaction('rw', [db.payrollRecords, db.expenses, db.expenseCategories], async () => {
    const record = await db.payrollRecords.get(params.payrollId)
    if (!record) throw new Error('Payroll record not found.')
    if (record.status === 'paid') {
      throw new Error(`Payroll ${record.payrollNumber} has already been disbursed.`)
    }

    let expenseId: string | undefined
    if (params.postToExpense !== false && record.netPayable > 0) {
      const cats = await db.expenseCategories.toArray()
      let salaryCat = cats.find((c) => c.name.toLowerCase().includes('salar'))
      if (!salaryCat) {
        salaryCat = {
          id: uid('expcat'),
          name: 'Staff Salaries',
          description: 'Monthly staff salaries, commissions, and bonuses',
          createdAt: now,
        }
        await db.expenseCategories.add(salaryCat)
      }
      const expCount = await db.expenses.count()
      expenseId = uid('exp')
      await db.expenses.add({
        id: expenseId,
        expenseNumber: `EXP-${new Date().getFullYear()}-${String(expCount + 1).padStart(3, '0')}`,
        categoryId: salaryCat.id,
        categoryName: salaryCat.name,
        title: `Salary Disbursement — ${record.staffName} (${record.monthKey})`,
        amount: record.netPayable,
        expenseDate: toLocalDateKey(now),
        paymentMethod: params.paymentMethod,
        referenceNo: record.payrollNumber,
        notes: params.notes?.trim() || `Base ৳${record.baseSalary} + Comm ৳${record.commissionAmount} + Bonus ৳${record.bonusAmount}`,
        createdBy: actor.name,
        createdAt: now,
      })
    }

    await db.payrollRecords.update(record.id, {
      status: 'paid',
      paymentMethod: params.paymentMethod,
      expenseId,
      notes: params.notes?.trim() || record.notes,
      paidAt: now,
      updatedAt: now,
    })
    updated = (await db.payrollRecords.get(record.id))!
  })

  await logActivity(
    'HR',
    'Disbursed Staff Salary',
    `${updated.payrollNumber} — Paid ৳ ${updated.netPayable.toFixed(2)} to ${updated.staffName} (${params.paymentMethod})`
  )
  return updated
}

/* ============================================================================
 * STEP 11 — DOUBLE-ENTRY ACCOUNTANT, CASH DRAWER, ASSETS & FISCAL YEARS
 * ========================================================================== */

export async function seedDefaultChartOfAccounts(): Promise<number> {
  await assertActorPermission('reports.view')
  const existingCount = await db.accounts.count()
  if (existingCount > 0) return 0
  const now = new Date().toISOString()
  const rows: Account[] = DEFAULT_CHART_OF_ACCOUNTS.map((a) => ({
    id: uid('acc'),
    code: a.code,
    name: a.name,
    type: a.type,
    openingBalance: 0,
    description: a.description,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  }))
  await db.accounts.bulkAdd(rows)
  await logActivity('Accountant', 'Loaded Chart of Accounts', `Seeded ${rows.length} standard pharmacy accounts`)
  return rows.length
}

export async function saveAccount(input: {
  id?: string
  code: string
  name: string
  type: AccountType
  openingBalance?: number
  description?: string
  isActive?: boolean
}): Promise<Account> {
  await assertActorPermission('reports.view')
  const cleanCode = input.code.trim().toUpperCase()
  const cleanName = input.name.trim()
  if (!cleanCode || !cleanName) throw new Error('Account code and name are required.')

  const all = await db.accounts.toArray()
  const dup = all.find(
    (a) => a.id !== input.id && a.code.trim().toUpperCase() === cleanCode
  )
  if (dup) throw new Error(`Account code "${cleanCode}" already exists.`)

  const existing = input.id ? await repositories.accounts.getById(input.id) : undefined
  const now = new Date().toISOString()
  const account: Account = {
    id: existing?.id || uid('acc'),
    code: cleanCode,
    name: cleanName,
    type: input.type,
    openingBalance: roundBdt(Number(input.openingBalance) || 0),
    description: input.description?.trim() || undefined,
    isActive: input.isActive ?? existing?.isActive ?? true,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  }
  await repositories.accounts.upsert(account)
  await logActivity('Accountant', existing ? 'Updated Account' : 'Created Account', `${account.code} — ${account.name}`)
  return account
}

export async function createJournalEntry(params: {
  entryDate: string
  description: string
  referenceNo?: string
  lines: JournalLine[]
}): Promise<JournalEntry> {
  await assertActorPermission('reports.view')
  const desc = params.description.trim()
  if (!desc) throw new Error('Journal entry description is required.')
  const validated = validateJournalEntryLines(params.lines)
  const actor = await getActiveActor()
  const now = new Date().toISOString()
  const year = new Date().getFullYear()
  let entry!: JournalEntry

  await db.transaction('rw', [db.journalEntries, db.settings], async () => {
    const [currentSettings, existing] = await Promise.all([
      db.settings.get('app_settings'),
      db.journalEntries.toArray(),
    ])
    const { entryNumber, nextSeq } = formatNextJournalNumber(
      year,
      currentSettings?.sequences?.lastJournalSeq ?? 0,
      existing.map((e) => e.entryNumber)
    )
    if (currentSettings) {
      await db.settings.update('app_settings', {
        sequences: { ...currentSettings.sequences, lastJournalSeq: nextSeq },
        updatedAt: now,
      })
    }

    entry = {
      id: uid('jrn'),
      entryNumber,
      entryDate: params.entryDate || toLocalDateKey(now),
      description: desc,
      referenceNo: params.referenceNo?.trim() || undefined,
      lines: validated.cleanLines,
      totalDebit: validated.totalDebit,
      totalCredit: validated.totalCredit,
      status: 'posted',
      createdBy: actor.name,
      createdAt: now,
    }
    await db.journalEntries.add(entry)
  })

  await logActivity(
    'Accountant',
    'Posted Manual Journal',
    `${entry.entryNumber} — ${entry.description} (Dr/Cr ৳ ${entry.totalDebit.toFixed(2)})`
  )
  return entry
}

export async function reverseJournalEntry(entryId: string, reason?: string): Promise<JournalEntry> {
  await assertActorPermission('reports.view')
  const original = await repositories.journalEntries.getById(entryId)
  if (!original) throw new Error('Journal entry not found.')
  if (original.status === 'reversed') {
    throw new Error(`Journal entry ${original.entryNumber} has already been reversed.`)
  }

  const reversedLines: JournalLine[] = original.lines.map((l) => ({
    ...l,
    debit: l.credit,
    credit: l.debit,
    memo: `Reversal of ${original.entryNumber}`,
  }))

  const reversal = await createJournalEntry({
    entryDate: toLocalDateKey(new Date().toISOString()),
    description: `Reversal of ${original.entryNumber}: ${reason?.trim() || original.description}`,
    referenceNo: original.entryNumber,
    lines: reversedLines,
  })

  await db.transaction('rw', [db.journalEntries], async () => {
    await db.journalEntries.update(original.id, {
      status: 'reversed',
      reversedByEntryId: reversal.id,
    })
    await db.journalEntries.update(reversal.id, {
      reversesEntryId: original.id,
    })
  })

  return (await repositories.journalEntries.getById(reversal.id)) ?? reversal
}

export async function openCashDrawer(params: {
  drawerDate: string
  openingBalance: number
  manualCashIn?: number
  manualCashOut?: number
  notes?: string
}): Promise<CashDrawerSession> {
  await assertActorPermission('reports.view')
  const [existingForDate, payments, expenses, actor] = await Promise.all([
    db.cashDrawers.where('drawerDate').equals(params.drawerDate).first(),
    repositories.payments.getAll(),
    repositories.expenses.getAll(),
    getActiveActor(),
  ])
  if (existingForDate && existingForDate.status === 'closed') {
    throw new Error(`Cash drawer for ${params.drawerDate} is already closed.`)
  }

  const summary = calculateDailyCashDrawerSummary({
    drawerDate: params.drawerDate,
    openingBalance: params.openingBalance,
    manualCashIn: params.manualCashIn ?? existingForDate?.manualCashIn ?? 0,
    manualCashOut: params.manualCashOut ?? existingForDate?.manualCashOut ?? 0,
    payments,
    expenses,
  })

  const now = new Date().toISOString()
  const session: CashDrawerSession = {
    id: existingForDate?.id || uid('drw'),
    drawerDate: params.drawerDate,
    openingBalance: summary.openingBalance,
    manualCashIn: summary.manualCashIn,
    manualCashOut: summary.manualCashOut,
    cashSalesIn: summary.cashSalesIn,
    cashRefundsOut: summary.cashRefundsOut,
    cashExpensesOut: summary.cashExpensesOut,
    cashSupplierPaymentsOut: summary.cashSupplierPaymentsOut,
    expectedClosingBalance: summary.expectedClosingBalance,
    status: 'open',
    notes: params.notes?.trim() || existingForDate?.notes,
    openedBy: existingForDate?.openedBy || actor.name,
    openedAt: existingForDate?.openedAt || now,
  }
  await repositories.cashDrawers.upsert(session)
  await logActivity(
    'Accountant',
    existingForDate ? 'Updated Open Cash Drawer' : 'Opened Cash Drawer',
    `${session.drawerDate} — Opening Float ৳ ${session.openingBalance.toFixed(2)}`
  )
  return session
}

export async function closeCashDrawer(params: {
  drawerId: string
  countedClosingBalance: number
  notes?: string
}): Promise<CashDrawerSession> {
  await assertActorPermission('reports.view')
  const [drawer, payments, expenses, actor] = await Promise.all([
    repositories.cashDrawers.getById(params.drawerId),
    repositories.payments.getAll(),
    repositories.expenses.getAll(),
    getActiveActor(),
  ])
  if (!drawer) throw new Error('Cash drawer session not found.')
  if (drawer.status === 'closed') throw new Error(`Cash drawer for ${drawer.drawerDate} is already closed.`)

  const summary = calculateDailyCashDrawerSummary({
    drawerDate: drawer.drawerDate,
    openingBalance: drawer.openingBalance,
    manualCashIn: drawer.manualCashIn,
    manualCashOut: drawer.manualCashOut,
    countedClosingBalance: params.countedClosingBalance,
    payments,
    expenses,
  })

  const now = new Date().toISOString()
  await db.cashDrawers.update(drawer.id, {
    cashSalesIn: summary.cashSalesIn,
    cashRefundsOut: summary.cashRefundsOut,
    cashExpensesOut: summary.cashExpensesOut,
    cashSupplierPaymentsOut: summary.cashSupplierPaymentsOut,
    expectedClosingBalance: summary.expectedClosingBalance,
    countedClosingBalance: summary.countedClosingBalance,
    variance: summary.variance,
    status: 'closed',
    notes: params.notes?.trim() || drawer.notes,
    closedBy: actor.name,
    closedAt: now,
  })
  await logActivity(
    'Accountant',
    'Closed Cash Drawer',
    `${drawer.drawerDate} — Expected ৳ ${summary.expectedClosingBalance.toFixed(2)}, Counted ৳ ${(summary.countedClosingBalance ?? 0).toFixed(2)}, Variance ৳ ${(summary.variance ?? 0).toFixed(2)}`
  )
  return (await repositories.cashDrawers.getById(drawer.id))!
}

export async function saveFixedAsset(input: {
  id?: string
  assetCode?: string
  name: string
  category: string
  purchaseDate: string
  purchaseCost: number
  salvageValue?: number
  usefulLifeYears?: number
  accumulatedDepreciation?: number
  notes?: string
}): Promise<FixedAsset> {
  await assertActorPermission('reports.view')
  const name = input.name.trim()
  if (!name) throw new Error('Asset name is required.')
  const purchaseCost = roundBdt(Math.max(0, Number(input.purchaseCost) || 0))
  const salvageValue = roundBdt(Math.max(0, Math.min(purchaseCost, Number(input.salvageValue) || 0)))
  const accumulatedDepreciation = roundBdt(
    Math.max(0, Math.min(purchaseCost - salvageValue, Number(input.accumulatedDepreciation) || 0))
  )
  const netBookValue = roundBdt(Math.max(0, purchaseCost - accumulatedDepreciation))

  const existing = input.id ? await repositories.fixedAssets.getById(input.id) : undefined
  const count = await repositories.fixedAssets.count()
  const now = new Date().toISOString()

  const asset: FixedAsset = {
    id: existing?.id || uid('ast'),
    assetCode:
      input.assetCode?.trim().toUpperCase() ||
      existing?.assetCode ||
      `AST-${String(count + 1).padStart(4, '0')}`,
    name,
    category: input.category.trim() || 'Store Equipment',
    purchaseDate: input.purchaseDate || toLocalDateKey(now),
    purchaseCost,
    salvageValue,
    usefulLifeYears: Math.max(1, Math.floor(Number(input.usefulLifeYears) || 5)),
    accumulatedDepreciation,
    netBookValue,
    status: existing?.status || 'active',
    notes: input.notes?.trim() || undefined,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  }
  await repositories.fixedAssets.upsert(asset)
  await logActivity('Accountant', existing ? 'Updated Fixed Asset' : 'Registered Fixed Asset', `${asset.assetCode} — ${asset.name} (NBV ৳ ${asset.netBookValue.toFixed(2)})`)
  return asset
}

export async function disposeFixedAsset(id: string): Promise<void> {
  await assertActorPermission('reports.view')
  const existing = await repositories.fixedAssets.getById(id)
  if (!existing) return
  await db.fixedAssets.update(id, { status: 'disposed', updatedAt: new Date().toISOString() })
  await logActivity('Accountant', 'Disposed Fixed Asset', `${existing.assetCode} — ${existing.name}`)
}

export async function createFiscalYear(input: {
  name: string
  startDate: string
  endDate: string
}): Promise<FiscalYear> {
  await assertActorPermission('reports.view')
  const name = input.name.trim()
  if (!name) throw new Error('Fiscal year name is required.')
  if (input.endDate < input.startDate) throw new Error('End date must be on or after start date.')
  const fy: FiscalYear = {
    id: uid('fy'),
    name,
    startDate: input.startDate,
    endDate: input.endDate,
    status: 'open',
    createdAt: new Date().toISOString(),
  }
  await repositories.fiscalYears.create(fy)
  await logActivity('Accountant', 'Created Fiscal Year', `${fy.name} (${fy.startDate} to ${fy.endDate})`)
  return fy
}

export async function closeFiscalYear(id: string): Promise<FiscalYear> {
  await assertActorPermission('reports.view')
  const [fy, products, batches, sales, saleItems, customers, suppliers, payments, expenses, fixedAssets, actor] =
    await Promise.all([
      repositories.fiscalYears.getById(id),
      repositories.products.getAll(),
      repositories.batches.getAll(),
      repositories.sales.getAll(),
      repositories.saleItems.getAll(),
      repositories.customers.getAll(),
      repositories.suppliers.getAll(),
      repositories.payments.getAll(),
      repositories.expenses.getAll(),
      repositories.fixedAssets.getAll(),
      getActiveActor(),
    ])
  if (!fy) throw new Error('Fiscal year not found.')
  if (fy.status === 'closed') throw new Error(`Fiscal year "${fy.name}" is already closed.`)

  const bs = calculateSimpleBalanceSheet({
    products,
    batches,
    sales,
    saleItems,
    customers,
    suppliers,
    payments,
    expenses,
    fixedAssets,
  })
  const now = new Date().toISOString()
  await db.fiscalYears.update(fy.id, {
    status: 'closed',
    closingNetProfit: bs.netOperatingProfit,
    closingTotalAssets: bs.totalAssets,
    closingTotalLiabilities: bs.totalLiabilities,
    closingTotalEquity: bs.impliedOwnerEquity,
    closedBy: actor.name,
    closedAt: now,
  })
  await logActivity(
    'Accountant',
    'Closed Fiscal Year',
    `${fy.name} closed — Assets ৳ ${bs.totalAssets.toFixed(2)}, Net Profit ৳ ${bs.netOperatingProfit.toFixed(2)}`
  )
  return (await repositories.fiscalYears.getById(fy.id))!
}

export async function createCategory(data: Omit<Category, 'id' | 'slug' | 'createdAt'>): Promise<Category> {
  await assertActorPermission('products.manage')
  const cat: Category = {
    ...data,
    id: uid('cat'),
    slug: data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    createdAt: new Date().toISOString(),
  }
  await repositories.categories.create(cat)
  await logActivity('Categories', 'Created Category', cat.name)
  return cat
}

export async function updateCategory(id: string, patch: Partial<Category>): Promise<void> {
  await assertActorPermission('products.manage')
  await repositories.categories.update(id, patch)
  if (patch.name) {
    const prods = await db.products.where('categoryId').equals(id).toArray()
    for (const p of prods) {
      await db.products.update(p.id, { categoryName: patch.name })
    }
  }
}

export async function deleteCategory(id: string): Promise<void> {
  await assertActorPermission('products.manage')
  const linked = await db.products.where('categoryId').equals(id).count()
  if (linked > 0) {
    throw new Error(`Cannot delete category with ${linked} assigned product(s). Reassign products first.`)
  }
  await repositories.categories.delete(id)
}

export async function createExpenseCategory(name: string, description = ''): Promise<ExpenseCategory> {
  await assertActorPermission('expenses.manage')
  const ec: ExpenseCategory = {
    id: uid('expcat'),
    name: name.trim(),
    description: description.trim(),
    createdAt: new Date().toISOString(),
  }
  await repositories.expenseCategories.create(ec)
  return ec
}

export async function createExpense(
  data: Omit<Expense, 'id' | 'expenseNumber' | 'categoryName' | 'createdBy' | 'createdAt'>
): Promise<Expense> {
  await assertActorPermission('expenses.manage')
  const [cat, actor, count] = await Promise.all([
    repositories.expenseCategories.getById(data.categoryId),
    getActiveActor(),
    repositories.expenses.count(),
  ])
  const expense: Expense = {
    ...data,
    id: uid('exp'),
    expenseNumber: `EXP-${new Date().getFullYear()}-${String(count + 1).padStart(3, '0')}`,
    categoryName: cat?.name || 'General',
    createdBy: actor.name,
    createdAt: new Date().toISOString(),
  }
  await repositories.expenses.create(expense)
  await logActivity('Expenses', 'Recorded Expense', `${expense.title} — ৳ ${expense.amount.toFixed(2)}`)
  return expense
}

export async function updateExpense(id: string, patch: Partial<Expense>): Promise<void> {
  await assertActorPermission('expenses.manage')
  if (patch.categoryId) {
    const cat = await repositories.expenseCategories.getById(patch.categoryId)
    if (cat) patch.categoryName = cat.name
  }
  await repositories.expenses.update(id, patch)
  await logActivity('Expenses', 'Updated Expense', patch.title || id)
}

export async function deleteExpense(id: string): Promise<void> {
  await assertActorPermission('expenses.manage')
  await repositories.expenses.delete(id)
  await logActivity('Expenses', 'Deleted Expense', id)
}

export async function createStaffMember(data: Omit<StaffMember, 'id' | 'joinedAt'>): Promise<StaffMember> {
  await assertActorPermission('staff.manage')
  let hashed: Pick<StaffMember, 'pinHash' | 'pinSalt' | 'pinKdf' | 'pinIterations'>

  if (data.pinHash || data.pinSalt) {
    if (classifyStaffAuthRecord(data) !== 'hashed') {
      throw new Error(
        `Invalid pre-hashed PIN record. PBKDF2-SHA256 with at least ${PBKDF2_ITERATIONS} iterations is required.`
      )
    }
    hashed = {
      pinHash: data.pinHash,
      pinSalt: data.pinSalt,
      pinKdf: data.pinKdf || 'pbkdf2-sha256',
      pinIterations: data.pinIterations,
    }
  } else {
    const rawPin = (data.pinCode || '').trim()
    if (rawPin.length < 4) {
      throw new Error('A valid login PIN (at least 4 characters) is required when creating a staff account.')
    }
    hashed = await hashPin(rawPin)
  }

  const { pinCode: _discardedPin, ...rest } = data
  void _discardedPin
  const member: StaffMember = {
    ...rest,
    ...hashed,
    id: uid('staff'),
    joinedAt: toLocalDateKey(new Date().toISOString()),
    lastActiveAt: new Date().toISOString(),
  }
  await repositories.staff.create(member)
  await logActivity('Staff', 'Added Staff', `${member.name} (${member.role})`)
  return member
}

export async function updateStaffMember(id: string, patch: Partial<StaffMember>): Promise<void> {
  await assertActorPermission('staff.manage')
  const nextPatch: Partial<StaffMember> = { ...patch }
  if (typeof nextPatch.pinCode === 'string' && nextPatch.pinCode.trim().length > 0) {
    const hashed = await hashPin(nextPatch.pinCode.trim())
    Object.assign(nextPatch, hashed)
  }
  delete nextPatch.pinCode
  await db.transaction('rw', db.staff, async () => {
    const current = await db.staff.get(id)
    if (!current) throw new Error('Staff account not found.')
    const merged: StaffMember = { ...current, ...nextPatch }
    if (nextPatch.pinHash && nextPatch.pinSalt) {
      delete merged.pinCode
    }
    await db.staff.put(merged)
  })
  await logActivity('Staff', 'Updated Staff', patch.name || id)
}

export async function deleteStaffMember(id: string): Promise<void> {
  const actor = await assertActorPermission('staff.manage')
  if (actor.id === id) {
    throw new Error('Cannot delete the currently active staff session.')
  }
  await repositories.staff.delete(id)
}

/**
 * Internal helper — NEVER exported directly.
 * Active staff switching is strictly gated behind PIN verification in `verifyStaffPin()`.
 */
async function syncActiveStaffSettings(staffId: string): Promise<void> {
  const member = await repositories.staff.getById(staffId)
  if (!member || member.status !== 'active') throw new Error('Active staff member not found.')
  const settings = await repositories.settings.getById('app_settings')
  if (!settings) return
  const now = new Date().toISOString()
  await repositories.settings.upsert({
    ...settings,
    user: {
      activeStaffId: member.id,
      profileName: member.name,
      profileEmail: member.email,
      profilePhone: member.phone,
    },
    updatedAt: now,
  })
  await repositories.staff.update(member.id, { lastActiveAt: now })
  await logActivity('Staff', 'Authenticated Session', `Signed in as ${member.name} (${member.role})`)
}

export async function updateAppSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  await assertActorPermission('settings.manage')
  const current = await repositories.settings.getById('app_settings')
  if (!current) throw new Error('Settings record missing.')
  const merged: AppSettings = {
    ...current,
    ...patch,
    store: { ...current.store, ...(patch.store || {}) },
    pos: { ...current.pos, ...(patch.pos || {}) },
    inventory: { ...current.inventory, ...(patch.inventory || {}) },
    user: { ...current.user, ...(patch.user || {}) },
    updatedAt: new Date().toISOString(),
  }
  await repositories.settings.upsert(merged)
  await logActivity('Settings', 'Updated Settings', 'Application settings saved.')
  await refreshSystemNotifications()
  return merged
}

export async function markAllNotificationsRead(): Promise<void> {
  const all = await repositories.notifications.getAll()
  await repositories.notifications.bulkPut(all.map((n) => ({ ...n, read: true })))
}

/* ============================================================================
 * BACKUP & RESTORE (INDEXEDDB SNAPSHOT)
 * ========================================================================== */

export async function verifyStaffPin(staffId: string, pin: string): Promise<StaffMember> {
  const member = await repositories.staff.getById(staffId)
  if (!member) throw new Error('Staff account not found.')
  if (member.status !== 'active') throw new Error('This staff account is inactive.')

  const authStatus = classifyStaffAuthRecord(member)
  if (authStatus === 'malformed') {
    throw new Error(
      'Authentication record is incomplete or corrupted. An administrator must reset this account PIN in Staff Management (or restore from a valid backup).'
    )
  }

  const trimmedPin = pin.trim()
  let verified = false
  let needsLegacyMigration = false

  if (authStatus === 'hashed') {
    verified = await verifyPinHash(trimmedPin, member)
  } else {
    const legacyPin = member.pinCode!.trim()
    verified = trimmedPin.length >= 4 && trimmedPin === legacyPin
    needsLegacyMigration = verified
  }

  if (!verified) {
    throw new Error('Incorrect PIN / Passcode.')
  }

  const now = new Date().toISOString()
  let updatedMember: StaffMember = { ...member, lastActiveAt: now }

  if (needsLegacyMigration) {
    // Compute PBKDF2 hash in memory first; write atomically per staff record once derivation succeeds.
    const hashed = await hashPin(trimmedPin)
    await db.transaction('rw', db.staff, async () => {
      const current = await db.staff.get(member.id)
      if (!current) return
      const migrated: StaffMember = {
        ...current,
        ...hashed,
        lastActiveAt: now,
      }
      delete migrated.pinCode
      await db.staff.put(migrated)
      updatedMember = migrated
    })
  } else {
    await repositories.staff.update(member.id, { lastActiveAt: now })
  }

  await syncActiveStaffSettings(member.id)
  return updatedMember
}

export async function updateStaffPin(
  staffId: string,
  currentPin: string,
  newPin: string
): Promise<void> {
  const actor = await getActiveStaffRecord()
  if (!actor) {
    throw new Error('Permission denied: sign in required to update PIN.')
  }
  if (actor.id !== staffId && !evaluateStaffPermission(actor, 'staff.manage')) {
    throw new Error('Permission denied: you can only change your own PIN unless you have staff.manage permission.')
  }

  const member = await repositories.staff.getById(staffId)
  if (!member) throw new Error('Staff account not found.')
  if (member.status !== 'active') throw new Error('This staff account is inactive.')

  const authStatus = classifyStaffAuthRecord(member)
  if (authStatus === 'malformed') {
    throw new Error(
      'Authentication record is incomplete or corrupted. An administrator must reset this account PIN in Staff Management.'
    )
  }

  const trimmedCurrent = currentPin.trim()
  const currentValid =
    authStatus === 'hashed'
      ? await verifyPinHash(trimmedCurrent, member)
      : trimmedCurrent === member.pinCode!.trim()

  if (!currentValid) {
    throw new Error('Current PIN / Password is incorrect.')
  }

  const trimmedNew = newPin.trim()
  if (trimmedNew.length < 4) {
    throw new Error('New PIN / Password must be at least 4 characters.')
  }

  // Derive PBKDF2 hash in memory before opening the atomic per-record transaction.
  const hashed = await hashPin(trimmedNew)
  await db.transaction('rw', db.staff, async () => {
    const current = await db.staff.get(member.id)
    if (!current) throw new Error('Staff account not found.')
    const updated: StaffMember = {
      ...current,
      ...hashed,
    }
    delete updated.pinCode
    await db.staff.put(updated)
  })
  await logActivity('Security', 'Updated PIN/Password', `Updated login credentials for ${member.name}.`)
}

export async function clearDemoDataForProduction(): Promise<void> {
  await assertActorPermission('settings.manage')
  const now = new Date().toISOString()
  const existingSettings = await db.settings.get('app_settings')
  const existingStaff = await db.staff.toArray()
  const adminStaff =
    existingStaff.find((s) => s.id === existingSettings?.user.activeStaffId) ||
    existingStaff.find((s) => s.role === 'Super Admin' || s.role === 'Admin') ||
    existingStaff[0]

  const walkInCustomer: Customer = {
    id: 'cust-walkin',
    customerCode: 'CUS-0000',
    name: 'Walk-in Customer',
    phone: '',
    customerType: 'walk_in',
    status: 'active',
    openingBalance: 0,
    outstandingBalance: 0,
    totalPurchases: 0,
    totalOrders: 0,
    loyaltyPoints: 0,
    isDefaultWalkIn: true,
    createdAt: now,
    updatedAt: now,
  }

  await db.transaction(
    'rw',
    [
      db.products,
      db.batches,
      db.stockMovements,
      db.sales,
      db.saleItems,
      db.draftSales,
      db.purchases,
      db.purchaseItems,
      db.customers,
      db.patients,
      db.doctors,
      db.prescriptions,
      db.suppliers,
      db.payments,
      db.expenses,
      db.returns,
      db.notifications,
      db.activityLogs,
      db.requiredItems,
      db.goodsReceivedNotes,
      db.stockSnapshots,
      db.orders,
      db.loyaltyTransactions,
      db.staffAttendance,
      db.payrollRecords,
      db.journalEntries,
      db.cashDrawers,
      db.fixedAssets,
      db.fiscalYears,
      db.settings,
    ],
    async () => {
      await Promise.all([
        db.products.clear(),
        db.batches.clear(),
        db.stockMovements.clear(),
        db.sales.clear(),
        db.saleItems.clear(),
        db.draftSales.clear(),
        db.purchases.clear(),
        db.purchaseItems.clear(),
        db.customers.clear(),
        db.patients.clear(),
        db.doctors.clear(),
        db.prescriptions.clear(),
        db.suppliers.clear(),
        db.payments.clear(),
        db.expenses.clear(),
        db.returns.clear(),
        db.notifications.clear(),
        db.activityLogs.clear(),
        db.requiredItems.clear(),
        db.goodsReceivedNotes.clear(),
        db.stockSnapshots.clear(),
        db.orders.clear(),
        db.loyaltyTransactions.clear(),
        db.staffAttendance.clear(),
        db.payrollRecords.clear(),
        db.journalEntries.clear(),
        db.cashDrawers.clear(),
        db.fixedAssets.clear(),
        db.fiscalYears.clear(),
      ])

      await db.customers.put(walkInCustomer)

      if (existingSettings) {
        await db.settings.put({
          ...existingSettings,
          pos: {
            ...existingSettings.pos,
            defaultCustomerId: 'cust-walkin',
          },
          user: {
            ...existingSettings.user,
            activeStaffId: adminStaff?.id || existingSettings.user.activeStaffId,
          },
          sequences: {
            lastInvoiceSeq: 1000,
            lastPurchaseSeq: 1000,
            lastGrnSeq: 1000,
            lastPaymentSeq: 1000,
            lastReturnSeq: 1000,
            lastSnapshotSeq: 1000,
            lastOrderSeq: 1000,
            lastPayrollSeq: 1000,
            lastJournalSeq: 1000,
          },
          initializedClean: true,
          updatedAt: now,
        })
      }
    }
  )

  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('pharmacy_pos_skip_demo_seed', '1')
  }

  await logActivity(
    'Settings',
    'Cleared Demo Data',
    'Reset transactional & catalog data for clean production start while keeping store settings, staff, and chart of accounts.'
  )
}

export async function exportFullDatabaseBackup(): Promise<string> {
  await assertActorPermission('settings.manage')
  const settings = await db.settings.get('app_settings')
  // Hash any legacy plaintext PINs in the export snapshot ONLY — never mutate live db.staff during export.
  const rawStaff = await db.staff.toArray()
  const sanitizedStaff = await Promise.all(
    rawStaff.map((member) => sanitizeStaffForStorageOrBackup(member))
  )
  const snapshot = {
    application: settings?.store.storeName || 'Pharmacy POS Management',
    schema: 'pharmacy-pos-backup',
    version: 2,
    exportedAt: new Date().toISOString(),
    data: {
      products: await db.products.toArray(),
      categories: await db.categories.toArray(),
      brands: await db.brands.toArray(),
      batches: await db.batches.toArray(),
      stockMovements: await db.stockMovements.toArray(),
      sales: await db.sales.toArray(),
      saleItems: await db.saleItems.toArray(),
      draftSales: await db.draftSales.toArray(),
      purchases: await db.purchases.toArray(),
      purchaseItems: await db.purchaseItems.toArray(),
      customers: await db.customers.toArray(),
      patients: await db.patients.toArray(),
      doctors: await db.doctors.toArray(),
      prescriptions: await db.prescriptions.toArray(),
      suppliers: await db.suppliers.toArray(),
      payments: await db.payments.toArray(),
      expenses: await db.expenses.toArray(),
      expenseCategories: await db.expenseCategories.toArray(),
      returns: await db.returns.toArray(),
      notifications: await db.notifications.toArray(),
      staff: sanitizedStaff,
      activityLogs: await db.activityLogs.toArray(),
      settings: await db.settings.toArray(),
      requiredItems: await db.requiredItems.toArray(),
      goodsReceivedNotes: await db.goodsReceivedNotes.toArray(),
      stockSnapshots: await db.stockSnapshots.toArray(),
      orders: await db.orders.toArray(),
      loyaltyTransactions: await db.loyaltyTransactions.toArray(),
      masterRecords: await db.masterRecords.toArray(),
      staffAttendance: await db.staffAttendance.toArray(),
      payrollRecords: await db.payrollRecords.toArray(),
      accounts: await db.accounts.toArray(),
      journalEntries: await db.journalEntries.toArray(),
      cashDrawers: await db.cashDrawers.toArray(),
      fixedAssets: await db.fixedAssets.toArray(),
      fiscalYears: await db.fiscalYears.toArray(),
    },
  }
  await logActivity('Settings', 'Exported Backup', 'Exported complete database backup (all 36 tables).')
  return JSON.stringify(snapshot, null, 2)
}

export async function restoreFullDatabaseBackup(jsonContent: string): Promise<void> {
  await assertActorPermission('settings.manage')
  let parsed: { application?: string; data?: Record<string, unknown[]> }
  try {
    parsed = JSON.parse(jsonContent)
  } catch {
    throw new Error('Invalid JSON backup file.')
  }
  if (!parsed?.data || !Array.isArray(parsed.data.products)) {
    throw new Error('Backup file does not match Pharmacy POS backup schema.')
  }

  const d = parsed.data
  // Prepare and hash any legacy plaintext PINs BEFORE entering the atomic DB transaction
  // so any preparation failure leaves existing IndexedDB records 100% untouched.
  const preparedStaff: StaffMember[] = Array.isArray(d.staff)
    ? await Promise.all(
        (d.staff as StaffMember[]).map((member) => sanitizeStaffForStorageOrBackup(member))
      )
    : []

  await db.transaction(
    'rw',
    [
      db.products,
      db.categories,
      db.brands,
      db.batches,
      db.stockMovements,
      db.sales,
      db.saleItems,
      db.draftSales,
      db.purchases,
      db.purchaseItems,
      db.customers,
      db.patients,
      db.doctors,
      db.prescriptions,
      db.suppliers,
      db.payments,
      db.expenses,
      db.expenseCategories,
      db.returns,
      db.notifications,
      db.staff,
      db.activityLogs,
      db.settings,
      db.requiredItems,
      db.goodsReceivedNotes,
      db.stockSnapshots,
      db.orders,
      db.loyaltyTransactions,
      db.masterRecords,
      db.staffAttendance,
      db.payrollRecords,
      db.accounts,
      db.journalEntries,
      db.cashDrawers,
      db.fixedAssets,
      db.fiscalYears,
    ],
    async () => {
      await Promise.all([
        db.products.clear(),
        db.categories.clear(),
        db.brands.clear(),
        db.batches.clear(),
        db.stockMovements.clear(),
        db.sales.clear(),
        db.saleItems.clear(),
        db.draftSales.clear(),
        db.purchases.clear(),
        db.purchaseItems.clear(),
        db.customers.clear(),
        db.patients.clear(),
        db.doctors.clear(),
        db.prescriptions.clear(),
        db.suppliers.clear(),
        db.payments.clear(),
        db.expenses.clear(),
        db.expenseCategories.clear(),
        db.returns.clear(),
        db.notifications.clear(),
        db.staff.clear(),
        db.activityLogs.clear(),
        db.settings.clear(),
        db.requiredItems.clear(),
        db.goodsReceivedNotes.clear(),
        db.stockSnapshots.clear(),
        db.orders.clear(),
        db.loyaltyTransactions.clear(),
        db.masterRecords.clear(),
        db.staffAttendance.clear(),
        db.payrollRecords.clear(),
        db.accounts.clear(),
        db.journalEntries.clear(),
        db.cashDrawers.clear(),
        db.fixedAssets.clear(),
        db.fiscalYears.clear(),
      ])

      if (d.products?.length) await db.products.bulkPut(d.products as Product[])
      if (d.categories?.length) await db.categories.bulkPut(d.categories as Category[])
      if (d.brands?.length) await db.brands.bulkPut(d.brands as Brand[])
      if (d.batches?.length) await db.batches.bulkPut(d.batches as Batch[])
      if (d.stockMovements?.length) await db.stockMovements.bulkPut(d.stockMovements as StockMovement[])
      if (d.sales?.length) await db.sales.bulkPut(d.sales as Sale[])
      if (d.saleItems?.length) await db.saleItems.bulkPut(d.saleItems as SaleItem[])
      if (d.draftSales?.length) await db.draftSales.bulkPut(d.draftSales as DraftSale[])
      if (d.purchases?.length) await db.purchases.bulkPut(d.purchases as Purchase[])
      if (d.purchaseItems?.length) await db.purchaseItems.bulkPut(d.purchaseItems as PurchaseItem[])
      if (d.customers?.length) await db.customers.bulkPut(d.customers as Customer[])
      if (d.patients?.length) await db.patients.bulkPut(d.patients as Patient[])
      if (d.doctors?.length) await db.doctors.bulkPut(d.doctors as Doctor[])
      if (d.prescriptions?.length) await db.prescriptions.bulkPut(d.prescriptions as Prescription[])
      if (d.suppliers?.length) await db.suppliers.bulkPut(d.suppliers as Supplier[])
      if (d.payments?.length) await db.payments.bulkPut(d.payments as Payment[])
      if (d.expenses?.length) await db.expenses.bulkPut(d.expenses as Expense[])
      if (d.expenseCategories?.length) await db.expenseCategories.bulkPut(d.expenseCategories as ExpenseCategory[])
      if (d.returns?.length) await db.returns.bulkPut(d.returns as ReturnRecord[])
      if (d.notifications?.length) await db.notifications.bulkPut(d.notifications as NotificationItem[])
      if (preparedStaff.length) await db.staff.bulkPut(preparedStaff)
      if (d.activityLogs?.length) await db.activityLogs.bulkPut(d.activityLogs as ActivityLog[])
      if (d.settings?.length) await db.settings.bulkPut(d.settings as AppSettings[])
      if (d.requiredItems?.length) await db.requiredItems.bulkPut(d.requiredItems as RequiredItem[])
      if (d.goodsReceivedNotes?.length) await db.goodsReceivedNotes.bulkPut(d.goodsReceivedNotes as GoodsReceivedNote[])
      if (d.stockSnapshots?.length) await db.stockSnapshots.bulkPut(d.stockSnapshots as StockSnapshot[])
      if (d.orders?.length) await db.orders.bulkPut(d.orders as Order[])
      if (d.loyaltyTransactions?.length) await db.loyaltyTransactions.bulkPut(d.loyaltyTransactions as LoyaltyTransaction[])
      if (d.masterRecords?.length) await db.masterRecords.bulkPut(d.masterRecords as MasterRecord[])
      if (d.staffAttendance?.length) await db.staffAttendance.bulkPut(d.staffAttendance as StaffAttendance[])
      if (d.payrollRecords?.length) await db.payrollRecords.bulkPut(d.payrollRecords as PayrollRecord[])
      if (d.accounts?.length) await db.accounts.bulkPut(d.accounts as Account[])
      if (d.journalEntries?.length) await db.journalEntries.bulkPut(d.journalEntries as JournalEntry[])
      if (d.cashDrawers?.length) await db.cashDrawers.bulkPut(d.cashDrawers as CashDrawerSession[])
      if (d.fixedAssets?.length) await db.fixedAssets.bulkPut(d.fixedAssets as FixedAsset[])
      if (d.fiscalYears?.length) await db.fiscalYears.bulkPut(d.fiscalYears as FiscalYear[])
    }
  )

  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('pharmacy_pos_skip_demo_seed', '1')
  }

  await logActivity('Settings', 'Restored Backup', 'Restored full database backup from JSON file.')
}
