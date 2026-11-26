import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
  Archive,
  Banknote,
  Edit,
  Eye,
  HeartPulse,
  Plus,
  Printer,
  Trash2,
  Users,
} from 'lucide-react'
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
import { AddCustomerModal, CUSTOMER_TYPE_LABELS } from '@/components/pos/AddCustomerModal'
import { AddPatientModal } from '@/components/pos/AddPatientModal'
import {
  useCustomers,
  usePatients,
  usePayments,
  useSales,
  useSettings,
} from '@/hooks/useData'
import { deleteCustomer, recordCustomerDuePayment } from '@/services/pharmacyService'
import { formatCurrency } from '@/utils/currency'
import { formatDate, formatDateTime } from '@/utils/date'
import { printCustomerStatement } from '@/utils/printTemplates'
import type { Customer, PaymentMethod } from '@/types'

export function CustomersPage() {
  const customers = useCustomers()
  const patients = usePatients()
  const sales = useSales()
  const payments = usePayments()
  const settings = useSettings()

  const [typeFilter, setTypeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('active')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Customer | null>(null)
  const [viewing, setViewing] = useState<Customer | null>(null)
  const [addPatientForCustomer, setAddPatientForCustomer] = useState<Customer | null>(null)
  const [paying, setPaying] = useState<Customer | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payMethod, setPayMethod] = useState<Exclude<PaymentMethod, 'split'>>('cash')
  const [payRef, setPayRef] = useState('')
  const [deleting, setDeleting] = useState<Customer | null>(null)

  const filtered = useMemo(() => {
    return customers.filter((c) => {
      if (typeFilter !== 'all' && c.customerType !== typeFilter) return false
      const st = c.status || 'active'
      if (statusFilter !== 'all' && st !== statusFilter) return false
      return true
    })
  }, [customers, typeFilter, statusFilter])

  const patientCountMap = useMemo(() => {
    const map = new Map<string, number>()
    for (const p of patients) {
      if (p.status === 'archived') continue
      map.set(p.linkedCustomerId, (map.get(p.linkedCustomerId) || 0) + 1)
    }
    return map
  }, [patients])

  const stats = useMemo(() => {
    const active = customers.filter((c) => (c.status || 'active') === 'active').length
    const totalDue = customers.reduce((s, c) => s + c.outstandingBalance, 0)
    const totalSales = customers.reduce((s, c) => s + c.totalPurchases, 0)
    const withDue = customers.filter((c) => c.outstandingBalance > 0).length
    return { active, totalDue, totalSales, withDue }
  }, [customers])

  const handleDueCollect = async () => {
    if (!paying) return
    try {
      await recordCustomerDuePayment({
        customerId: paying.id,
        amount: Number(payAmount) || 0,
        method: payMethod,
        transactionRef: payRef,
      })
      toast.success(`Payment collected from ${paying.name}`)
      setPaying(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Payment failed')
    }
  }

  const columns = useMemo<ColumnDef<Customer, unknown>[]>(
    () => [
      {
        accessorKey: 'customerCode',
        header: 'ID',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] font-semibold text-[#328CC6]">
            {row.original.customerCode || 'CUS-0000'}
          </span>
        ),
      },
      {
        accessorKey: 'name',
        header: 'Customer',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-[#202B3C]">{row.original.name}</div>
            <div className="text-[11px] text-[#7B8494] truncate max-w-[200px]">
              {row.original.address || '—'}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'phone',
        header: 'Phone / Contact',
        cell: ({ row }) => (
          <div>
            <div>{row.original.phone}</div>
            {row.original.altPhone && (
              <div className="text-[10px] text-[#7B8494]">Alt: {row.original.altPhone}</div>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'customerType',
        header: 'Type',
        cell: ({ row }) => (
          <Badge variant={row.original.customerType === 'regular' ? 'primary' : 'default'}>
            {CUSTOMER_TYPE_LABELS[row.original.customerType] || row.original.customerType}
          </Badge>
        ),
      },
      {
        id: 'linkedPatients',
        header: 'Patients',
        cell: ({ row }) => {
          const count = patientCountMap.get(row.original.id) || 0
          return <Badge variant={count > 0 ? 'primary' : 'default'}>{count}</Badge>
        },
      },
      {
        accessorKey: 'totalPurchases',
        header: 'Total Purchases',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold">{formatCurrency(row.original.totalPurchases)}</div>
            <div className="text-[10px] text-[#7B8494]">{row.original.totalOrders} orders</div>
          </div>
        ),
      },
      {
        accessorKey: 'outstandingBalance',
        header: 'Outstanding Due',
        cell: ({ row }) =>
          row.original.outstandingBalance > 0 ? (
            <span className="font-bold text-[#D94B4B]">
              {formatCurrency(row.original.outstandingBalance)}
            </span>
          ) : (
            <Badge variant="success">Settled</Badge>
          ),
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => {
          const c = row.original
          return (
            <div className="flex items-center gap-1">
              <Button size="icon" variant="ghost" title="View Customer Details" onClick={() => setViewing(c)}>
                <Eye className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                title="Print Customer Statement"
                onClick={() =>
                  printCustomerStatement(
                    c,
                    sales.filter((s) => s.customerId === c.id),
                    payments.filter((p) => p.entityId === c.id),
                    settings
                  )
                }
              >
                <Printer className="h-3.5 w-3.5" />
              </Button>
              {c.outstandingBalance > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setPaying(c)
                    setPayAmount(String(c.outstandingBalance))
                    setPayRef('')
                  }}
                >
                  <Banknote className="h-3.5 w-3.5 text-[#299D50]" />
                  Collect
                </Button>
              )}
              <Button
                size="icon"
                variant="ghost"
                title="Edit Customer"
                onClick={() => {
                  setEditing(c)
                  setFormOpen(true)
                }}
              >
                <Edit className="h-3.5 w-3.5" />
              </Button>
              {!c.isDefaultWalkIn && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="text-[#D94B4B]"
                  title="Delete / Archive Customer"
                  onClick={() => setDeleting(c)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          )
        },
      },
    ],
    [patientCountMap, sales, payments, settings]
  )

  const customerSales = useMemo(
    () => (viewing ? sales.filter((s) => s.customerId === viewing.id) : []),
    [viewing, sales]
  )
  const customerPayments = useMemo(
    () => (viewing ? payments.filter((p) => p.entityId === viewing.id) : []),
    [viewing, payments]
  )
  const customerPatients = useMemo(
    () => (viewing ? patients.filter((p) => p.linkedCustomerId === viewing.id) : []),
    [viewing, patients]
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Customer Management"
        subtitle="Manage pharmacy purchasers, linked family/patient profiles, credit balances, and account statements in BDT."
        breadcrumbs={[{ label: 'People & Clinical' }, { label: 'Customers' }]}
        actions={
          <Button
            onClick={() => {
              setEditing(null)
              setFormOpen(true)
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Customer
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StatCard
          label="Active Customers"
          value={stats.active}
          subtext={`${customers.length} total accounts`}
          icon={<Users className="h-4 w-4" />}
        />
        <StatCard label="Cumulative Sales" value={formatCurrency(stats.totalSales)} tone="success" />
        <StatCard
          label="Outstanding Receivables"
          value={formatCurrency(stats.totalDue)}
          subtext={`${stats.withDue} customer(s) with due`}
          tone="danger"
        />
      </div>

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search by Customer ID, name, or phone..."
        toolbarRight={
          <>
            <Select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="w-40 h-8"
            >
              <option value="all">All Types</option>
              <option value="general">General Customer</option>
              <option value="regular">Regular Customer</option>
              <option value="wholesale">Wholesale Customer</option>
              <option value="clinic">Clinic</option>
              <option value="doctor">Doctor</option>
              <option value="walk_in">Walk-in Customer</option>
            </Select>
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-32 h-8"
            >
              <option value="active">Active</option>
              <option value="all">All Status</option>
              <option value="inactive">Inactive</option>
              <option value="archived">Archived</option>
            </Select>
          </>
        }
      />

      <AddCustomerModal open={formOpen} onOpenChange={setFormOpen} editingCustomer={editing} />

      <AddPatientModal
        open={Boolean(addPatientForCustomer)}
        onOpenChange={(o) => !o && setAddPatientForCustomer(null)}
        defaultCustomerId={addPatientForCustomer?.id}
      />

      {/* Customer Details Modal */}
      <Modal
        open={Boolean(viewing)}
        onOpenChange={(o) => !o && setViewing(null)}
        title={viewing ? `${viewing.name} (${viewing.customerCode})` : 'Customer Profile'}
        maxWidthClass="max-w-2xl"
        footer={
          viewing && (
            <>
              <Button
                variant="secondary"
                onClick={() => setAddPatientForCustomer(viewing)}
              >
                <HeartPulse className="h-3.5 w-3.5" />
                Add Linked Patient
              </Button>
              <Button
                onClick={() =>
                  printCustomerStatement(viewing, customerSales, customerPayments, settings)
                }
              >
                <Printer className="h-3.5 w-3.5" />
                Print Customer Statement
              </Button>
            </>
          )
        }
      >
        {viewing && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3">
              <div>
                <span className="text-[#7B8494] block">Phone</span>
                <span className="font-semibold">{viewing.phone}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Customer Type</span>
                <span className="font-semibold">
                  {CUSTOMER_TYPE_LABELS[viewing.customerType] || viewing.customerType}
                </span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Total Purchases</span>
                <span className="font-bold text-[#328CC6]">
                  {formatCurrency(viewing.totalPurchases)}
                </span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Outstanding Due</span>
                <span className="font-bold text-[#D94B4B]">
                  {formatCurrency(viewing.outstandingBalance)}
                </span>
              </div>
            </div>

            <div>
              <h4 className="font-bold text-[#202B3C] mb-2">
                Linked Patients ({customerPatients.length})
              </h4>
              {customerPatients.length === 0 ? (
                <p className="text-[#7B8494]">No patient profiles linked to this customer yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {customerPatients.map((pt) => (
                    <div
                      key={pt.id}
                      className="rounded border border-[#E5EAF0] bg-white p-2.5 flex items-center justify-between"
                    >
                      <div>
                        <div className="font-semibold text-[#202B3C]">{pt.name}</div>
                        <div className="text-[10px] text-[#7B8494]">
                          {pt.patientCode}
                          {pt.age !== undefined ? ` • Age ${pt.age}` : ''}
                          {pt.bloodGroup ? ` • ${pt.bloodGroup}` : ''}
                        </div>
                      </div>
                      <Badge variant={pt.status === 'archived' ? 'default' : 'primary'}>
                        {pt.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="font-bold text-[#202B3C] mb-2">
                Purchase History ({customerSales.length})
              </h4>
              {customerSales.length === 0 ? (
                <p className="text-[#7B8494]">No invoices yet.</p>
              ) : (
                <div className="divide-y divide-[#F1F5F9] border border-[#E5EAF0] rounded">
                  {customerSales.map((s) => (
                    <div key={s.id} className="p-2 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-[#328CC6]">{s.invoiceNumber}</span>
                        {s.patientName && (
                          <span className="ml-2 text-[#202B3C]">Patient: {s.patientName}</span>
                        )}
                        <span className="text-[#7B8494] ml-2">{formatDateTime(s.createdAt)}</span>
                      </div>
                      <div className="font-semibold">{formatCurrency(s.grandTotal)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="font-bold text-[#202B3C] mb-2">
                Payment History ({customerPayments.length})
              </h4>
              {customerPayments.length === 0 ? (
                <p className="text-[#7B8494]">No payments recorded yet.</p>
              ) : (
                <div className="divide-y divide-[#F1F5F9] border border-[#E5EAF0] rounded">
                  {customerPayments.map((p) => (
                    <div key={p.id} className="p-2 flex items-center justify-between">
                      <div>
                        <span className="font-semibold">{p.paymentNumber}</span>
                        <span className="text-[#7B8494] ml-2 uppercase">{p.method}</span>
                        <span className="text-[#7B8494] ml-2">{formatDate(p.createdAt)}</span>
                      </div>
                      <div className="font-semibold text-[#299D50]">{formatCurrency(p.amount)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Collect Due Modal */}
      <Modal
        open={Boolean(paying)}
        onOpenChange={(o) => !o && setPaying(null)}
        title={`Collect Due — ${paying?.name || ''}`}
        description={`Current outstanding balance: ${formatCurrency(paying?.outstandingBalance || 0)}`}
        maxWidthClass="max-w-sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPaying(null)}>
              Cancel
            </Button>
            <Button variant="success" onClick={handleDueCollect}>
              Record Payment
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <Label htmlFor="collect-amt">Amount Collected (BDT ৳)</Label>
            <Input
              id="collect-amt"
              type="number"
              step="0.01"
              min="0.01"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="collect-method">Payment Method</Label>
            <Select
              id="collect-method"
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as Exclude<PaymentMethod, 'split'>)}
            >
              <option value="cash">Cash</option>
              <option value="bkash">bKash</option>
              <option value="nagad">Nagad</option>
              <option value="rocket">Rocket</option>
              <option value="card">Card</option>
              <option value="bank_transfer">Bank Transfer</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="collect-ref">Transaction Ref (optional)</Label>
            <Input id="collect-ref" value={payRef} onChange={(e) => setPayRef(e.target.value)} />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete or Archive Customer?"
        message={`Remove "${deleting?.name}"? Customers with existing sales or linked patients will be archived safely to preserve historical records.`}
        confirmLabel="Confirm"
        onConfirm={async () => {
          if (!deleting) return
          try {
            const res = await deleteCustomer(deleting.id)
            if (res.archived) {
              toast.info(`"${deleting.name}" archived to preserve linked transactions`, {
                icon: <Archive className="h-4 w-4" />,
              })
            } else {
              toast.success(`"${deleting.name}" deleted`)
            }
            setDeleting(null)
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Action failed')
          }
        }}
      />
    </div>
  )
}
