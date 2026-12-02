import { useId, useState } from 'react';
import { ChevronDown, Info, Star } from 'lucide-react';
import { ratingLabel, supplierReputation, type Supplier } from './model';
import './reputation.css';

type BadgeProps = { score: ReturnType<typeof supplierReputation>; inComparison?: boolean };

const reviewForms = new Intl.PluralRules('ru');

export function focusSupplierReviews() {
  const heading = document.getElementById('supplier-reviews');
  heading?.focus({ preventScroll: true });
  heading?.scrollIntoView({ block: 'start' });
}

export function RatingLink({ supplier, onNavigate }: { supplier: Supplier | null; onNavigate?: () => void }) {
  if (!supplier) return null;
  const { rating, count } = supplierReputation(supplier);
  const form = reviewForms.select(count);
  const countText = count + ' ' + (form === 'one' ? 'отзыв' : form === 'few' ? 'отзыва' : 'отзывов');
  const text = rating === null ? 'Пока нет отзывов' : ratingLabel(rating) + ' / 5 · ' + countText;
  const href = '#supplier/' + encodeURIComponent(supplier.id) + '/reviews';
  return <a className="rating-link" href={href} aria-label={'Отзывы о поставщике ' + supplier.name + ': ' + text}
    onClick={event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      onNavigate?.();
      if (window.location.hash === href) { event.preventDefault(); focusSupplierReviews(); }
    }}><Star size={14} aria-hidden />{text}</a>;
}

export function ReputationBadge({ score, inComparison = false }: BadgeProps) {
  return <span className="reputation-badge" data-level={score.level}>
    <span className="reputation-dot" aria-hidden />
    <span>{score.label}</span>
    {inComparison ? <ChevronDown className="reputation-chevron" size={13} aria-hidden /> : <Info size={13} aria-hidden />}
  </span>;
}

export function Reputation({ supplier }: { supplier: Supplier | null }) {
  const id = useId();
  const [pinned, setPinned] = useState(false);
  const score = supplierReputation(supplier);
  return <span className="seller-signals"><RatingLink supplier={supplier} /><span className="seller-score" data-pinned={pinned}>
    <button type="button" aria-describedby={id} onClick={() => setPinned(!pinned)}
      onBlur={() => setPinned(false)} onKeyDown={e => { if (e.key === 'Escape') { e.currentTarget.blur(); setPinned(false); } }}>
      <ReputationBadge score={score} />
    </button>
    <span id={id} role="tooltip" className="score-hint">{score.summary}</span>
  </span></span>;
}
