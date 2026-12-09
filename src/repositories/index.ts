import type { EntityTable } from 'dexie'
import { db } from '@/database/db'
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

export interface IRepository<T extends { id: string }> {
  getAll(): Promise<T[]>
  getById(id: string): Promise<T | undefined>
  create(entity: T): Promise<T>
  update(id: string, patch: Partial<T>): Promise<T | undefined>
  upsert(entity: T): Promise<T>
  delete(id: string): Promise<void>
  bulkPut(entities: T[]): Promise<void>
  count(): Promise<number>
}

class DexieRepository<T extends { id: string }> implements IRepository<T> {
  private table: EntityTable<T, 'id'>

  constructor(table: EntityTable<T, 'id'>) {
    this.table = table
  }

  async getAll(): Promise<T[]> {
    return this.table.toArray()
  }

  async getById(id: string): Promise<T | undefined> {
    return this.table.get(id as never)
  }

  async create(entity: T): Promise<T> {
    await this.table.add(entity as never)
    return entity
  }

  async update(id: string, patch: Partial<T>): Promise<T | undefined> {
    await this.table.update(id as never, patch as never)
    return this.table.get(id as never)
  }

  async upsert(entity: T): Promise<T> {
    await this.table.put(entity as never)
    return entity
  }

  async delete(id: string): Promise<void> {
    await this.table.delete(id as never)
  }

  async bulkPut(entities: T[]): Promise<void> {
    await this.table.bulkPut(entities as never[])
  }

  async count(): Promise<number> {
    return this.table.count()
  }
}

export const repositories = {
  products: new DexieRepository<Product>(db.products),
  categories: new DexieRepository<Category>(db.categories),
  brands: new DexieRepository<Brand>(db.brands),
  batches: new DexieRepository<Batch>(db.batches),
  stockMovements: new DexieRepository<StockMovement>(db.stockMovements),
  sales: new DexieRepository<Sale>(db.sales),
  saleItems: new DexieRepository<SaleItem>(db.saleItems),
  draftSales: new DexieRepository<DraftSale>(db.draftSales),
  purchases: new DexieRepository<Purchase>(db.purchases),
  purchaseItems: new DexieRepository<PurchaseItem>(db.purchaseItems),
  customers: new DexieRepository<Customer>(db.customers),
  patients: new DexieRepository<Patient>(db.patients),
  doctors: new DexieRepository<Doctor>(db.doctors),
  prescriptions: new DexieRepository<Prescription>(db.prescriptions),
  suppliers: new DexieRepository<Supplier>(db.suppliers),
  payments: new DexieRepository<Payment>(db.payments),
  expenses: new DexieRepository<Expense>(db.expenses),
  expenseCategories: new DexieRepository<ExpenseCategory>(db.expenseCategories),
  returns: new DexieRepository<ReturnRecord>(db.returns),
  notifications: new DexieRepository<NotificationItem>(db.notifications),
  staff: new DexieRepository<StaffMember>(db.staff),
  activityLogs: new DexieRepository<ActivityLog>(db.activityLogs),
  settings: new DexieRepository<AppSettings>(db.settings),
  requiredItems: new DexieRepository<RequiredItem>(db.requiredItems),
  goodsReceivedNotes: new DexieRepository<GoodsReceivedNote>(db.goodsReceivedNotes),
  stockSnapshots: new DexieRepository<StockSnapshot>(db.stockSnapshots),
  orders: new DexieRepository<Order>(db.orders),
  loyaltyTransactions: new DexieRepository<LoyaltyTransaction>(db.loyaltyTransactions),
  masterRecords: new DexieRepository<MasterRecord>(db.masterRecords),
  staffAttendance: new DexieRepository<StaffAttendance>(db.staffAttendance),
  payrollRecords: new DexieRepository<PayrollRecord>(db.payrollRecords),
  accounts: new DexieRepository<Account>(db.accounts),
  journalEntries: new DexieRepository<JournalEntry>(db.journalEntries),
  cashDrawers: new DexieRepository<CashDrawerSession>(db.cashDrawers),
  fixedAssets: new DexieRepository<FixedAsset>(db.fixedAssets),
  fiscalYears: new DexieRepository<FiscalYear>(db.fiscalYears),
}

export { db }
