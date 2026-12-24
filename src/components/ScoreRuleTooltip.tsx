import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface ScoreRuleTooltipProps {
  title?: string;
  content: React.ReactNode;
  subtext?: string;
  badgeText?: string;
  children: React.ReactNode;
  className?: string;
}

/**
 * Tooltip berbasis portal (fixed) agar tidak terpotong di dalam tabel overflow-x-auto.
 * Mendukung hover, focus keyboard, maupun klik/tap pada perangkat mobile.
 */
export function ScoreRuleTooltip({
  title,
  content,
  subtext,
  badgeText,
  children,
  className = 'inline-flex',
}: ScoreRuleTooltipProps) {
  const triggerRef = useRef<HTMLSpanElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placement: 'top' | 'bottom' }>({
    top: -9999,
    left: -9999,
    placement: 'top',
  });

  const open = hovered || pinned;

  const updatePosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    const tipEl = tooltipRef.current;
    if (!triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const tipWidth = tipEl?.offsetWidth ?? 260;
    const tipHeight = tipEl?.offsetHeight ?? 68;
    const gap = 8;
    const margin = 8;

    const spaceAbove = rect.top;
    const placement: 'top' | 'bottom' =
      spaceAbove >= tipHeight + gap + margin ? 'top' : 'bottom';
    const top =
      placement === 'top' ? Math.max(margin, rect.top - tipHeight - gap) : rect.bottom + gap;

    const centeredLeft = rect.left + rect.width / 2 - tipWidth / 2;
    const maxLeft = Math.max(margin, window.innerWidth - tipWidth - margin);
    const left = Math.min(Math.max(margin, centeredLeft), maxLeft);

    setCoords({ top, left, placement });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    return () => window.cancelAnimationFrame(raf);
  }, [open, updatePosition, content]);

  useEffect(() => {
    if (!open) return;
    const handleScrollOrResize = () => updatePosition();
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!pinned) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        tooltipRef.current?.contains(target)
      ) {
        return;
      }
      setPinned(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinned(false);
        setHovered(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [pinned]);

  return (
    <>
      <span
        ref={triggerRef}
        className={className}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        onClick={(e) => {
          e.stopPropagation();
          setPinned((prev) => !prev);
        }}
      >
        {children}
      </span>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tooltipRef}
            role="tooltip"
            style={{ top: coords.top, left: coords.left }}
            className={`fixed z-[80] max-w-[290px] w-max rounded-lg bg-slate-900 text-white px-3 py-2 text-[11px] leading-snug shadow-xl border border-slate-700/80 pointer-events-none ${
              coords.placement === 'top' ? 'origin-bottom' : 'origin-top'
            }`}
          >
            {(title || badgeText) && (
              <div className="flex items-center justify-between gap-2 mb-1">
                {title && <span className="font-bold text-sky-300">{title}</span>}
                {badgeText && (
                  <span className="font-mono text-[9.5px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-slate-800 text-amber-300 border border-slate-700">
                    {badgeText}
                  </span>
                )}
              </div>
            )}
            <p className="text-slate-100 font-medium">{content}</p>
            {subtext && <p className="text-slate-400 text-[10px] mt-1">{subtext}</p>}
          </div>,
          document.body,
        )}
    </>
  );
}
