import { Link } from 'react-router-dom';

export default function Logo({ dark = false }) {
  return (
    <Link to="/" aria-label="Bazaar Retail home" className="flex min-w-0 items-center gap-2.5">
      <img src="/logo.png" alt="" width="40" height="40" className="h-9 w-9 shrink-0 rounded-lg object-cover sm:h-10 sm:w-10" />
      <span className={`font-serif text-base font-bold leading-none tracking-wide sm:text-xl ${dark ? 'text-cream' : 'text-forest'}`}>
        BAZAAR RETAIL
      </span>
    </Link>
  );
}
