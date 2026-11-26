import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Banknote, Edit, Eye, Plus, Trash2, Truck } from 'lucide-react'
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
import { usePayments, usePurchases, useSuppliers } from '@/hooks/useData'
import {
  createSupplier,
  deleteSupplier,
  recordSupplierDuePayment,
  updateSupplier,
} from '@/services/pharmacyService'
import { formatCurrency } from '@/utils/currency'
import { formatDate } from '@/utils/date'
import type { PaymentMethod, Supplier } from '@/types'

export function SuppliersPage() {
  const suppliers = useSuppliers()
  const purchases = usePurchases()
  const payments = usePayments()

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Supplier | null>(null)
  const [viewing, setViewing] = useState<Supplier | null>(null)
  const [paying, setPaying] = useState<Supplier | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payMethod, setPayMethod] = useState<Exclude<PaymentMethod, 'split'>>('bank_transfer')
  const [payRef, setPayRef] = useState('')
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
      await recordSupplierDuePayment({
        supplierId: paying.id,
        amount: Number(payAmount) || 0,
        method: payMethod,
        transactionRef: payRef,
      })
      toast.success(`Recorded payment to ${paying.name}`)
      setPaying(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Payment failed')
    }
  }

  const stats = useMemo(() => {
    const totalSupplied = suppliers.reduce((s, x) => s + x.totalSupplied, 0)
    const totalDue = suppliers.reduce((s, x) => s + x.outstandingDue, 0)
    return { totalSupplied, totalDue }
  }, [suppliers])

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

  const supplierPurchases = useMemo(
    () => (viewing ? purchases.filter((p) => p.supplierId === viewing.id) : []),
    [viewing, purchases]
  )
  const supplierPayments = useMemo(
    () => (viewing ? payments.filter((p) => p.entityId === viewing.id) : []),
    [viewing, payments]
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Supplier Management"
        subtitle="Manage pharmaceutical distributors, purchase ledgers, and supplier due settlements."
        breadcrumbs={[{ label: 'People & Clinical' }, { label: 'Suppliers' }]}
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Add Supplier
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StatCard
          label="Active Suppliers"
          value={suppliers.length}
          icon={<Truck className="h-4 w-4" />}
        />
        <StatCard label="Total Supplied Value" value={formatCurrency(stats.totalSupplied)} tone="primary" />
        <StatCard label="Total Payable Due" value={formatCurrency(stats.totalDue)} tone="danger" />
      </div>

      <DataTable
        data={suppliers}
        columns={columns}
        searchPlaceholder="Search suppliers by name, company, phone..."
      />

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
        title={viewing?.name || 'Supplier Details'}
        maxWidthClass="max-w-2xl"
      >
        {viewing && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-3 gap-3 rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3">
              <div>
                <span className="text-[#7B8494] block">Contact</span>
                <span className="font-semibold">{viewing.phone}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Total Supplied</span>
                <span className="font-bold text-[#328CC6]">{formatCurrency(viewing.totalSupplied)}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Outstanding Due</span>
                <span className="font-bold text-[#D94B4B]">{formatCurrency(viewing.outstandingDue)}</span>
              </div>
            </div>

            <div>
              <h4 className="font-bold text-[#202B3C] mb-2">
                Purchase History ({supplierPurchases.length})
              </h4>
              {supplierPurchases.length === 0 ? (
                <p className="text-[#7B8494]">No purchases yet.</p>
              ) : (
                <div className="divide-y divide-[#F1F5F9] border border-[#E5EAF0] rounded">
                  {supplierPurchases.map((p) => (
                    <div key={p.id} className="p-2 flex items-center justify-between">
                      <div>
                        <span className="font-semibold text-[#328CC6]">{p.purchaseNumber}</span>
                        <span className="text-[#7B8494] ml-2">{formatDate(p.purchaseDate)}</span>
                      </div>
                      <span className="font-semibold">{formatCurrency(p.grandTotal)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="font-bold text-[#202B3C] mb-2">
                Payment History ({supplierPayments.length})
              </h4>
              {supplierPayments.length === 0 ? (
                <p className="text-[#7B8494]">No payments recorded yet.</p>
              ) : (
                <div className="divide-y divide-[#F1F5F9] border border-[#E5EAF0] rounded">
                  {supplierPayments.map((p) => (
                    <div key={p.id} className="p-2 flex items-center justify-between">
                      <div>
                        <span className="font-semibold">{p.paymentNumber}</span>
                        <span className="text-[#7B8494] ml-2 uppercase">{p.method}</span>
                      </div>
                      <span className="font-semibold text-[#328CC6]">{formatCurrency(p.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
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
            <Input value={payRef} onChange={(e) => setPayRef(e.target.value)} />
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
