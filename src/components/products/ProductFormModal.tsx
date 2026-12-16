import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ImagePlus, Info, RefreshCw, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button, Input, Label, Modal, Select, Textarea } from '@/components/common/ui'
import { productSchema, type ProductFormValues } from '@/schemas'
import { useBrands, useCategories, useMasterRecords, useProducts, useSettings } from '@/hooks/useData'
import { createProduct, updateProduct } from '@/services/pharmacyService'
import {
  DEFAULT_SETUP_MASTERS,
  getEffectiveProductType,
  validateProductUniqueness,
} from '@/utils/calculations'
import { generateBarcodeValue } from '@/utils/barcode'
import { processImageFileToDataUrl } from '@/utils/image'
import type { Product } from '@/types'

const FALLBACK_UNITS = ['tab', 'cap', 'box', 'pack', 'pcs', 'bottle', 'tube', 'strip', 'ml', 'supp', 'visit']

export function ProductFormModal({
  open,
  onOpenChange,
  product,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  product?: Product | null
}) {
  const categories = useCategories()
  const brands = useBrands()
  const products = useProducts()
  const settings = useSettings()
  const unitMasters = useMasterRecords('unit_type')
  const companyMasters = useMasterRecords('company')

  const unitOptions = useMemo(() => {
    const activeUnits = unitMasters
      .filter((u) => u.isActive && u.name.trim())
      .map((u) => u.name.trim())
    const base = activeUnits.length > 0 ? activeUnits : FALLBACK_UNITS
    // Preserve previously saved product.unit with exact casing so HTML <select> matches reliably
    if (product?.unit && !base.includes(product.unit)) {
      return [product.unit, ...base]
    }
    return base
  }, [unitMasters, product?.unit])

  const companyOptions = useMemo(() => {
    const activeCompanies = companyMasters
      .filter((c) => c.isActive && c.name.trim())
      .map((c) => c.name.trim())
    const base =
      activeCompanies.length > 0
        ? activeCompanies
        : DEFAULT_SETUP_MASTERS.company.map((c) => c.name)
    if (
      product?.manufacturer &&
      !base.some((c) => c.toLowerCase() === product.manufacturer.toLowerCase())
    ) {
      return [product.manufacturer, ...base]
    }
    return base
  }, [companyMasters, product?.manufacturer])
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [imagePreview, setImagePreview] = useState('')
  const [uploading, setUploading] = useState(false)

  const today = new Date().toISOString().slice(0, 10)
  const nextYear = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10)
  const isEditingPhysical = Boolean(product && !product.isService)

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ProductFormValues>({
    resolver: zodResolver(productSchema) as never,
    defaultValues: {
      name: '',
      genericName: '',
      brand: '',
      sku: '',
      barcode: generateBarcodeValue(settings?.pos.barcodePrefix || '894'),
      categoryId: categories[0]?.id || '',
      manufacturer: '',
      description: '',
      purchasePrice: 0,
      sellingPrice: 0,
      mrp: '',
      wholesalePrice: 0,
      unit: 'tab',
      stock: 0,
      minStock: settings?.inventory.lowStockThreshold ?? 15,
      maxStock: '',
      batchNumber: '',
      shelfLocation: '',
      manufacturingDate: today,
      expiryDate: nextYear,
      prescriptionRequired: false,
      productType: 'pharmacy',
      isService: false,
      isLasa: false,
      tallManName: '',
      lasaPairName: '',
      lasaWarningNote: '',
      vatRate: settings?.pos.vatRate ?? 0,
      imageUrl: '',
      status: 'active',
    },
  })

  useEffect(() => {
    if (!open) return
    if (product) {
      reset({
        name: product.name,
        genericName: product.genericName,
        brand: product.brand,
        sku: product.sku,
        barcode: product.barcode || '',
        categoryId: product.categoryId,
        manufacturer: product.manufacturer,
        description: product.description,
        purchasePrice: product.purchasePrice,
        sellingPrice: product.sellingPrice,
        mrp: product.mrp !== undefined ? product.mrp : '',
        wholesalePrice: product.wholesalePrice,
        unit: product.unit,
        stock: product.stock,
        minStock: product.minStock,
        maxStock: product.maxStock !== undefined ? product.maxStock : '',
        batchNumber: product.batchNumber,
        shelfLocation: product.shelfLocation || '',
        manufacturingDate: product.manufacturingDate,
        expiryDate: product.expiryDate,
        prescriptionRequired: product.prescriptionRequired,
        productType: getEffectiveProductType(product),
        isService: Boolean(product.isService),
        isLasa: Boolean(product.isLasa),
        tallManName: product.tallManName || '',
        lasaPairName: product.lasaPairName || '',
        lasaWarningNote: product.lasaWarningNote || '',
        vatRate: product.vatRate,
        imageUrl: product.imageUrl,
        status: product.status === 'deleted' ? 'active' : product.status,
      })
      setImagePreview(product.imageUrl || '')
    } else {
      const code = generateBarcodeValue(settings?.pos.barcodePrefix || '894')
      const sku = `MED-${Math.random().toString(36).slice(2, 7).toUpperCase()}`
      const batch = `BTH-${new Date().getFullYear().toString().slice(-2)}${String(
        new Date().getMonth() + 1
      ).padStart(2, '0')}`
      reset({
        name: '',
        genericName: '',
        brand: '',
        sku,
        barcode: code,
        categoryId: categories[0]?.id || '',
        manufacturer: '',
        description: '',
        purchasePrice: 0,
        sellingPrice: 0,
        mrp: '',
        wholesalePrice: 0,
        unit: unitOptions[0] || 'tab',
        stock: 0,
        minStock: settings?.inventory.lowStockThreshold ?? 15,
        maxStock: '',
        batchNumber: batch,
        shelfLocation: 'A-01-01',
        manufacturingDate: today,
        expiryDate: nextYear,
        prescriptionRequired: false,
        productType: 'pharmacy',
        isService: false,
        isLasa: false,
        tallManName: '',
        lasaPairName: '',
        lasaWarningNote: '',
        vatRate: 0,
        imageUrl: '',
        status: 'active',
      })
      setImagePreview('')
    }
  }, [open, product, categories, settings, reset, today, nextYear])

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    try {
      const result = await processImageFileToDataUrl(file)
      setImagePreview(result.dataUrl)
      setValue('imageUrl', result.dataUrl)
      toast.success('Product image ready for storage')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Image upload failed')
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleRemoveImage = () => {
    setImagePreview('')
    setValue('imageUrl', '')
  }

  const onSubmit = async (values: ProductFormValues) => {
    // Immediate client-side uniqueness check for crisp inline feedback
    const uniq = validateProductUniqueness({
      sku: values.sku,
      barcode: values.barcode,
      existingProducts: products,
      excludeProductId: product?.id,
    })
    if (!uniq.valid) {
      if (uniq.field) {
        setError(uniq.field, { type: 'manual', message: uniq.error || 'Duplicate value' })
      }
      toast.error(uniq.error || 'Duplicate SKU or barcode')
      return
    }

    try {
      const parsedMrp =
        values.mrp === '' || values.mrp === undefined ? undefined : Number(values.mrp)
      const parsedMaxStock =
        values.maxStock === '' || values.maxStock === undefined ? undefined : Number(values.maxStock)

      const payload = {
        ...values,
        sku: values.sku.trim(),
        barcode: (values.barcode || '').trim(),
        mrp: parsedMrp,
        maxStock: parsedMaxStock,
        isLasa: Boolean(values.isLasa),
        tallManName: values.isLasa ? (values.tallManName || '').trim() || undefined : undefined,
        lasaPairName: values.isLasa ? (values.lasaPairName || '').trim() || undefined : undefined,
        lasaWarningNote: values.isLasa ? (values.lasaWarningNote || '').trim() || undefined : undefined,
        imageUrl: imagePreview,
      }
      if (product) {
        await updateProduct(product.id, payload)
        toast.success(`Updated "${values.name}"`)
      } else {
        await createProduct(payload)
        toast.success(`Created "${values.name}"`)
      }
      onOpenChange(false)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save product'
      if (message.toLowerCase().includes('sku')) {
        setError('sku', { type: 'manual', message })
      } else if (message.toLowerCase().includes('barcode')) {
        setError('barcode', { type: 'manual', message })
      }
      toast.error(message)
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={product ? `Edit Product — ${product.name}` : 'Add New Product'}
      description="All pricing is stored in Bangladeshi Taka (BDT ৳). Supports manual JPG, JPEG, PNG, and WebP image uploads."
      maxWidthClass="max-w-3xl"
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSubmit(onSubmit)} disabled={isSubmitting || uploading}>
            {isSubmitting ? 'Saving...' : product ? 'Update Product' : 'Create Product'}
          </Button>
        </>
      }
    >
      <form className="space-y-4" onSubmit={handleSubmit(onSubmit)}>
        {/* Manual Image Upload Section */}
        <div className="rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3.5 flex flex-col sm:flex-row items-center gap-4">
          <div className="h-24 w-32 rounded-md border border-[#E5EAF0] bg-white flex items-center justify-center overflow-hidden shrink-0">
            {imagePreview ? (
              <img src={imagePreview} alt="Preview" className="h-full w-full object-contain p-1" />
            ) : (
              <div className="text-center text-[#94A3B8]">
                <ImagePlus className="h-6 w-6 mx-auto" />
                <span className="text-[10px] block mt-1">No image</span>
              </div>
            )}
          </div>
          <div className="flex-1 text-center sm:text-left">
            <div className="text-xs font-semibold text-[#202B3C]">Product Image (IndexedDB Storage)</div>
            <p className="text-[11px] text-[#7B8494] mt-0.5">
              Upload JPG, JPEG, PNG, or WebP (max 5 MB). You can replace or delete the image anytime.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mt-2.5">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
              >
                <Upload className="h-3.5 w-3.5" />
                {uploading ? 'Processing...' : imagePreview ? 'Replace Image' : 'Upload Image'}
              </Button>
              {imagePreview && (
                <Button type="button" size="sm" variant="dangerOutline" onClick={handleRemoveImage}>
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Image
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Basic Info & Classification */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div className="sm:col-span-2">
            <Label>Product Name *</Label>
            <Input {...register('name')} placeholder="e.g. Napa Extra 500mg" />
            {errors.name && <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.name.message}</p>}
          </div>
          <div>
            <Label>Classification *</Label>
            <Select {...register('productType')}>
              <option value="pharmacy">Pharmacy</option>
              <option value="non_pharmacy">None-Pharmacy</option>
            </Select>
          </div>
          <div>
            <Label>Category *</Label>
            <Select {...register('categoryId')}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            {errors.categoryId && (
              <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.categoryId.message}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <Label>Generic Name *</Label>
            <Input {...register('genericName')} placeholder="e.g. Paracetamol + Caffeine" />
            {errors.genericName && (
              <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.genericName.message}</p>
            )}
          </div>
          <div>
            <Label htmlFor="prod-brand">Brand *</Label>
            <Input id="prod-brand" list="pharmacy-brands-list" {...register('brand')} placeholder="e.g. Beximco Pharma" />
            <datalist id="pharmacy-brands-list">
              {brands.map((b) => (
                <option key={b.id} value={b.name} />
              ))}
            </datalist>
            {errors.brand && <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.brand.message}</p>}
          </div>
          <div>
            <Label htmlFor="prod-manufacturer">Manufacturer / Company *</Label>
            <Input
              id="prod-manufacturer"
              list="pharmacy-companies-list"
              {...register('manufacturer')}
              placeholder="e.g. Beximco Pharmaceuticals Ltd."
            />
            <datalist id="pharmacy-companies-list">
              {companyOptions.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            {errors.manufacturer && (
              <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.manufacturer.message}</p>
            )}
          </div>
        </div>

        {/* Identifiers */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <Label>SKU * (Unique)</Label>
            <Input {...register('sku')} placeholder="TAB-000025" />
            {errors.sku && <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.sku.message}</p>}
          </div>
          <div>
            <Label>Barcode (Unique if set)</Label>
            <div className="flex gap-1.5">
              <Input {...register('barcode')} placeholder="Optional or auto-generate" />
              <Button
                type="button"
                variant="secondary"
                size="icon"
                className="h-9 w-9 shrink-0"
                title="Generate Barcode"
                onClick={() =>
                  setValue('barcode', generateBarcodeValue(settings?.pos.barcodePrefix || '894'))
                }
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            </div>
            {errors.barcode && (
              <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.barcode.message}</p>
            )}
          </div>
          <div>
            <Label>Unit *</Label>
            <Select {...register('unit')}>
              {unitOptions.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {/* Pricing in BDT */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div>
            <Label>Purchase Price (৳) *</Label>
            <Input type="number" step="0.01" min="0" {...register('purchasePrice')} />
            {errors.purchasePrice && (
              <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.purchasePrice.message}</p>
            )}
          </div>
          <div>
            <Label>Selling Price (৳) *</Label>
            <Input type="number" step="0.01" min="0" {...register('sellingPrice')} />
            {errors.sellingPrice && (
              <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.sellingPrice.message}</p>
            )}
          </div>
          <div>
            <Label>MRP (৳)</Label>
            <Input type="number" step="0.01" min="0" placeholder="Max Retail" {...register('mrp')} />
            {errors.mrp && (
              <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.mrp.message}</p>
            )}
          </div>
          <div>
            <Label>Wholesale (৳)</Label>
            <Input type="number" step="0.01" min="0" {...register('wholesalePrice')} />
            {errors.wholesalePrice && (
              <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.wholesalePrice.message}</p>
            )}
          </div>
          <div>
            <Label>VAT (%)</Label>
            <Input type="number" step="0.1" min="0" max="100" {...register('vatRate')} />
          </div>
        </div>

        {/* Stock & Batch */}
        {isEditingPhysical && (
          <div className="flex items-start gap-2 rounded-md border border-[#E5EAF0] bg-[#F8FAFC] px-3 py-2 text-[11px] text-[#475569]">
            <Info className="h-3.5 w-3.5 text-[#328CC6] shrink-0 mt-0.5" />
            <span>
              Batch quantities, unit costs, and expiry dates are managed authoritatively in{' '}
              <strong>Purchases</strong> and <strong>Inventory / Batches</strong>. Editing product catalog details here preserves existing batch history untouched.
            </span>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <Label>{isEditingPhysical ? 'Batch Stock (Read-only)' : 'Opening Stock *'}</Label>
            <Input type="number" min="0" disabled={isEditingPhysical} {...register('stock')} />
            {errors.stock && <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.stock.message}</p>}
          </div>
          <div>
            <Label>Minimum Stock *</Label>
            <Input type="number" min="0" {...register('minStock')} />
          </div>
          <div>
            <Label>Max Stock (Overstock)</Label>
            <Input type="number" min="0" placeholder="Auto (× multiplier)" {...register('maxStock')} />
            {errors.maxStock && (
              <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.maxStock.message}</p>
            )}
          </div>
          <div>
            <Label>Shelf / Rack Location</Label>
            <Input {...register('shelfLocation')} placeholder="A-01-03" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <Label>{isEditingPhysical ? 'Primary Batch (Read-only)' : 'Opening Batch # *'}</Label>
            <Input disabled={isEditingPhysical} {...register('batchNumber')} placeholder="BTH-2601" />
            {errors.batchNumber && (
              <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.batchNumber.message}</p>
            )}
          </div>
          <div>
            <Label>Manufacturing Date *</Label>
            <Input type="date" disabled={isEditingPhysical} {...register('manufacturingDate')} />
          </div>
          <div>
            <Label>Expiry Date *</Label>
            <Input type="date" disabled={isEditingPhysical} {...register('expiryDate')} />
            {errors.expiryDate && (
              <p className="text-[11px] text-[#D94B4B] mt-0.5">{errors.expiryDate.message}</p>
            )}
          </div>
          <div>
            <Label>Product Status</Label>
            <Select {...register('status')}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="discontinued">Discontinued</option>
            </Select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-6 pt-1">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#202B3C] cursor-pointer">
            <input
              type="checkbox"
              {...register('prescriptionRequired')}
              className="h-4 w-4 rounded border-[#CBD5E1] accent-[#328CC6]"
            />
            Prescription Required (Rx Badge)
          </label>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#202B3C] cursor-pointer">
            <input
              type="checkbox"
              {...register('isService')}
              className="h-4 w-4 rounded border-[#CBD5E1] accent-[#328CC6]"
            />
            Clinical Service (Non-stock item)
          </label>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#D94B4B] cursor-pointer">
            <input
              type="checkbox"
              {...register('isLasa')}
              className="h-4 w-4 rounded border-[#CBD5E1] accent-[#D94B4B]"
            />
            LASA High-Alert Medicine (Look-Alike, Sound-Alike)
          </label>
        </div>

        {/* Explicit LASA Clinical Safety Configuration */}
        <div className="rounded-lg border border-[#F3C6C6] bg-[#FEF2F2]/50 p-3 space-y-2.5">
          <div className="text-[11px] font-bold text-[#991B1B]">
            LASA Clinical Safety Details (Only enforced when LASA checkbox above is checked)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Tall-Man Lettering Name</Label>
              <Input
                {...register('tallManName')}
                placeholder="e.g. cefoTAXIME 1g IV"
              />
            </div>
            <div>
              <Label>Look-Alike / Sound-Alike Pair</Label>
              <Input
                {...register('lasaPairName')}
                placeholder="e.g. cefuROXIME 750mg IV"
              />
            </div>
          </div>
          <div>
            <Label>LASA Warning Note</Label>
            <Input
              {...register('lasaWarningNote')}
              placeholder="e.g. Verify strength and vial color before dispensing."
            />
          </div>
        </div>

        <div>
          <Label>Description</Label>
          <Textarea {...register('description')} placeholder="Dosage details, storage requirements..." />
        </div>
      </form>
    </Modal>
  )
}
