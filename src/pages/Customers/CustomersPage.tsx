import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
  Archive,
  Award,
  Banknote,
  Edit,
  Eye,
  HeartPulse,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  TrendingUp,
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
  useLoyaltyTransactions,
  usePatients,
  usePayments,
  usePrescriptions,
  useSaleItems,
  useSales,
  useSettings,
} from '@/hooks/useData'
import {
  adjustCustomerLoyaltyPoints,
  deleteCustomer,
  recordCustomerDuePayment,
} from '@/services/pharmacyService'
import { calculateCustomerBuyingBehavior } from '@/utils/calculations'
import { formatCurrency } from '@/utils/currency'
import { formatDate, formatDateTime } from '@/utils/date'
import { printCustomerStatement } from '@/utils/printTemplates'
import type { Customer, PaymentMethod } from '@/types'

export function CustomersPage() {
  const customers = useCustomers()
  const patients = usePatients()
  const sales = useSales()
  const saleItems = useSaleItems()
  const prescriptions = usePrescriptions()
  const loyaltyTxns = useLoyaltyTransactions()
  const payments = usePayments()
  const settings = useSettings()

  const [tab, setTab] = useState<'list' | 'behavior'>('list')
  const [typeFilter, setTypeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('active')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Customer | null>(null)
  const [viewing, setViewing] = useState<Customer | null>(null)
  const [loyaltyModalCustomer, setLoyaltyModalCustomer] = useState<Customer | null>(null)
  const [loyaltyAction, setLoyaltyAction] = useState<'earn' | 'redeem'>('redeem')
  const [loyaltyPts, setLoyaltyPts] = useState('10')
  const [loyaltyNotes, setLoyaltyNotes] = useState('')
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

  const allBehaviors = useMemo(
    () =>
      customers
        .filter((c) => (c.status || 'active') === 'active' && !c.isDefaultWalkIn)
        .map((c) =>
          calculateCustomerBuyingBehavior({
            customer: c,
            sales,
            saleItems,
            prescriptions,
          })
        )
        .sort((a, b) => b.lifetimeNetSpend - a.lifetimeNetSpend),
    [customers, sales, saleItems, prescriptions]
  )

  const stats = useMemo(() => {
    const active = customers.filter((c) => (c.status || 'active') === 'active').length
    const totalDue = customers.reduce((s, c) => s + c.outstandingBalance, 0)
    const totalSales = customers.reduce((s, c) => s + c.totalPurchases, 0)
    const withDue = customers.filter((c) => c.outstandingBalance > 0).length
    const totalLoyaltyPoints = customers.reduce((s, c) => s + Math.max(0, Math.floor(c.loyaltyPoints ?? 0)), 0)
    const refillAlertsCount = allBehaviors.reduce((s, b) => s + b.recurringRefillAlerts.length, 0)
    return { active, totalDue, totalSales, withDue, totalLoyaltyPoints, refillAlertsCount }
  }, [customers, allBehaviors])

  const handleLoyaltySubmit = async () => {
    if (!loyaltyModalCustomer) return
    const pts = Math.floor(Number(loyaltyPts) || 0)
    if (pts <= 0) {
      toast.error('Enter a positive number of points')
      return
    }
    try {
      const txn = await adjustCustomerLoyaltyPoints({
        customerId: loyaltyModalCustomer.id,
        type: loyaltyAction,
        points: pts,
        notes: loyaltyNotes || (loyaltyAction === 'redeem' ? 'Points redeemed at counter' : 'Bonus loyalty points'),
      })
      toast.success(
        `${loyaltyModalCustomer.name}: ${txn.points > 0 ? '+' : ''}${txn.points} pts (New balance: ${txn.balanceAfter} pts)`
      )
      setLoyaltyModalCustomer(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Loyalty update failed')
    }
  }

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
  const viewingBehavior = useMemo(
    () =>
      viewing
        ? calculateCustomerBuyingBehavior({
            customer: viewing,
            sales,
            saleItems,
            prescriptions,
          })
        : null,
    [viewing, sales, saleItems, prescriptions]
  )
  const viewingLoyaltyTxns = useMemo(
    () => (viewing ? loyaltyTxns.filter((t) => t.customerId === viewing.id) : []),
    [viewing, loyaltyTxns]
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Customer Management & CRM"
        subtitle="Manage pharmacy purchasers, buying behavior analytics, recurring prescription refills, loyalty points, and credit balances."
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

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <StatCard
          label="Active Customers"
          value={stats.active}
          subtext={`${customers.length} total accounts`}
          icon={<Users className="h-4 w-4" />}
        />
        <StatCard label="Cumulative Sales" value={formatCurrency(stats.totalSales)} tone="success" />
        <StatCard
          label="Loyalty Points Pool"
          value={stats.totalLoyaltyPoints.toLocaleString()}
          subtext={`${stats.refillAlertsCount} recurring refill alert(s)`}
          icon={<Award className="h-4 w-4" />}
          tone="primary"
        />
        <StatCard
          label="Outstanding Receivables"
          value={formatCurrency(stats.totalDue)}
          subtext={`${stats.withDue} customer(s) with due`}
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
          Customer List ({filtered.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('behavior')}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
            tab === 'behavior'
              ? 'bg-[#328CC6] text-white'
              : 'bg-white border border-[#E5EAF0] text-[#202B3C] hover:bg-[#F8FAFC]'
          }`}
        >
          Buying Behavior &amp; Loyalty ({allBehaviors.length})
        </button>
      </div>

      {tab === 'list' ? (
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
      ) : (
        <div className="rounded-lg border border-[#E5EAF0] bg-white overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Customer</th>
                <th className="px-3 py-2.5 font-semibold text-right">Orders</th>
                <th className="px-3 py-2.5 font-semibold text-right">Net Lifetime Spend</th>
                <th className="px-3 py-2.5 font-semibold text-right">Avg Basket</th>
                <th className="px-3 py-2.5 font-semibold">Top Medicine</th>
                <th className="px-3 py-2.5 font-semibold text-center">Refill Alerts</th>
                <th className="px-3 py-2.5 font-semibold text-right">Loyalty Pts</th>
                <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {allBehaviors.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-8 text-center text-[#7B8494]">
                    No registered customer buying behavior data yet.
                  </td>
                </tr>
              ) : (
                allBehaviors.map((b) => {
                  const cust = customers.find((c) => c.id === b.customerId)
                  const topMed = b.topProducts[0]
                  return (
                    <tr key={b.customerId}>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-[#202B3C]">{b.customerName}</div>
                        <div className="text-[10px] text-[#7B8494]">
                          {b.lastPurchaseAt ? `Last visit: ${formatDate(b.lastPurchaseAt)}` : 'No invoices yet'}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">{b.totalOrders}</td>
                      <td className="px-3 py-2 text-right font-bold text-[#328CC6]">
                        {formatCurrency(b.lifetimeNetSpend)}
                      </td>
                      <td className="px-3 py-2 text-right">{formatCurrency(b.averageBasketValue)}</td>
                      <td className="px-3 py-2">
                        {topMed ? (
                          <div>
                            <span className="font-medium">{topMed.productName}</span>
                            <span className="text-[10px] text-[#7B8494] ml-1">({topMed.totalNetUnits} u)</span>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2 text-center">
                        {b.recurringRefillAlerts.length > 0 ? (
                          <Badge variant="warning">
                            <RefreshCw className="h-3 w-3 mr-1 inline" />
                            {b.recurringRefillAlerts.length} Due
                          </Badge>
                        ) : (
                          <span className="text-[#7B8494]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-bold text-[#299D50]">
                        {b.loyaltyPoints} pts
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {cust && (
                            <>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setViewing(cust)}
                              >
                                <TrendingUp className="h-3 w-3" />
                                Insights
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  setLoyaltyModalCustomer(cust)
                                  setLoyaltyAction(b.loyaltyPoints > 0 ? 'redeem' : 'earn')
                                  setLoyaltyPts('10')
                                  setLoyaltyNotes('')
                                }}
                              >
                                <Award className="h-3 w-3 text-[#299D50]" />
                                Points
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      )}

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
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3">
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
                <span className="text-[#7B8494] block">Net Lifetime Spend</span>
                <span className="font-bold text-[#328CC6]">
                  {formatCurrency(viewingBehavior?.lifetimeNetSpend ?? viewing.totalPurchases)}
                </span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Loyalty Points</span>
                <span className="font-bold text-[#299D50]">
                  {viewingBehavior?.loyaltyPoints ?? 0} pts
                </span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Outstanding Due</span>
                <span className="font-bold text-[#D94B4B]">
                  {formatCurrency(viewing.outstandingBalance)}
                </span>
              </div>
            </div>

            {viewingBehavior && (
              <div className="space-y-3 rounded-lg border border-[#E5EAF0] bg-white p-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-[#202B3C]">
                    Buying Behavior (6-Month Spending &amp; Top Medicines)
                  </h4>
                  <span className="text-[11px] text-[#7B8494]">
                    Avg Basket: <strong>{formatCurrency(viewingBehavior.averageBasketValue)}</strong>
                  </span>
                </div>
                <div className="grid grid-cols-6 gap-1.5">
                  {viewingBehavior.monthlySpending.map((m) => (
                    <div
                      key={m.monthKey}
                      className="rounded border border-[#E5EAF0] bg-[#F8FAFC] p-1.5 text-center"
                    >
                      <div className="text-[10px] text-[#7B8494]">{m.label.slice(0, 3)}</div>
                      <div className="font-bold text-[#328CC6] text-[11px]">
                        {formatCurrency(m.netSpend)}
                      </div>
                      <div className="text-[9px] text-[#7B8494]">{m.ordersCount} ord</div>
                    </div>
                  ))}
                </div>
                {viewingBehavior.recurringRefillAlerts.length > 0 && (
                  <div className="rounded border border-[#F5D69E] bg-[#FEF6E7] p-2 text-[#92400E]">
                    <strong>Recurring Refill Reminders:</strong>{' '}
                    {viewingBehavior.recurringRefillAlerts
                      .map((r) => `${r.productName} (${r.daysSinceLastPurchase}d ago)`)
                      .join(', ')}
                  </div>
                )}
                {viewingBehavior.topProducts.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {viewingBehavior.topProducts.slice(0, 5).map((tp) => (
                      <Badge key={tp.productId} variant="default">
                        {tp.productName} ({tp.totalNetUnits} u • {formatCurrency(tp.totalNetSpend)})
                      </Badge>
                    ))}
                  </div>
                )}
                {viewingLoyaltyTxns.length > 0 && (
                  <div className="text-[11px] text-[#5A6577] border-t border-[#F1F5F9] pt-2">
                    <strong>Recent Loyalty Activity:</strong>{' '}
                    {viewingLoyaltyTxns
                      .slice(0, 3)
                      .map((t) => `${t.points > 0 ? '+' : ''}${t.points} pts (${t.type})`)
                      .join(' • ')}
                  </div>
                )}
              </div>
            )}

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
      <Modal
        open={Boolean(loyaltyModalCustomer)}
        onOpenChange={(o) => !o && setLoyaltyModalCustomer(null)}
        title={`Loyalty Points — ${loyaltyModalCustomer?.name || ''}`}
        description={`Current balance: ${Math.max(0, Math.floor(loyaltyModalCustomer?.loyaltyPoints ?? 0))} points`}
        maxWidthClass="max-w-sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setLoyaltyModalCustomer(null)}>
              Cancel
            </Button>
            <Button onClick={handleLoyaltySubmit}>Update Points</Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <Label htmlFor="loy-action">Action</Label>
            <Select
              id="loy-action"
              value={loyaltyAction}
              onChange={(e) => setLoyaltyAction(e.target.value as 'earn' | 'redeem')}
            >
              <option value="earn">Award Bonus Points (+)</option>
              <option value="redeem">Redeem Points (−)</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="loy-pts">Points *</Label>
            <Input
              id="loy-pts"
              type="number"
              min="1"
              value={loyaltyPts}
              onChange={(e) => setLoyaltyPts(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="loy-notes">Notes</Label>
            <Input
              id="loy-notes"
              value={loyaltyNotes}
              onChange={(e) => setLoyaltyNotes(e.target.value)}
              placeholder="e.g. Counter reward redemption"
            />
          </div>
        </div>
      </Modal>
    </div>
  )
}
