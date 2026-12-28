import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Banknote,
  Building2,
  CheckCircle2,
  CreditCard,
  Plus,
  Printer,
  ReceiptText,
  Smartphone,
  Split,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button, Input, Label, Modal, Select } from '@/components/common/ui'
import { formatCurrency, roundMoney } from '@/utils/currency'
import { completePosCheckout } from '@/services/pharmacyService'
import { printA4Invoice, printThermalReceipt80mm } from '@/utils/printTemplates'
import type {
  AppSettings,
  Customer,
  Patient,
  PaymentMethod,
  Sale,
  SaleItem,
  SplitPaymentEntry,
} from '@/types'

const PAYMENT_METHODS: {
  value: PaymentMethod
  label: string
  icon: React.ReactNode
}[] = [
  { value: 'cash', label: 'Cash', icon: <Banknote className="h-4 w-4" /> },
  { value: 'card', label: 'Card', icon: <CreditCard className="h-4 w-4" /> },
  { value: 'bkash', label: 'bKash', icon: <Smartphone className="h-4 w-4" /> },
  { value: 'nagad', label: 'Nagad', icon: <Smartphone className="h-4 w-4" /> },
  { value: 'rocket', label: 'Rocket', icon: <Smartphone className="h-4 w-4" /> },
  { value: 'bank_transfer', label: 'Bank', icon: <Building2 className="h-4 w-4" /> },
  { value: 'split', label: 'Split', icon: <Split className="h-4 w-4" /> },
]

export function PosCheckoutModal({
  open,
  onOpenChange,
  customer,
  patient,
  prescriptionId,
  doctorId,
  prescriptionRef,
  doctorName,
  counterId,
  counterName,
  cartItems,
  subtotal,
  itemDiscountsTotal,
  discountType,
  discountValue,
  discountAmount,
  insuranceProvider,
  insuranceAmount,
  deliveryCharge,
  vatRate,
  vatAmount,
  grandTotal,
  rxItemNames = [],
  settings,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  customer?: Customer
  patient?: Patient | null
  prescriptionId?: string | null
  doctorId?: string | null
  prescriptionRef: string
  doctorName: string
  counterId?: string
  counterName?: string
  cartItems: { productId: string; quantity: number; itemDiscountAmount?: number }[]
  subtotal: number
  itemDiscountsTotal?: number
  discountType: 'fixed' | 'percent'
  discountValue: number
  discountAmount: number
  insuranceProvider: string
  insuranceAmount: number
  deliveryCharge: number
  vatRate: number
  vatAmount: number
  grandTotal: number
  rxItemNames?: string[]
  settings?: AppSettings
  onSuccess: () => void
}) {
  const [method, setMethod] = useState<PaymentMethod>(
    settings?.pos.defaultPaymentMethod || 'cash'
  )
  const [paidAmount, setPaidAmount] = useState<string>(String(grandTotal))
  const [transactionRef, setTransactionRef] = useState('')
  const [notes, setNotes] = useState('')
  const [splits, setSplits] = useState<SplitPaymentEntry[]>([
    { method: 'cash', amount: roundMoney(grandTotal / 2) },
    { method: 'bkash', amount: roundMoney(grandTotal - roundMoney(grandTotal / 2)) },
  ])
  const [submitting, setSubmitting] = useState(false)
  const [rxOverrideConfirmed, setRxOverrideConfirmed] = useState(false)
  const [completed, setCompleted] = useState<{ sale: Sale; items: SaleItem[] } | null>(null)
  const prevOpenRef = useRef(false)

  const needsRxConfirmation =
    rxItemNames.length > 0 && !prescriptionRef.trim() && !doctorName.trim()

  useEffect(() => {
    const justOpened = open && !prevOpenRef.current
    prevOpenRef.current = open
    if (justOpened) {
      setCompleted(null)
      setRxOverrideConfirmed(false)
      setMethod(settings?.pos.defaultPaymentMethod || 'cash')
      setPaidAmount(String(grandTotal))
      setTransactionRef('')
      setNotes('')
      const half = roundMoney(grandTotal / 2)
      setSplits([
        { method: 'cash', amount: half },
        { method: 'bkash', amount: roundMoney(grandTotal - half) },
      ])
    }
  }, [open, grandTotal, settings?.pos.defaultPaymentMethod])

  const numericPaid =
    method === 'split'
      ? roundMoney(splits.reduce((s, x) => s + (Number(x.amount) || 0), 0))
      : roundMoney(Number(paidAmount) || 0)

  const changeAmount = roundMoney(Math.max(0, numericPaid - grandTotal))
  const dueAmount = roundMoney(Math.max(0, grandTotal - numericPaid))

  const quickAmounts = [
    grandTotal,
    Math.ceil(grandTotal / 50) * 50,
    Math.ceil(grandTotal / 100) * 100,
    Math.ceil(grandTotal / 500) * 500,
    Math.ceil(grandTotal / 1000) * 1000,
  ]
    .filter((v, idx, arr) => v >= grandTotal && arr.indexOf(v) === idx)
    .slice(0, 4)

  const handleConfirm = async () => {
    setSubmitting(true)
    try {
      const result = await completePosCheckout({
        customerId: customer?.id || 'cust-walkin',
        patientId: patient?.id || null,
        prescriptionId: prescriptionId || null,
        doctorId: doctorId || null,
        prescriptionRef,
        doctorName,
        counterId,
        counterName,
        items: cartItems,
        discountType,
        discountValue,
        insuranceProvider,
        insuranceAmount,
        deliveryCharge,
        vatRate,
        paymentMethod: method,
        paidAmount: numericPaid,
        splitPayments: method === 'split' ? splits : undefined,
        transactionRef,
        notes,
      })
      setCompleted(result)
      onSuccess()
      toast.success(`Sale ${result.sale.invoiceNumber} completed successfully`)
      if (settings?.pos.autoPrintReceipt) {
        printThermalReceipt80mm(result.sale, result.items, settings)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Checkout failed')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={completed ? 'Sale Completed — Print Receipt' : 'Collect Payment & Complete Sale'}
      description={
        completed
          ? `Invoice ${completed.sale.invoiceNumber} saved and inventory updated via FEFO.`
          : `Customer: ${customer?.name || 'Walk-in Customer'}${patient ? ` • Patient: ${patient.name}` : ''} • Currency: BDT (৳)`
      }
      maxWidthClass="max-w-xl"
      footer={
        completed ? (
          <>
            <Button
              variant="secondary"
              onClick={() => printA4Invoice(completed.sale, completed.items, settings)}
            >
              <Printer className="h-3.5 w-3.5" />
              Print A4 Invoice
            </Button>
            <Button
              variant="secondary"
              onClick={() => printThermalReceipt80mm(completed.sale, completed.items, settings)}
            >
              <ReceiptText className="h-3.5 w-3.5" />
              Print 80mm Receipt
            </Button>
            <Button onClick={() => onOpenChange(false)}>Done / Next Sale</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button
              onClick={handleConfirm}
              disabled={submitting || (needsRxConfirmation && !rxOverrideConfirmed)}
            >
              {submitting ? 'Processing...' : `Confirm & Pay ${formatCurrency(grandTotal)}`}
            </Button>
          </>
        )
      }
    >
      {completed ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-[#BBE5C8] bg-[#E9F7EE] p-4 flex items-center gap-3">
            <CheckCircle2 className="h-8 w-8 text-[#299D50] shrink-0" />
            <div>
              <div className="text-sm font-bold text-[#202B3C]">
                Invoice {completed.sale.invoiceNumber} Generated
              </div>
              <div className="text-xs text-[#299D50] mt-0.5">
                Customer: {completed.sale.customerName}
                {completed.sale.patientName ? ` • Patient: ${completed.sale.patientName}` : ''} •
                Stock deducted via FEFO.
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3">
              <div className="text-[11px] text-[#7B8494]">Grand Total</div>
              <div className="text-sm font-bold text-[#202B3C] mt-0.5">
                {formatCurrency(completed.sale.grandTotal)}
              </div>
            </div>
            <div className="rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3">
              <div className="text-[11px] text-[#7B8494]">Paid</div>
              <div className="text-sm font-bold text-[#299D50] mt-0.5">
                {formatCurrency(completed.sale.paidAmount)}
              </div>
            </div>
            <div className="rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3">
              <div className="text-[11px] text-[#7B8494]">
                {completed.sale.dueAmount > 0 ? 'Due Balance' : 'Change Returned'}
              </div>
              <div
                className={`text-sm font-bold mt-0.5 ${
                  completed.sale.dueAmount > 0 ? 'text-[#D94B4B]' : 'text-[#328CC6]'
                }`}
              >
                {formatCurrency(
                  completed.sale.dueAmount > 0
                    ? completed.sale.dueAmount
                    : completed.sale.changeAmount
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4" data-pos-checkout-active="true">
          <div className="rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div>
              <span className="text-[#7B8494] block text-[11px]">Subtotal</span>
              <span className="font-semibold">{formatCurrency(subtotal)}</span>
            </div>
            <div>
              <span className="text-[#7B8494] block text-[11px]">Discount/Ins.</span>
              <span className="font-semibold text-[#299D50]">
                -{formatCurrency(discountAmount + insuranceAmount)}
              </span>
            </div>
            <div>
              <span className="text-[#7B8494] block text-[11px]">VAT + Delivery</span>
              <span className="font-semibold">{formatCurrency(vatAmount + deliveryCharge)}</span>
            </div>
            <div className="text-right">
              <span className="text-[#7B8494] block text-[11px]">Payable Total</span>
              <span className="text-base font-bold text-[#328CC6]">
                {formatCurrency(grandTotal)}
              </span>
            </div>
          </div>

          {needsRxConfirmation && (
            <div className="rounded-lg border border-[#F5D08A] bg-[#FFFBEB] p-3 space-y-2">
              <div className="flex items-start gap-2 text-xs text-[#92400E]">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#D97706]" />
                <div>
                  <div className="font-bold">Prescription (Rx) Medicine Compliance Notice</div>
                  <div className="text-[11px] mt-0.5">
                    Cart includes Rx-only item(s):{' '}
                    <strong>{rxItemNames.join(', ')}</strong> without a linked prescription
                    reference or doctor name.
                  </div>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-[#78350F] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={rxOverrideConfirmed}
                  onChange={(e) => setRxOverrideConfirmed(e.target.checked)}
                  className="h-4 w-4 accent-[#D97706]"
                />
                <span>
                  I confirm valid prescription verification / pharmacist authorization to dispense
                </span>
              </label>
            </div>
          )}

          <div>
            <Label>Payment Method</Label>
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5 mt-1">
              {PAYMENT_METHODS.map((pm) => {
                const active = method === pm.value
                return (
                  <button
                    key={pm.value}
                    type="button"
                    onClick={() => setMethod(pm.value)}
                    className={`flex flex-col items-center justify-center gap-1 rounded-md border py-2 px-1 text-[11px] font-medium cursor-pointer transition-colors ${
                      active
                        ? 'border-[#328CC6] bg-[#EBF5FB] text-[#328CC6]'
                        : 'border-[#E5EAF0] bg-white text-[#202B3C] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    {pm.icon}
                    <span>{pm.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {method === 'split' ? (
            <div className="space-y-2 rounded-lg border border-[#E5EAF0] p-3 bg-[#F8FAFC]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#202B3C]">Split Payment Breakdown</span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setSplits((prev) => [...prev, { method: 'cash', amount: 0 }])}
                >
                  <Plus className="h-3 w-3" /> Add Method
                </Button>
              </div>
              {splits.map((sp, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-4">
                    <Select
                      aria-label={`Split payment method ${idx + 1}`}
                      value={sp.method}
                      onChange={(e) =>
                        setSplits((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, method: e.target.value as Exclude<PaymentMethod, 'split'> }
                              : row
                          )
                        )
                      }
                    >
                      <option value="cash">Cash</option>
                      <option value="card">Card</option>
                      <option value="bkash">bKash</option>
                      <option value="nagad">Nagad</option>
                      <option value="rocket">Rocket</option>
                      <option value="bank_transfer">Bank Transfer</option>
                    </Select>
                  </div>
                  <div className="col-span-4">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      aria-label={`Split payment amount ${idx + 1}`}
                      value={sp.amount}
                      onChange={(e) =>
                        setSplits((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, amount: Number(e.target.value) || 0 } : row
                          )
                        )
                      }
                      placeholder="Amount (BDT)"
                    />
                  </div>
                  <div className="col-span-3">
                    <Input
                      aria-label={`Split payment ref ${idx + 1}`}
                      value={sp.transactionRef || ''}
                      onChange={(e) =>
                        setSplits((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, transactionRef: e.target.value } : row
                          )
                        )
                      }
                      placeholder="Trx Ref"
                    />
                  </div>
                  <div className="col-span-1 text-right">
                    {splits.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setSplits((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-[#94A3B8] hover:text-[#D94B4B] p-1 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="checkout-paid">Received Amount (BDT ৳)</Label>
                <Input
                  id="checkout-paid"
                  type="number"
                  min="0"
                  step="0.01"
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                  className="font-semibold text-sm"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {quickAmounts.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setPaidAmount(String(amt))}
                      className="rounded border border-[#E5EAF0] bg-[#F8FAFC] hover:bg-[#EBF5FB] hover:border-[#328CC6] px-2 py-0.5 text-[11px] font-medium text-[#202B3C] cursor-pointer"
                    >
                      {formatCurrency(amt, { showDecimals: false })}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <Label htmlFor="checkout-trx">Transaction Ref / TrxID (optional)</Label>
                <Input
                  id="checkout-trx"
                  value={transactionRef}
                  onChange={(e) => setTransactionRef(e.target.value)}
                  placeholder={
                    ['bkash', 'nagad', 'rocket'].includes(method)
                      ? 'e.g. TRX8A91K2'
                      : 'Card approval / bank ref'
                  }
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-[#E5EAF0] bg-white p-2.5 flex items-center justify-between">
              <span className="text-xs text-[#7B8494]">Change Return</span>
              <span className="text-sm font-bold text-[#299D50]">{formatCurrency(changeAmount)}</span>
            </div>
            <div className="rounded-lg border border-[#E5EAF0] bg-white p-2.5 flex items-center justify-between">
              <span className="text-xs text-[#7B8494]">Due Amount</span>
              <span className={`text-sm font-bold ${dueAmount > 0 ? 'text-[#D94B4B]' : 'text-[#202B3C]'}`}>
                {formatCurrency(dueAmount)}
              </span>
            </div>
          </div>

          <div>
            <Label htmlFor="checkout-notes">Order Notes (optional)</Label>
            <Input
              id="checkout-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Dosage notes, delivery instructions..."
            />
          </div>
        </div>
      )}
    </Modal>
  )
}
