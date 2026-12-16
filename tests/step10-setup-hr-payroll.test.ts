import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildEmployeePerformanceReport,
  calculateEmployeeMonthlyPayroll,
  calculatePeriodFinancialMetrics,
  DEFAULT_SETUP_MASTERS,
  formatNextPayrollNumber,
  resolveActiveCounters,
  resolvePosCounter,
} from '../src/utils/calculations'
import type { MasterRecord, PayrollRecord, Sale, StaffAttendance, StaffMember } from '../src/types'

test('1. Master SetUp: defaults cover UnitType, Counter, Designation, Company and resolveActiveCounters respects active custom counters', () => {
  assert.ok(DEFAULT_SETUP_MASTERS.unit_type.length >= 5)
  assert.equal(DEFAULT_SETUP_MASTERS.counter.length, 5)
  assert.ok(DEFAULT_SETUP_MASTERS.designation.length >= 4)
  assert.ok(DEFAULT_SETUP_MASTERS.company.length >= 4)

  // Empty masterRecords falls back to FIVE_COUNTERS
  const fallback = resolveActiveCounters([])
  assert.equal(fallback.length, 5)
  assert.equal(fallback[0].id, 'counter-1')

  // Custom active counters override defaults, inactive excluded
  const custom: MasterRecord[] = [
    {
      id: 'm1',
      kind: 'counter',
      name: 'Express Counter A',
      code: 'counter-a',
      isActive: true,
      createdAt: '2026-12-01',
      updatedAt: '2026-12-01',
    },
    {
      id: 'm2',
      kind: 'counter',
      name: 'Closed Counter B',
      code: 'counter-b',
      isActive: false,
      createdAt: '2026-12-01',
      updatedAt: '2026-12-01',
    },
  ]
  const resolved = resolveActiveCounters(custom)
  assert.equal(resolved.length, 1)
  assert.equal(resolved[0].id, 'counter-a')
  assert.equal(resolved[0].name, 'Express Counter A')

  // Inactive counter cannot be resolved for new POS sales; falls back to first active counter
  const posCounter = resolvePosCounter('counter-b', resolved)
  assert.equal(posCounter.id, 'counter-a')

  // Dashboard metrics respect custom active counters while preserving historical sales from deactivated counters
  const metrics = calculatePeriodFinancialMetrics({
    sales: [
      {
        id: 's-active',
        invoiceNumber: 'INV-A',
        customerId: 'c1',
        customerName: 'Walk-in',
        itemsCount: 1,
        subtotal: 500,
        discountType: 'fixed',
        discountValue: 0,
        discountAmount: 0,
        insuranceAmount: 0,
        deliveryCharge: 0,
        vatRate: 0,
        vatAmount: 0,
        grandTotal: 500,
        paidAmount: 500,
        dueAmount: 0,
        changeAmount: 0,
        paymentMethod: 'cash',
        paymentStatus: 'paid',
        status: 'completed',
        counterId: 'counter-a',
        counterName: 'Express Counter A',
        cashierId: 'st-1',
        cashierName: 'Admin',
        createdAt: '2026-12-10T10:00:00.000Z',
      },
      {
        id: 's-legacy',
        invoiceNumber: 'INV-B',
        customerId: 'c1',
        customerName: 'Walk-in',
        itemsCount: 1,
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
        counterId: 'counter-b',
        counterName: 'Closed Counter B',
        cashierId: 'st-1',
        cashierName: 'Admin',
        createdAt: '2026-12-10T11:00:00.000Z',
      },
    ],
    saleItems: [],
    returns: [],
    expenses: [],
    counters: resolved,
  })
  assert.equal(metrics.counterBreakdown.length, 2)
  assert.equal(metrics.counterBreakdown.find((c) => c.counterId === 'counter-a')?.netSalesRevenue, 500)
  assert.equal(metrics.counterBreakdown.find((c) => c.counterId === 'counter-b')?.netSalesRevenue, 300)
})

test('2. Payroll numbering generates monotonic PAYR-YYYY-XXXX even after deletions', () => {
  const next = formatNextPayrollNumber(2026, 2, ['PAYR-2026-0001', 'PAYR-2026-0009'])
  assert.equal(next.payrollNumber, 'PAYR-2026-0010')
  assert.equal(next.nextSeq, 10)
})

test('3. Monthly Payroll calculates base salary, net POS sales commission (excluding cancelled & returns), bonus, deductions, and attendance', () => {
  const cashier: StaffMember = {
    id: 'st-cashier',
    name: 'Nusrat Jahan',
    email: 'nusrat@pharmacy.local',
    phone: '01722222222',
    role: 'Cashier',
    designation: 'Senior Cashier',
    baseSalary: 18000,
    commissionRatePct: 2.5,
    weeklyOffDays: ['Friday'],
    defaultShift: 'Morning (9 AM - 5 PM)',
    status: 'active',
    permissions: ['pos.access'],
    joinedAt: '2026-01-01',
  }

  const sales: Sale[] = [
    {
      id: 's1',
      invoiceNumber: 'INV-1',
      customerId: 'c1',
      customerName: 'Walk-in',
      itemsCount: 5,
      subtotal: 10000,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      deliveryCharge: 0,
      vatRate: 0,
      vatAmount: 0,
      grandTotal: 10000,
      returnedTotal: 2000, // Net = 8000
      paidAmount: 10000,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      status: 'partial_return',
      cashierId: 'st-cashier',
      cashierName: 'Nusrat Jahan',
      createdAt: '2026-12-04T10:00:00.000Z',
    },
    {
      id: 's2-cancelled',
      invoiceNumber: 'INV-2',
      customerId: 'c1',
      customerName: 'Walk-in',
      itemsCount: 1,
      subtotal: 50000,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      deliveryCharge: 0,
      vatRate: 0,
      vatAmount: 0,
      grandTotal: 50000,
      paidAmount: 0,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'refunded',
      status: 'cancelled',
      cashierId: 'st-cashier',
      cashierName: 'Nusrat Jahan',
      createdAt: '2026-12-05T10:00:00.000Z',
    },
    {
      id: 's3-other-month',
      invoiceNumber: 'INV-3',
      customerId: 'c1',
      customerName: 'Walk-in',
      itemsCount: 2,
      subtotal: 4000,
      discountType: 'fixed',
      discountValue: 0,
      discountAmount: 0,
      insuranceAmount: 0,
      deliveryCharge: 0,
      vatRate: 0,
      vatAmount: 0,
      grandTotal: 4000,
      paidAmount: 4000,
      dueAmount: 0,
      changeAmount: 0,
      paymentMethod: 'cash',
      paymentStatus: 'paid',
      status: 'completed',
      cashierId: 'st-cashier',
      cashierName: 'Nusrat Jahan',
      createdAt: '2026-11-20T10:00:00.000Z',
    },
  ]

  const attendance: StaffAttendance[] = [
    {
      id: 'a1',
      staffId: 'st-cashier',
      staffName: 'Nusrat Jahan',
      date: '2026-12-01',
      status: 'present',
      recordedBy: 'Admin',
      createdAt: '2026-12-01T09:00:00.000Z',
      updatedAt: '2026-12-01T09:00:00.000Z',
    },
    {
      id: 'a2',
      staffId: 'st-cashier',
      staffName: 'Nusrat Jahan',
      date: '2026-12-02',
      status: 'half_day',
      recordedBy: 'Admin',
      createdAt: '2026-12-02T09:00:00.000Z',
      updatedAt: '2026-12-02T09:00:00.000Z',
    },
    {
      id: 'a3',
      staffId: 'st-cashier',
      staffName: 'Nusrat Jahan',
      date: '2026-12-04',
      status: 'weekend_off',
      recordedBy: 'Admin',
      createdAt: '2026-12-04T09:00:00.000Z',
      updatedAt: '2026-12-04T09:00:00.000Z',
    },
  ]

  const computed = calculateEmployeeMonthlyPayroll({
    staff: cashier,
    sales,
    attendance,
    monthKey: '2026-12',
    bonusAmount: 1000,
    deductions: 500,
  })

  // Net Dec sales = 10000 - 2000 = 8000 (cancelled & Nov excluded)
  assert.equal(computed.invoiceCount, 1)
  assert.equal(computed.salesVolume, 8000)
  // Commission = 8000 * 2.5% = 200
  assert.equal(computed.commissionAmount, 200)
  // Net Payable = 18000 + 200 + 1000 - 500 = 18700
  assert.equal(computed.netPayable, 18700)
  assert.equal(computed.presentDays, 1.5)
  assert.equal(computed.weekendOffDays, 1)

  const existingPayroll: PayrollRecord = {
    id: 'pr1',
    payrollNumber: 'PAYR-2026-0001',
    staffId: 'st-cashier',
    staffName: 'Nusrat Jahan',
    staffRole: 'Cashier',
    monthKey: '2026-12',
    baseSalary: 18000,
    commissionRatePct: 2.5,
    salesVolume: 8000,
    commissionAmount: 200,
    bonusAmount: 1000,
    deductions: 500,
    netPayable: 18700,
    presentDays: 1.5,
    absentDays: 0,
    leaveDays: 0,
    weekendOffDays: 1,
    status: 'paid',
    processedBy: 'Admin',
    createdAt: '2026-12-10',
    updatedAt: '2026-12-10',
  }

  const report = buildEmployeePerformanceReport({
    staff: [cashier],
    sales,
    attendance,
    payrolls: [existingPayroll],
    monthKey: '2026-12',
  })
  assert.equal(report.length, 1)
  assert.equal(report[0].payrollStatus, 'paid')
  assert.equal(report[0].netPayable, 18700)
})
