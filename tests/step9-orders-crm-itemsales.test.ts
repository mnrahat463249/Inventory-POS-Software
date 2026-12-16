import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildItemSalesVelocityAudit,
  calculateCustomerBuyingBehavior,
  calculateLoyaltyPointsEarned,
  calculateLoyaltyPointsToReverse,
  calculateOrderTotals,
  formatNextOrderNumber,
} from '../src/utils/calculations'
import type { Batch, Customer, Product, Sale, SaleItem } from '../src/types'

test('1. Orders: monotonic ORD-YYYY-XXXX numbering and exact order totals with discount & advance capping', () => {
  const seq = formatNextOrderNumber(2026, 3, ['ORD-2026-0001', 'ORD-2026-0007'])
  assert.equal(seq.orderNumber, 'ORD-2026-0008')
  assert.equal(seq.nextSeq, 8)

  const totals = calculateOrderTotals({
    items: [
      { quantity: 10, unitPrice: 120 },
      { quantity: 5, unitPrice: 60 },
    ],
    discountAmount: 100,
    advancePaid: 500,
  })
  assert.equal(totals.itemsCount, 15)
  assert.equal(totals.subtotal, 1500)
  assert.equal(totals.discountAmount, 100)
  assert.equal(totals.grandTotal, 1400)
  assert.equal(totals.advancePaid, 500)
  assert.equal(totals.balanceDue, 900)

  // Over-advance and over-discount are safely capped
  const capped = calculateOrderTotals({
    items: [{ quantity: 2, unitPrice: 100 }],
    discountAmount: 500,
    advancePaid: 500,
  })
  assert.equal(capped.grandTotal, 0)
  assert.equal(capped.advancePaid, 0)
  assert.equal(capped.balanceDue, 0)
})

test('2. Customer Loyalty Points calculation enforces floor per 100 BDT and rejects negatives', () => {
  assert.equal(calculateLoyaltyPointsEarned(540), 5)
  assert.equal(calculateLoyaltyPointsEarned(99.99), 0)
  assert.equal(calculateLoyaltyPointsEarned(0), 0)
  assert.equal(calculateLoyaltyPointsEarned(-250), 0)
  assert.equal(calculateLoyaltyPointsEarned(1250, 50), 25)
})

test('3. Customer Buying Behavior computes 6-month net spending, excludes cancelled/returned amounts, and flags recurring Rx refills', () => {
  const customer: Customer = {
    id: 'cust-1',
    customerCode: 'CUS-0001',
    name: 'Rahim Uddin',
    phone: '01711111111',
    customerType: 'regular',
    openingBalance: 0,
    outstandingBalance: 0,
    totalPurchases: 2000,
    totalOrders: 2,
    loyaltyPoints: 45,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  }

  const sales: Sale[] = [
    {
      id: 's1',
      invoiceNumber: 'INV-1',
      customerId: 'cust-1',
      customerName: 'Rahim Uddin',
      itemsCount: 2,
      subtotal: 1000,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      deliveryCharge: 0,
      vatRate: 0,
      vatAmount: 0,
      grandTotal: 1000,
      paidAmount: 1000,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      status: 'completed',
      cashierId: 'st-1',
      cashierName: 'Admin',
      createdAt: '2026-10-05T10:00:00.000Z',
    },
    {
      id: 's2',
      invoiceNumber: 'INV-2',
      customerId: 'cust-1',
      customerName: 'Rahim Uddin',
      itemsCount: 2,
      subtotal: 1200,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      deliveryCharge: 0,
      vatRate: 0,
      vatAmount: 0,
      grandTotal: 1200,
      returnedTotal: 200,
      paidAmount: 1200,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      status: 'partial_return',
      cashierId: 'st-1',
      cashierName: 'Admin',
      createdAt: '2026-11-05T10:00:00.000Z', // 35 days before 2026-12-10 -> triggers recurring refill alert (>=25d)
    },
    {
      id: 's-cancelled',
      invoiceNumber: 'INV-3',
      customerId: 'cust-1',
      customerName: 'Rahim Uddin',
      itemsCount: 1,
      subtotal: 5000,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      deliveryCharge: 0,
      vatRate: 0,
      vatAmount: 0,
      grandTotal: 5000,
      paidAmount: 0,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'refunded',
      status: 'cancelled',
      cashierId: 'st-1',
      cashierName: 'Admin',
      createdAt: '2026-12-01T10:00:00.000Z',
    },
  ]

  const saleItems: SaleItem[] = [
    {
      id: 'si-1',
      saleId: 's1',
      productId: 'p-bp',
      productName: 'Losartan 50mg',
      sku: 'LOS-50',
      unit: 'strip',
      quantity: 2,
      unitPrice: 500,
      purchasePrice: 350,
      discountAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      lineTotal: 1000,
      batchAllocations: [],
      returnedQuantity: 0,
    },
    {
      id: 'si-2',
      saleId: 's2',
      productId: 'p-bp',
      productName: 'Losartan 50mg',
      sku: 'LOS-50',
      unit: 'strip',
      quantity: 6,
      unitPrice: 200,
      purchasePrice: 150,
      discountAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      lineTotal: 1200,
      batchAllocations: [],
      returnedQuantity: 1, // Net 5 units, net spend 1000
    },
  ]

  const report = calculateCustomerBuyingBehavior({
    customer,
    sales,
    saleItems,
    referenceDate: new Date('2026-12-10T12:00:00Z'),
  })

  assert.equal(report.totalOrders, 2)
  assert.equal(report.lifetimeNetSpend, 2000) // 1000 + (1200 - 200), cancelled excluded
  assert.equal(report.averageBasketValue, 1000)
  assert.equal(report.loyaltyPoints, 45)
  assert.equal(report.topProducts.length, 1)
  assert.equal(report.topProducts[0].totalNetUnits, 7) // 2 + (6-1)
  assert.equal(report.recurringRefillAlerts.length, 1)
  assert.equal(report.recurringRefillAlerts[0].productName, 'Losartan 50mg')
})

test('4. Inventory ItemSales Velocity Audit compares 7d/30d/90d net sales against live batch stock and Days of Cover', () => {
  const products: Product[] = [
    {
      id: 'p-fast',
      name: 'Napa 500mg',
      genericName: 'Paracetamol',
      brand: 'Beximco',
      sku: 'NP-500',
      barcode: '101',
      categoryId: 'c1',
      categoryName: 'Analgesics',
      manufacturer: 'Beximco',
      description: '',
      purchasePrice: 10,
      sellingPrice: 15,
      wholesalePrice: 12,
      unit: 'strip',
      stock: 10,
      minStock: 5,
      batchNumber: 'B1',
      manufacturingDate: '2026-01-01',
      expiryDate: '2028-12-31',
      prescriptionRequired: false,
      productType: 'pharmacy',
      vatRate: 0,
      imageUrl: '',
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    {
      id: 'p-idle',
      name: 'Slow Ointment',
      genericName: 'Ointment',
      brand: 'Square',
      sku: 'SO-1',
      barcode: '102',
      categoryId: 'c2',
      categoryName: 'Topical',
      manufacturer: 'Square',
      description: '',
      purchasePrice: 50,
      sellingPrice: 80,
      wholesalePrice: 65,
      unit: 'tube',
      stock: 50,
      minStock: 5,
      batchNumber: 'B2',
      manufacturingDate: '2026-01-01',
      expiryDate: '2028-12-31',
      prescriptionRequired: false,
      productType: 'pharmacy',
      vatRate: 0,
      imageUrl: '',
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]

  const batches: Batch[] = [
    {
      id: 'b1',
      productId: 'p-fast',
      productName: 'Napa 500mg',
      sku: 'NP-500',
      batchNumber: 'B1',
      manufacturingDate: '2026-01-01',
      expiryDate: '2028-12-31',
      quantity: 10,
      initialQuantity: 50,
      purchasePrice: 10,
      sellingPrice: 15,
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    {
      id: 'b2',
      productId: 'p-idle',
      productName: 'Slow Ointment',
      sku: 'SO-1',
      batchNumber: 'B2',
      manufacturingDate: '2026-01-01',
      expiryDate: '2028-12-31',
      quantity: 50,
      initialQuantity: 50,
      purchasePrice: 50,
      sellingPrice: 80,
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]

  const sales: Sale[] = [
    {
      id: 'sale-recent',
      invoiceNumber: 'INV-100',
      customerId: 'c1',
      customerName: 'Walk-in',
      itemsCount: 30,
      subtotal: 450,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      deliveryCharge: 0,
      vatRate: 0,
      vatAmount: 0,
      grandTotal: 450,
      paidAmount: 450,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      status: 'completed',
      cashierId: 'st-1',
      cashierName: 'Admin',
      createdAt: '2026-12-07T10:00:00.000Z',
    },
  ]

  const saleItems: SaleItem[] = [
    {
      id: 'si-recent',
      saleId: 'sale-recent',
      productId: 'p-fast',
      productName: 'Napa 500mg',
      sku: 'NP-500',
      unit: 'strip',
      quantity: 30, // 30 units in 30d = 1.0/day -> 10 units stock = 10 days of cover -> fast_depleting
      unitPrice: 15,
      purchasePrice: 10,
      discountAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      lineTotal: 450,
      batchAllocations: [],
      returnedQuantity: 0,
    },
  ]

  const audit = buildItemSalesVelocityAudit({
    products,
    batches,
    sales,
    saleItems,
    referenceDate: new Date('2026-12-10T12:00:00Z'),
  })

  const fast = audit.find((r) => r.productId === 'p-fast')!
  assert.equal(fast.physicalStock, 10)
  assert.equal(fast.unitsSold7d, 30)
  assert.equal(fast.unitsSold30d, 30)
  assert.equal(fast.avgDailyVelocity, 1)
  assert.equal(fast.daysOfCover, 10)
  assert.equal(fast.auditStatus, 'fast_depleting')

  const idle = audit.find((r) => r.productId === 'p-idle')!
  assert.equal(idle.physicalStock, 50)
  assert.equal(idle.unitsSold90d, 0)
  assert.equal(idle.daysOfCover, null)
  assert.equal(idle.auditStatus, 'no_recent_sales')
})

test('5. REQ-29 Loyalty Reversal: full return, partial returns, duplicate prevention, insufficient balance, walk-in, and redeemed/unrelated points preservation', () => {
  // (a) Full return reverses all earned points for that sale
  const full = calculateLoyaltyPointsToReverse({
    saleId: 'sale-1',
    saleGrandTotal: 1000,
    priorReturnedTotal: 0,
    currentReturnTotal: 1000,
    isFullReturn: true,
    customerCurrentBalance: 25,
    loyaltyTransactions: [
      { referenceId: 'sale-1', type: 'earn', points: 10 },
      { referenceId: 'sale-other', type: 'earn', points: 15 },
    ],
  })
  assert.equal(full.pointsToReverse, 10)
  assert.equal(full.nextCustomerBalance, 15) // Preserves unrelated 15 pts

  // (b) Multiple partial returns scale proportionally and never double-reverse
  const txns: { referenceId?: string; type: 'earn' | 'redeem' | 'return_reversal' | 'manual_adjust'; points: number }[] = [
    { referenceId: 'sale-2', type: 'earn', points: 10 },
  ]
  const partial1 = calculateLoyaltyPointsToReverse({
    saleId: 'sale-2',
    saleGrandTotal: 1000,
    priorReturnedTotal: 0,
    currentReturnTotal: 300, // 30% -> 3 pts
    isFullReturn: false,
    customerCurrentBalance: 10,
    loyaltyTransactions: txns,
  })
  assert.equal(partial1.pointsToReverse, 3)
  assert.equal(partial1.nextCustomerBalance, 7)

  txns.push({ referenceId: 'sale-2', type: 'return_reversal', points: -3 })
  const partial2 = calculateLoyaltyPointsToReverse({
    saleId: 'sale-2',
    saleGrandTotal: 1000,
    priorReturnedTotal: 300,
    currentReturnTotal: 250, // Cumulative 55% -> floor(5.5)=5 -> delta = 5 - 3 = 2 pts
    isFullReturn: false,
    customerCurrentBalance: 7,
    loyaltyTransactions: txns,
  })
  assert.equal(partial2.pointsToReverse, 2)
  assert.equal(partial2.nextCustomerBalance, 5)

  txns.push({ referenceId: 'sale-2', type: 'return_reversal', points: -2 })
  const finalReturn = calculateLoyaltyPointsToReverse({
    saleId: 'sale-2',
    saleGrandTotal: 1000,
    priorReturnedTotal: 550,
    currentReturnTotal: 450, // Full return -> remaining 5 pts
    isFullReturn: true,
    customerCurrentBalance: 5,
    loyaltyTransactions: txns,
  })
  assert.equal(finalReturn.pointsToReverse, 5)
  assert.equal(finalReturn.nextCustomerBalance, 0)

  // (c) Duplicate return prevention: once all 10 earned pts are reversed, further calls reverse 0
  txns.push({ referenceId: 'sale-2', type: 'return_reversal', points: -5 })
  const dup = calculateLoyaltyPointsToReverse({
    saleId: 'sale-2',
    saleGrandTotal: 1000,
    priorReturnedTotal: 1000,
    currentReturnTotal: 100,
    isFullReturn: true,
    customerCurrentBalance: 50,
    loyaltyTransactions: txns,
  })
  assert.equal(dup.pointsToReverse, 0)
  assert.equal(dup.nextCustomerBalance, 50)

  // (d) Insufficient loyalty balance (after legitimate redemption) caps at available balance, never negative
  const capped = calculateLoyaltyPointsToReverse({
    saleId: 'sale-3',
    saleGrandTotal: 1000,
    priorReturnedTotal: 0,
    currentReturnTotal: 1000,
    isFullReturn: true,
    customerCurrentBalance: 3, // Customer redeemed 7 of 10 pts earlier
    loyaltyTransactions: [
      { referenceId: 'sale-3', type: 'earn', points: 10 },
      { referenceId: undefined, type: 'redeem', points: -7 },
    ],
  })
  assert.equal(capped.pointsToReverse, 3)
  assert.equal(capped.nextCustomerBalance, 0)

  // (e) Non-registered (walk-in) customer reverses 0 points
  const walkIn = calculateLoyaltyPointsToReverse({
    saleId: 'sale-4',
    saleGrandTotal: 1000,
    priorReturnedTotal: 0,
    currentReturnTotal: 1000,
    isFullReturn: true,
    isDefaultWalkIn: true,
    customerCurrentBalance: 0,
    loyaltyTransactions: [{ referenceId: 'sale-4', type: 'earn', points: 10 }],
  })
  assert.equal(walkIn.pointsToReverse, 0)
  assert.equal(walkIn.nextCustomerBalance, 0)
})
