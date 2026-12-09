import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Banknote, Download, Edit, Eye, Plus, Printer, Trash2, Truck } from 'lucide-react'
import { toast } from 'sonner'
import {
  Badge,
  Button,
  ConfirmDialog,
  Input,
  Label,
  Modal,
  PageHeader,
  Select,
  StatCard,
} from '@/components/common/ui'
import { DataTable } from '@/components/common/DataTable'
import { supplierSchema, type SupplierFormValues } from '@/schemas'
import { usePayments, usePurchases, useReturns, useSettings, useSuppliers } from '@/hooks/useData'
import {
  createSupplier,
  deleteSupplier,
  recordSupplierDuePayment,
  updateSupplier,
} from '@/services/pharmacyService'
import { buildSupplierDueLedger } from '@/utils/calculations'
import { formatCurrency } from '@/utils/currency'
import { formatDateTime } from '@/utils/date'
import { exportToCsv } from '@/utils/export'
import { printSupplierPaymentReceipt } from '@/utils/printTemplates'
import type { Payment, PaymentMethod, Supplier } from '@/types'

export function SuppliersPage() {
  const suppliers = useSuppliers()
  const purchases = usePurchases()
  const payments = usePayments()
  const returns = useReturns()
  const settings = useSettings()

  const [tab, setTab] = useState<'list' | 'payments'>('list')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Supplier | null>(null)
  const [viewing, setViewing] = useState<Supplier | null>(null)
  const [paying, setPaying] = useState<Supplier | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payMethod, setPayMethod] = useState<Exclude<PaymentMethod, 'split'>>('bank_transfer')
  const [payRef, setPayRef] = useState('')
  const [payNotes, setPayNotes] = useState('')
  const [deleting, setDeleting] = useState<Supplier | null>(null)

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<SupplierFormValues>({
    resolver: zodResolver(supplierSchema) as never,
  })

  const openCreate = () => {
    setEditing(null)
    reset({
      name: '',
      companyName: '',
      contactPerson: '',
      phone: '',
      email: '',
      address: '',
      tradeLicense: '',
      openingBalance: 0,
      notes: '',
    })
    setFormOpen(true)
  }

  const openEdit = (s: Supplier) => {
    setEditing(s)
    reset({
      name: s.name,
      companyName: s.companyName || '',
      contactPerson: s.contactPerson || '',
      phone: s.phone,
      email: s.email || '',
      address: s.address || '',
      tradeLicense: s.tradeLicense || '',
      openingBalance: s.openingBalance,
      notes: s.notes || '',
    })
    setFormOpen(true)
  }

  const onSubmit = async (values: SupplierFormValues) => {
    try {
      if (editing) {
        await updateSupplier(editing.id, values)
        toast.success(`Updated supplier "${values.name}"`)
      } else {
        await createSupplier({
          name: values.name,
          companyName: values.companyName || '',
          contactPerson: values.contactPerson || '',
          phone: values.phone,
          email: values.email || '',
          address: values.address || '',
          tradeLicense: values.tradeLicense || '',
          openingBalance: values.openingBalance,
          notes: values.notes || '',
        })
        toast.success(`Added supplier "${values.name}"`)
      }
      setFormOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed')
    }
  }

  const handlePaySupplier = async () => {
    if (!paying) return
    try {
      const payment = await recordSupplierDuePayment({
        supplierId: paying.id,
        amount: Number(payAmount) || 0,
        method: payMethod,
        transactionRef: payRef,
        notes: payNotes,
      })
      toast.success(`Recorded payment ${payment.paymentNumber} (${formatCurrency(payment.amount)}) to ${paying.name}`)
      setPaying(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Payment failed')
    }
  }

  const allLedgers = useMemo(
    () =>
      suppliers.map((s) =>
        buildSupplierDueLedger({
          supplier: s,
          purchases,
          payments,
          returns,
        })
      ),
    [suppliers, purchases, payments, returns]
  )

  const stats = useMemo(() => {
    const totalSupplied = suppliers.reduce((s, x) => s + x.totalSupplied, 0)
    const totalDue = suppliers.reduce((s, x) => s + x.outstandingDue, 0)
    const totalPaidOut = allLedgers.reduce((s, l) => s + l.totalPaid, 0)
    const pendingCredits = allLedgers.reduce((s, l) => s + l.pendingCreditNotesValue, 0)
    return { totalSupplied, totalDue, totalPaidOut, pendingCredits }
  }, [suppliers, allLedgers])

  const allSupplierOutPayments = useMemo(
    () =>
      payments.filter(
        (p) => (p.entityType === 'supplier' || p.entityType === 'purchase') && p.direction === 'out'
      ),
    [payments]
  )

  const columns = useMemo<ColumnDef<Supplier, unknown>[]>(
    () => [
      {
        accessorKey: 'name',
        header: 'Supplier',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-[#202B3C]">{row.original.name}</div>
            <div className="text-[11px] text-[#7B8494]">
              {row.original.companyName || row.original.address || '—'}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'contactPerson',
        header: 'Contact Person',
        cell: ({ row }) => (
          <div>
            <div>{row.original.contactPerson || '—'}</div>
            <div className="text-[11px] text-[#7B8494]">{row.original.phone}</div>
          </div>
        ),
      },
      {
        accessorKey: 'totalSupplied',
        header: 'Total Supplied',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold">{formatCurrency(row.original.totalSupplied)}</div>
            <div className="text-[10px] text-[#7B8494]">{row.original.totalOrders} orders</div>
          </div>
        ),
      },
      {
        accessorKey: 'outstandingDue',
        header: 'Outstanding Payable',
        cell: ({ row }) =>
          row.original.outstandingDue > 0 ? (
            <span className="font-bold text-[#D94B4B]">
              {formatCurrency(row.original.outstandingDue)}
            </span>
          ) : (
            <Badge variant="success">Cleared</Badge>
          ),
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => {
          const s = row.original
          return (
            <div className="flex items-center gap-1">
              <Button size="icon" variant="ghost" title="Supplier Details" onClick={() => setViewing(s)}>
                <Eye className="h-3.5 w-3.5" />
              </Button>
              {s.outstandingDue > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setPaying(s)
                    setPayAmount(String(s.outstandingDue))
                    setPayRef('')
                    setPayNotes('')
                  }}
                >
                  <Banknote className="h-3.5 w-3.5 text-[#328CC6]" />
                  Pay Due
                </Button>
              )}
              <Button size="icon" variant="ghost" onClick={() => openEdit(s)}>
                <Edit className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="text-[#D94B4B]"
                onClick={() => setDeleting(s)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          )
        },
      },
    ],
    []
  )

  const viewingLedger = useMemo(
    () =>
      viewing
        ? buildSupplierDueLedger({
            supplier: viewing,
            purchases,
            payments,
            returns,
          })
        : null,
    [viewing, purchases, payments, returns]
  )

  const paymentColumns = useMemo<ColumnDef<Payment, unknown>[]>(
    () => [
      {
        accessorKey: 'paymentNumber',
        header: 'Voucher #',
        cell: ({ row }) => (
          <span className="font-semibold text-[#328CC6]">{row.original.paymentNumber}</span>
        ),
      },
      {
        accessorKey: 'createdAt',
        header: 'Date & Time',
        cell: ({ row }) => <span className="whitespace-nowrap">{formatDateTime(row.original.createdAt)}</span>,
      },
      { accessorKey: 'entityName', header: 'Supplier' },
      {
        accessorKey: 'method',
        header: 'Method',
        cell: ({ row }) => <Badge variant="default">{row.original.method.replace('_', ' ').toUpperCase()}</Badge>,
      },
      {
        accessorKey: 'transactionRef',
        header: 'Ref / Cheque #',
        cell: ({ row }) => row.original.transactionRef || row.original.referenceNo || '—',
      },
      {
        accessorKey: 'amount',
        header: 'Paid (BDT)',
        cell: ({ row }) => (
          <span className="font-bold text-[#299D50]">{formatCurrency(row.original.amount)}</span>
        ),
      },
      {
        id: 'print',
        header: 'Receipt',
        enableSorting: false,
        cell: ({ row }) => {
          const sup = suppliers.find((s) => s.id === row.original.entityId)
          return (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => printSupplierPaymentReceipt(row.original, sup, settings)}
            >
              <Printer className="h-3.5 w-3.5" />
              Print
            </Button>
          )
        },
      },
    ],
    [suppliers, settings]
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Supplier Management"
        subtitle="Manage pharmaceutical distributors, running supplier due ledgers, aging buckets, and due settlements."
        breadcrumbs={[{ label: 'People & Clinical' }, { label: 'Suppliers' }]}
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Add Supplier
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <StatCard
          label="Active Suppliers"
          value={suppliers.length}
          icon={<Truck className="h-4 w-4" />}
        />
        <StatCard label="Total Supplied Value" value={formatCurrency(stats.totalSupplied)} tone="primary" />
        <StatCard label="Total Paid to Suppliers" value={formatCurrency(stats.totalPaidOut)} tone="success" />
        <StatCard
          label="Total Payable Due"
          value={formatCurrency(stats.totalDue)}
          subtext={stats.pendingCredits > 0 ? `Pending Credit Notes: ${formatCurrency(stats.pendingCredits)}` : undefined}
          tone="danger"
        />
      </div>

      <div className="flex flex-wrap gap-1.5 border-b border-[#E5EAF0] pb-2">
        <button
          type="button"
          onClick={() => setTab('list')}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
            tab === 'list'
              ? 'bg-[#328CC6] text-white'
              : 'bg-white border border-[#E5EAF0] text-[#202B3C] hover:bg-[#F8FAFC]'
          }`}
        >
          Suppliers &amp; Payables ({suppliers.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('payments')}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
            tab === 'payments'
              ? 'bg-[#328CC6] text-white'
              : 'bg-white border border-[#E5EAF0] text-[#202B3C] hover:bg-[#F8FAFC]'
          }`}
        >
          Supplier Payment History ({allSupplierOutPayments.length})
        </button>
      </div>

      {tab === 'list' ? (
        <DataTable
          data={suppliers}
          columns={columns}
          searchPlaceholder="Search suppliers by name, company, phone..."
        />
      ) : (
        <DataTable
          data={allSupplierOutPayments}
          columns={paymentColumns}
          searchPlaceholder="Search payments by voucher #, supplier, reference..."
          emptyMessage="No supplier payments recorded yet."
        />
      )}

      <Modal
        open={formOpen}
        onOpenChange={setFormOpen}
        title={editing ? 'Edit Supplier' : 'Add New Supplier'}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSubmit(onSubmit)} disabled={isSubmitting}>
              {isSubmitting ? 'Saving...' : 'Save Supplier'}
            </Button>
          </>
        }
      >
        <form className="space-y-3" onSubmit={handleSubmit(onSubmit)}>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Supplier Name *</Label>
              <Input {...register('name')} />
              {errors.name && <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.name.message}</p>}
            </div>
            <div>
              <Label>Company Name</Label>
              <Input {...register('companyName')} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Contact Person</Label>
              <Input {...register('contactPerson')} />
            </div>
            <div>
              <Label>Phone *</Label>
              <Input {...register('phone')} />
              {errors.phone && <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.phone.message}</p>}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Email</Label>
              <Input type="email" {...register('email')} />
            </div>
            <div>
              <Label>Opening Due (BDT ৳)</Label>
              <Input type="number" step="0.01" min="0" {...register('openingBalance')} />
            </div>
          </div>
          <div>
            <Label>Address</Label>
            <Input {...register('address')} />
          </div>
          <div>
            <Label>Trade License #</Label>
            <Input {...register('tradeLicense')} />
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(viewing)}
        onOpenChange={(o) => !o && setViewing(null)}
        title={`Supplier Due Ledger — ${viewing?.name || ''}`}
        description="Unified running ledger reconciling Opening Balance, Purchases, Confirmed Return Credit Notes, and Payments."
        maxWidthClass="max-w-4xl"
        footer={
          viewingLedger && (
            <>
              <Button
                variant="secondary"
                onClick={() =>
                  exportToCsv(
                    viewingLedger.entries.map((e) => ({
                      Date: formatDateTime(e.date),
                      Type: e.type,
                      Reference: e.referenceNo,
                      Description: e.description,
                      DebitBDT: e.debit,
                      CreditBDT: e.credit,
                      RunningBalanceBDT: e.runningBalance,
                    })),
                    `supplier-ledger-${viewing?.name.toLowerCase().replace(/\s+/g, '-') || 'export'}.csv`
                  )
                }
              >
                <Download className="h-3.5 w-3.5" />
                Export Ledger CSV
              </Button>
              <Button onClick={() => setViewing(null)}>Close</Button>
            </>
          )
        }
      >
        {viewing && viewingLedger && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3">
              <div>
                <span className="text-[#7B8494] block">Opening Due</span>
                <span className="font-bold">{formatCurrency(viewingLedger.openingBalance)}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Total Billed</span>
                <span className="font-bold text-[#328CC6]">{formatCurrency(viewingLedger.totalBilled)}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Total Paid</span>
                <span className="font-bold text-[#299D50]">{formatCurrency(viewingLedger.totalPaid)}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Return Credits</span>
                <span className="font-bold text-[#299D50]">{formatCurrency(viewingLedger.totalConfirmedCredits)}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Closing Due</span>
                <span className="font-extrabold text-[#D94B4B]">{formatCurrency(viewingLedger.closingBalance)}</span>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2 rounded-lg border border-[#E5EAF0] bg-white p-2.5">
              <div>
                <span className="text-[10px] text-[#7B8494] block">0–30 Days</span>
                <span className="font-semibold">{formatCurrency(viewingLedger.aging.days0to30)}</span>
              </div>
              <div>
                <span className="text-[10px] text-[#7B8494] block">31–60 Days</span>
                <span className="font-semibold text-[#D97706]">{formatCurrency(viewingLedger.aging.days31to60)}</span>
              </div>
              <div>
                <span className="text-[10px] text-[#7B8494] block">61–90 Days</span>
                <span className="font-semibold text-[#EA580C]">{formatCurrency(viewingLedger.aging.days61to90)}</span>
              </div>
              <div>
                <span className="text-[10px] text-[#7B8494] block">90+ Days Overdue</span>
                <span className="font-bold text-[#D94B4B]">{formatCurrency(viewingLedger.aging.days90Plus)}</span>
              </div>
            </div>

            {viewingLedger.pendingCreditNotesCount > 0 && (
              <div className="rounded-md border border-[#F5D69E] bg-[#FEF6E7] px-3 py-2 text-[#92400E]">
                <strong>{viewingLedger.pendingCreditNotesCount} pending supplier return credit note(s)</strong>{' '}
                worth <strong>{formatCurrency(viewingLedger.pendingCreditNotesValue)}</strong> awaiting supplier confirmation in Purchase Returns.
              </div>
            )}

            <div className="rounded-lg border border-[#E5EAF0] overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0] sticky top-0">
                  <tr>
                    <th className="px-2.5 py-2 font-semibold">Date</th>
                    <th className="px-2.5 py-2 font-semibold">Ref #</th>
                    <th className="px-2.5 py-2 font-semibold">Description</th>
                    <th className="px-2.5 py-2 font-semibold text-right">Debit (+)</th>
                    <th className="px-2.5 py-2 font-semibold text-right">Credit (−)</th>
                    <th className="px-2.5 py-2 font-semibold text-right">Balance</th>
                    <th className="px-2.5 py-2 font-semibold text-right">Voucher</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {viewingLedger.entries.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-3 py-6 text-center text-[#7B8494]">
                        No ledger transactions yet for this supplier.
                      </td>
                    </tr>
                  ) : (
                    viewingLedger.entries.map((entry) => (
                      <tr key={entry.id}>
                        <td className="px-2.5 py-2 whitespace-nowrap text-[#5A6577]">{formatDateTime(entry.date)}</td>
                        <td className="px-2.5 py-2 font-mono font-semibold text-[#328CC6]">{entry.referenceNo}</td>
                        <td className="px-2.5 py-2">{entry.description}</td>
                        <td className="px-2.5 py-2 text-right font-medium text-[#D94B4B]">
                          {entry.debit > 0 ? formatCurrency(entry.debit) : '—'}
                        </td>
                        <td className="px-2.5 py-2 text-right font-medium text-[#299D50]">
                          {entry.credit > 0 ? formatCurrency(entry.credit) : '—'}
                        </td>
                        <td className="px-2.5 py-2 text-right font-bold">{formatCurrency(entry.runningBalance)}</td>
                        <td className="px-2.5 py-2 text-right">
                          {entry.paymentRecord ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Print Payment Receipt"
                              onClick={() => printSupplierPaymentReceipt(entry.paymentRecord!, viewing, settings)}
                            >
                              <Printer className="h-3.5 w-3.5" />
                            </Button>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(paying)}
        onOpenChange={(o) => !o && setPaying(null)}
        title={`Pay Supplier Due — ${paying?.name || ''}`}
        description={`Outstanding payable: ${formatCurrency(paying?.outstandingDue || 0)}`}
        maxWidthClass="max-w-sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPaying(null)}>
              Cancel
            </Button>
            <Button onClick={handlePaySupplier}>Confirm Payment</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <Label>Payment Amount (BDT ৳)</Label>
            <Input
              type="number"
              step="0.01"
              min="0.01"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
            />
          </div>
          <div>
            <Label>Payment Method</Label>
            <Select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as Exclude<PaymentMethod, 'split'>)}
            >
              <option value="bank_transfer">Bank Transfer</option>
              <option value="cash">Cash</option>
              <option value="bkash">bKash</option>
              <option value="nagad">Nagad</option>
            </Select>
          </div>
          <div>
            <Label>Reference / Cheque #</Label>
            <Input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="e.g. CHQ-4410 / TrxID" />
          </div>
          <div>
            <Label>Payment Notes</Label>
            <Input value={payNotes} onChange={(e) => setPayNotes(e.target.value)} placeholder="e.g. Partial settlement against PO" />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete Supplier?"
        message={`Delete supplier "${deleting?.name}"?`}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!deleting) return
          await deleteSupplier(deleting.id)
          toast.success('Supplier deleted')
          setDeleting(null)
        }}
      />
    </div>
  )
}
