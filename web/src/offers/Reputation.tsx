import { useId, useState } from 'react';
import { Info, Star } from 'lucide-react';
import { ratingLabel, supplierReputation, type Supplier } from './model';
import './reputation.css';

export function Reputation({ supplier }: { supplier: Supplier | null }) {
  const id = useId();
  const [pinned, setPinned] = useState(false);
  const score = supplierReputation(supplier);
  return <span className="seller-score" data-pinned={pinned}>
    <button type="button" aria-describedby={id} onClick={() => setPinned(!pinned)}
      onBlur={() => setPinned(false)} onKeyDown={e => { if (e.key === 'Escape') { e.currentTarget.blur(); setPinned(false); } }}>
      {score.rating !== null && <><Star size={14} aria-hidden />{ratingLabel(score.rating)}<span aria-hidden>·</span></>}
      {score.label}<Info size={13} aria-hidden />
    </button>
    <span id={id} role="tooltip" className="score-hint">{score.summary}</span>
  </span>;
}
