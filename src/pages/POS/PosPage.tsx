import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  Bell,
  BookmarkPlus,
  Calculator,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Droplet,
  FileEdit,
  FileText,
  Heart,
  HeartPulse,
  LayoutDashboard,
  LogOut,
  MapPin,
  Maximize2,
  Minimize2,
  Minus,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  Pill,
  Plus,
  ScanBarcode,
  Search,
  ShoppingBag,
  ShoppingCart,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  Store,
  Sun,
  Syringe,
  Tag,
  Trash2,
  Truck,
  User,
  UserPlus,
  Video,
  Wind,
  X,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { ElasticScrollContainer } from '@/components/common/ElasticScrollContainer'
import { Badge, Button, ConfirmDialog, Input, Modal, Select } from '@/components/common/ui'
import { PosCalculatorModal } from '@/components/pos/PosCalculatorModal'
import { PosCheckoutModal } from '@/components/pos/PosCheckoutModal'
import { PosDraftsModal } from '@/components/pos/PosDraftsModal'
import { AddCustomerModal, CUSTOMER_TYPE_LABELS } from '@/components/pos/AddCustomerModal'
import { AddPatientModal } from '@/components/pos/AddPatientModal'
import { AttachPrescriptionModal } from '@/components/pos/AttachPrescriptionModal'
import { LasaSafetyModal } from '@/components/pos/LasaSafetyModal'
import {
  useActiveStaff,
  useBatches,
  useCategories,
  useCustomers,
  useDoctors,
  useDraftSales,
  useMasterRecords,
  useNotifications,
  usePatients,
  useProducts,
  useSettings,
} from '@/hooks/useData'
import {
  markAllNotificationsRead,
  recordLasaSafetyConfirmation,
  saveDraftSale,
} from '@/services/pharmacyService'
import { useAuthStore } from '@/store/useAuthStore'
import { usePosStore } from '@/store/usePosStore'
import {
  calculateItemDiscountAmount,
  calculateSaleTotals,
  isLasaProduct,
  resolveActiveCounters,
  resolvePosCounter,
  roundBdt,
} from '@/utils/calculations'
import { formatCurrency } from '@/utils/currency'
import { formatExpiryShort, isExpiredDate, isExpiringSoonDate } from '@/utils/date'
import type { Product } from '@/types'

function CategoryIcon({ name, active }: { name: string; active: boolean }) {
  const cls = `h-3.5 w-3.5 shrink-0 ${active ? 'text-white' : 'text-[#5A6577]'}`
  switch (name) {
    case 'pill':
      return <Pill className={cls} />
    case 'syringe':
      return <Syringe className={cls} />
    case 'heart':
      return <Heart className={cls} />
    case 'sparkles':
      return <Sparkles className={cls} />
    case 'droplet':
      return <Droplet className={cls} />
    case 'activity':
      return <Activity className={cls} />
    case 'sun':
      return <Sun className={cls} />
    case 'wind':
      return <Wind className={cls} />
    case 'stethoscope':
      return <Stethoscope className={cls} />
    default:
      return <Pill className={cls} />
  }
}

export function PosPage() {
  const navigate = useNavigate()
  const products = useProducts()
  const categories = useCategories()
  const batches = useBatches()
  const customers = useCustomers()
  const patients = usePatients()
  const doctors = useDoctors()
  const drafts = useDraftSales()
  const notifications = useNotifications()
  const settings = useSettings()
  const counterMasters = useMasterRecords('counter')
  const activeCounters = useMemo(() => resolveActiveCounters(counterMasters), [counterMasters])
  const { activeStaff, hasPermission } = useActiveStaff()
  const lockSession = useAuthStore((s) => s.lock)

  const {
    cart,
    selectedCounterId,
    selectedCustomerId,
    selectedPatientId,
    selectedPrescriptionId,
    selectedDoctorId,
    prescriptionRef,
    doctorName,
    discountType,
    discountValue,
    insuranceProvider,
    insuranceAmount,
    deliveryCharge,
    addItem,
    incrementItem,
    decrementItem,
    removeItem,
    setItemDiscount,
    clearAllDiscounts,
    clearCart,
    setSelectedCounterId,
    setSelectedCustomerId,
    setSelectedPatientId,
    setSelectedPrescription,
    setPrescriptionRef,
    setDoctorName,
    setDiscount,
    setInsurance,
    setDeliveryCharge,
    loadDraft,
  } = usePosStore()

  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState<string>('all')
  const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'low_stock' | 'rx' | 'expiring'>('all')
  const [scannerArmed, setScannerArmed] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [mobileCartOpen, setMobileCartOpen] = useState(false)
  const [isCheckoutOpen, setIsCheckoutOpen] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('demo-pharmacy-pos-checkout-open')
      return saved === null ? true : saved === 'true'
    } catch {
      return true
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem('demo-pharmacy-pos-checkout-open', String(isCheckoutOpen))
    } catch {
      // Ignore storage quota errors
    }
  }, [isCheckoutOpen])

  // Modals & Popovers
  const [headerSlotEl, setHeaderSlotEl] = useState<HTMLElement | null>(() =>
    typeof document !== 'undefined' ? document.getElementById('pos-header-slot') : null
  )
  const [calcOpen, setCalcOpen] = useState(false)
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [draftsOpen, setDraftsOpen] = useState(false)
  const [addCustomerOpen, setAddCustomerOpen] = useState(false)
  const [addPatientOpen, setAddPatientOpen] = useState(false)
  const [attachRxOpen, setAttachRxOpen] = useState(false)
  const [scanModalOpen, setScanModalOpen] = useState(false)
  const [barcodeInput, setBarcodeInput] = useState('')
  const [discountModalOpen, setDiscountModalOpen] = useState(false)
  const [liveModalOpen, setLiveModalOpen] = useState(false)
  const [sessionModalOpen, setSessionModalOpen] = useState(false)
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false)
  const [pendingLasa, setPendingLasa] = useState<{
    product: Product
    triggerSource: 'click' | 'barcode' | 'search_enter'
  } | null>(null)
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false)
  const [customerSearch, setCustomerSearch] = useState('')
  const [rxCombined, setRxCombined] = useState(
    prescriptionRef && doctorName
      ? `${prescriptionRef} / ${doctorName}`
      : prescriptionRef || doctorName || ''
  )

  const searchInputRef = useRef<HTMLInputElement>(null)
  const barcodeModalInputRef = useRef<HTMLInputElement>(null)
  const categoryBarRef = useRef<HTMLDivElement>(null)
  const customerDropdownRef = useRef<HTMLDivElement>(null)

  const expiryAlertDays = settings?.inventory.expiryAlertDays ?? 90
  const vatRate = settings?.pos.vatRate ?? 5

  // Bind to the persistent shared header portal slot inside AdminLayout
  useEffect(() => {
    setHeaderSlotEl(document.getElementById('pos-header-slot'))
  }, [])

  // Sync combined prescription/doctor input
  useEffect(() => {
    const joined =
      prescriptionRef && doctorName
        ? `${prescriptionRef} / ${doctorName}`
        : prescriptionRef || doctorName || ''
    setRxCombined(joined)
  }, [prescriptionRef, doctorName])

  // Close customer dropdown on outside click
  useEffect(() => {
    if (!customerDropdownOpen) return
    const onDocClick = (e: MouseEvent) => {
      if (
        customerDropdownRef.current &&
        !customerDropdownRef.current.contains(e.target as Node)
      ) {
        setCustomerDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [customerDropdownOpen])

  // Keyboard shortcuts: F2 focuses search/scanner, F9 opens checkout
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      } else if (e.key === 'F9' && cart.length > 0) {
        e.preventDefault()
        setCheckoutOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [cart.length])

  // Sellable non-expired stock per product from active batches
  const sellableStockMap = useMemo(() => {
    const map = new Map<string, { stock: number; earliestExpiry?: string; expiredOnly: boolean }>()
    for (const p of products) {
      if (p.isService) {
        map.set(p.id, { stock: 999, earliestExpiry: undefined, expiredOnly: false })
        continue
      }
      const pBatches = batches.filter((b) => b.productId === p.id && b.quantity > 0)
      const validBatches = pBatches
        .filter((b) => b.status === 'active' && !isExpiredDate(b.expiryDate))
        .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))
      const validQty = validBatches.reduce((s, b) => s + b.quantity, 0)
      const hasExpired = pBatches.some((b) => isExpiredDate(b.expiryDate) || b.status === 'expired')
      map.set(p.id, {
        stock: validQty,
        earliestExpiry: validBatches[0]?.expiryDate || p.expiryDate,
        expiredOnly: validQty === 0 && hasExpired,
      })
    }
    return map
  }, [products, batches])

  const activeProducts = useMemo(
    () => products.filter((p) => p.status === 'active'),
    [products]
  )

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const p of activeProducts) {
      counts.set(p.categoryId, (counts.get(p.categoryId) || 0) + 1)
    }
    return counts
  }, [activeProducts])

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return activeProducts.filter((p) => {
      if (selectedCategory !== 'all' && p.categoryId !== selectedCategory) return false

      const stockInfo = sellableStockMap.get(p.id)
      const sellable = p.isService ? 999 : (stockInfo?.stock ?? p.stock)
      const expDate = stockInfo?.earliestExpiry || p.expiryDate

      if (stockFilter === 'in_stock' && (sellable <= 0 || stockInfo?.expiredOnly)) return false
      if (stockFilter === 'low_stock' && (p.isService || sellable <= 0 || sellable > p.minStock))
        return false
      if (stockFilter === 'rx' && !p.prescriptionRequired) return false
      if (stockFilter === 'expiring' && (p.isService || !isExpiringSoonDate(expDate, expiryAlertDays)))
        return false

      if (!q) return true
      return (
        p.name.toLowerCase().includes(q) ||
        p.genericName.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.batchNumber.toLowerCase().includes(q)
      )
    })
  }, [activeProducts, selectedCategory, stockFilter, searchQuery, sellableStockMap, expiryAlertDays])

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])

  const activeCustomers = useMemo(
    () => customers.filter((c) => c.status !== 'archived'),
    [customers]
  )

  const selectedCustomer = useMemo(
    () =>
      activeCustomers.find((c) => c.id === selectedCustomerId) ||
      activeCustomers.find((c) => c.isDefaultWalkIn) ||
      activeCustomers[0],
    [activeCustomers, selectedCustomerId]
  )

  const activePatients = useMemo(
    () => patients.filter((p) => p.status !== 'archived'),
    [patients]
  )

  const selectedPatient = useMemo(
    () => (selectedPatientId ? activePatients.find((p) => p.id === selectedPatientId) ?? null : null),
    [activePatients, selectedPatientId]
  )

  const linkedPatientsForCustomer = useMemo(
    () =>
      selectedCustomer && !selectedCustomer.isDefaultWalkIn
        ? activePatients.filter((p) => p.linkedCustomerId === selectedCustomer.id)
        : [],
    [activePatients, selectedCustomer]
  )

  const otherPatients = useMemo(
    () =>
      selectedCustomer && !selectedCustomer.isDefaultWalkIn
        ? activePatients.filter((p) => p.linkedCustomerId !== selectedCustomer.id)
        : activePatients,
    [activePatients, selectedCustomer]
  )

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase()
    const list = activeCustomers.filter((c) => !c.isDefaultWalkIn)
    if (!q) return list
    return list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.customerCode || '').toLowerCase().includes(q)
    )
  }, [activeCustomers, customerSearch])

  const walkInCustomer = useMemo(
    () => activeCustomers.find((c) => c.isDefaultWalkIn),
    [activeCustomers]
  )

  const activeCounter = useMemo(
    () => resolvePosCounter(selectedCounterId, activeCounters),
    [selectedCounterId, activeCounters]
  )

  // Cart Calculations in BDT — strictly delegated to centralized calculations.ts
  const cartLines = useMemo(() => {
    return cart
      .map((item) => {
        const product = productMap.get(item.productId)
        if (!product) return null
        const grossLine = roundBdt(product.sellingPrice * item.quantity)
        const itemDiscountType = item.discountType || 'fixed'
        const itemDiscountValue = item.discountValue ?? 0
        const itemDiscountAmount = calculateItemDiscountAmount({
          quantity: item.quantity,
          unitPrice: product.sellingPrice,
          discountType: itemDiscountType,
          discountValue: itemDiscountValue,
        })
        const lineTotal = roundBdt(Math.max(0, grossLine - itemDiscountAmount))
        return {
          product,
          quantity: item.quantity,
          itemDiscountType,
          itemDiscountValue,
          itemDiscountAmount,
          grossLine,
          lineTotal,
        }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
  }, [cart, productMap])

  const totalItemsQty = useMemo(
    () => cartLines.reduce((sum, l) => sum + l.quantity, 0),
    [cartLines]
  )

  const saleTotals = useMemo(
    () =>
      calculateSaleTotals({
        lines: cartLines.map((l) => ({
          quantity: l.quantity,
          unitPrice: l.product.sellingPrice,
          itemDiscountAmount: l.itemDiscountAmount,
        })),
        discountType,
        discountValue,
        insuranceAmount,
        deliveryCharge,
        vatRate,
        paidAmount: 0,
      }),
    [cartLines, discountType, discountValue, insuranceAmount, deliveryCharge, vatRate]
  )

  const subtotal = saleTotals.subtotal
  const itemDiscountsTotal = saleTotals.itemDiscountsTotal
  const discountAmount = saleTotals.totalDiscountAmount
  const effectiveInsurance = saleTotals.insuranceAmount

  // MEDIUM-03: Automatically clear stale pending discounts when a staff member lacking 'pos.discount' is active.
  const canApplyDiscount = hasPermission('pos.discount')
  useEffect(() => {
    if (activeStaff && !canApplyDiscount && (discountValue > 0 || itemDiscountsTotal > 0)) {
      clearAllDiscounts()
      toast.info('Pending POS discounts were cleared because your role does not permit discounts.')
    }
  }, [activeStaff, canApplyDiscount, discountValue, itemDiscountsTotal, clearAllDiscounts])
  const vatAmount = saleTotals.vatAmount
  const grandTotal = saleTotals.grandTotal

  const unreadAlerts = notifications.filter((n) => !n.read).length

  const commitAddProductToCart = (product: Product): boolean => {
    const stockInfo = sellableStockMap.get(product.id)
    const res = addItem(product.id, product.isService ? undefined : stockInfo?.stock)
    if (!res.ok && res.reason) {
      toast.warning(res.reason)
      return false
    }
    // Auto-expand the right checkout panel when adding a product or scanning a barcode while collapsed
    if (!isCheckoutOpen) {
      setIsCheckoutOpen(true)
    }
    return true
  }

  const handleAddProduct = (
    product: Product,
    triggerSource: 'click' | 'barcode' | 'search_enter' = 'click'
  ): boolean => {
    const stockInfo = sellableStockMap.get(product.id)
    if (!product.isService) {
      if (stockInfo?.expiredOnly) {
        toast.error(`"${product.name}" is expired and blocked from POS sales.`)
        return false
      }
      if (!stockInfo || stockInfo.stock <= 0) {
        toast.error(`"${product.name}" is out of stock.`)
        return false
      }
    }
    // LASA Clinical Safety interception: never insert into cart before explicit confirmation
    if (isLasaProduct(product)) {
      if (scanModalOpen) setScanModalOpen(false)
      setPendingLasa({ product, triggerSource })
      return false
    }
    return commitAddProductToCart(product)
  }

  const handleConfirmLasa = async (
    product: Product,
    triggerSource: 'click' | 'barcode' | 'search_enter'
  ) => {
    await recordLasaSafetyConfirmation({ product, triggerSource })
    const added = commitAddProductToCart(product)
    setPendingLasa(null)
    if (added) {
      toast.success(`LASA verified & added: ${product.tallManName || product.name}`)
    }
  }

  const handleBarcodeLookup = (code: string) => {
    const clean = code.trim().toLowerCase()
    if (!clean) return false
    const match = activeProducts.find(
      (p) => p.barcode.toLowerCase() === clean || p.sku.toLowerCase() === clean
    )
    if (match) {
      const addedImmediately = handleAddProduct(match, 'barcode')
      if (addedImmediately) {
        toast.success(`Scanned: ${match.name}`)
      }
      return true
    }
    toast.error(`No product found for barcode/SKU "${code.trim()}"`)
    return false
  }

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && searchQuery.trim()) {
      const exact = activeProducts.find(
        (p) =>
          p.barcode.toLowerCase() === searchQuery.trim().toLowerCase() ||
          (p.sku.toLowerCase().includes(searchQuery.trim().toLowerCase()) &&
            p.sku.toLowerCase() === searchQuery.trim().toLowerCase())
      )
      if (exact) {
        e.preventDefault()
        const addedImmediately = handleAddProduct(exact, 'search_enter')
        setSearchQuery('')
        if (addedImmediately) {
          toast.success(`Added ${exact.name} via barcode/SKU`)
        }
      } else if (filteredProducts.length === 1) {
        e.preventDefault()
        handleAddProduct(filteredProducts[0], 'search_enter')
        setSearchQuery('')
      }
    }
  }

  const handleRxChange = (val: string) => {
    setRxCombined(val)
    if (val.includes('/')) {
      const [rx, doc] = val.split('/')
      setPrescriptionRef(rx.trim())
      setDoctorName(doc.trim())
    } else {
      setPrescriptionRef(val)
      setDoctorName('')
    }
  }

  const handleSaveDraft = async () => {
    if (cart.length === 0) {
      toast.warning('Add at least one item before saving a draft.')
      return
    }
    const itemWord = totalItemsQty === 1 ? 'item' : 'items'
    const draftName = `${selectedCustomer?.name || 'Walk-in Customer'}${selectedPatient ? ` (${selectedPatient.name})` : ''} — ${totalItemsQty} ${itemWord} (${formatCurrency(grandTotal)})`
    await saveDraftSale({
      draftName,
      customerId: selectedCustomer?.id || 'cust-walkin',
      customerName: selectedCustomer?.name || 'Walk-in Customer',
      patientId: selectedPatient?.id,
      patientName: selectedPatient?.name,
      prescriptionId: selectedPrescriptionId || undefined,
      prescriptionRef,
      doctorId: selectedDoctorId || undefined,
      doctorName,
      items: cart,
      discountType,
      discountValue,
      insuranceProvider,
      insuranceAmount,
      deliveryCharge,
    })
    clearCart()
    toast.success('Dispense list saved as draft')
  }

  const scrollCategoryBar = (direction: 'left' | 'right') => {
    const el = categoryBarRef.current
    if (!el) return
    el.scrollBy({ left: direction === 'left' ? -220 : 220, behavior: 'smooth' })
  }

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen()
        setIsFullscreen(true)
      } else {
        await document.exitFullscreen()
        setIsFullscreen(false)
      }
    } catch {
      toast.info('Fullscreen is restricted by the current browser context.')
    }
  }

  // Reusable Checkout Panel body rendered in Desktop/Tablet right aside AND Mobile slide-over drawer
  const renderCheckoutPanel = (isMobileDrawer = false) => (
    <div className="h-full bg-white flex flex-col">
      {/* Mobile Drawer Top Header */}
      {isMobileDrawer && (
        <div className="h-[50px] px-4 border-b border-[#E5EAF0] flex items-center justify-between shrink-0 bg-[#F8FAFC]">
          <span className="text-xs font-bold text-[#202B3C]">
            Dispense &amp; Checkout ({totalItemsQty} {totalItemsQty === 1 ? 'item' : 'items'})
          </span>
          <button
            type="button"
            onClick={() => setMobileCartOpen(false)}
            aria-label="Close checkout drawer"
            className="p-1 rounded text-[#7B8494] hover:bg-white hover:text-[#202B3C]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* CUSTOMER / PATIENT SECTION */}
      <div className="px-4 pt-2.5 pb-2 border-b border-[#E5EAF0] shrink-0 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[10px] font-bold tracking-wider uppercase text-[#7B8494]">
            <User className="h-3 w-3 text-[#328CC6]" />
            CUSTOMER / PATIENT
          </span>
          <div className="flex items-center gap-2">
            {selectedCustomer && selectedCustomer.outstandingBalance > 0 && (
              <span className="text-[10px] font-semibold text-[#D94B4B]">
                Due: {formatCurrency(selectedCustomer.outstandingBalance)}
              </span>
            )}
            {!isMobileDrawer && (
              <button
                type="button"
                onClick={() => setIsCheckoutOpen(false)}
                title="Collapse Checkout Panel"
                aria-label="Collapse Checkout Panel"
                className="h-6 w-6 rounded border border-[#E5EAF0] bg-white hover:bg-[#F8FAFC] text-[#5A6577] hover:text-[#202B3C] flex items-center justify-center cursor-pointer transition-colors"
              >
                <PanelRightClose className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Customer Selector Control (Exact Reference Visual Style) */}
        <div
          ref={customerDropdownRef}
          className="relative flex items-center gap-2 rounded-lg border border-[#E5EAF0] bg-white px-2.5 py-1.5"
        >
          <div className="h-8 w-8 rounded-full bg-[#328CC6] text-white flex items-center justify-center shrink-0">
            <User className="h-4 w-4" />
          </div>

          <button
            type="button"
            onClick={() => setCustomerDropdownOpen((o) => !o)}
            className="flex-1 min-w-0 text-left flex items-center justify-between gap-1 cursor-pointer"
          >
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#202B3C] truncate">
                {selectedCustomer?.name || 'Walk-in Customer'}
              </div>
              {selectedCustomer && !selectedCustomer.isDefaultWalkIn && (
                <div className="text-[10px] text-[#7B8494] truncate flex items-center gap-1.5">
                  <span>{selectedCustomer.phone}</span>
                  <span>•</span>
                  <span className="text-[#328CC6] font-medium">
                    {CUSTOMER_TYPE_LABELS[selectedCustomer.customerType] || selectedCustomer.customerType}
                  </span>
                </div>
              )}
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-[#7B8494] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setAddCustomerOpen(true)}
            className="h-7 w-7 rounded-full bg-[#328CC6] hover:bg-[#2776A8] text-white flex items-center justify-center shrink-0 cursor-pointer"
            title="Add New Customer"
            aria-label="Add New Customer"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
          </button>

          {/* Polished Customer Selector Dropdown */}
          {customerDropdownOpen && (
            <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 rounded-lg border border-[#E5EAF0] bg-white shadow-lg p-2 space-y-1.5">
              <Input
                id="pos-customer-search"
                name="customerSearch"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Search customer by name, phone, or ID..."
                className="h-8"
                autoFocus
              />

              <div className="flex items-center justify-between gap-1.5 pt-0.5">
                {walkInCustomer && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCustomerId(walkInCustomer.id)
                      setCustomerDropdownOpen(false)
                      setCustomerSearch('')
                    }}
                    className={`flex-1 text-left px-2 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                      selectedCustomer?.id === walkInCustomer.id
                        ? 'bg-[#EBF5FB] text-[#328CC6]'
                        : 'bg-[#F8FAFC] text-[#202B3C] hover:bg-[#F1F5F9]'
                    }`}
                  >
                    Walk-in Customer
                  </button>
                )}
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setCustomerDropdownOpen(false)
                    setAddCustomerOpen(true)
                  }}
                >
                  <Plus className="h-3 w-3" /> New Customer
                </Button>
              </div>

              <ElasticScrollContainer className="max-h-48 border-t border-[#F1F5F9] pt-1">
                <div className="divide-y divide-[#F1F5F9]">
                  {filteredCustomers.length === 0 ? (
                    <div className="py-4 text-center text-[11px] text-[#7B8494]">
                      No matching customers
                    </div>
                  ) : (
                    filteredCustomers.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSelectedCustomerId(c.id)
                          setCustomerDropdownOpen(false)
                          setCustomerSearch('')
                        }}
                        className={`w-full text-left px-2 py-1.5 rounded text-xs flex items-center justify-between hover:bg-[#F8FAFC] cursor-pointer ${
                          c.id === selectedCustomer?.id
                            ? 'bg-[#EBF5FB] text-[#328CC6] font-semibold'
                            : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium">
                            {c.name}{' '}
                            <span className="text-[10px] font-mono text-[#94A3B8]">
                              {c.customerCode}
                            </span>
                          </div>
                          <div className="text-[10px] text-[#7B8494]">
                            {c.phone} • {CUSTOMER_TYPE_LABELS[c.customerType] || c.customerType}
                          </div>
                        </div>
                        {c.outstandingBalance > 0 && (
                          <span className="text-[10px] text-[#D94B4B] font-semibold shrink-0 ml-2">
                            {formatCurrency(c.outstandingBalance)}
                          </span>
                        )}
                      </button>
                    ))
                  )}
                </div>
              </ElasticScrollContainer>
            </div>
          )}
        </div>

        {/* OPTIONAL PATIENT FOR THIS SALE (Shown whenever a registered customer is chosen or a patient is linked) */}
        {selectedCustomer && !selectedCustomer.isDefaultWalkIn && (
          <div className="rounded-md border border-[#E5EAF0] bg-[#F8FAFC] px-2.5 py-2 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#5A6577]">
                <HeartPulse className="h-3 w-3 text-[#328CC6]" />
                PATIENT FOR THIS SALE
              </span>
              <button
                type="button"
                onClick={() => setAddPatientOpen(true)}
                className="text-[10px] font-semibold text-[#328CC6] hover:underline cursor-pointer inline-flex items-center gap-0.5"
              >
                <Plus className="h-2.5 w-2.5" /> Add Patient
              </button>
            </div>
            <Select
              id="pos-patient-select"
              aria-label="Patient for this sale"
              value={selectedPatientId || ''}
              onChange={(e) => {
                const val = e.target.value
                if (val === '__add_new__') {
                  setAddPatientOpen(true)
                  return
                }
                setSelectedPatientId(val || null)
              }}
              className="h-8 text-xs bg-white"
            >
              <option value="">No Patient / General Sale</option>
              {linkedPatientsForCustomer.length > 0 && (
                <optgroup label={`Patients of ${selectedCustomer.name}`}>
                  {linkedPatientsForCustomer.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.patientCode}
                      {p.age !== undefined ? `, ${p.age}y` : ''})
                    </option>
                  ))}
                </optgroup>
              )}
              {otherPatients.length > 0 && (
                <optgroup label="Other Registered Patients">
                  {otherPatients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — Customer: {p.linkedCustomerName}
                    </option>
                  ))}
                </optgroup>
              )}
              <option value="__add_new__">+ Add New Patient...</option>
            </Select>
          </div>
        )}
      </div>

      {/* FIVE-COUNTER POS SELECTOR */}
      <div className="px-4 py-2 border-b border-[#E5EAF0] bg-[#F8FAFC]/70 shrink-0">
        <div className="flex items-center gap-2">
          <Store className="h-3.5 w-3.5 text-[#328CC6] shrink-0" />
          <label
            htmlFor="pos-counter-select"
            className="text-[11px] font-semibold text-[#5A6577] shrink-0"
          >
            Counter
          </label>
          <Select
            id="pos-counter-select"
            aria-label="Active POS Counter"
            value={activeCounter.id}
            onChange={(e) => setSelectedCounterId(e.target.value)}
            className="h-8 flex-1 text-xs bg-white"
          >
            {activeCounters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {/* PRESCRIPTION REF / DOCTOR NAME + ATTACHMENT BUTTON */}
      <div className="px-4 py-2 border-b border-[#E5EAF0] shrink-0">
        <div className="flex items-center gap-1.5">
          <div className="flex-1 flex items-center gap-2 h-[36px] rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] px-2.5 focus-within:border-[#328CC6] focus-within:bg-white min-w-0">
            <FileEdit className="h-3.5 w-3.5 text-[#E6A23C] shrink-0" />
            <input
              id="pos-rx-doctor"
              name="prescriptionDoctor"
              type="text"
              value={rxCombined}
              onChange={(e) => handleRxChange(e.target.value)}
              placeholder="Prescription ref. / Doctor name (optional)"
              className="flex-1 bg-transparent text-xs text-[#202B3C] placeholder:text-[#94A3B8] outline-none min-w-0"
            />
          </div>
          <button
            type="button"
            onClick={() => setAttachRxOpen(true)}
            title={
              selectedPrescriptionId
                ? 'Prescription Attached — Click to update'
                : 'Upload Prescription & Select Doctor'
            }
            aria-label="Upload Prescription and Select Doctor"
            className={`h-[36px] w-[36px] rounded-lg border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
              selectedPrescriptionId
                ? 'border-[#328CC6] bg-[#EBF5FB] text-[#328CC6]'
                : 'border-[#E5EAF0] bg-white hover:bg-[#F8FAFC] text-[#5A6577]'
            }`}
          >
            <Paperclip className="h-3.5 w-3.5" />
          </button>
        </div>
        {selectedPrescriptionId && (
          <div className="mt-1 flex items-center justify-between text-[10px] text-[#328CC6]">
            <span>Rx attached ({prescriptionRef || 'Linked'})</span>
            <button
              type="button"
              onClick={() =>
                setSelectedPrescription({
                  prescriptionId: null,
                  prescriptionRef: '',
                  doctorId: null,
                  doctorName: '',
                })
              }
              className="text-[#D94B4B] hover:underline cursor-pointer"
            >
              Detach
            </button>
          </div>
        )}
      </div>

      {/* CART ITEMS LIST (INDEPENDENT ELASTIC SCROLL) */}
      <ElasticScrollContainer className="flex-1 px-4 py-1.5" contentClassName="divide-y divide-[#F1F5F9]">
        {cartLines.length === 0 ? (
          <div className="py-14 flex flex-col items-center justify-center text-center px-4">
            <div className="h-11 w-11 rounded-full bg-[#F1F5F9] text-[#94A3B8] flex items-center justify-center mb-2.5">
              <ShoppingBag className="h-5 w-5" />
            </div>
            <div className="text-xs font-semibold text-[#202B3C]">Dispense list is empty</div>
            <p className="text-[11px] text-[#7B8494] mt-1">
              Click any product card or scan a barcode to add medicines to this order.
            </p>
          </div>
        ) : (
          cartLines.map(
            ({
              product,
              quantity,
              itemDiscountType,
              itemDiscountValue,
              itemDiscountAmount,
              grossLine,
              lineTotal,
            }) => {
              const maxStock = product.isService
                ? undefined
                : (sellableStockMap.get(product.id)?.stock ?? product.stock)
              return (
                <div key={product.id} className="py-2.5 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <img
                      src={product.imageUrl}
                      alt={product.name}
                      className="h-9 w-9 rounded border border-[#E5EAF0] bg-[#F8FAFC] object-contain p-0.5 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold text-[#202B3C] truncate flex items-center gap-1">
                        <span className="truncate">{product.name}</span>
                        {product.isLasa && (
                          <span className="shrink-0 rounded bg-[#FDECEC] px-1 py-0.2 text-[9px] font-bold text-[#D94B4B]">
                            LASA
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-[#7B8494] truncate">
                        {product.sku} • {formatCurrency(product.sellingPrice)}/{product.unit}
                      </div>
                    </div>

                    {/* Quantity Stepper */}
                    <div className="inline-flex items-center rounded-md border border-[#E5EAF0] bg-white h-7 shrink-0">
                      <button
                        type="button"
                        onClick={() => decrementItem(product.id)}
                        className="h-full w-6 flex items-center justify-center text-[#5A6577] hover:bg-[#F1F5F9] hover:text-[#202B3C] cursor-pointer"
                        aria-label={`Decrease quantity for ${product.name}`}
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-6 text-center text-xs font-semibold text-[#202B3C]">
                        {quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const res = incrementItem(product.id, maxStock)
                          if (!res.ok && res.reason) toast.warning(res.reason)
                        }}
                        className="h-full w-6 flex items-center justify-center text-[#5A6577] hover:bg-[#F1F5F9] hover:text-[#202B3C] cursor-pointer"
                        aria-label={`Increase quantity for ${product.name}`}
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>

                    {/* Line Total in BDT */}
                    <div className="w-[74px] text-right shrink-0">
                      <div className="text-xs font-bold text-[#328CC6]">
                        {formatCurrency(lineTotal)}
                      </div>
                      {itemDiscountAmount > 0 && (
                        <div className="text-[9.5px] text-[#7B8494] line-through">
                          {formatCurrency(grossLine)}
                        </div>
                      )}
                    </div>

                    {/* Remove Item */}
                    <button
                      type="button"
                      onClick={() => removeItem(product.id)}
                      className="p-1 text-[#94A3B8] hover:text-[#D94B4B] cursor-pointer shrink-0"
                      title="Remove item"
                      aria-label={`Remove ${product.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Per-Item Discount Control (Fixed ৳ or Percent %) — requires pos.discount */}
                  {hasPermission('pos.discount') && (
                    <div className="flex items-center justify-between gap-2 pl-11">
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] font-medium text-[#7B8494]">Item Disc:</span>
                        <select
                          aria-label={`Item discount type for ${product.name}`}
                          value={itemDiscountType}
                          onChange={(e) =>
                            setItemDiscount(
                              product.id,
                              e.target.value as 'fixed' | 'percent',
                              itemDiscountValue
                            )
                          }
                          className="h-6 rounded border border-[#E5EAF0] bg-[#F8FAFC] px-1 text-[10px] font-semibold text-[#202B3C] focus:outline-none focus:border-[#328CC6]"
                        >
                          <option value="fixed">৳</option>
                          <option value="percent">%</option>
                        </select>
                        <input
                          type="number"
                          min="0"
                          max={itemDiscountType === 'percent' ? 100 : grossLine}
                          step={itemDiscountType === 'percent' ? '1' : '1'}
                          aria-label={`Item discount value for ${product.name}`}
                          value={itemDiscountValue === 0 ? '' : itemDiscountValue}
                          placeholder="0"
                          onChange={(e) => {
                            const raw = Number(e.target.value)
                            setItemDiscount(
                              product.id,
                              itemDiscountType,
                              Number.isFinite(raw) && raw > 0 ? raw : 0
                            )
                          }}
                          className="w-16 h-6 rounded border border-[#E5EAF0] bg-white px-1.5 text-right text-[11px] font-medium text-[#202B3C] focus:outline-none focus:border-[#328CC6]"
                        />
                      </div>
                      {itemDiscountAmount > 0 && (
                        <span className="text-[10px] font-semibold text-[#299D50]">
                          -{formatCurrency(itemDiscountAmount)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )
            }
          )
        )}
      </ElasticScrollContainer>

      {/* BOTTOM CHECKOUT ACTIONS & SUMMARY */}
      <div className="shrink-0 border-t border-[#E5EAF0] bg-white px-4 py-2.5 space-y-1.5">
        <button
          type="button"
          disabled={cart.length === 0}
          onClick={() => setClearConfirmOpen(true)}
          className="w-full h-[34px] rounded-md border border-[#F3C6C6] bg-white hover:bg-[#FEF2F2] text-[#D94B4B] text-xs font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-colors"
        >
          <XCircle className="h-3.5 w-3.5" />
          Clear Dispense List
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleSaveDraft}
            className="h-[34px] rounded-md border border-[#E5EAF0] bg-white hover:bg-[#F8FAFC] text-[#202B3C] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <BookmarkPlus className="h-3.5 w-3.5 text-[#5A6577]" />
            Save Draft
          </button>
          <button
            type="button"
            onClick={() => setDraftsOpen(true)}
            className="h-[34px] rounded-md border border-[#E5EAF0] bg-white hover:bg-[#F8FAFC] text-[#202B3C] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <FileEdit className="h-3.5 w-3.5 text-[#5A6577]" />
            <span>Drafts</span>
            {drafts.length > 0 && (
              <span className="rounded-full bg-[#EBF5FB] text-[#328CC6] px-1.5 py-0.2 text-[10px] font-bold">
                {drafts.length}
              </span>
            )}
          </button>
        </div>

        {hasPermission('pos.discount') && (
          <button
            type="button"
            onClick={() => setDiscountModalOpen(true)}
            className={`w-full h-[34px] rounded-md border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              discountAmount > 0 || effectiveInsurance > 0
                ? 'border-[#328CC6] bg-[#EBF5FB] text-[#328CC6]'
                : 'border-[#E5EAF0] bg-[#F8FAFC] hover:bg-[#F1F5F9] text-[#5A6577]'
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            {discountAmount > 0 || effectiveInsurance > 0
              ? `Discount / Insurance: -${formatCurrency(discountAmount + effectiveInsurance)}`
              : 'Add Discount / Insurance'}
          </button>
        )}

        <div className="flex items-center justify-between pt-0.5">
          <label
            htmlFor="pos-delivery-charge"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#202B3C]"
          >
            <Truck className="h-3.5 w-3.5 text-[#328CC6]" />
            <span>Delivery</span>
          </label>
          <input
            id="pos-delivery-charge"
            name="deliveryCharge"
            type="number"
            min="0"
            step="10"
            value={deliveryCharge}
            onChange={(e) => setDeliveryCharge(Math.max(0, Number(e.target.value) || 0))}
            className="w-20 h-7 rounded border border-[#E5EAF0] bg-white px-2 text-right text-xs font-medium text-[#202B3C] focus:outline-none focus:border-[#328CC6]"
          />
        </div>

        <div className="pt-2 border-t border-[#E5EAF0] space-y-1 text-xs">
          <div className="flex items-center justify-between text-[#5A6577]">
            <span>Items</span>
            <span className="font-semibold text-[#202B3C]">{totalItemsQty}</span>
          </div>
          <div className="flex items-center justify-between text-[#5A6577]">
            <span>Subtotal</span>
            <span className="font-semibold text-[#202B3C]">{formatCurrency(subtotal)}</span>
          </div>
          {discountAmount > 0 && (
            <div className="flex items-center justify-between text-[#299D50]">
              <span>Discount {discountType === 'percent' ? `(${discountValue}%)` : ''}</span>
              <span className="font-semibold">-{formatCurrency(discountAmount)}</span>
            </div>
          )}
          {effectiveInsurance > 0 && (
            <div className="flex items-center justify-between text-[#328CC6]">
              <span>Insurance {insuranceProvider ? `(${insuranceProvider})` : ''}</span>
              <span className="font-semibold">-{formatCurrency(effectiveInsurance)}</span>
            </div>
          )}
          <div className="flex items-center justify-between text-[#5A6577]">
            <span>VAT ({vatRate.toFixed(2)}%)</span>
            <span className="font-semibold text-[#202B3C]">{formatCurrency(vatAmount)}</span>
          </div>
          {deliveryCharge > 0 && (
            <div className="flex items-center justify-between text-[#5A6577]">
              <span>Delivery</span>
              <span className="font-semibold text-[#202B3C]">{formatCurrency(deliveryCharge)}</span>
            </div>
          )}
          <div className="pt-2 mt-1 border-t border-[#E5EAF0] flex items-center justify-between">
            <span className="text-sm font-bold text-[#202B3C]">Total</span>
            <span className="text-[19px] font-bold text-[#328CC6] tracking-tight">
              {formatCurrency(grandTotal)}
            </span>
          </div>
        </div>

        <button
          type="button"
          disabled={cartLines.length === 0}
          onClick={() => setCheckoutOpen(true)}
          className="w-full h-[44px] rounded-lg bg-[#328CC6] hover:bg-[#2776A8] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors"
        >
          <ShoppingBag className="h-4 w-4" />
          Dispense &amp; Collect Payment
        </button>
      </div>
    </div>
  )

  const posHeaderControls = (
    <>
      {/* Global Product Search + Inline Scan Button */}
      <div
        className={`flex-1 min-w-0 flex items-center h-[36px] lg:h-[38px] rounded-lg border px-2 lg:px-2.5 transition-colors ${
          scannerArmed
            ? 'border-[#299D50] bg-[#F4FBF6]'
            : 'border-[#E5EAF0] bg-[#F5F7FA] focus-within:border-[#328CC6] focus-within:bg-white'
        }`}
      >
        <Search className="h-4 w-4 text-[#7B8494] shrink-0" />
        <input
          id="pos-global-search"
          name="globalSearch"
          ref={searchInputRef}
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onKeyDown={handleSearchKeyDown}
          placeholder={
            scannerArmed
              ? 'Scanner Ready — Scan barcode...'
              : 'Search by name, SKU, barcode, or generic name...'
          }
          className="flex-1 bg-transparent px-1.5 lg:px-2 text-xs text-[#202B3C] placeholder:text-[#8A94A6] outline-none min-w-0"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="text-[#94A3B8] hover:text-[#202B3C] mr-1 cursor-pointer shrink-0"
            title="Clear search"
            aria-label="Clear search"
          >
            <XCircle className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setBarcodeInput('')
            setScanModalOpen(true)
            setTimeout(() => barcodeModalInputRef.current?.focus(), 60)
          }}
          className="inline-flex items-center gap-1 h-[26px] lg:h-[28px] px-2 lg:px-2.5 rounded-md border border-[#BBDDF2] bg-[#EBF5FB] hover:bg-[#DCEEF9] text-[#328CC6] text-xs font-semibold cursor-pointer shrink-0"
          title="Scan or Enter Barcode (F2)"
        >
          <ScanBarcode className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Scan</span>
        </button>
      </div>

      {/* Right Header Quick Actions */}
      <div className="flex items-center gap-1 lg:gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            setScannerArmed((prev) => !prev)
            searchInputRef.current?.focus()
            toast.info(
              !scannerArmed
                ? 'Hardware Barcode Scanner mode active'
                : 'Standard search mode restored'
            )
          }}
          className={`hidden sm:flex h-[34px] w-[34px] lg:h-[36px] lg:w-[36px] rounded-lg border items-center justify-center transition-colors cursor-pointer ${
            scannerArmed
              ? 'border-[#299D50] bg-[#E9F7EE] text-[#299D50]'
              : 'border-[#E5EAF0] bg-white hover:bg-[#F8FAFC] text-[#202B3C]'
          }`}
          title="Barcode Scanner Shortcut"
          aria-label="Barcode Scanner Shortcut"
        >
          <CreditCard className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => setLiveModalOpen(true)}
          className="relative h-[34px] lg:h-[36px] px-2 lg:px-2.5 rounded-lg border border-[#D8B4FE] bg-[#FAF5FF] hover:bg-[#F3E8FF] inline-flex items-center gap-1 lg:gap-1.5 text-xs font-bold text-[#9333EA] cursor-pointer"
          title="Live POS Sync & Pharmacy Alerts"
        >
          <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
          <Video className="h-3.5 w-3.5 hidden sm:inline" />
          <span className="hidden lg:inline">LIVE</span>
          {unreadAlerts > 0 && (
            <span className="rounded-full bg-[#D94B4B] px-1.5 py-0.2 text-[9px] text-white leading-tight">
              {unreadAlerts}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setCalcOpen(true)}
          className="h-[34px] w-[34px] lg:h-[36px] lg:w-[36px] rounded-lg border border-[#E5EAF0] bg-white hover:bg-[#F8FAFC] flex items-center justify-center text-[#202B3C] cursor-pointer"
          title="POS Calculator"
          aria-label="POS Calculator"
        >
          <Calculator className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={toggleFullscreen}
          className="hidden sm:flex h-[34px] w-[34px] lg:h-[36px] lg:w-[36px] rounded-lg border border-[#E5EAF0] bg-white hover:bg-[#F8FAFC] items-center justify-center text-[#202B3C] cursor-pointer"
          title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
          aria-label="Toggle Fullscreen"
        >
          {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={() => setSessionModalOpen(true)}
          className="h-[34px] w-[34px] lg:h-[36px] lg:w-[36px] rounded-lg border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] flex items-center justify-center text-[#D94B4B] cursor-pointer"
          title={`User Profile: ${activeStaff?.name || 'Admin'} (${activeStaff?.role || 'Super Admin'})`}
          aria-label="User Profile & Session Menu"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </>
  )

  return (
    <div className="h-full w-full min-w-0 overflow-hidden flex bg-[#F8FAFC] text-[#202B3C] select-none">
      {/* Portal POS Header Controls into Persistent Shared 56px Topbar */}
      {headerSlotEl && createPortal(posHeaderControls, headerSlotEl)}

      {/* =====================================================================
          LEFT CATALOG PANE — Flexes to 100% of Available Space When Checkout Collapses
      ===================================================================== */}
      <div className="flex-1 min-w-0 w-full flex flex-col h-full">

        {/* CATEGORY NAVIGATION BAR + SCROLL ARROWS + COMPACT STOCK FILTER */}
        <div className="shrink-0 px-3 lg:px-4 py-2 bg-[#F8FAFC] border-b border-[#E5EAF0]/70 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => scrollCategoryBar('left')}
            aria-label="Scroll categories left"
            className="hidden sm:flex h-7 w-7 rounded-full border border-[#E5EAF0] bg-white hover:bg-[#F1F5F9] text-[#5A6577] items-center justify-center shrink-0 cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>

          <div
            ref={categoryBarRef}
            className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar scroll-smooth"
          >
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`inline-flex items-center gap-1.5 h-[32px] px-3 rounded-full text-xs font-semibold border transition-colors shrink-0 cursor-pointer ${
                selectedCategory === 'all'
                  ? 'bg-[#328CC6] text-white border-[#328CC6]'
                  : 'bg-white text-[#202B3C] border-[#E5EAF0] hover:border-[#CBD5E1]'
              }`}
            >
              <LayoutDashboard
                className={`h-3.5 w-3.5 ${selectedCategory === 'all' ? 'text-white' : 'text-[#5A6577]'}`}
              />
              <span>All</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                  selectedCategory === 'all'
                    ? 'bg-white/20 text-white'
                    : 'bg-[#EEF2F6] text-[#5A6577]'
                }`}
              >
                {activeProducts.length}
              </span>
            </button>

            {categories.map((cat) => {
              const active = selectedCategory === cat.id
              const count = categoryCounts.get(cat.id) || 0
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`inline-flex items-center gap-1.5 h-[32px] px-3 rounded-full text-xs font-medium border transition-colors shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#328CC6] text-white border-[#328CC6] font-semibold'
                      : 'bg-white text-[#202B3C] border-[#E5EAF0] hover:border-[#CBD5E1]'
                  }`}
                >
                  <CategoryIcon name={cat.icon} active={active} />
                  <span className="whitespace-nowrap">{cat.name}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
                      active ? 'bg-white/20 text-white' : 'bg-[#EEF2F6] text-[#64748B]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              )
            })}
          </div>

          <button
            type="button"
            onClick={() => scrollCategoryBar('right')}
            aria-label="Scroll categories right"
            className="hidden sm:flex h-7 w-7 rounded-full border border-[#E5EAF0] bg-white hover:bg-[#F1F5F9] text-[#5A6577] items-center justify-center shrink-0 cursor-pointer"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>

          {/* Compact Stock Filter */}
          <Select
            id="pos-stock-filter"
            aria-label="Filter products by stock status"
            value={stockFilter}
            onChange={(e) => setStockFilter(e.target.value as typeof stockFilter)}
            className="w-[108px] h-8 text-[11px] shrink-0 rounded-full bg-white"
          >
            <option value="all">All Stock</option>
            <option value="in_stock">In Stock</option>
            <option value="low_stock">Low Stock</option>
            <option value="rx">Rx Only</option>
            <option value="expiring">Expiring Soon</option>
          </Select>
        </div>

        {/* PRODUCT GRID (INDEPENDENT ELASTIC SCROLL, 6 COLS ON DESKTOP, 3-4 ON TABLET, 2 ON MOBILE) */}
        <ElasticScrollContainer as="main" className="flex-1 px-3 lg:px-4 py-3 pb-20 md:pb-3 bg-[#F8FAFC]">
          {settings === undefined ? (
            <div className="flex flex-col items-center justify-center text-center py-16">
              <div className="h-7 w-7 rounded-full border-2 border-[#328CC6] border-t-transparent animate-spin mb-3" />
              <div className="text-xs font-medium text-[#7B8494]">Loading medicine catalog...</div>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center py-16">
              <Search className="h-10 w-10 text-[#CBD5E1] mb-3" />
              <div className="text-sm font-semibold text-[#202B3C]">No matching products found</div>
              <p className="text-xs text-[#7B8494] mt-1">
                Try searching by medicine name, generic name, SKU, or barcode.
              </p>
              <Button
                variant="secondary"
                size="sm"
                className="mt-3"
                onClick={() => {
                  setSearchQuery('')
                  setSelectedCategory('all')
                  setStockFilter('all')
                }}
              >
                Reset Filters
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(154px,1fr))] gap-2.5 w-full">
              {filteredProducts.map((product) => {
                const stockInfo = sellableStockMap.get(product.id)
                const sellableStock = product.isService ? 999 : (stockInfo?.stock ?? product.stock)
                const displayExpiry = stockInfo?.earliestExpiry || product.expiryDate
                const expiredOnly = !product.isService && Boolean(stockInfo?.expiredOnly)
                const outOfStock = !product.isService && sellableStock <= 0
                const lowStock =
                  !product.isService && sellableStock > 0 && sellableStock <= product.minStock
                const expiringSoon =
                  !product.isService &&
                  !expiredOnly &&
                  isExpiringSoonDate(displayExpiry, expiryAlertDays)
                const inCartQty = cart.find((c) => c.productId === product.id)?.quantity || 0
                const disabled = expiredOnly || outOfStock

                return (
                  <div
                    key={product.id}
                    onClick={() => !disabled && handleAddProduct(product)}
                    className={`group rounded-lg border bg-white p-2 flex flex-col justify-between transition-all ${
                      disabled
                        ? 'border-[#E5EAF0] opacity-70 cursor-not-allowed'
                        : inCartQty > 0
                          ? 'border-[#328CC6] ring-1 ring-[#328CC6]/20 cursor-pointer shadow-[0_1px_3px_rgba(50,140,198,0.12)]'
                          : 'border-[#E5EAF0] hover:border-[#328CC6]/70 hover:shadow-[0_2px_6px_rgba(16,24,40,0.06)] cursor-pointer'
                    }`}
                  >
                    <div>
                      <div className="relative h-[94px] w-full rounded-md bg-white overflow-hidden flex items-center justify-center mb-1.5">
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          className="h-full w-full object-contain p-0.5"
                          loading="lazy"
                        />

                        <div className="absolute top-1 left-1 flex flex-col gap-1">
                          {product.prescriptionRequired && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-[#D94B4B] px-1.5 py-0.5 text-[9.5px] font-bold text-white leading-none shadow-xs">
                              <FileText className="h-2.5 w-2.5" />
                              Rx
                            </span>
                          )}
                          {product.isLasa && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-[#B91C1C] px-1.5 py-0.5 text-[9.5px] font-bold text-white leading-none shadow-xs">
                              <ShieldAlert className="h-2.5 w-2.5" />
                              LASA
                            </span>
                          )}
                        </div>

                        {product.isService ? (
                          <span className="absolute top-1 right-1 rounded bg-[#328CC6] px-1.5 py-0.5 text-[9.5px] font-bold text-white leading-none">
                            SERVICE
                          </span>
                        ) : expiredOnly ? (
                          <span className="absolute top-1 right-1 rounded bg-[#B91C1C] px-1.5 py-0.5 text-[9.5px] font-bold text-white leading-none">
                            Expired
                          </span>
                        ) : outOfStock ? (
                          <span className="absolute top-1 right-1 rounded bg-[#D94B4B] px-1.5 py-0.5 text-[9.5px] font-bold text-white leading-none">
                            Out of Stock
                          </span>
                        ) : lowStock ? (
                          <span className="absolute top-1 right-1 rounded bg-[#E6A23C] px-1.5 py-0.5 text-[9.5px] font-bold text-white leading-none">
                            Low ({sellableStock})
                          </span>
                        ) : (
                          <span className="absolute top-1 right-1 rounded bg-[#299D50] px-1.5 py-0.5 text-[9.5px] font-bold text-white leading-none">
                            In Stock
                          </span>
                        )}

                        {inCartQty > 0 && (
                          <span className="absolute bottom-1 right-1 rounded-full bg-[#328CC6] px-1.5 py-0.5 text-[9.5px] font-bold text-white leading-none">
                            x{inCartQty}
                          </span>
                        )}
                      </div>

                      <h3
                        className="text-[12px] font-bold text-[#202B3C] leading-[1.3] line-clamp-2 min-h-[31px]"
                        title={`${product.name} (${product.genericName})`}
                      >
                        {product.name}
                      </h3>

                      <div className="mt-0.5 text-[10px] text-[#7B8494] truncate flex items-center gap-1">
                        <span className="truncate">{product.sku}</span>
                        <span className="text-[#CBD5E1]">·</span>
                        <MapPin className="h-2.5 w-2.5 shrink-0 text-[#94A3B8]" />
                        <span className="truncate">
                          {product.shelfLocation || product.batchNumber}
                        </span>
                      </div>

                      <div className="mt-1 min-h-[18px] flex items-center">
                        {product.isService ? (
                          <span className="text-[10px] text-[#7B8494]">Clinical service</span>
                        ) : expiredOnly ? (
                          <span className="inline-flex items-center gap-1 rounded bg-[#FDECEC] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#D94B4B]">
                            <AlertTriangle className="h-2.5 w-2.5" />
                            {formatExpiryShort(displayExpiry)}
                          </span>
                        ) : expiringSoon ? (
                          <span className="inline-flex items-center gap-1 rounded bg-[#FEF6E7] border border-[#F5D69E] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#B87514]">
                            <Clock className="h-2.5 w-2.5" />
                            {formatExpiryShort(displayExpiry)}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] text-[#7B8494]">
                            <Clock className="h-2.5 w-2.5 text-[#94A3B8]" />
                            {formatExpiryShort(displayExpiry)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-2 pt-1 flex items-center justify-between gap-1">
                      <div className="min-w-0 truncate">
                        <span className="text-[12.5px] font-bold text-[#328CC6]">
                          {formatCurrency(product.sellingPrice)}
                        </span>
                        <span className="text-[10px] text-[#7B8494] ml-0.5">/{product.unit}</span>
                      </div>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={(e) => {
                          e.stopPropagation()
                          handleAddProduct(product)
                        }}
                        className="h-[26px] w-[26px] rounded-md bg-[#328CC6] hover:bg-[#2776A8] text-white flex items-center justify-center shrink-0 disabled:bg-[#CBD5E1] disabled:cursor-not-allowed cursor-pointer transition-colors"
                        title={`Add ${product.name}`}
                        aria-label={`Add ${product.name} to cart`}
                      >
                        <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </ElasticScrollContainer>
      </div>

      {/* =====================================================================
          DESKTOP & TABLET COLLAPSIBLE RIGHT CHECKOUT PANEL
          Expanded: ~32% on xl, 320-350px on md/lg | Collapsed: 44px white rail
      ===================================================================== */}
      <aside
        aria-label="POS Checkout Panel"
        className={`hidden md:flex shrink-0 h-full bg-white border-l border-[#E5EAF0] flex-col overflow-hidden transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isCheckoutOpen
            ? 'md:w-[320px] lg:w-[360px] xl:w-[390px] 2xl:w-[440px]'
            : 'w-[44px]'
        }`}
      >
        {isCheckoutOpen ? (
          <div className="h-full w-full min-w-[320px] flex flex-col">
            {renderCheckoutPanel(false)}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setIsCheckoutOpen(true)}
            title="Open Checkout"
            aria-label="Open Checkout"
            className="h-full w-[44px] bg-white hover:bg-[#F8FAFC] flex flex-col items-center pt-3.5 pb-4 gap-3.5 cursor-pointer transition-colors"
          >
            <span className="h-7 w-7 rounded-md border border-[#E5EAF0] bg-white text-[#202B3C] flex items-center justify-center shadow-2xs">
              <PanelRightOpen className="h-4 w-4" />
            </span>

            <div className="relative flex flex-col items-center gap-1.5">
              <span className="h-8 w-8 rounded-full bg-[#EBF5FB] text-[#328CC6] flex items-center justify-center">
                <ShoppingCart className="h-4 w-4" />
              </span>
              <span
                className={`min-w-[22px] h-[20px] px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center leading-none ${
                  totalItemsQty > 0
                    ? 'bg-[#328CC6] text-white'
                    : 'bg-[#EEF2F6] text-[#5A6577]'
                }`}
              >
                {totalItemsQty}
              </span>
            </div>

            <span className="mt-1 text-[10px] font-semibold tracking-wider uppercase text-[#7B8494] [writing-mode:vertical-rl] rotate-180">
              Checkout
            </span>
          </button>
        )}
      </aside>

      {/* =====================================================================
          MOBILE STICKY BOTTOM CHECKOUT BAR & SLIDE-OVER CART DRAWER (< md)
      ===================================================================== */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-[#E5EAF0] px-3 py-2.5 flex items-center justify-between gap-3 shadow-lg">
        <div>
          <div className="text-[11px] text-[#7B8494]">
            {totalItemsQty} {totalItemsQty === 1 ? 'item' : 'items'} •{' '}
            {selectedCustomer?.name || 'Walk-in Customer'}
          </div>
          <div className="text-base font-bold text-[#328CC6]">{formatCurrency(grandTotal)}</div>
        </div>
        <Button onClick={() => setMobileCartOpen(true)} className="h-10 px-4">
          <ShoppingBag className="h-4 w-4" />
          Open Cart &amp; Pay
        </Button>
      </div>

      {mobileCartOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-[#0F172A]/45"
            onClick={() => setMobileCartOpen(false)}
          />
          <div className="relative z-10 w-full max-w-[390px] h-full bg-white shadow-xl">
            {renderCheckoutPanel(true)}
          </div>
        </div>
      )}

      {/* =====================================================================
          MODALS & DRAWERS
      ===================================================================== */}
      <PosCalculatorModal open={calcOpen} onOpenChange={setCalcOpen} />
      <PosDraftsModal
        open={draftsOpen}
        onOpenChange={setDraftsOpen}
        onRestore={(draft) => {
          loadDraft(draft)
          toast.success(`Restored draft: ${draft.draftName}`)
        }}
      />
      <AddCustomerModal
        open={addCustomerOpen}
        onOpenChange={setAddCustomerOpen}
        showSaveAndSelect={true}
        onSaved={(cust, selectNow) => {
          if (selectNow) setSelectedCustomerId(cust.id)
        }}
      />
      <AddPatientModal
        open={addPatientOpen}
        onOpenChange={setAddPatientOpen}
        defaultCustomerId={selectedCustomer?.id}
        showSaveAndSelect={true}
        onSaved={(pat, selectNow) => {
          if (selectNow) setSelectedPatientId(pat.id)
        }}
      />
      <AttachPrescriptionModal
        open={attachRxOpen}
        onOpenChange={setAttachRxOpen}
        defaultCustomerId={selectedCustomer?.id}
        defaultPatientId={selectedPatient?.id}
        onSaved={(rx) => {
          setSelectedPrescription({
            prescriptionId: rx.id,
            prescriptionRef: rx.referenceNumber,
            doctorId: rx.doctorId || null,
            doctorName: rx.doctorName,
          })
          if (rx.patientId && !selectedPatientId) {
            setSelectedPatientId(rx.patientId)
          }
        }}
      />
      <LasaSafetyModal
        product={pendingLasa?.product ?? null}
        triggerSource={pendingLasa?.triggerSource ?? 'click'}
        staffName={activeStaff?.name || 'Dr. Mahmudul Hasan'}
        onCancel={() => setPendingLasa(null)}
        onConfirm={handleConfirmLasa}
      />
      <PosCheckoutModal
        open={checkoutOpen}
        onOpenChange={setCheckoutOpen}
        customer={selectedCustomer}
        patient={selectedPatient}
        prescriptionId={selectedPrescriptionId}
        doctorId={selectedDoctorId}
        prescriptionRef={prescriptionRef}
        doctorName={doctorName}
        counterId={activeCounter.id}
        counterName={activeCounter.name}
        cartItems={cartLines.map((l) => ({
          productId: l.product.id,
          quantity: l.quantity,
          itemDiscountAmount: l.itemDiscountAmount,
        }))}
        subtotal={subtotal}
        itemDiscountsTotal={itemDiscountsTotal}
        discountType={discountType}
        discountValue={discountValue}
        discountAmount={discountAmount}
        insuranceProvider={insuranceProvider}
        insuranceAmount={effectiveInsurance}
        deliveryCharge={deliveryCharge}
        vatRate={vatRate}
        vatAmount={vatAmount}
        grandTotal={grandTotal}
        rxItemNames={cartLines
          .filter((l) => l.product.prescriptionRequired)
          .map((l) => l.product.name)}
        settings={settings}
        onSuccess={() => {
          clearCart()
          setMobileCartOpen(false)
        }}
      />

      {/* Barcode Scanner Modal */}
      <Modal
        open={scanModalOpen}
        onOpenChange={setScanModalOpen}
        title="Barcode / SKU Quick Scanner"
        description="Scan a product barcode with your USB scanner or type a barcode/SKU below."
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setScanModalOpen(false)}>
              Close
            </Button>
            <Button
              onClick={() => {
                if (handleBarcodeLookup(barcodeInput)) {
                  setBarcodeInput('')
                }
              }}
            >
              Add to Cart
            </Button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (handleBarcodeLookup(barcodeInput)) {
              setBarcodeInput('')
            }
          }}
          className="space-y-3"
        >
          <Input
            id="pos-barcode-modal-input"
            ref={barcodeModalInputRef}
            value={barcodeInput}
            onChange={(e) => setBarcodeInput(e.target.value)}
            placeholder="Scan barcode e.g. 8941001000045 or SKU TAB-000006"
            autoFocus
          />
          <div className="text-[11px] text-[#7B8494]">
            Quick test barcodes:
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {activeProducts.slice(0, 4).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    handleBarcodeLookup(p.barcode)
                    setScanModalOpen(false)
                  }}
                  className="rounded border border-[#E5EAF0] bg-[#F8FAFC] hover:bg-[#EBF5FB] px-2 py-1 text-[10px] text-[#202B3C] cursor-pointer"
                >
                  {p.name} ({p.barcode})
                </button>
              ))}
            </div>
          </div>
        </form>
      </Modal>

      {/* Discount & Insurance Modal */}
      <Modal
        open={discountModalOpen}
        onOpenChange={setDiscountModalOpen}
        title="Discount & Insurance Coverage"
        description="Apply percentage or fixed BDT discount and insurance deduction."
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button
              variant="dangerOutline"
              onClick={() => {
                setDiscount('fixed', 0)
                setInsurance('', 0)
                setDiscountModalOpen(false)
              }}
            >
              Clear Both
            </Button>
            <Button onClick={() => setDiscountModalOpen(false)}>Apply</Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pos-disc-type" className="block text-xs font-medium text-[#202B3C] mb-1">
                Discount Type
              </label>
              <Select
                id="pos-disc-type"
                value={discountType}
                onChange={(e) =>
                  setDiscount(e.target.value as 'fixed' | 'percent', discountValue)
                }
              >
                <option value="fixed">Fixed Amount (BDT ৳)</option>
                <option value="percent">Percentage (%)</option>
              </Select>
            </div>
            <div>
              <label htmlFor="pos-disc-val" className="block text-xs font-medium text-[#202B3C] mb-1">
                Discount Value
              </label>
              <Input
                id="pos-disc-val"
                type="number"
                min="0"
                step="0.01"
                value={discountValue}
                onChange={(e) => setDiscount(discountType, Number(e.target.value) || 0)}
              />
            </div>
          </div>
          <div className="border-t border-[#E5EAF0] pt-3 grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pos-ins-prov" className="block text-xs font-medium text-[#202B3C] mb-1">
                Insurance Provider
              </label>
              <Input
                id="pos-ins-prov"
                value={insuranceProvider}
                onChange={(e) => setInsurance(e.target.value, insuranceAmount)}
                placeholder="e.g. MetLife / Guardian"
              />
            </div>
            <div>
              <label htmlFor="pos-ins-amt" className="block text-xs font-medium text-[#202B3C] mb-1">
                Insurance Coverage (BDT ৳)
              </label>
              <Input
                id="pos-ins-amt"
                type="number"
                min="0"
                step="0.01"
                value={insuranceAmount}
                onChange={(e) => setInsurance(insuranceProvider, Number(e.target.value) || 0)}
              />
            </div>
          </div>
          {doctors.length > 0 && (
            <div className="border-t border-[#E5EAF0] pt-3">
              <div className="text-[11px] text-[#7B8494]">
                Need to attach a doctor or prescription? Use the paperclip button next to the Prescription field.
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* LIVE Alerts & Status Modal */}
      <Modal
        open={liveModalOpen}
        onOpenChange={setLiveModalOpen}
        title="LIVE Terminal Status & Inventory Alerts"
        description="Real-time local database active. All stock and expiry checks enforced."
        maxWidthClass="max-w-lg"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setLiveModalOpen(false)
                navigate('/notifications')
              }}
            >
              <Bell className="h-3.5 w-3.5" />
              Open Notification Center
            </Button>
            <Button
              variant="secondary"
              onClick={async () => {
                await markAllNotificationsRead()
                toast.success('All alerts marked as read')
              }}
            >
              Mark All Read
            </Button>
            <Button onClick={() => setLiveModalOpen(false)}>Close</Button>
          </>
        }
      >
        <div className="space-y-2">
          <div className="rounded-lg border border-[#BBE5C8] bg-[#E9F7EE] p-3 text-xs text-[#299D50] font-medium">
            POS Terminal LIVE • FEFO Batch Allocation Enabled • Expired Sales Protection Active
          </div>
          {notifications.length === 0 ? (
            <p className="text-xs text-[#7B8494] py-4 text-center">No active alerts.</p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`rounded-lg border p-2.5 text-xs ${
                  n.severity === 'danger'
                    ? 'border-[#F3C6C6] bg-[#FEF2F2]'
                    : 'border-[#F5D69E] bg-[#FEF6E7]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#202B3C]">{n.title}</span>
                  {!n.read && <Badge variant="primary">New</Badge>}
                </div>
                <div className="text-[11px] text-[#5A6577] mt-0.5">{n.message}</div>
              </div>
            ))
          )}
        </div>
      </Modal>

      {/* Session / User Profile / Admin Workspace Modal */}
      <Modal
        open={sessionModalOpen}
        onOpenChange={setSessionModalOpen}
        title="User Profile & Active Session"
        description={`Signed in as ${activeStaff?.name || 'Staff'} (${activeStaff?.role || 'User'})`}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {hasPermission('reports.view') && (
              <Button
                variant="primary"
                onClick={() => {
                  setSessionModalOpen(false)
                  navigate('/dashboard')
                }}
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
                Admin Dashboard
              </Button>
            )}
            {hasPermission('products.view') && (
              <Button
                variant="secondary"
                onClick={() => {
                  setSessionModalOpen(false)
                  navigate('/products')
                }}
              >
                <UserPlus className="h-3.5 w-3.5" />
                Manage Products
              </Button>
            )}
          </div>

          <div className="border-t border-[#E5EAF0] pt-3 space-y-2.5">
            <div className="rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3 text-xs space-y-1">
              <div className="font-semibold text-[#202B3C]">{activeStaff?.name}</div>
              <div className="text-[11px] text-[#7B8494]">{activeStaff?.email}</div>
              <div className="pt-1">
                <Badge variant="primary">{activeStaff?.role}</Badge>
              </div>
            </div>

            <Button
              variant="dangerOutline"
              className="w-full"
              onClick={() => {
                setSessionModalOpen(false)
                lockSession()
              }}
            >
              <LogOut className="h-3.5 w-3.5" />
              Lock POS / Switch User (PIN Required)
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={clearConfirmOpen}
        onOpenChange={setClearConfirmOpen}
        title="Clear Dispense List?"
        message="This will remove all items, discounts, and prescription notes from the active cart."
        confirmLabel="Clear Cart"
        onConfirm={() => {
          clearCart()
          setClearConfirmOpen(false)
          toast.info('Dispense list cleared')
        }}
      />
    </div>
  )
}
