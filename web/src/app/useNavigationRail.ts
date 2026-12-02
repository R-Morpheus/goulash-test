import { useLayoutEffect, type RefObject } from 'react';

const dockAfter = 90;
const changeDirectionAfter = 28;
const hiddenLeft = 'translateX(calc(-100% - max(8px, env(safe-area-inset-left))))';

export function useNavigationRail(header: RefObject<HTMLElement | null>, touring: boolean) {
  useLayoutEffect(() => {
    const element = header.current!;
    const inner = element.querySelector<HTMLElement>('.header-inner')!;
    const root = element.parentElement!;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let animation: Animation | undefined;
    let frame = 0;
    let wantRail = false;
    let extreme = Math.max(0, window.scrollY);

    function measureHeader() {
      if (!element.hasAttribute('data-docked')) {
        root.style.setProperty('--header-height', element.offsetHeight + 'px');
      }
    }

    function positionMenu(dock: boolean, animate: boolean) {
      wantRail = dock;
      const previousTransform = animation ? getComputedStyle(inner).transform : null;
      animation?.cancel();
      animation = undefined;
      if (dock) {
        measureHeader();
        element.setAttribute('data-docked', '');
      }
      element.toggleAttribute('data-rail-open', dock);

      function finish() {
        if (wantRail !== dock) return;
        element.toggleAttribute('data-docked', dock);
        element.removeAttribute('data-moving');
        animation = undefined;
      }
      if (!animate || reduced.matches) {
        finish();
        return;
      }

      element.setAttribute('data-moving', '');
      animation = inner.animate([
        { transform: previousTransform || (dock ? hiddenLeft : 'none') },
        { transform: dock ? 'none' : hiddenLeft },
      ], { duration: 200, easing: 'cubic-bezier(.25,.65,.35,1)' });
      animation.onfinish = finish;
    }

    function onScroll() {
      if (frame || touring) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const y = Math.max(0, window.scrollY);
        extreme = wantRail ? Math.max(extreme, y) : Math.min(extreme, y);
        const change = wantRail
          ? y <= changeDirectionAfter || extreme - y >= changeDirectionAfter
          : y > dockAfter && y - extreme >= changeDirectionAfter;
        if (change) {
          extreme = y;
          positionMenu(!wantRail, true);
        }
      });
    }

    function settleMotion() {
      if (reduced.matches && animation) animation.finish();
    }

    measureHeader();
    positionMenu(!touring && extreme > dockAfter, false);
    const observer = new ResizeObserver(measureHeader);
    observer.observe(element);
    window.addEventListener('scroll', onScroll, { passive: true });
    reduced.addEventListener('change', settleMotion);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
      reduced.removeEventListener('change', settleMotion);
      cancelAnimationFrame(frame);
      animation?.cancel();
      element.removeAttribute('data-moving');
    };
  }, [header, touring]);
}
