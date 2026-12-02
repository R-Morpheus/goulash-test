import { useRef } from 'react';
import { useNavigationRail } from './useNavigationRail';
import { ChartNoAxesColumn, CookingPot, FolderOpen, Heart, LayoutGrid } from 'lucide-react';
import { DeliveryLocation } from '../location/DeliveryLocation';
import type { useDeliveryLocation } from '../location/location';
import { ThemeToggle } from './ThemeToggle';
import './workspace-header.css';

type Page = 'catalog' | 'favorites' | 'purchases' | 'supplier' | 'comparison';

const destinations = [
  { id: 'catalog', label: 'Каталог', icon: LayoutGrid },
  { id: 'favorites', label: 'Избранное', icon: Heart },
  { id: 'purchases', label: 'Мои закупки', icon: FolderOpen },
  { id: 'comparison', label: 'Сравнение', icon: ChartNoAxesColumn },
] as const;

export function WorkspaceHeader({ page, location, selectedCount, touring }: {
  page: Page;
  location: ReturnType<typeof useDeliveryLocation>;
  selectedCount: number;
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
              aria-current={page === id ? 'page' : undefined} aria-label={id === 'comparison' && selectedCount ? label + ' ' + selectedCount : label} title={label}>
              <Icon size={16} aria-hidden /><span className="nav-label">{label}</span>
              {id === 'comparison' && selectedCount > 0 && <span className="nav-count">{selectedCount}</span>}
            </a>)}
        </nav>
        <div className="header-preferences">
          <ThemeToggle />
          <DeliveryLocation location={location} />
        </div>
      </div>
    </header>
  </>;
}
