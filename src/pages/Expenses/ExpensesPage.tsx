import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Download, Edit, FolderPlus, Plus, Trash2, Wallet } from 'lucide-react'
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
import { expenseSchema, type ExpenseFormValues } from '@/schemas'
import { useExpenseCategories, useExpenses } from '@/hooks/useData'
import {
  createExpense,
  createExpenseCategory,
  deleteExpense,
  updateExpense,
} from '@/services/pharmacyService'
import { toLocalDateKey } from '@/utils/calculations'
import { formatCurrency } from '@/utils/currency'
import { formatDate } from '@/utils/date'
import { exportToCsv } from '@/utils/export'
import type { Expense } from '@/types'

export function ExpensesPage() {
  const expenses = useExpenses()
  const categories = useExpenseCategories()

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Expense | null>(null)
  const [deleting, setDeleting] = useState<Expense | null>(null)
  const [catModalOpen, setCatModalOpen] = useState(false)
  const [newCatName, setNewCatName] = useState('')
  const [catFilter, setCatFilter] = useState('all')
  const [datePreset, setDatePreset] = useState<'all' | 'today' | 'month' | 'custom'>('all')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')

  const today = toLocalDateKey(new Date().toISOString())
  const monthPrefix = today.slice(0, 7)

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ExpenseFormValues>({
    resolver: zodResolver(expenseSchema) as never,
  })

  const openCreate = () => {
    setEditing(null)
    reset({
      categoryId: categories[0]?.id || '',
      title: '',
      amount: 0,
      expenseDate: today,
      paymentMethod: 'cash',
      referenceNo: '',
      notes: '',
    })
    setFormOpen(true)
  }

  const openEdit = (e: Expense) => {
    setEditing(e)
    reset({
      categoryId: e.categoryId,
      title: e.title,
      amount: e.amount,
      expenseDate: e.expenseDate,
      paymentMethod: e.paymentMethod,
      referenceNo: e.referenceNo || '',
      notes: e.notes || '',
    })
    setFormOpen(true)
  }

  const onSubmit = async (values: ExpenseFormValues) => {
    try {
      if (editing) {
        await updateExpense(editing.id, values)
        toast.success('Expense updated')
      } else {
        await createExpense(values)
        toast.success('Expense recorded')
      }
      setFormOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save expense')
    }
  }

  const filtered = useMemo(() => {
    return expenses.filter((e) => {
      if (catFilter !== 'all' && e.categoryId !== catFilter) return false
      if (datePreset === 'today' && e.expenseDate !== today) return false
      if (datePreset === 'month' && e.expenseDate.slice(0, 7) !== monthPrefix) return false
      if (datePreset === 'custom') {
        if (customFrom && e.expenseDate < customFrom) return false
        if (customTo && e.expenseDate > customTo) return false
      }
      return true
    })
  }, [expenses, catFilter, datePreset, today, monthPrefix, customFrom, customTo])

  const stats = useMemo(() => {
    const daily = expenses
      .filter((e) => e.expenseDate === today)
      .reduce((s, e) => s + e.amount, 0)
    const monthly = expenses
      .filter((e) => e.expenseDate.slice(0, 7) === monthPrefix)
      .reduce((s, e) => s + e.amount, 0)
    const total = expenses.reduce((s, e) => s + e.amount, 0)
    const filteredTotal = filtered.reduce((s, e) => s + e.amount, 0)
    return { daily, monthly, total, filteredTotal }
  }, [expenses, filtered, today, monthPrefix])

  const columns = useMemo<ColumnDef<Expense, unknown>[]>(
    () => [
      { accessorKey: 'expenseNumber', header: 'Voucher #' },
      {
        accessorKey: 'expenseDate',
        header: 'Date',
        cell: ({ row }) => formatDate(row.original.expenseDate),
      },
      {
        accessorKey: 'title',
        header: 'Expense Title',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-[#202B3C]">{row.original.title}</div>
            {row.original.notes && (
              <div className="text-[11px] text-[#7B8494]">{row.original.notes}</div>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'categoryName',
        header: 'Category',
        cell: ({ row }) => <Badge variant="default">{row.original.categoryName}</Badge>,
      },
      {
        accessorKey: 'paymentMethod',
        header: 'Method',
        cell: ({ row }) => row.original.paymentMethod.replace('_', ' ').toUpperCase(),
      },
      {
        accessorKey: 'amount',
        header: 'Amount (BDT)',
        cell: ({ row }) => (
          <span className="font-bold text-[#D94B4B]">{formatCurrency(row.original.amount)}</span>
        ),
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex items-center gap-1">
            <Button size="icon" variant="ghost" onClick={() => openEdit(row.original)}>
              <Edit className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="text-[#D94B4B]"
              onClick={() => setDeleting(row.original)}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ),
      },
    ],
    []
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Expense Management"
        subtitle="Track daily and monthly operational expenses by category in BDT."
        breadcrumbs={[{ label: 'Finance & System' }, { label: 'Expenses' }]}
        actions={
          <>
            <Button variant="secondary" onClick={() => setCatModalOpen(true)}>
              <FolderPlus className="h-3.5 w-3.5" />
              New Category
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                exportToCsv(
                  filtered.map((e) => ({
                    Voucher: e.expenseNumber,
                    Date: e.expenseDate,
                    Title: e.title,
                    Category: e.categoryName,
                    Method: e.paymentMethod,
                    AmountBDT: e.amount,
                  })),
                  'demo-pharmacy-expenses.csv'
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </Button>
            <Button onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" />
              Add Expense
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <StatCard
          label="Today's Expense"
          value={formatCurrency(stats.daily)}
          icon={<Wallet className="h-4 w-4" />}
          tone="warning"
        />
        <StatCard label="This Month's Expense" value={formatCurrency(stats.monthly)} tone="danger" />
        <StatCard label="Filtered Period Total" value={formatCurrency(stats.filteredTotal)} subtext={`${filtered.length} voucher(s)`} tone="primary" />
        <StatCard label="All-Time Expenses" value={formatCurrency(stats.total)} tone="neutral" />
      </div>

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search expenses by title, voucher, category..."
        toolbarRight={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter expenses by date"
              value={datePreset}
              onChange={(e) => setDatePreset(e.target.value as 'all' | 'today' | 'month' | 'custom')}
              className="w-36 h-8"
            >
              <option value="all">All Dates</option>
              <option value="today">Today</option>
              <option value="month">This Month</option>
              <option value="custom">Custom Range</option>
            </Select>
            {datePreset === 'custom' && (
              <>
                <Input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="w-36 h-8"
                  aria-label="Expense from date"
                />
                <Input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="w-36 h-8"
                  aria-label="Expense to date"
                />
              </>
            )}
            <Select
              aria-label="Filter expenses by category"
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="w-44 h-8"
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
        }
      />

      <Modal
        open={formOpen}
        onOpenChange={setFormOpen}
        title={editing ? 'Edit Expense' : 'Record New Expense'}
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSubmit(onSubmit)} disabled={isSubmitting}>
              Save Expense
            </Button>
          </>
        }
      >
        <form className="space-y-3" onSubmit={handleSubmit(onSubmit)}>
          <div>
            <Label>Category *</Label>
            <Select {...register('categoryId')}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Expense Title *</Label>
            <Input {...register('title')} placeholder="e.g. Monthly Electricity Bill" />
            {errors.title && <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.title.message}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Amount (BDT ৳) *</Label>
              <Input type="number" step="0.01" min="0.01" {...register('amount')} />
              {errors.amount && (
                <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.amount.message}</p>
              )}
            </div>
            <div>
              <Label>Expense Date *</Label>
              <Input type="date" {...register('expenseDate')} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Payment Method</Label>
              <Select {...register('paymentMethod')}>
                <option value="cash">Cash</option>
                <option value="bkash">bKash</option>
                <option value="nagad">Nagad</option>
                <option value="rocket">Rocket</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="card">Card</option>
              </Select>
            </div>
            <div>
              <Label>Reference #</Label>
              <Input {...register('referenceNo')} />
            </div>
          </div>
          <div>
            <Label>Notes</Label>
            <Input {...register('notes')} />
          </div>
        </form>
      </Modal>

      <Modal
        open={catModalOpen}
        onOpenChange={setCatModalOpen}
        title="Add Expense Category"
        maxWidthClass="max-w-sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCatModalOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={async () => {
                if (!newCatName.trim()) return
                await createExpenseCategory(newCatName.trim())
                toast.success('Expense category added')
                setNewCatName('')
                setCatModalOpen(false)
              }}
            >
              Add Category
            </Button>
          </>
        }
      >
        <div>
          <Label>Category Name *</Label>
          <Input
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            placeholder="e.g. Equipment Maintenance"
          />
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete Expense?"
        message={`Delete expense "${deleting?.title}" (${formatCurrency(deleting?.amount || 0)})?`}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!deleting) return
          await deleteExpense(deleting.id)
          toast.success('Expense deleted')
          setDeleting(null)
        }}
      />
    </div>
  )
}
