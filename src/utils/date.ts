import { format, differenceInDays, isValid, parseISO, startOfDay } from 'date-fns'

export function parseDateSafe(input?: string | Date | null): Date | null {
  if (!input) return null
  if (input instanceof Date) return isValid(input) ? input : null
  const parsed = parseISO(input)
  if (isValid(parsed)) return parsed
  const fallback = new Date(input)
  return isValid(fallback) ? fallback : null
}

export function formatDate(input?: string | Date | null, pattern = 'dd MMM yyyy'): string {
  const d = parseDateSafe(input)
  return d ? format(d, pattern) : '—'
}

export function formatDateTime(input?: string | Date | null): string {
  const d = parseDateSafe(input)
  return d ? format(d, 'dd MMM yyyy, hh:mm a') : '—'
}

export function formatExpiryShort(input?: string | Date | null): string {
  const d = parseDateSafe(input)
  return d ? `Exp ${format(d, 'MMM yyyy')}` : 'No Expiry'
}

export function daysUntilExpiry(expiryDate?: string | Date | null): number | null {
  const d = parseDateSafe(expiryDate)
  if (!d) return null
  return differenceInDays(startOfDay(d), startOfDay(new Date()))
}

export function isExpiredDate(expiryDate?: string | Date | null): boolean {
  const days = daysUntilExpiry(expiryDate)
  if (days === null) return false
  return days < 0
}

export function isExpiringSoonDate(expiryDate?: string | Date | null, thresholdDays = 90): boolean {
  const days = daysUntilExpiry(expiryDate)
  if (days === null) return false
  return days >= 0 && days <= thresholdDays
}

export function toISODate(d: Date = new Date()): string {
  return format(d, 'yyyy-MM-dd')
}
