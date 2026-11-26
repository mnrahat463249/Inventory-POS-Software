import { useSettings } from '@/hooks/useData'
import { cn } from '@/utils/cn'

export function BrandLogo({
  size = 'md',
  showName = true,
  className,
}: {
  size?: 'sm' | 'md' | 'lg'
  showName?: boolean
  className?: string
}) {
  const settings = useSettings()
  const storeName = settings?.store.storeName || 'Demo Pharmacy'
  const logoUrl = settings?.store.logoUrl || ''

  const iconSize = size === 'sm' ? 'h-6 w-6' : size === 'lg' ? 'h-9 w-9' : 'h-7 w-7'
  const textSize = size === 'sm' ? 'text-sm' : size === 'lg' ? 'text-lg' : 'text-[15px]'

  return (
    <div className={cn('inline-flex items-center gap-2 select-none', className)}>
      {logoUrl ? (
        <img
          src={logoUrl}
          alt={storeName}
          className={cn(iconSize, 'rounded object-contain bg-white border border-[#E5EAF0] p-0.5')}
        />
      ) : (
        <svg
          viewBox="0 0 36 36"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={cn(iconSize, 'shrink-0')}
          aria-label="Demo Pharmacy Logo"
        >
          {/* Rounded medical cross faithful to reference pharmacy icon */}
          <path
            d="M14.2 3.5C14.2 2.4 15.1 1.5 16.2 1.5H19.8C20.9 1.5 21.8 2.4 21.8 3.5V14.2H32.5C33.6 14.2 34.5 15.1 34.5 16.2V19.8C34.5 20.9 33.6 21.8 32.5 21.8H21.8V32.5C21.8 33.6 20.9 34.5 19.8 34.5H16.2C15.1 34.5 14.2 33.6 14.2 32.5V21.8H3.5C2.4 21.8 1.5 20.9 1.5 19.8V16.2C1.5 15.1 2.4 14.2 3.5 14.2H14.2V3.5Z"
            fill="#328CC6"
          />
          <rect x="14.5" y="14.5" width="7" height="7" rx="1.6" fill="#FFFFFF" />
          <path
            d="M18 15.6V20.4M15.6 18H20.4"
            stroke="#328CC6"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      )}
      {showName && (
        <span className={cn('font-bold tracking-tight text-[#202B3C] whitespace-nowrap', textSize)}>
          {storeName}
        </span>
      )}
    </div>
  )
}
