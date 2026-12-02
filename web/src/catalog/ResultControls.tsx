import { SelectMenu } from '../ui/SelectMenu';

const sorting = [
  { value: 'default', label: 'По умолчанию' },
  { value: 'rating', label: 'Выше рейтинг' },
  { value: 'reviews', label: 'Больше отзывов' },
  { value: 'orders', label: 'Больше заказов' },
  { value: 'recent', label: 'Сначала свежие прайсы' },
];
const sizes = [10, 20, 40, 100].map(size => ({ value: String(size), label: String(size) }));
const storageKey = 'goulash.result-preferences';

export type ResultPreferences = { sort: string; size: number };

export function readResultPreferences(): ResultPreferences {
  const defaults = { sort: 'default', size: 40 };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    return {
      sort: sorting.find(option => option.value === saved?.sort)?.value ?? defaults.sort,
      size: Number(sizes.find(option => option.value === String(saved?.size))?.value ?? defaults.size),
    };
  } catch { return defaults; }
}

export function ResultControls({ value, onChange }: { value: ResultPreferences; onChange: (value: ResultPreferences) => void }) {
  function choose(next: ResultPreferences) {
    onChange(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* The preference still applies in this tab. */ }
  }
  return <div className="result-controls" role="group" aria-label="Настройки выдачи">
    <div><span>Сортировка</span><SelectMenu label="Сортировка" value={value.sort} options={sorting}
      onChange={sort => choose({ ...value, sort })} /></div>
    <div><span>Показывать по</span><SelectMenu label="Показывать по" value={String(value.size)} options={sizes}
      onChange={size => choose({ ...value, size: Number(size) })} /></div>
  </div>;
}
