import { useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import { Award, Edit, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  Badge,
  Button,
  ConfirmDialog,
  Input,
  Label,
  Modal,
  PageHeader,
  StatCard,
  Textarea,
} from '@/components/common/ui'
import { DataTable } from '@/components/common/DataTable'
import { useBrands, useProducts } from '@/hooks/useData'
import { createBrand, deleteBrand, updateBrand } from '@/services/pharmacyService'
import type { Brand } from '@/types'

export function BrandsPage() {
  const brands = useBrands()
  const products = useProducts()

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Brand | null>(null)
  const [name, setName] = useState('')
  const [manufacturer, setManufacturer] = useState('')
  const [country, setCountry] = useState('Bangladesh')
  const [description, setDescription] = useState('')
  const [deleting, setDeleting] = useState<Brand | null>(null)

  const productCountMap = useMemo(() => {
    const map = new Map<string, number>()
    for (const p of products) {
      map.set(p.brand, (map.get(p.brand) || 0) + 1)
    }
    return map
  }, [products])

  const openCreate = () => {
    setEditing(null)
    setName('')
    setManufacturer('')
    setCountry('Bangladesh')
    setDescription('')
    setModalOpen(true)
  }

  const openEdit = (b: Brand) => {
    setEditing(b)
    setName(b.name)
    setManufacturer(b.manufacturer || '')
    setCountry(b.country || 'Bangladesh')
    setDescription(b.description || '')
    setModalOpen(true)
  }

  const handleSave = async () => {
    if (!name.trim()) {
      toast.error('Brand name is required')
      return
    }
    try {
      if (editing) {
        await updateBrand(editing.id, {
          name: name.trim(),
          manufacturer: manufacturer.trim(),
          country: country.trim(),
          description: description.trim(),
        })
        toast.success(`Brand "${name.trim()}" updated`)
      } else {
        await createBrand({
          name: name.trim(),
          manufacturer: manufacturer.trim(),
          country: country.trim(),
          description: description.trim(),
        })
        toast.success(`Brand "${name.trim()}" created`)
      }
      setModalOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save brand')
    }
  }

  const columns = useMemo<ColumnDef<Brand, unknown>[]>(
    () => [
      {
        accessorKey: 'name',
        header: 'Brand Name',
        cell: ({ row }) => (
          <div className="font-semibold text-[#202B3C]">{row.original.name}</div>
        ),
      },
      {
        accessorKey: 'manufacturer',
        header: 'Manufacturer',
        cell: ({ row }) => row.original.manufacturer || '—',
      },
      {
        accessorKey: 'country',
        header: 'Origin Country',
        cell: ({ row }) => <Badge variant="default">{row.original.country || 'Bangladesh'}</Badge>,
      },
      {
        id: 'products',
        header: 'Products',
        cell: ({ row }) => (
          <Badge variant="primary">{productCountMap.get(row.original.name) || 0} item(s)</Badge>
        ),
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex items-center gap-1">
            <Button size="icon" variant="ghost" title="Edit Brand" onClick={() => openEdit(row.original)}>
              <Edit className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="text-[#D94B4B]"
              title="Delete Brand"
              onClick={() => setDeleting(row.original)}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ),
      },
    ],
    [productCountMap]
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Brand Management"
        subtitle="Manage pharmaceutical brands and manufacturers available across the product catalog."
        breadcrumbs={[{ label: 'Catalog' }, { label: 'Brands' }]}
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Add Brand
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StatCard
          label="Total Brands"
          value={brands.length}
          icon={<Award className="h-4 w-4" />}
        />
        <StatCard
          label="Bangladeshi Brands"
          value={brands.filter((b) => (b.country || '').toLowerCase().includes('bangladesh')).length}
          tone="success"
        />
        <StatCard label="Catalog Products Covered" value={products.length} tone="primary" />
      </div>

      <DataTable
        data={brands}
        columns={columns}
        searchPlaceholder="Search brands or manufacturers..."
      />

      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editing ? `Edit Brand — ${editing.name}` : 'Add New Brand'}
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave}>Save Brand</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <Label htmlFor="brand-name">Brand Name *</Label>
            <Input
              id="brand-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Aristopharma"
            />
          </div>
          <div>
            <Label htmlFor="brand-mfg">Manufacturer</Label>
            <Input
              id="brand-mfg"
              value={manufacturer}
              onChange={(e) => setManufacturer(e.target.value)}
              placeholder="e.g. Aristopharma Ltd."
            />
          </div>
          <div>
            <Label htmlFor="brand-country">Origin Country</Label>
            <Input
              id="brand-country"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="Bangladesh"
            />
          </div>
          <div>
            <Label htmlFor="brand-desc">Description</Label>
            <Textarea
              id="brand-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional notes about this brand"
            />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete Brand?"
        message={`Delete brand "${deleting?.name}"? Brands currently assigned to products cannot be deleted.`}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!deleting) return
          try {
            await deleteBrand(deleting.id)
            toast.success('Brand deleted')
            setDeleting(null)
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Cannot delete brand')
          }
        }}
      />
    </div>
  )
}
