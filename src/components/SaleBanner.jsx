import { Link } from 'react-router-dom';
import { ArrowRight, Tag } from 'lucide-react';
import { useSaleInfo } from '../hooks/useSaleInfo';
import Countdown from './Countdown';

/** Homepage banner. Only renders while real deals exist; the percentage is the actual maximum live discount. */
export default function SaleBanner() {
  const sale = useSaleInfo();
  if (!sale || sale.max_percent < 1) return null;
  return (
    <section aria-label="Sale" className="on-dark border-b border-gold/30 bg-forest text-cream">
      <div className="page-container flex flex-col items-center justify-between gap-3 py-4 text-center sm:flex-row sm:text-left">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gold text-forest-deep"><Tag className="h-5 w-5" aria-hidden="true" /></span>
          <div>
            <p className="font-serif text-xl font-semibold leading-tight sm:text-2xl">Sale: up to {sale.max_percent}% off</p>
            <p className="text-sm text-cream/85">
              {sale.count} {sale.count === 1 ? 'product' : 'products'} on sale
              {sale.ends_at && <> · <Countdown endsAt={sale.ends_at} label="ends in" /></>}
            </p>
          </div>
        </div>
        <Link to="/sale" className="inline-flex items-center gap-2 rounded-full bg-gold px-6 py-2.5 text-sm font-bold text-forest-deep transition hover:brightness-105 active:scale-[0.97]">
          Shop the sale <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
