import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import { Layers, Plus } from 'lucide-react'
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
import { useBatches, useProducts, useSettings } from '@/hooks/useData'
import { recordStockAdjustment } from '@/services/pharmacyService'
import { formatCurrency } from '@/utils/currency'
import { daysUntilExpiry, formatDate, isExpiredDate, isExpiringSoonDate } from '@/utils/date'
import type { Batch } from '@/types'

export function BatchesPage() {
  const batches = useBatches()
  const products = useProducts()
  const settings = useSettings()
  const expiryAlertDays = settings?.inventory.expiryAlertDays ?? 90

  const [filter, setFilter] = useState<'all' | 'active' | 'soon' | 'expired' | 'depleted'>('all')
  const [addOpen, setAddOpen] = useState(false)
  const [productId, setProductId] = useState('')
  const [batchNumber, setBatchNumber] = useState('')
  const [mfgDate, setMfgDate] = useState(new Date().toISOString().slice(0, 10))
  const [expDate, setExpDate] = useState(
    new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10)
  )
  const [qty, setQty] = useState('50')
  const [unitCost, setUnitCost] = useState('')

  const physicalProducts = useMemo(() => products.filter((p) => !p.isService), [products])

  const filtered = useMemo(() => {
    return batches
      .filter((b) => {
        const exp = isExpiredDate(b.expiryDate) || b.status === 'expired'
        const soon = !exp && b.quantity > 0 && isExpiringSoonDate(b.expiryDate, expiryAlertDays)
        if (filter === 'active') return !exp && b.quantity > 0 && b.status === 'active'
        if (filter === 'soon') return soon
        if (filter === 'expired') return exp
        if (filter === 'depleted') return b.quantity <= 0
        return true
      })
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate)) // FEFO order
  }, [batches, filter, expiryAlertDays])

  const stats = useMemo(() => {
    const active = batches.filter((b) => b.quantity > 0 && !isExpiredDate(b.expiryDate) && b.status === 'active').length
    const soon = batches.filter((b) => b.quantity > 0 && !isExpiredDate(b.expiryDate) && isExpiringSoonDate(b.expiryDate, expiryAlertDays)).length
    const expired = batches.filter((b) => b.quantity > 0 && (isExpiredDate(b.expiryDate) || b.status === 'expired')).length
    return { active, soon, expired }
  }, [batches, expiryAlertDays])

  const handleAddBatch = async () => {
    const prod = physicalProducts.find((p) => p.id === (productId || physicalProducts[0]?.id))
    if (!prod) return
    if (!batchNumber.trim()) {
      toast.error('Batch number is required')
      return
    }
    try {
      await recordStockAdjustment({
        productId: prod.id,
        batchNumber: batchNumber.trim(),
        manufacturingDate: mfgDate,
        expiryDate: expDate,
        type: 'stock_in',
        quantity: Math.max(1, Number(qty) || 1),
        unitCost: unitCost ? Number(unitCost) : prod.purchasePrice,
        reason: `New FEFO batch ${batchNumber.trim()} added`,
      })
      toast.success(`Batch ${batchNumber.trim()} added for ${prod.name}`)
      setAddOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to add batch')
    }
  }

  const columns = useMemo<ColumnDef<Batch, unknown>[]>(
    () => [
      {
        accessorKey: 'productName',
        header: 'Product',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-[#202B3C]">{row.original.productName}</div>
            <div className="text-[10px] text-[#7B8494]">{row.original.sku}</div>
          </div>
        ),
      },
      {
        accessorKey: 'batchNumber',
        header: 'Batch #',
        cell: ({ row }) => <span className="font-mono font-semibold">{row.original.batchNumber}</span>,
      },
      {
        accessorKey: 'manufacturingDate',
        header: 'Mfg Date',
        cell: ({ row }) => formatDate(row.original.manufacturingDate),
      },
      {
        accessorKey: 'expiryDate',
        header: 'Expiry Date (FEFO Order)',
        cell: ({ row }) => {
          const days = daysUntilExpiry(row.original.expiryDate)
          const expired = isExpiredDate(row.original.expiryDate)
          const soon = !expired && isExpiringSoonDate(row.original.expiryDate, expiryAlertDays)
          return (
            <div>
              <div className={expired ? 'text-[#D94B4B] font-bold' : soon ? 'text-[#B87514] font-semibold' : ''}>
                {formatDate(row.original.expiryDate)}
              </div>
              <div className="text-[10px] text-[#7B8494]">
                {days === null ? '' : days < 0 ? `${Math.abs(days)}d ago` : `in ${days} days`}
              </div>
            </div>
          )
        },
      },
      {
        accessorKey: 'quantity',
        header: 'Remaining / Initial',
        cell: ({ row }) => (
          <span className="font-semibold">
            {row.original.quantity} / {row.original.initialQuantity}
          </span>
        ),
      },
      {
        accessorKey: 'purchasePrice',
        header: 'Batch Cost',
        cell: ({ row }) => formatCurrency(row.original.purchasePrice),
      },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row }) => {
          const b = row.original
          if (isExpiredDate(b.expiryDate) || b.status === 'expired') {
            return <Badge variant="solidDanger">Expired (Blocked)</Badge>
          }
          if (b.quantity <= 0) return <Badge variant="default">Depleted</Badge>
          if (isExpiringSoonDate(b.expiryDate, expiryAlertDays)) {
            return <Badge variant="warning">Expiring Soon</Badge>
          }
          return <Badge variant="success">Active FEFO</Badge>
        },
      },
    ],
    [expiryAlertDays]
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Batch & Expiry Management (FEFO)"
        subtitle="Batches are automatically dispensed First-Expired, First-Out. Expired batches are strictly blocked from POS checkout."
        breadcrumbs={[{ label: 'Inventory', to: '/inventory' }, { label: 'Batch & Expiry' }]}
        actions={
          <Button
            onClick={() => {
              setProductId(physicalProducts[0]?.id || '')
              setBatchNumber(`BTH-${Date.now().toString().slice(-4)}`)
              setAddOpen(true)
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            Add New Batch
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StatCard
          label="Active FEFO Batches"
          value={stats.active}
          icon={<Layers className="h-4 w-4" />}
          tone="success"
        />
        <StatCard
          label={`Expiring Within ${expiryAlertDays} Days`}
          value={stats.soon}
          tone="warning"
        />
        <StatCard label="Expired / Quarantined Batches" value={stats.expired} tone="danger" />
      </div>

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search by product name, SKU, or batch number..."
        toolbarRight={
          <Select
            value={filter}
            onChange={(e) => setFilter(e.target.value as typeof filter)}
            className="w-44 h-8"
          >
            <option value="all">All Batches</option>
            <option value="active">Active FEFO</option>
            <option value="soon">Expiring Soon</option>
            <option value="expired">Expired (Blocked)</option>
            <option value="depleted">Depleted (0 Qty)</option>
          </Select>
        }
      />

      <Modal
        open={addOpen}
        onOpenChange={setAddOpen}
        title="Add New Stock Batch"
        maxWidthClass="max-w-md"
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
            <Select value={productId} onChange={(e) => setProductId(e.target.value)}>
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
              <Label>Mfg Date *</Label>
              <Input type="date" value={mfgDate} onChange={(e) => setMfgDate(e.target.value)} />
            </div>
            <div>
              <Label>Expiry Date *</Label>
              <Input type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Unit Purchase Cost (BDT ৳ — optional)</Label>
            <Input
              type="number"
              step="0.01"
              min="0"
              value={unitCost}
              onChange={(e) => setUnitCost(e.target.value)}
              placeholder="Defaults to product purchase price"
            />
          </div>
        </div>
      </Modal>
    </div>
  )
}
