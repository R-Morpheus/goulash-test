import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, LocateFixed, MapPin, Search } from 'lucide-react';
import { findDeliveryCities, getDeliveryCity } from './cityDirectory';
import { cityLabel } from './types';
import { useDeliveryLocation } from './location';
import './location.css';
export { useDeliveryLocation } from './location';

const descriptions = {
  idle: 'Выберите город для расчёта стоимости и срока доставки.',
  detecting: 'Браузер определяет ваше местоположение…',
  detected: 'Город определён по местоположению браузера.',
  denied: 'Доступ к геолокации закрыт. Выберите город или разрешите доступ в настройках браузера.',
  unavailable: 'Браузеру не удалось получить местоположение. Выберите город или попробуйте ещё раз.',
  timeout: 'Определение города заняло слишком много времени. Выберите город или попробуйте ещё раз.',
  outside: 'Не удалось определить город по координатам. Выберите город вручную.',
  imprecise: 'Точности местоположения недостаточно. Выберите город доставки.',
  insecure: 'Для геолокации нужно защищённое соединение. Выберите город вручную.',
};

export function DeliveryLocation({ location }: { location: ReturnType<typeof useDeliveryLocation> }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const options = useRef<HTMLUListElement>(null);
  const panelId = useId();
  const resultsId = useId();
  const matches = open ? findDeliveryCities(query) : [];
  const selected = open && !query.trim() ? getDeliveryCity(location.city) : undefined;
  const pinned = selected && !matches.some(city => city.id === selected.id) ? selected : undefined;
  const cities = pinned ? [pinned, ...matches] : matches;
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

  function choose(id: string) {
    location.choose(id);
    close();
  }

  function navigateResults(event: KeyboardEvent<HTMLInputElement | HTMLUListElement>) {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter' && event.target === search.current && cities.length) {
      event.preventDefault();
      choose(cities[0].id);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = Array.from(options.current?.querySelectorAll('button') ?? []);
    if (!buttons.length) return;
    event.preventDefault();
    const current = buttons.findIndex(button => button === event.target);
    if (event.key === 'ArrowDown') buttons[Math.min(current + 1, buttons.length - 1)].focus();
    else if (current === 0) search.current?.focus();
    else buttons[current < 0 ? buttons.length - 1 : current - 1].focus();
  }

  const label = location.city ? cityLabel(location.city) : 'Выбрать город';
  return <div className="delivery-location" ref={container}
    onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => { if (open && event.key === 'Escape') { event.preventDefault(); close(); } }}>
    <button ref={trigger} className="location-trigger" type="button" aria-label={'Место доставки: ' + label} title={label}
      aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => { setQuery(''); setOpen(value => !value); }}>
      <MapPin size={16} aria-hidden /><span>{label}</span><ChevronDown size={14} aria-hidden />
    </button>
    {open && <section id={panelId} className="location-panel" aria-label="Выбор места доставки">
      <h2>Куда доставить</h2>
      <p className="location-status" role="status">{descriptions[location.status]}</p>
      <button type="button" className="location-detect" onClick={location.retry} disabled={location.status === 'detecting'}>
        <LocateFixed size={16} aria-hidden />Определить автоматически
      </button>
      <label className="location-search">
        <Search size={17} aria-hidden />
        <input ref={search} type="search" autoFocus autoComplete="off" spellCheck={false} aria-label="Поиск города"
          placeholder="Поиск города" aria-controls={resultsId} value={query} onKeyDown={navigateResults}
          onChange={event => { setQuery(event.target.value); if (options.current) options.current.scrollTop = 0; }} />
      </label>
      <ul ref={options} id={resultsId} className="location-options" aria-label="Города доставки" onKeyDown={navigateResults}>
        {cities.map(({ id, name, region }) => <li key={id}><button type="button" aria-pressed={location.city === id}
          onClick={() => choose(id)}>
          <span>{name}{(query.trim() || id === pinned?.id) && region && region !== name && <small>{region}</small>}</span>
          {location.city === id && <Check size={16} aria-hidden />}
        </button></li>)}
      </ul>
      <p className="location-empty" aria-live="polite">{!cities.length && 'Город не найден. Попробуйте другое название.'}</p>
      <p className="location-source">Города — <a href="https://github.com/hflabs/city" target="_blank" rel="noreferrer">HFLabs и DaData</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer" lang="en">CC BY-SA 4.0</a></p>
    </section>}
  </div>;
}
