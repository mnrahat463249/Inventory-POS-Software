import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calculateCommercialProfitAnalysis,
  calculateCompanyPerformanceBreakdown,
  calculateProductIntelligence,
  roundBdt,
} from '../src/utils/calculations'
import type { Batch, Expense, Product, Sale, SaleItem } from '../src/types'

test('1. Company Performance Breakdown accurately aggregates net sales, batch COGS, gross profit, and margin % per pharmaceutical manufacturer', () => {
  const products: Product[] = [
    {
      id: 'p-sq',
      name: 'Seclo 20mg',
      genericName: 'Omeprazole',
      brand: 'Square',
      sku: 'SQ-1',
      barcode: '1',
      categoryId: 'c1',
      categoryName: 'Gastric',
      manufacturer: 'Square Pharmaceuticals PLC',
      description: '',
      purchasePrice: 40,
      sellingPrice: 60,
      wholesalePrice: 50,
      unit: 'strip',
      stock: 50,
      minStock: 10,
      batchNumber: 'B1',
      manufacturingDate: '2026-01-01',
      expiryDate: '2028-01-01',
      prescriptionRequired: false,
      vatRate: 0,
      imageUrl: '',
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    {
      id: 'p-bex',
      name: 'Napa 500mg',
      genericName: 'Paracetamol',
      brand: 'Beximco',
      sku: 'BX-1',
      barcode: '2',
      categoryId: 'c2',
      categoryName: 'Analgesic',
      manufacturer: 'Beximco Pharmaceuticals Ltd.',
      description: '',
      purchasePrice: 10,
      sellingPrice: 15,
      wholesalePrice: 12,
      unit: 'strip',
      stock: 100,
      minStock: 10,
      batchNumber: 'B2',
      manufacturingDate: '2026-01-01',
      expiryDate: '2028-01-01',
      prescriptionRequired: false,
      vatRate: 0,
      imageUrl: '',
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]

  const sales: Sale[] = [
    {
      id: 's1',
      invoiceNumber: 'INV-1',
      customerId: 'c1',
      customerName: 'Walk-in',
      itemsCount: 15,
      subtotal: 750, // 10*60 (600) + 10*15 (150)
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      deliveryCharge: 0,
      vatRate: 0,
      vatAmount: 0,
      grandTotal: 750,
      paidAmount: 750,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      status: 'partial_return',
      cashierId: 'st-1',
      cashierName: 'Admin',
      createdAt: '2026-12-08T06:00:00.000Z',
    },
    {
      id: 's-cancelled',
      invoiceNumber: 'INV-2',
      customerId: 'c1',
      customerName: 'Walk-in',
      itemsCount: 50,
      subtotal: 3000,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      deliveryCharge: 0,
      vatRate: 0,
      vatAmount: 0,
      grandTotal: 3000,
      paidAmount: 0,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'refunded',
      status: 'cancelled',
      cashierId: 'st-1',
      cashierName: 'Admin',
      createdAt: '2026-12-08T07:00:00.000Z',
    },
  ]

  const saleItems: SaleItem[] = [
    {
      id: 'si-1',
      saleId: 's1',
      productId: 'p-sq',
      productName: 'Seclo 20mg',
      sku: 'SQ-1',
      unit: 'strip',
      quantity: 10,
      unitPrice: 60,
      purchasePrice: 40,
      discountAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      lineTotal: 600,
      batchAllocations: [{ batchId: 'b1', batchNumber: 'B1', expiryDate: '2028-01-01', quantity: 10, purchasePrice: 40, returnedQuantity: 2 }],
      returnedQuantity: 2, // Net 8 units -> Net sales 480, COGS 320, Profit 160
    },
    {
      id: 'si-2',
      saleId: 's1',
      productId: 'p-bex',
      productName: 'Napa 500mg',
      sku: 'BX-1',
      unit: 'strip',
      quantity: 10,
      unitPrice: 15,
      purchasePrice: 10,
      discountAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      lineTotal: 150,
      batchAllocations: [{ batchId: 'b2', batchNumber: 'B2', expiryDate: '2028-01-01', quantity: 10, purchasePrice: 10 }],
      returnedQuantity: 0, // Net 10 units -> Net sales 150, COGS 100, Profit 50
    },
  ]

  const breakdown = calculateCompanyPerformanceBreakdown({
    sales,
    saleItems,
    products,
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31',
  })

  assert.equal(breakdown.length, 2)
  // Sorted by highest net sales first: Square (480) then Beximco (150)
  assert.equal(breakdown[0].companyName, 'Square Pharmaceuticals PLC')
  assert.equal(breakdown[0].netUnitsSold, 8)
  assert.equal(breakdown[0].netSales, 480)
  assert.equal(breakdown[0].cogs, 320)
  assert.equal(breakdown[0].grossProfit, 160)
  assert.equal(breakdown[0].grossMarginPct, 33.33)

  assert.equal(breakdown[1].companyName, 'Beximco Pharmaceuticals Ltd.')
  assert.equal(breakdown[1].netUnitsSold, 10)
  assert.equal(breakdown[1].netSales, 150)
  assert.equal(breakdown[1].cogs, 100)
  assert.equal(breakdown[1].grossProfit, 50)
  assert.equal(breakdown[1].allocatedExpense, 0)
  assert.equal(breakdown[1].estimatedNetProfit, 50)
})

test('2. Company Performance proportional expense allocation reconciles BDT rounding and store Net Operating Profit', () => {
  const makeProduct = (id: string, name: string, manufacturer: string): Product => ({
    id,
    name,
    genericName: name,
    brand: manufacturer,
    sku: `SKU-${id}`,
    barcode: `BC-${id}`,
    categoryId: 'c1',
    categoryName: 'General',
    manufacturer,
    description: '',
    purchasePrice: 60,
    sellingPrice: 100,
    wholesalePrice: 80,
    unit: 'strip',
    stock: 50,
    minStock: 10,
    batchNumber: `B-${id}`,
    manufacturingDate: '2026-01-01',
    expiryDate: '2028-01-01',
    prescriptionRequired: false,
    vatRate: 0,
    imageUrl: '',
    status: 'active',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  })

  const products: Product[] = [
    makeProduct('p1', 'Med A', 'Alpha Pharma'),
    makeProduct('p2', 'Med B', 'Beta Pharma'),
    makeProduct('p3', 'Med C', 'Gamma Pharma'),
  ]

  // 3 equal companies with 100 BDT net sales each (Total Net Sales = 300, Total Gross Profit = 120)
  const sales: Sale[] = [
    {
      id: 's-eq',
      invoiceNumber: 'INV-EQ-1',
      customerId: 'c1',
      customerName: 'Walk-in',
      itemsCount: 3,
      subtotal: 300,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      deliveryCharge: 0,
      vatRate: 0,
      vatAmount: 0,
      grandTotal: 300,
      paidAmount: 300,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      status: 'completed',
      cashierId: 'st-1',
      cashierName: 'Admin',
      createdAt: '2026-12-10T10:00:00.000Z',
    },
  ]

  const saleItems: SaleItem[] = products.map((p, idx) => ({
    id: `si-eq-${idx}`,
    saleId: 's-eq',
    productId: p.id,
    productName: p.name,
    sku: p.sku,
    unit: 'strip',
    quantity: 1,
    unitPrice: 100,
    purchasePrice: 60,
    discountAmount: 0,
    vatRate: 0,
    vatAmount: 0,
    lineTotal: 100,
    batchAllocations: [{ batchId: `b-${p.id}`, batchNumber: `B-${p.id}`, expiryDate: '2028-01-01', quantity: 1, purchasePrice: 60 }],
    returnedQuantity: 0,
  }))

  // Total operating expenses = 100.00 inside Dec 2026 (plus 500.00 outside date range that must be excluded)
  const expenses: Expense[] = [
    {
      id: 'exp-in',
      title: 'Store Rent Share',
      categoryId: 'cat-rent',
      categoryName: 'Rent',
      amount: 100,
      paymentMethod: 'cash',
      expenseDate: '2026-12-10',
      notes: '',
      createdBy: 'Admin',
      createdAt: '2026-12-10T10:00:00.000Z',
    },
    {
      id: 'exp-out',
      title: 'November Utilities',
      categoryId: 'cat-util',
      categoryName: 'Utilities',
      amount: 500,
      paymentMethod: 'cash',
      expenseDate: '2026-11-15',
      notes: '',
      createdBy: 'Admin',
      createdAt: '2026-11-15T10:00:00.000Z',
    },
  ]

  const breakdown = calculateCompanyPerformanceBreakdown({
    sales,
    saleItems,
    products,
    expenses,
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31',
  })

  const commercial = calculateCommercialProfitAnalysis({
    sales,
    saleItems,
    returns: [],
    expenses,
    products,
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31',
  })

  assert.equal(breakdown.length, 3)
  // 100 / 3 = 33.33 each -> 0.01 residual reconciled on rows[0] -> 33.34, 33.33, 33.33
  assert.equal(breakdown[0].allocatedExpense, 33.34)
  assert.equal(breakdown[1].allocatedExpense, 33.33)
  assert.equal(breakdown[2].allocatedExpense, 33.33)

  const sumAllocated = roundBdt(breakdown.reduce((sum, r) => sum + r.allocatedExpense, 0))
  const sumEstNetProfit = roundBdt(breakdown.reduce((sum, r) => sum + r.estimatedNetProfit, 0))

  assert.equal(sumAllocated, 100)
  assert.equal(sumAllocated, commercial.operatingExpenses)
  assert.equal(sumEstNetProfit, 20)
  assert.equal(sumEstNetProfit, commercial.netOperatingProfit)
})

test('3. Company Performance handles zero net sales safely without NaN or negative division', () => {
  const products: Product[] = [
    {
      id: 'p-z',
      name: 'Returned Med',
      genericName: 'Generic',
      brand: 'ZeroCo',
      sku: 'Z-1',
      barcode: 'Z-1',
      categoryId: 'c1',
      categoryName: 'General',
      manufacturer: 'ZeroCo Pharma',
      description: '',
      purchasePrice: 50,
      sellingPrice: 80,
      wholesalePrice: 70,
      unit: 'strip',
      stock: 10,
      minStock: 2,
      batchNumber: 'BZ1',
      manufacturingDate: '2026-01-01',
      expiryDate: '2028-01-01',
      prescriptionRequired: false,
      vatRate: 0,
      imageUrl: '',
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]

  const sales: Sale[] = [
    {
      id: 's-comp',
      invoiceNumber: 'INV-COMP-1',
      customerId: 'c1',
      customerName: 'Walk-in',
      itemsCount: 1,
      subtotal: 80,
      discountType: 'fixed',
      discountValue: 80,
      discountAmount: 80,
      insuranceAmount: 0,
      deliveryCharge: 0,
      vatRate: 0,
      vatAmount: 0,
      grandTotal: 0,
      paidAmount: 0,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      status: 'completed',
      cashierId: 'st-1',
      cashierName: 'Admin',
      createdAt: '2026-12-10T10:00:00.000Z',
    },
  ]

  const saleItems: SaleItem[] = [
    {
      id: 'si-comp',
      saleId: 's-comp',
      productId: 'p-z',
      productName: 'Returned Med',
      sku: 'Z-1',
      unit: 'strip',
      quantity: 1,
      unitPrice: 80,
      purchasePrice: 50,
      discountAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      lineTotal: 80,
      returnedQuantity: 0,
    },
  ]

  const expenses: Expense[] = [
    {
      id: 'exp-z',
      title: 'Electricity',
      categoryId: 'cat-util',
      categoryName: 'Utilities',
      amount: 250,
      paymentMethod: 'cash',
      expenseDate: '2026-12-10',
      notes: '',
      createdBy: 'Admin',
      createdAt: '2026-12-10T10:00:00.000Z',
    },
  ]

  const breakdown = calculateCompanyPerformanceBreakdown({
    sales,
    saleItems,
    products,
    expenses,
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31',
  })

  assert.equal(breakdown.length, 1)
  assert.equal(breakdown[0].netSales, 0)
  assert.equal(breakdown[0].grossProfit, -50)
  assert.equal(breakdown[0].allocatedExpense, 0)
  assert.equal(breakdown[0].estimatedNetProfit, -50)
  assert.equal(Number.isNaN(breakdown[0].allocatedExpense), false)
  assert.equal(Number.isNaN(breakdown[0].estimatedNetProfit), false)
})

test('4. Slow-stock 30/60/90-day classification assigns highest applicable age threshold without duplicates', () => {
  const referenceDate = new Date('2026-12-15T00:00:00.000Z')
  const makeSlowProduct = (id: string, name: string, createdAt: string): Product => ({
    id,
    name,
    genericName: name,
    brand: 'TestBrand',
    sku: `SKU-${id}`,
    barcode: `BC-${id}`,
    categoryId: 'c1',
    categoryName: 'General',
    manufacturer: 'Test Pharma',
    description: '',
    purchasePrice: 100,
    sellingPrice: 150,
    wholesalePrice: 120,
    unit: 'box',
    stock: 10,
    minStock: 2,
    batchNumber: `B-${id}`,
    manufacturingDate: '2026-01-01',
    expiryDate: '2028-01-01',
    prescriptionRequired: false,
    vatRate: 0,
    imageUrl: '',
    status: 'active',
    createdAt,
    updatedAt: createdAt,
  })

  const products: Product[] = [
    makeSlowProduct('p-new', 'Brand New Med', '2026-12-05T00:00:00.000Z'), // 10 days old -> NOT slow-moving
    makeSlowProduct('p-30', 'Slow 40d Med', '2026-11-05T00:00:00.000Z'),  // 40 days old -> 30+ Days
    makeSlowProduct('p-60', 'Slow 70d Med', '2026-10-06T00:00:00.000Z'),  // 70 days old -> 60+ Days
    makeSlowProduct('p-90', 'Slow 100d Med', '2026-09-06T00:00:00.000Z'), // 100 days old -> 90+ Days
  ]

  const batches: Batch[] = products.map((p) => ({
    id: `b-${p.id}`,
    productId: p.id,
    productName: p.name,
    batchNumber: `B-${p.id}`,
    manufacturingDate: '2026-01-01',
    expiryDate: '2028-01-01',
    quantity: 10,
    availableQuantity: 10,
    purchasePrice: 100,
    sellingPrice: 150,
    status: 'active',
  }))

  const intel = calculateProductIntelligence({
    products,
    batches,
    sales: [],
    saleItems: [],
    referenceDate,
  })

  const classified = Array.from(intel.byProductId.values())
    .filter((i) => i.slowMoving30 && i.availableBatchStock > 0)
    .map((i) => ({
      productId: i.productId,
      tier: i.slowMoving90 ? '90+ Days' : i.slowMoving60 ? '60+ Days' : '30+ Days',
    }))

  assert.equal(classified.length, 3)
  assert.deepEqual(classified, [
    { productId: 'p-30', tier: '30+ Days' },
    { productId: 'p-60', tier: '60+ Days' },
    { productId: 'p-90', tier: '90+ Days' },
  ])
  // Verify uniqueness (no product appears in multiple buckets)
  assert.equal(new Set(classified.map((c) => c.productId)).size, classified.length)
})
