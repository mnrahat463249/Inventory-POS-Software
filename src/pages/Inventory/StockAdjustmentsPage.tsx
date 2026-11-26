import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
  AlertTriangle,
  ArrowDownUp,
  Download,
  PackageMinus,
  PackagePlus,
  SlidersHorizontal,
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
import { useBatches, useProducts, useStockMovements } from '@/hooks/useData'
import { recordStockAdjustment } from '@/services/pharmacyService'
import { formatCurrency } from '@/utils/currency'
import { formatDateTime } from '@/utils/date'
import { exportToCsv } from '@/utils/export'
import type { StockMovement, StockMovementType } from '@/types'

const ADJUSTMENT_TYPES: StockMovementType[] = [
  'opening',
  'stock_in',
  'stock_out',
  'adjustment',
  'damaged',
  'expired',
]

export function StockAdjustmentsPage() {
  const products = useProducts()
  const batches = useBatches()
  const movements = useStockMovements()

  const physicalProducts = useMemo(() => products.filter((p) => !p.isService), [products])
  const [typeFilter, setTypeFilter] = useState('all')
  const [modalOpen, setModalOpen] = useState(false)
  const [adjType, setAdjType] = useState<StockMovementType>('stock_in')
  const [productId, setProductId] = useState('')
  const [batchId, setBatchId] = useState('')
  const [batchNumber, setBatchNumber] = useState('')
  const [expiryDate, setExpiryDate] = useState(
    new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10)
  )
  const [quantity, setQuantity] = useState('10')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)

  const adjustments = useMemo(() => {
    const manual = movements.filter((m) => ADJUSTMENT_TYPES.includes(m.type))
    if (typeFilter === 'all') return manual
    return manual.filter((m) => m.type === typeFilter)
  }, [movements, typeFilter])

  const stats = useMemo(() => {
    const manual = movements.filter((m) => ADJUSTMENT_TYPES.includes(m.type))
    const inUnits = manual
      .filter((m) => m.quantityChange > 0)
      .reduce((s, m) => s + m.quantityChange, 0)
    const outUnits = manual
      .filter((m) => m.quantityChange < 0)
      .reduce((s, m) => s + Math.abs(m.quantityChange), 0)
    const damagedVal = manual
      .filter((m) => m.type === 'damaged' || m.type === 'expired')
      .reduce((s, m) => s + m.totalValue, 0)
    return { totalCount: manual.length, inUnits, outUnits, damagedVal }
  }, [movements])

  const productBatches = useMemo(
    () => batches.filter((b) => b.productId === productId && b.quantity > 0),
    [batches, productId]
  )

  const openModal = (type: StockMovementType) => {
    setAdjType(type)
    setProductId(physicalProducts[0]?.id || '')
    setBatchId('')
    setBatchNumber(`ADJ-${Date.now().toString().slice(-4)}`)
    setQuantity('10')
    setReason('')
    setModalOpen(true)
  }

  const handleSave = async () => {
    if (!productId) {
      toast.error('Select a product')
      return
    }
    const qty = Number(quantity)
    if (!Number.isInteger(qty) || qty <= 0) {
      toast.error('Quantity must be a positive whole number')
      return
    }
    setSaving(true)
    try {
      await recordStockAdjustment({
        productId,
        batchId: batchId || undefined,
        batchNumber: batchNumber || undefined,
        expiryDate: expiryDate || undefined,
        type: adjType,
        quantity: qty,
        reason: reason.trim() || `Manual ${adjType.replace('_', ' ')}`,
      })
      toast.success('Stock adjustment recorded and inventory updated')
      setModalOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Stock adjustment failed')
    } finally {
      setSaving(false)
    }
  }

  const columns = useMemo<ColumnDef<StockMovement, unknown>[]>(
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
            <div className="font-semibold text-[#202B3C]">{row.original.productName}</div>
            <div className="text-[10px] text-[#7B8494]">
              {row.original.sku} {row.original.batchNumber ? `• Batch ${row.original.batchNumber}` : ''}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'type',
        header: 'Adjustment Type',
        cell: ({ row }) => {
          const t = row.original.type
          const variant =
            t === 'damaged' || t === 'expired'
              ? 'danger'
              : row.original.quantityChange > 0
                ? 'success'
                : 'warning'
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
        id: 'delta',
        header: 'Stock Before → After',
        cell: ({ row }) => `${row.original.previousStock} → ${row.original.newStock}`,
      },
      {
        accessorKey: 'totalValue',
        header: 'Cost Impact (BDT)',
        cell: ({ row }) => formatCurrency(row.original.totalValue),
      },
      {
        accessorKey: 'reason',
        header: 'Reason',
        cell: ({ row }) => row.original.reason || '—',
      },
      { accessorKey: 'performedBy', header: 'Staff' },
    ],
    []
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Stock Adjustments"
        subtitle="Record Opening Stock, Stock In, Stock Out, Audit Adjustments, Damaged Write-offs, and Expired Quarantine with full audit trail."
        breadcrumbs={[{ label: 'Inventory', to: '/inventory' }, { label: 'Stock Adjustments' }]}
        actions={
          <>
            <Button variant="secondary" onClick={() => openModal('stock_in')}>
              <PackagePlus className="h-3.5 w-3.5 text-[#299D50]" />
              Stock In / Opening
            </Button>
            <Button variant="secondary" onClick={() => openModal('stock_out')}>
              <PackageMinus className="h-3.5 w-3.5 text-[#328CC6]" />
              Stock Out / Audit
            </Button>
            <Button variant="dangerOutline" onClick={() => openModal('damaged')}>
              <AlertTriangle className="h-3.5 w-3.5" />
              Damaged / Expired
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                exportToCsv(
                  adjustments.map((m) => ({
                    Date: formatDateTime(m.createdAt),
                    Product: m.productName,
                    SKU: m.sku,
                    Batch: m.batchNumber || '',
                    Type: m.type,
                    QtyChange: m.quantityChange,
                    ValueBDT: m.totalValue,
                    Reason: m.reason || '',
                    Staff: m.performedBy,
                  })),
                  'demo-pharmacy-stock-adjustments.csv'
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Total Adjustments"
          value={stats.totalCount}
          icon={<SlidersHorizontal className="h-4 w-4" />}
        />
        <StatCard label="Units Added (+)" value={`+${stats.inUnits}`} tone="success" />
        <StatCard label="Units Removed (-)" value={`-${stats.outUnits}`} tone="warning" />
        <StatCard
          label="Damaged / Expired Value"
          value={formatCurrency(stats.damagedVal)}
          tone="danger"
        />
      </div>

      <DataTable
        data={adjustments}
        columns={columns}
        searchPlaceholder="Search adjustments by product, batch, or reason..."
        toolbarRight={
          <Select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="w-40 h-8"
          >
            <option value="all">All Types</option>
            <option value="opening">Opening Stock</option>
            <option value="stock_in">Stock In</option>
            <option value="stock_out">Stock Out</option>
            <option value="adjustment">Audit Adjustment</option>
            <option value="damaged">Damaged</option>
            <option value="expired">Expired</option>
          </Select>
        }
      />

      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title="New Stock Adjustment"
        description="Negative stock is automatically blocked. Every adjustment updates batches and logs an audit entry."
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              <ArrowDownUp className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : 'Save Adjustment'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <Label htmlFor="adj-type">Adjustment Type</Label>
            <Select
              id="adj-type"
              value={adjType}
              onChange={(e) => setAdjType(e.target.value as StockMovementType)}
            >
              <option value="stock_in">Stock In (+)</option>
              <option value="opening">Opening Stock (+)</option>
              <option value="stock_out">Stock Out (-)</option>
              <option value="adjustment">Audit Reduction (-)</option>
              <option value="damaged">Damaged Write-off (-)</option>
              <option value="expired">Expired Quarantine (-)</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="adj-prod">Product *</Label>
            <Select id="adj-prod" value={productId} onChange={(e) => setProductId(e.target.value)}>
              {physicalProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Stock: {p.stock} {p.unit})
                </option>
              ))}
            </Select>
          </div>
          {productBatches.length > 0 && (
            <div>
              <Label htmlFor="adj-batch">Existing Batch (optional)</Label>
              <Select id="adj-batch" value={batchId} onChange={(e) => setBatchId(e.target.value)}>
                <option value="">Auto (FEFO / Create New Batch)</option>
                {productBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batchNumber} — Qty: {b.quantity} (Exp: {b.expiryDate})
                  </option>
                ))}
              </Select>
            </div>
          )}
          {(adjType === 'stock_in' || adjType === 'opening') && !batchId && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="adj-bno">New Batch #</Label>
                <Input
                  id="adj-bno"
                  value={batchNumber}
                  onChange={(e) => setBatchNumber(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="adj-exp">Expiry Date</Label>
                <Input
                  id="adj-exp"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                />
              </div>
            </div>
          )}
          <div>
            <Label htmlFor="adj-qty">Quantity *</Label>
            <Input
              id="adj-qty"
              type="number"
              min="1"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="adj-reason">Reason *</Label>
            <Input
              id="adj-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Physical count variance, broken vial, expiry quarantine..."
            />
          </div>
        </div>
      </Modal>
    </div>
  )
}
