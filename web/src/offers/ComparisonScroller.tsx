import { useLayoutEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import './comparison-scroller.css';

const controls = 'a, button, input, textarea, select, summary, label, [contenteditable="true"]';

export function ComparisonScroller({ children }: { children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ id: number; x: number; y: number; left: number; dragging: boolean } | null>(null);

  useLayoutEffect(() => {
    const region = viewport.current!;
    const measure = () => region.toggleAttribute('data-pannable', region.scrollWidth > region.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(region);
    observer.observe(region.querySelector('table')!);
    return () => observer.disconnect();
  }, []);

  function start(event: PointerEvent<HTMLDivElement>) {
    const region = event.currentTarget;
    const target = event.target as Element;
    if (event.pointerType !== 'mouse' || event.button !== 0 || !event.isPrimary ||
      event.shiftKey || event.ctrlKey || event.altKey || event.metaKey ||
      region.scrollWidth <= region.clientWidth || !target.closest('th, td') || target.closest(controls)) return;
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, left: region.scrollLeft, dragging: false };
    region.setPointerCapture(event.pointerId);
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    if (gesture.current?.id !== event.pointerId) return;
    gesture.current = null;
    const region = event.currentTarget;
    region.removeAttribute('data-dragging');
    if (region.hasPointerCapture(event.pointerId)) region.releasePointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    if (!(event.buttons & 1)) return finish(event);
    const region = event.currentTarget;
    const delta = event.clientX - drag.x;
    if (!drag.dragging) {
      if (Math.abs(delta) < 6 || Math.abs(delta) < Math.abs(event.clientY - drag.y)) return;
      drag.dragging = true;
      region.setAttribute('data-dragging', '');
      const selected = window.getSelection();
      if (region.contains(selected?.anchorNode ?? null)) selected?.removeAllRanges();
    }
    region.scrollLeft = drag.left - delta;
  }

  return <div ref={viewport} className="om-table-scroll" role="region" aria-label="Таблица сравнения" tabIndex={0}
    onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
    {children}
  </div>;
}
