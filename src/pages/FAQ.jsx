import { ChevronDown } from 'lucide-react';
import InfoPage from './InfoPage';
import { FAQS } from '../utils/siteInfo';

export default function FAQ() {
  return (
    <InfoPage
      title="Frequently asked questions"
      eyebrow="Help center"
      meta="FAQ"
      description="Answers about Cash on Delivery, delivery times, charges, order confirmation and returns at Bazaar Retail."
    >
      <div className="space-y-3">
        {FAQS.map((item) => (
          <details key={item.q} className="group rounded-2xl border border-forest/10 bg-white shadow-card open:border-gold/60">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-2xl p-5 font-semibold text-forest [&::-webkit-details-marker]:hidden">
              {item.q}
              <ChevronDown className="h-5 w-5 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <p className="px-5 pb-5 text-sm leading-7 text-forest/80">{item.a}</p>
          </details>
        ))}
      </div>
    </InfoPage>
  );
}
