import { useState } from 'react';
import { Eye, EyeOff, X } from 'lucide-react';
import Overlay from './ui/Overlay';
import { supabase } from '../services/supabase';
import { useAuth } from '../hooks/useStore';

const input = 'mt-1.5 w-full rounded-xl border border-forest/20 bg-white px-4 py-3 text-sm text-forest outline-none transition focus:border-gold focus:ring-2 focus:ring-gold/25';

// Login / sign-up / password reset. Supabase calls, redirects and validation
// are unchanged from the original modal.
export default function AuthModal() {
  const { isAuthOpen, closeAuth, authMode, setAuthMode } = useAuth();
  if (!isAuthOpen) return null;
  return <AuthForm mode={authMode} setMode={setAuthMode} onClose={closeAuth} />;
}

function AuthForm({ mode, setMode, onClose }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const switchMode = (next) => {
    setMode(next);
    setError('');
    setNotice('');
    setPassword('');
    setConfirm('');
  };

  const handleGoogle = async () => {
    if (!supabase) return setError('Supabase is not configured.');
    setBusy(true);
    setError('');
    try {
      const { error: err } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin }
      });
      if (err) throw err;
    } catch (err) {
      setError(err.message || 'Google login failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!supabase) return setError('Supabase is not configured.');

    setBusy(true);
    setError('');
    setNotice('');

    try {
      if (mode === 'signup') {
        if (password !== confirm) throw new Error('Passwords do not match.');
        if (password.length < 6) throw new Error('Password must be at least 6 characters.');

        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { full_name: name.trim() },
            emailRedirectTo: window.location.origin
          }
        });
        if (err) throw err;

        if (data.session) onClose();
        else setNotice('Check your email to confirm your account.');
      } else if (mode === 'forgot') {
        const { error: err } = await supabase.auth.resetPasswordForEmail(
          email.trim(),
          { redirectTo: window.location.origin }
        );
        if (err) throw err;
        setNotice('If this email has an account, a password reset link will be sent.');
      } else {
        const { error: err } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password
        });
        if (err) throw err;
        onClose();
      }
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const title = mode === 'signup' ? 'Create your account' : mode === 'forgot' ? 'Reset your password' : 'Welcome back';
  const submitLabel = busy ? 'Please wait...' : mode === 'signup' ? 'Create account' : mode === 'forgot' ? 'Send reset link' : 'Sign in';

  return (
    <Overlay label="Bazaar Retail account" onClose={onClose} maxWidth="max-w-md" panelClassName="overflow-hidden rounded-3xl border border-gold/30">
      <div className="on-dark relative bg-forest px-6 pb-6 pt-8 text-center text-cream">
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10"><X className="h-5 w-5" /></button>
        <img src="/logo.png" alt="" width="48" height="48" className="mx-auto mb-3 h-12 w-12 rounded-xl object-cover ring-1 ring-gold/50" />
        <h2 className="font-serif text-2xl font-semibold">{title}</h2>
        <p className="mt-1.5 text-xs text-cream/75">Sign in to save your cart, view orders and check out faster.</p>
      </div>

      <div className="max-h-[65vh] overflow-y-auto px-6 py-6 sm:px-8">
        {mode !== 'forgot' && (
          <>
            <button type="button" onClick={handleGoogle} disabled={busy} className="flex w-full items-center justify-center gap-3 rounded-full border border-forest/25 bg-white px-4 py-3 text-sm font-bold text-forest transition hover:bg-cream-deep disabled:opacity-50">
              <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 5.38 6.51 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.25 5.48-4.76 7.18l7.73 6C44.42 38.03 46.98 31.88 46.98 24.55z" />
                <path fill="#FBBC05" d="M10.53 28.59A14.41 14.41 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.51 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.92-2.13 15.89-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.97 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              Continue with Google
            </button>
            <div className="my-5 flex items-center gap-3 text-[11px] font-semibold tracking-wider text-forest/60">
              <span className="h-px flex-1 bg-forest/15" /> OR USE EMAIL <span className="h-px flex-1 bg-forest/15" />
            </div>
          </>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'signup' && (
            <label className="block text-xs font-semibold">
              Full name
              <input type="text" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your full name" className={input} />
            </label>
          )}
          <label className="block text-xs font-semibold">
            Email address
            <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className={input} />
          </label>

          {mode !== 'forgot' && (
            <label className="block text-xs font-semibold">
              Password
              <div className="relative">
                <input type={showPassword ? 'text' : 'password'} required minLength={mode === 'signup' ? 6 : undefined} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter your password" className={`${input} pr-12`} />
                <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'} className="absolute right-2 top-1/2 mt-[3px] flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-forest/60 hover:text-forest">
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
            </label>
          )}

          {mode === 'signup' && (
            <label className="block text-xs font-semibold">
              Confirm password
              <input type={showPassword ? 'text' : 'password'} required minLength={6} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Confirm password" className={input} />
            </label>
          )}

          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p>}
          {notice && <p role="status" className="rounded-xl bg-green-50 px-3 py-2 text-xs text-green-900">{notice}</p>}

          <button type="submit" disabled={busy} className="w-full rounded-full bg-forest px-5 py-3.5 text-sm font-bold text-cream transition hover:bg-forest-soft active:scale-[0.98] disabled:opacity-50">{submitLabel}</button>
        </form>

        <div className="mt-5 space-y-3 text-center text-xs">
          {mode === 'login' && (
            <button type="button" onClick={() => switchMode('forgot')} className="font-semibold text-gold-ink hover:underline">Forgot password?</button>
          )}
          <p>
            {mode === 'signup' ? 'Already have an account? ' : mode === 'forgot' ? 'Remember your password? ' : "Don't have an account? "}
            <button type="button" onClick={() => switchMode(mode === 'signup' || mode === 'forgot' ? 'login' : 'signup')} className="font-bold text-gold-ink hover:underline">
              {mode === 'signup' || mode === 'forgot' ? 'Sign in' : 'Sign up'}
            </button>
          </p>
        </div>
      </div>
    </Overlay>
  );
}
