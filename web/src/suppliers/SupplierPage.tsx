import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, MapPin, Package, Star, Truck } from 'lucide-react';
import { getSupplier, searchCatalog } from '../offers/api';
import { OfferDialog } from '../offers/OfferDialog';
import { SelectMenu } from '../ui/SelectMenu';
import { focusSupplierReviews, Reputation } from '../offers/Reputation';
import { cityOptions, cityLabel, resolveDestination } from '../location/destinations';
import { ratingLabel, rub, supplierReputation, unitLabel, type Entry, type Offer, type SearchContext, type Supplier } from '../offers/model';
import { FavoriteButton } from '../favorites/FavoriteButton';
import { favoriteSupplier } from '../favorites/favorites';
import { SupplierDocuments } from './SupplierDocuments';
import { PageTourButton } from '../guides/PageTour';
import './supplier.css';

type Props = { id: string; showReviews?: boolean; preferredCity: string; routeCity: string | null; cityChange: number; onSave: (entry: Entry, context: SearchContext) => void };

function ShippingEstimate({ id, offers, initialCity, cityChange }: { id: string; offers: Offer[]; initialCity: string; cityChange: number }) {
  const params = new URLSearchParams(window.location.search);
  const search = params.get('q')?.trim().toLocaleLowerCase('ru');
  const first = (search && offers.find(item => item.name.toLocaleLowerCase('ru').includes(search) &&
    (!params.get('unit') || item.unit === params.get('unit')))) || offers[0];
  const requested = Number(params.get('quantity'));
  const initialAmount = params.get('unit') === first.unit && Number.isInteger(requested) && requested >= 1 && requested <= 1_000_000
    ? requested : first.packQuantity || 1;
  const [product, setProduct] = useState(first.id);
  const offer = offers.find(item => item.id === product)!;
  const [overrideCity, setOverrideCity] = useState<string | null>(null);
  const city = overrideCity ?? initialCity;
  const localCities = cityOptions(initialCity, city).filter(option => option.value && option.value !== 'RU');
  const [amount, setAmount] = useState(String(initialAmount));
  const [request, setRequest] = useState<{ city: string | null; product: string; amount: number; unit: string } | null>({
    city: null, product: first.id, amount: initialAmount, unit: first.unit,
  });
  const [answer, setAnswer] = useState<Offer | null>(null);
  const [error, setError] = useState('');
  const destination = request?.city ?? initialCity;
  const previousCityChange = useRef(cityChange);
  useEffect(() => {
    if (previousCityChange.current === cityChange) return;
    previousCityChange.current = cityChange;
    setOverrideCity(null);
    const quantity = Number(amount);
    setRequest(Number.isInteger(quantity) && quantity > 0 && quantity <= 1_000_000
      ? { city: null, product, amount: quantity, unit: offer.unit } : null);
  }, [cityChange, amount, product, offer.unit]);
  function reset() { setRequest(null); setAnswer(null); setError(''); }
  useEffect(() => {
    setAnswer(null); setError('');
    if (!request || !destination) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ supplierId: id, quantity: String(request.amount), unit: request.unit, destination });
    searchCatalog(params.toString(), controller.signal).then(result => {
      if (controller.signal.aborted) return;
      const item = result.find(entry => entry.offer.id === request.product);
      if (item) setAnswer(item.offer); else setError('Предложение больше недоступно.');
    }).catch(() => { if (!controller.signal.aborted) setError('Не удалось получить расчёт. Попробуйте ещё раз.'); });
    return () => controller.abort();
  }, [request, destination, id]);

  function submit(e: FormEvent) {
    e.preventDefault(); setAnswer(null); setError('');
    if (city) setRequest({ city: overrideCity, product, amount: Number(amount), unit: offer.unit });
  }
  return <section className="seller-panel seller-estimate">
    <h2><Truck aria-hidden size={21} /> Расчёт доставки</h2>
    <form onSubmit={submit}>
      <div className="search-field seller-product"><span>Товар</span><SelectMenu label="Товар для расчёта" value={product}
        options={offers.map(item => ({ value: item.id, label: item.name }))}
        onChange={value => { reset(); setProduct(value); setAmount(String(offers.find(item => item.id === value)?.packQuantity || 1)); }} /></div>
      <div className="search-field"><span>Куда доставить</span><SelectMenu label="Город получателя" value={city} options={[{ value: '', label: 'Выберите город' }, ...localCities]}
        onChange={value => { reset(); setOverrideCity(value); }} /></div>
      <label className="search-field"><span>Объём, {unitLabel(offer.unit)}</span>
        <span className="field-control"><input type="number" min={1} max={1000000} step={1} required value={amount}
          onChange={e => { reset(); setAmount(e.target.value); }} /></span></label>
      <button className="compare-button" type="submit" disabled={!city}>Рассчитать</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {!city && <p className="pu-muted">Для расчёта выберите город получения.</p>}
    {request && destination && !error && !answer && <p role="status">Рассчитываем доставку…</p>}
    {answer && <div className="estimate-result" role="status">{answer.delivery
      ? <><div><span>Доставка до города · {cityLabel(answer.delivery.toCity)}</span><strong>≈ {rub(answer.delivery.costKopecks)}</strong></div>
        <div><span>Срок с учётом отгрузки</span><strong>{answer.delivery.minDays}–{answer.delivery.maxDays} дн.</strong></div>
        {answer.delivery.totalWithDeliveryKopecks != null && <div><span>Товар с доставкой</span><strong>≈ {rub(answer.delivery.totalWithDeliveryKopecks)}</strong></div>}
        {answer.quoteReason && <p>{answer.quoteReason}</p>}
        <p>Оценка по демонстрационному тарифу{answer.delivery.distanceKm != null ? `, исходя из расстояния по прямой (${answer.delivery.distanceKm.toLocaleString('ru-RU')} км)` : ' до города получателя'}. Точный адрес и дату согласуйте при заказе.</p></>
      : <p>{answer.quoteReason || 'Уточните стоимость и сроки доставки у поставщика.'}</p>}</div>}
  </section>;
}

export function SupplierPage({ id, showReviews, preferredCity, routeCity, cityChange, onSave }: Props) {
  const [data, setData] = useState<{ supplier: Supplier; offers: Offer[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [detail, setDetail] = useState<Offer | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    const params = new URLSearchParams({ supplierId: id });
    Promise.all([getSupplier(id, controller.signal), searchCatalog(params.toString(), controller.signal)])
      .then(([supplier, entries]) => { if (!controller.signal.aborted) setData({ supplier, offers: entries.map(entry => entry.offer) }); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [id, attempt]);

  useEffect(() => {
    if (showReviews && data) focusSupplierReviews();
  }, [showReviews, data]);

  const selectedCity = resolveDestination(routeCity ?? preferredCity);
  const initialCity = selectedCity === 'RU' ? '' : selectedCity;
  if (!data) return <section className="catalog-state"><a href="#catalog">В каталог</a>{failed
    ? <><h1>Профиль поставщика недоступен</h1><button onClick={() => setAttempt(n => n + 1)}>Повторить загрузку</button></>
    : <p role="status">Загружаем профиль поставщика…</p>}</section>;
  const { supplier, offers } = data;
  const profile = supplier.profile;
  const score = supplierReputation(supplier);
  return <div className="seller-page">
    <div className="guide-heading"><a className="seller-back" href="#catalog"><ArrowLeft size={16} aria-hidden />В каталог</a><PageTourButton page="supplier" /></div>
    <header className="seller-header">
      <div className="seller-monogram" aria-hidden>{supplier.name.split(' ').filter(word => word.length > 1).slice(0, 2).map(word => word[0].toLocaleUpperCase('ru')).join('')}</div>
      <div><div className="seller-kicker">Поставщик {profile?.demo && <span className="demo-label">Демо</span>}</div>
        <h1>{supplier.name}</h1><Reputation supplier={supplier} /></div>
      <FavoriteButton item={favoriteSupplier(supplier)} />
    </header>
    <div className="seller-meta"><div><MapPin size={18} aria-hidden /><span>Склад<strong>{profile?.warehouseCity ? cityLabel(profile.warehouseCity) : 'Расположение уточняется'}</strong>{profile?.warehouseAddress}</span></div>
      <div><Truck size={18} aria-hidden /><span>Подготовка к отгрузке<strong>{profile ? profile.dispatchDays + ' дн.' : 'Срок уточняется'}</strong>{supplier.deliveryScope === 'RU' ? 'Доставка по России' : 'Маршруты уточняются'}</span></div>
      <div><Package size={18} aria-hidden /><span>Предложения в каталоге<strong>{offers.length}</strong>{!profile?.demo && supplier.website && <a href={supplier.website} target="_blank" rel="noreferrer">Сайт поставщика</a>}</span></div>
    </div>
    {profile?.demo && <p className="demo-note">Демонстрационный поставщик. Склад, цены, отзывы и сроки приведены для примера.</p>}
    <div className="seller-columns"><section className="seller-panel">
      <h2>Ассортимент <span className="result-count">{offers.length}</span></h2>
      {offers.length ? <ul className="seller-products">{offers.map(offer => {
        const first = offer.prices.reduce<Offer['prices'][number] | undefined>((min, tier) => !min || tier.minQuantity < min.minQuantity ? tier : min, undefined);
        return <li key={offer.id}><button onClick={() => setDetail(offer)}><span><strong>{offer.name}</strong>
          <small>{first ? 'При заказе от ' + first.minQuantity + ' ' + unitLabel(offer.unit) : 'Цена по запросу'}</small></span>
          {first && <span className="seller-price">{rub(first.unitPriceKopecks)} / {unitLabel(offer.unit)}</span>}</button></li>;
      })}</ul> : <p>Предложений пока нет.</p>}
    </section>
    <section className="seller-panel" aria-labelledby="supplier-reviews"><h2 id="supplier-reviews" tabIndex={-1} data-tour="supplier-reviews">Отзывы {score.rating !== null && <span className="review-average"><Star size={16} aria-hidden />{ratingLabel(score.rating)} / 5</span>}</h2>
      {profile?.reviews.length ? <ul className="seller-reviews">{profile.reviews.map((review, i) => <li key={i}>
        <div><strong>{review.author}</strong><span aria-label={review.rating + ' из 5'}>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</span></div>
        <p>{review.text}</p></li>)}</ul> : <p className="pu-muted">Пока нет отзывов о поставщике.</p>}
    </section></div>
    <section className="seller-panel" aria-labelledby="seller-documents">
      <h2 id="seller-documents" data-tour="supplier-documents">Документы и сертификаты</h2>
      <SupplierDocuments supplier={supplier} />
    </section>
    {profile?.demo && offers.length > 0 && <ShippingEstimate id={id} offers={offers} initialCity={initialCity} cityChange={cityChange} />}
    {detail && <OfferDialog entry={{ supplier, offer: detail }} onClose={() => setDetail(null)}
      onSave={() => { setDetail(null); onSave({ supplier, offer: detail }, { query: detail.name, destination: initialCity }); }} />}
  </div>;
}
