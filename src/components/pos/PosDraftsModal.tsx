import { Trash2, FolderOpen } from 'lucide-react'
import { toast } from 'sonner'
import { Button, EmptyState, Modal } from '@/components/common/ui'
import { useDraftSales } from '@/hooks/useData'
import { deleteDraftSale } from '@/services/pharmacyService'
import { formatDateTime } from '@/utils/date'
import type { DraftSale } from '@/types'

export function PosDraftsModal({
  open,
  onOpenChange,
  onRestore,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onRestore: (draft: DraftSale) => void
}) {
  const drafts = useDraftSales()

  const handleDelete = async (id: string) => {
    await deleteDraftSale(id)
    toast.success('Draft removed')
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={`Saved Dispense Drafts (${drafts.length})`}
      description="Resume a held prescription or counter order."
      maxWidthClass="max-w-lg"
    >
      {drafts.length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="h-5 w-5" />}
          title="No Saved Drafts"
          description="Use 'Save Draft' in the POS checkout panel to hold an order for later."
        />
      ) : (
        <div className="space-y-2">
          {drafts.map((draft) => (
            <div
              key={draft.id}
              className="rounded-lg border border-[#E5EAF0] bg-white p-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#202B3C] truncate">
                  {draft.draftName}
                </div>
                <div className="text-[11px] text-[#7B8494] mt-0.5">
                  Patient: {draft.customerName} • {draft.items.reduce((s, i) => s + i.quantity, 0)} item(s) •{' '}
                  {formatDateTime(draft.updatedAt)}
                </div>
                {draft.prescriptionRef && (
                  <div className="text-[11px] text-[#328CC6] mt-0.5">
                    Rx: {draft.prescriptionRef}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  size="sm"
                  onClick={() => {
                    onRestore(draft)
                    onOpenChange(false)
                  }}
                >
                  Resume
                </Button>
                <Button
                  size="icon"
                  variant="dangerOutline"
                  onClick={() => handleDelete(draft.id)}
                  title="Delete draft"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}
