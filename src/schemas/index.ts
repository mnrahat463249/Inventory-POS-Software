import { z } from 'zod'

export const productSchema = z.object({
  name: z.string().trim().min(2, 'Product name is required'),
  genericName: z.string().trim().min(1, 'Generic name is required'),
  brand: z.string().trim().min(1, 'Brand is required'),
  sku: z.string().trim().min(2, 'SKU is required'),
  barcode: z.string().trim().optional().default(''),
  categoryId: z.string().min(1, 'Category is required'),
  manufacturer: z.string().trim().min(1, 'Manufacturer is required'),
  description: z.string().optional().default(''),
  purchasePrice: z.coerce.number().min(0, 'Purchase price cannot be negative'),
  sellingPrice: z.coerce.number().min(0, 'Selling price cannot be negative'),
  mrp: z
    .union([z.coerce.number().min(0, 'MRP cannot be negative'), z.literal('')])
    .optional(),
  wholesalePrice: z.coerce.number().min(0, 'Wholesale price cannot be negative'),
  unit: z.string().trim().min(1, 'Unit is required'),
  stock: z.coerce.number().int().min(0, 'Stock cannot be negative'),
  minStock: z.coerce.number().int().min(0, 'Min stock cannot be negative'),
  maxStock: z
    .union([z.coerce.number().int().min(0, 'Max stock cannot be negative'), z.literal('')])
    .optional(),
  batchNumber: z.string().trim().min(1, 'Batch number is required'),
  shelfLocation: z.string().optional().default(''),
  manufacturingDate: z.string().min(1, 'Manufacturing date is required'),
  expiryDate: z.string().min(1, 'Expiry date is required'),
  prescriptionRequired: z.boolean().default(false),
  productType: z.enum(['pharmacy', 'non_pharmacy']).default('pharmacy'),
  isService: z.boolean().default(false),
  isLasa: z.boolean().default(false),
  tallManName: z.string().trim().optional().default(''),
  lasaPairName: z.string().trim().optional().default(''),
  lasaWarningNote: z.string().trim().optional().default(''),
  vatRate: z.coerce.number().min(0).max(100),
  imageUrl: z.string().optional().default(''),
  status: z.enum(['active', 'inactive', 'discontinued']).default('active'),
})

export type ProductFormValues = z.infer<typeof productSchema>

export const customerSchema = z.object({
  name: z.string().trim().min(2, 'Customer full name is required'),
  phone: z.string().trim().min(6, 'Valid phone number is required'),
  altPhone: z.string().trim().optional().default(''),
  email: z.string().trim().email('Invalid email address').optional().or(z.literal('')),
  address: z.string().trim().optional().default(''),
  customerType: z
    .enum([
      'walk_in',
      'general',
      'regular',
      'wholesale',
      'clinic',
      'doctor',
      'vip',
      'corporate',
      'hospital',
    ])
    .default('general'),
  gender: z.enum(['', 'male', 'female', 'other']).optional().default(''),
  dateOfBirth: z.string().optional().default(''),
  openingBalance: z.coerce.number().min(0, 'Opening balance must be >= 0').default(0),
  status: z.enum(['active', 'inactive', 'archived']).default('active'),
  notes: z.string().optional().default(''),
})

export type CustomerFormValues = z.infer<typeof customerSchema>

export const patientSchema = z.object({
  name: z.string().trim().min(2, 'Patient name is required'),
  linkedCustomerId: z.string().min(1, 'Linked customer is required'),
  phone: z.string().trim().optional().default(''),
  dateOfBirth: z.string().optional().default(''),
  age: z.union([z.coerce.number().int().min(0).max(130), z.literal('')]).optional(),
  gender: z.enum(['', 'male', 'female', 'other']).optional().default(''),
  address: z.string().trim().optional().default(''),
  bloodGroup: z
    .enum(['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'])
    .optional()
    .default(''),
  notes: z.string().optional().default(''),
  medicalNotes: z.string().optional().default(''),
})

export type PatientFormValues = z.infer<typeof patientSchema>

export const doctorSchema = z.object({
  name: z.string().trim().min(2, 'Doctor name is required'),
  specialization: z.string().trim().min(2, 'Specialization is required'),
  phone: z.string().trim().min(6, 'Phone number is required'),
  chamber: z.string().trim().min(2, 'Chamber / Clinic is required'),
  registrationNo: z.string().trim().optional().default(''),
  address: z.string().trim().optional().default(''),
  notes: z.string().optional().default(''),
  status: z.enum(['active', 'inactive']).default('active'),
})

export type DoctorFormValues = z.infer<typeof doctorSchema>

export const prescriptionSchema = z.object({
  customerId: z.string().min(1, 'Customer is required'),
  patientId: z.string().optional().default(''),
  doctorId: z.string().optional().default(''),
  doctorName: z.string().trim().min(2, 'Doctor name is required'),
  doctorRegNo: z.string().trim().optional().default(''),
  prescriptionDate: z.string().min(1, 'Prescription date is required'),
  referenceNumber: z.string().trim().min(1, 'Reference number is required'),
  notes: z.string().optional().default(''),
})

export type PrescriptionFormValues = z.infer<typeof prescriptionSchema>

export const supplierSchema = z.object({
  name: z.string().trim().min(2, 'Supplier name is required'),
  companyName: z.string().trim().optional().default(''),
  contactPerson: z.string().trim().optional().default(''),
  phone: z.string().trim().min(6, 'Valid phone number is required'),
  email: z.string().trim().email('Invalid email address').optional().or(z.literal('')),
  address: z.string().trim().optional().default(''),
  tradeLicense: z.string().trim().optional().default(''),
  openingBalance: z.coerce.number().min(0, 'Opening balance must be >= 0').default(0),
  notes: z.string().optional().default(''),
})

export type SupplierFormValues = z.infer<typeof supplierSchema>

export const expenseSchema = z.object({
  categoryId: z.string().min(1, 'Category is required'),
  title: z.string().trim().min(2, 'Title is required'),
  amount: z.coerce.number().min(0.01, 'Amount must be greater than 0'),
  expenseDate: z.string().min(1, 'Date is required'),
  paymentMethod: z
    .enum(['cash', 'card', 'bkash', 'nagad', 'rocket', 'bank_transfer'])
    .default('cash'),
  referenceNo: z.string().optional().default(''),
  notes: z.string().optional().default(''),
})

export type ExpenseFormValues = z.infer<typeof expenseSchema>

export const staffSchema = z.object({
  name: z.string().trim().min(2, 'Staff name is required'),
  email: z.string().trim().email('Valid email is required'),
  phone: z.string().trim().min(6, 'Phone is required'),
  role: z.enum([
    'Super Admin',
    'Admin',
    'Manager',
    'Cashier',
    'Pharmacist',
    'Inventory Manager',
  ]),
  status: z.enum(['active', 'inactive']).default('active'),
})

export type StaffFormValues = z.infer<typeof staffSchema>
