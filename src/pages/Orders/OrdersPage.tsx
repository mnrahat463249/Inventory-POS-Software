import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  Plus,
  ShoppingBag,
  Trash2,
  XCircle,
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
import { useCustomers, useOrders, usePatients, useProducts } from '@/hooks/useData'
import {
  convertOrderToSale,
  createOrder,
  updateOrderStatus,
} from '@/services/pharmacyService'
import { calculateOrderTotals, isProductDeleted } from '@/utils/calculations'
import { formatCurrency } from '@/utils/currency'
import { formatDate, formatDateTime } from '@/utils/date'
import { exportToCsv } from '@/utils/export'
import type { Order, OrderStatus, OrderType, PaymentMethod } from '@/types'

const ORDER_TYPE_LABELS: Record<OrderType, string> = {
  wholesale: 'Wholesale Order',
  institutional: 'Institutional Requisition',
  advance_prescription: 'Advance Rx Booking',
}

const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; variant: 'warning' | 'primary' | 'success' | 'danger' | 'default' }
> = {
  pending: { label: 'Pending', variant: 'warning' },
  confirmed: { label: 'Confirmed', variant: 'primary' },
  ready: { label: 'Ready for Pickup', variant: 'primary' },
  converted_to_sale: { label: 'Converted to Sale', variant: 'success' },
  cancelled: { label: 'Cancelled', variant: 'danger' },
}

interface DraftOrderLine {
  productId: string
  quantity: number
  unitPrice: number
}

export function OrdersPage() {
  const orders = useOrders()
  const customers = useCustomers()
  const patients = usePatients()
  const products = useProducts()

  const activeProducts = useMemo(
    () => products.filter((p) => !p.isService && !isProductDeleted(p) && p.status === 'active'),
    [products]
  )

  const [typeFilter, setTypeFilter] = useState<'all' | OrderType>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all')
  const [createOpen, setCreateOpen] = useState(false)
  const [viewing, setViewing] = useState<Order | null>(null)
  const [converting, setConverting] = useState<Order | null>(null)
  const [convertPayMethod, setConvertPayMethod] =
    useState<Exclude<PaymentMethod, 'split'>>('cash')
  const [convertAdditionalPaid, setConvertAdditionalPaid] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // New Order form state
  const [orderType, setOrderType] = useState<OrderType>('wholesale')
  const [customerId, setCustomerId] = useState('')
  const [patientId, setPatientId] = useState('')
  const [prescriptionRef, setPrescriptionRef] = useState('')
  const [expectedDate, setExpectedDate] = useState(
    new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10)
  )
  const [lines, setLines] = useState<DraftOrderLine[]>([])
  const [discountAmount, setDiscountAmount] = useState('0')
  const [advancePaid, setAdvancePaid] = useState('0')
  const [paymentMethod, setPaymentMethod] =
    useState<Exclude<PaymentMethod, 'split'>>('cash')
  const [notes, setNotes] = useState('')

  const openCreateModal = () => {
    const firstCust = customers.find((c) => !c.isDefaultWalkIn) ?? customers[0]
    const firstProd = activeProducts[0]
    setOrderType('wholesale')
    setCustomerId(firstCust?.id || '')
    setPatientId('')
    setPrescriptionRef('')
    setExpectedDate(new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10))
    setLines(
      firstProd
        ? [
            {
              productId: firstProd.id,
              quantity: 5,
              unitPrice: firstProd.wholesalePrice || firstProd.sellingPrice,
            },
          ]
        : []
    )
    setDiscountAmount('0')
    setAdvancePaid('0')
    setPaymentMethod('cash')
    setNotes('')
    setCreateOpen(true)
  }

  const addLine = () => {
    const firstProd = activeProducts[0]
    if (!firstProd) return
    setLines((prev) => [
      ...prev,
      {
        productId: firstProd.id,
        quantity: 1,
        unitPrice:
          orderType === 'wholesale' && firstProd.wholesalePrice > 0
            ? firstProd.wholesalePrice
            : firstProd.sellingPrice,
      },
    ])
  }

  const orderPreviewTotals = useMemo(
    () =>
      calculateOrderTotals({
        items: lines,
        discountAmount: Number(discountAmount) || 0,
        advancePaid: Number(advancePaid) || 0,
      }),
    [lines, discountAmount, advancePaid]
  )

  const handleCreateOrder = async () => {
    if (!customerId) {
      toast.error('Select a customer')
      return
    }
    if (!lines.length) {
      toast.error('Add at least one item')
      return
    }
    setSubmitting(true)
    try {
      const ord = await createOrder({
        orderType,
        customerId,
        patientId: patientId || undefined,
        prescriptionRef,
        expectedDate,
        items: lines,
        discountAmount: Number(discountAmount) || 0,
        advancePaid: Number(advancePaid) || 0,
        paymentMethod,
        notes,
      })
      toast.success(`Created order ${ord.orderNumber} (${formatCurrency(ord.grandTotal)})`)
      setCreateOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create order')
    } finally {
      setSubmitting(false)
    }
  }

  const handleStatusChange = async (order: Order, nextStatus: OrderStatus) => {
    try {
      const updated = await updateOrderStatus(order.id, nextStatus)
      toast.success(`${updated.orderNumber} marked ${ORDER_STATUS_META[nextStatus].label}`)
      if (viewing?.id === updated.id) setViewing(updated)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status update failed')
    }
  }

  const handleConvertOrder = async () => {
    if (!converting) return
    setSubmitting(true)
    try {
      const { order, sale } = await convertOrderToSale({
        orderId: converting.id,
        paymentMethod: convertPayMethod,
        additionalPaidAmount: Number(convertAdditionalPaid) || 0,
      })
      toast.success(
        `Converted ${order.orderNumber} -> Invoice ${sale.invoiceNumber} (${formatCurrency(sale.grandTotal)})`
      )
      setConverting(null)
      if (viewing?.id === order.id) setViewing(order)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to convert order to sale')
    } finally {
      setSubmitting(false)
    }
  }

  const filtered = useMemo(() => {
    return orders.filter((o) => {
      if (typeFilter !== 'all' && o.orderType !== typeFilter) return false
      if (statusFilter !== 'all' && o.status !== statusFilter) return false
      return true
    })
  }, [orders, typeFilter, statusFilter])

  const stats = useMemo(() => {
    const active = orders.filter(
      (o) => o.status === 'pending' || o.status === 'confirmed' || o.status === 'ready'
    )
    const converted = orders.filter((o) => o.status === 'converted_to_sale')
    const pipelineValue = active.reduce((s, o) => s + o.grandTotal, 0)
    const advanceHeld = active.reduce((s, o) => s + o.advancePaid, 0)
    return {
      total: orders.length,
      activeCount: active.length,
      convertedCount: converted.length,
      pipelineValue,
      advanceHeld,
    }
  }, [orders])

  const columns = useMemo<ColumnDef<Order, unknown>[]>(
    () => [
      {
        accessorKey: 'orderNumber',
        header: 'Order #',
        cell: ({ row }) => (
          <div>
            <div className="font-mono font-semibold text-[#328CC6]">
              {row.original.orderNumber}
            </div>
            {row.original.convertedInvoiceNumber && (
              <div className="text-[10px] text-[#299D50] font-semibold">
                Inv: {row.original.convertedInvoiceNumber}
              </div>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'orderType',
        header: 'Type',
        cell: ({ row }) => (
          <Badge variant="default">{ORDER_TYPE_LABELS[row.original.orderType]}</Badge>
        ),
      },
      {
        accessorKey: 'customerName',
        header: 'Customer / Patient',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-[#202B3C]">{row.original.customerName}</div>
            <div className="text-[10px] text-[#7B8494]">
              {row.original.patientName ? `Patient: ${row.original.patientName}` : row.original.customerPhone || '—'}
              {row.original.prescriptionRef ? ` • Rx: ${row.original.prescriptionRef}` : ''}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'expectedDate',
        header: 'Expected Date',
        cell: ({ row }) => formatDate(row.original.expectedDate),
      },
      {
        accessorKey: 'grandTotal',
        header: 'Order Total',
        cell: ({ row }) => (
          <div>
            <div className="font-bold">{formatCurrency(row.original.grandTotal)}</div>
            <div className="text-[10px] text-[#7B8494]">
              Adv: {formatCurrency(row.original.advancePaid)} • Bal:{' '}
              {formatCurrency(row.original.balanceDue)}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => {
          const meta = ORDER_STATUS_META[row.original.status]
          return <Badge variant={meta.variant}>{meta.label}</Badge>
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => {
          const o = row.original
          const canConvert =
            o.status === 'pending' || o.status === 'confirmed' || o.status === 'ready'
          return (
            <div className="flex items-center gap-1">
              <Button size="icon" variant="ghost" title="View Order" onClick={() => setViewing(o)}>
                <Eye className="h-3.5 w-3.5" />
              </Button>
              {o.status === 'pending' && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => handleStatusChange(o, 'confirmed')}
                >
                  Confirm
                </Button>
              )}
              {canConvert && (
                <Button
                  size="sm"
                  onClick={() => {
                    setConverting(o)
                    setConvertPayMethod(o.paymentMethod || 'cash')
                    setConvertAdditionalPaid(String(o.balanceDue))
                  }}
                >
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  Convert to Sale
                </Button>
              )}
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
        title="Orders Management"
        subtitle="Manage wholesale customer orders, institutional sales requisitions, and advance prescription bookings."
        breadcrumbs={[{ label: 'Transactions' }, { label: 'Orders' }]}
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() =>
                exportToCsv(
                  filtered.map((o) => ({
                    OrderNo: o.orderNumber,
                    Type: ORDER_TYPE_LABELS[o.orderType],
                    Customer: o.customerName,
                    ExpectedDate: o.expectedDate,
                    Items: o.itemsCount,
                    GrandTotalBDT: o.grandTotal,
                    AdvancePaidBDT: o.advancePaid,
                    BalanceDueBDT: o.balanceDue,
                    Status: o.status,
                    ConvertedInvoice: o.convertedInvoiceNumber || '',
                  })),
                  'demo-pharmacy-orders.csv'
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
            <Button onClick={openCreateModal}>
              <Plus className="h-3.5 w-3.5" />
              New Order
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <StatCard
          label="Active Open Orders"
          value={stats.activeCount}
          subtext={`${stats.total} total orders`}
          icon={<ShoppingBag className="h-4 w-4" />}
          tone="primary"
        />
        <StatCard
          label="Open Order Pipeline"
          value={formatCurrency(stats.pipelineValue)}
          tone="warning"
        />
        <StatCard
          label="Advance Deposits Held"
          value={formatCurrency(stats.advanceHeld)}
          tone="success"
        />
        <StatCard
          label="Converted to Invoices"
          value={stats.convertedCount}
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="neutral"
        />
      </div>

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search orders by order #, customer, patient, Rx ref..."
        emptyMessage="No customer or institutional orders recorded yet."
        toolbarRight={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter by order type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | OrderType)}
              className="w-44 h-8"
            >
              <option value="all">All Order Types</option>
              <option value="wholesale">Wholesale Orders</option>
              <option value="institutional">Institutional Requisitions</option>
              <option value="advance_prescription">Advance Rx Bookings</option>
            </Select>
            <Select
              aria-label="Filter by order status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | OrderStatus)}
              className="w-40 h-8"
            >
              <option value="all">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
              <option value="ready">Ready for Pickup</option>
              <option value="converted_to_sale">Converted to Sale</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </div>
        }
      />

      {/* New Order Modal */}
      <Modal
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Create New Order / Requisition"
        description="Record a wholesale order, institutional requisition, or advance prescription booking."
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreateOrder} disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Order'}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label htmlFor="ord-type">Order Type *</Label>
              <Select
                id="ord-type"
                value={orderType}
                onChange={(e) => setOrderType(e.target.value as OrderType)}
              >
                <option value="wholesale">Wholesale Customer Order</option>
                <option value="institutional">Institutional Sales Requisition</option>
                <option value="advance_prescription">Advance Prescription Booking</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="ord-customer">Customer *</Label>
              <Select
                id="ord-customer"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phone})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="ord-date">Expected Delivery / Pickup *</Label>
              <Input
                id="ord-date"
                type="date"
                value={expectedDate}
                onChange={(e) => setExpectedDate(e.target.value)}
              />
            </div>
          </div>

          {orderType === 'advance_prescription' && (
            <div className="grid grid-cols-2 gap-3 rounded-md border border-[#E5EAF0] bg-[#F8FAFC] p-2.5">
              <div>
                <Label htmlFor="ord-patient">Patient (optional)</Label>
                <Select
                  id="ord-patient"
                  value={patientId}
                  onChange={(e) => setPatientId(e.target.value)}
                >
                  <option value="">— Select Patient —</option>
                  {patients.map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.name} ({pt.patientCode})
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="ord-rx">Prescription Reference #</Label>
                <Input
                  id="ord-rx"
                  value={prescriptionRef}
                  onChange={(e) => setPrescriptionRef(e.target.value)}
                  placeholder="e.g. RX-2026-001"
                />
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="mb-0">Order Line Items *</Label>
              <Button size="sm" variant="secondary" onClick={addLine}>
                <Plus className="h-3 w-3" />
                Add Item
              </Button>
            </div>
            {lines.map((line, idx) => (
              <div
                key={idx}
                className="grid grid-cols-12 gap-2 items-center rounded border border-[#E5EAF0] p-2"
              >
                <div className="col-span-6">
                  <Select
                    value={line.productId}
                    onChange={(e) => {
                      const prod = activeProducts.find((p) => p.id === e.target.value)
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? {
                                ...l,
                                productId: e.target.value,
                                unitPrice:
                                  orderType === 'wholesale' && prod && prod.wholesalePrice > 0
                                    ? prod.wholesalePrice
                                    : prod?.sellingPrice ?? l.unitPrice,
                              }
                            : l
                        )
                      )
                    }}
                  >
                    {activeProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (Stock: {p.stock})
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="col-span-2">
                  <Input
                    type="number"
                    min="1"
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, quantity: Math.max(1, Number(e.target.value) || 1) } : l
                        )
                      )
                    }
                    aria-label="Order quantity"
                  />
                </div>
                <div className="col-span-3">
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={line.unitPrice}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, unitPrice: Math.max(0, Number(e.target.value) || 0) } : l
                        )
                      )
                    }
                    aria-label="Order unit price"
                  />
                </div>
                <div className="col-span-1 text-right">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="text-[#D94B4B]"
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    disabled={lines.length === 1}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label htmlFor="ord-disc">Discount (BDT)</Label>
              <Input
                id="ord-disc"
                type="number"
                step="0.01"
                min="0"
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="ord-adv">Advance Deposit (BDT)</Label>
              <Input
                id="ord-adv"
                type="number"
                step="0.01"
                min="0"
                value={advancePaid}
                onChange={(e) => setAdvancePaid(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="ord-method">Payment Method</Label>
              <Select
                id="ord-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as Exclude<PaymentMethod, 'split'>)}
              >
                <option value="cash">Cash</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="bkash">bKash</option>
                <option value="nagad">Nagad</option>
                <option value="card">Card</option>
              </Select>
            </div>
          </div>

          <div>
            <Label htmlFor="ord-notes">Notes</Label>
            <Input
              id="ord-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Delivery instructions or institutional PO reference"
            />
          </div>

          <div className="rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3 grid grid-cols-3 gap-2">
            <div>
              <span className="text-[#7B8494] block">Order Total</span>
              <span className="font-bold text-sm text-[#328CC6]">
                {formatCurrency(orderPreviewTotals.grandTotal)}
              </span>
            </div>
            <div>
              <span className="text-[#7B8494] block">Advance Paid</span>
              <span className="font-bold text-sm text-[#299D50]">
                {formatCurrency(orderPreviewTotals.advancePaid)}
              </span>
            </div>
            <div>
              <span className="text-[#7B8494] block">Balance on Fulfilment</span>
              <span className="font-bold text-sm text-[#D94B4B]">
                {formatCurrency(orderPreviewTotals.balanceDue)}
              </span>
            </div>
          </div>
        </div>
      </Modal>

      {/* Order Detail Modal */}
      <Modal
        open={Boolean(viewing)}
        onOpenChange={(o) => !o && setViewing(null)}
        title={`Order Details — ${viewing?.orderNumber || ''}`}
        maxWidthClass="max-w-xl"
        footer={
          viewing && (
            <>
              {(viewing.status === 'pending' || viewing.status === 'confirmed' || viewing.status === 'ready') && (
                <Button
                  variant="dangerOutline"
                  onClick={() => handleStatusChange(viewing, 'cancelled')}
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Cancel Order
                </Button>
              )}
              {viewing.status === 'confirmed' && (
                <Button
                  variant="secondary"
                  onClick={() => handleStatusChange(viewing, 'ready')}
                >
                  Mark Ready
                </Button>
              )}
              <Button onClick={() => setViewing(null)}>Close</Button>
            </>
          )
        }
      >
        {viewing && (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3 grid grid-cols-2 gap-2">
              <div>
                <div className="font-bold text-[#202B3C]">{viewing.customerName}</div>
                <div className="text-[#7B8494]">
                  {ORDER_TYPE_LABELS[viewing.orderType]} • Expected {formatDate(viewing.expectedDate)}
                </div>
                <div className="text-[#7B8494]">Created: {formatDateTime(viewing.createdAt)}</div>
              </div>
              <div className="text-right">
                <Badge variant={ORDER_STATUS_META[viewing.status].variant}>
                  {ORDER_STATUS_META[viewing.status].label}
                </Badge>
                <div className="font-extrabold text-sm mt-1">
                  {formatCurrency(viewing.grandTotal)}
                </div>
                <div className="text-[#7B8494]">
                  Advance: {formatCurrency(viewing.advancePaid)} | Bal:{' '}
                  {formatCurrency(viewing.balanceDue)}
                </div>
              </div>
            </div>

            <div className="divide-y divide-[#F1F5F9] border border-[#E5EAF0] rounded">
              {viewing.items.map((it) => (
                <div key={it.id} className="p-2.5 flex justify-between">
                  <div>
                    <div className="font-semibold">{it.productName}</div>
                    <div className="text-[10px] text-[#7B8494]">
                      {it.sku} • {it.quantity} {it.unit} × {formatCurrency(it.unitPrice)}
                    </div>
                  </div>
                  <div className="font-bold">{formatCurrency(it.lineTotal)}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      {/* Convert Order to Sale Modal */}
      <Modal
        open={Boolean(converting)}
        onOpenChange={(o) => !o && setConverting(null)}
        title={`Convert ${converting?.orderNumber || ''} to Sale Invoice`}
        description="Allocates live batches using strict FEFO and generates a finalized POS invoice."
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConverting(null)}>
              Cancel
            </Button>
            <Button onClick={handleConvertOrder} disabled={submitting}>
              <ClipboardCheck className="h-3.5 w-3.5" />
              {submitting ? 'Converting...' : 'Complete FEFO Sale'}
            </Button>
          </>
        }
      >
        {converting && (
          <div className="space-y-3 text-xs">
            <div className="rounded border border-[#E5EAF0] bg-[#F8FAFC] p-3 space-y-1">
              <div className="flex justify-between">
                <span>Order Grand Total:</span>
                <strong>{formatCurrency(converting.grandTotal)}</strong>
              </div>
              <div className="flex justify-between">
                <span>Advance Already Paid:</span>
                <strong className="text-[#299D50]">{formatCurrency(converting.advancePaid)}</strong>
              </div>
              <div className="flex justify-between border-t border-[#E5EAF0] pt-1">
                <span>Remaining Balance:</span>
                <strong className="text-[#328CC6]">{formatCurrency(converting.balanceDue)}</strong>
              </div>
            </div>
            <div>
              <Label htmlFor="conv-paid">Balance Payment Collected Now (BDT)</Label>
              <Input
                id="conv-paid"
                type="number"
                step="0.01"
                min="0"
                value={convertAdditionalPaid}
                onChange={(e) => setConvertAdditionalPaid(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="conv-method">Payment Method</Label>
              <Select
                id="conv-method"
                value={convertPayMethod}
                onChange={(e) =>
                  setConvertPayMethod(e.target.value as Exclude<PaymentMethod, 'split'>)
                }
              >
                <option value="cash">Cash</option>
                <option value="card">Card</option>
                <option value="bkash">bKash</option>
                <option value="nagad">Nagad</option>
                <option value="rocket">Rocket</option>
                <option value="bank_transfer">Bank Transfer</option>
              </Select>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
