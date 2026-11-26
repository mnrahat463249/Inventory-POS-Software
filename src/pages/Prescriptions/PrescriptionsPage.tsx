import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import { Edit, Eye, FileHeart, FileText, Plus, ShieldAlert, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  Badge,
  Button,
  ConfirmDialog,
  Modal,
  PageHeader,
  StatCard,
} from '@/components/common/ui'
import { DataTable } from '@/components/common/DataTable'
import { AttachPrescriptionModal } from '@/components/pos/AttachPrescriptionModal'
import { usePrescriptions } from '@/hooks/useData'
import { deletePrescription } from '@/services/pharmacyService'
import { formatDate } from '@/utils/date'
import type { Prescription } from '@/types'

export function PrescriptionsPage() {
  const prescriptions = usePrescriptions()
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Prescription | null>(null)
  const [viewing, setViewing] = useState<Prescription | null>(null)
  const [deleting, setDeleting] = useState<Prescription | null>(null)

  const stats = useMemo(() => {
    const withFiles = prescriptions.filter((p) => Boolean(p.fileDataUrl)).length
    const linkedPatients = new Set(prescriptions.map((p) => p.patientId).filter(Boolean)).size
    return { total: prescriptions.length, withFiles, linkedPatients }
  }, [prescriptions])

  const columns = useMemo<ColumnDef<Prescription, unknown>[]>(
    () => [
      {
        accessorKey: 'prescriptionCode',
        header: 'Rx ID',
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-[11px] font-semibold text-[#328CC6]">
              {row.original.prescriptionCode}
            </div>
            <div className="text-[10px] text-[#7B8494]">Ref: {row.original.referenceNumber}</div>
          </div>
        ),
      },
      {
        accessorKey: 'prescriptionDate',
        header: 'Date',
        cell: ({ row }) => formatDate(row.original.prescriptionDate),
      },
      {
        accessorKey: 'patientName',
        header: 'Patient / Customer',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-[#202B3C]">
              {row.original.patientName || 'General / Unspecified Patient'}
            </div>
            <div className="text-[11px] text-[#7B8494]">
              Customer: {row.original.customerName}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'doctorName',
        header: 'Doctor',
        cell: ({ row }) => (
          <div>
            <div className="font-medium">{row.original.doctorName}</div>
            {row.original.doctorRegNo && (
              <div className="text-[10px] text-[#7B8494]">{row.original.doctorRegNo}</div>
            )}
          </div>
        ),
      },
      {
        id: 'attachment',
        header: 'Attachment',
        cell: ({ row }) =>
          row.original.fileDataUrl ? (
            <Badge variant="primary">
              {row.original.fileMimeType === 'application/pdf' ? 'PDF Attached' : 'Image Attached'}
            </Badge>
          ) : (
            <Badge variant="default">Text Only</Badge>
          ),
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => {
          const rx = row.original
          return (
            <div className="flex items-center gap-1">
              <Button size="icon" variant="ghost" title="Preview Prescription" onClick={() => setViewing(rx)}>
                <Eye className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                title="Edit / Replace Attachment"
                onClick={() => {
                  setEditing(rx)
                  setFormOpen(true)
                }}
              >
                <Edit className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="text-[#D94B4B]"
                title="Delete Prescription"
                onClick={() => setDeleting(rx)}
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

  return (
    <div className="space-y-4">
      <PageHeader
        title="Prescription Management"
        subtitle="Upload, preview, replace, and manage prescription images and PDFs linked to patients, customers, and doctors."
        breadcrumbs={[{ label: 'People & Clinical' }, { label: 'Prescriptions' }]}
        actions={
          <Button
            onClick={() => {
              setEditing(null)
              setFormOpen(true)
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            Upload Prescription
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StatCard
          label="Total Prescriptions"
          value={stats.total}
          icon={<FileHeart className="h-4 w-4" />}
        />
        <StatCard label="Uploaded Files (Image / PDF)" value={stats.withFiles} tone="primary" />
        <StatCard label="Unique Patients Linked" value={stats.linkedPatients} tone="success" />
      </div>

      <DataTable
        data={prescriptions}
        columns={columns}
        searchPlaceholder="Search by Rx ID, reference #, patient, customer, or doctor..."
      />

      <AttachPrescriptionModal
        open={formOpen}
        onOpenChange={setFormOpen}
        editingPrescription={editing}
      />

      {/* Preview Prescription Modal */}
      <Modal
        open={Boolean(viewing)}
        onOpenChange={(o) => !o && setViewing(null)}
        title={viewing ? `Prescription ${viewing.prescriptionCode} (${viewing.referenceNumber})` : 'Prescription Preview'}
        maxWidthClass="max-w-2xl"
      >
        {viewing && (
          <div className="space-y-4 text-xs">
            <div className="rounded-md border border-[#F5D69E] bg-[#FEF6E7] px-3 py-2 text-[11px] text-[#9A5B13] flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-[#E6A23C] shrink-0" />
              <span>
                Stored prescription image/document — requires licensed pharmacist review before dispensing.
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3">
              <div>
                <span className="text-[#7B8494] block">Customer</span>
                <span className="font-semibold">{viewing.customerName}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Patient</span>
                <span className="font-semibold">{viewing.patientName || 'General Sale'}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Doctor</span>
                <span className="font-semibold">{viewing.doctorName}</span>
              </div>
              <div>
                <span className="text-[#7B8494] block">Rx Date</span>
                <span className="font-semibold">{formatDate(viewing.prescriptionDate)}</span>
              </div>
            </div>

            {viewing.fileDataUrl ? (
              <div className="rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3 text-center">
                {viewing.fileMimeType === 'application/pdf' ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-center gap-2 text-sm font-semibold">
                      <FileText className="h-5 w-5 text-[#D94B4B]" />
                      <span>{viewing.fileName || 'Prescription.pdf'}</span>
                    </div>
                    <iframe
                      src={viewing.fileDataUrl}
                      title="Prescription PDF Preview"
                      className="w-full h-96 rounded border border-[#E5EAF0] bg-white"
                    />
                  </div>
                ) : (
                  <img
                    src={viewing.fileDataUrl}
                    alt={viewing.fileName || 'Prescription'}
                    className="max-h-[420px] mx-auto rounded object-contain bg-white"
                  />
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-[#CBD5E1] p-6 text-center text-[#7B8494]">
                No image or PDF attached to this prescription record.
              </div>
            )}

            {viewing.notes && (
              <div>
                <div className="font-semibold text-[#202B3C] mb-1">Prescription Notes</div>
                <p className="text-[#5A6577]">{viewing.notes}</p>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete Prescription Record?"
        message={`Delete prescription ${deleting?.prescriptionCode}? Existing sales will retain their reference number.`}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!deleting) return
          await deletePrescription(deleting.id)
          toast.success('Prescription record deleted')
          setDeleting(null)
        }}
      />
    </div>
  )
}
