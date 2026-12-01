import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, LocateFixed, MapPin } from 'lucide-react';
import { cityLabel } from './types';
import { deliveryCities, useDeliveryLocation } from './location';
import './location.css';
export { useDeliveryLocation } from './location';

const descriptions = {
  idle: 'Выберите город для расчёта стоимости и срока доставки.',
  detecting: 'Браузер определяет ваше местоположение…',
  detected: 'Город определён по местоположению браузера.',
  denied: 'Доступ к геолокации закрыт. Выберите город или разрешите доступ в настройках браузера.',
  unavailable: 'Браузеру не удалось получить местоположение. Выберите город или попробуйте ещё раз.',
  timeout: 'Определение города заняло слишком много времени. Выберите город или попробуйте ещё раз.',
  outside: 'Для вашего местоположения пока нет тарифа. Для доставки в один из трёх городов выберите его ниже.',
  imprecise: 'Точности местоположения недостаточно. Выберите город доставки.',
  insecure: 'Для геолокации нужно защищённое соединение. Выберите город вручную.',
};

export function DeliveryLocation({ location }: { location: ReturnType<typeof useDeliveryLocation> }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const panelId = useId();
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  const label = location.city ? cityLabel(location.city) : 'Выбрать город';
  return <div className="delivery-location" ref={container}
    onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => { if (open && event.key === 'Escape') { event.preventDefault(); close(); } }}>
    <button ref={trigger} className="location-trigger" type="button" aria-label={'Место доставки: ' + label}
      aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen(value => !value)}>
      <MapPin size={16} aria-hidden /><span>{label}</span><ChevronDown size={14} aria-hidden />
    </button>
    {open && <section id={panelId} className="location-panel" aria-label="Выбор места доставки">
      <h2>Куда доставить</h2>
      <p className="location-status" role="status">{descriptions[location.status]}</p>
      <button type="button" className="location-detect" onClick={location.retry} disabled={location.status === 'detecting'}>
        <LocateFixed size={16} aria-hidden />Определить автоматически
      </button>
      <ul className="location-options">
        {deliveryCities.map(({ city, label }) => <li key={city}><button type="button" aria-pressed={location.city === city}
          onClick={() => { location.choose(city); close(); }}>
          {label}{location.city === city && <Check size={16} aria-hidden />}
        </button></li>)}
      </ul>
    </section>}
  </div>;
}
