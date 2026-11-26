/**
 * Centralized Bangladeshi Taka (BDT) currency formatting utility.
 * Never displays $ or USD anywhere in the application.
 */

export const CURRENCY_CODE = 'BDT' as const
export const CURRENCY_SYMBOL = '৳' as const

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export function formatCurrency(
  amount: number | null | undefined,
  options?: {
    showDecimals?: boolean
    compact?: boolean
  }
): string {
  const num = Number.isFinite(Number(amount)) ? Number(amount) : 0
  const showDecimals = options?.showDecimals ?? true
  const abs = Math.abs(num)
  const sign = num < 0 ? '-' : ''

  if (options?.compact) {
    if (abs >= 10_000_000) {
      return `${sign}${CURRENCY_SYMBOL} ${(abs / 10_000_000).toFixed(2)}Cr`
    }
    if (abs >= 100_000) {
      return `${sign}${CURRENCY_SYMBOL} ${(abs / 100_000).toFixed(2)}L`
    }
    if (abs >= 1_000) {
      return `${sign}${CURRENCY_SYMBOL} ${(abs / 1_000).toFixed(1)}k`
    }
  }

  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  })

  return `${sign}${CURRENCY_SYMBOL} ${formatted}`
}

export function parseCurrencyInput(raw: string): number {
  const cleaned = raw.replace(/[^0-9.-]/g, '')
  const parsed = Number.parseFloat(cleaned)
  return Number.isFinite(parsed) ? roundMoney(parsed) : 0
}
