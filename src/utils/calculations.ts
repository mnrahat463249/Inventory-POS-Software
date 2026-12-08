import { format, startOfMonth, subMonths } from 'date-fns'
import { isExpiredDate, isExpiringSoonDate } from './date'
import type {
  Batch,
  BatchAllocation,
  Expense,
  Product,
  ReturnRecord,
  Sale,
  SaleItem,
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
  returnQuantity: number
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

  // Invoice-level discount is the portion of sale.discountAmount not already accounted for by item discounts
  const invoiceDiscountRatio =
    sale.subtotal > 0 ? Math.min(1, Math.max(0, (sale.discountAmount || 0) / sale.subtotal)) : 0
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

function isIsoInRange(iso: string, dateFrom?: string, dateTo?: string): boolean {
  const day = iso.slice(0, 10)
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
}): PeriodFinancialMetrics {
  const { sales, saleItems, returns, expenses, dateFrom, dateTo } = params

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

  // Build 5-counter breakdown + explicit Uncategorized bucket for historical sales without counterId
  const counterMap = new Map<string, CounterBreakdownRow>()
  for (const c of FIVE_COUNTERS) {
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
    const bucket = s.counterId && counterMap.has(s.counterId) ? counterMap.get(s.counterId)! : uncategorizedRow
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

