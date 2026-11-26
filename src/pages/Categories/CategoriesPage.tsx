import { useMemo, useState } from 'react'
import { Edit, FolderTree, Plus, Trash2 } from 'lucide-react'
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
import { useCategories, useProducts } from '@/hooks/useData'
import { createCategory, deleteCategory, updateCategory } from '@/services/pharmacyService'
import type { Category } from '@/types'

const ICONS = ['pill', 'syringe', 'heart', 'sparkles', 'droplet', 'activity', 'sun', 'wind', 'stethoscope']

export function CategoriesPage() {
  const categories = useCategories()
  const products = useProducts()

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Category | null>(null)
  const [name, setName] = useState('')
  const [icon, setIcon] = useState('pill')
  const [description, setDescription] = useState('')
  const [deleting, setDeleting] = useState<Category | null>(null)

  const counts = useMemo(() => {
    const map = new Map<string, number>()
    for (const p of products) {
      map.set(p.categoryId, (map.get(p.categoryId) || 0) + 1)
    }
    return map
  }, [products])

  const openCreate = () => {
    setEditing(null)
    setName('')
    setIcon('pill')
    setDescription('')
    setModalOpen(true)
  }

  const openEdit = (cat: Category) => {
    setEditing(cat)
    setName(cat.name)
    setIcon(cat.icon)
    setDescription(cat.description || '')
    setModalOpen(true)
  }

  const handleSave = async () => {
    if (!name.trim()) {
      toast.error('Category name is required')
      return
    }
    try {
      if (editing) {
        await updateCategory(editing.id, { name: name.trim(), icon, description: description.trim() })
        toast.success('Category updated')
      } else {
        await createCategory({ name: name.trim(), icon, description: description.trim() })
        toast.success('Category created')
      }
      setModalOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save category')
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Product Categories"
        subtitle="Organize pharmacy catalog categories displayed on the POS category bar."
        breadcrumbs={[{ label: 'Catalog' }, { label: 'Categories' }]}
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Add Category
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {categories.map((cat) => (
          <Card key={cat.id} className="p-4 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <FolderTree className="h-4 w-4 text-[#328CC6] shrink-0" />
                <h3 className="text-sm font-bold text-[#202B3C] truncate">{cat.name}</h3>
              </div>
              <p className="text-xs text-[#7B8494] mt-1 line-clamp-2">
                {cat.description || 'Pharmacy medicine category'}
              </p>
              <div className="mt-2.5 flex items-center gap-2">
                <Badge variant="primary">{counts.get(cat.id) || 0} products</Badge>
                <Badge variant="default">Icon: {cat.icon}</Badge>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <Button size="icon" variant="ghost" onClick={() => openEdit(cat)}>
                <Edit className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="text-[#D94B4B] hover:bg-[#FEF2F2]"
                onClick={() => setDeleting(cat)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </Card>
        ))}
      </div>

      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editing ? 'Edit Category' : 'Add Category'}
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave}>Save Category</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <Label>Category Name *</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Pediatrics" />
          </div>
          <div>
            <Label>POS Pill Icon</Label>
            <Select value={icon} onChange={(e) => setIcon(e.target.value)}>
              {ICONS.map((i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Description</Label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short category description"
            />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete Category?"
        message={`Delete category "${deleting?.name}"? Categories with assigned products cannot be deleted.`}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!deleting) return
          try {
            await deleteCategory(deleting.id)
            toast.success('Category deleted')
            setDeleting(null)
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Cannot delete category')
          }
        }}
      />
    </div>
  )
}
