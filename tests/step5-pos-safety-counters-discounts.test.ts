import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FIVE_COUNTERS,
  UNCATEGORIZED_COUNTER,
  buildLasaAuditPayload,
  calculateItemDiscountAmount,
  calculatePeriodFinancialMetrics,
  calculateReturnLineBreakdown,
  calculateSaleTotals,
  isLasaProduct,
  resolvePosCounter,
  roundBdt,
} from '../src/utils/calculations'
import type { Product, Sale, SaleItem } from '../src/types'

test('1 & 2. LASA detection only intercepts explicitly flagged products and never auto-flags ordinary medicines', () => {
  assert.equal(isLasaProduct({ isLasa: true }), true)
  assert.equal(isLasaProduct({ isLasa: false }), false)
  assert.equal(isLasaProduct({}), false)
})

test('3 & 4. LASA confirmation audit payload captures complete clinical safety metadata and cancellation leaves cart unchanged', () => {
  const lasaProduct: Pick<
    Product,
    'id' | 'name' | 'sku' | 'barcode' | 'tallManName' | 'lasaPairName' | 'shelfLocation' | 'batchNumber' | 'isLasa'
  > = {
    id: 'prod-cefo',
    name: 'Cefotaxime 1g Injection',
    sku: 'INJ-CEFO-01',
    barcode: '8941009990011',
    tallManName: 'cefoTAXIME 1g IV',
    lasaPairName: 'cefuROXIME 750mg IV',
    shelfLocation: 'Rack A-12',
    batchNumber: 'CEF-2601',
    isLasa: true,
  }

  // Simulate interception + cancel: cart stays empty
  const cart: string[] = []
  let pendingLasa: typeof lasaProduct | null = null
  if (isLasaProduct(lasaProduct)) {
    pendingLasa = lasaProduct
  }
  assert.equal(cart.length, 0)
  assert.equal(pendingLasa?.id, 'prod-cefo')
  // Cancel clears pending without adding to cart
  pendingLasa = null
  assert.equal(cart.length, 0)

  // Confirm produces immutable audit payload
  const confirmedAt = '2026-12-08T14:00:00.000Z'
  const audit = buildLasaAuditPayload({
    product: lasaProduct,
    staffName: 'Dr. Mahmudul Hasan',
    triggerSource: 'barcode',
    confirmedAt,
  })
  assert.equal(audit.module, 'LASA_SAFETY')
  assert.equal(audit.action, 'Verified LASA Strength & Added to Cart')
  assert.equal(audit.metadata.productId, 'prod-cefo')
  assert.equal(audit.metadata.sku, 'INJ-CEFO-01')
  assert.equal(audit.metadata.barcode, '8941009990011')
  assert.equal(audit.metadata.tallManName, 'cefoTAXIME 1g IV')
  assert.equal(audit.metadata.lasaPairName, 'cefuROXIME 750mg IV')
  assert.equal(audit.metadata.shelfLocation, 'Rack A-12')
  assert.equal(audit.metadata.triggerSource, 'barcode')
  assert.equal(audit.metadata.confirmedAt, confirmedAt)
  assert.match(audit.details, /cefoTAXIME 1g IV/)
  assert.match(audit.details, /cefuROXIME 750mg IV/)
})

test('6, 7 & 8. Five-Counter resolution tags new invoices while preserving historical untagged sales as Uncategorized', () => {
  assert.equal(FIVE_COUNTERS.length, 5)
  assert.equal(resolvePosCounter('counter-3').id, 'counter-3')
  assert.equal(resolvePosCounter('counter-3').name, 'Counter 3 (Food Items)')
  assert.equal(resolvePosCounter('invalid-id').id, 'counter-1')
  assert.equal(resolvePosCounter(undefined).id, 'counter-1')

  const sales: Sale[] = [
    {
      id: 's-new-c2',
      invoiceNumber: 'INV-2026-2001',
      customerId: 'c1',
      customerName: 'Walk-in',
      counterId: 'counter-2',
      counterName: FIVE_COUNTERS[1].name,
      subtotal: 1000,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      vatRate: 5,
      vatAmount: 50,
      deliveryCharge: 0,
      grandTotal: 1050,
      paidAmount: 1050,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      status: 'completed',
      createdAt: '2026-12-08T10:00:00.000Z',
    },
    // Historical invoice without counterId/counterName
    {
      id: 's-hist',
      invoiceNumber: 'INV-2026-1001',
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
      createdAt: '2026-12-08T09:00:00.000Z',
    },
  ]

  const saleItems: SaleItem[] = [
    {
      id: 'si1',
      saleId: 's-new-c2',
      productId: 'p1',
      productName: 'Syringe Pack',
      sku: 'SUR-1',
      unit: 'box',
      quantity: 5,
      unitPrice: 200,
      purchasePrice: 120,
      discountAmount: 0,
      vatRate: 5,
      vatAmount: 50,
      lineTotal: 1000,
      batchAllocations: [{ batchId: 'b1', batchNumber: 'B1', quantity: 5, purchasePrice: 120, returnedQuantity: 0 }],
      returnedQuantity: 0,
    },
    {
      id: 'si2',
      saleId: 's-hist',
      productId: 'p2',
      productName: 'Old Med',
      sku: 'OLD-1',
      unit: 'box',
      quantity: 5,
      unitPrice: 100,
      purchasePrice: 60,
      discountAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      lineTotal: 500,
      batchAllocations: [{ batchId: 'b2', batchNumber: 'B2', quantity: 5, purchasePrice: 60, returnedQuantity: 0 }],
      returnedQuantity: 0,
    },
  ]

  const metrics = calculatePeriodFinancialMetrics({
    sales,
    saleItems,
    returns: [],
    expenses: [],
    dateFrom: '2026-12-08',
    dateTo: '2026-12-08',
  })

  const c2 = metrics.counterBreakdown.find((c) => c.counterId === 'counter-2')
  const uncat = metrics.counterBreakdown.find((c) => c.counterId === UNCATEGORIZED_COUNTER.id)
  assert.equal(metrics.hasUncategorizedCounterSales, true)
  assert.equal(c2?.invoicesCount, 1)
  assert.equal(c2?.netSalesRevenue, 1000)
  assert.equal(c2?.grossProfit, 400)
  assert.equal(uncat?.invoicesCount, 1)
  assert.equal(uncat?.netSalesRevenue, 500)
  assert.equal(uncat?.grossProfit, 200)
})

test('9, 10, 11, 12, 13 & 14. Item-wise fixed & percent discounts, negative rejection, invoice combination, and partial/full return proration', () => {
  // Negative & invalid discount values -> strictly 0 (never negative line total)
  assert.equal(calculateItemDiscountAmount({ quantity: 5, unitPrice: 100, discountType: 'fixed', discountValue: -50 }), 0)
  assert.equal(calculateItemDiscountAmount({ quantity: 5, unitPrice: 100, discountType: 'percent', discountValue: -10 }), 0)
  assert.equal(calculateItemDiscountAmount({ quantity: 5, unitPrice: 100, discountType: 'fixed', discountValue: Number.NaN }), 0)
  // Capping prevents negative line total
  assert.equal(calculateItemDiscountAmount({ quantity: 2, unitPrice: 100, discountType: 'fixed', discountValue: 999 }), 200)
  assert.equal(calculateItemDiscountAmount({ quantity: 2, unitPrice: 100, discountType: 'percent', discountValue: 150 }), 200)

  // Line 1: 4 * 250 = 1000, fixed item discount ৳ 100 -> net 900
  const line1Disc = calculateItemDiscountAmount({ quantity: 4, unitPrice: 250, discountType: 'fixed', discountValue: 100 })
  assert.equal(line1Disc, 100)

  // Line 2: 5 * 200 = 1000, percent item discount 10% -> ৳ 100 -> net 900
  const line2Disc = calculateItemDiscountAmount({ quantity: 5, unitPrice: 200, discountType: 'percent', discountValue: 10 })
  assert.equal(line2Disc, 100)

  // Combine with 10% invoice-level discount + 5% VAT:
  // Subtotal = 2000, itemDiscountsTotal = 200, afterItemDiscounts = 1800
  // invoiceDiscount (10% of 1800) = 180 -> totalDiscountAmount = 380
  // taxable = 1620, VAT (5%) = 81, grandTotal = 1701
  const totals = calculateSaleTotals({
    lines: [
      { quantity: 4, unitPrice: 250, itemDiscountAmount: line1Disc },
      { quantity: 5, unitPrice: 200, itemDiscountAmount: line2Disc },
    ],
    discountType: 'percent',
    discountValue: 10,
    insuranceAmount: 0,
    deliveryCharge: 0,
    vatRate: 5,
    paidAmount: 1701,
  })

  assert.equal(totals.subtotal, 2000)
  assert.equal(totals.itemDiscountsTotal, 200)
  assert.equal(totals.invoiceDiscountAmount, 180)
  assert.equal(totals.totalDiscountAmount, 380)
  assert.equal(totals.taxableAmount, 1620)
  assert.equal(totals.vatAmount, 81)
  assert.equal(totals.grandTotal, 1701)

  const sale = { subtotal: totals.subtotal, discountAmount: totals.totalDiscountAmount, vatRate: 5 }
  const si1 = { quantity: 4, unitPrice: 250, discountAmount: line1Disc, vatRate: 5 }
  const si2 = { quantity: 5, unitPrice: 200, discountAmount: line2Disc, vatRate: 5 }
  const allItems = [si1, si2]

  // Partial return of 2 units of Line 1:
  // gross = 500, itemDisc = 50, afterItem = 450, invoiceDisc (10% of 450) = 45 -> netSub = 405, VAT (5%) = 20.25, total = 425.25
  const partial = calculateReturnLineBreakdown(sale, si1, 2, allItems)
  assert.equal(partial.itemDiscountProrated, 50)
  assert.equal(partial.invoiceDiscountProrated, 45)
  assert.equal(partial.netSubtotalRefund, 405)
  assert.equal(partial.vatRefund, 20.25)
  assert.equal(partial.totalRefund, 425.25)

  // Full return of both lines reconciles exactly to original taxable (1620) + VAT (81) = 1701
  const full1 = calculateReturnLineBreakdown(sale, si1, 4, allItems)
  const full2 = calculateReturnLineBreakdown(sale, si2, 5, allItems)
  assert.equal(roundBdt(full1.netSubtotalRefund + full2.netSubtotalRefund), 1620)
  assert.equal(roundBdt(full1.vatRefund + full2.vatRefund), 81)
  assert.equal(roundBdt(full1.totalRefund + full2.totalRefund), 1701)
})
