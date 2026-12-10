import { Link } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta';

export default function NotFound() {
  usePageMeta('Page not found', undefined, { noindex: true });
  return (
    <div className="page-container py-20 text-center sm:py-28">
      <p className="font-serif text-7xl font-semibold text-gold sm:text-8xl">404</p>
      <h1 className="mt-4 font-serif text-3xl font-semibold">We couldn't find that page</h1>
      <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-forest/75">The link may be broken or the page may have moved. Try searching or head back to the shop.</p>
      <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
        <Link to="/" className="rounded-full bg-forest px-7 py-3 text-sm font-bold text-cream hover:bg-forest-soft">Back to home</Link>
        <Link to="/shop" className="rounded-full border border-forest/25 px-7 py-3 text-sm font-bold hover:bg-cream-deep">Browse products</Link>
      </div>
    </div>
  );
}
