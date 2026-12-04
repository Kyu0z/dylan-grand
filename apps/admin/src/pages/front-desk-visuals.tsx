import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { date, obj, str, type Row } from './business-ui';

const paths: Record<string, ReactNode> = {
  'arrivals': <><path d="M10 3h10v18H10M2 12h12m-4-4 4 4-4 4" /></>,
  'upcoming': <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4m10-4v4M3 10h18M7 14h3m4 0h3M7 17h3" /></>,
  'in-house': <><path d="M3 19V8m18 11V8M3 15h18M5 15v-5h14v5M6 10V7h5v3m2 0V7h5v3" /></>,
  'departures': <><path d="M16 3H4v18h12M11 12h10m-4-4 4 4-4 4" /></>,
  'check-in': <><circle cx="7.5" cy="15.5" r="4.5" /><path d="m11 12 10-10m-4 4 3 3m-6 0 3 3" /></>,
  'check-out': <><path d="M10 3H4v18h6m4-5 4-4-4-4m4 4H8" /><path d="M18 3h2v18h-2" /></>,
  'assign': <><path d="M3 7h18m-4-4 4 4-4 4M21 17H3m4-4-4 4 4 4" /></>,
  'arrival': <><path d="M7 3H4a1 1 0 0 0-1 1c0 9 8 17 17 17a1 1 0 0 0 1-1v-3l-5-2-2 2a13 13 0 0 1-7-7l2-2-2-5Z" /><path d="M14 3h7v7m0-7-7 7" /></>,
  'extend': <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4m10-4v4M3 10h18m-9 3v5m-2.5-2.5h5" /></>,
  'no-show': <><circle cx="9" cy="7" r="4" /><path d="M2 21v-2a7 7 0 0 1 11-5m3 1 5 5m0-5-5 5" /></>,
  'folio': <><path d="M5 3h14v18l-3-2-4 2-4-2-3 2V3Zm4 5h6m-6 4h6m-6 4h3" /></>,
  'reservation': <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8" cy="10" r="2" /><path d="M5 16a3 3 0 0 1 6 0m3-7h4m-4 4h4m-4 4h4" /></>,
  'stay': <><path d="M3 21h18M5 21V5l7-3 7 3v16M9 21v-5h6v5M9 8h1m4 0h1m-6 4h1m4 0h1" /></>,
  'contact': <><rect x="3" y="4" width="18" height="14" rx="2" /><path d="m3 6 9 7 9-7M8 22l4-4" /></>,
  'history': <><path d="M3 12a9 9 0 1 1 3 7M3 6v6h6m3-6v6l4 2" /></>,
  'payment': <><rect x="2" y="5" width="20" height="15" rx="2" /><path d="M2 10h20M6 15h4m3 0h2" /></>,
  'charges': <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8 7h8M8 11h2m4 0h2m-8 4h2m4 0h2m-8 3h2m4 0h2" /></>,
  'activity': <><path d="M7 3h10v4H7zM7 5H4v16h16V5h-3M8 12h8m-8 5h8" /></>,
  'overdue': <><circle cx="12" cy="12" r="9" /><path d="M12 6v6l3 2m-3 3v.1" /></>,
  'hold-expired': <><path d="M6 3h12M6 21h12M7 3v4l5 5-5 5v4m10-18v4l-5 5 5 5v4" /></>,
  'warning': <><path d="m12 3 10 18H2L12 3Z M12 9v5m0 3v.1" /></>,
};

export function FrontDeskIcon({ name, size = 17 }: { name: string; size?: number; }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] ?? paths.warning}</svg>;
}

export function checkoutDeadline(booking: Row): number {
  const scheduled = Date.parse(str(obj(booking.paymentPolicySnapshot).checkOutAt));
  return Number.isFinite(scheduled) ? scheduled : Date.parse(`${date(booking.checkOut)}T12:00:00+07:00`);
}

export function isDepartureOverdue(booking: Row, clock: number): boolean {
  const deadline = checkoutDeadline(booking);
  return booking.status === 'CHECKED_IN' && Number.isFinite(deadline) && clock >= deadline;
}

// Keep the tallest normal detail measured at the current width. Loading, a shorter
// reservation or another tab cannot collapse the page; long content can still grow.
// Expanded audit history is deliberately not part of the retained height.
export function useFrontDeskHeight() {
  const panel = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const outer = panel.current, inner = content.current;
    if (!outer || !inner) return;
    let width = -1, reserved = 0;
    const measure = () => {
      const nextWidth = outer.clientWidth;
      if (!nextWidth) return;
      if (Math.abs(nextWidth - width) > 2) {
        width = nextWidth;
        reserved = 0;
        outer.style.removeProperty('--fd-reserved-height');
      }
      // A placeholder or empty tab must not inflate the reserved height.
      if (!inner.querySelector('.fd-detail-stack')) return;
      const style = getComputedStyle(outer);
      const expanded = Array.from(inner.querySelectorAll<HTMLElement>('.fd-history[open] .fd-history-body'))
        .reduce((sum, node) => sum + node.getBoundingClientRect().height, 0);
      const natural = Math.ceil(inner.getBoundingClientRect().height - expanded + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom));
      reserved = Math.max(reserved, natural);
      const value = `${reserved}px`;
      if (outer.style.getPropertyValue('--fd-reserved-height') !== value) outer.style.setProperty('--fd-reserved-height', value);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(inner);
    observer.observe(outer);
    return () => { observer.disconnect(); outer.style.removeProperty('--fd-reserved-height'); };
  }, []);
  return { panel, content };
}
