import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AdminLayout } from '@/components/layout/AdminLayout'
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

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/pos" replace />} />

        {/* Single Persistent Application Shell Wrapping ALL Routes Including POS & Dashboard */}
        <Route element={<AdminLayout />}>
          <Route path="/pos" element={<PosPage />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/products" element={<ProductsPage />} />
          <Route path="/categories" element={<CategoriesPage />} />
          <Route path="/brands" element={<BrandsPage />} />
          <Route path="/setup" element={<SetupMastersPage />} />
          <Route path="/inventory" element={<InventoryPage />} />
          <Route path="/inventory/adjustments" element={<StockAdjustmentsPage />} />
          <Route path="/inventory/batches" element={<BatchesPage />} />
          <Route path="/required-items" element={<RequiredItemsPage />} />
          <Route path="/batches" element={<Navigate to="/inventory/batches" replace />} />
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/purchases" element={<PurchasesPage />} />
          <Route path="/purchases/returns" element={<PurchaseReturnsPage />} />
          <Route path="/sales" element={<SalesPage />} />
          <Route path="/sales/returns" element={<SalesReturnsPage />} />
          <Route path="/customers" element={<CustomersPage />} />
          <Route path="/patients" element={<PatientsPage />} />
          <Route path="/prescriptions" element={<PrescriptionsPage />} />
          <Route path="/doctors" element={<DoctorsPage />} />
          <Route path="/suppliers" element={<SuppliersPage />} />
          <Route path="/expenses" element={<ExpensesPage />} />
          <Route path="/accountant" element={<AccountantPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/commercial" element={<CommercialProfitPage />} />
          <Route path="/staff" element={<StaffPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/pos" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
