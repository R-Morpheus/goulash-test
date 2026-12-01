import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { BookmarkPlus, CalendarDays, Check, Columns3, ExternalLink, LoaderCircle, MapPin, RotateCcw, Search, SearchX, Truck } from 'lucide-react';
import { searchCatalogPage } from './api';
import { rememberSearch } from './recentSearches';
import { CompareDialog, OfferDialog } from './Dialogs';
import { cityOptions, cityLabel, resolveDestination, formatDate, rub, supplierName, unitLabel, units } from './types';
import type { Entry, Unit } from './types';
import { Reputation } from './Reputation';
import { SelectMenu } from './SelectMenu';
import type { PurchaseContext } from './purchaseApi';

interface Filters {
  q: string;
  destination: string | null;
  quantity: string;
  unit: Unit | '';
  category: string;
}

const initial: Filters = { q: 'какао', destination: null, quantity: '10', unit: 'kg', category: '' };
const allProducts: Filters = { q: '', destination: '', quantity: '', unit: '', category: '' };
const examples: { label: string; filters: Filters }[] = [
  { label: 'Питьевая вода', filters: { ...initial, q: 'вода', quantity: '20', unit: 'l' } },
  { label: 'Молоко', filters: { ...initial, q: 'молоко', unit: 'l' } },
  { label: 'Яйца', filters: { ...initial, q: 'яйца', quantity: '30', unit: 'pcs' } },
  { label: 'Какао-порошок', filters: initial },
  { label: 'Белый кунжут', filters: { ...initial, q: 'кунжут белый', quantity: '2' } },
  { label: 'Ваниль', filters: { ...initial, q: 'ваниль', quantity: '2', unit: 'pack-50g' } },
  { label: 'Все продукты', filters: allProducts },
];

function readFilters(): Filters {
  const params = new URLSearchParams(window.location.search);
  if (!['q', 'destination', 'quantity', 'unit', 'offerUnit', 'category'].some(key => params.has(key))) {
    return initial;
  }
  const destination = resolveDestination(params.get('destination') ?? '');
  const quantity = params.get('quantity') ?? '';
  const hasCriteria = ['q', 'quantity', 'unit', 'offerUnit', 'category'].some(key => params.get(key)?.trim());
  return {
    q: (params.get('q') ?? '').slice(0, 160),
    destination: !params.has('destination') && hasCriteria ? null : destination,
    quantity: /^\d+$/.test(quantity) && Number(quantity) >= 1 && Number(quantity) <= 1_000_000 ? String(Number(quantity)) : '',
    unit: units.find(item => item.value === (params.get('offerUnit') ?? params.get('unit')))?.value ?? (quantity ? 'kg' : ''),
    category: params.get('category') === 'bakery-ingredients' ? 'bakery-ingredients' : '',
  };
}

function queryString(filters: Filters) {
  // Keep q even when blank so a shared full-catalog URL differs from the opening example.
  const params = new URLSearchParams({ q: filters.q.trim() });
  // Missing destination follows the header. An empty destination explicitly searches everywhere.
  if (filters.destination !== null && (filters.destination || filters.q || filters.quantity || filters.unit || filters.category)) {
    params.set('destination', filters.destination);
  }
  if (filters.category) params.set('category', filters.category);
  if (filters.unit) params.set('offerUnit', filters.unit);
  if (filters.quantity && filters.unit) {
    params.set('quantity', filters.quantity);
    params.set('unit', filters.unit);
  }
  return params.toString();
}

function OfferCard({ entry, checked, limitReached, onToggle, onDetails, onSave }: {
  entry: Entry; checked: boolean; limitReached: boolean; onToggle: () => void; onDetails: () => void; onSave: () => void;
}) {
  const { offer, supplier } = entry;
  const name = supplierName(entry);
  const firstTier = offer.prices.reduce<(typeof offer.prices)[number] | undefined>(
    (first, tier) => !first || tier.minQuantity < first.minQuantity ? tier : first, undefined,
  );
  const unit = unitLabel(offer.unit);
  const quote = offer.quote;
  const reference = !quote && !offer.quoteReason && firstTier;
  const amount = quote ? rub(quote.totalKopecks) : reference ? rub(reference.unitPriceKopecks) : 'Уточнить цену';
  const initials = name.replace(/^Компания\s+|[«»]/g, '').trim().slice(0, 1).toLocaleUpperCase('ru');
  return (
    <article className={`offer-card${checked ? ' is-selected' : ''}`}>
      <div className="card-top">
        <div className="supplier-identity">
          <span className="supplier-mark" data-supplier={offer.supplierId} aria-hidden="true">{initials}</span>
          <a className="supplier-name" href={'#supplier/' + encodeURIComponent(offer.supplierId)}>{name}</a>
        </div>
        <label className="compare-check" title={limitReached && !checked ? 'Можно сравнить до десяти поставщиков' : undefined}>
          <input type="checkbox" checked={checked} disabled={limitReached && !checked} onChange={onToggle}
            aria-label={`В сравнение: ${name}, ${offer.name}`} />
          <span>В сравнение</span>
        </label>
      </div>
      <h3 className="offer-name">{offer.name}</h3>
      <div className="price-block">
        <span className="price-label">{quote ? `За ${quote.quantity} ${unit} · без доставки` : reference ? `Цена за ${unit}` : 'Стоимость партии'}</span>
        <strong className={`offer-price${!quote && !reference ? ' is-unknown' : ''}`}>{amount}</strong>
        {quote && <span className="unit-price">{rub(quote.unitPriceKopecks)} / {unit}</span>}
        {reference && <span className="unit-price">при заказе от {reference.minQuantity} {unit}</span>}
        {offer.quoteReason && <span className="quote-reason">{offer.quoteReason}</span>}
      </div>
      <div className="card-supplier-facts">
        <span className="warehouse-line"><MapPin size={15} aria-hidden />{supplier?.profile?.warehouseCity ? 'Склад · ' + cityLabel(supplier.profile.warehouseCity) : 'Склад уточняется'}</span>
        <Reputation supplier={supplier} />
      </div>
      <div className="delivery-line"><Truck size={16} aria-hidden />
        {offer.delivery ? 'Доставка · ' + cityLabel(offer.delivery.toCity) + ' · ≈ ' + rub(offer.delivery.costKopecks) + ' · ' + offer.delivery.minDays + '–' + offer.delivery.maxDays + ' дн.'
          : supplier?.deliveryScope === 'RU' ? 'Доставка по России' : 'Доставку нужно уточнить'}
      </div>
      <div className="card-footer">
        <div className="source-meta">
          {supplier?.profile?.demo ? <span className="demo-label">Демо</span> : <>
            <a className="offer-source" href={offer.sourceUrl} target="_blank" rel="noreferrer">Источник <ExternalLink size={13} aria-hidden="true" /></a>
            <span className="checked-date"><CalendarDays size={13} aria-hidden="true" /> Проверено {formatDate(offer.checkedAt)}</span>
          </>}
        </div>
        <div className="card-actions">
          <button type="button" className="details-button" onClick={onDetails}>Подробнее</button>
          <button type="button" className="details-button save-offer-button" onClick={onSave} aria-label="Добавить в закупку">
            <BookmarkPlus size={16} aria-hidden />В закупку
          </button>
        </div>
      </div>
    </article>
  );
}

type Props = { preferredCity: string; cityChange: number; onSelectionCountChange: (count: number) => void; compareRequest: number; onSave: (entry: Entry, context: PurchaseContext) => void };
const pageSize = 40;
type Loaded = { key: string; entries: Entry[]; nextOffset?: number; failed?: boolean; paging?: 'loading' | 'failed' };

export default function Catalog({ preferredCity, cityChange, onSelectionCountChange, compareRequest, onSave }: Props) {
  const [applied, setApplied] = useState(readFilters);
  const [draft, setDraft] = useState(applied);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [detailId, setDetailId] = useState('');
  const [comparing, setComparing] = useState(false);
  const lastCityChange = useRef(cityChange);
  const previousRequest = useRef(compareRequest);
  const pendingPage = useRef<AbortController | null>(null);
  const destination = applied.destination ?? preferredCity;
  const query = queryString({ ...applied, destination });
  const urlQuery = queryString(applied);

  useEffect(() => {
    if (lastCityChange.current === cityChange) return;
    lastCityChange.current = cityChange;
    setApplied(current => ({ ...current, destination: preferredCity }));
    setDraft(current => ({ ...current, destination: preferredCity }));
  }, [cityChange, preferredCity]);

  useEffect(() => {
    function restore() {
      const restored = readFilters();
      if (queryString(restored) === urlQuery) return;
      setDraft(restored);
      setApplied(restored);
      setSelected([]);
      setDetailId('');
      setComparing(false);
    }
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [urlQuery]);

  useEffect(() => {
    const request = new AbortController();
    setLoaded(null);
    searchCatalogPage(query, request.signal, pageSize).then(page => {
      if (!request.signal.aborted) setLoaded({ key: query, ...page });
    }).catch(() => {
      if (!request.signal.aborted) setLoaded({ key: query, entries: [], failed: true });
    });
    return () => {
      request.abort();
      pendingPage.current?.abort();
      pendingPage.current = null;
    };
  }, [query, attempt]);

  useEffect(() => { onSelectionCountChange(selected.length); }, [onSelectionCountChange, selected.length]);
  useEffect(() => {
    if (previousRequest.current !== compareRequest && selected.length >= 2) setComparing(true);
    previousRequest.current = compareRequest;
  }, [compareRequest, selected.length]);

  function apply(next: Filters, reset = false) {
    const filters = { ...next, q: next.q.trim(), quantity: next.quantity ? String(Number(next.quantity)) : '' };
    if (!reset && Object.values(filters).some(Boolean)) {
      rememberSearch(queryString({ ...filters, destination: filters.destination ?? preferredCity }));
    }
    const nextQuery = queryString(filters);
    if (nextQuery !== urlQuery || reset) {
      const url = new URL(window.location.href);
      url.search = nextQuery;
      if (nextQuery !== urlQuery) window.history.pushState(null, '', url);
      else if (url.href !== window.location.href) window.history.replaceState(null, '', url);
      setSelected([]);
      setComparing(false);
      setDetailId('');
    }
    if (nextQuery === urlQuery && (loaded?.failed || reset)) setAttempt(n => n + 1);
    setDraft(filters);
    setApplied(filters);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    apply(draft);
  }

  function save(entry: Entry) {
    setDetailId('');
    onSave(entry, {
      query: applied.q.trim(),
      destination,
      ...(applied.quantity ? { quantity: Number(applied.quantity), unit: applied.unit } : {}),
    });
  }

  const result = loaded?.key === query ? loaded : null;
  const entries = result?.entries ?? [];
  const detail = entries.find(entry => entry.offer.id === detailId);
  const compared = selected.flatMap(id => entries.filter(item => item.offer.id === id));
  const supplierIds = new Set<string>();
  const distinctOffers = entries.filter(({ offer }) => {
    if (supplierIds.has(offer.supplierId)) return false;
    supplierIds.add(offer.supplierId);
    return true;
  });

  async function loadMore() {
    if (!result?.nextOffset || pendingPage.current) return;
    const offset = result.nextOffset;
    const request = new AbortController();
    pendingPage.current = request;
    setLoaded({ ...result, paging: 'loading' });
    try {
      const page = await searchCatalogPage(query, request.signal, pageSize, offset);
      if (request.signal.aborted) return;
      setLoaded(current => {
        if (current?.key !== query || current.nextOffset !== offset) return current;
        const seen = new Set(current.entries.map(entry => entry.offer.id));
        const fresh = page.entries.filter(entry => !seen.has(entry.offer.id));
        return { key: query, entries: [...current.entries, ...fresh], nextOffset: page.nextOffset };
      });
    } catch {
      if (!request.signal.aborted) setLoaded(current => current?.key === query ? { ...current, paging: 'failed' } : current);
    } finally {
      if (pendingPage.current === request) pendingPage.current = null;
    }
  }

  function toggle(entry: Entry) {
    setSelected(current => {
      if (current.includes(entry.offer.id)) return current.filter(id => id !== entry.offer.id);
      const previous = entries.find(item => item.offer.supplierId === entry.offer.supplierId && current.includes(item.offer.id));
      if (previous) return current.map(id => id === previous.offer.id ? entry.offer.id : id);
      return current.length < 10 ? [...current, entry.offer.id] : current;
    });
  }

  return (
    <div className="catalog" id="catalog">
      <section className="search-panel" aria-label="Поиск по каталогу">
        <form className="search-form" onSubmit={submit} role="search">
          <label className="search-field query-field">
            <span>Что закупаем</span>
            <span className="field-control"><Search size={17} aria-hidden="true" />
              <input type="search" value={draft.q} maxLength={160} placeholder="Товар или ингредиент"
                onChange={e => setDraft({ ...draft, q: e.target.value, category: '' })} /></span>
          </label>
          <div className="search-field city-field"><span>Куда доставить</span>
            <SelectMenu label="Куда доставить" value={draft.destination ?? preferredCity} options={cityOptions(draft.destination, preferredCity)}
              onChange={destination => setDraft({ ...draft, destination })} />
          </div>
          <label className="search-field volume-field">
            <span>Объём</span><span className="field-control">
              <input type="number" min="1" max="1000000" step="1" placeholder="Любой" value={draft.quantity}
                onChange={e => setDraft({ ...draft, quantity: e.target.value, unit: draft.unit || (e.target.value ? 'kg' : '') })} /></span>
          </label>
          <div className="search-field unit-field"><span>Единица</span>
            <SelectMenu label="Единица" value={draft.unit} options={[{ value: '', label: 'Все единицы' }, ...units]}
              onChange={unit => setDraft({ ...draft, unit: unit as Filters['unit'], quantity: unit ? draft.quantity : '' })} />
          </div>
          <div className="search-actions">
            <button type="submit" className="search-submit"><Search size={17} aria-hidden />Найти</button>
            <button type="button" className="details-button search-reset" onClick={() => apply(allProducts, true)}>
              <RotateCcw size={16} aria-hidden />Сбросить
            </button>
          </div>
        </form>
        <div className="presets" role="group" aria-label="Примеры закупок">
          <span className="presets-label">Быстрый поиск</span>
          {examples.map(example => <button key={example.label} type="button" className="preset-button"
            aria-pressed={query === queryString({ ...example.filters, destination: example.filters.destination ?? preferredCity })}
            onClick={() => apply(example.filters)}>{example.label}</button>)}
        </div>
      </section>
      <section className="results-section" aria-labelledby="results-title" aria-busy={!result}>
        <div className="results-toolbar">
          <div className="results-heading"><h2 id="results-title">Предложения</h2>
            {result && !result.failed && <span className="result-count" aria-label={`Показано: ${entries.length}`}>{entries.length}{result.nextOffset ? '+' : ''}</span>}
          </div>
          <div className="results-actions">
          {selected.length === 0 && distinctOffers.length >= 10 && <button className="details-button" type="button" onClick={() => {
            setSelected(distinctOffers.slice(0, 10).map(item => item.offer.id));
            setComparing(true);
          }}>Сравнить 10 поставщиков</button>}
          <button type="button" className="compare-button" disabled={selected.length < 2}
            onClick={() => setComparing(true)} title={selected.length < 2 ? 'Отметьте от двух до десяти поставщиков' : undefined}>
            <Columns3 size={17} aria-hidden="true" />Сравнить{selected.length > 0 && ` (${selected.length})`}
          </button></div>
        </div>
        <span className="sr-only" role="status">{!result ? 'Идёт поиск' : result.failed ? 'Ошибка загрузки' : `Показано предложений: ${entries.length}`}</span>
        {!result ? (
          <div className="catalog-state"><LoaderCircle size={26} aria-hidden="true" /><p>Ищем предложения…</p></div>
        ) : result.failed ? (
          <div className="catalog-state"><SearchX size={28} aria-hidden="true" /><h3>Не удалось загрузить каталог</h3>
            <button type="button" className="details-button" onClick={() => setAttempt(n => n + 1)}>Повторить поиск</button></div>
        ) : entries.length ? (
          <div className="offers-grid">{entries.map(entry =>
            <OfferCard key={entry.offer.id} entry={entry} checked={selected.includes(entry.offer.id)} limitReached={selected.length >= 10 && !compared.some(item => item.offer.supplierId === entry.offer.supplierId)}
              onToggle={() => toggle(entry)} onDetails={() => setDetailId(entry.offer.id)} onSave={() => save(entry)} />)}</div>
        ) : (
          <div className="catalog-state"><SearchX size={28} aria-hidden="true" /><h3>Предложений не найдено</h3>
            <p>Попробуйте другое название товара или посмотрите предложения по всем направлениям.</p>
            <button type="button" className="details-button" onClick={() => apply(allProducts)}>Все продукты</button></div>
        )}
        {result?.nextOffset && <div className="catalog-pagination">
          {result.paging === 'failed' && <p role="alert">Не удалось загрузить следующую страницу.</p>}
          <button type="button" className="details-button" disabled={result.paging === 'loading'} onClick={loadMore}>
            {result.paging === 'loading' ? 'Загружаем…' : result.paging === 'failed' ? 'Повторить загрузку' : 'Показать ещё'}
          </button>
        </div>}
        {selected.length === 10 && <p className="selection-limit" role="status"><Check size={15} aria-hidden="true" /> Выбраны 10 поставщиков. Их можно заменить в таблице сравнения.</p>}
      </section>
      {detail && <OfferDialog entry={detail} onClose={() => setDetailId('')} onSave={() => save(detail)} />}
      {comparing && compared.length >= 2 && <CompareDialog entries={compared} alternatives={entries}
        onAdd={next => toggle(next)}
        onReplace={(oldId, next) => setSelected(current => current.map(id => id === oldId ? next.offer.id : id))}
        onClose={() => setComparing(false)} />}
    </div>
  );
}
