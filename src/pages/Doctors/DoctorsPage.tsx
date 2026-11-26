import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Edit, Plus, Stethoscope, Trash2 } from 'lucide-react'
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
  Textarea,
} from '@/components/common/ui'
import { DataTable } from '@/components/common/DataTable'
import { doctorSchema, type DoctorFormValues } from '@/schemas'
import { useDoctors, usePrescriptions } from '@/hooks/useData'
import { createDoctor, deleteDoctor, updateDoctor } from '@/services/pharmacyService'
import type { Doctor } from '@/types'

export function DoctorsPage() {
  const doctors = useDoctors()
  const prescriptions = usePrescriptions()

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Doctor | null>(null)
  const [deleting, setDeleting] = useState<Doctor | null>(null)

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<DoctorFormValues>({
    resolver: zodResolver(doctorSchema) as never,
  })

  const openCreate = () => {
    setEditing(null)
    reset({
      name: '',
      specialization: '',
      phone: '',
      chamber: '',
      registrationNo: '',
      address: '',
      notes: '',
      status: 'active',
    })
    setFormOpen(true)
  }

  const openEdit = (d: Doctor) => {
    setEditing(d)
    reset({
      name: d.name,
      specialization: d.specialization,
      phone: d.phone,
      chamber: d.chamber,
      registrationNo: d.registrationNo || '',
      address: d.address || '',
      notes: d.notes || '',
      status: d.status,
    })
    setFormOpen(true)
  }

  const onSubmit = async (values: DoctorFormValues) => {
    try {
      if (editing) {
        await updateDoctor(editing.id, values)
        toast.success(`Doctor "${values.name}" updated`)
      } else {
        await createDoctor(values)
        toast.success(`Doctor "${values.name}" added`)
      }
      setFormOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save doctor')
    }
  }

  const rxCountMap = useMemo(() => {
    const map = new Map<string, number>()
    for (const r of prescriptions) {
      if (r.doctorId) map.set(r.doctorId, (map.get(r.doctorId) || 0) + 1)
    }
    return map
  }, [prescriptions])

  const columns = useMemo<ColumnDef<Doctor, unknown>[]>(
    () => [
      {
        accessorKey: 'doctorCode',
        header: 'ID',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] font-semibold text-[#328CC6]">
            {row.original.doctorCode}
          </span>
        ),
      },
      {
        accessorKey: 'name',
        header: 'Doctor Name',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-[#202B3C]">{row.original.name}</div>
            {row.original.registrationNo && (
              <div className="text-[10px] text-[#7B8494]">Reg: {row.original.registrationNo}</div>
            )}
          </div>
        ),
      },
      { accessorKey: 'specialization', header: 'Specialization' },
      {
        accessorKey: 'chamber',
        header: 'Chamber / Clinic',
        cell: ({ row }) => (
          <div>
            <div>{row.original.chamber}</div>
            {row.original.address && (
              <div className="text-[10px] text-[#7B8494]">{row.original.address}</div>
            )}
          </div>
        ),
      },
      { accessorKey: 'phone', header: 'Phone' },
      {
        id: 'rxCount',
        header: 'Prescriptions',
        cell: ({ row }) => (
          <Badge variant="primary">{rxCountMap.get(row.original.id) || 0}</Badge>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <Badge variant={row.original.status === 'active' ? 'success' : 'default'}>
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex items-center gap-1">
            <Button size="icon" variant="ghost" title="Edit Doctor" onClick={() => openEdit(row.original)}>
              <Edit className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="text-[#D94B4B]"
              title="Delete Doctor"
              onClick={() => setDeleting(row.original)}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ),
      },
    ],
    [rxCountMap]
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Doctor Directory"
        subtitle="Manage prescribing doctors for quick selection during POS checkout and prescription recording."
        breadcrumbs={[{ label: 'People & Clinical' }, { label: 'Doctors' }]}
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Add Doctor
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StatCard
          label="Registered Doctors"
          value={doctors.length}
          icon={<Stethoscope className="h-4 w-4" />}
        />
        <StatCard
          label="Active Directory"
          value={doctors.filter((d) => d.status === 'active').length}
          tone="success"
        />
        <StatCard label="Linked Prescriptions" value={prescriptions.length} tone="primary" />
      </div>

      <DataTable
        data={doctors}
        columns={columns}
        searchPlaceholder="Search doctor by name, specialization, chamber, or phone..."
      />

      <Modal
        open={formOpen}
        onOpenChange={setFormOpen}
        title={editing ? `Edit Doctor — ${editing.name}` : 'Add New Doctor'}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSubmit(onSubmit)} disabled={isSubmitting}>
              Save Doctor
            </Button>
          </>
        }
      >
        <form className="space-y-3" onSubmit={handleSubmit(onSubmit)}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor="doc-name">Doctor Name *</Label>
              <Input id="doc-name" {...register('name')} placeholder="Dr. Ashraful Alam" />
              {errors.name && <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.name.message}</p>}
            </div>
            <div>
              <Label htmlFor="doc-spec">Specialization *</Label>
              <Input id="doc-spec" {...register('specialization')} placeholder="Internal Medicine" />
              {errors.specialization && (
                <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.specialization.message}</p>
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor="doc-phone">Phone Number *</Label>
              <Input id="doc-phone" {...register('phone')} placeholder="017XX-XXXXXX" />
              {errors.phone && <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.phone.message}</p>}
            </div>
            <div>
              <Label htmlFor="doc-reg">Registration Number (BMDC)</Label>
              <Input id="doc-reg" {...register('registrationNo')} placeholder="BMDC-A-XXXXX" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <Label htmlFor="doc-chamber">Chamber / Clinic *</Label>
              <Input id="doc-chamber" {...register('chamber')} placeholder="Hospital / Diagnostic Center" />
              {errors.chamber && (
                <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.chamber.message}</p>
              )}
            </div>
            <div>
              <Label htmlFor="doc-status">Status</Label>
              <Select id="doc-status" {...register('status')}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor="doc-address">Address</Label>
            <Input id="doc-address" {...register('address')} placeholder="Chamber address" />
          </div>
          <div>
            <Label htmlFor="doc-notes">Notes</Label>
            <Textarea id="doc-notes" {...register('notes')} placeholder="Chamber hours, notes..." />
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete Doctor?"
        message={`Remove "${deleting?.name}" from the Doctor Directory? Existing prescriptions keep the doctor name.`}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!deleting) return
          await deleteDoctor(deleting.id)
          toast.success('Doctor removed')
          setDeleting(null)
        }}
      />
    </div>
  )
}
