import React from 'react'
import { useElasticScroll, type UseElasticScrollOptions } from '@/hooks/useElasticScroll'
import { cn } from '@/utils/cn'

export interface ElasticScrollContainerProps
  extends React.HTMLAttributes<HTMLDivElement>,
    UseElasticScrollOptions {
  as?: 'div' | 'main' | 'nav' | 'section'
  contentClassName?: string
}

export function ElasticScrollContainer({
  as = 'div',
  className,
  contentClassName,
  maxOffset = 7,
  springDurationMs = 360,
  disabled = false,
  children,
  ...rest
}: ElasticScrollContainerProps) {
  const { containerRef, contentRef } = useElasticScroll<HTMLDivElement, HTMLDivElement>({
    maxOffset,
    springDurationMs,
    disabled,
  })

  const Tag = as as React.ElementType

  return (
    <Tag
      ref={containerRef}
      data-elastic-scroll="true"
      className={cn('elastic-scroll-container overflow-y-auto', className)}
      {...rest}
    >
      <div ref={contentRef} className={cn('elastic-scroll-content', contentClassName)}>
        {children}
      </div>
    </Tag>
  )
}
