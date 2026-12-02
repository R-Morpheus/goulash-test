import { useRef, type ComponentProps } from 'react';
import { ArrowRight, Columns3 } from 'lucide-react';
import { PageTourButton } from '../guides/PageTour';
import { ComparisonTable } from './CompareDialog';
import './comparison-page.css';

type Props = ComponentProps<typeof ComparisonTable> & {
  state: 'empty' | 'loading' | 'failed' | 'ready';
  retry: () => void;
};

export function ComparisonPage({ state, retry, onRemove, ...table }: Props) {
  const catalogLink = useRef<HTMLAnchorElement>(null);

  function remove(id: string) {
    onRemove?.(id);
    if (table.entries.length === 1) requestAnimationFrame(() => catalogLink.current?.focus({ preventScroll: true }));
  }

  return <section className="comparison-page" aria-labelledby="comparison-heading">
    <div className="guide-heading">
      <h1 id="comparison-heading">Сравнение</h1>
      <PageTourButton page="comparison" />
    </div>
    {state === 'empty' && <div className="comparison-empty">
      <Columns3 size={28} aria-hidden />
      <h2>Пока нечего сравнивать</h2>
      <p>Откройте каталог и отметьте «В сравнение» на карточках товаров. Здесь появятся цены, условия и сроки доставки выбранных поставщиков.</p>
      <a ref={catalogLink} className="compare-button" href="#catalog">Перейти в каталог<ArrowRight size={17} aria-hidden /></a>
    </div>}
    {state === 'loading' && <div className="catalog-state" role="status">Загружаем выбранные предложения…</div>}
    {state === 'failed' && <div className="catalog-state" role="alert">
      <h2>Не удалось загрузить сравнение</h2>
      <button type="button" className="details-button" onClick={retry}>Повторить загрузку</button>
    </div>}
    {state === 'ready' && <div className="comparison-sheet"><ComparisonTable {...table} onRemove={remove} /></div>}
  </section>;
}
