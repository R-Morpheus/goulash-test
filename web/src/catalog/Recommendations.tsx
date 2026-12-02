import { useId, useState } from 'react';
import { ArrowUpRight, ChevronDown, ListChecks } from 'lucide-react';
import { rub, unitLabel, type Entry } from '../offers/model';
import type { useRecommendations } from './useRecommendations';
import './recommendations.css';

type Props = {
  selection: ReturnType<typeof useRecommendations>;
  onDetails: (entry: Entry) => void;
};

export function Recommendations({ selection, onDetails }: Props) {
  const { items, loading, failed, retry } = selection;
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  return <section className="recommendations" aria-labelledby="recommendations-heading" aria-busy={loading}>
    <div className="recommendation-heading">
      <ListChecks size={21} aria-hidden />
      <h2 id="recommendations-heading">С кем связаться</h2>
    </div>
    {loading ? <p className="recommendation-state" role="status">Подбираем поставщиков…</p>
      : failed ? <div className="recommendation-state">
        <p>Не удалось загрузить рекомендации.</p>
        <button type="button" className="details-button" onClick={retry}>Повторить подбор</button>
      </div>
      : !items.length ? <p className="recommendation-state">По заданным условиям пока нет рекомендации.</p>
      : <>
        <ol className="recommendation-list" id={listId} data-expanded={expanded}>
          {items.map((entry, index) => {
            const { offer, supplier, reasons, caveats } = entry;
            const delivered = offer.delivery?.totalWithDeliveryKopecks;
            return <li key={supplier.id}>
              <div className="recommendation-identity">
                <span className="recommendation-rank" aria-hidden>{index + 1}</span>
                <h3>{supplier.name}</h3>
                {supplier.profile?.demo && <span className="demo-label">Демо</span>}
              </div>
              <p className="recommendation-product">{offer.name}</p>
              {offer.quote && <div className="recommendation-price">
                <strong>{delivered != null ? '≈ ' + rub(delivered) : rub(offer.quote.totalKopecks)}</strong>
                <span>за {offer.quote.quantity} {unitLabel(offer.quote.unit)} · {delivered != null ? 'с доставкой' : 'без доставки'}</span>
              </div>}
              <p className="recommendation-reasons">{reasons.join(' ')}</p>
              {!!caveats?.length && <p className="recommendation-caveats">{caveats.join(' ')}</p>}
              <button type="button" className="recommendation-contact" onClick={() => onDetails(entry)}
                aria-label={'Условия и контакты: ' + supplier.name}>
                Условия и контакты <ArrowUpRight size={15} aria-hidden />
              </button>
            </li>;
          })}
        </ol>
        {items.length > 1 && <button type="button" className="details-button recommendation-more" aria-controls={listId}
          aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
          {expanded ? 'Свернуть список' : items.length === 2 ? 'Ещё 1 поставщик' : 'Ещё 2 поставщика'}
          <ChevronDown size={16} aria-hidden />
        </button>}
        <details className="recommendation-method"><summary>Как выбраны поставщики</summary>
          <p>Для каждого поставщика подбираем товар с подходящей фасовкой и объёмом. Приоритет у предложений с рассчитанной суммой партии. Если известен тариф до вашего города, учитываем доставку. При равной стоимости учитываем срок и отзывы. По запросу о категории выше показываем компании с большим числом подходящих позиций. Демопримеры появляются, когда нет подходящих предложений из открытых источников.</p>
        </details>
      </>}
  </section>;
}
