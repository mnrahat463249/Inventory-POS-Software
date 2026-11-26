import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { CheckCircle2, Edit, Plus, Shield, Trash2, UserCheck } from 'lucide-react'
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
import { useActiveStaff, useActivityLogs, useStaff } from '@/hooks/useData'
import {
  createStaffMember,
  deleteStaffMember,
  switchActiveStaff,
  updateStaffMember,
} from '@/services/pharmacyService'
import { formatDateTime } from '@/utils/date'
import type { PermissionKey, StaffMember, StaffRole } from '@/types'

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
  const { activeStaff } = useActiveStaff()

  const [tab, setTab] = useState<'staff' | 'permissions' | 'logs'>('staff')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<StaffMember | null>(null)
  const [selectedPermissions, setSelectedPermissions] = useState<PermissionKey[]>([])
  const [deleting, setDeleting] = useState<StaffMember | null>(null)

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
    setFormOpen(true)
  }

  const openEdit = (m: StaffMember) => {
    setEditing(m)
    reset({ name: m.name, email: m.email, phone: m.phone, role: m.role, status: m.status })
    setSelectedPermissions(m.permissions)
    setFormOpen(true)
  }

  const onSubmit = async (values: StaffFormValues) => {
    try {
      if (editing) {
        await updateStaffMember(editing.id, { ...values, permissions: selectedPermissions })
        toast.success(`Updated staff member "${values.name}"`)
      } else {
        await createStaffMember({
          ...values,
          permissions: selectedPermissions,
        })
        toast.success(`Added staff member "${values.name}"`)
      }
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
        subtitle="Manage pharmacy staff accounts, local role-based access simulation (Express JWT/RBAC ready), and audit activity logs."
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
          Server-side JWT auth will plug into Express backend in Phase 2
        </span>
      </Card>

      <div className="flex gap-1.5 border-b border-[#E5EAF0] pb-2">
        {(
          [
            ['staff', `Staff Directory (${staff.length})`],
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
                    Permissions: {m.permissions.length} assigned • Status: {m.status}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {!isActiveUser && m.status === 'active' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        await switchActiveStaff(m.id)
                        toast.success(`Switched to ${m.name} (${m.role})`)
                      }}
                    >
                      Simulate Role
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
              {logs.map((log) => (
                <tr key={log.id}>
                  <td className="p-2.5 whitespace-nowrap text-[#7B8494]">
                    {formatDateTime(log.createdAt)}
                  </td>
                  <td className="p-2.5 font-medium">
                    {log.staffName} <span className="text-[#7B8494]">({log.staffRole})</span>
                  </td>
                  <td className="p-2.5">
                    <Badge variant="default">{log.module}</Badge>
                  </td>
                  <td className="p-2.5 font-semibold">{log.action}</td>
                  <td className="p-2.5 text-[#5A6577]">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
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
    </div>
  )
}
