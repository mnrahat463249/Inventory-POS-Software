import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import { Download, Eye, Plus, Undo2 } from 'lucide-react'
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
import { usePurchaseItems, usePurchases, useReturns } from '@/hooks/useData'
import { processPurchaseReturn } from '@/services/pharmacyService'
import { formatCurrency } from '@/utils/currency'
import { formatDateTime } from '@/utils/date'
import { exportToCsv } from '@/utils/export'
import type { PaymentMethod, ReturnRecord } from '@/types'

export function PurchaseReturnsPage() {
  const returns = useReturns()
  const purchases = usePurchases()
  const purchaseItems = usePurchaseItems()

  const purchaseReturns = useMemo(
    () => returns.filter((r) => r.returnType === 'purchase_return'),
    [returns]
  )
  const returnablePurchases = useMemo(
    () => purchases.filter((p) => p.stockReceived && p.status !== 'returned'),
    [purchases]
  )

  const [createOpen, setCreateOpen] = useState(false)
  const [selectedPurchaseId, setSelectedPurchaseId] = useState('')
  const [qtyMap, setQtyMap] = useState<Record<string, number>>({})
  const [refundMethod, setRefundMethod] = useState<Exclude<PaymentMethod, 'split'>>('bank_transfer')
  const [reason, setReason] = useState('')
  const [viewing, setViewing] = useState<ReturnRecord | null>(null)

  const selectedItems = useMemo(
    () => purchaseItems.filter((i) => i.purchaseId === selectedPurchaseId),
    [purchaseItems, selectedPurchaseId]
  )

  const openCreate = () => {
    const first = returnablePurchases[0]
    setSelectedPurchaseId(first?.id || '')
    setQtyMap({})
    setReason('')
    setCreateOpen(true)
  }

  const handleSubmit = async () => {
    if (!selectedPurchaseId) {
      toast.error('Select a received purchase order')
      return
    }
    const items = Object.entries(qtyMap)
      .filter(([, q]) => q > 0)
      .map(([purchaseItemId, quantity]) => ({ purchaseItemId, quantity }))
    if (!items.length) {
      toast.error('Enter return quantity for at least one line item')
      return
    }
    try {
      const ret = await processPurchaseReturn({
        purchaseId: selectedPurchaseId,
        items,
        refundMethod,
        reason: reason || 'Supplier return',
      })
      toast.success(`Purchase return ${ret.returnNumber} processed (${formatCurrency(ret.totalAmount)})`)
      setCreateOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Purchase return failed')
    }
  }

  const totalReturnedValue = purchaseReturns.reduce((s, r) => s + r.totalAmount, 0)

  const columns = useMemo<ColumnDef<ReturnRecord, unknown>[]>(
    () => [
      {
        accessorKey: 'returnNumber',
        header: 'Return #',
        cell: ({ row }) => (
          <span className="font-semibold text-[#328CC6]">{row.original.returnNumber}</span>
        ),
      },
      {
        accessorKey: 'createdAt',
        header: 'Date',
        cell: ({ row }) => <span className="whitespace-nowrap">{formatDateTime(row.original.createdAt)}</span>,
      },
      { accessorKey: 'referenceNo', header: 'Purchase #' },
      { accessorKey: 'partyName', header: 'Supplier' },
      {
        id: 'itemsCount',
        header: 'Returned Units',
        cell: ({ row }) => row.original.items.reduce((s, i) => s + i.quantity, 0),
      },
      {
        accessorKey: 'totalAmount',
        header: 'Credit / Refund',
        cell: ({ row }) => (
          <span className="font-bold text-[#299D50]">{formatCurrency(row.original.totalAmount)}</span>
        ),
      },
      {
        accessorKey: 'refundMethod',
        header: 'Method',
        cell: ({ row }) => (
          <Badge variant="default">{row.original.refundMethod.replace('_', ' ').toUpperCase()}</Badge>
        ),
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => (
          <Button size="icon" variant="ghost" title="View Return Details" onClick={() => setViewing(row.original)}>
            <Eye className="h-3.5 w-3.5" />
          </Button>
        ),
      },
    ],
    []
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Purchase Returns"
        subtitle="Track stock returned to pharmaceutical suppliers, deduct batches safely, and adjust supplier payable dues."
        breadcrumbs={[{ label: 'Purchases', to: '/purchases' }, { label: 'Purchase Returns' }]}
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() =>
                exportToCsv(
                  purchaseReturns.map((r) => ({
                    ReturnNo: r.returnNumber,
                    Date: formatDateTime(r.createdAt),
                    PurchaseNo: r.referenceNo,
                    Supplier: r.partyName,
                    TotalBDT: r.totalAmount,
                    Reason: r.reason,
                  })),
                  'demo-pharmacy-purchase-returns.csv'
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
            <Button onClick={openCreate} disabled={returnablePurchases.length === 0}>
              <Plus className="h-3.5 w-3.5" />
              New Purchase Return
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StatCard
          label="Purchase Returns"
          value={purchaseReturns.length}
          icon={<Undo2 className="h-4 w-4" />}
        />
        <StatCard
          label="Total Supplier Credit"
          value={formatCurrency(totalReturnedValue)}
          tone="success"
        />
        <StatCard label="Eligible Received Purchases" value={returnablePurchases.length} tone="primary" />
      </div>

      <DataTable
        data={purchaseReturns}
        columns={columns}
        searchPlaceholder="Search returns by return #, purchase #, or supplier..."
        emptyMessage="No purchase returns recorded yet."
      />

      <Modal
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Create Supplier Purchase Return"
        maxWidthClass="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={handleSubmit}>
              Process Purchase Return
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <Label htmlFor="pr-select">Select Received Purchase Order *</Label>
            <Select
              id="pr-select"
              value={selectedPurchaseId}
              onChange={(e) => {
                setSelectedPurchaseId(e.target.value)
                setQtyMap({})
              }}
            >
              {returnablePurchases.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.purchaseNumber} — {p.supplierName} ({formatCurrency(p.grandTotal)})
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-2">
            {selectedItems.map((item) => {
              const max = item.quantity - item.returnedQuantity
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded border border-[#E5EAF0] p-2.5"
                >
                  <div>
                    <div className="font-semibold">{item.productName}</div>
                    <div className="text-[11px] text-[#7B8494]">
                      Batch {item.batchNumber} • Returnable: {max} • Cost: {formatCurrency(item.unitCost)}
                    </div>
                  </div>
                  <Input
                    type="number"
                    min="0"
                    max={max}
                    value={qtyMap[item.id] ?? 0}
                    onChange={(e) =>
                      setQtyMap((prev) => ({
                        ...prev,
                        [item.id]: Math.min(max, Math.max(0, Number(e.target.value) || 0)),
                      }))
                    }
                    className="w-20 text-right"
                  />
                </div>
              )
            })}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="pr-method">Credit / Refund Method</Label>
              <Select
                id="pr-method"
                value={refundMethod}
                onChange={(e) => setRefundMethod(e.target.value as Exclude<PaymentMethod, 'split'>)}
              >
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cash">Cash</option>
                <option value="bkash">bKash</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="pr-reason">Reason</Label>
              <Input
                id="pr-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Damaged / near expiry return"
              />
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(viewing)}
        onOpenChange={(o) => !o && setViewing(null)}
        title={`Purchase Return — ${viewing?.returnNumber || ''}`}
        maxWidthClass="max-w-lg"
      >
        {viewing && (
          <div className="space-y-3 text-xs">
            <div className="rounded border border-[#E5EAF0] bg-[#F8FAFC] p-3 flex justify-between">
              <div>
                <div className="font-semibold">{viewing.partyName}</div>
                <div className="text-[#7B8494]">Ref: {viewing.referenceNo} • {viewing.reason}</div>
              </div>
              <div className="font-bold text-[#299D50] text-sm">{formatCurrency(viewing.totalAmount)}</div>
            </div>
            <div className="divide-y divide-[#F1F5F9] border border-[#E5EAF0] rounded">
              {viewing.items.map((it, idx) => (
                <div key={idx} className="p-2 flex justify-between">
                  <div>
                    <div className="font-medium">{it.productName}</div>
                    <div className="text-[10px] text-[#7B8494]">Batch {it.batchNumber || '—'} • Qty {it.quantity}</div>
                  </div>
                  <span className="font-semibold">{formatCurrency(it.lineTotal)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
