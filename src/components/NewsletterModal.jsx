import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { CheckCircle2, Loader2, Mail, X } from 'lucide-react';
import Overlay from './ui/Overlay';
import { supabase } from '../services/supabase';

const QUIET_PATHS = ['/checkout', '/cart', '/account'];

// Same behaviour as before (shown once per session, inserts into `subscribers`),
// but it no longer interrupts checkout/cart/account pages.
export default function NewsletterModal() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const quiet = QUIET_PATHS.some((p) => pathname.startsWith(p));

  useEffect(() => {
    if (sessionStorage.getItem('newsletter_dismissed')) return;
    const timer = setTimeout(() => setOpen(true), 12000);
    return () => clearTimeout(timer);
  }, []);

  const close = () => {
    setOpen(false);
    sessionStorage.setItem('newsletter_dismissed', 'true');
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!email) return;
    setBusy(true);
    try {
      if (supabase) await supabase.from('subscribers').insert([{ email }]);
    } catch (err) {
      console.error(err);
    } finally {
      setDone(true);
      setBusy(false);
      sessionStorage.setItem('newsletter_dismissed', 'true');
      setTimeout(() => setOpen(false), 2200);
    }
  };

  if (!open || quiet) return null;

  return (
    <Overlay label="Newsletter" onClose={close} maxWidth="max-w-md">
      <div className="relative p-6 sm:p-8">
        <button type="button" onClick={close} aria-label="Close" className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full text-forest/70 hover:bg-cream-deep"><X className="h-5 w-5" /></button>
        {done ? (
          <div className="space-y-3 py-6 text-center" role="status">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-forest text-gold"><CheckCircle2 className="h-8 w-8" /></div>
            <h2 className="font-serif text-xl font-semibold">You're subscribed</h2>
            <p className="mx-auto max-w-xs text-sm text-forest/75">Thank you for joining Bazaar Retail.</p>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-gold/40 bg-gold/20"><Mail className="h-6 w-6" /></div>
            <div>
              <h2 className="font-serif text-2xl font-semibold">Stay in the loop</h2>
              <p className="mt-1 text-sm text-forest/75">Subscribe to hear from Bazaar Retail about new products and updates.</p>
            </div>
            <div>
              <label htmlFor="news-email" className="sr-only">Email address</label>
              <input id="news-email" type="email" required placeholder="Enter your email address" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-xl border border-forest/20 bg-white px-4 py-3 text-sm outline-none focus:border-gold focus:ring-2 focus:ring-gold/25" />
            </div>
            <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-full bg-forest py-3 text-sm font-bold text-cream transition hover:bg-forest-soft disabled:opacity-60">
              {busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Subscribing...</> : 'Subscribe'}
            </button>
            <button type="button" onClick={close} className="text-xs font-medium text-forest/70 underline-offset-2 hover:underline">Skip for now</button>
          </form>
        )}
      </div>
    </Overlay>
  );
}
