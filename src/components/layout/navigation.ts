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

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  group: 'Core' | 'Catalog' | 'Inventory' | 'Transactions' | 'People & Clinical' | 'Finance & System'
  showUnreadBadge?: boolean
}

export const SIDEBAR_NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Core' },
  { to: '/pos', label: 'POS Terminal', icon: ShoppingCart, group: 'Core' },

  { to: '/products', label: 'Products', icon: Package, group: 'Catalog' },
  { to: '/categories', label: 'Categories', icon: FolderTree, group: 'Catalog' },
  { to: '/brands', label: 'Brands', icon: Award, group: 'Catalog' },
  { to: '/setup', label: 'Master SetUp', icon: Settings, group: 'Catalog' },

  { to: '/inventory', label: 'Inventory', icon: Boxes, group: 'Inventory' },
  { to: '/inventory/adjustments', label: 'Stock Adjustments', icon: SlidersHorizontal, group: 'Inventory' },
  { to: '/inventory/batches', label: 'Batch & Expiry', icon: Layers, group: 'Inventory' },
  { to: '/required-items', label: 'Required Items', icon: ClipboardList, group: 'Inventory' },

  { to: '/orders', label: 'Orders', icon: ShoppingCart, group: 'Transactions' },
  { to: '/purchases', label: 'Purchases', icon: ClipboardList, group: 'Transactions' },
  { to: '/purchases/returns', label: 'Purchase Returns', icon: Undo2, group: 'Transactions' },
  { to: '/sales', label: 'Sales History', icon: ReceiptText, group: 'Transactions' },
  { to: '/sales/returns', label: 'Sales Returns', icon: RotateCcw, group: 'Transactions' },

  { to: '/customers', label: 'Customers', icon: Users, group: 'People & Clinical' },
  { to: '/patients', label: 'Patients', icon: HeartPulse, group: 'People & Clinical' },
  { to: '/prescriptions', label: 'Prescriptions', icon: FileHeart, group: 'People & Clinical' },
  { to: '/doctors', label: 'Doctors', icon: Stethoscope, group: 'People & Clinical' },
  { to: '/suppliers', label: 'Suppliers', icon: Truck, group: 'People & Clinical' },

  { to: '/expenses', label: 'Expenses', icon: Wallet, group: 'Finance & System' },
  { to: '/accountant', label: 'Accountant', icon: ReceiptText, group: 'Finance & System' },
  { to: '/commercial', label: 'Commercial & Profit', icon: BarChart3, group: 'Finance & System' },
  { to: '/reports', label: 'Reports', icon: BarChart3, group: 'Finance & System' },
  { to: '/staff', label: 'Staff Management', icon: UserCog, group: 'Finance & System' },
  { to: '/notifications', label: 'Notifications', icon: Bell, group: 'Finance & System', showUnreadBadge: true },
  { to: '/settings', label: 'Settings', icon: Settings, group: 'Finance & System' },
]

export const SIDEBAR_GROUPS: NavItem['group'][] = [
  'Core',
  'Catalog',
  'Inventory',
  'Transactions',
  'People & Clinical',
  'Finance & System',
]
