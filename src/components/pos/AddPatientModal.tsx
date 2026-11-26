import { useEffect, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { Button, Input, Label, Modal, Select, Textarea } from '@/components/common/ui'
import { patientSchema, type PatientFormValues } from '@/schemas'
import { useActiveStaff, useCustomers } from '@/hooks/useData'
import { createPatient, updatePatient } from '@/services/pharmacyService'
import type { Patient } from '@/types'

function calculateAgeFromDob(dob: string): number | undefined {
  if (!dob) return undefined
  const birth = new Date(dob)
  if (Number.isNaN(birth.getTime())) return undefined
  const today = new Date()
  let age = today.getFullYear() - birth.getFullYear()
  const m = today.getMonth() - birth.getMonth()
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--
  return age >= 0 ? age : undefined
}

export function AddPatientModal({
  open,
  onOpenChange,
  defaultCustomerId,
  editingPatient,
  showSaveAndSelect = false,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultCustomerId?: string
  editingPatient?: Patient | null
  showSaveAndSelect?: boolean
  onSaved?: (patient: Patient, selectNow: boolean) => void
}) {
  const customers = useCustomers()
  const { hasPermission } = useActiveStaff()
  const canEditMedical = hasPermission('patients.view_medical')
  const selectAfterSaveRef = useRef(false)

  const activeCustomers = customers.filter((c) => c.status !== 'archived')

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<PatientFormValues>({
    resolver: zodResolver(patientSchema) as never,
    defaultValues: {
      name: '',
      linkedCustomerId: defaultCustomerId || activeCustomers[0]?.id || 'cust-walkin',
      phone: '',
      dateOfBirth: '',
      age: '',
      gender: '',
      address: '',
      bloodGroup: '',
      notes: '',
      medicalNotes: '',
    },
  })

  useEffect(() => {
    if (!open) return
    if (editingPatient) {
      reset({
        name: editingPatient.name,
        linkedCustomerId: editingPatient.linkedCustomerId,
        phone: editingPatient.phone || '',
        dateOfBirth: editingPatient.dateOfBirth || '',
        age: editingPatient.age ?? '',
        gender: editingPatient.gender || '',
        address: editingPatient.address || '',
        bloodGroup: editingPatient.bloodGroup || '',
        notes: editingPatient.notes || '',
        medicalNotes: editingPatient.medicalNotes || '',
      })
    } else {
      const cust = activeCustomers.find((c) => c.id === defaultCustomerId) || activeCustomers[0]
      reset({
        name: '',
        linkedCustomerId: cust?.id || 'cust-walkin',
        phone: cust && !cust.isDefaultWalkIn ? cust.phone : '',
        dateOfBirth: '',
        age: '',
        gender: '',
        address: cust && !cust.isDefaultWalkIn ? cust.address || '' : '',
        bloodGroup: '',
        notes: '',
        medicalNotes: '',
      })
    }
  }, [open, editingPatient, defaultCustomerId, reset])

  const dobVal = watch('dateOfBirth')
  useEffect(() => {
    if (dobVal) {
      const computed = calculateAgeFromDob(dobVal)
      if (computed !== undefined) setValue('age', computed)
    }
  }, [dobVal, setValue])

  const submitForm = async (values: PatientFormValues) => {
    try {
      const parsedAge = values.age === '' || values.age === undefined ? undefined : Number(values.age)
      if (editingPatient) {
        await updatePatient(editingPatient.id, {
          name: values.name,
          linkedCustomerId: values.linkedCustomerId,
          phone: values.phone || '',
          dateOfBirth: values.dateOfBirth || '',
          age: parsedAge,
          gender: values.gender || '',
          address: values.address || '',
          bloodGroup: values.bloodGroup || '',
          notes: values.notes || '',
          ...(canEditMedical ? { medicalNotes: values.medicalNotes || '' } : {}),
        })
        toast.success(`Patient "${values.name}" updated`)
        onSaved?.({ ...editingPatient, ...values, age: parsedAge }, selectAfterSaveRef.current)
      } else {
        const created = await createPatient({
          name: values.name,
          linkedCustomerId: values.linkedCustomerId,
          phone: values.phone || '',
          dateOfBirth: values.dateOfBirth || '',
          age: parsedAge,
          gender: values.gender || '',
          address: values.address || '',
          bloodGroup: values.bloodGroup || '',
          notes: values.notes || '',
          medicalNotes: canEditMedical ? values.medicalNotes || '' : '',
        })
        toast.success(`Patient "${created.name}" (${created.patientCode}) saved`)
        onSaved?.(created, selectAfterSaveRef.current)
      }
      onOpenChange(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save patient')
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={editingPatient ? `Edit Patient — ${editingPatient.name}` : 'Add New Patient'}
      description="Patient is the medicine recipient (e.g. family member or self). One customer can have multiple linked patients."
      maxWidthClass="max-w-xl"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={showSaveAndSelect ? 'secondary' : 'primary'}
            disabled={isSubmitting}
            onClick={() => {
              selectAfterSaveRef.current = false
              handleSubmit(submitForm)()
            }}
          >
            {isSubmitting ? 'Saving...' : 'Save Patient'}
          </Button>
          {showSaveAndSelect && !editingPatient && (
            <Button
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                selectAfterSaveRef.current = true
                handleSubmit(submitForm)()
              }}
            >
              {isSubmitting ? 'Saving...' : 'Save & Select'}
            </Button>
          )}
        </>
      }
    >
      <form className="space-y-3" onSubmit={handleSubmit(submitForm)}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Label htmlFor="pat-name">Patient Name *</Label>
            <Input id="pat-name" {...register('name')} placeholder="e.g. Ayan Islam (Son)" />
            {errors.name && <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.name.message}</p>}
          </div>
          <div>
            <Label htmlFor="pat-cust">Linked Customer *</Label>
            <Select id="pat-cust" {...register('linkedCustomerId')}>
              {activeCustomers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.customerCode || c.phone})
                </option>
              ))}
            </Select>
            {errors.linkedCustomerId && (
              <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.linkedCustomerId.message}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <Label htmlFor="pat-dob">Date of Birth</Label>
            <Input id="pat-dob" type="date" {...register('dateOfBirth')} />
          </div>
          <div>
            <Label htmlFor="pat-age">Age (Years)</Label>
            <Input id="pat-age" type="number" min="0" max="130" {...register('age')} placeholder="e.g. 7" />
          </div>
          <div>
            <Label htmlFor="pat-gender">Gender</Label>
            <Select id="pat-gender" {...register('gender')}>
              <option value="">Not specified</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="pat-blood">Blood Group</Label>
            <Select id="pat-blood" {...register('bloodGroup')}>
              <option value="">Unknown</option>
              {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                <option key={bg} value={bg}>
                  {bg}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Label htmlFor="pat-phone">Phone Number (optional)</Label>
            <Input id="pat-phone" {...register('phone')} placeholder="Optional contact phone" />
          </div>
          <div>
            <Label htmlFor="pat-address">Address (optional)</Label>
            <Input id="pat-address" {...register('address')} placeholder="Address" />
          </div>
        </div>

        <div>
          <Label htmlFor="pat-notes">Patient Notes</Label>
          <Input id="pat-notes" {...register('notes')} placeholder="Relationship, preferred packaging..." />
        </div>

        {canEditMedical && (
          <div>
            <Label htmlFor="pat-med-notes">Medical Notes (Restricted — Pharmacist/Admin Only, Optional)</Label>
            <Textarea
              id="pat-med-notes"
              {...register('medicalNotes')}
              placeholder="Optional allergies or chronic refill notes (never shown on ordinary product lists)"
            />
          </div>
        )}
      </form>
    </Modal>
  )
}
