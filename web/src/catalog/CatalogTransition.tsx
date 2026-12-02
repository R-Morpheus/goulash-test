import { useLayoutEffect, useRef, type ReactNode } from 'react';

// Keep the last published layout while independent catalog requests settle.
export function CatalogTransition({ pending, label, children }: { pending: boolean; label: string; children: ReactNode }) {
  const settled = useRef<ReactNode>(undefined);
  useLayoutEffect(() => {
    if (!pending) settled.current = children;
  }, [pending, children]);

  const retained = pending && settled.current !== undefined;
  const content = retained ? settled.current : children;
  return <div className="catalog-transition">
    <div className="catalog-transition-content" inert={retained} aria-hidden={retained || undefined}>{content}</div>
    {retained && content && <span className="catalog-refresh-label" role="status">{label}</span>}
  </div>;
}
