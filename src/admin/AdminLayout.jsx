import { useState } from 'react';
import { NavLink, Outlet, Link } from 'react-router-dom';
import { LayoutDashboard, PackageSearch, ShoppingBag, XCircle, AlertTriangle, Users, BarChart3, Settings, Menu, X, Store, Tag, TrendingUp } from 'lucide-react';
import Overlay from '../components/ui/Overlay';
import NotificationBell from './NotificationBell';
import { useAdmin } from './context';

const NAV = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/orders', label: 'Orders', icon: ShoppingBag },
  { to: '/admin/uncertain', label: 'Uncertain', icon: AlertTriangle },
  { to: '/admin/cancellations', label: 'Cancellations', icon: XCircle },
  { to: '/admin/products', label: 'Products', icon: PackageSearch },
  { to: '/admin/promotions', label: 'Promotions', icon: Tag },
  { to: '/admin/smart-pricing', label: 'Smart Pricing', icon: TrendingUp },
  { to: '/admin/customers', label: 'Customers', icon: Users },
  { to: '/admin/reports', label: 'Reports', icon: BarChart3 },
  { to: '/admin/settings', label: 'Settings', icon: Settings },
];

function NavList({ onNavigate }) {
  return (
    <nav aria-label="Admin" className="flex flex-col gap-1">
      {NAV.map(({ to, label, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} onClick={onNavigate}
          className={({ isActive }) => `on-dark flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${isActive ? 'bg-gold text-forest-deep' : 'text-cream/85 hover:bg-white/10'}`}>
          <Icon className="h-5 w-5" aria-hidden="true" />{label}
        </NavLink>
      ))}
    </nav>
  );
}

export default function AdminLayout() {
  const [menu, setMenu] = useState(false);
  const admin = useAdmin();
  return (
    <div className="min-h-dvh bg-cream lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="on-dark hidden bg-forest p-4 lg:block">
        <div className="sticky top-4">
          <Link to="/admin" className="mb-6 block px-3 font-serif text-xl font-semibold text-cream">Bazaar Admin</Link>
          <NavList />
          <Link to="/" className="mt-6 flex items-center gap-3 px-3 text-sm text-cream/70 hover:text-cream"><Store className="h-4 w-4" aria-hidden="true" />View store</Link>
        </div>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-forest/10 bg-cream/95 px-4 py-3 backdrop-blur">
          <button type="button" className="rounded-full border border-forest/20 p-2 lg:hidden" onClick={() => setMenu(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          <span className="font-serif text-lg font-semibold lg:hidden">Bazaar Admin</span>
          <span className="hidden text-sm text-forest/60 lg:block">Signed in as {admin?.email} · {admin?.role}</span>
          <NotificationBell />
        </header>
        <main className="mx-auto max-w-7xl p-4 sm:p-6"><Outlet /></main>
      </div>
      {menu && (
        <Overlay onClose={() => setMenu(false)} label="Admin menu" side="left" panelClassName="on-dark !bg-forest p-4">
          <div className="mb-4 flex items-center justify-between"><span className="font-serif text-xl font-semibold text-cream">Bazaar Admin</span>
            <button type="button" onClick={() => setMenu(false)} aria-label="Close menu" className="rounded-full p-2 text-cream"><X className="h-5 w-5" /></button></div>
          <NavList onNavigate={() => setMenu(false)} />
        </Overlay>
      )}
    </div>
  );
}
