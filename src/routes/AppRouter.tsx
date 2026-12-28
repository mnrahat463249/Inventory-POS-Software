import { useEffect, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'
import { LoginScreen } from '@/components/auth/LoginScreen'
import { Card } from '@/components/common/ui'
import { AdminLayout } from '@/components/layout/AdminLayout'
import { useActiveStaff } from '@/hooks/useData'
import { HARD_MAX_IDLE_LOCK_MS, IDLE_LOCK_TIMEOUT_MS, useAuthStore } from '@/store/useAuthStore'
import { usePosStore } from '@/store/usePosStore'
import type { PermissionKey } from '@/types'
import { PosPage } from '@/pages/POS/PosPage'
import { DashboardPage } from '@/pages/Dashboard/DashboardPage'
import { ProductsPage } from '@/pages/Products/ProductsPage'
import { CategoriesPage } from '@/pages/Categories/CategoriesPage'
import { BrandsPage } from '@/pages/Brands/BrandsPage'
import { SetupMastersPage } from '@/pages/Setup/SetupMastersPage'
import { InventoryPage } from '@/pages/Inventory/InventoryPage'
import { StockAdjustmentsPage } from '@/pages/Inventory/StockAdjustmentsPage'
import { BatchesPage } from '@/pages/Batches/BatchesPage'
import { RequiredItemsPage } from '@/pages/RequiredItems/RequiredItemsPage'
import { OrdersPage } from '@/pages/Orders/OrdersPage'
import { PurchasesPage } from '@/pages/Purchases/PurchasesPage'
import { PurchaseReturnsPage } from '@/pages/Purchases/PurchaseReturnsPage'
import { SalesPage } from '@/pages/Sales/SalesPage'
import { SalesReturnsPage } from '@/pages/Sales/SalesReturnsPage'
import { CustomersPage } from '@/pages/Customers/CustomersPage'
import { PatientsPage } from '@/pages/Patients/PatientsPage'
import { PrescriptionsPage } from '@/pages/Prescriptions/PrescriptionsPage'
import { DoctorsPage } from '@/pages/Doctors/DoctorsPage'
import { SuppliersPage } from '@/pages/Suppliers/SuppliersPage'
import { ExpensesPage } from '@/pages/Expenses/ExpensesPage'
import { AccountantPage } from '@/pages/Accountant/AccountantPage'
import { ReportsPage } from '@/pages/Reports/ReportsPage'
import { CommercialProfitPage } from '@/pages/Commercial/CommercialProfitPage'
import { StaffPage } from '@/pages/Staff/StaffPage'
import { NotificationsPage } from '@/pages/Notifications/NotificationsPage'
import { SettingsPage } from '@/pages/Settings/SettingsPage'

function RequirePermission({
  permission,
  children,
}: {
  permission: PermissionKey
  children: ReactNode
}) {
  const { activeStaff, hasPermission } = useActiveStaff()
  if (!hasPermission(permission)) {
    return (
      <div className="max-w-lg mx-auto my-12">
        <Card className="p-6 text-center space-y-2 border-[#F3C6C6]">
          <ShieldAlert className="h-8 w-8 text-[#D94B4B] mx-auto" />
          <h2 className="text-base font-bold text-[#202B3C]">Access Restricted</h2>
          <p className="text-xs text-[#7B8494]">
            Your active role (<strong>{activeStaff?.role || 'Staff'}</strong>) does not have
            permission (<code className="font-mono">{permission}</code>) to access this module.
          </p>
        </Card>
      </div>
    )
  }
  return <>{children}</>
}

function DefaultHomeRedirect() {
  const { hasPermission } = useActiveStaff()
  if (hasPermission('pos.access')) return <Navigate to="/pos" replace />
  if (hasPermission('inventory.view')) return <Navigate to="/inventory" replace />
  if (hasPermission('reports.view')) return <Navigate to="/dashboard" replace />
  return <Navigate to="/notifications" replace />
}

export function AppRouter() {
  const unlockedStaffId = useAuthStore((s) => s.unlockedStaffId)
  const lock = useAuthStore((s) => s.lock)
  const touchActivity = useAuthStore((s) => s.touchActivity)
  const { activeStaff, isLoading } = useActiveStaff()

  // Fail-closed validation: if unlockedStaffId does not match an active staff record, lock immediately.
  useEffect(() => {
    if (unlockedStaffId && !isLoading && !activeStaff) {
      lock()
    }
  }, [unlockedStaffId, isLoading, activeStaff, lock])

  // Safe inactivity auto-lock: never interrupts an active POS cart or open dialog/unsaved transaction.
  useEffect(() => {
    if (!unlockedStaffId || !activeStaff) return

    const onActivity = () => touchActivity()
    const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'wheel', 'touchstart']
    for (const ev of events) {
      window.addEventListener(ev, onActivity, { passive: true })
    }

    const intervalId = window.setInterval(() => {
      const { lastActivityAt } = useAuthStore.getState()
      const idleElapsed = Date.now() - lastActivityAt
      if (idleElapsed < IDLE_LOCK_TIMEOUT_MS) return
      // Hard maximum idle ceiling prevents indefinite unlocked sessions even if a cart/modal is left open.
      if (idleElapsed >= HARD_MAX_IDLE_LOCK_MS) {
        lock()
        return
      }
      // Between 30m and 2h, ONLY defer auto-lock for an active POS checkout or non-empty POS cart
      // (arbitrary non-checkout dialogs do not suppress locking).
      const hasActiveCart = usePosStore.getState().cart.length > 0
      const hasActiveCheckout = Boolean(document.querySelector('[data-pos-checkout-active="true"]'))
      if (hasActiveCart || hasActiveCheckout) return
      lock()
    }, 30_000)

    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, onActivity)
      }
      window.clearInterval(intervalId)
    }
  }, [unlockedStaffId, activeStaff, lock, touchActivity])

  if (!unlockedStaffId) {
    return <LoginScreen />
  }

  if (isLoading) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-[#F8FAFC] gap-2">
        <div className="h-7 w-7 rounded-full border-2 border-[#328CC6] border-t-transparent animate-spin" />
        <div className="text-xs font-medium text-[#7B8494]">Verifying staff session...</div>
      </div>
    )
  }

  if (!activeStaff) {
    return <LoginScreen />
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<DefaultHomeRedirect />} />

        {/* Single Persistent Application Shell Wrapping ALL Routes Including POS & Dashboard */}
        <Route element={<AdminLayout />}>
          <Route
            path="/pos"
            element={
              <RequirePermission permission="pos.access">
                <PosPage />
              </RequirePermission>
            }
          />
          <Route
            path="/dashboard"
            element={
              <RequirePermission permission="reports.view">
                <DashboardPage />
              </RequirePermission>
            }
          />
          <Route
            path="/products"
            element={
              <RequirePermission permission="products.view">
                <ProductsPage />
              </RequirePermission>
            }
          />
          <Route
            path="/categories"
            element={
              <RequirePermission permission="products.view">
                <CategoriesPage />
              </RequirePermission>
            }
          />
          <Route
            path="/brands"
            element={
              <RequirePermission permission="products.view">
                <BrandsPage />
              </RequirePermission>
            }
          />
          <Route
            path="/setup"
            element={
              <RequirePermission permission="settings.manage">
                <SetupMastersPage />
              </RequirePermission>
            }
          />
          <Route
            path="/inventory"
            element={
              <RequirePermission permission="inventory.view">
                <InventoryPage />
              </RequirePermission>
            }
          />
          <Route
            path="/inventory/adjustments"
            element={
              <RequirePermission permission="inventory.manage">
                <StockAdjustmentsPage />
              </RequirePermission>
            }
          />
          <Route
            path="/inventory/batches"
            element={
              <RequirePermission permission="inventory.view">
                <BatchesPage />
              </RequirePermission>
            }
          />
          <Route
            path="/required-items"
            element={
              <RequirePermission permission="inventory.view">
                <RequiredItemsPage />
              </RequirePermission>
            }
          />
          <Route path="/batches" element={<Navigate to="/inventory/batches" replace />} />
          <Route
            path="/orders"
            element={
              <RequirePermission permission="sales.view">
                <OrdersPage />
              </RequirePermission>
            }
          />
          <Route
            path="/purchases"
            element={
              <RequirePermission permission="purchases.view">
                <PurchasesPage />
              </RequirePermission>
            }
          />
          <Route
            path="/purchases/returns"
            element={
              <RequirePermission permission="purchases.manage">
                <PurchaseReturnsPage />
              </RequirePermission>
            }
          />
          <Route
            path="/sales"
            element={
              <RequirePermission permission="sales.view">
                <SalesPage />
              </RequirePermission>
            }
          />
          <Route
            path="/sales/returns"
            element={
              <RequirePermission permission="sales.return">
                <SalesReturnsPage />
              </RequirePermission>
            }
          />
          <Route
            path="/customers"
            element={
              <RequirePermission permission="customers.manage">
                <CustomersPage />
              </RequirePermission>
            }
          />
          <Route
            path="/patients"
            element={
              <RequirePermission permission="patients.view_medical">
                <PatientsPage />
              </RequirePermission>
            }
          />
          <Route
            path="/prescriptions"
            element={
              <RequirePermission permission="patients.view_medical">
                <PrescriptionsPage />
              </RequirePermission>
            }
          />
          <Route
            path="/doctors"
            element={
              <RequirePermission permission="patients.view_medical">
                <DoctorsPage />
              </RequirePermission>
            }
          />
          <Route
            path="/suppliers"
            element={
              <RequirePermission permission="suppliers.manage">
                <SuppliersPage />
              </RequirePermission>
            }
          />
          <Route
            path="/expenses"
            element={
              <RequirePermission permission="expenses.manage">
                <ExpensesPage />
              </RequirePermission>
            }
          />
          <Route
            path="/accountant"
            element={
              <RequirePermission permission="reports.view">
                <AccountantPage />
              </RequirePermission>
            }
          />
          <Route
            path="/reports"
            element={
              <RequirePermission permission="reports.view">
                <ReportsPage />
              </RequirePermission>
            }
          />
          <Route
            path="/commercial"
            element={
              <RequirePermission permission="reports.view">
                <CommercialProfitPage />
              </RequirePermission>
            }
          />
          <Route
            path="/staff"
            element={
              <RequirePermission permission="staff.manage">
                <StaffPage />
              </RequirePermission>
            }
          />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route
            path="/settings"
            element={
              <RequirePermission permission="settings.manage">
                <SettingsPage />
              </RequirePermission>
            }
          />
        </Route>

        <Route path="*" element={<DefaultHomeRedirect />} />
      </Routes>
    </BrowserRouter>
  )
}
