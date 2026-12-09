import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import { AlertTriangle, CheckCircle2, Download, Eye, Plus, Undo2 } from 'lucide-react'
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
  usePurchaseItems,
  usePurchases,
  useReturns,
  useStockMovements,
} from '@/hooks/useData'
import {
  confirmSupplierReturnCreditNote,
  processPurchaseReturn,
} from '@/services/pharmacyService'
import {
  buildDisposalRegister,
  isPurchaseReturnCreditApplied,
  type DisposalRegisterRow,
} from '@/utils/calculations'
import { formatCurrency } from '@/utils/currency'
import { formatDateTime } from '@/utils/date'
import { exportToCsv } from '@/utils/export'
import type { PaymentMethod, ReturnRecord, SupplierCreditNoteStatus } from '@/types'

export function PurchaseReturnsPage() {
  const returns = useReturns()
  const purchases = usePurchases()
  const purchaseItems = usePurchaseItems()
  const batches = useBatches()
  const stockMovements = useStockMovements()

  const [tab, setTab] = useState<'supplier_returns' | 'disposal'>('supplier_returns')

  const purchaseReturns = useMemo(
    () => returns.filter((r) => r.returnType === 'purchase_return'),
    [returns]
  )
  const returnablePurchases = useMemo(
    () =>
      purchases.filter(
        (p) =>
          (p.stockReceived || p.status === 'partial_received' || p.status === 'partial_return') &&
          p.status !== 'returned'
      ),
    [purchases]
  )

  const disposal = useMemo(
    () => buildDisposalRegister({ stockMovements, batches }),
    [stockMovements, batches]
  )

  const [createOpen, setCreateOpen] = useState(false)
  const [selectedPurchaseId, setSelectedPurchaseId] = useState('')
  const [qtyMap, setQtyMap] = useState<Record<string, number>>({})
  const [refundMethod, setRefundMethod] = useState<Exclude<PaymentMethod, 'split'>>('bank_transfer')
  const [settlementMode, setSettlementMode] = useState<'pending_credit' | 'immediate'>('pending_credit')
  const [reason, setReason] = useState('')
  const [viewing, setViewing] = useState<ReturnRecord | null>(null)

  const [confirming, setConfirming] = useState<ReturnRecord | null>(null)
  const [confirmStatus, setConfirmStatus] = useState<
    Extract<SupplierCreditNoteStatus, 'credit_note_received' | 'cash_refunded' | 'replacement_received'>
  >('credit_note_received')
  const [creditNoteNo, setCreditNoteNo] = useState('')
  const [creditNotes, setCreditNotes] = useState('')

  const selectedItems = useMemo(
    () => purchaseItems.filter((i) => i.purchaseId === selectedPurchaseId),
    [purchaseItems, selectedPurchaseId]
  )

  const openCreate = () => {
    const first = returnablePurchases[0]
    setSelectedPurchaseId(first?.id || '')
    setQtyMap({})
    setSettlementMode('pending_credit')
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
        settlementMode,
        reason: reason || 'Supplier return',
      })
      toast.success(
        settlementMode === 'pending_credit'
          ? `Return ${ret.returnNumber} dispatched — awaiting supplier credit note confirmation`
          : `Purchase return ${ret.returnNumber} credited (${formatCurrency(ret.totalAmount)})`
      )
      setCreateOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Purchase return failed')
    }
  }

  const handleConfirmCreditNote = async () => {
    if (!confirming) return
    try {
      const updated = await confirmSupplierReturnCreditNote({
        returnId: confirming.id,
        settlementStatus: confirmStatus,
        creditNoteNumber: creditNoteNo,
        notes: creditNotes,
      })
      toast.success(
        `Credit note ${updated.creditNoteNumber} confirmed — supplier due reduced by ${formatCurrency(updated.totalAmount)}`
      )
      setConfirming(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to confirm credit note')
    }
  }

  const totalReturnedValue = purchaseReturns.reduce((s, r) => s + r.totalAmount, 0)
  const pendingCreditReturns = purchaseReturns.filter((r) => !isPurchaseReturnCreditApplied(r))
  const pendingCreditValue = pendingCreditReturns.reduce((s, r) => s + r.totalAmount, 0)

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
        id: 'creditStatus',
        header: 'Credit Note Status',
        cell: ({ row }) => {
          const r = row.original
          const applied = isPurchaseReturnCreditApplied(r)
          if (!applied) {
            return <Badge variant="warning">Pending Credit Note</Badge>
          }
          const label =
            r.creditNoteStatus === 'cash_refunded'
              ? 'Cash Refunded'
              : r.creditNoteStatus === 'replacement_received'
                ? 'Replacement Received'
                : 'Credit Note Received'
          return (
            <div>
              <Badge variant="success">{label}</Badge>
              {r.creditNoteNumber && (
                <div className="text-[10px] font-mono text-[#7B8494] mt-0.5">{r.creditNoteNumber}</div>
              )}
            </div>
          )
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => {
          const r = row.original
          const applied = isPurchaseReturnCreditApplied(r)
          return (
            <div className="flex items-center gap-1">
              <Button size="icon" variant="ghost" title="View Return Details" onClick={() => setViewing(r)}>
                <Eye className="h-3.5 w-3.5" />
              </Button>
              {!applied && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setConfirming(r)
                    setConfirmStatus('credit_note_received')
                    setCreditNoteNo(`CN-${r.returnNumber}`)
                    setCreditNotes('')
                  }}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#299D50]" />
                  Confirm Credit
                </Button>
              )}
            </div>
          )
        },
      },
    ],
    []
  )

  const disposalColumns = useMemo<ColumnDef<DisposalRegisterRow, unknown>[]>(
    () => [
      {
        accessorKey: 'date',
        header: 'Date',
        cell: ({ row }) => <span className="whitespace-nowrap">{formatDateTime(row.original.date)}</span>,
      },
      {
        accessorKey: 'productName',
        header: 'Product & Batch',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-[#202B3C]">{row.original.productName}</div>
            <div className="text-[10px] text-[#7B8494]">
              {row.original.sku} • Batch {row.original.batchNumber}
              {row.original.expiryDate ? ` • Exp ${row.original.expiryDate}` : ''}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'source',
        header: 'Type',
        cell: ({ row }) => {
          const isDamaged =
            row.original.source === 'damaged_writeoff' || row.original.source === 'quarantined_batch'
          return (
            <Badge variant={isDamaged ? 'danger' : 'warning'}>
              {isDamaged ? 'DAMAGED' : 'EXPIRED'}
            </Badge>
          )
        },
      },
      {
        accessorKey: 'quantity',
        header: 'Units',
        cell: ({ row }) => <span className="font-semibold">{row.original.quantity}</span>,
      },
      {
        accessorKey: 'lossValue',
        header: 'TP Cost Loss',
        cell: ({ row }) => (
          <span className="font-bold text-[#D94B4B]">{formatCurrency(row.original.lossValue)}</span>
        ),
      },
      { accessorKey: 'reason', header: 'Reason / Reference' },
      { accessorKey: 'recordedBy', header: 'Recorded By' },
    ],
    []
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Supplier Returns & Disposal Register"
        subtitle="Dispatch supplier returns, confirm credit notes to settle supplier dues, and audit expired/damaged stock write-offs."
        breadcrumbs={[{ label: 'Purchases', to: '/purchases' }, { label: 'Purchase Returns' }]}
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                if (tab === 'supplier_returns') {
                  exportToCsv(
                    purchaseReturns.map((r) => ({
                      ReturnNo: r.returnNumber,
                      Date: formatDateTime(r.createdAt),
                      PurchaseNo: r.referenceNo,
                      Supplier: r.partyName,
                      Status: r.creditNoteStatus || 'credit_note_received',
                      CreditNoteNo: r.creditNoteNumber || '',
                      TotalBDT: r.totalAmount,
                      Reason: r.reason,
                    })),
                    'demo-pharmacy-purchase-returns.csv'
                  )
                } else {
                  exportToCsv(
                    disposal.rows.map((d) => ({
                      Date: formatDateTime(d.date),
                      Product: d.productName,
                      SKU: d.sku,
                      Batch: d.batchNumber,
                      Type: d.source,
                      Units: d.quantity,
                      UnitCostBDT: d.unitCost,
                      LossValueBDT: d.lossValue,
                      Reason: d.reason,
                    })),
                    'demo-pharmacy-disposal-register.csv'
                  )
                }
              }}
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

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <StatCard
          label="Supplier Returns"
          value={purchaseReturns.length}
          icon={<Undo2 className="h-4 w-4" />}
        />
        <StatCard
          label="Total Supplier Return Value"
          value={formatCurrency(totalReturnedValue)}
          tone="success"
        />
        <StatCard
          label="Pending Credit Notes"
          value={formatCurrency(pendingCreditValue)}
          subtext={`${pendingCreditReturns.length} awaiting confirmation`}
          tone="warning"
        />
        <StatCard
          label="Expire & Damage Loss (TP)"
          value={formatCurrency(disposal.totalLossValue)}
          subtext={`${disposal.totalUnits} units (${disposal.expiredUnits} exp / ${disposal.damagedUnits} dmg)`}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone="danger"
        />
      </div>

      <div className="flex flex-wrap gap-1.5 border-b border-[#E5EAF0] pb-2">
        <button
          type="button"
          onClick={() => setTab('supplier_returns')}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
            tab === 'supplier_returns'
              ? 'bg-[#328CC6] text-white'
              : 'bg-white border border-[#E5EAF0] text-[#202B3C] hover:bg-[#F8FAFC]'
          }`}
        >
          Supplier Returns &amp; Credit Notes ({purchaseReturns.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('disposal')}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
            tab === 'disposal'
              ? 'bg-[#328CC6] text-white'
              : 'bg-white border border-[#E5EAF0] text-[#202B3C] hover:bg-[#F8FAFC]'
          }`}
        >
          Expire &amp; Damage Disposal Register ({disposal.rows.length})
        </button>
      </div>

      {tab === 'supplier_returns' ? (
        <DataTable
          data={purchaseReturns}
          columns={columns}
          searchPlaceholder="Search returns by return #, credit note #, purchase #, or supplier..."
          emptyMessage="No purchase returns recorded yet."
        />
      ) : (
        <DataTable
          data={disposal.rows}
          columns={disposalColumns}
          searchPlaceholder="Search disposal register by product, batch, reason..."
          emptyMessage="No expired or damaged stock write-offs recorded."
        />
      )}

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
              <Label htmlFor="pr-settlement">Supplier Credit Settlement</Label>
              <Select
                id="pr-settlement"
                value={settlementMode}
                onChange={(e) => setSettlementMode(e.target.value as 'pending_credit' | 'immediate')}
              >
                <option value="pending_credit">Pending Credit Note (Confirm When Received)</option>
                <option value="immediate">Immediate Credit Applied</option>
              </Select>
            </div>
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
      <Modal
        open={Boolean(confirming)}
        onOpenChange={(o) => !o && setConfirming(null)}
        title={`Confirm Supplier Credit Note — ${confirming?.returnNumber || ''}`}
        description="Confirming applies this credit to the supplier's outstanding payable balance exactly once."
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirming(null)}>
              Cancel
            </Button>
            <Button onClick={handleConfirmCreditNote}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              Confirm &amp; Apply Credit
            </Button>
          </>
        }
      >
        {confirming && (
          <div className="space-y-3 text-xs">
            <div className="rounded border border-[#E5EAF0] bg-[#F8FAFC] p-3 flex justify-between">
              <div>
                <div className="font-semibold">{confirming.partyName}</div>
                <div className="text-[#7B8494]">PO: {confirming.referenceNo}</div>
              </div>
              <div className="font-bold text-[#299D50] text-sm">{formatCurrency(confirming.totalAmount)}</div>
            </div>
            <div>
              <Label htmlFor="cn-status">Settlement Type</Label>
              <Select
                id="cn-status"
                value={confirmStatus}
                onChange={(e) =>
                  setConfirmStatus(
                    e.target.value as Extract<
                      SupplierCreditNoteStatus,
                      'credit_note_received' | 'cash_refunded' | 'replacement_received'
                    >
                  )
                }
              >
                <option value="credit_note_received">Credit Note Received (Deduct Supplier Due)</option>
                <option value="cash_refunded">Cash / Bank Refund Received</option>
                <option value="replacement_received">Replacement Stock Credit Settled</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="cn-number">Supplier Credit Note #</Label>
              <Input
                id="cn-number"
                value={creditNoteNo}
                onChange={(e) => setCreditNoteNo(e.target.value)}
                placeholder="e.g. CN-2026-001"
              />
            </div>
            <div>
              <Label htmlFor="cn-notes">Verification Notes</Label>
              <Input
                id="cn-notes"
                value={creditNotes}
                onChange={(e) => setCreditNotes(e.target.value)}
                placeholder="Optional supplier confirmation notes"
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
