import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BookOpen, ChartNoAxesColumn, CirclePlay, CookingPot, FolderOpen, LayoutGrid } from 'lucide-react';
import '@fontsource-variable/inter/wght.css';
import './styles.css';
import Catalog from './Catalog';
import { CatalogTour } from './CatalogTour';
import { catalogTourSteps } from './catalogTourSteps';
import { DeliveryLocation, useDeliveryLocation } from './DeliveryLocation';
import { Footer } from './Footer';
import { SupplierPage } from './SupplierPage';
import { Purchases, SavePurchaseDialog } from './Purchases';
import type { PurchaseContext } from './purchaseApi';
import type { Entry } from './types';

function isPurchaseRoute(hash: string) {
  return hash === '#purchases' || hash.startsWith('#purchases/');
}

const tourStorageKey = 'goulash.catalog-tour.v1';

function App() {
  const [selected, setSelected] = useState(0);
  const [compareRequest, setCompareRequest] = useState(0);
  const [routeCity, setRouteCity] = useState(() => new URLSearchParams(window.location.search).get('destination'));

  const [hash, setHash] = useState(() => window.location.hash);
  const [saving, setSaving] = useState<{ entry: Entry; context: PurchaseContext } | null>(null);
  const inPurchases = isPurchaseRoute(hash);
  const supplierId = hash.startsWith('#supplier/') ? hash.slice('#supplier/'.length) : '';
  const inCatalog = !inPurchases && !supplierId;
  const [tourRequested, setTourRequested] = useState(() => {
    try { return localStorage.getItem(tourStorageKey) !== 'seen'; } catch { return true; }
  });
  const showTour = inCatalog && tourRequested;
  const location = useDeliveryLocation(!showTour);
  const { city, source, revision } = location.selection;
  const manualRevision = source === 'manual' || source === 'storage' ? revision : 0;
  const [openedCatalog, setOpenedCatalog] = useState(inCatalog);
  const purchaseId = inPurchases ? hash.slice('#purchases/'.length) || null : null;

  useEffect(() => {
    function navigate() {
      if (window.location.hash === '#account') {
        const url = new URL(window.location.href);
        url.hash = 'catalog';
        window.history.replaceState(null, '', url);
      }
      setHash(window.location.hash);
      setRouteCity(new URLSearchParams(window.location.search).get('destination'));
      setSaving(null);
      if (isPurchaseRoute(window.location.hash) || window.location.hash.startsWith('#supplier/')) window.scrollTo(0, 0);
      else setOpenedCatalog(true);
    }
    if (window.location.hash === '#account') navigate();
    window.addEventListener('hashchange', navigate);
    window.addEventListener('popstate', navigate);
    return () => {
      window.removeEventListener('hashchange', navigate);
      window.removeEventListener('popstate', navigate);
    };
  }, []);

  useEffect(() => {
    if (!manualRevision) return;
    if (window.location.search) {
      const url = new URL(window.location.href);
      url.searchParams.set('destination', city);
      window.history.replaceState(null, '', url);
    }
    setRouteCity(city);
  }, [manualRevision, city]);

  function openPurchase(id: string | null) {
    setSaving(null);
    window.location.hash = id ? 'purchases/' + encodeURIComponent(id) : 'purchases';
  }

  function closeTour() {
    setTourRequested(false);
    try { localStorage.setItem(tourStorageKey, 'seen'); } catch { /* The guide stays closed for this visit. */ }
  }

  return (
    <>
      <a className="skip-link" href="#workspace" onClick={event => {
        event.preventDefault();
        document.getElementById('workspace')?.focus();
      }}>Перейти к содержимому</a>
      <header className="site-header">
        <div className="page-width header-inner">
          <a className="brand" href="/" aria-label="Goulash, главная">
            <span className="brand-symbol"><CookingPot size={23} strokeWidth={2.2} aria-hidden /></span>
            <span>goulash<span className="brand-period">.</span></span>
          </a>
          <nav className="top-nav" aria-label="Рабочее пространство">
            <a className={(inCatalog || supplierId) ? 'nav-active' : undefined} href="#catalog" aria-current={inCatalog ? 'page' : undefined}><LayoutGrid size={16} aria-hidden />Каталог</a>
            <a className={inPurchases ? "nav-active" : undefined} href="#purchases" aria-current={inPurchases ? "page" : undefined}>
              <FolderOpen size={16} aria-hidden />Мои закупки
            </a>
            {inCatalog && <button type="button" disabled={selected < 2}
              title={selected < 2 ? 'Отметьте хотя бы два предложения' : 'Открыть сравнение выбранных предложений'}
              onClick={() => setCompareRequest(n => n + 1)}>
              <ChartNoAxesColumn size={17} aria-hidden />Сравнение{selected > 0 && <span className="nav-count">{selected}</span>}
            </button>}
          </nav>
          <DeliveryLocation location={location} />
          <a className="api-link" href="/docs/" aria-label="Документация API"><BookOpen size={16} aria-hidden /><span>Документация API</span></a>
        </div>
      </header>
      <main id="workspace" className="page-width workspace" tabIndex={-1}>
        {openedCatalog && <div hidden={!inCatalog}>
          <section className="hero" aria-labelledby="page-title">
            <div className="hero-copy">
              <h1 id="page-title">Поиск поставщиков</h1>
              <button type="button" className="hero-tour-button" aria-haspopup="dialog" onClick={() => setTourRequested(true)}>
                <CirclePlay size={16} aria-hidden />Обучение
              </button>
            </div>
          </section>
          <Catalog preferredCity={city} cityChange={manualRevision} onSelectionCountChange={setSelected}
            compareRequest={compareRequest} onSave={(entry, context) => setSaving({ entry, context })} />
        </div>}
        {supplierId && <SupplierPage key={supplierId} id={supplierId} routeCity={routeCity} preferredCity={city} cityChange={manualRevision} onSave={(entry, context) => setSaving({ entry, context })} />}
        {inPurchases && <Purchases id={purchaseId} onOpen={openPurchase} />}
        {saving && <SavePurchaseDialog entry={saving.entry} context={saving.context} onClose={() => setSaving(null)} onOpen={openPurchase} />}
      </main>
      <Footer />
      {showTour && <CatalogTour steps={catalogTourSteps} onClose={closeTour} />}
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
