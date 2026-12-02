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

    function setLayout(dock: boolean) {
      if (dock) measureHeader();
      element.toggleAttribute('data-docked', dock);
      element.toggleAttribute('data-rail-open', dock);
      element.toggleAttribute('data-top-open', !dock);
    }

    function finishImmediately() {
      if (animation) {
        animation.onfinish = null;
        animation.cancel();
        animation = undefined;
      }
      element.removeAttribute('data-moving');
      setLayout(wantRail);
    }

    // Move the existing controls off screen before changing their layout. The
    // same timeline can run backwards if the user changes scroll direction.
    function slide(entering: boolean) {
      const rail = element.hasAttribute('data-docked');
      const surface = rail ? inner : element;
      const duration = rail ? 165 : 145;
      const motion = surface.animate([
        { transform: rail ? hiddenLeft : 'translateY(-100%)' },
        { transform: 'none' },
      ], { duration, easing: 'cubic-bezier(.35,0,.3,1)', fill: 'both' });
      animation = motion;
      if (!entering) {
        motion.currentTime = duration;
        motion.playbackRate = -1;
      }
      motion.onfinish = () => {
        if (motion.playState !== 'finished') return;
        motion.cancel();
        animation = undefined;
        if (rail === wantRail) {
          element.removeAttribute('data-moving');
        } else {
          setLayout(wantRail);
          slide(true);
        }
      };
    }

    function positionMenu(dock: boolean) {
      wantRail = dock;
      if (reduced.matches) {
        finishImmediately();
        return;
      }

      const rail = element.hasAttribute('data-docked');
      element.setAttribute('data-interactive-motion', '');
      element.setAttribute('data-moving', '');
      element.toggleAttribute('data-rail-open', rail && dock);
      element.toggleAttribute('data-top-open', !rail && !dock);
      if (animation) {
        animation.updatePlaybackRate(rail === dock ? 1 : -1);
        animation.play();
      } else {
        slide(false);
      }
    }

    function onScroll() {
      if (frame || touring) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const y = Math.max(0, window.scrollY);
        // Keep the city chooser and its keyboard focus in place while it is open.
        if (element.querySelector('.location-trigger[aria-expanded="true"]')) {
          extreme = y;
          return;
        }
        extreme = wantRail ? Math.max(extreme, y) : Math.min(extreme, y);
        const change = wantRail
          ? y <= changeDirectionAfter || extreme - y >= changeDirectionAfter
          : y > dockAfter && y - extreme >= changeDirectionAfter;
        if (change) {
          extreme = y;
          positionMenu(!wantRail);
        }
      });
    }

    function settleMotion() {
      if (reduced.matches) finishImmediately();
    }

    measureHeader();
    wantRail = !touring && extreme > dockAfter;
    setLayout(wantRail);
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
      element.removeAttribute('data-interactive-motion');
    };
  }, [header, touring]);
}
