import React, { useMemo, useRef, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
  Barcode,
  Download,
  Edit,
  Eye,
  Plus,
  Printer,
  Trash2,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  Badge,
  Button,
  ConfirmDialog,
  Input,
  Modal,
  PageHeader,
  Select,
  StatCard,
} from '@/components/common/ui'
import { DataTable } from '@/components/common/DataTable'
import { ProductFormModal } from '@/components/products/ProductFormModal'
import { useCategories, useProducts, useSettings } from '@/hooks/useData'
import { createProduct, deleteProduct } from '@/services/pharmacyService'
import { formatCurrency } from '@/utils/currency'
import { formatDate, isExpiredDate, isExpiringSoonDate } from '@/utils/date'
import { exportToCsv } from '@/utils/export'
import { generateBarcodeValue, renderBarcodeToSvgString } from '@/utils/barcode'
import { printProductBarcodes } from '@/utils/printTemplates'
import type { Product } from '@/types'

export function ProductsPage() {
  const products = useProducts()
  const categories = useCategories()
  const settings = useSettings()
  const importInputRef = useRef<HTMLInputElement>(null)

  const [categoryFilter, setCategoryFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [formOpen, setFormOpen] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [viewingProduct, setViewingProduct] = useState<Product | null>(null)
  const [barcodeProduct, setBarcodeProduct] = useState<Product | null>(null)
  const [barcodeCopies, setBarcodeCopies] = useState(6)
  const [deletingProduct, setDeletingProduct] = useState<Product | null>(null)

  const filtered = useMemo(() => {
    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.categoryId !== categoryFilter) return false
      if (statusFilter === 'low' && (p.isService || p.stock > p.minStock || p.stock <= 0)) return false
      if (statusFilter === 'oos' && (p.isService || p.stock > 0)) return false
      if (statusFilter === 'rx' && !p.prescriptionRequired) return false
      if (statusFilter === 'active' && p.status !== 'active') return false
      if (statusFilter === 'inactive' && p.status === 'active') return false
      return true
    })
  }, [products, categoryFilter, statusFilter])

  const stats = useMemo(() => {
    const active = products.filter((p) => p.status === 'active').length
    const rxCount = products.filter((p) => p.prescriptionRequired).length
    const lowStock = products.filter((p) => !p.isService && p.stock > 0 && p.stock <= p.minStock).length
    const totalValue = products.reduce((s, p) => s + (p.isService ? 0 : p.stock * p.purchasePrice), 0)
    return { active, rxCount, lowStock, totalValue }
  }, [products])

  const handleExportCsv = () => {
    exportToCsv(
      filtered.map((p) => ({
        Name: p.name,
        Generic: p.genericName,
        Brand: p.brand,
        SKU: p.sku,
        Barcode: p.barcode,
        Category: p.categoryName,
        Manufacturer: p.manufacturer,
        PurchasePriceBDT: p.purchasePrice,
        SellingPriceBDT: p.sellingPrice,
        WholesalePriceBDT: p.wholesalePrice,
        Unit: p.unit,
        Stock: p.stock,
        MinStock: p.minStock,
        Batch: p.batchNumber,
        ExpiryDate: p.expiryDate,
        Rx: p.prescriptionRequired ? 'Yes' : 'No',
        Status: p.status,
      })),
      `demo-pharmacy-products-${new Date().toISOString().slice(0, 10)}.csv`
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
        await createProduct({
          name,
          genericName: get('generic') || name,
          brand: get('brand') || 'Demo Brand',
          sku: get('sku') || `IMP-${Date.now().toString(36).slice(-4)}-${i}`,
          barcode: get('barcode') || generateBarcodeValue(),
          categoryId: matchedCat?.id || defaultCatId,
          manufacturer: get('manufacturer') || 'Pharmaceuticals Ltd.',
          description: get('description') || '',
          purchasePrice: Number(get('purchase')) || 10,
          sellingPrice: Number(get('selling') || get('price')) || 15,
          wholesalePrice: Number(get('wholesale')) || 12,
          unit: get('unit') || 'tab',
          stock: Math.max(0, Number(get('stock')) || 10),
          minStock: Math.max(0, Number(get('min')) || 10),
          batchNumber: get('batch') || `IMP-${i}`,
          shelfLocation: 'IMP-01',
          manufacturingDate: today,
          expiryDate: get('expiry') || nextYear,
          prescriptionRequired: get('rx').toLowerCase() === 'yes',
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

  const columns = useMemo<ColumnDef<Product, unknown>[]>(
    () => [
      {
        accessorKey: 'name',
        header: 'Product',
        cell: ({ row }) => {
          const p = row.original
          return (
            <div className="flex items-center gap-2 min-w-[155px] max-w-[205px]">
              <img
                src={p.imageUrl}
                alt={p.name}
                className="h-8 w-8 rounded border border-[#E5EAF0] bg-[#F8FAFC] object-contain p-0.5 shrink-0"
              />
              <div className="min-w-0">
                <div className="font-semibold text-[#202B3C] flex items-center gap-1">
                  <span className="truncate">{p.name}</span>
                  {p.prescriptionRequired && <Badge variant="solidDanger">Rx</Badge>}
                </div>
                <div className="text-[10.5px] text-[#7B8494] truncate">
                  {p.genericName}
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
            <div className="text-[10px] text-[#7B8494] font-mono">{row.original.barcode}</div>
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
        header: 'Price (BDT)',
        cell: ({ row }) => (
          <span className="font-semibold text-[#328CC6]">
            {formatCurrency(row.original.sellingPrice)}
            <span className="text-[10px] text-[#7B8494] font-normal">/{row.original.unit}</span>
          </span>
        ),
      },
      {
        accessorKey: 'stock',
        header: 'Stock',
        cell: ({ row }) => {
          const p = row.original
          if (p.isService) return <Badge variant="primary">Service</Badge>
          if (p.stock <= 0) return <Badge variant="danger">Out (0)</Badge>
          if (p.stock <= p.minStock) return <Badge variant="warning">Low ({p.stock})</Badge>
          return <Badge variant="success">{p.stock} {p.unit}</Badge>
        },
      },
      {
        accessorKey: 'expiryDate',
        header: 'Batch / Expiry',
        cell: ({ row }) => {
          const p = row.original
          if (p.isService) return <span className="text-[#7B8494]">—</span>
          const expired = isExpiredDate(p.expiryDate)
          const soon = isExpiringSoonDate(p.expiryDate, settings?.inventory.expiryAlertDays ?? 90)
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
                title="Delete Product"
                className="text-[#D94B4B] hover:bg-[#FEF2F2]"
                onClick={() => setDeletingProduct(p)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          )
        },
      },
    ],
    [settings?.inventory.expiryAlertDays]
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Product Management"
        subtitle="Manage pharmacy catalog, custom product images, pricing in BDT, and barcodes."
        breadcrumbs={[{ label: 'Catalog' }, { label: 'Products' }]}
        actions={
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
            <Button variant="secondary" onClick={handleExportCsv}>
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
            <Button
              onClick={() => {
                setEditingProduct(null)
                setFormOpen(true)
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Product
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Total Products" value={products.length} subtext={`${stats.active} active`} />
        <StatCard label="Prescription (Rx)" value={stats.rxCount} tone="danger" />
        <StatCard label="Low Stock Alerts" value={stats.lowStock} tone="warning" />
        <StatCard
          label="Inventory Cost Value"
          value={formatCurrency(stats.totalValue)}
          tone="success"
        />
      </div>

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search by name, generic, SKU, barcode..."
        toolbarRight={
          <>
            <Select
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
            <Select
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
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-[#202B3C]">{viewingProduct.name}</h3>
                  {viewingProduct.prescriptionRequired && <Badge variant="solidDanger">Rx</Badge>}
                </div>
                <div className="text-[#7B8494]">Generic: {viewingProduct.genericName}</div>
                <div className="text-[#7B8494]">
                  Brand: {viewingProduct.brand} • Manufacturer: {viewingProduct.manufacturer}
                </div>
                <div className="text-[#7B8494]">
                  SKU: {viewingProduct.sku} • Barcode: {viewingProduct.barcode}
                </div>
                <div className="pt-1 flex flex-wrap gap-2">
                  <Badge variant="primary">Selling: {formatCurrency(viewingProduct.sellingPrice)}</Badge>
                  <Badge variant="default">Cost: {formatCurrency(viewingProduct.purchasePrice)}</Badge>
                  <Badge variant="default">Wholesale: {formatCurrency(viewingProduct.wholesalePrice)}</Badge>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3">
              <div>
                <span className="text-[#7B8494] block">Current Stock</span>
                <span className="font-bold">
                  {viewingProduct.stock} {viewingProduct.unit}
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
        title="Delete Product?"
        message={`Are you sure you want to delete "${deletingProduct?.name}" and its associated batches? This action cannot be undone.`}
        confirmLabel="Delete Product"
        onConfirm={async () => {
          if (!deletingProduct) return
          await deleteProduct(deletingProduct.id)
          toast.success(`Deleted "${deletingProduct.name}"`)
          setDeletingProduct(null)
        }}
      />
    </div>
  )
}
