'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Tooltip. Shows on hover and on keyboard focus, and Escape dismisses it
 * without moving hover or focus (WCAG 1.4.13). Hand-rolled rather than
 * pulling in a popover library — see PRD §5.
 */
export function Tooltip({
  label,
  children,
  className,
  side = 'bottom',
  align = 'center',
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
  side?: 'top' | 'bottom';
  align?: 'center' | 'start' | 'end';
}) {
  const tooltipId = useId().replace(/:/g, '');
  const [dismissed, setDismissed] = useState(false);
  const hoveredRef = useRef(false);
  const focusedRef = useRef(false);

  // Escape also dismisses a hover-only tooltip, where focus is elsewhere.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && hoveredRef.current) {
        setDismissed(true);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
  return (
    <span
      className={cn('group/tip relative inline-flex', className)}
      tabIndex={0}
      aria-describedby={tooltipId}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setDismissed(true);
      }}
      onFocus={() => {
        focusedRef.current = true;
      }}
      onBlur={() => {
        focusedRef.current = false;
        // Only reset once hover has ended too, or it would reappear
        // under the pointer while still dismissed.
        if (!hoveredRef.current) setDismissed(false);
      }}
      onMouseEnter={() => {
        hoveredRef.current = true;
      }}
      onMouseLeave={() => {
        hoveredRef.current = false;
        if (!focusedRef.current) setDismissed(false);
      }}
    >
      {children}
      <span
        id={tooltipId}
        role="tooltip"
        className={cn(
          'pointer-events-none absolute z-50 w-max max-w-[280px] rounded-md border border-line-strong',
          'bg-panel px-2.5 py-1.5 text-[11px] leading-snug font-normal tracking-normal normal-case',
          'text-ink-muted opacity-0 shadow-xl shadow-black/40 transition-opacity duration-150',
          !dismissed && 'group-hover/tip:opacity-100 group-focus/tip:opacity-100',
          side === 'bottom' ? 'top-[calc(100%+6px)]' : 'bottom-[calc(100%+6px)]',
          align === 'center' && 'left-1/2 -translate-x-1/2',
          align === 'start' && 'left-0',
          align === 'end' && 'right-0',
        )}
      >
        {label}
      </span>
    </span>
  );
}
