import test from 'node:test'
import assert from 'node:assert/strict'
import { addDays, format, subDays } from 'date-fns'
import {
  buildRequiredItemsWorkspace,
  calculateBatchInventoryValuation,
  findMatchingBatch,
  formatNextGrnNumber,
  getPurchaseItemProgress,
  getPurchaseReceivingSummary,
  validateGrnReceiveLines,
} from '../src/utils/calculations'
import type { Batch, Product, Purchase, PurchaseItem, RequiredItem } from '../src/types'

function isoOffset(days: number): string {
  const d = days >= 0 ? addDays(new Date(), days) : subDays(new Date(), Math.abs(days))
  return format(d, 'yyyy-MM-dd')
}

function makeProduct(overrides: Partial<Product> & { id: string; name: string; sku: string }): Product {
  return {
    genericName: 'Generic',
    brand: 'Brand',
    barcode: '',
    categoryId: 'c1',
    categoryName: 'Cat',
    manufacturer: 'Square Pharmaceuticals',
    description: '',
    purchasePrice: 100,
    sellingPrice: 140,
    wholesalePrice: 120,
    unit: 'box',
    stock: 0,
    minStock: 10,
    batchNumber: 'B1',
    manufacturingDate: isoOffset(-30),
    expiryDate: isoOffset(300),
    prescriptionRequired: false,
    vatRate: 5,
    imageUrl: '',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function makeBatch(overrides: Partial<Batch> & { id: string; productId: string }): Batch {
  return {
    productName: 'Med',
    sku: 'SKU',
    batchNumber: 'B1',
    manufacturingDate: isoOffset(-30),
    expiryDate: isoOffset(300),
    quantity: 10,
    initialQuantity: 10,
    purchasePrice: 100,
    sellingPrice: 140,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

test('1 & 2. Required Items classifies Low Stock, Out of Stock, Market Short, and Non-Catalog manual items without duplicates', () => {
  const products: Product[] = [
    makeProduct({ id: 'p-oos', name: 'Out Med', sku: 'OOS-1', minStock: 10 }), // 0 active batch stock
    makeProduct({ id: 'p-low', name: 'Low Med', sku: 'LOW-1', minStock: 10 }), // 6 active batch stock
    makeProduct({ id: 'p-ok', name: 'Healthy Med', sku: 'OK-1', minStock: 10 }), // 50 active batch stock
  ]
  const batches: Batch[] = [
    // Expired batch on p-oos MUST NOT prevent Out of Stock classification!
    makeBatch({ id: 'b-exp', productId: 'p-oos', quantity: 20, expiryDate: isoOffset(-5), status: 'expired' }),
    makeBatch({ id: 'b-low', productId: 'p-low', quantity: 6 }),
    makeBatch({ id: 'b-ok', productId: 'p-ok', quantity: 50 }),
  ]
  const manualRequiredItems: RequiredItem[] = [
    // Catalog product flagged Market Short (merges onto p-low without duplicating row)
    {
      id: 'req-1',
      productId: 'p-low',
      productName: 'Low Med',
      productType: 'pharmacy',
      source: 'market_short',
      requestedQuantity: 40,
      status: 'pending',
      notes: 'Market shortage nationwide',
      requestedBy: 'Admin',
      createdAt: '2026-12-08T10:00:00.000Z',
      updatedAt: '2026-12-08T10:00:00.000Z',
    },
    // Non-catalog manually requested item
    {
      id: 'req-2',
      productName: 'Pediatric Nebulizer Mask',
      manufacturer: 'Incepta',
      productType: 'non_pharmacy',
      source: 'manual',
      requestedQuantity: 15,
      unit: 'pcs',
      estimatedUnitCost: 120,
      status: 'pending',
      notes: 'Customer requested',
      requestedBy: 'Admin',
      createdAt: '2026-12-08T11:00:00.000Z',
      updatedAt: '2026-12-08T11:00:00.000Z',
    },
  ]

  const rows = buildRequiredItemsWorkspace({ products, batches, manualRequiredItems })
  assert.equal(rows.length, 3) // p-oos, p-low (merged), req-2 (non-catalog); p-ok excluded

  const oosRow = rows.find((r) => r.productId === 'p-oos')
  assert.equal(oosRow?.isOutOfStock, true)
  assert.equal(oosRow?.isLowStock, false)
  assert.equal(oosRow?.currentStock, 0)

  const lowRow = rows.find((r) => r.productId === 'p-low')
  assert.equal(lowRow?.isLowStock, true)
  assert.equal(lowRow?.isMarketShort, true)
  assert.equal(lowRow?.suggestedOrderQty, 40)

  const nonCatRow = rows.find((r) => r.isNonCatalog)
  assert.equal(nonCatRow?.productName, 'Pediatric Nebulizer Mask')
  assert.equal(nonCatRow?.productType, 'non_pharmacy')
  assert.equal(nonCatRow?.suggestedOrderQty, 15)
})

test('4. formatNextGrnNumber generates unique monotonic GRN numbers even after deletions', () => {
  const r1 = formatNextGrnNumber(2026, 0, [])
  assert.equal(r1.grnNumber, 'GRN-2026-0001')
  assert.equal(r1.nextSeq, 1)

  // Even if GRN-2026-0005 was deleted from table, persisted lastSeq=5 prevents collision
  const r2 = formatNextGrnNumber(2026, 5, ['GRN-2026-0001', 'GRN-2026-0003'])
  assert.equal(r2.grnNumber, 'GRN-2026-0006')
  assert.equal(r2.nextSeq, 6)

  // If existing table has higher seq than lastSeq, honors max + 1
  const r3 = formatNextGrnNumber(2026, 2, ['GRN-2026-0010'])
  assert.equal(r3.grnNumber, 'GRN-2026-0011')
  assert.equal(r3.nextSeq, 11)
})

test('5, 6 & 9. Partial receiving across multiple GRNs tracks outstanding qty and strictly blocks over-receipt and draft POs', () => {
  const draftPo: Purchase = {
    id: 'po-draft',
    purchaseNumber: 'PUR-2026-0010',
    supplierInvoiceNo: 'SUP-10',
    supplierId: 'sup-1',
    supplierName: 'Square Depot',
    purchaseDate: '2026-12-08',
    itemsCount: 100,
    subtotal: 10000,
    discountAmount: 0,
    vatAmount: 0,
    shippingCost: 0,
    grandTotal: 10000,
    paidAmount: 0,
    dueAmount: 10000,
    paymentMethod: 'bank_transfer',
    paymentStatus: 'due',
    stockReceived: false,
    status: 'draft',
    createdBy: 'Admin',
    createdAt: '2026-12-08T10:00:00.000Z',
  }

  const poItem: PurchaseItem = {
    id: 'pi-1',
    purchaseId: 'po-draft',
    productId: 'p1',
    productName: 'Napa Extra',
    sku: 'NAPA-01',
    batchNumber: 'NP-01',
    manufacturingDate: '2026-12-01',
    expiryDate: '2028-12-31',
    quantity: 100,
    receivedQuantity: 0,
    damagedQuantity: 0,
    unitCost: 100,
    sellingPrice: 140,
    discountAmount: 0,
    vatAmount: 0,
    lineTotal: 10000,
    returnedQuantity: 0,
  }

  // Draft PO cannot receive GRN until confirmed
  assert.throws(
    () =>
      validateGrnReceiveLines({
        purchase: draftPo,
        purchaseItems: [poItem],
        lines: [{ purchaseItemId: 'pi-1', acceptedQuantity: 50, damagedQuantity: 0 }],
      }),
    /Draft/i
  )

  // Confirm PO -> ordered
  const orderedPo: Purchase = { ...draftPo, status: 'ordered' }

  // GRN #1: 50 accepted + 5 damaged out of 100 -> 45 variance/outstanding
  const grn1 = validateGrnReceiveLines({
    purchase: orderedPo,
    purchaseItems: [poItem],
    lines: [{ purchaseItemId: 'pi-1', acceptedQuantity: 50, damagedQuantity: 5, unitCost: 100 }],
  })
  assert.equal(grn1.totalAcceptedUnits, 50)
  assert.equal(grn1.totalDamagedUnits, 5)
  assert.equal(grn1.totalAcceptedCost, 5000)
  assert.equal(grn1.totalDamagedCost, 500)
  assert.equal(grn1.validatedLines[0].varianceQuantity, 45)

  // Update item after GRN #1
  const afterGrn1Item: PurchaseItem = { ...poItem, receivedQuantity: 50, damagedQuantity: 5 }
  const summary1 = getPurchaseReceivingSummary(orderedPo, [afterGrn1Item])
  assert.equal(summary1.totalOrdered, 100)
  assert.equal(summary1.totalReceived, 50)
  assert.equal(summary1.totalDamaged, 5)
  assert.equal(summary1.totalOutstanding, 45)
  assert.equal(summary1.isPartiallyReceived, true)
  assert.equal(summary1.isFullyReceived, false)

  // Over-receipt attempt (46 > 45 outstanding) MUST throw
  assert.throws(
    () =>
      validateGrnReceiveLines({
        purchase: orderedPo,
        purchaseItems: [afterGrn1Item],
        lines: [{ purchaseItemId: 'pi-1', acceptedQuantity: 44, damagedQuantity: 2 }],
      }),
    /Outstanding quantity is only 45/i
  )

  // GRN #2: 45 accepted + 0 damaged -> 0 outstanding (fully received)
  const grn2 = validateGrnReceiveLines({
    purchase: orderedPo,
    purchaseItems: [afterGrn1Item],
    lines: [{ purchaseItemId: 'pi-1', acceptedQuantity: 45, damagedQuantity: 0, unitCost: 105 }],
  })
  assert.equal(grn2.totalAcceptedUnits, 45)
  assert.equal(grn2.totalAcceptedCost, 4725)
  assert.equal(grn2.validatedLines[0].varianceQuantity, 0)

  const afterGrn2Item: PurchaseItem = { ...afterGrn1Item, receivedQuantity: 95 }
  const summary2 = getPurchaseReceivingSummary({ ...orderedPo, stockReceived: true }, [afterGrn2Item])
  assert.equal(summary2.totalOutstanding, 0)
  assert.equal(summary2.isFullyReceived, true)

  // Duplicate receiving after full receipt MUST throw (0 outstanding)
  assert.throws(
    () =>
      validateGrnReceiveLines({
        purchase: { ...orderedPo, stockReceived: true },
        purchaseItems: [afterGrn2Item],
        lines: [{ purchaseItemId: 'pi-1', acceptedQuantity: 1, damagedQuantity: 0 }],
      }),
    /Outstanding quantity is only 0/i
  )

  // Backward compatibility: historical purchase with stockReceived=true & undefined receivedQuantity
  const legacyProgress = getPurchaseItemProgress(
    { stockReceived: true },
    { quantity: 30, receivedQuantity: undefined, damagedQuantity: undefined }
  )
  assert.equal(legacyProgress.received, 30)
  assert.equal(legacyProgress.outstanding, 0)
})

test('7 & 8. Damaged-on-arrival batches are excluded from sellable stock and historical TP cost is preserved', () => {
  const prod = makeProduct({ id: 'p1', name: 'Napa Extra', sku: 'NAPA-01' })
  const batches: Batch[] = [
    makeBatch({ id: 'b-acc', productId: 'p1', batchNumber: 'NP-01', quantity: 50, purchasePrice: 100, status: 'active' }),
    makeBatch({ id: 'b-dmg', productId: 'p1', batchNumber: 'NP-01-DMG', quantity: 5, purchasePrice: 100, status: 'damaged' }),
  ]

  const val = calculateBatchInventoryValuation(batches, [prod])
  assert.equal(val.sellableUnits, 50) // damaged 5 units strictly excluded!
  assert.equal(val.sellableCostValue, 5000)
  assert.equal(val.damagedCostValue, 500)

  // GRN #2 arrives with same batchNumber & expiry but higher TP cost (105 vs 100) -> MUST NOT merge/overwrite!
  const match = findMatchingBatch(batches, {
    batchNumber: 'NP-01',
    expiryDate: batches[0].expiryDate,
    unitCost: 105,
  })
  assert.equal(match, undefined)
})
