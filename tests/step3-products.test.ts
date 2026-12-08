import test from 'node:test'
import assert from 'node:assert/strict'
import { addDays, format, subDays } from 'date-fns'
import {
  calculateBatchInventoryValuation,
  calculateProductIntelligence,
  getEffectiveProductType,
  getProductAvailableBatchStock,
  isProductDeleted,
  validateProductUniqueness,
} from '../src/utils/calculations'
import { productSchema } from '../src/schemas'
import type { Batch, Product, Sale, SaleItem } from '../src/types'

function isoOffset(days: number): string {
  const d = days >= 0 ? addDays(new Date(), days) : subDays(new Date(), Math.abs(days))
  return format(d, 'yyyy-MM-dd')
}

function makeProduct(overrides: Partial<Product> & { id: string; name: string; sku: string }): Product {
  return {
    genericName: 'Generic',
    brand: 'Brand',
    barcode: '',
    categoryId: 'cat-1',
    categoryName: 'Analgesics',
    manufacturer: 'Pharma Ltd',
    description: '',
    purchasePrice: 50,
    sellingPrice: 80,
    wholesalePrice: 70,
    unit: 'box',
    stock: 20,
    minStock: 10,
    batchNumber: 'B-1',
    manufacturingDate: isoOffset(-200),
    expiryDate: isoOffset(300),
    prescriptionRequired: false,
    vatRate: 5,
    imageUrl: '',
    status: 'active',
    createdAt: `${isoOffset(-120)}T00:00:00.000Z`,
    updatedAt: `${isoOffset(-120)}T00:00:00.000Z`,
    ...overrides,
  }
}

function makeBatch(overrides: Partial<Batch> & { id: string; productId: string }): Batch {
  return {
    productName: 'Med',
    sku: 'SKU',
    batchNumber: 'B-1',
    manufacturingDate: isoOffset(-200),
    expiryDate: isoOffset(300),
    quantity: 20,
    initialQuantity: 20,
    purchasePrice: 50,
    sellingPrice: 80,
    status: 'active',
    createdAt: `${isoOffset(-120)}T00:00:00.000Z`,
    updatedAt: `${isoOffset(-120)}T00:00:00.000Z`,
    ...overrides,
  }
}

test('validateProductUniqueness rejects duplicate SKU and duplicate non-empty barcode on create and edit', () => {
  const existing = [
    makeProduct({ id: 'p1', name: 'Napa 500mg', sku: 'TAB-001', barcode: '8940001112223' }),
    makeProduct({ id: 'p2', name: 'No Barcode Item', sku: 'TAB-002', barcode: '' }),
    makeProduct({
      id: 'p3',
      name: 'Archived Med',
      sku: 'TAB-DEL',
      barcode: '8949999999999',
      status: 'deleted',
      deletedAt: `${isoOffset(-5)}T00:00:00.000Z`,
    }),
  ]

  // Duplicate SKU (case-insensitive + whitespace)
  const dupSku = validateProductUniqueness({ sku: '  tab-001 ', barcode: '8940009990001', existingProducts: existing })
  assert.equal(dupSku.valid, false)
  assert.equal(dupSku.field, 'sku')

  // Duplicate non-empty barcode
  const dupBarcode = validateProductUniqueness({ sku: 'TAB-NEW', barcode: '8940001112223', existingProducts: existing })
  assert.equal(dupBarcode.valid, false)
  assert.equal(dupBarcode.field, 'barcode')

  // Multiple products with empty/blank barcode are allowed
  const emptyBarcode = validateProductUniqueness({ sku: 'TAB-NEW', barcode: '   ', existingProducts: existing })
  assert.equal(emptyBarcode.valid, true)

  // Editing p1 keeping its own SKU and barcode succeeds
  const selfEdit = validateProductUniqueness({
    sku: 'TAB-001',
    barcode: '8940001112223',
    existingProducts: existing,
    excludeProductId: 'p1',
  })
  assert.equal(selfEdit.valid, true)

  // Editing p2 to steal p1's barcode fails
  const stealBarcode = validateProductUniqueness({
    sku: 'TAB-002',
    barcode: '8940001112223',
    existingProducts: existing,
    excludeProductId: 'p2',
  })
  assert.equal(stealBarcode.valid, false)
  assert.equal(stealBarcode.field, 'barcode')

  // Duplicate SKU matching a soft-deleted product fails with clear Deleted Items hint
  const dupDeletedSku = validateProductUniqueness({ sku: 'TAB-DEL', existingProducts: existing })
  assert.equal(dupDeletedSku.valid, false)
  assert.match(dupDeletedSku.error || '', /Deleted Items/i)
})

test('Soft delete, Pharmacy/None-Pharmacy defaults, and sellable valuation exclusion work cleanly', () => {
  const legacyPharmacy = makeProduct({ id: 'p1', name: 'Legacy Med', sku: 'M1' }) // no productType
  const nonPharmacy = makeProduct({ id: 'p2', name: 'Baby Diaper', sku: 'NP1', productType: 'non_pharmacy' })
  const softDeleted = makeProduct({
    id: 'p3',
    name: 'Soft Deleted Med',
    sku: 'DEL1',
    status: 'deleted',
    deletedAt: `${isoOffset(-1)}T00:00:00.000Z`,
  })

  assert.equal(getEffectiveProductType(legacyPharmacy), 'pharmacy')
  assert.equal(getEffectiveProductType(nonPharmacy), 'non_pharmacy')
  assert.equal(isProductDeleted(legacyPharmacy), false)
  assert.equal(isProductDeleted(softDeleted), true)

  const batches = [
    makeBatch({ id: 'b1', productId: 'p1', quantity: 10, purchasePrice: 50 }),
    makeBatch({ id: 'b3', productId: 'p3', quantity: 100, purchasePrice: 99 }), // deleted product's batch
  ]
  const val = calculateBatchInventoryValuation(batches, [legacyPharmacy, nonPharmacy, softDeleted])
  assert.equal(val.sellableCostValue, 500) // p3 excluded from sellable valuation
  assert.equal(val.sellableUnits, 10)
})

test('Slow-moving (30/60/90d), Running products, and Overstock use real net sales and batch stock', () => {
  const products: Product[] = [
    // New product (10d old, 0 sales) -> MUST NOT be flagged slow-moving
    makeProduct({ id: 'p-new', name: 'Brand New Med', sku: 'NEW1', createdAt: `${isoOffset(-10)}T00:00:00.000Z` }),
    // Old dead stock (120d old, 0 sales) -> slowMoving 30, 60, 90
    makeProduct({ id: 'p-dead', name: 'Dead Stock Med', sku: 'DEAD1', minStock: 10 }),
    // Sold 45 days ago -> slowMoving30 ONLY (not 60 or 90)
    makeProduct({ id: 'p-45d', name: 'Mid Moving Med', sku: 'MID1' }),
    // Sold 5 days ago, 100% returned -> net sales = 0 -> slowMoving 30/60/90 & NOT running
    makeProduct({ id: 'p-ret', name: 'Fully Returned Med', sku: 'RET1' }),
    // Actively selling in last 30d + Overstock (minStock=10, multiplier=3 -> limit 30; active batch=55, expired=40)
    makeProduct({ id: 'p-run', name: 'Running Overstock Med', sku: 'RUN1', minStock: 10, stock: 5 }), // stale product.stock=5 ignored!
  ]

  const batches: Batch[] = [
    makeBatch({ id: 'b-new', productId: 'p-new', quantity: 20, createdAt: `${isoOffset(-10)}T00:00:00.000Z` }),
    makeBatch({ id: 'b-dead', productId: 'p-dead', quantity: 15 }),
    makeBatch({ id: 'b-45d', productId: 'p-45d', quantity: 15 }),
    makeBatch({ id: 'b-ret', productId: 'p-ret', quantity: 15 }),
    makeBatch({ id: 'b-run-1', productId: 'p-run', quantity: 55 }),
    // Expired batch must NOT count toward available stock or overstock!
    makeBatch({ id: 'b-run-exp', productId: 'p-run', quantity: 40, expiryDate: isoOffset(-5), status: 'expired' }),
  ]

  const sales: Sale[] = [
    {
      id: 's-45d',
      invoiceNumber: 'INV-1',
      customerId: 'c1',
      customerName: 'Walk-in',
      subtotal: 400,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      deliveryCharge: 0,
      grandTotal: 400,
      paidAmount: 400,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      status: 'completed',
      createdAt: `${isoOffset(-45)}T10:00:00.000Z`,
    },
    {
      id: 's-ret',
      invoiceNumber: 'INV-2',
      customerId: 'c1',
      customerName: 'Walk-in',
      subtotal: 400,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      deliveryCharge: 0,
      grandTotal: 400,
      paidAmount: 400,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'refunded',
      status: 'returned',
      createdAt: `${isoOffset(-5)}T10:00:00.000Z`,
    },
    {
      id: 's-cancel',
      invoiceNumber: 'INV-3',
      customerId: 'c1',
      customerName: 'Cancelled',
      subtotal: 800,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      deliveryCharge: 0,
      grandTotal: 800,
      paidAmount: 0,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'due',
      status: 'cancelled',
      createdAt: `${isoOffset(-2)}T10:00:00.000Z`,
    },
    {
      id: 's-run',
      invoiceNumber: 'INV-4',
      customerId: 'c1',
      customerName: 'Walk-in',
      subtotal: 800,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      deliveryCharge: 0,
      grandTotal: 800,
      paidAmount: 800,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      status: 'partial_return',
      createdAt: `${isoOffset(-3)}T10:00:00.000Z`,
    },
  ]

  const saleItems: SaleItem[] = [
    {
      id: 'si-45d',
      saleId: 's-45d',
      productId: 'p-45d',
      productName: 'Mid Moving Med',
      sku: 'MID1',
      unit: 'box',
      quantity: 5,
      unitPrice: 80,
      purchasePrice: 50,
      discountAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      lineTotal: 400,
      batchAllocations: [],
      returnedQuantity: 0,
    },
    {
      id: 'si-ret',
      saleId: 's-ret',
      productId: 'p-ret',
      productName: 'Fully Returned Med',
      sku: 'RET1',
      unit: 'box',
      quantity: 5,
      unitPrice: 80,
      purchasePrice: 50,
      discountAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      lineTotal: 400,
      batchAllocations: [],
      returnedQuantity: 5, // 100% returned -> 0 net sold
    },
    {
      id: 'si-cancel',
      saleId: 's-cancel',
      productId: 'p-dead',
      productName: 'Dead Stock Med',
      sku: 'DEAD1',
      unit: 'box',
      quantity: 10,
      unitPrice: 80,
      purchasePrice: 50,
      discountAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      lineTotal: 800,
      batchAllocations: [],
      returnedQuantity: 0,
    },
    {
      id: 'si-run',
      saleId: 's-run',
      productId: 'p-run',
      productName: 'Running Overstock Med',
      sku: 'RUN1',
      unit: 'box',
      quantity: 10,
      unitPrice: 80,
      purchasePrice: 50,
      discountAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      lineTotal: 800,
      batchAllocations: [],
      returnedQuantity: 2, // net 8 sold
    },
  ]

  assert.equal(getProductAvailableBatchStock('p-run', batches), 55)

  const intel = calculateProductIntelligence({
    products,
    batches,
    sales,
    saleItems,
    overstockMultiplier: 3,
  })

  // Newly created product is NOT slow-moving
  assert.equal(intel.byProductId.get('p-new')?.slowMoving30, false)
  assert.equal(intel.byProductId.get('p-new')?.slowMoving60, false)
  assert.equal(intel.byProductId.get('p-new')?.slowMoving90, false)

  // Dead stock (cancelled sale ignored) IS slow-moving in 30, 60, and 90d
  assert.equal(intel.byProductId.get('p-dead')?.slowMoving30, true)
  assert.equal(intel.byProductId.get('p-dead')?.slowMoving60, true)
  assert.equal(intel.byProductId.get('p-dead')?.slowMoving90, true)

  // Sold 45d ago -> slowMoving30 true, slowMoving60 false, slowMoving90 false
  assert.equal(intel.byProductId.get('p-45d')?.slowMoving30, true)
  assert.equal(intel.byProductId.get('p-45d')?.slowMoving60, false)
  assert.equal(intel.byProductId.get('p-45d')?.slowMoving90, false)

  // Fully returned item -> NOT running, IS slow-moving
  assert.equal(intel.byProductId.get('p-ret')?.isRunning, false)
  assert.equal(intel.byProductId.get('p-ret')?.slowMoving30, true)

  // Running Overstock item -> running with 8 net units, overstock using batch stock 55 > 30 (excess 25)
  const runInfo = intel.byProductId.get('p-run')
  assert.equal(runInfo?.isRunning, true)
  assert.equal(runInfo?.netUnitsSold30d, 8)
  assert.equal(runInfo?.availableBatchStock, 55)
  assert.equal(runInfo?.isOverstock, true)
  assert.equal(runInfo?.overstockThreshold, 30)
  assert.equal(runInfo?.overstockExcessUnits, 25)
})

test('productSchema validates MRP and non-negative prices while allowing optional barcode', () => {
  const baseValid = {
    name: 'Seclo 20mg',
    genericName: 'Omeprazole',
    brand: 'Square',
    sku: 'SEC-20',
    barcode: '',
    categoryId: 'cat-1',
    manufacturer: 'Square Pharma',
    purchasePrice: 40,
    sellingPrice: 60,
    mrp: 65,
    wholesalePrice: 50,
    unit: 'box',
    stock: 10,
    minStock: 5,
    batchNumber: 'B-100',
    manufacturingDate: '2026-01-01',
    expiryDate: '2028-01-01',
    productType: 'pharmacy',
    vatRate: 5,
    status: 'active',
  }

  const ok = productSchema.safeParse(baseValid)
  assert.equal(ok.success, true)
  if (ok.success) {
    assert.equal(ok.data.mrp, 65)
    assert.equal(ok.data.sellingPrice, 60)
  }

  const negMrp = productSchema.safeParse({ ...baseValid, mrp: -5 })
  assert.equal(negMrp.success, false)

  const negSelling = productSchema.safeParse({ ...baseValid, sellingPrice: -1 })
  assert.equal(negSelling.success, false)

  const negPurchase = productSchema.safeParse({ ...baseValid, purchasePrice: -10 })
  assert.equal(negPurchase.success, false)
})
