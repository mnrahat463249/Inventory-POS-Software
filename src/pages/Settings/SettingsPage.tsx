import React, { useEffect, useRef, useState } from 'react'
import { Download, Save, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Input,
  Label,
  PageHeader,
  Select,
  Textarea,
} from '@/components/common/ui'
import { BrandLogo } from '@/components/common/BrandLogo'
import { useActiveStaff, useCustomers, useSettings } from '@/hooks/useData'
import {
  clearDemoDataForProduction,
  exportFullDatabaseBackup,
  restoreFullDatabaseBackup,
  updateAppSettings,
  updateStaffPin,
} from '@/services/pharmacyService'
import { toLocalDateKey } from '@/utils/calculations'
import { downloadFile } from '@/utils/export'
import { processImageFileToDataUrl } from '@/utils/image'
import type { AppSettings, PaymentMethod } from '@/types'

export function SettingsPage() {
  const settings = useSettings()
  const customers = useCustomers()
  const { activeStaff } = useActiveStaff()
  const logoInputRef = useRef<HTMLInputElement>(null)
  const restoreInputRef = useRef<HTMLInputElement>(null)

  const [tab, setTab] = useState<'store' | 'pos' | 'inventory' | 'user' | 'backup'>('store')
  const [form, setForm] = useState<AppSettings | null>(null)
  const [saving, setSaving] = useState(false)
  const [pendingRestoreJson, setPendingRestoreJson] = useState<string | null>(null)
  const [confirmCleanOpen, setConfirmCleanOpen] = useState(false)
  const [cleaning, setCleaning] = useState(false)
  const [passwordForm, setPasswordForm] = useState({ current: '', next: '', confirm: '' })

  useEffect(() => {
    if (settings && !form) {
      setForm(settings)
    }
  }, [settings, form])

  if (!form) {
    return <div className="p-8 text-xs text-[#7B8494]">Loading settings...</div>
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      await updateAppSettings(form)
      toast.success('Settings saved successfully')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const result = await processImageFileToDataUrl(file, 320)
      setForm((prev) =>
        prev ? { ...prev, store: { ...prev.store, logoUrl: result.dataUrl } } : prev
      )
      toast.success('Custom logo uploaded. Click Save Settings to apply everywhere.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Logo upload failed')
    } finally {
      if (logoInputRef.current) logoInputRef.current.value = ''
    }
  }

  const handleBackupDownload = async () => {
    const json = await exportFullDatabaseBackup()
    const slug = (form.store.storeName || 'pharmacy-pos')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
    downloadFile(
      json,
      `${slug}-backup-${toLocalDateKey(new Date().toISOString())}.json`,
      'application/json'
    )
    toast.success('Full database backup exported (all 36 tables)')
  }

  const handleRestoreSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const text = await file.text()
    setPendingRestoreJson(text)
    if (restoreInputRef.current) restoreInputRef.current.value = ''
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="System Settings"
        subtitle="Configure store branding, BDT POS rules, FEFO inventory policies, security PIN, and local data backup/restore."
        breadcrumbs={[{ label: 'Finance & System' }, { label: 'Settings' }]}
        actions={
          <Button onClick={handleSave} disabled={saving}>
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Settings'}
          </Button>
        }
      />

      <div className="flex flex-wrap gap-1.5 border-b border-[#E5EAF0] pb-2">
        {(
          [
            ['store', 'Store Settings'],
            ['pos', 'POS & Receipt Settings'],
            ['inventory', 'Inventory & FEFO Settings'],
            ['user', 'User Profile & Security'],
            ['backup', 'Backup & Restore'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              tab === k
                ? 'bg-[#328CC6] text-white'
                : 'bg-white border border-[#E5EAF0] text-[#202B3C]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'store' && (
        <Card className="p-5 space-y-4 max-w-3xl">
          <div className="flex flex-wrap items-center gap-4 rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-4">
            <div className="rounded-lg border border-[#E5EAF0] bg-white p-3">
              <BrandLogo size="lg" showName={false} />
            </div>
            <div className="flex-1 min-w-[200px]">
              <div className="text-xs font-bold text-[#202B3C]">Custom Store Logo</div>
              <p className="text-[11px] text-[#7B8494] mt-0.5">
                Used across POS header, Admin sidebar, A4 invoices, and 80mm thermal receipts.
              </p>
              <input
                ref={logoInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp"
                onChange={handleLogoUpload}
                className="hidden"
              />
              <div className="flex items-center gap-2 mt-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => logoInputRef.current?.click()}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Upload Custom Logo
                </Button>
                {form.store.logoUrl && (
                  <Button
                    type="button"
                    size="sm"
                    variant="dangerOutline"
                    onClick={() =>
                      setForm({ ...form, store: { ...form.store, logoUrl: '' } })
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Reset Default Logo
                  </Button>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Store Name</Label>
              <Input
                value={form.store.storeName}
                onChange={(e) =>
                  setForm({ ...form, store: { ...form.store, storeName: e.target.value } })
                }
              />
            </div>
            <div>
              <Label>Currency (Fixed)</Label>
              <Input value="Bangladeshi Taka (BDT — ৳)" disabled />
            </div>
            <div>
              <Label>Phone</Label>
              <Input
                value={form.store.phone}
                onChange={(e) =>
                  setForm({ ...form, store: { ...form.store, phone: e.target.value } })
                }
              />
            </div>
            <div>
              <Label>Email</Label>
              <Input
                value={form.store.email}
                onChange={(e) =>
                  setForm({ ...form, store: { ...form.store, email: e.target.value } })
                }
              />
            </div>
            <div>
              <Label>Invoice Prefix</Label>
              <Input
                value={form.store.invoicePrefix}
                onChange={(e) =>
                  setForm({ ...form, store: { ...form.store, invoicePrefix: e.target.value } })
                }
              />
            </div>
            <div>
              <Label>DGDA Drug License #</Label>
              <Input
                value={form.store.licenseNumber}
                onChange={(e) =>
                  setForm({ ...form, store: { ...form.store, licenseNumber: e.target.value } })
                }
              />
            </div>
          </div>
          <div>
            <Label>Store Address</Label>
            <Input
              value={form.store.address}
              onChange={(e) =>
                setForm({ ...form, store: { ...form.store, address: e.target.value } })
              }
            />
          </div>
        </Card>
      )}

      {tab === 'pos' && (
        <Card className="p-5 space-y-4 max-w-3xl">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label>Default VAT Rate (%)</Label>
              <Input
                type="number"
                step="0.5"
                min="0"
                max="50"
                value={form.pos.vatRate}
                onChange={(e) =>
                  setForm({
                    ...form,
                    pos: { ...form.pos, vatRate: Math.max(0, Number(e.target.value) || 0) },
                  })
                }
              />
            </div>
            <div>
              <Label>Default Customer</Label>
              <Select
                value={form.pos.defaultCustomerId}
                onChange={(e) =>
                  setForm({ ...form, pos: { ...form.pos, defaultCustomerId: e.target.value } })
                }
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Default Payment Method</Label>
              <Select
                value={form.pos.defaultPaymentMethod}
                onChange={(e) =>
                  setForm({
                    ...form,
                    pos: {
                      ...form.pos,
                      defaultPaymentMethod: e.target.value as Exclude<PaymentMethod, 'split'>,
                    },
                  })
                }
              >
                <option value="cash">Cash</option>
                <option value="bkash">bKash</option>
                <option value="nagad">Nagad</option>
                <option value="rocket">Rocket</option>
                <option value="card">Card</option>
                <option value="bank_transfer">Bank Transfer</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Barcode Prefix</Label>
              <Input
                value={form.pos.barcodePrefix}
                onChange={(e) =>
                  setForm({ ...form, pos: { ...form.pos, barcodePrefix: e.target.value } })
                }
              />
            </div>
            <div>
              <Label>Receipt Header Message</Label>
              <Input
                value={form.pos.receiptHeader}
                onChange={(e) =>
                  setForm({ ...form, pos: { ...form.pos, receiptHeader: e.target.value } })
                }
              />
            </div>
          </div>

          <div>
            <Label>Receipt Footer Disclaimer</Label>
            <Textarea
              value={form.pos.receiptFooter}
              onChange={(e) =>
                setForm({ ...form, pos: { ...form.pos, receiptFooter: e.target.value } })
              }
            />
          </div>

          <div className="flex flex-wrap gap-6 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.pos.showLogoOnReceipt}
                onChange={(e) =>
                  setForm({ ...form, pos: { ...form.pos, showLogoOnReceipt: e.target.checked } })
                }
                className="h-4 w-4 accent-[#328CC6]"
              />
              Print Store Logo on 80mm Receipt
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.pos.autoPrintReceipt}
                onChange={(e) =>
                  setForm({ ...form, pos: { ...form.pos, autoPrintReceipt: e.target.checked } })
                }
                className="h-4 w-4 accent-[#328CC6]"
              />
              Auto-open Receipt Print Dialog after Sale
            </label>
          </div>
        </Card>
      )}

      {tab === 'inventory' && (
        <Card className="p-5 space-y-4 max-w-2xl">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Default Low Stock Threshold</Label>
              <Input
                type="number"
                min="1"
                value={form.inventory.lowStockThreshold}
                onChange={(e) =>
                  setForm({
                    ...form,
                    inventory: {
                      ...form.inventory,
                      lowStockThreshold: Math.max(1, Number(e.target.value) || 1),
                    },
                  })
                }
              />
            </div>
            <div>
              <Label>Expiry Warning Threshold (Days)</Label>
              <Input
                type="number"
                min="7"
                value={form.inventory.expiryAlertDays}
                onChange={(e) =>
                  setForm({
                    ...form,
                    inventory: {
                      ...form.inventory,
                      expiryAlertDays: Math.max(7, Number(e.target.value) || 30),
                    },
                  })
                }
              />
            </div>
          </div>

          <div className="space-y-2.5 text-xs pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.inventory.enableFefo}
                onChange={(e) =>
                  setForm({
                    ...form,
                    inventory: { ...form.inventory, enableFefo: e.target.checked },
                  })
                }
                className="h-4 w-4 accent-[#328CC6]"
              />
              <span>Enforce FEFO (First Expired, First Out) automatic batch allocation</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.inventory.blockExpiredSales}
                onChange={(e) =>
                  setForm({
                    ...form,
                    inventory: { ...form.inventory, blockExpiredSales: e.target.checked },
                  })
                }
                className="h-4 w-4 accent-[#328CC6]"
              />
              <span>Strictly prevent expired medicines/batches from being sold at POS</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.inventory.preventNegativeStock}
                onChange={(e) =>
                  setForm({
                    ...form,
                    inventory: { ...form.inventory, preventNegativeStock: e.target.checked },
                  })
                }
                className="h-4 w-4 accent-[#328CC6]"
              />
              <span>Prevent negative stock across sales, adjustments, and purchase returns</span>
            </label>
          </div>
        </Card>
      )}

      {tab === 'user' && (
        <Card className="p-5 space-y-5 max-w-2xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Profile Name</Label>
              <Input
                value={form.user.profileName}
                onChange={(e) =>
                  setForm({ ...form, user: { ...form.user, profileName: e.target.value } })
                }
              />
            </div>
            <div>
              <Label>Profile Email</Label>
              <Input
                value={form.user.profileEmail}
                onChange={(e) =>
                  setForm({ ...form, user: { ...form.user, profileEmail: e.target.value } })
                }
              />
            </div>
          </div>

          <form
            className="border-t border-[#E5EAF0] pt-4 space-y-3"
            onSubmit={async (e) => {
              e.preventDefault()
              if (!activeStaff) return
              if (!passwordForm.current.trim()) {
                toast.error('Please enter your current PIN / password')
                return
              }
              if (!passwordForm.next || passwordForm.next.trim().length < 4) {
                toast.error('New PIN / password must be at least 4 characters')
                return
              }
              if (passwordForm.next !== passwordForm.confirm) {
                toast.error('New PIN / password confirmation does not match')
                return
              }
              try {
                await updateStaffPin(activeStaff.id, passwordForm.current, passwordForm.next)
                setPasswordForm({ current: '', next: '', confirm: '' })
                toast.success('Login PIN / password updated successfully')
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Failed to update PIN')
              }
            }}
          >
            <div className="text-xs font-bold text-[#202B3C]">
              Change Login PIN / Password ({activeStaff?.name})
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input
                type="password"
                name="currentPin"
                autoComplete="current-password"
                placeholder="Current PIN / password"
                value={passwordForm.current}
                onChange={(e) => setPasswordForm({ ...passwordForm, current: e.target.value })}
              />
              <Input
                type="password"
                name="newPin"
                autoComplete="new-password"
                placeholder="New PIN (min 4 chars)"
                value={passwordForm.next}
                onChange={(e) => setPasswordForm({ ...passwordForm, next: e.target.value })}
              />
              <Input
                type="password"
                name="confirmPin"
                autoComplete="new-password"
                placeholder="Confirm new PIN"
                value={passwordForm.confirm}
                onChange={(e) => setPasswordForm({ ...passwordForm, confirm: e.target.value })}
              />
            </div>
            <Button type="submit" size="sm" variant="secondary">
              Update Login PIN / Password
            </Button>
          </form>

          <div className="border-t border-[#E5EAF0] pt-4">
            <div className="text-xs font-bold text-[#202B3C] mb-2">
              Active Role Permissions ({activeStaff?.role})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(activeStaff?.permissions || []).map((p) => (
                <Badge key={p} variant="primary">
                  {p}
                </Badge>
              ))}
            </div>
          </div>
        </Card>
      )}

      {tab === 'backup' && (
        <div className="space-y-4 max-w-2xl">
          <Card className="p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#202B3C]">
                Database Backup &amp; Restore
              </h3>
              <p className="text-xs text-[#7B8494] mt-1">
                Export all pharmacy records (products, images, batches, sales, purchases,
                customers, patients, prescriptions, suppliers, expenses, accounting journals,
                cash drawers, payroll, orders, staff, and settings) to a JSON file, or restore a
                previous snapshot.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button onClick={handleBackupDownload}>
                <Download className="h-3.5 w-3.5" />
                Export Full JSON Backup
              </Button>
              <input
                ref={restoreInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleRestoreSelect}
                className="hidden"
              />
              <Button variant="secondary" onClick={() => restoreInputRef.current?.click()}>
                <Upload className="h-3.5 w-3.5" />
                Restore from Backup File
              </Button>
            </div>
          </Card>

          <Card className="p-5 space-y-3 border-[#F3C6C6] bg-[#FFFDFD]">
            <div>
              <h3 className="text-sm font-bold text-[#D94B4B]">
                Start Clean (Remove Demo / Sample Data)
              </h3>
              <p className="text-xs text-[#7B8494] mt-1">
                Permanently removes all sample medicines, batches, sales, purchases, patients,
                customers, suppliers, expenses, and accounting entries so you can start fresh for a
                real pharmacy. Your store settings, staff accounts, categories, and Chart of
                Accounts are preserved, and demo data will not re-seed on reload.
              </p>
            </div>
            <div>
              <Button
                variant="dangerOutline"
                onClick={() => setConfirmCleanOpen(true)}
                disabled={cleaning}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {cleaning ? 'Clearing...' : 'Clear Demo Data & Start Clean'}
              </Button>
            </div>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingRestoreJson)}
        onOpenChange={(o) => !o && setPendingRestoreJson(null)}
        title="Restore Database Backup?"
        message="Restoring a backup will overwrite all current local records with the selected snapshot. Continue?"
        confirmLabel="Restore Backup"
        onConfirm={async () => {
          if (!pendingRestoreJson) return
          try {
            await restoreFullDatabaseBackup(pendingRestoreJson)
            toast.success('Database restored successfully')
            setPendingRestoreJson(null)
            setForm(null)
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Restore failed')
          }
        }}
      />

      <ConfirmDialog
        open={confirmCleanOpen}
        onOpenChange={setConfirmCleanOpen}
        title="Clear All Demo / Transactional Data?"
        message="This will permanently delete all products, batches, sales, purchases, customers (except Walk-in), patients, doctors, prescriptions, suppliers, expenses, and journal entries. Export a JSON backup first if you need to keep anything. Continue?"
        confirmLabel="Yes, Start Clean"
        onConfirm={async () => {
          setCleaning(true)
          try {
            await clearDemoDataForProduction()
            toast.success('Demo data cleared. Your pharmacy workspace is ready for live use.')
            setConfirmCleanOpen(false)
            setForm(null)
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Failed to clear demo data')
          } finally {
            setCleaning(false)
          }
        }}
      />
    </div>
  )
}
