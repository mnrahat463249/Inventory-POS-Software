import { useEffect, useMemo, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'
import { Button, Input, Label, Modal, Select, Textarea } from '@/components/common/ui'
import { customerSchema, type CustomerFormValues } from '@/schemas'
import { useCustomers } from '@/hooks/useData'
import { createCustomer, updateCustomer } from '@/services/pharmacyService'
import type { Customer } from '@/types'

export const CUSTOMER_TYPE_LABELS: Record<string, string> = {
  walk_in: 'Walk-in Customer',
  general: 'General Customer',
  regular: 'Regular Customer',
  wholesale: 'Wholesale Customer',
  clinic: 'Clinic',
  doctor: 'Doctor',
  vip: 'Regular Customer',
  corporate: 'Wholesale Customer',
  hospital: 'Clinic',
}

export function AddCustomerModal({
  open,
  onOpenChange,
  editingCustomer,
  showSaveAndSelect = false,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingCustomer?: Customer | null
  showSaveAndSelect?: boolean
  onSaved?: (customer: Customer, selectNow: boolean) => void
}) {
  const customers = useCustomers()
  const selectAfterSaveRef = useRef(false)

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<CustomerFormValues>({
    resolver: zodResolver(customerSchema) as never,
    defaultValues: {
      name: '',
      phone: '',
      altPhone: '',
      email: '',
      address: '',
      customerType: 'general',
      gender: '',
      dateOfBirth: '',
      openingBalance: 0,
      status: 'active',
      notes: '',
    },
  })

  useEffect(() => {
    if (!open) return
    if (editingCustomer) {
      reset({
        name: editingCustomer.name,
        phone: editingCustomer.phone,
        altPhone: editingCustomer.altPhone || '',
        email: editingCustomer.email || '',
        address: editingCustomer.address || '',
        customerType: editingCustomer.customerType,
        gender: editingCustomer.gender || '',
        dateOfBirth: editingCustomer.dateOfBirth || '',
        openingBalance: editingCustomer.openingBalance,
        status: editingCustomer.status || 'active',
        notes: editingCustomer.notes || '',
      })
    } else {
      reset({
        name: '',
        phone: '',
        altPhone: '',
        email: '',
        address: '',
        customerType: 'general',
        gender: '',
        dateOfBirth: '',
        openingBalance: 0,
        status: 'active',
        notes: '',
      })
    }
  }, [open, editingCustomer, reset])

  const watchedPhone = watch('phone') || ''
  const duplicatePhoneMatch = useMemo(() => {
    const normalized = watchedPhone.replace(/\D/g, '')
    if (normalized.length < 7) return null
    return customers.find((c) => {
      if (editingCustomer && c.id === editingCustomer.id) return false
      if (c.isDefaultWalkIn) return false
      return c.phone.replace(/\D/g, '') === normalized
    })
  }, [watchedPhone, customers, editingCustomer])

  const submitForm = async (values: CustomerFormValues) => {
    try {
      if (editingCustomer) {
        await updateCustomer(editingCustomer.id, {
          name: values.name,
          phone: values.phone,
          altPhone: values.altPhone || '',
          email: values.email || '',
          address: values.address || '',
          customerType: values.customerType,
          gender: values.gender || '',
          dateOfBirth: values.dateOfBirth || '',
          openingBalance: values.openingBalance,
          status: values.status,
          notes: values.notes || '',
        })
        toast.success(`Customer "${values.name}" updated`)
        onSaved?.({ ...editingCustomer, ...values }, selectAfterSaveRef.current)
      } else {
        const created = await createCustomer({
          name: values.name,
          phone: values.phone,
          altPhone: values.altPhone || '',
          email: values.email || '',
          address: values.address || '',
          customerType: values.customerType,
          gender: values.gender || '',
          dateOfBirth: values.dateOfBirth || '',
          openingBalance: values.openingBalance,
          status: values.status,
          notes: values.notes || '',
        })
        toast.success(`Customer "${created.name}" (${created.customerCode}) saved`)
        onSaved?.(created, selectAfterSaveRef.current)
      }
      onOpenChange(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save customer')
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={editingCustomer ? `Edit Customer — ${editingCustomer.name}` : 'Add New Customer'}
      description="Customer represents the person purchasing medicines. Multiple patients can be linked to one customer."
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
            {isSubmitting ? 'Saving...' : 'Save Customer'}
          </Button>
          {showSaveAndSelect && !editingCustomer && (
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
            <Label htmlFor="cust-name">Full Name *</Label>
            <Input id="cust-name" {...register('name')} placeholder="e.g. Md. Rahim Uddin" />
            {errors.name && <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.name.message}</p>}
          </div>
          <div>
            <Label htmlFor="cust-type">Customer Type</Label>
            <Select id="cust-type" {...register('customerType')}>
              <option value="general">General Customer</option>
              <option value="regular">Regular Customer</option>
              <option value="wholesale">Wholesale Customer</option>
              <option value="clinic">Clinic</option>
              <option value="doctor">Doctor</option>
              <option value="walk_in">Walk-in Customer</option>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Label htmlFor="cust-phone">Phone Number *</Label>
            <Input id="cust-phone" {...register('phone')} placeholder="017XX-XXXXXX" />
            {errors.phone && <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.phone.message}</p>}
          </div>
          <div>
            <Label htmlFor="cust-alt-phone">Alternative Phone</Label>
            <Input id="cust-alt-phone" {...register('altPhone')} placeholder="Optional backup phone" />
          </div>
        </div>

        {duplicatePhoneMatch && (
          <div className="rounded-md border border-[#F5D69E] bg-[#FEF6E7] px-3 py-2 text-xs text-[#9A5B13] flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-[#E6A23C] shrink-0 mt-0.5" />
            <div>
              <strong>Possible duplicate phone:</strong>{' '}
              {duplicatePhoneMatch.name} ({duplicatePhoneMatch.customerCode}) already uses{' '}
              {duplicatePhoneMatch.phone}. Verify before creating a duplicate account.
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <Label htmlFor="cust-email">Email</Label>
            <Input id="cust-email" type="email" {...register('email')} placeholder="name@example.com" />
            {errors.email && <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.email.message}</p>}
          </div>
          <div>
            <Label htmlFor="cust-gender">Gender (optional)</Label>
            <Select id="cust-gender" {...register('gender')}>
              <option value="">Not specified</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="cust-dob">Date of Birth (optional)</Label>
            <Input id="cust-dob" type="date" {...register('dateOfBirth')} />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <Label htmlFor="cust-address">Address</Label>
            <Input id="cust-address" {...register('address')} placeholder="House, Road, Area, Dhaka" />
          </div>
          <div>
            <Label htmlFor="cust-balance">Opening Balance (BDT ৳)</Label>
            <Input id="cust-balance" type="number" step="0.01" min="0" {...register('openingBalance')} />
          </div>
        </div>

        {editingCustomer && (
          <div>
            <Label htmlFor="cust-status">Customer Status</Label>
            <Select id="cust-status" {...register('status')}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="archived">Archived</option>
            </Select>
          </div>
        )}

        <div>
          <Label htmlFor="cust-notes">Customer Notes</Label>
          <Textarea
            id="cust-notes"
            {...register('notes')}
            placeholder="Delivery preferences, credit terms, notes..."
          />
        </div>
      </form>
    </Modal>
  )
}
