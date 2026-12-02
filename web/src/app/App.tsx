import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Catalog from '../catalog/Catalog';
import { PageTourButton, useTourActive } from '../guides/PageTour';
import { queryString, readFilters } from '../catalog/filters';
import { readComparisonSelection, storeComparisonSelection } from '../catalog/comparisonSelection';
import { WorkspaceHeader } from './WorkspaceHeader';
import { FavoritesPage } from '../favorites/FavoritesPage';
import { useDeliveryLocation } from '../location/location';
import { Footer } from './Footer';
import { SupplierPage } from '../suppliers/SupplierPage';
import { Purchases } from '../purchases/Purchases';
import { SavePurchaseDialog } from '../purchases/SavePurchaseDialog';
import type { Entry, SearchContext } from '../offers/model';

function isPurchaseRoute(hash: string) {
  return hash === '#purchases' || hash.startsWith('#purchases/');
}

export function App() {
  const [selection, setSelection] = useState(readComparisonSelection);
  useEffect(() => storeComparisonSelection(selection), [selection]);
  const [routeCity, setRouteCity] = useState(() => new URLSearchParams(window.location.search).get('destination'));

  const [hash, setHash] = useState(() => window.location.hash);
  const [saving, setSaving] = useState<{ entry: Entry; context: SearchContext } | null>(null);
  const inPurchases = isPurchaseRoute(hash);
  const [, supplierId, supplierSection] = hash.startsWith('#supplier/') ? hash.split('/') : [];
  const inFavorites = hash === '#favorites';
  const inComparison = hash === '#comparison';
  const inCatalog = !inPurchases && !inFavorites && !supplierId && !inComparison;
  const route = inCatalog ? '#catalog' : hash;
  const previousRoute = useRef(route);
  const workspace = useRef<HTMLElement>(null);
  const touring = useTourActive();
  const location = useDeliveryLocation();
  const { city, source, revision } = location.selection;
  const manualRevision = source === 'manual' || source === 'storage' ? revision : 0;
  const [openedCatalog, setOpenedCatalog] = useState(inCatalog || inComparison);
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
      const otherWorkspace = window.location.hash === '#favorites' || isPurchaseRoute(window.location.hash) || window.location.hash.startsWith('#supplier/');
      if (!otherWorkspace) setOpenedCatalog(true);
    }
    if (window.location.hash === '#account') navigate();
    window.addEventListener('hashchange', navigate);
    window.addEventListener('popstate', navigate);
    return () => {
      window.removeEventListener('hashchange', navigate);
      window.removeEventListener('popstate', navigate);
    };
  }, []);

  useLayoutEffect(() => {
    if (previousRoute.current === route) return;
    previousRoute.current = route;
    // Review links position their heading when the supplier details arrive.
    if (!(supplierId && supplierSection === 'reviews') && window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches) return;
    const fade = workspace.current?.animate([{ opacity: 0.78 }, { opacity: 1 }], {
      duration: 160, easing: 'ease-out',
    });
    const cancel = () => fade?.cancel();
    motion.addEventListener('change', cancel);
    return () => {
      motion.removeEventListener('change', cancel);
      cancel();
    };
  }, [route, supplierId, supplierSection]);

  useEffect(() => {
    if (!manualRevision) return;
    if (window.location.search) {
      const url = new URL(window.location.href);
      url.searchParams.set('destination', city);
      window.history.replaceState(null, '', url);
    }
    setRouteCity(city);
    setSelection(current => current.ids.length
      ? { ...current, query: queryString({ ...readFilters(current.query), destination: city }) }
      : current);
  }, [manualRevision, city]);

  function openPurchase(id: string | null) {
    setSaving(null);
    window.location.hash = id ? 'purchases/' + encodeURIComponent(id) : 'purchases';
  }

  return (
    <>
      <a className="skip-link" href="#workspace" onClick={event => {
        event.preventDefault();
        document.getElementById('workspace')?.focus();
      }}>Перейти к содержимому</a>
      <WorkspaceHeader page={inComparison ? 'comparison' : inFavorites ? 'favorites' : inPurchases ? 'purchases' : supplierId ? 'supplier' : 'catalog'}
        location={location} selectedCount={selection.ids.length} touring={touring} />
      <main id="workspace" ref={workspace} className="page-width workspace" tabIndex={-1}>
        {openedCatalog && <div hidden={!inCatalog && !inComparison}>
          {inCatalog && <section className="hero" aria-labelledby="page-title">
            <div className="hero-copy">
              <h1 id="page-title">Поиск поставщиков</h1>
              <PageTourButton page="catalog" />
            </div>
          </section>}
          <Catalog preferredCity={city} cityChange={manualRevision} comparisonPage={inComparison}
            selection={selection} onSelectionChange={setSelection} onSave={(entry, context) => setSaving({ entry, context })} />
        </div>}
        {supplierId && <SupplierPage key={supplierId} id={supplierId} showReviews={supplierSection === 'reviews'} routeCity={routeCity} preferredCity={city} cityChange={manualRevision} onSave={(entry, context) => setSaving({ entry, context })} />}
        {inFavorites && <FavoritesPage preferredCity={city} onSave={(entry, context) => setSaving({ entry, context })} />}
        {inPurchases && <Purchases id={purchaseId} onOpen={openPurchase} />}
        {saving && <SavePurchaseDialog entry={saving.entry} context={saving.context} onClose={() => setSaving(null)} onOpen={openPurchase} />}
      </main>
      <Footer />
    </>
  );
}
