import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import AnnouncementBar from '../components/AnnouncementBar';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import CartDrawer from '../components/CartDrawer';
import AuthModal from '../components/AuthModal';
import ChatWidget from '../components/ChatWidget';
import NewsletterModal from '../components/NewsletterModal';

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [pathname, hash]);
  return null;
}

export default function MainLayout() {
  const { pathname } = useLocation();
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only z-[80] rounded-md bg-forest px-4 py-2 text-cream focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>
      <ScrollToTop />
      <AnnouncementBar />
      <Navbar />
      <main id="main" key={pathname} className="page-enter flex-1 outline-none" tabIndex={-1}>
        <Outlet />
      </main>
      <Footer />
      <CartDrawer />
      <AuthModal />
      <ChatWidget />
      <NewsletterModal />
    </div>
  );
}
