import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../hooks/useStore';
import AuthModal from '../components/AuthModal';
import { usePageMeta } from '../hooks/usePageMeta';
import { adminFetch } from './api';
import { AdminContext } from './context';
import { btnGhost, btnPrimary } from './fmt';

// UX gate only. Real authorization happens on the server for every /api/admin request.
export default function AdminGuard({ children }) {
  const { authUser, authLoading, openAuth } = useAuth();
  const [check, setCheck] = useState({ uid: null, status: 'checking', admin: null });
  usePageMeta('Admin', undefined, { noindex: true });
  const uid = authUser?.id || null;

  useEffect(() => {
    if (!uid) return undefined;
    let live = true;
    adminFetch('/me')
      .then((admin) => live && setCheck({ uid, status: 'ok', admin }))
      .catch((error) => live && setCheck({ uid, status: error.status === 403 || error.status === 401 ? 'denied' : 'error', admin: null }));
    return () => { live = false; };
  }, [uid]);

  const box = (title, text, actions) => (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
      <ShieldAlert className="h-10 w-10 text-forest/50" aria-hidden="true" />
      <h1 className="font-serif text-2xl font-semibold text-forest">{title}</h1>
      <p className="text-sm text-forest/70">{text}</p>
      <div className="flex gap-2">{actions}</div>
    </div>
  );

  if (authLoading) return <div className="p-10 text-center text-sm text-forest/60">Loading…</div>;
  if (!authUser) {
    return (
      <>
        {box('Admin sign in', 'Sign in with your authorized account.', <button type="button" className={btnPrimary} onClick={() => openAuth('login')}>Log in</button>)}
        <AuthModal />
      </>
    );
  }
  if (check.uid !== uid || check.status === 'checking') return <div className="p-10 text-center text-sm text-forest/60">Checking access…</div>;
  if (check.status === 'denied') return box('Not authorized', 'This account does not have admin access.', <Link to="/" className={btnGhost}>Back to store</Link>);
  if (check.status === 'error') return box('Admin unavailable', 'The admin service could not be reached. Try again shortly.', <button type="button" className={btnGhost} onClick={() => window.location.reload()}>Retry</button>);
  return <AdminContext.Provider value={check.admin}>{children}</AdminContext.Provider>;
}
