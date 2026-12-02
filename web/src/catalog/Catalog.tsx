import { useEffect, useMemo, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import { Check, Columns3, LayoutGrid, List, LoaderCircle, RotateCcw, Search, SearchX } from 'lucide-react';
import { useCatalogResults } from './useCatalogResults';
import { readResultPreferences, ResultControls } from './ResultControls';
import { rememberSearch } from './recentSearches';
import { Recommendations } from './Recommendations';
import { useRecommendations } from './useRecommendations';
import type { ComparisonSelection } from './comparisonSelection';
import { ComparisonPage } from '../offers/ComparisonPage';
import { CompareDialog } from '../offers/CompareDialog';
import { OfferDialog } from '../offers/OfferDialog';
import { DestinationFilter } from '../location/DestinationFilter';
import { units, type Entry, type SearchContext } from '../offers/model';
import { SelectMenu } from '../ui/SelectMenu';
import { allProducts, examples, queryString, readFilters, type Filters } from './filters';
import { OfferCard } from './OfferCard';
import { CatalogTransition } from './CatalogTransition';

type CatalogView = 'grid' | 'list';
const viewKey = 'goulash.catalog-view';

function savedView(): CatalogView {
  try { return localStorage.getItem(viewKey) === 'list' ? 'list' : 'grid'; }
  catch { return 'grid'; }
}

type Props = {
  preferredCity: string;
  cityChange: number;
  comparisonPage: boolean;
  selection: ComparisonSelection;
  onSelectionChange: Dispatch<SetStateAction<ComparisonSelection>>;
  onSave: (entry: Entry, context: SearchContext) => void;
};
export default function Catalog({ preferredCity, cityChange, comparisonPage, selection, onSelectionChange, onSave }: Props) {
  const [applied, setApplied] = useState(() => readFilters(window.location.search || (selection.ids.length ? selection.query : '')));
  const [draft, setDraft] = useState(applied);
  const selected = selection.ids;
  const [view, setView] = useState(savedView);
  const [preferences, setPreferences] = useState(readResultPreferences);
  const [openOffer, setOpenOffer] = useState<{ query: string; entry: Entry } | null>(null);
  const [comparing, setComparing] = useState(false);
  const lastCityChange = useRef(cityChange);
  const destination = applied.destination ?? preferredCity;
  const query = queryString({ ...applied, destination });
  const urlQuery = queryString(applied);
  const { result, displayed, visibleEntries, hasMore, loadMore, retry } = useCatalogResults(query, preferences);
  const recommendationQuery = applied.q.trim() || applied.category ? query : null;
  const recommendations = useRecommendations(recommendationQuery, !comparisonPage);
  const knownOffers = useMemo(() => {
    const byId = new Map<string, Entry>();
    for (const entry of recommendations.items) byId.set(entry.offer.id, entry);
    for (const entry of result?.entries ?? []) byId.set(entry.offer.id, entry);
    return byId;
  }, [result?.entries, recommendations.items]);

  useEffect(() => {
    // Restore the search behind an existing comparison when opening a bare bookmark.
    if (!window.location.search && selected.length && queryString(readFilters()) !== urlQuery) {
      const url = new URL(window.location.href);
      url.search = urlQuery;
      window.history.replaceState(null, '', url);
    }
  }, [selected.length, urlQuery]);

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
      onSelectionChange({ query: queryString(restored), ids: [] });
      setOpenOffer(null);
      setComparing(false);
    }
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [urlQuery, onSelectionChange]);

  function setSelected(update: SetStateAction<string[]>) {
    onSelectionChange(current => ({ query: urlQuery, ids: typeof update === 'function' ? update(current.ids) : update }));
  }

  useEffect(() => {
    if (!result || result.failed || !selected.length) return;
    if (selected.every(id => knownOffers.has(id))) return;
    if (result.nextOffset) {
      if (!result.paging) void loadMore();
    } else {
      // The server completed this search. Only now can a withdrawn offer be removed.
      onSelectionChange(current => ({ ...current, ids: current.ids.filter(id => knownOffers.has(id)) }));
    }
  }, [result, selected, loadMore, onSelectionChange, knownOffers]);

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
      setOpenOffer(null);
    }
    if (nextQuery === urlQuery && (result?.failed || reset)) retry();
    setDraft(filters);
    setApplied(filters);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    apply(draft);
  }

  const purchaseContext = {
    query: applied.q.trim(),
    destination,
    ...(applied.quantity ? { quantity: Number(applied.quantity), unit: applied.unit } : {}),
  };

  function save(entry: Entry) {
    setOpenOffer(null);
    onSave(entry, purchaseContext);
  }

  const entries = result?.entries ?? [];
  const detail = openOffer?.query === query ? openOffer.entry : null;
  const recommendedOffers = new Set(recommendations.items.map(entry => entry.offer.id));
  const openDetails = (entry: Entry) => setOpenOffer({ query, entry });
  const compared = selected.flatMap(id => {
    const entry = knownOffers.get(id);
    return entry ? [entry] : [];
  });
  const selectedSuppliers = new Set(compared.map(item => item.offer.supplierId));
  function compareDisabledReason(entry: Entry) {
    if (selected.includes(entry.offer.id)) return;
    if (compared.length !== selected.length) return 'Загружаем выбранных поставщиков';
    if (selected.length >= 10 && !selectedSuppliers.has(entry.offer.supplierId)) return 'Можно сравнить до десяти поставщиков';
  }
  const supplierIds = new Set<string>();
  const distinctOffers = visibleEntries.filter(({ offer }) => {
    if (supplierIds.has(offer.supplierId)) return false;
    supplierIds.add(offer.supplierId);
    return true;
  });

  function changeView(next: CatalogView) {
    setView(next);
    try { localStorage.setItem(viewKey, next); } catch { /* The view still applies to this page. */ }
  }

  function toggle(entry: Entry) {
    setSelected(current => {
      if (current.includes(entry.offer.id)) return current.filter(id => id !== entry.offer.id);
      const previous = current.find(id => knownOffers.get(id)?.offer.supplierId === entry.offer.supplierId);
      if (previous) return current.map(id => id === previous ? entry.offer.id : id);
      return current.length < 10 ? [...current, entry.offer.id] : current;
    });
  }

  const table = {
    purchaseContext,
    entries: compared,
    alternatives: entries,
    onAdd: toggle,
    onRemove: (offerId: string) => setSelected(current => current.filter(id => id !== offerId)),
    onReplace: (oldId: string, next: Entry) => setSelected(current => current.map(id => id === oldId ? next.offer.id : id)),
  };

  if (comparisonPage) {
    const failed = result?.failed || result?.paging === 'failed';
    const state = !selected.length ? 'empty' : compared.length === selected.length ? 'ready' : failed ? 'failed' : 'loading';
    return <ComparisonPage {...table} state={state} retry={result?.paging === 'failed' ? () => void loadMore() : retry} />;
  }

  return (
    <div className="catalog">
      <section className="search-panel" aria-label="Поиск по каталогу">
        <form className="search-form" onSubmit={submit} role="search">
          <label className="search-field query-field">
            <span>Что закупаем</span>
            <span className="field-control"><Search size={17} aria-hidden="true" />
              <input type="search" value={draft.q} maxLength={160} placeholder="Товар или ингредиент"
                onChange={e => setDraft({ ...draft, q: e.target.value, category: '' })} /></span>
          </label>
          <div className="search-field city-field"><span>Куда доставить</span>
            <DestinationFilter value={draft.destination ?? preferredCity} preferredCity={preferredCity}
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
      <CatalogTransition pending={!result || (!!recommendationQuery && entries.length > 0 && recommendations.loading)} label={recommendationQuery ? 'Подбираем поставщиков…' : 'Обновляем каталог…'}>
        {recommendationQuery && entries.length > 0 ? <Recommendations selection={recommendations} selected={selected}
          compareDisabledReason={compareDisabledReason} onToggle={toggle} onSave={save} onDetails={openDetails} /> : null}
      </CatalogTransition>
      <section className="results-section" aria-labelledby="results-title" aria-busy={!result}>
        <div className="results-toolbar">
          <div className="results-heading"><h2 id="results-title">Предложения</h2>
            {displayed && !displayed.failed && <span className="result-count" aria-label={`Показано: ${visibleEntries.length}`}>{visibleEntries.length}{hasMore ? '+' : ''}</span>}
          </div>
          <div className="catalog-view" role="group" aria-label="Вид предложений">
            <button type="button" aria-label="Карточки" title="Карточки" aria-pressed={view === 'grid'} onClick={() => changeView('grid')}>
              <LayoutGrid size={17} aria-hidden />
            </button>
            <button type="button" aria-label="Список" title="Компактный список" aria-pressed={view === 'list'} onClick={() => changeView('list')}>
              <List size={18} aria-hidden />
            </button>
          </div>
          <div className="results-actions">
            {selected.length === 0 && distinctOffers.length >= 10 && <button className="details-button quick-compare" type="button" disabled={!result} onClick={() => {
              setSelected(distinctOffers.slice(0, 10).map(item => item.offer.id));
              setComparing(true);
            }}><Columns3 size={17} aria-hidden />Сравнить 10 поставщиков</button>}
            <button type="button" className="compare-button" disabled={!result || selected.length < 2}
              onClick={() => setComparing(true)} title={selected.length < 2 ? 'Отметьте от двух до десяти поставщиков' : undefined}>
              <Columns3 size={17} aria-hidden="true" />Сравнить{selected.length > 0 && ` (${selected.length})`}
            </button>
          </div>
        </div>
        <ResultControls value={preferences} onChange={setPreferences} />
        <span className="sr-only" role="status">{!result ? 'Идёт поиск' : result.failed ? 'Ошибка загрузки' : `Показано предложений: ${visibleEntries.length}`}</span>
        <CatalogTransition pending={!result} label="Обновляем предложения…">
          {!result ? (
            <div className="catalog-state"><LoaderCircle size={26} aria-hidden="true" /><p>Ищем предложения…</p></div>
          ) : result.failed ? (
            <div className="catalog-state"><SearchX size={28} aria-hidden="true" /><h3>Не удалось загрузить каталог</h3>
              <button type="button" className="details-button" onClick={retry}>Повторить поиск</button></div>
          ) : visibleEntries.length ? (
            <div className="offers-grid" data-view={view}>{visibleEntries.map(entry =>
              <OfferCard key={entry.offer.id} entry={entry} checked={selected.includes(entry.offer.id)} compareDisabledReason={compareDisabledReason(entry)}
                recommended={recommendedOffers.has(entry.offer.id)} showPriceDate={preferences.sort === 'recent'}
                onToggle={() => toggle(entry)} onDetails={() => openDetails(entry)} onSave={() => save(entry)} />)}</div>
          ) : (
            <div className="catalog-state"><SearchX size={28} aria-hidden="true" /><h3>Предложений не найдено</h3>
              <p>Попробуйте другое название товара или посмотрите предложения по всем направлениям.</p>
              <button type="button" className="details-button" onClick={() => apply(allProducts)}>Все продукты</button></div>
          )}
          {result && hasMore && <div className="catalog-pagination">
            {result.paging === 'failed' && <p role="alert">Не удалось загрузить следующую страницу.</p>}
            <button type="button" className="details-button" disabled={result.paging === 'loading'} onClick={() => void loadMore(true)}>
              {result.paging === 'loading' ? 'Загружаем…' : result.paging === 'failed' ? 'Повторить загрузку' : 'Показать ещё'}
            </button>
          </div>}
        </CatalogTransition>
        {selected.length === 10 && <p className="selection-limit" role="status"><Check size={15} aria-hidden="true" /> Выбраны 10 поставщиков. Их можно заменить в таблице сравнения.</p>}
      </section>
      {detail && <OfferDialog entry={detail} onClose={() => setOpenOffer(null)} onSave={() => save(detail)} />}
      {comparing && result && !result.failed && <CompareDialog {...table} onClose={() => setComparing(false)} />}
    </div>
  );
}
