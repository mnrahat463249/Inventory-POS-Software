import React, { useEffect, useRef, useState } from 'react'
import { FileText, ShieldAlert, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button, Input, Label, Modal, Select, Textarea } from '@/components/common/ui'
import { useCustomers, useDoctors, usePatients } from '@/hooks/useData'
import { createPrescription, updatePrescription } from '@/services/pharmacyService'
import { processPrescriptionFile } from '@/utils/image'
import type { Prescription } from '@/types'

export function AttachPrescriptionModal({
  open,
  onOpenChange,
  defaultCustomerId,
  defaultPatientId,
  editingPrescription,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultCustomerId?: string
  defaultPatientId?: string | null
  editingPrescription?: Prescription | null
  onSaved?: (rx: Prescription) => void
}) {
  const customers = useCustomers()
  const patients = usePatients()
  const doctors = useDoctors()
  const fileRef = useRef<HTMLInputElement>(null)

  const today = new Date().toISOString().slice(0, 10)

  const [customerId, setCustomerId] = useState(defaultCustomerId || 'cust-walkin')
  const [patientId, setPatientId] = useState(defaultPatientId || '')
  const [doctorId, setDoctorId] = useState('')
  const [doctorName, setDoctorName] = useState('')
  const [doctorRegNo, setDoctorRegNo] = useState('')
  const [prescriptionDate, setPrescriptionDate] = useState(today)
  const [referenceNumber, setReferenceNumber] = useState('')
  const [notes, setNotes] = useState('')
  const [fileDataUrl, setFileDataUrl] = useState('')
  const [fileName, setFileName] = useState('')
  const [fileMimeType, setFileMimeType] = useState('')
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (editingPrescription) {
      setCustomerId(editingPrescription.customerId)
      setPatientId(editingPrescription.patientId || '')
      setDoctorId(editingPrescription.doctorId || '')
      setDoctorName(editingPrescription.doctorName)
      setDoctorRegNo(editingPrescription.doctorRegNo || '')
      setPrescriptionDate(editingPrescription.prescriptionDate)
      setReferenceNumber(editingPrescription.referenceNumber)
      setNotes(editingPrescription.notes || '')
      setFileDataUrl(editingPrescription.fileDataUrl || '')
      setFileName(editingPrescription.fileName || '')
      setFileMimeType(editingPrescription.fileMimeType || '')
    } else {
      setCustomerId(defaultCustomerId || 'cust-walkin')
      setPatientId(defaultPatientId || '')
      setDoctorId('')
      setDoctorName('')
      setDoctorRegNo('')
      setPrescriptionDate(today)
      setReferenceNumber(`RX-${Date.now().toString().slice(-5)}`)
      setNotes('')
      setFileDataUrl('')
      setFileName('')
      setFileMimeType('')
    }
  }, [open, editingPrescription, defaultCustomerId, defaultPatientId, today])

  const linkedPatients = patients.filter(
    (p) => p.status !== 'archived' && p.linkedCustomerId === customerId
  )
  const otherPatients = patients.filter(
    (p) => p.status !== 'archived' && p.linkedCustomerId !== customerId
  )

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    try {
      const result = await processPrescriptionFile(file)
      setFileDataUrl(result.dataUrl)
      setFileName(result.fileName)
      setFileMimeType(result.mimeType)
      toast.success(`Attached "${result.fileName}"`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Prescription upload failed')
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const handleSave = async () => {
    if (!doctorName.trim()) {
      toast.error('Doctor name is required for prescription record')
      return
    }
    if (!referenceNumber.trim()) {
      toast.error('Prescription reference number is required')
      return
    }
    setSaving(true)
    try {
      if (editingPrescription) {
        await updatePrescription(editingPrescription.id, {
          customerId,
          patientId: patientId || undefined,
          doctorId: doctorId || undefined,
          doctorName: doctorName.trim(),
          doctorRegNo: doctorRegNo.trim() || undefined,
          prescriptionDate,
          referenceNumber: referenceNumber.trim(),
          fileDataUrl: fileDataUrl || undefined,
          fileName: fileName || undefined,
          fileMimeType: fileMimeType || undefined,
          notes: notes.trim() || undefined,
        })
        toast.success('Prescription updated')
        onSaved?.({
          ...editingPrescription,
          customerId,
          patientId: patientId || undefined,
          doctorId: doctorId || undefined,
          doctorName: doctorName.trim(),
          doctorRegNo: doctorRegNo.trim() || undefined,
          prescriptionDate,
          referenceNumber: referenceNumber.trim(),
          fileDataUrl: fileDataUrl || undefined,
          fileName: fileName || undefined,
          fileMimeType: fileMimeType || undefined,
          notes: notes.trim() || undefined,
        })
      } else {
        const created = await createPrescription({
          customerId,
          patientId: patientId || undefined,
          doctorId: doctorId || undefined,
          doctorName: doctorName.trim(),
          doctorRegNo: doctorRegNo.trim() || undefined,
          prescriptionDate,
          referenceNumber: referenceNumber.trim(),
          fileDataUrl: fileDataUrl || undefined,
          fileName: fileName || undefined,
          fileMimeType: fileMimeType || undefined,
          notes: notes.trim() || undefined,
        })
        toast.success(`Prescription ${created.prescriptionCode} saved`)
        onSaved?.(created)
      }
      onOpenChange(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save prescription')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={editingPrescription ? 'Edit Prescription Record' : 'Upload / Attach Prescription'}
      description="Optional for general OTC sales. Supports JPG, JPEG, PNG, WebP, and PDF uploads stored in IndexedDB."
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving || uploading}>
            {saving ? 'Saving...' : 'Save Prescription'}
          </Button>
        </>
      }
    >
      <div className="space-y-3.5">
        <div className="rounded-md border border-[#CBE3F3] bg-[#EBF5FB] px-3 py-2 text-[11px] text-[#202B3C] flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-[#328CC6] shrink-0" />
          <span>
            Uploaded prescription attachments are stored as dispensing documentation only and require manual pharmacist verification before dispensing Rx medicines.
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Label htmlFor="rx-cust">Customer *</Label>
            <Select id="rx-cust" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
              {customers
                .filter((c) => c.status !== 'archived')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.customerCode || c.phone})
                  </option>
                ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="rx-pat">Patient (optional)</Label>
            <Select id="rx-pat" value={patientId} onChange={(e) => setPatientId(e.target.value)}>
              <option value="">No Specific Patient</option>
              {linkedPatients.length > 0 && (
                <optgroup label="Linked to Selected Customer">
                  {linkedPatients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.patientCode})
                    </option>
                  ))}
                </optgroup>
              )}
              {otherPatients.length > 0 && (
                <optgroup label="Other Patients">
                  {otherPatients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.linkedCustomerName})
                    </option>
                  ))}
                </optgroup>
              )}
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <Label htmlFor="rx-doc-select">Select Doctor Directory</Label>
            <Select
              id="rx-doc-select"
              value={doctorId}
              onChange={(e) => {
                const id = e.target.value
                setDoctorId(id)
                const doc = doctors.find((d) => d.id === id)
                if (doc) {
                  setDoctorName(doc.name)
                  setDoctorRegNo(doc.registrationNo || '')
                }
              }}
            >
              <option value="">Manual Doctor Entry</option>
              {doctors
                .filter((d) => d.status === 'active')
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.specialization})
                  </option>
                ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="rx-doc-name">Doctor Name *</Label>
            <Input
              id="rx-doc-name"
              value={doctorName}
              onChange={(e) => setDoctorName(e.target.value)}
              placeholder="e.g. Dr. Ashraful Alam"
            />
          </div>
          <div>
            <Label htmlFor="rx-doc-reg">Doctor Reg # (optional)</Label>
            <Input
              id="rx-doc-reg"
              value={doctorRegNo}
              onChange={(e) => setDoctorRegNo(e.target.value)}
              placeholder="BMDC-A-XXXXX"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Label htmlFor="rx-ref">Prescription Reference # *</Label>
            <Input
              id="rx-ref"
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              placeholder="RX-88510"
            />
          </div>
          <div>
            <Label htmlFor="rx-date">Prescription Date *</Label>
            <Input
              id="rx-date"
              type="date"
              value={prescriptionDate}
              onChange={(e) => setPrescriptionDate(e.target.value)}
            />
          </div>
        </div>

        {/* Upload / Preview / Replace / Remove */}
        <div className="rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-[#202B3C]">Prescription Document / Image</div>
              <div className="text-[11px] text-[#7B8494]">
                JPG, JPEG, PNG, WebP, or PDF (max 8 MB)
              </div>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
              className="hidden"
              onChange={handleFileChange}
            />
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" />
                {uploading ? 'Processing...' : fileDataUrl ? 'Replace File' : 'Upload Prescription'}
              </Button>
              {fileDataUrl && (
                <Button
                  type="button"
                  size="sm"
                  variant="dangerOutline"
                  onClick={() => {
                    setFileDataUrl('')
                    setFileName('')
                    setFileMimeType('')
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </Button>
              )}
            </div>
          </div>

          {fileDataUrl && (
            <div className="rounded-md border border-[#E5EAF0] bg-white p-2">
              {fileMimeType === 'application/pdf' ? (
                <div className="flex items-center justify-between gap-2 text-xs p-2">
                  <div className="flex items-center gap-2 text-[#202B3C]">
                    <FileText className="h-5 w-5 text-[#D94B4B]" />
                    <span className="font-medium truncate">{fileName || 'Prescription.pdf'}</span>
                  </div>
                  <a
                    href={fileDataUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#328CC6] font-semibold hover:underline"
                  >
                    Preview PDF
                  </a>
                </div>
              ) : (
                <img
                  src={fileDataUrl}
                  alt={fileName || 'Prescription preview'}
                  className="max-h-52 mx-auto rounded object-contain"
                />
              )}
            </div>
          )}
        </div>

        <div>
          <Label htmlFor="rx-notes">Prescription Notes</Label>
          <Textarea
            id="rx-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Dispensing notes, refill schedule..."
          />
        </div>
      </div>
    </Modal>
  )
}
