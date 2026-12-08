import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
  AlertTriangle,
  ArrowDownUp,
  Banknote,
  Boxes,
  Clock,
  Download,
  PackageMinus,
  PackagePlus,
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
import { useBatches, useProducts, useSettings, useStockMovements } from '@/hooks/useData'
import { recordStockAdjustment } from '@/services/pharmacyService'
import { calculateBatchInventoryValuation, isProductDeleted } from '@/utils/calculations'
import { formatCurrency } from '@/utils/currency'
import { formatDate, formatDateTime, isExpiredDate, isExpiringSoonDate } from '@/utils/date'
import { exportToCsv } from '@/utils/export'
import type { Product, StockMovement, StockMovementType } from '@/types'

type InventoryTab = 'overview' | 'movements' | 'alerts' | 'valuation'

export function InventoryPage() {
  const products = useProducts()
  const batches = useBatches()
  const movements = useStockMovements()
  const settings = useSettings()
  const expiryAlertDays = settings?.inventory.expiryAlertDays ?? 90

  const [tab, setTab] = useState<InventoryTab>('overview')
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
          data={physicalProducts}
          columns={overviewColumns}
          searchPlaceholder="Search inventory by product or SKU..."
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
        <div className="rounded-lg border border-[#E5EAF0] bg-white overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Product</th>
                <th className="px-3 py-2.5 font-semibold text-right">Stock</th>
                <th className="px-3 py-2.5 font-semibold text-right">Avg Cost</th>
                <th className="px-3 py-2.5 font-semibold text-right">Selling Price</th>
                <th className="px-3 py-2.5 font-semibold text-right">Total Cost (BDT)</th>
                <th className="px-3 py-2.5 font-semibold text-right">Retail Value (BDT)</th>
                <th className="px-3 py-2.5 font-semibold text-right">Potential Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {physicalProducts.map((p) => {
                const cost = p.stock * p.purchasePrice
                const retail = p.stock * p.sellingPrice
                return (
                  <tr key={p.id}>
                    <td className="px-3 py-2 font-medium">{p.name}</td>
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
      )}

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
