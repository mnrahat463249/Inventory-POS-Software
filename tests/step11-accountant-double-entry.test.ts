import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calculateDailyCashDrawerSummary,
  calculateSimpleBalanceSheet,
  calculateTrialBalance,
  DEFAULT_CHART_OF_ACCOUNTS,
  formatNextJournalNumber,
  validateJournalEntryLines,
} from '../src/utils/calculations'
import type {
  Account,
  Batch,
  Customer,
  Expense,
  FixedAsset,
  JournalEntry,
  Payment,
  Product,
  Supplier,
} from '../src/types'

test('1. Double-Entry Journal Validation strictly enforces balanced debits === credits and rejects unbalanced/invalid entries', () => {
  assert.ok(DEFAULT_CHART_OF_ACCOUNTS.length >= 10)

  const valid = validateJournalEntryLines([
    { accountId: 'a1', accountCode: '1010', accountName: 'Cash Drawer', debit: 25000, credit: 0 },
    { accountId: 'a2', accountCode: '3010', accountName: 'Owner Capital', debit: 0, credit: 25000 },
  ])
  assert.equal(valid.totalDebit, 25000)
  assert.equal(valid.totalCredit, 25000)

  assert.throws(
    () =>
      validateJournalEntryLines([
        { accountId: 'a1', accountCode: '1010', accountName: 'Cash', debit: 1000, credit: 0 },
        { accountId: 'a2', accountCode: '3010', accountName: 'Capital', debit: 0, credit: 900 },
      ]),
    /unbalanced/i
  )

  assert.throws(
    () =>
      validateJournalEntryLines([
        { accountId: 'a1', accountCode: '1010', accountName: 'Cash', debit: 500, credit: 500 },
        { accountId: 'a2', accountCode: '3010', accountName: 'Capital', debit: 0, credit: 0 },
      ]),
    /both Debit and Credit/i
  )

  const seq = formatNextJournalNumber(2026, 4, ['JRN-2026-0001', 'JRN-2026-0012'])
  assert.equal(seq.entryNumber, 'JRN-2026-0013')
  assert.equal(seq.nextSeq, 13)
})

test('2. Daily Cash Drawer reconciles opening float, cash sales, refunds, cash expenses, supplier cash payouts, and variance', () => {
  const payments: Payment[] = [
    {
      id: 'p1',
      paymentNumber: 'PAY-1',
      entityType: 'sale',
      entityId: 'c1',
      entityName: 'Walk-in',
      direction: 'in',
      amount: 12000,
      method: 'cash',
      recordedBy: 'Admin',
      createdAt: '2026-12-10T04:30:00.000Z', // 10:30 AM BDT on 2026-12-10
    },
    {
      id: 'p2-bkash',
      paymentNumber: 'PAY-2',
      entityType: 'sale',
      entityId: 'c1',
      entityName: 'Walk-in',
      direction: 'in',
      amount: 8000,
      method: 'bkash', // Non-cash -> excluded from physical cash drawer
      recordedBy: 'Admin',
      createdAt: '2026-12-10T05:00:00.000Z',
    },
    {
      id: 'p3-refund',
      paymentNumber: 'REF-1',
      entityType: 'refund',
      entityId: 'c1',
      entityName: 'Walk-in',
      direction: 'out',
      amount: 500,
      method: 'cash',
      recordedBy: 'Admin',
      createdAt: '2026-12-10T06:00:00.000Z',
    },
    {
      id: 'p4-sup',
      paymentNumber: 'SPAY-1',
      entityType: 'supplier',
      entityId: 's1',
      entityName: 'Square',
      direction: 'out',
      amount: 3000,
      method: 'cash',
      recordedBy: 'Admin',
      createdAt: '2026-12-10T07:00:00.000Z',
    },
  ]

  const expenses: Expense[] = [
    {
      id: 'e1',
      expenseNumber: 'EXP-1',
      categoryId: 'cat-1',
      categoryName: 'Tea & Snacks',
      title: 'Staff Tea',
      amount: 350,
      expenseDate: '2026-12-10',
      paymentMethod: 'cash',
      createdBy: 'Admin',
      createdAt: '2026-12-10T08:00:00.000Z',
    },
    {
      id: 'e2-bank',
      expenseNumber: 'EXP-2',
      categoryId: 'cat-2',
      categoryName: 'Rent',
      title: 'Shop Rent',
      amount: 15000,
      expenseDate: '2026-12-10',
      paymentMethod: 'bank_transfer', // Non-cash -> excluded from cash drawer
      createdBy: 'Admin',
      createdAt: '2026-12-10T08:30:00.000Z',
    },
  ]

  const summary = calculateDailyCashDrawerSummary({
    drawerDate: '2026-12-10',
    openingBalance: 5000,
    manualCashIn: 1000,
    manualCashOut: 150,
    countedClosingBalance: 13950,
    payments,
    expenses,
  })

  // Opening 5000 + Sales 12000 + ManualIn 1000 = 18000
  // Cash Out = Refund 500 + Expense 350 + Supplier 3000 + ManualOut 150 = 4000
  // Expected Closing = 14000; Counted = 13950 -> Variance = -50
  assert.equal(summary.cashSalesIn, 12000)
  assert.equal(summary.cashRefundsOut, 500)
  assert.equal(summary.cashExpensesOut, 350)
  assert.equal(summary.cashSupplierPaymentsOut, 3000)
  assert.equal(summary.expectedClosingBalance, 14000)
  assert.equal(summary.variance, -50)
})

test('3. Trial Balance proves Total Debits === Total Credits and Simple Balance Sheet proves Assets === Liabilities + Equity', () => {
  const accounts: Account[] = [
    { id: 'a1', code: '1010', name: 'Cash Drawer', type: 'asset', openingBalance: 0, isActive: true, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
    { id: 'a2', code: '1500', name: 'Equipment', type: 'asset', openingBalance: 0, isActive: true, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
    { id: 'a3', code: '3010', name: 'Owner Capital', type: 'equity', openingBalance: 0, isActive: true, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
  ]

  const journals: JournalEntry[] = [
    {
      id: 'j1',
      entryNumber: 'JRN-2026-0001',
      entryDate: '2026-12-01',
      description: 'Owner capital injection',
      lines: [
        { accountId: 'a1', accountCode: '1010', accountName: 'Cash Drawer', debit: 100000, credit: 0 },
        { accountId: 'a3', accountCode: '3010', accountName: 'Owner Capital', debit: 0, credit: 100000 },
      ],
      totalDebit: 100000,
      totalCredit: 100000,
      status: 'posted',
      createdBy: 'Admin',
      createdAt: '2026-12-01',
    },
    {
      id: 'j2',
      entryNumber: 'JRN-2026-0002',
      entryDate: '2026-12-02',
      description: 'Buy vaccine fridge with cash',
      lines: [
        { accountId: 'a2', accountCode: '1500', accountName: 'Equipment', debit: 35000, credit: 0 },
        { accountId: 'a1', accountCode: '1010', accountName: 'Cash Drawer', debit: 0, credit: 35000 },
      ],
      totalDebit: 35000,
      totalCredit: 35000,
      status: 'posted',
      createdBy: 'Admin',
      createdAt: '2026-12-02',
    },
  ]

  const tb = calculateTrialBalance({ accounts, journalEntries: journals })
  assert.equal(tb.isBalanced, true)
  assert.equal(tb.totalDebitBalances, 100000) // Cash 65000 + Equip 35000
  assert.equal(tb.totalCreditBalances, 100000) // Capital 100000

  const products: Product[] = [
    {
      id: 'p1',
      name: 'Napa',
      genericName: 'Paracetamol',
      brand: 'Beximco',
      sku: 'N1',
      barcode: '1',
      categoryId: 'c1',
      categoryName: 'OTC',
      manufacturer: 'Beximco',
      description: '',
      purchasePrice: 100,
      sellingPrice: 120,
      wholesalePrice: 110,
      unit: 'box',
      stock: 10,
      minStock: 2,
      batchNumber: 'B1',
      manufacturingDate: '2026-01-01',
      expiryDate: '2028-12-31',
      prescriptionRequired: false,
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
      productId: 'p1',
      productName: 'Napa',
      sku: 'N1',
      batchNumber: 'B1',
      manufacturingDate: '2026-01-01',
      expiryDate: '2028-12-31',
      quantity: 10,
      initialQuantity: 10,
      purchasePrice: 100,
      sellingPrice: 120,
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]
  const customers: Customer[] = [
    {
      id: 'c1',
      customerCode: 'CUS-1',
      name: 'Clinic A',
      phone: '017',
      customerType: 'clinic',
      openingBalance: 0,
      outstandingBalance: 2500,
      totalPurchases: 2500,
      totalOrders: 1,
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]
  const suppliers: Supplier[] = [
    {
      id: 's1',
      name: 'Square',
      phone: '018',
      openingBalance: 0,
      outstandingDue: 4000,
      totalSupplied: 4000,
      totalOrders: 1,
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]
  const assets: FixedAsset[] = [
    {
      id: 'fa1',
      assetCode: 'AST-0001',
      name: 'Vaccine Fridge',
      category: 'Equipment',
      purchaseDate: '2026-01-01',
      purchaseCost: 40000,
      salvageValue: 5000,
      usefulLifeYears: 5,
      accumulatedDepreciation: 5000,
      netBookValue: 35000,
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]

  const bs = calculateSimpleBalanceSheet({
    products,
    batches,
    sales: [],
    saleItems: [],
    customers,
    suppliers,
    payments: [],
    expenses: [],
    fixedAssets: assets,
  })
  // Assets: Inv 1000 + AR 2500 + FixedAssets 35000 + Cash 0 = 38500
  // Liabilities: AP 4000 + VAT 0 = 4000 -> Equity = 34500
  assert.equal(bs.totalAssets, 38500)
  assert.equal(bs.totalLiabilities, 4000)
  assert.equal(bs.impliedOwnerEquity, 34500)
  assert.equal(bs.isBalanced, true)
})
