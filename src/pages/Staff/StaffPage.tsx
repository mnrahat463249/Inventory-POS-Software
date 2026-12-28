import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  Banknote,
  CalendarDays,
  CheckCircle2,
  Download,
  Edit,
  Plus,
  Shield,
  Trash2,
  UserCheck,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Input,
  Label,
  Modal,
  PageHeader,
  Select,
} from '@/components/common/ui'
import { ROLE_PERMISSIONS } from '@/database/seed'
import { staffSchema, type StaffFormValues } from '@/schemas'
import {
  useActiveStaff,
  useActivityLogs,
  useMasterRecords,
  usePayrollRecords,
  useSales,
  useStaff,
  useStaffAttendance,
} from '@/hooks/useData'
import {
  createStaffMember,
  deleteStaffMember,
  disburseEmployeePayroll,
  generateEmployeePayroll,
  recordStaffAttendance,
  updateStaffMember,
} from '@/services/pharmacyService'
import { useAuthStore } from '@/store/useAuthStore'
import { buildEmployeePerformanceReport, toLocalDateKey } from '@/utils/calculations'
import { formatCurrency } from '@/utils/currency'
import { formatDateTime } from '@/utils/date'
import { exportToCsv } from '@/utils/export'
import type {
  AttendanceStatus,
  PaymentMethod,
  PayrollRecord,
  PermissionKey,
  StaffMember,
  StaffRole,
} from '@/types'

const WEEKDAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']

const ALL_ROLES: StaffRole[] = [
  'Super Admin',
  'Admin',
  'Manager',
  'Cashier',
  'Pharmacist',
  'Inventory Manager',
]

const ALL_PERMISSIONS: { key: PermissionKey; label: string }[] = [
  { key: 'pos.access', label: 'Access POS Terminal' },
  { key: 'pos.discount', label: 'Apply POS Discounts' },
  { key: 'products.view', label: 'View Products' },
  { key: 'products.manage', label: 'Create / Edit / Delete Products' },
  { key: 'inventory.view', label: 'View Inventory & Batches' },
  { key: 'inventory.manage', label: 'Adjust Stock & Batches' },
  { key: 'purchases.view', label: 'View Purchases' },
  { key: 'purchases.manage', label: 'Create & Receive Purchases' },
  { key: 'sales.view', label: 'View Sales & Invoices' },
  { key: 'sales.return', label: 'Process Returns & Refunds' },
  { key: 'customers.manage', label: 'Manage Customers' },
  { key: 'patients.view_medical', label: 'View Sensitive Patient Medical Notes' },
  { key: 'suppliers.manage', label: 'Manage Suppliers' },
  { key: 'expenses.manage', label: 'Manage Expenses' },
  { key: 'reports.view', label: 'View Financial Reports' },
  { key: 'staff.manage', label: 'Manage Staff & Roles' },
  { key: 'settings.manage', label: 'Modify System Settings' },
]

export function StaffPage() {
  const staff = useStaff()
  const logs = useActivityLogs()
  const sales = useSales()
  const attendance = useStaffAttendance()
  const payrolls = usePayrollRecords()
  const designations = useMasterRecords('designation')
  const { activeStaff } = useActiveStaff()

  const todayDate = toLocalDateKey(new Date().toISOString())
  const currentMonth = todayDate.slice(0, 7)

  const [tab, setTab] = useState<'staff' | 'attendance' | 'payroll' | 'report' | 'permissions' | 'logs'>('staff')
  const [logModuleFilter, setLogModuleFilter] = useState('all')
  const [logSearch, setLogSearch] = useState('')
  const [attDate, setAttDate] = useState(todayDate)
  const [payrollMonth, setPayrollMonth] = useState(currentMonth)
  const [bonusMap, setBonusMap] = useState<Record<string, string>>({})
  const [deductMap, setDeductMap] = useState<Record<string, string>>({})
  const [disbursing, setDisbursing] = useState<PayrollRecord | null>(null)
  const [disburseMethod, setDisburseMethod] = useState<Exclude<PaymentMethod, 'split'>>('cash')
  const [postToExpense, setPostToExpense] = useState(true)

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<StaffMember | null>(null)
  const [selectedPermissions, setSelectedPermissions] = useState<PermissionKey[]>([])
  const [designation, setDesignation] = useState('')
  const [baseSalary, setBaseSalary] = useState('18000')
  const [commissionRatePct, setCommissionRatePct] = useState('1')
  const [weeklyOffDays, setWeeklyOffDays] = useState<string[]>(['Friday'])
  const [defaultShift, setDefaultShift] = useState('Full Day (9 AM - 9 PM)')
  const [staffPinInput, setStaffPinInput] = useState('')
  const [deleting, setDeleting] = useState<StaffMember | null>(null)

  const employeeReport = useMemo(
    () =>
      buildEmployeePerformanceReport({
        staff,
        sales,
        attendance,
        payrolls,
        monthKey: payrollMonth,
      }),
    [staff, sales, attendance, payrolls, payrollMonth]
  )

  const dayAttendanceMap = useMemo(() => {
    const map = new Map<string, AttendanceStatus>()
    for (const a of attendance) {
      if (a.date === attDate) map.set(a.staffId, a.status)
    }
    return map
  }, [attendance, attDate])

  const logModules = useMemo(
    () => Array.from(new Set(logs.map((l) => l.module))).sort(),
    [logs]
  )

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase()
    return logs.filter((l) => {
      if (logModuleFilter !== 'all' && l.module !== logModuleFilter) return false
      if (
        q &&
        !`${l.staffName} ${l.module} ${l.action} ${l.details}`.toLowerCase().includes(q)
      ) {
        return false
      }
      return true
    })
  }, [logs, logModuleFilter, logSearch])

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<StaffFormValues>({
    resolver: zodResolver(staffSchema) as never,
  })

  const openCreate = () => {
    setEditing(null)
    reset({ name: '', email: '', phone: '', role: 'Cashier', status: 'active' })
    setSelectedPermissions(ROLE_PERMISSIONS.Cashier)
    setDesignation('Senior Cashier')
    setBaseSalary('18000')
    setCommissionRatePct('1')
    setWeeklyOffDays(['Friday'])
    setDefaultShift('Full Day (9 AM - 9 PM)')
    setFormOpen(true)
  }

  const openEdit = (m: StaffMember) => {
    setEditing(m)
    reset({ name: m.name, email: m.email, phone: m.phone, role: m.role, status: m.status })
    setSelectedPermissions(m.permissions)
    setDesignation(m.designation || m.role)
    setBaseSalary(String(m.baseSalary ?? 18000))
    setCommissionRatePct(String(m.commissionRatePct ?? 0))
    setWeeklyOffDays(m.weeklyOffDays ?? ['Friday'])
    setDefaultShift(m.defaultShift || 'Full Day (9 AM - 9 PM)')
    setFormOpen(true)
  }

  const onSubmit = async (values: StaffFormValues) => {
    const hrFields = {
      designation: designation.trim() || values.role,
      baseSalary: Math.max(0, Number(baseSalary) || 0),
      commissionRatePct: Math.max(0, Math.min(100, Number(commissionRatePct) || 0)),
      weeklyOffDays,
      defaultShift: defaultShift.trim() || 'Full Day (9 AM - 9 PM)',
    }
    try {
      if (editing) {
        const pinPatch = staffPinInput.trim() ? { pinCode: staffPinInput.trim() } : {}
        await updateStaffMember(editing.id, {
          ...values,
          ...hrFields,
          ...pinPatch,
          permissions: selectedPermissions,
        })
        toast.success(
          staffPinInput.trim()
            ? `Updated staff member "${values.name}" and reset login PIN`
            : `Updated staff member "${values.name}"`
        )
      } else {
        if (staffPinInput.trim().length < 4) {
          toast.error('Please set an initial login PIN (at least 4 characters) for the new staff member.')
          return
        }
        await createStaffMember({
          ...values,
          ...hrFields,
          pinCode: staffPinInput.trim(),
          permissions: selectedPermissions,
        })
        toast.success(`Added staff member "${values.name}"`)
      }
      setStaffPinInput('')
      setFormOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed')
    }
  }

  const togglePermission = (key: PermissionKey) => {
    setSelectedPermissions((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Staff Management, Roles & Permissions"
        subtitle="Manage pharmacy staff accounts, role-based access permissions, attendance, payroll, and audit logs."
        breadcrumbs={[{ label: 'Finance & System' }, { label: 'Staff Management' }]}
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Add Staff Member
          </Button>
        }
      />

      {/* Active Session Banner */}
      <Card className="p-3.5 bg-[#EBF5FB] border-[#CBE3F3] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs">
          <UserCheck className="h-5 w-5 text-[#328CC6]" />
          <div>
            <span className="font-bold text-[#202B3C]">
              Active Simulated Session: {activeStaff?.name || 'Dr. Mahmudul Hasan'}
            </span>
            <span className="text-[#5A6577] ml-2">
              Role: <strong>{activeStaff?.role}</strong> ({activeStaff?.permissions.length || 0}{' '}
              permissions)
            </span>
          </div>
        </div>
        <span className="text-[11px] text-[#328CC6] font-medium">
          PIN-protected role-based access control active
        </span>
      </Card>

      <div className="flex flex-wrap gap-1.5 border-b border-[#E5EAF0] pb-2">
        {(
          [
            ['staff', `Staff Directory (${staff.length})`],
            ['attendance', 'Attendance & Weekend Roster'],
            ['payroll', 'Monthly Salary & Commission'],
            ['report', 'Employee Report'],
            ['permissions', 'Role Permission Matrix'],
            ['logs', `Activity Logs (${logs.length})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              tab === k
                ? 'bg-[#328CC6] text-white'
                : 'bg-white border border-[#E5EAF0] text-[#202B3C]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'staff' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {staff.map((m) => {
            const isActiveUser = m.id === activeStaff?.id
            return (
              <Card key={m.id} className="p-4 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold text-[#202B3C]">{m.name}</h3>
                    <Badge variant="primary">{m.role}</Badge>
                    {isActiveUser && <Badge variant="success">Active Session</Badge>}
                  </div>
                  <div className="text-xs text-[#7B8494] mt-1">
                    {m.email} • {m.phone}
                  </div>
                  <div className="text-[11px] text-[#7B8494] mt-1">
                    {m.designation || m.role} • Salary: {formatCurrency(m.baseSalary ?? 0)} • Comm:{' '}
                    {m.commissionRatePct ?? 0}% • Off: {(m.weeklyOffDays ?? ['Friday']).join(', ')}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {!isActiveUser && m.status === 'active' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        useAuthStore.getState().lock()
                        toast.info(`Locked session. Enter PIN to sign in as ${m.name}.`)
                      }}
                    >
                      Switch via PIN
                    </Button>
                  )}
                  <Button size="icon" variant="ghost" onClick={() => openEdit(m)}>
                    <Edit className="h-3.5 w-3.5" />
                  </Button>
                  {!isActiveUser && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-[#D94B4B]"
                      onClick={() => setDeleting(m)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {tab === 'attendance' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5EAF0] bg-white p-3">
            <div className="flex items-center gap-2 text-xs">
              <CalendarDays className="h-4 w-4 text-[#328CC6]" />
              <span className="font-bold text-[#202B3C]">Daily Attendance &amp; Weekend Roster</span>
            </div>
            <div className="flex items-center gap-2">
              <Label className="mb-0 text-xs">Attendance Date:</Label>
              <Input
                type="date"
                value={attDate}
                onChange={(e) => setAttDate(e.target.value)}
                className="w-40 h-8"
              />
            </div>
          </div>
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                <tr>
                  <th className="p-2.5 font-semibold">Employee</th>
                  <th className="p-2.5 font-semibold">Shift &amp; Weekly Off</th>
                  <th className="p-2.5 font-semibold">Status ({attDate})</th>
                  <th className="p-2.5 font-semibold text-right">Mark Attendance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {staff.map((m) => {
                  const status = dayAttendanceMap.get(m.id)
                  return (
                    <tr key={m.id}>
                      <td className="p-2.5">
                        <div className="font-semibold text-[#202B3C]">{m.name}</div>
                        <div className="text-[10px] text-[#7B8494]">{m.designation || m.role}</div>
                      </td>
                      <td className="p-2.5">
                        <div>{m.defaultShift || 'Full Day (9 AM - 9 PM)'}</div>
                        <div className="text-[10px] text-[#7B8494]">
                          Weekend Off: {(m.weeklyOffDays ?? ['Friday']).join(', ')}
                        </div>
                      </td>
                      <td className="p-2.5">
                        {status ? (
                          <Badge
                            variant={
                              status === 'present'
                                ? 'success'
                                : status === 'absent'
                                  ? 'danger'
                                  : status === 'weekend_off'
                                    ? 'primary'
                                    : 'warning'
                            }
                          >
                            {status.replace('_', ' ').toUpperCase()}
                          </Badge>
                        ) : (
                          <span className="text-[#7B8494]">Unmarked</span>
                        )}
                      </td>
                      <td className="p-2.5 text-right">
                        <div className="flex items-center justify-end gap-1 flex-wrap">
                          {(
                            [
                              ['present', 'Present'],
                              ['half_day', 'Half'],
                              ['leave', 'Leave'],
                              ['weekend_off', 'Weekend Off'],
                              ['absent', 'Absent'],
                            ] as [AttendanceStatus, string][]
                          ).map(([st, lbl]) => (
                            <Button
                              key={st}
                              size="sm"
                              variant={status === st ? 'primary' : 'secondary'}
                              onClick={async () => {
                                await recordStaffAttendance({
                                  staffId: m.id,
                                  date: attDate,
                                  status: st,
                                })
                                toast.success(`${m.name} marked ${lbl} for ${attDate}`)
                              }}
                            >
                              {lbl}
                            </Button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === 'payroll' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5EAF0] bg-white p-3">
            <div className="flex items-center gap-2 text-xs">
              <Banknote className="h-4 w-4 text-[#299D50]" />
              <span className="font-bold text-[#202B3C]">Monthly Salary, Sales Commission &amp; Bonus</span>
            </div>
            <div className="flex items-center gap-2">
              <Label className="mb-0 text-xs">Payroll Month:</Label>
              <Input
                type="month"
                value={payrollMonth}
                onChange={(e) => setPayrollMonth(e.target.value)}
                className="w-40 h-8"
              />
            </div>
          </div>
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                <tr>
                  <th className="p-2.5 font-semibold">Employee</th>
                  <th className="p-2.5 font-semibold text-right">Base Salary</th>
                  <th className="p-2.5 font-semibold text-right">POS Sales ({payrollMonth})</th>
                  <th className="p-2.5 font-semibold text-right">Commission</th>
                  <th className="p-2.5 font-semibold text-right">Bonus (BDT)</th>
                  <th className="p-2.5 font-semibold text-right">Deductions</th>
                  <th className="p-2.5 font-semibold text-right">Net Payable</th>
                  <th className="p-2.5 font-semibold">Status</th>
                  <th className="p-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {employeeReport.map((row) => {
                  const isPaid = row.payrollStatus === 'paid'
                  const bonusVal =
                    bonusMap[row.staffId] !== undefined
                      ? Number(bonusMap[row.staffId]) || 0
                      : row.bonusAmount
                  const deductVal =
                    deductMap[row.staffId] !== undefined
                      ? Number(deductMap[row.staffId]) || 0
                      : row.deductions
                  const liveNet = Math.max(
                    0,
                    row.baseSalary + row.commissionAmount + bonusVal - deductVal
                  )
                  return (
                    <tr key={row.staffId}>
                      <td className="p-2.5">
                        <div className="font-semibold text-[#202B3C]">{row.staffName}</div>
                        <div className="text-[10px] text-[#7B8494]">
                          {row.designation} • P:{row.presentDays} A:{row.absentDays} Off:{row.weekendOffDays}
                        </div>
                      </td>
                      <td className="p-2.5 text-right">{formatCurrency(row.baseSalary)}</td>
                      <td className="p-2.5 text-right">
                        {formatCurrency(row.salesVolume)}
                        <div className="text-[10px] text-[#7B8494]">{row.invoiceCount} inv</div>
                      </td>
                      <td className="p-2.5 text-right text-[#328CC6] font-semibold">
                        {formatCurrency(row.commissionAmount)} ({row.commissionRatePct}%)
                      </td>
                      <td className="p-2.5 text-right">
                        <Input
                          type="number"
                          min="0"
                          disabled={isPaid}
                          value={bonusMap[row.staffId] ?? String(row.bonusAmount)}
                          onChange={(e) =>
                            setBonusMap((prev) => ({ ...prev, [row.staffId]: e.target.value }))
                          }
                          className="w-20 h-7 text-right ml-auto"
                        />
                      </td>
                      <td className="p-2.5 text-right">
                        <Input
                          type="number"
                          min="0"
                          disabled={isPaid}
                          value={deductMap[row.staffId] ?? String(row.deductions)}
                          onChange={(e) =>
                            setDeductMap((prev) => ({ ...prev, [row.staffId]: e.target.value }))
                          }
                          className="w-20 h-7 text-right ml-auto"
                        />
                      </td>
                      <td className="p-2.5 text-right font-bold text-[#202B3C]">
                        {formatCurrency(isPaid ? row.netPayable : liveNet)}
                      </td>
                      <td className="p-2.5">
                        {isPaid ? (
                          <Badge variant="success">Paid ({row.payrollRecord?.payrollNumber})</Badge>
                        ) : row.payrollStatus === 'draft' ? (
                          <Badge variant="warning">Draft ({row.payrollRecord?.payrollNumber})</Badge>
                        ) : (
                          <Badge variant="default">Unprocessed</Badge>
                        )}
                      </td>
                      <td className="p-2.5 text-right">
                        {!isPaid && (
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={async () => {
                                try {
                                  const pr = await generateEmployeePayroll({
                                    staffId: row.staffId,
                                    monthKey: payrollMonth,
                                    bonusAmount: bonusVal,
                                    deductions: deductVal,
                                  })
                                  toast.success(`Generated ${pr.payrollNumber} (${formatCurrency(pr.netPayable)})`)
                                } catch (err) {
                                  toast.error(err instanceof Error ? err.message : 'Payroll generation failed')
                                }
                              }}
                            >
                              Generate
                            </Button>
                            {row.payrollRecord && (
                              <Button
                                size="sm"
                                onClick={() => {
                                  setDisbursing(row.payrollRecord!)
                                  setDisburseMethod('cash')
                                  setPostToExpense(true)
                                }}
                              >
                                Pay Salary
                              </Button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === 'report' && (
        <div className="space-y-3">
          <div className="flex justify-between items-center">
            <div className="text-xs text-[#5A6577]">
              Performance &amp; Attendance Summary for <strong>{payrollMonth}</strong>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                exportToCsv(
                  employeeReport.map((r) => ({
                    Employee: r.staffName,
                    Designation: r.designation,
                    Month: r.monthKey,
                    Invoices: r.invoiceCount,
                    NetSalesBDT: r.salesVolume,
                    BaseSalaryBDT: r.baseSalary,
                    CommissionBDT: r.commissionAmount,
                    BonusBDT: r.bonusAmount,
                    NetPayableBDT: r.netPayable,
                    PresentDays: r.presentDays,
                    AbsentDays: r.absentDays,
                    WeekendOff: r.weekendOffDays,
                    PayrollStatus: r.payrollStatus,
                  })),
                  `employee-report-${payrollMonth}.csv`
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
              Export Employee Report CSV
            </Button>
          </div>
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                <tr>
                  <th className="p-2.5 font-semibold">Employee</th>
                  <th className="p-2.5 font-semibold text-right">Invoices</th>
                  <th className="p-2.5 font-semibold text-right">Net Sales Volume</th>
                  <th className="p-2.5 font-semibold text-right">Commission Earned</th>
                  <th className="p-2.5 font-semibold text-right">Present / Absent / Leave</th>
                  <th className="p-2.5 font-semibold text-right">Net Payroll</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {employeeReport.map((r) => (
                  <tr key={r.staffId}>
                    <td className="p-2.5 font-semibold">{r.staffName}</td>
                    <td className="p-2.5 text-right">{r.invoiceCount}</td>
                    <td className="p-2.5 text-right font-bold text-[#328CC6]">
                      {formatCurrency(r.salesVolume)}
                    </td>
                    <td className="p-2.5 text-right text-[#299D50] font-semibold">
                      {formatCurrency(r.commissionAmount)}
                    </td>
                    <td className="p-2.5 text-right">
                      {r.presentDays} / {r.absentDays} / {r.leaveDays}
                    </td>
                    <td className="p-2.5 text-right font-bold">{formatCurrency(r.netPayable)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === 'permissions' && (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
              <tr>
                <th className="p-3 font-semibold">Permission</th>
                {ALL_ROLES.map((r) => (
                  <th key={r} className="p-3 font-semibold text-center whitespace-nowrap">
                    {r}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {ALL_PERMISSIONS.map((perm) => (
                <tr key={perm.key}>
                  <td className="p-2.5 font-medium text-[#202B3C]">{perm.label}</td>
                  {ALL_ROLES.map((role) => (
                    <td key={role} className="p-2.5 text-center">
                      {ROLE_PERMISSIONS[role].includes(perm.key) ? (
                        <CheckCircle2 className="h-4 w-4 text-[#299D50] mx-auto" />
                      ) : (
                        <span className="text-[#CBD5E1]">—</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'logs' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Search audit logs by staff, action, details..."
                className="w-64 h-8"
              />
              <Select
                aria-label="Filter logs by module"
                value={logModuleFilter}
                onChange={(e) => setLogModuleFilter(e.target.value)}
                className="w-44 h-8"
              >
                <option value="all">All Modules ({logs.length})</option>
                {logModules.map((mod) => (
                  <option key={mod} value={mod}>
                    {mod}
                  </option>
                ))}
              </Select>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                exportToCsv(
                  filteredLogs.map((l) => ({
                    Timestamp: formatDateTime(l.createdAt),
                    Staff: l.staffName,
                    Role: l.staffRole,
                    Module: l.module,
                    Action: l.action,
                    Details: l.details,
                  })),
                  'pharmacy-audit-logs.csv'
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
              Export Audit CSV ({filteredLogs.length})
            </Button>
          </div>
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                <tr>
                  <th className="p-2.5 font-semibold">Timestamp</th>
                  <th className="p-2.5 font-semibold">Staff</th>
                  <th className="p-2.5 font-semibold">Module</th>
                  <th className="p-2.5 font-semibold">Action</th>
                  <th className="p-2.5 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {filteredLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="p-2.5 whitespace-nowrap text-[#7B8494]">
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td className="p-2.5 font-medium">
                      {log.staffName} <span className="text-[#7B8494]">({log.staffRole})</span>
                    </td>
                    <td className="p-2.5">
                      <Badge variant={log.module === 'LASA_SAFETY' ? 'danger' : 'default'}>
                        {log.module}
                      </Badge>
                    </td>
                    <td className="p-2.5 font-semibold">{log.action}</td>
                    <td className="p-2.5 text-[#5A6577]">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      <Modal
        open={formOpen}
        onOpenChange={setFormOpen}
        title={editing ? `Edit Staff — ${editing.name}` : 'Add Staff Member'}
        maxWidthClass="max-w-xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSubmit(onSubmit)} disabled={isSubmitting}>
              Save Staff
            </Button>
          </>
        }
      >
        <form className="space-y-3" onSubmit={handleSubmit(onSubmit)}>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Full Name *</Label>
              <Input {...register('name')} />
              {errors.name && <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.name.message}</p>}
            </div>
            <div>
              <Label>Email *</Label>
              <Input type="email" {...register('email')} />
              {errors.email && <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.email.message}</p>}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label>Phone *</Label>
              <Input {...register('phone')} />
            </div>
            <div>
              <Label>Role</Label>
              <Select
                {...register('role')}
                onChange={(e) => {
                  const role = e.target.value as StaffRole
                  setSelectedPermissions(ROLE_PERMISSIONS[role])
                }}
              >
                {ALL_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Status</Label>
              <Select {...register('status')}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>
            </div>
          </div>

          <div>
            <Label htmlFor="staff-pin-input">
              {editing ? 'Reset Login PIN (Optional — leave blank to keep current)' : 'Initial Login PIN * (min 4 chars)'}
            </Label>
            <Input
              id="staff-pin-input"
              type="password"
              autoComplete="new-password"
              placeholder={editing ? 'Enter new PIN to reset / recover account' : 'Enter initial PIN (min 4 chars)'}
              value={staffPinInput}
              onChange={(e) => setStaffPinInput(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-3 gap-3 border-t border-[#E5EAF0] pt-3">
            <div>
              <Label>Designation</Label>
              {designations.length > 0 ? (
                <Select value={designation} onChange={(e) => setDesignation(e.target.value)}>
                  {designations.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  placeholder="e.g. Registered Pharmacist"
                />
              )}
            </div>
            <div>
              <Label>Base Salary (BDT)</Label>
              <Input
                type="number"
                min="0"
                value={baseSalary}
                onChange={(e) => setBaseSalary(e.target.value)}
              />
            </div>
            <div>
              <Label>Sales Commission (%)</Label>
              <Input
                type="number"
                step="0.1"
                min="0"
                max="100"
                value={commissionRatePct}
                onChange={(e) => setCommissionRatePct(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Default Shift</Label>
              <Input
                value={defaultShift}
                onChange={(e) => setDefaultShift(e.target.value)}
                placeholder="e.g. Morning (9 AM - 5 PM)"
              />
            </div>
            <div>
              <Label>Weekly Days Off</Label>
              <div className="flex flex-wrap gap-1 mt-1">
                {WEEKDAYS.map((day) => {
                  const selected = weeklyOffDays.includes(day)
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() =>
                        setWeeklyOffDays((prev) =>
                          prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
                        )
                      }
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                        selected
                          ? 'bg-[#328CC6] text-white'
                          : 'bg-[#F8FAFC] border border-[#E5EAF0] text-[#5A6577]'
                      }`}
                    >
                      {day.slice(0, 3)}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="border-t border-[#E5EAF0] pt-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#202B3C] mb-2">
              <Shield className="h-3.5 w-3.5 text-[#328CC6]" />
              Granular Permissions
            </div>
            <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
              {ALL_PERMISSIONS.map((p) => (
                <label
                  key={p.key}
                  className="inline-flex items-center gap-2 text-xs text-[#202B3C] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedPermissions.includes(p.key)}
                    onChange={() => togglePermission(p.key)}
                    className="h-3.5 w-3.5 accent-[#328CC6]"
                  />
                  <span>{p.label}</span>
                </label>
              ))}
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete Staff Member?"
        message={`Remove "${deleting?.name}" from staff directory?`}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!deleting) return
          try {
            await deleteStaffMember(deleting.id)
            toast.success('Staff member deleted')
            setDeleting(null)
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Cannot delete staff')
          }
        }}
      />
      <Modal
        open={Boolean(disbursing)}
        onOpenChange={(o) => !o && setDisbursing(null)}
        title={`Disburse Salary — ${disbursing?.staffName || ''}`}
        description={`Payroll ${disbursing?.payrollNumber || ''} (${disbursing?.monthKey || ''})`}
        maxWidthClass="max-w-sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDisbursing(null)}>
              Cancel
            </Button>
            <Button
              onClick={async () => {
                if (!disbursing) return
                try {
                  const paid = await disburseEmployeePayroll({
                    payrollId: disbursing.id,
                    paymentMethod: disburseMethod,
                    postToExpense,
                  })
                  toast.success(
                    `Disbursed ${formatCurrency(paid.netPayable)} to ${paid.staffName}`
                  )
                  setDisbursing(null)
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Disbursement failed')
                }
              }}
            >
              Confirm Salary Payout
            </Button>
          </>
        }
      >
        {disbursing && (
          <div className="space-y-3 text-xs">
            <div className="rounded border border-[#E5EAF0] bg-[#F8FAFC] p-3 flex justify-between">
              <span>Net Payable Amount:</span>
              <strong className="text-[#299D50] text-sm">{formatCurrency(disbursing.netPayable)}</strong>
            </div>
            <div>
              <Label>Payment Method</Label>
              <Select
                value={disburseMethod}
                onChange={(e) => setDisburseMethod(e.target.value as Exclude<PaymentMethod, 'split'>)}
              >
                <option value="cash">Cash</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="bkash">bKash</option>
                <option value="nagad">Nagad</option>
              </Select>
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={postToExpense}
                onChange={(e) => setPostToExpense(e.target.checked)}
              />
              <span>Automatically record salary payout under Store Expenses</span>
            </label>
          </div>
        )}
      </Modal>
    </div>
  )
}
