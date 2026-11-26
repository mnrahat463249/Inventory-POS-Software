import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import { Download, Eye, Printer, ReceiptText, RotateCcw } from 'lucide-react'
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
import { useSaleItems, useSales, useSettings } from '@/hooks/useData'
import { processSaleReturn } from '@/services/pharmacyService'
import { formatCurrency } from '@/utils/currency'
import { formatDateTime } from '@/utils/date'
import { exportToCsv } from '@/utils/export'
import { printA4Invoice, printThermalReceipt80mm } from '@/utils/printTemplates'
import type { PaymentMethod, Sale } from '@/types'

export function SalesPage() {
  const sales = useSales()
  const allSaleItems = useSaleItems()
  const settings = useSettings()

  const [statusFilter, setStatusFilter] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [viewing, setViewing] = useState<Sale | null>(null)
  const [returning, setReturning] = useState<Sale | null>(null)
  const [returnQtyMap, setReturnQtyMap] = useState<Record<string, number>>({})
  const [refundMethod, setRefundMethod] = useState<Exclude<PaymentMethod, 'split'>>('cash')
  const [returnReason, setReturnReason] = useState('')

  const filtered = useMemo(() => {
    return sales.filter((s) => {
      if (statusFilter !== 'all' && s.paymentStatus !== statusFilter) return false
      const dateStr = s.createdAt.slice(0, 10)
      if (dateFrom && dateStr < dateFrom) return false
      if (dateTo && dateStr > dateTo) return false
      return true
    })
  }, [sales, statusFilter, dateFrom, dateTo])

  const stats = useMemo(() => {
    const gross = filtered.reduce((s, x) => s + x.grandTotal, 0)
    const collected = filtered.reduce((s, x) => s + x.paidAmount, 0)
    const due = filtered.reduce((s, x) => s + x.dueAmount, 0)
    const returnsCount = filtered.filter((x) => x.status !== 'completed').length
    return { gross, collected, due, returnsCount }
  }, [filtered])

  const viewingItems = useMemo(
    () => (viewing ? allSaleItems.filter((i) => i.saleId === viewing.id) : []),
    [viewing, allSaleItems]
  )
  const returningItems = useMemo(
    () => (returning ? allSaleItems.filter((i) => i.saleId === returning.id) : []),
    [returning, allSaleItems]
  )

  const handleReturnSubmit = async () => {
    if (!returning) return
    const items = Object.entries(returnQtyMap)
      .filter(([, q]) => q > 0)
      .map(([saleItemId, quantity]) => ({ saleItemId, quantity }))
    if (!items.length) {
      toast.error('Select at least one return quantity')
      return
    }
    try {
      const ret = await processSaleReturn({
        saleId: returning.id,
        items,
        refundMethod,
        reason: returnReason || 'Customer return',
      })
      toast.success(`Return ${ret.returnNumber} processed (${formatCurrency(ret.totalAmount)})`)
      setReturning(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Return failed')
    }
  }

  const columns = useMemo<ColumnDef<Sale, unknown>[]>(
    () => [
      {
        accessorKey: 'invoiceNumber',
        header: 'Invoice #',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-[#328CC6]">{row.original.invoiceNumber}</div>
            {row.original.prescriptionRef && (
              <div className="text-[10px] text-[#7B8494]">Rx: {row.original.prescriptionRef}</div>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'createdAt',
        header: 'Date & Time',
        cell: ({ row }) => <span className="whitespace-nowrap">{formatDateTime(row.original.createdAt)}</span>,
      },
      {
        accessorKey: 'customerName',
        header: 'Customer / Patient',
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-[#202B3C]">{row.original.customerName}</div>
            {row.original.patientName && (
              <div className="text-[10.5px] text-[#328CC6] font-medium">
                Patient: {row.original.patientName}
              </div>
            )}
            {row.original.doctorName && (
              <div className="text-[10px] text-[#7B8494]">{row.original.doctorName}</div>
            )}
          </div>
        ),
      },
      { accessorKey: 'itemsCount', header: 'Items' },
      {
        accessorKey: 'grandTotal',
        header: 'Grand Total',
        cell: ({ row }) => (
          <span className="font-bold text-[#202B3C]">{formatCurrency(row.original.grandTotal)}</span>
        ),
      },
      {
        accessorKey: 'paymentMethod',
        header: 'Method',
        cell: ({ row }) => (
          <Badge variant="default">{row.original.paymentMethod.replace('_', ' ').toUpperCase()}</Badge>
        ),
      },
      {
        accessorKey: 'paymentStatus',
        header: 'Status',
        cell: ({ row }) => {
          const st = row.original.paymentStatus
          const variant =
            st === 'paid' ? 'success' : st === 'partial' ? 'warning' : st === 'refunded' ? 'primary' : 'danger'
          return (
            <div className="flex flex-col gap-0.5">
              <Badge variant={variant}>{st.toUpperCase()}</Badge>
              {row.original.dueAmount > 0 && (
                <span className="text-[10px] text-[#D94B4B] font-semibold">
                  Due {formatCurrency(row.original.dueAmount)}
                </span>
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
          const sale = row.original
          const items = allSaleItems.filter((i) => i.saleId === sale.id)
          return (
            <div className="flex items-center gap-1">
              <Button size="icon" variant="ghost" title="Invoice Details" onClick={() => setViewing(sale)}>
                <Eye className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                title="Print A4 Invoice"
                onClick={() => printA4Invoice(sale, items, settings)}
              >
                <Printer className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                title="Print 80mm Thermal Receipt"
                onClick={() => printThermalReceipt80mm(sale, items, settings)}
              >
                <ReceiptText className="h-3.5 w-3.5" />
              </Button>
              {sale.status !== 'returned' && (
                <Button
                  size="icon"
                  variant="ghost"
                  title="Process Sales Return / Refund"
                  onClick={() => {
                    setReturning(sale)
                    setReturnQtyMap({})
                    setReturnReason('')
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          )
        },
      },
    ],
    [allSaleItems, settings]
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Sales History & Invoices"
        subtitle="Inspect completed invoices with customer/patient details, print A4 or 80mm receipts, and process returns & refunds."
        breadcrumbs={[{ label: 'Transactions' }, { label: 'Sales History' }]}
        actions={
          <Button
            variant="secondary"
            onClick={() =>
              exportToCsv(
                filtered.map((s) => ({
                  Invoice: s.invoiceNumber,
                  Date: formatDateTime(s.createdAt),
                  Customer: s.customerName,
                  Items: s.itemsCount,
                  SubtotalBDT: s.subtotal,
                  DiscountBDT: s.discountAmount,
                  VatBDT: s.vatAmount,
                  GrandTotalBDT: s.grandTotal,
                  PaidBDT: s.paidAmount,
                  DueBDT: s.dueAmount,
                  Method: s.paymentMethod,
                  Status: s.paymentStatus,
                })),
                'demo-pharmacy-sales.csv'
              )
            }
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Total Sales Value" value={formatCurrency(stats.gross)} />
        <StatCard label="Collected Amount" value={formatCurrency(stats.collected)} tone="success" />
        <StatCard label="Receivable Due" value={formatCurrency(stats.due)} tone="danger" />
        <StatCard label="Returned Invoices" value={stats.returnsCount} tone="warning" />
      </div>

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search invoice #, customer, patient, or doctor..."
        toolbarRight={
          <>
            <Input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-36 h-8"
              title="From date"
            />
            <Input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-36 h-8"
              title="To date"
            />
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-32 h-8"
            >
              <option value="all">All Status</option>
              <option value="paid">Paid</option>
              <option value="partial">Partial</option>
              <option value="due">Due</option>
              <option value="refunded">Refunded</option>
            </Select>
          </>
        }
      />

      {/* Invoice Details Modal */}
      <Modal
        open={Boolean(viewing)}
        onOpenChange={(o) => !o && setViewing(null)}
        title={`Invoice Details — ${viewing?.invoiceNumber || ''}`}
        maxWidthClass="max-w-2xl"
        footer={
          viewing && (
            <>
              <Button
                variant="secondary"
                onClick={() => printA4Invoice(viewing, viewingItems, settings)}
              >
                <Printer className="h-3.5 w-3.5" /> Print A4 Invoice
              </Button>
              <Button onClick={() => printThermalReceipt80mm(viewing, viewingItems, settings)}>
                <ReceiptText className="h-3.5 w-3.5" /> Print 80mm Receipt
              </Button>
            </>
          )
        }
      >
        {viewing && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3">
              <div>
                <span className="text-[#7B8494] block">Customer</span>
                <span className="font-semibold">{viewing.customerName}</span>
                {viewing.patientName && (
                  <span className="block text-[10.5px] text-[#328CC6] font-medium">
                    Patient: {viewing.patientName}
                  </span>
                )}
              </div>
              <div>
                <span className="text-[#7B8494] block">Date</span>
                <span className="font-semibold">{formatDateTime(viewing.createdAt)}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Cashier</span>
                <span className="font-semibold">{viewing.cashierName}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Payment</span>
                <span className="font-semibold uppercase">
                  {viewing.paymentMethod.replace('_', ' ')} ({viewing.paymentStatus})
                </span>
              </div>
            </div>

            <table className="w-full text-left text-xs border border-[#E5EAF0]">
              <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                <tr>
                  <th className="p-2">Medicine</th>
                  <th className="p-2">FEFO Batch</th>
                  <th className="p-2 text-right">Qty</th>
                  <th className="p-2 text-right">Unit Price</th>
                  <th className="p-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {viewingItems.map((i) => (
                  <tr key={i.id}>
                    <td className="p-2 font-medium">{i.productName}</td>
                    <td className="p-2 font-mono text-[11px]">
                      {i.batchAllocations.map((b) => `${b.batchNumber} (${b.quantity})`).join(', ')}
                    </td>
                    <td className="p-2 text-right">
                      {i.quantity} {i.unit}
                      {i.returnedQuantity > 0 && (
                        <span className="text-[#D94B4B] ml-1">(-{i.returnedQuantity})</span>
                      )}
                    </td>
                    <td className="p-2 text-right">{formatCurrency(i.unitPrice)}</td>
                    <td className="p-2 text-right font-semibold">{formatCurrency(i.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="flex justify-end">
              <div className="w-64 space-y-1">
                <div className="flex justify-between">
                  <span className="text-[#7B8494]">Subtotal</span>
                  <span>{formatCurrency(viewing.subtotal)}</span>
                </div>
                {viewing.discountAmount > 0 && (
                  <div className="flex justify-between text-[#299D50]">
                    <span>Discount</span>
                    <span>-{formatCurrency(viewing.discountAmount)}</span>
                  </div>
                )}
                {viewing.insuranceAmount > 0 && (
                  <div className="flex justify-between text-[#328CC6]">
                    <span>Insurance</span>
                    <span>-{formatCurrency(viewing.insuranceAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-[#7B8494]">VAT ({viewing.vatRate}%)</span>
                  <span>{formatCurrency(viewing.vatAmount)}</span>
                </div>
                {viewing.deliveryCharge > 0 && (
                  <div className="flex justify-between">
                    <span className="text-[#7B8494]">Delivery</span>
                    <span>{formatCurrency(viewing.deliveryCharge)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-sm pt-1.5 border-t border-[#E5EAF0]">
                  <span>Grand Total</span>
                  <span className="text-[#328CC6]">{formatCurrency(viewing.grandTotal)}</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Sales Return & Refund Modal */}
      <Modal
        open={Boolean(returning)}
        onOpenChange={(o) => !o && setReturning(null)}
        title={`Sales Return & Refund — ${returning?.invoiceNumber || ''}`}
        description="Returned items are restored to their FEFO batch and a refund record is created in BDT."
        maxWidthClass="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setReturning(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={handleReturnSubmit}>
              Process Return &amp; Refund
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          {returningItems.map((item) => {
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
                  value={returnQtyMap[item.id] ?? 0}
                  onChange={(e) =>
                    setReturnQtyMap((prev) => ({
                      ...prev,
                      [item.id]: Math.min(max, Math.max(0, Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-20 text-right"
                />
              </div>
            )
          })}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <Label>Refund Method</Label>
              <Select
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
              <Label>Reason</Label>
              <Input
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                placeholder="Doctor changed dosage / unused"
              />
            </div>
          </div>
        </div>
      </Modal>
    </div>
  )
}
