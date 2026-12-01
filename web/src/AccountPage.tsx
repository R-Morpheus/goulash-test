import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Check, ChevronRight, FolderOpen, History, LogOut, Mail, MapPin, RotateCcw, UserRound } from 'lucide-react';
import { AccountError, claimPurchases, getAccountPurchases, getHistory, login, logout, register, updateCity, type Account, type HistoryItem } from './accountApi';
import { SelectMenu } from './SelectMenu';
import { cities, cityLabel, formatDate, unitLabel } from './types';
import type { PurchaseSummary } from './purchaseApi';
import './account.css';

type Props = {
  account: Account | null;
  onChange: (account: Account | null) => void;
  onRepeat: (item: HistoryItem) => void;
};

const deliveryCities = [{ value: '', label: 'Выбрать позже' }, ...cities.filter(city => city.value && city.value !== 'RU')];
const isUnauthorized = (error: unknown) => error instanceof AccountError && error.status === 401;

function feedback(error: unknown) {
  if (error instanceof AccountError) {
    switch (error.status) {
      case 400: return 'Проверьте значения полей и попробуйте ещё раз.';
      case 401: return 'Не удалось войти. Проверьте почту и пароль.';
      case 409: return 'Эта почта уже зарегистрирована. Выберите вход в профиль.';
      case 429: return 'Слишком много попыток. Подождите немного и попробуйте ещё раз.';
    }
  }
  return 'Не удалось связаться с сервисом. Попробуйте ещё раз.';
}

function CityField({ city, onChange, disabled }: { city: string; onChange: (city: string) => void; disabled: boolean }) {
  return <div className="account-field">
    <span>Город доставки</span>
    <SelectMenu label="Город доставки" value={city} options={deliveryCities} onChange={onChange} disabled={disabled} />
  </div>;
}

function AuthForm({ onSuccess, notice }: { onSuccess: (account: Account) => Promise<void>; notice: string }) {
  const [signup, setSignup] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [city, setCity] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function switchMode() {
    setSignup(!signup);
    setPassword('');
    setError('');
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (signup && ([...password].length < 8 || new TextEncoder().encode(password).length > 72)) {
      setError('Введите пароль от 8 символов длиной до 72 байт.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const account = signup ? await register(email.trim(), password, city) : await login(email.trim(), password);
      setPassword('');
      await onSuccess(account);
    } catch (reason) { setError(feedback(reason)); }
    finally { setBusy(false); }
  }
  return <section className="account-page account-auth" aria-labelledby="account-title">
    <div className="account-auth-card">
      <span className="account-symbol" aria-hidden><UserRound size={23} /></span>
      <h1 id="account-title">{signup ? 'Регистрация' : 'Вход в профиль'}</h1>
      <p className="account-intro">{signup ? 'Сохраните город доставки, поиски и закупки в личном профиле.' : 'Войдите, чтобы продолжить работу со своими закупками и поисками.'}</p>
      {notice && <p className="account-notice" role="status">{notice}</p>}
      <form className="account-form" onSubmit={submit} aria-busy={busy}>
        <label className="account-field">Электронная почта
          <input type="email" name="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required maxLength={254}
            value={email} onChange={event => setEmail(event.target.value)} disabled={busy} />
        </label>
        <label className="account-field">Пароль
          <input type="password" name="password" autoComplete={signup ? 'new-password' : 'current-password'} required
            aria-describedby={signup ? 'account-password-hint' : undefined} value={password} onChange={event => setPassword(event.target.value)} disabled={busy} />
        </label>
        {signup && <><p className="account-hint" id="account-password-hint">Минимум 8 символов.</p>
          <CityField city={city} onChange={setCity} disabled={busy} /></>}
        {error && <p className="account-error" role="alert">{error}</p>}
        <button type="submit" className="compare-button account-submit" disabled={busy}>
          {busy ? 'Подождите…' : signup ? 'Создать аккаунт' : 'Войти'}<ArrowRight size={17} aria-hidden />
        </button>
      </form>
      <div className="account-switch"><span>{signup ? 'Уже есть аккаунт?' : 'Ещё нет аккаунта?'}</span>
        <button type="button" disabled={busy} onClick={switchMode}>{signup ? 'Войти в профиль' : 'Зарегистрироваться'}</button>
      </div>
    </div>
  </section>;
}

function historyDetails(item: HistoryItem) {
  const details = [cityLabel(item.destination || '')];
  if (item.quantity > 0) details.push(`${item.quantity} ${unitLabel(item.unit)}`);
  if (item.offerUnit && (!item.quantity || item.offerUnit !== item.unit)) details.push(`Единица продажи — ${unitLabel(item.offerUnit)}`);
  return details.join(' · ');
}

type Resource<T> = { items?: T[]; error?: string };

function Profile({ account, onChange, onExpire, onRepeat, claimPending }: {
  account: Account; onChange: Props['onChange']; onExpire: () => void; onRepeat: Props['onRepeat']; claimPending: boolean;
}) {
  const [city, setCity] = useState(account.city);
  const [busy, setBusy] = useState<'' | 'save' | 'logout'>('');
  const [saved, setSaved] = useState(false);
  const [actionError, setActionError] = useState('');
  const [history, setHistory] = useState<Resource<HistoryItem>>({});
  const [purchases, setPurchases] = useState<Resource<PurchaseSummary>>({});
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [purchaseAttempt, setPurchaseAttempt] = useState(0);

  useEffect(() => { setCity(account.city); }, [account.city]);
  useEffect(() => {
    const controller = new AbortController();
    setHistory({});
    getHistory(controller.signal).then(items => {
      if (!controller.signal.aborted) setHistory({ items });
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (isUnauthorized(error)) onExpire();
      else setHistory({ error: 'Историю поиска загрузить не удалось.' });
    });
    return () => controller.abort();
  }, [historyAttempt, onExpire]);
  useEffect(() => {
    const controller = new AbortController();
    setPurchases({});
    async function load() {
      if (claimPending) await claimPurchases(controller.signal);
      const items = await getAccountPurchases(controller.signal);
      if (!controller.signal.aborted) setPurchases({ items });
    }
    load().catch(error => {
      if (controller.signal.aborted) return;
      if (isUnauthorized(error)) onExpire();
      else setPurchases({ error: 'Закупки загрузить не удалось.' });
    });
    return () => controller.abort();
  }, [purchaseAttempt, claimPending, onExpire]);

  async function saveCity(event: FormEvent) {
    event.preventDefault();
    if (busy || city === account.city) return;
    setBusy('save'); setActionError(''); setSaved(false);
    try { onChange(await updateCity(city)); setSaved(true); }
    catch (error) { if (isUnauthorized(error)) onExpire(); else setActionError(feedback(error)); }
    finally { setBusy(''); }
  }
  async function leave() {
    if (busy) return;
    setBusy('logout'); setActionError('');
    try { await logout(); onChange(null); }
    catch (error) { if (isUnauthorized(error)) onChange(null); else setActionError(feedback(error)); }
    finally { setBusy(''); }
  }

  return <div className="account-page account-dashboard">
    <header className="account-heading">
      <div className="account-identity"><span className="account-symbol" aria-hidden><UserRound size={26} /></span>
        <div><h1>Профиль закупщика</h1><p className="account-email"><Mail size={15} aria-hidden />{account.email}</p></div>
      </div>
      <button className="details-button account-logout" type="button" onClick={leave} disabled={!!busy}><LogOut size={16} aria-hidden />Выйти</button>
    </header>
    {actionError && <p className="account-error" role="alert">{actionError}</p>}
    <div className="account-panels">
      <section className="account-panel account-delivery" aria-labelledby="account-city-title">
        <h2 id="account-city-title"><MapPin size={20} aria-hidden />Доставка</h2>
        <p>Каталог подставит этот город для расчёта стоимости и срока доставки. В отдельном поиске можно выбрать другой.</p>
        <form className="account-city-form" onSubmit={saveCity}>
          <CityField city={city} onChange={value => { setCity(value); setSaved(false); setActionError(''); }} disabled={!!busy} />
          <button type="submit" className="compare-button" disabled={!!busy || city === account.city}>{busy === 'save' ? 'Сохраняем…' : 'Сохранить город'}</button>
        </form>
        {saved && <p className="account-saved" role="status"><Check size={16} aria-hidden />Настройки доставки сохранены</p>}
      </section>
      <section className="account-panel" aria-labelledby="account-purchases-title">
        <h2 id="account-purchases-title"><FolderOpen size={20} aria-hidden />Сохранённые закупки
          {purchases.items && <span className="result-count">{purchases.items.length}</span>}</h2>
        {purchases.error ? <div className="account-retry"><p role="alert">{purchases.error}</p><button className="details-button" onClick={() => setPurchaseAttempt(n => n + 1)}>Повторить</button></div>
          : !purchases.items ? <p role="status">Загружаем закупки…</p>
          : !purchases.items.length ? <p>Здесь появятся закупки, в которые вы добавите предложения из каталога.</p>
          : <ul className="account-list">{purchases.items.slice(0, 5).map(purchase => <li key={purchase.id}>
              <a className="account-row" href={'#purchases/' + encodeURIComponent(purchase.id)}>
                <span><strong>{purchase.name}</strong><small>{cityLabel(purchase.destination || '')} · Поставщиков — {purchase.candidateCount}</small></span><ChevronRight size={17} aria-hidden />
              </a>
            </li>)}</ul>}
        {(purchases.items?.length ?? 0) > 5 && <a className="account-more" href="#purchases">Открыть все закупки <ArrowRight size={16} aria-hidden /></a>}
      </section>
      <section className="account-panel account-history" aria-labelledby="account-history-title">
        <h2 id="account-history-title"><History size={20} aria-hidden />История поиска</h2>
        {history.error ? <div className="account-retry"><p role="alert">{history.error}</p><button className="details-button" onClick={() => setHistoryAttempt(n => n + 1)}>Повторить</button></div>
          : !history.items ? <p role="status">Загружаем историю…</p>
          : !history.items.length ? <p>Здесь появятся ваши запросы. Каждый можно повторить с тем же городом, объёмом и единицей.</p>
          : <ul className="account-list">{history.items.map(item => <li key={[item.createdAt, item.query, item.destination, item.quantity, item.unit, item.offerUnit, item.category].join('|')}>
              <button type="button" className="account-row" onClick={() => onRepeat(item)}>
                <span><strong>{item.query || 'Все продукты'}</strong><small>{historyDetails(item)}</small></span>
                <span className="account-history-action"><time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time><RotateCcw size={16} aria-hidden /><span className="sr-only">Повторить поиск</span></span>
              </button>
            </li>)}</ul>}
      </section>
    </div>
  </div>;
}

export function AccountPage({ account, onChange, onRepeat }: Props) {
  const [notice, setNotice] = useState('');
  const [claimedFor, setClaimedFor] = useState('');
  const expire = useCallback(() => {
    setNotice('Сессия закончилась. Войдите снова, чтобы открыть профиль.');
    onChange(null);
  }, [onChange]);

  async function signedIn(user: Account) {
    setNotice('');
    try { await claimPurchases(); setClaimedFor(user.id); }
    catch { setClaimedFor(''); }
    onChange(user);
  }
  return account ? <Profile key={account.id} account={account} onChange={onChange} onExpire={expire} onRepeat={onRepeat} claimPending={claimedFor !== account.id} />
    : <AuthForm notice={notice} onSuccess={signedIn} />;
}
