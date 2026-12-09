import test from 'node:test'
import assert from 'node:assert/strict'
import { calculateCompanyPerformanceBreakdown } from '../src/utils/calculations'
import type { Product, Sale, SaleItem } from '../src/types'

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
})
