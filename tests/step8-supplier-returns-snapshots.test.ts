import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildDisposalRegister,
  buildStockPositionSummary,
  buildSupplierDueLedger,
  calculateCommercialProfitAnalysis,
  compareStockSnapshots,
  formatNextSnapshotNumber,
  isPurchaseReturnCreditApplied,
} from '../src/utils/calculations'
import type {
  Batch,
  Expense,
  Payment,
  Product,
  Purchase,
  ReturnRecord,
  StockMovement,
  StockSnapshot,
  Supplier,
} from '../src/types'

test('1. Supplier Due Ledger: exact accounting identity, no double-counting of credit notes, pending credit notes excluded, and FIFO aging', () => {
  const supplier: Supplier = {
    id: 'sup-1',
    name: 'Square Distribution',
    phone: '01700000000',
    openingBalance: 1000,
    outstandingDue: 3500,
    totalSupplied: 8000,
    totalOrders: 2,
    createdAt: '2026-08-01T10:00:00.000Z',
    updatedAt: '2026-12-09T10:00:00.000Z',
  }

  const purchases: Purchase[] = [
    {
      id: 'pur-draft',
      purchaseNumber: 'PUR-2026-0000',
      supplierInvoiceNo: 'DRAFT',
      supplierId: 'sup-1',
      supplierName: 'Square Distribution',
      purchaseDate: '2026-12-01',
      itemsCount: 10,
      subtotal: 9999,
      discountAmount: 0,
      vatAmount: 0,
      shippingCost: 0,
      grandTotal: 9999,
      paidAmount: 0,
      dueAmount: 9999,
      paymentMethod: 'bank_transfer',
      paymentStatus: 'due',
      stockReceived: false,
      status: 'draft',
      createdBy: 'Admin',
      createdAt: '2026-12-01T08:00:00.000Z',
    },
    {
      id: 'pur-1',
      purchaseNumber: 'PUR-2026-0001',
      supplierInvoiceNo: 'INV-101',
      supplierId: 'sup-1',
      supplierName: 'Square Distribution',
      purchaseDate: '2026-10-15', // 55 days old on 2026-12-09 -> 31-60d bucket
      itemsCount: 50,
      subtotal: 5000,
      discountAmount: 0,
      vatAmount: 0,
      shippingCost: 0,
      grandTotal: 5000,
      paidAmount: 2000,
      dueAmount: 3000,
      paymentMethod: 'bank_transfer',
      paymentStatus: 'partial',
      stockReceived: true,
      status: 'received',
      createdBy: 'Admin',
      createdAt: '2026-10-15T10:00:00.000Z',
    },
    {
      id: 'pur-2',
      purchaseNumber: 'PUR-2026-0002',
      supplierInvoiceNo: 'INV-102',
      supplierId: 'sup-1',
      supplierName: 'Square Distribution',
      purchaseDate: '2026-12-01', // 8 days old -> 0-30d bucket
      itemsCount: 30,
      subtotal: 3000,
      discountAmount: 0,
      vatAmount: 0,
      shippingCost: 0,
      grandTotal: 3000,
      paidAmount: 0,
      dueAmount: 3000,
      paymentMethod: 'bank_transfer',
      paymentStatus: 'due',
      stockReceived: true,
      status: 'received',
      createdBy: 'Admin',
      createdAt: '2026-12-01T10:00:00.000Z',
    },
  ]

  const payments: Payment[] = [
    {
      id: 'pay-1',
      paymentNumber: 'PAY-2026-0001',
      entityType: 'purchase',
      entityId: 'sup-1',
      entityName: 'Square Distribution',
      referenceId: 'pur-1',
      referenceNo: 'PUR-2026-0001',
      direction: 'out',
      amount: 2000,
      method: 'bank_transfer',
      recordedBy: 'Admin',
      createdAt: '2026-10-15T10:05:00.000Z',
    },
    {
      id: 'pay-2',
      paymentNumber: 'SPAY-2026-0001',
      entityType: 'supplier',
      entityId: 'sup-1',
      entityName: 'Square Distribution',
      direction: 'out',
      amount: 2500,
      method: 'cash',
      recordedBy: 'Admin',
      createdAt: '2026-11-10T10:00:00.000Z',
    },
    // Paired 'in' refund entry for ret-confirmed — MUST NOT be double-counted!
    {
      id: 'pay-ret-pair',
      paymentNumber: 'PREF-2026-0001',
      entityType: 'supplier',
      entityId: 'sup-1',
      entityName: 'Square Distribution',
      referenceId: 'pur-1',
      referenceNo: 'PRT-2026-0001',
      direction: 'in',
      amount: 1000,
      method: 'bank_transfer',
      recordedBy: 'Admin',
      createdAt: '2026-11-15T10:00:00.000Z',
    },
  ]

  const returns: ReturnRecord[] = [
    {
      id: 'ret-confirmed',
      returnNumber: 'PRT-2026-0001',
      returnType: 'purchase_return',
      referenceId: 'pur-1',
      referenceNo: 'PUR-2026-0001',
      partyId: 'sup-1',
      partyName: 'Square Distribution',
      items: [],
      totalAmount: 1000,
      refundMethod: 'bank_transfer',
      reason: 'Damaged carton',
      creditNoteStatus: 'credit_note_received',
      creditNoteNumber: 'CN-2026-01',
      creditNoteApplied: true,
      creditNoteConfirmedAt: '2026-11-15T10:00:00.000Z',
      processedBy: 'Admin',
      createdAt: '2026-11-14T10:00:00.000Z',
    },
    {
      id: 'ret-pending',
      returnNumber: 'PRT-2026-0002',
      returnType: 'purchase_return',
      referenceId: 'pur-2',
      referenceNo: 'PUR-2026-0002',
      partyId: 'sup-1',
      partyName: 'Square Distribution',
      items: [],
      totalAmount: 600,
      refundMethod: 'bank_transfer',
      reason: 'Near expiry return awaiting CN',
      creditNoteStatus: 'sent_to_supplier',
      creditNoteApplied: false,
      processedBy: 'Admin',
      createdAt: '2026-12-05T10:00:00.000Z',
    },
  ]

  const ledger = buildSupplierDueLedger({
    supplier,
    purchases,
    payments,
    returns,
    referenceDate: new Date('2026-12-09T12:00:00Z'),
  })

  // Draft PO excluded -> Total billed = 5000 + 3000 = 8000
  assert.equal(ledger.openingBalance, 1000)
  assert.equal(ledger.totalBilled, 8000)
  // Paid = 2000 + 2500 = 4500 (PREF 'in' is NOT counted as a payment)
  assert.equal(ledger.totalPaid, 4500)
  // Confirmed credits = 1000; pending = 600 (1 pending)
  assert.equal(ledger.totalConfirmedCredits, 1000)
  assert.equal(ledger.pendingCreditNotesValue, 600)
  assert.equal(ledger.pendingCreditNotesCount, 1)
  // Closing = 1000 + 8000 - 4500 - 1000 = 3500
  assert.equal(ledger.closingBalance, 3500)
  assert.equal(ledger.entries[ledger.entries.length - 1].runningBalance, 3500)

  // FIFO Aging: Total credits+payments = 5500 clears Opening (1000, >90d) + 4500 of PUR-1 (5000, 55d)
  // Remaining: 500 in 31-60d + 3000 in 0-30d = 3500
  assert.equal(ledger.aging.days90Plus, 0)
  assert.equal(ledger.aging.days61to90, 0)
  assert.equal(ledger.aging.days31to60, 500)
  assert.equal(ledger.aging.days0to30, 3000)
  assert.equal(ledger.aging.totalAgedDue, 3500)
})

test('2. Backward-compatible credit note status resolution (legacy vs pending vs confirmed)', () => {
  // Legacy pre-Step 8 purchase return (no creditNoteStatus or creditNoteApplied)
  assert.equal(
    isPurchaseReturnCreditApplied({ returnType: 'purchase_return' }),
    true
  )
  // Step 8 pending credit note
  assert.equal(
    isPurchaseReturnCreditApplied({
      returnType: 'purchase_return',
      creditNoteStatus: 'sent_to_supplier',
      creditNoteApplied: false,
    }),
    false
  )
  // Step 8 confirmed credit note
  assert.equal(
    isPurchaseReturnCreditApplied({
      returnType: 'purchase_return',
      creditNoteStatus: 'credit_note_received',
      creditNoteApplied: true,
    }),
    true
  )
  // Sales return is never treated as supplier credit note
  assert.equal(isPurchaseReturnCreditApplied({ returnType: 'sale_return' }), false)
})

test('3. Expire & Damage Disposal Register aggregates write-offs, GRN quarantines, and unlogged expired batches without double-counting', () => {
  const movements: StockMovement[] = [
    {
      id: 'm-1',
      productId: 'p1',
      productName: 'Napa 500mg',
      sku: 'NP-500',
      batchId: 'b-dmg',
      batchNumber: 'B1-DMG',
      type: 'damaged',
      quantityChange: 0, // GRN damaged-on-arrival logs qtyChange=0, totalValue=500
      previousStock: 100,
      newStock: 100,
      unitCost: 50,
      totalValue: 500,
      referenceType: 'purchase',
      referenceNo: 'GRN-2026-0001',
      reason: 'Damaged on arrival (10 u)',
      performedBy: 'Admin',
      createdAt: '2026-12-01T10:00:00.000Z',
    },
    {
      id: 'm-2',
      productId: 'p2',
      productName: 'Seclo 20mg',
      sku: 'SC-20',
      batchId: 'b-exp-logged',
      batchNumber: 'B2-EXP',
      type: 'expired',
      quantityChange: -5,
      previousStock: 20,
      newStock: 15,
      unitCost: 40,
      totalValue: 200,
      referenceType: 'adjustment',
      reason: 'Expired shelf write-off',
      performedBy: 'Pharmacist',
      createdAt: '2026-12-05T10:00:00.000Z',
    },
  ]

  const batches: Batch[] = [
    // Already represented in m-1 -> must NOT double-count
    {
      id: 'b-dmg',
      productId: 'p1',
      productName: 'Napa 500mg',
      sku: 'NP-500',
      batchNumber: 'B1-DMG',
      manufacturingDate: '2025-01-01',
      expiryDate: '2028-01-01',
      quantity: 10,
      initialQuantity: 10,
      purchasePrice: 50,
      sellingPrice: 65,
      status: 'damaged',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
    // Unlogged naturally expired batch -> MUST appear in disposal register
    {
      id: 'b-exp-unlogged',
      productId: 'p3',
      productName: 'Old Syrup',
      sku: 'OS-1',
      batchNumber: 'OLD-1',
      manufacturingDate: '2024-01-01',
      expiryDate: '2025-06-01',
      quantity: 4,
      initialQuantity: 10,
      purchasePrice: 75,
      sellingPrice: 100,
      status: 'active',
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2025-06-01T00:00:00.000Z',
    },
  ]

  const register = buildDisposalRegister({ stockMovements: movements, batches })
  assert.equal(register.rows.length, 3)
  assert.equal(register.damagedUnits, 10)
  assert.equal(register.damagedLossValue, 500)
  assert.equal(register.expiredUnits, 9) // 5 logged + 4 unlogged
  assert.equal(register.expiredLossValue, 500) // 200 + 300
  assert.equal(register.totalUnits, 19)
  assert.equal(register.totalLossValue, 1000)
})

test('4. Stock Position Summary, Immutable Snapshot Numbering, and Snapshot Variance Comparison', () => {
  const products: Product[] = [
    {
      id: 'p-ph',
      name: 'Napa Extend',
      genericName: 'Paracetamol',
      brand: 'Beximco',
      sku: 'PH-1',
      barcode: '1001',
      categoryId: 'c1',
      categoryName: 'Analgesics',
      manufacturer: 'Beximco',
      description: '',
      purchasePrice: 10,
      sellingPrice: 15,
      mrp: 16,
      wholesalePrice: 12,
      unit: 'box',
      stock: 20,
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
      id: 'p-np',
      name: 'Baby Wipes',
      genericName: 'Wipes',
      brand: 'Care',
      sku: 'NP-1',
      barcode: '1002',
      categoryId: 'c2',
      categoryName: 'Baby Care',
      manufacturer: 'Care Ltd',
      description: '',
      purchasePrice: 100,
      sellingPrice: 140,
      mrp: 150,
      wholesalePrice: 120,
      unit: 'pack',
      stock: 10,
      minStock: 2,
      batchNumber: 'B2',
      manufacturingDate: '2026-01-01',
      expiryDate: '2028-12-31',
      prescriptionRequired: false,
      productType: 'non_pharmacy',
      vatRate: 0,
      imageUrl: '',
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]

  const batchesBase: Batch[] = [
    {
      id: 'b1',
      productId: 'p-ph',
      productName: 'Napa Extend',
      sku: 'PH-1',
      batchNumber: 'B1',
      manufacturingDate: '2026-01-01',
      expiryDate: '2028-12-31',
      quantity: 20,
      initialQuantity: 20,
      purchasePrice: 10,
      sellingPrice: 15,
      mrp: 16,
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    // Expired batch excluded from sellable units & cost valuation
    {
      id: 'b1-exp',
      productId: 'p-ph',
      productName: 'Napa Extend',
      sku: 'PH-1',
      batchNumber: 'B1-OLD',
      manufacturingDate: '2024-01-01',
      expiryDate: '2025-01-01',
      quantity: 5,
      initialQuantity: 5,
      purchasePrice: 9,
      sellingPrice: 15,
      status: 'expired',
      createdAt: '2024-01-01',
      updatedAt: '2025-01-01',
    },
    {
      id: 'b2',
      productId: 'p-np',
      productName: 'Baby Wipes',
      sku: 'NP-1',
      batchNumber: 'B2',
      manufacturingDate: '2026-01-01',
      expiryDate: '2028-12-31',
      quantity: 10,
      initialQuantity: 10,
      purchasePrice: 100,
      sellingPrice: 140,
      mrp: 150,
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]

  const basePos = buildStockPositionSummary({ products, batches: batchesBase })
  assert.equal(basePos.pharmacyUnits, 20)
  assert.equal(basePos.pharmacyCostValue, 200)
  assert.equal(basePos.nonPharmacyUnits, 10)
  assert.equal(basePos.nonPharmacyCostValue, 1000)
  assert.equal(basePos.totalExpiredUnits, 5)
  assert.equal(basePos.totalCostValue, 1200)

  const seq = formatNextSnapshotNumber(2026, 2, ['SNP-2026-0001', 'SNP-2026-0005'])
  assert.equal(seq.snapshotNumber, 'SNP-2026-0006')
  assert.equal(seq.nextSeq, 6)

  // Simulate later stock change: sold 5 units of Napa Extend, received +4 units of Baby Wipes
  const batchesAfter: Batch[] = [
    { ...batchesBase[0], quantity: 15 },
    batchesBase[1],
    { ...batchesBase[2], quantity: 14 },
  ]
  const afterPos = buildStockPositionSummary({ products, batches: batchesAfter })

  const baseSnap: Pick<StockSnapshot, 'label' | 'items'> = {
    label: 'Morning Opening',
    items: basePos.items,
  }
  const targetSnap: Pick<StockSnapshot, 'label' | 'items'> = {
    label: 'Evening Closing',
    items: afterPos.items,
  }

  const cmp = compareStockSnapshots(baseSnap, targetSnap)
  assert.equal(cmp.baselineTotalUnits, 30)
  assert.equal(cmp.targetTotalUnits, 29)
  assert.equal(cmp.netQtyVariance, -1)
  // Cost variance: -5*10 (-50) + 4*100 (+400) = +350
  assert.equal(cmp.netCostVariance, 350)
  assert.equal(cmp.changedProductsCount, 2)
})

test('5. Operating Expense date filtering reconciles cleanly with Net Operating Profit', () => {
  const expenses: Expense[] = [
    {
      id: 'e1',
      expenseNumber: 'EXP-2026-001',
      categoryId: 'cat-rent',
      categoryName: 'Rent',
      title: 'December Shop Rent',
      amount: 15000,
      expenseDate: '2026-12-05',
      paymentMethod: 'bank_transfer',
      createdBy: 'Admin',
      createdAt: '2026-12-05T09:00:00.000Z',
    },
    {
      id: 'e2',
      expenseNumber: 'EXP-2026-002',
      categoryId: 'cat-util',
      categoryName: 'Electricity',
      title: 'November Electricity',
      amount: 3200,
      expenseDate: '2026-11-20',
      paymentMethod: 'cash',
      createdBy: 'Admin',
      createdAt: '2026-11-20T09:00:00.000Z',
    },
  ]

  const decReport = calculateCommercialProfitAnalysis({
    sales: [],
    saleItems: [],
    products: [],
    expenses,
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31',
  })
  assert.equal(decReport.operatingExpenses, 15000)
  assert.equal(decReport.netOperatingProfit, -15000)
  assert.equal(decReport.expenseBreakdown.length, 1)
  assert.equal(decReport.expenseBreakdown[0].category, 'Rent')
})
