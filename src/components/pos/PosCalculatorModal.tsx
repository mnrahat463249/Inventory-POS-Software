import { useState } from 'react'
import { Delete } from 'lucide-react'
import { Modal, Button } from '@/components/common/ui'

export function PosCalculatorModal({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [display, setDisplay] = useState('0')
  const [expression, setExpression] = useState('')

  const press = (val: string) => {
    if (val === 'C') {
      setDisplay('0')
      setExpression('')
      return
    }
    if (val === 'BS') {
      setDisplay((prev) => (prev.length <= 1 ? '0' : prev.slice(0, -1)))
      return
    }
    if (val === '=') {
      try {
        const sanitized = (expression + display).replace(/[^0-9+\-*/.()]/g, '')
        if (!sanitized) return
        // Safe arithmetic evaluation using Function with strictly sanitized math chars
        const result = Function(`"use strict"; return (${sanitized})`)()
        if (typeof result === 'number' && Number.isFinite(result)) {
          const rounded = Math.round((result + Number.EPSILON) * 10000) / 10000
          setExpression(`${sanitized} =`)
          setDisplay(String(rounded))
        } else {
          setDisplay('Error')
        }
      } catch {
        setDisplay('Error')
      }
      return
    }
    if (['+', '-', '*', '/'].includes(val)) {
      setExpression(`${display} ${val} `)
      setDisplay('0')
      return
    }
    if (val === '.' && display.includes('.')) return
    setDisplay((prev) => (prev === '0' || prev === 'Error' ? (val === '.' ? '0.' : val) : prev + val))
  }

  const keys = [
    ['C', 'BS', '/', '*'],
    ['7', '8', '9', '-'],
    ['4', '5', '6', '+'],
    ['1', '2', '3', '='],
    ['0', '00', '.'],
  ]

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="POS Calculator" maxWidthClass="max-w-xs">
      <div className="rounded-lg border border-[#E5EAF0] bg-[#F8FAFC] p-3 mb-3 text-right">
        <div className="text-[11px] text-[#7B8494] h-4 truncate">{expression}</div>
        <div className="text-2xl font-bold text-[#202B3C] truncate mt-0.5">{display}</div>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {keys.flat().map((k) => {
          const isOp = ['/', '*', '-', '+'].includes(k)
          const isEq = k === '='
          const isClear = k === 'C'
          return (
            <Button
              key={k}
              type="button"
              variant={isEq ? 'primary' : isClear ? 'dangerOutline' : 'secondary'}
              className={`h-10 text-sm font-semibold ${k === '0' ? 'col-span-2' : ''} ${isOp ? 'text-[#328CC6] bg-[#EBF5FB] border-[#CBE3F3]' : ''}`}
              onClick={() => press(k)}
            >
              {k === 'BS' ? <Delete className="h-4 w-4" /> : k}
            </Button>
          )
        })}
      </div>
    </Modal>
  )
}
