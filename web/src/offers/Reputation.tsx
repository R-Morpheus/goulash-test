import { useId, useState } from 'react';
import { ChevronDown, Info, Star } from 'lucide-react';
import { ratingLabel, supplierReputation, type Supplier } from './model';
import './reputation.css';

type BadgeProps = { score: ReturnType<typeof supplierReputation>; inComparison?: boolean };

export function ReputationBadge({ score, inComparison = false }: BadgeProps) {
  return <span className="reputation-badge" data-level={score.level}>
    {score.rating !== null && !inComparison
      ? <><Star size={13} aria-hidden />{ratingLabel(score.rating)}<span aria-hidden>·</span></>
      : <span className="reputation-dot" aria-hidden />}
    <span>{score.label}</span>
    {inComparison ? <ChevronDown className="reputation-chevron" size={13} aria-hidden /> : <Info size={13} aria-hidden />}
  </span>;
}

export function Reputation({ supplier }: { supplier: Supplier | null }) {
  const id = useId();
  const [pinned, setPinned] = useState(false);
  const score = supplierReputation(supplier);
  return <span className="seller-score" data-pinned={pinned}>
    <button type="button" aria-describedby={id} onClick={() => setPinned(!pinned)}
      onBlur={() => setPinned(false)} onKeyDown={e => { if (e.key === 'Escape') { e.currentTarget.blur(); setPinned(false); } }}>
      <ReputationBadge score={score} />
    </button>
    <span id={id} role="tooltip" className="score-hint">{score.summary}</span>
  </span>;
}
