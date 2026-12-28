import React, { useMemo, useRef, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
  AlertTriangle,
  Archive,
  Barcode,
  Boxes,
  Clock,
  Download,
  Edit,
  Eye,
  Flame,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Input,
  Modal,
  PageHeader,
  Select,
  StatCard,
} from '@/components/common/ui'
import { DataTable } from '@/components/common/DataTable'
import { ProductFormModal } from '@/components/products/ProductFormModal'
import {
  useBatches,
  useActiveStaff,
  useCategories,
  useProducts,
  useSaleItems,
  useSales,
  useSettings,
} from '@/hooks/useData'
import {
  createProduct,
  deleteProduct,
  restoreProduct,
  updateOverstockMultiplier,
} from '@/services/pharmacyService'
import {
  calculateBatchInventoryValuation,
  calculateProductIntelligence,
  getEffectiveProductType,
  isProductDeleted,
} from '@/utils/calculations'
import { formatCurrency } from '@/utils/currency'
import { formatDate, isExpiredDate, isExpiringSoonDate } from '@/utils/date'
import { exportToCsv } from '@/utils/export'
import { generateBarcodeValue, renderBarcodeToSvgString } from '@/utils/barcode'
import { printProductBarcodes } from '@/utils/printTemplates'
import type { Product } from '@/types'

type ProductViewTab = 'all' | 'running' | 'slow_moving' | 'overstock' | 'deleted'
type SlowMovingWindow = 30 | 60 | 90

export function ProductsPage() {
  const products = useProducts()
  const batches = useBatches()
  const sales = useSales()
  const saleItems = useSaleItems()
  const categories = useCategories()
  const settings = useSettings()
  const { hasPermission } = useActiveStaff()
  const canManageProducts = hasPermission('products.manage')
  const importInputRef = useRef<HTMLInputElement>(null)

  const [viewTab, setViewTab] = useState<ProductViewTab>('all')
  const [slowWindow, setSlowWindow] = useState<SlowMovingWindow>(30)
  const [classificationFilter, setClassificationFilter] = useState<'all' | 'pharmacy' | 'non_pharmacy'>('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [formOpen, setFormOpen] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [viewingProduct, setViewingProduct] = useState<Product | null>(null)
  const [barcodeProduct, setBarcodeProduct] = useState<Product | null>(null)
  const [barcodeCopies, setBarcodeCopies] = useState(6)
  const [deletingProduct, setDeletingProduct] = useState<Product | null>(null)

  const overstockMultiplier = settings?.inventory.overstockMultiplier ?? 3
  const expiryAlertDays = settings?.inventory.expiryAlertDays ?? 90

  const intelligence = useMemo(
    () =>
      calculateProductIntelligence({
        products,
        batches,
        sales,
        saleItems,
        overstockMultiplier,
      }),
    [products, batches, sales, saleItems, overstockMultiplier]
  )

  const batchValuation = useMemo(
    () => calculateBatchInventoryValuation(batches, products, expiryAlertDays),
    [batches, products, expiryAlertDays]
  )

  const filtered = useMemo(() => {
    const list = products.filter((p) => {
      const info = intelligence.byProductId.get(p.id)
      const deleted = isProductDeleted(p)

      if (viewTab === 'deleted') {
        if (!deleted) return false
      } else {
        if (deleted) return false
      }

      if (viewTab === 'running' && !info?.isRunning) return false
      if (viewTab === 'slow_moving') {
        if (slowWindow === 30 && !info?.slowMoving30) return false
        if (slowWindow === 60 && !info?.slowMoving60) return false
        if (slowWindow === 90 && !info?.slowMoving90) return false
      }
      if (viewTab === 'overstock' && !info?.isOverstock) return false

      if (classificationFilter !== 'all' && getEffectiveProductType(p) !== classificationFilter) {
        return false
      }
      if (categoryFilter !== 'all' && p.categoryId !== categoryFilter) return false

      if (viewTab !== 'deleted') {
        const availStock = info?.availableBatchStock ?? p.stock
        if (statusFilter === 'low' && (p.isService || availStock > p.minStock || availStock <= 0)) {
          return false
        }
        if (statusFilter === 'oos' && (p.isService || availStock > 0)) return false
        if (statusFilter === 'rx' && !p.prescriptionRequired) return false
        if (statusFilter === 'active' && p.status !== 'active') return false
        if (statusFilter === 'inactive' && p.status === 'active') return false
      }
      return true
    })

    if (viewTab === 'running') {
      return [...list].sort(
        (a, b) =>
          (intelligence.byProductId.get(b.id)?.netUnitsSold30d ?? 0) -
          (intelligence.byProductId.get(a.id)?.netUnitsSold30d ?? 0)
      )
    }
    if (viewTab === 'overstock') {
      return [...list].sort(
        (a, b) =>
          (intelligence.byProductId.get(b.id)?.overstockExcessUnits ?? 0) -
          (intelligence.byProductId.get(a.id)?.overstockExcessUnits ?? 0)
      )
    }
    return list
  }, [
    products,
    intelligence,
    viewTab,
    slowWindow,
    classificationFilter,
    categoryFilter,
    statusFilter,
  ])

  const handleExportCsv = () => {
    exportToCsv(
      filtered.map((p) => {
        const info = intelligence.byProductId.get(p.id)
        return {
          Name: p.name,
          Generic: p.genericName,
          Brand: p.brand,
          Classification: getEffectiveProductType(p) === 'non_pharmacy' ? 'Non-Pharmacy' : 'Pharmacy',
          SKU: p.sku,
          Barcode: p.barcode,
          Category: p.categoryName,
          Manufacturer: p.manufacturer,
          PurchasePriceBDT: p.purchasePrice,
          SellingPriceBDT: p.sellingPrice,
          MRP_BDT: p.mrp ?? '',
          WholesalePriceBDT: p.wholesalePrice,
          Unit: p.unit,
          AvailableBatchStock: p.isService ? 0 : (info?.availableBatchStock ?? p.stock),
          MinStock: p.minStock,
          MaxStock: p.maxStock ?? '',
          Batch: p.batchNumber,
          ExpiryDate: p.expiryDate,
          Rx: p.prescriptionRequired ? 'Yes' : 'No',
          Status: p.status,
          DeletedAt: p.deletedAt ?? '',
        }
      }),
      `demo-pharmacy-products-${viewTab}-${new Date().toISOString().slice(0, 10)}.csv`
    )
    toast.success(`Exported ${filtered.length} products to CSV`)
  }

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0)
      if (lines.length < 2) {
        toast.error('CSV must contain a header row and at least one data row.')
        return
      }
      const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, '').toLowerCase())
      let imported = 0
      const defaultCatId = categories[0]?.id || 'cat-analgesics'
      const today = new Date().toISOString().slice(0, 10)
      const nextYear = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10)

      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''))
        const get = (key: string) => {
          const idx = headers.findIndex((h) => h.includes(key))
          return idx >= 0 ? cols[idx] || '' : ''
        }
        const name = get('name')
        if (!name) continue
        const catName = get('category').toLowerCase()
        const matchedCat = categories.find((c) => c.name.toLowerCase() === catName)
        const rawType = get('classification').toLowerCase()
        const productType = rawType.includes('non') ? 'non_pharmacy' : 'pharmacy'
        const rawMrp = get('mrp')
        await createProduct({
          name,
          genericName: get('generic') || name,
          brand: get('brand') || 'Demo Brand',
          sku: get('sku') || `IMP-${Date.now().toString(36).slice(-4)}-${i}`,
          barcode: get('barcode') || generateBarcodeValue(),
          categoryId: matchedCat?.id || defaultCatId,
          manufacturer: get('manufacturer') || 'Pharmaceuticals Ltd.',
          description: get('description') || '',
          purchasePrice: Math.max(0, Number(get('purchase')) || 10),
          sellingPrice: Math.max(0, Number(get('selling') || get('price')) || 15),
          mrp: rawMrp ? Math.max(0, Number(rawMrp)) : undefined,
          wholesalePrice: Math.max(0, Number(get('wholesale')) || 12),
          unit: get('unit') || 'tab',
          stock: Math.max(0, Number(get('stock')) || 10),
          minStock: Math.max(0, Number(get('min')) || 10),
          batchNumber: get('batch') || `IMP-${i}`,
          shelfLocation: 'IMP-01',
          manufacturingDate: today,
          expiryDate: get('expiry') || nextYear,
          prescriptionRequired: get('rx').toLowerCase() === 'yes',
          productType,
          vatRate: 0,
          imageUrl: '',
          status: 'active',
        })
        imported++
      }
      toast.success(`Imported ${imported} product(s)`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Import failed')
    } finally {
      if (importInputRef.current) importInputRef.current.value = ''
    }
  }

  const handleRestore = async (p: Product) => {
    try {
      await restoreProduct(p.id)
      toast.success(`Restored "${p.name}" to active catalog`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to restore product')
    }
  }

  const columns = useMemo<ColumnDef<Product, unknown>[]>(
    () => [
      {
        accessorKey: 'name',
        header: 'Product',
        cell: ({ row }) => {
          const p = row.original
          const pType = getEffectiveProductType(p)
          return (
            <div className="flex items-center gap-2 min-w-[175px] max-w-[230px]">
              <img
                src={p.imageUrl}
                alt={p.name}
                className="h-8 w-8 rounded border border-[#E5EAF0] bg-[#F8FAFC] object-contain p-0.5 shrink-0"
              />
              <div className="min-w-0">
                <div className="font-semibold text-[#202B3C] flex items-center gap-1 flex-wrap">
                  <span className="truncate">{p.name}</span>
                  {p.prescriptionRequired && <Badge variant="solidDanger">Rx</Badge>}
                </div>
                <div className="text-[10.5px] text-[#7B8494] truncate flex items-center gap-1.5">
                  <span className="truncate">{p.genericName}</span>
                  <span
                    className={`shrink-0 rounded px-1 py-0.2 text-[9.5px] font-medium ${
                      pType === 'non_pharmacy'
                        ? 'bg-[#FEF6E7] text-[#B87514]'
                        : 'bg-[#EBF5FB] text-[#328CC6]'
                    }`}
                  >
                    {pType === 'non_pharmacy' ? 'Non-Pharmacy' : 'Pharmacy'}
                  </span>
                </div>
              </div>
            </div>
          )
        },
      },
      {
        accessorKey: 'sku',
        header: 'SKU / Barcode',
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-[#202B3C]">{row.original.sku}</div>
            <div className="text-[10px] text-[#7B8494] font-mono">
              {row.original.barcode || 'No barcode'}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'categoryName',
        header: 'Category',
        cell: ({ row }) => <Badge variant="default">{row.original.categoryName}</Badge>,
      },
      {
        accessorKey: 'purchasePrice',
        header: 'Cost (BDT)',
        cell: ({ row }) => formatCurrency(row.original.purchasePrice),
      },
      {
        accessorKey: 'sellingPrice',
        header: 'Price / MRP',
        cell: ({ row }) => {
          const p = row.original
          return (
            <div>
              <span className="font-semibold text-[#328CC6]">
                {formatCurrency(p.sellingPrice)}
                <span className="text-[10px] text-[#7B8494] font-normal">/{p.unit}</span>
              </span>
              {p.mrp !== undefined && (
                <div className="text-[10px] text-[#7B8494]">MRP: {formatCurrency(p.mrp)}</div>
              )}
            </div>
          )
        },
      },
      {
        accessorKey: 'stock',
        header: 'Batch Stock',
        cell: ({ row }) => {
          const p = row.original
          const info = intelligence.byProductId.get(p.id)
          if (p.isService) return <Badge variant="primary">Service</Badge>
          const avail = info?.availableBatchStock ?? p.stock
          return (
            <div className="space-y-0.5">
              {avail <= 0 ? (
                <Badge variant="danger">Out (0)</Badge>
              ) : avail <= p.minStock ? (
                <Badge variant="warning">Low ({avail})</Badge>
              ) : info?.isOverstock ? (
                <Badge variant="primary">
                  Overstock ({avail} · +{info.overstockExcessUnits})
                </Badge>
              ) : (
                <Badge variant="success">
                  {avail} {p.unit}
                </Badge>
              )}
              {info && viewTab === 'running' && (
                <div className="text-[10px] font-medium text-[#299D50]">
                  Sold {info.netUnitsSold30d} u (30d)
                </div>
              )}
              {info && viewTab === 'slow_moving' && (
                <div className="text-[10px] font-medium text-[#B87514]">
                  0 sold in {slowWindow}d (age {info.ageDays}d)
                </div>
              )}
              {info && viewTab === 'overstock' && (
                <div className="text-[10px] text-[#7B8494]">
                  Limit: {info.overstockThreshold} {p.unit}
                </div>
              )}
            </div>
          )
        },
      },
      {
        accessorKey: 'expiryDate',
        header: viewTab === 'deleted' ? 'Deleted On' : 'Batch / Expiry',
        cell: ({ row }) => {
          const p = row.original
          if (viewTab === 'deleted') {
            return (
              <div className="text-[11px] text-[#D94B4B] font-medium">
                {p.deletedAt ? formatDate(p.deletedAt) : 'Soft Deleted'}
              </div>
            )
          }
          if (p.isService) return <span className="text-[#7B8494]">—</span>
          const expired = isExpiredDate(p.expiryDate)
          const soon = isExpiringSoonDate(p.expiryDate, expiryAlertDays)
          return (
            <div>
              <div className="text-[11px] font-medium">{p.batchNumber}</div>
              <div
                className={`text-[10px] ${
                  expired ? 'text-[#D94B4B] font-bold' : soon ? 'text-[#B87514] font-semibold' : 'text-[#7B8494]'
                }`}
              >
                {formatDate(p.expiryDate)}
              </div>
            </div>
          )
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => {
          const p = row.original
          if (isProductDeleted(p)) {
            return (
              <div className="flex items-center gap-1">
                <Button
                  size="icon"
                  variant="ghost"
                  title="View Details"
                  onClick={() => setViewingProduct(p)}
                >
                  <Eye className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="success"
                  title="Restore Product"
                  onClick={() => handleRestore(p)}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restore
                </Button>
              </div>
            )
          }
          return (
            <div className="flex items-center gap-1">
              <Button
                size="icon"
                variant="ghost"
                title="View Details"
                onClick={() => setViewingProduct(p)}
              >
                <Eye className="h-3.5 w-3.5" />
              </Button>
              {p.barcode && (
                <Button
                  size="icon"
                  variant="ghost"
                  title="Generate & Print Barcode"
                  onClick={() => {
                    setBarcodeProduct(p)
                    setBarcodeCopies(6)
                  }}
                >
                  <Barcode className="h-3.5 w-3.5" />
                </Button>
              )}
              {canManageProducts && (
                <>
                  <Button
                    size="icon"
                    variant="ghost"
                    title="Edit Product"
                    onClick={() => {
                      setEditingProduct(p)
                      setFormOpen(true)
                    }}
                  >
                    <Edit className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    title="Soft Delete Product"
                    className="text-[#D94B4B] hover:bg-[#FEF2F2]"
                    onClick={() => setDeletingProduct(p)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </>
              )}
            </div>
          )
        },
      },
    ],
    [intelligence, viewTab, slowWindow, expiryAlertDays, canManageProducts]
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Product Management"
        subtitle="Manage Pharmacy & Non-Pharmacy catalog, MRP, SKU/barcode uniqueness, batch-authoritative stock, velocity analytics, and soft-deleted items."
        breadcrumbs={[{ label: 'Catalog' }, { label: 'Products' }]}
        actions={
          <>
            {canManageProducts && (
              <>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={handleImportCsv}
                />
                <Button variant="secondary" onClick={() => importInputRef.current?.click()}>
                  <Upload className="h-3.5 w-3.5" />
                  Import CSV
                </Button>
              </>
            )}
            <Button variant="secondary" onClick={handleExportCsv}>
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
            {canManageProducts && (
              <Button
                onClick={() => {
                  setEditingProduct(null)
                  setFormOpen(true)
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Product
              </Button>
            )}
          </>
        }
      />

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatCard
          label="Active Catalog"
          value={intelligence.pharmacyCount + intelligence.nonPharmacyCount}
          subtext={`Pharmacy: ${intelligence.pharmacyCount} · Non-Pharmacy: ${intelligence.nonPharmacyCount}`}
          icon={<Boxes className="h-4 w-4" />}
          tone="primary"
        />
        <StatCard
          label="Running Products"
          value={intelligence.runningCount}
          subtext="Net sales in last 30d"
          icon={<Flame className="h-4 w-4" />}
          tone="success"
        />
        <StatCard
          label="Slow-Moving (30/60/90d)"
          value={`${intelligence.slowMoving30Count} / ${intelligence.slowMoving60Count} / ${intelligence.slowMoving90Count}`}
          subtext="Excludes newly added items"
          icon={<Clock className="h-4 w-4" />}
          tone="warning"
        />
        <StatCard
          label="Overstock Items"
          value={intelligence.overstockCount}
          subtext={`Threshold: ${overstockMultiplier}× min stock`}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone="primary"
        />
        <StatCard
          label="Sellable Batch Cost"
          value={formatCurrency(batchValuation.sellableCostValue)}
          subtext={`Deleted items: ${intelligence.deletedCount}`}
          tone="success"
        />
      </div>

      {/* View Tabs & Contextual Controls */}
      <Card className="p-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant={viewTab === 'all' ? 'primary' : 'secondary'}
              onClick={() => setViewTab('all')}
            >
              All Items ({intelligence.pharmacyCount + intelligence.nonPharmacyCount})
            </Button>
            <Button
              size="sm"
              variant={viewTab === 'running' ? 'primary' : 'secondary'}
              onClick={() => setViewTab('running')}
            >
              <Flame className="h-3.5 w-3.5" />
              Running ({intelligence.runningCount})
            </Button>
            <Button
              size="sm"
              variant={viewTab === 'slow_moving' ? 'primary' : 'secondary'}
              onClick={() => setViewTab('slow_moving')}
            >
              <Clock className="h-3.5 w-3.5" />
              Slow-Moving (
              {slowWindow === 30
                ? intelligence.slowMoving30Count
                : slowWindow === 60
                  ? intelligence.slowMoving60Count
                  : intelligence.slowMoving90Count}
              )
            </Button>
            <Button
              size="sm"
              variant={viewTab === 'overstock' ? 'primary' : 'secondary'}
              onClick={() => setViewTab('overstock')}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Overstock ({intelligence.overstockCount})
            </Button>
            <Button
              size="sm"
              variant={viewTab === 'deleted' ? 'danger' : 'secondary'}
              onClick={() => setViewTab('deleted')}
            >
              <Archive className="h-3.5 w-3.5" />
              Deleted Items ({intelligence.deletedCount})
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {viewTab === 'slow_moving' && (
              <div className="flex items-center gap-1">
                <span className="text-[11px] font-medium text-[#7B8494] mr-1">No sales in:</span>
                {([30, 60, 90] as const).map((days) => (
                  <Button
                    key={days}
                    size="sm"
                    variant={slowWindow === days ? 'primary' : 'secondary'}
                    onClick={() => setSlowWindow(days)}
                  >
                    {days}d
                  </Button>
                ))}
              </div>
            )}

            {viewTab === 'overstock' && (
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-medium text-[#7B8494]">Overstock Threshold:</span>
                <Input
                  type="number"
                  min={1}
                  max={50}
                  aria-label="Overstock multiplier"
                  className="h-8 w-16 text-xs text-center"
                  value={overstockMultiplier}
                  onChange={(e) => {
                    const val = Number(e.target.value)
                    if (val >= 1 && val <= 50) {
                      void updateOverstockMultiplier(val)
                    }
                  }}
                />
                <span className="text-[11px] text-[#7B8494]">× Min Stock</span>
              </div>
            )}
          </div>
        </div>
      </Card>

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search by name, generic, SKU, barcode..."
        toolbarRight={
          <>
            <Select
              aria-label="Filter by classification"
              value={classificationFilter}
              onChange={(e) =>
                setClassificationFilter(e.target.value as 'all' | 'pharmacy' | 'non_pharmacy')
              }
              className="w-36 h-8"
            >
              <option value="all">All Types</option>
              <option value="pharmacy">Pharmacy ({intelligence.pharmacyCount})</option>
              <option value="non_pharmacy">Non-Pharmacy ({intelligence.nonPharmacyCount})</option>
            </Select>
            <Select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-40 h-8"
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            {viewTab !== 'deleted' && (
              <Select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-36 h-8"
              >
                <option value="all">All Status</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="rx">Rx Only</option>
                <option value="low">Low Stock</option>
                <option value="oos">Out of Stock</option>
              </Select>
            )}
          </>
        }
      />

      <ProductFormModal open={formOpen} onOpenChange={setFormOpen} product={editingProduct} />

      {/* Product Detail Modal */}
      <Modal
        open={Boolean(viewingProduct)}
        onOpenChange={(o) => !o && setViewingProduct(null)}
        title={viewingProduct?.name || 'Product Details'}
        maxWidthClass="max-w-xl"
      >
        {viewingProduct && (
          <div className="space-y-4 text-xs">
            <div className="flex items-start gap-4">
              <img
                src={viewingProduct.imageUrl}
                alt={viewingProduct.name}
                className="h-28 w-36 rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] object-contain p-2 shrink-0"
              />
              <div className="space-y-1 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-[#202B3C]">{viewingProduct.name}</h3>
                  {viewingProduct.prescriptionRequired && <Badge variant="solidDanger">Rx</Badge>}
                  <Badge
                    variant={
                      getEffectiveProductType(viewingProduct) === 'non_pharmacy'
                        ? 'warning'
                        : 'primary'
                    }
                  >
                    {getEffectiveProductType(viewingProduct) === 'non_pharmacy'
                      ? 'Non-Pharmacy'
                      : 'Pharmacy'}
                  </Badge>
                  {isProductDeleted(viewingProduct) && <Badge variant="danger">Deleted</Badge>}
                </div>
                <div className="text-[#7B8494]">Generic: {viewingProduct.genericName}</div>
                <div className="text-[#7B8494]">
                  Brand: {viewingProduct.brand} • Manufacturer: {viewingProduct.manufacturer}
                </div>
                <div className="text-[#7B8494]">
                  SKU: {viewingProduct.sku} • Barcode: {viewingProduct.barcode || 'None'}
                </div>
                <div className="pt-1 flex flex-wrap gap-2">
                  <Badge variant="primary">Selling: {formatCurrency(viewingProduct.sellingPrice)}</Badge>
                  {viewingProduct.mrp !== undefined && (
                    <Badge variant="success">MRP: {formatCurrency(viewingProduct.mrp)}</Badge>
                  )}
                  <Badge variant="default">Cost: {formatCurrency(viewingProduct.purchasePrice)}</Badge>
                  <Badge variant="default">Wholesale: {formatCurrency(viewingProduct.wholesalePrice)}</Badge>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3">
              <div>
                <span className="text-[#7B8494] block">Available Batch Stock</span>
                <span className="font-bold">
                  {intelligence.byProductId.get(viewingProduct.id)?.availableBatchStock ??
                    viewingProduct.stock}{' '}
                  {viewingProduct.unit}
                </span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Primary Batch</span>
                <span className="font-bold">{viewingProduct.batchNumber}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Expiry Date</span>
                <span className="font-bold">{formatDate(viewingProduct.expiryDate)}</span>
              </div>
            </div>
            {viewingProduct.description && (
              <div>
                <div className="font-semibold text-[#202B3C] mb-1">Description</div>
                <p className="text-[#5A6577]">{viewingProduct.description}</p>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Barcode Preview & Print Modal */}
      <Modal
        open={Boolean(barcodeProduct)}
        onOpenChange={(o) => !o && setBarcodeProduct(null)}
        title="Generate & Print Product Barcode"
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setBarcodeProduct(null)}>
              Close
            </Button>
            <Button
              onClick={() =>
                barcodeProduct &&
                printProductBarcodes(
                  barcodeProduct,
                  barcodeCopies,
                  settings?.store.storeName || 'Demo Pharmacy'
                )
              }
            >
              <Printer className="h-3.5 w-3.5" />
              Print {barcodeCopies} Labels
            </Button>
          </>
        }
      >
        {barcodeProduct && (
          <div className="space-y-4">
            <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-white p-4 text-center">
              <div className="text-[10px] font-bold uppercase text-[#328CC6]">
                {settings?.store.storeName || 'Demo Pharmacy'}
              </div>
              <div className="text-xs font-bold text-[#202B3C] mt-0.5">{barcodeProduct.name}</div>
              <div
                className="my-2 flex justify-center"
                dangerouslySetInnerHTML={{
                  __html: renderBarcodeToSvgString(barcodeProduct.barcode, {
                    width: 1.6,
                    height: 44,
                    fontSize: 11,
                  }),
                }}
              />
              <div className="text-xs font-semibold text-[#202B3C]">
                {formatCurrency(barcodeProduct.sellingPrice)} / {barcodeProduct.unit}
                {barcodeProduct.mrp !== undefined && ` (MRP ${formatCurrency(barcodeProduct.mrp)})`}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#202B3C] mb-1">
                Number of Sticker Copies
              </label>
              <Input
                type="number"
                min="1"
                max="60"
                value={barcodeCopies}
                onChange={(e) => setBarcodeCopies(Math.max(1, Number(e.target.value) || 1))}
              />
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingProduct)}
        onOpenChange={(o) => !o && setDeletingProduct(null)}
        title="Move Product to Deleted Items?"
        message={`"${deletingProduct?.name}" will be soft-deleted and hidden from active POS sales. All batches, historical sales, and purchase records remain intact, and you can restore this item anytime from Deleted Items.`}
        confirmLabel="Move to Deleted Items"
        onConfirm={async () => {
          if (!deletingProduct) return
          await deleteProduct(deletingProduct.id)
          toast.success(`Moved "${deletingProduct.name}" to Deleted Items`)
          setDeletingProduct(null)
        }}
      />
    </div>
  )
}
