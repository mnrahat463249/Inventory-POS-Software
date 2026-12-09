import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calculateCommercialProfitAnalysis,
  calculateTpMrpComparison,
  getSaleDeliverySummary,
  getSaleItemDeliveryProgress,
  roundBdt,
  validateDeliveryDispatch,
} from '../src/utils/calculations'
import type { Batch, Expense, Product, Sale, SaleItem } from '../src/types'

test('1-8. Commercial & Profit: mixed Pharmacy/Non-Pharmacy invoice, discounts, returns, VAT separation, batch COGS, expenses & profitability', () => {
  const products: Product[] = [
    {
      id: 'p-pharma',
      name: 'Cefotaxime 1g',
      genericName: 'Cefotaxime',
      brand: 'Incepta',
      sku: 'PH-01',
      barcode: '111',
      categoryId: 'cat-abx',
      categoryName: 'Antibiotics',
      manufacturer: 'Incepta Pharma',
      description: '',
      purchasePrice: 150,
      sellingPrice: 250,
      mrp: 260,
      wholesalePrice: 200,
      unit: 'vial',
      stock: 20,
      minStock: 5,
      batchNumber: 'B1',
      manufacturingDate: '2026-01-01',
      expiryDate: '2028-12-31',
      prescriptionRequired: true,
      productType: 'pharmacy',
      vatRate: 5,
      imageUrl: '',
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    {
      id: 'p-nonpharma',
      name: 'Baby Lotion',
      genericName: 'Lotion',
      brand: 'Care',
      sku: 'NP-01',
      barcode: '222',
      categoryId: 'cat-care',
      categoryName: 'Personal Care',
      manufacturer: 'Care Ltd',
      description: '',
      purchasePrice: 180,
      sellingPrice: 200,
      mrp: 220,
      wholesalePrice: 190,
      unit: 'bottle',
      stock: 20,
      minStock: 5,
      batchNumber: 'B2',
      manufacturingDate: '2026-01-01',
      expiryDate: '2028-12-31',
      prescriptionRequired: false,
      productType: 'non_pharmacy',
      vatRate: 5,
      imageUrl: '',
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    {
      id: 'p-loss',
      name: 'Clearance Item',
      genericName: 'Clearance',
      brand: 'Demo',
      sku: 'LS-01',
      barcode: '333',
      categoryId: 'cat-care',
      categoryName: 'Personal Care',
      manufacturer: 'Care Ltd',
      description: '',
      purchasePrice: 120,
      sellingPrice: 100,
      mrp: 150,
      wholesalePrice: 100,
      unit: 'box',
      stock: 10,
      minStock: 2,
      batchNumber: 'B3',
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

  // Mixed invoice s1:
  // Line 1 (Pharmacy): 4 * 250 = 1000, itemDisc = 100 -> afterItem = 900
  // Line 2 (Non-Pharmacy): 5 * 200 = 1000, itemDisc = 0 -> afterItem = 1000
  // Sale subtotal = 2000, afterItemDisc = 1900, invoiceDisc = 10% (190) -> total discountAmount = 290
  // Line 1 invoiceDisc = 90 -> netBeforeRet = 810, salesVat (5%) = 40.50
  // Line 2 invoiceDisc = 100 -> netBeforeRet = 900, salesVat (5%) = 45.00
  // Partial return on Line 1: 2 units returned -> returnSubtotal = 405, returnVat = 20.25
  // Remaining Line 1 netSales = 405, netUnits = 2, batch COGS = 2 * 150 = 300 -> Gross Profit = 105 (25.93%)
  // Remaining Line 2 netSales = 900, netUnits = 5, batch COGS = 5 * 180 = 900 -> Gross Profit = 0 (0% -> low-margin!)
  const sales: Sale[] = [
    {
      id: 's1',
      invoiceNumber: 'INV-2026-5001',
      customerId: 'c1',
      customerName: 'Customer A',
      itemsCount: 9,
      subtotal: 2000,
      discountType: 'percent',
      discountValue: 10,
      discountAmount: 290,
      insuranceAmount: 0,
      deliveryCharge: 50,
      vatRate: 5,
      vatAmount: 85.5,
      grandTotal: 1845.5,
      paidAmount: 1845.5,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      status: 'partial_return',
      cashierId: 'st1',
      cashierName: 'Admin',
      createdAt: '2026-12-08T10:00:00.000Z',
    },
    // Loss-making sale s2: 2 * 100 = 200, COGS = 2 * 120 = 240 -> Gross Profit = -40
    {
      id: 's2',
      invoiceNumber: 'INV-2026-5002',
      customerId: 'c1',
      customerName: 'Customer B',
      itemsCount: 2,
      subtotal: 200,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      deliveryCharge: 0,
      vatRate: 0,
      vatAmount: 0,
      grandTotal: 200,
      paidAmount: 200,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      status: 'completed',
      cashierId: 'st1',
      cashierName: 'Admin',
      createdAt: '2026-12-08T12:00:00.000Z',
    },
  ]

  const saleItems: SaleItem[] = [
    {
      id: 'si1',
      saleId: 's1',
      productId: 'p-pharma',
      productName: 'Cefotaxime 1g',
      sku: 'PH-01',
      unit: 'vial',
      quantity: 4,
      unitPrice: 250,
      purchasePrice: 150,
      discountAmount: 100,
      vatRate: 5,
      vatAmount: 45,
      lineTotal: 900,
      batchAllocations: [
        { batchId: 'b1', batchNumber: 'B1', expiryDate: '2028-12-31', quantity: 4, purchasePrice: 150, returnedQuantity: 2 },
      ],
      returnedQuantity: 2,
    },
    {
      id: 'si2',
      saleId: 's1',
      productId: 'p-nonpharma',
      productName: 'Baby Lotion',
      sku: 'NP-01',
      unit: 'bottle',
      quantity: 5,
      unitPrice: 200,
      purchasePrice: 180,
      discountAmount: 0,
      vatRate: 5,
      vatAmount: 50,
      lineTotal: 1000,
      batchAllocations: [
        { batchId: 'b2', batchNumber: 'B2', expiryDate: '2028-12-31', quantity: 5, purchasePrice: 180, returnedQuantity: 0 },
      ],
      returnedQuantity: 0,
    },
    {
      id: 'si3',
      saleId: 's2',
      productId: 'p-loss',
      productName: 'Clearance Item',
      sku: 'LS-01',
      unit: 'box',
      quantity: 2,
      unitPrice: 100,
      purchasePrice: 120,
      discountAmount: 0,
      vatRate: 0,
      vatAmount: 0,
      lineTotal: 200,
      batchAllocations: [
        { batchId: 'b3', batchNumber: 'B3', expiryDate: '2028-12-31', quantity: 2, purchasePrice: 120, returnedQuantity: 0 },
      ],
      returnedQuantity: 0,
    },
  ]

  const expenses: Expense[] = [
    {
      id: 'e1',
      expenseNumber: 'EXP-1',
      categoryId: 'ec1',
      categoryName: 'Rent',
      title: 'Shop Rent',
      amount: 50,
      expenseDate: '2026-12-08',
      paymentMethod: 'cash',
      recordedBy: 'Admin',
      createdAt: '2026-12-08T14:00:00.000Z',
    },
  ]

  const analysis = calculateCommercialProfitAnalysis({
    sales,
    saleItems,
    products,
    expenses,
    dateFrom: '2026-12-08',
    dateTo: '2026-12-08',
  })

  // Gross Sales = 1000 + 1000 + 200 = 2200
  assert.equal(analysis.grossSales, 2200)
  assert.equal(analysis.itemDiscounts, 100)
  assert.equal(analysis.invoiceDiscounts, 190)
  assert.equal(analysis.returnsSubtotal, 405)
  // Net Sales (ex-VAT) = 405 + 900 + 200 = 1505
  assert.equal(analysis.netSales, 1505)
  // VAT separated from profit: salesVat = 85.50, returnVat = 20.25 -> netVatLiability = 65.25
  assert.equal(analysis.salesVat, 85.5)
  assert.equal(analysis.returnVat, 20.25)
  assert.equal(analysis.netVatLiability, 65.25)
  // Batch COGS = 300 + 900 + 240 = 1440
  assert.equal(analysis.cogs, 1440)
  // Gross Profit = 1505 - 1440 = 65 (VAT NOT included!)
  assert.equal(analysis.grossProfit, 65)
  // Operating Expenses = 50 -> Net Operating Profit = 65 - 50 = 15
  assert.equal(analysis.operatingExpenses, 50)
  assert.equal(analysis.netOperatingProfit, 15)
  assert.equal(analysis.grossProfitMargin, roundBdt((65 / 1505) * 100))
  assert.equal(analysis.netProfitMargin, roundBdt((15 / 1505) * 100))

  // Mixed invoice Pharmacy vs Non-Pharmacy allocation
  const pharma = analysis.classificationBreakdown.find((c) => c.classification === 'pharmacy')
  const nonPharma = analysis.classificationBreakdown.find((c) => c.classification === 'non_pharmacy')
  assert.equal(pharma?.netSales, 405)
  assert.equal(pharma?.cogs, 300)
  assert.equal(pharma?.grossProfit, 105)
  assert.equal(nonPharma?.netSales, 1100) // 900 + 200
  assert.equal(nonPharma?.cogs, 1140) // 900 + 240
  assert.equal(nonPharma?.grossProfit, -40)

  // Profitability lists
  assert.equal(analysis.bestPerformingProducts[0]?.productId, 'p-pharma')
  assert.equal(analysis.lowMarginProducts[0]?.productId, 'p-nonpharma')
  assert.equal(analysis.lossMakingProducts[0]?.productId, 'p-loss')
  assert.equal(analysis.categoryBreakdown.length, 2)
  assert.equal(analysis.expenseBreakdown[0]?.category, 'Rent')

  // TP-MRP Comparison using active batch TP
  const batches: Batch[] = [
    {
      id: 'b1',
      productId: 'p-pharma',
      productName: 'Cefotaxime 1g',
      sku: 'PH-01',
      batchNumber: 'B1',
      manufacturingDate: '2026-01-01',
      expiryDate: '2028-12-31',
      quantity: 20,
      initialQuantity: 20,
      purchasePrice: 150,
      sellingPrice: 250,
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]
  const tpMrp = calculateTpMrpComparison(products, batches)
  const cefoRow = tpMrp.find((r) => r.productId === 'p-pharma')
  assert.equal(cefoRow?.weightedBatchTp, 150)
  assert.equal(cefoRow?.mrp, 260)
  assert.equal(cefoRow?.mrpProfitPerUnit, 110)
  assert.equal(cefoRow?.mrpMarginPct, roundBdt((110 / 260) * 100))
})

test('9-12. Sales Delivery: partial delivery, over-delivery blocking, status transitions, and historical invoices without delivery fields', () => {
  // Historical invoice with NO deliveryStatus or deliveredQuantity
  const legacySale: Pick<Sale, 'invoiceNumber' | 'deliveryStatus' | 'deliveryCharge' | 'status'> = {
    invoiceNumber: 'INV-2026-1001',
    deliveryCharge: 0,
    status: 'completed',
  }
  const legacyItem: SaleItem = {
    id: 'si-1',
    saleId: 's1',
    productId: 'p1',
    productName: 'Napa Extra',
    sku: 'NAPA-01',
    unit: 'box',
    quantity: 10,
    unitPrice: 100,
    purchasePrice: 60,
    discountAmount: 0,
    vatRate: 0,
    vatAmount: 0,
    lineTotal: 1000,
    batchAllocations: [],
    returnedQuantity: 2, // 2 returned -> only 8 deliverable!
  }

  const prog0 = getSaleItemDeliveryProgress(legacySale, legacyItem)
  assert.equal(prog0.deliverable, 8)
  assert.equal(prog0.delivered, 0)
  assert.equal(prog0.remaining, 8)
  assert.equal(getSaleDeliverySummary(legacySale, [legacyItem]).status, 'pending')

  // Partial delivery #1: 5 of 8 -> status becomes partial_delivered
  const d1 = validateDeliveryDispatch({
    sale: legacySale,
    saleItems: [legacyItem],
    dispatchLines: [{ saleItemId: 'si-1', quantityToDeliver: 5 }],
  })
  assert.equal(d1.nextStatus, 'partial_delivered')
  assert.equal(d1.updates[0].nextDeliveredTotal, 5)

  // Over-delivery attempt: 4 > 3 remaining -> MUST throw!
  const itemAfterD1: SaleItem = { ...legacyItem, deliveredQuantity: 5 }
  const saleAfterD1 = { ...legacySale, deliveryStatus: 'partial_delivered' as const }
  assert.throws(
    () =>
      validateDeliveryDispatch({
        sale: saleAfterD1,
        saleItems: [itemAfterD1],
        dispatchLines: [{ saleItemId: 'si-1', quantityToDeliver: 4 }],
      }),
    /Remaining deliverable quantity is only 3/i
  )

  // Partial delivery #2: remaining 3 -> status automatically becomes delivered!
  const d2 = validateDeliveryDispatch({
    sale: saleAfterD1,
    saleItems: [itemAfterD1],
    dispatchLines: [{ saleItemId: 'si-1', quantityToDeliver: 3 }],
  })
  assert.equal(d2.nextStatus, 'delivered')
  assert.equal(d2.updates[0].nextDeliveredTotal, 8)

  // Cancelling delivery without dispatching works; cancelling while dispatching throws
  const cancelOk = validateDeliveryDispatch({
    sale: legacySale,
    saleItems: [legacyItem],
    dispatchLines: [],
    requestedStatus: 'cancelled',
  })
  assert.equal(cancelOk.nextStatus, 'cancelled')
  assert.throws(
    () =>
      validateDeliveryDispatch({
        sale: legacySale,
        saleItems: [legacyItem],
        dispatchLines: [{ saleItemId: 'si-1', quantityToDeliver: 1 }],
        requestedStatus: 'cancelled',
      }),
    /Cannot cancel delivery/i
  )
})
