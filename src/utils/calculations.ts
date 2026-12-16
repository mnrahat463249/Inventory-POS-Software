import { differenceInDays, format, startOfDay, startOfMonth, subDays, subMonths } from 'date-fns'
import { isExpiredDate, isExpiringSoonDate, parseDateSafe } from './date'
import type {
  Account,
  AccountType,
  Batch,
  BatchAllocation,
  Customer,
  DeliveryStatus,
  Expense,
  FixedAsset,
  JournalEntry,
  JournalLine,
  LoyaltyTransaction,
  MasterRecord,
  MasterRecordKind,
  OrderItem,
  Payment,
  PayrollRecord,
  Prescription,
  Product,
  ProductClassification,
  Purchase,
  PurchaseItem,
  RequiredItem,
  ReturnRecord,
  Sale,
  SaleItem,
  StaffAttendance,
  StaffMember,
  StockMovement,
  StockSnapshot,
  StockSnapshotItem,
  Supplier,
} from '@/types'

/**
 * Centralized financial & inventory calculation engine for Pharmacy POS (BDT ৳).
 *
 * Design rules:
 * - All monetary figures are rounded to 2 decimal places using sign-safe BDT rounding.
 * - Batch-level COGS is derived from actual FEFO batch allocations whenever present,
 *   falling back to `SaleItem.purchasePrice` only for legacy records without batch costs.
 * - Net Sales Revenue is ex-VAT merchandise revenue after discounts and returns so VAT
 *   collected on behalf of tax authorities is never conflated with store profit.
 * - Operating expenses are deducted once when moving from Gross Profit to Net Profit.
 */

export const FIVE_COUNTERS = [
  { id: 'counter-1', name: 'Counter 1 (Pharmacy Items)' },
  { id: 'counter-2', name: 'Counter 2 (Surgical Items)' },
  { id: 'counter-3', name: 'Counter 3 (Food Items)' },
  { id: 'counter-4', name: 'Counter 4 (Book Items)' },
  { id: 'counter-5', name: 'Counter 5 (Alternative Medicine)' },
] as const

export const UNCATEGORIZED_COUNTER = {
  id: 'uncategorized',
  name: 'Uncategorized / Historical',
} as const

/** Sign-safe 2-decimal BDT monetary rounding. */
export function roundBdt(value: number): number {
  if (!Number.isFinite(value) || value === 0) return 0
  const sign = value < 0 ? -1 : 1
  return (sign * Math.round((Math.abs(value) + Number.EPSILON) * 100)) / 100
}

export interface SaleLineCalculationInput {
  quantity: number
  unitPrice: number
  itemDiscountAmount?: number
}

export interface SaleTotalsResult {
  subtotal: number
  itemDiscountsTotal: number
  invoiceDiscountAmount: number
  totalDiscountAmount: number
  insuranceAmount: number
  taxableAmount: number
  vatRate: number
  vatAmount: number
  deliveryCharge: number
  grandTotal: number
  effectivePaid: number
  dueAmount: number
  changeAmount: number
}

export function calculateSaleTotals(params: {
  lines: SaleLineCalculationInput[]
  discountType: 'fixed' | 'percent'
  discountValue: number
  insuranceAmount: number
  deliveryCharge: number
  vatRate: number
  paidAmount: number
}): SaleTotalsResult {
  let subtotal = 0
  let itemDiscountsTotal = 0

  for (const line of params.lines) {
    const qty = Math.max(0, Number(line.quantity) || 0)
    const price = Math.max(0, Number(line.unitPrice) || 0)
    const lineGross = roundBdt(qty * price)
    const itemDisc = roundBdt(Math.min(lineGross, Math.max(0, Number(line.itemDiscountAmount) || 0)))
    subtotal = roundBdt(subtotal + lineGross)
    itemDiscountsTotal = roundBdt(itemDiscountsTotal + itemDisc)
  }

  const afterItemDiscounts = roundBdt(Math.max(0, subtotal - itemDiscountsTotal))
  const invoiceDiscountAmount =
    params.discountType === 'percent'
      ? roundBdt((afterItemDiscounts * Math.min(100, Math.max(0, params.discountValue || 0))) / 100)
      : roundBdt(Math.min(afterItemDiscounts, Math.max(0, params.discountValue || 0)))

  const totalDiscountAmount = roundBdt(itemDiscountsTotal + invoiceDiscountAmount)
  const afterAllDiscounts = roundBdt(Math.max(0, subtotal - totalDiscountAmount))

  const insuranceAmount = roundBdt(
    Math.min(afterAllDiscounts, Math.max(0, params.insuranceAmount || 0))
  )
  const taxableAmount = roundBdt(Math.max(0, afterAllDiscounts - insuranceAmount))
  const vatRate = Math.max(0, Number(params.vatRate) || 0)
  const vatAmount = roundBdt((taxableAmount * vatRate) / 100)
  const deliveryCharge = roundBdt(Math.max(0, params.deliveryCharge || 0))
  const grandTotal = roundBdt(taxableAmount + vatAmount + deliveryCharge)

  const paid = roundBdt(Math.max(0, params.paidAmount || 0))
  const effectivePaid = roundBdt(Math.min(paid, grandTotal))
  const dueAmount = roundBdt(Math.max(0, grandTotal - effectivePaid))
  const changeAmount = roundBdt(Math.max(0, paid - grandTotal))

  return {
    subtotal,
    itemDiscountsTotal,
    invoiceDiscountAmount,
    totalDiscountAmount,
    insuranceAmount,
    taxableAmount,
    vatRate,
    vatAmount,
    deliveryCharge,
    grandTotal,
    effectivePaid,
    dueAmount,
    changeAmount,
  }
}

/**
 * Computes weighted average batch unit cost from FEFO allocations.
 */
export function calculateWeightedBatchUnitCost(
  allocations: BatchAllocation[],
  fallbackUnitCost: number
): number {
  const totalQty = allocations.reduce((sum, a) => sum + Math.max(0, a.quantity), 0)
  if (totalQty <= 0) return roundBdt(Math.max(0, fallbackUnitCost))
  const totalCost = allocations.reduce(
    (sum, a) => sum + Math.max(0, a.quantity) * Math.max(0, a.purchasePrice ?? fallbackUnitCost),
    0
  )
  return roundBdt(totalCost / totalQty)
}

/**
 * Computes exact net COGS for a SaleItem after accounting for returned quantities,
 * preferring per-batch purchase prices stored on `batchAllocations`.
 */
export function calculateSaleItemNetCogs(item: SaleItem): number {
  const netQty = Math.max(0, item.quantity - (item.returnedQuantity || 0))
  if (netQty <= 0) return 0

  if (item.batchAllocations && item.batchAllocations.length > 0) {
    const hasPerBatchReturn = item.batchAllocations.some(
      (a) => typeof a.returnedQuantity === 'number'
    )
    if (hasPerBatchReturn) {
      let cogs = 0
      for (const alloc of item.batchAllocations) {
        const remaining = Math.max(0, alloc.quantity - (alloc.returnedQuantity ?? 0))
        const unitCost = alloc.purchasePrice ?? item.purchasePrice
        cogs = roundBdt(cogs + remaining * unitCost)
      }
      return cogs
    }

    // Legacy record without per-allocation returnedQuantity: apply weighted batch unit cost to netQty
    const weightedUnit = calculateWeightedBatchUnitCost(item.batchAllocations, item.purchasePrice)
    return roundBdt(netQty * weightedUnit)
  }

  return roundBdt(netQty * item.purchasePrice)
}

export interface ReturnLineBreakdown {
  grossLineAmount: number
  itemDiscountProrated: number
  invoiceDiscountProrated: number
  totalDiscountProrated: number
  netSubtotalRefund: number
  vatRefund: number
  totalRefund: number
}

/**
 * Calculates exact refundable subtotal, prorated discounts (item + invoice), and VAT
 * for returning `returnQuantity` units of `saleItem` from `sale`.
 */
export function calculateReturnLineBreakdown(
  sale: Pick<Sale, 'subtotal' | 'discountAmount' | 'vatRate'>,
  saleItem: Pick<SaleItem, 'quantity' | 'unitPrice' | 'discountAmount' | 'vatRate'>,
  returnQuantity: number,
  allSaleItems?: Pick<SaleItem, 'discountAmount'>[]
): ReturnLineBreakdown {
  const qty = Math.max(0, returnQuantity)
  if (qty <= 0 || saleItem.quantity <= 0) {
    return {
      grossLineAmount: 0,
      itemDiscountProrated: 0,
      invoiceDiscountProrated: 0,
      totalDiscountProrated: 0,
      netSubtotalRefund: 0,
      vatRefund: 0,
      totalRefund: 0,
    }
  }

  const grossLineAmount = roundBdt(qty * saleItem.unitPrice)
  const itemDiscountProrated = roundBdt(
    Math.min(grossLineAmount, ((saleItem.discountAmount || 0) / saleItem.quantity) * qty)
  )
  const afterItemDiscount = roundBdt(Math.max(0, grossLineAmount - itemDiscountProrated))

  // Separate invoice-level discount from item-level discounts so item discounts are never double-prorated
  const totalItemDiscounts = roundBdt(
    allSaleItems
      ? allSaleItems.reduce((sum, i) => sum + Math.max(0, i.discountAmount || 0), 0)
      : Math.max(0, saleItem.discountAmount || 0)
  )
  const invoiceLevelDiscount = roundBdt(Math.max(0, (sale.discountAmount || 0) - totalItemDiscounts))
  const saleAfterItemDiscounts = roundBdt(Math.max(0, sale.subtotal - totalItemDiscounts))
  const invoiceDiscountRatio =
    saleAfterItemDiscounts > 0 ? Math.min(1, invoiceLevelDiscount / saleAfterItemDiscounts) : 0
  const invoiceDiscountProrated = roundBdt(afterItemDiscount * invoiceDiscountRatio)
  const totalDiscountProrated = roundBdt(itemDiscountProrated + invoiceDiscountProrated)

  const netSubtotalRefund = roundBdt(Math.max(0, afterItemDiscount - invoiceDiscountProrated))
  const effectiveVatRate = Math.max(0, saleItem.vatRate ?? sale.vatRate ?? 0)
  const vatRefund = roundBdt((netSubtotalRefund * effectiveVatRate) / 100)
  const totalRefund = roundBdt(netSubtotalRefund + vatRefund)

  return {
    grossLineAmount,
    itemDiscountProrated,
    invoiceDiscountProrated,
    totalDiscountProrated,
    netSubtotalRefund,
    vatRefund,
    totalRefund,
  }
}

export interface BatchRestockPlan {
  restocks: {
    batchId: string
    batchNumber: string
    quantity: number
    purchasePrice?: number
  }[]
  updatedAllocations: BatchAllocation[]
}

/**
 * Distributes `returnQuantity` back across the original FEFO `batchAllocations`
 * without ever restoring more than the originally sold quantity for any batch.
 * Uses reverse-FEFO order (latest-allocated batch restored first) while preserving
 * each batch's remaining returnable cap.
 */
export function computeMultiBatchRestockPlan(
  allocations: BatchAllocation[],
  returnQuantity: number
): BatchRestockPlan {
  const updated: BatchAllocation[] = allocations.map((a) => ({
    ...a,
    returnedQuantity: a.returnedQuantity ?? 0,
  }))

  let remaining = Math.max(0, returnQuantity)
  const restocks: BatchRestockPlan['restocks'] = []

  // Traverse in reverse allocation order so multi-batch returns restore exact source batches
  for (let i = updated.length - 1; i >= 0 && remaining > 0; i--) {
    const alloc = updated[i]
    const returnableFromBatch = Math.max(0, alloc.quantity - (alloc.returnedQuantity ?? 0))
    if (returnableFromBatch <= 0) continue

    const take = Math.min(returnableFromBatch, remaining)
    alloc.returnedQuantity = (alloc.returnedQuantity ?? 0) + take
    remaining -= take
    restocks.push({
      batchId: alloc.batchId,
      batchNumber: alloc.batchNumber,
      quantity: take,
      purchasePrice: alloc.purchasePrice,
    })
  }

  return { restocks, updatedAllocations: updated }
}

export interface BatchInventoryValuation {
  /** Sum of (batch.quantity * batch.purchasePrice) for active, non-expired, non-damaged batches */
  sellableCostValue: number
  /** Sum of (batch.quantity * batch.sellingPrice) for active, non-expired, non-damaged batches */
  sellableRetailValue: number
  /** Cost value locked in expired batches with remaining stock */
  expiredCostValue: number
  /** Cost value locked in damaged batches with remaining stock */
  damagedCostValue: number
  sellableUnits: number
  expiredUnits: number
  expiredBatchCount: number
  expiringSoonBatchCount: number
  lowStockProductCount: number
  outOfStockProductCount: number
  totalActivePhysicalProducts: number
}

/**
 * Computes batch-accurate inventory valuation and stock health summary.
 *
 * Valuation rule:
 * - Sellable Inventory Value = Sum(batch.quantity * batch.purchasePrice) for batches where:
 *   product is active & not a service, batch.status === 'active', !isExpiredDate(batch.expiryDate),
 *   and batch.quantity > 0.
 * - Expired and damaged batch quantities are excluded from sellable inventory value and
 *   reported separately for operational visibility.
 */
export function calculateBatchInventoryValuation(
  batches: Batch[],
  products: Product[],
  expiryAlertDays = 90
): BatchInventoryValuation {
  const productMap = new Map(products.map((p) => [p.id, p]))
  const activePhysicalProducts = products.filter((p) => !p.isService && p.status === 'active')

  let sellableCostValue = 0
  let sellableRetailValue = 0
  let expiredCostValue = 0
  let damagedCostValue = 0
  let sellableUnits = 0
  let expiredUnits = 0
  let expiredBatchCount = 0
  let expiringSoonBatchCount = 0

  for (const b of batches) {
    if (b.quantity <= 0) continue
    const prod = productMap.get(b.productId)
    if (!prod || prod.isService || prod.status !== 'active') continue

    const expired = isExpiredDate(b.expiryDate) || b.status === 'expired'
    if (b.status === 'damaged') {
      damagedCostValue = roundBdt(damagedCostValue + b.quantity * b.purchasePrice)
      continue
    }
    if (expired) {
      expiredUnits += b.quantity
      expiredBatchCount += 1
      expiredCostValue = roundBdt(expiredCostValue + b.quantity * b.purchasePrice)
      continue
    }
    if (b.status === 'active') {
      sellableUnits += b.quantity
      sellableCostValue = roundBdt(sellableCostValue + b.quantity * b.purchasePrice)
      sellableRetailValue = roundBdt(sellableRetailValue + b.quantity * b.sellingPrice)
      if (isExpiringSoonDate(b.expiryDate, expiryAlertDays)) {
        expiringSoonBatchCount += 1
      }
    }
  }

  const lowStockProductCount = activePhysicalProducts.filter(
    (p) => p.stock > 0 && p.stock <= p.minStock
  ).length
  const outOfStockProductCount = activePhysicalProducts.filter((p) => p.stock <= 0).length

  return {
    sellableCostValue,
    sellableRetailValue,
    expiredCostValue,
    damagedCostValue,
    sellableUnits,
    expiredUnits,
    expiredBatchCount,
    expiringSoonBatchCount,
    lowStockProductCount,
    outOfStockProductCount,
    totalActivePhysicalProducts: activePhysicalProducts.length,
  }
}

export interface CounterBreakdownRow {
  counterId: string
  counterName: string
  invoicesCount: number
  quantitySold: number
  netSalesRevenue: number
  tradePriceCost: number
  grossProfit: number
}

export interface PeriodFinancialMetrics {
  invoicesCount: number
  totalItemsTraded: number
  totalQuantitySold: number
  grossSalesBeforeReturns: number
  returnSubtotal: number
  netSalesRevenue: number
  netTradePriceCost: number
  grossProfit: number
  operatingExpenses: number
  netProfit: number
  grossProfitMargin: number
  netProfitMargin: number
  salesVat: number
  returnVat: number
  netVatPayable: number
  counterBreakdown: CounterBreakdownRow[]
  hasUncategorizedCounterSales: boolean
}

export function toLocalDateKey(iso: string): string {
  if (!iso) return ''
  // Date-only strings (e.g. '2026-12-08') are already calendar dates — do not timezone-shift them
  if (iso.length === 10 && /^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  const parsed = new Date(iso)
  if (!Number.isNaN(parsed.getTime())) {
    return format(parsed, 'yyyy-MM-dd')
  }
  return iso.slice(0, 10)
}

function isIsoInRange(iso: string, dateFrom?: string, dateTo?: string): boolean {
  const day = toLocalDateKey(iso)
  if (dateFrom && day < dateFrom) return false
  if (dateTo && day > dateTo) return false
  return true
}

/**
 * Derives ex-VAT subtotal and VAT for a ReturnRecord, supporting both new records
 * (with explicit `subtotalAmount` & `vatAmount`) and legacy records.
 */
export function resolveReturnFinancials(
  ret: ReturnRecord,
  saleById: Map<string, Sale>
): { subtotal: number; vat: number; total: number } {
  if (typeof ret.subtotalAmount === 'number' && typeof ret.vatAmount === 'number') {
    return {
      subtotal: roundBdt(ret.subtotalAmount),
      vat: roundBdt(ret.vatAmount),
      total: roundBdt(ret.totalAmount),
    }
  }
  const parentSale = saleById.get(ret.referenceId)
  const vatRate = Math.max(0, parentSale?.vatRate ?? 0)
  if (vatRate <= 0) {
    return {
      subtotal: roundBdt(ret.totalAmount),
      vat: 0,
      total: roundBdt(ret.totalAmount),
    }
  }
  const subtotal = roundBdt(ret.totalAmount / (1 + vatRate / 100))
  const vat = roundBdt(ret.totalAmount - subtotal)
  return { subtotal, vat, total: roundBdt(ret.totalAmount) }
}

/**
 * Computes exact period financial metrics from IndexedDB records without fabricating
 * margins, mixing date ranges, or double-counting VAT/returns/expenses.
 */
export function calculatePeriodFinancialMetrics(params: {
  sales: Sale[]
  saleItems: SaleItem[]
  returns: ReturnRecord[]
  expenses: Expense[]
  dateFrom?: string
  dateTo?: string
  counters?: { id: string; name: string }[]
}): PeriodFinancialMetrics {
  const { sales, saleItems, returns, expenses, dateFrom, dateTo, counters } = params

  const allSalesById = new Map(sales.map((s) => [s.id, s]))

  // Include completed, partial_return, and returned sales made in period (exclude cancelled),
  // then subtract actual returns recorded in the period so revenue, VAT, and COGS reconcile cleanly.
  const periodSales = sales.filter(
    (s) => s.status !== 'cancelled' && isIsoInRange(s.createdAt, dateFrom, dateTo)
  )
  const periodSaleMap = new Map(periodSales.map((s) => [s.id, s]))

  const periodSaleReturns = returns.filter(
    (r) => r.returnType === 'sale_return' && isIsoInRange(r.createdAt, dateFrom, dateTo)
  )
  const periodExpenses = expenses.filter((e) => isIsoInRange(e.expenseDate, dateFrom, dateTo))

  let grossSalesBeforeReturns = 0
  let salesVat = 0
  for (const s of periodSales) {
    const saleNetExVat = roundBdt(Math.max(0, s.subtotal - s.discountAmount))
    grossSalesBeforeReturns = roundBdt(grossSalesBeforeReturns + saleNetExVat)
    salesVat = roundBdt(salesVat + (s.vatAmount || 0))
  }

  let returnSubtotal = 0
  let returnVat = 0
  for (const r of periodSaleReturns) {
    const fin = resolveReturnFinancials(r, allSalesById)
    returnSubtotal = roundBdt(returnSubtotal + fin.subtotal)
    returnVat = roundBdt(returnVat + fin.vat)
  }

  const netSalesRevenue = roundBdt(grossSalesBeforeReturns - returnSubtotal)
  const netVatPayable = roundBdt(salesVat - returnVat)

  const distinctProducts = new Set<string>()
  let totalQuantitySold = 0
  let netTradePriceCost = 0

  // Per-sale COGS and net qty for accurate counter breakdown
  const saleCogsMap = new Map<string, number>()
  const saleQtyMap = new Map<string, number>()

  for (const item of saleItems) {
    if (!periodSaleMap.has(item.saleId)) continue
    const netQty = Math.max(0, item.quantity - (item.returnedQuantity || 0))
    if (netQty > 0) {
      distinctProducts.add(item.productId)
      totalQuantitySold += netQty
      const itemCogs = calculateSaleItemNetCogs(item)
      netTradePriceCost = roundBdt(netTradePriceCost + itemCogs)
      saleCogsMap.set(item.saleId, roundBdt((saleCogsMap.get(item.saleId) ?? 0) + itemCogs))
      saleQtyMap.set(item.saleId, (saleQtyMap.get(item.saleId) ?? 0) + netQty)
    }
  }

  const grossProfit = roundBdt(netSalesRevenue - netTradePriceCost)
  const operatingExpenses = roundBdt(periodExpenses.reduce((sum, e) => sum + (e.amount || 0), 0))
  const netProfit = roundBdt(grossProfit - operatingExpenses)

  const grossProfitMargin =
    netSalesRevenue > 0 ? roundBdt((grossProfit / netSalesRevenue) * 100) : 0
  const netProfitMargin =
    netSalesRevenue > 0 ? roundBdt((netProfit / netSalesRevenue) * 100) : 0

  // Build configured counter breakdown + explicit Uncategorized bucket for historical sales without counterId
  const activeCounterList =
    counters && counters.length > 0 ? counters : FIVE_COUNTERS.map((c) => ({ id: c.id, name: c.name }))
  const counterMap = new Map<string, CounterBreakdownRow>()
  for (const c of activeCounterList) {
    counterMap.set(c.id, {
      counterId: c.id,
      counterName: c.name,
      invoicesCount: 0,
      quantitySold: 0,
      netSalesRevenue: 0,
      tradePriceCost: 0,
      grossProfit: 0,
    })
  }
  const uncategorizedRow: CounterBreakdownRow = {
    counterId: UNCATEGORIZED_COUNTER.id,
    counterName: UNCATEGORIZED_COUNTER.name,
    invoicesCount: 0,
    quantitySold: 0,
    netSalesRevenue: 0,
    tradePriceCost: 0,
    grossProfit: 0,
  }

  // Track return subtotal per parent sale so counter revenue reflects returns accurately
  const returnSubBySale = new Map<string, number>()
  for (const r of periodSaleReturns) {
    const fin = resolveReturnFinancials(r, allSalesById)
    returnSubBySale.set(r.referenceId, roundBdt((returnSubBySale.get(r.referenceId) ?? 0) + fin.subtotal))
  }

  for (const s of periodSales) {
    let bucket: CounterBreakdownRow
    if (s.counterId) {
      if (!counterMap.has(s.counterId)) {
        // Preserve historical sales tagged to a previously active or legacy counter
        counterMap.set(s.counterId, {
          counterId: s.counterId,
          counterName: s.counterName || s.counterId,
          invoicesCount: 0,
          quantitySold: 0,
          netSalesRevenue: 0,
          tradePriceCost: 0,
          grossProfit: 0,
        })
      }
      bucket = counterMap.get(s.counterId)!
    } else {
      bucket = uncategorizedRow
    }
    const saleNet = roundBdt(Math.max(0, s.subtotal - s.discountAmount) - (returnSubBySale.get(s.id) ?? 0))
    const saleCost = saleCogsMap.get(s.id) ?? 0
    bucket.invoicesCount += 1
    bucket.quantitySold += saleQtyMap.get(s.id) ?? 0
    bucket.netSalesRevenue = roundBdt(bucket.netSalesRevenue + saleNet)
    bucket.tradePriceCost = roundBdt(bucket.tradePriceCost + saleCost)
    bucket.grossProfit = roundBdt(bucket.netSalesRevenue - bucket.tradePriceCost)
  }

  const counterBreakdown = Array.from(counterMap.values())
  const hasUncategorizedCounterSales = uncategorizedRow.invoicesCount > 0
  if (hasUncategorizedCounterSales) {
    counterBreakdown.push(uncategorizedRow)
  }

  return {
    invoicesCount: periodSales.length,
    totalItemsTraded: distinctProducts.size,
    totalQuantitySold,
    grossSalesBeforeReturns,
    returnSubtotal,
    netSalesRevenue,
    netTradePriceCost,
    grossProfit,
    operatingExpenses,
    netProfit,
    grossProfitMargin,
    netProfitMargin,
    salesVat,
    returnVat,
    netVatPayable,
    counterBreakdown,
    hasUncategorizedCounterSales,
  }
}

export interface MonthlyFinancialPoint {
  monthKey: string
  monthLabel: string
  netSales: number
  tradeCost: number
  grossProfit: number
  expenses: number
  netProfit: number
}

/**
 * Computes an exact month-by-month financial series using ONLY each month's actual
 * transactions (never fabricated percentages or all-time totals).
 */
export function calculateMonthlyFinancialSeries(params: {
  sales: Sale[]
  saleItems: SaleItem[]
  returns: ReturnRecord[]
  expenses: Expense[]
  monthsCount?: number
  referenceDate?: Date
}): MonthlyFinancialPoint[] {
  const count = params.monthsCount ?? 6
  const ref = params.referenceDate ?? new Date()
  const points: MonthlyFinancialPoint[] = []

  for (let i = count - 1; i >= 0; i--) {
    const monthStart = startOfMonth(subMonths(ref, i))
    const monthKey = format(monthStart, 'yyyy-MM')
    const dateFrom = `${monthKey}-01`
    const dateTo = `${monthKey}-31`

    const m = calculatePeriodFinancialMetrics({
      sales: params.sales,
      saleItems: params.saleItems,
      returns: params.returns,
      expenses: params.expenses,
      dateFrom,
      dateTo,
    })

    points.push({
      monthKey,
      monthLabel: format(monthStart, 'MMM yy'),
      netSales: m.netSalesRevenue,
      tradeCost: m.netTradePriceCost,
      grossProfit: m.grossProfit,
      expenses: m.operatingExpenses,
      netProfit: m.netProfit,
    })
  }

  return points
}

/* ============================================================================
 * STEP 3 — PRODUCT MANAGEMENT VALIDATION & INTELLIGENCE
 * ========================================================================== */

/** Backward-compatible check for soft-deleted products. */
export function isProductDeleted(product: Pick<Product, 'status' | 'deletedAt'>): boolean {
  return Boolean(product.deletedAt) || product.status === 'deleted'
}

/** Backward-compatible Pharmacy / None-Pharmacy classification (defaults existing records to 'pharmacy'). */
export function getEffectiveProductType(
  product: Pick<Product, 'productType'>
): ProductClassification {
  return product.productType === 'non_pharmacy' ? 'non_pharmacy' : 'pharmacy'
}

export interface ProductUniquenessResult {
  valid: boolean
  field?: 'sku' | 'barcode'
  error?: string
}

/**
 * Validates SKU uniqueness and non-empty Barcode uniqueness across existing products
 * (case-insensitive, trimmed), supporting both create and edit (`excludeProductId`).
 */
export function validateProductUniqueness(params: {
  sku: string
  barcode?: string
  existingProducts: Pick<Product, 'id' | 'name' | 'sku' | 'barcode' | 'status' | 'deletedAt'>[]
  excludeProductId?: string
}): ProductUniquenessResult {
  const normalizedSku = params.sku.trim().toLowerCase()
  const normalizedBarcode = (params.barcode || '').trim().toLowerCase()

  if (!normalizedSku) {
    return { valid: false, field: 'sku', error: 'SKU is required.' }
  }

  for (const existing of params.existingProducts) {
    if (params.excludeProductId && existing.id === params.excludeProductId) continue

    if ((existing.sku || '').trim().toLowerCase() === normalizedSku) {
      const deletedNote = isProductDeleted(existing) ? ' (currently in Deleted Items — restore it instead)' : ''
      return {
        valid: false,
        field: 'sku',
        error: `Duplicate SKU "${params.sku.trim()}" already belongs to "${existing.name}"${deletedNote}.`,
      }
    }

    if (normalizedBarcode && (existing.barcode || '').trim().toLowerCase() === normalizedBarcode) {
      const deletedNote = isProductDeleted(existing) ? ' (currently in Deleted Items — restore it instead)' : ''
      return {
        valid: false,
        field: 'barcode',
        error: `Duplicate barcode "${params.barcode?.trim()}" already belongs to "${existing.name}"${deletedNote}.`,
      }
    }
  }

  return { valid: true }
}

/**
 * Computes actual available sellable batch stock for a product (active, non-expired, non-damaged batches).
 */
export function getProductAvailableBatchStock(productId: string, batches: Batch[]): number {
  let total = 0
  for (const b of batches) {
    if (b.productId !== productId || b.quantity <= 0) continue
    if (b.status !== 'active' || isExpiredDate(b.expiryDate)) continue
    total += b.quantity
  }
  return total
}

export interface ProductIntelligenceItem {
  productId: string
  productType: ProductClassification
  isDeleted: boolean
  availableBatchStock: number
  ageDays: number
  netUnitsSold30d: number
  netUnitsSold60d: number
  netUnitsSold90d: number
  netRevenue30d: number
  lastSoldAt?: string
  slowMoving30: boolean
  slowMoving60: boolean
  slowMoving90: boolean
  isRunning: boolean
  overstockThreshold: number
  isOverstock: boolean
  overstockExcessUnits: number
}

export interface ProductIntelligenceSummary {
  byProductId: Map<string, ProductIntelligenceItem>
  activeCount: number
  deletedCount: number
  pharmacyCount: number
  nonPharmacyCount: number
  runningCount: number
  slowMoving30Count: number
  slowMoving60Count: number
  slowMoving90Count: number
  overstockCount: number
}

/**
 * Computes real-time Product Intelligence (Slow-Moving 30/60/90d, Overstock from batch stock,
 * Running products from real net sales, and Pharmacy / None-Pharmacy counts).
 *
 * Rules:
 * - Excludes cancelled sales and subtracts returned quantities (`quantity - returnedQuantity`).
 * - Newly created products (age < N days) are NEVER flagged as N-day slow-moving dead stock.
 * - Overstock uses actual available batch stock (active, non-expired, non-damaged) against
 *   `product.maxStock` (when > 0) or `Math.max(1, product.minStock) * overstockMultiplier`.
 */
export function calculateProductIntelligence(params: {
  products: Product[]
  batches: Batch[]
  sales: Sale[]
  saleItems: SaleItem[]
  overstockMultiplier?: number
  referenceDate?: Date
}): ProductIntelligenceSummary {
  const { products, batches, sales, saleItems } = params
  const multiplier = Math.max(1, Number(params.overstockMultiplier) || 3)
  const refDate = startOfDay(params.referenceDate ?? new Date())
  const cutoff30 = format(subDays(refDate, 30), 'yyyy-MM-dd')
  const cutoff60 = format(subDays(refDate, 60), 'yyyy-MM-dd')
  const cutoff90 = format(subDays(refDate, 90), 'yyyy-MM-dd')

  // Map valid (non-cancelled) sales by id
  const validSaleMap = new Map<string, Sale>()
  for (const s of sales) {
    if (s.status !== 'cancelled') validSaleMap.set(s.id, s)
  }

  // Aggregate available batch stock and earliest batch creation date per product
  const batchStockMap = new Map<string, number>()
  const earliestDateMap = new Map<string, Date>()
  for (const b of batches) {
    if (b.quantity > 0 && b.status === 'active' && !isExpiredDate(b.expiryDate)) {
      batchStockMap.set(b.productId, (batchStockMap.get(b.productId) ?? 0) + b.quantity)
    }
    const bd = parseDateSafe(b.createdAt)
    if (bd) {
      const prev = earliestDateMap.get(b.productId)
      if (!prev || bd < prev) earliestDateMap.set(b.productId, bd)
    }
  }

  // Aggregate net sales velocity per product (excluding cancelled sales and subtracting returns)
  const sold30 = new Map<string, number>()
  const sold60 = new Map<string, number>()
  const sold90 = new Map<string, number>()
  const rev30 = new Map<string, number>()
  const lastSoldMap = new Map<string, string>()

  for (const item of saleItems) {
    const sale = validSaleMap.get(item.saleId)
    if (!sale) continue
    const netQty = Math.max(0, item.quantity - (item.returnedQuantity || 0))
    if (netQty <= 0) continue

    const saleDay = toLocalDateKey(sale.createdAt)
    const prevLast = lastSoldMap.get(item.productId)
    if (!prevLast || sale.createdAt > prevLast) {
      lastSoldMap.set(item.productId, sale.createdAt)
    }

    if (saleDay >= cutoff90) {
      sold90.set(item.productId, (sold90.get(item.productId) ?? 0) + netQty)
    }
    if (saleDay >= cutoff60) {
      sold60.set(item.productId, (sold60.get(item.productId) ?? 0) + netQty)
    }
    if (saleDay >= cutoff30) {
      sold30.set(item.productId, (sold30.get(item.productId) ?? 0) + netQty)
      const discPerUnit = item.quantity > 0 ? (item.discountAmount || 0) / item.quantity : 0
      const netLineRev = roundBdt(Math.max(0, netQty * (item.unitPrice - discPerUnit)))
      rev30.set(item.productId, roundBdt((rev30.get(item.productId) ?? 0) + netLineRev))
    }
  }

  const byProductId = new Map<string, ProductIntelligenceItem>()
  let activeCount = 0
  let deletedCount = 0
  let pharmacyCount = 0
  let nonPharmacyCount = 0
  let runningCount = 0
  let slowMoving30Count = 0
  let slowMoving60Count = 0
  let slowMoving90Count = 0
  let overstockCount = 0

  for (const p of products) {
    const deleted = isProductDeleted(p)
    const productType = getEffectiveProductType(p)
    const availableBatchStock = p.isService ? 0 : (batchStockMap.get(p.id) ?? 0)

    const prodCreated = parseDateSafe(p.createdAt)
    const earliestBatch = earliestDateMap.get(p.id)
    const originDate =
      prodCreated && earliestBatch
        ? prodCreated < earliestBatch
          ? prodCreated
          : earliestBatch
        : prodCreated ?? earliestBatch ?? refDate
    const ageDays = Math.max(0, differenceInDays(refDate, startOfDay(originDate)))

    const netUnitsSold30d = sold30.get(p.id) ?? 0
    const netUnitsSold60d = sold60.get(p.id) ?? 0
    const netUnitsSold90d = sold90.get(p.id) ?? 0
    const netRevenue30d = rev30.get(p.id) ?? 0
    const lastSoldAt = lastSoldMap.get(p.id)

    const eligiblePhysical = !deleted && !p.isService && p.status === 'active'
    const slowMoving30 = eligiblePhysical && availableBatchStock > 0 && ageDays >= 30 && netUnitsSold30d === 0
    const slowMoving60 = eligiblePhysical && availableBatchStock > 0 && ageDays >= 60 && netUnitsSold60d === 0
    const slowMoving90 = eligiblePhysical && availableBatchStock > 0 && ageDays >= 90 && netUnitsSold90d === 0

    const isRunning = !deleted && netUnitsSold30d > 0

    const overstockThreshold =
      p.maxStock && p.maxStock > 0
        ? p.maxStock
        : Math.max(1, p.minStock || 0) * multiplier
    const isOverstock =
      eligiblePhysical && overstockThreshold > 0 && availableBatchStock > overstockThreshold
    const overstockExcessUnits = isOverstock ? availableBatchStock - overstockThreshold : 0

    if (deleted) {
      deletedCount++
    } else {
      if (p.status === 'active') activeCount++
      if (productType === 'pharmacy') pharmacyCount++
      else nonPharmacyCount++
      if (isRunning) runningCount++
      if (slowMoving30) slowMoving30Count++
      if (slowMoving60) slowMoving60Count++
      if (slowMoving90) slowMoving90Count++
      if (isOverstock) overstockCount++
    }

    byProductId.set(p.id, {
      productId: p.id,
      productType,
      isDeleted: deleted,
      availableBatchStock,
      ageDays,
      netUnitsSold30d,
      netUnitsSold60d,
      netUnitsSold90d,
      netRevenue30d,
      lastSoldAt,
      slowMoving30,
      slowMoving60,
      slowMoving90,
      isRunning,
      overstockThreshold,
      isOverstock,
      overstockExcessUnits,
    })
  }

  return {
    byProductId,
    activeCount,
    deletedCount,
    pharmacyCount,
    nonPharmacyCount,
    runningCount,
    slowMoving30Count,
    slowMoving60Count,
    slowMoving90Count,
    overstockCount,
  }
}

/* ============================================================================
 * STEP 4 — STRICT FEFO ALLOCATION, DUPLICATE BATCH MATCHING & EXPIRY ANALYTICS
 * ========================================================================== */

export type ExpiryBucket = 'expired' | 'expiring_30' | 'expiring_60' | 'expiring_90' | 'healthy'

/**
 * Computes exact days until a batch's expiry relative to `referenceDate` (default: today).
 * Returns negative values when already expired, 0 when expiring today, positive for future days.
 */
export function getDaysUntilExpiryAt(expiryDate: string, referenceDate: Date = new Date()): number | null {
  const parsed = parseDateSafe(expiryDate)
  if (!parsed) return null
  return differenceInDays(startOfDay(parsed), startOfDay(referenceDate))
}

/**
 * Classifies a batch into an exact expiry bucket using deterministic boundary rules:
 * - expired: days < 0 or batch.status === 'expired'
 * - expiring_30: 0 <= days <= 30
 * - expiring_60: 31 <= days <= 60
 * - expiring_90: 61 <= days <= 90
 * - healthy: days > 90
 */
export function classifyBatchExpiry(
  batch: Pick<Batch, 'expiryDate' | 'status'>,
  referenceDate: Date = new Date()
): ExpiryBucket {
  const days = getDaysUntilExpiryAt(batch.expiryDate, referenceDate)
  if (batch.status === 'expired' || (days !== null && days < 0)) return 'expired'
  if (days === null) return 'healthy'
  if (days <= 30) return 'expiring_30'
  if (days <= 60) return 'expiring_60'
  if (days <= 90) return 'expiring_90'
  return 'healthy'
}

/**
 * Strict duplicate-batch identity match:
 * Matches an existing batch ONLY when productId (implicit from list), batchNumber (trimmed, case-insensitive),
 * expiryDate, AND purchasePrice (within 0.005 BDT) all match, and the batch is not damaged/expired.
 */
export function findMatchingBatch(
  existingBatches: Batch[],
  candidate: { batchNumber: string; expiryDate: string; unitCost: number }
): Batch | undefined {
  const normNo = candidate.batchNumber.trim().toLowerCase()
  const normExp = candidate.expiryDate.trim()
  return existingBatches.find(
    (b) =>
      b.status !== 'damaged' &&
      b.status !== 'expired' &&
      b.batchNumber.trim().toLowerCase() === normNo &&
      b.expiryDate.trim() === normExp &&
      Math.abs(b.purchasePrice - candidate.unitCost) < 0.005
  )
}

export interface FefoAllocationResult {
  allocations: BatchAllocation[]
  availableSellable: number
}

/**
 * Pure strict First-Expiry, First-Out (FEFO) batch allocator.
 * - Strictly requires `batch.status === 'active'` and `batch.quantity > 0`.
 * - Strictly excludes expired, damaged, inactive, and depleted batches.
 * - Sorts eligible batches by earliest `expiryDate` ascending (tie-break by `createdAt`, then `batchNumber`).
 * - Preserves actual batch `purchasePrice` and `sellingPrice` on every allocation.
 * - Throws a clear error if insufficient eligible stock exists (never allows negative quantities).
 */
export function allocateFefoBatches(params: {
  productName: string
  batches: Batch[]
  requestedQty: number
  blockExpired?: boolean
  referenceDate?: Date
}): FefoAllocationResult {
  const { productName, batches, requestedQty } = params
  const blockExpired = params.blockExpired ?? true
  const refDate = params.referenceDate ?? new Date()

  if (!Number.isFinite(requestedQty) || requestedQty <= 0) {
    throw new Error(`Requested quantity for "${productName}" must be greater than zero.`)
  }

  const isBatchExpiredAt = (b: Batch): boolean => {
    if (b.status === 'expired') return true
    const days = getDaysUntilExpiryAt(b.expiryDate, refDate)
    return days !== null && days < 0
  }

  const eligible = batches
    .filter((b) => {
      if (b.quantity <= 0) return false
      if (b.status !== 'active') return false
      if (blockExpired && isBatchExpiredAt(b)) return false
      return true
    })
    .sort((a, b) => {
      const expCmp = a.expiryDate.localeCompare(b.expiryDate)
      if (expCmp !== 0) return expCmp
      const createdCmp = (a.createdAt || '').localeCompare(b.createdAt || '')
      if (createdCmp !== 0) return createdCmp
      return a.batchNumber.localeCompare(b.batchNumber)
    })

  const availableSellable = eligible.reduce((sum, b) => sum + b.quantity, 0)
  if (availableSellable < requestedQty) {
    const expiredStock = batches
      .filter((b) => b.quantity > 0 && isBatchExpiredAt(b))
      .reduce((sum, b) => sum + b.quantity, 0)
    const blockedStock = batches
      .filter((b) => b.quantity > 0 && (b.status === 'damaged' || b.status === 'inactive'))
      .reduce((sum, b) => sum + b.quantity, 0)

    if (availableSellable === 0 && expiredStock > 0) {
      throw new Error(
        `"${productName}" cannot be sold because all remaining batches (${expiredStock} units) are expired.`
      )
    }
    if (availableSellable === 0 && blockedStock > 0) {
      throw new Error(
        `"${productName}" cannot be sold because remaining batches (${blockedStock} units) are marked damaged or inactive.`
      )
    }
    throw new Error(
      `Insufficient eligible non-expired stock for "${productName}". Available: ${availableSellable}, Requested: ${requestedQty}.`
    )
  }

  const allocations: BatchAllocation[] = []
  let remaining = requestedQty
  for (const batch of eligible) {
    if (remaining <= 0) break
    const take = Math.min(batch.quantity, remaining)
    allocations.push({
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      expiryDate: batch.expiryDate,
      quantity: take,
      purchasePrice: batch.purchasePrice,
      sellingPrice: batch.sellingPrice,
      returnedQuantity: 0,
    })
    remaining -= take
  }

  return { allocations, availableSellable }
}

export interface ExpiryWindowBucketStats {
  batchCount: number
  units: number
  costValue: number
}

export interface ExpirySummaryReport {
  activeSellable: ExpiryWindowBucketStats
  expiring30: ExpiryWindowBucketStats
  expiring60: ExpiryWindowBucketStats // cumulative: 0..60 days
  expiring90: ExpiryWindowBucketStats // cumulative: 0..90 days
  expired: ExpiryWindowBucketStats
  damaged: ExpiryWindowBucketStats
  inactive: ExpiryWindowBucketStats
  depletedCount: number
}

/**
 * Computes comprehensive batch-level expiry window summary (30d / 60d / 90d / expired / damaged / inactive).
 * Strictly excludes expired, damaged, inactive, and depleted stock from `activeSellable`.
 */
export function calculateExpirySummary(
  batches: Batch[],
  products: Product[],
  referenceDate: Date = new Date()
): ExpirySummaryReport {
  const productMap = new Map(products.map((p) => [p.id, p]))
  const empty = (): ExpiryWindowBucketStats => ({ batchCount: 0, units: 0, costValue: 0 })

  const activeSellable = empty()
  const expiring30 = empty()
  const expiring60 = empty()
  const expiring90 = empty()
  const expired = empty()
  const damaged = empty()
  const inactive = empty()
  let depletedCount = 0

  const addTo = (target: ExpiryWindowBucketStats, b: Batch) => {
    target.batchCount += 1
    target.units += b.quantity
    target.costValue = roundBdt(target.costValue + b.quantity * b.purchasePrice)
  }

  for (const b of batches) {
    const prod = productMap.get(b.productId)
    if (prod && (prod.isService || isProductDeleted(prod))) continue

    if (b.quantity <= 0) {
      depletedCount += 1
      continue
    }

    if (b.status === 'damaged') {
      addTo(damaged, b)
      continue
    }

    const bucket = classifyBatchExpiry(b, referenceDate)
    if (bucket === 'expired') {
      addTo(expired, b)
      continue
    }

    if (b.status === 'inactive') {
      addTo(inactive, b)
      continue
    }

    if (b.status === 'active') {
      addTo(activeSellable, b)
      if (bucket === 'expiring_30') {
        addTo(expiring30, b)
        addTo(expiring60, b)
        addTo(expiring90, b)
      } else if (bucket === 'expiring_60') {
        addTo(expiring60, b)
        addTo(expiring90, b)
      } else if (bucket === 'expiring_90') {
        addTo(expiring90, b)
      }
    }
  }

  return {
    activeSellable,
    expiring30,
    expiring60,
    expiring90,
    expired,
    damaged,
    inactive,
    depletedCount,
  }
}

/* ============================================================================
 * STEP 5 — LASA CLINICAL SAFETY, FIVE-COUNTER RESOLUTION & ITEM-WISE DISCOUNTS
 * ========================================================================== */

/**
 * Resolves a valid counter from FIVE_COUNTERS, falling back to Counter 1 for new POS sessions.
 * Never retroactively alters historical sales.
 */
export function resolvePosCounter(
  counterId?: string,
  activeCounters?: { id: string; name: string }[]
): { id: string; name: string } {
  const list =
    activeCounters && activeCounters.length > 0
      ? activeCounters
      : FIVE_COUNTERS.map((c) => ({ id: c.id, name: c.name }))
  const match = list.find((c) => c.id === counterId)
  return match ?? list[0]
}

/**
 * Explicitly checks whether a product is flagged as a LASA (Look-Alike, Sound-Alike) medicine.
 * Never guesses or auto-flags ordinary medicines.
 */
export function isLasaProduct(product: Pick<Product, 'isLasa'>): boolean {
  return Boolean(product.isLasa)
}

export interface LasaAuditPayload {
  module: 'LASA_SAFETY'
  action: string
  details: string
  metadata: {
    productId: string
    productName: string
    sku: string
    barcode: string
    tallManName: string
    lasaPairName: string
    shelfLocation: string
    triggerSource: 'click' | 'barcode' | 'search_enter'
    confirmedAt: string
  }
}

/**
 * Builds the deterministic LASA clinical safety confirmation audit payload.
 */
export function buildLasaAuditPayload(params: {
  product: Pick<
    Product,
    'id' | 'name' | 'sku' | 'barcode' | 'tallManName' | 'lasaPairName' | 'shelfLocation' | 'batchNumber'
  >
  staffName: string
  triggerSource: 'click' | 'barcode' | 'search_enter'
  confirmedAt: string
}): LasaAuditPayload {
  const tallMan = (params.product.tallManName || params.product.name).trim()
  const pair = (params.product.lasaPairName || 'Look-Alike / Sound-Alike Pair').trim()
  const shelf = (params.product.shelfLocation || params.product.batchNumber || 'Unassigned').trim()
  return {
    module: 'LASA_SAFETY',
    action: 'Verified LASA Strength & Added to Cart',
    details: `LASA Verified by ${params.staffName}: ${tallMan} (${params.product.sku}) vs ${pair} | Shelf: ${shelf} | Trigger: ${params.triggerSource}`,
    metadata: {
      productId: params.product.id,
      productName: params.product.name,
      sku: params.product.sku,
      barcode: params.product.barcode || '',
      tallManName: tallMan,
      lasaPairName: pair,
      shelfLocation: shelf,
      triggerSource: params.triggerSource,
      confirmedAt: params.confirmedAt,
    },
  }
}

/**
 * Computes exact BDT item-wise discount amount for a single POS cart line,
 * supporting both fixed (৳) and percentage (%) discounts while strictly preventing
 * negative discounts or negative line totals.
 */
export function calculateItemDiscountAmount(params: {
  quantity: number
  unitPrice: number
  discountType?: 'fixed' | 'percent'
  discountValue?: number
}): number {
  const qty = Math.max(0, Number(params.quantity) || 0)
  const price = Math.max(0, Number(params.unitPrice) || 0)
  const lineGross = roundBdt(qty * price)
  if (lineGross <= 0) return 0

  const rawVal = Number(params.discountValue)
  if (!Number.isFinite(rawVal) || rawVal <= 0) return 0

  if (params.discountType === 'percent') {
    const pct = Math.min(100, rawVal)
    return roundBdt((lineGross * pct) / 100)
  }

  return roundBdt(Math.min(lineGross, rawVal))
}

/* ============================================================================
 * STEP 6 — REQUIRED ITEMS WORKSPACE & GRN / PARTIAL RECEIVING ENGINE
 * ========================================================================== */

export interface RequiredWorkspaceRow {
  rowKey: string
  productId?: string
  manualRecordId?: string
  productName: string
  sku: string
  barcode: string
  manufacturer: string
  productType: ProductClassification
  unit: string
  currentStock: number
  minStock: number
  suggestedOrderQty: number
  unitCost: number
  sellingPrice: number
  isLowStock: boolean
  isOutOfStock: boolean
  isMarketShort: boolean
  isManual: boolean
  isNonCatalog: boolean
  workflowStatus: 'pending' | 'ordered' | 'resolved'
  linkedPurchaseNumber?: string
  notes: string
}

/**
 * Builds the unified Required Items / Short-Supply workspace from live batch stock
 * plus manual/market-short requisitions without duplicating catalog products.
 */
export function buildRequiredItemsWorkspace(params: {
  products: Product[]
  batches: Batch[]
  manualRequiredItems: RequiredItem[]
}): RequiredWorkspaceRow[] {
  const { products, batches, manualRequiredItems } = params
  const rows: RequiredWorkspaceRow[] = []

  // Map active (non-resolved) manual/market-short entries linked to catalog products
  const manualByProductId = new Map<string, RequiredItem>()
  const nonCatalogManuals: RequiredItem[] = []

  for (const req of manualRequiredItems) {
    if (req.status === 'resolved') continue
    if (req.productId) {
      // Keep latest active record per productId
      if (!manualByProductId.has(req.productId)) {
        manualByProductId.set(req.productId, req)
      }
    } else {
      nonCatalogManuals.push(req)
    }
  }

  // 1. Evaluate active physical catalog products using authoritative batch stock
  for (const p of products) {
    if (p.isService || isProductDeleted(p) || p.status !== 'active') continue

    const currentStock = getProductAvailableBatchStock(p.id, batches)
    const isOutOfStock = currentStock <= 0
    const isLowStock = !isOutOfStock && currentStock <= p.minStock
    const manual = manualByProductId.get(p.id)
    const isMarketShort = manual?.source === 'market_short'
    const isManual = Boolean(manual)

    if (!isOutOfStock && !isLowStock && !isManual) continue

    const defaultSuggest = Math.max(1, Math.max(p.minStock * 2, 10) - currentStock)
    rows.push({
      rowKey: `prod:${p.id}`,
      productId: p.id,
      manualRecordId: manual?.id,
      productName: p.name,
      sku: p.sku,
      barcode: p.barcode || '',
      manufacturer: p.manufacturer || 'Unknown',
      productType: getEffectiveProductType(p),
      unit: p.unit,
      currentStock,
      minStock: p.minStock,
      suggestedOrderQty: manual?.requestedQuantity || defaultSuggest,
      unitCost: p.purchasePrice,
      sellingPrice: p.sellingPrice,
      isLowStock,
      isOutOfStock,
      isMarketShort,
      isManual,
      isNonCatalog: false,
      workflowStatus: manual?.status ?? 'pending',
      linkedPurchaseNumber: manual?.linkedPurchaseNumber,
      notes: manual?.notes || '',
    })
  }

  // 2. Append non-catalog manually requested items
  for (const m of nonCatalogManuals) {
    rows.push({
      rowKey: `manual:${m.id}`,
      manualRecordId: m.id,
      productName: m.productName,
      sku: m.sku || 'NON-CATALOG',
      barcode: m.barcode || '',
      manufacturer: m.manufacturer || 'Unassigned',
      productType: m.productType || 'pharmacy',
      unit: m.unit || 'pcs',
      currentStock: 0,
      minStock: 0,
      suggestedOrderQty: Math.max(1, m.requestedQuantity || 1),
      unitCost: m.estimatedUnitCost ?? 0,
      sellingPrice: m.estimatedUnitCost ? roundBdt(m.estimatedUnitCost * 1.2) : 0,
      isLowStock: false,
      isOutOfStock: false,
      isMarketShort: m.source === 'market_short',
      isManual: true,
      isNonCatalog: true,
      workflowStatus: m.status,
      linkedPurchaseNumber: m.linkedPurchaseNumber,
      notes: m.notes || '',
    })
  }

  return rows
}

export interface PurchaseItemProgress {
  ordered: number
  received: number
  damaged: number
  accounted: number
  outstanding: number
}

/**
 * Backward-compatibly computes ordered, received, damaged, and outstanding quantities
 * for a PurchaseItem (supporting historical purchases received before Step 6 GRNs).
 */
export function getPurchaseItemProgress(
  purchase: Pick<Purchase, 'stockReceived'>,
  item: Pick<PurchaseItem, 'quantity' | 'receivedQuantity' | 'damagedQuantity'>
): PurchaseItemProgress {
  const ordered = Math.max(0, item.quantity)
  const received =
    typeof item.receivedQuantity === 'number'
      ? Math.max(0, item.receivedQuantity)
      : purchase.stockReceived
        ? ordered
        : 0
  const damaged = Math.max(0, item.damagedQuantity ?? 0)
  const accounted = received + damaged
  const outstanding = Math.max(0, ordered - accounted)
  return { ordered, received, damaged, accounted, outstanding }
}

export interface PurchaseReceivingSummary {
  totalOrdered: number
  totalReceived: number
  totalDamaged: number
  totalOutstanding: number
  isFullyReceived: boolean
  isPartiallyReceived: boolean
}

export function getPurchaseReceivingSummary(
  purchase: Pick<Purchase, 'stockReceived'>,
  items: Pick<PurchaseItem, 'quantity' | 'receivedQuantity' | 'damagedQuantity'>[]
): PurchaseReceivingSummary {
  let totalOrdered = 0
  let totalReceived = 0
  let totalDamaged = 0
  let totalOutstanding = 0

  for (const item of items) {
    const p = getPurchaseItemProgress(purchase, item)
    totalOrdered += p.ordered
    totalReceived += p.received
    totalDamaged += p.damaged
    totalOutstanding += p.outstanding
  }

  const isFullyReceived = totalOrdered > 0 && totalOutstanding === 0
  const isPartiallyReceived = totalOutstanding > 0 && totalReceived + totalDamaged > 0
  return {
    totalOrdered,
    totalReceived,
    totalDamaged,
    totalOutstanding,
    isFullyReceived,
    isPartiallyReceived,
  }
}

export interface GrnLineInput {
  purchaseItemId: string
  acceptedQuantity: number
  damagedQuantity: number
  batchNumber?: string
  manufacturingDate?: string
  expiryDate?: string
  unitCost?: number
  sellingPrice?: number
  notes?: string
}

export interface ValidatedGrnLine {
  purchaseItem: PurchaseItem
  batchNumber: string
  manufacturingDate: string
  expiryDate: string
  orderedQuantity: number
  previouslyReceivedQuantity: number
  acceptedQuantity: number
  damagedQuantity: number
  varianceQuantity: number
  unitCost: number
  sellingPrice: number
  acceptedCostTotal: number
  damagedCostTotal: number
  notes?: string
}

/**
 * Validates GRN partial-receiving lines against outstanding quantities on a Purchase Order.
 * Strictly blocks over-receipt, negative values, and empty GRNs.
 */
export function validateGrnReceiveLines(params: {
  purchase: Pick<Purchase, 'purchaseNumber' | 'stockReceived' | 'status'>
  purchaseItems: PurchaseItem[]
  lines: GrnLineInput[]
}): {
  validatedLines: ValidatedGrnLine[]
  totalAcceptedUnits: number
  totalDamagedUnits: number
  totalAcceptedCost: number
  totalDamagedCost: number
} {
  const { purchase, purchaseItems, lines } = params
  if (purchase.status === 'draft') {
    throw new Error(
      `Purchase Order ${purchase.purchaseNumber} is still a Draft. Confirm/Order it before creating a GRN.`
    )
  }

  const itemMap = new Map(purchaseItems.map((i) => [i.id, i]))
  const validatedLines: ValidatedGrnLine[] = []
  let totalAcceptedUnits = 0
  let totalDamagedUnits = 0
  let totalAcceptedCost = 0
  let totalDamagedCost = 0

  for (const line of lines) {
    const pi = itemMap.get(line.purchaseItemId)
    if (!pi) continue

    const accepted = Number(line.acceptedQuantity) || 0
    const damaged = Number(line.damagedQuantity) || 0
    if (accepted < 0 || damaged < 0 || !Number.isInteger(accepted) || !Number.isInteger(damaged)) {
      throw new Error(`Received and damaged quantities for "${pi.productName}" must be non-negative whole numbers.`)
    }
    if (accepted === 0 && damaged === 0) continue

    const progress = getPurchaseItemProgress(purchase, pi)
    const totalThisGrn = accepted + damaged
    if (totalThisGrn > progress.outstanding) {
      throw new Error(
        `Cannot receive ${totalThisGrn} units of "${pi.productName}" (Accepted: ${accepted}, Damaged: ${damaged}). Outstanding quantity is only ${progress.outstanding}.`
      )
    }

    const unitCost =
      line.unitCost !== undefined && line.unitCost >= 0 ? roundBdt(line.unitCost) : roundBdt(pi.unitCost)
    const sellingPrice =
      line.sellingPrice !== undefined && line.sellingPrice >= 0
        ? roundBdt(line.sellingPrice)
        : roundBdt(pi.sellingPrice)
    const acceptedCostTotal = roundBdt(accepted * unitCost)
    const damagedCostTotal = roundBdt(damaged * unitCost)
    const varianceQuantity = Math.max(0, progress.outstanding - totalThisGrn)

    totalAcceptedUnits += accepted
    totalDamagedUnits += damaged
    totalAcceptedCost = roundBdt(totalAcceptedCost + acceptedCostTotal)
    totalDamagedCost = roundBdt(totalDamagedCost + damagedCostTotal)

    validatedLines.push({
      purchaseItem: pi,
      batchNumber: (line.batchNumber || pi.batchNumber).trim() || pi.batchNumber,
      manufacturingDate: line.manufacturingDate || pi.manufacturingDate,
      expiryDate: line.expiryDate || pi.expiryDate,
      orderedQuantity: pi.quantity,
      previouslyReceivedQuantity: progress.received,
      acceptedQuantity: accepted,
      damagedQuantity: damaged,
      varianceQuantity,
      unitCost,
      sellingPrice,
      acceptedCostTotal,
      damagedCostTotal,
      notes: line.notes?.trim() || undefined,
    })
  }

  if (validatedLines.length === 0) {
    throw new Error('Enter accepted or damaged quantity for at least one item to record a GRN.')
  }

  return {
    validatedLines,
    totalAcceptedUnits,
    totalDamagedUnits,
    totalAcceptedCost,
    totalDamagedCost,
  }
}

/**
 * Generates a unique, monotonic GRN number (`GRN-YYYY-XXXX`) guaranteed never to collide
 * with previously issued GRN numbers even if records are deleted.
 */
export function formatNextGrnNumber(
  year: number,
  lastPersistedSeq: number,
  existingGrnNumbers: string[]
): { grnNumber: string; nextSeq: number } {
  let maxSeq = Math.max(0, Math.floor(lastPersistedSeq || 0))
  for (const code of existingGrnNumbers) {
    const match = code.match(/(\d+)$/)
    if (match) {
      const parsed = Number.parseInt(match[1], 10)
      if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed
    }
  }
  const nextSeq = maxSeq + 1
  return {
    grnNumber: `GRN-${year}-${String(nextSeq).padStart(4, '0')}`,
    nextSeq,
  }
}

/* ============================================================================
 * STEP 7 — COMMERCIAL & PROFIT, PHARMACY/NON-PHARMACY ALLOCATION & DELIVERY
 * ========================================================================== */

export interface ClassificationProfitRow {
  classification: ProductClassification
  label: string
  netUnitsSold: number
  grossSales: number
  itemDiscounts: number
  invoiceDiscounts: number
  returnsSubtotal: number
  netSales: number
  cogs: number
  grossProfit: number
  grossMarginPct: number
}

export interface ProductProfitRow {
  productId: string
  productName: string
  sku: string
  categoryId: string
  categoryName: string
  manufacturer: string
  productType: ProductClassification
  netUnitsSold: number
  grossSales: number
  discountsTotal: number
  returnsSubtotal: number
  netSales: number
  cogs: number
  grossProfit: number
  grossMarginPct: number
}

export interface CategoryProfitRow {
  categoryId: string
  categoryName: string
  netUnitsSold: number
  netSales: number
  cogs: number
  grossProfit: number
  grossMarginPct: number
}

export interface ExpenseBreakdownRow {
  category: string
  count: number
  amount: number
  sharePct: number
}

export interface DailyProfitPoint {
  date: string
  netSales: number
  cogs: number
  grossProfit: number
  expenses: number
  netProfit: number
}

export interface TpMrpComparisonRow {
  productId: string
  productName: string
  sku: string
  manufacturer: string
  productType: ProductClassification
  weightedBatchTp: number
  sellingPrice: number
  mrp: number
  sellingProfitPerUnit: number
  sellingMarginPct: number
  mrpProfitPerUnit: number
  mrpMarginPct: number
  availableUnits: number
}

export interface CommercialProfitAnalysis {
  grossSales: number
  itemDiscounts: number
  invoiceDiscounts: number
  totalDiscounts: number
  returnsSubtotal: number
  netSales: number
  salesVat: number
  returnVat: number
  netVatLiability: number
  cogs: number
  grossProfit: number
  operatingExpenses: number
  netOperatingProfit: number
  grossProfitMargin: number
  netProfitMargin: number
  totalNetUnits: number
  invoicesCount: number
  classificationBreakdown: ClassificationProfitRow[]
  productBreakdown: ProductProfitRow[]
  categoryBreakdown: CategoryProfitRow[]
  bestPerformingProducts: ProductProfitRow[]
  lowMarginProducts: ProductProfitRow[]
  lossMakingProducts: ProductProfitRow[]
  expenseBreakdown: ExpenseBreakdownRow[]
  dailyTrend: DailyProfitPoint[]
}

/**
 * Item-level Commercial & Profit calculation engine.
 * - Allocates invoice-level discounts proportionally across items (mixed invoices split accurately
 *   between Pharmacy and Non-Pharmacy without double-counting item discounts).
 * - Separates VAT liability strictly from revenue and profit (VAT is NEVER counted as profit).
 * - Uses per-batch FEFO COGS via `calculateSaleItemNetCogs` and exact return proration via
 *   `calculateReturnLineBreakdown`.
 */
export function calculateCommercialProfitAnalysis(params: {
  sales: Sale[]
  saleItems: SaleItem[]
  products: Product[]
  expenses: Expense[]
  dateFrom?: string
  dateTo?: string
  classificationFilter?: 'all' | ProductClassification
  productIdFilter?: string
  categoryIdFilter?: string
  manufacturerFilter?: string
}): CommercialProfitAnalysis {
  const {
    sales,
    saleItems,
    products,
    expenses,
    dateFrom,
    dateTo,
    classificationFilter = 'all',
    productIdFilter = 'all',
    categoryIdFilter = 'all',
    manufacturerFilter = 'all',
  } = params

  const productMap = new Map(products.map((p) => [p.id, p]))
  const periodSales = sales.filter(
    (s) => s.status !== 'cancelled' && isIsoInRange(s.createdAt, dateFrom, dateTo)
  )
  const periodSaleMap = new Map(periodSales.map((s) => [s.id, s]))

  // Group all sale items by saleId so invoice-level discount ratio is exact even when filtered
  const itemsBySaleId = new Map<string, SaleItem[]>()
  for (const item of saleItems) {
    if (!periodSaleMap.has(item.saleId)) continue
    const arr = itemsBySaleId.get(item.saleId) || []
    arr.push(item)
    itemsBySaleId.set(item.saleId, arr)
  }

  let grossSales = 0
  let itemDiscounts = 0
  let invoiceDiscounts = 0
  let returnsSubtotal = 0
  let netSales = 0
  let salesVat = 0
  let returnVat = 0
  let cogs = 0
  let totalNetUnits = 0
  const matchedSaleIds = new Set<string>()

  const classMap = new Map<ProductClassification, ClassificationProfitRow>([
    [
      'pharmacy',
      {
        classification: 'pharmacy',
        label: 'Pharmacy Items',
        netUnitsSold: 0,
        grossSales: 0,
        itemDiscounts: 0,
        invoiceDiscounts: 0,
        returnsSubtotal: 0,
        netSales: 0,
        cogs: 0,
        grossProfit: 0,
        grossMarginPct: 0,
      },
    ],
    [
      'non_pharmacy',
      {
        classification: 'non_pharmacy',
        label: 'Non-Pharmacy Items',
        netUnitsSold: 0,
        grossSales: 0,
        itemDiscounts: 0,
        invoiceDiscounts: 0,
        returnsSubtotal: 0,
        netSales: 0,
        cogs: 0,
        grossProfit: 0,
        grossMarginPct: 0,
      },
    ],
  ])

  const prodProfitMap = new Map<string, ProductProfitRow>()
  const catProfitMap = new Map<string, CategoryProfitRow>()
  const dailyMap = new Map<string, DailyProfitPoint>()

  for (const sale of periodSales) {
    const allLines = itemsBySaleId.get(sale.id) || []
    const totalItemDiscsOnSale = roundBdt(
      allLines.reduce((sum, l) => sum + Math.max(0, l.discountAmount || 0), 0)
    )
    const invoiceLevelDiscOnSale = roundBdt(
      Math.max(0, (sale.discountAmount || 0) - totalItemDiscsOnSale)
    )
    const saleAfterItemDiscs = roundBdt(Math.max(0, sale.subtotal - totalItemDiscsOnSale))
    const invoiceDiscRatio =
      saleAfterItemDiscs > 0 ? Math.min(1, invoiceLevelDiscOnSale / saleAfterItemDiscs) : 0
    const saleDay = toLocalDateKey(sale.createdAt)

    for (const item of allLines) {
      const prod = productMap.get(item.productId)
      const productType: ProductClassification = prod ? getEffectiveProductType(prod) : 'pharmacy'
      const categoryId = prod?.categoryId || 'uncategorized'
      const categoryName = prod?.categoryName || 'Uncategorized'
      const manufacturer = prod?.manufacturer || 'Unknown'

      if (classificationFilter !== 'all' && productType !== classificationFilter) continue
      if (productIdFilter !== 'all' && item.productId !== productIdFilter) continue
      if (categoryIdFilter !== 'all' && categoryId !== categoryIdFilter) continue
      if (manufacturerFilter !== 'all' && manufacturer !== manufacturerFilter) continue

      matchedSaleIds.add(sale.id)

      const lineGross = roundBdt(item.quantity * item.unitPrice)
      const lineItemDisc = roundBdt(Math.min(lineGross, Math.max(0, item.discountAmount || 0)))
      const lineAfterItem = roundBdt(Math.max(0, lineGross - lineItemDisc))
      const lineInvoiceDisc = roundBdt(lineAfterItem * invoiceDiscRatio)
      const lineNetBeforeReturn = roundBdt(Math.max(0, lineAfterItem - lineInvoiceDisc))

      const effectiveVatRate = Math.max(0, item.vatRate ?? sale.vatRate ?? 0)
      const lineSalesVat = roundBdt((lineNetBeforeReturn * effectiveVatRate) / 100)

      const returnedQty = Math.min(item.quantity, Math.max(0, item.returnedQuantity || 0))
      const retBreakdown = calculateReturnLineBreakdown(sale, item, returnedQty, allLines)

      const lineNetSales = roundBdt(lineNetBeforeReturn - retBreakdown.netSubtotalRefund)
      const lineNetUnits = Math.max(0, item.quantity - returnedQty)
      const lineCogs = calculateSaleItemNetCogs(item)
      const lineGrossProfit = roundBdt(lineNetSales - lineCogs)

      grossSales = roundBdt(grossSales + lineGross)
      itemDiscounts = roundBdt(itemDiscounts + lineItemDisc)
      invoiceDiscounts = roundBdt(invoiceDiscounts + lineInvoiceDisc)
      returnsSubtotal = roundBdt(returnsSubtotal + retBreakdown.netSubtotalRefund)
      netSales = roundBdt(netSales + lineNetSales)
      salesVat = roundBdt(salesVat + lineSalesVat)
      returnVat = roundBdt(returnVat + retBreakdown.vatRefund)
      cogs = roundBdt(cogs + lineCogs)
      totalNetUnits += lineNetUnits

      // Classification rollup
      const cRow = classMap.get(productType)!
      cRow.netUnitsSold += lineNetUnits
      cRow.grossSales = roundBdt(cRow.grossSales + lineGross)
      cRow.itemDiscounts = roundBdt(cRow.itemDiscounts + lineItemDisc)
      cRow.invoiceDiscounts = roundBdt(cRow.invoiceDiscounts + lineInvoiceDisc)
      cRow.returnsSubtotal = roundBdt(cRow.returnsSubtotal + retBreakdown.netSubtotalRefund)
      cRow.netSales = roundBdt(cRow.netSales + lineNetSales)
      cRow.cogs = roundBdt(cRow.cogs + lineCogs)
      cRow.grossProfit = roundBdt(cRow.netSales - cRow.cogs)

      // Product rollup
      const pRow = prodProfitMap.get(item.productId) || {
        productId: item.productId,
        productName: item.productName,
        sku: item.sku,
        categoryId,
        categoryName,
        manufacturer,
        productType,
        netUnitsSold: 0,
        grossSales: 0,
        discountsTotal: 0,
        returnsSubtotal: 0,
        netSales: 0,
        cogs: 0,
        grossProfit: 0,
        grossMarginPct: 0,
      }
      pRow.netUnitsSold += lineNetUnits
      pRow.grossSales = roundBdt(pRow.grossSales + lineGross)
      pRow.discountsTotal = roundBdt(pRow.discountsTotal + lineItemDisc + lineInvoiceDisc)
      pRow.returnsSubtotal = roundBdt(pRow.returnsSubtotal + retBreakdown.netSubtotalRefund)
      pRow.netSales = roundBdt(pRow.netSales + lineNetSales)
      pRow.cogs = roundBdt(pRow.cogs + lineCogs)
      pRow.grossProfit = roundBdt(pRow.netSales - pRow.cogs)
      prodProfitMap.set(item.productId, pRow)

      // Category rollup
      const catRow = catProfitMap.get(categoryId) || {
        categoryId,
        categoryName,
        netUnitsSold: 0,
        netSales: 0,
        cogs: 0,
        grossProfit: 0,
        grossMarginPct: 0,
      }
      catRow.netUnitsSold += lineNetUnits
      catRow.netSales = roundBdt(catRow.netSales + lineNetSales)
      catRow.cogs = roundBdt(catRow.cogs + lineCogs)
      catRow.grossProfit = roundBdt(catRow.netSales - catRow.cogs)
      catProfitMap.set(categoryId, catRow)

      // Daily trend rollup
      const dPt = dailyMap.get(saleDay) || {
        date: saleDay,
        netSales: 0,
        cogs: 0,
        grossProfit: 0,
        expenses: 0,
        netProfit: 0,
      }
      dPt.netSales = roundBdt(dPt.netSales + lineNetSales)
      dPt.cogs = roundBdt(dPt.cogs + lineCogs)
      dPt.grossProfit = roundBdt(dPt.grossProfit + lineGrossProfit)
      dailyMap.set(saleDay, dPt)
    }
  }

  // Operating expenses for the period
  const periodExpenses = expenses.filter((e) => isIsoInRange(e.expenseDate, dateFrom, dateTo))
  const operatingExpenses = roundBdt(periodExpenses.reduce((sum, e) => sum + (e.amount || 0), 0))

  const expCatMap = new Map<string, { count: number; amount: number }>()
  for (const e of periodExpenses) {
    const label = e.categoryName || 'General'
    const cur = expCatMap.get(label) || { count: 0, amount: 0 }
    cur.count += 1
    cur.amount = roundBdt(cur.amount + (e.amount || 0))
    expCatMap.set(label, cur)

    const expDay = e.expenseDate.slice(0, 10)
    const dPt = dailyMap.get(expDay) || {
      date: expDay,
      netSales: 0,
      cogs: 0,
      grossProfit: 0,
      expenses: 0,
      netProfit: 0,
    }
    dPt.expenses = roundBdt(dPt.expenses + (e.amount || 0))
    dailyMap.set(expDay, dPt)
  }

  const totalDiscounts = roundBdt(itemDiscounts + invoiceDiscounts)
  const netVatLiability = roundBdt(salesVat - returnVat)
  const grossProfit = roundBdt(netSales - cogs)
  const netOperatingProfit = roundBdt(grossProfit - operatingExpenses)
  const grossProfitMargin = netSales > 0 ? roundBdt((grossProfit / netSales) * 100) : 0
  const netProfitMargin = netSales > 0 ? roundBdt((netOperatingProfit / netSales) * 100) : 0

  const classificationBreakdown = Array.from(classMap.values()).map((c) => ({
    ...c,
    grossMarginPct: c.netSales > 0 ? roundBdt((c.grossProfit / c.netSales) * 100) : 0,
  }))

  const productBreakdown = Array.from(prodProfitMap.values())
    .map((p) => ({
      ...p,
      grossMarginPct: p.netSales > 0 ? roundBdt((p.grossProfit / p.netSales) * 100) : 0,
    }))
    .sort((a, b) => b.grossProfit - a.grossProfit)

  const categoryBreakdown = Array.from(catProfitMap.values())
    .map((c) => ({
      ...c,
      grossMarginPct: c.netSales > 0 ? roundBdt((c.grossProfit / c.netSales) * 100) : 0,
    }))
    .sort((a, b) => b.grossProfit - a.grossProfit)

  const bestPerformingProducts = productBreakdown.filter((p) => p.grossProfit > 0).slice(0, 5)
  const lowMarginProducts = productBreakdown
    .filter((p) => p.netSales > 0 && p.grossProfit >= 0 && p.grossMarginPct < 15)
    .sort((a, b) => a.grossMarginPct - b.grossMarginPct)
  const lossMakingProducts = productBreakdown
    .filter((p) => p.grossProfit < 0)
    .sort((a, b) => a.grossProfit - b.grossProfit)

  const expenseBreakdown: ExpenseBreakdownRow[] = Array.from(expCatMap.entries())
    .map(([category, v]) => ({
      category,
      count: v.count,
      amount: v.amount,
      sharePct: operatingExpenses > 0 ? roundBdt((v.amount / operatingExpenses) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount)

  const dailyTrend = Array.from(dailyMap.values())
    .map((d) => ({
      ...d,
      netProfit: roundBdt(d.grossProfit - d.expenses),
    }))
    .sort((a, b) => a.date.localeCompare(b.date))

  return {
    grossSales,
    itemDiscounts,
    invoiceDiscounts,
    totalDiscounts,
    returnsSubtotal,
    netSales,
    salesVat,
    returnVat,
    netVatLiability,
    cogs,
    grossProfit,
    operatingExpenses,
    netOperatingProfit,
    grossProfitMargin,
    netProfitMargin,
    totalNetUnits,
    invoicesCount: matchedSaleIds.size,
    classificationBreakdown,
    productBreakdown,
    categoryBreakdown,
    bestPerformingProducts,
    lowMarginProducts,
    lossMakingProducts,
    expenseBreakdown,
    dailyTrend,
  }
}

/**
 * Computes Trade Price (TP) vs Selling Price vs MRP margin comparison across active catalog products
 * using weighted active non-expired batch TP cost when batches exist.
 */
export function calculateTpMrpComparison(
  products: Product[],
  batches: Batch[]
): TpMrpComparisonRow[] {
  const activeBatchesByProd = new Map<string, Batch[]>()
  for (const b of batches) {
    if (b.quantity > 0 && b.status === 'active' && !isExpiredDate(b.expiryDate)) {
      const arr = activeBatchesByProd.get(b.productId) || []
      arr.push(b)
      activeBatchesByProd.set(b.productId, arr)
    }
  }

  return products
    .filter((p) => !p.isService && !isProductDeleted(p) && p.status === 'active')
    .map((p) => {
      const pBatches = activeBatchesByProd.get(p.id) || []
      const availableUnits = pBatches.reduce((s, b) => s + b.quantity, 0)
      const weightedBatchTp =
        availableUnits > 0
          ? roundBdt(
              pBatches.reduce((s, b) => s + b.quantity * b.purchasePrice, 0) / availableUnits
            )
          : roundBdt(p.purchasePrice)
      const sellingPrice = roundBdt(p.sellingPrice)
      const mrp = roundBdt(p.mrp ?? p.sellingPrice)
      const sellingProfitPerUnit = roundBdt(sellingPrice - weightedBatchTp)
      const mrpProfitPerUnit = roundBdt(mrp - weightedBatchTp)
      return {
        productId: p.id,
        productName: p.name,
        sku: p.sku,
        manufacturer: p.manufacturer || 'Unknown',
        productType: getEffectiveProductType(p),
        weightedBatchTp,
        sellingPrice,
        mrp,
        sellingProfitPerUnit,
        sellingMarginPct:
          sellingPrice > 0 ? roundBdt((sellingProfitPerUnit / sellingPrice) * 100) : 0,
        mrpProfitPerUnit,
        mrpMarginPct: mrp > 0 ? roundBdt((mrpProfitPerUnit / mrp) * 100) : 0,
        availableUnits,
      }
    })
    .sort((a, b) => b.mrpMarginPct - a.mrpMarginPct)
}

export interface SaleItemDeliveryProgress {
  deliverable: number
  delivered: number
  remaining: number
}

/**
 * Backward-compatibly computes deliverable, delivered, and remaining quantities for a SaleItem.
 * Returned units are excluded from deliverable quantity.
 */
export function getSaleItemDeliveryProgress(
  sale: Pick<Sale, 'deliveryStatus'>,
  item: Pick<SaleItem, 'quantity' | 'returnedQuantity' | 'deliveredQuantity'>
): SaleItemDeliveryProgress {
  const deliverable = Math.max(0, item.quantity - (item.returnedQuantity || 0))
  const delivered =
    typeof item.deliveredQuantity === 'number'
      ? Math.min(deliverable, Math.max(0, item.deliveredQuantity))
      : sale.deliveryStatus === 'delivered'
        ? deliverable
        : 0
  const remaining = Math.max(0, deliverable - delivered)
  return { deliverable, delivered, remaining }
}

export interface SaleDeliverySummary {
  status: DeliveryStatus
  totalDeliverable: number
  totalDelivered: number
  totalRemaining: number
}

export function getSaleDeliverySummary(
  sale: Pick<Sale, 'deliveryStatus' | 'deliveryCharge'>,
  items: Pick<SaleItem, 'quantity' | 'returnedQuantity' | 'deliveredQuantity'>[]
): SaleDeliverySummary {
  let totalDeliverable = 0
  let totalDelivered = 0
  let totalRemaining = 0
  for (const item of items) {
    const p = getSaleItemDeliveryProgress(sale, item)
    totalDeliverable += p.deliverable
    totalDelivered += p.delivered
    totalRemaining += p.remaining
  }

  let status: DeliveryStatus = sale.deliveryStatus || 'pending'
  if (sale.deliveryStatus !== 'cancelled') {
    if (totalDeliverable > 0 && totalRemaining === 0 && totalDelivered > 0) {
      status = 'delivered'
    } else if (totalDelivered > 0 && totalRemaining > 0) {
      status = 'partial_delivered'
    }
  }

  return { status, totalDeliverable, totalDelivered, totalRemaining }
}

/**
 * Validates partial or full delivery dispatch quantities against remaining deliverable units.
 * Strictly blocks over-delivery and negative quantities, and computes the exact next status.
 */
export function validateDeliveryDispatch(params: {
  sale: Pick<Sale, 'invoiceNumber' | 'deliveryStatus' | 'status'>
  saleItems: SaleItem[]
  dispatchLines: { saleItemId: string; quantityToDeliver: number }[]
  requestedStatus?: DeliveryStatus
}): {
  updates: { saleItemId: string; productName: string; quantityDeliveredNow: number; nextDeliveredTotal: number }[]
  nextStatus: DeliveryStatus
  totalDeliveredNow: number
} {
  const { sale, saleItems, dispatchLines, requestedStatus } = params
  if (sale.status === 'cancelled' || sale.status === 'returned') {
    throw new Error(`Cannot dispatch delivery for ${sale.status} invoice ${sale.invoiceNumber}.`)
  }

  const itemMap = new Map(saleItems.map((i) => [i.id, i]))
  const updates: {
    saleItemId: string
    productName: string
    quantityDeliveredNow: number
    nextDeliveredTotal: number
  }[] = []
  let totalDeliveredNow = 0

  for (const line of dispatchLines) {
    const si = itemMap.get(line.saleItemId)
    if (!si) continue
    const qty = Number(line.quantityToDeliver) || 0
    if (qty < 0 || !Number.isInteger(qty)) {
      throw new Error(`Delivery quantity for "${si.productName}" must be a non-negative whole number.`)
    }
    if (qty === 0) continue

    const progress = getSaleItemDeliveryProgress(sale, si)
    if (qty > progress.remaining) {
      throw new Error(
        `Cannot deliver ${qty} units of "${si.productName}". Remaining deliverable quantity is only ${progress.remaining}.`
      )
    }

    updates.push({
      saleItemId: si.id,
      productName: si.productName,
      quantityDeliveredNow: qty,
      nextDeliveredTotal: progress.delivered + qty,
    })
    totalDeliveredNow += qty
  }

  // Compute resulting status cleanly
  const updatedById = new Map(updates.map((u) => [u.saleItemId, u.nextDeliveredTotal]))
  let totalDeliverableAfter = 0
  let totalDeliveredAfter = 0
  for (const si of saleItems) {
    const prog = getSaleItemDeliveryProgress(sale, si)
    totalDeliverableAfter += prog.deliverable
    totalDeliveredAfter += updatedById.has(si.id) ? updatedById.get(si.id)! : prog.delivered
  }

  let nextStatus: DeliveryStatus
  if (requestedStatus === 'cancelled') {
    if (totalDeliveredNow > 0) {
      throw new Error('Cannot cancel delivery while dispatching units in the same update.')
    }
    nextStatus = 'cancelled'
  } else if (totalDeliverableAfter > 0 && totalDeliveredAfter >= totalDeliverableAfter) {
    nextStatus = 'delivered'
  } else if (totalDeliveredAfter > 0) {
    nextStatus = 'partial_delivered'
  } else {
    nextStatus = requestedStatus || sale.deliveryStatus || 'pending'
  }

  return { updates, nextStatus, totalDeliveredNow }
}

/* ============================================================================
 * STEP 8 — SUPPLIER DUE LEDGER, CREDIT NOTES, DISPOSAL REGISTER & SNAPSHOTS
 * ========================================================================== */

/**
 * Backward-compatible check for whether a purchase return's supplier credit
 * has already been applied to supplier outstanding due.
 * - Legacy pre-Step-8 returns (creditNoteStatus === undefined) applied credit immediately.
 * - Step-8 returns explicitly track creditNoteApplied === true/false.
 */
export function isPurchaseReturnCreditApplied(ret: Pick<ReturnRecord, 'returnType' | 'creditNoteStatus' | 'creditNoteApplied'>): boolean {
  if (ret.returnType !== 'purchase_return') return false
  if (ret.creditNoteApplied !== undefined) return ret.creditNoteApplied
  if (ret.creditNoteStatus === undefined) return true
  return (
    ret.creditNoteStatus === 'credit_note_received' ||
    ret.creditNoteStatus === 'cash_refunded' ||
    ret.creditNoteStatus === 'replacement_received'
  )
}

export interface SupplierLedgerEntry {
  id: string
  date: string
  type: 'opening' | 'purchase' | 'purchase_payment' | 'due_payment' | 'credit_note'
  referenceNo: string
  description: string
  method?: string
  debit: number // Increases payable due
  credit: number // Decreases payable due
  runningBalance: number
  paymentRecord?: Payment
  returnRecord?: ReturnRecord
}

export interface SupplierDueAging {
  days0to30: number
  days31to60: number
  days61to90: number
  days90Plus: number
  totalAgedDue: number
}

export interface SupplierDueLedgerReport {
  supplierId: string
  supplierName: string
  openingBalance: number
  totalBilled: number
  totalPaid: number
  totalConfirmedCredits: number
  pendingCreditNotesValue: number
  pendingCreditNotesCount: number
  closingBalance: number
  aging: SupplierDueAging
  entries: SupplierLedgerEntry[]
}

/**
 * Builds the authoritative chronological Supplier Due History running ledger
 * and credit-term aging summary for a supplier without double-counting payments
 * or supplier return credit notes.
 *
 * Accounting identity:
 *   Closing Balance = max(0, Opening + Total Billed - Total Paid - Confirmed Credit Notes)
 */
export function buildSupplierDueLedger(params: {
  supplier: Supplier
  purchases: Purchase[]
  payments: Payment[]
  returns: ReturnRecord[]
  referenceDate?: Date
}): SupplierDueLedgerReport {
  const { supplier, purchases, payments, returns, referenceDate = new Date() } = params
  const supplierPurchases = purchases.filter(
    (p) => p.supplierId === supplier.id && p.status !== 'draft'
  )
  const supplierReturns = returns.filter(
    (r) => r.returnType === 'purchase_return' && r.partyId === supplier.id
  )
  const purchaseReturnNumbers = new Set(supplierReturns.map((r) => r.returnNumber))

  const supplierPayments = payments.filter((p) => {
    if (p.entityId !== supplier.id) return false
    // Exclude paired 'in' refund payments generated for purchase returns so credit notes are never double-counted
    if (p.direction === 'in' && p.referenceNo && purchaseReturnNumbers.has(p.referenceNo)) {
      return false
    }
    return p.entityType === 'purchase' || (p.entityType === 'supplier' && p.direction === 'out')
  })

  const rawEntries: Omit<SupplierLedgerEntry, 'runningBalance'>[] = []

  const openingBalance = roundBdt(Math.max(0, supplier.openingBalance || 0))
  if (openingBalance > 0) {
    rawEntries.push({
      id: `opening-${supplier.id}`,
      date: supplier.createdAt,
      type: 'opening',
      referenceNo: 'OPENING',
      description: 'Opening payable balance',
      debit: openingBalance,
      credit: 0,
    })
  }

  let totalBilled = 0
  for (const p of supplierPurchases) {
    const billed = roundBdt(Math.max(0, p.grandTotal))
    totalBilled = roundBdt(totalBilled + billed)
    rawEntries.push({
      id: `pur-${p.id}`,
      date: p.createdAt,
      type: 'purchase',
      referenceNo: p.purchaseNumber,
      description: `Purchase Order ${p.purchaseNumber}${p.supplierInvoiceNo && p.supplierInvoiceNo !== p.purchaseNumber ? ` (Inv: ${p.supplierInvoiceNo})` : ''}`,
      debit: billed,
      credit: 0,
    })
  }

  let totalPaid = 0
  for (const pay of supplierPayments) {
    const amt = roundBdt(Math.max(0, pay.amount))
    totalPaid = roundBdt(totalPaid + amt)
    rawEntries.push({
      id: `pay-${pay.id}`,
      date: pay.createdAt,
      type: pay.entityType === 'purchase' ? 'purchase_payment' : 'due_payment',
      referenceNo: pay.paymentNumber,
      description: pay.notes || (pay.referenceNo ? `Payment for ${pay.referenceNo}` : 'Supplier due settlement'),
      method: pay.method,
      debit: 0,
      credit: amt,
      paymentRecord: pay,
    })
  }

  let totalConfirmedCredits = 0
  let pendingCreditNotesValue = 0
  let pendingCreditNotesCount = 0

  for (const ret of supplierReturns) {
    const amt = roundBdt(Math.max(0, ret.totalAmount))
    if (isPurchaseReturnCreditApplied(ret)) {
      totalConfirmedCredits = roundBdt(totalConfirmedCredits + amt)
      rawEntries.push({
        id: `ret-${ret.id}`,
        date: ret.creditNoteConfirmedAt || ret.createdAt,
        type: 'credit_note',
        referenceNo: ret.creditNoteNumber || ret.returnNumber,
        description: `Supplier Return Credit (${ret.returnNumber} / ${ret.referenceNo}): ${ret.reason}`,
        method: ret.creditNoteStatus || ret.refundMethod,
        debit: 0,
        credit: amt,
        returnRecord: ret,
      })
    } else {
      pendingCreditNotesValue = roundBdt(pendingCreditNotesValue + amt)
      pendingCreditNotesCount += 1
    }
  }

  // Sort chronologically (opening first when timestamps match)
  const typeOrder: Record<SupplierLedgerEntry['type'], number> = {
    opening: 0,
    purchase: 1,
    purchase_payment: 2,
    credit_note: 3,
    due_payment: 4,
  }
  rawEntries.sort((a, b) => {
    const cmp = a.date.localeCompare(b.date)
    if (cmp !== 0) return cmp
    return typeOrder[a.type] - typeOrder[b.type]
  })

  let running = 0
  const entries: SupplierLedgerEntry[] = rawEntries.map((e) => {
    running = roundBdt(Math.max(0, running + e.debit - e.credit))
    return { ...e, runningBalance: running }
  })

  const closingBalance = roundBdt(
    Math.max(0, openingBalance + totalBilled - totalPaid - totalConfirmedCredits)
  )

  // FIFO due aging across unpaid purchase invoices + opening balance
  const refDay = startOfDay(referenceDate)
  const dueBuckets: { ageDays: number; amount: number }[] = []
  if (openingBalance > 0) {
    const d = parseDateSafe(supplier.createdAt)
    dueBuckets.push({
      ageDays: d ? Math.max(0, differenceInDays(refDay, startOfDay(d))) : 0,
      amount: openingBalance,
    })
  }
  const sortedPurchases = [...supplierPurchases].sort((a, b) =>
    (a.purchaseDate || a.createdAt).localeCompare(b.purchaseDate || b.createdAt)
  )
  for (const p of sortedPurchases) {
    const d = parseDateSafe(p.purchaseDate || p.createdAt)
    dueBuckets.push({
      ageDays: d ? Math.max(0, differenceInDays(refDay, startOfDay(d))) : 0,
      amount: roundBdt(Math.max(0, p.grandTotal)),
    })
  }

  // Apply total credits + payments FIFO against oldest obligations
  let creditsToApply = roundBdt(totalPaid + totalConfirmedCredits)
  const aging: SupplierDueAging = {
    days0to30: 0,
    days31to60: 0,
    days61to90: 0,
    days90Plus: 0,
    totalAgedDue: 0,
  }

  for (const bucket of dueBuckets) {
    let remaining = bucket.amount
    if (creditsToApply > 0) {
      const settled = Math.min(remaining, creditsToApply)
      remaining = roundBdt(remaining - settled)
      creditsToApply = roundBdt(creditsToApply - settled)
    }
    if (remaining <= 0) continue

    if (bucket.ageDays <= 30) aging.days0to30 = roundBdt(aging.days0to30 + remaining)
    else if (bucket.ageDays <= 60) aging.days31to60 = roundBdt(aging.days31to60 + remaining)
    else if (bucket.ageDays <= 90) aging.days61to90 = roundBdt(aging.days61to90 + remaining)
    else aging.days90Plus = roundBdt(aging.days90Plus + remaining)
  }
  aging.totalAgedDue = roundBdt(
    aging.days0to30 + aging.days31to60 + aging.days61to90 + aging.days90Plus
  )

  return {
    supplierId: supplier.id,
    supplierName: supplier.name,
    openingBalance,
    totalBilled,
    totalPaid,
    totalConfirmedCredits,
    pendingCreditNotesValue,
    pendingCreditNotesCount,
    closingBalance,
    aging,
    entries,
  }
}

export interface DisposalRegisterRow {
  id: string
  date: string
  source: 'damaged_writeoff' | 'expired_writeoff' | 'quarantined_batch' | 'expired_batch'
  productId: string
  productName: string
  sku: string
  batchNumber: string
  expiryDate?: string
  quantity: number
  unitCost: number
  lossValue: number
  referenceNo?: string
  reason: string
  recordedBy: string
}

export interface DisposalRegisterSummary {
  rows: DisposalRegisterRow[]
  totalUnits: number
  totalLossValue: number
  damagedUnits: number
  damagedLossValue: number
  expiredUnits: number
  expiredLossValue: number
}

/**
 * Builds the Expire & Damage Disposal Register from damaged/expired stock movements
 * and any currently quarantined expired/damaged batches (avoiding double-counting).
 */
export function buildDisposalRegister(params: {
  stockMovements: StockMovement[]
  batches: Batch[]
  referenceDate?: Date
}): DisposalRegisterSummary {
  const { stockMovements, batches } = params
  const rows: DisposalRegisterRow[] = []
  const batchIdsInMovements = new Set<string>()

  for (const m of stockMovements) {
    if (m.type !== 'damaged' && m.type !== 'expired') continue
    if (m.batchId) batchIdsInMovements.add(m.batchId)
    const qty = Math.abs(m.quantityChange)
    // GRN damaged-on-arrival logs quantityChange=0 with totalValue=damagedCostTotal
    const derivedQty =
      qty > 0 ? qty : m.unitCost > 0 ? Math.round(m.totalValue / m.unitCost) : 0
    if (derivedQty <= 0 && m.totalValue <= 0) continue

    rows.push({
      id: `mov-${m.id}`,
      date: m.createdAt,
      source: m.type === 'damaged' ? 'damaged_writeoff' : 'expired_writeoff',
      productId: m.productId,
      productName: m.productName,
      sku: m.sku,
      batchNumber: m.batchNumber || '—',
      quantity: derivedQty,
      unitCost: roundBdt(m.unitCost),
      lossValue: roundBdt(m.totalValue || derivedQty * m.unitCost),
      referenceNo: m.referenceNo,
      reason: m.reason || (m.type === 'damaged' ? 'Damaged stock write-off' : 'Expired stock quarantine'),
      recordedBy: m.performedBy,
    })
  }

  for (const b of batches) {
    if (b.quantity <= 0) continue
    if (batchIdsInMovements.has(b.id)) continue
    const isDamaged = b.status === 'damaged'
    const isExp = b.status === 'expired' || isExpiredDate(b.expiryDate)
    if (!isDamaged && !isExp) continue

    rows.push({
      id: `batch-${b.id}`,
      date: b.updatedAt || b.createdAt,
      source: isDamaged ? 'quarantined_batch' : 'expired_batch',
      productId: b.productId,
      productName: b.productName,
      sku: b.sku,
      batchNumber: b.batchNumber,
      expiryDate: b.expiryDate,
      quantity: b.quantity,
      unitCost: roundBdt(b.purchasePrice),
      lossValue: roundBdt(b.quantity * b.purchasePrice),
      referenceNo: b.purchaseNumber,
      reason: isDamaged ? 'Quarantined damaged batch on hand' : `Expired batch on hand (Exp: ${b.expiryDate})`,
      recordedBy: 'System',
    })
  }

  rows.sort((a, b) => b.date.localeCompare(a.date))

  let damagedUnits = 0
  let damagedLossValue = 0
  let expiredUnits = 0
  let expiredLossValue = 0

  for (const r of rows) {
    if (r.source === 'damaged_writeoff' || r.source === 'quarantined_batch') {
      damagedUnits += r.quantity
      damagedLossValue = roundBdt(damagedLossValue + r.lossValue)
    } else {
      expiredUnits += r.quantity
      expiredLossValue = roundBdt(expiredLossValue + r.lossValue)
    }
  }

  return {
    rows,
    totalUnits: damagedUnits + expiredUnits,
    totalLossValue: roundBdt(damagedLossValue + expiredLossValue),
    damagedUnits,
    damagedLossValue,
    expiredUnits,
    expiredLossValue,
  }
}

export interface StockPositionSummary {
  totalProducts: number
  totalSellableUnits: number
  totalExpiredUnits: number
  totalDamagedUnits: number
  totalCostValue: number
  totalRetailValue: number
  totalMrpValue: number
  pharmacyProducts: number
  pharmacyUnits: number
  pharmacyCostValue: number
  pharmacyRetailValue: number
  nonPharmacyProducts: number
  nonPharmacyUnits: number
  nonPharmacyCostValue: number
  nonPharmacyRetailValue: number
  items: StockSnapshotItem[]
}

/**
 * Computes authoritative batch-level Stock Position segmented by
 * Pharmacy vs Non-Pharmacy classification, excluding deleted/service items.
 */
export function buildStockPositionSummary(params: {
  products: Product[]
  batches: Batch[]
}): StockPositionSummary {
  const { products, batches } = params
  const batchesByProduct = new Map<string, Batch[]>()
  for (const b of batches) {
    const list = batchesByProduct.get(b.productId) ?? []
    list.push(b)
    batchesByProduct.set(b.productId, list)
  }

  const items: StockSnapshotItem[] = []
  let totalSellableUnits = 0
  let totalExpiredUnits = 0
  let totalDamagedUnits = 0
  let totalCostValue = 0
  let totalRetailValue = 0
  let totalMrpValue = 0
  let pharmacyProducts = 0
  let pharmacyUnits = 0
  let pharmacyCostValue = 0
  let pharmacyRetailValue = 0
  let nonPharmacyProducts = 0
  let nonPharmacyUnits = 0
  let nonPharmacyCostValue = 0
  let nonPharmacyRetailValue = 0

  for (const p of products) {
    if (p.isService || isProductDeleted(p)) continue
    const pType = getEffectiveProductType(p)
    const pBatches = batchesByProduct.get(p.id) ?? []

    let sellableUnits = 0
    let expiredUnits = 0
    let damagedUnits = 0
    let activeBatchCount = 0
    let costValue = 0
    let retailValue = 0
    let mrpValue = 0

    for (const b of pBatches) {
      if (b.quantity <= 0) continue
      if (b.status === 'damaged') {
        damagedUnits += b.quantity
        continue
      }
      if (b.status === 'expired' || isExpiredDate(b.expiryDate)) {
        expiredUnits += b.quantity
        continue
      }
      if (b.status !== 'active') continue

      activeBatchCount += 1
      sellableUnits += b.quantity
      costValue = roundBdt(costValue + b.quantity * b.purchasePrice)
      retailValue = roundBdt(retailValue + b.quantity * (b.sellingPrice || p.sellingPrice))
      mrpValue = roundBdt(mrpValue + b.quantity * (b.mrp ?? p.mrp ?? b.sellingPrice ?? p.sellingPrice))
    }

    items.push({
      productId: p.id,
      productName: p.name,
      sku: p.sku,
      categoryName: p.categoryName,
      manufacturer: p.manufacturer,
      productType: pType,
      unit: p.unit,
      sellableUnits,
      expiredUnits,
      damagedUnits,
      batchCount: activeBatchCount,
      costValue,
      retailValue,
      mrpValue,
    })

    totalSellableUnits += sellableUnits
    totalExpiredUnits += expiredUnits
    totalDamagedUnits += damagedUnits
    totalCostValue = roundBdt(totalCostValue + costValue)
    totalRetailValue = roundBdt(totalRetailValue + retailValue)
    totalMrpValue = roundBdt(totalMrpValue + mrpValue)

    if (pType === 'pharmacy') {
      pharmacyProducts += 1
      pharmacyUnits += sellableUnits
      pharmacyCostValue = roundBdt(pharmacyCostValue + costValue)
      pharmacyRetailValue = roundBdt(pharmacyRetailValue + retailValue)
    } else {
      nonPharmacyProducts += 1
      nonPharmacyUnits += sellableUnits
      nonPharmacyCostValue = roundBdt(nonPharmacyCostValue + costValue)
      nonPharmacyRetailValue = roundBdt(nonPharmacyRetailValue + retailValue)
    }
  }

  items.sort((a, b) => a.productName.localeCompare(b.productName))

  return {
    totalProducts: items.length,
    totalSellableUnits,
    totalExpiredUnits,
    totalDamagedUnits,
    totalCostValue,
    totalRetailValue,
    totalMrpValue,
    pharmacyProducts,
    pharmacyUnits,
    pharmacyCostValue,
    pharmacyRetailValue,
    nonPharmacyProducts,
    nonPharmacyUnits,
    nonPharmacyCostValue,
    nonPharmacyRetailValue,
    items,
  }
}

export function formatNextSnapshotNumber(
  year: number,
  lastSeq: number,
  existingNumbers: string[]
): { snapshotNumber: string; nextSeq: number } {
  const regex = new RegExp(`^SNP-${year}-(\\d+)$`)
  let maxSeen = Math.max(0, lastSeq)
  for (const num of existingNumbers) {
    const match = num.match(regex)
    if (match) {
      const parsed = Number.parseInt(match[1], 10)
      if (Number.isFinite(parsed) && parsed > maxSeen) maxSeen = parsed
    }
  }
  const nextSeq = maxSeen + 1
  return {
    snapshotNumber: `SNP-${year}-${String(nextSeq).padStart(4, '0')}`,
    nextSeq,
  }
}

export interface StockSnapshotComparisonRow {
  productId: string
  productName: string
  sku: string
  productType: ProductClassification
  unit: string
  baselineUnits: number
  targetUnits: number
  qtyVariance: number
  baselineCostValue: number
  targetCostValue: number
  costValueVariance: number
  baselineRetailValue: number
  targetRetailValue: number
  retailValueVariance: number
  status: 'increased' | 'decreased' | 'unchanged' | 'added' | 'removed'
}

export interface StockSnapshotComparisonReport {
  baselineLabel: string
  targetLabel: string
  baselineTotalUnits: number
  targetTotalUnits: number
  netQtyVariance: number
  baselineCostValue: number
  targetCostValue: number
  netCostVariance: number
  changedProductsCount: number
  rows: StockSnapshotComparisonRow[]
}

/**
 * Compares a baseline StockSnapshot against a target StockSnapshot (or live synthetic snapshot)
 * and calculates exact per-product and aggregate unit & BDT valuation variances.
 */
export function compareStockSnapshots(
  baseline: Pick<StockSnapshot, 'label' | 'items'>,
  target: Pick<StockSnapshot, 'label' | 'items'>
): StockSnapshotComparisonReport {
  const baseMap = new Map(baseline.items.map((i) => [i.productId, i]))
  const targetMap = new Map(target.items.map((i) => [i.productId, i]))
  const allIds = new Set([...baseMap.keys(), ...targetMap.keys()])

  const rows: StockSnapshotComparisonRow[] = []
  let baselineTotalUnits = 0
  let targetTotalUnits = 0
  let baselineCostValue = 0
  let targetCostValue = 0
  let changedProductsCount = 0

  for (const pid of allIds) {
    const b = baseMap.get(pid)
    const t = targetMap.get(pid)
    const meta = t || b!

    const bUnits = b?.sellableUnits ?? 0
    const tUnits = t?.sellableUnits ?? 0
    const qtyVariance = tUnits - bUnits

    const bCost = roundBdt(b?.costValue ?? 0)
    const tCost = roundBdt(t?.costValue ?? 0)
    const costValueVariance = roundBdt(tCost - bCost)

    const bRetail = roundBdt(b?.retailValue ?? 0)
    const tRetail = roundBdt(t?.retailValue ?? 0)
    const retailValueVariance = roundBdt(tRetail - bRetail)

    let status: StockSnapshotComparisonRow['status'] = 'unchanged'
    if (!b && t) status = 'added'
    else if (b && !t) status = 'removed'
    else if (qtyVariance > 0 || costValueVariance > 0) status = 'increased'
    else if (qtyVariance < 0 || costValueVariance < 0) status = 'decreased'

    if (status !== 'unchanged') changedProductsCount += 1

    baselineTotalUnits += bUnits
    targetTotalUnits += tUnits
    baselineCostValue = roundBdt(baselineCostValue + bCost)
    targetCostValue = roundBdt(targetCostValue + tCost)

    rows.push({
      productId: pid,
      productName: meta.productName,
      sku: meta.sku,
      productType: meta.productType,
      unit: meta.unit,
      baselineUnits: bUnits,
      targetUnits: tUnits,
      qtyVariance,
      baselineCostValue: bCost,
      targetCostValue: tCost,
      costValueVariance,
      baselineRetailValue: bRetail,
      targetRetailValue: tRetail,
      retailValueVariance,
      status,
    })
  }

  rows.sort((a, b) => Math.abs(b.costValueVariance) - Math.abs(a.costValueVariance) || a.productName.localeCompare(b.productName))

  return {
    baselineLabel: baseline.label,
    targetLabel: target.label,
    baselineTotalUnits,
    targetTotalUnits,
    netQtyVariance: targetTotalUnits - baselineTotalUnits,
    baselineCostValue,
    targetCostValue,
    netCostVariance: roundBdt(targetCostValue - baselineCostValue),
    changedProductsCount,
    rows,
  }
}

/* ============================================================================
 * STEP 9 — ORDERS, CUSTOMER BUYING BEHAVIOR & LOYALTY, ITEM-SALES AUDIT
 * ========================================================================== */

export function formatNextOrderNumber(
  year: number,
  lastSeq: number,
  existingNumbers: string[]
): { orderNumber: string; nextSeq: number } {
  const regex = new RegExp(`^ORD-${year}-(\\d+)$`)
  let maxSeen = Math.max(0, lastSeq)
  for (const num of existingNumbers) {
    const m = num.match(regex)
    if (m) {
      const parsed = Number.parseInt(m[1], 10)
      if (Number.isFinite(parsed) && parsed > maxSeen) maxSeen = parsed
    }
  }
  const nextSeq = maxSeen + 1
  return {
    orderNumber: `ORD-${year}-${String(nextSeq).padStart(4, '0')}`,
    nextSeq,
  }
}

export function calculateOrderTotals(params: {
  items: Pick<OrderItem, 'quantity' | 'unitPrice'>[]
  discountAmount?: number
  advancePaid?: number
}): {
  itemsCount: number
  subtotal: number
  discountAmount: number
  grandTotal: number
  advancePaid: number
  balanceDue: number
} {
  let itemsCount = 0
  let subtotal = 0
  for (const item of params.items) {
    const qty = Math.max(0, Math.floor(Number(item.quantity) || 0))
    const price = Math.max(0, Number(item.unitPrice) || 0)
    itemsCount += qty
    subtotal = roundBdt(subtotal + qty * price)
  }
  const rawDisc = Math.max(0, Number(params.discountAmount) || 0)
  const discountAmount = roundBdt(Math.min(subtotal, rawDisc))
  const grandTotal = roundBdt(Math.max(0, subtotal - discountAmount))
  const rawAdvance = Math.max(0, Number(params.advancePaid) || 0)
  const advancePaid = roundBdt(Math.min(grandTotal, rawAdvance))
  const balanceDue = roundBdt(Math.max(0, grandTotal - advancePaid))

  return { itemsCount, subtotal, discountAmount, grandTotal, advancePaid, balanceDue }
}

/**
 * Computes loyalty points earned on a completed sale (default: 1 point per BDT 100 net).
 * Never returns negative points.
 */
export function calculateLoyaltyPointsEarned(
  netGrandTotalBdt: number,
  bdtPerPoint = 100
): number {
  if (!Number.isFinite(netGrandTotalBdt) || netGrandTotalBdt <= 0) return 0
  if (!Number.isFinite(bdtPerPoint) || bdtPerPoint <= 0) return 0
  return Math.floor(netGrandTotalBdt / bdtPerPoint)
}

export interface LoyaltyReversalBreakdown {
  earnedForSale: number
  previouslyReversedForSale: number
  remainingReversibleForSale: number
  targetCumulativeReversal: number
  pointsToReverse: number
  nextCustomerBalance: number
}

/**
 * Calculates the exact loyalty points to reverse for a customer sales return:
 * - Only reverses points originally earned on the referenced sale (referenceId === saleId).
 * - Scales proportionally for partial returns using cumulative returned value so
 *   multiple partial returns never double-reverse the same earned points.
 * - Reverses all remaining earned points on a full return.
 * - Caps reversal at the customer's available loyalty balance so balance never goes negative
 *   and legitimate redeemed points or unrelated transactions remain untouched.
 */
export function calculateLoyaltyPointsToReverse(params: {
  saleId: string
  saleGrandTotal: number
  priorReturnedTotal: number
  currentReturnTotal: number
  isFullReturn: boolean
  isDefaultWalkIn?: boolean
  customerCurrentBalance: number
  loyaltyTransactions: Pick<LoyaltyTransaction, 'referenceId' | 'type' | 'points'>[]
}): LoyaltyReversalBreakdown {
  const safeBalance = Math.max(0, Math.floor(Number(params.customerCurrentBalance) || 0))
  if (params.isDefaultWalkIn) {
    return {
      earnedForSale: 0,
      previouslyReversedForSale: 0,
      remainingReversibleForSale: 0,
      targetCumulativeReversal: 0,
      pointsToReverse: 0,
      nextCustomerBalance: safeBalance,
    }
  }

  let earnedForSale = 0
  let previouslyReversedForSale = 0
  for (const t of params.loyaltyTransactions) {
    if (t.referenceId !== params.saleId) continue
    if (t.type === 'earn' && t.points > 0) {
      earnedForSale += Math.floor(t.points)
    } else if (t.type === 'return_reversal') {
      previouslyReversedForSale += Math.floor(Math.abs(t.points))
    }
  }

  const remainingReversibleForSale = Math.max(0, earnedForSale - previouslyReversedForSale)
  if (earnedForSale <= 0 || remainingReversibleForSale <= 0 || params.currentReturnTotal <= 0) {
    return {
      earnedForSale,
      previouslyReversedForSale,
      remainingReversibleForSale,
      targetCumulativeReversal: previouslyReversedForSale,
      pointsToReverse: 0,
      nextCustomerBalance: safeBalance,
    }
  }

  const saleGrandTotal = Math.max(0, roundBdt(params.saleGrandTotal))
  const cumulativeReturnedTotal = roundBdt(
    Math.max(0, params.priorReturnedTotal) + Math.max(0, params.currentReturnTotal)
  )

  let targetCumulativeReversal: number
  if (params.isFullReturn || (saleGrandTotal > 0 && cumulativeReturnedTotal >= saleGrandTotal)) {
    targetCumulativeReversal = earnedForSale
  } else {
    const ratio = saleGrandTotal > 0 ? Math.min(1, Math.max(0, cumulativeReturnedTotal / saleGrandTotal)) : 0
    targetCumulativeReversal = Math.min(earnedForSale, Math.floor(earnedForSale * ratio))
  }

  const uncappedReversal = Math.max(
    0,
    Math.min(remainingReversibleForSale, targetCumulativeReversal - previouslyReversedForSale)
  )
  const pointsToReverse = Math.min(safeBalance, uncappedReversal)

  return {
    earnedForSale,
    previouslyReversedForSale,
    remainingReversibleForSale,
    targetCumulativeReversal,
    pointsToReverse,
    nextCustomerBalance: safeBalance - pointsToReverse,
  }
}

export interface CustomerMonthlySpendPoint {
  monthKey: string // YYYY-MM
  label: string
  ordersCount: number
  netSpend: number
}

export interface CustomerTopProductRow {
  productId: string
  productName: string
  sku: string
  purchaseCount: number
  totalNetUnits: number
  totalNetSpend: number
  lastPurchasedAt: string
  daysSinceLastPurchase: number
  isRecurringRefillDue: boolean
}

export interface CustomerBuyingBehaviorReport {
  customerId: string
  customerName: string
  totalOrders: number
  lifetimeNetSpend: number
  averageBasketValue: number
  lastPurchaseAt?: string
  loyaltyPoints: number
  prescriptionsCount: number
  monthlySpending: CustomerMonthlySpendPoint[]
  topProducts: CustomerTopProductRow[]
  recurringRefillAlerts: CustomerTopProductRow[]
}

/**
 * Analyzes a customer's real purchase history (excluding cancelled invoices and accounting for returns)
 * to produce monthly spending habits, top purchased medicines, and recurring refill reminders.
 */
export function calculateCustomerBuyingBehavior(params: {
  customer: Customer
  sales: Sale[]
  saleItems: SaleItem[]
  prescriptions?: Prescription[]
  referenceDate?: Date
  refillThresholdDays?: number
}): CustomerBuyingBehaviorReport {
  const {
    customer,
    sales,
    saleItems,
    prescriptions = [],
    referenceDate = new Date(),
    refillThresholdDays = 25,
  } = params

  const customerSales = sales.filter(
    (s) => s.customerId === customer.id && s.status !== 'cancelled'
  )
  const saleMap = new Map(customerSales.map((s) => [s.id, s]))

  // Build 6-month timeline ending at referenceDate
  const monthBuckets = new Map<string, CustomerMonthlySpendPoint>()
  for (let i = 5; i >= 0; i--) {
    const d = subMonths(startOfMonth(referenceDate), i)
    const key = format(d, 'yyyy-MM')
    monthBuckets.set(key, {
      monthKey: key,
      label: format(d, 'MMM yyyy'),
      ordersCount: 0,
      netSpend: 0,
    })
  }

  let lifetimeNetSpend = 0
  let lastPurchaseAt: string | undefined

  for (const s of customerSales) {
    const netSaleTotal = roundBdt(Math.max(0, s.grandTotal - (s.returnedTotal ?? 0)))
    lifetimeNetSpend = roundBdt(lifetimeNetSpend + netSaleTotal)
    if (!lastPurchaseAt || s.createdAt > lastPurchaseAt) {
      lastPurchaseAt = s.createdAt
    }
    const localKey = toLocalDateKey(s.createdAt).slice(0, 7)
    const bucket = monthBuckets.get(localKey)
    if (bucket) {
      bucket.ordersCount += 1
      bucket.netSpend = roundBdt(bucket.netSpend + netSaleTotal)
    }
  }

  const refDay = startOfDay(referenceDate)
  const prodAgg = new Map<
    string,
    {
      productId: string
      productName: string
      sku: string
      saleIds: Set<string>
      totalNetUnits: number
      totalNetSpend: number
      lastPurchasedAt: string
    }
  >()

  for (const si of saleItems) {
    const sale = saleMap.get(si.saleId)
    if (!sale) continue
    const netQty = Math.max(0, si.quantity - (si.returnedQuantity || 0))
    if (netQty <= 0) continue
    const netLineRatio = si.quantity > 0 ? netQty / si.quantity : 0
    const netLineSpend = roundBdt(si.lineTotal * netLineRatio)

    const existing = prodAgg.get(si.productId)
    if (existing) {
      existing.saleIds.add(sale.id)
      existing.totalNetUnits += netQty
      existing.totalNetSpend = roundBdt(existing.totalNetSpend + netLineSpend)
      if (sale.createdAt > existing.lastPurchasedAt) {
        existing.lastPurchasedAt = sale.createdAt
      }
    } else {
      prodAgg.set(si.productId, {
        productId: si.productId,
        productName: si.productName,
        sku: si.sku,
        saleIds: new Set([sale.id]),
        totalNetUnits: netQty,
        totalNetSpend: netLineSpend,
        lastPurchasedAt: sale.createdAt,
      })
    }
  }

  const topProducts: CustomerTopProductRow[] = Array.from(prodAgg.values())
    .map((entry) => {
      const parsed = parseDateSafe(entry.lastPurchasedAt)
      const daysSince = parsed ? Math.max(0, differenceInDays(refDay, startOfDay(parsed))) : 0
      const purchaseCount = entry.saleIds.size
      // Flag recurring refill when bought >= 2 times and >= refillThresholdDays have elapsed
      const isRecurringRefillDue = purchaseCount >= 2 && daysSince >= refillThresholdDays
      return {
        productId: entry.productId,
        productName: entry.productName,
        sku: entry.sku,
        purchaseCount,
        totalNetUnits: entry.totalNetUnits,
        totalNetSpend: entry.totalNetSpend,
        lastPurchasedAt: entry.lastPurchasedAt,
        daysSinceLastPurchase: daysSince,
        isRecurringRefillDue,
      }
    })
    .sort((a, b) => b.totalNetSpend - a.totalNetSpend || b.totalNetUnits - a.totalNetUnits)

  const recurringRefillAlerts = topProducts.filter((p) => p.isRecurringRefillDue)
  const prescriptionsCount = prescriptions.filter((rx) => rx.customerId === customer.id).length

  return {
    customerId: customer.id,
    customerName: customer.name,
    totalOrders: customerSales.length,
    lifetimeNetSpend,
    averageBasketValue:
      customerSales.length > 0 ? roundBdt(lifetimeNetSpend / customerSales.length) : 0,
    lastPurchaseAt,
    loyaltyPoints: Math.max(0, Math.floor(customer.loyaltyPoints ?? 0)),
    prescriptionsCount,
    monthlySpending: Array.from(monthBuckets.values()),
    topProducts,
    recurringRefillAlerts,
  }
}

export type ItemSalesAuditStatus =
  | 'out_of_stock'
  | 'fast_depleting'
  | 'healthy'
  | 'overstock_slow'
  | 'no_recent_sales'

export interface ItemSalesVelocityRow {
  productId: string
  productName: string
  sku: string
  categoryName: string
  productType: ProductClassification
  unit: string
  physicalStock: number
  minStock: number
  unitsSold7d: number
  unitsSold30d: number
  unitsSold90d: number
  revenue30d: number
  avgDailyVelocity: number
  daysOfCover: number | null // null when velocity is 0
  auditStatus: ItemSalesAuditStatus
}

/**
 * Granular Inventory ItemSales Audit (#16):
 * Analyzes individual product net sales velocity (7d/30d/90d) against live
 * authoritative sellable batch stock and estimates Days of Cover.
 */
export function buildItemSalesVelocityAudit(params: {
  products: Product[]
  batches: Batch[]
  sales: Sale[]
  saleItems: SaleItem[]
  referenceDate?: Date
}): ItemSalesVelocityRow[] {
  const { products, batches, sales, saleItems, referenceDate = new Date() } = params
  const refDay = startOfDay(referenceDate)
  const cutoff7 = subDays(refDay, 7)
  const cutoff30 = subDays(refDay, 30)
  const cutoff90 = subDays(refDay, 90)

  // Authoritative sellable stock per product from active non-expired batches
  const stockByProduct = new Map<string, number>()
  for (const b of batches) {
    if (b.quantity <= 0 || b.status !== 'active' || isExpiredDate(b.expiryDate)) continue
    stockByProduct.set(b.productId, (stockByProduct.get(b.productId) ?? 0) + b.quantity)
  }

  const validSales = new Map(
    sales.filter((s) => s.status !== 'cancelled').map((s) => [s.id, s])
  )

  const velMap = new Map<
    string,
    { u7: number; u30: number; u90: number; rev30: number }
  >()

  for (const si of saleItems) {
    const sale = validSales.get(si.saleId)
    if (!sale) continue
    const netQty = Math.max(0, si.quantity - (si.returnedQuantity || 0))
    if (netQty <= 0) continue
    const saleDate = parseDateSafe(sale.createdAt)
    if (!saleDate) continue
    const saleDay = startOfDay(saleDate)
    if (saleDay < cutoff90) continue

    const entry = velMap.get(si.productId) ?? { u7: 0, u30: 0, u90: 0, rev30: 0 }
    entry.u90 += netQty
    if (saleDay >= cutoff30) {
      entry.u30 += netQty
      const netRatio = si.quantity > 0 ? netQty / si.quantity : 0
      entry.rev30 = roundBdt(entry.rev30 + si.lineTotal * netRatio)
    }
    if (saleDay >= cutoff7) {
      entry.u7 += netQty
    }
    velMap.set(si.productId, entry)
  }

  const rows: ItemSalesVelocityRow[] = []
  for (const p of products) {
    if (p.isService || isProductDeleted(p)) continue
    const physicalStock = stockByProduct.get(p.id) ?? 0
    const vel = velMap.get(p.id) ?? { u7: 0, u30: 0, u90: 0, rev30: 0 }
    const avgDailyVelocity = roundBdt(vel.u30 / 30)
    const daysOfCover =
      avgDailyVelocity > 0 ? Math.round(physicalStock / avgDailyVelocity) : null

    let auditStatus: ItemSalesAuditStatus = 'healthy'
    if (physicalStock <= 0) {
      auditStatus = 'out_of_stock'
    } else if (vel.u30 === 0 && vel.u90 === 0) {
      auditStatus = 'no_recent_sales'
    } else if (daysOfCover !== null && daysOfCover <= 14) {
      auditStatus = 'fast_depleting'
    } else if (daysOfCover !== null && daysOfCover > 120) {
      auditStatus = 'overstock_slow'
    }

    rows.push({
      productId: p.id,
      productName: p.name,
      sku: p.sku,
      categoryName: p.categoryName,
      productType: getEffectiveProductType(p),
      unit: p.unit,
      physicalStock,
      minStock: p.minStock,
      unitsSold7d: vel.u7,
      unitsSold30d: vel.u30,
      unitsSold90d: vel.u90,
      revenue30d: vel.rev30,
      avgDailyVelocity,
      daysOfCover,
      auditStatus,
    })
  }

  rows.sort((a, b) => b.unitsSold30d - a.unitsSold30d || a.productName.localeCompare(b.productName))
  return rows
}

/* ============================================================================
 * STEP 10 — MASTER SETUP CONFIGURATION & EMPLOYEE HR / PAYROLL ENGINE
 * ========================================================================== */

export const DEFAULT_SETUP_MASTERS: Record<
  MasterRecordKind,
  { name: string; code: string; description: string }[]
> = {
  unit_type: [
    { name: 'Tablet', code: 'TAB', description: 'Individual oral tablet' },
    { name: 'Strip', code: 'STR', description: 'Blister strip (e.g. 10 tablets)' },
    { name: 'Box', code: 'BOX', description: 'Retail medicine box' },
    { name: 'Bottle', code: 'BTL', description: 'Syrup, suspension, or drops bottle' },
    { name: 'Vial', code: 'VIAL', description: 'Injectable vial / ampoule' },
    { name: 'Tube', code: 'TUB', description: 'Cream, gel, or ointment tube' },
    { name: 'Piece', code: 'PCS', description: 'Single surgical / OTC item' },
  ],
  counter: FIVE_COUNTERS.map((c) => ({
    name: c.name,
    code: c.id,
    description: 'Configured POS checkout counter',
  })),
  designation: [
    { name: 'Chief Pharmacist', code: 'CPH', description: 'Licensed pharmacy head' },
    { name: 'Registered Pharmacist', code: 'RPH', description: 'Dispensing pharmacist' },
    { name: 'Store Manager', code: 'MGR', description: 'Operations & inventory manager' },
    { name: 'Senior Cashier', code: 'CSH', description: 'POS counter billing staff' },
    { name: 'Inventory Officer', code: 'INV', description: 'Purchasing & batch stock controller' },
    { name: 'Delivery Rider', code: 'DLV', description: 'Home & institutional delivery staff' },
  ],
  company: [
    { name: 'Square Pharmaceuticals PLC', code: 'SQR', description: 'Pharmaceutical manufacturer' },
    { name: 'Incepta Pharmaceuticals Ltd.', code: 'INC', description: 'Pharmaceutical manufacturer' },
    { name: 'Beximco Pharmaceuticals Ltd.', code: 'BEX', description: 'Pharmaceutical manufacturer' },
    { name: 'Renata PLC', code: 'REN', description: 'Pharmaceutical manufacturer' },
    { name: 'Healthcare Pharmaceuticals Ltd.', code: 'HPL', description: 'Pharmaceutical manufacturer' },
    { name: 'ACME Laboratories Ltd.', code: 'ACM', description: 'Pharmaceutical manufacturer' },
  ],
}

export function resolveActiveCounters(
  masterRecords: MasterRecord[]
): { id: string; name: string }[] {
  const custom = masterRecords
    .filter((r) => r.kind === 'counter' && r.isActive)
    .map((r) => ({ id: r.code || r.id, name: r.name }))
  return custom.length > 0 ? custom : FIVE_COUNTERS.map((c) => ({ id: c.id, name: c.name }))
}

export function formatNextPayrollNumber(
  year: number,
  lastSeq: number,
  existingNumbers: string[]
): { payrollNumber: string; nextSeq: number } {
  const regex = new RegExp(`^PAYR-${year}-(\\d+)$`)
  let maxSeen = Math.max(0, lastSeq)
  for (const num of existingNumbers) {
    const m = num.match(regex)
    if (m) {
      const parsed = Number.parseInt(m[1], 10)
      if (Number.isFinite(parsed) && parsed > maxSeen) maxSeen = parsed
    }
  }
  const nextSeq = maxSeen + 1
  return {
    payrollNumber: `PAYR-${year}-${String(nextSeq).padStart(4, '0')}`,
    nextSeq,
  }
}

export interface ComputedEmployeePayroll {
  staffId: string
  staffName: string
  monthKey: string
  baseSalary: number
  commissionRatePct: number
  invoiceCount: number
  salesVolume: number
  commissionAmount: number
  bonusAmount: number
  deductions: number
  netPayable: number
  presentDays: number
  absentDays: number
  leaveDays: number
  weekendOffDays: number
}

/**
 * Calculates an employee's monthly salary, sales commission (based on actual
 * non-cancelled net POS sales by that cashier in the selected month), bonus,
 * deductions, and attendance counts.
 */
export function calculateEmployeeMonthlyPayroll(params: {
  staff: StaffMember
  sales: Sale[]
  attendance: StaffAttendance[]
  monthKey: string // YYYY-MM
  bonusAmount?: number
  deductions?: number
}): ComputedEmployeePayroll {
  const { staff, sales, attendance, monthKey } = params
  const baseSalary = roundBdt(Math.max(0, Number(staff.baseSalary) || 0))
  const commissionRatePct = Math.max(0, Math.min(100, Number(staff.commissionRatePct) || 0))
  const bonusAmount = roundBdt(Math.max(0, Number(params.bonusAmount) || 0))
  const deductions = roundBdt(Math.max(0, Number(params.deductions) || 0))

  const staffMonthSales = sales.filter(
    (s) =>
      s.cashierId === staff.id &&
      s.status !== 'cancelled' &&
      toLocalDateKey(s.createdAt).slice(0, 7) === monthKey
  )

  let salesVolume = 0
  for (const s of staffMonthSales) {
    const netSale = roundBdt(Math.max(0, s.grandTotal - (s.returnedTotal ?? 0)))
    salesVolume = roundBdt(salesVolume + netSale)
  }

  const commissionAmount = roundBdt((salesVolume * commissionRatePct) / 100)
  const netPayable = roundBdt(
    Math.max(0, baseSalary + commissionAmount + bonusAmount - deductions)
  )

  const monthAtt = attendance.filter(
    (a) => a.staffId === staff.id && a.date.slice(0, 7) === monthKey
  )
  let presentDays = 0
  let absentDays = 0
  let leaveDays = 0
  let weekendOffDays = 0
  for (const a of monthAtt) {
    if (a.status === 'present') presentDays += 1
    else if (a.status === 'half_day') presentDays += 0.5
    else if (a.status === 'absent') absentDays += 1
    else if (a.status === 'leave') leaveDays += 1
    else if (a.status === 'weekend_off') weekendOffDays += 1
  }

  return {
    staffId: staff.id,
    staffName: staff.name,
    monthKey,
    baseSalary,
    commissionRatePct,
    invoiceCount: staffMonthSales.length,
    salesVolume,
    commissionAmount,
    bonusAmount,
    deductions,
    netPayable,
    presentDays,
    absentDays,
    leaveDays,
    weekendOffDays,
  }
}

export interface EmployeePerformanceRow extends ComputedEmployeePayroll {
  role: StaffMember['role']
  designation: string
  weeklyOffDays: string[]
  defaultShift: string
  payrollStatus: 'unprocessed' | 'draft' | 'paid'
  payrollRecord?: PayrollRecord
}

export function buildEmployeePerformanceReport(params: {
  staff: StaffMember[]
  sales: Sale[]
  attendance: StaffAttendance[]
  payrolls: PayrollRecord[]
  monthKey: string
}): EmployeePerformanceRow[] {
  const { staff, sales, attendance, payrolls, monthKey } = params
  return staff
    .map((m) => {
      const existingPayroll = payrolls.find(
        (p) => p.staffId === m.id && p.monthKey === monthKey
      )
      const calc = calculateEmployeeMonthlyPayroll({
        staff: m,
        sales,
        attendance,
        monthKey,
        bonusAmount: existingPayroll?.bonusAmount ?? 0,
        deductions: existingPayroll?.deductions ?? 0,
      })
      return {
        ...calc,
        role: m.role,
        designation: m.designation || m.role,
        weeklyOffDays: m.weeklyOffDays ?? ['Friday'],
        defaultShift: m.defaultShift || 'Full Day (9 AM - 9 PM)',
        payrollStatus: (existingPayroll
          ? existingPayroll.status
          : 'unprocessed') as EmployeePerformanceRow['payrollStatus'],
        payrollRecord: existingPayroll,
      }
    })
    .sort((a, b) => b.salesVolume - a.salesVolume || a.staffName.localeCompare(b.staffName))
}

/* ============================================================================
 * STEP 11 — DOUBLE-ENTRY ACCOUNTANT, CASH DRAWER, TRIAL BALANCE & BALANCE SHEET
 * ========================================================================== */

export const DEFAULT_CHART_OF_ACCOUNTS: {
  code: string
  name: string
  type: AccountType
  description: string
}[] = [
  { code: '1010', name: 'Cash Drawer (Counter Cash)', type: 'asset', description: 'Physical cash on hand at POS counters' },
  { code: '1020', name: 'Bank & Mobile Financial Services (bKash/Nagad)', type: 'asset', description: 'Bank accounts and MFS wallets' },
  { code: '1030', name: 'Accounts Receivable (Customer Dues)', type: 'asset', description: 'Unpaid customer & clinic credit balances' },
  { code: '1040', name: 'Merchandise Inventory (Pharmacy Stock)', type: 'asset', description: 'Sellable batch stock valued at TP cost' },
  { code: '1500', name: 'Store Equipment & Fixed Assets', type: 'asset', description: 'Refrigerators, shelves, computers, POS printers' },
  { code: '2010', name: 'Accounts Payable (Supplier Dues)', type: 'liability', description: 'Outstanding payables to pharmaceutical distributors' },
  { code: '2020', name: 'VAT Payable (Tax Liability)', type: 'liability', description: 'Net VAT collected from customers pending remittance' },
  { code: '3010', name: 'Owner Capital', type: 'equity', description: 'Initial and added owner equity investment' },
  { code: '3020', name: 'Retained Earnings', type: 'equity', description: 'Accumulated net operating profit' },
  { code: '4010', name: 'Sales Revenue (Ex-VAT)', type: 'income', description: 'Net pharmacy & non-pharmacy merchandise sales' },
  { code: '5010', name: 'Cost of Goods Sold (COGS)', type: 'expense', description: 'Batch-level FEFO trade price cost of sold items' },
  { code: '5020', name: 'Operating Expenses', type: 'expense', description: 'Rent, electricity, utilities, packaging, tea' },
  { code: '5030', name: 'Staff Salaries & Commissions', type: 'expense', description: 'Monthly payroll, sales commissions, and bonuses' },
]

export function formatNextJournalNumber(
  year: number,
  lastSeq: number,
  existingNumbers: string[]
): { entryNumber: string; nextSeq: number } {
  const regex = new RegExp(`^JRN-${year}-(\\d+)$`)
  let maxSeen = Math.max(0, lastSeq)
  for (const num of existingNumbers) {
    const m = num.match(regex)
    if (m) {
      const parsed = Number.parseInt(m[1], 10)
      if (Number.isFinite(parsed) && parsed > maxSeen) maxSeen = parsed
    }
  }
  const nextSeq = maxSeen + 1
  return {
    entryNumber: `JRN-${year}-${String(nextSeq).padStart(4, '0')}`,
    nextSeq,
  }
}

/**
 * Strictly validates double-entry journal lines:
 * - Minimum 2 lines
 * - Non-negative debit/credit values
 * - No single line may have both debit > 0 and credit > 0
 * - Total Debits must strictly equal Total Credits (in BDT) and be > 0
 */
export function validateJournalEntryLines(lines: JournalLine[]): {
  totalDebit: number
  totalCredit: number
  cleanLines: JournalLine[]
} {
  if (!lines || lines.length < 2) {
    throw new Error('A double-entry journal requires at least two lines (debit and credit).')
  }

  let totalDebit = 0
  let totalCredit = 0
  const cleanLines: JournalLine[] = []

  for (const line of lines) {
    const debit = roundBdt(Number(line.debit) || 0)
    const credit = roundBdt(Number(line.credit) || 0)
    if (debit < 0 || credit < 0) {
      throw new Error(`Negative debit/credit is not allowed on account ${line.accountCode}.`)
    }
    if (debit > 0 && credit > 0) {
      throw new Error(
        `Account ${line.accountCode} (${line.accountName}) cannot have both Debit and Credit on the same line.`
      )
    }
    if (debit === 0 && credit === 0) continue
    totalDebit = roundBdt(totalDebit + debit)
    totalCredit = roundBdt(totalCredit + credit)
    cleanLines.push({ ...line, debit, credit })
  }

  if (cleanLines.length < 2 || totalDebit <= 0) {
    throw new Error('Enter positive Debit and Credit amounts on at least two accounts.')
  }
  if (totalDebit !== totalCredit) {
    throw new Error(
      `Journal entry is unbalanced: Total Debit (৳ ${totalDebit.toFixed(2)}) ≠ Total Credit (৳ ${totalCredit.toFixed(2)}).`
    )
  }

  return { totalDebit, totalCredit, cleanLines }
}

export interface DailyCashDrawerSummary {
  drawerDate: string
  openingBalance: number
  cashSalesIn: number
  manualCashIn: number
  cashRefundsOut: number
  cashExpensesOut: number
  cashSupplierPaymentsOut: number
  manualCashOut: number
  totalCashIn: number
  totalCashOut: number
  expectedClosingBalance: number
  countedClosingBalance?: number
  variance?: number
}

/**
 * Computes the Daily Cash Drawer In-Out reconciliation for a specific local date (YYYY-MM-DD)
 * from actual cash payments (sales, customer due collections, refunds, supplier cash payouts)
 * and cash operating expenses, without double-counting.
 */
export function calculateDailyCashDrawerSummary(params: {
  drawerDate: string
  openingBalance: number
  manualCashIn?: number
  manualCashOut?: number
  countedClosingBalance?: number
  payments: Payment[]
  expenses: Expense[]
}): DailyCashDrawerSummary {
  const openingBalance = roundBdt(Math.max(0, Number(params.openingBalance) || 0))
  const manualCashIn = roundBdt(Math.max(0, Number(params.manualCashIn) || 0))
  const manualCashOut = roundBdt(Math.max(0, Number(params.manualCashOut) || 0))

  let cashSalesIn = 0
  let cashRefundsOut = 0
  let cashSupplierPaymentsOut = 0

  for (const p of params.payments) {
    if (p.method !== 'cash') continue
    if (toLocalDateKey(p.createdAt) !== params.drawerDate) continue
    const amt = roundBdt(Math.max(0, p.amount))
    if (p.direction === 'in' && (p.entityType === 'sale' || p.entityType === 'customer')) {
      cashSalesIn = roundBdt(cashSalesIn + amt)
    } else if (p.direction === 'out' && p.entityType === 'refund') {
      cashRefundsOut = roundBdt(cashRefundsOut + amt)
    } else if (p.direction === 'out' && (p.entityType === 'supplier' || p.entityType === 'purchase')) {
      cashSupplierPaymentsOut = roundBdt(cashSupplierPaymentsOut + amt)
    }
  }

  let cashExpensesOut = 0
  for (const e of params.expenses) {
    if (e.paymentMethod !== 'cash') continue
    if (e.expenseDate !== params.drawerDate) continue
    cashExpensesOut = roundBdt(cashExpensesOut + Math.max(0, e.amount))
  }

  const totalCashIn = roundBdt(cashSalesIn + manualCashIn)
  const totalCashOut = roundBdt(
    cashRefundsOut + cashExpensesOut + cashSupplierPaymentsOut + manualCashOut
  )
  const expectedClosingBalance = roundBdt(openingBalance + totalCashIn - totalCashOut)

  const variance =
    params.countedClosingBalance !== undefined
      ? roundBdt(params.countedClosingBalance - expectedClosingBalance)
      : undefined

  return {
    drawerDate: params.drawerDate,
    openingBalance,
    cashSalesIn,
    manualCashIn,
    cashRefundsOut,
    cashExpensesOut,
    cashSupplierPaymentsOut,
    manualCashOut,
    totalCashIn,
    totalCashOut,
    expectedClosingBalance,
    countedClosingBalance:
      params.countedClosingBalance !== undefined ? roundBdt(params.countedClosingBalance) : undefined,
    variance,
  }
}

export interface TrialBalanceRow {
  accountId: string
  code: string
  name: string
  type: AccountType
  debitTotal: number
  creditTotal: number
  debitBalance: number
  creditBalance: number
}

export interface TrialBalanceReport {
  rows: TrialBalanceRow[]
  totalDebitBalances: number
  totalCreditBalances: number
  isBalanced: boolean
  difference: number
}

/**
 * Computes the Double-Entry Trial Balance across all posted manual journal entries.
 * Because every posted journal enforces SUM(debit) === SUM(credit),
 * Total Debit Balances MUST strictly equal Total Credit Balances.
 */
export function calculateTrialBalance(params: {
  accounts: Account[]
  journalEntries: JournalEntry[]
}): TrialBalanceReport {
  const { accounts, journalEntries } = params
  const totals = new Map<string, { debit: number; credit: number }>()

  for (const acc of accounts) {
    totals.set(acc.id, { debit: 0, credit: 0 })
  }

  for (const entry of journalEntries) {
    for (const line of entry.lines) {
      const bucket = totals.get(line.accountId) ?? { debit: 0, credit: 0 }
      bucket.debit = roundBdt(bucket.debit + line.debit)
      bucket.credit = roundBdt(bucket.credit + line.credit)
      totals.set(line.accountId, bucket)
    }
  }

  const rows: TrialBalanceRow[] = []
  let totalDebitBalances = 0
  let totalCreditBalances = 0

  for (const acc of accounts) {
    const t = totals.get(acc.id) ?? { debit: 0, credit: 0 }
    if (t.debit === 0 && t.credit === 0) continue
    const net = roundBdt(t.debit - t.credit)
    const debitBalance = net > 0 ? net : 0
    const creditBalance = net < 0 ? Math.abs(net) : 0
    totalDebitBalances = roundBdt(totalDebitBalances + debitBalance)
    totalCreditBalances = roundBdt(totalCreditBalances + creditBalance)
    rows.push({
      accountId: acc.id,
      code: acc.code,
      name: acc.name,
      type: acc.type,
      debitTotal: t.debit,
      creditTotal: t.credit,
      debitBalance,
      creditBalance,
    })
  }

  rows.sort((a, b) => a.code.localeCompare(b.code))
  const difference = roundBdt(totalDebitBalances - totalCreditBalances)

  return {
    rows,
    totalDebitBalances,
    totalCreditBalances,
    isBalanced: Math.abs(difference) < 0.01,
    difference,
  }
}

export interface SimpleBalanceSheet {
  inventoryCostValue: number
  accountsReceivable: number
  fixedAssetsNetBookValue: number
  cashAndBankNet: number
  totalAssets: number
  accountsPayable: number
  vatPayable: number
  totalLiabilities: number
  netOperatingProfit: number
  impliedOwnerEquity: number
  totalLiabilitiesAndEquity: number
  isBalanced: boolean
}

/**
 * Generates the Store Balance Sheet (Assets = Liabilities + Equity) directly from
 * authoritative Pharmacy POS records (Batch Inventory TP Value, Customer Receivables,
 * Fixed Assets NBV, Cash/Bank net inflows, Supplier Payables, Net VAT Liability, and Net Profit).
 */
export function calculateSimpleBalanceSheet(params: {
  products: Product[]
  batches: Batch[]
  sales: Sale[]
  saleItems: SaleItem[]
  customers: Customer[]
  suppliers: Supplier[]
  payments: Payment[]
  expenses: Expense[]
  fixedAssets: FixedAsset[]
}): SimpleBalanceSheet {
  const valuation = calculateBatchInventoryValuation(params.batches, params.products)
  const inventoryCostValue = valuation.sellableCostValue

  const accountsReceivable = roundBdt(
    params.customers.reduce((sum, c) => sum + Math.max(0, c.outstandingBalance), 0)
  )
  const fixedAssetsNetBookValue = roundBdt(
    params.fixedAssets
      .filter((a) => a.status === 'active')
      .reduce((sum, a) => sum + Math.max(0, a.netBookValue), 0)
  )

  let cashAndBankNet = 0
  for (const p of params.payments) {
    if (p.direction === 'in') cashAndBankNet = roundBdt(cashAndBankNet + p.amount)
    else cashAndBankNet = roundBdt(cashAndBankNet - p.amount)
  }
  const totalExpensesOut = roundBdt(params.expenses.reduce((s, e) => s + e.amount, 0))
  cashAndBankNet = roundBdt(Math.max(0, cashAndBankNet - totalExpensesOut))

  const totalAssets = roundBdt(
    inventoryCostValue + accountsReceivable + fixedAssetsNetBookValue + cashAndBankNet
  )

  const accountsPayable = roundBdt(
    params.suppliers.reduce((sum, s) => sum + Math.max(0, s.outstandingDue), 0)
  )

  const profitAnalysis = calculateCommercialProfitAnalysis({
    sales: params.sales,
    saleItems: params.saleItems,
    products: params.products,
    expenses: params.expenses,
  })
  const vatPayable = roundBdt(Math.max(0, profitAnalysis.netVatLiability))
  const totalLiabilities = roundBdt(accountsPayable + vatPayable)

  const netOperatingProfit = profitAnalysis.netOperatingProfit
  const impliedOwnerEquity = roundBdt(totalAssets - totalLiabilities)
  const totalLiabilitiesAndEquity = roundBdt(totalLiabilities + impliedOwnerEquity)

  return {
    inventoryCostValue,
    accountsReceivable,
    fixedAssetsNetBookValue,
    cashAndBankNet,
    totalAssets,
    accountsPayable,
    vatPayable,
    totalLiabilities,
    netOperatingProfit,
    impliedOwnerEquity,
    totalLiabilitiesAndEquity,
    isBalanced: Math.abs(roundBdt(totalAssets - totalLiabilitiesAndEquity)) < 0.01,
  }
}

/* ============================================================================
 * STEP 12 — COMPANY (MANUFACTURER) PERFORMANCE BREAKDOWN
 * ========================================================================== */

export interface CompanyPerformanceRow {
  companyName: string
  distinctProducts: number
  netUnitsSold: number
  netSales: number
  cogs: number
  grossProfit: number
  grossMarginPct: number
  allocatedExpense: number
  estimatedNetProfit: number
}

/**
 * Aggregates real net sales volume, batch-level COGS, gross profit, margin %,
 * and transparent proportional allocated operating expenses & estimated net profit
 * by pharmaceutical manufacturing company (excluding cancelled invoices and returns).
 *
 * Proportional overhead allocation:
 *   Allocated Expense = Total Operating Expenses × (Company Net Sales / Total Net Sales)
 *   Estimated Net Profit = Company Gross Profit − Allocated Expense
 */
export function calculateCompanyPerformanceBreakdown(params: {
  sales: Sale[]
  saleItems: SaleItem[]
  products: Product[]
  expenses?: Expense[]
  dateFrom?: string
  dateTo?: string
}): CompanyPerformanceRow[] {
  const { sales, saleItems, products, expenses = [], dateFrom, dateTo } = params
  const productMap = new Map(products.map((p) => [p.id, p]))
  const validSales = new Map<string, Sale>()

  for (const s of sales) {
    if (s.status === 'cancelled') continue
    const localDate = toLocalDateKey(s.createdAt)
    if (dateFrom && localDate < dateFrom) continue
    if (dateTo && localDate > dateTo) continue
    validSales.set(s.id, s)
  }

  let totalOperatingExpenses = 0
  for (const e of expenses) {
    if (!isIsoInRange(e.expenseDate, dateFrom, dateTo)) continue
    totalOperatingExpenses = roundBdt(totalOperatingExpenses + Math.max(0, Number(e.amount) || 0))
  }

  const companyMap = new Map<
    string,
    {
      companyName: string
      productIds: Set<string>
      netUnitsSold: number
      netSales: number
      cogs: number
    }
  >()

  for (const si of saleItems) {
    const sale = validSales.get(si.saleId)
    if (!sale) continue
    const netQty = Math.max(0, si.quantity - (si.returnedQuantity || 0))
    if (netQty <= 0) continue

    const prod = productMap.get(si.productId)
    const companyName = (prod?.manufacturer || prod?.brand || 'Unassigned Company').trim()

    const grossLine = roundBdt(si.quantity * si.unitPrice)
    const lineAfterItemDisc = roundBdt(Math.max(0, grossLine - (si.discountAmount || 0)))
    const netRatio = si.quantity > 0 ? netQty / si.quantity : 0
    const invoiceDiscountShare =
      sale.subtotal > 0 ? roundBdt((lineAfterItemDisc / sale.subtotal) * sale.discountAmount) : 0
    const netLineSales = roundBdt(Math.max(0, (lineAfterItemDisc - invoiceDiscountShare) * netRatio))
    const netCogs = calculateSaleItemNetCogs(si)

    const entry = companyMap.get(companyName) ?? {
      companyName,
      productIds: new Set<string>(),
      netUnitsSold: 0,
      netSales: 0,
      cogs: 0,
    }
    entry.productIds.add(si.productId)
    entry.netUnitsSold += netQty
    entry.netSales = roundBdt(entry.netSales + netLineSales)
    entry.cogs = roundBdt(entry.cogs + netCogs)
    companyMap.set(companyName, entry)
  }

  const rows: CompanyPerformanceRow[] = Array.from(companyMap.values())
    .map((c) => {
      const grossProfit = roundBdt(c.netSales - c.cogs)
      const grossMarginPct = c.netSales > 0 ? roundBdt((grossProfit / c.netSales) * 100) : 0
      return {
        companyName: c.companyName,
        distinctProducts: c.productIds.size,
        netUnitsSold: c.netUnitsSold,
        netSales: c.netSales,
        cogs: c.cogs,
        grossProfit,
        grossMarginPct,
        allocatedExpense: 0,
        estimatedNetProfit: grossProfit,
      }
    })
    .sort((a, b) => b.netSales - a.netSales || b.grossProfit - a.grossProfit)

  const totalNetSales = roundBdt(rows.reduce((sum, r) => sum + r.netSales, 0))
  if (rows.length > 0 && totalNetSales > 0 && totalOperatingExpenses > 0) {
    let allocatedSum = 0
    for (const r of rows) {
      const share = r.netSales > 0 ? r.netSales / totalNetSales : 0
      r.allocatedExpense = roundBdt(totalOperatingExpenses * share)
      allocatedSum = roundBdt(allocatedSum + r.allocatedExpense)
    }
    const roundingResidual = roundBdt(totalOperatingExpenses - allocatedSum)
    if (roundingResidual !== 0) {
      rows[0].allocatedExpense = roundBdt(rows[0].allocatedExpense + roundingResidual)
    }
    for (const r of rows) {
      r.estimatedNetProfit = roundBdt(r.grossProfit - r.allocatedExpense)
    }
  }

  return rows
}

