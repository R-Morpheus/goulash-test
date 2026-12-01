import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BookOpen, ChartNoAxesColumn, CookingPot, LayoutGrid } from 'lucide-react';
import '@fontsource-variable/inter/wght.css';
import './styles.css';
import Catalog from './Catalog';

function App() {
  const [selected, setSelected] = useState(0);
  const [compareRequest, setCompareRequest] = useState(0);

  return (
    <>
      <a className="skip-link" href="#catalog">Перейти к поиску</a>
      <header className="site-header">
        <div className="page-width header-inner">
          <a className="brand" href="/" aria-label="Goulash, главная">
            <span className="brand-symbol"><CookingPot size={23} strokeWidth={2.2} aria-hidden /></span>
            <span>goulash<span className="brand-period">.</span></span>
          </a>
          <nav className="top-nav" aria-label="Рабочее пространство">
            <a className="nav-active" href="#catalog" aria-current="page"><LayoutGrid size={16} aria-hidden />Каталог</a>
            <button type="button" disabled={selected < 2}
              title={selected < 2 ? 'Отметьте хотя бы два предложения' : 'Открыть сравнение выбранных предложений'}
              onClick={() => setCompareRequest(n => n + 1)}>
              <ChartNoAxesColumn size={17} aria-hidden />Сравнение{selected > 0 && <span className="nav-count">{selected}</span>}
            </button>
          </nav>
          <a className="api-link" href="/docs/" aria-label="Документация API"><BookOpen size={16} aria-hidden /><span>Документация API</span></a>
        </div>
      </header>
      <main className="page-width workspace">
        <section className="hero" aria-labelledby="page-title">
          <div className="hero-copy">
            <h1 id="page-title">Поиск поставщиков</h1>
            <p>Ингредиенты для пекарен и кондитерских</p>
          </div>
        </section>
        <Catalog onSelectionCountChange={setSelected} compareRequest={compareRequest} />
      </main>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
