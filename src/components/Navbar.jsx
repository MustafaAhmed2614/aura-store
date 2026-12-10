import { useEffect, useId, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Heart, LogOut, Menu, Search, ShoppingCart, UserRound, X } from 'lucide-react';
import Logo from './Logo';
import Overlay from './ui/Overlay';
import CategoryNav from './CategoryNav';
import { useAuth, useCart, useToast, useUI, useWishlist } from '../hooks/useStore';

const NAV_LINKS = [
  { to: '/shop', label: 'Shop' },
  { to: '/about', label: 'About' },
  { to: '/shipping', label: 'Shipping' },
  { to: '/returns', label: 'Returns' },
  { to: '/faq', label: 'FAQ' },
  { to: '/contact', label: 'Contact' },
];

const linkClass = ({ isActive }) =>
  `rounded-md px-1 py-1 text-sm font-semibold transition-colors hover:text-gold-ink ${isActive ? 'text-gold-ink underline decoration-gold decoration-2 underline-offset-8' : 'text-forest'}`;

function SearchForm({ className = '', onDone }) {
  const navigate = useNavigate();
  const inputId = useId();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const urlQuery = pathname === '/search' ? params.get('q') || '' : '';
  const [draft, setDraft] = useState({ source: urlQuery, value: urlQuery });
  // Keep the box in sync with the URL (e.g. back/forward) without an effect.
  const value = draft.source === urlQuery ? draft.value : urlQuery;

  const submit = (event) => {
    event.preventDefault();
    const q = value.trim();
    navigate(q ? `/search?q=${encodeURIComponent(q)}` : '/shop');
    onDone?.();
  };

  return (
    <form role="search" onSubmit={submit} className={`relative ${className}`}>
      <label htmlFor={inputId} className="sr-only">Search products</label>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-forest/55" aria-hidden="true" />
      <input
        id={inputId}
        type="search"
        placeholder="Search products"
        value={value}
        onChange={(e) => setDraft({ source: urlQuery, value: e.target.value })}
        className="w-full rounded-full border border-forest/15 bg-white py-2.5 pl-10 pr-4 text-sm text-forest placeholder:text-forest/50 outline-none transition focus:border-gold focus:ring-2 focus:ring-gold/25"
      />
    </form>
  );
}

function IconLink({ to, label, count, children, bump }) {
  return (
    <Link to={to} aria-label={label} className="relative flex h-10 w-10 items-center justify-center rounded-full text-forest transition hover:bg-cream-deep">
      {children}
      {count > 0 && (
        <span key={bump} className="bump absolute right-0 top-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-gold px-1 text-[10px] font-extrabold text-forest-deep">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}

export default function Navbar() {
  const { authUser, authLoading, openAuth, displayName, logout } = useAuth();
  const { itemCount } = useCart();
  const { wishlist } = useWishlist();
  const { setIsCartOpen } = useUI();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const { pathname } = useLocation();

  // Close the menu when the route changes.
  useEffect(() => {
    queueMicrotask(() => { setMenuOpen(false); setSearchOpen(false); });
  }, [pathname]);

  const onAccount = () => (authUser ? navigate('/account') : openAuth('login'));

  const onLogout = async () => {
    const result = await logout();
    if (result.ok) {
      setMenuOpen(false);
      navigate('/');
    } else {
      toast(result.message || 'Could not log out.', { type: 'error' });
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-forest/10 bg-cream/95 backdrop-blur">
      <div className="page-container flex h-16 items-center gap-2 sm:gap-4">
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Open menu"
          className="-ml-2 flex h-10 w-10 items-center justify-center rounded-full text-forest hover:bg-cream-deep lg:hidden"
        >
          <Menu className="h-6 w-6" />
        </button>

        <Logo />

        <nav aria-label="Main" className="ml-6 hidden items-center gap-5 xl:flex">
          {NAV_LINKS.slice(0, 5).map((l) => <NavLink key={l.to} to={l.to} className={linkClass}>{l.label}</NavLink>)}
        </nav>

        <SearchForm className="ml-auto hidden max-w-md flex-1 lg:block xl:ml-6" />

        <div className="ml-auto flex items-center gap-0.5 lg:ml-0">
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            aria-label="Search"
            aria-expanded={searchOpen}
            className="flex h-10 w-10 items-center justify-center rounded-full text-forest hover:bg-cream-deep lg:hidden"
          >
            <Search className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={onAccount}
            aria-label={authUser ? 'My account' : 'Log in or sign up'}
            className="flex h-10 items-center gap-1.5 rounded-full px-2.5 text-forest transition hover:bg-cream-deep"
          >
            <UserRound className="h-5 w-5" />
            <span className="hidden max-w-24 truncate text-sm font-semibold md:inline">
              {authLoading ? 'Account' : authUser ? displayName : 'Login'}
            </span>
          </button>
          <IconLink to="/wishlist" label={`Wishlist, ${wishlist.length} items`} count={wishlist.length} bump={wishlist.length}>
            <Heart className="h-5 w-5" />
          </IconLink>
          <button
            type="button"
            onClick={() => setIsCartOpen(true)}
            aria-label={`Open cart, ${itemCount} items`}
            className="relative flex h-10 w-10 items-center justify-center rounded-full text-forest transition hover:bg-cream-deep"
          >
            <ShoppingCart className="h-5 w-5" />
            {itemCount > 0 && (
              <span key={itemCount} className="bump absolute right-0 top-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-gold px-1 text-[10px] font-extrabold text-forest-deep">
                {itemCount > 99 ? '99+' : itemCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {searchOpen && (
        <div className="border-t border-forest/10 px-4 py-3 lg:hidden">
          <SearchForm onDone={() => setSearchOpen(false)} className="" />
        </div>
      )}

      <CategoryNav />

      {menuOpen && (
        <Overlay side="left" label="Menu" onClose={() => setMenuOpen(false)}>
          <div className="flex h-full flex-col">
            <div className="flex items-center justify-between border-b border-forest/10 px-4 py-3">
              <Logo />
              <button type="button" onClick={() => setMenuOpen(false)} aria-label="Close menu" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-cream-deep">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav aria-label="Mobile" className="flex-1 overflow-y-auto px-3 py-4">
              <ul className="space-y-0.5 text-[15px] font-semibold">
                {NAV_LINKS.map((l) => (
                  <li key={l.to}><Link to={l.to} className="block rounded-xl px-3 py-3 hover:bg-cream-deep">{l.label}</Link></li>
                ))}
              </ul>
            </nav>
            <div className="space-y-2 border-t border-forest/10 p-4">
              {authUser ? (
                <>
                  <Link to="/account" className="flex items-center gap-2 rounded-full border border-forest/20 px-4 py-3 text-sm font-bold"><UserRound className="h-4 w-4" /> {displayName}</Link>
                  <button type="button" onClick={onLogout} className="flex w-full items-center justify-center gap-2 rounded-full bg-forest px-4 py-3 text-sm font-bold text-cream"><LogOut className="h-4 w-4" /> Log out</button>
                </>
              ) : (
                <button type="button" onClick={() => { setMenuOpen(false); openAuth('login'); }} className="w-full rounded-full bg-forest px-4 py-3 text-sm font-bold text-cream">Log in / Sign up</button>
              )}
            </div>
          </div>
        </Overlay>
      )}
    </header>
  );
}
