import { useMemo, useState } from 'react'
import { Building2, Edit, Layers, Monitor, Plus, Sparkles, Trash2, UserCheck } from 'lucide-react'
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
} from '@/components/common/ui'
import { useMasterRecords } from '@/hooks/useData'
import {
  deleteMasterRecord,
  saveMasterRecord,
  seedDefaultMasterRecords,
} from '@/services/pharmacyService'
import type { MasterRecord, MasterRecordKind } from '@/types'

const KIND_TABS: {
  key: MasterRecordKind
  label: string
  singular: string
  codeHint: string
  nameHint: string
}[] = [
  {
    key: 'unit_type',
    label: 'Unit Types',
    singular: 'Unit Type',
    codeHint: 'e.g. TAB / STR / BOX / BTL',
    nameHint: 'e.g. Tablet, Strip, Bottle, Box',
  },
  {
    key: 'counter',
    label: 'Checkout Counters',
    singular: 'Counter',
    codeHint: 'e.g. counter-1',
    nameHint: 'e.g. Counter 1 (Pharmacy Items)',
  },
  {
    key: 'designation',
    label: 'Staff Designations',
    singular: 'Designation',
    codeHint: 'e.g. RPH / CSH / MGR',
    nameHint: 'e.g. Registered Pharmacist',
  },
  {
    key: 'company',
    label: 'Companies (Manufacturers)',
    singular: 'Company',
    codeHint: 'e.g. SQR / INC / BEX',
    nameHint: 'e.g. Square Pharmaceuticals PLC',
  },
]

export function SetupMastersPage() {
  const allMasters = useMasterRecords()

  const [activeKind, setActiveKind] = useState<MasterRecordKind>('unit_type')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<MasterRecord | null>(null)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [description, setDescription] = useState('')
  const [isActive, setIsActive] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState<MasterRecord | null>(null)

  const currentTab = KIND_TABS.find((t) => t.key === activeKind)!

  const counts = useMemo(() => {
    const map: Record<MasterRecordKind, number> = {
      unit_type: 0,
      counter: 0,
      designation: 0,
      company: 0,
    }
    for (const r of allMasters) {
      map[r.kind] = (map[r.kind] || 0) + 1
    }
    return map
  }, [allMasters])

  const filtered = useMemo(
    () => allMasters.filter((r) => r.kind === activeKind),
    [allMasters, activeKind]
  )

  const openCreate = () => {
    setEditing(null)
    setName('')
    setCode('')
    setDescription('')
    setIsActive(true)
    setFormOpen(true)
  }

  const openEdit = (r: MasterRecord) => {
    setEditing(r)
    setName(r.name)
    setCode(r.code || '')
    setDescription(r.description || '')
    setIsActive(r.isActive)
    setFormOpen(true)
  }

  const handleSave = async () => {
    if (!name.trim()) {
      toast.error(`${currentTab.singular} name is required`)
      return
    }
    setSaving(true)
    try {
      await saveMasterRecord({
        id: editing?.id,
        kind: activeKind,
        name,
        code,
        description,
        isActive,
      })
      toast.success(editing ? `Updated ${currentTab.singular}` : `Added ${currentTab.singular}`)
      setFormOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const handleLoadDefaults = async (kind?: MasterRecordKind) => {
    const count = await seedDefaultMasterRecords(kind)
    if (count > 0) {
      toast.success(`Loaded ${count} recommended default master record(s)`)
    } else {
      toast.info('Default master records are already populated for this section')
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Master SetUp Configuration"
        subtitle="Configure reusable measurement Unit Types, POS Checkout Counters, Staff Designations, and Pharmaceutical Companies."
        breadcrumbs={[{ label: 'Catalog' }, { label: 'Master SetUp' }]}
        actions={
          <>
            <Button variant="secondary" onClick={() => handleLoadDefaults()}>
              <Sparkles className="h-3.5 w-3.5" />
              Load Recommended Defaults
            </Button>
            <Button onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" />
              Add {currentTab.singular}
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Unit Types"
          value={counts.unit_type}
          icon={<Layers className="h-4 w-4" />}
          tone="primary"
        />
        <StatCard
          label="Checkout Counters"
          value={counts.counter}
          icon={<Monitor className="h-4 w-4" />}
          tone="success"
        />
        <StatCard
          label="Staff Designations"
          value={counts.designation}
          icon={<UserCheck className="h-4 w-4" />}
        />
        <StatCard
          label="Pharmaceutical Companies"
          value={counts.company}
          icon={<Building2 className="h-4 w-4" />}
          tone="warning"
        />
      </div>

      <div className="flex flex-wrap gap-1.5 border-b border-[#E5EAF0] pb-2">
        {KIND_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActiveKind(t.key)}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              activeKind === t.key
                ? 'bg-[#328CC6] text-white'
                : 'bg-white border border-[#E5EAF0] text-[#202B3C] hover:bg-[#F8FAFC]'
            }`}
          >
            {t.label} ({counts[t.key]})
          </button>
        ))}
      </div>

      <div className="rounded-lg border border-[#E5EAF0] bg-white overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
            <tr>
              <th className="px-3 py-2.5 font-semibold">Name</th>
              <th className="px-3 py-2.5 font-semibold">Code</th>
              <th className="px-3 py-2.5 font-semibold">Description</th>
              <th className="px-3 py-2.5 font-semibold">Status</th>
              <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F5F9]">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-[#7B8494]">
                  No {currentTab.label.toLowerCase()} configured yet. Click &ldquo;Load Recommended Defaults&rdquo; or &ldquo;Add {currentTab.singular}&rdquo;.
                </td>
              </tr>
            ) : (
              filtered.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2.5 font-semibold text-[#202B3C]">{r.name}</td>
                  <td className="px-3 py-2.5 font-mono text-[#328CC6]">{r.code || '—'}</td>
                  <td className="px-3 py-2.5 text-[#5A6577]">{r.description || '—'}</td>
                  <td className="px-3 py-2.5">
                    <Badge variant={r.isActive ? 'success' : 'default'}>
                      {r.isActive ? 'Active' : 'Inactive'}
                    </Badge>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button size="icon" variant="ghost" onClick={() => openEdit(r)}>
                        <Edit className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-[#D94B4B]"
                        onClick={() => setDeleting(r)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal
        open={formOpen}
        onOpenChange={setFormOpen}
        title={editing ? `Edit ${currentTab.singular}` : `Add ${currentTab.singular}`}
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? 'Saving...' : 'Save'}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <Label htmlFor="ms-name">Name *</Label>
            <Input
              id="ms-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={currentTab.nameHint}
            />
          </div>
          <div>
            <Label htmlFor="ms-code">Short Code</Label>
            <Input
              id="ms-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={currentTab.codeHint}
            />
          </div>
          <div>
            <Label htmlFor="ms-desc">Description</Label>
            <Input
              id="ms-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description"
            />
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            <span>Active (available in dropdowns)</span>
          </label>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${currentTab.singular}?`}
        message={`Remove "${deleting?.name}" from Master SetUp? Existing historical records will not be altered.`}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!deleting) return
          await deleteMasterRecord(deleting.id)
          toast.success(`Deleted ${deleting.name}`)
          setDeleting(null)
        }}
      />
    </div>
  )
}
