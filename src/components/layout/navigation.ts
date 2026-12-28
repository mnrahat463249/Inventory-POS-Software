import {
  Award,
  BarChart3,
  Bell,
  Boxes,
  ClipboardList,
  FileHeart,
  FolderTree,
  HeartPulse,
  LayoutDashboard,
  Layers,
  Package,
  ReceiptText,
  RotateCcw,
  Settings,
  ShoppingCart,
  SlidersHorizontal,
  Stethoscope,
  Truck,
  Undo2,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'

import type { PermissionKey } from '@/types'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  group: 'Core' | 'Catalog' | 'Inventory' | 'Transactions' | 'People & Clinical' | 'Finance & System'
  showUnreadBadge?: boolean
  requiredPermission?: PermissionKey
}

export const SIDEBAR_NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Core', requiredPermission: 'reports.view' },
  { to: '/pos', label: 'POS Terminal', icon: ShoppingCart, group: 'Core', requiredPermission: 'pos.access' },

  { to: '/products', label: 'Products', icon: Package, group: 'Catalog', requiredPermission: 'products.view' },
  { to: '/categories', label: 'Categories', icon: FolderTree, group: 'Catalog', requiredPermission: 'products.view' },
  { to: '/brands', label: 'Brands', icon: Award, group: 'Catalog', requiredPermission: 'products.view' },
  { to: '/setup', label: 'Master SetUp', icon: Settings, group: 'Catalog', requiredPermission: 'settings.manage' },

  { to: '/inventory', label: 'Inventory', icon: Boxes, group: 'Inventory', requiredPermission: 'inventory.view' },
  { to: '/inventory/adjustments', label: 'Stock Adjustments', icon: SlidersHorizontal, group: 'Inventory', requiredPermission: 'inventory.manage' },
  { to: '/inventory/batches', label: 'Batch & Expiry', icon: Layers, group: 'Inventory', requiredPermission: 'inventory.view' },
  { to: '/required-items', label: 'Required Items', icon: ClipboardList, group: 'Inventory', requiredPermission: 'inventory.view' },

  { to: '/orders', label: 'Orders', icon: ShoppingCart, group: 'Transactions', requiredPermission: 'sales.view' },
  { to: '/purchases', label: 'Purchases', icon: ClipboardList, group: 'Transactions', requiredPermission: 'purchases.view' },
  { to: '/purchases/returns', label: 'Purchase Returns', icon: Undo2, group: 'Transactions', requiredPermission: 'purchases.manage' },
  { to: '/sales', label: 'Sales History', icon: ReceiptText, group: 'Transactions', requiredPermission: 'sales.view' },
  { to: '/sales/returns', label: 'Sales Returns', icon: RotateCcw, group: 'Transactions', requiredPermission: 'sales.return' },

  { to: '/customers', label: 'Customers', icon: Users, group: 'People & Clinical', requiredPermission: 'customers.manage' },
  { to: '/patients', label: 'Patients', icon: HeartPulse, group: 'People & Clinical', requiredPermission: 'patients.view_medical' },
  { to: '/prescriptions', label: 'Prescriptions', icon: FileHeart, group: 'People & Clinical', requiredPermission: 'patients.view_medical' },
  { to: '/doctors', label: 'Doctors', icon: Stethoscope, group: 'People & Clinical', requiredPermission: 'patients.view_medical' },
  { to: '/suppliers', label: 'Suppliers', icon: Truck, group: 'People & Clinical', requiredPermission: 'suppliers.manage' },

  { to: '/expenses', label: 'Expenses', icon: Wallet, group: 'Finance & System', requiredPermission: 'expenses.manage' },
  { to: '/accountant', label: 'Accountant', icon: ReceiptText, group: 'Finance & System', requiredPermission: 'reports.view' },
  { to: '/commercial', label: 'Commercial & Profit', icon: BarChart3, group: 'Finance & System', requiredPermission: 'reports.view' },
  { to: '/reports', label: 'Reports', icon: BarChart3, group: 'Finance & System', requiredPermission: 'reports.view' },
  { to: '/staff', label: 'Staff Management', icon: UserCog, group: 'Finance & System', requiredPermission: 'staff.manage' },
  { to: '/notifications', label: 'Notifications', icon: Bell, group: 'Finance & System', showUnreadBadge: true },
  { to: '/settings', label: 'Settings', icon: Settings, group: 'Finance & System', requiredPermission: 'settings.manage' },
]

export const SIDEBAR_GROUPS: NavItem['group'][] = [
  'Core',
  'Catalog',
  'Inventory',
  'Transactions',
  'People & Clinical',
  'Finance & System',
]
