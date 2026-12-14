import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useProducts } from '../hooks/useStore';
import { useSaleInfo } from '../hooks/useSaleInfo';

const pill = ({ isActive }) =>
  `block whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${isActive ? 'bg-forest text-cream' : 'text-forest/85 hover:bg-cream-deep'}`;

/** Single horizontal category bar under the navbar, with scroll arrows. */
export default function CategoryNav() {
  const { categories, loading } = useProducts();
  const { pathname } = useLocation();
  const sale = useSaleInfo();
  const ref = useRef(null);
  const [edge, setEdge] = useState({ left: false, right: false });

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setEdge({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(update); // also fires once on observe
    ro.observe(el);
    return () => ro.disconnect();
  }, [update, categories.length]);

  // Keep the selected category fully visible.
  useEffect(() => {
    const el = ref.current;
    const active = el?.querySelector('[aria-current="page"]');
    if (!el || !active) return;
    const left = active.offsetLeft - (el.clientWidth - active.offsetWidth) / 2;
    el.scrollTo({ left: Math.max(0, left), behavior: 'auto' });
  }, [pathname, categories.length]);

  const scrollBy = (dir) => ref.current?.scrollBy({ left: dir * Math.max(200, ref.current.clientWidth * 0.6), behavior: 'smooth' });

  const arrow = 'absolute top-0 z-10 flex h-full w-12 items-center from-white via-white/90 to-transparent';

  return (
    <nav aria-label="Categories" className="border-t border-forest/10 bg-white/70">
      <div className="page-container relative h-11">
        {loading && categories.length === 0 ? (
          <div className="flex h-full items-center gap-2" aria-hidden="true">
            {[88, 120, 100, 110, 90].map((w, i) => <span key={i} className="skeleton h-7 rounded-full" style={{ width: w }} />)}
          </div>
        ) : (
          <>
            {edge.left && (
              <button type="button" onClick={() => scrollBy(-1)} aria-label="Scroll categories left" className={`${arrow} left-2 bg-gradient-to-r pl-1 sm:left-4 lg:left-6`}>
                <span className="flex h-7 w-7 items-center justify-center rounded-full border border-forest/15 bg-white shadow-sm hover:bg-cream-deep"><ChevronLeft className="h-4 w-4" /></span>
              </button>
            )}
            <ul ref={ref} onScroll={update} className="no-scrollbar flex h-full items-center gap-1 overflow-x-auto scroll-smooth">
              {sale && (
                <li className="shrink-0">
                  <NavLink to="/sale" className={({ isActive }) => `block whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-extrabold uppercase tracking-wide transition-colors ${isActive ? 'bg-red-800 text-white' : 'bg-red-50 text-red-800 ring-1 ring-red-200 hover:bg-red-100'}`}>
                    Sale{sale.max_percent ? ` -${sale.max_percent}%` : ''}
                  </NavLink>
                </li>
              )}
              <li className="shrink-0"><NavLink to="/shop" end className={pill}>All products</NavLink></li>
              {categories.map((c) => (
                <li key={c.slug} className="shrink-0"><NavLink to={`/category/${c.slug}`} className={pill}>{c.name}</NavLink></li>
              ))}
            </ul>
            {edge.right && (
              <button type="button" onClick={() => scrollBy(1)} aria-label="Scroll categories right" className={`${arrow} right-2 justify-end bg-gradient-to-l pr-1 sm:right-4 lg:right-6`}>
                <span className="flex h-7 w-7 items-center justify-center rounded-full border border-forest/15 bg-white shadow-sm hover:bg-cream-deep"><ChevronRight className="h-4 w-4" /></span>
              </button>
            )}
          </>
        )}
      </div>
    </nav>
  );
}
