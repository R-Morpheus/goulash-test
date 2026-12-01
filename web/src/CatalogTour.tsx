import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import './catalog-tour.css';

export type TourStep = { target: string; title: string; description: string };

type TourProps = { steps: TourStep[]; onClose: () => void };

const margin = 12;
const padding = 5;
const gap = 12;

function findTarget(step: TourStep) {
  const element = document.querySelector<HTMLElement>(step.target);
  return element?.getClientRects().length ? element : null;
}

function viewport() {
  const visual = window.visualViewport;
  const left = visual?.offsetLeft ?? 0;
  const top = visual?.offsetTop ?? 0;
  const width = Math.min(document.documentElement.clientWidth, visual?.width ?? Infinity);
  const height = Math.min(document.documentElement.clientHeight, visual?.height ?? Infinity);
  return { left, top, width, height, right: left + width, bottom: top + height };
}

function keepInView(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  const view = viewport();
  if (rect.top < view.top + margin || rect.bottom > view.bottom - margin) {
    element.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
  }
}

function position(target: HTMLElement, ring: HTMLElement, card: HTMLElement) {
  const rect = target.getBoundingClientRect();
  const view = viewport();
  const left = rect.left - padding;
  const top = rect.top - padding;
  Object.assign(ring.style, {
    left: `${left}px`, top: `${top}px`, width: `${rect.width + padding * 2}px`, height: `${rect.height + padding * 2}px`,
  });

  card.style.maxWidth = `${view.width - 2 * margin}px`;
  const cardWidth = card.offsetWidth;
  const cardHeight = card.scrollHeight + 2;
  const below = view.bottom - margin - rect.bottom - padding - gap;
  const above = top - gap - margin - view.top;
  const sideSpace = view.right - rect.right - margin - padding - gap;
  let availableHeight = view.height - 2 * margin;
  let x = Math.min(Math.max(view.left + margin, left), view.right - cardWidth - margin);
  let y: number;
  if (below >= cardHeight) {
    y = rect.bottom + padding + gap;
  } else if (above >= cardHeight) {
    y = top - gap - cardHeight;
  } else if (sideSpace >= cardWidth || left - view.left - margin - gap >= cardWidth) {
    x = sideSpace >= cardWidth ? rect.right + padding + gap : left - gap - cardWidth;
    y = Math.max(view.top + margin, Math.min(top, view.bottom - margin - cardHeight));
  } else {
    availableHeight = Math.max(above, below);
    y = below >= above ? rect.bottom + padding + gap : view.top + margin;
  }
  Object.assign(card.style, { left: `${x}px`, top: `${y}px`, maxHeight: `${Math.max(1, availableHeight)}px` });
}

function containTab(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== 'Tab') return;
  const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled');
  const first = buttons[0];
  const last = buttons[buttons.length - 1];
  if (event.shiftKey && (document.activeElement === first || document.activeElement?.tagName !== 'BUTTON')) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}

export function CatalogTour({ steps, onClose }: TourProps) {
  const [available, setAvailable] = useState<TourStep[] | null>(null);
  const [requested, setRequested] = useState(0);
  const index = Math.min(requested, (available?.length ?? 0) - 1);
  const step = available?.[index];
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const progressId = useId();
  const titleId = useId();
  const descriptionId = useId();

  useLayoutEffect(() => {
    setAvailable(steps.filter(findTarget));
  }, [steps]);

  useLayoutEffect(() => {
    if (available && !available.length) onClose();
  }, [available, onClose]);

  useLayoutEffect(() => {
    const modal = dialog.current!;
    const opener = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    modal.showModal();
    return () => {
      modal.close();
      document.body.style.overflow = overflow;
      queueMicrotask(() => {
        if (modal.open || document.querySelector('dialog[open]')) return;
        const fallback = document.querySelector<HTMLElement>('.query-field input');
        const destination = opener instanceof HTMLElement && opener !== document.body && opener.isConnected ? opener : fallback;
        if (destination?.getClientRects().length) {
          keepInView(destination);
          destination.focus({ preventScroll: true });
        }
      });
    };
  }, []);

  useLayoutEffect(() => {
    if (!step || !ring.current || !card.current) return;
    const target = findTarget(step);
    const spotlight = ring.current;
    const panel = card.current;
    function removeStep() {
      setAvailable(current => current?.filter(item => item !== step) ?? null);
    }
    if (!target) { removeStep(); return; }
    keepInView(target);
    position(target, spotlight, panel);
    if (!panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
    let frame = 0;
    let revealTarget = false;
    function scheduleLayout() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!target?.getClientRects().length) { removeStep(); return; }
        if (revealTarget) keepInView(target);
        revealTarget = false;
        position(target, spotlight, panel);
      });
    }
    function scheduleResize() {
      revealTarget = true;
      scheduleLayout();
    }
    const observer = new ResizeObserver(scheduleResize);
    observer.observe(target);
    observer.observe(panel);
    observer.observe(document.body);
    window.addEventListener('scroll', scheduleLayout, true);
    window.addEventListener('resize', scheduleResize);
    window.visualViewport?.addEventListener('resize', scheduleResize);
    window.visualViewport?.addEventListener('scroll', scheduleLayout);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('scroll', scheduleLayout, true);
      window.removeEventListener('resize', scheduleResize);
      window.visualViewport?.removeEventListener('resize', scheduleResize);
      window.visualViewport?.removeEventListener('scroll', scheduleLayout);
    };
  }, [step]);

  const last = index === (available?.length ?? 0) - 1;
  return <dialog ref={dialog} className="catalog-tour" aria-label="Обучение" onKeyDown={containTab}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    {step && available && <>
      <div ref={ring} className="tour-spotlight" aria-hidden="true" />
      <section ref={card} className="tour-card" tabIndex={-1} aria-labelledby={titleId} aria-describedby={`${progressId} ${descriptionId}`}>
        <div className="tour-topline">
          <span id={progressId} className="tour-progress">Шаг {index + 1} из {available.length}</span>
          <button type="button" className="tour-skip" onClick={onClose}>Пропустить</button>
        </div>
        <div className="tour-track" aria-hidden="true">{available.map((item, i) => <span key={item.target} className={i <= index ? 'is-filled' : undefined} />)}</div>
        <div className="tour-copy" aria-live="polite" aria-atomic="true">
          <h2 id={titleId}>{step.title}</h2>
          <p id={descriptionId}>{step.description}</p>
        </div>
        <div className="tour-actions">
          <button type="button" className="tour-back" disabled={!index} onClick={() => setRequested(index - 1)}>
            <ArrowLeft size={16} aria-hidden />Назад
          </button>
          <button type="button" className="tour-next" onClick={last ? onClose : () => setRequested(index + 1)}>
            {last ? <>Готово<Check size={16} aria-hidden /></> : <>Далее<ArrowRight size={16} aria-hidden /></>}
          </button>
        </div>
      </section>
    </>}
  </dialog>;
}
