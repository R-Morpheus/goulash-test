import { useEffect, useState } from 'react';
import { ArrowRight, Heart, MapPin, Package, ShoppingCart, Store } from 'lucide-react';
import { PageTourButton } from '../guides/PageTour';
import { cityLabel } from '../location/destinations';
import { CatalogRequestError, getOffer, getSupplier } from '../offers/api';
import { OfferDialog } from '../offers/OfferDialog';
import { Reputation } from '../offers/Reputation';
import { rub, unitLabel, type Entry, type SearchContext, type Supplier } from '../offers/model';
import { FavoriteButton } from './FavoriteButton';
import { useFavorites, type Favorite } from './favorites';
import './favorites.css';

type Props = { preferredCity: string; onSave: (entry: Entry, context: SearchContext) => void };
type FavoriteData = { supplier: Supplier; entry?: Entry };
type Result = { state: 'ready'; data: FavoriteData } | { state: 'missing' | 'failed' };

async function loadFavorite(kind: Favorite['kind'], id: string, signal: AbortSignal): Promise<FavoriteData> {
  if (kind === 'supplier') return { supplier: await getSupplier(id, signal) };
  const offer = await getOffer(id, signal);
  const supplier = await getSupplier(offer.supplierId, signal);
  return { supplier, entry: { offer, supplier } };
}

function FavoriteCard({ item, onDetails, onSave }: {
  item: Favorite; onDetails: (entry: Entry) => void; onSave: (entry: Entry) => void;
}) {
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { kind, id } = item;
  useEffect(() => {
    const controller = new AbortController();
    loadFavorite(kind, id, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ state: 'ready', data });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setResult({ state: error instanceof CatalogRequestError && error.status === 404 ? 'missing' : 'failed' });
    });
    return () => controller.abort();
  }, [kind, id, attempt]);

  const data = result?.state === 'ready' ? result.data : null;
  const entry = data?.entry;
  const name = entry?.offer.name ?? data?.supplier.name ?? item.name;
  const tier = entry?.offer.prices.reduce<(typeof entry.offer.prices)[number] | undefined>(
    (first, current) => !first || current.minQuantity < first.minQuantity ? current : first, undefined,
  );
  const profileURL = data ? '#supplier/' + encodeURIComponent(data.supplier.id) : '';
  return <article className="favorite-card" aria-label={name}>
    <div className="favorite-card-head">
      <span className="favorite-avatar">{kind === 'offer' ? <Package aria-hidden size={20} /> : <Store aria-hidden size={20} />}</span>
      <div className="favorite-card-title">
        <h2>{name}</h2>
        {item.kind === 'offer' && (data ? <a href={profileURL}>{data.supplier.name}</a> : <span>{item.supplierName}</span>)}
      </div>
      <FavoriteButton item={item} compact />
    </div>
    {!result && <p className="favorite-status" role="status">Проверяем каталог…</p>}
    {result?.state === 'missing' && <p className="favorite-status">{kind === 'offer' ? 'Товар больше недоступен в каталоге.' : 'Поставщик больше недоступен в каталоге.'}</p>}
    {result?.state === 'failed' && <div className="favorite-actions"><span className="favorite-status">Не удалось обновить данные.</span>
      <button type="button" className="details-button" onClick={() => { setResult(null); setAttempt(n => n + 1); }}>Повторить загрузку</button>
    </div>}
    {data && (entry ? <>
      <div className="favorite-price"><strong>{tier ? rub(tier.unitPriceKopecks) + ' / ' + unitLabel(entry.offer.unit) : 'Цена по запросу'}</strong>
        {tier && <span>от {tier.minQuantity} {unitLabel(entry.offer.unit)}</span>}</div>
      <div className="favorite-actions"><button type="button" className="details-button" onClick={() => onDetails(entry)}>Подробнее</button>
        <button type="button" className="details-button save-offer-button" onClick={() => onSave(entry)}><ShoppingCart size={16} aria-hidden />В закупку</button></div>
    </> : <>
      <div className="favorite-supplier-info">{data.supplier.profile?.warehouseCity && <span><MapPin size={15} aria-hidden />{cityLabel(data.supplier.profile.warehouseCity)}</span>}
        <Reputation supplier={data.supplier} />{data.supplier.profile?.demo && <span className="demo-label">Демо</span>}</div>
      <a className="details-button favorite-profile" href={profileURL}>Профиль и ассортимент<ArrowRight size={15} aria-hidden /></a>
    </>)}
  </article>;
}

export function FavoritesPage({ preferredCity, onSave }: Props) {
  const favorites = useFavorites();
  const [kind, setKind] = useState<Favorite['kind']>(() => favorites[0]?.kind ?? 'offer');
  const [limit, setLimit] = useState(12);
  const [detail, setDetail] = useState<Entry | null>(null);
  const visible = favorites.filter(item => item.kind === kind);
  const offers = favorites.filter(item => item.kind === 'offer').length;
  function save(entry: Entry) {
    setDetail(null);
    onSave(entry, { query: entry.offer.name, destination: preferredCity });
  }

  return <section className="favorites-page">
    <div className="guide-heading favorite-heading"><h1>Избранное</h1><PageTourButton page="favorites" /></div>
    <div className="favorite-filters" role="group" aria-label="Что показать в избранном">
      {(['offer', 'supplier'] as const).map(type => <button key={type} type="button" aria-pressed={kind === type}
        onClick={() => { setKind(type); setLimit(12); }}>
        {type === 'offer' ? <Package size={16} aria-hidden /> : <Store size={16} aria-hidden />}
        {type === 'offer' ? 'Товары' : 'Поставщики'}<span>{type === 'offer' ? offers : favorites.length - offers}</span>
      </button>)}
    </div>
    {visible.length ? <>
      <div className="favorite-grid">{visible.slice(0, limit).map(item =>
        <FavoriteCard key={item.kind + '.' + item.id} item={item} onDetails={setDetail} onSave={save} />)}</div>
      {visible.length > limit && <button className="details-button favorite-more" onClick={() => setLimit(n => n + 12)}>Показать ещё</button>}
    </> : <div className="favorite-empty"><Heart size={26} aria-hidden />
      <h2>{kind === 'offer' ? 'Пока нет избранных товаров' : 'Пока нет избранных поставщиков'}</h2>
      <p>{kind === 'offer' ? 'Нажмите сердечко на карточке товара, чтобы вернуться к предложению.' : 'Откройте профиль поставщика и нажмите «В избранное».'}</p>
      <a className="details-button favorite-profile" href="#catalog">Перейти в каталог<ArrowRight size={15} aria-hidden /></a>
    </div>}
    {detail && <OfferDialog entry={detail} onClose={() => setDetail(null)} onSave={() => save(detail)} />}
  </section>;
}
