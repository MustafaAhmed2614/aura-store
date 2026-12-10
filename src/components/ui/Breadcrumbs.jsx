import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

export default function Breadcrumbs({ items }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-5">
      <ol className="flex flex-wrap items-center gap-1.5 text-xs text-forest/70 sm:text-sm">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li key={`${item.label}-${index}`} className="flex min-w-0 items-center gap-1.5">
              {item.to && !last ? (
                <Link to={item.to} className="font-medium hover:text-forest hover:underline">{item.label}</Link>
              ) : (
                <span aria-current={last ? 'page' : undefined} className={`truncate ${last ? 'max-w-[16rem] font-semibold text-forest' : ''}`}>{item.label}</span>
              )}
              {!last && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-forest/40" aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
