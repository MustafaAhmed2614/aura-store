import { UserRound } from 'lucide-react';
import { PageSkeleton } from './ui/Skeletons';
import { useAuth } from '../hooks/useStore';
import { usePageMeta } from '../hooks/usePageMeta';

// Protects account pages: shows a sign-in prompt instead of private content.
export default function RequireAuth({ children }) {
  const { authUser, authLoading, openAuth } = useAuth();
  usePageMeta('Sign in', undefined, { noindex: true });

  if (authLoading) return <PageSkeleton />;

  if (!authUser) {
    return (
      <div className="page-container py-16">
        <div className="mx-auto max-w-md rounded-3xl border border-forest/10 bg-white p-8 text-center shadow-card">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-cream-deep"><UserRound className="h-7 w-7" aria-hidden="true" /></div>
          <h1 className="font-serif text-2xl font-semibold">Sign in to continue</h1>
          <p className="mt-2 text-sm text-forest/75">Log in to view your account and order history.</p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <button type="button" onClick={() => openAuth('login')} className="rounded-full bg-forest px-6 py-3 text-sm font-bold text-cream hover:bg-forest-soft">Log in</button>
            <button type="button" onClick={() => openAuth('signup')} className="rounded-full border border-forest/25 px-6 py-3 text-sm font-bold hover:bg-cream-deep">Create account</button>
          </div>
        </div>
      </div>
    );
  }

  return children;
}
