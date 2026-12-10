import { Minus, Plus } from 'lucide-react';

export default function QuantityStepper({ value, onDecrease, onIncrease, canIncrease = true, canDecrease = true, size = 'md', label = 'Quantity' }) {
  const box = size === 'sm' ? 'h-8 w-8' : 'h-11 w-11';
  const btn = `flex ${box} items-center justify-center text-forest transition hover:bg-cream-deep disabled:opacity-35 disabled:hover:bg-transparent`;
  return (
    <div role="group" aria-label={label} className="inline-flex items-center rounded-full border border-forest/20 bg-white">
      <button type="button" onClick={onDecrease} disabled={!canDecrease} aria-label="Decrease quantity" className={`${btn} rounded-l-full`}>
        <Minus className="h-3.5 w-3.5" />
      </button>
      <span aria-live="polite" className={`min-w-8 text-center text-sm font-bold text-forest ${size === 'sm' ? '' : 'min-w-10'}`}>{value}</span>
      <button type="button" onClick={onIncrease} disabled={!canIncrease} aria-label="Increase quantity" className={`${btn} rounded-r-full`}>
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
