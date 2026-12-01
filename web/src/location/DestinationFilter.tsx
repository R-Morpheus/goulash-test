import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { deliveryCityLabel, findDeliveryCities } from './cityDirectory';
import { cityLabel, cityOptions } from './destinations';
import './city-filter.css';

export function DestinationFilter({ value, preferredCity, onChange }: {
  value: string; preferredCity: string; onChange: (city: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  const listId = useId();
  const base = cityOptions(value, preferredCity);
  const term = open ? query.trim().toLocaleLowerCase('ru') : '';
  const options = !term ? base : [
    ...base.filter(item => (item.value === '' || item.value === 'RU') &&
      (item.label.toLocaleLowerCase('ru').includes(term) || item.value.toLowerCase() === term)),
    ...findDeliveryCities(query).map(city => ({ value: city.id, label: deliveryCityLabel(city) })),
  ];

  function start(text = '') {
    setQuery(text);
    setActive(text ? 0 : Math.max(0, base.findIndex(item => item.value === value)));
    setOpen(true);
  }
  function close(focus = false) {
    restoreFocus.current = focus;
    setOpen(false);
  }
  function choose(index: number) {
    const item = options[index];
    if (!item) return;
    onChange(item.value);
    close(true);
  }
  useLayoutEffect(() => {
    if (!open && restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus({ preventScroll: true });
    }
  }, [open]);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    const viewport = window.visualViewport;
    function place() {
      if (!popup.current || !root.current) return;
      const rect = root.current.getBoundingClientRect();
      const top = viewport?.offsetTop ?? 0;
      const above = rect.top - top - 8;
      const below = top + (viewport?.height ?? window.innerHeight) - rect.bottom - 8;
      const upwards = below < Math.min(popup.current.scrollHeight, 248) && above > below;
      popup.current.dataset.above = String(upwards);
      popup.current.style.maxHeight = Math.max(44, Math.min(248, upwards ? above : below)) + 'px';
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    viewport?.addEventListener('resize', place);
    viewport?.addEventListener('scroll', place);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      viewport?.removeEventListener('resize', place);
      viewport?.removeEventListener('scroll', place);
    };
  }, [open, options.length]);
  useLayoutEffect(() => {
    if (!open || !popup.current) return;
    const option = popup.current.querySelector<HTMLElement>('[data-active=true]');
    if (option) {
      const list = popup.current;
      if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
      else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight) {
        list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight;
      }
    }
  }, [open, active, query]);

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
    switch (event.key) {
      case 'ArrowDown': event.preventDefault(); setActive(Math.min(active + 1, Math.max(0, options.length - 1))); break;
      case 'ArrowUp': event.preventDefault(); setActive(Math.max(0, active - 1)); break;
      case 'Enter': event.preventDefault(); choose(active); break;
      case 'Escape': event.preventDefault(); event.stopPropagation(); close(true); break;
    }
  }
  return <div ref={root} className="select-menu city-filter" onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close();
  }}>
    {open ? <span className="field-control"><Search aria-hidden />
      <input type="text" role="combobox" aria-label="Куда доставить" aria-autocomplete="list" aria-expanded="true"
        aria-controls={listId} aria-activedescendant={options[active] ? `${listId}-${active}` : undefined}
        autoFocus autoComplete="off" spellCheck={false} placeholder="Поиск города" value={query} onKeyDown={navigate}
        onChange={event => { setQuery(event.target.value); setActive(0); }} />
    </span> : <button ref={trigger} type="button" role="combobox" aria-label="Куда доставить" aria-expanded="false" aria-haspopup="listbox"
      onClick={() => start()} onKeyDown={event => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); start(); }
        else if (event.key.length === 1 && event.key !== ' ') { event.preventDefault(); start(event.key); }
      }}>
      <span>{cityLabel(value)}</span><ChevronDown size={16} aria-hidden />
    </button>}
    {open && <div ref={popup} className="select-popup city-filter-popup">
      <div id={listId} role="listbox" aria-label="Города доставки">
        {options.map((item, index) => <div key={item.value} role="option" id={`${listId}-${index}`} aria-selected={value === item.value}
          data-active={index === active} onMouseDown={event => event.preventDefault()} onClick={() => choose(index)}>
          {item.label}{item.value === value && <Check size={16} aria-hidden />}
        </div>)}
      </div>
      {!options.length && <p className="city-filter-empty" role="status">Город не найден</p>}
    </div>}
  </div>;
}
