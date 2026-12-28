import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Eye,
  FileCheck2,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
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
  useGoodsReceivedNotes,
  useProducts,
  usePurchaseItems,
  usePurchases,
  useSettings,
  useSuppliers,
} from '@/hooks/useData'
import {
  confirmDraftPurchaseOrder,
  createGoodsReceivedNote,
  createPurchase,
  processPurchaseReturn,
} from '@/services/pharmacyService'
import {
  getPurchaseItemProgress,
  getPurchaseReceivingSummary,
  roundBdt,
  toLocalDateKey,
} from '@/utils/calculations'
import { formatCurrency, roundMoney } from '@/utils/currency'
import { formatDate, formatDateTime } from '@/utils/date'
import { printGrnVoucher } from '@/utils/printTemplates'
import type { GoodsReceivedNote, PaymentMethod, Purchase } from '@/types'

interface DraftPurchaseLine {
  productId: string
  batchNumber: string
  manufacturingDate: string
  expiryDate: string
  quantity: number
  unitCost: number
  sellingPrice: number
}

interface DraftGrnLineState {
  purchaseItemId: string
  productName: string
  sku: string
  ordered: number
  received: number
  damaged: number
  outstanding: number
  acceptedQuantity: number
  damagedQuantity: number
  batchNumber: string
  manufacturingDate: string
  expiryDate: string
  unitCost: number
  sellingPrice: number
}

export function PurchasesPage() {
  const purchases = usePurchases()
  const allPurchaseItems = usePurchaseItems()
  const allGrns = useGoodsReceivedNotes()
  const suppliers = useSuppliers()
  const products = useProducts()
  const settings = useSettings()

  const physicalProducts = useMemo(() => products.filter((p) => !p.isService), [products])
  const today = toLocalDateKey(new Date().toISOString())
  const nextYear = toLocalDateKey(new Date(Date.now() + 365 * 86400000).toISOString())

  const [activeTab, setActiveTab] = useState<'orders' | 'grns'>('orders')
  const [createOpen, setCreateOpen] = useState(false)
  const [supplierId, setSupplierId] = useState('')
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('')
  const [purchaseDate, setPurchaseDate] = useState(today)
  const [lines, setLines] = useState<DraftPurchaseLine[]>([])
  const [discountAmount, setDiscountAmount] = useState('0')
  const [vatAmount, setVatAmount] = useState('0')
  const [shippingCost, setShippingCost] = useState('0')
  const [paidAmount, setPaidAmount] = useState('0')
  const [paymentMethod, setPaymentMethod] =
    useState<Exclude<PaymentMethod, 'split'>>('bank_transfer')
  const [receiveImmediately, setReceiveImmediately] = useState(true)
  const [initialPoStatus, setInitialPoStatus] = useState<'ordered' | 'draft'>('ordered')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  const [viewing, setViewing] = useState<Purchase | null>(null)
  const [returning, setReturning] = useState<Purchase | null>(null)
  const [returnQtyMap, setReturnQtyMap] = useState<Record<string, number>>({})
  const [returnReason, setReturnReason] = useState('')
  const [returnMethod, setReturnMethod] = useState<Exclude<PaymentMethod, 'split'>>('cash')

  // Partial GRN Receiving Modal state
  const [grnTargetPo, setGrnTargetPo] = useState<Purchase | null>(null)
  const [grnLines, setGrnLines] = useState<DraftGrnLineState[]>([])
  const [grnDate, setGrnDate] = useState(today)
  const [grnSupInv, setGrnSupInv] = useState('')
  const [grnNotes, setGrnNotes] = useState('')
  const [grnIdempotencyKey, setGrnIdempotencyKey] = useState('')
  const [savingGrn, setSavingGrn] = useState(false)
  const [completedGrn, setCompletedGrn] = useState<GoodsReceivedNote | null>(null)

  const openCreateModal = () => {
    const firstProd = physicalProducts[0]
    setSupplierId(suppliers[0]?.id || '')
    setSupplierInvoiceNo(`SUP-${Date.now().toString().slice(-5)}`)
    setPurchaseDate(today)
    setLines(
      firstProd
        ? [
            {
              productId: firstProd.id,
              batchNumber: `BTH-${Date.now().toString().slice(-4)}`,
              manufacturingDate: today,
              expiryDate: nextYear,
              quantity: 20,
              unitCost: firstProd.purchasePrice,
              sellingPrice: firstProd.sellingPrice,
            },
          ]
        : []
    )
    setDiscountAmount('0')
    setVatAmount('0')
    setShippingCost('0')
    setPaidAmount('0')
    setReceiveImmediately(true)
    setNotes('')
    setCreateOpen(true)
  }

  const addLine = () => {
    const p = physicalProducts[0]
    if (!p) return
    setLines((prev) => [
      ...prev,
      {
        productId: p.id,
        batchNumber: `BTH-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        manufacturingDate: today,
        expiryDate: nextYear,
        quantity: 10,
        unitCost: p.purchasePrice,
        sellingPrice: p.sellingPrice,
      },
    ])
  }

  const lineSubtotal = roundMoney(lines.reduce((s, l) => s + l.quantity * l.unitCost, 0))
  const draftGrandTotal = roundMoney(
    Math.max(
      0,
      lineSubtotal -
        (Number(discountAmount) || 0) +
        (Number(vatAmount) || 0) +
        (Number(shippingCost) || 0)
    )
  )
  const draftDue = roundMoney(Math.max(0, draftGrandTotal - (Number(paidAmount) || 0)))

  const handleSavePurchase = async () => {
    if (!supplierId) {
      toast.error('Select a supplier')
      return
    }
    if (!lines.length) {
      toast.error('Add at least one medicine line')
      return
    }
    setSaving(true)
    try {
      const created = await createPurchase({
        supplierId,
        supplierInvoiceNo,
        purchaseDate,
        items: lines,
        discountAmount: Number(discountAmount) || 0,
        vatAmount: Number(vatAmount) || 0,
        shippingCost: Number(shippingCost) || 0,
        paidAmount: Number(paidAmount) || 0,
        paymentMethod,
        receiveImmediately,
        initialStatus: initialPoStatus,
        notes,
      })
      toast.success(
        receiveImmediately
          ? `Purchase ${created.purchaseNumber} saved and inventory received`
          : `Purchase ${created.purchaseNumber} created (pending receipt)`
      )
      setCreateOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create purchase')
    } finally {
      setSaving(false)
    }
  }

  const openGrnModal = (purchase: Purchase) => {
    const items = allPurchaseItems.filter((i) => i.purchaseId === purchase.id)
    const draftLines: DraftGrnLineState[] = items.map((pi) => {
      const prog = getPurchaseItemProgress(purchase, pi)
      return {
        purchaseItemId: pi.id,
        productName: pi.productName,
        sku: pi.sku,
        ordered: prog.ordered,
        received: prog.received,
        damaged: prog.damaged,
        outstanding: prog.outstanding,
        acceptedQuantity: prog.outstanding,
        damagedQuantity: 0,
        batchNumber: pi.batchNumber,
        manufacturingDate: pi.manufacturingDate,
        expiryDate: pi.expiryDate,
        unitCost: pi.unitCost,
        sellingPrice: pi.sellingPrice,
      }
    })
    setGrnTargetPo(purchase)
    setGrnLines(draftLines)
    setGrnDate(today)
    setGrnSupInv(purchase.supplierInvoiceNo)
    setGrnNotes('')
    setGrnIdempotencyKey(`grn-${purchase.id}-${Date.now()}`)
    setCompletedGrn(null)
  }

  const handleSubmitGrn = async () => {
    if (!grnTargetPo) return
    setSavingGrn(true)
    try {
      const grn = await createGoodsReceivedNote({
        purchaseId: grnTargetPo.id,
        receivedDate: grnDate,
        supplierInvoiceNo: grnSupInv,
        lines: grnLines.map((l) => ({
          purchaseItemId: l.purchaseItemId,
          acceptedQuantity: l.acceptedQuantity,
          damagedQuantity: l.damagedQuantity,
          batchNumber: l.batchNumber,
          manufacturingDate: l.manufacturingDate,
          expiryDate: l.expiryDate,
          unitCost: l.unitCost,
          sellingPrice: l.sellingPrice,
        })),
        notes: grnNotes,
        idempotencyKey: grnIdempotencyKey,
      })
      setCompletedGrn(grn)
      toast.success(`Recorded ${grn.grnNumber} (Accepted: ${grn.totalAcceptedUnits}, Damaged: ${grn.totalDamagedUnits})`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to record GRN')
    } finally {
      setSavingGrn(false)
    }
  }

  const handleConfirmDraft = async (purchase: Purchase) => {
    try {
      await confirmDraftPurchaseOrder(purchase.id)
      toast.success(`Purchase Order ${purchase.purchaseNumber} confirmed as Ordered`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to confirm draft PO')
    }
  }

  const handleProcessReturn = async () => {
    if (!returning) return
    const items = Object.entries(returnQtyMap)
      .filter(([, q]) => q > 0)
      .map(([purchaseItemId, quantity]) => ({ purchaseItemId, quantity }))
    if (!items.length) {
      toast.error('Enter return quantity for at least one item')
      return
    }
    try {
      const ret = await processPurchaseReturn({
        purchaseId: returning.id,
        items,
        refundMethod: returnMethod,
        reason: returnReason || 'Supplier return',
      })
      toast.success(`Purchase return ${ret.returnNumber} processed`)
      setReturning(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Purchase return failed')
    }
  }

  const stats = useMemo(() => {
    const total = purchases.reduce((s, p) => s + p.grandTotal, 0)
    const paid = purchases.reduce((s, p) => s + p.paidAmount, 0)
    const due = purchases.reduce((s, p) => s + p.dueAmount, 0)
    const pending = purchases.filter((p) => !p.stockReceived).length
    return { total, paid, due, pending }
  }, [purchases])

  const purchaseItemsByPoId = useMemo(() => {
    const map = new Map<string, typeof allPurchaseItems>()
    for (const item of allPurchaseItems) {
      const arr = map.get(item.purchaseId) || []
      arr.push(item)
      map.set(item.purchaseId, arr)
    }
    return map
  }, [allPurchaseItems])

  const columns = useMemo<ColumnDef<Purchase, unknown>[]>(
    () => [
      {
        accessorKey: 'purchaseNumber',
        header: 'Purchase #',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-[#328CC6]">{row.original.purchaseNumber}</div>
            <div className="text-[10px] text-[#7B8494]">Sup Inv: {row.original.supplierInvoiceNo}</div>
          </div>
        ),
      },
      { accessorKey: 'supplierName', header: 'Supplier' },
      {
        accessorKey: 'purchaseDate',
        header: 'Date',
        cell: ({ row }) => formatDate(row.original.purchaseDate),
      },
      {
        id: 'progress',
        header: 'Ordered / Recv / Outst.',
        cell: ({ row }) => {
          const p = row.original
          const items = purchaseItemsByPoId.get(p.id) || []
          const sum = getPurchaseReceivingSummary(p, items)
          return (
            <div className="text-[11px]">
              <span className="font-semibold text-[#202B3C]">{sum.totalOrdered}</span>
              {' / '}
              <span className="font-semibold text-[#299D50]">{sum.totalReceived}</span>
              {' / '}
              <span className={sum.totalOutstanding > 0 ? 'font-bold text-[#B87514]' : 'text-[#7B8494]'}>
                {sum.totalOutstanding}
              </span>
              {sum.totalDamaged > 0 && (
                <div className="text-[10px] text-[#D94B4B]">Damaged: {sum.totalDamaged}</div>
              )}
            </div>
          )
        },
      },
      {
        accessorKey: 'grandTotal',
        header: 'Total (BDT)',
        cell: ({ row }) => <span className="font-semibold">{formatCurrency(row.original.grandTotal)}</span>,
      },
      {
        accessorKey: 'paidAmount',
        header: 'Paid / Due',
        cell: ({ row }) => (
          <div>
            <div className="text-[#299D50] font-medium">{formatCurrency(row.original.paidAmount)}</div>
            {row.original.dueAmount > 0 && (
              <div className="text-[10px] text-[#D94B4B] font-semibold">
                Due: {formatCurrency(row.original.dueAmount)}
              </div>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'status',
        header: 'PO / GRN Status',
        cell: ({ row }) => {
          const p = row.original
          if (p.status === 'draft') return <Badge variant="default">Draft</Badge>
          if (p.status === 'partial_received') {
            return <Badge variant="primary">Partial GRN ({p.grnCount || 1})</Badge>
          }
          if (p.stockReceived || p.status === 'received') {
            return (
              <Badge variant="success">
                Received{p.grnCount ? ` (${p.grnCount} GRN)` : ''}
              </Badge>
            )
          }
          return <Badge variant="warning">Ordered / Pending</Badge>
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => {
          const p = row.original
          const items = purchaseItemsByPoId.get(p.id) || []
          const sum = getPurchaseReceivingSummary(p, items)
          return (
            <div className="flex items-center gap-1">
              <Button size="icon" variant="ghost" title="View PO & GRNs" onClick={() => setViewing(p)}>
                <Eye className="h-3.5 w-3.5" />
              </Button>
              {p.status === 'draft' && (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => handleConfirmDraft(p)}
                  title="Confirm Draft Purchase Order"
                >
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  Confirm
                </Button>
              )}
              {p.status !== 'draft' && sum.totalOutstanding > 0 && (
                <Button
                  size="sm"
                  variant="success"
                  onClick={() => openGrnModal(p)}
                  title="Receive stock via GRN (full or partial)"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {sum.isPartiallyReceived ? 'Next GRN' : 'Receive / GRN'}
                </Button>
              )}
              {sum.totalReceived > 0 && p.status !== 'returned' && (
                <Button
                  size="icon"
                  variant="ghost"
                  title="Purchase Return"
                  onClick={() => {
                    setReturning(p)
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
    [purchaseItemsByPoId]
  )

  const grnColumns = useMemo<ColumnDef<GoodsReceivedNote, unknown>[]>(
    () => [
      {
        accessorKey: 'grnNumber',
        header: 'GRN #',
        cell: ({ row }) => (
          <div>
            <div className="font-mono font-bold text-[#328CC6]">{row.original.grnNumber}</div>
            <div className="text-[10px] text-[#7B8494]">PO: {row.original.purchaseNumber}</div>
          </div>
        ),
      },
      {
        accessorKey: 'receivedDate',
        header: 'Received Date',
        cell: ({ row }) => formatDateTime(row.original.createdAt),
      },
      { accessorKey: 'supplierName', header: 'Supplier' },
      {
        accessorKey: 'totalAcceptedUnits',
        header: 'Accepted / Damaged',
        cell: ({ row }) => (
          <div>
            <span className="font-semibold text-[#299D50]">{row.original.totalAcceptedUnits} ok</span>
            {row.original.totalDamagedUnits > 0 && (
              <span className="ml-1.5 font-semibold text-[#D94B4B]">
                ({row.original.totalDamagedUnits} dmg)
              </span>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'totalAcceptedCost',
        header: 'Accepted Cost',
        cell: ({ row }) => (
          <span className="font-semibold">{formatCurrency(row.original.totalAcceptedCost)}</span>
        ),
      },
      { accessorKey: 'receivedBy', header: 'Received By' },
      {
        id: 'print',
        header: 'Voucher',
        enableSorting: false,
        cell: ({ row }) => {
          const g = row.original
          const po = purchases.find((p) => p.id === g.purchaseId)
          return (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => printGrnVoucher(g, po, settings)}
            >
              <Printer className="h-3.5 w-3.5" />
              Print GRN
            </Button>
          )
        },
      },
    ],
    [purchases, settings]
  )

  const viewingGrns = useMemo(
    () => (viewing ? allGrns.filter((g) => g.purchaseId === viewing.id) : []),
    [viewing, allGrns]
  )

  const viewingItems = useMemo(
    () => (viewing ? allPurchaseItems.filter((i) => i.purchaseId === viewing.id) : []),
    [viewing, allPurchaseItems]
  )
  const returningItems = useMemo(
    () => (returning ? allPurchaseItems.filter((i) => i.purchaseId === returning.id) : []),
    [returning, allPurchaseItems]
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Purchase Management"
        subtitle="Create supplier purchase orders, receive batches into inventory (with duplicate prevention), and process purchase returns."
        breadcrumbs={[{ label: 'Transactions' }, { label: 'Purchases' }]}
        actions={
          <Button onClick={openCreateModal}>
            <Plus className="h-3.5 w-3.5" />
            New Purchase Order
          </Button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Total Purchases"
          value={formatCurrency(stats.total)}
          icon={<ClipboardList className="h-4 w-4" />}
        />
        <StatCard label="Total Paid" value={formatCurrency(stats.paid)} tone="success" />
        <StatCard label="Outstanding Payable" value={formatCurrency(stats.due)} tone="danger" />
        <StatCard label="Pending Receipt" value={stats.pending} tone="warning" />
      </div>

      <Card className="p-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant={activeTab === 'orders' ? 'primary' : 'secondary'}
            onClick={() => setActiveTab('orders')}
          >
            <ClipboardList className="h-3.5 w-3.5" />
            Purchase Orders ({purchases.length})
          </Button>
          <Button
            size="sm"
            variant={activeTab === 'grns' ? 'primary' : 'secondary'}
            onClick={() => setActiveTab('grns')}
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            GRN History ({allGrns.length})
          </Button>
        </div>
      </Card>

      {activeTab === 'orders' ? (
        <DataTable
          data={purchases}
          columns={columns}
          searchPlaceholder="Search by purchase #, supplier invoice, or supplier..."
        />
      ) : (
        <DataTable
          data={allGrns}
          columns={grnColumns}
          searchPlaceholder="Search by GRN #, purchase #, or supplier..."
        />
      )}

      {/* Create Purchase Modal */}
      <Modal
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Create Supplier Purchase Order"
        description="Enter supplier batch numbers and expiry dates. Receiving stock automatically updates batches and product inventory."
        maxWidthClass="max-w-4xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSavePurchase} disabled={saving}>
              {saving ? 'Saving...' : `Save Purchase (${formatCurrency(draftGrandTotal)})`}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label>Supplier *</Label>
              <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Supplier Invoice # *</Label>
              <Input
                value={supplierInvoiceNo}
                onChange={(e) => setSupplierInvoiceNo(e.target.value)}
              />
            </div>
            <div>
              <Label>Purchase Date *</Label>
              <Input
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#202B3C]">Purchase Line Items</span>
              <Button type="button" size="sm" variant="secondary" onClick={addLine}>
                <Plus className="h-3.5 w-3.5" /> Add Product Row
              </Button>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {lines.map((line, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-2 items-end rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-2.5"
                >
                  <div className="col-span-12 sm:col-span-3">
                    <Label>Product</Label>
                    <Select
                      value={line.productId}
                      onChange={(e) => {
                        const prod = physicalProducts.find((p) => p.id === e.target.value)
                        setLines((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? {
                                  ...row,
                                  productId: e.target.value,
                                  unitCost: prod?.purchasePrice ?? row.unitCost,
                                  sellingPrice: prod?.sellingPrice ?? row.sellingPrice,
                                }
                              : row
                          )
                        )
                      }}
                    >
                      {physicalProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="col-span-6 sm:col-span-2">
                    <Label>Batch #</Label>
                    <Input
                      value={line.batchNumber}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, batchNumber: e.target.value } : r))
                        )
                      }
                    />
                  </div>
                  <div className="col-span-6 sm:col-span-2">
                    <Label>Expiry Date</Label>
                    <Input
                      type="date"
                      value={line.expiryDate}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, expiryDate: e.target.value } : r))
                        )
                      }
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-1">
                    <Label>Qty</Label>
                    <Input
                      type="number"
                      min="1"
                      value={line.quantity}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, quantity: Math.max(1, Number(e.target.value) || 1) } : r
                          )
                        )
                      }
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <Label>Unit Cost (৳)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={line.unitCost}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, unitCost: Math.max(0, Number(e.target.value) || 0) } : r
                          )
                        )
                      }
                    />
                  </div>
                  <div className="col-span-3 sm:col-span-1 text-right text-xs font-bold text-[#328CC6] pb-2">
                    {formatCurrency(line.quantity * line.unitCost, { showDecimals: false })}
                  </div>
                  <div className="col-span-1 text-right pb-1">
                    {lines.length > 1 && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="text-[#D94B4B]"
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <Label>Discount (৳)</Label>
              <Input
                type="number"
                min="0"
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
              />
            </div>
            <div>
              <Label>VAT (৳)</Label>
              <Input
                type="number"
                min="0"
                value={vatAmount}
                onChange={(e) => setVatAmount(e.target.value)}
              />
            </div>
            <div>
              <Label>Shipping (৳)</Label>
              <Input
                type="number"
                min="0"
                value={shippingCost}
                onChange={(e) => setShippingCost(e.target.value)}
              />
            </div>
            <div>
              <Label>Paid Amount (৳)</Label>
              <Input
                type="number"
                min="0"
                value={paidAmount}
                onChange={(e) => setPaidAmount(e.target.value)}
              />
            </div>
            <div>
              <Label>Payment Method</Label>
              <Select
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(e.target.value as Exclude<PaymentMethod, 'split'>)
                }
              >
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cash">Cash</option>
                <option value="bkash">bKash</option>
                <option value="nagad">Nagad</option>
                <option value="card">Card</option>
              </Select>
            </div>
          </div>

          <div className="rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={receiveImmediately}
                  onChange={(e) => setReceiveImmediately(e.target.checked)}
                  className="h-4 w-4 accent-[#328CC6]"
                />
                Receive stock into inventory immediately (Auto GRN)
              </label>
              {!receiveImmediately && (
                <Select
                  aria-label="Initial PO status"
                  value={initialPoStatus}
                  onChange={(e) => setInitialPoStatus(e.target.value as 'ordered' | 'draft')}
                  className="h-8 w-36 text-xs"
                >
                  <option value="ordered">Status: Ordered</option>
                  <option value="draft">Status: Draft</option>
                </Select>
              )}
            </div>
            <div className="flex items-center gap-4">
              <span>
                Grand Total: <strong className="text-[#328CC6]">{formatCurrency(draftGrandTotal)}</strong>
              </span>
              <span>
                Due: <strong className="text-[#D94B4B]">{formatCurrency(draftDue)}</strong>
              </span>
            </div>
          </div>
        </div>
      </Modal>

      {/* View Purchase Details Modal */}
      <Modal
        open={Boolean(viewing)}
        onOpenChange={(o) => !o && setViewing(null)}
        title={`Purchase Invoice — ${viewing?.purchaseNumber || ''}`}
        maxWidthClass="max-w-2xl"
      >
        {viewing && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3">
              <div>
                <span className="text-[#7B8494] block">Supplier</span>
                <span className="font-semibold">{viewing.supplierName}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Supplier Inv</span>
                <span className="font-semibold">{viewing.supplierInvoiceNo}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Date</span>
                <span className="font-semibold">{formatDate(viewing.purchaseDate)}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Grand Total</span>
                <span className="font-bold text-[#328CC6]">{formatCurrency(viewing.grandTotal)}</span>
              </div>
            </div>

            <table className="w-full text-left text-xs border border-[#E5EAF0]">
              <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                <tr>
                  <th className="p-2">Product</th>
                  <th className="p-2">Batch</th>
                  <th className="p-2">Expiry</th>
                  <th className="p-2 text-right">Qty</th>
                  <th className="p-2 text-right">Unit Cost</th>
                  <th className="p-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {viewingItems.map((item) => {
                  const prog = getPurchaseItemProgress(viewing, item)
                  return (
                    <tr key={item.id}>
                      <td className="p-2 font-medium">{item.productName}</td>
                      <td className="p-2 font-mono">{item.batchNumber}</td>
                      <td className="p-2">{formatDate(item.expiryDate)}</td>
                      <td className="p-2 text-right">
                        {item.quantity}{' '}
                        <span className="text-[10px] text-[#299D50]">({prog.received} recv)</span>
                        {prog.damaged > 0 && (
                          <span className="text-[10px] text-[#D94B4B] ml-1">({prog.damaged} dmg)</span>
                        )}
                        {item.returnedQuantity > 0 && (
                          <span className="text-[#D94B4B] ml-1">(-{item.returnedQuantity} ret)</span>
                        )}
                      </td>
                      <td className="p-2 text-right">{formatCurrency(item.unitCost)}</td>
                      <td className="p-2 text-right font-semibold">{formatCurrency(item.lineTotal)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>

            {viewingGrns.length > 0 && (
              <div>
                <h4 className="text-xs font-bold text-[#202B3C] mb-1.5">
                  Linked Goods Received Notes ({viewingGrns.length})
                </h4>
                <div className="space-y-1.5">
                  {viewingGrns.map((g) => (
                    <div
                      key={g.id}
                      className="flex items-center justify-between rounded-md border border-[#E5EAF0] bg-[#F8FAFC] px-3 py-2"
                    >
                      <div>
                        <span className="font-mono font-bold text-[#328CC6]">{g.grnNumber}</span>
                        <span className="ml-2 text-[#5A6577]">
                          Accepted: <strong>{g.totalAcceptedUnits}</strong> • Damaged:{' '}
                          <strong className="text-[#D94B4B]">{g.totalDamagedUnits}</strong> •{' '}
                          {formatDateTime(g.createdAt)}
                        </span>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => printGrnVoucher(g, viewing, settings)}
                      >
                        <Printer className="h-3.5 w-3.5" />
                        Print GRN
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Partial / Full GRN Receiving Modal */}
      <Modal
        open={Boolean(grnTargetPo)}
        onOpenChange={(o) => {
          if (!o) {
            setGrnTargetPo(null)
            setCompletedGrn(null)
          }
        }}
        title={
          completedGrn
            ? `GRN Recorded — ${completedGrn.grnNumber}`
            : `Receive Stock / Create GRN — ${grnTargetPo?.purchaseNumber || ''}`
        }
        description={
          completedGrn
            ? 'Accepted sellable units have been added to FEFO batches; damaged-on-arrival units are quarantined separately.'
            : 'Enter accepted sellable quantities and any damaged-on-arrival units. Multiple partial GRNs are supported against one PO.'
        }
        maxWidthClass="max-w-4xl"
        footer={
          completedGrn ? (
            <>
              <Button
                variant="secondary"
                onClick={() => printGrnVoucher(completedGrn, grnTargetPo ?? undefined, settings)}
              >
                <Printer className="h-3.5 w-3.5" />
                Print GRN Voucher
              </Button>
              <Button
                onClick={() => {
                  setGrnTargetPo(null)
                  setCompletedGrn(null)
                }}
              >
                Done
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setGrnTargetPo(null)}>
                Cancel
              </Button>
              <Button onClick={handleSubmitGrn} disabled={savingGrn}>
                <FileCheck2 className="h-3.5 w-3.5" />
                {savingGrn ? 'Recording GRN...' : 'Confirm & Record GRN'}
              </Button>
            </>
          )
        }
      >
        {completedGrn ? (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-[#BBE5C8] bg-[#E9F7EE] p-3.5">
              <div className="font-bold text-[#202B3C] text-sm">
                {completedGrn.grnNumber} recorded for {completedGrn.purchaseNumber}
              </div>
              <div className="text-[#299D50] mt-1">
                Accepted Sellable Units: <strong>{completedGrn.totalAcceptedUnits}</strong> (
                {formatCurrency(completedGrn.totalAcceptedCost)}) • Damaged Quarantined:{' '}
                <strong className="text-[#D94B4B]">{completedGrn.totalDamagedUnits}</strong> (
                {formatCurrency(completedGrn.totalDamagedCost)})
              </div>
            </div>
          </div>
        ) : (
          grnTargetPo && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label>Received Date *</Label>
                  <Input type="date" value={grnDate} onChange={(e) => setGrnDate(e.target.value)} />
                </div>
                <div>
                  <Label>Supplier Invoice / Challan #</Label>
                  <Input value={grnSupInv} onChange={(e) => setGrnSupInv(e.target.value)} />
                </div>
                <div>
                  <Label>Receiving Notes</Label>
                  <Input
                    value={grnNotes}
                    onChange={(e) => setGrnNotes(e.target.value)}
                    placeholder="e.g. Partial shipment #1, 2 boxes wet"
                  />
                </div>
              </div>

              <div className="overflow-x-auto rounded-md border border-[#E5EAF0]">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                    <tr>
                      <th className="p-2">Product</th>
                      <th className="p-2 text-right">Outst.</th>
                      <th className="p-2">Accepted</th>
                      <th className="p-2">Damaged</th>
                      <th className="p-2">Batch #</th>
                      <th className="p-2">Expiry</th>
                      <th className="p-2">TP Cost</th>
                      <th className="p-2 text-right">Remaining</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {grnLines.map((l, idx) => {
                      const remainingAfter = l.outstanding - (l.acceptedQuantity + l.damagedQuantity)
                      return (
                        <tr key={l.purchaseItemId}>
                          <td className="p-2 font-medium">
                            <div>{l.productName}</div>
                            <div className="text-[10px] text-[#7B8494]">
                              Ord {l.ordered} • Prev {l.received}
                            </div>
                          </td>
                          <td className="p-2 text-right font-bold">{l.outstanding}</td>
                          <td className="p-2">
                            <Input
                              type="number"
                              min="0"
                              max={l.outstanding}
                              aria-label={`Accepted quantity for ${l.productName}`}
                              className="h-7 w-16 text-xs text-right"
                              value={l.acceptedQuantity}
                              onChange={(e) => {
                                const val = Math.max(0, Math.floor(Number(e.target.value) || 0))
                                setGrnLines((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, acceptedQuantity: val } : row
                                  )
                                )
                              }}
                            />
                          </td>
                          <td className="p-2">
                            <Input
                              type="number"
                              min="0"
                              max={l.outstanding}
                              aria-label={`Damaged quantity for ${l.productName}`}
                              className="h-7 w-16 text-xs text-right"
                              value={l.damagedQuantity}
                              onChange={(e) => {
                                const val = Math.max(0, Math.floor(Number(e.target.value) || 0))
                                setGrnLines((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, damagedQuantity: val } : row
                                  )
                                )
                              }}
                            />
                          </td>
                          <td className="p-2">
                            <Input
                              className="h-7 w-24 text-xs font-mono"
                              value={l.batchNumber}
                              onChange={(e) =>
                                setGrnLines((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, batchNumber: e.target.value } : row
                                  )
                                )
                              }
                            />
                          </td>
                          <td className="p-2">
                            <Input
                              type="date"
                              className="h-7 w-32 text-xs"
                              value={l.expiryDate}
                              onChange={(e) =>
                                setGrnLines((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, expiryDate: e.target.value } : row
                                  )
                                )
                              }
                            />
                          </td>
                          <td className="p-2">
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              className="h-7 w-20 text-xs text-right"
                              value={l.unitCost}
                              onChange={(e) =>
                                setGrnLines((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, unitCost: roundBdt(Math.max(0, Number(e.target.value) || 0)) }
                                      : row
                                  )
                                )
                              }
                            />
                          </td>
                          <td
                            className={`p-2 text-right font-bold ${
                              remainingAfter < 0
                                ? 'text-[#D94B4B]'
                                : remainingAfter === 0
                                  ? 'text-[#299D50]'
                                  : 'text-[#B87514]'
                            }`}
                          >
                            {remainingAfter}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )
        )}
      </Modal>

      {/* Purchase Return Modal */}
      <Modal
        open={Boolean(returning)}
        onOpenChange={(o) => !o && setReturning(null)}
        title={`Purchase Return — ${returning?.purchaseNumber || ''}`}
        description="Deducts returned stock and adjusts supplier payable balance."
        maxWidthClass="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setReturning(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={handleProcessReturn}>
              Confirm Purchase Return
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
                    Batch {item.batchNumber} • Returnable: {max} • Cost: {formatCurrency(item.unitCost)}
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
              <Label>Credit / Refund Method</Label>
              <Select
                value={returnMethod}
                onChange={(e) => setReturnMethod(e.target.value as Exclude<PaymentMethod, 'split'>)}
              >
                <option value="cash">Cash</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="bkash">bKash</option>
              </Select>
            </div>
            <div>
              <Label>Return Reason</Label>
              <Input
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                placeholder="Near expiry / damaged batch"
              />
            </div>
          </div>
        </div>
      </Modal>
    </div>
  )
}
