import { useRef } from 'react';
import { useNavigationRail } from './useNavigationRail';
import { ChartNoAxesColumn, CookingPot, FolderOpen, Heart, LayoutGrid } from 'lucide-react';
import { DeliveryLocation } from '../location/DeliveryLocation';
import type { useDeliveryLocation } from '../location/location';
import { ThemeToggle } from './ThemeToggle';
import './workspace-header.css';

type Page = 'catalog' | 'favorites' | 'purchases' | 'supplier';

const destinations = [
  { id: 'catalog', label: 'Каталог', icon: LayoutGrid },
  { id: 'favorites', label: 'Избранное', icon: Heart },
  { id: 'purchases', label: 'Мои закупки', icon: FolderOpen },
] as const;

export function WorkspaceHeader({ page, location, selectedCount, onCompare, touring }: {
  page: Page;
  location: ReturnType<typeof useDeliveryLocation>;
  selectedCount: number;
  onCompare: () => void;
  touring: boolean;
}) {
  const header = useRef<HTMLElement>(null);

  useNavigationRail(header, touring);

  return <>
    <div id="catalog" aria-hidden="true" />
    <header className="site-header workspace-header" ref={header}>
      <div className="page-width header-inner">
        <a className="brand" href="/" aria-label="Goulash, главная" title="Goulash, главная">
          <span className="brand-symbol"><CookingPot size={23} strokeWidth={2.2} aria-hidden /></span>
          <span className="brand-wordmark">goulash<span className="brand-period">.</span></span>
        </a>
        <nav className="top-nav" aria-label="Рабочее пространство">
          {destinations.map(({ id, label, icon: Icon }) =>
            <a key={id} href={'#' + id} className={page === id || (id === 'catalog' && page === 'supplier') ? 'nav-active' : undefined}
              aria-current={page === id ? 'page' : undefined} aria-label={label} title={label}>
              <Icon size={16} aria-hidden /><span className="nav-label">{label}</span>
            </a>)}
          {page === 'catalog' && <button type="button" disabled={selectedCount < 2}
            aria-label={selectedCount ? `Сравнение ${selectedCount}` : 'Сравнение'}
            title={selectedCount < 2 ? 'Отметьте хотя бы два предложения' : 'Сравнение'} onClick={onCompare}>
            <ChartNoAxesColumn size={17} aria-hidden /><span className="nav-label">Сравнение</span>
            {selectedCount > 0 && <span className="nav-count">{selectedCount}</span>}
          </button>}
        </nav>
        <div className="header-preferences">
          <ThemeToggle />
          <DeliveryLocation location={location} />
        </div>
      </div>
    </header>
  </>;
}
