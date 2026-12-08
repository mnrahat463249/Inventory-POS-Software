import test from 'node:test'
import assert from 'node:assert/strict'
import { addDays, format, subDays, subMonths } from 'date-fns'
import {
  FIVE_COUNTERS,
  UNCATEGORIZED_COUNTER,
  calculateBatchInventoryValuation,
  calculateMonthlyFinancialSeries,
  calculatePeriodFinancialMetrics,
  calculateReturnLineBreakdown,
  calculateSaleItemNetCogs,
  calculateSaleTotals,
  calculateWeightedBatchUnitCost,
  computeMultiBatchRestockPlan,
  roundBdt,
} from '../src/utils/calculations'
import type { Batch, Expense, Product, ReturnRecord, Sale, SaleItem } from '../src/types'

function isoDaysOffset(days: number): string {
  const d = days >= 0 ? addDays(new Date(), days) : subDays(new Date(), Math.abs(days))
  return format(d, 'yyyy-MM-dd')
}

test('roundBdt handles floating-point edge cases and signs accurately', () => {
  assert.equal(roundBdt(0.1 + 0.2), 0.3)
  assert.equal(roundBdt(1.005), 1.01)
  assert.equal(roundBdt(-1.005), -1.01)
  assert.equal(roundBdt(0), 0)
  assert.equal(roundBdt(-0), 0)
  assert.equal(roundBdt(Number.NaN), 0)
  assert.equal(roundBdt(Number.POSITIVE_INFINITY), 0)
})

test('calculateSaleTotals computes item discounts, invoice discount, insurance, VAT, delivery, and due/change', () => {
  // Line 1: 10 * 100 = 1000, item discount 100 -> 900
  // Line 2: 2 * 250 = 500, item discount 0 -> 500
  // Subtotal = 1500, itemDiscountsTotal = 100, afterItemDiscounts = 1400
  // Invoice discount 10% of 1400 = 140 -> totalDiscountAmount = 240, afterAllDiscounts = 1260
  // Insurance = 60 -> taxableAmount = 1200
  // VAT 5% of 1200 = 60, delivery = 40 -> grandTotal = 1300
  const totals = calculateSaleTotals({
    lines: [
      { quantity: 10, unitPrice: 100, itemDiscountAmount: 100 },
      { quantity: 2, unitPrice: 250, itemDiscountAmount: 0 },
    ],
    discountType: 'percent',
    discountValue: 10,
    insuranceAmount: 60,
    deliveryCharge: 40,
    vatRate: 5,
    paidAmount: 1500,
  })

  assert.equal(totals.subtotal, 1500)
  assert.equal(totals.itemDiscountsTotal, 100)
  assert.equal(totals.invoiceDiscountAmount, 140)
  assert.equal(totals.totalDiscountAmount, 240)
  assert.equal(totals.taxableAmount, 1200)
  assert.equal(totals.vatAmount, 60)
  assert.equal(totals.grandTotal, 1300)
  assert.equal(totals.effectivePaid, 1300)
  assert.equal(totals.dueAmount, 0)
  assert.equal(totals.changeAmount, 200)
})

test('Batch-level COGS preserves per-batch purchasePrice across multiple batches and returns', () => {
  const allocations = [
    { batchId: 'b1', batchNumber: 'B-OLD', quantity: 10, purchasePrice: 50, sellingPrice: 100, returnedQuantity: 0 },
    { batchId: 'b2', batchNumber: 'B-NEW', quantity: 5, purchasePrice: 80, sellingPrice: 100, returnedQuantity: 0 },
  ]
  // (10*50 + 5*80) / 15 = 900 / 15 = 60
  assert.equal(calculateWeightedBatchUnitCost(allocations, 999), 60)

  const item: SaleItem = {
    id: 'si-1',
    saleId: 'sale-1',
    productId: 'p-1',
    productName: 'Napa Extra',
    sku: 'NAPA-01',
    unit: 'Box',
    quantity: 15,
    unitPrice: 100,
    purchasePrice: 60,
    discountAmount: 0,
    vatRate: 0,
    vatAmount: 0,
    lineTotal: 1500,
    batchAllocations: allocations,
    returnedQuantity: 0,
  }
  assert.equal(calculateSaleItemNetCogs(item), 900)

  // Return 4 units -> reverse-FEFO restores 4 units to B-NEW (cost 80 each), leaving 10@50 + 1@80 = 580
  const restockPlan = computeMultiBatchRestockPlan(item.batchAllocations, 4)
  const updatedItem: SaleItem = {
    ...item,
    returnedQuantity: 4,
    batchAllocations: restockPlan.updatedAllocations,
  }
  assert.equal(calculateSaleItemNetCogs(updatedItem), 580)
})

test('calculateReturnLineBreakdown prorates item & invoice discounts and refundable VAT without double-counting', () => {
  // Sale with Line 1 (10@100, itemDisc=100 -> 900) + Line 2 (5@200, itemDisc=0 -> 1000)
  // subtotal = 2000, afterItemDisc = 1900, invoiceDisc 10% = 190 -> sale.discountAmount = 290
  // VAT = 5%
  const sale = { subtotal: 2000, discountAmount: 290, vatRate: 5 }
  const line1 = { quantity: 10, unitPrice: 100, discountAmount: 100, vatRate: 5 }
  const line2 = { quantity: 5, unitPrice: 200, discountAmount: 0, vatRate: 5 }
  const allItems = [line1, line2]

  // Partial return: 5 units of Line 1
  // gross = 500, itemDisc = 50, afterItem = 450, invoiceDisc (10% of 450) = 45 -> netSub = 405
  // VAT (5% of 405) = 20.25 -> totalRefund = 425.25
  const partial = calculateReturnLineBreakdown(sale, line1, 5, allItems)
  assert.equal(partial.grossLineAmount, 500)
  assert.equal(partial.itemDiscountProrated, 50)
  assert.equal(partial.invoiceDiscountProrated, 45)
  assert.equal(partial.totalDiscountProrated, 95)
  assert.equal(partial.netSubtotalRefund, 405)
  assert.equal(partial.vatRefund, 20.25)
  assert.equal(partial.totalRefund, 425.25)

  // Full return of both lines must equal original net subtotal (1710) + original VAT (85.50) = 1795.50
  const full1 = calculateReturnLineBreakdown(sale, line1, 10, allItems)
  const full2 = calculateReturnLineBreakdown(sale, line2, 5, allItems)
  assert.equal(roundBdt(full1.netSubtotalRefund + full2.netSubtotalRefund), 1710)
  assert.equal(roundBdt(full1.vatRefund + full2.vatRefund), 85.5)
  assert.equal(roundBdt(full1.totalRefund + full2.totalRefund), 1795.5)
})

test('computeMultiBatchRestockPlan restores across multiple FEFO batches without exceeding sold caps', () => {
  const initialAllocations = [
    { batchId: 'b1', batchNumber: 'BATCH-1', quantity: 10, purchasePrice: 40, returnedQuantity: 0 },
    { batchId: 'b2', batchNumber: 'BATCH-2', quantity: 6, purchasePrice: 55, returnedQuantity: 0 },
  ]

  // 1st partial return: 4 units -> all 4 go back to BATCH-2
  const plan1 = computeMultiBatchRestockPlan(initialAllocations, 4)
  assert.deepEqual(plan1.restocks, [
    { batchId: 'b2', batchNumber: 'BATCH-2', quantity: 4, purchasePrice: 55 },
  ])
  assert.equal(plan1.updatedAllocations[0].returnedQuantity, 0)
  assert.equal(plan1.updatedAllocations[1].returnedQuantity, 4)

  // 2nd partial return: 5 units -> remaining 2 to BATCH-2, then 3 to BATCH-1
  const plan2 = computeMultiBatchRestockPlan(plan1.updatedAllocations, 5)
  assert.deepEqual(plan2.restocks, [
    { batchId: 'b2', batchNumber: 'BATCH-2', quantity: 2, purchasePrice: 55 },
    { batchId: 'b1', batchNumber: 'BATCH-1', quantity: 3, purchasePrice: 40 },
  ])
  assert.equal(plan2.updatedAllocations[0].returnedQuantity, 3)
  assert.equal(plan2.updatedAllocations[1].returnedQuantity, 6)

  // 3rd return requesting 20 units (exceeds remaining 7) -> strictly capped at remaining 7 in BATCH-1
  const plan3 = computeMultiBatchRestockPlan(plan2.updatedAllocations, 20)
  assert.deepEqual(plan3.restocks, [
    { batchId: 'b1', batchNumber: 'BATCH-1', quantity: 7, purchasePrice: 40 },
  ])
  assert.equal(plan3.updatedAllocations[0].returnedQuantity, 10)
  assert.equal(plan3.updatedAllocations[1].returnedQuantity, 6)
})

test('calculateBatchInventoryValuation excludes expired, damaged, inactive, and service stock from sellable value', () => {
  const products: Product[] = [
    {
      id: 'p1',
      name: 'Active Med',
      sku: 'MED-1',
      categoryId: 'c1',
      brandId: 'br1',
      unit: 'Box',
      purchasePrice: 999, // intentionally differs from batch cost to prove batch-level valuation is used
      sellingPrice: 999,
      stock: 15,
      minStock: 20, // low stock (15 <= 20)
      isService: false,
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    {
      id: 'p2',
      name: 'Out Of Stock Med',
      sku: 'MED-2',
      categoryId: 'c1',
      brandId: 'br1',
      unit: 'Box',
      purchasePrice: 50,
      sellingPrice: 80,
      stock: 0,
      minStock: 10,
      isService: false,
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    {
      id: 'p3',
      name: 'BP Check Service',
      sku: 'SRV-1',
      categoryId: 'c1',
      brandId: 'br1',
      unit: 'Service',
      purchasePrice: 0,
      sellingPrice: 100,
      stock: 0,
      minStock: 0,
      isService: true,
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]

  const batches: Batch[] = [
    // Active healthy batch: 10 * 50 = 500 cost, 10 * 80 = 800 retail
    {
      id: 'b1',
      productId: 'p1',
      batchNumber: 'B1',
      expiryDate: isoDaysOffset(200),
      quantity: 10,
      initialQuantity: 10,
      purchasePrice: 50,
      sellingPrice: 80,
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    // Active expiring-soon batch: 5 * 60 = 300 cost, 5 * 90 = 450 retail
    {
      id: 'b2',
      productId: 'p1',
      batchNumber: 'B2',
      expiryDate: isoDaysOffset(30),
      quantity: 5,
      initialQuantity: 5,
      purchasePrice: 60,
      sellingPrice: 90,
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    // Expired batch: 4 * 45 = 180 expiredCostValue
    {
      id: 'b3',
      productId: 'p1',
      batchNumber: 'B3-EXP',
      expiryDate: isoDaysOffset(-10),
      quantity: 4,
      initialQuantity: 4,
      purchasePrice: 45,
      sellingPrice: 80,
      status: 'active', // even if status wasn't flipped yet, expiryDate catches it!
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    // Damaged batch: 3 * 50 = 150 damagedCostValue
    {
      id: 'b4',
      productId: 'p1',
      batchNumber: 'B4-DMG',
      expiryDate: isoDaysOffset(150),
      quantity: 3,
      initialQuantity: 3,
      purchasePrice: 50,
      sellingPrice: 80,
      status: 'damaged',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]

  const val = calculateBatchInventoryValuation(batches, products, 90)
  assert.equal(val.sellableCostValue, 800)
  assert.equal(val.sellableRetailValue, 1250)
  assert.equal(val.sellableUnits, 15)
  assert.equal(val.expiredCostValue, 180)
  assert.equal(val.expiredUnits, 4)
  assert.equal(val.expiredBatchCount, 1)
  assert.equal(val.damagedCostValue, 150)
  assert.equal(val.expiringSoonBatchCount, 1)
  assert.equal(val.lowStockProductCount, 1)
  assert.equal(val.outOfStockProductCount, 1)
  assert.equal(val.totalActivePhysicalProducts, 2)
})

test('calculatePeriodFinancialMetrics & calculateMonthlyFinancialSeries compute real profit without 0.28 fabrication or range mixing', () => {
  const thisMonthDate = format(new Date(), 'yyyy-MM-10')
  const prevMonthDate = format(subMonths(new Date(), 1), 'yyyy-MM-10')

  const sales: Sale[] = [
    // Current month sale on Counter 1: subtotal 1000, discount 100 -> ex-VAT 900, VAT 45 (5%), grandTotal 945
    {
      id: 's1',
      invoiceNumber: 'INV-2026-0001',
      customerId: 'c1',
      customerName: 'Walk-in',
      counterId: 'counter-1',
      counterName: FIVE_COUNTERS[0].name,
      subtotal: 1000,
      discountType: 'fixed',
      discountValue: 100,
      discountAmount: 100,
      insuranceAmount: 0,
      vatRate: 5,
      vatAmount: 45,
      deliveryCharge: 0,
      grandTotal: 945,
      paidAmount: 945,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      status: 'partial_return',
      createdAt: `${thisMonthDate}T10:00:00.000Z`,
    },
    // Current month historical/untagged sale (no counterId): subtotal 500, disc 0, VAT 0 -> 500
    {
      id: 's2',
      invoiceNumber: 'INV-2026-0002',
      customerId: 'c1',
      customerName: 'Walk-in',
      subtotal: 500,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      deliveryCharge: 0,
      grandTotal: 500,
      paidAmount: 500,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      status: 'completed',
      createdAt: `${thisMonthDate}T12:00:00.000Z`,
    },
    // Cancelled sale in current month -> MUST be excluded
    {
      id: 's-cancel',
      invoiceNumber: 'INV-2026-0003',
      customerId: 'c1',
      customerName: 'Cancelled',
      subtotal: 9999,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      deliveryCharge: 0,
      grandTotal: 9999,
      paidAmount: 0,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'unpaid',
      status: 'cancelled',
      createdAt: `${thisMonthDate}T13:00:00.000Z`,
    },
    // Previous month sale: subtotal 2000, disc 0, VAT 0 -> 2000
    {
      id: 's-prev',
      invoiceNumber: 'INV-2026-0000',
      customerId: 'c1',
      customerName: 'Prev Month',
      counterId: 'counter-2',
      counterName: FIVE_COUNTERS[1].name,
      subtotal: 2000,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      deliveryCharge: 0,
      grandTotal: 2000,
      paidAmount: 2000,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      status: 'completed',
      createdAt: `${prevMonthDate}T09:00:00.000Z`,
    },
  ]

  const saleItems: SaleItem[] = [
    // s1: 10 units @ 100 (cost 60 each), 2 returned -> netQty = 8, netCOGS = 480
    {
      id: 'si1',
      saleId: 's1',
      productId: 'p1',
      productName: 'Med A',
      sku: 'A1',
      unit: 'Box',
      quantity: 10,
      unitPrice: 100,
      purchasePrice: 60,
      discountAmount: 0,
      vatRate: 5,
      vatAmount: 45,
      lineTotal: 1000,
      batchAllocations: [
        { batchId: 'b1', batchNumber: 'B1', quantity: 10, purchasePrice: 60, returnedQuantity: 2 },
      ],
      returnedQuantity: 2,
    },
    // s2: 5 units @ 100 (cost 70 each) -> netQty = 5, netCOGS = 350
    {
      id: 'si2',
      saleId: 's2',
      productId: 'p2',
      productName: 'Med B',
      sku: 'B1',
      unit: 'Box',
      quantity: 5,
      unitPrice: 100,
      purchasePrice: 70,
      discountAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      lineTotal: 500,
      batchAllocations: [
        { batchId: 'b2', batchNumber: 'B2', quantity: 5, purchasePrice: 70, returnedQuantity: 0 },
      ],
      returnedQuantity: 0,
    },
    // s-prev: 20 units @ 100 (cost 50 each) -> netQty = 20, netCOGS = 1000
    {
      id: 'si-prev',
      saleId: 's-prev',
      productId: 'p1',
      productName: 'Med A',
      sku: 'A1',
      unit: 'Box',
      quantity: 20,
      unitPrice: 100,
      purchasePrice: 50,
      discountAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      lineTotal: 2000,
      batchAllocations: [
        { batchId: 'b1', batchNumber: 'B1', quantity: 20, purchasePrice: 50, returnedQuantity: 0 },
      ],
      returnedQuantity: 0,
    },
  ]

  // Return of 2 units from s1: gross 200, prorated 10% disc = 20 -> returnSubtotal = 180, returnVat (5%) = 9, total = 189
  const returns: ReturnRecord[] = [
    {
      id: 'r1',
      returnNumber: 'SRT-2026-0001',
      returnType: 'sale_return',
      referenceId: 's1',
      referenceNo: 'INV-2026-0001',
      partyId: 'c1',
      partyName: 'Walk-in',
      items: [],
      subtotalAmount: 180,
      vatAmount: 9,
      discountProrated: 20,
      totalAmount: 189,
      refundMethod: 'cash',
      reason: 'Customer returned 2 units',
      processedBy: 'Admin',
      createdAt: `${thisMonthDate}T11:00:00.000Z`,
    },
  ]

  const expenses: Expense[] = [
    {
      id: 'e1',
      title: 'Electricity Bill',
      category: 'Utilities',
      amount: 150,
      paymentMethod: 'cash',
      expenseDate: thisMonthDate,
      recordedBy: 'Admin',
      createdAt: `${thisMonthDate}T15:00:00.000Z`,
    },
    {
      id: 'e-prev',
      title: 'Prev Month Rent',
      category: 'Rent',
      amount: 300,
      paymentMethod: 'bank',
      expenseDate: prevMonthDate,
      recordedBy: 'Admin',
      createdAt: `${prevMonthDate}T15:00:00.000Z`,
    },
  ]

  // Test current-month window ONLY
  const monthStart = format(new Date(), 'yyyy-MM-01')
  const monthEnd = format(new Date(), 'yyyy-MM-31')
  const metrics = calculatePeriodFinancialMetrics({
    sales,
    saleItems,
    returns,
    expenses,
    dateFrom: monthStart,
    dateTo: monthEnd,
  })

  assert.equal(metrics.invoicesCount, 2) // s1 + s2 (cancelled excluded, prev month excluded)
  assert.equal(metrics.totalItemsTraded, 2) // p1 & p2
  assert.equal(metrics.totalQuantitySold, 13) // 8 + 5
  assert.equal(metrics.grossSalesBeforeReturns, 1400) // 900 + 500
  assert.equal(metrics.returnSubtotal, 180)
  assert.equal(metrics.netSalesRevenue, 1220) // 1400 - 180
  assert.equal(metrics.netTradePriceCost, 830) // 480 + 350
  assert.equal(metrics.grossProfit, 390) // 1220 - 830 (NOT 1220 * 0.28 = 341.60!)
  assert.equal(metrics.operatingExpenses, 150)
  assert.equal(metrics.netProfit, 240) // 390 - 150
  assert.equal(metrics.salesVat, 45)
  assert.equal(metrics.returnVat, 9)
  assert.equal(metrics.netVatPayable, 36)
  assert.equal(metrics.grossProfitMargin, roundBdt((390 / 1220) * 100))
  assert.equal(metrics.netProfitMargin, roundBdt((240 / 1220) * 100))

  // Verify 5 counters + honest Uncategorized bucket
  assert.equal(metrics.hasUncategorizedCounterSales, true)
  const c1 = metrics.counterBreakdown.find((c) => c.counterId === 'counter-1')
  const c2 = metrics.counterBreakdown.find((c) => c.counterId === 'counter-2')
  const uncat = metrics.counterBreakdown.find((c) => c.counterId === UNCATEGORIZED_COUNTER.id)
  assert.equal(c1?.netSalesRevenue, 720) // 900 - 180 return
  assert.equal(c1?.grossProfit, 240) // 720 - 480
  assert.equal(c2?.netSalesRevenue, 0) // prev month sale must not leak into this month!
  assert.equal(uncat?.netSalesRevenue, 500)
  assert.equal(uncat?.grossProfit, 150) // 500 - 350

  // Verify monthly series separates current month and previous month cleanly
  const series = calculateMonthlyFinancialSeries({
    sales,
    saleItems,
    returns,
    expenses,
    monthsCount: 2,
  })
  assert.equal(series.length, 2)
  const [prevPt, currPt] = series
  assert.equal(prevPt.netSales, 2000)
  assert.equal(prevPt.grossProfit, 1000) // 2000 - 1000
  assert.equal(prevPt.netProfit, 700) // 1000 - 300
  assert.equal(currPt.netSales, 1220)
  assert.equal(currPt.grossProfit, 390)
  assert.equal(currPt.netProfit, 240)
})
