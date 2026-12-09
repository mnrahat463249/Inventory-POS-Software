import Dexie, { type EntityTable } from 'dexie'
import type {
  Account,
  ActivityLog,
  AppSettings,
  Batch,
  Brand,
  CashDrawerSession,
  Category,
  Customer,
  Doctor,
  DraftSale,
  Expense,
  ExpenseCategory,
  FiscalYear,
  FixedAsset,
  GoodsReceivedNote,
  JournalEntry,
  LoyaltyTransaction,
  MasterRecord,
  NotificationItem,
  Order,
  Patient,
  Payment,
  PayrollRecord,
  Prescription,
  Product,
  Purchase,
  PurchaseItem,
  RequiredItem,
  ReturnRecord,
  Sale,
  SaleItem,
  StaffAttendance,
  StaffMember,
  StockMovement,
  StockSnapshot,
  Supplier,
} from '@/types'

export class DemoPharmacyDatabase extends Dexie {
  products!: EntityTable<Product, 'id'>
  categories!: EntityTable<Category, 'id'>
  brands!: EntityTable<Brand, 'id'>
  batches!: EntityTable<Batch, 'id'>
  stockMovements!: EntityTable<StockMovement, 'id'>
  sales!: EntityTable<Sale, 'id'>
  saleItems!: EntityTable<SaleItem, 'id'>
  draftSales!: EntityTable<DraftSale, 'id'>
  purchases!: EntityTable<Purchase, 'id'>
  purchaseItems!: EntityTable<PurchaseItem, 'id'>
  customers!: EntityTable<Customer, 'id'>
  patients!: EntityTable<Patient, 'id'>
  doctors!: EntityTable<Doctor, 'id'>
  prescriptions!: EntityTable<Prescription, 'id'>
  suppliers!: EntityTable<Supplier, 'id'>
  payments!: EntityTable<Payment, 'id'>
  expenses!: EntityTable<Expense, 'id'>
  expenseCategories!: EntityTable<ExpenseCategory, 'id'>
  returns!: EntityTable<ReturnRecord, 'id'>
  notifications!: EntityTable<NotificationItem, 'id'>
  staff!: EntityTable<StaffMember, 'id'>
  activityLogs!: EntityTable<ActivityLog, 'id'>
  settings!: EntityTable<AppSettings, 'id'>
  requiredItems!: EntityTable<RequiredItem, 'id'>
  goodsReceivedNotes!: EntityTable<GoodsReceivedNote, 'id'>
  stockSnapshots!: EntityTable<StockSnapshot, 'id'>
  orders!: EntityTable<Order, 'id'>
  loyaltyTransactions!: EntityTable<LoyaltyTransaction, 'id'>
  masterRecords!: EntityTable<MasterRecord, 'id'>
  staffAttendance!: EntityTable<StaffAttendance, 'id'>
  payrollRecords!: EntityTable<PayrollRecord, 'id'>
  accounts!: EntityTable<Account, 'id'>
  journalEntries!: EntityTable<JournalEntry, 'id'>
  cashDrawers!: EntityTable<CashDrawerSession, 'id'>
  fixedAssets!: EntityTable<FixedAsset, 'id'>
  fiscalYears!: EntityTable<FiscalYear, 'id'>

  constructor() {
    super('DemoPharmacyManagementDB')
    this.version(1).stores({
      products: 'id, sku, barcode, categoryId, brand, status, expiryDate, name',
      categories: 'id, name, slug',
      brands: 'id, name',
      batches: 'id, productId, batchNumber, expiryDate, status, purchaseId',
      stockMovements: 'id, productId, batchId, type, referenceId, createdAt',
      sales: 'id, invoiceNumber, customerId, paymentStatus, paymentMethod, status, createdAt',
      saleItems: 'id, saleId, productId',
      draftSales: 'id, updatedAt',
      purchases: 'id, purchaseNumber, supplierId, paymentStatus, stockReceived, purchaseDate, createdAt',
      purchaseItems: 'id, purchaseId, productId',
      customers: 'id, name, phone, customerType, isDefaultWalkIn',
      suppliers: 'id, name, phone',
      payments: 'id, paymentNumber, entityType, entityId, referenceId, direction, method, createdAt',
      expenses: 'id, expenseNumber, categoryId, expenseDate, createdAt',
      expenseCategories: 'id, name',
      returns: 'id, returnNumber, returnType, referenceId, partyId, createdAt',
      notifications: 'id, type, severity, read, createdAt',
      staff: 'id, email, role, status',
      activityLogs: 'id, staffId, module, createdAt',
      settings: 'id',
    })

    // Version 2: Adds separate Patients, Doctors, and Prescriptions tables + expanded Customer/Sale indices
    this.version(2)
      .stores({
        products: 'id, sku, barcode, categoryId, brand, status, expiryDate, name',
        categories: 'id, name, slug',
        brands: 'id, name',
        batches: 'id, productId, batchNumber, expiryDate, status, purchaseId',
        stockMovements: 'id, productId, batchId, type, referenceId, createdAt',
        sales:
          'id, invoiceNumber, customerId, patientId, prescriptionId, doctorId, paymentStatus, paymentMethod, status, createdAt',
        saleItems: 'id, saleId, productId',
        draftSales: 'id, updatedAt',
        purchases:
          'id, purchaseNumber, supplierId, paymentStatus, stockReceived, purchaseDate, createdAt',
        purchaseItems: 'id, purchaseId, productId',
        customers: 'id, customerCode, name, phone, customerType, status, isDefaultWalkIn',
        patients: 'id, patientCode, name, linkedCustomerId, phone, status',
        doctors: 'id, doctorCode, name, specialization, phone, status',
        prescriptions:
          'id, prescriptionCode, patientId, customerId, doctorId, prescriptionDate, referenceNumber',
        suppliers: 'id, name, phone',
        payments:
          'id, paymentNumber, entityType, entityId, referenceId, direction, method, createdAt',
        expenses: 'id, expenseNumber, categoryId, expenseDate, createdAt',
        expenseCategories: 'id, name',
        returns: 'id, returnNumber, returnType, referenceId, partyId, createdAt',
        notifications: 'id, type, severity, read, createdAt',
        staff: 'id, email, role, status',
        activityLogs: 'id, staffId, module, createdAt',
        settings: 'id',
      })
      .upgrade(async (tx) => {
        // Backfill customerCode, status, and "Walk-in Customer" display name on existing v1 records
        const customersTable = tx.table('customers')
        const existing = await customersTable.toArray()
        let seq = 1
        for (const c of existing) {
          const patch: Record<string, unknown> = {}
          if (!c.customerCode) {
            patch.customerCode = c.isDefaultWalkIn
              ? 'CUS-0000'
              : `CUS-${String(seq++).padStart(4, '0')}`
          }
          if (!c.status) patch.status = 'active'
          if (c.isDefaultWalkIn && c.name === 'Walk-in') {
            patch.name = 'Walk-in Customer'
          }
          if (Object.keys(patch).length > 0) {
            await customersTable.update(c.id, patch)
          }
        }
      })

    // Version 3 (Additive only): Adds Required Items & Goods Received Notes (GRN) tables
    this.version(3).stores({
      products: 'id, sku, barcode, categoryId, brand, status, expiryDate, name',
      categories: 'id, name, slug',
      brands: 'id, name',
      batches: 'id, productId, batchNumber, expiryDate, status, purchaseId',
      stockMovements: 'id, productId, batchId, type, referenceId, createdAt',
      sales:
        'id, invoiceNumber, customerId, patientId, prescriptionId, doctorId, paymentStatus, paymentMethod, status, createdAt',
      saleItems: 'id, saleId, productId',
      draftSales: 'id, updatedAt',
      purchases:
        'id, purchaseNumber, supplierId, paymentStatus, stockReceived, purchaseDate, createdAt',
      purchaseItems: 'id, purchaseId, productId',
      customers: 'id, customerCode, name, phone, customerType, status, isDefaultWalkIn',
      patients: 'id, patientCode, name, linkedCustomerId, phone, status',
      doctors: 'id, doctorCode, name, specialization, phone, status',
      prescriptions:
        'id, prescriptionCode, patientId, customerId, doctorId, prescriptionDate, referenceNumber',
      suppliers: 'id, name, phone',
      payments: 'id, paymentNumber, entityType, entityId, referenceId, direction, method, createdAt',
      expenses: 'id, expenseNumber, categoryId, expenseDate, createdAt',
      expenseCategories: 'id, name',
      returns: 'id, returnNumber, returnType, referenceId, partyId, createdAt',
      notifications: 'id, type, severity, read, createdAt',
      staff: 'id, email, role, status',
      activityLogs: 'id, staffId, module, createdAt',
      settings: 'id',
      requiredItems: 'id, productId, status, source, productType, manufacturer, createdAt',
      goodsReceivedNotes: 'id, grnNumber, purchaseId, purchaseNumber, supplierId, receivedDate, createdAt',
    })

    // Version 4 (Additive only): Adds immutable Stock Position Snapshots store
    this.version(4).stores({
      products: 'id, sku, barcode, categoryId, brand, status, expiryDate, name',
      categories: 'id, name, slug',
      brands: 'id, name',
      batches: 'id, productId, batchNumber, expiryDate, status, purchaseId',
      stockMovements: 'id, productId, batchId, type, referenceId, createdAt',
      sales:
        'id, invoiceNumber, customerId, patientId, prescriptionId, doctorId, paymentStatus, paymentMethod, status, createdAt',
      saleItems: 'id, saleId, productId',
      draftSales: 'id, updatedAt',
      purchases:
        'id, purchaseNumber, supplierId, paymentStatus, stockReceived, purchaseDate, createdAt',
      purchaseItems: 'id, purchaseId, productId',
      customers: 'id, customerCode, name, phone, customerType, status, isDefaultWalkIn',
      patients: 'id, patientCode, name, linkedCustomerId, phone, status',
      doctors: 'id, doctorCode, name, specialization, phone, status',
      prescriptions:
        'id, prescriptionCode, patientId, customerId, doctorId, prescriptionDate, referenceNumber',
      suppliers: 'id, name, phone',
      payments: 'id, paymentNumber, entityType, entityId, referenceId, direction, method, createdAt',
      expenses: 'id, expenseNumber, categoryId, expenseDate, createdAt',
      expenseCategories: 'id, name',
      returns: 'id, returnNumber, returnType, referenceId, partyId, createdAt',
      notifications: 'id, type, severity, read, createdAt',
      staff: 'id, email, role, status',
      activityLogs: 'id, staffId, module, createdAt',
      settings: 'id',
      requiredItems: 'id, productId, status, source, productType, manufacturer, createdAt',
      goodsReceivedNotes: 'id, grnNumber, purchaseId, purchaseNumber, supplierId, receivedDate, createdAt',
      stockSnapshots: 'id, snapshotNumber, snapshotDate, createdAt',
    })

    // Version 5 (Additive only): Adds Orders (Wholesale/Institutional/Advance Rx) & Customer Loyalty Ledger
    this.version(5).stores({
      products: 'id, sku, barcode, categoryId, brand, status, expiryDate, name',
      categories: 'id, name, slug',
      brands: 'id, name',
      batches: 'id, productId, batchNumber, expiryDate, status, purchaseId',
      stockMovements: 'id, productId, batchId, type, referenceId, createdAt',
      sales:
        'id, invoiceNumber, customerId, patientId, prescriptionId, doctorId, paymentStatus, paymentMethod, status, createdAt',
      saleItems: 'id, saleId, productId',
      draftSales: 'id, updatedAt',
      purchases:
        'id, purchaseNumber, supplierId, paymentStatus, stockReceived, purchaseDate, createdAt',
      purchaseItems: 'id, purchaseId, productId',
      customers: 'id, customerCode, name, phone, customerType, status, isDefaultWalkIn',
      patients: 'id, patientCode, name, linkedCustomerId, phone, status',
      doctors: 'id, doctorCode, name, specialization, phone, status',
      prescriptions:
        'id, prescriptionCode, patientId, customerId, doctorId, prescriptionDate, referenceNumber',
      suppliers: 'id, name, phone',
      payments: 'id, paymentNumber, entityType, entityId, referenceId, direction, method, createdAt',
      expenses: 'id, expenseNumber, categoryId, expenseDate, createdAt',
      expenseCategories: 'id, name',
      returns: 'id, returnNumber, returnType, referenceId, partyId, createdAt',
      notifications: 'id, type, severity, read, createdAt',
      staff: 'id, email, role, status',
      activityLogs: 'id, staffId, module, createdAt',
      settings: 'id',
      requiredItems: 'id, productId, status, source, productType, manufacturer, createdAt',
      goodsReceivedNotes: 'id, grnNumber, purchaseId, purchaseNumber, supplierId, receivedDate, createdAt',
      stockSnapshots: 'id, snapshotNumber, snapshotDate, createdAt',
      orders: 'id, orderNumber, customerId, orderType, status, expectedDate, createdAt',
      loyaltyTransactions: 'id, customerId, referenceId, type, createdAt',
    })

    // Version 6 (Additive only): Adds Master SetUp records, Staff Attendance, and Monthly Payroll
    this.version(6).stores({
      products: 'id, sku, barcode, categoryId, brand, status, expiryDate, name',
      categories: 'id, name, slug',
      brands: 'id, name',
      batches: 'id, productId, batchNumber, expiryDate, status, purchaseId',
      stockMovements: 'id, productId, batchId, type, referenceId, createdAt',
      sales:
        'id, invoiceNumber, customerId, patientId, prescriptionId, doctorId, paymentStatus, paymentMethod, status, createdAt',
      saleItems: 'id, saleId, productId',
      draftSales: 'id, updatedAt',
      purchases:
        'id, purchaseNumber, supplierId, paymentStatus, stockReceived, purchaseDate, createdAt',
      purchaseItems: 'id, purchaseId, productId',
      customers: 'id, customerCode, name, phone, customerType, status, isDefaultWalkIn',
      patients: 'id, patientCode, name, linkedCustomerId, phone, status',
      doctors: 'id, doctorCode, name, specialization, phone, status',
      prescriptions:
        'id, prescriptionCode, patientId, customerId, doctorId, prescriptionDate, referenceNumber',
      suppliers: 'id, name, phone',
      payments: 'id, paymentNumber, entityType, entityId, referenceId, direction, method, createdAt',
      expenses: 'id, expenseNumber, categoryId, expenseDate, createdAt',
      expenseCategories: 'id, name',
      returns: 'id, returnNumber, returnType, referenceId, partyId, createdAt',
      notifications: 'id, type, severity, read, createdAt',
      staff: 'id, email, role, status',
      activityLogs: 'id, staffId, module, createdAt',
      settings: 'id',
      requiredItems: 'id, productId, status, source, productType, manufacturer, createdAt',
      goodsReceivedNotes: 'id, grnNumber, purchaseId, purchaseNumber, supplierId, receivedDate, createdAt',
      stockSnapshots: 'id, snapshotNumber, snapshotDate, createdAt',
      orders: 'id, orderNumber, customerId, orderType, status, expectedDate, createdAt',
      loyaltyTransactions: 'id, customerId, referenceId, type, createdAt',
      masterRecords: 'id, kind, name, code, isActive, createdAt',
      staffAttendance: 'id, staffId, date, status, createdAt',
      payrollRecords: 'id, payrollNumber, staffId, monthKey, status, paidAt, createdAt',
    })

    // Version 7 (Additive only): Adds Double-Entry Accountant stores (COA, Journals, Cash Drawer, Assets, Fiscal Years)
    this.version(7).stores({
      products: 'id, sku, barcode, categoryId, brand, status, expiryDate, name',
      categories: 'id, name, slug',
      brands: 'id, name',
      batches: 'id, productId, batchNumber, expiryDate, status, purchaseId',
      stockMovements: 'id, productId, batchId, type, referenceId, createdAt',
      sales:
        'id, invoiceNumber, customerId, patientId, prescriptionId, doctorId, paymentStatus, paymentMethod, status, createdAt',
      saleItems: 'id, saleId, productId',
      draftSales: 'id, updatedAt',
      purchases:
        'id, purchaseNumber, supplierId, paymentStatus, stockReceived, purchaseDate, createdAt',
      purchaseItems: 'id, purchaseId, productId',
      customers: 'id, customerCode, name, phone, customerType, status, isDefaultWalkIn',
      patients: 'id, patientCode, name, linkedCustomerId, phone, status',
      doctors: 'id, doctorCode, name, specialization, phone, status',
      prescriptions:
        'id, prescriptionCode, patientId, customerId, doctorId, prescriptionDate, referenceNumber',
      suppliers: 'id, name, phone',
      payments: 'id, paymentNumber, entityType, entityId, referenceId, direction, method, createdAt',
      expenses: 'id, expenseNumber, categoryId, expenseDate, createdAt',
      expenseCategories: 'id, name',
      returns: 'id, returnNumber, returnType, referenceId, partyId, createdAt',
      notifications: 'id, type, severity, read, createdAt',
      staff: 'id, email, role, status',
      activityLogs: 'id, staffId, module, createdAt',
      settings: 'id',
      requiredItems: 'id, productId, status, source, productType, manufacturer, createdAt',
      goodsReceivedNotes: 'id, grnNumber, purchaseId, purchaseNumber, supplierId, receivedDate, createdAt',
      stockSnapshots: 'id, snapshotNumber, snapshotDate, createdAt',
      orders: 'id, orderNumber, customerId, orderType, status, expectedDate, createdAt',
      loyaltyTransactions: 'id, customerId, referenceId, type, createdAt',
      masterRecords: 'id, kind, name, code, isActive, createdAt',
      staffAttendance: 'id, staffId, date, status, createdAt',
      payrollRecords: 'id, payrollNumber, staffId, monthKey, status, paidAt, createdAt',
      accounts: 'id, code, name, type, isActive, createdAt',
      journalEntries: 'id, entryNumber, entryDate, status, createdAt',
      cashDrawers: 'id, drawerDate, status, openedAt, closedAt',
      fixedAssets: 'id, assetCode, name, category, purchaseDate, status, createdAt',
      fiscalYears: 'id, name, startDate, endDate, status, createdAt',
    })
  }
}

export const db = new DemoPharmacyDatabase()
