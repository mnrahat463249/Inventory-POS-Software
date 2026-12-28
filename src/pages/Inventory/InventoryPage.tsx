import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
  AlertTriangle,
  ArrowDownUp,
  Banknote,
  Boxes,
  Camera,
  Clock,
  Download,
  GitCompare,
  PackageMinus,
  PackagePlus,
  Trash2,
  TrendingUp,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  Badge,
  Button,
  Input,
  Label,
  Modal,
  PageHeader,
  Select,
  StatCard,
} from '@/components/common/ui'
import { DataTable } from '@/components/common/DataTable'
import {
  useBatches,
  useProducts,
  useSaleItems,
  useSales,
  useSettings,
  useStockMovements,
  useStockSnapshots,
} from '@/hooks/useData'
import {
  createStockSnapshot,
  deleteStockSnapshot,
  recordStockAdjustment,
} from '@/services/pharmacyService'
import {
  buildItemSalesVelocityAudit,
  buildStockPositionSummary,
  calculateBatchInventoryValuation,
  compareStockSnapshots,
  getEffectiveProductType,
  isProductDeleted,
  type ItemSalesVelocityRow,
} from '@/utils/calculations'
import { formatCurrency } from '@/utils/currency'
import { formatDate, formatDateTime, isExpiredDate, isExpiringSoonDate } from '@/utils/date'
import { exportToCsv } from '@/utils/export'
import type { Product, ProductClassification, StockMovement, StockMovementType } from '@/types'

type InventoryTab = 'overview' | 'movements' | 'alerts' | 'valuation' | 'snapshots' | 'item_sales'

export function InventoryPage() {
  const products = useProducts()
  const batches = useBatches()
  const sales = useSales()
  const saleItems = useSaleItems()
  const movements = useStockMovements()
  const snapshots = useStockSnapshots()
  const settings = useSettings()
  const expiryAlertDays = settings?.inventory.expiryAlertDays ?? 90

  const [tab, setTab] = useState<InventoryTab>('overview')
  const [classFilter, setClassFilter] = useState<'all' | ProductClassification>('all')
  const [snapshotModalOpen, setSnapshotModalOpen] = useState(false)
  const [snapshotLabel, setSnapshotLabel] = useState('')
  const [snapshotNotes, setSnapshotNotes] = useState('')
  const [savingSnapshot, setSavingSnapshot] = useState(false)
  const [baselineId, setBaselineId] = useState('')
  const [targetId, setTargetId] = useState('LIVE')
  const [compareChangedOnly, setCompareChangedOnly] = useState(false)

  const [adjustOpen, setAdjustOpen] = useState(false)
  const [adjType, setAdjType] = useState<StockMovementType>('stock_in')
  const [adjProductId, setAdjProductId] = useState('')
  const [adjBatchId, setAdjBatchId] = useState('')
  const [adjBatchNo, setAdjBatchNo] = useState('')
  const [adjExpiry, setAdjExpiry] = useState(
    new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10)
  )
  const [adjQty, setAdjQty] = useState('10')
  const [adjReason, setAdjReason] = useState('')
  const [saving, setSaving] = useState(false)

  const physicalProducts = useMemo(
    () => products.filter((p) => !p.isService && !isProductDeleted(p)),
    [products]
  )

  const filteredProducts = useMemo(
    () =>
      classFilter === 'all'
        ? physicalProducts
        : physicalProducts.filter((p) => getEffectiveProductType(p) === classFilter),
    [physicalProducts, classFilter]
  )

  const stockPosition = useMemo(
    () => buildStockPositionSummary({ products, batches }),
    [products, batches]
  )

  const itemSalesAudit = useMemo(
    () => buildItemSalesVelocityAudit({ products, batches, sales, saleItems }),
    [products, batches, sales, saleItems]
  )

  const comparison = useMemo(() => {
    const resolvedBaseId = baselineId || snapshots[0]?.id || ''
    const baseSnap = snapshots.find((s) => s.id === resolvedBaseId)
    if (!baseSnap) return null
    const targetSnap =
      targetId === 'LIVE'
        ? { label: 'Live Current Stock', items: stockPosition.items }
        : snapshots.find((s) => s.id === targetId)
    if (!targetSnap) return null
    return compareStockSnapshots(baseSnap, targetSnap)
  }, [baselineId, targetId, snapshots, stockPosition.items])

  const handleSaveSnapshot = async () => {
    setSavingSnapshot(true)
    try {
      const snap = await createStockSnapshot({
        label: snapshotLabel,
        notes: snapshotNotes,
      })
      toast.success(`Saved stock snapshot ${snap.snapshotNumber} (${snap.totalSellableUnits} units)`)
      setBaselineId(snap.id)
      setTargetId('LIVE')
      setSnapshotLabel('')
      setSnapshotNotes('')
      setSnapshotModalOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save snapshot')
    } finally {
      setSavingSnapshot(false)
    }
  }

  const metrics = useMemo(() => {
    const valuation = calculateBatchInventoryValuation(batches, products, expiryAlertDays)
    const lowStock = physicalProducts.filter((p) => p.stock > 0 && p.stock <= p.minStock)
    const outOfStock = physicalProducts.filter((p) => p.stock <= 0)
    const expiredBatches = batches.filter(
      (b) => b.quantity > 0 && (isExpiredDate(b.expiryDate) || b.status === 'expired')
    )
    const expiringSoonBatches = batches.filter(
      (b) =>
        b.quantity > 0 &&
        b.status === 'active' &&
        !isExpiredDate(b.expiryDate) &&
        isExpiringSoonDate(b.expiryDate, expiryAlertDays)
    )
    return {
      totalUnits: valuation.sellableUnits,
      costValue: valuation.sellableCostValue,
      retailValue: valuation.sellableRetailValue,
      lowStock,
      outOfStock,
      expiredBatches,
      expiringSoonBatches,
    }
  }, [physicalProducts, products, batches, expiryAlertDays])

  const selectedProductBatches = useMemo(
    () => batches.filter((b) => b.productId === adjProductId && b.quantity > 0),
    [batches, adjProductId]
  )

  const openAdjustment = (type: StockMovementType, productId?: string) => {
    setAdjType(type)
    setAdjProductId(productId || physicalProducts[0]?.id || '')
    setAdjBatchId('')
    setAdjBatchNo(`BTH-${Date.now().toString().slice(-4)}`)
    setAdjQty('10')
    setAdjReason('')
    setAdjustOpen(true)
  }

  const handleSaveAdjustment = async () => {
    if (!adjProductId) {
      toast.error('Select a product')
      return
    }
    const qty = Number(adjQty)
    if (!Number.isInteger(qty) || qty <= 0) {
      toast.error('Quantity must be a positive whole number')
      return
    }
    setSaving(true)
    try {
      await recordStockAdjustment({
        productId: adjProductId,
        batchId: adjBatchId || undefined,
        batchNumber: adjBatchNo || undefined,
        expiryDate: adjExpiry || undefined,
        type: adjType,
        quantity: qty,
        reason: adjReason.trim() || `Manual ${adjType.replace('_', ' ')}`,
      })
      toast.success('Inventory updated and stock movement logged')
      setAdjustOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Stock update failed')
    } finally {
      setSaving(false)
    }
  }

  const overviewColumns = useMemo<ColumnDef<Product, unknown>[]>(
    () => [
      {
        accessorKey: 'name',
        header: 'Product',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-[#202B3C]">{row.original.name}</div>
            <div className="text-[11px] text-[#7B8494]">
              {row.original.sku} • {row.original.categoryName}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'stock',
        header: 'Sellable Stock',
        cell: ({ row }) => {
          const p = row.original
          if (p.stock <= 0) return <Badge variant="danger">Out of Stock (0)</Badge>
          if (p.stock <= p.minStock) return <Badge variant="warning">Low ({p.stock} {p.unit})</Badge>
          return <Badge variant="success">{p.stock} {p.unit}</Badge>
        },
      },
      { accessorKey: 'minStock', header: 'Min Stock' },
      {
        accessorKey: 'batchNumber',
        header: 'Next FEFO Batch',
        cell: ({ row }) => (
          <div>
            <div className="font-medium">{row.original.batchNumber}</div>
            <div className="text-[10px] text-[#7B8494]">Exp: {formatDate(row.original.expiryDate)}</div>
          </div>
        ),
      },
      {
        id: 'costVal',
        header: 'Cost Valuation',
        cell: ({ row }) => formatCurrency(row.original.stock * row.original.purchasePrice),
      },
      {
        id: 'retailVal',
        header: 'Retail Valuation',
        cell: ({ row }) => (
          <span className="font-semibold text-[#328CC6]">
            {formatCurrency(row.original.stock * row.original.sellingPrice)}
          </span>
        ),
      },
      {
        id: 'quick',
        header: 'Quick Action',
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => openAdjustment('stock_in', row.original.id)}
            >
              + In
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => openAdjustment('stock_out', row.original.id)}
            >
              - Out
            </Button>
          </div>
        ),
      },
    ],
    []
  )

  const movementColumns = useMemo<ColumnDef<StockMovement, unknown>[]>(
    () => [
      {
        accessorKey: 'createdAt',
        header: 'Date & Time',
        cell: ({ row }) => <span className="whitespace-nowrap">{formatDateTime(row.original.createdAt)}</span>,
      },
      {
        accessorKey: 'productName',
        header: 'Product',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold">{row.original.productName}</div>
            <div className="text-[10px] text-[#7B8494]">
              {row.original.sku} {row.original.batchNumber ? `• Batch ${row.original.batchNumber}` : ''}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'type',
        header: 'Type',
        cell: ({ row }) => {
          const t = row.original.type
          const variant =
            t === 'damaged' || t === 'expired'
              ? 'danger'
              : row.original.quantityChange > 0
                ? 'success'
                : 'primary'
          return <Badge variant={variant}>{t.replace('_', ' ').toUpperCase()}</Badge>
        },
      },
      {
        accessorKey: 'quantityChange',
        header: 'Qty Change',
        cell: ({ row }) => (
          <span
            className={`font-bold ${
              row.original.quantityChange >= 0 ? 'text-[#299D50]' : 'text-[#D94B4B]'
            }`}
          >
            {row.original.quantityChange > 0 ? '+' : ''}
            {row.original.quantityChange}
          </span>
        ),
      },
      {
        id: 'balance',
        header: 'Stock Before → After',
        cell: ({ row }) => `${row.original.previousStock} → ${row.original.newStock}`,
      },
      {
        accessorKey: 'totalValue',
        header: 'Cost Value',
        cell: ({ row }) => formatCurrency(row.original.totalValue),
      },
      {
        accessorKey: 'reason',
        header: 'Reference / Reason',
        cell: ({ row }) => (
          <div className="max-w-[220px] truncate" title={row.original.reason}>
            {row.original.referenceNo ? `[${row.original.referenceNo}] ` : ''}
            {row.original.reason || '—'}
          </div>
        ),
      },
      { accessorKey: 'performedBy', header: 'Staff' },
    ],
    []
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Inventory Management"
        subtitle="Real-time stock levels, FEFO batch protection, stock movements, damaged/expired tracking, and valuation."
        breadcrumbs={[{ label: 'Inventory' }, { label: 'Overview' }]}
        actions={
          <>
            <Button variant="secondary" onClick={() => openAdjustment('stock_in')}>
              <PackagePlus className="h-3.5 w-3.5 text-[#299D50]" />
              Stock In / Opening
            </Button>
            <Button variant="secondary" onClick={() => openAdjustment('stock_out')}>
              <PackageMinus className="h-3.5 w-3.5 text-[#328CC6]" />
              Stock Out / Adjust
            </Button>
            <Button variant="dangerOutline" onClick={() => openAdjustment('damaged')}>
              <AlertTriangle className="h-3.5 w-3.5" />
              Damaged / Expired
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                exportToCsv(
                  physicalProducts.map((p) => ({
                    Product: p.name,
                    SKU: p.sku,
                    Stock: p.stock,
                    Unit: p.unit,
                    MinStock: p.minStock,
                    Batch: p.batchNumber,
                    Expiry: p.expiryDate,
                    CostValueBDT: p.stock * p.purchasePrice,
                    RetailValueBDT: p.stock * p.sellingPrice,
                  })),
                  'demo-pharmacy-inventory.csv'
                )
              }}
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatCard
          label="Sellable Units"
          value={metrics.totalUnits.toLocaleString()}
          icon={<Boxes className="h-4 w-4" />}
        />
        <StatCard
          label="Stock Cost Value"
          value={formatCurrency(metrics.costValue)}
          icon={<Banknote className="h-4 w-4" />}
          tone="success"
        />
        <StatCard
          label="Retail Stock Value"
          value={formatCurrency(metrics.retailValue)}
          subtext={`Est. Margin: ${formatCurrency(metrics.retailValue - metrics.costValue)}`}
          icon={<TrendingUp className="h-4 w-4" />}
        />
        <StatCard
          label="Low / Out of Stock"
          value={`${metrics.lowStock.length} / ${metrics.outOfStock.length}`}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone="warning"
        />
        <StatCard
          label="Expired / Expiring Soon"
          value={`${metrics.expiredBatches.length} / ${metrics.expiringSoonBatches.length}`}
          icon={<Clock className="h-4 w-4" />}
          tone="danger"
        />
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-[#E5EAF0] pb-2">
        {(
          [
            ['overview', 'Stock Overview'],
            ['movements', `Stock Movement History (${movements.length})`],
            [
              'alerts',
              `Low, Out of Stock & Expiry Alerts (${
                metrics.lowStock.length +
                metrics.outOfStock.length +
                metrics.expiredBatches.length +
                metrics.expiringSoonBatches.length
              })`,
            ],
            ['valuation', 'Stock Valuation'],
            ['snapshots', `Stock Position & Snapshots (${snapshots.length})`],
            ['item_sales', `Item Sales Velocity & Audit (${itemSalesAudit.length})`],
          ] as [InventoryTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
              tab === key
                ? 'bg-[#328CC6] text-white'
                : 'bg-white border border-[#E5EAF0] text-[#202B3C] hover:bg-[#F8FAFC]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <DataTable
          data={filteredProducts}
          columns={overviewColumns}
          searchPlaceholder="Search inventory by product or SKU..."
          toolbarRight={
            <Select
              aria-label="Filter stock by product type"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value as 'all' | ProductClassification)}
              className="w-44 h-8"
            >
              <option value="all">All Stock ({physicalProducts.length})</option>
              <option value="pharmacy">Pharmacy Stock ({stockPosition.pharmacyProducts})</option>
              <option value="non_pharmacy">Non-Pharmacy Stock ({stockPosition.nonPharmacyProducts})</option>
            </Select>
          }
        />
      )}

      {tab === 'movements' && (
        <DataTable
          data={movements}
          columns={movementColumns}
          searchPlaceholder="Search movement history by product, batch, reference..."
        />
      )}

      {tab === 'alerts' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-lg border border-[#E5EAF0] bg-white p-4 space-y-2.5">
            <h3 className="text-sm font-bold text-[#202B3C]">Low &amp; Out of Stock Products</h3>
            {[...metrics.outOfStock, ...metrics.lowStock].length === 0 ? (
              <p className="text-xs text-[#7B8494]">All products are safely above minimum stock thresholds.</p>
            ) : (
              [...metrics.outOfStock, ...metrics.lowStock].map((p) => (
                <div
                  key={p.id}
                  className="rounded-md border border-[#E5EAF0] p-2.5 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-semibold text-[#202B3C]">{p.name}</div>
                    <div className="text-[11px] text-[#7B8494]">
                      Current: {p.stock} {p.unit} • Minimum: {p.minStock}
                    </div>
                  </div>
                  <Button size="sm" onClick={() => openAdjustment('stock_in', p.id)}>
                    Restock
                  </Button>
                </div>
              ))
            )}
          </div>

          <div className="rounded-lg border border-[#E5EAF0] bg-white p-4 space-y-2.5">
            <h3 className="text-sm font-bold text-[#202B3C]">Expired &amp; Expiring Soon Batches</h3>
            {[...metrics.expiredBatches, ...metrics.expiringSoonBatches].length === 0 ? (
              <p className="text-xs text-[#7B8494]">No expired or near-expiry batches found.</p>
            ) : (
              [...metrics.expiredBatches, ...metrics.expiringSoonBatches].map((b) => {
                const expired = isExpiredDate(b.expiryDate) || b.status === 'expired'
                return (
                  <div
                    key={b.id}
                    className={`rounded-md border p-2.5 flex items-center justify-between text-xs ${
                      expired ? 'border-[#F3C6C6] bg-[#FEF2F2]' : 'border-[#F5D69E] bg-[#FEF6E7]'
                    }`}
                  >
                    <div>
                      <div className="font-semibold text-[#202B3C]">
                        {b.productName} <span className="font-mono text-[11px]">({b.batchNumber})</span>
                      </div>
                      <div className="text-[11px] text-[#5A6577]">
                        Qty: {b.quantity} • Expiry: {formatDate(b.expiryDate)}
                      </div>
                    </div>
                    <Badge variant={expired ? 'solidDanger' : 'solidWarning'}>
                      {expired ? 'Blocked (Expired)' : 'Expiring Soon'}
                    </Badge>
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}

      {tab === 'valuation' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <Select
              aria-label="Filter valuation by product type"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value as 'all' | ProductClassification)}
              className="w-48 h-8"
            >
              <option value="all">All Stock ({physicalProducts.length})</option>
              <option value="pharmacy">Pharmacy Stock ({stockPosition.pharmacyProducts})</option>
              <option value="non_pharmacy">Non-Pharmacy Stock ({stockPosition.nonPharmacyProducts})</option>
            </Select>
          </div>
          <div className="rounded-lg border border-[#E5EAF0] bg-white overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Product</th>
                  <th className="px-3 py-2.5 font-semibold">Classification</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Stock</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Avg Cost</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Selling Price</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Total Cost (BDT)</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Retail Value (BDT)</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Potential Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {filteredProducts.map((p) => {
                  const cost = p.stock * p.purchasePrice
                  const retail = p.stock * p.sellingPrice
                  const pType = getEffectiveProductType(p)
                  return (
                    <tr key={p.id}>
                      <td className="px-3 py-2 font-medium">{p.name}</td>
                      <td className="px-3 py-2">
                        <Badge variant={pType === 'pharmacy' ? 'primary' : 'default'}>
                          {pType === 'pharmacy' ? 'Pharmacy' : 'Non-Pharmacy'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-right">{p.stock} {p.unit}</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(p.purchasePrice)}</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(p.sellingPrice)}</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(cost)}</td>
                      <td className="px-3 py-2 text-right font-semibold text-[#328CC6]">{formatCurrency(retail)}</td>
                      <td className="px-3 py-2 text-right font-semibold text-[#299D50]">{formatCurrency(retail - cost)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'snapshots' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <StatCard
              label="Pharmacy Stock Position"
              value={formatCurrency(stockPosition.pharmacyCostValue)}
              subtext={`${stockPosition.pharmacyUnits.toLocaleString()} sellable units • ${stockPosition.pharmacyProducts} items`}
              tone="primary"
            />
            <StatCard
              label="Non-Pharmacy Stock Position"
              value={formatCurrency(stockPosition.nonPharmacyCostValue)}
              subtext={`${stockPosition.nonPharmacyUnits.toLocaleString()} sellable units • ${stockPosition.nonPharmacyProducts} items`}
              tone="success"
            />
            <StatCard
              label="Saved Stock Snapshots"
              value={snapshots.length}
              subtext={`Live Total MRP Value: ${formatCurrency(stockPosition.totalMrpValue)}`}
              icon={<Camera className="h-4 w-4" />}
            />
          </div>

          <div className="rounded-lg border border-[#E5EAF0] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#202B3C]">Saved Stock Snapshots</h3>
                <p className="text-[11px] text-[#7B8494]">
                  Capture immutable point-in-time stock positions to audit daily/monthly inventory changes.
                </p>
              </div>
              <Button onClick={() => setSnapshotModalOpen(true)}>
                <Camera className="h-3.5 w-3.5" />
                Save Stock Snapshot
              </Button>
            </div>

            {snapshots.length === 0 ? (
              <p className="text-xs text-[#7B8494] py-4 text-center">
                No snapshots saved yet. Click &ldquo;Save Stock Snapshot&rdquo; to record today&apos;s stock position.
              </p>
            ) : (
              <div className="overflow-x-auto border border-[#E5EAF0] rounded-md">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Snapshot #</th>
                      <th className="px-3 py-2 font-semibold">Date</th>
                      <th className="px-3 py-2 font-semibold">Label</th>
                      <th className="px-3 py-2 font-semibold text-right">Sellable Units</th>
                      <th className="px-3 py-2 font-semibold text-right">Pharmacy TP</th>
                      <th className="px-3 py-2 font-semibold text-right">Non-Pharmacy TP</th>
                      <th className="px-3 py-2 font-semibold text-right">Total TP Value</th>
                      <th className="px-3 py-2 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {snapshots.map((s) => (
                      <tr key={s.id}>
                        <td className="px-3 py-2 font-mono font-semibold text-[#328CC6]">{s.snapshotNumber}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{s.snapshotDate}</td>
                        <td className="px-3 py-2 font-medium">{s.label}</td>
                        <td className="px-3 py-2 text-right font-semibold">{s.totalSellableUnits.toLocaleString()}</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(s.pharmacyCostValue)}</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(s.nonPharmacyCostValue)}</td>
                        <td className="px-3 py-2 text-right font-bold">{formatCurrency(s.totalCostValue)}</td>
                        <td className="px-3 py-2 text-right">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="text-[#D94B4B]"
                            title="Delete Snapshot"
                            onClick={async () => {
                              await deleteStockSnapshot(s.id)
                              toast.success(`Deleted snapshot ${s.snapshotNumber}`)
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {snapshots.length > 0 && (
            <div className="rounded-lg border border-[#E5EAF0] bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GitCompare className="h-4 w-4 text-[#328CC6]" />
                  <h3 className="text-sm font-bold text-[#202B3C]">Compare Stock Snapshots</h3>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    aria-label="Baseline snapshot"
                    value={baselineId || snapshots[0]?.id || ''}
                    onChange={(e) => setBaselineId(e.target.value)}
                    className="w-56 h-8"
                  >
                    {snapshots.map((s) => (
                      <option key={s.id} value={s.id}>
                        Base: {s.snapshotNumber} — {s.label}
                      </option>
                    ))}
                  </Select>
                  <Select
                    aria-label="Target snapshot"
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                    className="w-56 h-8"
                  >
                    <option value="LIVE">Target: Live Current Stock</option>
                    {snapshots.map((s) => (
                      <option key={s.id} value={s.id}>
                        Target: {s.snapshotNumber} — {s.label}
                      </option>
                    ))}
                  </Select>
                  <label className="flex items-center gap-1.5 text-xs text-[#5A6577] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={compareChangedOnly}
                      onChange={(e) => setCompareChangedOnly(e.target.checked)}
                    />
                    Changed only
                  </label>
                  {comparison && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        exportToCsv(
                          comparison.rows.map((r) => ({
                            Product: r.productName,
                            SKU: r.sku,
                            Type: r.productType,
                            BaselineUnits: r.baselineUnits,
                            TargetUnits: r.targetUnits,
                            QtyVariance: r.qtyVariance,
                            BaselineCostBDT: r.baselineCostValue,
                            TargetCostBDT: r.targetCostValue,
                            CostVarianceBDT: r.costValueVariance,
                            Status: r.status,
                          })),
                          'stock-snapshot-comparison.csv'
                        )
                      }
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export Comparison
                    </Button>
                  )}
                </div>
              </div>

              {comparison && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-md border border-[#E5EAF0] bg-[#F8FAFC] p-3 text-xs">
                    <div>
                      <span className="text-[#7B8494] block">Baseline Units</span>
                      <span className="font-bold">{comparison.baselineTotalUnits.toLocaleString()}</span>
                    </div>
                    <div>
                      <span className="text-[#7B8494] block">Target Units</span>
                      <span className="font-bold">{comparison.targetTotalUnits.toLocaleString()}</span>
                    </div>
                    <div>
                      <span className="text-[#7B8494] block">Net Unit Variance</span>
                      <span
                        className={`font-bold ${
                          comparison.netQtyVariance > 0
                            ? 'text-[#299D50]'
                            : comparison.netQtyVariance < 0
                              ? 'text-[#D94B4B]'
                              : 'text-[#202B3C]'
                        }`}
                      >
                        {comparison.netQtyVariance > 0 ? '+' : ''}
                        {comparison.netQtyVariance.toLocaleString()} ({comparison.changedProductsCount} changed)
                      </span>
                    </div>
                    <div>
                      <span className="text-[#7B8494] block">Net TP Cost Variance</span>
                      <span
                        className={`font-bold ${
                          comparison.netCostVariance > 0
                            ? 'text-[#299D50]'
                            : comparison.netCostVariance < 0
                              ? 'text-[#D94B4B]'
                              : 'text-[#202B3C]'
                        }`}
                      >
                        {comparison.netCostVariance > 0 ? '+' : ''}
                        {formatCurrency(comparison.netCostVariance)}
                      </span>
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-[#E5EAF0] rounded-md max-h-80 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0] sticky top-0">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Product</th>
                          <th className="px-3 py-2 font-semibold">Type</th>
                          <th className="px-3 py-2 font-semibold text-right">Base Qty</th>
                          <th className="px-3 py-2 font-semibold text-right">Target Qty</th>
                          <th className="px-3 py-2 font-semibold text-right">Qty Variance</th>
                          <th className="px-3 py-2 font-semibold text-right">Base TP Cost</th>
                          <th className="px-3 py-2 font-semibold text-right">Target TP Cost</th>
                          <th className="px-3 py-2 font-semibold text-right">Value Variance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9]">
                        {comparison.rows
                          .filter((r) => (!compareChangedOnly ? true : r.status !== 'unchanged'))
                          .map((r) => (
                            <tr key={r.productId}>
                              <td className="px-3 py-2 font-medium">
                                {r.productName}
                                <span className="text-[10px] text-[#7B8494] ml-1.5">{r.sku}</span>
                              </td>
                              <td className="px-3 py-2">
                                <Badge variant={r.productType === 'pharmacy' ? 'primary' : 'default'}>
                                  {r.productType === 'pharmacy' ? 'Pharmacy' : 'Non-Pharmacy'}
                                </Badge>
                              </td>
                              <td className="px-3 py-2 text-right">{r.baselineUnits}</td>
                              <td className="px-3 py-2 text-right">{r.targetUnits}</td>
                              <td
                                className={`px-3 py-2 text-right font-bold ${
                                  r.qtyVariance > 0
                                    ? 'text-[#299D50]'
                                    : r.qtyVariance < 0
                                      ? 'text-[#D94B4B]'
                                      : 'text-[#7B8494]'
                                }`}
                              >
                                {r.qtyVariance > 0 ? '+' : ''}
                                {r.qtyVariance}
                              </td>
                              <td className="px-3 py-2 text-right">{formatCurrency(r.baselineCostValue)}</td>
                              <td className="px-3 py-2 text-right">{formatCurrency(r.targetCostValue)}</td>
                              <td
                                className={`px-3 py-2 text-right font-bold ${
                                  r.costValueVariance > 0
                                    ? 'text-[#299D50]'
                                    : r.costValueVariance < 0
                                      ? 'text-[#D94B4B]'
                                      : 'text-[#7B8494]'
                                }`}
                              >
                                {r.costValueVariance > 0 ? '+' : ''}
                                {formatCurrency(r.costValueVariance)}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'item_sales' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#202B3C]">
                Individual Item Sales Velocity vs. Physical Stock Audit
              </h3>
              <p className="text-[11px] text-[#7B8494]">
                Compares 7d / 30d / 90d net unit sales against live sellable batch stock and estimated Days of Cover.
              </p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                exportToCsv(
                  itemSalesAudit.map((r: ItemSalesVelocityRow) => ({
                    Product: r.productName,
                    SKU: r.sku,
                    Type: r.productType,
                    PhysicalStock: r.physicalStock,
                    Sold7d: r.unitsSold7d,
                    Sold30d: r.unitsSold30d,
                    Sold90d: r.unitsSold90d,
                    Revenue30dBDT: r.revenue30d,
                    AvgDailyVelocity: r.avgDailyVelocity,
                    DaysOfCover: r.daysOfCover ?? 'N/A',
                    AuditStatus: r.auditStatus,
                  })),
                  'inventory-item-sales-audit.csv'
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
              Export Item Sales CSV
            </Button>
          </div>
          <div className="rounded-lg border border-[#E5EAF0] bg-white overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Product</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Physical Stock</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Sold 7d</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Sold 30d</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Sold 90d</th>
                  <th className="px-3 py-2.5 font-semibold text-right">30d Net Revenue</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Days of Cover</th>
                  <th className="px-3 py-2.5 font-semibold">Audit Status</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Adjust Item</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {itemSalesAudit.map((r: ItemSalesVelocityRow) => (
                  <tr key={r.productId}>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-[#202B3C]">{r.productName}</div>
                      <div className="text-[10px] text-[#7B8494]">
                        {r.sku} • {r.categoryName}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right font-bold">
                      {r.physicalStock} {r.unit}
                    </td>
                    <td className="px-3 py-2 text-right">{r.unitsSold7d}</td>
                    <td className="px-3 py-2 text-right font-semibold text-[#328CC6]">
                      {r.unitsSold30d}
                    </td>
                    <td className="px-3 py-2 text-right">{r.unitsSold90d}</td>
                    <td className="px-3 py-2 text-right font-semibold">
                      {formatCurrency(r.revenue30d)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {r.daysOfCover !== null ? `${r.daysOfCover} d` : '—'}
                    </td>
                    <td className="px-3 py-2">
                      {r.auditStatus === 'out_of_stock' ? (
                        <Badge variant="danger">Out of Stock</Badge>
                      ) : r.auditStatus === 'fast_depleting' ? (
                        <Badge variant="warning">Fast Depleting</Badge>
                      ) : r.auditStatus === 'overstock_slow' ? (
                        <Badge variant="default">Overstock / Slow</Badge>
                      ) : r.auditStatus === 'no_recent_sales' ? (
                        <Badge variant="default">No 90d Sales</Badge>
                      ) : (
                        <Badge variant="success">Healthy</Badge>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => openAdjustment('adjustment', r.productId)}
                      >
                        Adjust Item
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Save Stock Snapshot Modal */}
      <Modal
        open={snapshotModalOpen}
        onOpenChange={setSnapshotModalOpen}
        title="Save Point-in-Time Stock Snapshot"
        description="Creates an immutable record of current sellable batch quantities and TP/Retail/MRP valuations."
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setSnapshotModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSaveSnapshot} disabled={savingSnapshot}>
              <Camera className="h-3.5 w-3.5" />
              {savingSnapshot ? 'Saving...' : 'Save Snapshot'}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="rounded border border-[#E5EAF0] bg-[#F8FAFC] p-3 flex justify-between">
            <div>
              <div className="text-[#7B8494]">Current Sellable Units</div>
              <div className="font-bold text-sm">{stockPosition.totalSellableUnits.toLocaleString()}</div>
            </div>
            <div className="text-right">
              <div className="text-[#7B8494]">Total TP Cost Value</div>
              <div className="font-bold text-sm text-[#328CC6]">{formatCurrency(stockPosition.totalCostValue)}</div>
            </div>
          </div>
          <div>
            <Label htmlFor="snap-label">Snapshot Label</Label>
            <Input
              id="snap-label"
              value={snapshotLabel}
              onChange={(e) => setSnapshotLabel(e.target.value)}
              placeholder="e.g. Morning Opening Count / Month-End Audit"
            />
          </div>
          <div>
            <Label htmlFor="snap-notes">Notes (optional)</Label>
            <Input
              id="snap-notes"
              value={snapshotNotes}
              onChange={(e) => setSnapshotNotes(e.target.value)}
              placeholder="Optional audit remarks"
            />
          </div>
        </div>
      </Modal>

      {/* Stock Movement / Adjustment Modal */}
      <Modal
        open={adjustOpen}
        onOpenChange={setAdjustOpen}
        title="Record Stock Adjustment / Movement"
        description="Negative stock is automatically prevented. Every change is tracked in Stock Movement History."
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAdjustOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSaveAdjustment} disabled={saving}>
              <ArrowDownUp className="h-3.5 w-3.5" />
              {saving ? 'Updating...' : 'Save Stock Movement'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <Label>Movement Type</Label>
            <Select
              value={adjType}
              onChange={(e) => setAdjType(e.target.value as StockMovementType)}
            >
              <option value="stock_in">Stock In (+)</option>
              <option value="opening">Opening Stock (+)</option>
              <option value="stock_out">Stock Out (-)</option>
              <option value="adjustment">Audit Adjustment Out (-)</option>
              <option value="damaged">Damaged Stock Write-off (-)</option>
              <option value="expired">Expired Stock Quarantine (-)</option>
            </Select>
          </div>
          <div>
            <Label>Product *</Label>
            <Select value={adjProductId} onChange={(e) => setAdjProductId(e.target.value)}>
              {physicalProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Stock: {p.stock} {p.unit})
                </option>
              ))}
            </Select>
          </div>

          {selectedProductBatches.length > 0 && (
            <div>
              <Label>Target Existing Batch (optional — leave blank for new/FEFO)</Label>
              <Select value={adjBatchId} onChange={(e) => setAdjBatchId(e.target.value)}>
                <option value="">Auto (FEFO / New Batch)</option>
                {selectedProductBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batchNumber} — Qty: {b.quantity} (Exp: {b.expiryDate})
                  </option>
                ))}
              </Select>
            </div>
          )}

          {(adjType === 'stock_in' || adjType === 'opening') && !adjBatchId && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>New Batch Number</Label>
                <Input value={adjBatchNo} onChange={(e) => setAdjBatchNo(e.target.value)} />
              </div>
              <div>
                <Label>Expiry Date</Label>
                <Input type="date" value={adjExpiry} onChange={(e) => setAdjExpiry(e.target.value)} />
              </div>
            </div>
          )}

          <div>
            <Label>Quantity *</Label>
            <Input
              type="number"
              min="1"
              value={adjQty}
              onChange={(e) => setAdjQty(e.target.value)}
            />
          </div>
          <div>
            <Label>Reason / Notes *</Label>
            <Input
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="e.g. Opening count, shelf damage, expired write-off"
            />
          </div>
        </div>
      </Modal>
    </div>
  )
}
