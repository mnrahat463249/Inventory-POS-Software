import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
  AlertTriangle,
  Calendar,
  Clock,
  Download,
  Eye,
  Layers,
  Plus,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  Badge,
  Button,
  Card,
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
  usePurchases,
  useStockMovements,
  useSuppliers,
} from '@/hooks/useData'
import { recordStockAdjustment, updateBatchStatus } from '@/services/pharmacyService'
import {
  calculateExpirySummary,
  classifyBatchExpiry,
  getDaysUntilExpiryAt,
  isProductDeleted,
  roundBdt,
  toLocalDateKey,
} from '@/utils/calculations'
import { formatCurrency } from '@/utils/currency'
import { formatDate, formatDateTime } from '@/utils/date'
import { exportToCsv } from '@/utils/export'
import type { Batch, StockMovementType } from '@/types'

type BatchFilterTab =
  | 'all'
  | 'active'
  | 'exp30'
  | 'exp60'
  | 'exp90'
  | 'expired'
  | 'damaged'
  | 'inactive'
  | 'depleted'

type BatchAdjustMode = 'stock_in' | 'physical_correction' | 'stock_out' | 'damaged' | 'expired'

interface EnrichedBatch extends Batch {
  resolvedManufacturer: string
  resolvedMrp?: number
  resolvedSupplierName: string
  resolvedPurchaseRef: string
  resolvedUnit: string
  daysLeft: number | null
  expiryBucket: ReturnType<typeof classifyBatchExpiry>
  batchCostValuation: number
}

export function BatchesPage() {
  const batches = useBatches()
  const products = useProducts()
  const suppliers = useSuppliers()
  const purchases = usePurchases()
  const stockMovements = useStockMovements()

  const [filterTab, setFilterTab] = useState<BatchFilterTab>('all')
  const [expiryFrom, setExpiryFrom] = useState('')
  const [expiryTo, setExpiryTo] = useState('')

  // Add Batch Modal state
  const [addOpen, setAddOpen] = useState(false)
  const [productId, setProductId] = useState('')
  const [batchNumber, setBatchNumber] = useState('')
  const [mfgDate, setMfgDate] = useState(toLocalDateKey(new Date().toISOString()))
  const [expDate, setExpDate] = useState(
    toLocalDateKey(new Date(Date.now() + 365 * 86400000).toISOString())
  )
  const [qty, setQty] = useState('50')
  const [unitCost, setUnitCost] = useState('')
  const [sellingPrice, setSellingPrice] = useState('')
  const [mrpInput, setMrpInput] = useState('')
  const [shelfLoc, setShelfLoc] = useState('')

  // Detail & Movement History Modal
  const [viewingBatchId, setViewingBatchId] = useState<string | null>(null)

  // Batch-Level Adjustment Modal
  const [adjustingBatchId, setAdjustingBatchId] = useState<string | null>(null)
  const [adjMode, setAdjMode] = useState<BatchAdjustMode>('stock_in')
  const [adjQty, setAdjQty] = useState('5')
  const [adjReason, setAdjReason] = useState('')
  const [savingAdj, setSavingAdj] = useState(false)

  const physicalProducts = useMemo(
    () => products.filter((p) => !p.isService && !isProductDeleted(p)),
    [products]
  )

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])
  const supplierMap = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers])
  const purchaseMap = useMemo(() => new Map(purchases.map((p) => [p.id, p])), [purchases])

  const enrichedBatches = useMemo<EnrichedBatch[]>(() => {
    return batches
      .filter((b) => {
        const prod = productMap.get(b.productId)
        return !(prod && prod.isService)
      })
      .map((b) => {
        const prod = productMap.get(b.productId)
        const sup = b.supplierId ? supplierMap.get(b.supplierId) : undefined
        const pur = b.purchaseId ? purchaseMap.get(b.purchaseId) : undefined
        return {
          ...b,
          resolvedManufacturer: b.manufacturer || prod?.manufacturer || '—',
          resolvedMrp: b.mrp ?? prod?.mrp,
          resolvedSupplierName: b.supplierName || sup?.name || 'Direct / Opening',
          resolvedPurchaseRef: b.purchaseNumber || pur?.purchaseNumber || 'Opening / Manual',
          resolvedUnit: prod?.unit || 'unit',
          daysLeft: getDaysUntilExpiryAt(b.expiryDate),
          expiryBucket: classifyBatchExpiry(b),
          batchCostValuation: roundBdt(b.quantity * b.purchasePrice),
        }
      })
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate)) // Strict FEFO order
  }, [batches, productMap, supplierMap, purchaseMap])

  const expirySummary = useMemo(
    () => calculateExpirySummary(batches, products),
    [batches, products]
  )

  const filtered = useMemo(() => {
    return enrichedBatches.filter((b) => {
      if (expiryFrom && b.expiryDate < expiryFrom) return false
      if (expiryTo && b.expiryDate > expiryTo) return false

      const isExpired = b.expiryBucket === 'expired'
      switch (filterTab) {
        case 'active':
          return b.status === 'active' && !isExpired && b.quantity > 0
        case 'exp30':
          return b.status === 'active' && b.quantity > 0 && b.expiryBucket === 'expiring_30'
        case 'exp60':
          return (
            b.status === 'active' &&
            b.quantity > 0 &&
            (b.expiryBucket === 'expiring_30' || b.expiryBucket === 'expiring_60')
          )
        case 'exp90':
          return (
            b.status === 'active' &&
            b.quantity > 0 &&
            (b.expiryBucket === 'expiring_30' ||
              b.expiryBucket === 'expiring_60' ||
              b.expiryBucket === 'expiring_90')
          )
        case 'expired':
          return isExpired
        case 'damaged':
          return b.status === 'damaged'
        case 'inactive':
          return b.status === 'inactive'
        case 'depleted':
          return b.quantity <= 0
        default:
          return true
      }
    })
  }, [enrichedBatches, filterTab, expiryFrom, expiryTo])

  const viewingBatch = useMemo(
    () => enrichedBatches.find((b) => b.id === viewingBatchId) ?? null,
    [enrichedBatches, viewingBatchId]
  )

  const adjustingBatch = useMemo(
    () => enrichedBatches.find((b) => b.id === adjustingBatchId) ?? null,
    [enrichedBatches, adjustingBatchId]
  )

  const viewingBatchMovements = useMemo(() => {
    if (!viewingBatch) return []
    return stockMovements.filter((m) => {
      if (m.batchId) return m.batchId === viewingBatch.id
      return (
        m.productId === viewingBatch.productId &&
        Boolean(m.batchNumber) &&
        m.batchNumber!.split(',').some((bn) => bn.trim() === viewingBatch.batchNumber)
      )
    })
  }, [stockMovements, viewingBatch])

  const openAddModal = () => {
    const first = physicalProducts[0]
    setProductId(first?.id || '')
    setBatchNumber(`BTH-${Date.now().toString().slice(-4)}`)
    setQty('50')
    setUnitCost(first ? String(first.purchasePrice) : '')
    setSellingPrice(first ? String(first.sellingPrice) : '')
    setMrpInput(first?.mrp !== undefined ? String(first.mrp) : '')
    setShelfLoc(first?.shelfLocation || '')
    setAddOpen(true)
  }

  const handleProductChangeInAdd = (nextProdId: string) => {
    setProductId(nextProdId)
    const prod = physicalProducts.find((p) => p.id === nextProdId)
    if (prod) {
      setUnitCost(String(prod.purchasePrice))
      setSellingPrice(String(prod.sellingPrice))
      setMrpInput(prod.mrp !== undefined ? String(prod.mrp) : '')
      setShelfLoc(prod.shelfLocation || '')
    }
  }

  const handleAddBatch = async () => {
    const prod = physicalProducts.find((p) => p.id === (productId || physicalProducts[0]?.id))
    if (!prod) return
    if (!batchNumber.trim()) {
      toast.error('Batch number is required')
      return
    }
    const parsedQty = Number(qty)
    if (!Number.isInteger(parsedQty) || parsedQty <= 0) {
      toast.error('Quantity must be a positive whole number')
      return
    }
    const parsedCost = unitCost !== '' ? Number(unitCost) : prod.purchasePrice
    if (parsedCost < 0 || Number.isNaN(parsedCost)) {
      toast.error('Purchase cost (TP) cannot be negative')
      return
    }
    try {
      await recordStockAdjustment({
        productId: prod.id,
        batchNumber: batchNumber.trim(),
        manufacturingDate: mfgDate,
        expiryDate: expDate,
        shelfLocation: shelfLoc.trim() || prod.shelfLocation,
        type: 'stock_in',
        quantity: parsedQty,
        unitCost: parsedCost,
        sellingPrice: sellingPrice !== '' ? Math.max(0, Number(sellingPrice)) : prod.sellingPrice,
        mrp: mrpInput !== '' ? Math.max(0, Number(mrpInput)) : prod.mrp,
        reason: `New FEFO batch ${batchNumber.trim()} added`,
      })
      toast.success(`Batch ${batchNumber.trim()} saved for ${prod.name}`)
      setAddOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save batch')
    }
  }

  const openAdjustModal = (batch: EnrichedBatch) => {
    setAdjustingBatchId(batch.id)
    setAdjMode(batch.expiryBucket === 'expired' ? 'expired' : 'stock_in')
    setAdjQty(batch.expiryBucket === 'expired' ? String(Math.max(1, batch.quantity)) : '5')
    setAdjReason('')
  }

  const handleSaveBatchAdjustment = async () => {
    if (!adjustingBatch) return
    const num = Number(adjQty)
    if (!Number.isInteger(num) || (adjMode === 'physical_correction' ? num < 0 : num <= 0)) {
      toast.error(
        adjMode === 'physical_correction'
          ? 'Physical count must be a non-negative whole number'
          : 'Quantity must be a positive whole number'
      )
      return
    }
    setSavingAdj(true)
    try {
      const typeMap: Record<BatchAdjustMode, StockMovementType> = {
        stock_in: 'stock_in',
        physical_correction: 'adjustment',
        stock_out: 'stock_out',
        damaged: 'damaged',
        expired: 'expired',
      }
      await recordStockAdjustment({
        productId: adjustingBatch.productId,
        batchId: adjustingBatch.id,
        type: typeMap[adjMode],
        quantity: num,
        physicalCount: adjMode === 'physical_correction' ? num : undefined,
        reason:
          adjReason.trim() ||
          `Batch ${adjustingBatch.batchNumber} ${adjMode.replace('_', ' ')}`,
      })
      toast.success(`Batch ${adjustingBatch.batchNumber} adjusted and movement logged`)
      setAdjustingBatchId(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Batch adjustment failed')
    } finally {
      setSavingAdj(false)
    }
  }

  const handleBatchStatusChange = async (batch: EnrichedBatch, nextStatus: Batch['status']) => {
    try {
      await updateBatchStatus(batch.id, nextStatus, `Changed via Batch & Expiry Management`)
      toast.success(`Batch ${batch.batchNumber} marked as ${nextStatus}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status update blocked')
    }
  }

  const handleExportCsv = () => {
    exportToCsv(
      filtered.map((b) => ({
        BatchNumber: b.batchNumber,
        ProductName: b.productName,
        SKU: b.sku,
        Manufacturer: b.resolvedManufacturer,
        ManufacturingDate: b.manufacturingDate,
        ExpiryDate: b.expiryDate,
        DaysUntilExpiry: b.daysLeft ?? '',
        PurchasePriceTP: b.purchasePrice,
        SellingPrice: b.sellingPrice,
        MRP: b.resolvedMrp ?? '',
        InitialQty: b.initialQuantity,
        AvailableQty: b.quantity,
        CostValuationBDT: b.batchCostValuation,
        Supplier: b.resolvedSupplierName,
        PurchaseRef: b.resolvedPurchaseRef,
        Status: b.expiryBucket === 'expired' ? 'expired' : b.status,
      })),
      `demo-pharmacy-batches-${filterTab}-${new Date().toISOString().slice(0, 10)}.csv`
    )
    toast.success(`Exported ${filtered.length} batch record(s) to CSV`)
  }

  const columns = useMemo<ColumnDef<EnrichedBatch, unknown>[]>(
    () => [
      {
        accessorKey: 'productName',
        header: 'Product / Manufacturer',
        cell: ({ row }) => {
          const b = row.original
          return (
            <div className="min-w-[165px]">
              <div className="font-semibold text-[#202B3C]">{b.productName}</div>
              <div className="text-[10px] text-[#7B8494]">
                {b.sku} • {b.resolvedManufacturer}
              </div>
            </div>
          )
        },
      },
      {
        accessorKey: 'batchNumber',
        header: 'Batch / Ref',
        cell: ({ row }) => {
          const b = row.original
          return (
            <div>
              <div className="font-mono font-semibold text-[#202B3C]">{b.batchNumber}</div>
              <div className="text-[10px] text-[#7B8494]">{b.resolvedPurchaseRef}</div>
            </div>
          )
        },
      },
      {
        accessorKey: 'expiryDate',
        header: 'Mfg / Expiry (FEFO)',
        cell: ({ row }) => {
          const b = row.original
          const expired = b.expiryBucket === 'expired'
          const exp30 = b.expiryBucket === 'expiring_30'
          const exp60_90 = b.expiryBucket === 'expiring_60' || b.expiryBucket === 'expiring_90'
          return (
            <div>
              <div
                className={
                  expired
                    ? 'text-[#D94B4B] font-bold'
                    : exp30
                      ? 'text-[#D94B4B] font-semibold'
                      : exp60_90
                        ? 'text-[#B87514] font-semibold'
                        : 'text-[#202B3C]'
                }
              >
                {formatDate(b.expiryDate)}
              </div>
              <div className="text-[10px] text-[#7B8494]">
                Mfg {formatDate(b.manufacturingDate)} •{' '}
                {b.daysLeft === null
                  ? ''
                  : b.daysLeft < 0
                    ? `${Math.abs(b.daysLeft)}d ago`
                    : `${b.daysLeft}d left`}
              </div>
            </div>
          )
        },
      },
      {
        accessorKey: 'quantity',
        header: 'Avail / Init',
        cell: ({ row }) => (
          <div>
            <span className="font-semibold text-[#202B3C]">
              {row.original.quantity} / {row.original.initialQuantity}
            </span>
            <div className="text-[10px] text-[#7B8494]">{row.original.resolvedUnit}</div>
          </div>
        ),
      },
      {
        accessorKey: 'purchasePrice',
        header: 'TP / Sell / MRP',
        cell: ({ row }) => {
          const b = row.original
          return (
            <div>
              <div className="font-semibold text-[#202B3C]">TP: {formatCurrency(b.purchasePrice)}</div>
              <div className="text-[10px] text-[#328CC6]">
                Sell: {formatCurrency(b.sellingPrice)}
                {b.resolvedMrp !== undefined ? ` • MRP: ${formatCurrency(b.resolvedMrp)}` : ''}
              </div>
            </div>
          )
        },
      },
      {
        accessorKey: 'batchCostValuation',
        header: 'Batch Cost Val',
        cell: ({ row }) => (
          <span className="font-semibold text-[#202B3C]">
            {formatCurrency(row.original.batchCostValuation)}
          </span>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row }) => {
          const b = row.original
          if (b.status === 'damaged') return <Badge variant="danger">Damaged (Blocked)</Badge>
          if (b.expiryBucket === 'expired') return <Badge variant="solidDanger">Expired (Blocked)</Badge>
          if (b.quantity <= 0) return <Badge variant="default">Depleted</Badge>
          if (b.status === 'inactive') return <Badge variant="default">Inactive (Blocked)</Badge>
          if (b.expiryBucket === 'expiring_30') return <Badge variant="danger">Expiring ≤30d</Badge>
          if (b.expiryBucket === 'expiring_60') return <Badge variant="warning">Expiring ≤60d</Badge>
          if (b.expiryBucket === 'expiring_90') return <Badge variant="warning">Expiring ≤90d</Badge>
          return <Badge variant="success">Active FEFO</Badge>
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => {
          const b = row.original
          return (
            <div className="flex items-center gap-1">
              <Button
                size="icon"
                variant="ghost"
                title="View Batch Details & Movement History"
                onClick={() => setViewingBatchId(b.id)}
              >
                <Eye className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="sm"
                variant="secondary"
                title="Adjust Batch Stock"
                onClick={() => openAdjustModal(b)}
              >
                <SlidersHorizontal className="h-3 w-3" />
                Adjust
              </Button>
            </div>
          )
        },
      },
    ],
    []
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Batch & Expiry Management (FEFO)"
        subtitle="Authoritative batch-level stock, TP cost, MRP, strict FEFO ordering, 30/60/90-day expiry alerts, and batch audit history."
        breadcrumbs={[{ label: 'Inventory', to: '/inventory' }, { label: 'Batch & Expiry' }]}
        actions={
          <>
            <Button variant="secondary" onClick={handleExportCsv}>
              <Download className="h-3.5 w-3.5" />
              Export Expiry Report
            </Button>
            <Button onClick={openAddModal}>
              <Plus className="h-3.5 w-3.5" />
              Add New Batch
            </Button>
          </>
        }
      />

      {/* Expiry & Batch Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatCard
          label="Active FEFO Batches"
          value={expirySummary.activeSellable.batchCount}
          subtext={`${expirySummary.activeSellable.units} u • ${formatCurrency(expirySummary.activeSellable.costValue)}`}
          icon={<Layers className="h-4 w-4" />}
          tone="success"
        />
        <StatCard
          label="Expiring ≤ 30 Days"
          value={expirySummary.expiring30.batchCount}
          subtext={`${expirySummary.expiring30.units} u • ${formatCurrency(expirySummary.expiring30.costValue)}`}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone="danger"
        />
        <StatCard
          label="Expiring ≤ 60 Days"
          value={expirySummary.expiring60.batchCount}
          subtext={`${expirySummary.expiring60.units} u • ${formatCurrency(expirySummary.expiring60.costValue)}`}
          icon={<Clock className="h-4 w-4" />}
          tone="warning"
        />
        <StatCard
          label="Expiring ≤ 90 Days"
          value={expirySummary.expiring90.batchCount}
          subtext={`${expirySummary.expiring90.units} u • ${formatCurrency(expirySummary.expiring90.costValue)}`}
          icon={<Clock className="h-4 w-4" />}
          tone="warning"
        />
        <StatCard
          label="Expired / Damaged"
          value={`${expirySummary.expired.batchCount} / ${expirySummary.damaged.batchCount}`}
          subtext={`Excluded: ${formatCurrency(roundBdt(expirySummary.expired.costValue + expirySummary.damaged.costValue))}`}
          icon={<ShieldAlert className="h-4 w-4" />}
          tone="danger"
        />
      </div>

      {/* Expiry Window Filter Pills + Date Range Filter */}
      <Card className="p-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', `All (${enrichedBatches.length})`],
                ['active', `Active FEFO (${expirySummary.activeSellable.batchCount})`],
                ['exp30', `≤30d (${expirySummary.expiring30.batchCount})`],
                ['exp60', `≤60d (${expirySummary.expiring60.batchCount})`],
                ['exp90', `≤90d (${expirySummary.expiring90.batchCount})`],
                ['expired', `Expired (${expirySummary.expired.batchCount})`],
                ['damaged', `Damaged (${expirySummary.damaged.batchCount})`],
                ['inactive', `Inactive (${expirySummary.inactive.batchCount})`],
                ['depleted', `Depleted (${expirySummary.depletedCount})`],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                size="sm"
                variant={
                  filterTab === key
                    ? key === 'expired' || key === 'damaged'
                      ? 'danger'
                      : 'primary'
                    : 'secondary'
                }
                onClick={() => setFilterTab(key)}
              >
                {label}
              </Button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7B8494]">
              <Calendar className="h-3.5 w-3.5 text-[#328CC6]" />
              Expiry:
            </span>
            <Input
              type="date"
              aria-label="Expiry date from"
              className="h-8 w-36 text-xs"
              value={expiryFrom}
              onChange={(e) => setExpiryFrom(e.target.value)}
            />
            <span className="text-[11px] text-[#7B8494]">to</span>
            <Input
              type="date"
              aria-label="Expiry date to"
              className="h-8 w-36 text-xs"
              value={expiryTo}
              onChange={(e) => setExpiryTo(e.target.value)}
            />
            {(expiryFrom || expiryTo) && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setExpiryFrom('')
                  setExpiryTo('')
                }}
              >
                Clear
              </Button>
            )}
          </div>
        </div>
      </Card>

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search by batch number, product name, SKU, manufacturer..."
      />

      {/* Add New Batch Modal */}
      <Modal
        open={addOpen}
        onOpenChange={setAddOpen}
        title="Add New Stock Batch"
        description="Identical (Product + Batch # + Expiry + Unit Cost) merges automatically; different costs or expiries create a distinct batch to protect historical TP cost."
        maxWidthClass="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleAddBatch}>Save Batch</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <Label>Product *</Label>
            <Select
              value={productId}
              onChange={(e) => handleProductChangeInAdd(e.target.value)}
            >
              {physicalProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Batch Number *</Label>
              <Input value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} />
            </div>
            <div>
              <Label>Quantity *</Label>
              <Input type="number" min="1" value={qty} onChange={(e) => setQty(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Manufacturing Date *</Label>
              <Input type="date" value={mfgDate} onChange={(e) => setMfgDate(e.target.value)} />
            </div>
            <div>
              <Label>Expiry Date *</Label>
              <Input type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label>Purchase Cost TP (৳) *</Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={unitCost}
                onChange={(e) => setUnitCost(e.target.value)}
              />
            </div>
            <div>
              <Label>Selling Price (৳)</Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
              />
            </div>
            <div>
              <Label>MRP (৳)</Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                placeholder="Optional"
                value={mrpInput}
                onChange={(e) => setMrpInput(e.target.value)}
              />
            </div>
          </div>
          <div>
            <Label>Shelf / Rack Location</Label>
            <Input
              value={shelfLoc}
              onChange={(e) => setShelfLoc(e.target.value)}
              placeholder="e.g. A-02-01"
            />
          </div>
        </div>
      </Modal>

      {/* Batch Detail & Movement History Modal */}
      <Modal
        open={Boolean(viewingBatch)}
        onOpenChange={(o) => !o && setViewingBatchId(null)}
        title={viewingBatch ? `Batch Details — ${viewingBatch.batchNumber}` : 'Batch Details'}
        maxWidthClass="max-w-3xl"
        footer={
          viewingBatch ? (
            <div className="flex flex-wrap items-center justify-between w-full gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {viewingBatch.status !== 'inactive' &&
                  viewingBatch.expiryBucket !== 'expired' &&
                  viewingBatch.quantity > 0 && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => handleBatchStatusChange(viewingBatch, 'inactive')}
                    >
                      Mark Inactive
                    </Button>
                  )}
                {viewingBatch.status === 'inactive' &&
                  viewingBatch.expiryBucket !== 'expired' &&
                  viewingBatch.quantity > 0 && (
                    <Button
                      size="sm"
                      variant="success"
                      onClick={() => handleBatchStatusChange(viewingBatch, 'active')}
                    >
                      Re-Activate FEFO
                    </Button>
                  )}
                {viewingBatch.status !== 'damaged' && viewingBatch.quantity > 0 && (
                  <Button
                    size="sm"
                    variant="dangerOutline"
                    onClick={() => handleBatchStatusChange(viewingBatch, 'damaged')}
                  >
                    Quarantine Damaged
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    const b = viewingBatch
                    setViewingBatchId(null)
                    openAdjustModal(b)
                  }}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Adjust Stock
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setViewingBatchId(null)}>
                  Close
                </Button>
              </div>
            </div>
          ) : undefined
        }
      >
        {viewingBatch && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3.5">
              <div>
                <span className="text-[#7B8494] block">Product</span>
                <span className="font-bold text-[#202B3C]">{viewingBatch.productName}</span>
                <span className="block text-[10px] text-[#7B8494]">{viewingBatch.sku}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Manufacturer</span>
                <span className="font-semibold text-[#202B3C]">
                  {viewingBatch.resolvedManufacturer}
                </span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Supplier / Purchase Ref</span>
                <span className="font-semibold text-[#202B3C]">
                  {viewingBatch.resolvedSupplierName}
                </span>
                <span className="block text-[10px] text-[#7B8494]">
                  {viewingBatch.resolvedPurchaseRef}
                </span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Mfg / Expiry Date</span>
                <span className="font-semibold text-[#202B3C]">
                  {formatDate(viewingBatch.manufacturingDate)} → {formatDate(viewingBatch.expiryDate)}
                </span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Available / Initial Qty</span>
                <span className="font-bold text-[#202B3C]">
                  {viewingBatch.quantity} / {viewingBatch.initialQuantity} {viewingBatch.resolvedUnit}
                </span>
              </div>
              <div>
                <span className="text-[#7B8494] block">TP / Selling / MRP</span>
                <span className="font-semibold text-[#202B3C]">
                  {formatCurrency(viewingBatch.purchasePrice)} /{' '}
                  {formatCurrency(viewingBatch.sellingPrice)}
                  {viewingBatch.resolvedMrp !== undefined
                    ? ` / ${formatCurrency(viewingBatch.resolvedMrp)}`
                    : ''}
                </span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Batch Cost Valuation</span>
                <span className="font-bold text-[#328CC6]">
                  {formatCurrency(viewingBatch.batchCostValuation)}
                </span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Shelf Location</span>
                <span className="font-semibold">{viewingBatch.shelfLocation || '—'}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Batch Status</span>
                <Badge
                  variant={
                    viewingBatch.expiryBucket === 'expired' || viewingBatch.status === 'damaged'
                      ? 'danger'
                      : viewingBatch.status === 'active'
                        ? 'success'
                        : 'default'
                  }
                >
                  {viewingBatch.expiryBucket === 'expired'
                    ? 'EXPIRED (BLOCKED)'
                    : viewingBatch.status.toUpperCase()}
                </Badge>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold text-[#202B3C] mb-2">
                Batch Stock Movement History ({viewingBatchMovements.length})
              </h4>
              {viewingBatchMovements.length === 0 ? (
                <div className="rounded-md border border-[#E5EAF0] p-4 text-center text-[#7B8494]">
                  No movement entries linked to this batch yet.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-md border border-[#E5EAF0]">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                      <tr>
                        <th className="p-2 font-semibold">Date &amp; Time</th>
                        <th className="p-2 font-semibold">Type</th>
                        <th className="p-2 font-semibold text-right">Qty Change</th>
                        <th className="p-2 font-semibold text-right">Unit Cost</th>
                        <th className="p-2 font-semibold">Reason</th>
                        <th className="p-2 font-semibold">Staff</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9]">
                      {viewingBatchMovements.map((m) => (
                        <tr key={m.id}>
                          <td className="p-2 whitespace-nowrap">{formatDateTime(m.createdAt)}</td>
                          <td className="p-2 uppercase font-semibold">{m.type.replace('_', ' ')}</td>
                          <td
                            className={`p-2 text-right font-bold ${
                              m.quantityChange >= 0 ? 'text-[#299D50]' : 'text-[#D94B4B]'
                            }`}
                          >
                            {m.quantityChange > 0 ? '+' : ''}
                            {m.quantityChange}
                          </td>
                          <td className="p-2 text-right">{formatCurrency(m.unitCost)}</td>
                          <td className="p-2">{m.reason || '—'}</td>
                          <td className="p-2">{m.performedBy}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Batch-Level Stock Adjustment Modal */}
      <Modal
        open={Boolean(adjustingBatch)}
        onOpenChange={(o) => !o && setAdjustingBatchId(null)}
        title={
          adjustingBatch
            ? `Adjust Batch Stock — ${adjustingBatch.batchNumber}`
            : 'Adjust Batch Stock'
        }
        description="Adjustments apply directly to the selected batch and log an immutable stock movement audit entry. Negative batch stock is strictly blocked."
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAdjustingBatchId(null)}>
              Cancel
            </Button>
            <Button onClick={handleSaveBatchAdjustment} disabled={savingAdj}>
              {savingAdj ? 'Saving...' : 'Apply Batch Adjustment'}
            </Button>
          </>
        }
      >
        {adjustingBatch && (
          <div className="space-y-3 text-xs">
            <div className="rounded-md border border-[#E5EAF0] bg-[#F8FAFC] p-3">
              <div className="font-bold text-[#202B3C]">{adjustingBatch.productName}</div>
              <div className="text-[11px] text-[#7B8494] mt-0.5">
                Batch <span className="font-mono font-semibold">{adjustingBatch.batchNumber}</span> •
                Current Qty: <strong>{adjustingBatch.quantity}</strong> • TP:{' '}
                <strong>{formatCurrency(adjustingBatch.purchasePrice)}</strong> • Exp:{' '}
                <strong>{formatDate(adjustingBatch.expiryDate)}</strong>
              </div>
            </div>

            <div>
              <Label>Adjustment Type *</Label>
              <Select
                value={adjMode}
                onChange={(e) => {
                  const next = e.target.value as BatchAdjustMode
                  setAdjMode(next)
                  if (next === 'physical_correction') {
                    setAdjQty(String(adjustingBatch.quantity))
                  }
                }}
              >
                <option value="stock_in">Stock Addition (+)</option>
                <option value="physical_correction">Physical Stock Correction (Set Exact Count)</option>
                <option value="stock_out">Stock Shortage (-)</option>
                <option value="damaged">Damaged Stock (-)</option>
                <option value="expired">Expired Stock Write-off (-)</option>
              </Select>
            </div>

            <div>
              <Label>
                {adjMode === 'physical_correction'
                  ? 'Exact Physical Counted Quantity *'
                  : 'Adjustment Quantity *'}
              </Label>
              <Input
                type="number"
                min={adjMode === 'physical_correction' ? '0' : '1'}
                value={adjQty}
                onChange={(e) => setAdjQty(e.target.value)}
              />
            </div>

            <div>
              <Label>Reason / Audit Note *</Label>
              <Input
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="e.g. Broken blister pack, physical shelf recount, supplier bonus..."
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
