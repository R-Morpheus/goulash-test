import { Heart } from 'lucide-react';
import { setFavorite, useIsFavorite, type Favorite } from './favorites';
import './favorites.css';

export function FavoriteButton({ item, compact = false }: { item: Favorite; compact?: boolean }) {
  const selected = useIsFavorite(item);
  const object = item.kind === 'supplier' ? 'поставщика' : 'товар';
  const action = selected ? 'Убрать ' + object + ' из избранного' : 'Добавить ' + object + ' в избранное';
  return <button type="button" className={'favorite-button' + (compact ? ' favorite-compact' : '')}
    aria-label={action + ' · ' + item.name} title={action} aria-pressed={selected} onClick={() => setFavorite(item, !selected)}>
    <Heart size={17} fill={selected ? 'currentColor' : 'none'} aria-hidden />
    {!compact && (selected ? 'В избранном' : 'В избранное')}
  </button>;
}
