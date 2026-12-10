import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, Heart, MapPin, LogOut, Package, ShoppingBag, UserRound } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';
import Breadcrumbs from '../components/ui/Breadcrumbs';
import { useAuth, useCart, useToast, useWishlist } from '../hooks/useStore';

export default function Account() {
  usePageMeta('My account', undefined, { noindex: true });
  const { authUser, displayName, logout } = useAuth();
  const { itemCount } = useCart();
  const { wishlist } = useWishlist();
  const { toast } = useToast();
  const navigate = useNavigate();

  const onLogout = async () => {
    const result = await logout();
    if (result.ok) navigate('/');
    else toast(result.message || 'Could not log out.', { type: 'error' });
  };

  const tiles = [
    { to: '/account/orders', icon: Package, title: 'My orders', text: 'View your order history and details.' },
    { to: '/account/addresses', icon: MapPin, title: 'My addresses', text: 'Save delivery details for faster checkout.' },
    { to: '/wishlist', icon: Heart, title: 'Wishlist', text: `${wishlist.length} saved ${wishlist.length === 1 ? 'item' : 'items'}` },
    { to: '/cart', icon: ShoppingBag, title: 'Cart', text: `${itemCount} ${itemCount === 1 ? 'item' : 'items'} in your cart` },
  ];

  return (
    <div className="page-container max-w-4xl py-8 sm:py-10">
      <Breadcrumbs items={[{ label: 'Home', to: '/' }, { label: 'My account' }]} />

      <section className="on-dark flex flex-col gap-5 rounded-3xl bg-forest p-6 text-cream sm:flex-row sm:items-center sm:justify-between sm:p-8">
        <div className="flex items-center gap-4">
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-gold/20 text-gold-light"><UserRound className="h-8 w-8" aria-hidden="true" /></span>
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-gold-light">Welcome back</p>
            <h1 className="truncate font-serif text-2xl font-semibold">{displayName}</h1>
            <p className="truncate text-sm text-cream/75">{authUser.email}</p>
          </div>
        </div>
        <button type="button" onClick={onLogout} className="inline-flex items-center justify-center gap-2 rounded-full border border-cream/40 px-5 py-2.5 text-sm font-bold transition hover:bg-cream/10">
          <LogOut className="h-4 w-4" aria-hidden="true" /> Log out
        </button>
      </section>

      <ul className="mt-6 grid gap-4 sm:grid-cols-2">
        {tiles.map(({ to, icon: Icon, title, text }) => (
          <li key={to}>
            <Link to={to} className="group flex h-full flex-col justify-between rounded-2xl border border-forest/10 bg-white p-5 shadow-card transition hover:-translate-y-0.5 hover:border-gold/60 hover:shadow-lift">
              <Icon className="h-6 w-6 text-gold-ink" aria-hidden="true" />
              <div className="mt-6">
                <h2 className="flex items-center justify-between font-bold">{title} <ChevronRight className="h-4 w-4 transition group-hover:translate-x-0.5" aria-hidden="true" /></h2>
                <p className="mt-1 text-sm text-forest/70">{text}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
