import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BookOpen, ChartNoAxesColumn, CookingPot, FolderOpen, LayoutGrid, UserRound } from 'lucide-react';
import '@fontsource-variable/inter/wght.css';
import './styles.css';
import Catalog, { historyQuery } from './Catalog';
import { AccountPage } from './AccountPage';
import { Footer } from './Footer';
import { useAccountSession } from './useAccountSession';
import type { Account, HistoryItem } from './accountApi';
import { SupplierPage } from './SupplierPage';
import { Purchases, SavePurchaseDialog } from './Purchases';
import type { PurchaseContext } from './purchaseApi';
import type { Entry } from './types';

function isPurchaseRoute(hash: string) {
  return hash === '#purchases' || hash.startsWith('#purchases/');
}

function App() {
  const [selected, setSelected] = useState(0);
  const [compareRequest, setCompareRequest] = useState(0);
  const session = useAccountSession();
  const account = session.account;
  const preferredCity = account?.city ?? '';

  const [hash, setHash] = useState(() => window.location.hash);
  const [saving, setSaving] = useState<{ entry: Entry; context: PurchaseContext } | null>(null);
  const inPurchases = isPurchaseRoute(hash);
  const inAccount = hash === '#account';
  const supplierId = hash.startsWith('#supplier/') ? hash.slice('#supplier/'.length) : '';
  const inCatalog = !inPurchases && !supplierId && !inAccount;
  const [openedCatalog, setOpenedCatalog] = useState(inCatalog);
  const purchaseId = inPurchases ? hash.slice('#purchases/'.length) || null : null;

  useEffect(() => {
    function navigate() {
      setHash(window.location.hash);
      setSaving(null);
      if (window.location.hash === '#account' || isPurchaseRoute(window.location.hash) || window.location.hash.startsWith('#supplier/')) window.scrollTo(0, 0);
      else setOpenedCatalog(true);
    }
    window.addEventListener('hashchange', navigate);
    window.addEventListener('popstate', navigate);
    return () => {
      window.removeEventListener('hashchange', navigate);
      window.removeEventListener('popstate', navigate);
    };
  }, []);

  function repeatSearch(item: HistoryItem) {
    const url = new URL(window.location.href);
    url.search = historyQuery(item);
    url.hash = 'catalog';
    window.history.pushState(null, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo(0, 0);
  }

  const { change } = session;
  const changeAccount = useCallback((next: Account | null) => {
    // Applying a profile city also recalculates the search the buyer returns to.
    if (next && next.city !== preferredCity && window.location.search) {
      const url = new URL(window.location.href);
      if (next.city) url.searchParams.set('destination', next.city);
      else url.searchParams.delete('destination');
      window.history.replaceState(null, '', url);
    }
    change(next);
  }, [change, preferredCity]);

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
            <a className={inAccount ? 'nav-active' : undefined} href="#account" aria-current={inAccount ? 'page' : undefined}>
              <UserRound size={16} aria-hidden />{account ? 'Профиль' : 'Войти'}
            </a>
          </nav>
          <a className="api-link" href="/docs/" aria-label="Документация API"><BookOpen size={16} aria-hidden /><span>Документация API</span></a>
        </div>
      </header>
      <main id="workspace" className="page-width workspace" tabIndex={-1}>
        {session.status === 'loading' && <p className="pu-muted" role="status">Загружаем рабочее пространство…</p>}
        {openedCatalog && session.status !== 'loading' && <div hidden={!inCatalog}>
          <section className="hero" aria-labelledby="page-title">
            <div className="hero-copy">
              <h1 id="page-title">Поиск поставщиков</h1>
            </div>
          </section>
          <Catalog key={JSON.stringify([account?.id, preferredCity])} preferredCity={preferredCity}
            rememberSearch={!!account && session.status === 'ready'} onSelectionCountChange={setSelected}
            compareRequest={compareRequest} onSave={(entry, context) => setSaving({ entry, context })} />
        </div>}
        {supplierId && session.status !== 'loading' && <SupplierPage key={supplierId} id={supplierId} preferredCity={preferredCity} onSave={(entry, context) => setSaving({ entry, context })} />}
        {(inAccount || inPurchases || saving) && session.status === 'error' && <div className="pu-load">
          <p role="alert">Не удалось проверить вход в профиль.</p>
          <button type="button" className="pu-btn" onClick={session.refresh}>Повторить проверку</button>
        </div>}
        {inAccount && session.status === 'ready' && <AccountPage account={account} onChange={changeAccount} onRepeat={repeatSearch} />}
        {inPurchases && session.status === 'ready' && <Purchases key={account?.id || 'guest'} id={purchaseId} onOpen={openPurchase} />}
        {saving && session.status === 'ready' && <SavePurchaseDialog key={account?.id || 'guest'} entry={saving.entry} context={saving.context} onClose={() => setSaving(null)} onOpen={openPurchase} />}
      </main>
      <Footer />
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
