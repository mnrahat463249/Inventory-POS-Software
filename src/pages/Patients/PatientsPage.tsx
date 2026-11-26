import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import { Archive, Edit, Eye, FileHeart, HeartPulse, Plus, Shield, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  Badge,
  Button,
  ConfirmDialog,
  Modal,
  PageHeader,
  Select,
  StatCard,
} from '@/components/common/ui'
import { DataTable } from '@/components/common/DataTable'
import { AddPatientModal } from '@/components/pos/AddPatientModal'
import {
  useActiveStaff,
  useCustomers,
  usePatients,
  usePrescriptions,
  useSales,
} from '@/hooks/useData'
import { deleteOrArchivePatient } from '@/services/pharmacyService'
import { formatCurrency } from '@/utils/currency'
import { formatDate, formatDateTime } from '@/utils/date'
import type { Patient } from '@/types'

export function PatientsPage() {
  const patients = usePatients()
  const customers = useCustomers()
  const sales = useSales()
  const prescriptions = usePrescriptions()
  const { hasPermission } = useActiveStaff()
  const canViewMedical = hasPermission('patients.view_medical')

  const [customerFilter, setCustomerFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('active')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Patient | null>(null)
  const [viewing, setViewing] = useState<Patient | null>(null)
  const [deleting, setDeleting] = useState<Patient | null>(null)

  const filtered = useMemo(() => {
    return patients.filter((p) => {
      if (customerFilter !== 'all' && p.linkedCustomerId !== customerFilter) return false
      if (statusFilter !== 'all' && p.status !== statusFilter) return false
      return true
    })
  }, [patients, customerFilter, statusFilter])

  const stats = useMemo(() => {
    const active = patients.filter((p) => p.status === 'active').length
    const linkedFamilies = new Set(patients.map((p) => p.linkedCustomerId)).size
    const withRx = new Set(prescriptions.map((r) => r.patientId).filter(Boolean)).size
    return { active, linkedFamilies, withRx }
  }, [patients, prescriptions])

  const columns = useMemo<ColumnDef<Patient, unknown>[]>(
    () => [
      {
        accessorKey: 'patientCode',
        header: 'Patient ID',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] font-semibold text-[#328CC6]">
            {row.original.patientCode}
          </span>
        ),
      },
      {
        accessorKey: 'name',
        header: 'Patient Name',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-[#202B3C]">{row.original.name}</div>
            {row.original.notes && (
              <div className="text-[11px] text-[#7B8494] truncate max-w-[200px]">
                {row.original.notes}
              </div>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'linkedCustomerName',
        header: 'Linked Customer (Purchaser)',
        cell: ({ row }) => (
          <Badge variant="primary">{row.original.linkedCustomerName}</Badge>
        ),
      },
      {
        id: 'demographics',
        header: 'Age / Gender / Blood',
        cell: ({ row }) => {
          const p = row.original
          return (
            <div className="text-[11px]">
              <span>{p.age !== undefined ? `${p.age}y` : '—'}</span>
              <span className="mx-1 text-[#CBD5E1]">•</span>
              <span className="capitalize">{p.gender || '—'}</span>
              {p.bloodGroup && (
                <Badge variant="danger" className="ml-1.5">
                  {p.bloodGroup}
                </Badge>
              )}
            </div>
          )
        },
      },
      {
        accessorKey: 'phone',
        header: 'Phone',
        cell: ({ row }) => row.original.phone || '—',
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
        cell: ({ row }) => {
          const p = row.original
          return (
            <div className="flex items-center gap-1">
              <Button size="icon" variant="ghost" title="View Patient Profile & History" onClick={() => setViewing(p)}>
                <Eye className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                title="Edit Patient"
                onClick={() => {
                  setEditing(p)
                  setFormOpen(true)
                }}
              >
                <Edit className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="text-[#D94B4B]"
                title="Archive / Delete Patient"
                onClick={() => setDeleting(p)}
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

  const patientSales = useMemo(
    () => (viewing ? sales.filter((s) => s.patientId === viewing.id) : []),
    [viewing, sales]
  )
  const patientPrescriptions = useMemo(
    () => (viewing ? prescriptions.filter((r) => r.patientId === viewing.id) : []),
    [viewing, prescriptions]
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Patient Management"
        subtitle="Manage individual medicine recipients independently from purchasers. Multiple family patients can link to one customer."
        breadcrumbs={[{ label: 'People & Clinical' }, { label: 'Patients' }]}
        actions={
          <Button
            onClick={() => {
              setEditing(null)
              setFormOpen(true)
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Patient
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StatCard
          label="Active Patients"
          value={stats.active}
          icon={<HeartPulse className="h-4 w-4" />}
        />
        <StatCard label="Linked Customer Accounts" value={stats.linkedFamilies} tone="primary" />
        <StatCard
          label="Patients with Prescriptions"
          value={stats.withRx}
          icon={<FileHeart className="h-4 w-4" />}
          tone="success"
        />
      </div>

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search by Patient ID, name, linked customer, phone..."
        toolbarRight={
          <>
            <Select
              value={customerFilter}
              onChange={(e) => setCustomerFilter(e.target.value)}
              className="w-48 h-8"
            >
              <option value="all">All Linked Customers</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-32 h-8"
            >
              <option value="active">Active</option>
              <option value="all">All Status</option>
              <option value="archived">Archived</option>
            </Select>
          </>
        }
      />

      <AddPatientModal open={formOpen} onOpenChange={setFormOpen} editingPatient={editing} />

      {/* Patient Detail & History Modal */}
      <Modal
        open={Boolean(viewing)}
        onOpenChange={(o) => !o && setViewing(null)}
        title={viewing ? `${viewing.name} (${viewing.patientCode})` : 'Patient Details'}
        maxWidthClass="max-w-2xl"
      >
        {viewing && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3">
              <div>
                <span className="text-[#7B8494] block">Linked Customer</span>
                <span className="font-semibold text-[#328CC6]">{viewing.linkedCustomerName}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Age / Gender</span>
                <span className="font-semibold capitalize">
                  {viewing.age !== undefined ? `${viewing.age} yrs` : '—'} • {viewing.gender || '—'}
                </span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Blood Group</span>
                <span className="font-semibold">{viewing.bloodGroup || 'Unknown'}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Phone</span>
                <span className="font-semibold">{viewing.phone || '—'}</span>
              </div>
            </div>

            {canViewMedical ? (
              <div className="rounded-lg border border-[#CBE3F3] bg-[#EBF5FB]/50 p-3">
                <div className="flex items-center gap-1.5 font-semibold text-[#202B3C] mb-1">
                  <Shield className="h-3.5 w-3.5 text-[#328CC6]" />
                  Medical Notes (Authorized Role View)
                </div>
                <p className="text-[#5A6577]">
                  {viewing.medicalNotes || 'No medical notes recorded.'}
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-2.5 text-[11px] text-[#7B8494] flex items-center gap-2">
                <Shield className="h-3.5 w-3.5" />
                Sensitive medical notes are restricted to Pharmacist, Manager, and Admin roles.
              </div>
            )}

            <div>
              <h4 className="font-bold text-[#202B3C] mb-2">
                Patient Prescription History ({patientPrescriptions.length})
              </h4>
              {patientPrescriptions.length === 0 ? (
                <p className="text-[#7B8494]">No prescriptions linked to this patient yet.</p>
              ) : (
                <div className="divide-y divide-[#F1F5F9] border border-[#E5EAF0] rounded">
                  {patientPrescriptions.map((rx) => (
                    <div key={rx.id} className="p-2.5 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-[#328CC6]">{rx.prescriptionCode}</span>
                        <span className="ml-2 text-[#202B3C]">Ref: {rx.referenceNumber}</span>
                        <div className="text-[11px] text-[#7B8494]">
                          {rx.doctorName} • {formatDate(rx.prescriptionDate)}
                        </div>
                      </div>
                      <Badge variant="default">{rx.fileDataUrl ? 'Attachment' : 'Note Only'}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="font-bold text-[#202B3C] mb-2">
                Patient Purchase History ({patientSales.length})
              </h4>
              {patientSales.length === 0 ? (
                <p className="text-[#7B8494]">
                  No sales transactions specifically attributed to this patient yet.
                </p>
              ) : (
                <div className="divide-y divide-[#F1F5F9] border border-[#E5EAF0] rounded">
                  {patientSales.map((s) => (
                    <div key={s.id} className="p-2.5 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-[#328CC6]">{s.invoiceNumber}</span>
                        <span className="text-[#7B8494] ml-2">
                          Purchased by: {s.customerName} • {formatDateTime(s.createdAt)}
                        </span>
                      </div>
                      <span className="font-semibold">{formatCurrency(s.grandTotal)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Archive or Delete Patient Record?"
        message={`Confirm removing "${deleting?.name}"? Records linked to sales or prescriptions will be archived safely rather than permanently deleted.`}
        confirmLabel="Confirm"
        onConfirm={async () => {
          if (!deleting) return
          const res = await deleteOrArchivePatient(deleting.id)
          if (res.archived) {
            toast.info(`Patient "${deleting.name}" archived to protect transaction history`, {
              icon: <Archive className="h-4 w-4" />,
            })
          } else {
            toast.success(`Patient "${deleting.name}" deleted`)
          }
          setDeleting(null)
        }}
      />
    </div>
  )
}
