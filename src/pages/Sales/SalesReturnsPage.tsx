import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import { Download, Eye, Plus, RotateCcw } from 'lucide-react'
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
import { useReturns, useSaleItems, useSales } from '@/hooks/useData'
import { processSaleReturn } from '@/services/pharmacyService'
import { formatCurrency } from '@/utils/currency'
import { formatDateTime } from '@/utils/date'
import { exportToCsv } from '@/utils/export'
import type { PaymentMethod, ReturnRecord } from '@/types'

export function SalesReturnsPage() {
  const returns = useReturns()
  const sales = useSales()
  const saleItems = useSaleItems()

  const salesReturns = useMemo(
    () => returns.filter((r) => r.returnType === 'sale_return'),
    [returns]
  )
  const returnableSales = useMemo(
    () => sales.filter((s) => s.status !== 'returned'),
    [sales]
  )

  const [createOpen, setCreateOpen] = useState(false)
  const [selectedSaleId, setSelectedSaleId] = useState('')
  const [qtyMap, setQtyMap] = useState<Record<string, number>>({})
  const [refundMethod, setRefundMethod] = useState<Exclude<PaymentMethod, 'split'>>('cash')
  const [reason, setReason] = useState('')
  const [viewing, setViewing] = useState<ReturnRecord | null>(null)

  const selectedItems = useMemo(
    () => saleItems.filter((i) => i.saleId === selectedSaleId),
    [saleItems, selectedSaleId]
  )

  const openCreate = () => {
    setSelectedSaleId(returnableSales[0]?.id || '')
    setQtyMap({})
    setReason('')
    setCreateOpen(true)
  }

  const handleSubmit = async () => {
    if (!selectedSaleId) {
      toast.error('Select an invoice to return')
      return
    }
    const items = Object.entries(qtyMap)
      .filter(([, q]) => q > 0)
      .map(([saleItemId, quantity]) => ({ saleItemId, quantity }))
    if (!items.length) {
      toast.error('Enter return quantity for at least one medicine')
      return
    }
    try {
      const ret = await processSaleReturn({
        saleId: selectedSaleId,
        items,
        refundMethod,
        reason: reason || 'Customer sales return',
      })
      toast.success(`Sales return ${ret.returnNumber} processed (${formatCurrency(ret.totalAmount)})`)
      setCreateOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sales return failed')
    }
  }

  const totalRefunded = salesReturns.reduce((s, r) => s + r.totalAmount, 0)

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
      { accessorKey: 'referenceNo', header: 'Invoice #' },
      { accessorKey: 'partyName', header: 'Customer' },
      {
        id: 'units',
        header: 'Units Returned',
        cell: ({ row }) => row.original.items.reduce((s, i) => s + i.quantity, 0),
      },
      {
        accessorKey: 'totalAmount',
        header: 'Refund (BDT)',
        cell: ({ row }) => (
          <span className="font-bold text-[#D94B4B]">{formatCurrency(row.original.totalAmount)}</span>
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
        title="Sales Returns & Refunds"
        subtitle="Manage customer medicine returns, automatically restore stock to original FEFO batches, and track BDT refunds."
        breadcrumbs={[{ label: 'Sales History', to: '/sales' }, { label: 'Sales Returns' }]}
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() =>
                exportToCsv(
                  salesReturns.map((r) => ({
                    ReturnNo: r.returnNumber,
                    Date: formatDateTime(r.createdAt),
                    Invoice: r.referenceNo,
                    Customer: r.partyName,
                    RefundBDT: r.totalAmount,
                    Method: r.refundMethod,
                    Reason: r.reason,
                  })),
                  'demo-pharmacy-sales-returns.csv'
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
            <Button onClick={openCreate} disabled={returnableSales.length === 0}>
              <Plus className="h-3.5 w-3.5" />
              New Sales Return
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StatCard
          label="Total Returns"
          value={salesReturns.length}
          icon={<RotateCcw className="h-4 w-4" />}
        />
        <StatCard label="Total Refunded (BDT)" value={formatCurrency(totalRefunded)} tone="danger" />
        <StatCard label="Returnable Invoices" value={returnableSales.length} tone="primary" />
      </div>

      <DataTable
        data={salesReturns}
        columns={columns}
        searchPlaceholder="Search returns by return #, invoice #, or customer..."
        emptyMessage="No sales returns recorded yet."
      />

      <Modal
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Process Customer Sales Return"
        maxWidthClass="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={handleSubmit}>
              Confirm Return &amp; Refund
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <Label htmlFor="sr-select">Select Sales Invoice *</Label>
            <Select
              id="sr-select"
              value={selectedSaleId}
              onChange={(e) => {
                setSelectedSaleId(e.target.value)
                setQtyMap({})
              }}
            >
              {returnableSales.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.invoiceNumber} — {s.customerName} ({formatCurrency(s.grandTotal)})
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
                      Returnable: {max} {item.unit} • Unit Price: {formatCurrency(item.unitPrice)}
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
              <Label htmlFor="sr-method">Refund Method</Label>
              <Select
                id="sr-method"
                value={refundMethod}
                onChange={(e) => setRefundMethod(e.target.value as Exclude<PaymentMethod, 'split'>)}
              >
                <option value="cash">Cash</option>
                <option value="bkash">bKash</option>
                <option value="nagad">Nagad</option>
                <option value="card">Card</option>
                <option value="bank_transfer">Bank Transfer</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="sr-reason">Reason</Label>
              <Input
                id="sr-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Unused strip / doctor changed medicine"
              />
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(viewing)}
        onOpenChange={(o) => !o && setViewing(null)}
        title={`Sales Return — ${viewing?.returnNumber || ''}`}
        maxWidthClass="max-w-lg"
      >
        {viewing && (
          <div className="space-y-3 text-xs">
            <div className="rounded border border-[#E5EAF0] bg-[#F8FAFC] p-3 flex justify-between">
              <div>
                <div className="font-semibold">{viewing.partyName}</div>
                <div className="text-[#7B8494]">Invoice: {viewing.referenceNo} • {viewing.reason}</div>
              </div>
              <div className="font-bold text-[#D94B4B] text-sm">{formatCurrency(viewing.totalAmount)}</div>
            </div>
            <div className="divide-y divide-[#F1F5F9] border border-[#E5EAF0] rounded">
              {viewing.items.map((it, idx) => (
                <div key={idx} className="p-2 flex justify-between">
                  <div>
                    <div className="font-medium">{it.productName}</div>
                    <div className="text-[10px] text-[#7B8494]">Qty returned: {it.quantity}</div>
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
