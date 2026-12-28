import { useLiveQuery } from 'dexie-react-hooks'
import { repositories, db } from '@/repositories'
import { useAuthStore } from '@/store/useAuthStore'
import { evaluateStaffPermission } from '@/utils/authCrypto'
import type { PermissionKey } from '@/types'

export function useProducts() {
  return useLiveQuery(() => repositories.products.getAll(), []) ?? []
}

export function useCategories() {
  return useLiveQuery(() => repositories.categories.getAll(), []) ?? []
}

export function useBrands() {
  return useLiveQuery(() => repositories.brands.getAll(), []) ?? []
}

export function useBatches() {
  return useLiveQuery(() => repositories.batches.getAll(), []) ?? []
}

export function useStockMovements() {
  return (
    useLiveQuery(
      () => db.stockMovements.orderBy('createdAt').reverse().toArray(),
      []
    ) ?? []
  )
}

export function useSales() {
  return (
    useLiveQuery(() => db.sales.orderBy('createdAt').reverse().toArray(), []) ??
    []
  )
}

export function useSaleItems(saleId?: string) {
  return (
    useLiveQuery(
      () =>
        saleId
          ? db.saleItems.where('saleId').equals(saleId).toArray()
          : repositories.saleItems.getAll(),
      [saleId]
    ) ?? []
  )
}

export function useDraftSales() {
  return (
    useLiveQuery(
      () => db.draftSales.orderBy('updatedAt').reverse().toArray(),
      []
    ) ?? []
  )
}

export function usePurchases() {
  return (
    useLiveQuery(
      () => db.purchases.orderBy('createdAt').reverse().toArray(),
      []
    ) ?? []
  )
}

export function usePurchaseItems(purchaseId?: string) {
  return (
    useLiveQuery(
      () =>
        purchaseId
          ? db.purchaseItems.where('purchaseId').equals(purchaseId).toArray()
          : repositories.purchaseItems.getAll(),
      [purchaseId]
    ) ?? []
  )
}

export function useCustomers() {
  return useLiveQuery(() => repositories.customers.getAll(), []) ?? []
}

export function usePatients() {
  return useLiveQuery(() => repositories.patients.getAll(), []) ?? []
}

export function useDoctors() {
  return useLiveQuery(() => repositories.doctors.getAll(), []) ?? []
}

export function usePrescriptions() {
  return (
    useLiveQuery(
      () =>
        db.prescriptions
          .toArray()
          .then((rows) =>
            rows.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
          ),
      []
    ) ?? []
  )
}

export function useSuppliers() {
  return useLiveQuery(() => repositories.suppliers.getAll(), []) ?? []
}

export function usePayments() {
  return (
    useLiveQuery(
      () => db.payments.orderBy('createdAt').reverse().toArray(),
      []
    ) ?? []
  )
}

export function useExpenses() {
  return (
    useLiveQuery(
      () => db.expenses.orderBy('expenseDate').reverse().toArray(),
      []
    ) ?? []
  )
}

export function useExpenseCategories() {
  return useLiveQuery(() => repositories.expenseCategories.getAll(), []) ?? []
}

export function useReturns() {
  return (
    useLiveQuery(
      () => db.returns.orderBy('createdAt').reverse().toArray(),
      []
    ) ?? []
  )
}

export function useNotifications() {
  return (
    useLiveQuery(
      () => db.notifications.orderBy('createdAt').reverse().toArray(),
      []
    ) ?? []
  )
}

export function useStaff() {
  return useLiveQuery(() => repositories.staff.getAll(), []) ?? []
}

export function useActivityLogs() {
  return (
    useLiveQuery(
      () => db.activityLogs.orderBy('createdAt').reverse().limit(150).toArray(),
      []
    ) ?? []
  )
}

export function useSettings() {
  return useLiveQuery(() => repositories.settings.getById('app_settings'), [])
}

export function useRequiredItems() {
  return (
    useLiveQuery(
      () => db.requiredItems.orderBy('createdAt').reverse().toArray(),
      []
    ) ?? []
  )
}

export function useGoodsReceivedNotes(purchaseId?: string) {
  return (
    useLiveQuery(
      () =>
        purchaseId
          ? db.goodsReceivedNotes.where('purchaseId').equals(purchaseId).reverse().toArray()
          : db.goodsReceivedNotes.orderBy('createdAt').reverse().toArray(),
      [purchaseId]
    ) ?? []
  )
}

export function useStockSnapshots() {
  return (
    useLiveQuery(
      () => db.stockSnapshots.orderBy('createdAt').reverse().toArray(),
      []
    ) ?? []
  )
}

export function useOrders() {
  return (
    useLiveQuery(
      () => db.orders.orderBy('createdAt').reverse().toArray(),
      []
    ) ?? []
  )
}

export function useLoyaltyTransactions(customerId?: string) {
  return (
    useLiveQuery(
      () =>
        customerId
          ? db.loyaltyTransactions.where('customerId').equals(customerId).reverse().toArray()
          : db.loyaltyTransactions.orderBy('createdAt').reverse().toArray(),
      [customerId]
    ) ?? []
  )
}

export function useMasterRecords(kind?: string) {
  return (
    useLiveQuery(
      () =>
        kind
          ? db.masterRecords.where('kind').equals(kind).toArray()
          : db.masterRecords.orderBy('createdAt').toArray(),
      [kind]
    ) ?? []
  )
}

export function useStaffAttendance(date?: string) {
  return (
    useLiveQuery(
      () =>
        date
          ? db.staffAttendance.where('date').equals(date).toArray()
          : db.staffAttendance.orderBy('date').reverse().toArray(),
      [date]
    ) ?? []
  )
}

export function usePayrollRecords(monthKey?: string) {
  return (
    useLiveQuery(
      () =>
        monthKey
          ? db.payrollRecords.where('monthKey').equals(monthKey).toArray()
          : db.payrollRecords.orderBy('createdAt').reverse().toArray(),
      [monthKey]
    ) ?? []
  )
}

export function useAccounts() {
  return useLiveQuery(() => db.accounts.orderBy('code').toArray(), []) ?? []
}

export function useJournalEntries() {
  return (
    useLiveQuery(() => db.journalEntries.orderBy('createdAt').reverse().toArray(), []) ?? []
  )
}

export function useCashDrawers() {
  return (
    useLiveQuery(() => db.cashDrawers.orderBy('drawerDate').reverse().toArray(), []) ?? []
  )
}

export function useFixedAssets() {
  return (
    useLiveQuery(() => db.fixedAssets.orderBy('createdAt').reverse().toArray(), []) ?? []
  )
}

export function useFiscalYears() {
  return (
    useLiveQuery(() => db.fiscalYears.orderBy('startDate').reverse().toArray(), []) ?? []
  )
}

export function useActiveStaff() {
  const unlockedStaffId = useAuthStore((s) => s.unlockedStaffId)
  const staffRaw = useLiveQuery(() => repositories.staff.getAll(), [])
  const isLoading = staffRaw === undefined

  const active =
    unlockedStaffId && staffRaw
      ? staffRaw.find((s) => s.id === unlockedStaffId && s.status === 'active')
      : undefined

  // Fail-closed permission check: returns false while loading or when staff is missing/inactive.
  const hasPermission = (perm: PermissionKey): boolean => {
    return evaluateStaffPermission(active, perm)
  }

  return { activeStaff: active, isLoading, hasPermission }
}
