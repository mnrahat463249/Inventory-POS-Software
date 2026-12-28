export type ProductStatus = 'active' | 'inactive' | 'discontinued' | 'deleted'

export type ProductClassification = 'pharmacy' | 'non_pharmacy'

export type PaymentMethod =
  | 'cash'
  | 'card'
  | 'bkash'
  | 'nagad'
  | 'rocket'
  | 'bank_transfer'
  | 'split'

export type PaymentStatus = 'paid' | 'partial' | 'due' | 'refunded'

export type StockMovementType =
  | 'opening'
  | 'stock_in'
  | 'stock_out'
  | 'sale'
  | 'purchase'
  | 'adjustment'
  | 'damaged'
  | 'expired'
  | 'sale_return'
  | 'purchase_return'

export type CustomerType =
  | 'walk_in'
  | 'general'
  | 'regular'
  | 'wholesale'
  | 'clinic'
  | 'doctor'
  | 'vip'
  | 'corporate'
  | 'hospital'

export type GenderOption = '' | 'male' | 'female' | 'other'
export type BloodGroupOption = '' | 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-'

export type StaffRole =
  | 'Super Admin'
  | 'Admin'
  | 'Manager'
  | 'Cashier'
  | 'Pharmacist'
  | 'Inventory Manager'

export type PermissionKey =
  | 'pos.access'
  | 'pos.discount'
  | 'products.view'
  | 'products.manage'
  | 'inventory.view'
  | 'inventory.manage'
  | 'purchases.view'
  | 'purchases.manage'
  | 'sales.view'
  | 'sales.return'
  | 'customers.manage'
  | 'patients.view_medical'
  | 'suppliers.manage'
  | 'expenses.manage'
  | 'reports.view'
  | 'staff.manage'
  | 'settings.manage'

export interface Category {
  id: string
  name: string
  slug: string
  icon: string
  description?: string
  isService?: boolean
  createdAt: string
}

export interface Brand {
  id: string
  name: string
  manufacturer?: string
  country?: string
  description?: string
  createdAt: string
}

export interface Product {
  id: string
  name: string
  genericName: string
  brand: string
  sku: string
  barcode: string
  categoryId: string
  categoryName: string
  manufacturer: string
  description: string
  purchasePrice: number
  sellingPrice: number
  mrp?: number
  wholesalePrice: number
  unit: string
  stock: number
  minStock: number
  maxStock?: number
  batchNumber: string
  shelfLocation?: string
  manufacturingDate: string
  expiryDate: string
  prescriptionRequired: boolean
  productType?: ProductClassification
  isService?: boolean
  isLasa?: boolean
  tallManName?: string
  lasaPairName?: string
  lasaWarningNote?: string
  vatRate: number
  imageUrl: string
  status: ProductStatus
  deletedAt?: string
  createdAt: string
  updatedAt: string
}

export interface Batch {
  id: string
  productId: string
  productName: string
  sku: string
  manufacturer?: string
  batchNumber: string
  shelfLocation?: string
  manufacturingDate: string
  expiryDate: string
  quantity: number
  initialQuantity: number
  purchasePrice: number
  sellingPrice: number
  mrp?: number
  supplierId?: string
  supplierName?: string
  purchaseId?: string
  purchaseNumber?: string
  status: 'active' | 'inactive' | 'depleted' | 'expired' | 'damaged'
  createdAt: string
  updatedAt: string
}

export interface StockMovement {
  id: string
  productId: string
  productName: string
  sku: string
  batchId?: string
  batchNumber?: string
  type: StockMovementType
  quantityChange: number
  previousStock: number
  newStock: number
  unitCost: number
  totalValue: number
  referenceType?: 'sale' | 'purchase' | 'adjustment' | 'return' | 'manual'
  referenceId?: string
  referenceNo?: string
  reason?: string
  performedBy: string
  createdAt: string
}

export interface SplitPaymentEntry {
  method: Exclude<PaymentMethod, 'split'>
  amount: number
  transactionRef?: string
}

export interface BatchAllocation {
  batchId: string
  batchNumber: string
  expiryDate: string
  quantity: number
  purchasePrice?: number
  sellingPrice?: number
  returnedQuantity?: number
}

export type DeliveryStatus =
  | 'pending'
  | 'processing'
  | 'partial_delivered'
  | 'delivered'
  | 'cancelled'

export interface DeliveryHistoryEntry {
  id: string
  status: DeliveryStatus
  deliveredAt: string
  assignedPerson?: string
  address?: string
  notes?: string
  items?: {
    saleItemId: string
    productName: string
    quantityDelivered: number
  }[]
  recordedBy: string
}

export interface SaleItem {
  id: string
  saleId: string
  productId: string
  productName: string
  genericName?: string
  sku: string
  unit: string
  quantity: number
  unitPrice: number
  purchasePrice: number
  discountAmount: number
  vatRate: number
  vatAmount: number
  lineTotal: number
  batchAllocations: BatchAllocation[]
  returnedQuantity: number
  deliveredQuantity?: number
}

export interface Sale {
  id: string
  invoiceNumber: string
  customerId: string
  customerName: string
  customerPhone?: string
  patientId?: string
  patientName?: string
  prescriptionId?: string
  prescriptionRef?: string
  doctorId?: string
  doctorName?: string
  itemsCount: number
  subtotal: number
  discountType: 'fixed' | 'percent'
  discountValue: number
  discountAmount: number
  insuranceProvider?: string
  insuranceAmount: number
  deliveryCharge: number
  vatRate: number
  vatAmount: number
  grandTotal: number
  paidAmount: number
  dueAmount: number
  changeAmount: number
  paymentMethod: PaymentMethod
  splitPayments?: SplitPaymentEntry[]
  transactionRef?: string
  paymentStatus: PaymentStatus
  status: 'completed' | 'returned' | 'partial_return' | 'cancelled'
  counterId?: string
  counterName?: string
  returnedSubtotal?: number
  returnedVatAmount?: number
  returnedTotal?: number
  deliveryStatus?: DeliveryStatus
  deliveryAddress?: string
  deliveryDate?: string
  deliveryNotes?: string
  deliveryAssignedTo?: string
  deliveryHistory?: DeliveryHistoryEntry[]
  notes?: string
  cashierId: string
  cashierName: string
  createdAt: string
}

export interface DraftSale {
  id: string
  draftName: string
  customerId: string
  customerName: string
  patientId?: string
  patientName?: string
  prescriptionId?: string
  prescriptionRef?: string
  doctorId?: string
  doctorName?: string
  items: {
    productId: string
    quantity: number
  }[]
  discountType: 'fixed' | 'percent'
  discountValue: number
  insuranceProvider?: string
  insuranceAmount: number
  deliveryCharge: number
  createdAt: string
  updatedAt: string
}

export interface PurchaseItem {
  id: string
  purchaseId: string
  productId: string
  productName: string
  sku: string
  batchNumber: string
  manufacturingDate: string
  expiryDate: string
  quantity: number
  receivedQuantity?: number
  damagedQuantity?: number
  unitCost: number
  sellingPrice: number
  discountAmount: number
  vatAmount: number
  lineTotal: number
  returnedQuantity: number
}

export interface Purchase {
  id: string
  purchaseNumber: string
  supplierInvoiceNo: string
  supplierId: string
  supplierName: string
  purchaseDate: string
  itemsCount: number
  subtotal: number
  discountAmount: number
  vatAmount: number
  shippingCost: number
  grandTotal: number
  paidAmount: number
  dueAmount: number
  paymentMethod: Exclude<PaymentMethod, 'split'>
  paymentStatus: PaymentStatus
  stockReceived: boolean
  receivedAt?: string
  grnCount?: number
  sourceRequiredItemIds?: string[]
  status: 'draft' | 'ordered' | 'pending' | 'partial_received' | 'received' | 'returned' | 'partial_return'
  notes?: string
  createdBy: string
  createdAt: string
}

export type RequiredItemStatus = 'low_stock' | 'out_of_stock' | 'market_short' | 'manual'
export type RequiredItemWorkflowStatus = 'pending' | 'ordered' | 'resolved'

export interface RequiredItem {
  id: string
  productId?: string // undefined for non-catalog manually added items
  productName: string
  sku?: string
  barcode?: string
  manufacturer?: string
  supplierId?: string
  supplierName?: string
  productType: ProductClassification
  source: 'manual' | 'market_short'
  requestedQuantity: number
  unit?: string
  estimatedUnitCost?: number
  status: RequiredItemWorkflowStatus
  linkedPurchaseId?: string
  linkedPurchaseNumber?: string
  notes?: string
  requestedBy: string
  createdAt: string
  updatedAt: string
}

export interface GrnLineItem {
  purchaseItemId: string
  productId: string
  productName: string
  sku: string
  batchNumber: string
  manufacturingDate: string
  expiryDate: string
  orderedQuantity: number
  previouslyReceivedQuantity: number
  acceptedQuantity: number
  damagedQuantity: number
  varianceQuantity: number // orderedOutstanding - (accepted + damaged)
  unitCost: number
  sellingPrice: number
  acceptedBatchId?: string
  damagedBatchId?: string
  acceptedCostTotal: number
  damagedCostTotal: number
  notes?: string
}

export interface GoodsReceivedNote {
  id: string
  grnNumber: string
  purchaseId: string
  purchaseNumber: string
  supplierId: string
  supplierName: string
  supplierInvoiceNo?: string
  receivedDate: string
  items: GrnLineItem[]
  totalAcceptedUnits: number
  totalDamagedUnits: number
  totalAcceptedCost: number
  totalDamagedCost: number
  notes?: string
  idempotencyKey?: string
  receivedBy: string
  createdAt: string
}

export interface Customer {
  id: string
  customerCode: string
  name: string
  phone: string
  altPhone?: string
  email?: string
  address?: string
  customerType: CustomerType
  gender?: GenderOption
  dateOfBirth?: string
  openingBalance: number
  outstandingBalance: number
  totalPurchases: number
  totalOrders: number
  loyaltyPoints?: number
  status: 'active' | 'inactive' | 'archived'
  isDefaultWalkIn?: boolean
  notes?: string
  createdAt: string
  updatedAt: string
}

export interface Patient {
  id: string
  patientCode: string
  name: string
  linkedCustomerId: string
  linkedCustomerName: string
  phone?: string
  dateOfBirth?: string
  age?: number
  gender?: GenderOption
  address?: string
  bloodGroup?: BloodGroupOption
  notes?: string
  medicalNotes?: string
  status: 'active' | 'archived'
  createdAt: string
  updatedAt: string
}

export interface Doctor {
  id: string
  doctorCode: string
  name: string
  specialization: string
  phone: string
  chamber: string
  registrationNo?: string
  address?: string
  notes?: string
  status: 'active' | 'inactive'
  createdAt: string
  updatedAt: string
}

export interface Prescription {
  id: string
  prescriptionCode: string
  patientId?: string
  patientName?: string
  customerId: string
  customerName: string
  doctorId?: string
  doctorName: string
  doctorRegNo?: string
  prescriptionDate: string
  referenceNumber: string
  fileDataUrl?: string
  fileName?: string
  fileMimeType?: string
  notes?: string
  createdAt: string
  updatedAt: string
}

export interface Supplier {
  id: string
  name: string
  companyName?: string
  contactPerson?: string
  phone: string
  email?: string
  address?: string
  tradeLicense?: string
  openingBalance: number
  outstandingDue: number
  totalSupplied: number
  totalOrders: number
  notes?: string
  createdAt: string
  updatedAt: string
}

export interface Payment {
  id: string
  paymentNumber: string
  entityType: 'customer' | 'supplier' | 'sale' | 'purchase' | 'refund'
  entityId: string
  entityName: string
  referenceId?: string
  referenceNo?: string
  direction: 'in' | 'out'
  amount: number
  method: PaymentMethod
  transactionRef?: string
  notes?: string
  recordedBy: string
  createdAt: string
}

export interface ExpenseCategory {
  id: string
  name: string
  description?: string
  createdAt: string
}

export interface Expense {
  id: string
  expenseNumber: string
  categoryId: string
  categoryName: string
  title: string
  amount: number
  expenseDate: string
  paymentMethod: Exclude<PaymentMethod, 'split'>
  referenceNo?: string
  notes?: string
  createdBy: string
  createdAt: string
}

export type SupplierCreditNoteStatus =
  | 'pending_dispatch'
  | 'sent_to_supplier'
  | 'credit_note_received'
  | 'cash_refunded'
  | 'replacement_received'

export interface ReturnRecord {
  id: string
  returnNumber: string
  returnType: 'sale_return' | 'purchase_return'
  referenceId: string
  referenceNo: string
  partyId: string
  partyName: string
  items: {
    productId: string
    productName: string
    sku: string
    batchNumber?: string
    quantity: number
    unitAmount: number
    lineTotal: number
    subtotalAmount?: number
    vatAmount?: number
    discountProrated?: number
    restockedBatches?: {
      batchId: string
      batchNumber: string
      quantity: number
    }[]
  }[]
  subtotalAmount?: number
  vatAmount?: number
  discountProrated?: number
  totalAmount: number
  refundMethod: Exclude<PaymentMethod, 'split'>
  reason: string
  creditNoteStatus?: SupplierCreditNoteStatus
  creditNoteNumber?: string
  creditNoteApplied?: boolean
  creditNoteConfirmedAt?: string
  creditNoteConfirmedBy?: string
  creditNoteNotes?: string
  processedBy: string
  createdAt: string
}

export interface StockSnapshotItem {
  productId: string
  productName: string
  sku: string
  categoryName: string
  manufacturer: string
  productType: ProductClassification
  unit: string
  sellableUnits: number
  expiredUnits: number
  damagedUnits: number
  batchCount: number
  costValue: number
  retailValue: number
  mrpValue: number
}

export interface StockSnapshot {
  id: string
  snapshotNumber: string
  label: string
  snapshotDate: string
  totalProducts: number
  totalSellableUnits: number
  totalExpiredUnits: number
  totalDamagedUnits: number
  totalCostValue: number
  totalRetailValue: number
  totalMrpValue: number
  pharmacyUnits: number
  pharmacyCostValue: number
  nonPharmacyUnits: number
  nonPharmacyCostValue: number
  items: StockSnapshotItem[]
  notes?: string
  createdBy: string
  createdAt: string
}

export type OrderType = 'wholesale' | 'institutional' | 'advance_prescription'

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'ready'
  | 'converted_to_sale'
  | 'cancelled'

export interface OrderItem {
  id: string
  productId: string
  productName: string
  sku: string
  unit: string
  quantity: number
  unitPrice: number
  lineTotal: number
}

export interface Order {
  id: string
  orderNumber: string
  orderType: OrderType
  customerId: string
  customerName: string
  customerPhone?: string
  patientId?: string
  patientName?: string
  prescriptionRef?: string
  expectedDate: string
  items: OrderItem[]
  itemsCount: number
  subtotal: number
  discountAmount: number
  grandTotal: number
  advancePaid: number
  balanceDue: number
  paymentMethod?: Exclude<PaymentMethod, 'split'>
  status: OrderStatus
  convertedSaleId?: string
  convertedInvoiceNumber?: string
  notes?: string
  createdBy: string
  createdAt: string
  updatedAt: string
}

export interface LoyaltyTransaction {
  id: string
  customerId: string
  customerName: string
  type: 'earn' | 'redeem' | 'return_reversal' | 'manual_adjust'
  points: number // positive for earn/add, negative for redeem/reversal
  balanceAfter: number
  referenceId?: string
  referenceNo?: string
  notes?: string
  recordedBy: string
  createdAt: string
}

export interface NotificationItem {
  id: string
  type: 'low_stock' | 'out_of_stock' | 'expiry_warning' | 'expired' | 'system'
  title: string
  message: string
  severity: 'info' | 'warning' | 'danger'
  read: boolean
  relatedId?: string
  createdAt: string
}

export interface StaffMember {
  id: string
  name: string
  email: string
  phone: string
  role: StaffRole
  designation?: string
  baseSalary?: number
  commissionRatePct?: number
  weeklyOffDays?: string[]
  defaultShift?: string
  status: 'active' | 'inactive'
  permissions: PermissionKey[]
  /** @deprecated Legacy plaintext PIN retained only for read-only migration compatibility. Never written by new code. */
  pinCode?: string
  pinHash?: string
  pinSalt?: string
  pinKdf?: 'pbkdf2-sha256'
  pinIterations?: number
  joinedAt: string
  lastActiveAt?: string
}

export type MasterRecordKind = 'unit_type' | 'counter' | 'designation' | 'company'

export interface MasterRecord {
  id: string
  kind: MasterRecordKind
  name: string
  code?: string
  description?: string
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export type AttendanceStatus = 'present' | 'absent' | 'leave' | 'weekend_off' | 'half_day'

export interface StaffAttendance {
  id: string
  staffId: string
  staffName: string
  date: string // YYYY-MM-DD
  status: AttendanceStatus
  shift?: string
  notes?: string
  recordedBy: string
  createdAt: string
  updatedAt: string
}

export interface PayrollRecord {
  id: string
  payrollNumber: string
  staffId: string
  staffName: string
  staffRole: StaffRole
  designation?: string
  monthKey: string // YYYY-MM
  baseSalary: number
  commissionRatePct: number
  salesVolume: number
  commissionAmount: number
  bonusAmount: number
  deductions: number
  netPayable: number
  presentDays: number
  absentDays: number
  leaveDays: number
  weekendOffDays: number
  status: 'draft' | 'paid'
  paymentMethod?: Exclude<PaymentMethod, 'split'>
  expenseId?: string
  notes?: string
  paidAt?: string
  processedBy: string
  createdAt: string
  updatedAt: string
}

export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense'

export interface Account {
  id: string
  code: string
  name: string
  type: AccountType
  openingBalance: number
  description?: string
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface JournalLine {
  accountId: string
  accountCode: string
  accountName: string
  debit: number
  credit: number
  memo?: string
}

export interface JournalEntry {
  id: string
  entryNumber: string
  entryDate: string // YYYY-MM-DD
  description: string
  referenceNo?: string
  lines: JournalLine[]
  totalDebit: number
  totalCredit: number
  status: 'posted' | 'reversed'
  reversedByEntryId?: string
  reversesEntryId?: string
  createdBy: string
  createdAt: string
}

export interface CashDrawerSession {
  id: string
  drawerDate: string // YYYY-MM-DD
  openingBalance: number
  manualCashIn: number
  manualCashOut: number
  cashSalesIn: number
  cashRefundsOut: number
  cashExpensesOut: number
  cashSupplierPaymentsOut: number
  expectedClosingBalance: number
  countedClosingBalance?: number
  variance?: number
  status: 'open' | 'closed'
  notes?: string
  openedBy: string
  openedAt: string
  closedBy?: string
  closedAt?: string
}

export interface FixedAsset {
  id: string
  assetCode: string
  name: string
  category: string
  purchaseDate: string
  purchaseCost: number
  salvageValue: number
  usefulLifeYears: number
  accumulatedDepreciation: number
  netBookValue: number
  status: 'active' | 'disposed'
  notes?: string
  createdAt: string
  updatedAt: string
}

export interface FiscalYear {
  id: string
  name: string
  startDate: string
  endDate: string
  status: 'open' | 'closed'
  closingNetProfit?: number
  closingTotalAssets?: number
  closingTotalLiabilities?: number
  closingTotalEquity?: number
  closedBy?: string
  closedAt?: string
  createdAt: string
}

export interface ActivityLog {
  id: string
  staffId: string
  staffName: string
  staffRole: StaffRole
  action: string
  module: string
  details: string
  metadata?: Record<string, unknown>
  createdAt: string
}

export interface AppSettings {
  id: string
  store: {
    storeName: string
    tagline: string
    logoUrl: string
    address: string
    phone: string
    email: string
    licenseNumber: string
    invoicePrefix: string
    purchasePrefix: string
  }
  pos: {
    vatRate: number
    defaultCustomerId: string
    defaultPaymentMethod: Exclude<PaymentMethod, 'split'>
    receiptHeader: string
    receiptFooter: string
    showLogoOnReceipt: boolean
    showDoctorOnReceipt: boolean
    barcodePrefix: string
    barcodeFormat: 'CODE128' | 'EAN13'
    autoPrintReceipt: boolean
  }
  inventory: {
    lowStockThreshold: number
    overstockMultiplier?: number
    expiryAlertDays: number
    enableFefo: boolean
    blockExpiredSales: boolean
    preventNegativeStock: boolean
    autoGenerateBatch: boolean
  }
  user: {
    activeStaffId: string
    profileName: string
    profileEmail: string
    profilePhone: string
  }
  sequences?: {
    lastInvoiceSeq?: number
    lastPurchaseSeq?: number
    lastGrnSeq?: number
    lastReturnSeq?: number
    lastPaymentSeq?: number
    lastSnapshotSeq?: number
    lastOrderSeq?: number
    lastPayrollSeq?: number
    lastJournalSeq?: number
  }
  initializedClean?: boolean
  updatedAt: string
}
