import { ShoppingCart, CalendarDays, ExternalLink, ListChecks, MapPin, PackageCheck, Truck } from 'lucide-react';
import { cityLabel } from '../location/destinations';
import { formatDate, rub, supplierName, unitLabel, type Entry } from '../offers/model';
import { Reputation } from '../offers/Reputation';
import { FavoriteButton } from '../favorites/FavoriteButton';
import { favoriteOffer } from '../favorites/favorites';
import './cards.css';

export function OfferCard({ entry, checked, limitReached, recommended, showPriceDate, onToggle, onDetails, onSave }: {
  entry: Entry; checked: boolean; limitReached: boolean; recommended: boolean; showPriceDate: boolean; onToggle: () => void; onDetails: () => void; onSave: () => void;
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
        {recommended && <span className="recommendation-badge" title="Рекомендовано для текущего запроса"><ListChecks size={14} aria-hidden />В подборке</span>}
        <span className="warehouse-line"><MapPin size={15} aria-hidden />{supplier?.profile?.warehouseCity ? 'Склад · ' + cityLabel(supplier.profile.warehouseCity) : 'Склад уточняется'}</span>
        <Reputation supplier={supplier} />
        <span className="card-orders"><PackageCheck size={15} aria-hidden />Заказов: {supplier?.profile?.orderCount?.toLocaleString('ru-RU') ?? 'нет данных'}</span>
      </div>
      <div className="delivery-line"><Truck size={16} aria-hidden />
        {offer.delivery ? 'Доставка · ' + cityLabel(offer.delivery.toCity) + ' · ≈ ' + rub(offer.delivery.costKopecks) + ' · ' + offer.delivery.minDays + '–' + offer.delivery.maxDays + ' дн.'
          : supplier?.deliveryScope === 'RU' ? 'Доставка по России' : 'Доставку нужно уточнить'}
      </div>
      <div className="card-footer">
        <div className="source-meta">
          {showPriceDate && <span className="checked-date"><CalendarDays size={13} aria-hidden />{offer.priceListDate ? 'Прайс от ' + formatDate(offer.priceListDate) : 'Дата прайса не указана'}</span>}
          {supplier?.profile?.demo ? <span className="demo-label">Демо</span> : <>
            <a className="offer-source" href={offer.sourceUrl} target="_blank" rel="noreferrer">Источник <ExternalLink size={13} aria-hidden="true" /></a>
            <span className="checked-date"><CalendarDays size={13} aria-hidden="true" /> Проверено {formatDate(offer.checkedAt)}</span>
          </>}
        </div>
        <div className="card-actions">
          <FavoriteButton item={favoriteOffer(entry)} compact />
          <button type="button" className="details-button" onClick={onDetails}>Подробнее</button>
          <button type="button" className="details-button save-offer-button" onClick={onSave} aria-label="Добавить в закупку">
            <ShoppingCart size={16} aria-hidden />В закупку
          </button>
        </div>
      </div>
    </article>
  );
}
