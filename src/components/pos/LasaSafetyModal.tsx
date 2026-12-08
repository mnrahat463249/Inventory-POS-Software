import { useState } from 'react'
import { AlertTriangle, MapPin, ShieldAlert, ShieldCheck } from 'lucide-react'
import { Badge, Button, Modal } from '@/components/common/ui'
import type { Product } from '@/types'

export function LasaSafetyModal({
  product,
  triggerSource,
  staffName,
  onCancel,
  onConfirm,
}: {
  product: Product | null
  triggerSource: 'click' | 'barcode' | 'search_enter'
  staffName: string
  onCancel: () => void
  onConfirm: (product: Product, triggerSource: 'click' | 'barcode' | 'search_enter') => Promise<void>
}) {
  const [confirming, setConfirming] = useState(false)

  const handleVerifyClick = async () => {
    if (!product || confirming) return
    setConfirming(true)
    try {
      await onConfirm(product, triggerSource)
    } finally {
      setConfirming(false)
    }
  }

  return (
    <Modal
      open={Boolean(product)}
      onOpenChange={(open) => {
        if (!open && !confirming) onCancel()
      }}
      title="LASA Safety Alert — Look-Alike / Sound-Alike Medicine"
      description="Double-check drug name, strength, and physical shelf location before dispensing."
      maxWidthClass="max-w-lg"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onCancel} disabled={confirming}>
            Cancel (Do Not Add)
          </Button>
          <Button
            type="button"
            variant="danger"
            onClick={handleVerifyClick}
            disabled={confirming}
          >
            <ShieldCheck className="h-4 w-4" />
            {confirming ? 'Recording Verification...' : 'Verify Strength & Add to Cart'}
          </Button>
        </>
      }
    >
      {product && (
        <div
          className="space-y-4 text-xs"
          onKeyDown={(e) => {
            // Prevent accidental Enter key from bypassing explicit visual verification click
            if (e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
            }
          }}
        >
          <div className="rounded-lg border-2 border-[#D94B4B] bg-[#FEF2F2] p-3.5 flex items-start gap-3">
            <ShieldAlert className="h-6 w-6 text-[#D94B4B] shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge variant="solidDanger">HIGH-ALERT LASA</Badge>
                <span className="text-[11px] font-semibold text-[#991B1B]">
                  Mandatory Pharmacist / Cashier Verification Required
                </span>
              </div>
              <div className="text-base font-extrabold tracking-wide text-[#202B3C] pt-1">
                {product.tallManName?.trim() || product.name}
              </div>
              <div className="text-xs text-[#475569]">
                Product: <strong>{product.name}</strong> • Generic:{' '}
                <strong>{product.genericName}</strong>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg border border-[#F5D69E] bg-[#FEF6E7] p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#B87514]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Often Confused With (LASA Pair)
              </div>
              <div className="mt-1 text-sm font-bold text-[#202B3C]">
                {product.lasaPairName?.trim() || 'Similar-sounding / look-alike medicine'}
              </div>
            </div>

            <div className="rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#328CC6]">
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                Shelf / Rack &amp; Batch Check
              </div>
              <div className="mt-1 text-sm font-bold text-[#202B3C]">
                {product.shelfLocation?.trim() || 'Shelf Unassigned'}
              </div>
              <div className="text-[10.5px] text-[#7B8494] mt-0.5">
                SKU: {product.sku} • Batch: {product.batchNumber}
              </div>
            </div>
          </div>

          {product.lasaWarningNote?.trim() && (
            <div className="rounded-md border border-[#E5EAF0] bg-white p-3 text-[#202B3C]">
              <div className="text-[11px] font-semibold text-[#7B8494] mb-1">
                Clinical Verification Note
              </div>
              <p className="text-xs leading-relaxed">{product.lasaWarningNote.trim()}</p>
            </div>
          )}

          <div className="rounded-md border border-[#E5EAF0] bg-[#F8FAFC] px-3 py-2 text-[11px] text-[#5A6577]">
            Clicking <strong>&quot;Verify Strength &amp; Add to Cart&quot;</strong> records an
            immutable safety audit entry under <strong>{staffName}</strong> with timestamp.
          </div>
        </div>
      )}
    </Modal>
  )
}
