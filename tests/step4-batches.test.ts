import test from 'node:test'
import assert from 'node:assert/strict'
import { addDays, format, subDays } from 'date-fns'
import {
  allocateFefoBatches,
  calculateBatchInventoryValuation,
  calculateExpirySummary,
  calculateSaleItemNetCogs,
  calculateWeightedBatchUnitCost,
  classifyBatchExpiry,
  computeMultiBatchRestockPlan,
  findMatchingBatch,
} from '../src/utils/calculations'
import type { Batch, Product, SaleItem } from '../src/types'

const REF_DATE = new Date('2026-12-08T00:00:00.000Z')

function isoFromRef(days: number): string {
  const d = days >= 0 ? addDays(REF_DATE, days) : subDays(REF_DATE, Math.abs(days))
  return format(d, 'yyyy-MM-dd')
}

function makeBatch(overrides: Partial<Batch> & { id: string; batchNumber: string; expiryDate: string }): Batch {
  return {
    productId: 'p1',
    productName: 'Insulin Glargine',
    sku: 'INS-01',
    manufacturingDate: '2026-01-01',
    quantity: 10,
    initialQuantity: 10,
    purchasePrice: 500,
    sellingPrice: 680,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

test('1 & 2. Strict FEFO ordering and multi-batch allocation preserve per-batch TP cost', () => {
  const batches: Batch[] = [
    makeBatch({ id: 'b-late', batchNumber: 'B-LATE', expiryDate: isoFromRef(300), quantity: 10, purchasePrice: 540 }),
    makeBatch({ id: 'b-early', batchNumber: 'B-EARLY', expiryDate: isoFromRef(45), quantity: 6, purchasePrice: 500 }),
    makeBatch({ id: 'b-mid', batchNumber: 'B-MID', expiryDate: isoFromRef(120), quantity: 8, purchasePrice: 520 }),
  ]

  const res = allocateFefoBatches({
    productName: 'Insulin Glargine',
    batches,
    requestedQty: 16,
    referenceDate: REF_DATE,
  })

  assert.equal(res.availableSellable, 24)
  assert.equal(res.allocations.length, 3)
  assert.deepEqual(
    res.allocations.map((a) => ({ batchNumber: a.batchNumber, quantity: a.quantity, purchasePrice: a.purchasePrice })),
    [
      { batchNumber: 'B-EARLY', quantity: 6, purchasePrice: 500 },
      { batchNumber: 'B-MID', quantity: 8, purchasePrice: 520 },
      { batchNumber: 'B-LATE', quantity: 2, purchasePrice: 540 },
    ]
  )
  // Weighted COGS: (6*500 + 8*520 + 2*540) / 16 = (3000 + 4160 + 1080) / 16 = 8240 / 16 = 515
  assert.equal(calculateWeightedBatchUnitCost(res.allocations, 999), 515)
})

test('3 & 4. Expired, damaged, inactive, and depleted batches are strictly excluded from FEFO allocation', () => {
  const batches: Batch[] = [
    makeBatch({ id: 'b-exp', batchNumber: 'B-EXP', expiryDate: isoFromRef(-5), quantity: 50, status: 'active' }),
    makeBatch({ id: 'b-dmg', batchNumber: 'B-DMG', expiryDate: isoFromRef(200), quantity: 50, status: 'damaged' }),
    makeBatch({ id: 'b-inact', batchNumber: 'B-INACT', expiryDate: isoFromRef(200), quantity: 50, status: 'inactive' }),
    makeBatch({ id: 'b-dep', batchNumber: 'B-DEP', expiryDate: isoFromRef(200), quantity: 0, status: 'depleted' }),
    makeBatch({ id: 'b-ok', batchNumber: 'B-OK', expiryDate: isoFromRef(100), quantity: 12, purchasePrice: 510, status: 'active' }),
  ]

  const res = allocateFefoBatches({
    productName: 'Insulin Glargine',
    batches,
    requestedQty: 10,
    referenceDate: REF_DATE,
  })

  assert.equal(res.availableSellable, 12)
  assert.equal(res.allocations.length, 1)
  assert.equal(res.allocations[0].batchNumber, 'B-OK')
  assert.equal(res.allocations[0].quantity, 10)
})

test('5 & 6. Insufficient eligible stock and non-positive quantities are rejected with clear errors', () => {
  const onlyExpired = [
    makeBatch({ id: 'b-exp', batchNumber: 'B-EXP', expiryDate: isoFromRef(-1), quantity: 20, status: 'expired' }),
  ]
  assert.throws(
    () =>
      allocateFefoBatches({
        productName: 'Ibuprofen 400mg',
        batches: onlyExpired,
        requestedQty: 5,
        referenceDate: REF_DATE,
      }),
    /expired/i
  )

  const onlyBlocked = [
    makeBatch({ id: 'b-dmg', batchNumber: 'B-DMG', expiryDate: isoFromRef(100), quantity: 10, status: 'damaged' }),
    makeBatch({ id: 'b-inact', batchNumber: 'B-INACT', expiryDate: isoFromRef(100), quantity: 10, status: 'inactive' }),
  ]
  assert.throws(
    () =>
      allocateFefoBatches({
        productName: 'Napa Extra',
        batches: onlyBlocked,
        requestedQty: 5,
        referenceDate: REF_DATE,
      }),
    /damaged or inactive/i
  )

  const smallActive = [
    makeBatch({ id: 'b-ok', batchNumber: 'B-OK', expiryDate: isoFromRef(100), quantity: 4, status: 'active' }),
  ]
  assert.throws(
    () =>
      allocateFefoBatches({
        productName: 'Napa Extra',
        batches: smallActive,
        requestedQty: 5,
        referenceDate: REF_DATE,
      }),
    /Insufficient eligible/i
  )

  assert.throws(
    () =>
      allocateFefoBatches({
        productName: 'Napa Extra',
        batches: smallActive,
        requestedQty: 0,
        referenceDate: REF_DATE,
      }),
    /greater than zero/i
  )
})

test('7 & 8. Duplicate batch matching uses product + batchNumber + expiry + unitCost and preserves historical costs', () => {
  const existing: Batch[] = [
    makeBatch({ id: 'b1', batchNumber: 'INS-2603', expiryDate: '2028-01-22', purchasePrice: 520, quantity: 20 }),
    makeBatch({ id: 'b-dmg', batchNumber: 'INS-2603', expiryDate: '2028-01-22', purchasePrice: 520, quantity: 5, status: 'damaged' }),
  ]

  // Exact match (case-insensitive batchNumber, same expiry, same cost) -> merges into b1
  const exact = findMatchingBatch(existing, { batchNumber: ' ins-2603 ', expiryDate: '2028-01-22', unitCost: 520 })
  assert.equal(exact?.id, 'b1')

  // Different unit cost -> MUST NOT match (creates distinct batch to preserve historical TP cost!)
  const diffCost = findMatchingBatch(existing, { batchNumber: 'INS-2603', expiryDate: '2028-01-22', unitCost: 540 })
  assert.equal(diffCost, undefined)

  // Different expiry -> MUST NOT match
  const diffExp = findMatchingBatch(existing, { batchNumber: 'INS-2603', expiryDate: '2028-06-30', unitCost: 520 })
  assert.equal(diffExp, undefined)
})

test('9. Multi-batch return restores quantities to exact original batches and reverses exact batch COGS', () => {
  const allocations = [
    { batchId: 'b1', batchNumber: 'INS-2603', quantity: 28, purchasePrice: 520, sellingPrice: 680, returnedQuantity: 0 },
    { batchId: 'b2', batchNumber: 'TEST-B2', quantity: 2, purchasePrice: 540, sellingPrice: 680, returnedQuantity: 0 },
  ]
  const plan = computeMultiBatchRestockPlan(allocations, 3)
  assert.deepEqual(plan.restocks, [
    { batchId: 'b2', batchNumber: 'TEST-B2', quantity: 2, purchasePrice: 540 },
    { batchId: 'b1', batchNumber: 'INS-2603', quantity: 1, purchasePrice: 520 },
  ])

  const saleItem: SaleItem = {
    id: 'si1',
    saleId: 's1',
    productId: 'p1',
    productName: 'Insulin',
    sku: 'INS-01',
    unit: 'pcs',
    quantity: 30,
    unitPrice: 680,
    purchasePrice: 521.33,
    discountAmount: 0,
    vatRate: 5,
    vatAmount: 918,
    lineTotal: 20400,
    batchAllocations: plan.updatedAllocations,
    returnedQuantity: 3,
  }
  // Remaining: 27 * 520 = 14040 (b2 is fully restored!)
  assert.equal(calculateSaleItemNetCogs(saleItem), 14040)
})

test('10 & 11. Expiry window boundaries (30/60/90 days) and batch-level stock valuation exclude expired/damaged/inactive', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: REF_DATE })
  assert.equal(classifyBatchExpiry({ expiryDate: isoFromRef(-1), status: 'active' }, REF_DATE), 'expired')
  assert.equal(classifyBatchExpiry({ expiryDate: isoFromRef(0), status: 'active' }, REF_DATE), 'expiring_30')
  assert.equal(classifyBatchExpiry({ expiryDate: isoFromRef(30), status: 'active' }, REF_DATE), 'expiring_30')
  assert.equal(classifyBatchExpiry({ expiryDate: isoFromRef(31), status: 'active' }, REF_DATE), 'expiring_60')
  assert.equal(classifyBatchExpiry({ expiryDate: isoFromRef(60), status: 'active' }, REF_DATE), 'expiring_60')
  assert.equal(classifyBatchExpiry({ expiryDate: isoFromRef(61), status: 'active' }, REF_DATE), 'expiring_90')
  assert.equal(classifyBatchExpiry({ expiryDate: isoFromRef(90), status: 'active' }, REF_DATE), 'expiring_90')
  assert.equal(classifyBatchExpiry({ expiryDate: isoFromRef(91), status: 'active' }, REF_DATE), 'healthy')

  const products: Product[] = [
    {
      id: 'p1',
      name: 'Med A',
      genericName: 'Gen A',
      brand: 'Br',
      sku: 'A1',
      barcode: '111',
      categoryId: 'c1',
      categoryName: 'Cat',
      manufacturer: 'Mfg',
      description: '',
      purchasePrice: 999,
      sellingPrice: 999,
      wholesalePrice: 999,
      unit: 'box',
      stock: 100,
      minStock: 10,
      batchNumber: 'B1',
      manufacturingDate: '2026-01-01',
      expiryDate: isoFromRef(120),
      prescriptionRequired: false,
      vatRate: 0,
      imageUrl: '',
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]

  const batches: Batch[] = [
    makeBatch({ id: 'b-30', batchNumber: 'B30', expiryDate: isoFromRef(15), quantity: 10, purchasePrice: 100 }), // 1000
    makeBatch({ id: 'b-60', batchNumber: 'B60', expiryDate: isoFromRef(45), quantity: 10, purchasePrice: 100 }), // 1000
    makeBatch({ id: 'b-90', batchNumber: 'B90', expiryDate: isoFromRef(75), quantity: 10, purchasePrice: 100 }), // 1000
    makeBatch({ id: 'b-ok', batchNumber: 'BOK', expiryDate: isoFromRef(180), quantity: 10, purchasePrice: 100 }), // 1000
    makeBatch({ id: 'b-exp', batchNumber: 'BEXP', expiryDate: isoFromRef(-2), quantity: 5, purchasePrice: 80 }), // 400 excluded
    makeBatch({ id: 'b-dmg', batchNumber: 'BDMG', expiryDate: isoFromRef(180), quantity: 4, purchasePrice: 50, status: 'damaged' }), // 200 excluded
    makeBatch({ id: 'b-inact', batchNumber: 'BINACT', expiryDate: isoFromRef(180), quantity: 3, purchasePrice: 60, status: 'inactive' }), // 180 excluded
    makeBatch({ id: 'b-dep', batchNumber: 'BDEP', expiryDate: isoFromRef(180), quantity: 0, status: 'depleted' }),
  ]

  const summary = calculateExpirySummary(batches, products, REF_DATE)
  assert.equal(summary.activeSellable.batchCount, 4)
  assert.equal(summary.activeSellable.units, 40)
  assert.equal(summary.activeSellable.costValue, 4000)
  assert.equal(summary.expiring30.batchCount, 1)
  assert.equal(summary.expiring60.batchCount, 2) // cumulative 0..60d
  assert.equal(summary.expiring90.batchCount, 3) // cumulative 0..90d
  assert.equal(summary.expired.costValue, 400)
  assert.equal(summary.damaged.costValue, 200)
  assert.equal(summary.inactive.costValue, 180)
  assert.equal(summary.depletedCount, 1)

  // Confirm calculateBatchInventoryValuation agrees on sellable cost (excluding expired, damaged, inactive)
  const val = calculateBatchInventoryValuation(batches, products, 90)
  assert.equal(val.sellableCostValue, 4000)
  assert.equal(val.expiredCostValue, 400)
  assert.equal(val.damagedCostValue, 200)
})
