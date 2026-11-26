import React from 'react'
import { Link } from 'react-router-dom'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { ChevronRight, X } from 'lucide-react'
import { cva, type VariantProps } from 'class-variance-authority'
import { ElasticScrollContainer } from '@/components/common/ElasticScrollContainer'
import { cn } from '@/utils/cn'

/* ---------------- BUTTON ---------------- */
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#328CC6]/40 disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
  {
    variants: {
      variant: {
        primary: 'bg-[#328CC6] text-white hover:bg-[#2776A8] shadow-xs',
        secondary: 'bg-white text-[#202B3C] border border-[#E5EAF0] hover:bg-[#F8FAFC]',
        danger: 'bg-[#D94B4B] text-white hover:bg-[#C03939]',
        dangerOutline: 'bg-white text-[#D94B4B] border border-[#F3C6C6] hover:bg-[#FEF2F2]',
        success: 'bg-[#299D50] text-white hover:bg-[#218242]',
        ghost: 'text-[#202B3C] hover:bg-[#F1F5F9]',
      },
      size: {
        sm: 'h-7 px-2.5 text-xs',
        md: 'h-9 px-3.5 text-xs',
        lg: 'h-10 px-4 text-sm',
        icon: 'h-8 w-8 p-0',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
)
Button.displayName = 'Button'

/* ---------------- INPUT & LABEL ---------------- */
export const Label = React.forwardRef<
  HTMLLabelElement,
  React.LabelHTMLAttributes<HTMLLabelElement>
>(({ className, ...props }, ref) => (
  <label
    ref={ref}
    className={cn('block text-xs font-medium text-[#202B3C] mb-1', className)}
    {...props}
  />
))
Label.displayName = 'Label'

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      'flex h-9 w-full rounded-md border border-[#E5EAF0] bg-white px-3 py-1.5 text-xs text-[#202B3C] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#328CC6] focus:ring-2 focus:ring-[#328CC6]/15 disabled:bg-[#F8FAFC] disabled:text-[#7B8494]',
      className
    )}
    {...props}
  />
))
Input.displayName = 'Input'

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      'flex h-9 w-full rounded-md border border-[#E5EAF0] bg-white px-2.5 py-1.5 text-xs text-[#202B3C] focus:outline-none focus:border-[#328CC6] focus:ring-2 focus:ring-[#328CC6]/15 disabled:bg-[#F8FAFC]',
      className
    )}
    {...props}
  />
))
Select.displayName = 'Select'

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'flex min-h-[70px] w-full rounded-md border border-[#E5EAF0] bg-white px-3 py-2 text-xs text-[#202B3C] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#328CC6] focus:ring-2 focus:ring-[#328CC6]/15',
      className
    )}
    {...props}
  />
))
Textarea.displayName = 'Textarea'

/* ---------------- BADGE ---------------- */
const badgeVariants = cva(
  'inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-semibold leading-tight',
  {
    variants: {
      variant: {
        default: 'bg-[#F1F5F9] text-[#202B3C]',
        primary: 'bg-[#EBF5FB] text-[#328CC6]',
        success: 'bg-[#E9F7EE] text-[#299D50]',
        warning: 'bg-[#FEF6E7] text-[#B87514]',
        danger: 'bg-[#FDECEC] text-[#D94B4B]',
        solidSuccess: 'bg-[#299D50] text-white',
        solidDanger: 'bg-[#D94B4B] text-white',
        solidPrimary: 'bg-[#328CC6] text-white',
        solidWarning: 'bg-[#E6A23C] text-white',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}

/* ---------------- CARD ---------------- */
export function Card({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-lg border border-[#E5EAF0] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]',
        className
      )}
      {...props}
    />
  )
}

/* ---------------- MODAL (RADIX DIALOG) ---------------- */
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  maxWidthClass = 'max-w-lg',
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  children: React.ReactNode
  footer?: React.ReactNode
  maxWidthClass?: string
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/40" />
        <DialogPrimitive.Content
          className={cn(
            'fixed left-1/2 top-1/2 z-50 w-[95vw] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-[#E5EAF0] bg-white shadow-xl flex flex-col max-h-[90vh]',
            maxWidthClass
          )}
        >
          <div className="flex items-start justify-between border-b border-[#E5EAF0] px-5 py-3.5">
            <div>
              <DialogPrimitive.Title className="text-sm font-semibold text-[#202B3C]">
                {title}
              </DialogPrimitive.Title>
              {description && (
                <DialogPrimitive.Description className="text-xs text-[#7B8494] mt-0.5">
                  {description}
                </DialogPrimitive.Description>
              )}
            </div>
            <DialogPrimitive.Close className="rounded p-1 text-[#7B8494] hover:bg-[#F1F5F9] hover:text-[#202B3C] cursor-pointer">
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>
          <ElasticScrollContainer className="px-5 py-4 flex-1">
            {children}
          </ElasticScrollContainer>
          {footer && (
            <div className="flex items-center justify-end gap-2 border-t border-[#E5EAF0] bg-[#F8FAFC] px-5 py-3 rounded-b-lg">
              {footer}
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

/* ---------------- CONFIRM DIALOG ---------------- */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  message,
  confirmLabel = 'Confirm',
  variant = 'danger',
  onConfirm,
  loading = false,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  message: string
  confirmLabel?: string
  variant?: 'danger' | 'primary'
  onConfirm: () => void | Promise<void>
  loading?: boolean
}) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      maxWidthClass="max-w-md"
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={loading}>
            Cancel
          </Button>
          <Button variant={variant} onClick={onConfirm} disabled={loading}>
            {loading ? 'Processing...' : confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-xs text-[#202B3C] leading-relaxed">{message}</p>
    </Modal>
  )
}

/* ---------------- PAGE HEADER & STAT CARD ---------------- */
export interface BreadcrumbItem {
  label: string
  to?: string
}

export function PageHeader({
  title,
  subtitle,
  breadcrumbs,
  actions,
}: {
  title: string
  subtitle?: string
  breadcrumbs?: BreadcrumbItem[]
  actions?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
      <div className="min-w-0">
        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-1 text-[11px] text-[#7B8494] mb-1 flex-wrap"
          >
            <Link to="/dashboard" className="hover:text-[#328CC6] transition-colors">
              Demo Pharmacy
            </Link>
            {breadcrumbs.map((b, idx) => (
              <React.Fragment key={idx}>
                <ChevronRight className="h-3 w-3 text-[#CBD5E1] shrink-0" />
                {b.to ? (
                  <Link to={b.to} className="hover:text-[#328CC6] transition-colors">
                    {b.label}
                  </Link>
                ) : (
                  <span className="font-medium text-[#202B3C]">{b.label}</span>
                )}
              </React.Fragment>
            ))}
          </nav>
        )}
        <h1 className="text-lg font-bold text-[#202B3C] tracking-tight">{title}</h1>
        {subtitle && <p className="text-xs text-[#7B8494] mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
    </div>
  )
}

export function StatCard({
  label,
  value,
  subtext,
  icon,
  tone = 'primary',
}: {
  label: string
  value: string | number
  subtext?: string
  icon?: React.ReactNode
  tone?: 'primary' | 'success' | 'warning' | 'danger' | 'neutral'
}) {
  const toneClasses = {
    primary: 'bg-[#EBF5FB] text-[#328CC6]',
    success: 'bg-[#E9F7EE] text-[#299D50]',
    warning: 'bg-[#FEF6E7] text-[#E6A23C]',
    danger: 'bg-[#FDECEC] text-[#D94B4B]',
    neutral: 'bg-[#F1F5F9] text-[#475569]',
  }[tone]

  return (
    <Card className="p-3.5 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[11px] font-medium text-[#7B8494] truncate">{label}</div>
        <div className="text-base font-bold text-[#202B3C] mt-0.5 truncate">{value}</div>
        {subtext && <div className="text-[11px] text-[#7B8494] mt-0.5 truncate">{subtext}</div>}
      </div>
      {icon && (
        <div className={cn('h-9 w-9 rounded-lg flex items-center justify-center shrink-0', toneClasses)}>
          {icon}
        </div>
      )}
    </Card>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode
  title: string
  description?: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
      {icon && (
        <div className="h-11 w-11 rounded-full bg-[#F1F5F9] text-[#7B8494] flex items-center justify-center mb-3">
          {icon}
        </div>
      )}
      <div className="text-sm font-semibold text-[#202B3C]">{title}</div>
      {description && <p className="text-xs text-[#7B8494] mt-1 max-w-sm">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
