import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';

interface HelpTooltipProps {
  id: string;
  label: string;
  children: ReactNode;
}

export function HelpTooltip({ id, label, children }: HelpTooltipProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const [mode, setMode] = useState<'hover' | 'focus' | 'pinned' | null>(null);
  const open = mode !== null;

  useLayoutEffect(() => {
    const button = trigger.current;
    const panel = tip.current;
    if (!open || !button || !panel) return;

    const place = () => {
      const anchor = button.getBoundingClientRect();
      const { width, height } = panel.getBoundingClientRect();
      const center = anchor.left + anchor.width / 2;
      const left = Math.max(12, Math.min(center - width / 2, document.documentElement.clientWidth - width - 12));
      const above = anchor.top >= height + 8;
      panel.style.left = left + 'px';
      panel.style.top = (above ? anchor.top - height : anchor.bottom) + 'px';
      panel.style.setProperty('--tip-x', Math.min(width - 16, Math.max(16, center - left)) + 'px');
      panel.dataset.side = above ? 'top' : 'bottom';
    };
    const dismiss = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!button.contains(target) && !panel.contains(target)) setMode(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMode(null);
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <span
      className="inline-flex"
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse' && !open) setMode('hover');
      }}
      onPointerLeave={() => setMode((current) => current === 'hover' ? null : current)}
    >
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-describedby={id}
        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-primary hover:bg-primary/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        onFocus={(event) => {
          if (event.currentTarget.matches(':focus-visible')) setMode('focus');
        }}
        onBlur={() => setMode(null)}
        onClick={() => setMode((current) => current === 'pinned' ? null : 'pinned')}
      >
        <Info aria-hidden="true" className="h-4 w-4" />
      </button>
      {createPortal(
        <span
          ref={tip}
          id={id}
          role="tooltip"
          hidden={!open}
          className="group/tip fixed z-[100] w-72 max-w-[calc(100vw-1.5rem)] py-1.5"
        >
          <span className="block rounded-xl bg-foreground px-4 py-3 text-left text-sm font-normal leading-5 text-background shadow-lg">
            {children}
          </span>
          <span aria-hidden="true" className="absolute left-[var(--tip-x)] h-2.5 w-2.5 -translate-x-1/2 rotate-45 bg-foreground group-data-[side=top]/tip:bottom-0.5 group-data-[side=bottom]/tip:top-0.5" />
        </span>,
        document.body,
      )}
    </span>
  );
}
