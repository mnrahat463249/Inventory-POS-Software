import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { ColumnDef } from '@tanstack/react-table'
import {
  AlertTriangle,
  CheckSquare,
  ClipboardPlus,
  Flag,
  PackageX,
  Plus,
  ShoppingBag,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  Badge,
  Button,
  Card,
  Input,
  Label,
  Modal,
  PageHeader,
  Select,
  StatCard,
} from '@/components/common/ui'
import { DataTable } from '@/components/common/DataTable'
import {
  useBatches,
  useProducts,
  useRequiredItems,
  useSuppliers,
} from '@/hooks/useData'
import {
  deleteRequiredItem,
  generatePurchaseOrderFromRequiredItems,
  saveRequiredItem,
  updateRequiredItemStatus,
} from '@/services/pharmacyService'
import {
  buildRequiredItemsWorkspace,
  isProductDeleted,
  type RequiredWorkspaceRow,
} from '@/utils/calculations'
import { formatCurrency } from '@/utils/currency'
import type { ProductClassification } from '@/types'

type RequiredTab = 'all' | 'pharmacy' | 'non_pharmacy' | 'manual'
type ChipFilter = 'all' | 'low_stock' | 'out_of_stock' | 'market_short'

export function RequiredItemsPage() {
  const navigate = useNavigate()
  const products = useProducts()
  const batches = useBatches()
  const manualRequiredItems = useRequiredItems()
  const suppliers = useSuppliers()

  const [tab, setTab] = useState<RequiredTab>('all')
  const [chipFilter, setChipFilter] = useState<ChipFilter>('all')
  const [manufacturerFilter, setManufacturerFilter] = useState('all')
  const [selectedKeys, setSelectedKeys] = useState<Record<string, boolean>>({})
  const [qtyOverrides, setQtyOverrides] = useState<Record<string, number>>({})

  // Add Manual Required Item Modal
  const [manualOpen, setManualOpen] = useState(false)
  const [manualCatalogMode, setManualCatalogMode] = useState<'catalog' | 'non_catalog'>('catalog')
  const [manualProductId, setManualProductId] = useState('')
  const [manualName, setManualName] = useState('')
  const [manualSku, setManualSku] = useState('')
  const [manualManufacturer, setManualManufacturer] = useState('')
  const [manualType, setManualType] = useState<ProductClassification>('pharmacy')
  const [manualSource, setManualSource] = useState<'manual' | 'market_short'>('manual')
  const [manualQty, setManualQty] = useState('20')
  const [manualUnit, setManualUnit] = useState('box')
  const [manualCost, setManualCost] = useState('')
  const [manualNotes, setManualNotes] = useState('')

  // Generate PO Modal
  const [poModalOpen, setPoModalOpen] = useState(false)
  const [poSupplierId, setPoSupplierId] = useState('')
  const [poInitialStatus, setPoInitialStatus] = useState<'ordered' | 'draft'>('ordered')
  const [poNotes, setPoNotes] = useState('')
  const [generatingPo, setGeneratingPo] = useState(false)

  const activeCatalogProducts = useMemo(
    () => products.filter((p) => !p.isService && !isProductDeleted(p) && p.status === 'active'),
    [products]
  )

  const workspaceRows = useMemo(
    () =>
      buildRequiredItemsWorkspace({
        products,
        batches,
        manualRequiredItems,
      }),
    [products, batches, manualRequiredItems]
  )

  const manufacturers = useMemo(() => {
    const set = new Set<string>()
    for (const r of workspaceRows) {
      if (r.manufacturer && r.manufacturer !== 'Unknown') set.add(r.manufacturer)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [workspaceRows])

  const filteredRows = useMemo(() => {
    return workspaceRows.filter((r) => {
      if (tab === 'pharmacy' && r.productType !== 'pharmacy') return false
      if (tab === 'non_pharmacy' && r.productType !== 'non_pharmacy') return false
      if (tab === 'manual' && !r.isManual) return false

      if (chipFilter === 'low_stock' && !r.isLowStock) return false
      if (chipFilter === 'out_of_stock' && !r.isOutOfStock) return false
      if (chipFilter === 'market_short' && !r.isMarketShort) return false

      if (manufacturerFilter !== 'all' && r.manufacturer !== manufacturerFilter) return false
      return true
    })
  }, [workspaceRows, tab, chipFilter, manufacturerFilter])

  const counts = useMemo(() => {
    const low = workspaceRows.filter((r) => r.isLowStock).length
    const oos = workspaceRows.filter((r) => r.isOutOfStock).length
    const short = workspaceRows.filter((r) => r.isMarketShort).length
    const manual = workspaceRows.filter((r) => r.isManual).length
    const pharmacy = workspaceRows.filter((r) => r.productType === 'pharmacy').length
    const nonPharmacy = workspaceRows.filter((r) => r.productType === 'non_pharmacy').length
    return { low, oos, short, manual, pharmacy, nonPharmacy }
  }, [workspaceRows])

  const selectedCatalogRows = useMemo(
    () => workspaceRows.filter((r) => selectedKeys[r.rowKey] && Boolean(r.productId)),
    [workspaceRows, selectedKeys]
  )

  const openManualModal = () => {
    const first = activeCatalogProducts[0]
    setManualCatalogMode('catalog')
    setManualProductId(first?.id || '')
    setManualName('')
    setManualSku('')
    setManualManufacturer('')
    setManualType('pharmacy')
    setManualSource('manual')
    setManualQty('20')
    setManualUnit('box')
    setManualCost('')
    setManualNotes('')
    setManualOpen(true)
  }

  const handleSaveManual = async () => {
    try {
      if (manualCatalogMode === 'catalog') {
        const prod = activeCatalogProducts.find((p) => p.id === manualProductId)
        if (!prod) {
          toast.error('Select a catalog product')
          return
        }
        await saveRequiredItem({
          productId: prod.id,
          productName: prod.name,
          sku: prod.sku,
          barcode: prod.barcode,
          manufacturer: prod.manufacturer,
          productType: prod.productType ?? 'pharmacy',
          source: manualSource,
          requestedQuantity: Math.max(1, Number(manualQty) || 1),
          unit: prod.unit,
          estimatedUnitCost: prod.purchasePrice,
          notes: manualNotes,
        })
        toast.success(`Saved required item for "${prod.name}"`)
      } else {
        if (!manualName.trim()) {
          toast.error('Enter the item name')
          return
        }
        await saveRequiredItem({
          productName: manualName.trim(),
          sku: manualSku.trim() || undefined,
          manufacturer: manualManufacturer.trim() || 'External / New',
          productType: manualType,
          source: manualSource,
          requestedQuantity: Math.max(1, Number(manualQty) || 1),
          unit: manualUnit.trim() || 'pcs',
          estimatedUnitCost: manualCost !== '' ? Math.max(0, Number(manualCost)) : undefined,
          notes: manualNotes,
        })
        toast.success(`Added non-catalog required item "${manualName.trim()}"`)
      }
      setManualOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save required item')
    }
  }

  const openGeneratePoModal = () => {
    if (selectedCatalogRows.length === 0) {
      toast.warning('Select at least one catalog product checkbox to generate a Purchase Order.')
      return
    }
    setPoSupplierId(suppliers[0]?.id || '')
    setPoInitialStatus('ordered')
    setPoNotes(`Replenishment PO for ${selectedCatalogRows.length} required item(s)`)
    setPoModalOpen(true)
  }

  const handleGeneratePo = async () => {
    if (!poSupplierId) {
      toast.error('Select a supplier')
      return
    }
    setGeneratingPo(true)
    try {
      const po = await generatePurchaseOrderFromRequiredItems({
        supplierId: poSupplierId,
        initialStatus: poInitialStatus,
        notes: poNotes,
        items: selectedCatalogRows.map((r) => ({
          productId: r.productId!,
          manualRecordId: r.manualRecordId,
          quantity: qtyOverrides[r.rowKey] ?? r.suggestedOrderQty,
          unitCost: r.unitCost,
        })),
      })
      toast.success(`Generated Purchase Order ${po.purchaseNumber} (${po.status.toUpperCase()})`)
      setSelectedKeys({})
      setPoModalOpen(false)
      navigate('/purchases')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to generate Purchase Order')
    } finally {
      setGeneratingPo(false)
    }
  }

  const columns = useMemo<ColumnDef<RequiredWorkspaceRow, unknown>[]>(
    () => [
      {
        id: 'select',
        header: 'Select',
        enableSorting: false,
        cell: ({ row }) => {
          const r = row.original
          if (r.isNonCatalog) {
            return (
              <span className="text-[10px] text-[#7B8494]" title="Add to catalog before generating PO">
                Non-Cat
              </span>
            )
          }
          return (
            <input
              type="checkbox"
              aria-label={`Select ${r.productName} for Purchase Order`}
              checked={Boolean(selectedKeys[r.rowKey])}
              onChange={(e) =>
                setSelectedKeys((prev) => ({ ...prev, [r.rowKey]: e.target.checked }))
              }
              className="h-4 w-4 rounded border-[#CBD5E1] accent-[#328CC6] cursor-pointer"
            />
          )
        },
      },
      {
        accessorKey: 'productName',
        header: 'Product / Manufacturer',
        cell: ({ row }) => {
          const r = row.original
          return (
            <div className="min-w-[180px]">
              <div className="font-semibold text-[#202B3C] flex items-center gap-1.5 flex-wrap">
                <span>{r.productName}</span>
                <span
                  className={`rounded px-1 py-0.2 text-[9.5px] font-medium ${
                    r.productType === 'non_pharmacy'
                      ? 'bg-[#FEF6E7] text-[#B87514]'
                      : 'bg-[#EBF5FB] text-[#328CC6]'
                  }`}
                >
                  {r.productType === 'non_pharmacy' ? 'None-Pharmacy' : 'Pharmacy'}
                </span>
              </div>
              <div className="text-[10px] text-[#7B8494]">
                {r.sku} • {r.manufacturer}
                {r.barcode ? ` • ${r.barcode}` : ''}
              </div>
            </div>
          )
        },
      },
      {
        id: 'chips',
        header: 'Supply Status',
        cell: ({ row }) => {
          const r = row.original
          return (
            <div className="flex flex-wrap gap-1">
              {r.isOutOfStock && <Badge variant="solidDanger">Out of Stock</Badge>}
              {r.isLowStock && <Badge variant="warning">Low Stock</Badge>}
              {r.isMarketShort && (
                <span className="inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold bg-[#F3E8FF] text-[#7E22CE]">
                  Market Short
                </span>
              )}
              {r.isNonCatalog && <Badge variant="default">Manual (Non-Catalog)</Badge>}
              {r.workflowStatus === 'ordered' && r.linkedPurchaseNumber && (
                <Badge variant="primary">PO: {r.linkedPurchaseNumber}</Badge>
              )}
            </div>
          )
        },
      },
      {
        accessorKey: 'currentStock',
        header: 'Current / Min',
        cell: ({ row }) => {
          const r = row.original
          if (r.isNonCatalog) return <span className="text-[#7B8494]">—</span>
          return (
            <div>
              <span className="font-bold text-[#202B3C]">{r.currentStock}</span>
              <span className="text-[#7B8494]"> / min {r.minStock} {r.unit}</span>
            </div>
          )
        },
      },
      {
        id: 'orderQty',
        header: 'Required Qty',
        cell: ({ row }) => {
          const r = row.original
          const currentVal = qtyOverrides[r.rowKey] ?? r.suggestedOrderQty
          return (
            <Input
              type="number"
              min="1"
              aria-label={`Required quantity for ${r.productName}`}
              className="h-7 w-20 text-xs text-right"
              value={currentVal}
              onChange={(e) => {
                const n = Math.max(1, Math.floor(Number(e.target.value) || 1))
                setQtyOverrides((prev) => ({ ...prev, [r.rowKey]: n }))
              }}
            />
          )
        },
      },
      {
        accessorKey: 'unitCost',
        header: 'Est. TP Cost',
        cell: ({ row }) => formatCurrency(row.original.unitCost),
      },
      {
        accessorKey: 'notes',
        header: 'Notes',
        cell: ({ row }) => (
          <span className="text-[11px] text-[#5A6577] max-w-[160px] truncate block" title={row.original.notes}>
            {row.original.notes || '—'}
          </span>
        ),
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => {
          const r = row.original
          return (
            <div className="flex items-center gap-1">
              {r.manualRecordId && (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      await updateRequiredItemStatus(r.manualRecordId!, 'resolved')
                      toast.success(`Marked "${r.productName}" resolved`)
                    }}
                  >
                    Resolve
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="text-[#D94B4B]"
                    title="Remove manual request"
                    onClick={async () => {
                      await deleteRequiredItem(r.manualRecordId!)
                      toast.info(`Removed "${r.productName}" from manual requests`)
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </>
              )}
            </div>
          )
        },
      },
    ],
    [selectedKeys, qtyOverrides]
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Required Items & Short-Supply Action Center"
        subtitle="Track low stock, out-of-stock, market-short medicines, and manual counter requisitions — generate Purchase Orders in one click."
        breadcrumbs={[{ label: 'Inventory', to: '/inventory' }, { label: 'Required Items' }]}
        actions={
          <>
            <Button variant="secondary" onClick={openManualModal}>
              <Plus className="h-3.5 w-3.5" />
              Add Manual / Market Short
            </Button>
            <Button onClick={openGeneratePoModal} disabled={selectedCatalogRows.length === 0}>
              <ClipboardPlus className="h-3.5 w-3.5" />
              Generate Purchase Order ({selectedCatalogRows.length})
            </Button>
          </>
        }
      />

      {/* Live Status Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Low Stock (Amber)"
          value={counts.low}
          subtext="Below safety reorder threshold"
          icon={<AlertTriangle className="h-4 w-4" />}
          tone="warning"
        />
        <StatCard
          label="Out of Stock (Red)"
          value={counts.oos}
          subtext="0 sellable batch units"
          icon={<PackageX className="h-4 w-4" />}
          tone="danger"
        />
        <StatCard
          label="Market Short (Purple)"
          value={counts.short}
          subtext="Flagged scarce in market"
          icon={<Flag className="h-4 w-4" />}
          tone="primary"
        />
        <StatCard
          label="Manual Requisitions"
          value={counts.manual}
          subtext={`Pharmacy: ${counts.pharmacy} · None-Pharmacy: ${counts.nonPharmacy}`}
          icon={<ShoppingBag className="h-4 w-4" />}
          tone="neutral"
        />
      </div>

      {/* Tabs + Status Chips + Manufacturer Filter */}
      <Card className="p-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', `All (${workspaceRows.length})`],
                ['pharmacy', `Pharmacy (${counts.pharmacy})`],
                ['non_pharmacy', `None-Pharmacy (${counts.nonPharmacy})`],
                ['manual', `Manually Added (${counts.manual})`],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                size="sm"
                variant={tab === key ? 'primary' : 'secondary'}
                onClick={() => setTab(key)}
              >
                {label}
              </Button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter by supply status chip"
              value={chipFilter}
              onChange={(e) => setChipFilter(e.target.value as ChipFilter)}
              className="h-8 w-40 text-xs"
            >
              <option value="all">All Status Chips</option>
              <option value="low_stock">Low Stock (Amber)</option>
              <option value="out_of_stock">Out of Stock (Red)</option>
              <option value="market_short">Market Short (Purple)</option>
            </Select>
            <Select
              aria-label="Filter by manufacturer"
              value={manufacturerFilter}
              onChange={(e) => setManufacturerFilter(e.target.value)}
              className="h-8 w-48 text-xs"
            >
              <option value="all">All Manufacturers</option>
              {manufacturers.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </Card>

      <DataTable
        data={filteredRows}
        columns={columns}
        searchPlaceholder="Search by product name, SKU, barcode, manufacturer..."
      />

      {/* Add Manual / Market Short Required Item Modal */}
      <Modal
        open={manualOpen}
        onOpenChange={setManualOpen}
        title="Add Required Item / Market Short"
        description="Flag a catalog product as Market Short or manually request a new item not yet in the product catalog."
        maxWidthClass="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setManualOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSaveManual}>Save Required Item</Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              size="sm"
              variant={manualCatalogMode === 'catalog' ? 'primary' : 'secondary'}
              onClick={() => setManualCatalogMode('catalog')}
            >
              Existing Catalog Product
            </Button>
            <Button
              type="button"
              size="sm"
              variant={manualCatalogMode === 'non_catalog' ? 'primary' : 'secondary'}
              onClick={() => setManualCatalogMode('non_catalog')}
            >
              Non-Catalog Manual Item
            </Button>
          </div>

          {manualCatalogMode === 'catalog' ? (
            <div>
              <Label>Catalog Product *</Label>
              <Select
                value={manualProductId}
                onChange={(e) => setManualProductId(e.target.value)}
              >
                {activeCatalogProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku}) — {p.manufacturer}
                  </option>
                ))}
              </Select>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Item Name *</Label>
                  <Input
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                    placeholder="e.g. Pediatric Nebulizer Mask"
                  />
                </div>
                <div>
                  <Label>Classification *</Label>
                  <Select
                    value={manualType}
                    onChange={(e) => setManualType(e.target.value as ProductClassification)}
                  >
                    <option value="pharmacy">Pharmacy</option>
                    <option value="non_pharmacy">None-Pharmacy</option>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Manufacturer / Company</Label>
                  <Input
                    value={manualManufacturer}
                    onChange={(e) => setManualManufacturer(e.target.value)}
                    placeholder="e.g. Square / Beximco"
                  />
                </div>
                <div>
                  <Label>SKU / Code (Optional)</Label>
                  <Input
                    value={manualSku}
                    onChange={(e) => setManualSku(e.target.value)}
                    placeholder="Optional"
                  />
                </div>
              </div>
            </>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label>Supply Flag *</Label>
              <Select
                value={manualSource}
                onChange={(e) => setManualSource(e.target.value as 'manual' | 'market_short')}
              >
                <option value="manual">Manual Requisition</option>
                <option value="market_short">Market Short (Purple)</option>
              </Select>
            </div>
            <div>
              <Label>Required Qty *</Label>
              <Input
                type="number"
                min="1"
                value={manualQty}
                onChange={(e) => setManualQty(e.target.value)}
              />
            </div>
            <div>
              <Label>Est. Unit Cost (৳)</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                placeholder="Optional"
                value={manualCost}
                onChange={(e) => setManualCost(e.target.value)}
              />
            </div>
          </div>

          <div>
            <Label>Notes / Staff Remark</Label>
            <Input
              value={manualNotes}
              onChange={(e) => setManualNotes(e.target.value)}
              placeholder="e.g. Counter 1 customer demand, supplier shortage..."
            />
          </div>
        </div>
      </Modal>

      {/* One-Click Generate Purchase Order Modal */}
      <Modal
        open={poModalOpen}
        onOpenChange={setPoModalOpen}
        title="Generate Purchase Order from Required Items"
        description={`Creating a Purchase Order for ${selectedCatalogRows.length} selected catalog item(s). Stock will be received later via GRN.`}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPoModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleGeneratePo} disabled={generatingPo}>
              <CheckSquare className="h-3.5 w-3.5" />
              {generatingPo ? 'Generating...' : 'Confirm & Create Purchase Order'}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Supplier *</Label>
              <Select value={poSupplierId} onChange={(e) => setPoSupplierId(e.target.value)}>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Initial PO Status *</Label>
              <Select
                value={poInitialStatus}
                onChange={(e) => setPoInitialStatus(e.target.value as 'ordered' | 'draft')}
              >
                <option value="ordered">Ordered (Ready for GRN)</option>
                <option value="draft">Draft (Review before ordering)</option>
              </Select>
            </div>
          </div>

          <div className="rounded-md border border-[#E5EAF0] overflow-hidden">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-[#F8FAFC] border-b border-[#E5EAF0]">
                <tr>
                  <th className="p-2 font-semibold">Product</th>
                  <th className="p-2 font-semibold text-right">Order Qty</th>
                  <th className="p-2 font-semibold text-right">Est. Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {selectedCatalogRows.map((r) => {
                  const q = qtyOverrides[r.rowKey] ?? r.suggestedOrderQty
                  return (
                    <tr key={r.rowKey}>
                      <td className="p-2 font-medium">{r.productName}</td>
                      <td className="p-2 text-right font-semibold">{q}</td>
                      <td className="p-2 text-right">{formatCurrency(q * r.unitCost)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div>
            <Label>PO Notes</Label>
            <Input value={poNotes} onChange={(e) => setPoNotes(e.target.value)} />
          </div>
        </div>
      </Modal>
    </div>
  )
}
